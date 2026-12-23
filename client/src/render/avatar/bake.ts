/**
 * Baked shading of a finished soldier, written into the vertex colours: ambient occlusion from a coarse
 * voxel copy of the body (under pouches, behind straps, armpits, groin), dust and mud towards the boots,
 * knees and elbows, sun-faded shoulders and a little blotchiness. No extra draw calls or textures.
 */
import type { RGB, SkinGeo } from './skinGeo';

const CELL = 0.0125;
const X0 = -0.45;
const Y0 = -0.04;
const Z0 = -0.36;
const NX = 72;
const NY = 156;
const NZ = 60;

class Voxels {
  readonly cells = new Uint8Array(NX * NY * NZ);

  /** Marks the cells crossed by every triangle whose first vertex passes `use`. */
  fill(g: SkinGeo, use: (bone: number) => boolean): void {
    const { pos, idx, bones } = g;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t]! * 3;
      if (!use(bones[idx[t]!]!)) continue;
      const b = idx[t + 1]! * 3;
      const c = idx[t + 2]! * 3;
      const e1 = Math.hypot(pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!);
      const e2 = Math.hypot(pos[c]! - pos[a]!, pos[c + 1]! - pos[a + 1]!, pos[c + 2]! - pos[a + 2]!);
      const n = Math.max(1, Math.ceil(Math.max(e1, e2) / (CELL * 0.9)));
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n - i; j++) {
          const u = i / n;
          const v = j / n;
          const w = 1 - u - v;
          this.set(pos[a]! * w + pos[b]! * u + pos[c]! * v, pos[a + 1]! * w + pos[b + 1]! * u + pos[c + 1]! * v, pos[a + 2]! * w + pos[b + 2]! * u + pos[c + 2]! * v);
        }
    }
  }

  private index(x: number, y: number, z: number): number {
    const i = Math.floor((x - X0) / CELL);
    const j = Math.floor((y - Y0) / CELL);
    const k = Math.floor((z - Z0) / CELL);
    return i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ ? -1 : (j * NZ + k) * NX + i;
  }

  private set(x: number, y: number, z: number): void {
    const i = this.index(x, y, z);
    if (i >= 0) this.cells[i] = 1;
  }

  solid(x: number, y: number, z: number): boolean {
    const i = this.index(x, y, z);
    return i >= 0 && this.cells[i] === 1;
  }
}

/** Fixed hemisphere directions (z = along the normal), roughly cosine distributed. */
const DIRS: readonly RGB[] = (() => {
  const out: RGB[] = [];
  const n = 13;
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n) * 0.93;
    const a = i * 2.399963;
    out.push([Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)]);
  }
  return out;
})();
const STEPS: readonly (readonly [number, number])[] = [[0.02, 1], [0.034, 0.9], [0.052, 0.7], [0.078, 0.45], [0.115, 0.22]];

export interface BakeSpec {
  geo: SkinGeo;
  /** Multiply by the occlusion / stains. */
  occlude: boolean;
  /** Linear paint of the material: enables dust (null = absolute vertex colours or skin). */
  paint: RGB | null;
  /** Vertex colours already hold absolute paint (gear). */
  absolute?: boolean;
}

/** Dry earth (linear). */
const DUST: RGB = [0.19, 0.145, 0.1];

const hash = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
/** Smooth 3D noise in [0,1] (cheap value noise). */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const f = (t: number): number => t * t * (3 - 2 * t);
  const u = f(x - xi);
  const v = f(y - yi);
  const w = f(z - zi);
  let r = 0;
  for (let i = 0; i < 8; i++) {
    const a = i & 1;
    const b = (i >> 1) & 1;
    const c = i >> 2;
    r += hash(xi + a, yi + b, zi + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
  }
  return r;
}

const step = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * `group(bone)`: parts that move against each other a lot (arms / the rest) only shade themselves.
 * `gamma`: vertex colours are gamma encoded (StandardMaterial).
 */
