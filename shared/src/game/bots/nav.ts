/**
 * Bot navigation graph built from a MapDef (static boxes only), cached per MapDef object.
 *
 *  - Nodes: walkable surfaces sampled on a NAV_CELL grid (several levels per cell: upper floors,
 *    catwalks, tunnels), each with ≥ 1.75 m headroom for the standing hull.
 *  - Edges to the 8 neighbour cells: 'walk' (sampled traversal: every rise ≤ STEP_HEIGHT, no gaps,
 *    hull clear — handles stairs and ramps), 'mantle' (rise ≤ MANTLE_MAX_HEIGHT, cardinal only) and
 *    'drop' (one-way, ≤ NAV_MAX_DROP).
 *  - Cover nodes: a ≥ 1 m high obstacle right next to the node (bitmask of the 4 cardinal sides).
 *  - A* (binary heap, typed arrays) with optional avoidance areas (flanking) and path smoothing.
 */
import type { Vec3 } from '../../types/math';
import type { MapDef } from '../../types/map';
import { MANTLE_MAX_HEIGHT, STEP_HEIGHT } from '../../constants/index';
import { CollisionWorld } from '../../sim/collision';

export const NAV_CELL = 1.5;
export const NAV_MAX_DROP = 3.0;
const HULL_R = 0.3;
const HULL_H = 1.75;
const SAMPLE_STEP = 0.3;
/** Short step-downs (stair sides, curbs) are part of normal walking; larger ones are drop edges. */
const WALK_MAX_STEP_DOWN = 1.0;

export const EDGE_WALK = 0;
export const EDGE_MANTLE = 1;
export const EDGE_DROP = 2;

export interface NavGraph {
  mapId: string;
  count: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Bitmask of sides with ≥ 1 m cover: 1 +X, 2 −X, 4 +Z, 8 −Z. */
  cover: Uint8Array;
  edgeStart: Int32Array;
  edgeTo: Int32Array;
  edgeCost: Float32Array;
  edgeKind: Uint8Array;
  /** Grid lookup. */
  ox: number;
  oz: number;
  nx: number;
  nz: number;
  cellStart: Int32Array;
  cellNodes: Int32Array;
  /** Indices of cover nodes. */
  coverNodes: Int32Array;
  world: CollisionWorld;
  buildMs: number;
}

const cache = new WeakMap<MapDef, NavGraph>();

const perf = (globalThis as unknown as { performance?: { now(): number } }).performance;
function clockMs(): number {
  return perf ? perf.now() : 0;
}

export function getNavGraph(map: MapDef): NavGraph {
  let g = cache.get(map);
  if (!g) {
    g = buildNavGraph(map);
    cache.set(map, g);
  }
  return g;
}

const _min: Vec3 = { x: 0, y: 0, z: 0 };
const _max: Vec3 = { x: 0, y: 0, z: 0 };

function hullClear(w: CollisionWorld, x: number, y: number, z: number, h = HULL_H): boolean {
  _min.x = x - HULL_R;
  // Obstacles lower than STEP_HEIGHT are stepped over by the movement code (stairs, curbs).
  _min.y = y + STEP_HEIGHT + 0.03;
  _min.z = z - HULL_R;
  _max.x = x + HULL_R;
  _max.y = y + h;
  _max.z = z + HULL_R;
  return !w.overlapsAABB(_min, _max, 'move');
}

/** Sampled walk test a→b: every rise ≤ STEP_HEIGHT, short step-downs ≤ WALK_MAX_STEP_DOWN, hull clear. */
export function walkable(w: CollisionWorld, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.sqrt(dx * dx + dz * dz);
  const n = Math.max(1, Math.ceil(len / SAMPLE_STEP));
  let prevY = ay;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const x = ax + dx * t;
    const z = az + dz * t;
    const h = w.groundHeight(x, z, prevY + STEP_HEIGHT + 0.02, 0.25);
    if (!Number.isFinite(h) || h < prevY - WALK_MAX_STEP_DOWN) return false;
    if (!hullClear(w, x, h, z)) return false;
    prevY = h;
  }
  return Math.abs(prevY - by) <= STEP_HEIGHT;
}

function mantleable(w: CollisionWorld, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const rise = by - ay;
  if (rise <= STEP_HEIGHT || rise > MANTLE_MAX_HEIGHT + 0.02) return false;
  // Room to rise above the start and to move across at the top height.
  if (!hullClear(w, ax, by + 0.02, az, 1.3)) return false;
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.sqrt(dx * dx + dz * dz);
  const n = Math.max(1, Math.ceil(len / SAMPLE_STEP));
  let sawObstacle = false;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const x = ax + dx * t;
    const z = az + dz * t;
    const h = w.groundHeight(x, z, by + 0.1, 0.2);
    if (Number.isFinite(h) && h > ay + STEP_HEIGHT) sawObstacle = true;
    if (!hullClear(w, x, Math.max(by, Number.isFinite(h) ? h : by), z, 1.3)) return false;
  }
  return sawObstacle;
}

