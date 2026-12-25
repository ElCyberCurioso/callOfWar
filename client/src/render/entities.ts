/**
 * EntityVisuals — renders every non-player entity (throwables, deployables, streaks, objectives)
 * from snapshot EntityState updates, with smoothed interpolation + short extrapolation.
 *
 *   const ents = new EntityVisuals(scene, assets, gfx);
 *   ents.upsert(state, 'enemy');      // on every snapshot, per entity
 *   ents.remove(id);                  // when it disappears
 *   ents.update(dtMs);                // every frame
 *
 * All models are procedural templates drawn as thin instances (entities/parts.ts): N entities of
 * a kind cost one draw call per template part. Colours: ally/self cyan, enemy red, neutral amber.
 * Zone / bomb-site visuals live in {@link ZoneVisuals} (re-exported here).
 */
import { EQUIPMENT_BY_ID } from '@zf/shared/content/equipment';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { EntityKind, EntityState } from '@zf/shared/types/game';
import type { AssetManager } from '../engine/assets';
import { particleScale, useCheapMaterials, type GraphicsSettings } from '../engine/graphicsSettings';
import { generateSprite } from '../engine/proceduralTextures';
import { BillboardSystem } from './effects/billboards';
import { TEMPLATES } from './entities/models';
import { EntityModels } from './entities/baked';
import { createGear, GearVisuals, type Gear } from './entities/gearVisuals';
import { BOMB_KIT, BOMB_SCREEN } from './entities/streakModels';
import { KEY_HEX, Template, TplCtx, type ColorKey, type FxMat, type PartMaterials } from './entities/parts';
import { runAll, type Steps } from '../core/slices';
import { getEmissiveMaterial, getPropMaterial, vertexColor, type PropMat } from './props/common';
import { addGlowMesh, addShadowCaster } from './sceneRegistry';

export { ZoneVisuals } from './entities/zones';
export type Relation = 'ally' | 'enemy' | 'self';

/** Mirrors shared/game/state.ts `ES` (EntityState.state): 0 idle/in flight, 1 active, 2 armed, 3 triggered, 4 disabled, 5 falling. */
const ES_ACTIVE = 1;
const ES_ARMED = 2;
const ES_TRIGGERED = 3;
const ES_DISABLED = 4;
const ES_FALLING = 5;

const SCOPE = 'entities';
const PI = Math.PI;
const TAU = PI * 2;

/** What the animated streaks remember between frames. */
interface Motion {
  /** Slow velocity: its distance to the real one is the acceleration. */
  sx: number;
  sz: number;
  tiltP: number;
  tiltR: number;
  spin: number;
  /** Last change of aim, last shot and number of shots seen. */
  lookT: number;
  shotT: number;
  shots: number;
  /** World aim of the last shot, and the smoothed gun angles. */
  aimYaw: number;
  aimPitch: number;
  gunYaw: number;
  gunPitch: number;
  /** Idle sweep of the turret, or how much a crate still swings. */
  sweep: number;
}

const BOMB_MS = 40000;
/** Bars of each digit (a..g), bit 0 = a; 10 = dash. */
const SEVEN_SEG: readonly number[] = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111, 64];
/** Folded angle of a turret leg (it hangs straight down) and its length. */
const LEG_FOLD = 0.927;
const LEG_LEN = 0.75;

function motion(now: number): Motion {
  return { sx: 0, sz: 0, tiltP: 0, tiltR: 0, spin: 0, lookT: now, shotT: -10, shots: 0, aimYaw: 0, aimPitch: 0, gunYaw: 0, gunPitch: 0, sweep: 0 };
}

/** Smoothstep of a time over its length. */
function ease(t: number, len: number): number {
  const k = t <= 0 ? 0 : t >= len ? 1 : t / len;
  return k * k * (3 - 2 * k);
}

interface Ent {
  motion: Motion;
  /** Memory of the throwables and deployables. */
  gear: Gear | null;
  id: number;
  kind: EntityKind;
  rel: Relation;
  key: ColorKey;
  // network target + velocity estimate
  tx: number;
  ty: number;
  tz: number;
  vx: number;
  vy: number;
  vz: number;
  lastT: number;
  // visual state
  x: number;
  y: number;
  z: number;
  yaw: number;
  tyaw: number;
  pitch: number;
  tpitch: number;
  heading: number;
  turn: number;
  baseYaw: number;
  hp: number;
  maxHp: number;
  state: number;
  stateT: number;
  timeLeft: number;
  born: number;
  phase: number;
  trailAcc: number;
  landedT: number;
  /** Still in the thrower's hand until this time (own throws only); 0 = not held. */
  heldUntil: number;
}

function angDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > PI) d -= TAU;
  else if (d < -PI) d += TAU;
  return d;
}

