/** Scalar easing / interpolation helpers (allocation-free). */

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number): number => (b === a ? 0 : (v - a) / (b - a));
export const remap01 = (a: number, b: number, v: number): number => clamp01(invLerp(a, b, v));
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = remap01(a, b, v);
  return t * t * (3 - 2 * t);
};
export const easeInQuad = (t: number): number => t * t;
export const easeOutQuad = (t: number): number => 1 - (1 - t) * (1 - t);
export const easeInOutQuad = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const easeInCubic = (t: number): number => t * t * t;
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);
export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutBack = (t: number, s = 1.70158): number => {
  const c3 = s + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
};
export const easeInBack = (t: number, s = 1.70158): number => (s + 1) * t * t * t - s * t * t;
export const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
/** 0 → 1 → 0 bump over [a, b] (sine shaped). */
export const bump = (t: number, a: number, b: number): number => {
  if (t <= a || t >= b) return 0;
  return Math.sin(((t - a) / (b - a)) * Math.PI);
};
/** Ramps 0→1 over [a0,a1], holds, then 1→0 over [b0,b1]. Smooth edges. */
export const window01 = (t: number, a0: number, a1: number, b0: number, b1: number): number =>
  Math.min(smoothstep(a0, a1, t), 1 - smoothstep(b0, b1, t));

/** Frame-rate independent exponential smoothing factor. `lambda` ≈ 1/time-constant (1/s). */
export const dampFactor = (lambda: number, dtSec: number): number => 1 - Math.exp(-lambda * dtSec);
export const damp = (current: number, target: number, lambda: number, dtSec: number): number =>
  lerp(current, target, dampFactor(lambda, dtSec));

/** Shortest signed angle difference b - a in (-PI, PI]. */
export const angleDelta = (a: number, b: number): number => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
export const dampAngle = (current: number, target: number, lambda: number, dtSec: number): number =>
  current + angleDelta(current, target) * dampFactor(lambda, dtSec);

/** Deterministic smooth 1D noise in [-1,1] (sum of sines; cheap, for sway/shake). */
export const sinNoise = (t: number, seed = 0): number =>
  (Math.sin(t * 1.0 + seed) * 0.5 + Math.sin(t * 2.31 + seed * 1.7) * 0.3 + Math.sin(t * 4.67 + seed * 2.9) * 0.2);
