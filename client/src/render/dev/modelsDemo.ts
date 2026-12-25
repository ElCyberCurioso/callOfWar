/**
 * Dev page: /dev/models.html — weapons gallery, avatars, first-person viewmodel and menu scene.
 */
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { AttachmentDef, AttachmentSlot, CamoDef, OperatorDef, WeaponDef } from '@zf/shared/types/content';
import { WEAPONS, ATTACHMENT_BY_ID, CAMOS, CAMO_BY_ID, OPERATORS, DEFAULT_COSMETICS, GLOVES } from '@zf/shared/content/index';
import { HITBOX_LAYOUTS } from '@zf/shared/sim/hitbox';
import { createGameEngine, type GameEngine } from '../../engine/gameEngine';
import { horizontalFovToVerticalRad, resolveGraphics, type GraphicsSettings } from '../../engine/graphicsSettings';
import { AssetManager } from '../../engine/assets';
import { createSky } from '../sky';
import { weaponModelIds } from '../weapon/baked';
import { buildWeaponMesh, type WeaponMesh } from '../weaponModel';
import { GeoBatch, tr } from '../geo';
import { addShadowCaster, setSceneShadowGenerator } from '../sceneRegistry';
import { PlayerAvatar, type AvatarState, type Relation } from '../avatar';
import { ViewModel, VIEWMODEL_LAYER, type ViewModelWeapon } from '../viewmodel';
import { CameraFx } from '../cameraFx';
import { MenuScene, type MenuSceneMode } from '../menuScene';

interface DemoMode {
  scene: Scene;
  update(dtMs: number): void;
  hint: string;
  stats?(): string;
  dispose(): void;
}

const canvas = document.getElementById('c') as HTMLCanvasElement;
const panel = document.getElementById('panel') as HTMLDivElement;
const statsEl = document.getElementById('stats') as HTMLDivElement;
const hintEl = document.getElementById('hint') as HTMLDivElement;

const params = new URLSearchParams(location.search);
let gfx: GraphicsSettings = resolveGraphics({ preset: (params.get('q') as GraphicsSettings['preset']) ?? 'high' });

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, parent: HTMLElement = panel): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  parent.appendChild(e);
  return e;
}

/** Studio lighting + environment used by the gallery modes. */
export function setupStudio(scene: Scene, assets: AssetManager): void {
  scene.clearColor = new Color4(0.075, 0.08, 0.088, 1);
  const sky = createSky(
    scene,
    {
      skyTop: '#2a3038',
      skyHorizon: '#6b6a62',
      fogColor: '#3a3d42',
      fogDensity: 0,
      ambientColor: '#4a4d52',
      ambientIntensity: 0.4,
      sunDir: { x: -0.5, y: 0.7, z: -0.4 },
      sunColor: '#ffd9a0',
      sunIntensity: 1,
      weather: 'none',
      night: false,
    },
    assets,
    60,
    { environment: true, stars: false },
  );
  sky.root.setEnabled(false);
  if (sky.envTexture) scene.environmentTexture = sky.envTexture;
  scene.environmentIntensity = 0.7;
  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.35;
  hemi.groundColor = new Color3(0.12, 0.11, 0.1);
  const key = new DirectionalLight('key', new Vector3(0.4, -0.7, 0.6), scene);
  key.intensity = 2.2;
  key.diffuse = new Color3(1, 0.93, 0.82);
  const rim = new DirectionalLight('rim', new Vector3(-0.5, -0.2, -0.8), scene);
  rim.intensity = 1.1;
  rim.diffuse = new Color3(0.7, 0.8, 1);
}

// ====================================================================== weapons gallery

