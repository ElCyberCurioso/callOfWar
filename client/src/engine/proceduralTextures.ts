/**
 * Canvas-2D procedural texture generators (no Babylon dependency).
 *
 * Surface textures are generated as near-white *detail maps* (luminance variation, seams, wear)
 * that are multiplied by the material's albedo colour, so one texture per pattern serves every
 * colour. Each surface generator also produces a height field used to derive a normal map.
 * All textures tile seamlessly (periodic noise, wrap-aware drawing).
 */

export type SurfacePattern =
  | 'plain'
  | 'concrete'
  | 'metal'
  | 'plates'
  | 'grate'
  | 'stripes'
  | 'hazard'
  | 'brick'
  | 'tiles'
  | 'wood'
  | 'glass'
  | 'snow'
  | 'sand'
  | 'dirt'
  | 'rust'
  | 'panel'
  | 'asphalt'
  | 'windows'
  | 'noise'
  | 'grunge'
  | 'fabric'
  | 'rubber'
  | 'knurl';

export type CamoPatternKind = 'digital' | 'woodland' | 'desert' | 'carbon' | 'splinter' | 'none';

export type SpriteKind =
  | 'soft'
  | 'flash'
  | 'flashSide'
  | 'spark'
  | 'smoke'
  | 'dust'
  | 'debris'
  | 'shard'
  | 'bulletHole'
  | 'scorch'
  | 'ring'
  | 'beam'
  | 'flare'
  | 'raindrop'
  | 'snowflake'
  | 'ember'
  | 'splash'
  | 'reticleDot'
  | 'reticleHolo'
  | 'reticleChevron'
  | 'reticleScope'
  | 'lensRing'
  | 'hexGrid'
  | 'stripesAlpha';

export interface SurfaceTextureData {
  albedo: HTMLCanvasElement;
  /** Height field (size*size, 0..1) for normal map generation, or null for flat. */
  height: Float32Array | null;
  /** True if albedo alpha channel carries cut-out information (grate). */
  hasAlpha: boolean;
  size: number;
}

/** Recommended metres per texture repeat when MaterialDef.tile is not given. */
export const DEFAULT_TILE_METERS: Record<SurfacePattern, number> = {
  plain: 4,
  concrete: 4,
  metal: 2,
  plates: 2,
  grate: 1,
  stripes: 2,
  hazard: 1,
  brick: 2.4,
  tiles: 2,
  wood: 2,
  glass: 3,
  snow: 4,
  sand: 4,
  dirt: 4,
  rust: 3,
  panel: 2.5,
  asphalt: 4,
  windows: 48,
  noise: 2,
  grunge: 2,
  fabric: 0.25,
  rubber: 0.5,
  knurl: 0.04,
};

// ---------------------------------------------------------------------------------------------
// Random + noise
// ---------------------------------------------------------------------------------------------

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Periodic value noise in [0,1]. u,v in [0,1) tile with integer frequency `freq`. */
export function valueNoise(u: number, v: number, freqX: number, freqY: number, seed: number): number {
  const x = u * freqX;
  const y = v * freqY;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const x0 = ((xi % freqX) + freqX) % freqX;
  const y0 = ((yi % freqY) + freqY) % freqY;
  const x1 = (x0 + 1) % freqX;
  const y1 = (y0 + 1) % freqY;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Tileable fractal noise in ~[0,1]. */
export function fbm(u: number, v: number, freq: number, octaves: number, seed: number, freqYMul = 1): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = freq;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(u, v, f, Math.max(1, Math.round(f * freqYMul)), seed + o * 131);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------------------------
// Canvas helpers
// ---------------------------------------------------------------------------------------------

export function makeCanvas(w: number, h = w): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('2D canvas not available');
  return ctx;
}

class PixelBuf {
  readonly rgba: Uint8ClampedArray;
  readonly height: Float32Array;
  constructor(readonly size: number) {
    this.rgba = new Uint8ClampedArray(size * size * 4);
    this.height = new Float32Array(size * size);
  }
  set(i: number, r: number, g: number, b: number, a = 1): void {
    const o = i * 4;
    this.rgba[o] = r * 255;
    this.rgba[o + 1] = g * 255;
    this.rgba[o + 2] = b * 255;
    this.rgba[o + 3] = a * 255;
  }
  grey(i: number, v: number, a = 1): void {
    this.set(i, v, v, v, a);
  }
  toCanvas(): HTMLCanvasElement {
    const c = makeCanvas(this.size);
    const ctx = ctx2d(c);
    const img = ctx.createImageData(this.size, this.size);
    img.data.set(this.rgba);
    ctx.putImageData(img, 0, 0);
    return c;
  }
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Distance (0..0.5) from a periodic grid line at `cells` divisions. */
const lineDist = (t: number, cells: number): number => {
  const f = t * cells;
  const d = f - Math.round(f);
  return Math.abs(d) / cells;
};

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0.5, 0.5, 0.5];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---------------------------------------------------------------------------------------------
// Surface patterns
// ---------------------------------------------------------------------------------------------

/** Facade seen from afar: bays × floors of one repeat of 'windows'. */
const BAYS = 24;
const FLOORS = 12;
/** Average light of the facade against that of a lit window (what reaches the rest of the map). */
export const WINDOWS_LIT = 0.02;

