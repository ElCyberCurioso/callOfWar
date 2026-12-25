/**
 * Procedural texture atlases of the dressing, painted pixel by pixel into typed arrays (row 0 is v = 0, so y grows up):
 * the 4×4 decal atlas (colour + coverage, height and roughness) and the 4-species plant atlas.
 */
import type { Steps } from '../../core/slices';
import { mulberry32, type Rng } from '../../engine/proceduralTextures';

const CELL = 256;

type RGB = readonly [number, number, number];

/** Tileable value noise (4 octaves), shared by all painters. */
function noiseTile(): Float32Array {
  const rng = mulberry32(5151);
  const out = new Float32Array(CELL * CELL);
  let amp = 0.5;
  for (let f = 8; f <= 64; f *= 2, amp *= 0.55) {
    const lat = new Float32Array(f * f);
    for (let i = 0; i < lat.length; i++) lat[i] = rng();
    for (let y = 0; y < CELL; y++)
      for (let x = 0; x < CELL; x++) {
        const u = (x * f) / CELL;
        const v = (y * f) / CELL;
        const x0 = u | 0;
        const y0 = v | 0;
        let a = u - x0;
        let b = v - y0;
        a = a * a * (3 - 2 * a);
        b = b * b * (3 - 2 * b);
        const r0 = y0 * f;
        const r1 = ((y0 + 1) % f) * f;
        const x1 = (x0 + 1) % f;
        const top = (lat[r0 + x0] as number) * (1 - a) + (lat[r0 + x1] as number) * a;
        const bot = (lat[r1 + x0] as number) * (1 - a) + (lat[r1 + x1] as number) * a;
        out[y * CELL + x]! += (top * (1 - b) + bot * b) * amp;
      }
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of out) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  for (let i = 0; i < out.length; i++) out[i] = ((out[i] as number) - lo) / (hi - lo);
  return out;
}

/** Math.hypot is several times slower, and this runs millions of times. */
const length = (x: number, y: number): number => Math.sqrt(x * x + y * y);

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** One cell being painted: premultiplied-free "over" compositing plus a height field. */
class Cell {
  readonly r = new Float32Array(CELL * CELL);
  readonly g = new Float32Array(CELL * CELL);
  readonly b = new Float32Array(CELL * CELL);
  readonly a = new Float32Array(CELL * CELL);
  readonly height = new Float32Array(CELL * CELL);

  clear(): this {
    this.r.fill(0);
    this.g.fill(0);
    this.b.fill(0);
    this.a.fill(0);
    this.height.fill(0);
    return this;
  }

  put(i: number, c: RGB, a: number, h = 0): void {
    if (a <= 0.002) return;
    const k = Math.min(1, a);
    const prev = this.a[i] as number;
    const out = k + prev * (1 - k);
    this.r[i] = (c[0] * k + (this.r[i] as number) * prev * (1 - k)) / out;
    this.g[i] = (c[1] * k + (this.g[i] as number) * prev * (1 - k)) / out;
    this.b[i] = (c[2] * k + (this.b[i] as number) * prev * (1 - k)) / out;
    this.a[i] = out;
    this.height[i]! += h * k;
  }

  /** Every pixel: x, y in 0..1. */
  fill(fn: (x: number, y: number, i: number, px: number, py: number) => void): void {
    for (let py = 0; py < CELL; py++) for (let px = 0; px < CELL; px++) fn((px + 0.5) / CELL, (py + 0.5) / CELL, py * CELL + px, px, py);
  }

  /** Soft disc in pixels. */
  dot(x: number, y: number, r: number, c: RGB, a: number, h = 0): void {
    const x0 = Math.max(0, Math.floor(x - r - 1));
    const x1 = Math.min(CELL - 1, Math.ceil(x + r + 1));
    const y0 = Math.max(0, Math.floor(y - r - 1));
    const y1 = Math.min(CELL - 1, Math.ceil(y + r + 1));
    for (let py = y0; py <= y1; py++)
      for (let px = x0; px <= x1; px++) {
        const k = Math.min(1, Math.max(0, r + 0.5 - length(px - x, py - y)));
        if (k > 0) this.put(py * CELL + px, c, a * k, h * k);
      }
  }