function droppable(w: CollisionWorld, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const fall = ay - by;
  if (fall <= STEP_HEIGHT || fall > NAV_MAX_DROP) return false;
  // Walk out at the top level until the ground disappears, then a clear column down to b.
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.sqrt(dx * dx + dz * dz);
  const n = Math.max(1, Math.ceil(len / SAMPLE_STEP));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const x = ax + dx * t;
    const z = az + dz * t;
    if (!hullClear(w, x, ay, z)) return false;
  }
  _min.x = bx - HULL_R;
  _min.y = by + 0.04;
  _min.z = bz - HULL_R;
  _max.x = bx + HULL_R;
  _max.y = ay + HULL_H;
  _max.z = bz + HULL_R;
  return !w.overlapsAABB(_min, _max, 'move');
}

export function buildNavGraph(map: MapDef): NavGraph {
  const t0 = clockMs();
  const w = new CollisionWorld(map.boxes);
  const b = map.bounds;
  const ox = b.min.x + 0.5;
  const oz = b.min.z + 0.5;
  const nx = Math.max(1, Math.floor((b.max.x - 0.5 - ox) / NAV_CELL) + 1);
  const nz = Math.max(1, Math.floor((b.max.z - 0.5 - oz) / NAV_CELL) + 1);
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const cellLists: number[][] = [];
  const offs: Array<[number, number]> = [
    [0, 0],
    [0.45, 0],
    [-0.45, 0],
    [0, 0.45],
    [0, -0.45],
    [0.45, 0.45],
    [-0.45, -0.45],
    [0.45, -0.45],
    [-0.45, 0.45],
  ];
  const minY = b.min.y + 0.5;
  for (let cz = 0; cz < nz; cz++) {
    for (let cx = 0; cx < nx; cx++) {
      const list: number[] = [];
      const cxw = ox + cx * NAV_CELL;
      const czw = oz + cz * NAV_CELL;
      const levels: number[] = [];
      for (const [dx, dz] of offs) {
        const x = cxw + dx;
        const z = czw + dz;
        let fromY = b.max.y;
        for (let guard = 0; guard < 12; guard++) {
          const h = w.groundHeight(x, z, fromY, 0.25);
          if (!Number.isFinite(h) || h < minY) break;
          if (hullClear(w, x, h, z) && !levels.some((l) => Math.abs(l - h) < 0.6)) {
            levels.push(h);
            list.push(xs.length);
            xs.push(x);
            ys.push(h);
            zs.push(z);
          }
          fromY = h - 1.0;
        }
      }
      cellLists.push(list);
    }
  }
  const count = xs.length;
  const cellStart = new Int32Array(nx * nz + 1);
  const cellNodesArr: number[] = [];
  for (let i = 0; i < nx * nz; i++) {
    cellStart[i] = cellNodesArr.length;
    for (const n of cellLists[i] ?? []) cellNodesArr.push(n);
  }
  cellStart[nx * nz] = cellNodesArr.length;
  // Cell of each node.
  const nodeCell = new Int32Array(count);
  for (let c = 0; c < nx * nz; c++) for (const n of cellLists[c] ?? []) nodeCell[n] = c;

  const eStart: number[] = [];
  const eTo: number[] = [];
  const eCost: number[] = [];
  const eKind: number[] = [];
  for (let i = 0; i < count; i++) {
    eStart.push(eTo.length);
    const c = nodeCell[i] as number;
    const cx = c % nx;
    const cz = (c / nx) | 0;
    const ax = xs[i] as number;
    const ay = ys[i] as number;
    const az = zs[i] as number;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const qx = cx + dx;
        const qz = cz + dz;
        if (qx < 0 || qz < 0 || qx >= nx || qz >= nz) continue;
        const list = cellLists[qz * nx + qx] ?? [];
        for (const j of list) {
          if (j === i) continue;
          const bx = xs[j] as number;
          const by = ys[j] as number;
          const bz = zs[j] as number;
          const dy = by - ay;
          if (dy > 3 || dy < -NAV_MAX_DROP - 0.05) continue;
          const hd = Math.hypot(bx - ax, bz - az);
          if (hd < 0.05) continue;
          const d3 = Math.sqrt(hd * hd + dy * dy);
          if (walkable(w, ax, ay, az, bx, by, bz)) {
            eTo.push(j);
            eCost.push(d3);
            eKind.push(EDGE_WALK);
          } else if (dx === 0 || dz === 0) {
            if (dy > STEP_HEIGHT && mantleable(w, ax, ay, az, bx, by, bz)) {
              eTo.push(j);
              eCost.push(d3 * 1.6 + 0.5);
              eKind.push(EDGE_MANTLE);
            } else if (dy < -STEP_HEIGHT && droppable(w, ax, ay, az, bx, by, bz)) {
              eTo.push(j);
              eCost.push(d3 * 1.2);
              eKind.push(EDGE_DROP);
            }
          }
        }
      }
    }
  }
  eStart.push(eTo.length);

  // Cover
  const cover = new Uint8Array(count);
  const coverList: number[] = [];
  const sides: Array<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 2],
    [0, 1, 4],
    [0, -1, 8],
  ];
  for (let i = 0; i < count; i++) {
    const x = xs[i] as number;
    const y = ys[i] as number;
    const z = zs[i] as number;
    let m = 0;
    for (const [sx, sz, bit] of sides) {
      _min.x = x + sx * 0.75 - 0.08;
      _max.x = x + sx * 0.75 + 0.08;
      _min.z = z + sz * 0.75 - 0.08;
      _max.z = z + sz * 0.75 + 0.08;
      _min.y = y + 0.5;
      _max.y = y + 1.0;
      if (w.overlapsAABB(_min, _max, 'move')) m |= bit;
    }
    cover[i] = m;
    if (m) coverList.push(i);
  }
  const t1 = clockMs();
  return {
    mapId: map.id,
    count,
    x: Float32Array.from(xs),
    y: Float32Array.from(ys),
    z: Float32Array.from(zs),
    cover,
    edgeStart: Int32Array.from(eStart),
    edgeTo: Int32Array.from(eTo),
    edgeCost: Float32Array.from(eCost),
    edgeKind: Uint8Array.from(eKind),
    ox,
    oz,
    nx,
    nz,
    cellStart,
    cellNodes: Int32Array.from(cellNodesArr),
    coverNodes: Int32Array.from(coverList),
    world: w,
    buildMs: t1 - t0,
  };
}

