/**
 * Baked indirect light for box maps. PURE (no Babylon): two small 3D grids computed when the map loads.
 *
 *   occupancy (0.4 m)  how solid the space around a point is → contact ambient occlusion, dirt in corners, worn edges
 *   irradiance (1 m)   light reaching each point from the sky and bounced once off sunlit / lamp-lit surfaces + sky visibility
 *
 * Rays march through a 0.5 m grid of the opaque boxes; light at each surface cell is computed once and cached.
 */
import { runAll, type Steps } from '../../core/slices';
type RGB = readonly [number, number, number];

export interface VolumeBox {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
  /** Linear albedo. */
  color: RGB;
  /** Linear emitted colour (lamps, screens), or null. */
  emissive: RGB | null;
}

export interface VolumeInput {
  boxes: readonly VolumeBox[];
  bounds: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
  /** Radiance of the sky for an upward direction, in the units of the scene's lights. */
  sky(dx: number, dy: number, dz: number): RGB;
  /** Unit vector towards the sun and its intensity-scaled colour. */
  toSun: { x: number; y: number; z: number };
  sun: RGB;
  /** Lamps: intensity-scaled colour as seen at `refDist` metres. */
  lamps: ReadonlyArray<{ x: number; y: number; z: number; color: RGB; range: number; refDist: number }>;
  /** Light added to every surface before it bounces (stands for further bounces). */
  ambient: RGB;
}

export interface Grid3 {
  data: Uint8Array;
  nx: number;
  ny: number;
  nz: number;
  min: { x: number; y: number; z: number };
  cell: number;
}

export interface LightVolume {
  /** 1 byte per cell: solid fraction. */
  occupancy: Grid3;
  /** RGBA: sqrt(irradiance / GI_RANGE), sky visibility. */
  irradiance: Grid3;
}

/** Largest irradiance the texture can hold (values are stored as sqrt(v / GI_RANGE)). */
export const GI_RANGE = 4;

const RAYS = 24;
const MARCH = 0.5;
const MAX_STEPS = 72;

function gridOver(b: VolumeInput['bounds'], cell: number, pad: number, top: number): Omit<Grid3, 'data'> {
  const min = { x: b.min.x - pad, y: b.min.y - pad, z: b.min.z - pad };
  return {
    min,
    cell,
    nx: Math.max(2, Math.ceil((b.max.x + pad - min.x) / cell)),
    ny: Math.max(2, Math.ceil((top + pad - min.y) / cell)),
    nz: Math.max(2, Math.ceil((b.max.z + pad - min.z) / cell)),
  };
}

/** Fraction of each cell covered by the boxes (sum, clamped). */
export function bakeOccupancy(boxes: readonly VolumeBox[], g: Omit<Grid3, 'data'>): Uint8Array {
  const acc = new Float32Array(g.nx * g.ny * g.nz);
  const span = (lo: number, hi: number, min: number, n: number): [number, number] => [
    Math.max(0, Math.floor((lo - min) / g.cell)),
    Math.min(n - 1, Math.floor((hi - min) / g.cell - 1e-6)),
  ];
  const cover = (lo: number, hi: number, min: number, i: number): number => {
    const c0 = min + i * g.cell;
    return Math.max(0, Math.min(hi, c0 + g.cell) - Math.max(lo, c0)) / g.cell;
  };
  for (const b of boxes) {
    const [x0, x1] = span(b.min.x, b.max.x, g.min.x, g.nx);
    const [y0, y1] = span(b.min.y, b.max.y, g.min.y, g.ny);
    const [z0, z1] = span(b.min.z, b.max.z, g.min.z, g.nz);
    for (let z = z0; z <= z1; z++) {
      const cz = cover(b.min.z, b.max.z, g.min.z, z);
      for (let y = y0; y <= y1; y++) {
        const cy = cz * cover(b.min.y, b.max.y, g.min.y, y);
        let i = (z * g.ny + y) * g.nx + x0;
        for (let x = x0; x <= x1; x++) acc[i++]! += cy * cover(b.min.x, b.max.x, g.min.x, x);
      }
    }
  }
  const out = new Uint8Array(acc.length);
  for (let i = 0; i < acc.length; i++) out[i] = Math.min(1, acc[i]!) * 255;
  return out;
}

/** Directions spread evenly over the sphere (Fibonacci). */
function directions(n: number): Float32Array {
  const out = new Float32Array(n * 3);
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    out[i * 3] = Math.cos(ga * i) * r;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = Math.sin(ga * i) * r;
  }
  return out;
}

export function bakeLightVolume(inp: VolumeInput): LightVolume {
  return runAll(lightVolumeSteps(inp));
}