/** Where (u, v) falls in its window: 0..1 across and up; `inside` is 0 on the wall and 1 on the glass. */
function windowAt(u: number, v: number): { bay: number; floor: number; x: number; y: number; inside: number } {
  const a = u * BAYS;
  const b = v * FLOORS;
  const bay = Math.floor(a) % BAYS;
  const floor = Math.floor(b) % FLOORS;
  const x = (a - Math.floor(a) - 0.14) / 0.72;
  const y = (b - Math.floor(b) - 0.24) / 0.6;
  const inside = smoothstep(0, 0.07, Math.min(x, 1 - x)) * smoothstep(0, 0.05, Math.min(y, 1 - y));
  return { bay, floor, x, y, inside };
}

/** How bright a window is (0 = off). Offices light up in runs along a floor; a few floors stay dark. */
function windowLight(bay: number, floor: number, seed: number): number {
  const busy = hash2(floor, 3, seed); // how much of the floor is still at work
  const run = hash2(Math.floor((bay + floor * 5) / 3), floor, seed + 1);
  const own = hash2(bay, floor, seed + 2);
  const on = busy < 0.25 ? own < 0.05 : run < busy * 0.55 ? own < 0.9 : own < 0.1;
  return on ? 0.3 + 0.7 * hash2(bay, floor, seed + 4) ** 1.5 : 0;
}

/** Light of the 'windows' facade, already in its colour: black wall and lit panes. Same grid as `generateSurface`. */
export function generateWindowLights(size: number, color: string, seed = 1337): HTMLCanvasElement {
  const pb = new PixelBuf(size);
  const [r, g, b] = hexToRgb(color);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const w = windowAt(x / size, 1 - (y + 0.5) / size);
      const k = w.inside > 0 ? windowLight(w.bay, w.floor, seed) : 0;
      if (k <= 0) {
        pb.grey(y * size + x, 0);
        continue;
      }
      // ceiling lamps: brighter above; some blinds half down
      const blind = hash2(w.bay, w.floor, seed + 5);
      const shut = blind > 0.6 && w.y > 1.55 - blind ? 0.45 : 1;
      const l = k * w.inside * shut * (0.55 + 0.45 * smoothstep(0.1, 0.95, w.y));
      const white = 0.25 * hash2(w.bay, w.floor, seed + 6);
      pb.set(y * size + x, l * (r + (1 - r) * white), l * (g + (1 - g) * white), l * (b + (1 - b) * white));
    }
  return pb.toCanvas();
}