export function nodePos(g: NavGraph, i: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
  out.x = g.x[i] as number;
  out.y = g.y[i] as number;
  out.z = g.z[i] as number;
  return out;
}

/** Nearest node to a feet position (prefers the same level), or -1. */
export function nearestNode(g: NavGraph, p: Vec3, maxRing = 3): number {
  const cx = Math.round((p.x - g.ox) / NAV_CELL);
  const cz = Math.round((p.z - g.oz) / NAV_CELL);
  let best = -1;
  let bestD = Infinity;
  for (let ring = 0; ring <= maxRing; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const qx = cx + dx;
        const qz = cz + dz;
        if (qx < 0 || qz < 0 || qx >= g.nx || qz >= g.nz) continue;
        const c = qz * g.nx + qx;
        for (let k = g.cellStart[c] as number; k < (g.cellStart[c + 1] as number); k++) {
          const n = g.cellNodes[k] as number;
          const ddx = (g.x[n] as number) - p.x;
          const ddz = (g.z[n] as number) - p.z;
          const ddy = (g.y[n] as number) - p.y;
          if (ddy > 1.3 || ddy < -2.6) continue;
          const d = ddx * ddx + ddz * ddz + ddy * ddy * 4;
          if (d < bestD) {
            bestD = d;
            best = n;
          }
        }
      }
    }
    if (best >= 0 && ring >= 1) break;
  }
  return best;
}

export interface AvoidArea {
  pos: Vec3;
  radius: number;
  /** Extra cost per metre inside. */
  cost: number;
}

// A* scratch (single-threaded, reused).
let gScore = new Float32Array(0);
let fScore = new Float32Array(0);
let cameFrom = new Int32Array(0);
let stamp = new Uint32Array(0);
let closed = new Uint32Array(0);
let curStamp = 1;
let heap = new Int32Array(0);

function ensure(n: number): void {
  if (gScore.length >= n) return;
  gScore = new Float32Array(n);
  fScore = new Float32Array(n);
  cameFrom = new Int32Array(n);
  stamp = new Uint32Array(n);
  closed = new Uint32Array(n);
  heap = new Int32Array(n * 2 + 16);
}

