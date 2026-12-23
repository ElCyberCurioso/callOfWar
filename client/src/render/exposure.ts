/**
 * Eye adaptation from the baked light volume: the light around the camera is already known, so there is no need to
 * measure the image (no read-back, no extra pass). Going out into the light adapts faster than going into the dark.
 */
export interface ExposureInput {
  /** Indirect light around the camera. */
  light: number;
  /** 0 = under a roof, 1 = open sky. */
  sky: number;
}

/** Scene light seen as mid grey at exposure 1. */
const KEY = 0.75;
const STRENGTH = 0.42;
export const EXPOSURE_MIN = 0.82;
export const EXPOSURE_MAX = 1.9;

/** Exposure the eye settles at. `sun` = sun strength reaching open ground (0 at night). */
export function targetExposure(i: ExposureInput, sun: number): number {
  const l = Math.max(0.02, i.light * 2.2 + i.sky * sun * 0.25);
  return Math.min(EXPOSURE_MAX, Math.max(EXPOSURE_MIN, Math.pow(KEY / l, STRENGTH)));
}

/** One adaptation step. */
export function adapt(current: number, target: number, dtMs: number): number {
  const tau = target < current ? 380 : 1100;
  return current + (target - current) * (1 - Math.exp(-Math.max(0, dtMs) / tau));
}
