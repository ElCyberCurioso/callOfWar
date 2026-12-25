/**
 * GearVisuals — draws the throwables and the deployables for {@link EntityVisuals}: how they fly, roll and settle, and how
 * they unfold. Everything is derived from what the snapshot already brings (kind, state, time left, hp) and from the
 * motion of the entity; nothing is allocated per frame.
 *
 * A device seen for the first time may have been there for a while (it has just come into view), so its age is worked
 * out from its time left: only the fresh ones play their deployment.
 */
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { EntityKind } from '@zf/shared/types/game';
import { ABILITY_BY_ID } from '@zf/shared/content/abilities';
import { EQUIPMENT_BY_ID } from '@zf/shared/content/equipment';
import type { BillboardSystem } from '../effects/billboards';
import { sampleGround } from '../sceneRegistry';
import type { ColorKey, Template } from './parts';

const PI = Math.PI;
const TAU = PI * 2;
/** shared/game/state.ts `ES`. */
const ES_IDLE = 0;
const ES_ACTIVE = 1;
const ES_ARMED = 2;
const ES_TRIGGERED = 3;
const ES_DISABLED = 4;
/** Lifetimes of shared/game/equipment.ts before anything happens: they tell the age. */
const THROWN_MS = 30000;
const PLACED_MS = 180000;
/** Half size of the projectile box of the server: it rests with its centre at this height. */
const PROJ_R = 0.08;

/** `landT` while it has not come to rest. */
const FLYING = -1e6;

/** Height of the centre over the surface when it lies there. */
const REST: Readonly<Record<string, number>> = {
  frag: 0.041, sticky: 0.044, stun: 0.044, incendiary: 0.038, smoke: 0.038, flash: 0.034, emp: 0.043, decoy: 0.036,
  prox_mine: 0.05, remote_charge: 0.031, motion_sensor: 0,
};
/** Safety lever: template and height of the fuze. */
const LEVER: Readonly<Record<string, readonly [string, number]>> = {
  frag: ['lever', 0.0455],
  stun: ['lever', 0.0505],
  smoke: ['lever_can', 0.08],
  incendiary: ['lever_can', 0.085],
  flash: ['lever_can', 0.074],
  emp: ['lever_can', 0.079],
};
const DEPLOYED_MS: Readonly<Record<string, number>> = {
  barrier: ABILITY_BY_ID.barrier.durationMs,
  med_station: ABILITY_BY_ID.med_station.durationMs,
  supply_box: ABILITY_BY_ID.supply_box.durationMs,
  jammer_field: ABILITY_BY_ID.jammer.durationMs,
  holo_decoy: ABILITY_BY_ID.holo_decoy.durationMs,
};

const GEAR: ReadonlySet<string> = new Set([...Object.keys(REST), ...Object.keys(DEPLOYED_MS), 'dog_tag']);

/** Modules of the barrier at each stage of damage, left to right: which variant of the lower and the upper half. */
const BARRIER_LOW: readonly (readonly [number, number, number])[] = [[0, 0, 0], [1, 0, 1], [2, 1, 1]];
const BARRIER_TOP: readonly (readonly [number, number, number])[] = [[0, 0, 0], [0, 1, 0], [1, 2, 1]];
const LOW_IDS = ['barrier_low0', 'barrier_low1', 'barrier_low2'] as const;
const TOP_IDS = ['barrier_top0', 'barrier_top1', 'barrier_top2'] as const;
/** Angle of an open leg of the jammer and its length. */
const JAMMER_ANG = Math.atan2(0.36, 0.5);
const JAMMER_LEG = Math.hypot(0.36, 0.5);

/** What a device remembers between frames. */
export interface Gear {
  /** Age in seconds when it was first seen. */
  age0: number;
  /** Rolling angle and tilt of the axis of a thrown grenade. */
  roll: number;
  axis: number;
  /** Surface below (NaN = not sampled) and time of the last sample. */
  floor: number;
  floorT: number;
  /** Moment it came to rest (FLYING until then) and how settled it is, 0..1. */
  landT: number;
  rest: number;
  /** Last velocity in flight, and the normal of the surface it is stuck to. */
  fx: number;
  fy: number;
  fz: number;
  nx: number;
  ny: number;
  nz: number;
  /** Phase of the light: it changes pace without jumps. */
  light: number;
  spin: number;
  /** How open a deployable is, 0..1. */
  open: number;
  hp: number;
  hitT: number;
  /** Safety lever: 0 on the grenade, 1 in the air, 2 on the floor, 3 gone. */
  lever: number;
  leverT: number;
  lx: number;
  ly: number;
  lz: number;
  lvx: number;
  lvy: number;
  lvz: number;
  lyaw: number;
  lspin: number;
}