function weaponsMode(ge: GameEngine): DemoMode {
  const scene = ge.createScene();
  const assets = new AssetManager(scene, gfx);
  setupStudio(scene, assets);
  const cam = new ArcRotateCamera('cam', -Math.PI / 2, Math.PI / 2.2, 1.6, new Vector3(0, 0, 0), scene);
  cam.minZ = 0.01;
  cam.wheelDeltaPercentage = 0.02;
  cam.lowerRadiusLimit = 0.2;
  cam.upperRadiusLimit = 12;
  cam.attachControl(canvas, true);
  ge.setScene(scene, cam);
  const floor = CreateGround('floor', { width: 30, height: 30 }, scene);
  floor.position.y = -1.6;
  floor.material = assets.material('dev:floor', { color: '#2b2d30', roughness: 0.9, pattern: 'concrete', tile: 4 });

  const COLS = 3;
  const sel: { idx: number; atts: Partial<Record<AttachmentSlot, string>>; camo: string; lod: 0 | 1; action: number; mag: number; spin: boolean } = {
    idx: 0,
    atts: {},
    camo: '',
    lod: 0,
    action: 0,
    mag: 0,
    spin: false,
  };
  const models: Array<WeaponMesh | null> = WEAPONS.map(() => null);
  const posOf = (i: number): Vector3 => new Vector3((i % COLS) * 1.45 - 1.45, 1.0 - Math.floor(i / COLS) * 0.42, 0);

  const build = (i: number, atts: AttachmentDef[], camo: CamoDef | null, lod: 0 | 1): void => {
    models[i]?.dispose();
    const def = WEAPONS[i] as WeaponDef;
    const wm = buildWeaponMesh(scene, def, atts, camo, assets, { lod });
    wm.root.position.copyFrom(posOf(i));
    wm.root.rotation.y = Math.PI / 2;
    models[i] = wm;
  };
  WEAPONS.forEach((_, i) => build(i, [], null, 0));

  // ---- UI
  el('h2', { textContent: 'Arma' });
  const wsel = el('select');
  WEAPONS.forEach((w, i) => el('option', { value: String(i), textContent: `${w.name} (${w.model.body})` }, wsel));
  const slotBox = el('div');
  el('h2', { textContent: 'Camuflaje' });
  const csel = el('select');
  el('option', { value: '', textContent: '(base)' }, csel);
  CAMOS.forEach((c) => el('option', { value: c.id, textContent: c.name }, csel));
  el('h2', { textContent: 'Opciones' });
  const lodBtn = el('button', { textContent: 'LOD 0' });
  const spinBtn = el('button', { textContent: 'Girar' });
  const allBtn = el('button', { textContent: 'Accesorios a todas' });
  el('label', { textContent: 'Acción (cerrojo/corredera)' });
  const actR = el('input', { type: 'range', min: '0', max: '1', step: '0.01', value: '0' });
  el('label', { textContent: 'Cargador (extraer)' });
  const magR = el('input', { type: 'range', min: '0', max: '1', step: '0.01', value: '0' });
  const info = el('pre');
  info.style.cssText = 'white-space:pre-wrap;font-size:11px;color:#9aa3a8';

  const currentAtts = (): AttachmentDef[] => Object.values(sel.atts).filter((x): x is string => !!x).map((id) => ATTACHMENT_BY_ID[id]).filter((x): x is AttachmentDef => !!x);
  const rebuildSel = (): void => {
    build(sel.idx, currentAtts(), sel.camo ? (CAMO_BY_ID[sel.camo] ?? null) : null, sel.lod);
    const wm = models[sel.idx];
    if (wm) info.textContent = `draw calls: ${wm.drawCalls()}\nreticle: ${wm.reticle}\naction: ${wm.actionKind}\nsight eye: ${wm.sight.position.toString()}`;
  };
  const fillSlots = (): void => {
    slotBox.innerHTML = '';
    const def = WEAPONS[sel.idx] as WeaponDef;
    for (const slot of def.attachmentSlots) {
      el('label', { textContent: slot }, slotBox);
      const s = el('select', {}, slotBox);
      el('option', { value: '', textContent: '—' }, s);
      for (const id of def.allowedAttachments) {
        const a = ATTACHMENT_BY_ID[id];
        if (a && a.slot === slot) el('option', { value: id, textContent: a.name }, s);
      }
      s.value = sel.atts[slot] ?? '';
      s.onchange = (): void => {
        sel.atts[slot] = s.value || undefined;
        rebuildSel();
      };
    }
  };
  const focus = (): void => {
    const p = posOf(sel.idx);
    cam.target = p.add(new Vector3(0.05, -0.02, 0));
    cam.alpha = -Math.PI / 2 + 0.12;
    cam.beta = 1.38;
    cam.radius = 1.75;
  };
  wsel.onchange = (): void => {
    sel.idx = Number(wsel.value);
    sel.atts = {};
    fillSlots();
    rebuildSel();
    focus();
  };
  csel.onchange = (): void => {
    sel.camo = csel.value;
    models[sel.idx]?.setCamo(sel.camo ? (CAMO_BY_ID[sel.camo] ?? null) : null);
  };
  lodBtn.onclick = (): void => {
    sel.lod = sel.lod === 0 ? 1 : 0;
    lodBtn.textContent = `LOD ${sel.lod}`;
    rebuildSel();
  };
  spinBtn.onclick = (): void => {
    sel.spin = !sel.spin;
    spinBtn.classList.toggle('on', sel.spin);
  };
  allBtn.onclick = (): void => {
    // random-ish full loadout on every weapon (stress / visual check)
    WEAPONS.forEach((def, i) => {
      const atts: AttachmentDef[] = [];
      for (const slot of def.attachmentSlots) {
        const ids = def.allowedAttachments.filter((id) => ATTACHMENT_BY_ID[id]?.slot === slot);
        const id = ids[(i + slot.length) % Math.max(1, ids.length)];
        const a = id ? ATTACHMENT_BY_ID[id] : undefined;
        if (a) atts.push(a);
      }
      build(i, atts, CAMOS[i % CAMOS.length] ?? null, 0);
    });
  };
  actR.oninput = (): void => models[sel.idx]?.setActionT(Number(actR.value));
  magR.oninput = (): void => {
    const t = Number(magR.value);
    models[sel.idx]?.setMagOffset(0, -t * 0.15, t * 0.02, t * 0.3);
  };
  fillSlots();
  rebuildSel();
  const q = params.get('w');
  if (q) {
    const i = WEAPONS.findIndex((w) => w.id === q);
    if (i >= 0) {
      wsel.value = String(i);
      wsel.onchange?.(new Event('change'));
      for (const a of fixedAtts) sel.atts[a.slot] = a.id;
      sel.camo = fixedCamo?.id ?? '';
      if (params.get('lod') === '1') sel.lod = 1;
      rebuildSel();
    }
    if (!params.has('proc'))
      void assets.loadModels(['rifle', ...weaponModelIds(q)], undefined, sel.lod === 1 ? 'lo' : 'hi').then(() => {
        rebuildSel();
        document.title = 'modelos listos';
      });
  } else {
    cam.target = new Vector3(0, -0.1, 0);
    cam.radius = 4.6;
  }
  return {
    scene,
    hint: 'Arrastrar: orbitar · Rueda: zoom',
    update(dt: number): void {
      if (sel.spin) {
        const wm = models[sel.idx];
        if (wm) wm.root.rotation.y += dt * 0.0006;
      }
    },
    dispose(): void {
      cam.detachControl();
      assets.dispose();
      scene.dispose();
    },
  };
}

// ====================================================================== shared helpers

/** `&att=id,id` and `&camo=id`: fixed attachments and camo for the captures. */
const fixedAtts = (params.get('att') ?? '').split(',').flatMap((id) => ATTACHMENT_BY_ID[id] ?? []);
const fixedCamo = CAMO_BY_ID[params.get('camo') ?? ''] ?? null;

function loadoutFor(def: WeaponDef, seed: number): AttachmentDef[] {
  const atts: AttachmentDef[] = [];
  for (const slot of def.attachmentSlots) {
    const ids = def.allowedAttachments.filter((id) => ATTACHMENT_BY_ID[id]?.slot === slot);
    if (ids.length === 0 || (seed + slot.length) % 3 === 0) continue;
    const id = ids[(seed * 7 + slot.length) % ids.length];
    const a = id ? ATTACHMENT_BY_ID[id] : undefined;
    if (a) atts.push(a);
  }
  return atts;
}

