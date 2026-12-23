/**
 * Detail textures shared by every weapon (512 px, deterministic, generated once per scene, ~100 ms):
 *
 *   normal — RG: metal micro relief (phosphate grain, machining, scratches) · BA: polymer pebble stipple
 *   mask   — R: wear threshold · G: smudges and fingerprints · B: directional scratches · A: soft clouds (oil, dust)
 *
 * Both are raw RGBA (no canvas: it would premultiply the alpha channel, which carries data here). `u` runs along the
 * barrel (see UvMode 'gun' in geo.ts), so brushing and most scratches do too.
 */
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { mulberry32, type Rng } from '../../engine/proceduralTextures';
import type { AssetManager } from '../../engine/assets';

const N = 512;

export interface WeaponTextures {
  normal: RawTexture;
  mask: RawTexture;
}

/** Tileable cloud noise 0..1; `fx`/`fy` = lattice cells of the first octave (fx < fy: stretched along u). */
function clouds(rng: Rng, fx: number, fy: number, octaves: number, gain = 0.55): Float32Array {
  const out = new Float32Array(N * N);
  const col = new Int32Array(N);
  const col1 = new Int32Array(N);
  const wx = new Float32Array(N);
  let amp = 1;
  for (let o = 0; o < octaves; o++, fx *= 2, fy *= 2, amp *= gain) {
    const lat = new Float32Array(fx * fy);
    for (let i = 0; i < lat.length; i++) lat[i] = rng() * amp;
    for (let x = 0; x < N; x++) {
      const u = (x / N) * fx;
      const a = u - Math.floor(u);
      col[x] = Math.floor(u);
      col1[x] = (Math.floor(u) + 1) % fx;
      wx[x] = a * a * (3 - 2 * a);
    }
    for (let y = 0; y < N; y++) {
      const v = (y / N) * fy;
      const y0 = Math.floor(v);
      const b = v - y0;
      const wy = b * b * (3 - 2 * b);
      const r0 = y0 * fx;
      const r1 = ((y0 + 1) % fy) * fx;
      const row = y * N;
      for (let x = 0; x < N; x++) {
        const c = col[x]!;
        const d = col1[x]!;
        const w = wx[x]!;
        const top = lat[r0 + c]! * (1 - w) + lat[r0 + d]! * w;
        const bot = lat[r1 + c]! * (1 - w) + lat[r1 + d]! * w;
        out[row + x]! += top * (1 - wy) + bot * wy;
      }
    }
  }
  return stretch(out);
}

/** Maps the values to 0..1 with the 1st/99th percentiles at the ends. */
function stretch(f: Float32Array): Float32Array {
  const s: number[] = [];
  for (let i = 0; i < f.length; i += 97) s.push(f[i]!);
  s.sort((a, b) => a - b);
  const lo = s[Math.floor(s.length * 0.01)]!;
  const k = 1 / (s[Math.floor(s.length * 0.99)]! - lo || 1);
  for (let i = 0; i < f.length; i++) f[i] = Math.min(1, Math.max(0, (f[i]! - lo) * k));
  return f;
}

/** Hairline scratches: most run along u, a few in any direction. */
function scratches(rng: Rng): Float32Array {
  const out = new Float32Array(N * N);
  for (let i = 0; i < 190; i++) {
    const along = i < 145;
    const a = along ? (rng() - 0.5) * 0.35 : rng() * Math.PI;
    const len = along ? 25 + rng() * rng() * 260 : 8 + rng() * 50;
    const s = 0.25 + rng() * rng() * 0.75;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let x = rng() * N;
    let y = rng() * N;
    for (let t = 0; t < len; t++, x += dx, y += dy) {
      const k = Math.min(1, (4 * Math.min(t, len - t)) / len) * s;
      const xi = Math.floor(x) & (N - 1);
      const f = y - Math.floor(y);
      const yi = Math.floor(y) & (N - 1);
      const p = yi * N + xi;
      const q = ((yi + 1) & (N - 1)) * N + xi;
      out[p] = Math.max(out[p]!, k * (1 - f));
      out[q] = Math.max(out[q]!, k * f);
    }
  }
  return out;
}

