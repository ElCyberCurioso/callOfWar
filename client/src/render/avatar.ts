/**
 * PlayerAvatar — third-person soldier built from parts on a code skeleton (TransformNode
 * hierarchy linked to a Babylon Skeleton; one skinned mesh per material → ≈7–8 draw calls for the
 * body + 4–6 for the weapon).
 *
 * Proportions follow shared/src/sim/hitbox.ts: standing 1.8 m (eyes 1.62), crouch 1.2 (eyes 1.05),
 * prone 0.6 lying along +Z (head forward, legs towards -Z).
 *
 *   const av = new PlayerAvatar(scene, assets, cosmetics, OPERATOR_BY_ID[cosmetics.operator], 'enemy');
 *   av.setWeapon(def, attachments, camo);
 *   // every frame:
 *   av.update(dtMs, state);
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/core/Rendering/outlineRenderer';
import type { AttachmentDef, CamoDef, OperatorDef, PlayerCosmetics, WeaponDef } from '@zf/shared/types/content';
import type { Vec3 } from '@zf/shared/types/math';
import type { AssetManager } from '../engine/assets';
import { hexColor } from '../engine/assets';
import { addShadowCaster } from './sceneRegistry';
import { Rig } from './avatar/rig';
import { SOLDIER_BONES, SOLDIER_BOUNDS, buildSoldierParts, soldierModel, UPPER_ARM_LEN, FORE_ARM_LEN, THIGH_LEN, SHIN_LEN } from './avatar/body';
import { CH, sampleClip, type BakedSoldier } from './avatar/baked';
import { B, Gestures, type GestureKind, type HandGoal } from './avatar/gestures';
import { HandProp } from './avatar/handProp';
import { avatarMaterials, relationMat, resolveLook, RELATION_COLORS, type AvatarMaterials, type Relation, type ResolvedLook } from './avatar/amat';
import { solveTwoBone, quatRotX } from '../animation/ik';
import { Spring } from '../animation/spring';
import { clamp, clamp01, damp, easeInQuad, lerp, smoothstep, window01, sinNoise } from '../animation/easing';
import { awaitWeaponModel } from './weapon/baked';
import { buildWeaponMesh, type WeaponMesh } from './weaponModel';

export type { Relation } from './avatar/amat';

export interface AvatarState {
  /** Feet position (world, m). */
  pos: Vec3;
  /** Body/aim yaw (rad, 0 = +Z). */
  yaw: number;
  /** Aim pitch (rad, + = up). */
  pitch: number;
  stance: 0 | 1 | 2;
  /** Horizontal speed (m/s). */
  speed: number;
  /** Velocity in the avatar's local frame (m/s): fwd along yaw, right along +X. */
  localVel: { fwd: number; right: number };
  sprinting: boolean;
  sliding: boolean;
  airborne: boolean;
  ads: boolean;
  reloading: boolean;
  alive: boolean;
  visible: boolean;
  /** Optional 0..1: weapon lowered (menus, safe zones). */
  lowReady?: number;
  /** Optional `PF` flags of the simulation: what the hands are doing (changing weapon, throwing, calling a streak…). */
  flags?: number;
  /** Optional current hull height (m) for exact stance transitions (1.8 / 1.2 / 0.6). */
  height?: number;
}

export interface PlayerAvatarOptions {
  /** Initial body LOD. Default 0. */
  lod?: 0 | 1;
  /** Weapon model LOD. Default 1 (third person). Menus use 0. */
  weaponLod?: 0 | 1;
  /** Register body + weapon meshes as shadow casters. Default true. */
  castShadows?: boolean;
}

// ------------------------------------------------------------------ pose vector layout
const enum P {
  pelX, pelY, pelZ, pelRx, pelRy, pelRz,
  spRx, spRy, spRz, chRx, chRy, chRz,
  nkRx, nkRy, nkRz, hdRx, hdRy, hdRz,
  thLrx, thLrz, thLry, shLrx, ftLrx,
  thRrx, thRrz, thRry, shRrx, ftRrx,
  uaLrx, uaLrz, faLrx, uaRrx, uaRrz, faRrx,
  N,
}

const PI = Math.PI;
/** Share of the turn towards the travel direction that the hips take (the trunk undoes it). */
const HIP_TURN = 0.66;
const ARM_REACH = UPPER_ARM_LEN + FORE_ARM_LEN;

function lerpPose(out: Float32Array, a: Float32Array, b: Float32Array, t: number): void {
  for (let i = 0; i < P.N; i++) out[i] = (a[i] as number) + ((b[i] as number) - (a[i] as number)) * t;
}

function setLimbsRest(o: Float32Array): void {
  o[P.uaLrx] = 0.15;
  o[P.uaLrz] = -0.12;
  o[P.faLrx] = 0.35;
  o[P.uaRrx] = 0.15;
  o[P.uaRrz] = 0.12;
  o[P.faRrx] = 0.35;
}

/** Gait for one leg pair. */
function gait(o: Float32Array, ph: number, amp: number, dx: number, dz: number, kneeSwing: number, baseThigh: number, baseKnee: number, spread: number): void {
  for (const side of [-1, 1] as const) {
    const psi = side < 0 ? ph : ph + PI;
    const swing = Math.sin(psi);
    const lift = Math.max(0, Math.cos(psi));
    const thRx = baseThigh - amp * swing * dz;
    const thRz = amp * swing * dx * 0.8 + side * spread;
    const shRx = baseKnee + kneeSwing * lift * Math.min(1, amp * 2.2) + amp * 0.15;
    if (side < 0) {
      o[P.thLrx] = thRx;
      o[P.thLrz] = thRz;
      o[P.shLrx] = shRx;
    } else {
      o[P.thRrx] = thRx;
      o[P.thRrz] = thRz;
      o[P.shRrx] = shRx;
    }
  }
}

const IDENT_Q = Quaternion.Identity();

/** Weight of a weapon hold: it swings past its mark and settles, and the turn (`r`) gets there after the hands (`p`). */
class HoldWeight {
  p = 0;
  r = 0;
  private readonly pos: Spring;
  private readonly rot: Spring;
  constructor(stiffness: number, damping: number) {
    this.pos = new Spring(0, stiffness, damping);
    this.rot = new Spring(0, stiffness * 0.62, damping);
  }
  step(dt: number, on: number): void {
    this.p = clamp(this.pos.step(dt, on), -0.1, 1.1);
    this.r = clamp(this.rot.step(dt, on), -0.1, 1.1);
  }
}

/**
 * Works out the body of a look before it is needed (60–110 ms each, then cached), so that meeting a player for the
 * first time does not freeze a frame.
 */
export function prepareSoldier(assets: AssetManager, cosmetics: PlayerCosmetics, operator: OperatorDef, lod: 0 | 1): void {
  const look = resolveLook(cosmetics, operator);
  const parts = buildSoldierParts(assets, look, lod);
  // the first soldier of a scene also pays for the textures of its materials
  for (const rel of ['ally', 'enemy'] as const) {
    const mats = avatarMaterials(assets, look, rel);
    for (const p of parts) void mats[p.key];
  }
}

export class PlayerAvatar {
  readonly root: TransformNode;
  readonly rig: Rig;
  /** World-space aim frame (shoulder pocket, yaw + pitch). Weapon hangs from `holder`. */
  readonly aimNode: TransformNode;
  readonly holder: TransformNode;
  weapon: WeaponMesh | null = null;
  /** Called by fire() with muzzle world pos/dir (for effects). */
  onShot: ((pos: Vector3, dir: Vector3, suppressed: boolean) => void) | null = null;

  private look: ResolvedLook;
  private mats: AvatarMaterials;
  private relation: Relation;
  private lod: 0 | 1;
  private meshesLod: [Mesh[] | null, Mesh[] | null] = [null, null];
  private highlighted = false;
  private readonly opts: Required<PlayerAvatarOptions>;
  /** Body and clips made in Blender; null = procedural body and gait. */
  private model: BakedSoldier | null = null;
  private weaponArgs: { def: WeaponDef; atts: AttachmentDef[]; camo: CamoDef | null } | null = null;
  private disposed = false;