export function generateSurface(pattern: SurfacePattern, size: number, seed = 1337): SurfaceTextureData {
  const pb = new PixelBuf(size);
  const rng = mulberry32(seed ^ hashString(pattern));
  let hasAlpha = false;
  let useHeight = true;
  const n = size;
  const inv = 1 / n;
  switch (pattern) {
    case 'plain':
    case 'noise': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const f = fbm(x * inv, y * inv, 4, 4, seed);
          const v = pattern === 'plain' ? 0.93 + 0.07 * f : 0.8 + 0.2 * f;
          pb.grey(i, v);
          pb.height[i] = f * 0.3;
        }
      break;
    }
    case 'grunge': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const f = fbm(u, v, 3, 5, seed);
          const s = smoothstep(0.55, 0.75, fbm(u, v, 2, 4, seed + 9));
          const val = 0.86 + 0.14 * f - 0.18 * s;
          pb.set(i, val, val * 0.98, val * 0.95);
          pb.height[i] = f * 0.4;
        }
      break;
    }
    case 'concrete': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const f = fbm(u, v, 6, 5, seed);
          const stain = smoothstep(0.5, 0.8, fbm(u, v, 2, 3, seed + 5));
          const fine = valueNoise(u, v, 128, 128, seed + 7);
          const seam = lineDist(v, 2) * n < 1.2 ? 0.82 : 1;
          const val = (0.78 + 0.16 * f + 0.05 * fine - 0.1 * stain) * seam;
          pb.set(i, val * 1.01, val, val * 0.97);
          pb.height[i] = 0.5 * f + 0.15 * fine - (seam < 1 ? 0.3 : 0);
        }
      const pits = Math.floor((n * n) / 260);
      for (let p = 0; p < pits; p++) {
        const cx = Math.floor(rng() * n);
        const cy = Math.floor(rng() * n);
        const r = 0.6 + rng() * 1.6;
        stamp(pb, cx, cy, r, (o, d) => {
          const k = 1 - d / r;
          const a = pb.rgba[o] ?? 0;
          pb.rgba[o] = pb.rgba[o + 1] = pb.rgba[o + 2] = a * (1 - 0.35 * k);
          pb.height[o / 4] = (pb.height[o / 4] ?? 0) - 0.5 * k;
        });
      }
      break;
    }
    case 'metal': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const brush = fbm(u, v, 2, 4, seed, 48);
          const f = fbm(u, v, 3, 3, seed + 3);
          const val = 0.8 + 0.12 * brush + 0.08 * f;
          pb.set(i, val, val, val * 1.01);
          pb.height[i] = brush * 0.2;
        }
      scratches(pb, rng, Math.floor(n / 6), 0.12);
      break;
    }
    case 'plates': {
      const cells = 2;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const cx = Math.floor(u * cells);
          const cy = Math.floor(v * cells);
          const tint = 0.9 + 0.08 * hash2(cx, cy, seed);
          const ds = Math.min(lineDist(u, cells), lineDist(v, cells)) * n;
          const seam = ds < 1.5 ? 0.35 : ds < 3 ? 0.85 : 1;
          const f = fbm(u, v, 4, 4, seed);
          // diamond tread
          const du = (u * 24) % 1;
          const dv = (v * 24) % 1;
          const dd = Math.abs(du - 0.5) + Math.abs(dv - 0.5);
          const tread = dd < 0.22 ? 1 : 0;
          const val = (tint * (0.82 + 0.12 * f) + tread * 0.06) * seam;
          pb.grey(i, val);
          pb.height[i] = (ds < 2 ? -0.8 : 0) + tread * 0.35 + f * 0.1;
        }
      // rivets along plate edges
      const step = n / cells;
      for (let py = 0; py < cells; py++)
        for (let px = 0; px < cells; px++) {
          for (let k = 0; k < 6; k++) {
            const t = (k + 0.5) / 6;
            rivet(pb, px * step + t * step, py * step + 6, 1.8);
            rivet(pb, px * step + 6, py * step + t * step, 1.8);
          }
        }
      break;
    }
    case 'grate': {
      hasAlpha = true;
      const barsX = 8;
      const barsY = 4;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const dx = lineDist(u, barsX) * barsX; // 0..0.5
          const dy = lineDist(v, barsY) * barsY;
          const onX = dx < 0.14;
          const onY = dy < 0.06;
          const solid = onX || onY;
          const f = fbm(u, v, 4, 3, seed);
          const shade = onX ? 0.85 + 0.15 * (1 - dx / 0.14) : 0.75 + 0.2 * (1 - dy / 0.06);
          const val = shade * (0.85 + 0.15 * f);
          pb.set(i, val, val, val, solid ? 1 : 0);
          pb.height[i] = solid ? (onX ? 1 - dx / 0.14 : 0.6) : 0;
        }
      break;
    }
    case 'stripes':
    case 'hazard': {
      const hz = pattern === 'hazard';
      const count = hz ? 4 : 2;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const t = hz ? (u + v) * count : v * count * 2;
          const band = t - Math.floor(t) < 0.5;
          const f = fbm(u, v, 4, 4, seed);
          const wear = smoothstep(0.62, 0.8, fbm(u, v, 8, 4, seed + 11));
          let val = band ? 1 : hz ? 0.09 : 0.62;
          val = val * (0.88 + 0.12 * f);
          val = val * (1 - wear) + 0.45 * wear;
          pb.grey(i, val);
          pb.height[i] = f * 0.15 - wear * 0.2;
        }
      break;
    }
    case 'brick': {
      const rows = 8;
      const cols = 4;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const row = Math.floor(v * rows);
          const off = row % 2 ? 0.5 / cols : 0;
          const uu = (u + off) % 1;
          const col = Math.floor(uu * cols);
          const dm = Math.min(lineDist(uu, cols) * cols * 4, lineDist(v, rows) * rows * 2) * 1; // normalized
          const mortar = dm < 0.07;
          const tint = hash2(col + row * 17, row, seed);
          const f = fbm(u, v, 8, 4, seed);
          const fine = valueNoise(u, v, 96, 96, seed + 2);
          if (mortar) {
            const m = 0.7 + 0.1 * fine;
            pb.set(i, m, m * 0.98, m * 0.95);
            pb.height[i] = 0;
          } else {
            const val = 0.78 + 0.16 * tint + 0.08 * f - 0.05 * fine;
            pb.set(i, val, val * (0.96 + 0.04 * tint), val * (0.92 + 0.06 * tint));
            pb.height[i] = 0.7 + 0.2 * f + 0.1 * smoothstep(0, 0.2, dm);
          }
        }
      break;
    }
    case 'tiles': {
      const cells = 4;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const ds = Math.min(lineDist(u, cells), lineDist(v, cells)) * n;
          const grout = ds < 1.6;
          const tint = hash2(Math.floor(u * cells), Math.floor(v * cells), seed);
          const f = fbm(u, v, 4, 3, seed);
          const val = grout ? 0.62 : 0.9 + 0.06 * tint + 0.04 * f;
          pb.grey(i, val);
          pb.height[i] = grout ? 0 : 0.6 + smoothstep(1.6, 4, ds) * 0.2;
        }
      break;
    }
    case 'wood': {
      const planks = 4;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const p = Math.floor(v * planks);
          const tint = hash2(p, 3, seed);
          const warp = fbm(u, v, 2, 3, seed + p) * 6;
          const grain = 0.5 + 0.5 * Math.sin((v * planks * 18 + warp) * Math.PI * 2);
          const gap = lineDist(v, planks) * n < 1.3;
          // butt joints
          const joint = lineDist((u + hash2(p, 9, seed)) % 1, 1) * n < 1.0;
          const val = gap || joint ? 0.35 : 0.72 + 0.14 * tint + 0.1 * grain * (0.6 + 0.4 * tint);
          pb.set(i, val, val * 0.97, val * 0.93);
          pb.height[i] = gap || joint ? 0 : 0.6 + 0.15 * grain;
        }
      break;
    }
    case 'glass': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const smudge = smoothstep(0.55, 0.85, fbm(u, v, 3, 4, seed));
          const val = 0.92 + 0.08 * smudge;
          pb.set(i, val, val, val, 0.75 + 0.25 * smudge);
          pb.height[i] = smudge * 0.05;
        }
      useHeight = false;
      break;
    }
    case 'snow': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const f = fbm(u, v, 4, 5, seed);
          const sparkle = valueNoise(u, v, 200, 200, seed + 3) > 0.97 ? 0.06 : 0;
          const val = 0.9 + 0.08 * f + sparkle;
          pb.set(i, val * 0.98, val * 0.99, val);
          pb.height[i] = f;
        }
      break;
    }
    case 'sand': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const f = fbm(u, v, 4, 4, seed);
          const ripple = 0.5 + 0.5 * Math.sin((v * 14 + f * 3) * Math.PI * 2);
          const grain = valueNoise(u, v, 160, 160, seed + 5);
          const val = 0.84 + 0.06 * ripple + 0.06 * grain + 0.04 * f;
          pb.set(i, val, val * 0.98, val * 0.94);
          pb.height[i] = ripple * 0.4 + grain * 0.2;
        }
      break;
    }
    case 'dirt': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const f = fbm(u, v, 4, 5, seed);
          const clump = smoothstep(0.45, 0.7, fbm(u, v, 8, 3, seed + 3));
          const grain = valueNoise(u, v, 128, 128, seed + 8);
          const val = 0.72 + 0.16 * f + 0.08 * clump + 0.06 * grain;
          pb.set(i, val, val * 0.96, val * 0.9);
          pb.height[i] = f * 0.6 + clump * 0.3;
        }
      const pebbles = Math.floor((n * n) / 500);
      for (let p = 0; p < pebbles; p++) {
        const r = 1 + rng() * 2.5;
        const lv = 0.8 + rng() * 0.4;
        stamp(pb, rng() * n, rng() * n, r, (o, d) => {
          const k = 1 - d / r;
          for (let c = 0; c < 3; c++) pb.rgba[o + c] = Math.min(255, (pb.rgba[o + c] ?? 0) * (1 - k * 0.3) + lv * 200 * k * 0.3);
          pb.height[o / 4] = (pb.height[o / 4] ?? 0) + k * 0.6;
        });
      }
      break;
    }
    case 'rust': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const f = fbm(u, v, 3, 5, seed);
          const r = smoothstep(0.42, 0.62, f);
          const pit = valueNoise(u, v, 96, 96, seed + 4);
          const streak = fbm(u, v, 6, 3, seed + 8, 0.15);
          const base = 0.82 + 0.1 * streak;
          const rr = base * (1 - r) + (0.95 + 0.05 * pit) * r;
          const gg = base * (1 - r) + (0.6 + 0.08 * pit) * r;
          const bb = base * (1 - r) + (0.42 + 0.05 * pit) * r;
          pb.set(i, rr, gg, bb);
          pb.height[i] = r * (0.4 + 0.4 * pit);
        }
      break;
    }
    case 'panel': {
      const cells = 2;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const ds = Math.min(lineDist(u, cells), lineDist(v, cells)) * n;
          const seam = ds < 1.5;
          const bevel = smoothstep(1.5, 5, ds);
          const cx = Math.floor(u * cells);
          const cy = Math.floor(v * cells);
          const tint = hash2(cx, cy, seed);
          const f = fbm(u, v, 4, 4, seed);
          // vent slots on one panel
          const lu = (u * cells) % 1;
          const lv = (v * cells) % 1;
          const vent = cx === 1 && cy === 0 && lu > 0.2 && lu < 0.8 && lv > 0.25 && lv < 0.75 && (lv * 10) % 1 < 0.45;
          const val = seam ? 0.4 : vent ? 0.3 : (0.84 + 0.08 * tint + 0.06 * f) * (0.94 + 0.06 * bevel);
          pb.grey(i, val);
          pb.height[i] = seam || vent ? 0 : 0.5 + 0.3 * bevel;
        }
      const step = n / cells;
      for (let py = 0; py < cells; py++)
        for (let px = 0; px < cells; px++) {
          rivet(pb, px * step + 8, py * step + 8, 2.2);
          rivet(pb, px * step + step - 8, py * step + 8, 2.2);
          rivet(pb, px * step + 8, py * step + step - 8, 2.2);
          rivet(pb, px * step + step - 8, py * step + step - 8, 2.2);
        }
      break;
    }
    case 'windows': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const v = 1 - (y + 0.5) * inv;
          const w = windowAt(x * inv, v);
          const slab = smoothstep(0.02, 0.05, Math.min(v * FLOORS - Math.floor(v * FLOORS), 1 - (v * FLOORS - Math.floor(v * FLOORS))));
          const wall = (0.72 + 0.2 * fbm(x * inv, y * inv, 6, 4, seed)) * (0.75 + 0.25 * slab);
          const glass = 0.2 + 0.12 * hash2(w.bay, w.floor, seed + 7);
          pb.grey(i, wall + (glass - wall) * w.inside);
          pb.height[i] = 0.25 * (1 - w.inside);
        }
      break;
    }
    case 'asphalt': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const grain = valueNoise(u, v, 180, 180, seed);
          const f = fbm(u, v, 4, 4, seed + 1);
          const crackN = fbm(u, v, 3, 4, seed + 7);
          const crack = Math.abs(crackN - 0.5) < 0.008 ? 1 : 0;
          const oil = smoothstep(0.62, 0.8, fbm(u, v, 2, 3, seed + 9));
          const val = (0.72 + 0.16 * grain + 0.08 * f) * (1 - 0.45 * crack) * (1 - 0.18 * oil);
          pb.grey(i, val);
          pb.height[i] = grain * 0.4 - crack * 0.6;
        }
      break;
    }
    case 'fabric': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const wu = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 32);
          const wv = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 32);
          const checker = (Math.floor(u * 32) + Math.floor(v * 32)) % 2 === 0 ? wu : wv;
          const f = fbm(u, v, 4, 3, seed);
          const val = 0.82 + 0.1 * checker + 0.08 * f;
          pb.grey(i, val);
          pb.height[i] = checker * 0.5;
        }
      break;
    }
    case 'rubber': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const g = valueNoise(u, v, 64, 64, seed);
          const val = 0.86 + 0.14 * g;
          pb.grey(i, val);
          pb.height[i] = g * 0.6;
        }
      break;
    }
    case 'knurl': {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = y * n + x;
          const u = x * inv;
          const v = y * inv;
          const a = Math.abs(((u + v) * 8) % 1 - 0.5);
          const b = Math.abs(((u - v + 1) * 8) % 1 - 0.5);
          const d = Math.min(a, b);
          const val = 0.75 + 0.25 * smoothstep(0, 0.2, d);
          pb.grey(i, val);
          pb.height[i] = smoothstep(0, 0.25, d);
        }
      break;
    }
  }
  return { albedo: pb.toCanvas(), height: useHeight ? pb.height : null, hasAlpha, size };
}

