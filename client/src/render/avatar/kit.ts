/** Shared context of the soldier builders: batches, rest frames, level of detail and paints. */
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { linearPaint, paintVertex, type AvatarMatKey, type ResolvedLook } from './amat';
import type { RestFrames, SkinBatches } from './rig';
import type { BoneMix, RGB, SkinGeo } from './skinGeo';

export const ID = Matrix.Identity();

/** Hard-gear paints (linear). */
export const PAINT = {
  rubber: [0.046, 0.046, 0.047],
  poly: [0.062, 0.062, 0.064],
  polyGrey: [0.115, 0.116, 0.118],
  boot: [0.095, 0.075, 0.056],
  bootDark: [0.055, 0.048, 0.04],
  steel: [0.09, 0.092, 0.096],
  skinTone: [0.3, 0.2, 0.15],
} as const satisfies Record<string, RGB>;

export interface Kit {
  sb: SkinBatches<AvatarMatKey>;
  rest: RestFrames;
  /** Full detail (LOD 0). */
  hi: boolean;
  look: ResolvedLook;
  g(key: AvatarMatKey): SkinGeo;
  /** Absolute paint for the `gear` batch. */
  paint(c: RGB, k?: number): RGB;
  /** Darkening / lightening factor for coloured batches. */
  tone(k: number): RGB;
  /** Linear vest colour (painted shells). */
  vest: RGB;
}

export function makeKit(sb: SkinBatches<AvatarMatKey>, rest: RestFrames, look: ResolvedLook, hi: boolean, cheap: boolean, flat = false): Kit {
  return {
    sb,
    rest,
    hi,
    look,
    g: (key) => {
      const g = sb.get(key);
      g.flatStraps = flat;
      g.coarse = !hi;
      return g;
    },
    paint: (c, k = 1) => paintVertex([c[0] * k, c[1] * k, c[2] * k], cheap),
    tone: (k) => {
      const t = cheap ? Math.pow(k, 1 / 2.2) : k;
      return [t, t, t];
    },
    vest: linearPaint(look.vest, 'vest'),
  };
}

/** Linear blend from bone `a` to bone `b` while y goes from y0 to y1. */
export function blendY(a: number, b: number, y0: number, y1: number): (x: number, y: number) => BoneMix {
  return (_x, y) => {
    const t = Math.max(0, Math.min(1, (y - y0) / (y1 - y0)));
    return [a, b, t];
  };
}

/** Joint at height `j`: upper bone → half-angle helper → lower bone over ±r. */
export function jointY(up: number, mid: number, low: number, j: number, r: number): (x: number, y: number) => BoneMix {
  return (_x, y) => {
    if (y >= j) return [mid, up, Math.min(1, (y - j) / r)];
    return [mid, low, Math.min(1, (j - y) / r)];
  };
}