  // smoothed state
  private crouchW = 0;
  private proneW = 0;
  /** Bend of the legs, with what the gestures add. */
  private squat = 0;
  private sprintW = 0;
  private slideW = 0;
  private airW = 0;
  private adsW = 0;
  private lowW = 0;
  private reloadW = 0;
  private spd = 0;
  private dirX = 0;
  private dirZ = 1;
  private phase = 0;
  private time = Math.random() * 100;
  private pitchS = 0;
  private reloadT = 0;
  /** Mag swap started by an event: 0..1, -1 = none. */
  private swapT = -1;
  private readonly gestures = new Gestures();
  private readonly prop: HandProp;
  /** Weapon that waits for the old one to be put away. */
  private nextWeapon: { def: WeaponDef; atts: readonly AttachmentDef[]; camo: CamoDef | null } | null = null;
  private sinceShot = 10;
  private readonly kick = new Spring(0, 260, 0.55);
  private readonly land = new Spring(0, 160, 0.6);
  private readonly gunSprint = new HoldWeight(130, 0.66);
  private readonly gunLow = new HoldWeight(75, 0.7);
  private readonly gunAds = new HoldWeight(420, 0.8);
  /** How far back along the weapon the support hand holds it (m), for arms that do not reach the grip. */
  private support = 0;
  /** Turn of the chest (rad) that a long weapon asks for, and what is left of it now. */
  private blade = 0;
  private bladeS = 0;
  private wasAir = false;
  private slideKick = 0;
  /** Hand-worked action (bolt, pump) after a shot: 0..1, -1 = at rest. */
  private cycleT = -1;
  /** Seconds since the last shot or since the weapon was last aimed. */
  private calm = 0;
  private readonly gunEase = new HoldWeight(60, 0.8);
  // legs (Blender clips): travel direction relative to the hips, feet planted while turning on the spot
  private heading = 0;
  private backwards = false;
  private moveW = 0;
  private plantYaw = NaN;
  private stepT = 1;
  private stepFrom = 0;
  private readonly gm = new Float32Array(CH.N);
  private readonly gi = new Float32Array(CH.N);
  private readonly bindQ = new Map<string, Quaternion>();
  // death
  private deathT = -1;
  private readonly fallDir = new Vector3(0, 0, -1);
  private fade = 1;
  private visible = true;

  // scratch
  private readonly pose = new Float32Array(P.N);
  private readonly pA = new Float32Array(P.N);
  private readonly pB = new Float32Array(P.N);
  private readonly pC = new Float32Array(P.N);
  private readonly mA = new Matrix();
  private readonly mB = new Matrix();
  private readonly mC = new Matrix();
  private readonly mD = new Matrix();
  private readonly vA = new Vector3();
  private readonly vB = new Vector3();
  private readonly vC = new Vector3();
  private readonly vD = new Vector3();
  private readonly qA = new Quaternion();
  private readonly qB = new Quaternion();
  private readonly qC = new Quaternion();
  private readonly sc = new Vector3();
  private readonly poleR = new Vector3(0.9, -0.7, -0.35);
  private readonly poleL = new Vector3(-0.5, -1, 0.05);
  private readonly pole = new Vector3();
  private readonly muzzlePos = new Vector3();
  private readonly muzzleDir = new Vector3();

  constructor(
    readonly scene: Scene,
    private readonly assets: AssetManager,
    cosmetics: PlayerCosmetics,
    operator: OperatorDef,
    relation: Relation,
    opts: PlayerAvatarOptions = {},
  ) {
    this.opts = { lod: opts.lod ?? 0, weaponLod: opts.weaponLod ?? 1, castShadows: opts.castShadows ?? true };
    this.lod = this.opts.lod;
    this.relation = relation;
    this.look = resolveLook(cosmetics, operator);
    this.mats = avatarMaterials(assets, this.look, relation);
    this.root = new TransformNode('avatar', scene);
    this.root.rotationQuaternion = Quaternion.Identity();
    this.rig = new Rig(scene, 'avatar', this.root, SOLDIER_BONES);
    this.aimNode = new TransformNode('avatar:aim', scene);
    this.aimNode.rotationQuaternion = Quaternion.Identity();
    this.holder = new TransformNode('avatar:holder', scene);
    this.holder.parent = this.aimNode;
    this.holder.rotationQuaternion = Quaternion.Identity();
    this.prop = new HandProp(scene, assets, this.rig.node('handL'));
    this.buildBody(this.lod);
  }

  // ================================================================== building

  private buildBody(lod: 0 | 1): void {
    this.model = soldierModel(this.assets);
    const bones = this.model?.bones ?? null;
    const parts = buildSoldierParts(this.assets, this.look, lod).map((p) => ({ ...p, mat: this.mats[p.key], bind: p.bound ? bones : null }));
    const b = SOLDIER_BOUNDS;
    const meshes = this.rig.buildSkinned(parts, `avatar:lod${lod}`, {
      min: new Vector3(b.min.x, b.min.y, b.min.z),
      max: new Vector3(b.max.x, b.max.y, b.max.z),
    });
    for (const m of meshes) {
      if (this.opts.castShadows) addShadowCaster(this.scene, m);
      m.receiveShadows = true;
      m.setEnabled(lod === this.lod);
    }
    this.meshesLod[lod] = meshes;
    this.applyHighlight();
  }

  private get meshes(): Mesh[] {
    return this.meshesLod[this.lod] ?? [];
  }

  /** Changes cosmetics (rebuilds the body geometry). */
  setCosmetics(cosmetics: PlayerCosmetics, operator: OperatorDef): void {
    this.look = resolveLook(cosmetics, operator);
    this.mats = avatarMaterials(this.assets, this.look, this.relation);
    for (const l of [0, 1] as const) {
      for (const m of this.meshesLod[l] ?? []) m.dispose(false, false);
      this.meshesLod[l] = null;
    }
    this.buildBody(this.lod);
  }

  /** `switching`: the soldier is changing weapon, and the new one appears once the old one is out of the way. */
  setWeapon(def: WeaponDef, attachments: readonly AttachmentDef[] = [], camo: CamoDef | null = null, switching = false): void {
    if (switching && this.weapon && this.visible && this.deathT < 0) {
      this.nextWeapon = { def, atts: attachments, camo };
      return;
    }
    this.nextWeapon = null;
    this.weapon?.dispose();
    this.weaponArgs = { def, atts: [...attachments], camo };
    const w = buildWeaponMesh(this.scene, def, attachments, camo, this.assets, { lod: this.opts.weaponLod });
    w.root.parent = this.holder;
    w.root.rotationQuaternion = Quaternion.Identity();
    if (w.isHandgun) w.root.position.copyFrom(w.gripR.position).scaleInPlace(-1);
    else w.root.position.copyFrom(w.butt.position).scaleInPlace(-1);
    if (this.opts.castShadows) for (const m of w.meshes) addShadowCaster(this.scene, m);
    this.weapon = w;
    // the further the support hand from the butt, the more the left shoulder has to lead
    this.blade = w.isHandgun ? 0 : 0.18 * clamp01((w.gripL.position.z - w.butt.position.z - 0.6) / 0.08);
    this.applyHighlight();
    if (this.deathT >= 0) this.dropWeaponToHand();
    // the model of a weapon first seen now arrives later
    const args = this.weaponArgs;
    void awaitWeaponModel(this.assets, def.id, attachments, this.opts.weaponLod)?.then((ok) => {
      if (ok && !this.disposed && this.weaponArgs === args) this.setWeapon(args.def, args.atts, args.camo);
    });
  }

  setWeaponCamo(camo: CamoDef | null): void {
    this.weapon?.setCamo(camo);
    if (this.weaponArgs) this.weaponArgs.camo = camo;
  }

  setRelation(rel: Relation): void {
    if (rel === this.relation) return;
    this.relation = rel;
    const mat = relationMat(this.assets, rel);
    this.mats.rel = mat;
    for (const l of [0, 1] as const) for (const m of this.meshesLod[l] ?? []) if ((m.metadata as { matKey?: string } | null)?.matKey === 'rel') m.material = mat;
    this.applyHighlight();
  }

  /** Radar reveal / spotted: tinted overlay + outline in the relation colour. */
  setHighlighted(on: boolean): void {
    this.highlighted = on;
    this.applyHighlight();
  }