  /** Tapering stroke from (x0,y0) to (x1,y1) in pixels, stamped into a max mask. */
  static stroke(mask: Float32Array, x0: number, y0: number, x1: number, y1: number, w0: number, w1: number): void {
    const n = Math.max(1, Math.ceil(length(x1 - x0, y1 - y0)));
    for (let s = 0; s <= n; s++) {
      const t = s / n;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      const r = (w0 + (w1 - w0) * t) / 2;
      for (let py = Math.max(0, Math.floor(y - r - 1)); py <= Math.min(CELL - 1, Math.ceil(y + r + 1)); py++)
        for (let px = Math.max(0, Math.floor(x - r - 1)); px <= Math.min(CELL - 1, Math.ceil(x + r + 1)); px++) {
          const k = Math.min(1, Math.max(0, r + 0.5 - length(px - x, py - y)));
          const i = py * CELL + px;
          if (k > (mask[i] as number)) mask[i] = k;
        }
    }
  }
}

function crackWalk(rng: Rng, mask: Float32Array, x: number, y: number, dir: number, len: number, width: number, depth: number): void {
  const heading = dir;
  for (let done = 0; done < len; ) {
    const step = 6 + rng() * 10;
    dir += (rng() - 0.5) * 1.1 + (heading - dir) * 0.35;
    const nx = x + Math.cos(dir) * step;
    const ny = y + Math.sin(dir) * step;
    if (nx < 14 || ny < 14 || nx > CELL - 14 || ny > CELL - 14) return;
    const t = done / len;
    Cell.stroke(mask, x, y, nx, ny, width * (1 - t) + 0.5, width * (1 - t - step / len) + 0.4);
    if (depth > 0 && rng() < 0.22) crackWalk(rng, mask, nx, ny, dir + (rng() < 0.5 ? -1 : 1) * (0.6 + rng() * 0.6), (len - done) * 0.55, width * (1 - t) * 0.65, depth - 1);
    x = nx;
    y = ny;
    done += step;
  }
}

function paintCrack(c: Cell, rng: Rng, noise: Float32Array, net: boolean): void {
  const mask = new Float32Array(CELL * CELL);
  if (net) {
    // crazed patch: the edges of a few warped Voronoi cells, broken up towards the outside
    const seeds = Array.from({ length: 16 }, () => [30 + rng() * 196, 30 + rng() * 196] as const);
    c.fill((x, y, i, px, py) => {
      const wx = px + ((noise[((py + 50) & 255) * CELL + px] as number) - 0.5) * 34;
      const wy = py + ((noise[py * CELL + ((px + 90) & 255)] as number) - 0.5) * 34;
      let d1 = Infinity;
      let d2 = Infinity;
      for (const [sx, sy] of seeds) {
        const d = length(wx - sx, wy - sy);
        if (d < d1) [d1, d2] = [d, d1];
        else if (d < d2) d2 = d;
      }
      const out = length(x - 0.5, y - 0.5) / 0.44 + ((noise[((py * 2) & 255) * CELL + ((px * 2) & 255)] as number) - 0.5) * 1.3;
      const keep = 1 - smooth(0.55, 1, out);
      mask[i] = Math.min(1, Math.max(0, 2.6 * keep + 0.4 - (d2 - d1))) * keep;
    });
  } else {
    for (const s of [0, Math.PI]) crackWalk(rng, mask, 128, 128, 0.5 + s, 150, 3.8, 2);
  }
  c.fill((_x, _y, i, px, py) => {
    const m = mask[i] as number;
    // pale broken lip on one side of the gap
    const lip = (mask[Math.max(0, py - 2) * CELL + px] as number) * (1 - m);
    c.put(i, [168, 160, 148], lip * 0.35, lip * 0.3);
    c.put(i, [32, 28, 24], m * (0.75 + 0.25 * (noise[i] as number)), -m);
  });
}