/** A* from node `from` to node `to`. Returns node list (including both ends) or null. */
export function findPath(g: NavGraph, from: number, to: number, avoid?: readonly AvoidArea[], maxIter = 20000): number[] | null {
  if (from < 0 || to < 0) return null;
  if (from === to) return [from];
  ensure(g.count);
  curStamp++;
  if (curStamp > 0xfffffff0) {
    stamp.fill(0);
    closed.fill(0);
    curStamp = 1;
  }
  const S = curStamp;
  const tx = g.x[to] as number;
  const ty = g.y[to] as number;
  const tz = g.z[to] as number;
  const h = (n: number): number => {
    const dx = (g.x[n] as number) - tx;
    const dy = (g.y[n] as number) - ty;
    const dz = (g.z[n] as number) - tz;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };
  let size = 0;
  const push = (n: number): void => {
    let i = size++;
    if (size > heap.length) {
      const nh = new Int32Array(heap.length * 2);
      nh.set(heap);
      heap = nh;
    }
    heap[i] = n;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((fScore[heap[p] as number] as number) <= (fScore[n] as number)) break;
      heap[i] = heap[p] as number;
      i = p;
    }
    heap[i] = n;
  };
  const pop = (): number => {
    const top = heap[0] as number;
    const last = heap[--size] as number;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      if (l >= size) break;
      const r = l + 1;
      const c = r < size && (fScore[heap[r] as number] as number) < (fScore[heap[l] as number] as number) ? r : l;
      if ((fScore[heap[c] as number] as number) >= (fScore[last] as number)) break;
      heap[i] = heap[c] as number;
      i = c;
    }
    if (size > 0) heap[i] = last;
    return top;
  };
  stamp[from] = S;
  gScore[from] = 0;
  fScore[from] = h(from);
  cameFrom[from] = -1;
  push(from);
  let iter = 0;
  while (size > 0 && iter++ < maxIter) {
    const cur = pop();
    if (closed[cur] === S) continue;
    closed[cur] = S;
    if (cur === to) {
      const out: number[] = [];
      let n = cur;
      while (n >= 0) {
        out.push(n);
        n = cameFrom[n] as number;
      }
      out.reverse();
      return out;
    }
    const gc = gScore[cur] as number;
    for (let k = g.edgeStart[cur] as number; k < (g.edgeStart[cur + 1] as number); k++) {
      const nb = g.edgeTo[k] as number;
      if (closed[nb] === S) continue;
      let cost = g.edgeCost[k] as number;
      if (avoid) {
        for (const a of avoid) {
          const dx = (g.x[nb] as number) - a.pos.x;
          const dz = (g.z[nb] as number) - a.pos.z;
          if (dx * dx + dz * dz < a.radius * a.radius) cost += a.cost * (g.edgeCost[k] as number);
        }
      }
      const ng = gc + cost;
      if (stamp[nb] !== S || ng < (gScore[nb] as number)) {
        stamp[nb] = S;
        gScore[nb] = ng;
        fScore[nb] = ng + h(nb);
        cameFrom[nb] = cur;
        push(nb);
      }
    }
  }
  return null;
}

/** Edge kind between consecutive path nodes (−1 if none). */
export function edgeKindBetween(g: NavGraph, a: number, b: number): number {
  for (let k = g.edgeStart[a] as number; k < (g.edgeStart[a + 1] as number); k++) if (g.edgeTo[k] === b) return g.edgeKind[k] as number;
  return -1;
}

/** String-pull smoothing: skip intermediate nodes when a direct walk is possible (walk edges only). */
export function smoothPath(g: NavGraph, path: number[], maxTests = 24): number[] {
  if (path.length <= 2) return path;
  const out: number[] = [path[0] as number];
  let i = 0;
  let tests = 0;
  while (i < path.length - 1) {
    let j = Math.min(path.length - 1, i + 6);
    let advanced = false;
    while (j > i + 1 && tests < maxTests) {
      // only across walk edges
      let allWalk = true;
      for (let k = i; k < j; k++) if (edgeKindBetween(g, path[k] as number, path[k + 1] as number) !== EDGE_WALK) allWalk = false;
      if (allWalk) {
        tests++;
        const a = path[i] as number;
        const b = path[j] as number;
        if (walkable(g.world, g.x[a] as number, g.y[a] as number, g.z[a] as number, g.x[b] as number, g.y[b] as number, g.z[b] as number)) {
          out.push(b);
          i = j;
          advanced = true;
          break;
        }
      }
      j--;
    }
    if (!advanced) {
      i++;
      out.push(path[i] as number);
    }
  }
  return out;
}

/** Nodes reachable from `start` (directed BFS). */
export function reachableFrom(g: NavGraph, start: number): Uint8Array {
  const seen = new Uint8Array(g.count);
  if (start < 0) return seen;
  const q: number[] = [start];
  seen[start] = 1;
  while (q.length) {
    const n = q.pop() as number;
    for (let k = g.edgeStart[n] as number; k < (g.edgeStart[n + 1] as number); k++) {
      const nb = g.edgeTo[k] as number;
      if (!seen[nb]) {
        seen[nb] = 1;
        q.push(nb);
      }
    }
  }
  return seen;
}

/** Random node (uniform) using a [0,1) value. */
export function nodeAt(g: NavGraph, u: number): number {
  return Math.min(g.count - 1, Math.floor(u * g.count));
}