/** Crisp ground ring: bright 4 % rim, soft inner glow, faint fill. */
function ringTexture(scene: Scene): DynamicTexture {
  const S = 256;
  const tex = new DynamicTexture('ent:ring', { width: S, height: S }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, S, S);
  const h = S / 2;
  const g = ctx.createRadialGradient(h, h, 0, h, h, h);
  g.addColorStop(0, 'rgba(255,255,255,0.05)');
  g.addColorStop(0.8, 'rgba(255,255,255,0.08)');
  g.addColorStop(0.92, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.955, 'rgba(255,255,255,1)');
  g.addColorStop(0.985, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  tex.update(true);
  tex.hasAlpha = true;
  return tex;
}

/** Simple hash noise in [0,1). */
function noise(t: number): number {
  const s = Math.sin(t * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

export class EntityVisuals {
  /** Own throw in progress: when the hand opens (clock of `update`) and where it is. */
  private releaseAt = 0;
  private readonly hand = { x: 0, y: 0, z: 0 };
  private gfx: GraphicsSettings;
  private cheap: boolean;
  private readonly ents = new Map<number, Ent>();
  private readonly list: Ent[] = [];
  private readonly templates = new Map<string, Template>();
  private readonly tplList: Template[] = [];
  private readonly fxMats = new Map<string, StandardMaterial>();
  private readonly fxTex: { stripes: DynamicTexture; hex: DynamicTexture; ring: DynamicTexture };
  private keyCol: Record<ColorKey, Color4>;
  private readonly trail: BillboardSystem;
  private readonly mats: PartMaterials;
  private models: EntityModels;
  private readonly gear: GearVisuals;
  private time = 0;
  private disposed = false;
  // scratch
  private readonly mA = new Matrix();
  private readonly mB = new Matrix();
  private readonly mC = new Matrix();
  private readonly mD = new Matrix();
  private readonly mS = new Matrix();
  private readonly mE = new Matrix();
  private readonly mF = new Matrix();
  private readonly vA = new Vector3();

  constructor(
    readonly scene: Scene,
    readonly assets: AssetManager,
    gfx: GraphicsSettings,
  ) {
    this.gfx = gfx;
    this.cheap = useCheapMaterials(gfx);
    this.keyCol = this.makeKeyColors();
    const dt = (kind: Parameters<typeof generateSprite>[0], size: number, name: string): DynamicTexture => {
      const t = new DynamicTexture(name, generateSprite(kind, size), scene, true);
      t.update(true);
      t.hasAlpha = true;
      return t;
    };
    this.fxTex = {
      stripes: dt('stripesAlpha', 128, 'ent:stripes'),
      hex: dt('hexGrid', 256, 'ent:hex'),
      ring: ringTexture(scene),
    };
    this.fxTex.stripes.vScale = 14;
    this.fxTex.hex.uScale = 10;
    this.fxTex.hex.vScale = 5;
    this.models = new EntityModels(assets, gfx);
    this.mats = {
      baked: this.models,
      prop: (m: PropMat): Material => getPropMaterial(this.assets, SCOPE, m, this.gfx),
      emissive: (hex: string): Material => getEmissiveMaterial(this.assets, SCOPE, hex, 2.2, this.gfx),
      fx: (kind: FxMat, key: ColorKey): Material => this.fxMaterial(kind, key),
      keyColor: (key: ColorKey): Color4 => this.keyCol[key],
      register: (mesh: Mesh, role): void => {
        if (role === 'solid') addShadowCaster(this.scene, mesh);
        else if (role === 'glow') addGlowMesh(this.scene, mesh);
        else mesh.alphaIndex = 45;
      },
    };
    this.trail = new BillboardSystem(scene, 'ent:trail', assets.sprite('smoke'), { capacity: 256, blend: 'alpha', sort: true, alphaIndex: 38 });
    this.gear = new GearVisuals(scene, (id) => this.tpl(id), this.trail);
  }

  private makeKeyColors(): Record<ColorKey, Color4> {
    return {
      ally: vertexColor(KEY_HEX.ally, this.cheap),
      enemy: vertexColor(KEY_HEX.enemy, this.cheap),
      neutral: vertexColor(KEY_HEX.neutral, this.cheap),
    };
  }

  private fxMaterial(kind: FxMat, key: ColorKey): StandardMaterial {
    const k = `${kind}:${key}`;
    let m = this.fxMats.get(k);
    if (m) return m;
    m = new StandardMaterial(`ent:fx:${k}`, this.scene);
    const col = Color3.FromHexString(KEY_HEX[key]);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = col;
    m.disableDepthWrite = true;
    m.backFaceCulling = false;
    m.alphaMode = 1; // additive
    m.alpha = 0.99;
    switch (kind) {
      case 'holo':
        m.opacityTexture = this.fxTex.stripes;
        m.backFaceCulling = true;
        m.emissiveColor = col.scale(0.75);
        m.opacityFresnelParameters = new FresnelParameters({ bias: 0.05, power: 1.8, leftColor: Color3.White(), rightColor: new Color3(0.12, 0.12, 0.12) });
        break;
      case 'dome':
        // front faces only: from inside the field the fresnel would saturate every back face
        m.backFaceCulling = true;
        m.opacityTexture = this.fxTex.hex;
        m.emissiveColor = col.scale(0.32);
        m.opacityFresnelParameters = new FresnelParameters({ bias: 0.0, power: 3.5, leftColor: Color3.White(), rightColor: new Color3(0.04, 0.04, 0.04) });
        break;
      case 'ring':
        m.opacityTexture = this.fxTex.ring;
        m.zOffset = -2;
        break;
      case 'beam':
        m.opacityTexture = this.fxTex.stripes;
        m.emissiveColor = col.scale(0.9);
        break;
      case 'rotor':
        m.alphaMode = 2;
        m.emissiveColor = new Color3(0.05, 0.05, 0.06);
        m.alpha = 0.3;
        break;
    }
    this.fxMats.set(k, m);
    return m;
  }

  private tpl(id: string): Template {
    let t = this.templates.get(id);
    if (t) return t;
    const ctx = new TplCtx(this.cheap, this.models);
    const build = TEMPLATES[id] ?? TEMPLATES['frag'];
    build?.(ctx);
    t = new Template(this.scene, id, ctx, this.mats);
    this.templates.set(id, t);
    this.tplList.push(t);
    return t;
  }

  // ------------------------------------------------------------------ API

  get count(): number {
    return this.list.length;
  }

  /** Inserts or updates an entity from a snapshot. dtMs = snapshot interval (optional). */
  upsert(s: EntityState, relation: Relation, dtMs?: number): void {
    if (this.disposed) return;
    const key: ColorKey = relation === 'enemy' ? 'enemy' : 'ally';
    let e = this.ents.get(s.id);
    const now = this.time;
    if (!e || e.kind !== s.kind) {
      if (e) this.remove(s.id);
      const yaw = s.yaw ?? 0;
      e = {
        id: s.id,
        kind: s.kind,
        rel: relation,
        key,
        tx: s.pos.x,
        ty: s.pos.y,
        tz: s.pos.z,
        vx: 0,
        vy: 0,
        vz: 0,
        lastT: now,
        x: s.pos.x,
        y: s.pos.y,
        z: s.pos.z,
        yaw,
        tyaw: yaw,
        pitch: s.pitch ?? 0,
        tpitch: s.pitch ?? 0,
        heading: yaw,
        turn: 0,
        baseYaw: yaw,
        hp: s.hp ?? 1,
        maxHp: s.maxHp ?? s.hp ?? 1,
        state: s.state ?? 0,
        stateT: now,
        timeLeft: s.timeLeftMs ?? -1,
        born: now,
        phase: ((s.id * 0.6180339887) % 1) * TAU,
        trailAcc: 0,
        landedT: s.kind === 'supply_drop' && (s.state ?? 0) !== ES_FALLING ? now - 10 : -1,
        heldUntil: relation === 'self' && now < this.releaseAt && s.kind in EQUIPMENT_BY_ID ? this.releaseAt : 0,
        motion: motion(now),
        gear: createGear(s.kind, s.state ?? 0, s.timeLeftMs ?? -1, s.hp ?? 1),
      };
      if (s.kind === 'strike_missile') e.vy = -70;
      this.ents.set(s.id, e);
      this.list.push(e);
    } else {
      const dt = dtMs !== undefined ? dtMs / 1000 : now - e.lastT;
      const dx = s.pos.x - e.tx,
        dy = s.pos.y - e.ty,
        dz = s.pos.z - e.tz;
      const jump = Math.hypot(dx, dy, dz);
      if (jump > 30) {
        // teleport / respawn
        e.x = s.pos.x;
        e.y = s.pos.y;
        e.z = s.pos.z;
        e.vx = e.vy = e.vz = 0;
      } else if (dt > 0.004) {
        const k = 0.6;
        e.vx += (dx / dt - e.vx) * k;
        e.vy += (dy / dt - e.vy) * k;
        e.vz += (dz / dt - e.vz) * k;
      }
      e.tx = s.pos.x;
      e.ty = s.pos.y;
      e.tz = s.pos.z;
      e.lastT = now;
      e.rel = relation;
      e.key = key;
      if (Math.abs(angDiff(s.yaw ?? e.tyaw, e.tyaw)) + Math.abs((s.pitch ?? e.tpitch) - e.tpitch) > 0.004) e.motion.lookT = now;
      if (s.yaw !== undefined) e.tyaw = s.yaw;
      if (s.pitch !== undefined) e.tpitch = s.pitch;
      if (s.hp !== undefined) e.hp = s.hp;
      if (s.maxHp !== undefined) e.maxHp = s.maxHp;
      const st = s.state ?? e.state;
      if (st !== e.state) {
        if (e.kind === 'supply_drop' && e.state === ES_FALLING && st !== ES_FALLING) e.landedT = now;
        e.state = st;
        e.stateT = now;
      }
      e.timeLeft = s.timeLeftMs ?? -1;
    }
  }

  /**
   * A streak has fired (`shot` event whose weaponId is an entity kind): recoil, spinning barrels, flash, and its guns
   * turn to the point they hit. The event names the owner, so the shooter is the nearest entity of that kind.
   */
  fired(kind: string, from: Readonly<{ x: number; y: number; z: number }>, to?: Readonly<{ x: number; y: number; z: number }>): void {
    let best: Ent | null = null;
    let bd = 36;
    for (let i = 0; i < this.list.length; i++) {
      const e = this.list[i] as Ent;
      if (e.kind !== kind) continue;
      const d = (e.tx - from.x) ** 2 + (e.ty - from.y) ** 2 + (e.tz - from.z) ** 2;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    if (!best) return;
    const m = best.motion;
    m.shotT = m.lookT = this.time;
    m.shots++;
    if (to) {
      m.aimYaw = Math.atan2(to.x - from.x, to.z - from.z);
      m.aimPitch = -Math.atan2(to.y - from.y, Math.hypot(to.x - from.x, to.z - from.z));
    }
  }

  /**
   * The local player is throwing: the simulation launches the object as soon as the key goes down, but the hand opens
   * `releaseIn` seconds later, at `hand`. Until then their own object stays hidden.
   */
  throwing(releaseIn: number, hand: Readonly<{ x: number; y: number; z: number }>): void {
    this.releaseAt = this.time + releaseIn;
    this.hand.x = hand.x;
    this.hand.y = hand.y;
    this.hand.z = hand.z;
  }

  remove(id: number): void {
    const e = this.ents.get(id);
    if (!e) return;
    this.ents.delete(id);
    const i = this.list.indexOf(e);
    if (i >= 0) {
      const last = this.list.pop() as Ent;
      if (i < this.list.length) this.list[i] = last;
    }
  }

  /**
   * Builds every template and its colours, one per step, during loading instead of on the first grenade / streak.
   * They stay hidden: `warmScene` compiles their shaders.
   */
  *prewarmSteps(): Steps<void> {
    this.yawM(this.mA, 0, 0, -5000, 0);
    for (const id of Object.keys(TEMPLATES)) {
      const t = this.tpl(id);
      t.begin();
      for (const key of id === 'bomb' ? (['ally', 'enemy', 'neutral'] as const) : (['ally', 'enemy'] as const)) {
        t.draw(this.mA, key, true, 0.5);
        yield;
      }
      // hidden again: nothing is drawn
      t.begin();
      t.end();
    }
  }

  /** The same in one go (dev pages); without `warmScene` the shaders compile when first seen. */
  prewarm(): void {
    runAll(this.prewarmSteps());
  }

  /** Interpolated visual position (HUD markers, audio). */
  getVisualPosition(id: number, out: Vector3): boolean {
    const e = this.ents.get(id);
    if (!e) return false;
    out.set(e.x, e.y, e.z);
    return true;
  }

  clear(): void {
    this.ents.clear();
    this.list.length = 0;
    this.trail.clear();
    for (const t of this.tplList) {
      t.begin();
      t.end();
    }
  }

  setGraphics(gfx: GraphicsSettings): void {
    const cheap = useCheapMaterials(gfx);
    this.gfx = gfx;
    this.mats.baked = this.models = new EntityModels(this.assets, gfx);
    if (cheap !== this.cheap) {
      this.cheap = cheap;
      this.keyCol = this.makeKeyColors();
      for (const t of this.tplList) t.dispose();
      this.tplList.length = 0;
      this.templates.clear();
    }
  }

  /** Draw calls currently used by entity parts (diagnostics). */
  drawCalls(): number {
    let n = 0;
    for (const t of this.tplList) n += t.drawCalls;
    return n + (this.trail.count > 0 ? 1 : 0);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const t of this.tplList) t.dispose();
    this.tplList.length = 0;
    this.templates.clear();
    for (const m of this.fxMats.values()) m.dispose(false, false);
    this.fxMats.clear();
    this.fxTex.stripes.dispose();
    this.fxTex.hex.dispose();
    this.fxTex.ring.dispose();
    this.trail.dispose();
    this.ents.clear();
    this.list.length = 0;
  }

  // ------------------------------------------------------------------ frame

  update(dtMs: number): void {
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    this.time += dt;
    for (const t of this.tplList) t.begin();
    for (let i = 0; i < this.list.length; i++) {
      const e = this.list[i] as Ent;
      if (e.heldUntil > this.time) continue;
      if (e.heldUntil > 0) {
        // it leaves the hand now and catches up with the simulated one
        e.heldUntil = 0;
        e.born = this.time;
        e.x = this.hand.x;
        e.y = this.hand.y;
        e.z = this.hand.z;
      }
      this.integrate(e, dt);
      this.draw(e, dt);
    }
    for (const t of this.tplList) t.end();
    this.trail.update(dt, this.scene.activeCamera);
  }

  private integrate(e: Ent, dt: number): void {
    const ahead = Math.min(this.time - e.lastT, 0.25);
    const px = e.tx + e.vx * ahead;
    const py = e.ty + e.vy * ahead;
    const pz = e.tz + e.vz * ahead;
    const k = 1 - Math.exp(-dt * 14);
    e.x += (px - e.x) * k;
    e.y += (py - e.y) * k;
    e.z += (pz - e.z) * k;
    e.yaw += angDiff(e.tyaw, e.yaw) * k;
    e.pitch += (e.tpitch - e.pitch) * k;
    // heading from motion (aircraft / drones / thrown objects)
    const hs = Math.hypot(e.vx, e.vz);
    if (hs > 1.5) {
      const h = Math.atan2(e.vx, e.vz);
      const d = angDiff(h, e.heading);
      const kk = 1 - Math.exp(-dt * 4);
      e.heading += d * kk;
      e.turn += (d * kk) / Math.max(dt, 1e-4) - e.turn * Math.min(1, dt * 3);
    } else e.turn *= Math.max(0, 1 - dt * 3);
  }

  // ------------------------------------------------------------------ matrix helpers

  /** out = Scale(s) · RotY(yaw) · T(x,y,z). */
  private yawM(out: Matrix, yaw: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): Matrix {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    Matrix.FromValuesToRef(c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1, out);
    return out;
  }

  /** out = Scale(s) · RotYawPitchRoll · T. */
  private yprM(out: Matrix, yaw: number, pitch: number, roll: number, x: number, y: number, z: number, s = 1): Matrix {
    Matrix.RotationYawPitchRollToRef(yaw, pitch, roll, out);
    if (s !== 1) {
      Matrix.ScalingToRef(s, s, s, this.mS);
      this.mS.multiplyToRef(out, this.mD);
      out.copyFrom(this.mD);
    }
    out.setTranslationFromFloats(x, y, z);
    return out;
  }

  /** out = local · parent. */
  private child(local: Matrix, parent: Matrix, out: Matrix): Matrix {
    local.multiplyToRef(parent, out);
    return out;
  }

  /** out = RotX(pitch) · T(x,y,z). */
  private pitchM(out: Matrix, pitch: number, x: number, y: number, z: number): Matrix {
    Matrix.RotationXToRef(pitch, out);
    out.setTranslationFromFloats(x, y, z);
    return out;
  }

  /** Flash of a gun at `z` along its matrix, while the last shot is fresh. */
  private flash(gun: Matrix, z: number, size: number, e: Ent): void {
    if (this.time - e.motion.shotT > 0.045) return;
    const k = size * (0.7 + 0.6 * noise(e.motion.shots + e.id));
    Matrix.RotationZToRef(e.motion.shots * 2.4, this.mE);
    Matrix.ScalingToRef(k, k, k, this.mS);
    this.mE.multiplyToRef(this.mS, this.mF);
    this.mF.setTranslationFromFloats(0, 0, z);
    this.tpl('gun_flash').draw(this.child(this.mF, gun, this.mE), e.key, true);
  }

  /** Remaining time on the screen of the bomb (m:ss), or dashes when the server does not send it. */
  private bombClock(M: Matrix, ms: number): void {
    const seg = this.tpl('bomb_seg');
    const S = BOMB_SCREEN;
    const left = Math.max(0, Math.ceil(ms / 1000));
    for (let d = 0; d < 3; d++) {
      const n = ms < 0 ? 10 : d === 0 ? Math.floor(left / 60) % 10 : d === 1 ? Math.floor((left % 60) / 10) : left % 10;
      const bits = SEVEN_SEG[n] as number;
      const cx = S.x + 0.036 - (d === 0 ? 0 : 0.034 + (d - 1) * 0.026);
      for (let i = 0; i < 7; i++) {
        if (!(bits & (1 << i))) continue;
        const flat = i === 0 || i === 3 || i === 6;
        const u = flat ? 0 : i < 3 ? 0.5 : -0.5;
        const v = i === 0 ? 0.5 : i === 3 ? -0.5 : i === 6 ? 0 : i === 1 || i === 5 ? 0.25 : -0.25;
        this.yawM(this.mB, flat ? 0 : PI / 2, cx - u * S.w, S.y, S.z - v * S.h, flat ? S.w * 0.8 : S.h * 0.4);
        seg.draw(this.child(this.mB, M, this.mC), 'neutral', true);
      }
    }
    for (let i = -1; i <= 1; i += 2) seg.draw(this.child(this.yawM(this.mB, 0, S.x + 0.019, S.y, S.z + i * 0.006, 0.0034), M, this.mC), 'neutral', true);
  }

  private blink(hz: number, duty: number, phase: number): boolean {
    const t = this.time * hz + phase;
    return t - Math.floor(t) < duty;
  }

  // ------------------------------------------------------------------ per kind

  private draw(e: Ent, dt: number): void {
    const key = e.key;
    const disabled = e.state === ES_DISABLED;
    const t = this.time;
    const age = t - e.born;
    if (this.gear.draw(e, t, dt, particleScale(this.gfx))) return;
    switch (e.kind) {
      case 'ping_marker': {
        const fade = e.timeLeft >= 0 && e.timeLeft < 600 ? e.timeLeft / 600 : 1;
        const by = e.y + 1.3 + Math.sin(t * 2.4 + e.phase) * 0.08;
        this.tpl('ping').draw(this.yawM(this.mA, t * 1.8, e.x, by, e.z), key, fade > 0.25);
        this.tpl('beam_fx').draw(this.yawM(this.mB, 0, e.x, e.y, e.z, 0.05, 24, 0.05), key, false, 0.6 * fade);
        const p = (t * 0.9) % 1;
        const r = 0.3 + p * 1.6;
        this.tpl('ring_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.04, e.z, r, 1, r), key, false, (1 - p) * 0.8 * fade);
        break;
      }
      case 'bomb': {
        const planted = e.state === ES_ARMED || e.state === ES_ACTIVE || e.state === ES_FALLING;
        const M = this.yawM(this.mA, e.baseYaw, e.x, e.y, e.z);
        this.tpl('bomb').draw(M, 'neutral', true);
        // without a countdown from the server, urgency comes from the time since it was planted
        const left = e.timeLeft > 0 ? e.timeLeft : BOMB_MS - (t - e.stateT) * 1000;
        const hz = planted ? Math.min(8, 1 + 7 * Math.max(0, 1 - left / BOMB_MS)) : 0.7;
        e.motion.spin += dt * hz; // phase of the blink: it speeds up without jumps
        const on = e.motion.spin % 1 < 0.3;
        if (this.models.has('rachas', BOMB_KIT)) {
          // dropped, it is a closed case; planted, the lid opens and the screen lights up
          const o = planted ? ease(t - e.stateT, 0.7) : 0;
          this.pitchM(this.mB, -(1.9 * o + 0.12 * Math.sin(o * PI)), 0, 0.105, -0.15);
          this.tpl('bomb_lid').draw(this.child(this.mB, M, this.mC), 'neutral', true);
          if (o > 0.6 && (left > 10000 || !on)) this.bombClock(M, e.timeLeft > 0 ? e.timeLeft : -1);
          if (on) this.tpl('bomb_led').draw(this.child(o > 0.3 ? this.yawM(this.mB, 0, 0.16, 0.12, 0.016, 0.5, 0.5, 0.5) : this.yawM(this.mB, 0, 0, 0.092, 0.151, 0.5, 0.5, 0.5), M, this.mC), 'neutral', true);
        } else if (on) this.tpl('bomb_led').draw(this.child(this.yawM(this.mB, 0, 0.16, 0.18, 0.1), M, this.mC), 'neutral', true);
        const p = (t * (planted ? 1.2 : 0.7)) % 1;
        const r = 0.3 + p * (planted ? 2.2 : 1.4);
        this.tpl('ring_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.03, e.z, r, 1, r), planted ? key : 'neutral', false, (1 - p) * 0.7);
        break;
      }
      case 'scout_drone':
      case 'combat_drone': {
        const big = e.kind === 'combat_drone';
        const m = e.motion;
        const fy = Math.sin(e.yaw),
          fz = Math.cos(e.yaw);
        // it leans a little with its speed and a lot when it speeds up, brakes or changes course
        const ks = 1 - Math.exp(-dt * 3);
        m.sx += (e.vx - m.sx) * ks;
        m.sz += (e.vz - m.sz) * ks;
        const lx = e.vx * 0.028 + (e.vx - m.sx) * 0.07,
          lz = e.vz * 0.028 + (e.vz - m.sz) * 0.07;
        const kt = 1 - Math.exp(-dt * 7);
        m.tiltP += (Math.max(-0.42, Math.min(0.42, lx * fy + lz * fz)) - m.tiltP) * kt;
        m.tiltR += (Math.max(-0.42, Math.min(0.42, lz * fy - lx * fz)) - m.tiltR) * kt;
        const shake = big ? 0.004 : 0.006;
        const pitch = m.tiltP + (disabled ? Math.sin(t * 7) * 0.15 : Math.sin(t * 43 + e.phase) * shake);
        const roll = m.tiltR + (disabled ? Math.cos(t * 5) * 0.2 : Math.sin(t * 51) * shake);
        const bob = Math.sin(t * 2 + e.phase) * 0.05;
        const M = this.yprM(this.mA, e.yaw, pitch, roll, e.x, e.y + bob, e.z);
        this.tpl(e.kind).draw(M, key, !disabled);
        const off = big ? 0.5 : 0.26;
        const ry = big ? 0.03 : 0.065;
        const rotor = this.tpl(big ? 'rotor_duct' : 'rotor_small');
        const arm = this.tpl(big ? 'drone_duct' : 'scout_arm');
        m.spin += dt * (disabled ? 6 : 55 * (0.2 + 0.8 * ease(age, 0.8)));
        for (let i = 0; i < 4; i++) {
          // right-front, right-back, left-back, left-front: neighbours turn opposite ways
          const sx = i < 2 ? off : -off,
            sz = i === 0 || i === 3 ? off : -off;
          const a = (i * PI) / 2;
          arm.draw(this.child(this.yawM(this.mB, a, big ? sx : 0, 0, big ? sz : 0), M, this.mC), key, false);
          rotor.draw(this.child(this.yawM(this.mB, (m.spin + i) * (i % 2 ? 1 : -1), sx, ry, sz), M, this.mC), key, false, 1);
        }
        if (big) {
          // the pod follows the last target and searches from side to side when there is none
          const hot = t - m.shotT < 1.2;
          const gy = hot ? Math.max(-0.7, Math.min(0.7, angDiff(m.aimYaw, e.yaw))) : Math.sin(t * 0.9 + e.phase) * 0.35;
          const gp = hot ? m.aimPitch - pitch : disabled ? 0.7 : 0.26 + Math.sin(t * 0.6) * 0.1;
          const kg = 1 - Math.exp(-dt * (hot ? 20 : 4));
          m.gunYaw += (gy - m.gunYaw) * kg;
          m.gunPitch += (Math.max(-0.1, Math.min(1.3, gp)) - m.gunPitch) * kg;
          this.yprM(this.mB, m.gunYaw, m.gunPitch, 0, 0, -0.16, 0.12);
          const kick = 0.022 * Math.max(0, 1 - (t - m.shotT) / 0.08);
          Matrix.TranslationToRef(0, 0, -kick, this.mC);
          this.child(this.mC, this.mB, this.mD);
          const G = this.child(this.mD, M, this.mC);
          this.tpl('drone_gun').draw(G, key, false);
          this.flash(G, 0.56, 0.3, e);
        } else {
          // gimbal: it keeps the horizon while the body leans, and scans the ground
          Vector3.TransformCoordinatesFromFloatsToRef(0, -0.07, 0.15, M, this.vA);
          const gy = disabled ? 0 : Math.sin(t * 0.7 + e.phase) * 0.95 + Math.sin(t * 1.9 + e.phase) * 0.15;
          const gp = disabled ? 1.2 : 0.55 + Math.sin(t * 0.43 + e.phase) * 0.3;
          this.tpl('scout_cam').draw(this.yprM(this.mB, e.yaw + gy, gp, 0, this.vA.x, this.vA.y, this.vA.z), key, !disabled);
        }
        break;
      }
      case 'auto_turret': {
        const m = e.motion;
        // set down with the legs folded: they open, the column comes down and then the gun wakes up
        const open = ease(age, 0.55);
        const fold = LEG_FOLD * (1 - open);
        const lift = LEG_LEN * Math.cos(LEG_FOLD - fold) - 0.45;
        const wake = ease(age - 0.5, 0.45);
        const M = this.yawM(this.mA, e.baseYaw, e.x, e.y + lift, e.z);
        this.tpl('turret_base').draw(M, key, false);
        const leg = this.tpl('turret_leg');
        for (let i = 0; i < 3; i++) {
          Matrix.RotationXToRef(fold, this.mB);
          this.child(this.mB, this.yawM(this.mC, (i / 3) * TAU + PI / 3, 0, 0.45, 0), this.mD);
          leg.draw(this.child(this.mD, M, this.mC), key, false);
        }
        // nothing to aim at for a while: slow sweep over its sector
        const quiet = t - m.lookT - 2.5;
        const seek = !disabled && quiet > 0;
        const want = seek ? Math.sin(quiet * 0.75) * 0.8 : 0;
        m.sweep += (want - m.sweep) * (1 - Math.exp(-dt * (seek ? 6 : 10)));
        const H = this.yawM(this.mB, e.yaw + m.sweep, e.x, e.y + lift + 0.8, e.z);
        this.tpl('turret_head').draw(H, key, !disabled && wake > 0.4);
        const aimed = seek ? 0.04 + Math.sin(quiet * 0.5) * 0.06 : -e.pitch;
        const kg = 1 - Math.exp(-dt * 14);
        m.gunPitch += ((disabled ? 0.45 : aimed) - m.gunPitch) * kg;
        const G = this.child(this.pitchM(this.mC, m.gunPitch + (1 - wake) * 0.42, 0, 0.14, 0.06), H, this.mD);
        this.tpl('turret_gun').draw(G, key, false);
        Matrix.TranslationToRef(0, 0, -0.045 * Math.max(0, 1 - (t - m.shotT) / 0.085), this.mA);
        this.tpl('turret_barrel').draw(this.child(this.mA, G, this.mC), key, false);
        this.flash(G, 0.9, 0.34, e);
        break;
      }
      case 'gunship': {
        const m = e.motion;
        const heading = Math.hypot(e.vx, e.vz) > 2 ? e.heading : e.yaw;
        const roll = Math.max(-0.5, Math.min(0.5, -e.turn * 1.6)) + Math.sin(t * 0.9 + e.phase) * 0.012;
        const M = this.yprM(this.mA, heading, 0.03 + Math.sin(t * 0.55) * 0.008, roll, e.x, e.y + Math.sin(t * 0.7) * 0.4, e.z);
        this.tpl('gunship').draw(M, key, !disabled);
        const prop = this.tpl('gunship_prop');
        for (let sx = -1; sx <= 1; sx += 2) {
          Matrix.RotationZToRef(t * 28 * sx, this.mB);
          this.mB.setTranslationFromFloats(sx * 4, 0.6, 2.75);
          prop.draw(this.child(this.mB, M, this.mC), key, false, 1);
        }
        // side guns: down to the centre of the circle it flies, or to the last thing they shot at
        const hot = t - m.shotT < 1.5;
        const gy = hot ? Math.max(-0.6, Math.min(0.6, angDiff(m.aimYaw, heading - PI / 2))) : Math.sin(t * 0.5 + e.phase) * 0.18;
        const gp = hot ? m.aimPitch - roll : disabled ? 0.9 : 0.5 + Math.sin(t * 0.37) * 0.08;
        const kg = 1 - Math.exp(-dt * (hot ? 9 : 2.5));
        m.gunYaw += (gy - m.gunYaw) * kg;
        m.gunPitch += (Math.max(0, Math.min(1, gp)) - m.gunPitch) * kg;
        // the rotary gun spins up while it fires; the slow one kicks once every eight shots
        m.tiltP += ((t - m.shotT < 0.4 ? 42 : 0) - m.tiltP) * (1 - Math.exp(-dt * 4));
        m.spin += dt * m.tiltP;
        this.yprM(this.mB, m.gunYaw - PI / 2, m.gunPitch, m.spin, -0.78, -0.16, -0.6);
        const R = this.child(this.mB, M, this.mC);
        this.tpl('gunship_rot').draw(R, key, false);
        this.flash(R, 0.92, 0.9, e);
        if (m.shots % 8 === 1 && t - m.shotT < 0.02) m.tiltR = 1;
        m.tiltR = Math.max(0, m.tiltR - dt * 2.2);
        this.yprM(this.mB, m.gunYaw - PI / 2, m.gunPitch, 0, -0.74, -0.16, 1.2);
        Matrix.TranslationToRef(0, 0, -0.32 * m.tiltR * m.tiltR, this.mC);
        this.child(this.mC, this.mB, this.mD);
        this.tpl('gunship_gun').draw(this.child(this.mD, M, this.mC), key, false);
        break;
      }
      case 'strike_marker': {
        const M = this.yawM(this.mA, 0, e.x, e.y, e.z);
        // the strobe hurries as the strike gets closer
        e.motion.spin += dt * Math.min(12, 2 + age * 2.6);
        this.tpl('marker').draw(M, key, e.motion.spin % 1 < 0.5);
        this.tpl('beam_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.5, e.z, 0.04, 70, 0.04), key, false, 0.7);
        const W = 8;
        this.tpl('ring_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.05, e.z, W, 1, W), key, false, 0.45 + 0.25 * Math.sin(t * 6));
        const p = (t * 1.2) % 1;
        const r = W * (1 - p) + 0.3;
        this.tpl('ring_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.06, e.z, r, 1, r), key, false, p * 0.7);
        break;
      }
      case 'strike_missile': {
        let dx = e.vx,
          dy = e.vy,
          dz = e.vz;
        let l = Math.hypot(dx, dy, dz);
        if (l < 5) {
          dx = 0;
          dy = -1;
          dz = 0;
          l = 1;
        }
        dx /= l;
        dy /= l;
        dz /= l;
        // basis with +Y along the flight direction (model nose = +Y)
        let ax = 1,
          ay = 0,
          az = 0;
        if (Math.abs(dx) > 0.9) {
          ax = 0;
          az = 1;
        }
        // X = normalize(a - (a·d)d)
        const ad = ax * dx + ay * dy + az * dz;
        let xx = ax - ad * dx,
          xy = ay - ad * dy,
          xz = az - ad * dz;
        const xl = Math.hypot(xx, xy, xz) || 1;
        xx /= xl;
        xy /= xl;
        xz /= xl;
        const zx = xy * dz - xz * dy,
          zy = xz * dx - xx * dz,
          zz = xx * dy - xy * dx;
        Matrix.FromValuesToRef(xx, xy, xz, 0, dx, dy, dz, 0, zx, zy, zz, 0, e.x, e.y, e.z, 1, this.mA);
        // slow roll, tail fins that spring open and a flame that never holds still
        const M = this.child(this.yawM(this.mB, t * 1.6 + e.phase, 0, 0, 0), this.mA, this.mC);
        this.tpl('missile').draw(M, key, true);
        const fin = this.tpl('missile_fin');
        const shut = 1.45 * (1 - ease(age, 0.22));
        for (let i = 0; i < 4; i++) {
          const a = (i * PI) / 2;
          fin.draw(this.child(this.yawM(this.mB, a + shut, Math.sin(a) * 0.165, -0.95, Math.cos(a) * 0.165), M, this.mD), key, false);
        }
        const f = noise(Math.floor(t * 45) + e.id);
        const fw = 0.8 + 0.35 * f;
        this.tpl('missile_flame').draw(this.child(this.yawM(this.mB, 0, 0, -1.33, 0, fw, 0.75 + 0.6 * f, fw), M, this.mD), key, true);
        // smoke trail
        e.trailAcc += dt * (40 + 50 * particleScale(this.gfx));
        while (e.trailAcc >= 1) {
          e.trailAcc -= 1;
          const s = this.trail.reset();
          const back = 1.6 + Math.random() * 1.5;
          s.x = e.x - dx * back;
          s.y = e.y - dy * back;
          s.z = e.z - dz * back;
          s.vx = (Math.random() - 0.5) * 0.6;
          s.vy = 0.3;
          s.vz = (Math.random() - 0.5) * 0.6;
          s.drag = 0.6;
          s.life = 1.6 + Math.random() * 0.8;
          s.s0 = 0.4;
          s.s1 = 1.8;
          s.curve = 1;
          s.rot = Math.random() * TAU;
          s.r = s.g = s.b = 0.78;
          s.a = 0.55;
          s.fadeIn = 0.03;
          s.fadeOut = 0.5;
          this.trail.emit();
        }
        break;
      }
      case 'supply_drop': {
        const falling = e.state === ES_FALLING;
        const m = e.motion;
        const since = e.landedT >= 0 ? t - e.landedT : -1;
        // it hangs from the lines and swings; the ground stops it
        m.sweep += ((falling ? Math.min(1, age * 2) : 0) - m.sweep) * (1 - Math.exp(-dt * (falling ? 4 : 16)));
        const hit = since >= 0 && since < 0.5 ? Math.exp(-since * 9) * Math.sin(since * 26) * 0.05 : 0;
        const M = this.yprM(this.mA, e.baseYaw + Math.sin(t * 0.6 + e.phase) * 0.12 * m.sweep, Math.sin(t * 1.7 + e.phase) * 0.055 * m.sweep + hit, Math.sin(t * 1.3 + e.phase) * 0.07 * m.sweep, e.x, e.y + Math.abs(hit) * 0.7, e.z);
        this.tpl('drop_crate').draw(M, key, falling ? this.blink(2, 0.5, 0) : true);
        if (falling || (since >= 0 && since < 3.6)) {
          // it fills with air, breathes on the way down and, once the load is on the floor, spills it and falls aside
          const fill = ease(age, 0.75);
          const c = falling ? 0 : ease(since, 1.7);
          const puff = Math.sin(t * 5.2 + e.phase) * 0.02 + (falling ? 0.12 * Math.sin(Math.min(1, age / 0.9) * PI) * fill : 0);
          const sw = (0.16 + 0.84 * fill + puff) * (1 - 0.36 * c);
          const sy = (1.12 - 0.12 * fill - puff) * (1 - 0.93 * c) + 0.02 * c * Math.sin(t * 9);
          const away = e.phase;
          Matrix.RotationYawPitchRollToRef(0, Math.sin(t * 1.7 + e.phase - 0.7) * 0.05 * m.sweep + 0.1 * Math.sin(c * PI), Math.sin(t * 1.3 + e.phase - 0.7) * 0.08 * m.sweep, this.mB);
          Matrix.FromValuesToRef(sw, 0, 0, 0, 0, sy, 0, 0, 0, 0, sw, 0, 0, -2 * sy, 0, 1, this.mC);
          this.mC.multiplyToRef(this.mB, this.mD);
          Matrix.TranslationToRef(Math.sin(away) * 2.1 * c, 2 - 1.85 * c - 0.7 * ease(since - 2.7, 0.9), Math.cos(away) * 2.1 * c, this.mB);
          this.mD.multiplyToRef(this.mB, this.mC);
          this.tpl('chute').draw(this.child(this.mC, M, this.mD), key, false);
          if (c < 0.9) {
            Matrix.FromValuesToRef(1, 0, 0, 0, 0, 1 - c, 0, 0, 0, 0, 1, 0, 0, 1.24 * c, 0, 1, this.mB);
            this.tpl('chute_risers').draw(this.child(this.mB, M, this.mC), key, false);
          }
        }
        // dust under the load
        if (since >= 0 && since < 0.22) {
          for (let n = Math.ceil(dt * 90 * particleScale(this.gfx)); n > 0; n--) {
            const s = this.trail.reset();
            const a = Math.random() * TAU;
            s.x = e.x + Math.sin(a) * 0.8;
            s.y = e.y + 0.1;
            s.z = e.z + Math.cos(a) * 0.8;
            s.vx = Math.sin(a) * 3.2;
            s.vy = 0.5 + Math.random() * 0.5;
            s.vz = Math.cos(a) * 3.2;
            s.drag = 3;
            s.life = 0.9 + Math.random() * 0.5;
            s.s0 = 0.35;
            s.s1 = 1.5;
            s.curve = 1;
            s.rot = Math.random() * TAU;
            s.r = 0.9;
            s.g = 0.81;
            s.b = 0.67;
            s.a = 0.34;
            s.fadeIn = 0.02;
            s.fadeOut = 0.6;
            this.trail.emit();
          }
        }
        // signal smoke while falling and a few seconds after landing
        if (falling || (since >= 0 && since < 8)) {
          e.trailAcc += dt * (10 + 14 * particleScale(this.gfx));
          while (e.trailAcc >= 1) {
            e.trailAcc -= 1;
            const s = this.trail.reset();
            s.x = e.x + 0.5;
            s.y = e.y + 1.25;
            s.z = e.z + 0.5;
            s.vx = (Math.random() - 0.5) * 0.5;
            s.vy = falling ? 1 : 1.6;
            s.vz = (Math.random() - 0.5) * 0.5;
            s.drag = 0.5;
            s.life = 2.5 + Math.random();
            s.s0 = 0.3;
            s.s1 = 2.2;
            s.curve = 1;
            s.rot = Math.random() * TAU;
            s.r = 1;
            s.g = 0.62;
            s.b = 0.32;
            s.a = 0.42;
            s.fadeIn = 0.05;
            s.fadeOut = 0.4;
            this.trail.emit();
          }
        }
        break;
      }
      default: {
        this.tpl('frag').draw(this.yawM(this.mA, 0, e.x, e.y, e.z), key, true);
      }
    }
  }
}
