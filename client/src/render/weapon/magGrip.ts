/**
 * Where the left hand closes on a magazine. It is read from the shape of the magazine that is actually mounted, so a
 * bullpup, a curved magazine or an extended one are all grabbed by the magazine and not by the air next to it.
 */
export interface Solid {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
  /** Added to the positions to get weapon space. */
  at?: { x: number; y: number; z: number };
}

export interface MagShapeAt {
  /** Lowest point. */
  base: number;
  top: number;
  /** Middle of the floor plate along the weapon. */
  baseZ: number;
  /** Cut at a height: left side, back and front. */
  cut(y: number): { left: number; back: number; front: number } | null;
}

/** Outline of the magazine, null when the weapon has none (tube). */
export function magShapeOf(solids: readonly Solid[]): MagShapeAt | null {
  let base = Infinity;
  let top = -Infinity;
  const each = (fn: (x: number, y: number, z: number) => void): void => {
    for (const s of solids) {
      const o = s.at ?? { x: 0, y: 0, z: 0 };
      for (let i = 0; i < s.positions.length; i += 3) fn(s.positions[i]! + o.x, s.positions[i + 1]! + o.y, s.positions[i + 2]! + o.z);
    }
  };
  each((_x, y) => {
    base = Math.min(base, y);
    top = Math.max(top, y);
  });
  if (!(top > base)) return null;
  let z0 = Infinity;
  let z1 = -Infinity;
  each((_x, y, z) => {
    if (y > base + 0.012) return;
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  });
  return {
    base,
    top,
    baseZ: (z0 + z1) / 2,
    cut(y) {
      let left = Infinity;
      let back = Infinity;
      let front = -Infinity;
      for (const s of solids) {
        const { positions: p, indices: t } = s;
        const o = s.at ?? { x: 0, y: 0, z: 0 };
        for (let i = 0; i < t.length; i += 3) {
          for (let e = 0; e < 3; e++) {
            const a = t[i + e]! * 3;
            const b = t[i + ((e + 1) % 3)]! * 3;
            const da = p[a + 1]! + o.y - y;
            const db = p[b + 1]! + o.y - y;
            if (da > 0 === db > 0) continue;
            const k = da / (da - db);
            const x = p[a]! + (p[b]! - p[a]!) * k + o.x;
            const z = p[a + 2]! + (p[b + 2]! - p[a + 2]!) * k + o.z;
            left = Math.min(left, x);
            back = Math.min(back, z);
            front = Math.max(front, z);
          }
        }
      }
      return front > back ? { left, back, front } : null;
    },
  };
}

/** How far above the floor plate the middle of the palm goes: the lower half of what hangs from the weapon. */
export const gripHeight = (exposed: number): number => Math.min(0.06, exposed * 0.5);