function enableShadows(scene: Scene): ShadowGenerator | null {
  const key = scene.getLightByName('key') as DirectionalLight | null;
  if (!key || gfx.shadows === 'off') return null;
  key.position = key.direction.scale(-12);
  const sg = new ShadowGenerator(gfx.shadows === 'high' ? 2048 : 1024, key);
  sg.usePercentageCloserFiltering = true;
  sg.bias = 0.001;
  sg.normalBias = 0.01;
  setSceneShadowGenerator(scene, sg);
  return sg;
}

// ====================================================================== avatars

type AnimName = 'mix' | 'idle' | 'walk' | 'run' | 'sprint' | 'strafe' | 'backpedal' | 'crouch' | 'crouchwalk' | 'prone' | 'crawl' | 'slide' | 'jump' | 'ads' | 'reload' | 'low';
const MIX: AnimName[] = ['idle', 'walk', 'sprint', 'strafe', 'crouchwalk', 'crawl', 'ads', 'reload'];

function avatarsMode(ge: GameEngine): DemoMode {
  const scene = ge.createScene();
  const assets = new AssetManager(scene, gfx);
  setupStudio(scene, assets);
  enableShadows(scene);
  const cam = new ArcRotateCamera('cam', -Math.PI / 2 - 0.25, 1.32, 9.5, new Vector3(0, 0.85, 0), scene);
  cam.minZ = 0.05;
  cam.wheelDeltaPercentage = 0.02;
  cam.lowerRadiusLimit = 0.6;
  cam.attachControl(canvas, true);
  ge.setScene(scene, cam);
  const floor = CreateGround('floor', { width: 40, height: 40 }, scene);
  floor.material = assets.material('dev:floor', { color: '#45474a', roughness: 0.9, pattern: 'concrete', tile: 3 });
  floor.receiveShadows = true;

  const opts = { anim: (params.get('anim') as AnimName | null) ?? 'mix', rel: 'enemy' as Relation, hl: false, lod: 0 as 0 | 1, hit: false, pitch: 0, turn: 0 };
  const avatars: { av: PlayerAvatar; st: AvatarState; x: number; boxes: TransformNode[]; anim: AnimName }[] = [];
  const wire = new StandardMaterial('dev:wire', scene);
  wire.wireframe = true;
  wire.emissiveColor = new Color3(1, 0.75, 0.2);
  wire.disableLighting = true;
  const buildBoxes = (): TransformNode[] =>
    HITBOX_LAYOUTS.map((layout, si) => {
      const n = new TransformNode(`hb${si}`, scene);
      for (const b of layout.boxes) {
        const m = CreateBox('hb', { width: b.max.x - b.min.x, height: b.max.y - b.min.y, depth: b.max.z - b.min.z }, scene);
        m.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
        m.material = wire;
        m.isPickable = false;
        m.parent = n;
      }
      n.setEnabled(false);
      return n;
    });
  OPERATORS.forEach((op, i) => {
    const cos = { ...DEFAULT_COSMETICS, operator: op.id };
    const av = new PlayerAvatar(scene, assets, cos, op, opts.rel, { lod: opts.lod });
    const def = WEAPONS[(i * 5 + 1) % WEAPONS.length] as WeaponDef;
    av.setWeapon(def, loadoutFor(def, i), CAMOS[i % CAMOS.length] ?? null);
    const x = (i - 3.5) * 1.25;
    const st: AvatarState = {
      pos: { x, y: 0, z: 0 }, yaw: Math.PI, pitch: 0, stance: 0, speed: 0, localVel: { fwd: 0, right: 0 },
      sprinting: false, sliding: false, airborne: false, ads: false, reloading: false, alive: true, visible: true,
    };
    avatars.push({ av, st, x, boxes: buildBoxes(), anim: 'idle' });
  });
  if (!params.has('proc'))
    void assets.loadModels(['soldier', 'rifle']).then(() => {
      avatars.forEach((a, i) => a.av.setCosmetics({ ...DEFAULT_COSMETICS, operator: OPERATORS[i]!.id }, OPERATORS[i]!));
      document.title = 'modelos listos';
    });

  el('h2', { textContent: 'Animación' });
  const asel = el('select');
  for (const a of ['mix', 'idle', 'walk', 'run', 'sprint', 'strafe', 'backpedal', 'crouch', 'crouchwalk', 'prone', 'crawl', 'slide', 'jump', 'ads', 'reload', 'low'] as AnimName[]) el('option', { value: a, textContent: a }, asel);
  asel.value = opts.anim;
  asel.onchange = (): void => {
    opts.anim = asel.value as AnimName;
  };
  el('label', { textContent: 'Pitch (apuntado)' });
  const pr = el('input', { type: 'range', min: '-1.2', max: '1.2', step: '0.01', value: '0' });
  pr.oninput = (): void => {
    opts.pitch = Number(pr.value);
  };
  el('label', { textContent: 'Giro' });
  const yr = el('input', { type: 'range', min: '-3.14', max: '3.14', step: '0.01', value: '0' });
  yr.oninput = (): void => {
    opts.turn = Number(yr.value);
  };
  el('h2', { textContent: 'Relación / LOD' });
  for (const r of ['self', 'ally', 'enemy'] as Relation[]) {
    const b = el('button', { textContent: r });
    b.onclick = (): void => {
      opts.rel = r;
      for (const a of avatars) a.av.setRelation(r);
    };
  }
  const hlB = el('button', { textContent: 'Resaltar' });
  hlB.onclick = (): void => {
    opts.hl = !opts.hl;
    hlB.classList.toggle('on', opts.hl);
    for (const a of avatars) a.av.setHighlighted(opts.hl);
  };
  const lodB = el('button', { textContent: 'LOD 0' });
  lodB.onclick = (): void => {
    opts.lod = opts.lod ? 0 : 1;
    lodB.textContent = `LOD ${opts.lod}`;
    for (const a of avatars) a.av.setLod(opts.lod);
  };
  const hbB = el('button', { textContent: 'Hitboxes' });
  hbB.onclick = (): void => {
    opts.hit = !opts.hit;
    hbB.classList.toggle('on', opts.hit);
  };
  el('h2', { textContent: 'Eventos' });
  const fireB = el('button', { textContent: 'Disparar' });
  fireB.onclick = (): void => {
    for (const a of avatars) a.av.fire();
  };
  const dieB = el('button', { textContent: 'Morir' });
  dieB.onclick = (): void => {
    for (const a of avatars) {
      const ang = Math.random() * Math.PI * 2;
      a.av.die({ x: Math.sin(ang), y: 0, z: Math.cos(ang) });
      a.st.alive = false;
    }
  };
  const reviveB = el('button', { textContent: 'Revivir' });
  reviveB.onclick = (): void => {
    for (const a of avatars) a.st.alive = true;
  };
  const inspB = el('button', { textContent: 'Inspeccionar' });
  inspB.onclick = (): void => {
    for (const a of avatars) a.av.playGesture('inspect');
  };
  const info = el('pre');
  info.style.cssText = 'white-space:pre-wrap;font-size:11px;color:#9aa3a8';

  let t = 0;
  const apply = (a: (typeof avatars)[number], anim: AnimName): void => {
    const st = a.st;
    st.stance = 0;
    st.speed = 0;
    st.localVel.fwd = 0;
    st.localVel.right = 0;
    st.sprinting = st.sliding = st.airborne = st.ads = st.reloading = false;
    st.lowReady = 0;
    st.pos.y = 0;
    switch (anim) {
      case 'walk':
        st.speed = 2.6;
        st.localVel.fwd = 2.6;
        break;
      case 'run':
        st.speed = 5.2;
        st.localVel.fwd = 5.2;
        break;
      case 'sprint':
        st.speed = 7.6;
        st.localVel.fwd = 7.6;
        st.sprinting = true;
        break;
      case 'strafe':
        st.speed = 4;
        st.localVel.right = Math.sin(t * 0.6) > 0 ? 4 : -4;
        break;
      case 'backpedal':
        st.speed = 3;
        st.localVel.fwd = -3;
        break;
      case 'crouch':
        st.stance = 1;
        break;
      case 'crouchwalk':
        st.stance = 1;
        st.speed = 2.2;
        st.localVel.fwd = 2.2;
        break;
      case 'prone':
        st.stance = 2;
        break;
      case 'crawl':
        st.stance = 2;
        st.speed = 0.9;
        st.localVel.fwd = 0.9;
        break;
      case 'slide':
        st.stance = 1;
        st.sliding = true;
        st.speed = 7;
        st.localVel.fwd = 7;
        break;
      case 'jump': {
        const ph = (t % 1.3) / 1.3;
        st.airborne = ph < 0.55;
        st.pos.y = st.airborne ? Math.sin((ph / 0.55) * Math.PI) * 0.55 : 0;
        break;
      }
      case 'ads':
        st.ads = true;
        break;
      case 'reload':
        st.reloading = true;
        break;
      case 'low':
        st.lowReady = 1;
        break;
      default:
        break;
    }
  };
  return {
    scene,
    hint: 'Arrastrar: orbitar · Rueda: zoom\nanim=? en la URL',
    update(dt: number): void {
      t += dt / 1000;
      avatars.forEach((a, i) => {
        const anim = opts.anim === 'mix' ? (MIX[i] as AnimName) : opts.anim;
        apply(a, anim);
        a.st.pitch = opts.pitch;
        a.st.yaw = Math.PI + opts.turn;
        a.st.pos.x = a.x;
        a.av.update(dt, a.st);
        a.boxes.forEach((b, si) => {
          b.setEnabled(opts.hit && si === a.st.stance && a.st.alive);
          b.position.set(a.st.pos.x, 0, a.st.pos.z);
          b.rotation.y = a.st.yaw;
        });
      });
      const a0 = avatars[0];
      if (a0) info.textContent = `draw calls/avatar: ${a0.av.drawCalls()} (cuerpo ${a0.av.drawCalls() - (a0.av.weapon?.drawCalls() ?? 0)} + arma ${a0.av.weapon?.drawCalls() ?? 0})\nLOD ${a0.av.currentLod}`;
    },
    dispose(): void {
      cam.detachControl();
      for (const a of avatars) a.av.dispose();
      setSceneShadowGenerator(scene, null);
      assets.dispose();
      scene.dispose();
    },
  };
}

