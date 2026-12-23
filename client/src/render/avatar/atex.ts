/**
 * Procedural textures of soldiers, cached in the AssetManager:
 *  - `cloth detail`: wrinkles, fade and stains for the PBR detail map (R = albedo, G/A = normal, B =
 *    roughness), four times larger than the weave of the scanned cloth it is laid on;
 *  - `skin`: colour, normal and ORM of a face unwrapped around the head (brows, lips, stubble, hair line,
 *    camouflage grease, pores, sweat) plus an eye patch.
 * Tangent normals store XY = +slope (+dh/du, +dh/dv): Babylon's cotangent frame is negated in this
 * left-handed scene.
 */
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { AssetManager } from '../../engine/assets';
import { fbm, mulberry32, valueNoise } from '../../engine/proceduralTextures';

/** Head unwrap: U = angle around the neck (0.5 = nose), V = height above the head joint. */
export const SKIN_Y0 = -0.13;
export const SKIN_VSCALE = 0.84 / 0.37;
export const skinV = (y: number): number => 0.005 + (y - SKIN_Y0) * SKIN_VSCALE;
/** Centre and radius (UV) of the eye patch. */
export const EYE_UV = { u: 0.08, v: 0.925, r: 0.055 };

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const step = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function raw(a: AssetManager, key: string, data: Uint8Array, size: number): BaseTexture {
  const t = RawTexture.CreateRGBATexture(data, size, size, a.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.name = key;
  t.wrapU = Texture.WRAP_ADDRESSMODE;
  t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 4;
  return a.adoptTexture(key, t);
}

export function clothDetail(a: AssetManager, close = false): BaseTexture {
  const key = close ? 'av:cloth-close' : 'av:cloth-detail';
  const hit = a.getTexture(key);
  if (hit) return hit;
  const n = 512;
  const h = new Float32Array(n * n);
  const ridge = (x: number): number => {
    const r = 1 - Math.abs(2 * x - 1);
    return r * r * (3 - 2 * r);
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / n;
      const v = y / n;
      // domain warp, then two families of slanted folds (cloth is pulled along the limb and around it)
      const wu = u + (valueNoise(u, v, 5, 5, 3) - 0.5) * 0.12;
      const wv = v + (valueNoise(u, v, 4, 6, 9) - 0.5) * 0.12;
      const f1 = ridge(valueNoise(wu + wv, wv, 3, 9, 21));
      const f2 = ridge(valueNoise(wu - wv, wv * 1, 4, 7, 55));
      const mask = valueNoise(u, v, 4, 4, 77);
      h[y * n + x] = f1 * (0.35 + 0.65 * mask) + f2 * (1 - 0.65 * mask) * 0.8 + 0.1 * valueNoise(wu, wv, 24, 34, 5);
    }
  // close-up cloth: yarns of uneven thickness in both directions (no regular grid, nothing that repeats visibly)
  const yarn = new Float32Array(n * n);
  if (close)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = x / n;
        const v = y / n;
        yarn[y * n + x] = valueNoise(u, v, 20, 256, 401) + valueNoise(u, v, 256, 20, 402) - 1;
      }
  const yarnAt = (x: number, y: number): number => yarn[((y + n) % n) * n + ((x + n) % n)] as number;
  const out = new Uint8Array(n * n * 4);
  const slope = 0.0032 / ((2 * 0.72) / n);
  const rnd = mulberry32(5);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const at = (dx: number, dy: number): number => h[((y + dy + n) % n) * n + ((x + dx + n) % n)] as number;
      const nx = (at(1, 0) - at(-1, 0)) * slope;
      const ny = (at(0, 1) - at(0, -1)) * slope;
      const gx = nx + (yarnAt(x + 1, y) - yarnAt(x - 1, y)) * 0.12;
      const gy = ny + (yarnAt(x, y + 1) - yarnAt(x, y - 1)) * 0.12;
      const l = Math.hypot(gx, gy, 1);
      const fold = (h[i] as number) - (at(9, 0) + at(-9, 0) + at(0, 9) + at(0, -9)) * 0.25;
      const u = x / n;
      const v = y / n;
      const stain = fbm(u, v, 3, 3, 91) - 0.5;
      const grime = Math.max(0, fbm(u, v, 5, 2, 313) - 0.62);
      const alb = 0.5 + fold * (close ? 0.32 : 0.2) + stain * 0.13 - grime * 0.22 + (rnd() - 0.5) * 0.02 + yarnAt(x, y) * 0.06;
      out[i * 4] = clamp01(alb) * 255;
      out[i * 4 + 1] = (0.5 + (0.5 * gy) / l) * 255;
      out[i * 4 + 2] = clamp01(0.5 + stain * 0.18 + grime * 0.25 - fold * 0.06) * 255;
      out[i * 4 + 3] = (0.5 + (0.5 * gx) / l) * 255;
    }
  return raw(a, key, out, n);
}

