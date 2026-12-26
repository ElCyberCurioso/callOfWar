/**
 * Weapon models: made in Blender when they are loaded (weapon/baked.ts), procedural otherwise.
 *
 *   const wm = buildWeaponMesh(scene, WEAPON_BY_ID.ax14, [ATTACHMENT_BY_ID.optic_holo], CAMO_BY_ID.digital, assets, { viewmodel: true });
 *   wm.root.parent = handNode;
 *
 * Weapon space: +Z = muzzle direction, +Y = up, +X = right, metres; origin = trigger position at
 * bore height. Static parts are merged per material (body/camo, secondary polymer, metal, rubber,
 * + glass/reticle/emissive when present); the magazine and the action (charging handle, bolt,
 * slide, pump, feed cover, revolver cylinder) are separate meshes under their own nodes so they can
 * be animated. Typical draw calls: 6–8 (LOD 0), 4–5 (LOD 1); baked: 8–10 in first person, 3–4 otherwise.
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SpotLight } from '@babylonjs/core/Lights/spotLight';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import type { AttachmentDef, AttachmentSlot, CamoDef, WeaponDef } from '@zf/shared/types/content';
import type { AssetManager } from '../engine/assets';
import { WeaponGeo } from './weapon/wgeo';
import { buildHandgun, buildLongGun, type ActionKind, type Anchor, type AttachSet, type WeaponLayout } from './weapon/bodies';
import { bakedGeometry, bakedMesh, bakedModelOf, bakedParts, bakedWeaponMaterial, partModels, type BakedModel, type PartRef, type PartSource } from './weapon/baked';
import { Eyepiece } from './weapon/eyepiece';
import { bodyMaterial, layerUvScale, weaponMaterials, type ReticleKind, type WeaponLayer, type WeaponMaterialSet } from './weapon/wmat';

export type { ActionKind, WeaponLayout } from './weapon/bodies';
export type { ReticleKind } from './weapon/wmat';

export interface WeaponMeshOptions {
  /** First-person build: highest detail, creates the flashlight SpotLight. */
  viewmodel?: boolean;
  /** 0 = full detail, 1 = simplified (third person / distance). Default 0. */
  lod?: 0 | 1;
  /** Create a real SpotLight for the flashlight module. Default: same as `viewmodel`. */
  flashlightLight?: boolean;
  /** Layer mask for every mesh (viewmodel layer). */
  layerMask?: number;
}

export interface WeaponShot {
  pos: Vector3;
  dir: Vector3;
}

