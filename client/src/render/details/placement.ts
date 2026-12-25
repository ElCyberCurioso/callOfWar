/**
 * Pure placement logic of the small-scale dressing (no Babylon imports, unit-tested): which faces can take a decal, where
 * debris gathers and where plants grow. Everything is deterministic from the map id.
 */
import type { MapBox, MapDef } from '@zf/shared/types/map';
import { hashString, mulberry32, type Rng } from '../../engine/proceduralTextures';

export type Axis = 0 | 1 | 2;
export type Ground = 'concrete' | 'asphalt' | 'metal' | 'wood' | 'snow' | 'sand' | 'dirt';

export interface Aabb {
  min: [number, number, number];
  max: [number, number, number];
}

/** A rectangle of a box face, in face coordinates: u to the right and v up (floors: v = +z) as seen from outside. */
export interface Face {
  box: number;
  axis: Axis;
  sign: 1 | -1;
  plane: number;
  uAxis: Axis;
  uSign: 1 | -1;
  vAxis: Axis;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  kind: Ground;
}

/** Spatial hash (XZ) over the boxes that take up space. */
export class BoxIndex {
  private static readonly CELL = 4;
  private readonly cells = new Map<number, number[]>();
  readonly boxes: Aabb[] = [];
  /** Source box of each entry (index into map.boxes). */
  readonly source: number[] = [];

  constructor(map: MapDef, accept: (b: MapBox) => boolean) {
    map.boxes.forEach((b, i) => {
      if (!accept(b)) return;
      const id = this.boxes.length;
      this.boxes.push({ min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] });
      this.source.push(i);
      const C = BoxIndex.CELL;
      for (let x = Math.floor(b.min.x / C); x <= Math.floor(b.max.x / C); x++)
        for (let z = Math.floor(b.min.z / C); z <= Math.floor(b.max.z / C); z++) {
          const k = x * 4096 + z;
          let l = this.cells.get(k);
          if (!l) this.cells.set(k, (l = []));
          l.push(id);
        }
    });
  }

  /** Whether any box (other than the one of map box `skip`) overlaps the volume. */
  overlaps(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, skip = -1): boolean {
    const C = BoxIndex.CELL;
    for (let x = Math.floor(x0 / C); x <= Math.floor(x1 / C); x++)
      for (let z = Math.floor(z0 / C); z <= Math.floor(z1 / C); z++) {
        const l = this.cells.get(x * 4096 + z);
        if (!l) continue;
        for (const id of l) {
          if (this.source[id] === skip) continue;
          const b = this.boxes[id] as Aabb;
          if (b.min[0] < x1 && b.max[0] > x0 && b.min[1] < y1 && b.max[1] > y0 && b.min[2] < z1 && b.max[2] > z0) return true;
        }
      }
    return false;
  }

  /** Highest box top at (x, z) not above fromY (−Infinity if none). */
  floorAt(x: number, z: number, fromY: number): number {
    const C = BoxIndex.CELL;
    let best = -Infinity;
    const l = this.cells.get(Math.floor(x / C) * 4096 + Math.floor(z / C));
    if (!l) return best;
    for (const id of l) {
      const b = this.boxes[id] as Aabb;
      if (x < b.min[0] || x > b.max[0] || z < b.min[2] || z > b.max[2]) continue;
      if (b.max[1] <= fromY + 1e-3 && b.max[1] > best) best = b.max[1];
    }
    return best;
  }
}

/** Surface family of a box, or null if it takes no dressing (glass, grates, lamps, water). */
export function groundKind(map: MapDef, b: MapBox): Ground | null {
  const def = map.materials[b.material];
  if (!def || def.emissive || (def.alpha ?? 1) < 1 || def.pattern === 'grate' || b.surface === 'water') return null;
  if (def.pattern === 'asphalt') return 'asphalt';
  if (def.pattern === 'snow' || b.surface === 'snow') return 'snow';
  if (def.pattern === 'sand') return 'sand';
  if (def.pattern === 'dirt') return 'dirt';
  if (def.pattern === 'wood' || b.surface === 'wood') return 'wood';
  // ribbed sheet never cracks, whatever it sounds like underfoot
  if (b.surface === 'metal' || def.pattern === 'panel') return 'metal';
  return 'concrete';
}