  private applyHighlight(): void {
    const col = hexColor(RELATION_COLORS[this.relation]);
    const apply = (m: Mesh): void => {
      m.renderOverlay = this.highlighted;
      m.overlayColor = col;
      m.overlayAlpha = 0.32;
      m.renderOutline = this.highlighted;
      m.outlineColor = col;
      m.outlineWidth = 0.012;
    };
    for (const l of [0, 1] as const) for (const m of this.meshesLod[l] ?? []) apply(m);
    if (this.weapon) for (const m of this.weapon.meshes) apply(m);
  }

  /**
   * While loading: both levels of detail as they look when fading out and when marked by the radar. Those are other
   * versions of each shader, and compiling them when the first soldier fell froze the match for half a second.
   */
  rehearse(on: boolean): void {
    if (on) {
      const was = this.lod;
      this.setLod(was === 0 ? 1 : 0);
      this.setLod(was);
    }
    this.highlighted = on;
    this.applyHighlight();
    for (const l of [0, 1] as const) for (const m of this.meshesLod[l] ?? []) m.visibility = on ? 0.99 : this.fade;
    if (this.weapon) for (const m of this.weapon.meshes) m.visibility = on ? 0.99 : this.fade;
  }

  setLod(lod: 0 | 1): void {
    if (lod === this.lod) return;
    for (const m of this.meshes) m.setEnabled(false);
    this.lod = lod;
    if (!this.meshesLod[lod]) this.buildBody(lod);
    for (const m of this.meshes) m.setEnabled(true);
    this.applyVisibility();
  }

  get currentLod(): 0 | 1 {
    return this.lod;
  }

  /** Body draw calls (+ weapon). */
  drawCalls(): number {
    return this.meshes.length + (this.weapon?.drawCalls() ?? 0) + this.prop.drawCalls;
  }

  // ================================================================== events

  /** Procedural shot recoil. Returns the muzzle world position/direction (shared vectors). */
  fire(): { pos: Vector3; dir: Vector3 } {
    this.kick.impulse(this.weapon?.isHandgun ? 9 : 6);
    this.calm = 0;
    this.sinceShot = 0;
    if (this.weapon?.actionKind === 'slide') this.slideKick = 1;
    if (this.weapon?.actionKind === 'bolt' || this.weapon?.actionKind === 'pump') this.cycleT = 0;
    if (this.weapon) this.weapon.getMuzzleWorld(this.muzzlePos, this.muzzleDir);
    else this.getHeadPosition(this.muzzlePos);
    this.onShot?.(this.muzzlePos, this.muzzleDir, this.weapon?.suppressed ?? false);
    return { pos: this.muzzlePos, dir: this.muzzleDir };
  }

  /** Procedural collapse in the direction of `hitDir` (world, direction the shot travelled), then fade out. */
  die(hitDir?: Vec3 | null): void {
    if (this.deathT >= 0) return;
    this.deathT = 0;
    this.fade = 1;
    const yaw = this.root.rotationQuaternion ? this.yawOf(this.root.rotationQuaternion) : 0;
    const hx = hitDir?.x ?? -Math.sin(yaw);
    const hz = hitDir?.z ?? -Math.cos(yaw);
    // into local space
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let lx = hx * c - hz * s;
    let lz = hx * s + hz * c;
    const l = Math.hypot(lx, lz) || 1;
    lx /= l;
    lz /= l;
    this.fallDir.set(lx, 0, lz);
    this.gestures.reset();
    this.prop.show(null, 0);
    this.takeNextWeapon();
    this.dropWeaponToHand();
  }

  /**
   * Plays a gesture by itself, without the flag of the simulation: 'inspect' turns the weapon to look at it, 'reload'
   * swaps the magazine, 'throw' is an overhand throw… If its flag has already started it, it goes on as it was.
   */
  playGesture(g: 'reload' | GestureKind): void {
    if (g === 'reload') this.swapT = 0;
    else if (this.deathT < 0) this.gestures.play(g, g === 'inspect' ? 3.2 : undefined);
  }

  private takeNextWeapon(): void {
    const n = this.nextWeapon;
    if (n) this.setWeapon(n.def, n.atts, n.camo);
  }

  get isDead(): boolean {
    return this.deathT >= 0;
  }

  private yawOf(q: Quaternion): number {
    return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
  }

  private dropWeaponToHand(): void {
    if (!this.weapon) return;
    this.weapon.root.setParent(this.rig.node('handR'));
  }

  private restoreWeapon(): void {
    if (!this.weapon) return;
    const w = this.weapon;
    w.root.setParent(null);
    w.root.parent = this.holder;
    w.root.rotationQuaternion = Quaternion.Identity();
    w.root.scaling.set(1, 1, 1);
    if (w.isHandgun) w.root.position.copyFrom(w.gripR.position).scaleInPlace(-1);
    else w.root.position.copyFrom(w.butt.position).scaleInPlace(-1);
  }

  private applyVisibility(): void {
    const on = this.visible && this.fade > 0.001;
    this.root.setEnabled(on);
    this.aimNode.setEnabled(on);
    const vis = this.fade;
    for (const m of this.meshes) m.visibility = vis;
    if (this.weapon) for (const m of this.weapon.meshes) m.visibility = vis;
  }

  getHeadPosition(out: Vector3): Vector3 {
    const head = this.rig.node('head');
    head.computeWorldMatrix(true);
    Vector3.TransformCoordinatesFromFloatsToRef(0, 0.1, 0.02, head.getWorldMatrix(), out);
    return out;
  }

  // ================================================================== update

