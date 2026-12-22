/**
 * Top-down minimap rendering of a MapDef into a 2D canvas (no Babylon dependency; usable by the HUD
 * directly).
 *
 * Orientation: north (+Z) is UP, east (+X) is RIGHT. Normalised coordinates:
 *   u = (x - bounds.min.x) / (bounds.max.x - bounds.min.x)   → 0 left … 1 right
 *   v = (bounds.max.z - z) / (bounds.max.z - bounds.min.z)   → 0 top  … 1 bottom
 * Pixel = (u * canvas.width, v * canvas.height). The canvas keeps the bounds' aspect ratio.
 */
import type { AABB } from '@zf/shared/types/math';
import type { MapBox, MapDef, MaterialDef } from '@zf/shared/types/map';

export interface MinimapData {
  canvas: HTMLCanvasElement;
  /** World XZ → normalised minimap coordinates (see module doc). Not clamped. */
  worldToMinimap(x: number, z: number): { u: number; v: number };
  /** Inverse of worldToMinimap. */
  minimapToWorld(u: number, v: number): { x: number; z: number };
  /** Map playable bounds (same object as MapDef.bounds). */
  bounds: AABB;
  /** Pixels per metre of the generated canvas. */
  pxPerMeter: number;
}

export interface MinimapOptions {
  /** Size in px of the longest canvas side (default 512). */
  size?: number;
  /** Background colour (default charcoal). */
  background?: string;
  /** Draw the bounds frame in the accent colour (default true). */
  frame?: boolean;
  /** Accent colour for the frame (default industrial amber). */
  accent?: string;
}

type RGB = [number, number, number];

function hexRgb(hex: string): RGB {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const css = (c: RGB, a = 1): string => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Desaturated, value-compressed tint of a material for the tactical look. */
function tintOf(def: MaterialDef | undefined): RGB {
  const c = def ? hexRgb(def.albedo) : ([110, 110, 110] as RGB);
  const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return mix([l, l, l], c, 0.28);
}

export function buildMinimap(map: MapDef, opts: MinimapOptions = {}): MinimapData {
  const b = map.bounds;
  const wM = Math.max(1, b.max.x - b.min.x);
  const hM = Math.max(1, b.max.z - b.min.z);
  const size = opts.size ?? 512;
  const ppm = size / Math.max(wM, hM);
  const W = Math.max(16, Math.round(wM * ppm));
  const H = Math.max(16, Math.round(hM * ppm));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const toPx = (x: number, z: number): [number, number] => [((x - b.min.x) / wM) * W, ((b.max.z - z) / hM) * H];

  if (ctx) {
    ctx.fillStyle = opts.background ?? '#141618';
    ctx.fillRect(0, 0, W, H);
    // ground reference: lowest walkable level ≈ 0. Heights normalised to [-2, 12] m.
    const hMin = -2;
    const hMax = Math.max(8, Math.min(16, b.max.y));
    const shade = (y: number): number => Math.max(0, Math.min(1, (y - hMin) / (hMax - hMin)));
    const inside = (bx: MapBox): boolean => bx.max.x > b.min.x && bx.min.x < b.max.x && bx.max.z > b.min.z && bx.min.z < b.max.z;
    const boxes = map.boxes.filter((bx) => bx.visible !== false && inside(bx)).slice();
    boxes.sort((a, c) => a.max.y - c.max.y);
    const outline: RGB = [214, 210, 198];
    for (const bx of boxes) {
      const def = map.materials[bx.material];
      const [x0, y0] = toPx(bx.min.x, bx.max.z);
      const [x1, y1] = toPx(bx.max.x, bx.min.z);
      const w = Math.max(1, x1 - x0);
      const h = Math.max(1, y1 - y0);
      const thick = bx.max.y - bx.min.y;
      const area = (bx.max.x - bx.min.x) * (bx.max.z - bx.min.z);
      const tint = tintOf(def);
      const k = shade(bx.max.y);
      const base: RGB = mix([22, 24, 27], tint, 0.25 + 0.55 * k);
      const isGlass = (def?.alpha ?? 1) < 0.9 || def?.pattern === 'glass';
      const isRoof = thick < 0.9 && bx.min.y > 2.4 && area > 10;
      const isWall = thick >= 1.6 && Math.min(bx.max.x - bx.min.x, bx.max.z - bx.min.z) < 1.2;
      if (isGlass) {
        ctx.fillStyle = 'rgba(140,190,215,0.35)';
        ctx.fillRect(x0, y0, w, h);
        continue;
      }
      if (def?.emissive && thick < 0.3) continue; // lamp lenses etc.
      if (isRoof) {
        // upper slabs / roofs: translucent so the floor plan underneath stays readable
        ctx.fillStyle = css(base, 0.22);
        ctx.fillRect(x0, y0, w, h);
        ctx.strokeStyle = css(outline, 0.18);
        ctx.lineWidth = 1;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
        continue;
      }
      if (def?.pattern === 'grate') {
        ctx.fillStyle = css(base, 0.55);
        ctx.fillRect(x0, y0, w, h);
        ctx.strokeStyle = css(outline, 0.25);
        ctx.lineWidth = 1;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
        continue;
      }
      ctx.fillStyle = css(base, 1);
      ctx.fillRect(x0, y0, w, h);
      if (isWall || thick >= 1.6) {
        ctx.strokeStyle = css(outline, isWall ? 0.85 : 0.55);
        ctx.lineWidth = isWall ? 1.5 : 1;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
      } else if (thick >= 0.6 && bx.max.y > 0.5) {
        // low cover
        ctx.strokeStyle = css(outline, 0.3);
        ctx.lineWidth = 1;
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
      }
    }
    if (opts.frame !== false) {
      ctx.strokeStyle = opts.accent ?? '#ffb020';
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(1, 1, W - 2, H - 2);
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }
  return {
    canvas,
    bounds: b,
    pxPerMeter: ppm,
    worldToMinimap(x: number, z: number) {
      return { u: (x - b.min.x) / wM, v: (b.max.z - z) / hM };
    },
    minimapToWorld(u: number, v: number) {
      return { x: b.min.x + u * wM, z: b.max.z - v * hM };
    },
  };
}