export const visibleBoxes = (map: MapDef): BoxIndex => new BoxIndex(map, (b) => b.visible !== false);
/** Also the invisible collision of solid props, for things that must not end up inside them. */
export const solidBoxes = (map: MapDef): BoxIndex => new BoxIndex(map, (b) => b.visible !== false || b.collide !== false);

const AXES: ReadonlyArray<{ axis: Axis; sign: 1 | -1; uAxis: Axis; uSign: 1 | -1; vAxis: Axis }> = [
  { axis: 1, sign: 1, uAxis: 0, uSign: 1, vAxis: 2 },
  { axis: 2, sign: -1, uAxis: 0, uSign: 1, vAxis: 1 },
  { axis: 2, sign: 1, uAxis: 0, uSign: -1, vAxis: 1 },
  { axis: 0, sign: 1, uAxis: 2, uSign: 1, vAxis: 1 },
  { axis: 0, sign: -1, uAxis: 2, uSign: -1, vAxis: 1 },
];

/** Faces that can be seen from inside the playable bounds, clipped to them. */
export function exposedFaces(map: MapDef): Face[] {
  const out: Face[] = [];
  const bmin = [map.bounds.min.x, map.bounds.min.y, map.bounds.min.z];
  const bmax = [map.bounds.max.x, map.bounds.max.y, map.bounds.max.z];
  map.boxes.forEach((b, i) => {
    if (b.visible === false) return;
    const kind = groundKind(map, b);
    if (!kind) return;
    const min = [b.min.x, b.min.y, b.min.z];
    const max = [b.max.x, b.max.y, b.max.z];
    for (const f of AXES) {
      const plane = (f.sign > 0 ? max[f.axis] : min[f.axis]) as number;
      // nothing outside the map, nothing on roofs, nothing on walls out of sight
      const front = plane + f.sign * 0.05;
      if (front < (bmin[f.axis] as number) || (f.axis !== 1 && front > (bmax[f.axis] as number))) continue;
      if (f.axis === 1 && plane > 7) continue;
      const range = (a: Axis): [number, number] => [
        Math.max(min[a] as number, bmin[a] as number),
        Math.min(max[a] as number, a === 1 ? 10 : (bmax[a] as number)),
      ];
      const [a0, a1] = range(f.uAxis);
      const [v0, v1] = range(f.vAxis);
      const u0 = f.uSign > 0 ? a0 : -a1;
      const u1 = f.uSign > 0 ? a1 : -a0;
      if (u1 - u0 < 0.45 || v1 - v0 < 0.45) continue;
      out.push({ box: i, axis: f.axis, sign: f.sign, plane, uAxis: f.uAxis, uSign: f.uSign, vAxis: f.vAxis, u0, u1, v0, v1, kind });
    }
  });
  return out;
}

/** World position of a face point, `lift` metres off the face. */
export function facePoint(f: Face, u: number, v: number, lift: number): [number, number, number] {
  const p: [number, number, number] = [0, 0, 0];
  p[f.axis] = f.plane + f.sign * lift;
  p[f.uAxis] = u * f.uSign;
  p[f.vAxis] = v;
  return p;
}

// ------------------------------------------------------------------ decals

/** Cells of the decal atlas (4×4), in order: see atlas.ts. */
export const CELL = {
  crackNet: 0,
  crackLong: 1,
  chip: 2,
  spall: 3,
  rust: 4,
  leak: 5,
  damp: 6,
  oil: 7,
  tyre: 8,
  soot: 9,
  grit: 10,
  paint: 11,
  arrow: 12,
  number: 13,
  scratch: 14,
  frost: 15,
} as const;
export type CellName = keyof typeof CELL;