// ====================================================================== first-person viewmodel

function viewmodelMode(ge: GameEngine): DemoMode {
  const scene = ge.createScene();
  const assets = new AssetManager(scene, gfx);
  setupStudio(scene, assets);
  enableShadows(scene);
  const cam = new FreeCamera('fp', new Vector3(0, 1.62, -4), scene, false);
  cam.inputs.clear();
  cam.minZ = 0.05;
  cam.maxZ = 200;
  ge.setScene(scene, cam);

  // ---- test room
  const room = new GeoBatch(assets.uvScaleOf('dev:wall'));
  const wallMat = assets.material('dev:wall', { color: '#5d6166', roughness: 0.8, metallic: 0.1, pattern: 'panel', tile: 2 });
  room.box(tr(0, 2, 8), 16, 4, 0.3);
  room.box(tr(-8, 2, 0), 0.3, 4, 16);
  room.box(tr(8, 2, 0), 0.3, 4, 16);
  room.box(tr(0, 2, -8), 16, 4, 0.3);
  room.box(tr(-2.5, 1.5, 1.5), 3, 3, 0.25);
  room.box(tr(2.8, 0.5, -1.2), 1, 1, 1);
  room.box(tr(3.2, 0.5, 2.5), 1.2, 1, 1.2);
  room.box(tr(-4, 0.6, -2), 0.8, 1.2, 2.5);
  const rm = room.build('dev:room', scene, wallMat, null);
  if (rm) {
    rm.receiveShadows = true;
    addShadowCaster(scene, rm);
  }
  const floor = CreateGround('floor', { width: 16, height: 16 }, scene);
  floor.material = assets.material('dev:floor2', { color: '#4a4c4f', roughness: 0.9, pattern: 'tiles', tile: 1 });
  floor.receiveShadows = true;

  // enemy dummies (third person next to first person)
  const dummies = [0, 1].map((i) => {
    const op = OPERATORS[(i * 3 + 2) % OPERATORS.length] as OperatorDef;
    const av = new PlayerAvatar(scene, assets, { ...DEFAULT_COSMETICS, operator: op.id }, op, 'enemy');
    const def = WEAPONS[i ? 9 : 0] as WeaponDef;
    av.setWeapon(def, loadoutFor(def, i + 2), null);
    return av;
  });

  // ---- viewmodel
  const vm = new ViewModel(scene, cam, assets, gfx);
  const fx = new CameraFx({ seed: 11, baseFovDeg: gfx.fov, reduceMotion: gfx.reduceMotion });
  const pick = { p: Number(params.get('p') ?? 0), s: WEAPONS.findIndex((w) => w.slot === 'secondary'), seed: 1, camo: '' };
  if (pick.s < 0) pick.s = 13;
  const specOf = (i: number, withAtts: boolean): ViewModelWeapon => {
    const def = WEAPONS[i] as WeaponDef;
    return { def, attachments: withAtts ? loadoutFor(def, pick.seed) : fixedAtts.filter((a) => def.allowedAttachments.includes(a.id)), camo: pick.camo ? (CAMO_BY_ID[pick.camo] ?? null) : fixedCamo };
  };
  let withAtts = params.get('atts') === '1';
  const applyWeapons = (): void => vm.setWeapons(specOf(pick.p, withAtts), specOf(pick.s, withAtts));
  applyWeapons();
  if (!params.has('proc'))
    void assets.loadModels(['soldier', 'rifle', 'arms', 'fpanim', ...weaponModelIds(WEAPONS[pick.p]!.id), ...weaponModelIds(WEAPONS[pick.s]!.id)]).then(() => {
      vm.setSleeves(OPERATORS[0]!.uniform, OPERATORS[0]!.accent);
      vm.setWeapons(null, null); // same weapons: rebuild them with the model
      applyWeapons();
      document.title = 'modelos listos';
    });

  // muzzle flash (dev only) + world tracer to validate FOV-corrected muzzle positions
  const flashMat = assets.effectMaterial('dev:flash', assets.sprite('flare', 64), new Color3(1, 0.72, 0.4), { additive: true });
  const flash = CreatePlane('dev:flash', { size: 0.16 }, scene);
  flash.material = flashMat;
  flash.layerMask = VIEWMODEL_LAYER;
  flash.billboardMode = 7;
  flash.setEnabled(false);
  const tracerMat = assets.effectMaterial('dev:tracer', null, new Color3(1, 0.8, 0.5), { additive: true, alpha: 0.9 });
  const tracer = CreateCylinder('dev:tracer', { height: 1, diameter: 0.012, tessellation: 4 }, scene);
  tracer.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0).multiply(Matrix.RotationX(Math.PI / 2)));
  tracer.material = tracerMat;
  tracer.setEnabled(false);
  let flashT = 0;
  vm.onShot = (e): void => {
    flash.parent = e.muzzleNode;
    flash.position.set(0, 0, 0.03);
    flash.setEnabled(!e.suppressed);
    tracer.position.copyFrom(e.pos);
    tracer.lookAt(e.pos.add(e.dir));
    tracer.scaling.z = 25;
    tracer.setEnabled(true);
    flashT = 0.05;
  };

  // ---- input
  const keys = new Set<string>();
  let lmb = false;
  let rmb = false;
  let locked = false;
  let dYaw = 0;
  let dPitch = 0;
  const onMove = (e: MouseEvent): void => {
    if (!locked) return;
    dYaw += e.movementX * 0.0022;
    dPitch -= e.movementY * 0.0022;
  };
  const onDown = (e: MouseEvent): void => {
    if (!locked) {
      void canvas.requestPointerLock();
      return;
    }
    if (e.button === 0) {
      lmb = true;
      semiShot = true;
    }
    if (e.button === 2) rmb = true;
  };
  const onUp = (e: MouseEvent): void => {
    if (e.button === 0) lmb = false;
    if (e.button === 2) rmb = false;
  };
  const onCtx = (e: Event): void => e.preventDefault();
  const onLock = (): void => {
    locked = document.pointerLockElement === canvas;
  };
  const S = {
    yaw: 0, pitch: 0, pos: new Vector3(0, 0, -4), vy: 0, eye: 1.62, stance: 0 as 0 | 1 | 2, slot: 0 as 0 | 1,
    ads: 0, reloadT: null as number | null, reloadEmpty: false, switchT: null as number | null, inspectT: null as number | null,
    meleeT: null as number | null, throwT: null as number | null, ammo: [0, 0], cooldown: 0, slideT: 0, speed: 0, airborne: false, landed: 0,
  };
  let semiShot = false;
  const onKey = (e: KeyboardEvent): void => {
    keys.add(e.code);
    const def = (S.slot ? specOf(pick.s, false) : specOf(pick.p, false)).def;
    switch (e.code) {
      case 'Digit1':
      case 'Digit2': {
        const ns = e.code === 'Digit1' ? 0 : 1;
        if (ns !== S.slot) {
          S.slot = ns as 0 | 1;
          S.switchT = 0;
          S.reloadT = null;
        }
        break;
      }
      case 'KeyR':
        if (S.reloadT === null && (S.ammo[S.slot] ?? 0) < def.stats.magSize) {
          S.reloadEmpty = (S.ammo[S.slot] ?? 0) === 0;
          S.reloadT = 0;
        }
        break;
      case 'KeyX':
        S.inspectT = 0;
        break;
      case 'KeyV':
        S.meleeT = 0;
        break;
      case 'KeyG':
        S.throwT = 0;
        break;
      case 'KeyC':
        if (S.speed > 6 && !S.airborne) S.slideT = 0.75;
        else S.stance = S.stance === 1 ? 0 : 1;
        break;
      case 'KeyZ':
        S.stance = S.stance === 2 ? 0 : 2;
        break;
      case 'Space':
        if (!S.airborne && S.stance === 0) S.vy = 4.8;
        if (S.stance !== 0) S.stance = 0;
        break;
      default:
        break;
    }
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    keys.delete(e.code);
  };
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mousedown', onDown);
  window.addEventListener('mouseup', onUp);
  canvas.addEventListener('contextmenu', onCtx);
  document.addEventListener('pointerlockchange', onLock);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  const cross = document.getElementById('cross') as HTMLDivElement;
  cross.style.display = 'block';
  const scope = document.createElement('div');
  scope.style.cssText = 'position:fixed;inset:0;pointer-events:none;display:none;background:radial-gradient(circle at 50% 50%, transparent 0 28vh, #000 28.3vh);';
  const scopeLine = document.createElement('div');
  scopeLine.style.cssText = 'position:absolute;left:50%;top:22vh;bottom:22vh;width:1px;background:#111';
  const scopeLine2 = document.createElement('div');
  scopeLine2.style.cssText = 'position:absolute;top:50%;left:calc(50% - 28vh);right:calc(50% - 28vh);height:1px;background:#111';
  scope.append(scopeLine, scopeLine2);
  document.body.appendChild(scope);

  // ---- panel
  el('h2', { textContent: 'Primaria / secundaria' });
  const psel = el('select');
  const ssel = el('select');
  WEAPONS.forEach((w, i) => {
    el('option', { value: String(i), textContent: w.name }, psel);
    el('option', { value: String(i), textContent: w.name }, ssel);
  });
  psel.value = String(pick.p);
  ssel.value = String(pick.s);
  psel.onchange = (): void => {
    pick.p = Number(psel.value);
    applyWeapons();
  };
  ssel.onchange = (): void => {
    pick.s = Number(ssel.value);
    applyWeapons();
  };
  const attB = el('button', { textContent: 'Accesorios' });
  attB.classList.toggle('on', withAtts);
  attB.onclick = (): void => {
    withAtts = !withAtts;
    pick.seed++;
    attB.classList.toggle('on', withAtts);
    applyWeapons();
  };
  const csel = el('select');
  el('option', { value: '', textContent: '(camo base)' }, csel);
  CAMOS.forEach((c) => el('option', { value: c.id, textContent: c.name }, csel));
  csel.onchange = (): void => {
    pick.camo = csel.value;
    applyWeapons();
  };
  el('h2', { textContent: 'Brazos' });
  const gsel = el('select');
  GLOVES.forEach((g) => el('option', { value: g.color, textContent: `Guantes ${g.name}` }, gsel));
  gsel.onchange = (): void => vm.setGloves(gsel.value);
  const usel = el('select');
  OPERATORS.forEach((o) => el('option', { value: o.uniform, textContent: `Mangas ${o.name}` }, usel));
  usel.onchange = (): void => vm.setSleeves(usel.value);
  el('label', { textContent: 'FOV viewmodel' });
  const vf = el('input', { type: 'range', min: '50', max: '90', step: '1', value: String(gfx.viewmodelFov) });
  vf.oninput = (): void => vm.setFov(Number(vf.value));
  el('label', { textContent: 'FOV mundo' });
  const wf = el('input', { type: 'range', min: '60', max: '110', step: '1', value: String(gfx.fov) });
  wf.oninput = (): void => fx.setBaseFov(Number(wf.value));
  const rmB = el('button', { textContent: 'Reducir movimiento' });
  rmB.onclick = (): void => {
    fx.setReduceMotion(!fx.reduceMotion);
    rmB.classList.toggle('on', fx.reduceMotion);
  };
  const shakeB = el('button', { textContent: 'Explosión (shake)' });
  shakeB.onclick = (): void => fx.shake.add(0.7);
  const hitB = el('button', { textContent: 'Impacto' });
  hitB.onclick = (): void => fx.flinch.hit(Math.random() * Math.PI * 2, 0.5);
  const info = el('pre');
  info.style.cssText = 'white-space:pre-wrap;font-size:11px;color:#9aa3a8';

  const fwd = new Vector3();
  const right = new Vector3();
  let t = 0;
  // automation hooks for visual checks (dev only)
  (window as unknown as { __vmDemo: unknown }).__vmDemo = {
    vm,
    S,
    fx,
    press: (code: string): void => onKey(new KeyboardEvent('keydown', { code })),
    setRmb: (b: boolean): void => {
      rmb = b;
    },
    setLmb: (b: boolean): void => {
      lmb = b;
      semiShot = b;
    },
    look: (yaw: number, pitch: number): void => {
      dYaw += yaw;
      dPitch += pitch;
    },
  };
  return {
    scene,
    hint: 'Clic: capturar ratón · WASD · Shift sprint · Espacio salto · C agachar/deslizar · Z tumbado\n1/2 arma · LMB disparo · RMB apuntar · R recargar · X inspeccionar · V cuerpo a cuerpo · G granada',
    stats: (): string => `viewmodel draw calls ${vm.drawCalls()}`,
    update(dtMs: number): void {
      const dt = Math.min(0.1, dtMs / 1000);
      t += dt;
      const spec = S.slot ? specOf(pick.s, false) : specOf(pick.p, false);
      const def = spec.def;
      // ammo init
      if (S.ammo[0] === 0 && S.ammo[1] === 0 && t < 0.2) S.ammo = [specOf(pick.p, false).def.stats.magSize, specOf(pick.s, false).def.stats.magSize];
      // look
      S.yaw += dYaw;
      S.pitch = Math.max(-1.45, Math.min(1.45, S.pitch + dPitch));
      const lookYaw = dYaw;
      const lookPitch = dPitch;
      dYaw = dPitch = 0;
      // move
      fwd.set(Math.sin(S.yaw), 0, Math.cos(S.yaw));
      right.set(Math.cos(S.yaw), 0, -Math.sin(S.yaw));
      let mx = 0;
      let mz = 0;
      if (keys.has('KeyW')) mz += 1;
      if (keys.has('KeyS')) mz -= 1;
      if (keys.has('KeyD')) mx += 1;
      if (keys.has('KeyA')) mx -= 1;
      const busy = S.reloadT !== null || S.meleeT !== null || S.throwT !== null;
      const sprint = keys.has('ShiftLeft') && mz > 0 && S.stance === 0 && S.ads < 0.1 && !busy;
      let speed = 5.2 * (sprint ? 1.45 : S.stance === 1 ? 0.55 : S.stance === 2 ? 0.2 : 1) * (1 - S.ads * 0.35);
      if (S.slideT > 0) {
        S.slideT -= dt;
        speed = 7.5 * Math.max(0.3, S.slideT / 0.75);
        mz = 1;
        mx = 0;
      }
      const len = Math.hypot(mx, mz);
      const vx = len > 0 ? (fwd.x * mz + right.x * mx) / len * speed : 0;
      const vz = len > 0 ? (fwd.z * mz + right.z * mx) / len * speed : 0;
      S.pos.x = Math.max(-7.5, Math.min(7.5, S.pos.x + vx * dt));
      S.pos.z = Math.max(-7.5, Math.min(7.5, S.pos.z + vz * dt));
      S.speed = len > 0 ? speed : 0;
      // vertical
      S.vy -= 13 * dt;
      S.pos.y += S.vy * dt;
      let landed = 0;
      if (S.pos.y <= 0) {
        if (S.airborne) landed = -S.vy;
        S.pos.y = 0;
        S.vy = 0;
        S.airborne = false;
      } else S.airborne = true;
      if (landed > 0) fx.landing.land(landed);
      const eyeT = S.slideT > 0 ? 0.95 : S.stance === 0 ? 1.62 : S.stance === 1 ? 1.05 : 0.42;
      S.eye += (eyeT - S.eye) * (1 - Math.exp(-12 * dt));
      // timers
      if (S.switchT !== null) {
        S.switchT += dtMs / def.stats.switchMs;
        if (S.switchT >= 1) S.switchT = null;
      }
      if (S.reloadT !== null) {
        S.reloadT += dtMs / (S.reloadEmpty ? def.stats.reloadEmptyMs : def.stats.reloadMs);
        if (S.reloadT >= 1) {
          S.reloadT = null;
          S.ammo[S.slot] = def.stats.magSize;
        }
      }
      for (const k of ['inspectT', 'meleeT', 'throwT'] as const) {
        const v = S[k];
        if (v !== null) {
          const dur = k === 'inspectT' ? 3.4 : k === 'meleeT' ? 0.75 : 1.1;
          const nv = v + dt / dur;
          S[k] = nv >= 1 ? null : nv;
        }
      }
      if (lmb || rmb || sprint) S.inspectT = null;
      // ads
      const wantAds = rmb && !sprint && S.reloadT === null && S.switchT === null && S.meleeT === null && S.throwT === null;
      S.ads = Math.max(0, Math.min(1, S.ads + (wantAds ? 1 : -1) * (dtMs / def.stats.adsMs)));
      // fire
      S.cooldown -= dtMs;
      const canFire = !sprint && S.reloadT === null && S.switchT === null && S.meleeT === null && S.throwT === null && S.slideT <= 0;
      const auto = def.fireMode === 'auto';
      if (canFire && lmb && (auto || semiShot) && S.cooldown <= 0) {
        if ((S.ammo[S.slot] ?? 0) > 0) {
          S.ammo[S.slot] = (S.ammo[S.slot] ?? 1) - 1;
          S.cooldown = 60000 / def.stats.rpm;
          vm.fire(1);
          fx.recoil.kick(def.stats, S.ads > 0.5 ? 0.7 : 1);
        } else if (S.reloadT === null) {
          S.reloadEmpty = true;
          S.reloadT = 0;
        }
        semiShot = false;
      }
      // camera fx
      const ads = vm.getAdsInfo();
      const o = fx.update(dtMs, {
        adsT: S.ads,
        adsZoom: def.stats.adsZoom,
        opticZoom: ads.opticZoom,
        sprinting: sprint,
        speed: S.speed,
        grounded: !S.airborne,
        crouched: S.stance === 1,
      });
      cam.rotation.set(-(S.pitch + o.pitch), S.yaw + o.yaw, o.roll);
      cam.position.set(S.pos.x + right.x * o.x, S.pos.y + S.eye + o.y, S.pos.z + right.z * o.x);
      cam.fov = horizontalFovToVerticalRad(o.fovDeg);
      // viewmodel
      vm.update(dtMs, {
        activeSlot: S.slot,
        adsT: S.ads,
        moveSpeed: S.speed,
        sprinting: sprint,
        sliding: S.slideT > 0,
        crouched: S.stance === 1,
        prone: S.stance === 2,
        airborne: S.airborne,
        landed,
        reloadT: S.reloadT,
        reloadEmpty: S.reloadEmpty,
        switchT: S.switchT,
        inspectT: S.inspectT,
        meleeT: S.meleeT,
        throwT: S.throwT,
        lookDeltaYaw: lookYaw,
        lookDeltaPitch: lookPitch,
        reduceMotion: fx.reduceMotion,
        hidden: false,
      });
      scope.style.display = ads.scopeOverlay ? 'block' : 'none';
      cross.style.display = S.ads > 0.3 ? 'none' : 'block';
      if (flashT > 0) {
        flashT -= dt;
        if (flashT <= 0) {
          flash.setEnabled(false);
          tracer.setEnabled(false);
        }
      }
      // dummies
      dummies.forEach((av, i) => {
        const a = t * 0.5 + i * 3;
        const moving = i === 1;
        const st: AvatarState = {
          pos: moving ? { x: Math.cos(a) * 3, y: 0, z: 4 + Math.sin(a) * 2 } : { x: -3, y: 0, z: 5 },
          yaw: moving ? Math.atan2(-Math.sin(a) * 3, Math.cos(a) * 2) : Math.PI - 0.4,
          pitch: 0, stance: 0, speed: moving ? 2.8 : 0, localVel: { fwd: moving ? 2.8 : 0, right: 0 },
          sprinting: false, sliding: false, airborne: false, ads: !moving, reloading: false, alive: true, visible: true,
        };
        av.update(dtMs, st);
      });
      const w = vm.weapon;
      info.textContent = `${def.name}  ${S.ammo[S.slot]}/${def.stats.magSize}\naction ${w?.actionKind}  reticle ${w?.reticle}\nVM draw calls ${vm.drawCalls()}\nfov ${o.fovDeg.toFixed(1)}`;
    },
    dispose(): void {
      canvas.removeEventListener('mousemove', onMove);
      canvas.removeEventListener('mousedown', onDown);
      window.removeEventListener('mouseup', onUp);
      canvas.removeEventListener('contextmenu', onCtx);
      document.removeEventListener('pointerlockchange', onLock);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      if (document.pointerLockElement) document.exitPointerLock();
      cross.style.display = 'none';
      scope.remove();
      vm.dispose();
      for (const d of dummies) d.dispose();
      setSceneShadowGenerator(scene, null);
      assets.dispose();
      scene.dispose();
    },
  };
}