/** Fingerprints (ridged ellipses) and wiped smears added to a cloud field. */
function smudges(rng: Rng, base: Float32Array): Float32Array {
  const out = base;
  for (let i = 0; i < out.length; i++) out[i] = 0.25 + out[i]! * 0.5;
  for (let k = 0; k < 14; k++) {
    const cx = rng() * N;
    const cy = rng() * N;
    const rx = 20 + rng() * 9;
    const ry = 14 + rng() * 6;
    const a = rng() * Math.PI;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const s = 0.22 + rng() * 0.25;
    for (let y = -30; y <= 30; y++)
      for (let x = -30; x <= 30; x++) {
        const u = (x * ca + y * sa) / rx;
        const v = (-x * sa + y * ca) / ry;
        const d = Math.sqrt(u * u + v * v);
        if (d >= 1) continue;
        const ridge = 0.6 + 0.4 * Math.sin(Math.hypot(u, v * 1.3 + 0.35) * 26);
        const p = ((Math.floor(cy + y) & (N - 1)) * N) + (Math.floor(cx + x) & (N - 1));
        out[p] = Math.min(1, out[p]! + s * (1 - d * d) * ridge);
      }
  }
  return out;
}

/** Rounded pebbles on a jittered grid (moulded polymer grip texture), height 0..1. */
function pebbles(rng: Rng, cells: number): Float32Array {
  const jx = new Float32Array(cells * cells);
  const jy = new Float32Array(cells * cells);
  const jr = new Float32Array(cells * cells);
  for (let i = 0; i < jx.length; i++) {
    jx[i] = 0.5 + (rng() - 0.5) * 0.55;
    jy[i] = 0.5 + (rng() - 0.5) * 0.55;
    jr[i] = 0.75 + rng() * 0.35;
  }
  const out = new Float32Array(N * N);
  const px = N / cells;
  for (let cy = 0; cy < cells; cy++)
    for (let cx = 0; cx < cells; cx++) {
      const c = cy * cells + cx;
      const x0 = (cx + jx[c]!) * px;
      const y0 = (cy + jy[c]!) * px;
      const r = px * 0.62 * jr[c]!;
      const R = Math.ceil(r);
      const ir = 1 / (r * r);
      for (let y = Math.floor(y0) - R; y <= y0 + R; y++)
        for (let x = Math.floor(x0) - R; x <= x0 + R; x++) {
          const d = ((x + 0.5 - x0) * (x + 0.5 - x0) + (y + 0.5 - y0) * (y + 0.5 - y0)) * ir;
          if (d >= 1) continue;
          const p = (y & (N - 1)) * N + (x & (N - 1));
          const h = Math.sqrt(1 - d);
          if (h > out[p]!) out[p] = h;
        }
    }
  return out;
}

/** Writes the slopes of a height field into two channels. */
function slopes(px: Uint8Array, h: Float32Array, ch: number, k: number): void {
  for (let y = 0; y < N; y++) {
    const u = ((y - 1) & (N - 1)) * N;
    const d = ((y + 1) & (N - 1)) * N;
    const r = y * N;
    for (let x = 0; x < N; x++) {
      const i = (r + x) * 4 + ch;
      px[i] = Math.max(0, Math.min(255, 127.5 - (h[r + ((x + 1) & (N - 1))]! - h[r + ((x - 1) & (N - 1))]!) * k));
      px[i + 1] = Math.max(0, Math.min(255, 127.5 - (h[d + x]! - h[u + x]!) * k));
    }
  }
}

export function weaponTextures(assets: AssetManager): WeaponTextures {
  const hitN = assets.getTexture('wpn:tex:normal');
  const hitM = assets.getTexture('wpn:tex:mask');
  if (hitN && hitM) return { normal: hitN as RawTexture, mask: hitM as RawTexture };

  const rng = mulberry32(41817);
  const wear = clouds(rng, 9, 9, 6, 0.68);
  const soft = clouds(rng, 4, 4, 3, 0.45);
  const scr = scratches(rng);
  const smudge = smudges(rng, clouds(rng, 6, 9, 3, 0.5));
  const brush = clouds(rng, 6, 128, 2, 0.6);
  const peb = pebbles(rng, 80);

  const nrm = new Uint8Array(N * N * 4);
  const mask = new Uint8Array(N * N * 4);
  const relief = new Float32Array(N * N);
  for (let i = 0; i < relief.length; i++) {
    relief[i] = brush[i]! * 0.3 + rng() * 0.34 - scr[i]! * 0.9;
    const o = i * 4;
    mask[o] = wear[i]! * 255;
    mask[o + 1] = smudge[i]! * 255;
    mask[o + 2] = scr[i]! * 255;
    mask[o + 3] = soft[i]! * 255;
  }
  slopes(nrm, relief, 0, 90);
  slopes(nrm, peb, 2, 110);

  const make = (px: Uint8Array, key: string): RawTexture => {
    const t = RawTexture.CreateRGBATexture(px, N, N, assets.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    t.name = key;
    t.gammaSpace = false;
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = assets.graphics.preset === 'low' ? 2 : 8;
    return assets.adoptTexture(key, t) as RawTexture;
  };
  return { normal: make(nrm, 'wpn:tex:normal'), mask: make(mask, 'wpn:tex:mask') };
}