/** Broken-off render: raw substrate inside a ragged, shadowed edge. */
function paintChip(c: Cell, rng: Rng, noise: Float32Array, blobs: ReadonlyArray<readonly [number, number, number]>): void {
  const ox = (rng() * CELL) | 0;
  const inside = new Float32Array(CELL * CELL);
  c.fill((x, y, i, px, py) => {
    const n = noise[((py + 37) & 255) * CELL + ((px + ox) & 255)] as number;
    let d = Infinity;
    for (const [bx, by, br] of blobs) d = Math.min(d, length(x - bx, y - by) / br);
    d += (n - 0.5) * 1.1;
    inside[i] = 1 - smooth(0.92, 1, d);
  });
  c.fill((_x, _y, i, px, py) => {
    const m = inside[i] as number;
    const grain = noise[((py * 3) & 255) * CELL + ((px * 3) & 255)] as number;
    if (m > 0) {
      // stones showing through the mortar
      const k = 0.7 + 0.62 * grain;
      const stone = smooth(0.62, 0.7, noise[((py * 2 + 90) & 255) * CELL + ((px * 2 + 11) & 255)] as number);
      c.put(i, [(132 + stone * 30) * k, (122 + stone * 24) * k, (108 + stone * 18) * k], m, -0.8 + grain * 0.35 + stone * 0.2);
    }
    // shadow under the upper edge, lit lower edge
    const above = inside[Math.min(CELL - 1, py + 4) * CELL + px] as number;
    const below = inside[Math.max(0, py - 3) * CELL + px] as number;
    c.put(i, [30, 26, 22], Math.max(0, m - above) * 0.7);
    c.put(i, [190, 182, 168], Math.max(0, m - below) * 0.45);
  });
}

/** Streaks hanging from the top edge. */
function paintStreaks(c: Cell, rng: Rng, noise: Float32Array, source: RGB, tail: RGB, n: number, strength: number): void {
  const streaks = Array.from({ length: n }, () => ({ x: 0.5 + (rng() - 0.5) * 0.7, w: 0.008 + rng() * rng() * 0.05, len: 0.3 + rng() * 0.62, a: 0.35 + rng() * 0.65 }));
  c.fill((x, y, i, px, py) => {
    const down = 0.95 - y;
    if (down < 0) return;
    const wob = ((noise[((py * 2) & 255) * CELL + (px >> 3)] as number) - 0.5) * 0.04;
    let a = 0;
    for (const s of streaks) {
      const t = down / s.len;
      if (t > 1) continue;
      const w = s.w * (1 - t * 0.55);
      const k = Math.exp(-(((x + wob - s.x) / w) ** 2)) * (1 - t * t) * s.a;
      a = a + k - a * k;
    }
    const grain = noise[(py & 255) * CELL + ((px * 4) & 255)] as number;
    const t = smooth(0, 0.35, down);
    // blotch where the water comes out
    const blot = smooth(0.34, 0, length((x - 0.5) * 0.8, down * 2.4)) * smooth(0.35, 0.65, noise[py * CELL + px] as number);
    const col: RGB = [source[0] + (tail[0] - source[0]) * t, source[1] + (tail[1] - source[1]) * t, source[2] + (tail[2] - source[2]) * t];
    c.put(i, col, Math.max(a * (0.55 + 0.75 * grain), blot) * strength * smooth(0, 0.025, down));
  });
}

function paintDamp(c: Cell, noise: Float32Array): void {
  c.fill((x, y, i, px, py) => {
    const n = noise[py * CELL + px] as number;
    const line = 0.56 + ((noise[((px * 2) & 255) * CELL + 60] as number) - 0.5) * 0.3 - (x - 0.5) ** 2 * 1.3 + (n - 0.5) * 0.14;
    const body = smooth(line + 0.008, line - 0.012, y);
    const side = smooth(0.02, 0.22, Math.min(x, 1 - x));
    c.put(i, [44, 40, 32], body * (0.34 + 0.3 * smooth(0.45, 0, y) + 0.16 * n) * side, 0);
    // tide line: dried salts
    const tide = Math.exp(-(((y - line) / 0.012) ** 2));
    c.put(i, [176, 168, 146], tide * side * (0.25 + 0.4 * n));
  });
}