type Anchor = 'any' | 'top' | 'bottom' | 'edge' | 'eye';
interface CellSpec {
  /** Width range in metres and height / width. */
  w: [number, number];
  aspect: number;
  /** Max random rotation on walls (floors turn freely). */
  spin: number;
  anchor: Anchor;
  alpha: [number, number];
}

const SPEC: Record<CellName, CellSpec> = {
  crackNet: { w: [0.7, 1.9], aspect: 1, spin: Math.PI, anchor: 'edge', alpha: [0.55, 0.85] },
  crackLong: { w: [0.8, 2.2], aspect: 1, spin: Math.PI, anchor: 'edge', alpha: [0.55, 0.85] },
  chip: { w: [0.45, 1.2], aspect: 1, spin: Math.PI, anchor: 'edge', alpha: [0.85, 1] },
  spall: { w: [0.4, 0.8], aspect: 1, spin: Math.PI, anchor: 'edge', alpha: [0.8, 1] },
  rust: { w: [0.6, 1.5], aspect: 1.35, spin: 0, anchor: 'top', alpha: [0.5, 0.85] },
  leak: { w: [0.7, 1.7], aspect: 1.4, spin: 0, anchor: 'top', alpha: [0.45, 0.75] },
  damp: { w: [1, 2.5], aspect: 0.7, spin: 0, anchor: 'bottom', alpha: [0.5, 0.8] },
  oil: { w: [0.6, 1.7], aspect: 1, spin: Math.PI, anchor: 'any', alpha: [0.6, 0.85] },
  tyre: { w: [1.6, 2.5], aspect: 0.6, spin: 0, anchor: 'any', alpha: [0.35, 0.65] },
  soot: { w: [0.9, 2.2], aspect: 1, spin: 0.3, anchor: 'any', alpha: [0.35, 0.65] },
  grit: { w: [0.8, 2], aspect: 1, spin: Math.PI, anchor: 'any', alpha: [0.6, 0.9] },
  paint: { w: [0.5, 1.4], aspect: 1, spin: 0.2, anchor: 'any', alpha: [0.45, 0.75] },
  arrow: { w: [0.8, 1.3], aspect: 1, spin: 0, anchor: 'eye', alpha: [0.45, 0.7] },
  number: { w: [0.6, 1.1], aspect: 0.75, spin: 0, anchor: 'eye', alpha: [0.45, 0.7] },
  scratch: { w: [0.6, 1.5], aspect: 0.7, spin: 0.35, anchor: 'any', alpha: [0.4, 0.7] },
  frost: { w: [0.9, 2.5], aspect: 0.6, spin: 0, anchor: 'bottom', alpha: [0.5, 0.85] },
};

type Weights = Partial<Record<CellName, number>>;
const WALL: Record<Ground, Weights> = {
  concrete: { crackNet: 3, crackLong: 4, chip: 3, spall: 2, leak: 4, damp: 4, soot: 1, paint: 1.5, arrow: 0.4, number: 0.4, scratch: 1, rust: 1 },
  asphalt: { crackLong: 1, scratch: 1 },
  metal: { rust: 6, leak: 1.5, soot: 1, paint: 2.5, arrow: 0.3, number: 0.6, scratch: 3 },
  wood: { soot: 1, paint: 1, number: 1, arrow: 0.5, scratch: 4, damp: 1 },
  snow: { frost: 1 },
  sand: { grit: 1 },
  dirt: { grit: 2, damp: 1 },
};
const FLOOR: Record<Ground, Weights> = {
  concrete: { crackNet: 3, crackLong: 3, spall: 1, oil: 2.5, grit: 4, tyre: 1, scratch: 1, arrow: 0.3, soot: 0.5 },
  asphalt: { crackNet: 3, crackLong: 4, oil: 3, tyre: 4, grit: 3, arrow: 0.4, number: 0.3 },
  metal: { oil: 3, scratch: 4, grit: 2, soot: 1, paint: 1 },
  wood: { scratch: 2, grit: 2 },
  snow: { grit: 1 },
  sand: { grit: 1 },
  dirt: { grit: 4, oil: 0.5 },
};
/** Share of the area-based count kept on each family (loose ground hides most marks). */
const DENSITY: Record<Ground, number> = { concrete: 1, asphalt: 1, metal: 0.85, wood: 0.8, snow: 0.18, sand: 0.16, dirt: 0.45 };
/** Snow covers what lies on the ground. */
const SNOW_FLOOR = 0.05;