/** The same, a slab of probes per step. */
export function* lightVolumeSteps(inp: VolumeInput): Steps<LightVolume> {
  // nothing above the highest box of the playable area matters: rays leave the grid there
  let top = inp.bounds.min.y + 2;
  for (const b of inp.boxes) if (b.max.x > inp.bounds.min.x && b.min.x < inp.bounds.max.x && b.max.z > inp.bounds.min.z && b.min.z < inp.bounds.max.z) top = Math.max(top, Math.min(b.max.y, inp.bounds.max.y));

  // --- solid grid used by the rays
  const s = gridOver(inp.bounds, MARCH, 1, top);
  const { nx, ny, nz } = s;
  const solid = new Uint16Array(nx * ny * nz); // box index + 1
  const range = (lo: number, hi: number, min: number, n: number): [number, number] => {
    let a = Math.floor((lo - min) / MARCH);
    let b = Math.ceil((hi - min) / MARCH) - 1;
    // cells barely touched do not count, unless the box would vanish (thin walls)
    if (b > a && ((a + 1) * MARCH + min - lo) / MARCH < 0.4) a++;
    if (b > a && (hi - (b * MARCH + min)) / MARCH < 0.4) b--;
    return [Math.max(0, a), Math.min(n - 1, b)];
  };
  inp.boxes.forEach((b, i) => {
    const [x0, x1] = range(b.min.x, b.max.x, s.min.x, nx);
    const [y0, y1] = range(b.min.y, b.max.y, s.min.y, ny);
    const [z0, z1] = range(b.min.z, b.max.z, s.min.z, nz);
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) if (x1 >= x0) solid.fill(i + 1, (z * ny + y) * nx + x0, (z * ny + y) * nx + x1 + 1);
  });

  /** Marches from grid position (cells); returns the hit cell or −1 if the ray leaves the grid. `last` = cell before the hit. */
  let last = 0;
  const march = (px: number, py: number, pz: number, dx: number, dy: number, dz: number, steps: number): number => {
    last = (Math.floor(pz) * ny + Math.floor(py)) * nx + Math.floor(px);
    for (let k = 0; k < steps; k++) {
      px += dx;
      py += dy;
      pz += dz;
      if (px < 0 || py < 0 || pz < 0 || px >= nx || py >= ny || pz >= nz) return -1;
      const c = ((pz | 0) * ny + (py | 0)) * nx + (px | 0);
      if (solid[c] !== 0) return c;
      last = c;
    }
    return -1;
  };

  // --- light arriving at an empty cell (cached): sun and lamps with visibility
  const lit = new Float32Array(nx * ny * nz * 3);
  const done = new Uint8Array(nx * ny * nz);
  const sunOn = inp.sun[0] + inp.sun[1] + inp.sun[2] > 0.01;
  const light = (c: number): number => {
    if (done[c]) return c * 3;
    done[c] = 1;
    const x = (c % nx) + 0.5;
    const y = (((c / nx) | 0) % ny) + 0.5;
    const z = ((c / (nx * ny)) | 0) + 0.5;
    let r = inp.ambient[0];
    let g = inp.ambient[1];
    let b = inp.ambient[2];
    if (sunOn && march(x, y, z, inp.toSun.x, inp.toSun.y, inp.toSun.z, 160) < 0) {
      r += inp.sun[0] * 0.6;
      g += inp.sun[1] * 0.6;
      b += inp.sun[2] * 0.6;
    }
    for (const l of inp.lamps) {
      const lx = (l.x - s.min.x) / MARCH - x;
      const ly = (l.y - s.min.y) / MARCH - y;
      const lz = (l.z - s.min.z) / MARCH - z;
      const d = Math.sqrt(lx * lx + ly * ly + lz * lz);
      const m = d * MARCH;
      if (m > l.range) continue;
      const n = Math.max(0, Math.floor(d) - 1);
      if (n > 0 && march(x, y, z, lx / d, ly / d, lz / d, n) >= 0) continue;
      const f = Math.min(4, (l.refDist * l.refDist) / Math.max(0.25, m * m)) * (1 - m / l.range) * 0.6;
      r += l.color[0] * f;
      g += l.color[1] * f;
      b += l.color[2] * f;
    }
    lit[c * 3] = r;
    lit[c * 3 + 1] = g;
    lit[c * 3 + 2] = b;
    return c * 3;
  };

  // --- probes
  const p = gridOver(inp.bounds, 1, 1, top);
  const count = p.nx * p.ny * p.nz;
  const E = new Float32Array(count * 4);
  const valid = new Uint8Array(count);
  const dirs = directions(RAYS);
  const skyCol: RGB[] = [];
  for (let i = 0; i < RAYS; i++) skyCol.push(inp.sky(dirs[i * 3]!, Math.max(0, dirs[i * 3 + 1]!), dirs[i * 3 + 2]!));
  let up = 0;
  for (let i = 0; i < RAYS; i++) if (dirs[i * 3 + 1]! > 0) up++;
  for (let z = 0, i = 0; z < p.nz; z++) {
    yield;
    for (let y = 0; y < p.ny; y++)
      for (let x = 0; x < p.nx; x++, i++) {
        const gx = Math.min(nx - 0.01, (x + 0.5) / MARCH);
        const gy = Math.min(ny - 0.01, (y + 0.5) / MARCH);
        const gz = Math.min(nz - 0.01, (z + 0.5) / MARCH);
        // offset off the cell corner; a probe is valid if that point is empty
        const ox = gx - 0.01;
        const oy = gy - 0.01;
        const oz = gz - 0.01;
        if (solid[((oz | 0) * ny + (oy | 0)) * nx + (ox | 0)] !== 0) continue;
        valid[i] = 1;
        let r = 0;
        let g = 0;
        let b = 0;
        let sky = 0;
        for (let k = 0; k < RAYS; k++) {
          const dy = dirs[k * 3 + 1]!;
          const h = march(ox, oy, oz, dirs[k * 3]!, dy, dirs[k * 3 + 2]!, MAX_STEPS);
          if (h < 0) {
            const c = skyCol[k]!;
            // below the horizon the ray ends in the far ground: darker than the sky
            const f = dy > 0 ? 1 : 0.35;
            r += c[0] * f;
            g += c[1] * f;
            b += c[2] * f;
            if (dy > 0) sky++;
          } else {
            const box = inp.boxes[solid[h]! - 1]!;
            if (box.emissive) {
              r += box.emissive[0];
              g += box.emissive[1];
              b += box.emissive[2];
            } else {
              const e = light(last);
              r += box.color[0] * lit[e]!;
              g += box.color[1] * lit[e + 1]!;
              b += box.color[2] * lit[e + 2]!;
            }
          }
        }
        E[i * 4] = r / RAYS;
        E[i * 4 + 1] = g / RAYS;
        E[i * 4 + 2] = b / RAYS;
        E[i * 4 + 3] = sky / up;
      }
  }

  // --- probes inside walls take the mean of their valid neighbours, so filtering does not darken surfaces
  for (let pass = 0; pass < 2; pass++) {
    const was = valid.slice();
    for (let z = 0, i = 0; z < p.nz; z++)
      for (let y = 0; y < p.ny; y++)
        for (let x = 0; x < p.nx; x++, i++) {
          if (was[i]) continue;
          let n = 0;
          for (let a = 0; a < 6; a++) {
            const X = x + (a === 0 ? 1 : a === 1 ? -1 : 0);
            const Y = y + (a === 2 ? 1 : a === 3 ? -1 : 0);
            const Z = z + (a === 4 ? 1 : a === 5 ? -1 : 0);
            if (X < 0 || Y < 0 || Z < 0 || X >= p.nx || Y >= p.ny || Z >= p.nz) continue;
            const j = (Z * p.ny + Y) * p.nx + X;
            if (!was[j]) continue;
            n++;
            for (let c = 0; c < 4; c++) E[i * 4 + c]! += E[j * 4 + c]!;
          }
          if (n > 0) {
            valid[i] = 1;
            for (let c = 0; c < 4; c++) E[i * 4 + c]! /= n;
          }
        }
  }

  const gi = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) gi[i * 4 + c] = Math.min(255, Math.sqrt(E[i * 4 + c]! / GI_RANGE) * 255 + 0.5);
    gi[i * 4 + 3] = Math.min(255, E[i * 4 + 3]! * 255 + 0.5);
  }
  const o = gridOver(inp.bounds, 0.4, 1, top);
  return { occupancy: { ...o, data: bakeOccupancy(inp.boxes, o) }, irradiance: { ...p, data: gi } };
}

export interface ProbeSample {
  /** Luminance of the indirect light. */
  light: number;
  /** 0 = under a roof, 1 = open sky. */
  sky: number;
}

/** Nearest probe at a world position (camera exposure). */
export function sampleVolume(g: Grid3, x: number, y: number, z: number, out: ProbeSample): ProbeSample {
  const c = (v: number, min: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor((v - min) / g.cell)));
  const i = ((c(z, g.min.z, g.nz) * g.ny + c(y, g.min.y, g.ny)) * g.nx + c(x, g.min.x, g.nx)) * 4;
  const dec = (k: number): number => {
    const v = (g.data[i + k] ?? 0) / 255;
    return v * v * GI_RANGE;
  };
  out.light = 0.2126 * dec(0) + 0.7152 * dec(1) + 0.0722 * dec(2);
  out.sky = (g.data[i + 3] ?? 0) / 255;
  return out;
}