function paintOil(c: Cell, rng: Rng, noise: Float32Array): void {
  const blobs = Array.from({ length: 5 }, (_, k) => [0.5 + (rng() - 0.5) * 0.4, 0.5 + (rng() - 0.5) * 0.4, k ? 0.05 + rng() * 0.12 : 0.24] as const);
  c.fill((x, y, i, px, py) => {
    const n = noise[py * CELL + px] as number;
    let d = Infinity;
    for (const [bx, by, br] of blobs) d = Math.min(d, length(x - bx, y - by) / br);
    d += (n - 0.5) * 0.7;
    c.put(i, [20, 17, 13], (1 - smooth(0.7, 1.05, d)) * (0.6 + 0.35 * n));
    c.put(i, [48, 40, 28], (1 - smooth(0.9, 1.5, d)) * 0.28 * smooth(0.3, 0.7, n));
  });
  for (let k = 0; k < 70; k++) {
    const a = rng() * Math.PI * 2;
    const r = 55 + rng() * 60;
    c.dot(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 0.6 + rng() * rng() * 4, [20, 17, 13], 0.75);
  }
}

function paintTyre(c: Cell, noise: Float32Array): void {
  c.fill((x, y, i, px, py) => {
    const bend = (x - 0.5) ** 2 * 0.16;
    const n = noise[((py * 2) & 255) * CELL + (px & 255)] as number;
    const fade = smooth(0.02, 0.32, x) * smooth(0.98, 0.6, x);
    for (const mid of [0.27, 0.67]) {
      const d = Math.abs(y - mid - bend) / 0.085;
      if (d > 1) continue;
      const tread = 0.55 + 0.45 * smooth(-0.3, 0.3, Math.sin(x * 150 + Math.abs(y - mid - bend) * 260));
      const groove = 1 - 0.7 * Math.exp(-(((d - 0.45) / 0.09) ** 2));
      c.put(i, [22, 20, 18], fade * smooth(1, 0.75, d) * tread * groove * (0.4 + 0.8 * n));
    }
  });
}

function paintSoot(c: Cell, noise: Float32Array): void {
  c.fill((x, y, i, px, py) => {
    const n = noise[py * CELL + px] as number;
    const m = noise[((py * 3 + 17) & 255) * CELL + ((px * 3 + 5) & 255)] as number;
    const d = length(x - 0.5, (y - 0.42) * (y > 0.42 ? 0.75 : 1.3)) / 0.45 + (n - 0.5) * 0.9;
    c.put(i, [16, 14, 13], (1 - smooth(0.1, 1, d)) * (0.55 + 0.5 * m));
  });
}

function paintGrit(c: Cell, rng: Rng): void {
  const cols: RGB[] = [
    [62, 55, 46],
    [104, 94, 80],
    [146, 138, 122],
    [44, 40, 36],
    [120, 96, 70],
  ];
  for (let k = 0; k < 1100; k++) {
    const a = rng() * Math.PI * 2;
    const r = rng() ** 0.8 * 112;
    const big = rng() < 0.05;
    const size = big ? 1.8 + rng() * 2 : 0.5 + rng() * rng() * 1.5;
    const x = 128 + Math.cos(a) * r;
    const y = 128 + Math.sin(a) * r * 0.8;
    if (size > 1.7) c.dot(x + 1, y - 2, size, [20, 17, 14], 0.4);
    const col = cols[(rng() * cols.length) | 0] as RGB;
    const alpha = 0.55 + rng() * 0.4;
    // chips are not round: two or three overlapping bits each
    for (let n = size > 1.2 ? 3 : 1; n > 0; n--) c.dot(x + (rng() - 0.5) * size * 1.8, y + (rng() - 0.5) * size * 1.2, size * (0.5 + rng() * 0.4), col, alpha, size * 0.15);
  }
}

