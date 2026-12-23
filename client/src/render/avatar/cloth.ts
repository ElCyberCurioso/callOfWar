/** Fold shapes for cloth tubes: radial displacements (unit amplitude) at an angle and a height. */

const PI2 = Math.PI * 2;

/** Signed angle difference in -π..π. */
export function dAng(a: number, b: number): number {
  let d = (a - b) % PI2;
  if (d > Math.PI) d -= PI2;
  if (d < -Math.PI) d += PI2;
  return d;
}

export const gauss = (d: number): number => Math.exp(-d * d);

/** One slanted crease: a rounded ridge followed by a valley, fading out around `phi0`. */
export function crease(phi: number, y: number, y0: number, phi0: number, spread: number, width: number, tilt: number): number {
  const a = dAng(phi, phi0);
  const d = (y - y0 - tilt * Math.sin(a)) / width;
  return (gauss(d) - 0.7 * gauss(d + 1.3)) * gauss(a / spread);
}

/** Stacked cloth (cuffs, behind the knee, over the boots): rounded rolls with sharp valleys between y0 and y1. */
export function bunch(phi: number, y: number, y0: number, y1: number, pitch: number, seed: number): number {
  const t = (y - y0) / (y1 - y0);
  if (t <= 0 || t >= 1) return 0;
  const w = y / pitch + 0.6 * Math.sin(phi + seed) + 0.24 * Math.sin(2 * phi + seed * 2.3) + 0.08 * Math.sin(5 * phi + seed);
  // every roll runs out at another angle, so they never read as rings
  const run = 0.52 + 0.48 * Math.sin(phi + seed * 3.1 + (y / pitch) * 2.4);
  return Math.min(1, 3 * Math.min(t, 1 - t)) * run * (Math.abs(Math.sin(Math.PI * w)) - 0.6);
}

/** Vertex tint of a fold: valleys are shaded, ridges rubbed lighter. */
export function foldTone(d: number, k = 34): number {
  return 1 + Math.max(-0.42, Math.min(0.14, d * k));
}

/** Loose cloth: slow irregular swelling around and along the limb. */
export function slack(phi: number, y: number, seed: number): number {
  return 0.5 * Math.sin(2 * phi + y * 17 + seed) + 0.3 * Math.sin(3 * phi - y * 29 + seed * 1.7) + 0.2 * Math.sin(phi * 5 + y * 41 + seed * 3.1);
}