export interface WeaponMesh {
  readonly def: WeaponDef;
  readonly root: TransformNode;
  /** Flash point at the end of the barrel / muzzle device (+Z = fire direction). */
  readonly muzzle: TransformNode;
  /** Ejection port (+X = ejection direction). */
  readonly eject: TransformNode;
  /** ADS eye anchor: the eye position behind the sight (iron or optic) on the sight line. */
  readonly sight: TransformNode;
  /** Magazine node (pivot at the magwell). Animate via setMagOffset. */
  readonly magazine: TransformNode;
  /** Moving action part (charging handle / bolt / slide / pump / cover / cylinder). */
  readonly boltOrSlide: TransformNode | null;
  readonly actionKind: ActionKind;
  /** The charging handle goes back and forth with every shot. */
  readonly reciprocating: boolean;
  /** Right-hand (trigger hand) wrist anchor. */
  readonly gripR: TransformNode;
  /** Left-hand (support) wrist anchor. */
  readonly gripL: TransformNode;
  /** Wrist anchor to grab the magazine (child of `magazine`, follows it). */
  readonly magHand: TransformNode;
  /** Wrist anchor to operate the action (child of the action node when present). */
  readonly actionHand: TransformNode;
  /** Left wrist with the thumb on the bolt release (left side of the receiver). */
  readonly releaseHand: TransformNode;
  /** Butt / shoulder contact point. */
  readonly butt: TransformNode;
  readonly slotAnchors: Readonly<Record<AttachmentSlot, TransformNode>>;
  readonly laserBeam?: Mesh;
  readonly flashlight?: SpotLight | null;
  readonly meshes: readonly Mesh[];
  readonly layout: WeaponLayout;
  /** Reticle of the mounted optic ('iron' without optic). */
  readonly reticle: ReticleKind | 'iron';
  /** High-magnification scope: the HUD should draw a scope overlay at full ADS. */
  readonly scoped: boolean;
  /** Optic zoom (FOV multiplier) or null without optic. */
  readonly opticZoom: number | null;
  readonly suppressed: boolean;
  readonly isHandgun: boolean;
  readonly lod: 0 | 1;
  setCamo(camo: CamoDef | null): void;
  /** 0 = closed/forward, 1 = fully open/back (bolt: 0..0.3 lift, 0.3..1 pull). */
  setActionT(t: number): void;
  /** Bolt carrier seen through the ejection port, 0 = closed, 1 = back (weapons with a baked model, LOD 0). */
  setBoltT(t: number): void;
  /** Trigger pull 0..1 (weapons with a baked model, LOD 0). */
  setTriggerT(t: number): void;
  /** Magazine offset in weapon space (m / rad) from its seated position. */
  setMagOffset(x: number, y: number, z: number, rx?: number, rz?: number): void;
  /** View through a magnified optic: `ads` 0..1 and where the axis of the eye crosses the lens (m, weapon space). */
  setEyepiece(ads: number, x: number, y: number): void;
  /** Laser beam length in metres (when a laser is mounted). */
  setLaserLength(m: number): void;
  setLightsEnabled(on: boolean): void;
  setEnabled(on: boolean): void;
  setLayerMask(mask: number): void;
  /** Writes the muzzle world position/direction (allocation-free). */
  getMuzzleWorld(outPos: Vector3, outDir: Vector3): void;
  /** Number of draw calls of the meshes currently enabled. */
  drawCalls(): number;
  dispose(): void;
}

/** Actions that can be seen working on the weapon of another player. */
const THIRD_PERSON_ACTIONS: readonly ActionKind[] = ['slide', 'pump', 'bolt'];
/** Bodies whose charging handle is part of the bolt carrier and travels with every shot. */
const RECIPROCATING: readonly string[] = ['carbine', 'shotgun_auto'];

const LAYER_ORDER: WeaponLayer[] = ['body', 'sec', 'metal', 'dark', 'mag', 'glass', 'emit', 'ret'];

function attachSet(atts: readonly AttachmentDef[]): AttachSet {
  const out: AttachSet = {};
  for (const a of atts) out[a.slot] = a;
  return out;
}

function anchorNode(name: string, scene: Scene, parent: TransformNode, a: Anchor | { x: number; y: number; z: number }, pivot?: { x: number; y: number; z: number }): TransformNode {
  const n = new TransformNode(name, scene);
  n.parent = parent;
  n.position.set(a.x - (pivot?.x ?? 0), a.y - (pivot?.y ?? 0), a.z - (pivot?.z ?? 0));
  if ('rx' in a) n.rotationQuaternion = Quaternion.FromEulerAngles(a.rx, a.ry, a.rz);
  return n;
}

/** How far the bolt carrier travels inside the port (m). */
const BOLT_TRAVEL: Partial<Record<string, number>> = { smg: 0.044, pdw: 0.036, shotgun_pump: 0.07, lmg: 0.055 };

let weaponCounter = 0;