export interface Decal {
  face: Face;
  cell: CellName;
  /** Centre, size and rotation in face coordinates. */
  u: number;
  v: number;
  w: number;
  h: number;
  rot: number;
  tint: [number, number, number];
  alpha: number;
}

const between = (rng: Rng, a: number, b: number): number => a + (b - a) * rng();

function weighted(rng: Rng, w: Weights): CellName {
  let sum = 0;
  for (const k in w) sum += w[k as CellName] as number;
  let r = rng() * sum;
  for (const k in w) {
    r -= w[k as CellName] as number;
    if (r <= 0) return k as CellName;
  }
  return 'grit';
}

/** Half extents of a rotated w×h rectangle. */
export function halfExtent(w: number, h: number, rot: number): [number, number] {
  const c = Math.abs(Math.cos(rot));
  const s = Math.abs(Math.sin(rot));
  return [(c * w + s * h) / 2, (s * w + c * h) / 2];
}

/** Volume just in front of a face rectangle. */
function inFront(f: Face, u0: number, u1: number, v0: number, v1: number): [number, number, number, number, number, number] {
  // from just behind the plane: flush decorations (lamps, mouths) must not be painted over
  const a = facePoint(f, u0, v0, -0.001);
  const b = facePoint(f, u1, v1, 0.035);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])];
}