function paintPeel(c: Cell, noise: Float32Array): void {
  const m = new Float32Array(CELL * CELL);
  c.fill((x, y, i, px, py) => {
    const n = noise[((py * 2 + 40) & 255) * CELL + ((px * 2 + 70) & 255)] as number;
    const big = noise[((py + 120) & 255) * CELL + ((px + 30) & 255)] as number;
    const d = length(x - 0.5, y - 0.5) / 0.46;
    m[i] = smooth(0.52, 0.56, n * 0.55 + big * 0.75 - d * 0.5);
  });
  c.fill((_x, _y, i, px, py) => {
    const k = m[i] as number;
    const grain = noise[((py * 4) & 255) * CELL + ((px * 4) & 255)] as number;
    c.put(i, [138 + grain * 40, 130 + grain * 36, 114 + grain * 30], k * 0.92, -0.25 * k);
    const above = m[Math.min(CELL - 1, py + 3) * CELL + px] as number;
    const below = m[Math.max(0, py - 2) * CELL + px] as number;
    c.put(i, [34, 30, 26], Math.max(0, k - above) * 0.75);
    c.put(i, [215, 210, 198], Math.max(0, k - below) * 0.55, 0.3);
  });
}

/** Worn stencil paint over a shape mask. */
function paintStencil(c: Cell, noise: Float32Array, mask: (x: number, y: number) => boolean, col: RGB): void {
  c.fill((x, y, i, px, py) => {
    // sprayed edges: jittered lookup
    const jx = ((noise[((py * 5) & 255) * CELL + ((px * 5) & 255)] as number) - 0.5) * 0.012;
    if (!mask(x + jx, y + jx)) return;
    const wear = noise[((py * 2) & 255) * CELL + ((px * 2 + 99) & 255)] as number;
    const big = noise[py * CELL + px] as number;
    c.put(i, col, smooth(0.28, 0.55, wear * 0.6 + big * 0.55) * 0.95);
  });
}

const arrowMask = (x: number, y: number): boolean => (x > 0.14 && x < 0.56 && Math.abs(y - 0.5) < 0.095) || (x >= 0.52 && x < 0.86 && Math.abs(y - 0.5) < (0.86 - x) * 0.78);

/** Two seven-segment stencil digits. */
function digitsMask(a: number, b: number): (x: number, y: number) => boolean {
  // bits: top, upper right, lower right, bottom, lower left, upper left, middle
  const SEG = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
  const one = (d: number, x: number, y: number): boolean => {
    if (x < 0 || x > 1 || y < 0 || y > 1) return false;
    const on = SEG[d % 10] as number;
    const t = 0.2;
    const gap = 0.045;
    const hbar = (cy: number): boolean => x > t * 0.6 + gap && x < 1 - t * 0.6 - gap && Math.abs(y - cy) < t * 0.34;
    const vbar = (cx: number, lo: number, hi: number): boolean => y > lo + gap * 0.6 && y < hi - gap * 0.6 && Math.abs(x - cx) < t * 0.55;
    return (
      ((on & 1) !== 0 && hbar(0.93)) ||
      ((on & 2) !== 0 && vbar(0.88, 0.5, 0.98)) ||
      ((on & 4) !== 0 && vbar(0.88, 0.02, 0.5)) ||
      ((on & 8) !== 0 && hbar(0.07)) ||
      ((on & 16) !== 0 && vbar(0.12, 0.02, 0.5)) ||
      ((on & 32) !== 0 && vbar(0.12, 0.5, 0.98)) ||
      ((on & 64) !== 0 && hbar(0.5))
    );
  };
  return (x, y) => one(a, (x - 0.12) / 0.33, (y - 0.2) / 0.6) || one(b, (x - 0.55) / 0.33, (y - 0.2) / 0.6);
}

function paintScratch(c: Cell, rng: Rng): void {
  const mask = new Float32Array(CELL * CELL);
  for (let k = 0; k < 75; k++) {
    const x = 40 + rng() * 150;
    const y = 70 + rng() * 115;
    const a = -0.2 + (rng() - 0.5) * 0.45;
    const len = 12 + rng() * rng() * 90;
    const x1 = Math.min(CELL - 14, x + Math.cos(a) * len);
    const y1 = Math.min(CELL - 14, Math.max(14, y + Math.sin(a) * len));
    Cell.stroke(mask, x, y, x1, y1, 0.3, 0.8 + rng() * 1.4);
    const col: RGB = rng() < 0.6 ? [188, 186, 178] : [34, 30, 27];
    const alpha = 0.35 + rng() * 0.55;
    for (let py = Math.floor(Math.min(y, y1)) - 2; py <= Math.max(y, y1) + 2; py++)
      for (let px = Math.floor(x) - 2; px <= x1 + 2; px++) {
        const i = py * CELL + px;
        if ((mask[i] as number) > 0) c.put(i, col, (mask[i] as number) * alpha);
        mask[i] = 0;
      }
  }
}

