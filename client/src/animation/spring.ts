/**
 * Damped springs for procedural animation (viewmodel kick, sway, avatar secondary motion).
 * Semi-implicit Euler with sub-stepping: stable for dt up to 250 ms. No allocations per step.
 */

export class Spring {
  value: number;
  velocity = 0;
  target: number;

  /**
   * @param stiffness spring constant k (1/s²). 100–400 typical.
   * @param damping damping ratio (1 = critical, <1 bouncy).
   */
  constructor(
    initial = 0,
    public stiffness = 200,
    public damping = 1,
  ) {
    this.value = initial;
    this.target = initial;
  }

  /** Adds an instantaneous velocity impulse. */
  impulse(v: number): void {
    this.velocity += v;
  }

  reset(v = 0): void {
    this.value = v;
    this.target = v;
    this.velocity = 0;
  }

  step(dtSec: number, target = this.target): number {
    this.target = target;
    const steps = Math.max(1, Math.ceil(dtSec / 0.008));
    const h = dtSec / steps;
    const k = this.stiffness;
    const c = 2 * Math.sqrt(k) * this.damping;
    for (let i = 0; i < steps; i++) {
      const a = -k * (this.value - target) - c * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}

/** Three independent springs (x, y, z) sharing parameters. */
export class Spring3 {
  readonly x: Spring;
  readonly y: Spring;
  readonly z: Spring;
  constructor(stiffness = 200, damping = 1) {
    this.x = new Spring(0, stiffness, damping);
    this.y = new Spring(0, stiffness, damping);
    this.z = new Spring(0, stiffness, damping);
  }
  setParams(stiffness: number, damping: number): void {
    for (const s of [this.x, this.y, this.z]) {
      s.stiffness = stiffness;
      s.damping = damping;
    }
  }
  impulse(x: number, y: number, z: number): void {
    this.x.impulse(x);
    this.y.impulse(y);
    this.z.impulse(z);
  }
  step(dtSec: number, tx = 0, ty = 0, tz = 0): void {
    this.x.step(dtSec, tx);
    this.y.step(dtSec, ty);
    this.z.step(dtSec, tz);
  }
  reset(): void {
    this.x.reset();
    this.y.reset();
    this.z.reset();
  }
}