/** `skip`: boxes whose faces are not flat (dressed with a model), left without decals. */
export function planDecals(map: MapDef, cap: number, skip?: (b: MapBox) => boolean): Decal[] {
  const rng = mulberry32(hashString(`${map.id}:decals`));
  const index = visibleBoxes(map);
  const faces = skip ? exposedFaces(map).filter((f) => !skip(map.boxes[f.box] as MapBox)) : exposedFaces(map);
  const cumulative: number[] = [];
  let area = 0;
  for (const f of faces) {
    area += (f.u1 - f.u0) * (f.v1 - f.v0) * (f.axis === 1 && f.kind === 'snow' ? SNOW_FLOOR : DENSITY[f.kind]);
    cumulative.push(area);
  }
  const want = Math.min(cap, Math.round(area / 7.5));
  const out: Decal[] = [];
  const perFace = new Map<Face, Decal[]>();
  const theme = map.theme.weather;
  for (let attempt = 0; attempt < want * 5 && out.length < want; attempt++) {
    const r = rng() * area;
    let lo = 0;
    let hi = faces.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if ((cumulative[m] as number) < r) lo = m + 1;
      else hi = m;
    }
    const f = faces[lo] as Face;
    const floor = f.axis === 1;
    let weights = (floor ? FLOOR : WALL)[f.kind];
    if (!floor && theme === 'snow') weights = { ...weights, frost: 9, damp: 0 };
    // nothing stays damp in the desert
    if (theme === 'dust' && !floor) weights = { ...weights, damp: 0, leak: 1.5 };
    if (theme === 'rain' && !floor) weights = { ...weights, leak: 5, damp: 4 };
    const cell = weighted(rng, weights);
    const s = SPEC[cell];
    let w = between(rng, s.w[0], s.w[1]);
    let h = w * s.aspect;
    let rot = floor ? (cell === 'tyre' || cell === 'arrow' || cell === 'number' ? Math.floor(rng() * 4) * (Math.PI / 2) + between(rng, -0.15, 0.15) : rng() * Math.PI * 2) : between(rng, -s.spin, s.spin);
    if (!floor && s.anchor === 'eye') rot = 0;
    let [ex, ey] = halfExtent(w, h, rot);
    const fit = Math.min(1, (f.u1 - f.u0) / (2 * ex), (f.v1 - f.v0) / (2 * ey));
    w *= fit;
    h *= fit;
    ex *= fit;
    ey *= fit;
    if (Math.max(w, h) < 0.4) continue;
    let u = between(rng, f.u0 + ex, f.u1 - ex);
    let v = between(rng, f.v0 + ey, f.v1 - ey);
    if (s.anchor === 'edge' && rng() < 0.65) {
      if (rng() < 0.6 || floor) u = rng() < 0.5 ? f.u0 + ex : f.u1 - ex;
      if (rng() < 0.6 || floor) v = rng() < 0.5 ? f.v0 + ey : f.v1 - ey;
    }
    if (!floor) {
      // the wall starts where the ground in front of it ends
      const p = facePoint(f, u, v, 0.1);
      const ground = index.floorAt(p[0], p[2], v);
      const base = ground > -Infinity ? Math.max(f.v0, ground) : f.v0;
      if (s.anchor === 'bottom') v = base + ey;
      else if (s.anchor === 'top') v = f.v1 - ey;
      else if (s.anchor === 'eye') v = base + between(rng, 1.1, 1.8);
      else v = Math.max(v, base + ey);
      if (v + ey > f.v1 + 1e-6 || v - ey < base - 1e-6) continue;
    }
    if (index.overlaps(...inFront(f, u - ex + 0.004, u + ex - 0.004, v - ey + 0.004, v + ey - 0.004), f.box)) continue;
    let near = perFace.get(f);
    if (!near) perFace.set(f, (near = []));
    if (near.some((d) => Math.hypot(d.u - u, d.v - v) < 0.42 * (Math.max(d.w, d.h) + Math.max(w, h)))) continue;
    const k = between(rng, 0.82, 1.12);
    const warm = between(rng, -0.05, 0.05);
    const d: Decal = { face: f, cell, u, v, w, h, rot, tint: [k * (1 + warm), k, k * (1 - warm)], alpha: between(rng, s.alpha[0], s.alpha[1]) };
    near.push(d);
    out.push(d);
  }
  return out;
}

// ------------------------------------------------------------------ keep-out and wall bases

/** Spawns and objective centres stay clear. */
export function nearKeepOut(map: MapDef, x: number, y: number, z: number, spawnR: number, objR: number): boolean {
  for (const s of map.spawns) if (Math.abs(s.pos.y - y) < 1.5 && Math.hypot(s.pos.x - x, s.pos.z - z) < spawnR) return true;
  const o = map.objectives;
  for (const list of [o.domination, o.hardpoints, o.bombSites])
    for (const p of list) if (Math.abs(p.pos.y - y) < 1.5 && Math.hypot(p.pos.x - x, p.pos.z - z) < objR) return true;
  return false;
}

/** A point at the foot of a wall: on the floor, `out` metres from the face, `along` it. */
export interface BasePoint {
  x: number;
  y: number;
  z: number;
  /** Unit vector along the wall. */
  tx: number;
  tz: number;
  /** Wall normal. */
  nx: number;
  nz: number;
}