/** Builds a complete weapon model. See {@link WeaponMesh}. */
export function buildWeaponMesh(
  scene: Scene,
  def: WeaponDef,
  attachments: readonly AttachmentDef[],
  camo: CamoDef | null,
  assets: AssetManager,
  opts: WeaponMeshOptions = {},
): WeaponMesh {
  const lod: 0 | 1 = opts.lod ?? 0;
  const att = attachSet(attachments);
  const tag = `${def.id}#${++weaponCounter}`;
  const reticleKind: ReticleKind | null = att.optic?.reticle ?? (att.optic ? 'dot' : def.model.body === 'sniper' ? 'scope' : null);
  const mats: WeaponMaterialSet = weaponMaterials(assets, def.model.primaryColor, def.model.secondaryColor, camo, reticleKind, att.extra?.laser ? 'laser' : att.extra?.flashlight ? 'light' : 'tritium');
  const matOf = (l: WeaponLayer): Material | null => {
    switch (l) {
      case 'body':
        return mats.body;
      case 'sec':
        return mats.sec;
      case 'metal':
        return mats.metal;
      case 'dark':
        return mats.dark;
      case 'mag':
        return mats.mag;
      case 'glass':
        return mats.glass;
      case 'emit':
        return mats.emit;
      case 'ret':
        return mats.ret;
      case 'beam':
        return mats.beam;
    }
  };
  // `verylow`: finishes and edge wear are baked relative to the colour of each layer
  const baseOf = (l: WeaponLayer): Color3 | null => {
    const m = matOf(l);
    return m instanceof StandardMaterial ? m.diffuseColor : null;
  };
  const wg = new WeaponGeo(lod, (l) => {
    const m = matOf(l);
    return m ? layerUvScale(assets, m, l) : 1;
  }, mats.body instanceof StandardMaterial ? baseOf : null);
  // weapons modelled in Blender: the builder leaves out what the model brings and names its groups
  const baked = mats.body instanceof StandardMaterial ? null : bakedModelOf(assets, def.id, lod);
  const models = baked && partModels(assets, baked, lod);
  const parts = models && bakedParts(models);
  const groups = parts?.used;
  const body = def.model.body;
  const layout = body === 'pistol' || body === 'revolver' || body === 'machine_pistol' ? buildHandgun(wg, def, att, parts) : buildLongGun(wg, def, att, parts);

  // ------------------------------------------------------------------ nodes
  const root = new TransformNode(`weapon:${tag}`, scene);
  const magNode = new TransformNode(`weapon:${tag}:mag`, scene);
  magNode.parent = root;
  magNode.position.set(layout.magPivot.x, layout.magPivot.y, layout.magPivot.z);
  const magRest = magNode.position.clone();
  const hasActionGeo = !!groups?.has('palanca') || [...wg.batches.values()].some((b) => b.group === 'action' && !b.geo.isEmpty());
  const actionNode = new TransformNode(`weapon:${tag}:action`, scene);
  actionNode.parent = root;
  actionNode.position.set(layout.action.pivot.x, layout.action.pivot.y, layout.action.pivot.z);
  actionNode.rotationQuaternion = Quaternion.Identity();
  const actionRest = actionNode.position.clone();

  // ------------------------------------------------------------------ meshes
  const meshes: Mesh[] = [];
  const keys = [...wg.batches.keys()].sort((a, b) => {
    const la = LAYER_ORDER.indexOf((wg.batches.get(a)?.layer ?? 'body') as WeaponLayer);
    const lb = LAYER_ORDER.indexOf((wg.batches.get(b)?.layer ?? 'body') as WeaponLayer);
    return la - lb;
  });
  for (const key of keys) {
    const b = wg.batches.get(key);
    if (!b || b.geo.isEmpty()) continue;
    if (lod === 1 && (b.layer === 'glass' || b.layer === 'ret')) continue;
    const mat = matOf(b.layer);
    if (!mat) continue;
    const parent = b.group === 'mag' ? magNode : b.group === 'action' ? actionNode : root;
    const mesh = b.geo.build(`weapon:${tag}:${b.group}:${b.layer}`, scene, mat, parent);
    if (!mesh) continue;
    mesh.metadata = { layer: b.layer, group: b.group };
    mesh.isPickable = false;
    if (b.layer === 'glass' || b.layer === 'ret') mesh.alphaIndex = b.layer === 'ret' ? 2 : 1;
    if (opts.layerMask !== undefined) mesh.layerMask = opts.layerMask;
    if (opts.viewmodel) mesh.alwaysSelectAsActiveMesh = true;
    meshes.push(mesh);
  }

  let boltNode: TransformNode | null = null;
  let triggerNode: TransformNode | null = null;
  const boltTravel = BOLT_TRAVEL[body] ?? 0.058;
  if (baked && models && parts && groups) {
    const add = (part: string, names: PartRef[], parent: TransformNode, pivot: { x: number; y: number; z: number }, model: BakedModel = baked): void => {
      for (const [kind, data] of bakedGeometry(model.doc, names, lod, pivot)) {
        const mesh = bakedMesh(`weapon:${tag}:baked:${part}:${kind}`, scene, data, bakedWeaponMaterial(assets, model, kind, model === baked ? camo : null));
        mesh.parent = parent;
        mesh.metadata = { layer: model === baked ? `baked:${kind}` : 'baked:shared', group: part };
        mesh.isPickable = false;
        if (opts.layerMask !== undefined) mesh.layerMask = opts.layerMask;
        if (opts.viewmodel) mesh.alwaysSelectAsActiveMesh = true;
        meshes.push(mesh);
      }
    };
    const child = (name: string, p: { x: number; y: number; z: number }): TransformNode => {
      const n = new TransformNode(`weapon:${tag}:${name}`, scene);
      n.parent = root;
      n.position.set(p.x, p.y, p.z);
      return n;
    };
    const left = new Set(groups);
    const take = (...names: string[]): string[] => names.filter((g) => left.delete(g));
    // what the attachments mount or move, by the node it hangs from and the file it comes from
    const placed = (node: 'root' | 'action' | 'mag', src: PartSource): PartRef[] => parts.placed.filter((p) => p.src === src && (p.at.node ?? 'root') === node);
    for (const src of ['acc', 'rifle', 'mag'] as const) {
      const model = models[src];
      if (!model) continue;
      add(src, placed('root', src), root, Vector3.ZeroReadOnly, model);
      add(src, placed('action', src), actionNode, layout.action.pivot, model);
      add(src, placed('mag', src), magNode, layout.magPivot, model);
    }
    add('mag', [...take('cargador', 'base_plus'), ...placed('mag', 'gun')], magNode, layout.magPivot);
    const pivot = layout.action.pivot;
    if (opts.viewmodel) {
      // first person: bolt, action and trigger move
      add('action', take('palanca', 'miras_corredera'), actionNode, pivot);
      boltNode = child('bolt', Vector3.ZeroReadOnly);
      add('bolt', take('cerrojo'), boltNode, Vector3.ZeroReadOnly);
      triggerNode = child('trigger', layout.trigger);
      add('trigger', take('gatillo'), triggerNode, layout.trigger);
    } else if (THIRD_PERSON_ACTIONS.includes(layout.action.kind)) add('action', take('palanca', 'miras_corredera'), actionNode, pivot);
    add('static', [...left, ...placed('root', 'gun')], root, Vector3.ZeroReadOnly);
  }

  // ------------------------------------------------------------------ anchors
  const muzzle = anchorNode(`weapon:${tag}:muzzle`, scene, root, layout.muzzle);
  const eject = anchorNode(`weapon:${tag}:eject`, scene, root, layout.eject);
  const sight = anchorNode(`weapon:${tag}:sight`, scene, root, layout.sightEye);
  const gripR = anchorNode(`weapon:${tag}:gripR`, scene, root, layout.gripR);
  const gripL = anchorNode(`weapon:${tag}:gripL`, scene, root, layout.gripL);
  // the speed loader, or the shell of a tube, is in a pocket until the reload brings it out
  const pocketed = body === 'revolver' || layout.magKind === 'tube';
  const loader = pocketed ? magNode.getChildMeshes(true) : [];
  const showLoader = (on: boolean): void => {
    for (const m of loader) m.isVisible = on;
  };
  showLoader(false);
  const magHand = anchorNode(`weapon:${tag}:magHand`, scene, magNode, layout.magHand, layout.magPivot);
  const actionHandParent = hasActionGeo && layout.action.kind !== 'cylinder' ? actionNode : root;
  const actionHand = anchorNode(`weapon:${tag}:actionHand`, scene, actionHandParent, layout.actionHand, actionHandParent === actionNode ? layout.action.pivot : undefined);
  const mp = layout.magPivot;
  const releaseHand = anchorNode(`weapon:${tag}:releaseHand`, scene, root, { x: mp.x - 0.066, y: mp.y - 0.034, z: mp.z - 0.11, rx: -1.22, ry: 0.1, rz: 0.1 });
  const butt = anchorNode(`weapon:${tag}:butt`, scene, root, layout.butt);
  const slotAnchors = {} as Record<AttachmentSlot, TransformNode>;
  for (const k of Object.keys(layout.slotAnchors) as AttachmentSlot[]) {
    slotAnchors[k] = anchorNode(`weapon:${tag}:slot:${k}`, scene, root, layout.slotAnchors[k]);
  }

  // looked through: the inside of the tube disappears and the world is seen in the lens
  const eyepiece = opts.viewmodel && layout.eyepiece
    ? new Eyepiece(scene, assets, `weapon:${tag}`, root, { x: 0, y: layout.sightAxisY, z: layout.eyepiece.z }, layout.eyepiece.r, meshes.filter((m) => (m.metadata as { layer?: string } | null)?.layer === 'glass'), opts.layerMask)
    : null;
  if (eyepiece) meshes.push(...eyepiece.meshes);

  // ------------------------------------------------------------------ laser + flashlight
  let laserBeam: Mesh | undefined;
  let laserNode: TransformNode | null = null;
  let beamLen = opts.viewmodel ? 6 : 25;
  if (layout.laser) {
    laserNode = anchorNode(`weapon:${tag}:laser`, scene, root, layout.laser);
    laserBeam = CreateCylinder(`weapon:${tag}:beam`, { height: 1, diameter: opts.viewmodel ? 0.0016 : 0.012, tessellation: 4, cap: 0 }, scene);
    laserBeam.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0).multiply(Matrix.RotationX(Math.PI / 2)));
    laserBeam.parent = laserNode;
    laserBeam.scaling.z = beamLen;
    laserBeam.material = mats.beam;
    laserBeam.isPickable = false;
    if (opts.layerMask !== undefined) laserBeam.layerMask = opts.layerMask;
    laserBeam.alwaysSelectAsActiveMesh = true;
  }
  let flashlight: SpotLight | null = null;
  let flashCone: Mesh | null = null;
  if (layout.flashlight) {
    const fn = anchorNode(`weapon:${tag}:flash`, scene, root, layout.flashlight);
    if (opts.flashlightLight ?? opts.viewmodel ?? false) {
      flashlight = new SpotLight(`weapon:${tag}:spot`, Vector3.Zero(), new Vector3(0, 0, 1), 0.75, 6, scene);
      flashlight.parent = fn;
      flashlight.diffuse = new Color3(1, 0.94, 0.82);
      flashlight.specular = new Color3(0.6, 0.56, 0.5);
      flashlight.intensity = 3.2;
      flashlight.range = 28;
      flashlight.shadowEnabled = false;
    } else if (lod === 0 || !opts.viewmodel) {
      // visible beam cone for third-person (no real light)
      flashCone = CreateCylinder(`weapon:${tag}:cone`, { height: 1, diameterTop: 0.03, diameterBottom: 0.7, tessellation: 12, cap: 0 }, scene);
      flashCone.bakeTransformIntoVertices(Matrix.Translation(0, -0.5, 0).multiply(Matrix.RotationX(-Math.PI / 2)));
      flashCone.parent = fn;
      flashCone.scaling.set(1, 1, 1.8);
      flashCone.material = assets.effectMaterial('wpn:flashcone', assets.sprite('beam', 64), new Color3(0.2, 0.18, 0.14), { additive: true, alpha: 0.22 });
      flashCone.isPickable = false;
      if (opts.layerMask !== undefined) flashCone.layerMask = opts.layerMask;
    }
  }

  let enabled = true;
  const tmpM = new Matrix();
  return {
    def,
    root,
    muzzle,
    eject,
    sight,
    magazine: magNode,
    boltOrSlide: hasActionGeo ? actionNode : null,
    actionKind: layout.action.kind,
    reciprocating: RECIPROCATING.includes(body),
    gripR,
    gripL,
    magHand,
    actionHand,
    releaseHand,
    butt,
    slotAnchors,
    laserBeam,
    flashlight,
    meshes,
    layout,
    reticle: layout.reticle,
    scoped: layout.reticle === 'scope',
    opticZoom: att.optic?.opticZoom ?? null,
    suppressed: att.muzzle?.suppressed === true,
    isHandgun: layout.isHandgun,
    lod,
    setCamo(c: CamoDef | null): void {
      const m = bodyMaterial(assets, def.model.primaryColor, c);
      for (const mesh of meshes) {
        const layer = (mesh.metadata as { layer?: string } | null)?.layer;
        if (layer === 'body') mesh.material = m;
        else if (layer === 'baked:body' && baked) mesh.material = bakedWeaponMaterial(assets, baked, 'body', c);
      }
    },
    setActionT(t: number): void {
      const k = Math.max(0, Math.min(1, t));
      const tr = layout.action.travel;
      const q = actionNode.rotationQuaternion as Quaternion;
      actionNode.position.copyFrom(actionRest);
      switch (layout.action.kind) {
        case 'charging':
        case 'side':
        case 'slide':
          actionNode.position.z -= tr * k;
          break;
        case 'pump':
          actionNode.position.z -= tr * k;
          if (boltNode) boltNode.position.z = -boltTravel * k;
          break;
        case 'bolt': {
          const lift = Math.min(1, k / 0.3);
          const pull = Math.max(0, (k - 0.3) / 0.7);
          Quaternion.RotationYawPitchRollToRef(0, 0, lift * 1.05, q);
          actionNode.position.z -= tr * pull;
          break;
        }
        case 'cover':
          Quaternion.RotationYawPitchRollToRef(0, -tr * k, 0, q);
          break;
        case 'cylinder':
          Quaternion.RotationYawPitchRollToRef(0, 0, tr * k, q);
          break;
      }
    },
    setBoltT(t: number): void {
      if (boltNode && layout.action.kind !== 'pump') boltNode.position.z = -boltTravel * Math.max(0, Math.min(1, t));
    },
    setTriggerT(t: number): void {
      if (triggerNode) triggerNode.rotation.x = 0.24 * Math.max(0, Math.min(1, t));
    },
    setMagOffset(x: number, y: number, z: number, rx = 0, rz = 0): void {
      magNode.position.set(magRest.x + x, magRest.y + y, magRest.z + z);
      if (pocketed) showLoader(body === 'revolver' ? Math.abs(x) + Math.abs(y) + Math.abs(z) > 0.012 : y < -0.012);
      if (rx !== 0 || rz !== 0) {
        magNode.rotationQuaternion ??= new Quaternion();
        Quaternion.RotationYawPitchRollToRef(0, rx, rz, magNode.rotationQuaternion);
      } else if (magNode.rotationQuaternion) {
        magNode.rotationQuaternion.set(0, 0, 0, 1);
      }
    },
    setEyepiece(ads: number, x: number, y: number): void {
      eyepiece?.update(ads, x, y);
    },
    setLaserLength(m: number): void {
      beamLen = Math.max(0.05, m);
      if (laserBeam) laserBeam.scaling.z = beamLen;
    },
    setLightsEnabled(on: boolean): void {
      if (flashlight) flashlight.setEnabled(on && enabled);
      flashCone?.setEnabled(on && enabled);
      laserBeam?.setEnabled(on && enabled);
    },
    setEnabled(on: boolean): void {
      enabled = on;
      root.setEnabled(on);
      if (flashlight) flashlight.setEnabled(on);
    },
    setLayerMask(mask: number): void {
      for (const m of meshes) m.layerMask = mask;
      if (laserBeam) laserBeam.layerMask = mask;
      if (flashCone) flashCone.layerMask = mask;
    },
    getMuzzleWorld(outPos: Vector3, outDir: Vector3): void {
      muzzle.computeWorldMatrix(true);
      const wm = muzzle.getWorldMatrix();
      wm.getTranslationToRef(outPos);
      tmpM.copyFrom(wm);
      Vector3.TransformNormalFromFloatsToRef(0, 0, 1, tmpM, outDir);
      outDir.normalize();
    },
    drawCalls(): number {
      let n = 0;
      for (const m of meshes) if (m.isEnabled()) n++;
      return n;
    },
    dispose(): void {
      flashlight?.dispose();
      root.dispose(false, false);
    },
  };
}