// ====================================================================== menu scene preview

function menuMode(ge: GameEngine): DemoMode {
  const menu = new MenuScene(ge, canvas, { autoRun: false });
  ge.setScene(menu.scene, menu.camera);
  const off = menu.attachInput(canvas);
  el('h2', { textContent: 'Modo' });
  for (const m of ['background', 'operator', 'weapon'] as MenuSceneMode[]) {
    const b = el('button', { textContent: m });
    b.onclick = (): void => menu.setMode(m);
  }
  el('h2', { textContent: 'Operador' });
  const osel = el('select');
  OPERATORS.forEach((o) => el('option', { value: o.id, textContent: o.name }, osel));
  osel.onchange = (): void => menu.setOperator({ ...DEFAULT_COSMETICS, operator: osel.value });
  el('h2', { textContent: 'Arma' });
  const wsel = el('select');
  WEAPONS.forEach((w, i) => el('option', { value: String(i), textContent: w.name }, wsel));
  const csel = el('select');
  el('option', { value: '', textContent: '(camo base)' }, csel);
  CAMOS.forEach((c) => el('option', { value: c.id, textContent: c.name }, csel));
  let seed = 0;
  let atts = false;
  const apply = (): void => {
    const def = WEAPONS[Number(wsel.value)] as WeaponDef;
    menu.setWeapon({ weaponId: def.id, attachments: atts ? loadoutFor(def, seed).map((a) => a.id) : [], camo: csel.value });
  };
  wsel.onchange = apply;
  csel.onchange = apply;
  const ab = el('button', { textContent: 'Accesorios' });
  ab.onclick = (): void => {
    atts = !atts;
    seed++;
    ab.classList.toggle('on', atts);
    apply();
  };
  el('h2', { textContent: 'Resaltar ranura' });
  const ssel = el('select');
  for (const s of ['', 'optic', 'muzzle', 'barrel', 'grip', 'magazine', 'stock', 'extra']) el('option', { value: s, textContent: s || '—' }, ssel);
  ssel.onchange = (): void => menu.highlightAttachmentSlot(ssel.value || null);
  const startMode = params.get('menu') as MenuSceneMode | null;
  if (startMode) menu.setMode(startMode);
  return {
    scene: menu.scene,
    hint: 'Arrastrar: girar operador / orbitar arma · Rueda: zoom (modo arma)',
    update: (dt: number): void => menu.update(dt),
    dispose(): void {
      off();
      menu.dispose();
    },
  };
}

