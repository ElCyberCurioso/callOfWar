/**
 * Camera effects for the first-person world camera. PURE: no Babylon, no input handling, no
 * allocations per frame. Feed events (shots, hits, landings) and per-frame state; read the
 * resulting offsets and apply them on top of the simulated view (yaw/pitch/eye position/FOV).
 *
 *   const fx = new CameraFx({ seed: 42, baseFovDeg: gfx.fov, reduceMotion: gfx.reduceMotion });
 *   // events
 *   fx.recoil.kick(def.stats);              // per shot (visual camera kick)
 *   fx.shake.add(0.4);                      // explosions (trauma 0..1)
 *   fx.flinch.hit(relYaw, 0.6);             // took damage (relYaw = hit direction relative to view, rad)
 *   fx.landing.land(impactSpeed);           // landed (m/s, downward speed)
 *   // every frame
 *   const o = fx.update(dtMs, { adsT, adsZoom, opticZoom, sprinting, speed, grounded, crouched });
 *   camera.rotation.x = -(pitch + o.pitch); camera.rotation.y = yaw + o.yaw; camera.rotation.z = o.roll;
 *   camera.position = eye + right*o.x + up*o.y;    camera.fov = horizontalFovToVerticalRad(o.fovDeg)
 *
 * Units: angles in radians (outputs) unless the name ends in Deg; distances in metres; time in ms
 * for update() inputs. Positive pitch = look up; positive yaw = turn right; positive roll = tilt
 * clockwise (Babylon rotation.z).
 */

import { StepClock } from './stepClock';

const DEG = Math.PI / 180;

/** Deterministic PRNG (mulberry32). */
export class Rng {
  private s: number;
  constructor(seed = 1) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** Uniform in [-1, 1). */
  signed(): number {
    return this.next() * 2 - 1;
  }
}

/** Critically-damped-ish scalar spring (semi-implicit Euler with sub-steps). */
class Sp {
  v = 0;
  vel = 0;
  constructor(
    public k: number,
    public zeta: number,
  ) {}
  step(dt: number, target = 0): number {
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    const c = 2 * Math.sqrt(this.k) * this.zeta;
    for (let i = 0; i < n; i++) {
      this.vel += (-this.k * (this.v - target) - c * this.vel) * h;
      this.v += this.vel * h;
    }
    return this.v;
  }
  reset(): void {
    this.v = 0;
    this.vel = 0;
  }
}

const noise = (t: number, seed: number): number =>
  Math.sin(t * 1.0 + seed) * 0.5 + Math.sin(t * 2.31 + seed * 1.7) * 0.3 + Math.sin(t * 4.67 + seed * 2.9) * 0.2;

// ====================================================================== trauma shake

export interface ShakeSample {
  /** rad */
  yaw: number;
  pitch: number;
  roll: number;
  /** m */
  x: number;
  y: number;
}

/**
 * Trauma-based screen shake (Squirrel Eiserloh): offsets scale with trauma², trauma decays
 * linearly. Smooth noise, not random jitter.
 */
export class TraumaShake {
  trauma = 0;
  /** Trauma lost per second. */
  decay = 1.25;
  maxYawDeg = 2.2;
  maxPitchDeg = 2.2;
  maxRollDeg = 3.0;
  maxOffset = 0.035;
  /** Noise frequency (Hz-ish). */
  frequency = 22;
  /** Global multiplier (reduce motion → 0.35). */
  scale = 1;
  readonly out: ShakeSample = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0 };
  private t = 0;
  private readonly seed: number;

  constructor(seed = 7) {
    this.seed = (seed % 97) * 1.37;
  }

  /** Adds trauma (0..1, clamped). Explosion near = 0.6–1, far = 0.15, big hit = 0.25. */
  add(amount: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  update(dtMs: number): ShakeSample {
    const dt = Math.max(0, dtMs) / 1000;
    this.trauma = Math.max(0, this.trauma - this.decay * dt);
    this.t += dt * this.frequency;
    const s = this.trauma * this.trauma * this.scale;
    const o = this.out;
    const sd = this.seed;
    o.yaw = s * this.maxYawDeg * DEG * noise(this.t, sd + 1);
    o.pitch = s * this.maxPitchDeg * DEG * noise(this.t, sd + 11);
    o.roll = s * this.maxRollDeg * DEG * noise(this.t * 0.8, sd + 23);
    o.x = s * this.maxOffset * noise(this.t * 0.7, sd + 37);
    o.y = s * this.maxOffset * noise(this.t * 0.7, sd + 53);
    return o;
  }

  reset(): void {
    this.trauma = 0;
  }
}