/** Feet of walls (and of anything solid) standing on a walkable floor, sampled by length. */
function wallBase(map: MapDef, index: BoxIndex, faces: readonly Face[], rng: Rng, out: number): BasePoint | null {
  const f = faces[Math.floor(rng() * faces.length)] as Face;
  const u = between(rng, f.u0, f.u1);
  const p = facePoint(f, u, f.v0, out);
  const b = map.boxes[f.box] as MapBox;
  const y = index.floorAt(p[0], p[2], b.max.y - 0.3);
  if (y === -Infinity || y < b.min.y - 0.05 || y > 6) return null;
  const n: [number, number] = f.axis === 0 ? [f.sign, 0] : [0, f.sign];
  return { x: p[0], y, z: p[2], tx: f.axis === 0 ? 0 : 1, tz: f.axis === 0 ? 1 : 0, nx: n[0], nz: n[1] };
}

/** Wall faces long enough to gather things, repeated by length. */
function baseFaces(map: MapDef): Face[] {
  const out: Face[] = [];
  for (const f of exposedFaces(map)) {
    if (f.axis === 1) continue;
    for (let n = Math.ceil((f.u1 - f.u0) / 2); n > 0; n--) out.push(f);
  }
  return out;
}

/** Whether a footprint of radius r and height h rests on its floor without touching anything. */
export function freeSpot(index: BoxIndex, x: number, y: number, z: number, r: number, h: number): boolean {
  if (index.overlaps(x - r, y + 0.004, z - r, x + r, y + h, z + r)) return false;
  for (const [dx, dz] of [
    [-r, -r],
    [r, -r],
    [-r, r],
    [r, r],
  ] as const) {
    if (Math.abs(index.floorAt(x + dx, z + dz, y + 0.02) - y) > 0.025) return false;
  }
  return true;
}

// ------------------------------------------------------------------ debris

export type DebrisKind = 'rock' | 'brick' | 'plank' | 'paper' | 'can' | 'casing' | 'cable' | 'leaf' | 'scrap';

/** Tallest a piece may stand above its floor (never looks like cover). */
export const DEBRIS_MAX_HEIGHT = 0.12;

export interface DebrisPiece {
  kind: DebrisKind;
  x: number;
  /** Floor under the piece. */
  y: number;
  z: number;
  yaw: number;
  size: number;
  /** 0..1 variation for shape and colour. */
  seed: number;
}

/** Horizontal radius of a piece for its size. */
export const DEBRIS_RADIUS: Record<DebrisKind, (s: number) => number> = {
  rock: (s) => s * 0.6,
  brick: () => 0.13,
  plank: (s) => s / 2,
  paper: () => 0.18,
  can: () => 0.07,
  casing: () => 0.03,
  cable: (s) => s / 2 + 0.03,
  leaf: () => 0.05,
  scrap: (s) => s * 0.6,
};