function stamp(pb: PixelBuf, cx: number, cy: number, r: number, fn: (offset: number, dist: number) => void): void {
  const n = pb.size;
  const ri = Math.ceil(r);
  for (let dy = -ri; dy <= ri; dy++)
    for (let dx = -ri; dx <= ri; dx++) {
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > r) continue;
      const x = (((Math.round(cx) + dx) % n) + n) % n;
      const y = (((Math.round(cy) + dy) % n) + n) % n;
      fn((y * n + x) * 4, d);
    }
}

function rivet(pb: PixelBuf, cx: number, cy: number, r: number): void {
  stamp(pb, cx, cy, r + 1, (o, d) => {
    if (d > r) {
      for (let c = 0; c < 3; c++) pb.rgba[o + c] = (pb.rgba[o + c] ?? 0) * 0.7;
      return;
    }
    const k = Math.sqrt(1 - (d / r) * (d / r));
    for (let c = 0; c < 3; c++) pb.rgba[o + c] = 150 + 90 * k;
    pb.height[o / 4] = 0.6 + 0.6 * k;
  });
}

function scratches(pb: PixelBuf, rng: Rng, count: number, strength: number): void {
  const n = pb.size;
  for (let s = 0; s < count; s++) {
    let x = rng() * n;
    let y = rng() * n;
    const ang = (rng() - 0.5) * 0.8 + (rng() < 0.5 ? 0 : Math.PI / 2);
    const len = 8 + rng() * n * 0.3;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const bright = rng() < 0.7;
    for (let t = 0; t < len; t++) {
      const xi = ((Math.round(x) % n) + n) % n;
      const yi = ((Math.round(y) % n) + n) % n;
      const o = (yi * n + xi) * 4;
      for (let c = 0; c < 3; c++) {
        const cur = pb.rgba[o + c] ?? 0;
        pb.rgba[o + c] = bright ? Math.min(255, cur + 255 * strength) : cur * (1 - strength);
      }
      x += dx;
      y += dy;
    }
  }
}