/** The part of an entity this module reads (EntityVisuals `Ent`). */
export interface GearEnt {
  readonly id: number;
  readonly kind: EntityKind;
  readonly key: ColorKey;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  heading: number;
  hp: number;
  maxHp: number;
  state: number;
  stateT: number;
  timeLeft: number;
  born: number;
  phase: number;
  trailAcc: number;
  gear: Gear | null;
}

/** Age in seconds of a device whose time left is `leftMs`; 0 when it cannot be told. */
export function gearAge(kind: string, state: number, leftMs: number): number {
  if (leftMs < 0) return 0;
  let total = DEPLOYED_MS[kind];
  if (total === undefined) {
    const placed = kind === 'prox_mine' || kind === 'remote_charge' || kind === 'motion_sensor';
    if (!(kind in REST)) return 0;
    total = kind === 'motion_sensor' && state !== ES_IDLE ? EQUIPMENT_BY_ID.motion_sensor.effectMs : placed ? PLACED_MS : state === ES_IDLE ? THROWN_MS : (EQUIPMENT_BY_ID[kind as 'smoke']?.effectMs ?? 0);
  }
  return Math.max(0, total - leftMs) / 1000;
}

/** Memory of a new device, or null when the kind is not drawn here. */
export function createGear(kind: string, state: number, leftMs: number, hp: number): Gear | null {
  if (!GEAR.has(kind)) return null;
  const age0 = gearAge(kind, state, leftMs);
  const fresh = age0 < 0.4 && (state === ES_IDLE || kind in DEPLOYED_MS);
  return {
    age0: fresh ? age0 : Math.max(age0, 5),
    roll: 0, axis: 0, floor: NaN, floorT: -10, landT: FLYING, rest: fresh ? 0 : 1,
    fx: 0, fy: -1, fz: 0, nx: 0, ny: 1, nz: 0,
    light: 0, spin: 0, open: fresh ? 0 : 1, hp, hitT: -10,
    lever: fresh && kind in LEVER ? 0 : 3, leverT: 0, lx: 0, ly: 0, lz: 0, lvx: 0, lvy: 0, lvz: 0, lyaw: 0, lspin: 0,
  };
}

function ease(t: number, from: number, len: number): number {
  const k = t <= from ? 0 : t >= from + len ? 1 : (t - from) / len;
  return k * k * (3 - 2 * k);
}

/** 0 → 1 with a small bounce past the end, for lids and aerials on a spring. */
function spring(t: number, from: number, len: number): number {
  const k = t <= from ? 0 : t >= from + len ? 1 : (t - from) / len;
  return k >= 1 ? 1 : 1 - Math.exp(-5 * k) * Math.cos(k * 8.5) * (1 - k);
}