export interface SkinTextures {
  color: BaseTexture;
  normal: BaseTexture;
  orm: BaseTexture;
}

/** Mean of the painted skin (gamma), divided out of the material colour. */
export const SKIN_BASE = 0.82;

export function skinTextures(a: AssetManager): SkinTextures {
  const c0 = a.getTexture('av:skin:c');
  if (c0) return { color: c0, normal: a.getTexture('av:skin:n') as BaseTexture, orm: a.getTexture('av:skin:m') as BaseTexture };
  const n = 512;
  const col = new Uint8Array(n * n * 4);
  const orm = new Uint8Array(n * n * 4);
  const nor = new Uint8Array(n * n * 4);
  const h = new Float32Array(n * n);
  const rnd = mulberry32(99);
  const grain = Float32Array.from({ length: n * n }, () => rnd());
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const u = (i + 0.5) / n;
      const v = (j + 0.5) / n;
      let r = SKIN_BASE;
      let g = SKIN_BASE;
      let b = SKIN_BASE;
      let ro = 0.5;
      const gr = ((grain[k] as number) + (grain[(k + 1) % (n * n)] as number) + (grain[(k + n) % (n * n)] as number)) / 3;
      if (v > 0.855) {
        // eye patch: sclera, iris, pupil (glossy)
        const d = Math.hypot(u - EYE_UV.u, v - EYE_UV.v) / EYE_UV.r;
        const iris = 1 - step(0.4, 0.46, d);
        const pupil = 1 - step(0.17, 0.21, d);
        const rim = step(0.32, 0.43, d) * iris;
        const vein = step(0.55, 1, d);
        r = (0.9 - 0.1 * vein) * (1 - iris) + iris * (0.4 - 0.2 * rim) * (1 - pupil);
        g = (0.88 - 0.22 * vein) * (1 - iris) + iris * (0.3 - 0.15 * rim) * (1 - pupil);
        b = (0.86 - 0.24 * vein) * (1 - iris) + iris * (0.2 - 0.1 * rim) * (1 - pupil);
        ro = 0.12;
        h[k] = 0;
      } else {
        const x = (u - 0.5) * Math.PI * 2 * 0.085;
        const y = SKIN_Y0 + (v - 0.005) / SKIN_VSCALE;
        const ax = Math.abs(x);
        const blot = valueNoise(u, v, 14, 12, 4) * 0.6 + valueNoise(u, v, 33, 29, 8) * 0.4 - 0.5;
        const tone = 1 + blot * 0.1 + (gr - 0.5) * 0.07;
        r *= tone;
        g *= tone * (1 - blot * 0.05);
        b *= tone * (1 - blot * 0.06);
        let hh = gr * 0.7;
        // warm blood tones: nose, cheeks, ears, lids
        const warm = Math.max(Math.exp(-((x / 0.016) ** 2) - ((y - 0.07) / 0.02) ** 2), 0.8 * Math.exp(-(((ax - 0.045) / 0.02) ** 2) - ((y - 0.068) / 0.02) ** 2), 0.7 * step(0.115, 0.13, ax) * step(0.17, 0.15, ax) * step(0.05, 0.07, y) * step(0.14, 0.12, y));
        g *= 1 - 0.1 * warm;
        b *= 1 - 0.13 * warm;
        // eye sockets and lash lines
        const ex = (ax - 0.032) / 0.0175;
        const ey = (y - 0.104) / 0.0095;
        const ed = Math.hypot(ex, ey);
        const sock = Math.exp(-ed * ed * 0.55);
        r *= 1 - 0.18 * sock;
        g *= 1 - 0.27 * sock;
        b *= 1 - 0.26 * sock;
        const lash = Math.exp(-(((ed - 0.95) / 0.22) ** 2)) * (ey > -0.1 ? 1 : 0.45);
        r *= 1 - 0.6 * lash;
        g *= 1 - 0.65 * lash;
        b *= 1 - 0.65 * lash;
        // brows
        const by = y - (0.1245 - Math.max(0, ax - 0.03) * 0.25 + Math.min(0, ax - 0.03) * -0.06);
        const brow = step(0.0125, 0.017, ax) * step(0.056, 0.044, ax) * step(0.0058, 0.0022, Math.abs(by)) * (0.62 + 0.5 * gr);
        r *= 1 - 0.7 * brow;
        g *= 1 - 0.74 * brow;
        b *= 1 - 0.76 * brow;
        hh += brow * 0.8;
        // lips
        const mw = 1 - (ax / 0.0265) ** 2;
        const lip = mw > 0 ? step(0.0092 * Math.sqrt(mw) + 0.0012, 0.0078 * Math.sqrt(mw), Math.abs(y - 0.0352)) : 0;
        r *= 1 - 0.16 * lip;
        g *= 1 - 0.36 * lip;
        b *= 1 - 0.32 * lip;
        const mouth = Math.exp(-(((y - 0.0365) / 0.0013) ** 2)) * step(0.028, 0.022, ax);
        r *= 1 - 0.55 * mouth;
        g *= 1 - 0.62 * mouth;
        b *= 1 - 0.6 * mouth;
        // stubble: jaw, upper lip, front of the neck
        const beard = Math.max(step(0.064 + ax * 0.12, 0.045 + ax * 0.12, y) * step(0.13, 0.1, ax) * step(-0.07, -0.03, y), 0.8 * step(0.034, 0.028, ax) * step(0.043, 0.047, y) * step(0.062, 0.055, y)) * (1 - lip);
        const st = beard * (0.2 + 0.2 * step(0.35, 0.7, gr));
        r *= 1 - st;
        g *= 1 - st * 0.93;
        b *= 1 - st * 0.84;
        hh += beard * gr * 0.5;
        // hair line (cropped hair on the shell of the skull)
        const line = ax < 0.06 ? 0.168 - ax * 0.12 : ax < 0.125 ? 0.16 - (ax - 0.06) * 1.05 : 0.09 - (ax - 0.125) * 0.55;
        const hair = step(line - 0.006 + blot * 0.02, line + 0.008 + blot * 0.02, y);
        const hc = 0.55 + 0.6 * gr;
        r += (0.2 * hc - r) * hair * 0.94;
        g += (0.19 * hc - g) * hair * 0.94;
        b += (0.18 * hc - b) * hair * 0.94;
        hh += hair * gr * 1.4;
        // camouflage grease and dirt: broken slanted strokes on cheeks, nose, forehead
        const q = y * 1.0 + x * 0.55;
        const edge = (valueNoise(u, v, 40, 34, 17) - 0.5) * 0.012;
        const band = Math.max(step(0.0075, 0.003, Math.abs(q - 0.073 + edge)) * step(0.014, 0.02, ax), step(0.007, 0.002, Math.abs(q - 0.148 + edge)), 0.9 * step(0.008, 0.002, Math.abs(q - 0.022 + edge)) * step(0.02, 0.03, ax));
        const grease = band * step(0.3, 0.55, valueNoise(u, v, 26, 20, 41) * 0.75 + gr * 0.25) * step(0.12, 0.1, ax) * (1 - hair);
        const dirt = Math.max(0, valueNoise(u, v, 9, 8, 71) - 0.45) * 0.55 * (1 - hair);
        r *= 1 - dirt * 0.5;
        g *= 1 - dirt * 0.54;
        b *= 1 - dirt * 0.6;
        r += (0.215 - r) * grease * 0.8;
        g += (0.215 - g) * grease * 0.8;
        b += (0.165 - b) * grease * 0.8;
        // sweat: forehead, nose and upper lip shine; grease and hair are dull
        const sweat = step(0.45, 0.75, valueNoise(u, v, 22, 18, 61)) * 0.5 + Math.exp(-((x / 0.03) ** 2)) * 0.35 * step(0.05, 0.075, y);
        ro = 0.53 + (gr - 0.5) * 0.12 - sweat * 0.16 + dirt * 0.25 + grease * 0.18 + beard * 0.06 - lip * 0.1;
        ro += (0.72 - ro) * hair;
        h[k] = hh;
      }
      col[k * 4] = clamp01(r) * 255;
      col[k * 4 + 1] = clamp01(g) * 255;
      col[k * 4 + 2] = clamp01(b) * 255;
      col[k * 4 + 3] = 255;
      orm[k * 4] = 255;
      orm[k * 4 + 1] = clamp01(ro) * 255;
      orm[k * 4 + 2] = 0;
      orm[k * 4 + 3] = 255;
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const at = (dx: number, dy: number): number => h[((j + dy + n) % n) * n + ((i + dx + n) % n)] as number;
      const nx = (at(1, 0) - at(-1, 0)) * 0.42;
      const ny = (at(0, 1) - at(0, -1)) * 0.42;
      const l = Math.hypot(nx, ny, 1);
      nor[k * 4] = (0.5 + (0.5 * nx) / l) * 255;
      nor[k * 4 + 1] = (0.5 + (0.5 * ny) / l) * 255;
      nor[k * 4 + 2] = (0.5 + 0.5 / l) * 255;
      nor[k * 4 + 3] = 255;
    }
  return { color: raw(a, 'av:skin:c', col, n), normal: raw(a, 'av:skin:n', nor, n), orm: raw(a, 'av:skin:m', orm, n) };
}