// ====================================================================== recoil kick

export interface RecoilStats {
  /** Degrees per shot (vertical). */
  recoilVert: number;
  /** Max horizontal degrees per shot (sign random, biased). */
  recoilHoriz: number;
  /** Recovery speed (degrees per second). */
  recoilRecovery: number;
}

/**
 * Camera recoil: an accumulated offset (vertical climb + seeded horizontal wander) that recovers at
 * `recoilRecovery` °/s once firing stops, plus a fast springy "punch" for feel.
 *
 * If the simulation already moves the aim (shared/sim recoil), apply only `punchPitch/punchYaw/roll`
 * (set `visualOnly = true`); otherwise add `pitch`/`yaw` too (they include the punch).
 */
export class RecoilKick {
  /** Accumulated recoil (rad), recovering. */
  climbPitch = 0;
  climbYaw = 0;
  /** Outputs (rad). */
  pitch = 0;
  yaw = 0;
  roll = 0;
  punchPitch = 0;
  punchYaw = 0;
  /** true → pitch/yaw outputs contain the punch only (sim owns the aim). */
  visualOnly = false;
  /** Horizontal bias -1..1 (+ = right). Re-rolled from the seed by reseed(). */
  bias = 0.25;
  /** Global multiplier (perks/attachments: recoilMult; ADS 0.85 etc. done by caller). */
  scale = 1;
  private recovery = 10 * DEG;
  private sinceShot = 1;
  private readonly rng: Rng;
  private readonly sp = new Sp(340, 0.62);
  private readonly sy = new Sp(300, 0.6);
  private readonly sr = new Sp(260, 0.55);

  constructor(seed = 1) {
    this.rng = new Rng(seed);
    this.reseed(seed);
  }

  /** New deterministic bias (e.g. per weapon or per life). */
  reseed(seed: number): void {
    const r = new Rng(seed ^ 0x9e3779b9);
    this.bias = r.signed() * 0.45;
  }

  /** One shot. `mult` = extra multiplier (ADS, crouch, perks). */
  kick(st: RecoilStats, mult = 1): void {
    const m = mult * this.scale;
    const v = st.recoilVert * m * DEG;
    const hMax = st.recoilHoriz * m * DEG;
    // biased sign: probability of right = 0.5 + bias/2
    const side = this.rng.next() < 0.5 + this.bias * 0.5 ? 1 : -1;
    const h = side * hMax * (0.35 + 0.65 * this.rng.next());
    this.climbPitch += v;
    this.climbYaw += h;
    this.recovery = Math.max(0.5, st.recoilRecovery) * DEG;
    this.sinceShot = 0;
    // springy punch (visual)
    this.sp.vel += v * 38;
    this.sy.vel += h * 30;
    this.sr.vel += (side * 0.6 + this.rng.signed() * 0.4) * Math.max(v, 0.4 * DEG) * 18;
  }

  update(dtMs: number): void {
    const dt = Math.max(0, dtMs) / 1000;
    this.sinceShot += dt;
    // recover after a short delay
    if (this.sinceShot > 0.06) {
      const r = this.recovery * dt;
      const mag = Math.hypot(this.climbPitch, this.climbYaw);
      if (mag <= r) {
        this.climbPitch = 0;
        this.climbYaw = 0;
      } else {
        const k = (mag - r) / mag;
        this.climbPitch *= k;
        this.climbYaw *= k;
      }
    }
    this.punchPitch = this.sp.step(dt);
    this.punchYaw = this.sy.step(dt);
    this.roll = this.sr.step(dt);
    this.pitch = this.punchPitch + (this.visualOnly ? 0 : this.climbPitch);
    this.yaw = this.punchYaw + (this.visualOnly ? 0 : this.climbYaw);
  }

  reset(): void {
    this.climbPitch = this.climbYaw = 0;
    this.sp.reset();
    this.sy.reset();
    this.sr.reset();
    this.pitch = this.yaw = this.roll = 0;
  }
}

// ====================================================================== FOV