/** Rime creeping up from the bottom edge. */
function paintFrost(c: Cell, rng: Rng, noise: Float32Array): void {
  c.fill((x, y, i, px, py) => {
    const n = noise[py * CELL + px] as number;
    const fine = noise[((py * 5 + 31) & 255) * CELL + ((px * 5 + 77) & 255)] as number;
    const reach = 0.42 - (x - 0.5) ** 2 * 1.2 + (n - 0.5) * 0.9;
    const body = smooth(reach + 0.25, reach - 0.25, y) * smooth(0.02, 0.2, Math.min(x, 1 - x));
    c.put(i, [222, 232, 240], body * smooth(0.25, 0.75, fine * 0.7 + body * 0.45) * 0.9, body * fine * 0.2);
  });
  // needles
  for (let k = 0; k < 220; k++) {
    let x = 30 + rng() * 196;
    let y = 12 + rng() * rng() * 140;
    const d = Math.PI / 2 + (rng() - 0.5) * 2.6;
    for (let s = 0; s < 4 + rng() * 9; s++) c.dot((x += Math.cos(d) * 1.4), (y += Math.sin(d) * 1.4), 0.7, [236, 243, 250], 0.45);
  }
}

export interface DecalAtlas {
  size: number;
  /** sRGB colour + coverage, size². */
  color: Uint8Array;
  /** Tangent normals and occlusion/roughness/metal, (size/2)². */
  normal: Uint8Array;
  orm: Uint8Array;
}

/** Roughness per cell (same order as CELL in placement.ts). */
const ROUGHNESS = [0.9, 0.9, 0.95, 0.95, 0.75, 0.55, 0.45, 0.22, 0.6, 0.95, 0.9, 0.7, 0.6, 0.6, 0.5, 0.4];

let cached: DecalAtlas | null = null;
let painting: Generator<void, DecalAtlas> | null = null;

/** Paints one cell; true once the atlas is complete. */
function paintStep(): boolean {
  if (cached) return true;
  painting ??= paintAtlas();
  const r = painting.next();
  if (r.done) cached = r.value;
  return !!r.done;
}

/**
 * Paints the atlas cell by cell while the browser is idle (≈0.3 s of work in all), so that the first map does not pay
 * for it in one go. {@link decalAtlas} finishes whatever is left.
 */
export function prewarmDecalAtlas(): void {
  if (typeof requestIdleCallback !== 'function') return;
  const step = (): void => {
    if (!paintStep()) requestIdleCallback(step);
  };
  requestIdleCallback(step);
}

/** Finishes the atlas, a cell per step. */
export function* decalAtlasSteps(): Steps<void> {
  while (!paintStep()) yield;
}

export function decalAtlas(): DecalAtlas {
  while (!paintStep());
  return cached as DecalAtlas;
}