export function planDebris(map: MapDef, mix: Partial<Record<DebrisKind, number>>, clusters: number): DebrisPiece[] {
  const rng = mulberry32(hashString(`${map.id}:debris`));
  const index = solidBoxes(map);
  const faces = baseFaces(map);
  const out: DebrisPiece[] = [];
  if (!faces.length) return out;
  const kinds = Object.keys(mix) as DebrisKind[];
  const total = kinds.reduce((a, k) => a + (mix[k] as number), 0);
  const pick = (): DebrisKind => {
    let r = rng() * total;
    for (const k of kinds) if ((r -= mix[k] as number) <= 0) return k;
    return kinds[0] as DebrisKind;
  };
  for (let attempt = 0, placed = 0; attempt < clusters * 6 && placed < clusters; attempt++) {
    const c = wallBase(map, index, faces, rng, 0.14);
    if (!c || nearKeepOut(map, c.x, c.y, c.z, 1, 1.5)) continue;
    // one main kind with a few small stones around it
    const main = pick();
    const n = main === 'plank' || main === 'cable' ? 2 : main === 'paper' ? 3 : 4 + Math.floor(rng() * 7);
    let any = false;
    for (let i = 0; i < n + 4; i++) {
      const kind = i < n ? main : rng() < 0.6 ? 'rock' : pick();
      const size =
        kind === 'rock' ? 0.03 + rng() * rng() * 0.12 : kind === 'plank' ? 0.4 + rng() * 0.6 : kind === 'cable' ? 0.3 + rng() * 0.25 : kind === 'scrap' ? 0.08 + rng() * 0.14 : 1;
      const along = (rng() - 0.5) * (rng() < 0.3 ? 2 : 0.9);
      const off = rng() * rng() * 0.45 - 0.08;
      // long things lie along the wall
      const yaw = kind === 'plank' ? Math.atan2(c.tx, c.tz) + (rng() - 0.5) * 0.35 : rng() * Math.PI * 2;
      const r = DEBRIS_RADIUS[kind](size);
      const x = c.x + c.tx * along + c.nx * (off + (kind === 'plank' || kind === 'cable' ? Math.max(0, r * 0.4 - 0.05) : 0));
      const z = c.z + c.tz * along + c.nz * (off + (kind === 'plank' || kind === 'cable' ? Math.max(0, r * 0.4 - 0.05) : 0));
      // planks only need their own narrow strip
      if (kind === 'plank') {
        const sx = Math.sin(yaw) * (size / 2);
        const sz = Math.cos(yaw) * (size / 2);
        if (![-1, 0, 1].every((e) => freeSpot(index, x + sx * e, c.y, z + sz * e, 0.06, DEBRIS_MAX_HEIGHT))) continue;
      } else if (!freeSpot(index, x, c.y, z, r, DEBRIS_MAX_HEIGHT)) continue;
      out.push({ kind, x, y: c.y, z, yaw, size, seed: rng() });
      any = true;
    }
    if (any) placed++;
  }
  return out;
}

/** Tallest rubble heap: ankle height, never cover. */
export const PILE_MAX_HEIGHT = 0.3;
/** Half length along the wall and depth of a heap. */
const PILE_HALF = 0.95;
const PILE_DEPTH = 0.8;

export interface Pile {
  x: number;
  y: number;
  z: number;
  /** Turn that takes local +z to the wall normal. */
  yaw: number;
  seed: number;
}

/** Heaps of rubble against walls, away from spawns, objectives, doors and each other. Their origin is on the wall. */
export function planPiles(map: MapDef, count: number): Pile[] {
  const rng = mulberry32(hashString(`${map.id}:piles`));
  const index = solidBoxes(map);
  // only things that crumble: masonry walls, not crates, fences or containers
  const crumbles = (f: Face): boolean => {
    const b = map.boxes[f.box] as MapBox;
    const p = map.materials[b.material]?.pattern;
    return (p === 'concrete' || p === 'brick') && !/^cover_|planter/.test(b.tag ?? '') && f.u1 - f.u0 > 2 * PILE_HALF && f.v1 - f.v0 > 1.8;
  };
  const faces = baseFaces(map).filter(crumbles);
  const out: Pile[] = [];
  if (!faces.length) return out;
  for (let attempt = 0; attempt < count * 30 && out.length < count; attempt++) {
    const c = wallBase(map, index, faces, rng, 0);
    if (!c || nearKeepOut(map, c.x, c.y, c.z, 2.5, 3) || out.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 6)) continue;
    const r = 0.2;
    let free = true;
    for (let u = -PILE_HALF + r; free && u <= PILE_HALF - r + 1e-6; u += 0.25)
      for (let d = r + 0.01; free && d <= PILE_DEPTH; d += 0.25) free = freeSpot(index, c.x + c.tx * u + c.nx * d, c.y, c.z + c.tz * u + c.nz * d, r, 1);
    if (free) out.push({ x: c.x, y: c.y, z: c.z, yaw: Math.atan2(c.nx, c.nz), seed: rng() });
  }
  return out;
}

// ------------------------------------------------------------------ vegetation

/** Tallest plant (nobody can hide in it). */
export const PLANT_MAX_HEIGHT = 0.45;