export interface FovInput {
  /** 0..1 aim-down-sights blend. */
  adsT: number;
  /** WeaponStats.adsZoom (FOV multiplier, e.g. 0.85). */
  adsZoom: number;
  /** Optic zoom (replaces adsZoom when not null). */
  opticZoom?: number | null;
  sprinting: boolean;
  /** Optional extra kick in degrees (abilities, slide). */
  extraDeg?: number;
}

/** Smooth FOV transitions: ADS zoom (× adsZoom / opticZoom) and sprint kick (+5°, off with reduce motion). */
export class FovController {
  baseFovDeg: number;
  sprintKickDeg = 5;
  reduceMotion = false;
  /** Current (horizontal) FOV in degrees. */
  fovDeg: number;
  private sprintW = 0;
  private extra = 0;

  constructor(baseFovDeg = 90) {
    this.baseFovDeg = baseFovDeg;
    this.fovDeg = baseFovDeg;
  }

  update(dtMs: number, s: FovInput): number {
    const dt = Math.max(0, dtMs) / 1000;
    const target = s.sprinting && !this.reduceMotion ? 1 : 0;
    this.sprintW += (target - this.sprintW) * (1 - Math.exp(-8 * dt));
    this.extra += ((this.reduceMotion ? 0 : s.extraDeg ?? 0) - this.extra) * (1 - Math.exp(-10 * dt));
    const zoom = s.opticZoom ?? s.adsZoom;
    const t = Math.max(0, Math.min(1, s.adsT));
    // zoom applied on the tangent so the image scales linearly with the zoom factor
    const base = this.baseFovDeg + this.sprintKickDeg * this.sprintW * (1 - t) + this.extra;
    const half = (base * DEG) / 2;
    const zoomed = (2 * Math.atan(Math.tan(half) * zoom)) / DEG;
    this.fovDeg = base + (zoomed - base) * t;
    return this.fovDeg;
  }
}

// ====================================================================== head bob

export interface HeadBobInput {
  /** Horizontal speed (m/s). */
  speed: number;
  grounded: boolean;
  sprinting: boolean;
  crouched: boolean;
  adsT: number;
  /** The simulation put a foot down since the last frame. */
  stepped?: boolean;
}

/** Head bob: lowest just after each heel strike, with the weight moving from foot to foot. Off with reduce motion. */
export class HeadBob {
  reduceMotion = false;
  amplitude = 1;
  x = 0;
  y = 0;
  roll = 0;
  pitch = 0;
  private readonly steps = new StepClock();
  private w = 0;

  update(dtMs: number, s: HeadBobInput): void {
    const dt = Math.max(0, dtMs) / 1000;
    if (s.stepped) this.steps.strike();
    if (s.grounded) this.steps.update(dt, s.speed, s.sprinting, s.crouched ? 1 : 0);
    const target = this.reduceMotion || !s.grounded ? 0 : Math.min(1, s.speed / 5.2) * (1 - 0.75 * s.adsT) * this.amplitude;
    this.w += (target - this.w) * (1 - Math.exp(-9 * dt));
    const k = s.sprinting ? 1.5 : s.crouched ? 0.6 : 1;
    const a = this.steps.phase * Math.PI;
    // the body drops fast onto the foot and is pushed back up slowly
    const c = 2 * a - 0.8;
    this.y = -0.015 * Math.cos(c + 0.35 * Math.sin(c)) * this.w * k;
    this.x = -Math.sin(a + 0.3) * 0.018 * this.w * k;
    this.roll = Math.sin(a) * 0.35 * DEG * this.w * k;
    this.pitch = -Math.cos(c - 0.6) * 0.2 * DEG * this.w * k;
  }
}

// ====================================================================== damage flinch

/** Damage flinch: quick view punch away from the hit direction + roll. */
export class DamageFlinch {
  /** Flinch multiplier (perks: flinchMult; reduce motion → 0.4). */
  scale = 1;
  pitch = 0;
  yaw = 0;
  roll = 0;
  private readonly sp = new Sp(220, 0.55);
  private readonly sy = new Sp(220, 0.55);
  private readonly sr = new Sp(180, 0.5);