  update(dtMs: number, st: AvatarState): void {
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    this.time += dt;
    this.visible = st.visible;
    if (!st.visible) {
      this.gestures.reset();
      this.prop.show(null, 0);
      this.takeNextWeapon();
      this.applyVisibility();
      return;
    }
    // life cycle
    if (!st.alive && this.deathT < 0) this.die(null);
    if (st.alive && this.deathT >= 0) {
      this.deathT = -1;
      this.fade = 1;
      this.restoreWeapon();
    }
    if (this.deathT >= 0) {
      this.deathT += dt;
      this.fade = 1 - smoothstep(3.2, 4.0, this.deathT);
    }
    this.applyVisibility();
    if (this.fade <= 0.001) return;

    // ---------------------------------------------------------------- smoothed inputs
    if (st.height !== undefined && Number.isFinite(st.height)) {
      const h = st.height;
      const targetProne = clamp01((1.2 - h) / 0.6);
      const targetCrouch = h >= 1.2 ? clamp01((1.8 - h) / 0.6) : 1;
      this.crouchW = damp(this.crouchW, targetCrouch, 25, dt);
      this.proneW = damp(this.proneW, targetProne, 25, dt);
    } else {
      this.crouchW = damp(this.crouchW, st.stance >= 1 ? 1 : 0, 9, dt);
      this.proneW = damp(this.proneW, st.stance === 2 ? 1 : 0, 6, dt);
    }
    const moving = st.speed > 0.3;
    this.sprintW = damp(this.sprintW, st.sprinting && moving && st.stance === 0 && !st.sliding ? 1 : 0, 8, dt);
    this.slideW = damp(this.slideW, st.sliding ? 1 : 0, 12, dt);
    this.airW = damp(this.airW, st.airborne && !st.sliding ? 1 : 0, 10, dt);
    this.adsW = damp(this.adsW, st.ads && !st.sprinting ? 1 : 0, 14, dt);
    this.lowW = damp(this.lowW, st.lowReady ?? 0, 5, dt);
    this.spd = damp(this.spd, st.sliding ? 0 : st.speed, 10, dt);
    let vx = st.localVel.right;
    let vz = st.localVel.fwd;
    const vl = Math.hypot(vx, vz);
    if (vl > 0.2) {
      vx /= vl;
      vz /= vl;
      this.dirX = damp(this.dirX, vx, 10, dt);
      this.dirZ = damp(this.dirZ, vz, 10, dt);
    }
    const dl = Math.hypot(this.dirX, this.dirZ) || 1;
    const dx = this.dirX / dl;
    const dz = this.dirZ / dl;
    this.pitchS = damp(this.pitchS, st.pitch, 18, dt);
    if (this.wasAir && !st.airborne) this.land.impulse(-2.5);
    this.wasAir = st.airborne;
    this.land.step(dt, 0);
    this.kick.step(dt, 0);
    this.slideKick = Math.max(0, this.slideKick - dt * 14);
    this.calm = st.ads ? 0 : this.calm + dt;
    if (this.cycleT >= 0) {
      this.cycleT += dt / clamp((60 / Math.max(1, this.weapon?.def.stats.rpm ?? 60)) * 0.85, 0.35, 0.95);
      if (this.cycleT >= 1 || !st.alive) this.cycleT = -1;
    }

    // reload / gesture timers
    const reloading = st.reloading || this.swapT >= 0;
    this.reloadW = damp(this.reloadW, reloading ? 1 : 0, 8, dt);
    if (reloading) this.reloadT = (this.reloadT + dt / (this.weapon?.isHandgun ? 1.5 : 2.1)) % 1;
    else this.reloadT = 0;
    if (this.swapT >= 0) {
      this.swapT += dt / 2.1;
      if (this.swapT >= 1) this.swapT = -1;
    }
    // what trunk and arms are doing
    this.sinceShot += dt;
    const ges = this.gestures;
    if (this.deathT < 0) {
      ges.update(dt, st.flags ?? 0, this.weapon?.isHandgun ?? false, st.speed, this.sinceShot < 0.4);
      if (this.nextWeapon && !ges.stowing) this.takeNextWeapon();
      this.prop.show(ges.prop, this.fade);
    }
    this.squat = clamp01(this.crouchW + (ges.body[B.crouch] as number) - this.proneW);

    // gait phase (distance driven)
    const proneMove = this.proneW > 0.5;
    const model = this.model;
    if (model && !proneMove) this.sampleGait(model, dt, dx, dz, st.yaw);
    else {
      const stride = proneMove ? 0.7 : this.crouchW > 0.5 ? 1.15 : lerp(1.45, 2.7, clamp01((this.spd - 2) / 6));
      this.phase = (this.phase + (this.spd * dt * PI * 2) / stride) % (PI * 2);
    }
    const ampN = clamp01(this.spd / 5.2);

    // ---------------------------------------------------------------- stance poses
    const ph = this.phase;
    const breath = Math.sin(this.time * 1.7);
    const stand = this.pA;
    stand.fill(0);
    stand[P.pelY] = 0.95 - 0.025 * ampN + 0.022 * ampN * Math.cos(2 * ph) + this.land.value * 0.03;
    stand[P.pelRy] = 0.12 * ampN * Math.sin(ph) * (1 - this.sprintW * 0.3);
    stand[P.spRx] = 0.04 * ampN + 0.2 * this.sprintW;
    stand[P.chRy] = -stand[P.pelRy] * 1.1;
    stand[P.chRx] = 0.012 * breath + 0.06 * this.sprintW;
    stand[P.nkRx] = -0.12 * this.sprintW;
    stand[P.hdRx] = -0.1 * this.sprintW;
    const amp = (0.42 + 0.33 * this.sprintW) * ampN;
    gait(stand, ph, amp, dx, dz, 0.9 + this.sprintW * 0.4, -0.02, 0.06, 0.05);
    stand[P.ftLrx] = -((stand[P.thLrx] as number) + (stand[P.shLrx] as number)) * 0.85;
    stand[P.ftRrx] = -((stand[P.thRrx] as number) + (stand[P.shRrx] as number)) * 0.85;
    setLimbsRest(stand);

    const crouch = this.pB;
    crouch.fill(0);
    {
      const lean = 0.24;
      crouch[P.pelY] = 0.47 + 0.012 * Math.cos(2 * ph) * ampN + this.land.value * 0.02;
      crouch[P.pelZ] = -0.13;
      crouch[P.pelRx] = lean;
      crouch[P.spRx] = 0.14;
      crouch[P.chRx] = 0.1 + 0.01 * breath;
      crouch[P.nkRx] = -0.2;
      crouch[P.hdRx] = -0.28;
      const cAmp = 0.28 * ampN;
      gait(crouch, ph, cAmp, dx, dz, 0.35, -PI / 2 - lean + 0.05, 2.0, 0.1);
      crouch[P.ftLrx] = -(lean + (crouch[P.thLrx] as number) + (crouch[P.shLrx] as number));
      crouch[P.ftRrx] = -(lean + (crouch[P.thRrx] as number) + (crouch[P.shRrx] as number));
      setLimbsRest(crouch);
    }

    const prone = this.pC;
    prone.fill(0);
    {
      const crawl = clamp01(this.spd / 1.2);
      prone[P.pelY] = 0.15;
      prone[P.pelZ] = -0.52;
      prone[P.pelRx] = 1.5;
      prone[P.pelRz] = 0.05 * crawl * Math.sin(ph);
      prone[P.spRx] = -0.08;
      prone[P.chRx] = -0.24 + 0.008 * breath;
      prone[P.nkRx] = -0.55;
      prone[P.hdRx] = -0.62;
      for (const side of [-1, 1] as const) {
        const pull = Math.max(0, Math.sin(side < 0 ? ph : ph + PI)) * crawl;
        const th = 0.02 - 0.3 * pull;
        const thz = side * (0.1 + 0.42 * pull);
        const sh = 0.06 + 0.3 * pull;
        if (side < 0) {
          prone[P.thLrx] = th;
          prone[P.thLrz] = thz;
          prone[P.shLrx] = sh;
          prone[P.ftLrx] = -0.15;
        } else {
          prone[P.thRrx] = th;
          prone[P.thRrz] = thz;
          prone[P.shRrx] = sh;
          prone[P.ftRrx] = -0.15;
        }
      }
      setLimbsRest(prone);
    }
    const pose = this.pose;
    lerpPose(pose, stand, crouch, this.squat);
    if (model) this.gaitPose(pose);
    if (this.proneW > 0.001) lerpPose(pose, pose, prone, this.proneW);

    // slide overlay
    if (this.slideW > 0.001) {
      const sp = this.pB;
      sp.fill(0);
      sp[P.pelY] = 0.42;
      sp[P.pelZ] = -0.05;
      sp[P.pelRx] = -0.5;
      sp[P.spRx] = 0.05;
      sp[P.chRx] = 0.12;
      sp[P.nkRx] = 0.15;
      sp[P.hdRx] = 0.18;
      sp[P.thLrx] = -1.0;
      sp[P.thLrz] = -0.08;
      sp[P.shLrx] = 0.2;
      sp[P.ftLrx] = 0.2;
      sp[P.thRrx] = 0.05;
      sp[P.thRrz] = 0.12;
      sp[P.shRrx] = 2.1;
      sp[P.ftRrx] = 0.6;
      setLimbsRest(sp);
      lerpPose(pose, pose, sp, this.slideW);
    }
    // airborne overlay (tuck)
    if (this.airW > 0.001 && this.proneW < 0.5) {
      const ap = this.pB;
      ap.set(pose);
      ap[P.thLrx] = (pose[P.thLrx] as number) - 0.55;
      ap[P.shLrx] = (pose[P.shLrx] as number) + 0.9;
      ap[P.thRrx] = (pose[P.thRrx] as number) - 0.2;
      ap[P.shRrx] = (pose[P.shRrx] as number) + 0.55;
      ap[P.ftLrx] = 0.2;
      ap[P.ftRrx] = 0.3;
      lerpPose(pose, pose, ap, this.airW);
    }

    // aim pitch distribution
    const pitchLim = this.proneW > 0.5 ? clamp(this.pitchS, -0.35, 0.6) : clamp(this.pitchS, -1.4, 1.4);
    const pit = lerp(pitchLim, pitchLim * 0.4 - 0.3, this.lowW);
    pose[P.spRx] = (pose[P.spRx] as number) - pit * 0.18;
    pose[P.chRx] = (pose[P.chRx] as number) - pit * 0.32;
    pose[P.nkRx] = (pose[P.nkRx] as number) - pit * 0.2;
    pose[P.hdRx] = (pose[P.hdRx] as number) - pit * 0.3;
    this.bladeS = damp(this.bladeS, this.blade * (1 - this.proneW) * (1 - 0.6 * this.sprintW) * (this.deathT < 0 ? 1 : 0), 8, dt);
    pose[P.spRy] = (pose[P.spRy] as number) + this.bladeS * 0.4;
    pose[P.chRy] = (pose[P.chRy] as number) + this.bladeS * 0.6;
    pose[P.nkRy] = (pose[P.nkRy] as number) - this.bladeS * 0.5;
    pose[P.hdRy] = (pose[P.hdRy] as number) - this.bladeS * 0.5;
    // gestures, over the gait and the aim
    {
      const b = ges.body;
      const k = 1 - 0.65 * this.proneW;
      const add = (i: P, v: number): void => void (pose[i] = (pose[i] as number) + v * k);
      add(P.pelRy, b[B.pelRy] as number);
      add(P.spRx, b[B.spRx] as number);
      add(P.spRz, b[B.spRz] as number);
      add(P.chRx, b[B.chRx] as number);
      add(P.chRy, b[B.chRy] as number);
      add(P.nkRx, (b[B.hdRx] as number) * 0.4);
      add(P.hdRx, (b[B.hdRx] as number) * 0.6);
      add(P.nkRy, (b[B.hdRy] as number) * 0.5);
      add(P.hdRy, (b[B.hdRy] as number) * 0.5);
      add(P.hdRz, b[B.hdRz] as number);
      add(P.thLrx, (b[B.knee] as number) * -0.7);
      add(P.shLrx, (b[B.knee] as number) * 0.8);
    }
    // idle micro-movements (look around a bit when lowered)
    if (this.lowW > 0.01) {
      pose[P.nkRy] = (pose[P.nkRy] as number) + sinNoise(this.time * 0.35, 3) * 0.18 * this.lowW;
      pose[P.hdRz] = (pose[P.hdRz] as number) + sinNoise(this.time * 0.27, 7) * 0.05 * this.lowW;
      pose[P.pelRz] = (pose[P.pelRz] as number) + Math.sin(this.time * 0.4) * 0.02 * this.lowW;
      pose[P.chRz] = (pose[P.chRz] as number) - Math.sin(this.time * 0.4) * 0.025 * this.lowW;
    }

    // death
    let ikW = 1;
    if (this.deathT >= 0) {
      const t = this.deathT;
      const a = smoothstep(0, 0.3, t);
      const f = easeInQuad(clamp01((t - 0.12) / 0.6));
      const d = this.pB;
      d.set(pose);
      const fx = this.fallDir.x;
      const fz = this.fallDir.z;
      d[P.pelY] = lerp(lerp(pose[P.pelY] as number, (pose[P.pelY] as number) * 0.8, a), 0.17, f);
      d[P.pelX] = (pose[P.pelX] as number) + fx * 0.45 * f;
      d[P.pelZ] = (pose[P.pelZ] as number) * (1 - f) + fz * 0.45 * f;
      d[P.pelRx] = lerp(pose[P.pelRx] as number, 1.48 * fz, f);
      d[P.pelRz] = lerp(pose[P.pelRz] as number, -1.48 * fx, f);
      d[P.spRx] = 0.25 * a * (1 - f) + 0.05;
      d[P.chRx] = 0.2 * a * (1 - f);
      d[P.nkRx] = 0.25 * a;
      d[P.hdRx] = 0.3 * a - 0.2 * f;
      d[P.hdRz] = 0.45 * f;
      d[P.thLrx] = -0.7 * a * (1 - f) - 0.2 * f;
      d[P.thRrx] = -0.5 * a * (1 - f) + 0.1 * f;
      d[P.shLrx] = 1.2 * a * (1 - f) + 0.35 * f;
      d[P.shRrx] = 0.9 * a * (1 - f) + 0.15 * f;
      d[P.thLrz] = -0.15 * f;
      d[P.thRrz] = 0.2 * f;
      d[P.uaLrx] = 0.3 - 0.9 * f * fz;
      d[P.uaLrz] = -0.35 - 0.6 * f;
      d[P.faLrx] = 0.5;
      d[P.uaRrx] = 0.2 - 0.8 * f * fz;
      d[P.uaRrz] = 0.4 + 0.7 * f;
      d[P.faRrx] = 0.6;
      const w = smoothstep(0, 0.15, t);
      lerpPose(pose, pose, d, w);
      ikW = 1 - w;
    }

    // ---------------------------------------------------------------- apply to nodes
    const rq = this.root.rotationQuaternion as Quaternion;
    Quaternion.RotationYawPitchRollToRef(st.yaw, 0, 0, rq);
    this.root.position.set(st.pos.x, st.pos.y, st.pos.z);
    const rig = this.rig;
    const setRot = (name: string, rx: number, ry: number, rz: number): void => {
      Quaternion.RotationYawPitchRollToRef(ry, rx, rz, rig.node(name).rotationQuaternion as Quaternion);
    };
    const pel = rig.node('pelvis');
    pel.position.set(pose[P.pelX] as number, pose[P.pelY] as number, pose[P.pelZ] as number);
    setRot('pelvis', pose[P.pelRx] as number, pose[P.pelRy] as number, pose[P.pelRz] as number);
    setRot('spine', pose[P.spRx] as number, pose[P.spRy] as number, pose[P.spRz] as number);
    setRot('chest', pose[P.chRx] as number, pose[P.chRy] as number, pose[P.chRz] as number);
    setRot('neck', pose[P.nkRx] as number, pose[P.nkRy] as number, pose[P.nkRz] as number);
    setRot('head', pose[P.hdRx] as number, pose[P.hdRy] as number, pose[P.hdRz] as number);
    setRot('thighL', pose[P.thLrx] as number, pose[P.thLry] as number, pose[P.thLrz] as number);
    setRot('shinL', pose[P.shLrx] as number, 0, 0);
    setRot('footL', pose[P.ftLrx] as number, 0, 0);
    setRot('thighR', pose[P.thRrx] as number, pose[P.thRry] as number, pose[P.thRrz] as number);
    setRot('shinR', pose[P.shRrx] as number, 0, 0);
    setRot('footR', pose[P.ftRrx] as number, 0, 0);

    quatRotX((pose[P.shLrx] as number) / 2, rig.node('kneeL').rotationQuaternion as Quaternion);
    quatRotX((pose[P.shRrx] as number) / 2, rig.node('kneeR').rotationQuaternion as Quaternion);

    if (model) {
      this.plantLegs((1 - this.proneW) * (1 - this.slideW) * (1 - this.airW) * ikW);
      this.updateHelpers(model);
    }

    this.root.computeWorldMatrix(true);
    pel.computeWorldMatrix(true);
    rig.node('spine').computeWorldMatrix(true);
    const chest = rig.node('chest');
    chest.computeWorldMatrix(true);

    // ---------------------------------------------------------------- weapon placement
    this.placeWeapon(st, dt);

    // ---------------------------------------------------------------- arms
    if (ikW > 0.5 && this.weapon) {
      this.solveArms(dt);
    } else {
      setRot('upperArmL', pose[P.uaLrx] as number, 0, pose[P.uaLrz] as number);
      setRot('foreArmL', pose[P.faLrx] as number, 0, 0);
      setRot('upperArmR', pose[P.uaRrx] as number, 0, pose[P.uaRrz] as number);
      setRot('foreArmR', pose[P.faRrx] as number, 0, 0);
      (rig.node('handL').rotationQuaternion as Quaternion).copyFrom(IDENT_Q);
      (rig.node('handR').rotationQuaternion as Quaternion).copyFrom(IDENT_Q);
    }
    // elbow helpers: half of the forearm bend (always about X)
    for (const side of ['L', 'R'] as const) {
      const q = rig.node(`foreArm${side}`).rotationQuaternion as Quaternion;
      quatRotX(Math.atan2(q.x, q.w), rig.node(`elbow${side}`).rotationQuaternion as Quaternion);
    }
    if (model) this.bindHalf(model, 'shoulder', 'upperArm', 'chest');
  }

