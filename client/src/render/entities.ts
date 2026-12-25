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

const CANISTERS: ReadonlySet<string> = new Set(['incendiary', 'smoke', 'flash', 'emp', 'decoy']);

interface Ent {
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
  tumble: number;
  trailAcc: number;
  landedT: number;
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
  private time = 0;
  private disposed = false;
  // scratch
  private readonly mA = new Matrix();
  private readonly mB = new Matrix();
  private readonly mC = new Matrix();
  private readonly mD = new Matrix();
  private readonly mS = new Matrix();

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
    this.mats = {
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
    const ctx = new TplCtx(this.cheap);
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
        tumble: 0,
        trailAcc: 0,
        landedT: s.kind === 'supply_drop' && (s.state ?? 0) !== ES_FALLING ? now - 10 : -1,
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
    switch (e.kind) {
      case 'frag':
      case 'sticky':
      case 'stun':
      case 'incendiary':
      case 'smoke':
      case 'flash':
      case 'emp':
      case 'decoy': {
        const speed = Math.hypot(e.vx, e.vy, e.vz);
        const flying = speed > 1.5;
        if (flying) e.tumble += dt * Math.min(18, speed * 1.2);
        const canister = CANISTERS.has(e.kind);
        const roll = flying ? e.tumble * 0.7 : canister ? PI / 2 : 0;
        const pitch = flying ? e.tumble : 0;
        const yaw = flying ? e.heading : e.phase;
        const yOff = !flying && canister ? -0.035 : 0;
        const M = this.yprM(this.mA, yaw, pitch, roll, e.x, e.y + yOff, e.z);
        let glow = !disabled;
        if (e.kind === 'frag' || e.kind === 'sticky') glow = glow && this.blink(e.timeLeft > 0 && e.timeLeft < 1000 ? 8 : 2.5, 0.5, e.phase);
        else if (e.kind === 'decoy') glow = glow && (e.state === ES_ACTIVE ? noise(Math.floor(t * 14) + e.id) > 0.45 : this.blink(1, 0.3, e.phase));
        this.tpl(e.kind).draw(M, key, glow);
        break;
      }
      case 'prox_mine':
      case 'remote_charge':
      case 'motion_sensor': {
        const M = this.yawM(this.mA, e.phase, e.x, e.y, e.z);
        let glow = !disabled;
        if (e.kind === 'prox_mine') {
          if (e.state === ES_TRIGGERED) glow = glow && this.blink(12, 0.5, 0);
          else if (e.state === ES_ARMED) glow = glow && this.blink(0.8, 0.15, e.phase);
          else glow = glow && this.blink(2, 0.5, e.phase);
        } else if (e.kind === 'remote_charge') glow = glow && this.blink(e.state === ES_ARMED ? 1 : 3, 0.25, e.phase);
        this.tpl(e.kind).draw(M, key, glow);
        if (e.kind === 'motion_sensor' && !disabled) {
          const spin = this.yawM(this.mB, t * 3, 0, 0.21, 0);
          this.tpl('sensor_ring').draw(this.child(spin, M, this.mC), key, true);
          if (e.state === ES_ARMED || e.state === ES_ACTIVE) {
            const p = (t * 0.5 + e.phase) % 1;
            const r = 0.5 + p * 9;
            this.tpl('ring_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.05, e.z, r, 1, r), key, true, (1 - p) * 0.55);
          }
        }
        break;
      }
      case 'barrier': {
        // collision is axis-aligned: snap like barrierBox (facing ±Z → spans X)
        const alongX = Math.abs(Math.cos(e.yaw)) > 0.5;
        const deploy = Math.min(1, age / 0.35);
        const sy = 0.05 + 0.95 * deploy * deploy * (3 - 2 * deploy);
        const M = this.yawM(this.mA, alongX ? 0 : PI / 2, e.x, e.y, e.z, 1, sy, 1);
        const r = e.maxHp > 0 ? Math.max(0, e.hp / e.maxHp) : 1;
        const dim = 0.55 + 0.45 * Math.min(1, r * 1.4);
        const glow = !disabled && (r > 0.33 || noise(Math.floor(t * 18) + e.id) > 0.3);
        this.tpl('barrier').draw(M, key, glow, 1, dim);
        if (r < 0.66) this.tpl('barrier_dmg1').draw(M, key, false);
        if (r < 0.33) this.tpl('barrier_dmg2').draw(M, key, false);
        break;
      }
      case 'med_station': {
        const M = this.yawM(this.mA, e.yaw, e.x, e.y, e.z);
        this.tpl('med_station').draw(M, key, !disabled);
        if (!disabled) {
          const R = 5;
          this.tpl('ring_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.04, e.z, R, 1, R), key, true, 0.45 + 0.15 * Math.sin(t * 2.5));
          const p = (t / 1.6 + e.phase) % 1;
          const r = 0.4 + p * (R - 0.4);
          this.tpl('ring_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.05, e.z, r, 1, r), key, true, (1 - p) * 0.5);
        }
        break;
      }
      case 'supply_box': {
        const M = this.yawM(this.mA, e.yaw, e.x, e.y, e.z);
        this.tpl('supply_box').draw(M, key, !disabled);
        break;
      }
      case 'jammer_field': {
        const M = this.yawM(this.mA, e.baseYaw, e.x, e.y, e.z);
        this.tpl('jammer_device').draw(M, key, !disabled);
        const dish = this.yawM(this.mB, disabled ? 0.3 : t * 2.2, 0, 1.0, 0);
        this.tpl('jammer_dish').draw(this.child(dish, M, this.mC), key, !disabled);
        if (!disabled) {
          const g = Math.min(1, age / 0.6);
          const R = 15 * (1 - (1 - g) * (1 - g));
          this.tpl('dome_fx').draw(this.yawM(this.mB, t * 0.05, e.x, e.y, e.z, R, R, R), key, true, 0.24 + 0.05 * Math.sin(t * 1.7));
          this.tpl('ring_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.05, e.z, R, 1, R), key, false, 0.55);
        }
        break;
      }
      case 'holo_decoy': {
        const M = this.yawM(this.mA, e.yaw, e.x, e.y, e.z);
        this.tpl('holo_base').draw(M, key, true);
        if (!disabled) {
          const g = Math.min(1, age / 0.3);
          const glitch = noise(Math.floor(t * 9) + e.id) > 0.9;
          const jx = glitch ? (noise(t * 31) - 0.5) * 0.08 : 0;
          const B = this.yawM(this.mB, e.yaw, e.x + jx, e.y + 0.07, e.z, 1, g, 1);
          const a = (0.42 + 0.12 * Math.sin(t * 23 + e.phase)) * (glitch ? 0.5 : 1);
          this.tpl('holo_body').draw(B, key, true, a);
        }
        break;
      }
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
      case 'dog_tag': {
        const y = e.y + Math.sin(t * 2.6 + e.phase) * 0.08;
        this.tpl('dog_tag').draw(this.yawM(this.mA, t * 2.2 + e.phase, e.x, y, e.z), key, true);
        break;
      }
      case 'bomb': {
        const planted = e.state === ES_ARMED || e.state === ES_ACTIVE || e.state === ES_FALLING;
        const M = this.yawM(this.mA, e.baseYaw, e.x, e.y, e.z);
        this.tpl('bomb').draw(M, 'neutral', true);
        let hz = 0.7;
        if (planted) hz = e.timeLeft > 0 ? Math.min(8, 1 + 7 * Math.max(0, 1 - e.timeLeft / 40000)) : 2;
        if (this.blink(hz, 0.3, 0)) this.tpl('bomb_led').draw(M, 'neutral', true);
        const p = (t * (planted ? 1.2 : 0.7)) % 1;
        const r = 0.3 + p * (planted ? 2.2 : 1.4);
        this.tpl('ring_fx').draw(this.yawM(this.mB, 0, e.x, e.y + 0.03, e.z, r, 1, r), planted ? key : 'neutral', false, (1 - p) * 0.7);
        break;
      }
      case 'scout_drone':
      case 'combat_drone': {
        const big = e.kind === 'combat_drone';
        const fy = Math.sin(e.yaw),
          fz = Math.cos(e.yaw);
        const fwd = e.vx * fy + e.vz * fz;
        const side = e.vx * fz - e.vz * fy;
        const pitch = Math.max(-0.3, Math.min(0.3, fwd * 0.05)) + (disabled ? Math.sin(t * 7) * 0.15 : 0);
        const roll = Math.max(-0.3, Math.min(0.3, -side * 0.05)) + (disabled ? Math.cos(t * 5) * 0.2 : 0);
        const bob = Math.sin(t * 2 + e.phase) * 0.05;
        const M = this.yprM(this.mA, e.yaw, pitch, roll, e.x, e.y + bob, e.z);
        this.tpl(e.kind).draw(M, key, !disabled);
        const off = big ? 0.5 : 0.26;
        const ry = big ? 0.03 : 0.065;
        const rotor = this.tpl(big ? 'rotor_duct' : 'rotor_small');
        const spinRate = disabled ? 6 : 55;
        let i = 0;
        for (let sx = -1; sx <= 1; sx += 2)
          for (let sz = -1; sz <= 1; sz += 2) {
            const dir = i++ % 3 === 0 ? 1 : -1;
            const R = this.yawM(this.mB, (t * spinRate + i) * dir, sx * off, ry, sz * off);
            rotor.draw(this.child(R, M, this.mC), key, false, 1);
          }
        break;
      }
      case 'auto_turret': {
        const M = this.yawM(this.mA, e.baseYaw, e.x, e.y, e.z);
        this.tpl('turret_base').draw(M, key, false);
        const H = this.yawM(this.mB, e.yaw, e.x, e.y + 0.8, e.z);
        this.tpl('turret_head').draw(H, key, !disabled);
        const pitch = disabled ? 0.45 : -e.pitch;
        Matrix.RotationXToRef(pitch, this.mC);
        this.mC.setTranslationFromFloats(0, 0.14, 0.06);
        this.tpl('turret_gun').draw(this.child(this.mC, H, this.mD), key, false);
        break;
      }
      case 'gunship': {
        const heading = Math.hypot(e.vx, e.vz) > 2 ? e.heading : e.yaw;
        const roll = Math.max(-0.5, Math.min(0.5, -e.turn * 1.6));
        const M = this.yprM(this.mA, heading, 0.03, roll, e.x, e.y + Math.sin(t * 0.7) * 0.4, e.z);
        this.tpl('gunship').draw(M, key, !disabled);
        const prop = this.tpl('gunship_prop');
        for (let sx = -1; sx <= 1; sx += 2) {
          Matrix.RotationZToRef(t * 28 * sx, this.mB);
          this.mB.setTranslationFromFloats(sx * 4, 0.6, 2.75);
          prop.draw(this.child(this.mB, M, this.mC), key, false, 1);
        }
        break;
      }
      case 'strike_marker': {
        const M = this.yawM(this.mA, 0, e.x, e.y, e.z);
        this.tpl('marker').draw(M, key, this.blink(4, 0.5, 0));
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
        this.tpl('missile').draw(this.mA, key, true);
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
        const M = this.yawM(this.mA, e.baseYaw, e.x, e.y, e.z);
        this.tpl('drop_crate').draw(M, key, falling ? this.blink(2, 0.5, 0) : true);
        const since = e.landedT >= 0 ? t - e.landedT : -1;
        if (falling || (since >= 0 && since < 1.4)) {
          const c = falling ? 0 : Math.min(1, since / 1.2);
          const sy = 1 - 0.97 * c;
          const sw = 1 + 0.35 * c;
          const sway = falling ? Math.sin(t * 1.3 + e.phase) * 0.06 : 0.25 * c;
          Matrix.RotationYawPitchRollToRef(0, Math.sin(t * 0.9) * 0.04, sway, this.mB);
          Matrix.ScalingToRef(sw, sy, sw, this.mS);
          this.mS.multiplyToRef(this.mB, this.mC);
          this.mC.setTranslationFromFloats(c * 1.5, 0, 0);
          this.tpl('chute').draw(this.child(this.mC, M, this.mD), key, false);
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