  /**
   * @param relYaw direction the damage came FROM relative to the view (rad, 0 = front, +π/2 = right)
   * @param amount 0..1 (damage / maxHealth, clamped)
   */
  hit(relYaw: number, amount: number): void {
    const a = Math.max(0, Math.min(1, amount)) * this.scale;
    const fwd = Math.cos(relYaw);
    const side = Math.sin(relYaw);
    this.sp.vel += (0.6 + 0.4 * fwd) * a * 3.2 * DEG * 22;
    this.sy.vel += -side * a * 2.4 * DEG * 22;
    this.sr.vel += -side * a * 4 * DEG * 20;
  }

  update(dtMs: number): void {
    const dt = Math.max(0, dtMs) / 1000;
    this.pitch = this.sp.step(dt);
    this.yaw = this.sy.step(dt);
    this.roll = this.sr.step(dt);
  }
}

// ====================================================================== landing dip

/** Landing: eye dips down and springs back, slight pitch nod. */
export class LandingDip {
  scale = 1;
  y = 0;
  pitch = 0;
  private readonly sy = new Sp(150, 0.62);

  /** @param impactSpeed downward speed at touchdown (m/s). */
  land(impactSpeed: number): void {
    const s = Math.max(0, Math.min(12, impactSpeed));
    if (s < 1.5) return;
    this.sy.vel -= (0.25 + s * 0.12) * this.scale;
  }

  update(dtMs: number): void {
    const dt = Math.max(0, dtMs) / 1000;
    this.y = this.sy.step(dt);
    this.pitch = this.y * 0.35;
  }
}

// ====================================================================== aggregator

export interface CameraFxOptions {
  seed?: number;
  baseFovDeg?: number;
  reduceMotion?: boolean;
}

export interface CameraFxInput extends FovInput {
  speed: number;
  grounded: boolean;
  crouched: boolean;
  /** The simulation put a foot down since the last frame. */
  stepped?: boolean;
}

export interface CameraFxOutput {
  /** Add to view pitch/yaw (rad); roll = camera roll (rad). */
  pitch: number;
  yaw: number;
  roll: number;
  /** Eye offset in view space (m): x right, y up. */
  x: number;
  y: number;
  /** Final horizontal FOV (deg) → horizontalFovToVerticalRad() for Babylon. */
  fovDeg: number;
}

/** All first-person camera effects combined. */
export class CameraFx {
  readonly shake: TraumaShake;
  readonly recoil: RecoilKick;
  readonly fov: FovController;
  readonly bob = new HeadBob();
  readonly flinch = new DamageFlinch();
  readonly landing = new LandingDip();
  readonly out: CameraFxOutput = { pitch: 0, yaw: 0, roll: 0, x: 0, y: 0, fovDeg: 90 };
  private rm = false;

  constructor(o: CameraFxOptions = {}) {
    const seed = o.seed ?? 1;
    this.shake = new TraumaShake(seed);
    this.recoil = new RecoilKick(seed);
    this.fov = new FovController(o.baseFovDeg ?? 90);
    this.setReduceMotion(o.reduceMotion ?? false);
  }

  setReduceMotion(on: boolean): void {
    this.rm = on;
    this.fov.reduceMotion = on;
    this.bob.reduceMotion = on;
    this.shake.scale = on ? 0.35 : 1;
    this.flinch.scale = on ? 0.4 : 1;
    this.landing.scale = on ? 0.4 : 1;
  }

  get reduceMotion(): boolean {
    return this.rm;
  }

  setBaseFov(deg: number): void {
    this.fov.baseFovDeg = deg;
  }

  update(dtMs: number, s: CameraFxInput): CameraFxOutput {
    const sh = this.shake.update(dtMs);
    this.recoil.update(dtMs);
    this.flinch.update(dtMs);
    this.landing.update(dtMs);
    this.bob.update(dtMs, { speed: s.speed, grounded: s.grounded, sprinting: s.sprinting, crouched: s.crouched, adsT: s.adsT, stepped: s.stepped });
    const o = this.out;
    o.fovDeg = this.fov.update(dtMs, s);
    o.pitch = sh.pitch + this.recoil.pitch + this.flinch.pitch + this.landing.pitch + this.bob.pitch;
    o.yaw = sh.yaw + this.recoil.yaw + this.flinch.yaw;
    o.roll = sh.roll + this.recoil.roll * 0.5 + this.flinch.roll + this.bob.roll;
    o.x = sh.x + this.bob.x;
    o.y = sh.y + this.bob.y + this.landing.y;
    return o;
  }

  reset(): void {
    this.shake.reset();
    this.recoil.reset();
  }
}