  // ================================================================== gait from the Blender clips

  /** Mixes the clips for the current speed and stance and advances the phase by the distance covered. */
  private sampleGait(m: BakedSoldier, dt: number, dx: number, dz: number, yaw: number): void {
    const c = m.clips;
    const v = this.spd;
    const cr = this.squat;
    this.moveW = smoothstep(0.15, 0.9, v);
    // hips turn towards where the soldier goes; walking backwards plays the cycle in reverse
    if (dz < -0.3) this.backwards = true;
    else if (dz > -0.1) this.backwards = false;
    const sg = this.backwards ? -1 : 1;
    this.heading = damp(this.heading, this.moveW > 0.05 ? Math.atan2(dx * sg, Math.max(0, dz * sg)) : 0, 9, dt);

    // sideways the steps stay short and low: the heel of a run would cross behind the other leg
    const run = smoothstep(2.2, 4.2, v) * (1 - 0.6 * Math.abs(Math.sin(this.heading)));
    const spr = Math.max(this.sprintW * smoothstep(4.6, 6, v), smoothstep(5.6, 6.8, v));
    const w = [(1 - cr) * (1 - run), (1 - cr) * run * (1 - spr), (1 - cr) * run * spr, cr] as const;
    const set = [c.Soldier_Walk, c.Soldier_Run, c.Soldier_Sprint, c.Soldier_Crouch_Walk] as const;
    let stride = 0;
    let ref = 0;
    for (let i = 0; i < 4; i++) {
      stride += w[i]! * set[i]!.stride;
      ref += w[i]! * set[i]!.speed;
    }
    // slower than the clip: shorter steps rather than slow motion
    const short = clamp(0.35 + (0.65 * v) / Math.max(0.1, ref), 0.45, 1);
    stride *= short;
    this.phase = (this.phase + (sg * v * dt * PI * 2) / Math.max(0.3, stride)) % (PI * 2);
    const u = this.phase / (PI * 2);
    this.gm.fill(0);
    if (this.moveW > 0) for (let i = 0; i < 4; i++) if (w[i]! > 0.001) sampleClip(set[i]!, u, w[i]!, this.gm);
    this.gi.fill(0);
    if (cr < 0.999) sampleClip(c.Soldier_Idle, this.time / c.Soldier_Idle.seconds, 1 - cr, this.gi);
    if (cr > 0.001) sampleClip(c.Soldier_Crouch_Idle, this.time / c.Soldier_Crouch_Idle.seconds, cr, this.gi);
    for (const f of [CH.footL, CH.footR]) this.gm[f + 2]! *= short;
    for (let i = 0; i < CH.N; i++) this.gm[i] = lerp(this.gi[i]!, this.gm[i]!, this.moveW);

    // standing still: the feet hold their ground until the turn is too large, then take a step
    if (Number.isNaN(this.plantYaw)) this.plantYaw = yaw;
    const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    const off = wrap(this.plantYaw - yaw);
    if (this.moveW > 0.2) {
      this.plantYaw = yaw + off * Math.exp(-12 * dt);
      this.stepT = 1;
    } else if (this.stepT < 1) {
      this.stepT = Math.min(1, this.stepT + dt / 0.42);
      if (this.stepT >= 1) this.plantYaw = yaw;
    } else if (Math.abs(off) > 0.75) {
      this.stepT = 0;
      this.stepFrom = off;
    }
  }