function* paintAtlas(): Generator<void, DecalAtlas> {
  const size = CELL * 4;
  const half = size / 2;
  const color = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(half * half * 4);
  const orm = new Uint8Array(half * half * 4);
  const noise = noiseTile();
  const painters: Array<(c: Cell, rng: Rng) => void> = [
    (c, r) => paintCrack(c, r, noise, true),
    (c, r) => paintCrack(c, r, noise, false),
    (c, r) =>
      paintChip(c, r, noise, [
        [0.46, 0.52, 0.28],
        [0.66, 0.42, 0.16],
        [0.36, 0.34, 0.12],
      ]),
    (c, r) =>
      paintChip(c, r, noise, [
        [0.3, 0.6, 0.14],
        [0.62, 0.5, 0.11],
        [0.52, 0.28, 0.08],
        [0.76, 0.72, 0.07],
      ]),
    (c, r) => paintStreaks(c, r, noise, [96, 46, 20], [150, 88, 42], 13, 0.95),
    (c, r) => paintStreaks(c, r, noise, [40, 38, 33], [66, 62, 52], 16, 0.85),
    (c) => paintDamp(c, noise),
    (c, r) => paintOil(c, r, noise),
    (c) => paintTyre(c, noise),
    (c) => paintSoot(c, noise),
    (c, r) => paintGrit(c, r),
    (c) => paintPeel(c, noise),
    (c) => paintStencil(c, noise, arrowMask, [196, 162, 48]),
    (c) => paintStencil(c, noise, digitsMask(4, 7), [198, 196, 184]),
    (c, r) => paintScratch(c, r),
    (c, r) => paintFrost(c, r, noise),
  ];
  const shared = new Cell();
  for (const [n, paint] of painters.entries()) {
    yield;
    const c = shared.clear();
    paint(c, mulberry32(700 + n * 31));
    const ox = (n % 4) * CELL;
    const oy = Math.floor(n / 4) * CELL;
    // colour under the transparent pixels = mean colour, so mipmaps don't darken the edges
    let mr = 0,
      mg = 0,
      mb = 0,
      ma = 1e-6;
    for (let i = 0; i < CELL * CELL; i++) {
      const a = c.a[i] as number;
      mr += (c.r[i] as number) * a;
      mg += (c.g[i] as number) * a;
      mb += (c.b[i] as number) * a;
      ma += a;
    }
    for (let y = 0; y < CELL; y++) {
      const fy = Math.min(1, Math.min(y, CELL - 1 - y) / 10);
      for (let x = 0; x < CELL; x++) {
        const i = y * CELL + x;
        const o = ((oy + y) * size + ox + x) * 4;
        const a = (c.a[i] as number) * fy * Math.min(1, Math.min(x, CELL - 1 - x) / 10);
        const empty = (c.a[i] as number) < 0.01;
        color[o] = empty ? mr / ma : (c.r[i] as number);
        color[o + 1] = empty ? mg / ma : (c.g[i] as number);
        color[o + 2] = empty ? mb / ma : (c.b[i] as number);
        color[o + 3] = a * 255;
      }
    }
    for (let y = 0; y < CELL / 2; y++)
      for (let x = 0; x < CELL / 2; x++) {
        const at = (dx: number, dy: number): number => c.height[Math.min(CELL - 1, Math.max(0, y * 2 + dy)) * CELL + Math.min(CELL - 1, Math.max(0, x * 2 + dx))] as number;
        // XY = +slope: the cotangent frame of this left-handed scene is negated in both axes
        const nx = (at(2, 0) - at(-2, 0)) * 0.9;
        const ny = (at(0, 2) - at(0, -2)) * 0.9;
        const l = Math.sqrt(nx * nx + ny * ny + 1);
        const o = ((oy / 2 + y) * half + ox / 2 + x) * 4;
        normal[o] = (nx / l) * 127 + 128;
        normal[o + 1] = (ny / l) * 127 + 128;
        normal[o + 2] = (1 / l) * 127 + 128;
        normal[o + 3] = 255;
        orm[o] = 255;
        orm[o + 1] = (ROUGHNESS[n] as number) * 255;
        orm[o + 3] = 255;
      }
  }
  return { size, color, normal, orm };
}

let cachedPlants: { width: number; height: number; color: Uint8Array } | null = null;

