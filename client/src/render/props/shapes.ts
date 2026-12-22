/**
 * Small geometric helpers on top of GeoBatch used by prop / entity generators (build time only).
 */
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { GeoBatch, PartOpts } from '../geo';
import { tr, under } from '../geo';

/**
 * Matrix whose local +Y axis goes from a to b (length NOT applied), centred at the midpoint.
 * Returned `len` is the distance a→b. Rows of a Babylon matrix are the images of the basis vectors.
 */
export function alignY(ax: number, ay: number, az: number, bx: number, by: number, bz: number): { m: Matrix; len: number } {
  let dx = bx - ax;
  let dy = by - ay;
  let dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 1e-6;
  dx /= len;
  dy /= len;
  dz /= len;
  // reference not parallel to d
  let rx = 0,
    ry = 0,
    rz = 1;
  if (Math.abs(dz) > 0.98) {
    rx = 1;
    rz = 0;
  }
  // X' = normalize(d × ref)
  let xx = dy * rz - dz * ry;
  let xy = dz * rx - dx * rz;
  let xz = dx * ry - dy * rx;
  const xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl;
  xy /= xl;
  xz /= xl;
  // Z' = X' × d
  const zx = xy * dz - xz * dy;
  const zy = xz * dx - xx * dz;
  const zz = xx * dy - xy * dx;
  const m = Matrix.FromValues(xx, xy, xz, 0, dx, dy, dz, 0, zx, zy, zz, 0, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, 1);
  return { m, len };
}

/** Square-section bar between two local points (under parent matrix). */
export function strut(g: GeoBatch, parent: Matrix, a: readonly [number, number, number], b: readonly [number, number, number], t: number, o?: PartOpts): void {
  const { m, len } = alignY(a[0], a[1], a[2], b[0], b[1], b[2]);
  g.box(under(parent, m), t, len, t, o);
}

/** Round rod between two local points. */
export function rod(g: GeoBatch, parent: Matrix, a: readonly [number, number, number], b: readonly [number, number, number], d: number, tess = 8, o?: PartOpts): void {
  const { m, len } = alignY(a[0], a[1], a[2], b[0], b[1], b[2]);
  g.cyl(under(parent, m), d, d, len, tess, o);
}

/** Flat ring made of box segments lying on local XZ at height y. */
export function flatRing(g: GeoBatch, parent: Matrix, y: number, radius: number, width: number, thick: number, segs: number, o?: PartOpts): void {
  const segLen = ((2 * Math.PI * radius) / segs) * 1.04;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.sin(a) * radius;
    const z = Math.cos(a) * radius;
    g.box(under(parent, tr(x, y, z, 0, a, 0)), segLen, thick, width, o);
  }
}

/** Box with its BASE at local (x, y, z) (instead of centred). */
export function boxOn(g: GeoBatch, parent: Matrix, x: number, y: number, z: number, sx: number, sy: number, sz: number, o?: PartOpts, ry = 0): void {
  g.box(under(parent, tr(x, y + sy / 2, z, 0, ry, 0)), sx, sy, sz, o);
}

/** 4-legged frame/table legs helper: legs at ±hx, ±hz from y0 to y1. */
export function legs(g: GeoBatch, parent: Matrix, hx: number, hz: number, y0: number, y1: number, t: number, o?: PartOpts): void {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) g.box(under(parent, tr(sx * hx, (y0 + y1) / 2, sz * hz)), t, y1 - y0, t, o);
}

/** Lattice truss column (square section) from y0 to y1 with X braces every `step`. */
export function lattice(g: GeoBatch, parent: Matrix, half: number, y0: number, y1: number, step: number, t: number, o?: PartOpts): void {
  const corners: Array<[number, number]> = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ];
  for (const [x, z] of corners) g.box(under(parent, tr(x, (y0 + y1) / 2, z)), t * 1.4, y1 - y0, t * 1.4, o);
  const n = Math.max(1, Math.round((y1 - y0) / step));
  const st = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const ya = y0 + i * st;
    const yb = ya + st;
    for (let k = 0; k < 4; k++) {
      const c0 = corners[k] as [number, number];
      const c1 = corners[(k + 1) % 4] as [number, number];
      const flip = (i + k) % 2 === 0;
      strut(g, parent, [c0[0], flip ? ya : yb, c0[1]], [c1[0], flip ? yb : ya, c1[1]], t, o);
      strut(g, parent, [c0[0], ya, c0[1]], [c1[0], ya, c1[1]], t * 0.9, o);
    }
  }
}

/** Horizontal lattice boom along local +Z (triangular section) from z0 to z1 at height y. */
export function boom(g: GeoBatch, parent: Matrix, y: number, z0: number, z1: number, w: number, h: number, step: number, t: number, o?: PartOpts): void {
  const rails: Array<[number, number]> = [
    [-w / 2, 0],
    [w / 2, 0],
    [0, h],
  ];
  for (const [x, dy] of rails) g.box(under(parent, tr(x, y + dy, (z0 + z1) / 2)), t * 1.3, t * 1.3, z1 - z0, o);
  const n = Math.max(1, Math.round((z1 - z0) / step));
  const st = (z1 - z0) / n;
  for (let i = 0; i < n; i++) {
    const za = z0 + i * st;
    const zb = za + st;
    for (let k = 0; k < 3; k++) {
      const r0 = rails[k] as [number, number];
      const r1 = rails[(k + 1) % 3] as [number, number];
      strut(g, parent, [r0[0], y + r0[1], za], [r1[0], y + r1[1], zb], t, o);
    }
  }
}

/** Catenary-like sagging cable from a to b (local), as `segs` rod segments. */
export function cable(
  g: GeoBatch,
  parent: Matrix,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  sag: number,
  d: number,
  segs = 10,
  o?: PartOpts,
): void {
  let px = a[0],
    py = a[1],
    pz = a[2];
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[2] + (b[2] - a[2]) * t;
    const y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t);
    rod(g, parent, [px, py, pz], [x, y, z], d, 5, o);
    px = x;
    py = y;
    pz = z;
  }
}