/** Converts a height field into a tangent-space normal map canvas. */
export function heightToNormalCanvas(height: Float32Array, size: number, strength = 2): HTMLCanvasElement {
  const pb = new PixelBuf(size);
  const n = size;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const xl = (x - 1 + n) % n;
      const xr = (x + 1) % n;
      const yu = (y - 1 + n) % n;
      const yd = (y + 1) % n;
      const dx = ((height[y * n + xr] ?? 0) - (height[y * n + xl] ?? 0)) * strength;
      const dy = ((height[yd * n + x] ?? 0) - (height[yu * n + x] ?? 0)) * strength;
      // XY = +slope (Babylon's left-handed tangent frame comes out negated); canvases are uploaded
      // without flipping, so v grows with the rows
      let nx = dx;
      let ny = dy;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      pb.set(y * n + x, nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5);
    }
  return pb.toCanvas();
}

// ---------------------------------------------------------------------------------------------
// Camo patterns
// ---------------------------------------------------------------------------------------------

export function generateCamo(kind: CamoPatternKind, colors: string[], size: number, seed: number): HTMLCanvasElement {
  const cols = (colors.length ? colors : ['#3a3d40']).map(hexToRgb);
  const pick = (k: number): [number, number, number] => cols[Math.min(cols.length - 1, Math.max(0, k))] ?? [0.3, 0.3, 0.3];
  const n = size;
  const inv = 1 / n;
  const pb = new PixelBuf(n);
  const quant = (f: number): number => {
    // map ~[0.2..0.8] noise to color indices
    const t = clamp01((f - 0.3) / 0.4);
    return Math.min(cols.length - 1, Math.floor(t * cols.length));
  };
  switch (kind) {
    case 'digital': {
      const block = Math.max(4, Math.floor(n / 48));
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const bx = Math.floor(x / block) * block + block / 2;
          const by = Math.floor(y / block) * block + block / 2;
          const f = fbm(bx * inv, by * inv, 4, 3, seed) * 0.8 + 0.2 * hash2(Math.floor(x / block), Math.floor(y / block), seed);
          const c = pick(quant(f));
          pb.set(y * n + x, c[0], c[1], c[2]);
        }
      break;
    }
    case 'woodland':
    case 'desert': {
      const freq = kind === 'woodland' ? 3 : 2;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const u = x * inv;
          const v = y * inv;
          const warp = fbm(u, v, 8, 2, seed + 3) * 0.08;
          const f = fbm(u + warp, v, freq, kind === 'woodland' ? 4 : 3, seed, kind === 'woodland' ? 1 : 2);
          const c = pick(quant(f));
          pb.set(y * n + x, c[0], c[1], c[2]);
        }
      break;
    }
    case 'carbon': {
      const a = pick(0);
      const b = cols.length > 1 ? pick(1) : ([a[0] * 1.6, a[1] * 1.6, a[2] * 1.6] as [number, number, number]);
      const cells = 32;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const u = x * inv;
          const v = y * inv;
          const cx = Math.floor(u * cells);
          const cy = Math.floor(v * cells);
          const horiz = (cx + cy) % 2 === 0;
          const t = horiz ? (u * cells) % 1 : (v * cells) % 1;
          const sheen = 0.5 + 0.5 * Math.sin(t * Math.PI);
          const k = horiz ? 0.35 + 0.65 * sheen : 0.15 + 0.4 * sheen;
          pb.set(y * n + x, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
        }
      break;
    }
    case 'splinter': {
      const base = pick(0);
      for (let i = 0; i < n * n; i++) pb.set(i, base[0], base[1], base[2]);
      const c = pb.toCanvas();
      const ctx = ctx2d(c);
      const rng = mulberry32(seed);
      const shards = 70;
      for (let s = 0; s < shards; s++) {
        const col = pick(1 + Math.floor(rng() * Math.max(1, cols.length - 1)));
        ctx.fillStyle = `rgb(${(col[0] * 255) | 0},${(col[1] * 255) | 0},${(col[2] * 255) | 0})`;
        const cx = rng() * n;
        const cy = rng() * n;
        const ang = -0.5 + rng() * 0.3;
        const len = n * (0.15 + rng() * 0.3);
        const wid = n * (0.03 + rng() * 0.07);
        for (const ox of [-n, 0, n])
          for (const oy of [-n, 0, n]) {
            ctx.beginPath();
            ctx.moveTo(cx + ox, cy + oy);
            ctx.lineTo(cx + ox + Math.cos(ang) * len, cy + oy + Math.sin(ang) * len);
            ctx.lineTo(cx + ox + Math.cos(ang) * len * 0.6 + wid, cy + oy + Math.sin(ang) * len * 0.6 + wid * 1.5);
            ctx.lineTo(cx + ox + wid * 0.4, cy + oy + wid);
            ctx.closePath();
            ctx.fill();
          }
      }
      return c;
    }
    case 'none':
    default: {
      const c = pick(0);
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const f = fbm(x * inv, y * inv, 4, 3, seed);
          const k = 0.92 + 0.08 * f;
          pb.set(y * n + x, c[0] * k, c[1] * k, c[2] * k);
        }
    }
  }
  return pb.toCanvas();
}