export function bakeShading(specs: readonly BakeSpec[], group: (bone: number) => number, groups: number, gamma: boolean): void {
  const vox = Array.from({ length: groups }, () => new Voxels());
  for (const s of specs) if (s.occlude) vox.forEach((v, i) => v.fill(s.geo, (b) => group(b) === i));
  const enc = gamma ? (k: number): number => Math.pow(k, 1 / 2.2) : (k: number): number => k;
  for (const s of specs) {
    if (!s.occlude) continue;
    const { pos, nrm, col, bones } = s.geo;
    for (let i = 0; i < bones.length; i++) {
      const x = pos[i * 3]!;
      const y = pos[i * 3 + 1]!;
      const z = pos[i * 3 + 2]!;
      const nx = nrm[i * 3]!;
      const ny = nrm[i * 3 + 1]!;
      const nz = nrm[i * 3 + 2]!;
      const V = vox[group(bones[i]!)]!;
      // tangent frame
      const s1 = Math.abs(ny) < 0.9 ? 1 : 0;
      let tx = s1 ? -nz : 0;
      let ty = s1 ? 0 : nz;
      let tz = s1 ? nx : -ny;
      const l = Math.hypot(tx, ty, tz) || 1;
      tx /= l;
      ty /= l;
      tz /= l;
      const bx = ny * tz - nz * ty;
      const by = nz * tx - nx * tz;
      const bz = nx * ty - ny * tx;
      let occ = 0;
      for (const d of DIRS) {
        const dx = tx * d[0] + bx * d[1] + nx * d[2];
        const dy = ty * d[0] + by * d[1] + ny * d[2];
        const dz = tz * d[0] + bz * d[1] + nz * d[2];
        for (const [t, w] of STEPS)
          if (V.solid(x + nx * 0.013 + dx * t, y + ny * 0.013 + dy * t, z + nz * 0.013 + dz * t)) {
            occ += w;
            break;
          }
      }
      const ao = 1 - 0.6 * Math.pow(occ / DIRS.length, 0.95);
      const n = noise3(x * 14, y * 14, z * 14) * 0.6 + noise3(x * 37 + 5, y * 37, z * 37) * 0.4;
      const p = s.absolute ? ([col[i * 4]!, col[i * 4 + 1]!, col[i * 4 + 2]!] as const) : s.paint;
      let r = ao;
      let g = ao;
      let b = ao;
      if (p) {
        const lin = s.absolute && gamma ? ([Math.pow(p[0], 2.2), Math.pow(p[1], 2.2), Math.pow(p[2], 2.2)] as const) : p;
        // dust: boots and shins, knees (front) and forearms (outside / back)
        const low = step(0.42, 0.04, y) * 0.62 + step(0.72, 0.4, y) * 0.16;
        const knee = Math.exp(-(((y - 0.49) / 0.075) ** 2)) * step(-0.02, 0.06, z) * (Math.abs(x) < 0.25 ? 0.4 : 0);
        const seat = Math.exp(-(((y - 0.86) / 0.07) ** 2)) * step(0.02, -0.08, z) * 0.18;
        const elbow = Math.abs(x) > 0.16 && y > 0.85 ? Math.exp(-(((y - 1.12) / 0.1) ** 2)) * step(0.02, -0.03, z) * 0.35 : 0;
        const k = Math.min(0.72, (low + knee + seat + elbow) * (0.45 + 1.1 * n) * (0.75 + 0.25 * ao));
        // blotches and sun-faded upper faces
        const tone = (0.9 + 0.2 * n) * (1 + 0.14 * step(0.35, 0.95, ny) * step(1.2, 1.4, y));
        r *= tone * (1 - k) + (k * DUST[0]) / Math.max(0.01, lin[0]);
        g *= tone * (1 - k) + (k * DUST[1]) / Math.max(0.01, lin[1]);
        b *= tone * (1 - k) + (k * DUST[2]) / Math.max(0.01, lin[2]);
      }
      col[i * 4] = col[i * 4]! * enc(r);
      col[i * 4 + 1] = col[i * 4 + 1]! * enc(g);
      col[i * 4 + 2] = col[i * 4 + 2]! * enc(b);
    }
  }
}