  /** Turn of a planted foot relative to the body. */
  private footYaw(side: -1 | 1): number {
    if (Number.isNaN(this.plantYaw)) return 0; // first seen lying down: the feet have not been planted yet
    if (this.stepT < 1) {
      // the foot on the inside of the turn goes first
      const first = this.stepFrom < 0 === side > 0;
      return this.stepFrom * (1 - (first ? smoothstep(0, 0.55, this.stepT) : smoothstep(0.42, 1, this.stepT)));
    }
    const yaw = this.yawOf(this.root.rotationQuaternion as Quaternion);
    return Math.atan2(Math.sin(this.plantYaw - yaw), Math.cos(this.plantYaw - yaw));
  }

  /** Trunk of the clips into the pose vector (hips towards the travel direction, chest towards the aim). */
  private gaitPose(o: Float32Array): void {
    const g = this.gm;
    const turned = (this.footYaw(-1) + this.footYaw(1)) * 0.5;
    const hip = this.heading * HIP_TURN + turned * 0.55;
    // no forward lean when strafing or backing up
    const lean = lerp(1, this.backwards ? 0.15 : Math.cos(this.heading), this.moveW * (1 - clamp01(this.crouchW)));
    // aiming calms the sway, not the bladed stance around which it happens
    const still = 1 - 0.55 * this.adsW;
    const calm = (ch: number, k: number): number => lerp(g[CH.mid + k]!, g[ch + 1]!, still);
    o[P.pelX] = g[CH.pelX]!;
    o[P.pelY] = 0.95 + g[CH.pelY]! + this.land.value * 0.03;
    o[P.pelZ] = g[CH.pelZ]!;
    o[P.pelRx] = g[CH.pel]! * lean;
    o[P.pelRy] = g[CH.pel + 1]! + hip;
    o[P.pelRz] = g[CH.pel + 2]!;
    o[P.spRx] = g[CH.spine]! * lean;
    o[P.spRy] = g[CH.spine + 1]! - hip * 0.5;
    o[P.spRz] = g[CH.spine + 2]!;
    o[P.chRx] = g[CH.chest]! * lean;
    o[P.chRy] = calm(CH.chest, 0) - hip * 0.5;
    o[P.chRz] = g[CH.chest + 2]! * still;
    o[P.nkRx] = g[CH.neck]! * lean;
    o[P.nkRy] = calm(CH.neck, 1);
    o[P.nkRz] = g[CH.neck + 2]! * still;
    o[P.hdRx] = g[CH.head]! * lean;
    o[P.hdRy] = calm(CH.head, 2);
    o[P.hdRz] = g[CH.head + 2]!;
  }

  /** Two-bone IK of the legs to the foot paths of the clips; `w` = weight over the angles of the pose. */
  private plantLegs(w: number): void {
    if (w < 0.001) return;
    const rig = this.rig;
    const g = this.gm;
    const pel = rig.node('pelvis');
    const pq = pel.rotationQuaternion as Quaternion;
    Quaternion.InverseToRef(pq, this.qC);
    const hipYaw = this.heading * HIP_TURN;
    const sx = Math.sin(this.heading);
    const cz = Math.cos(this.heading);
    for (const side of [-1, 1] as const) {
      const s = side < 0 ? 'L' : 'R';
      const o = side < 0 ? CH.footL : CH.footR;
      const turn = this.footYaw(side);
      const wide = g[o]!;
      const along = g[o + 2]!;
      // width across the hips, path along the travel direction; strafing, the leg of the side the hips turn away from passes behind
      const x = wide * Math.cos(hipYaw * this.moveW) + along * sx;
      const z = -wide * Math.sin(hipYaw * this.moveW) + along * cz + side * -0.085 * sx * this.moveW;
      const lift = this.stepT < 1 ? 0.07 * Math.sin(PI * clamp01((this.stepFrom < 0 === side > 0 ? this.stepT : this.stepT - 0.42) / 0.55)) : 0;
      const ct = Math.cos(turn);
      const st = Math.sin(turn);
      this.vA.set(x * ct + z * st, g[o + 1]! + Math.max(0, lift), -x * st + z * ct).subtractInPlace(pel.position);
      this.vA.rotateByQuaternionToRef(this.qC, this.vB);
      // knees follow the feet
      const toe = turn + hipYaw * this.moveW + side * (0.1 + 0.12 * this.crouchW + 0.1 * this.sprintW); // on a sprint, the knee pads would brush
      this.vC.set(Math.sin(toe), 0, Math.cos(toe)).rotateByQuaternionToRef(this.qC, this.vD);
      const th = rig.node(`thigh${s}`);
      const sh = rig.node(`shin${s}`);
      const ft = rig.node(`foot${s}`);
      const res = solveTwoBone(th.position, this.vB, this.vD, THIGH_LEN, SHIN_LEN, this.qA);
      const q = th.rotationQuaternion as Quaternion;
      Quaternion.SlerpToRef(q, this.qA, w, q);
      const bend = Math.atan2((sh.rotationQuaternion as Quaternion).x, (sh.rotationQuaternion as Quaternion).w) * 2;
      quatRotX(lerp(bend, res.bend, w), sh.rotationQuaternion as Quaternion);
      quatRotX(lerp(bend, res.bend, w) / 2, rig.node(`knee${s}`).rotationQuaternion as Quaternion);
      // sole parallel to the ground plus the roll of the step
      pq.multiplyToRef(q, this.qB);
      this.qB.multiplyInPlace(sh.rotationQuaternion as Quaternion);
      Quaternion.InverseToRef(this.qB, this.qB);
      Quaternion.RotationYawPitchRollToRef(toe, g[o + 3]!, 0, this.qA);
      this.qB.multiplyToRef(this.qA, this.qA);
      const fq = ft.rotationQuaternion as Quaternion;
      Quaternion.SlerpToRef(fq, this.qA, w, fq);
    }
  }