// ---------------------------------------------------------------------------------------------
// Sprites (particles, decals, reticles)
// ---------------------------------------------------------------------------------------------

/**
 * Reticle of the rifle scopes: fine mil-dot cross, heavy posts from 5 mil out and a lit dot in the middle. Drawn in its own
 * colours. The HUD view of the scope uses it too (ui/hud/scopeView.ts).
 */
export function drawScopeReticle(ctx: CanvasRenderingContext2D, size: number): void {
  const h = size / 2;
  const mil = size * 0.036;
  const line = (x0: number, y0: number, x1: number, y1: number, w: number): void => {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  ctx.strokeStyle = 'rgba(4,5,6,0.96)';
  ctx.fillStyle = 'rgba(4,5,6,0.96)';
  const thin = Math.max(1, size * 0.0022);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    line(h + dx * mil * 0.3, h + dy * mil * 0.3, h + dx * mil * 10, h + dy * mil * 10, thin);
    line(h + dx * mil * 10, h + dy * mil * 10, h + dx * h, h + dy * h, size * 0.011);
    for (let i = 1; i < 10; i++) {
      const c = i * mil;
      if (i % 5 === 0) line(h + dx * c - dy * mil * 0.5, h + dy * c - dx * mil * 0.5, h + dx * c + dy * mil * 0.5, h + dy * c + dx * mil * 0.5, thin * 1.3);
      else {
        ctx.beginPath();
        ctx.arc(h + dx * c, h + dy * c, size * 0.0036, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.fillStyle = 'rgba(255,46,28,1)';
  ctx.beginPath();
  ctx.arc(h, h, size * 0.0042, 0, Math.PI * 2);
  ctx.fill();
}

export function generateSprite(kind: SpriteKind, size = 128): HTMLCanvasElement {
  const c = makeCanvas(size);
  const ctx = ctx2d(c);
  const h = size / 2;
  const radial = (stops: Array<[number, string]>, r = h): void => {
    const g = ctx.createRadialGradient(h, h, 0, h, h, r);
    for (const [o, col] of stops) g.addColorStop(o, col);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  };
  switch (kind) {
    case 'soft':
      radial([
        [0, 'rgba(255,255,255,1)'],
        [0.4, 'rgba(255,255,255,0.55)'],
        [1, 'rgba(255,255,255,0)'],
      ]);
      break;
    case 'ember':
    case 'snowflake':
      radial([
        [0, 'rgba(255,255,255,1)'],
        [0.25, 'rgba(255,255,255,0.9)'],
        [0.6, 'rgba(255,255,255,0.25)'],
        [1, 'rgba(255,255,255,0)'],
      ]);
      break;
    case 'flare':
      radial([
        [0, 'rgba(255,255,255,1)'],
        [0.1, 'rgba(255,250,235,0.9)'],
        [0.35, 'rgba(255,220,160,0.25)'],
        [1, 'rgba(255,200,120,0)'],
      ]);
      break;
    case 'flash': {
      radial([
        [0, 'rgba(255,255,245,1)'],
        [0.18, 'rgba(255,230,170,0.95)'],
        [0.45, 'rgba(255,160,60,0.35)'],
        [1, 'rgba(255,120,30,0)'],
      ]);
      ctx.globalCompositeOperation = 'lighter';
      const spikes = 7;
      for (let s = 0; s < spikes; s++) {
        const a = (s / spikes) * Math.PI * 2 + 0.3;
        const len = h * (0.75 + 0.25 * Math.sin(s * 2.3));
        const g = ctx.createLinearGradient(h, h, h + Math.cos(a) * len, h + Math.sin(a) * len);
        g.addColorStop(0, 'rgba(255,240,200,0.9)');
        g.addColorStop(1, 'rgba(255,150,50,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(h + Math.cos(a + 1.57) * 4, h + Math.sin(a + 1.57) * 4);
        ctx.lineTo(h + Math.cos(a) * len, h + Math.sin(a) * len);
        ctx.lineTo(h + Math.cos(a - 1.57) * 4, h + Math.sin(a - 1.57) * 4);
        ctx.fill();
      }
      break;
    }
    case 'flashSide': {
      // flame cone along +x (u axis), base at left
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = x / size;
          const v = (y / size - 0.5) * 2;
          const width = 0.15 + 0.85 * Math.sin(Math.min(1, u * 1.4) * Math.PI * 0.5) * (1 - u) * 1.6;
          const d = Math.abs(v) / Math.max(0.05, width);
          const n = fbm(u, y / size, 4, 3, 77);
          let a = clamp01(1 - d) * clamp01(1 - u * 1.05) * (0.6 + 0.6 * n);
          a = clamp01(a * 1.6);
          const o = (y * size + x) * 4;
          img.data[o] = 255;
          img.data[o + 1] = 200 + 55 * (1 - u);
          img.data[o + 2] = 120 + 120 * (1 - u) * (1 - d);
          img.data[o + 3] = a * 255;
        }
      ctx.putImageData(img, 0, 0);
      break;
    }
    case 'spark':
    case 'raindrop': {
      const g = ctx.createLinearGradient(0, 0, size, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      const g2 = ctx.createLinearGradient(0, 0, 0, size);
      ctx.fillStyle = g;
      const w = kind === 'spark' ? size * 0.22 : size * 0.12;
      ctx.fillRect(0, h - w / 2, size, w);
      void g2;
      // rotate so streak is along v (Babylon stretched billboards align along V)
      const c2 = makeCanvas(size);
      const ctx2 = ctx2d(c2);
      ctx2.translate(h, h);
      ctx2.rotate(Math.PI / 2);
      ctx2.drawImage(c, -h, -h);
      return c2;
    }
    case 'smoke':
    case 'dust': {
      const img = ctx.createImageData(size, size);
      const seed = kind === 'smoke' ? 11 : 23;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = x / size;
          const v = y / size;
          const dx = u - 0.5;
          const dy = v - 0.5;
          const r = Math.sqrt(dx * dx + dy * dy) * 2;
          const f = fbm(u, v, kind === 'smoke' ? 3 : 6, 5, seed);
          const a = clamp01((1 - r) * 1.4) * clamp01(f * 1.6 - 0.25 + (1 - r) * 0.4);
          const o = (y * size + x) * 4;
          const lum = 200 + 55 * f;
          img.data[o] = lum;
          img.data[o + 1] = lum;
          img.data[o + 2] = lum;
          img.data[o + 3] = a * 255 * (kind === 'smoke' ? 1 : 0.8);
        }
      ctx.putImageData(img, 0, 0);
      break;
    }
    case 'debris': {
      ctx.fillStyle = 'rgba(255,255,255,1)';
      ctx.beginPath();
      ctx.moveTo(h * 0.4, h * 0.3);
      ctx.lineTo(h * 1.6, h * 0.5);
      ctx.lineTo(h * 1.7, h * 1.4);
      ctx.lineTo(h * 0.8, h * 1.7);
      ctx.lineTo(h * 0.3, h * 1.1);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'shard': {
      ctx.fillStyle = 'rgba(230,245,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(h, size * 0.05);
      ctx.lineTo(size * 0.75, size * 0.9);
      ctx.lineTo(size * 0.3, size * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,1)';
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }
    case 'splash': {
      radial([
        [0, 'rgba(255,255,255,0.9)'],
        [0.5, 'rgba(230,240,255,0.5)'],
        [1, 'rgba(230,240,255,0)'],
      ]);
      break;
    }
    case 'bulletHole': {
      radial(
        [
          [0, 'rgba(0,0,0,1)'],
          [0.16, 'rgba(10,10,10,1)'],
          [0.24, 'rgba(40,38,36,0.9)'],
          [0.55, 'rgba(60,58,55,0.35)'],
          [1, 'rgba(60,58,55,0)'],
        ],
        h * 0.95,
      );
      ctx.strokeStyle = 'rgba(20,20,20,0.6)';
      ctx.lineWidth = 1.2;
      const rng = mulberry32(5);
      for (let k = 0; k < 7; k++) {
        const a = rng() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(h + Math.cos(a) * h * 0.2, h + Math.sin(a) * h * 0.2);
        ctx.lineTo(h + Math.cos(a + 0.2) * h * (0.45 + rng() * 0.3), h + Math.sin(a + 0.2) * h * (0.45 + rng() * 0.3));
        ctx.stroke();
      }
      break;
    }
    case 'scorch': {
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = x / size;
          const v = y / size;
          const r = Math.hypot(u - 0.5, v - 0.5) * 2;
          const f = fbm(u, v, 4, 4, 91);
          const a = clamp01((1 - r) * 1.5 * (0.6 + 0.6 * f));
          const o = (y * size + x) * 4;
          img.data[o] = 12;
          img.data[o + 1] = 11;
          img.data[o + 2] = 10;
          img.data[o + 3] = a * 235;
        }
      ctx.putImageData(img, 0, 0);
      break;
    }
    case 'ring': {
      radial([
        [0, 'rgba(255,255,255,0)'],
        [0.78, 'rgba(255,255,255,0)'],
        [0.9, 'rgba(255,255,255,1)'],
        [0.96, 'rgba(255,255,255,0.6)'],
        [1, 'rgba(255,255,255,0)'],
      ]);
      break;
    }
    case 'beam': {
      const g = ctx.createLinearGradient(0, 0, 0, size);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.25)');
      g.addColorStop(1, 'rgba(255,255,255,0.9)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      const g2 = ctx.createLinearGradient(0, 0, size, 0);
      g2.addColorStop(0, 'rgba(0,0,0,1)');
      g2.addColorStop(0.5, 'rgba(0,0,0,0)');
      g2.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, size, size);
      break;
    }
    case 'reticleDot': {
      radial([
        [0, 'rgba(255,60,40,1)'],
        [0.06, 'rgba(255,60,40,1)'],
        [0.12, 'rgba(255,40,30,0.3)'],
        [0.2, 'rgba(255,40,30,0)'],
        [1, 'rgba(0,0,0,0)'],
      ]);
      break;
    }
    case 'reticleHolo': {
      ctx.strokeStyle = 'rgba(255,70,50,1)';
      ctx.lineWidth = size * 0.03;
      ctx.beginPath();
      ctx.arc(h, h, size * 0.32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,70,50,1)';
      ctx.beginPath();
      ctx.arc(h, h, size * 0.035, 0, Math.PI * 2);
      ctx.fill();
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        ctx.fillRect(h + Math.cos(a) * size * 0.32 - size * 0.015, h + Math.sin(a) * size * 0.32 - size * 0.015, size * 0.03, size * 0.03);
      }
      break;
    }
    case 'reticleChevron': {
      // sprites are uploaded without a vertical flip: draw it upside down
      ctx.translate(0, size);
      ctx.scale(1, -1);
      ctx.strokeStyle = 'rgba(255,120,40,1)';
      ctx.lineWidth = size * 0.03;
      ctx.beginPath();
      ctx.moveTo(h - size * 0.12, h + size * 0.1);
      ctx.lineTo(h, h);
      ctx.lineTo(h + size * 0.12, h + size * 0.1);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(20,20,20,0.9)';
      ctx.lineWidth = size * 0.012;
      ctx.beginPath();
      ctx.moveTo(h, h + size * 0.05);
      ctx.lineTo(h, size * 0.95);
      ctx.stroke();
      break;
    }
    case 'reticleScope': {
      drawScopeReticle(ctx, size);
      break;
    }
    case 'lensRing':
      // shadow of a scope seen from off its axis: clear in the middle, black at the rim
      radial([
        [0, 'rgba(0,0,0,0)'],
        [0.8, 'rgba(0,0,0,0)'],
        [0.92, 'rgba(0,0,0,0.42)'],
        [0.985, 'rgba(0,0,0,1)'],
        [1, 'rgba(0,0,0,1)'],
      ]);
      break;
    case 'hexGrid': {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = size * 0.02;
      const r = size / 8;
      for (let row = -1; row < 9; row++)
        for (let col = -1; col < 9; col++) {
          const cx = col * r * 1.5;
          const cy = row * r * Math.sqrt(3) + (col % 2 ? (r * Math.sqrt(3)) / 2 : 0);
          ctx.beginPath();
          for (let k = 0; k <= 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            const px = cx + Math.cos(a) * r * 0.95;
            const py = cy + Math.sin(a) * r * 0.95;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      break;
    }
    case 'stripesAlpha': {
      for (let k = 0; k < 8; k++) {
        ctx.fillStyle = `rgba(255,255,255,${k % 2 ? 0.15 : 0.8})`;
        ctx.fillRect(0, (k * size) / 8, size, size / 8);
      }
      break;
    }
  }
  return c;
}

/** Writes multi-line sign text into a canvas region (used for the sign atlas). */
export function drawSignText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  bg: string,
  fg: string,
): void {
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = fg;
  ctx.lineWidth = Math.max(2, h * 0.04);
  ctx.strokeRect(x + h * 0.06, y + h * 0.06, w - h * 0.12, h - h * 0.12);
  ctx.fillStyle = fg;
  const lines = text.toUpperCase().split('\n').slice(0, 3);
  const fontSize = Math.min((h * 0.62) / lines.length, (w * 1.6) / Math.max(4, Math.max(...lines.map((l) => l.length))));
  ctx.font = `700 ${fontSize.toFixed(0)}px "Segoe UI", "Arial Narrow", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    ctx.fillText(line, x + w / 2, y + h / 2 + (i - (lines.length - 1) / 2) * fontSize * 1.1, w * 0.9);
  });
}