/** Plant atlas: 4 species side by side (dry grass, broad weed, twiggy shrub, seed stalks), roots at v = 0. */
export function plantAtlas(): { width: number; height: number; color: Uint8Array } {
  if (cachedPlants) return cachedPlants;
  const width = CELL * 4;
  const color = new Uint8Array(width * CELL * 4);
  for (let s = 0; s < 4; s++) {
    const c = new Cell();
    const rng = mulberry32(4100 + s);
    /** Curved, tapering blade; returns its points. */
    const blade = (x: number, y: number, dir: number, len: number, curve: number, w: number, col: RGB): Array<[number, number]> => {
      const pts: Array<[number, number]> = [[x, y]];
      const steps = 14;
      for (let k = 0; k < steps; k++) {
        dir += curve / steps;
        const nx = Math.min(CELL - 6, Math.max(6, x + (Math.sin(dir) * len) / steps));
        const ny = Math.min(CELL - 6, Math.max(2, y + (Math.cos(dir) * len) / steps));
        const t = k / steps;
        const shade = 0.55 + 0.55 * t;
        const n = Math.ceil(len / steps);
        for (let j = 0; j < n; j++) c.dot(x + ((nx - x) * j) / n, y + ((ny - y) * j) / n, (w * (1 - t * 0.8)) / 2, [Math.min(255, col[0] * shade), Math.min(255, col[1] * shade), Math.min(255, col[2] * shade)], 1);
        x = nx;
        y = ny;
        pts.push([x, y]);
      }
      return pts;
    };
    const vary = (col: RGB): RGB => {
      const k = 0.74 + rng() * 0.36;
      return [col[0] * k, col[1] * k, col[2] * k];
    };
    const side = (): number => rng() * 2 - 1;
    if (s === 0) {
      for (let i = 0; i < 54; i++) {
        const d = side();
        blade(128 + d * 34 + side() * 10, 3, d * 0.55 + side() * 0.2, 90 + rng() * 150, d * 1.1, 4.5 + rng() * 2.5, vary([214, 196, 140]));
      }
    } else if (s === 1) {
      for (let i = 0; i < 12; i++) {
        const d = side();
        const stem = blade(128 + d * 40, 3, d * 0.6, 70 + rng() * 120, d * 0.5, 4, vary([128, 140, 78]));
        for (let k = 3; k < stem.length; k += 2) {
          const [x, y] = stem[k] as [number, number];
          for (const e of [-1, 1]) blade(x, y, e * (0.8 + rng() * 0.7), 14 + rng() * 22, e * 0.8, 9 + rng() * 5, vary([140, 160, 82]));
        }
      }
    } else if (s === 2) {
      const twig = (x: number, y: number, dir: number, len: number, w: number, depth: number): void => {
        const pts = blade(x, y, dir, len, side() * 0.9, w, vary([158, 132, 92]));
        for (let k = 5; k < pts.length; k += 4) {
          const [px, py] = pts[k] as [number, number];
          if (depth > 0) twig(px, py, dir + side() * 1.2, len * 0.55, w * 0.7, depth - 1);
          // small dry leaves
          else for (let n = 0; n < 3; n++) c.dot(px + side() * 6, py + side() * 6, 2 + rng() * 2.5, vary([164, 160, 104]), 1);
        }
      };
      for (let i = 0; i < 9; i++) {
        const d = (i / 8) * 2 - 1;
        twig(128 + d * 14, 3, d * 0.8 + side() * 0.15, 75 + rng() * 55, 6, 2);
      }
    } else {
      for (let i = 0; i < 17; i++) {
        const d = side();
        const pts = blade(128 + d * 30, 3, d * 0.35, 120 + rng() * 125, d * 0.6 + side() * 0.3, 3.6, vary([206, 182, 126]));
        const [x, y] = pts[pts.length - 1] as [number, number];
        for (let k = 0; k < 14; k++) c.dot(x + side() * 6, y - rng() * 22, 1.8 + rng() * 1.6, vary([190, 160, 104]), 1);
      }
      for (let i = 0; i < 18; i++) {
        const d = side();
        blade(128 + d * 34, 3, d * 0.8, 40 + rng() * 60, d, 4.5, vary([190, 172, 118]));
      }
    }
    for (let y = 0; y < CELL; y++)
      for (let x = 0; x < CELL; x++) {
        const i = y * CELL + x;
        const o = (y * width + s * CELL + x) * 4;
        const empty = (c.a[i] as number) < 0.01;
        color[o] = empty ? 160 : (c.r[i] as number);
        color[o + 1] = empty ? 145 : (c.g[i] as number);
        color[o + 2] = empty ? 100 : (c.b[i] as number);
        color[o + 3] = (c.a[i] as number) * 255;
      }
  }
  cachedPlants = { width, height: CELL, color };
  return cachedPlants;
}