  /** Half turns of the hips and gear that lags behind the body. */
  private updateHelpers(m: BakedSoldier): void {
    this.bindHalf(m, 'hip', 'thigh', 'pelvis');
    const g = this.gm;
    const jolt = this.land.value * 0.05;
    for (const [n, ch] of [['pack', CH.pack], ['pouch', CH.pouch]] as const) Quaternion.RotationYawPitchRollToRef(g[ch + 1]!, g[ch]! + jolt, g[ch + 2]!, this.rig.node(n).rotationQuaternion as Quaternion);
  }

  /** `helper` = halfway between the bind pose of `bone` and where it is now, so the cloth around the joint keeps its volume. */
  private bindHalf(m: BakedSoldier, helper: string, bone: string, parent: string): void {
    for (const s of ['L', 'R'] as const) {
      let q = this.bindQ.get(bone + s);
      if (!q) {
        const up = m.bones.get(parent) as Matrix;
        q = Quaternion.FromRotationMatrix((m.bones.get(bone + s) as Matrix).multiply(Matrix.Invert(up)).getRotationMatrix());
        this.bindQ.set(bone + s, q);
      }
      Quaternion.SlerpToRef(q, this.rig.node(bone + s).rotationQuaternion as Quaternion, 0.5, this.rig.node(helper + s).rotationQuaternion as Quaternion);
    }
  }

  /** Positions the aim frame at the right shoulder pocket and the weapon in it. */
  private placeWeapon(st: AvatarState, dt: number): void {
    const w = this.weapon;
    const chest = this.rig.node('chest');
    const handgun = w?.isHandgun ?? false;
    // shoulder pocket (chest local) → world
    Vector3.TransformCoordinatesFromFloatsToRef(handgun ? 0.0 : 0.1, 0.16, 0.09, chest.getWorldMatrix(), this.vA);
    this.aimNode.position.copyFrom(this.vA);
    // looking at the ground on the run, a weapon that nobody is aiming stays above the thighs
    const carried = clamp01(Math.max(this.gunEase.p, this.gunSprint.p)) * (1 - clamp01(this.gunAds.p));
    const pitch = this.proneW > 0.5 ? clamp(this.pitchS, -0.35, 0.6) : lerp(this.pitchS, Math.max(this.pitchS, -0.22), carried);
    Quaternion.RotationYawPitchRollToRef(st.yaw, -pitch, 0, this.aimNode.rotationQuaternion as Quaternion);
    if (!w || this.deathT >= 0) return;

    // hold offsets in aim space: hip / ads / low ready / sprint / reload / inspect
    this.gunAds.step(dt, st.ads && !st.sprinting ? 1 : 0);
    this.gunLow.step(dt, st.lowReady ?? 0);
    this.gunSprint.step(dt, st.sprinting && st.speed > 0.3 && st.stance === 0 && !st.sliding ? 1 : 0);
    const ads = this.gunAds.p;
    const adsR = Math.min(1, this.gunAds.r);
    const low = this.gunLow.p * (1 - ads);
    const lowR = this.gunLow.r * (1 - adsR);
    const spr = this.gunSprint.p * (1 - ads);
    const sprR = this.gunSprint.r * (1 - adsR);
    const rel = this.reloadW;
    const reloadingNow = st.reloading || this.swapT >= 0;
    let x: number, y: number, z: number, rx: number, ry: number, rz: number;
    if (handgun) {
      x = lerp(-0.07, -0.12, ads);
      y = lerp(-0.07, 0.0, ads);
      z = lerp(0.36, 0.44, ads);
      rx = 0.04;
      ry = -0.05;
      rz = 0;
      x = lerp(x, -0.02, low);
      y = lerp(y, -0.22, low);
      z = lerp(z, 0.22, low);
      rx = lerp(rx, 0.7, lowR);
      x = lerp(x, -0.04, spr);
      y = lerp(y, -0.1, spr);
      z = lerp(z, 0.16, spr);
      rx = lerp(rx, -0.85, sprR);
    } else {
      x = lerp(0.0, -0.075, ads);
      y = lerp(-0.025, 0.035, ads);
      z = lerp(0.05, 0.08, ads); // the butt rests on the vest, not in it
      rx = lerp(0.07, 0, adsR);
      ry = lerp(-0.03, 0, adsR);
      rz = lerp(0.04, 0, adsR);
      // on the move and with nobody to shoot at, the weapon comes in against the chest and the elbows bend
      this.gunEase.step(this.calm < 0.3 ? dt * 3.5 : dt, this.calm > 1.4 && st.speed > 1.2 && !reloadingNow ? clamp01((st.speed - 1.2) / 2.6) : 0);
      const ease = this.gunEase.p * (1 - ads);
      const easeR = this.gunEase.r * (1 - adsR);
      x = lerp(x, -0.02, ease);
      y = lerp(y, -0.06, ease);
      z = lerp(z, 0.075 - 0.12 * this.blade, ease);
      rx = lerp(rx, 0.17, easeR);
      ry = lerp(ry, -0.36, easeR);
      rz = lerp(rz, 0.2, easeR);
      x = lerp(x, -0.04, low);
      y = lerp(y, -0.07, low);
      z = lerp(z, 0.1, low);
      rx = lerp(rx, 0.62, lowR);
      ry = lerp(ry, -0.32, lowR);
      rz = lerp(rz, 0.12, lowR);
      x = lerp(x, -0.09, spr);
      y = lerp(y, -0.01, spr);
      z = lerp(z, 0.12 + 0.05 * this.blade, spr);
      rx = lerp(rx, 0.58, sprR);
      ry = lerp(ry, -0.75 + 1.6 * this.blade, sprR);
      rz = lerp(rz, 0.55, sprR);
    }
    if (handgun) {
      // squatting and looking down, the arms go over the knees instead of through them
      const over = this.crouchW * (1 - this.proneW) * clamp01((-this.pitchS - 0.35) / 0.65);
      y += 0.09 * over;
      z += 0.05 * over;
    }
    // reload tilt
    x += -0.05 * rel;
    y += -0.05 * rel;
    z += (w.magazine.position.z < w.gripR.position.z ? 0.1 : 0.035) * rel; // room for the hand when the magazine is behind the grip
    rx += 0.22 * rel;
    rz += 0.5 * rel;
    // gestures
    const o = this.gestures.gun;
    x += o[0] as number;
    y += o[1] as number;
    z += o[2] as number;
    rx += o[3] as number;
    ry += o[4] as number;
    rz += o[5] as number;
    // steps and breathing: from the clips, or plain sines without them (procedural body, prone)
    const clip = this.model ? (1 - this.proneW) : 0;
    const ampN = clamp01(this.spd / 5.2) * (1 - ads * 0.6) * (1 - clip);
    y += Math.sin(this.phase * 2) * 0.008 * ampN + Math.sin(this.time * 1.7) * 0.003 * (1 - clip);
    x += Math.sin(this.phase) * 0.008 * ampN;
    const g = this.gm;
    const sway = clip * (1 - 0.7 * clamp01(ads)) * (1 - 0.5 * rel);
    x += g[CH.gunPos]! * sway;
    y += g[CH.gunPos + 1]! * sway;
    z += g[CH.gunPos + 2]! * sway;
    // recoil
    z -= this.kick.value * 0.012;
    rx -= this.kick.value * 0.025;
    this.holder.position.set(x, y, z);
    Quaternion.RotationYawPitchRollToRef(ry, rx, rz, this.qA);
    // aiming, the muzzle points exactly where the player looks
    const turn = clip * (1 - clamp01(adsR)) * (1 - 0.5 * rel);
    Quaternion.RotationYawPitchRollToRef(g[CH.gunRot + 1]! * turn, g[CH.gunRot]! * turn, g[CH.gunRot + 2]! * turn, this.qB);
    this.qB.multiplyToRef(this.qA, this.holder.rotationQuaternion as Quaternion);
    this.keepInReach(w);

    // magazine + action animation
    const rt = this.swapT >= 0 ? this.swapT : this.reloadT;
    const magOut = rel > 0.01 ? window01(rt, 0.12, 0.3, 0.58, 0.76) : 0;
    w.setMagOffset(-0.02 * magOut, -0.2 * magOut, 0.03 * magOut, 0.5 * magOut, 0);
    if (w.actionKind === 'slide') w.setActionT(this.slideKick);
    else if (w.actionKind === 'bolt' || w.actionKind === 'pump') {
      const c = clamp01((this.cycleT - 0.15) / 0.7);
      w.setActionT(this.cycleT < 0 ? 0 : smoothstep(0, 0.45, c) * (1 - smoothstep(0.55, 1, c)));
    }
  }