export interface PlantMix {
  /** Atlas species with repeat = weight. */
  species: readonly number[];
  /** Clumps at wall feet and clumps in open ground. */
  wall: number;
  open: number;
  /** Ground families where open clumps grow. */
  on: readonly Ground[];
  /** Box materials whose top is soil (planters). */
  beds?: readonly string[];
  height: [number, number];
}

export interface Plant {
  x: number;
  y: number;
  z: number;
  height: number;
  width: number;
  species: number;
  yaw: number;
  seed: number;
}

export function planPlants(map: MapDef, mix: PlantMix, scale = 1): Plant[] {
  const rng = mulberry32(hashString(`${map.id}:plants`));
  const index = solidBoxes(map);
  const out: Plant[] = [];
  const clump = (x: number, y: number, z: number, n: number, spread: number, tx: number, tz: number): boolean => {
    const species = mix.species[Math.floor(rng() * mix.species.length)] as number;
    let any = false;
    for (let i = 0; i < n; i++) {
      const height = Math.min(PLANT_MAX_HEIGHT, between(rng, mix.height[0], mix.height[1]) * (i ? 0.75 : 1));
      const width = height * between(rng, 1, 1.5);
      const a = (rng() - 0.5) * spread * 2;
      const b = (rng() - 0.5) * spread * 0.5;
      const px = x + tx * a - tz * b;
      const pz = z + tz * a + tx * b;
      if (nearKeepOut(map, px, y, pz, 1, 1.6) || !freeSpot(index, px, y, pz, 0.04, height)) continue;
      out.push({ x: px, y, z: pz, height, width, species, yaw: rng() * Math.PI, seed: rng() });
      any = true;
    }
    return any;
  };

  const faces = baseFaces(map);
  const walls = Math.round(mix.wall * scale);
  for (let attempt = 0, placed = 0; faces.length && attempt < walls * 6 && placed < walls; attempt++) {
    const c = wallBase(map, index, faces, rng, 0.09);
    if (!c) continue;
    const under = map.boxes.find((b) => b.visible !== false && Math.abs(b.max.y - c.y) < 0.01 && c.x >= b.min.x && c.x <= b.max.x && c.z >= b.min.z && c.z <= b.max.z);
    const kind = under ? groundKind(map, under) : null;
    // nothing grows out of steel plate
    if (!kind || kind === 'metal' || kind === 'wood') continue;
    if (clump(c.x, c.y, c.z, 1 + Math.floor(rng() * 4), 0.35, c.tx, c.tz)) placed++;
  }

  const floors = exposedFaces(map).filter((f) => f.axis === 1 && mix.on.includes(f.kind));
  const cumulative: number[] = [];
  let area = 0;
  for (const f of floors) cumulative.push((area += (f.u1 - f.u0) * (f.v1 - f.v0)));
  const open = Math.round(mix.open * scale);
  for (let attempt = 0, placed = 0; floors.length && attempt < open * 6 && placed < open; attempt++) {
    const r = rng() * area;
    const f = floors[cumulative.findIndex((c) => c >= r)] ?? (floors[0] as Face);
    const x = between(rng, f.u0, f.u1);
    const z = between(rng, f.v0, f.v1);
    const a = rng() * Math.PI;
    if (clump(x, f.plane, z, 1 + Math.floor(rng() * 3), 0.3, Math.cos(a), Math.sin(a))) placed++;
  }

  for (const b of map.boxes) {
    if (b.visible === false || !mix.beds?.includes(b.material)) continue;
    const n = Math.min(40, Math.round((b.max.x - b.min.x) * (b.max.z - b.min.z) * 3.5 * scale));
    for (let i = 0; i < n; i++) clump(between(rng, b.min.x + 0.12, b.max.x - 0.12), b.max.y, between(rng, b.min.z + 0.12, b.max.z - 0.12), 1, 0.05, 1, 0);
  }
  return out;
}