function noise(t: number): number {
  const s = Math.sin(t * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

/** Closest angle to `a` equal to `to` modulo `step`. */
function nearest(a: number, to: number, step: number): number {
  return to + Math.round((a - to) / step) * step;
}

function yawM(out: Matrix, yaw: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): Matrix {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  Matrix.FromValuesToRef(c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1, out);
  return out;
}

export class GearVisuals {
  // base matrix, then hinges and results
  private readonly M = new Matrix();
  private readonly A = new Matrix();
  private readonly B = new Matrix();
  private readonly C = new Matrix();
  private readonly D = new Matrix();
  private readonly v = new Vector3();

  constructor(
    private readonly scene: Scene,
    private readonly tpl: (id: string) => Template,
    private readonly trail: BillboardSystem,
  ) {}

  /** RotationYawPitchRoll · T. */
  private euler(out: Matrix, yaw: number, pitch: number, roll: number, x: number, y: number, z: number): Matrix {
    Matrix.RotationYawPitchRollToRef(yaw, pitch, roll, out);
    out.setTranslationFromFloats(x, y, z);
    return out;
  }

  /** Part hinged at (x,y,z) of `parent`; valid until the next call. */
  private part(parent: Matrix, yaw: number, pitch: number, roll: number, x: number, y: number, z: number): Matrix {
    this.euler(this.A, yaw, pitch, roll, x, y, z).multiplyToRef(parent, this.B);
    return this.B;
  }

  /** Part that points to +Z from a hinge on a circle: `pitch` negative lifts it. */
  private spoke(parent: Matrix, a: number, r: number, y: number, pitch: number): Matrix {
    Matrix.RotationXToRef(pitch, this.C);
    this.C.multiplyToRef(yawM(this.A, a, Math.sin(a) * r, y, Math.cos(a) * r), this.D);
    this.D.multiplyToRef(parent, this.B);
    return this.B;
  }

  private ring(e: GearEnt, y: number, r: number, alpha: number, glow = true): void {
    this.tpl('ring_fx').draw(yawM(this.A, 0, e.x, y, e.z, r, 1, r), e.key, glow, alpha);
  }

  /** `density` 0..1 scales the particles. False when the kind is not drawn here. */
  draw(e: GearEnt, now: number, dt: number, density: number): boolean {
    const g = e.gear;
    if (!g) return false;
    const age = now - e.born + g.age0;
    switch (e.kind) {
      case 'prox_mine':
      case 'remote_charge':
      case 'motion_sensor':
        this.placed(e, g, now, dt, age);
        break;
      case 'barrier':
        this.barrier(e, g, now, age);
        break;
      case 'med_station':
        this.medStation(e, g, now, dt);
        break;
      case 'supply_box':
        this.supplyBox(e, g, dt);
        break;
      case 'jammer_field':
        this.jammer(e, g, now, dt, age);
        break;
      case 'holo_decoy':
        this.holoDecoy(e, g, now, dt, age);
        break;
      case 'dog_tag':
        this.dogTag(e, now);
        break;
      default:
        this.thrown(e, g, now, dt, age, density);
    }
    return true;
  }

  // ------------------------------------------------------------------ throwables

  private sample(e: GearEnt, g: Gear, now: number, every: number): number {
    if (now - g.floorT >= every || Number.isNaN(g.floor)) {
      g.floor = sampleGround(this.scene, e.x, e.z, e.y + 0.1);
      g.floorT = now;
    }
    return g.floor;
  }

  /** Seconds in its state; long ago if it was already so when it came into view. */
  private inState(e: GearEnt, g: Gear, now: number): number {
    return e.stateT === e.born && g.age0 >= 5 ? 10 : now - e.stateT;
  }

  /** Follows the flight and finds the surface where it stops: the floor, or the wall it hit. */
  private settle(e: GearEnt, g: Gear, now: number, dt: number, age: number, speed: number): void {
    if (speed > 1.5) {
      g.fx = e.vx;
      g.fy = e.vy;
      g.fz = e.vz;
      g.landT = FLYING;
    } else if (g.landT === FLYING && speed < 0.5 && age > 0.15) {
      g.landT = age > 4 ? now - 10 : now;
      const f = this.sample(e, g, now, 0);
      g.nx = g.nz = 0;
      g.ny = 1;
      if (e.y - f > 0.25) {
        // no floor under it: it hangs from what it was flying to
        const ax = Math.abs(g.fx),
          ay = g.fy,
          az = Math.abs(g.fz);
        if (Math.max(ax, az) > Math.abs(ay)) {
          g.ny = 0;
          if (ax > az) g.nx = -Math.sign(g.fx);
          else g.nz = -Math.sign(g.fz);
        } else if (ay > 0) g.ny = -1;
        g.floor = NaN;
      }
    }
    const want = g.landT > FLYING ? 1 : 0;
    g.rest += (want - g.rest) * (1 - Math.exp(-dt * 16));
  }

  /** Centre of the device `h` over its surface, blended in as it settles; the result goes to `v`. */
  private seat(e: GearEnt, g: Gear, h: number): void {
    const d = (h - PROJ_R) * g.rest;
    this.v.set(e.x + g.nx * d, e.y + g.ny * d, e.z + g.nz * d);
    if (g.ny === 1 && Math.abs(e.y - g.floor) < 0.2) this.v.y = e.y + (g.floor + h - e.y) * g.rest;
  }

  private thrown(e: GearEnt, g: Gear, now: number, dt: number, age: number, density: number): void {
    const kind = e.kind;
    const speed = Math.hypot(e.vx, e.vy, e.vz);
    const flat = Math.hypot(e.vx, e.vz);
    const h = REST[kind] ?? 0.04;
    this.settle(e, g, now, dt, age, speed);
    const sticky = kind === 'sticky';
    const low = !sticky && Math.abs(e.vy) < 0.8 && e.y - this.sample(e, g, now, 0.1) < PROJ_R + 0.06;
    const up = kind === 'decoy' && e.state !== ES_IDLE ? ease(this.inState(e, g, now), 0, 0.35) : 0;
    if (up > 0) {
      // the decoy gets up on its legs
      const k = 1 - Math.exp(-dt * 14);
      g.roll += (nearest(g.roll, 0, TAU) - g.roll) * k;
      g.axis += (nearest(g.axis, 0, TAU) - g.axis) * k;
    } else if (low) {
      // on the floor: it lies down and rolls along its path
      g.roll += (dt * flat) / h;
      g.axis += (nearest(g.axis, PI / 2, PI) - g.axis) * (1 - Math.exp(-dt * 11));
      g.rest = Math.max(g.rest, 1 - Math.exp(-dt * 16) + g.rest * Math.exp(-dt * 16));
    } else if (speed > 1.5) {
      const w = dt * Math.min(18, speed * 1.2);
      g.roll += w;
      g.axis += w * 0.7;
    }
    this.seat(e, g, h + up * (0.094 - h));
    const still = g.landT > FLYING ? now - g.landT : -1;
    let roll = g.roll + (still >= 0 && still < 1.6 && !sticky && !up ? Math.sin(still * 11) * 0.22 * Math.exp(-still * 3.2) : 0);
    if (kind === 'smoke' && e.state === ES_ACTIVE) {
      // the gas pushes the can around
      roll += Math.sin(now * 23 + e.phase) * 0.05 + Math.sin(now * 3.1) * 0.12;
      this.v.y += 0.002 * noise(Math.floor(now * 30));
    }
    const M = this.euler(this.M, e.heading, roll, g.axis, this.v.x, this.v.y, this.v.z);
    const on = e.state !== ES_DISABLED;
    let glow = on;
    if (kind === 'frag' || sticky) {
      // the light hurries as the fuse burns
      const k = Math.min(1, age / ((EQUIPMENT_BY_ID[kind].fuseMs || 3000) / 1000));
      g.light += dt * (2 + 9 * k * k);
      glow = on && g.light % 1 < 0.5;
    }
    let kick = 0;
    if (kind === 'decoy') {
      // bursts of false shots
      const beat = ((now - e.stateT) / 0.45) % 1;
      kick = e.state === ES_ACTIVE ? Math.exp(-beat * 7) : 0;
      glow = on && (e.state === ES_ACTIVE ? kick > 0.25 : (now + e.phase) % 1 < 0.3);
    }
    this.tpl(kind).draw(M, e.key, glow);

    if (kind === 'emp') {
      const lit = Math.min(3, Math.floor((age / 1.2) * 3.4));
      for (let i = 0; i < 3; i++) if (on && (i < lit || (i === lit && noise(Math.floor(now * 30)) > 0.5))) this.tpl('emp_ring').draw(this.part(M, 0, 0, 0, 0, (i - 1) * 0.025, 0), e.key, true);
    } else if (kind === 'incendiary' && e.state === ES_ACTIVE) {
      if (noise(Math.floor(now * 20) + e.id) > 0.12) this.tpl('hot_vents').draw(M, e.key, true);
    } else if (kind === 'smoke' && e.state === ES_ACTIVE) this.jet(e, M, dt, density);
    else if (kind === 'decoy') {
      for (let i = 0; i < 3; i++) this.tpl('decoy_leg').draw(this.spoke(M, PI / 6 + (i / 3) * TAU, 0.0355, -0.06, 2.2 * up), e.key, false);
      this.tpl('decoy_horn').draw(this.part(M, 0, 0, 0, 0, 0.0035 * kick * Math.sin(now * 190), 0), e.key, false);
      this.tpl('decoy_aerial').draw(this.part(M, 0, 0, Math.sin(now * 40) * 0.05 * kick, 0.018, 0.075 - 0.142 * (1 - up), 0), e.key, false);
    }
    if (g.lever < 3) this.lever(e, g, M, now, dt, age, speed);
  }

  /** Gas from the holes of the smoke can. */
  private jet(e: GearEnt, M: Matrix, dt: number, density: number): void {
    e.trailAcc += dt * (6 + 14 * density);
    while (e.trailAcc >= 1) {
      e.trailAcc -= 1;
      Vector3.TransformCoordinatesFromFloatsToRef(0, 0.085, 0, M, this.v);
      const s = this.trail.reset();
      s.x = this.v.x;
      s.y = this.v.y;
      s.z = this.v.z;
      const k = 9 + Math.random() * 6;
      s.vx = (this.v.x - e.x) * k + (Math.random() - 0.5) * 0.4;
      s.vy = 0.5 + Math.random() * 0.4;
      s.vz = (this.v.z - e.z) * k + (Math.random() - 0.5) * 0.4;
      s.drag = 1.4;
      s.life = 0.7 + Math.random() * 0.5;
      s.s0 = 0.05;
      s.s1 = 0.7;
      s.curve = 1;
      s.rot = Math.random() * TAU;
      s.r = s.g = s.b = 0.8;
      s.a = 0.45;
      s.fadeIn = 0.04;
      s.fadeOut = 0.4;
      this.trail.emit();
    }
  }

  /** The safety lever springs away just after the throw, tumbles and stays on the floor for a moment. */
  private lever(e: GearEnt, g: Gear, M: Matrix, now: number, dt: number, age: number, speed: number): void {
    const [id, y] = LEVER[e.kind] as readonly [string, number];
    if (g.lever === 0) {
      if (age < 0.12 || (speed < 1 && age < 0.3)) {
        this.tpl(id).draw(this.part(M, 0, 0, 0, 0, y, 0), e.key, false);
        return;
      }
      Vector3.TransformCoordinatesFromFloatsToRef(0, y, 0, M, this.v);
      g.lever = 1;
      g.leverT = now;
      g.lx = this.v.x;
      g.ly = this.v.y;
      g.lz = this.v.z;
      const side = e.id % 2 ? 1 : -1;
      g.lvx = e.vx * 0.55 + Math.cos(e.heading) * 1.3 * side;
      g.lvy = e.vy * 0.5 + 2.2;
      g.lvz = e.vz * 0.55 - Math.sin(e.heading) * 1.3 * side;
      g.lyaw = e.heading;
      g.lspin = e.phase;
      g.floorT = -10;
    }
    if (g.lever === 1) {
      g.lvy -= 9.81 * dt;
      g.lx += g.lvx * dt;
      g.ly += g.lvy * dt;
      g.lz += g.lvz * dt;
      g.lspin += dt * 24;
      if (g.lvy < 0) {
        const f = sampleGround(this.scene, g.lx, g.lz, g.ly + 0.3);
        if (g.ly < f + 0.01) {
          g.ly = f + 0.009;
          if (g.lvy < -1.6) {
            g.lvy *= -0.28;
            g.lvx *= 0.45;
            g.lvz *= 0.45;
          } else g.lever = 2;
        }
      }
    }
    if (now - g.leverT > 2.4) {
      g.lever = 3;
      return;
    }
    // it lies on its side
    if (g.lever === 2) this.euler(this.A, g.lyaw, PI / 2, 0, g.lx, g.ly, g.lz);
    else this.euler(this.A, g.lyaw + g.lspin * 0.3, g.lspin, g.lspin * 0.6, g.lx, g.ly, g.lz);
    this.tpl(id).draw(this.A, e.key, false);
  }

  /** Mine, charge and sensor: they spin flat in the air and unfold on whatever they stick to. */
  private placed(e: GearEnt, g: Gear, now: number, dt: number, age: number): void {
    const key = e.key;
    const speed = Math.hypot(e.vx, e.vy, e.vz);
    this.settle(e, g, now, dt, age, speed);
    this.seat(e, g, REST[e.kind] as number);
    const on = e.state !== ES_DISABLED;
    const armed = e.state === ES_ARMED || e.state === ES_TRIGGERED || e.state === ES_ACTIVE || !on;
    const since = g.landT > FLYING ? now - g.landT : 0;
    if (g.landT === FLYING) g.spin += dt * Math.min(9, speed * 1.4);
    const M = this.M;
    const { x, y, z } = this.v;
    if (g.ny === 1) {
      const wob = (1 - g.rest) * 0.35;
      this.euler(M, e.phase + g.spin, Math.sin(now * 9) * wob, Math.cos(now * 9) * wob, x, y, z);
    } else {
      yawM(this.A, e.phase, 0, 0, 0);
      this.euler(this.C, g.ny === 0 ? Math.atan2(g.nx, g.nz) : 0, g.ny === 0 ? PI / 2 : PI, 0, x, y, z);
      this.A.multiplyToRef(this.C, M);
    }
    const sinceArmed = armed ? this.inState(e, g, now) : 0;

    if (e.kind === 'prox_mine') {
      const legs = spring(since, 0.12, 0.55);
      // the light hurries until it is armed; then it only winks, until somebody steps close
      const k = Math.min(1, since / 1.2);
      g.light += dt * (e.state === ES_TRIGGERED ? 16 : armed ? 0.8 : 1.5 + 11 * k * k);
      const lit = on && g.light % 1 < (armed && e.state !== ES_TRIGGERED ? 0.15 : 0.5);
      this.tpl('prox_mine').draw(M, key, false);
      for (let i = 0; i < 4; i++) this.tpl('mine_leg').draw(this.spoke(M, (i * PI) / 2, 0.129, -0.023, -1.45 * (1 - legs)), key, false);
      this.tpl('mine_head').draw(this.part(M, 0, 0, 0, 0, armed ? 0.012 * spring(sinceArmed, 0, 0.3) : 0, 0), key, lit);
    } else if (e.kind === 'remote_charge') {
      g.light += dt * (armed ? 1 : 5);
      this.tpl('remote_charge').draw(M, key, on && g.light % 1 < 0.25);
      const o = armed ? spring(sinceArmed, 0, 0.45) : 0;
      this.tpl('charge_aerial').draw(this.part(M, 0, 0, 1.5 * (1 - o), 0.075, 0.056, 0.0245), key, false);
    } else {
      const legs = spring(since, 0, 0.35);
      const drop = 0.115 * (1 - ease(since, 0.25, 0.4));
      const aerial = spring(since, 0.6, 0.4);
      this.tpl('motion_sensor').draw(M, key, on);
      for (let i = 0; i < 3; i++) this.tpl('sensor_leg').draw(this.spoke(M, PI / 3 + (i / 3) * TAU, 0.0475, 0.013, -1.4 * (1 - legs)), key, false);
      this.tpl('sensor_mast').draw(this.part(M, 0, 0, 0, 0, -drop, 0), key, false);
      if (on && since > 0.6) g.light += dt;
      this.tpl('sensor_ring').draw(this.part(M, g.light * 3, 0, 0, 0, 0.21 - drop, 0), key, on && since > 0.6);
      // the head looks around; without power it hangs
      const look = on ? Math.sin(g.light * 1.3) * 1.1 * ease(since, 0.8, 0.6) : 0;
      this.D.copyFrom(this.part(M, look, on ? 0 : 0.5, 0, 0, 0.28 - drop, 0));
      this.tpl('sensor_head').draw(this.D, key, on);
      this.tpl('sensor_aerial').draw(this.part(this.D, 0, -1.5 + 1.35 * aerial, 0, 0, 0.026, -0.013), key, false);
      if (on && armed) {
        const p = (now * 0.5 + e.phase) % 1;
        this.ring(e, y + 0.05, 0.5 + p * 9, (1 - p) * 0.55);
      }
    }
  }

  // ------------------------------------------------------------------ deployables

  /**
   * Three modules. The outer ones arrive folded against the middle one, one on each face, and swing out; then the upper
   * halves slide up and the legs drop. The server already collides with the whole barrier, so it takes half a second.
   */
  private barrier(e: GearEnt, g: Gear, now: number, age: number): void {
    // collision is axis-aligned: snap like barrierBox (facing ±Z → spans X)
    const alongX = Math.abs(Math.cos(e.yaw)) > 0.5;
    if (e.hp < g.hp - 0.5) g.hitT = now;
    g.hp = e.hp;
    const hit = now - g.hitT;
    const sway = hit < 0.4 ? Math.sin(hit * 46) * 0.014 * Math.exp(-hit * 11) : 0;
    const M = this.euler(this.M, alongX ? 0 : PI / 2, sway, 0, e.x, e.y, e.z);
    const r = e.maxHp > 0 ? Math.max(0, e.hp / e.maxHp) : 1;
    const stage = r < 0.33 ? 2 : r < 0.66 ? 1 : 0;
    const dim = 0.78 + 0.22 * Math.min(1, r * 1.4);
    const on = e.state !== ES_DISABLED && age > 0.44 && (r > 0.33 || noise(Math.floor(now * 18) + e.id) > 0.3);
    const fold = PI * (1 - ease(age, 0, 0.24));
    const rise = 0.72 * (1 - ease(age, 0.16, 0.26));
    const legs = -1.5 * (1 - ease(age, 0.3, 0.16));
    const low = BARRIER_LOW[stage] as readonly number[],
      top = BARRIER_TOP[stage] as readonly number[];
    for (let i = -1; i <= 1; i++) {
      const N = this.D;
      if (i === 0) N.copyFrom(M);
      else {
        // T(−hinge in the module) · RotY · T(hinge in the barrier)
        const hz = -i * 0.127;
        Matrix.TranslationToRef(i * 0.4, 0, -hz, this.A);
        this.A.multiplyToRef(yawM(this.B, fold, i * 0.4, 0, hz), this.C);
        this.C.multiplyToRef(M, N);
      }
      this.tpl(LOW_IDS[low[i + 1] as number] as string).draw(N, e.key, false, 1, dim);
      const lean = stage === 2 ? i * 0.012 + 0.006 : 0;
      this.tpl(TOP_IDS[top[i + 1] as number] as string).draw(this.part(N, i === 0 ? 0 : PI, 0, lean, 0, -rise, 0), e.key, on, 1, dim);
      if (i === 0) continue;
      for (let s = 0; s < 2; s++) {
        Matrix.RotationXToRef(legs, this.C);
        this.C.multiplyToRef(yawM(this.A, s * PI, i * 0.34, 0.05, s ? -0.105 : 0.105), this.B);
        this.B.multiplyToRef(N, this.A);
        this.tpl('barrier_leg').draw(this.A, e.key, false, 1, dim);
      }
    }
  }

  /** Opens `g.open` in `sec`, and closes it when the time is running out. */
  private opening(e: GearEnt, g: Gear, dt: number, sec: number): number {
    const shut = e.timeLeft >= 0 && e.timeLeft < 650;
    g.open = Math.max(0, Math.min(1, g.open + (shut ? -dt / 0.5 : dt / sec)));
    return g.open;
  }

  private medStation(e: GearEnt, g: Gear, now: number, dt: number): void {
    const key = e.key;
    const on = e.state !== ES_DISABLED;
    const o = this.opening(e, g, dt, 0.9);
    const M = yawM(this.M, e.yaw, e.x, e.y, e.z);
    this.tpl('med_station').draw(M, key, on);
    this.tpl('med_lid').draw(this.part(M, 0, -1.85 * spring(o, 0.08, 0.6), 0, 0, 0.345, -0.21), key, on && o > 0.3);
    const y = 0.055 + 0.23 * ease(o, 0.35, 0.5);
    this.tpl('med_tray').draw(this.part(M, 0, 0, 0, 0, y, 0), key, false);
    this.tpl('med_aerial').draw(this.part(M, 0, (PI / 2) * (1 - spring(o, 0.4, 0.6)), 0, 0.318, 0.33, -0.12), key, on);
    if (!on) return;
    const p = (now / 1.6 + e.phase) % 1;
    if (o > 0.4) {
      const beat = 0.92 + 0.16 * Math.exp(-p * 5);
      this.tpl('med_lamp').draw(this.mul(yawM(this.A, 0, 0, y + 0.235, 0, beat, beat, beat), M), key, true);
    }
    const R = 5;
    this.ring(e, e.y + 0.04, R, 0.45 + 0.15 * Math.sin(now * 2.5));
    this.ring(e, e.y + 0.05, 0.4 + p * (R - 0.4), (1 - p) * 0.5);
  }

  private mul(local: Matrix, parent: Matrix): Matrix {
    local.multiplyToRef(parent, this.B);
    return this.B;
  }

  private supplyBox(e: GearEnt, g: Gear, dt: number): void {
    const on = e.state !== ES_DISABLED;
    const o = this.opening(e, g, dt, 0.8);
    const M = yawM(this.M, e.yaw, e.x, e.y, e.z);
    this.tpl('supply_box').draw(M, e.key, on);
    this.tpl('supply_lid').draw(this.part(M, 0, -1.9 * spring(o, 0.15, 0.85), 0, 0, 0.43, -0.265), e.key, on);
  }

  private jammer(e: GearEnt, g: Gear, now: number, dt: number, age: number): void {
    const key = e.key;
    const on = e.state !== ES_DISABLED;
    const ang = JAMMER_ANG * ease(age, 0, 0.35);
    const M = yawM(this.M, 0, e.x, e.y + JAMMER_LEG * Math.cos(ang) - 0.5, e.z);
    this.tpl('jammer_device').draw(M, key, on);
    for (let i = 0; i < 3; i++) this.tpl('jammer_leg').draw(this.spoke(M, (i / 3) * TAU, 0.09, 0.5, -ang), key, false);
    const up = -0.24 * (1 - ease(age, 0.28, 0.35));
    this.tpl('jammer_mast').draw(this.part(M, 0, 0, 0, 0, 1 + up, 0), key, false);
    // the dish lifts its face, then gathers speed; without power it droops and stops
    const wake = ease(age, 0.5, 0.4);
    g.rest += ((on ? wake : 0) - g.rest) * (1 - Math.exp(-dt * 5));
    g.spin += dt * 2.6 * g.rest;
    this.tpl('jammer_dish').draw(this.part(M, g.spin, 0.75 * (1 - g.rest), 0, 0, 1 + up, 0), key, on);
    if (!on) return;
    for (let s = 0; s < 2; s++) if ((now * 3 + s * 0.5) % 1 < 0.5) this.tpl('jammer_led').draw(this.part(M, 0, 0, 0, s ? 0.1 : -0.1, 0.7, 0.1345), key, true);
    const k = 1 - Math.min(1, age / 0.6);
    const R = 15 * (1 - k * k);
    this.tpl('dome_fx').draw(yawM(this.A, now * 0.05, e.x, e.y, e.z, R, R, R), key, true, 0.24 + 0.05 * Math.sin(now * 1.7));
    this.ring(e, e.y + 0.05, R, 0.55, false);
  }

  private holoDecoy(e: GearEnt, g: Gear, now: number, dt: number, age: number): void {
    const on = e.state !== ES_DISABLED;
    const M = yawM(this.M, e.yaw, e.x, e.y, e.z);
    const o = on ? this.opening(e, g, dt, 0.25) : (g.open = Math.max(0, g.open - dt * 4));
    this.tpl('holo_base').draw(M, e.key, on);
    // the shutter opens like a flower and lets the figure out
    for (let i = 0; i < 4; i++) this.tpl('holo_petal').draw(this.spoke(M, (i * PI) / 2, 0.108, 0.062, 0.13 + 2.1 * ease(o, 0, 1)), e.key, false);
    const h = ease(age, 0.12, 0.28) * o;
    if (!on || h < 0.02) return;
    const glitch = noise(Math.floor(now * 9) + e.id) > 0.9;
    const jx = glitch ? (noise(now * 31) - 0.5) * 0.08 : 0;
    const a = (0.42 + 0.12 * Math.sin(now * 23 + e.phase)) * (glitch ? 0.5 : 1);
    this.tpl('holo_body').draw(yawM(this.A, e.yaw, e.x + jx, e.y + 0.07, e.z, 1, h, 1), e.key, true, a);
  }

  /** Two tags on their chain: they turn together and the one behind swings a little late. */
  private dogTag(e: GearEnt, now: number): void {
    const y = e.y + Math.sin(now * 2.6 + e.phase) * 0.08;
    const M = yawM(this.M, now * 2.2 + e.phase, e.x, y, e.z);
    this.tpl('dog_tag').draw(M, e.key, true);
    Matrix.TranslationToRef(0, -0.092, 0, this.C);
    this.C.multiplyToRef(this.euler(this.A, 0, -0.05, 0.2 + Math.sin(now * 2.6 + e.phase - 0.9) * 0.1, 0, 0.092, -0.0145), this.D);
    this.D.multiplyToRef(M, this.B);
    this.tpl('dog_tag_b').draw(this.B, e.key, true);
  }
}