  /** Brings the weapon closer when the right arm would not reach its grip; its direction does not change. */
  private keepInReach(w: WeaponMesh): void {
    this.aimNode.computeWorldMatrix(true);
    this.holder.computeWorldMatrix(true);
    w.gripR.position.addToRef(w.root.position, this.vA);
    Vector3.TransformCoordinatesToRef(this.vA, this.holder.getWorldMatrix(), this.vB);
    Vector3.TransformCoordinatesToRef(this.rig.node('upperArmR').position, this.rig.node('chest').getWorldMatrix(), this.vC);
    this.vC.subtractInPlace(this.vB);
    const over = this.vC.length() - ARM_REACH * 0.985;
    if (over > 0 && this.gestures.right.w < 0.5) this.aimNode.position.addInPlace(this.vC.normalize().scaleInPlace(over));
  }

  /** Slides the support hand back along the weapon (`back`: unit vector, chest space) until the arm reaches `at`. */
  private holdSupport(at: Vector3, shoulder: Vector3, back: Vector3, max: number, dt: number): void {
    at.subtractToRef(shoulder, this.vA);
    const b = Vector3.Dot(this.vA, back);
    const need = (reach: number): number => {
      const c = this.vA.lengthSquared() - reach * reach;
      return c <= 0 ? 0 : clamp(b * b > c ? -b - Math.sqrt(b * b - c) : -b, 0, max);
    };
    // settles with some bend to spare, so that the steps do not drag the hand to and fro; never lets go
    this.support = Math.max(damp(this.support, need(ARM_REACH * 0.96), 3, dt), need(ARM_REACH * 0.998));
  }

  /** Two-bone IK of both arms to the weapon hand anchors (support hand blends to the magazine while reloading). */
  private solveArms(dt: number): void {
    const w = this.weapon as WeaponMesh;
    const rig = this.rig;
    const chest = rig.node('chest');
    this.aimNode.computeWorldMatrix(true);
    this.holder.computeWorldMatrix(true);
    w.root.computeWorldMatrix(true);
    chest.getWorldMatrix().invertToRef(this.mA); // world → chest
    const rel = this.reloadW;
    const rt = this.swapT >= 0 ? this.swapT : this.reloadT;
    const magW = rel > 0.01 ? window01(rt, 0.06, 0.16, 0.72, 0.86) * rel : 0;
    for (const side of [1, -1] as const) {
      const sfx = side > 0 ? 'R' : 'L';
      const ua = rig.node(`upperArm${sfx}`);
      const fa = rig.node(`foreArm${sfx}`);
      const hand = rig.node(`hand${sfx}`);
      // target anchor world matrix (blend support hand to the magazine)
      const a1 = side > 0 ? w.gripR : w.actionKind === 'pump' ? w.actionHand : w.gripL;
      a1.computeWorldMatrix(true);
      const wm1 = this.mD.copyFrom(a1.getWorldMatrix());
      if (side < 0) {
        const root = w.root.getWorldMatrix();
        wm1.getTranslationToRef(this.vB);
        Vector3.TransformCoordinatesToRef(this.vB, this.mA, this.vC);
        Vector3.TransformNormalFromFloatsToRef(0, 0, -1, root, this.vB);
        Vector3.TransformNormalToRef(this.vB, this.mA, this.vD);
        this.holdSupport(this.vC, ua.position, this.vD, Math.max(0, w.gripL.position.z - w.gripR.position.z - 0.12), dt);
        wm1.getTranslationToRef(this.vC);
        wm1.setTranslation(this.vC.addInPlace(this.vB.scaleInPlace(this.support)));
      }
      if (side < 0 && magW > 0.001) {
        w.magazine.computeWorldMatrix(true);
        w.magHand.computeWorldMatrix(true);
        const wm2 = w.magHand.getWorldMatrix();
        wm1.decompose(this.sc, this.qA, this.vB);
        wm2.decompose(this.sc, this.qB, this.vC);
        Vector3.LerpToRef(this.vB, this.vC, magW, this.vD);
        Quaternion.SlerpToRef(this.qA, this.qB, magW, this.qC);
        Matrix.ComposeToRef(this.sc.set(1, 1, 1), this.qC, this.vD, this.mC);
      } else if (side > 0 && w.actionKind === 'bolt' && this.cycleT >= 0) {
        // the shooting hand works the bolt
        w.actionHand.computeWorldMatrix(true);
        wm1.decompose(this.sc, this.qA, this.vB);
        w.actionHand.getWorldMatrix().decompose(this.sc, this.qB, this.vC);
        const k = window01(this.cycleT, 0, 0.16, 0.84, 1);
        Vector3.LerpToRef(this.vB, this.vC, k, this.vD);
        Quaternion.SlerpToRef(this.qA, this.qB, k, this.qC);
        Matrix.ComposeToRef(this.sc.set(1, 1, 1), this.qC, this.vD, this.mC);
      } else {
        this.mC.copyFrom(wm1);
      }
      const goal = side > 0 ? this.gestures.right : this.gestures.left;
      const pole = this.pole.copyFrom(side > 0 ? this.poleR : this.poleL);
      if (goal.w > 0.001) this.leaveWeapon(goal, chest, pole);
      // target position in chest space
      this.mC.getTranslationToRef(this.vB);
      Vector3.TransformCoordinatesToRef(this.vB, this.mA, this.vC);
      const shoulder = ua.position;
      const res = solveTwoBone(shoulder, this.vC, pole, UPPER_ARM_LEN, FORE_ARM_LEN, ua.rotationQuaternion as Quaternion);
      quatRotX(res.bend, fa.rotationQuaternion as Quaternion);
      ua.computeWorldMatrix(true);
      fa.computeWorldMatrix(true);
      // hand rotation: local = targetWorld * inverse(forearmWorld)
      fa.getWorldMatrix().invertToRef(this.mB);
      this.mC.multiplyToRef(this.mB, this.mB);
      this.mB.decompose(this.sc, hand.rotationQuaternion as Quaternion, this.vB);
    }
  }

  /** Takes the target of a hand (`mC`, world) from the weapon towards what a gesture wants of it. */
  private leaveWeapon(goal: HandGoal, chest: TransformNode, pole: Vector3): void {
    this.mC.decompose(this.sc, this.qA, this.vB);
    Matrix.ComposeToRef(this.sc.set(1, 1, 1), goal.rot, goal.pos, this.mB);
    this.mB.multiplyToRef(chest.getWorldMatrix(), this.mB);
    this.mB.decompose(this.sc, this.qB, this.vC);
    Vector3.LerpToRef(this.vB, this.vC, goal.w, this.vD);
    Quaternion.SlerpToRef(this.qA, this.qB, goal.w, this.qC);
    Matrix.ComposeToRef(this.sc.set(1, 1, 1), this.qC, this.vD, this.mC);
    Vector3.LerpToRef(pole, goal.pole, goal.w, pole);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.prop.dispose();
    this.weapon?.dispose();
    this.weapon = null;
    for (const l of [0, 1] as const) for (const m of this.meshesLod[l] ?? []) m.dispose(false, false);
    this.rig.dispose();
    this.holder.dispose();
    this.aimNode.dispose();
    this.root.dispose();
  }
}

/** Helper for UIs: the relation accent colour as Color3. */
export function relationColor(rel: Relation): Color3 {
  return hexColor(RELATION_COLORS[rel]);
}