// ====================================================================== boot

async function main(): Promise<void> {
  const ge = await createGameEngine(canvas, gfx);
  ge.start();
  const modes: Record<string, (ge: GameEngine) => DemoMode> = {
    weapons: weaponsMode,
    avatars: avatarsMode,
    viewmodel: viewmodelMode,
    menu: menuMode,
  };
  let current: DemoMode | null = null;
  const tabBar = el('div');
  const body = el('div');
  const setMode = (name: string): void => {
    current?.dispose();
    current = null;
    body.innerHTML = '';
    const prevParent = panel;
    // mode builders append to `panel`; temporarily redirect by swapping children afterwards
    const before = panel.childElementCount;
    current = (modes[name] ?? weaponsMode)(ge);
    // move newly appended controls into the body container
    while (panel.childElementCount > before) {
      const node = panel.children[before];
      if (!node) break;
      body.appendChild(node);
    }
    void prevParent;
    hintEl.textContent = current.hint;
    for (const b of tabBar.querySelectorAll('button')) b.classList.toggle('on', b.textContent === name);
    const url = new URL(location.href);
    url.searchParams.set('mode', name);
    history.replaceState(null, '', url);
  };
  for (const name of Object.keys(modes)) {
    const b = el('button', { textContent: name }, tabBar);
    b.onclick = (): void => setMode(name);
  }
  ge.setFrameCallback((dt) => current?.update(dt));
  setInterval(() => {
    const s = ge.getStats();
    statsEl.textContent = `fps ${s.fps.toFixed(0)}  frame ${s.frameMs.toFixed(1)}ms\ndraw calls ${s.drawCalls}\nactive meshes ${s.activeMeshes}\ntex ${s.textureMemoryMB?.toFixed(0) ?? '?'} MB  ${ge.backend}${current?.stats ? '\n' + current.stats() : ''}`;
  }, 400);
  setMode(params.get('mode') ?? 'weapons');
  (window as unknown as { __demo: unknown }).__demo = { ge, setMode, get mode() { return current; }, setGfx: (g: Partial<GraphicsSettings>) => { gfx = resolveGraphics({ ...gfx, ...g }); ge.setGraphics(gfx); } };
}

void main();
