/**
 * Skinned geometry for soldiers and first-person arms: smooth lofted tubes, free-form shells, soft
 * boxes and webbing, appended to a {@link GeoBatch} with metric UVs, vertex colours and up to TWO bone
 * influences per vertex (joints bend without opening).
 *
 * All shapes are build-time only. Normals come from the final surface, so folds and creases shade right.
 */
import { Vector3, type Matrix } from '@babylonjs/core/Maths/math.vector';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { GeoBatch, type PartOpts } from '../geo';

export type RGB = readonly [number, number, number];
export type P3 = [number, number, number];
/** [bone, second bone, weight of the second bone]. */
export type BoneMix = readonly [number, number, number];

export interface SkinOpts {
  /** Rigid bone. */
  bone?: number;
  /** Blended bones at a model-space point (wins over `bone`). */
  weight?: (x: number, y: number, z: number) => BoneMix;
  /** Vertex colour factor; may vary over the surface parameters. */
  color?: RGB | ((u: number, v: number) => RGB);
}

export interface GridOpts extends SkinOpts {
  /** The surface closes in u (tube). */
  closed?: boolean;
  /** Outward direction in local space (open sheets). Tubes find it themselves. */
  out?: P3;
  /** Fan caps on the first / last row. */
  cap0?: boolean;
  cap1?: boolean;
  /** Explicit UVs (already in texture space). */
  uv?: (u: number, v: number) => readonly [number, number];
}

/** Cross-section of a tube at height `y`: centre, half width (x), half depth towards +z / -z, squareness. */
export interface Ring {
  y: number;
  a: number;
  b: number;
  /** Half depth of the back half (default b). */
  bb?: number;
  x?: number;
  z?: number;
  /** Superellipse exponent: 2 = ellipse, 4 = rounded box. */
  n?: number;
  /** Row intervals up to the next ring. */
  div?: number;
}

export interface TubeOpts extends Omit<GridOpts, 'closed' | 'out'> {
  /** Segments around. */
  nu: number;
  /** Explicit columns in turns (0..1 from the seam): uneven density, or an open strip if they do not close. */
  us?: readonly number[];
  /** Explicit UVs by turn and height. */
  uvAt?: (u: number, y: number) => readonly [number, number];
  /** Vertex colour by angle and height. */
  tint?: (phi: number, y: number) => RGB;
  /** Radial displacement (m) at angle φ (0 = +x, π/2 = +z) and height y. */
  disp?: (phi: number, y: number) => number;
  /** Angle of the texture seam. */
  seam?: number;
  /** Multiplier of the row divisions (LOD). */
  rows?: number;
}

const WHITE: RGB = [1, 1, 1];
const v0 = new Vector3();

export function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Non-uniform Catmull-Rom through (t[i], v[i]) without overshoot. */
function hermite(t: readonly number[], v: readonly number[], i: number, f: number): number {
  const n = t.length;
  const at = (k: number): number => v[Math.max(0, Math.min(n - 1, k))] as number;
  const tt = (k: number): number => t[Math.max(0, Math.min(n - 1, k))] as number;
  const p1 = at(i);
  const p2 = at(i + 1);
  const h = tt(i + 1) - tt(i) || 1e-6;
  const slope = (k: number): number => {
    const l = k > 0 ? (at(k) - at(k - 1)) / (tt(k) - tt(k - 1) || 1e-6) : NaN;
    const r = k < n - 1 ? (at(k + 1) - at(k)) / (tt(k + 1) - tt(k) || 1e-6) : NaN;
    if (Number.isNaN(l)) return r;
    if (Number.isNaN(r)) return l;
    return l * r <= 0 ? 0 : (2 * l * r) / (l + r);
  };
  const m1 = slope(i) * h;
  const m2 = slope(i + 1) * h;
  const f2 = f * f;
  const f3 = f2 * f;
  return (2 * f3 - 3 * f2 + 1) * p1 + (f3 - 2 * f2 + f) * m1 + (-2 * f3 + 3 * f2) * p2 + (f3 - f2) * m2;
}

/** Point and outward normal on a ring profile, `off` metres above the surface: [x, y, z, nx, ny, nz]. */
export function ringPoint(rings: readonly Ring[], phi: number, y: number, off = 0): [number, number, number, number, number, number] {
  const up = (rings[rings.length - 1] as Ring).y > (rings[0] as Ring).y;
  let i = 0;
  while (i < rings.length - 2 && (up ? y > (rings[i + 1] as Ring).y : y < (rings[i + 1] as Ring).y)) i++;
  const p = rings[i] as Ring;
  const q = rings[i + 1] as Ring;
  const w = Math.max(0, Math.min(1, (y - p.y) / (q.y - p.y || 1e-6)));
  const t = rings.map((r) => r.y);
  const g = (f: (r: Ring) => number): number => hermite(t, rings.map(f), i, w);
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const a = g((r) => r.a);
  const b = s >= 0 ? g((r) => r.b) : g((r) => r.bb ?? r.b);
  const n = g((r) => r.n ?? 2);
  const r = Math.pow(Math.pow(Math.abs(c) / a, n) + Math.pow(Math.abs(s) / b, n), -1 / n);
  const nx = (Math.sign(c) * Math.pow(Math.abs(r * c) / a, n - 1)) / a;
  const nz = (Math.sign(s) * Math.pow(Math.abs(r * s) / b, n - 1)) / b;
  const l = Math.hypot(nx, nz) || 1;
  return [g((k) => k.x ?? 0) + r * c + (nx / l) * off, y, g((k) => k.z ?? 0) + r * s + (nz / l) * off, nx / l, 0, nz / l];
}

/** Path around a ring profile between two angles (straps, belts); `y` may vary with the angle. */
export function around(rings: readonly Ring[], phi0: number, phi1: number, n: number, y: number | ((phi: number) => number), off = 0.001): [number, number, number, number, number, number][] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const phi = phi0 + ((phi1 - phi0) * i) / n;
    return ringPoint(rings, phi, typeof y === 'number' ? y : y(phi), off);
  });
}

export class SkinGeo extends GeoBatch {
  /** Second bone and its weight, per vertex. */
  readonly bone2: number[] = [];
  readonly w2: number[] = [];
  /** Webbing thinner than 4 mm is drawn without its edges (soldiers; first-person arms keep them). */
  flatStraps = false;
  /** Rounded boxes become plain ones (LOD 1). */
  coarse = false;

  override add(vd: VertexData, m: Matrix, o: PartOpts = {}): this {
    super.add(vd, m, o);
    this.pad();
    return this;
  }

  private pad(): void {
    while (this.w2.length < this.bones.length) {
      this.bone2.push(0);
      this.w2.push(0);
    }
  }

  /** Pushes a vertex in final (model) space. */
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: RGB, o: SkinOpts): number {
    const i = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(c[0], c[1], c[2], 1);
    if (o.weight) {
      const w = o.weight(x, y, z);
      this.bones.push(w[0]);
      this.bone2.push(w[1]);
      this.w2.push(w[2]);
    } else {
      this.bones.push(o.bone ?? 0);
      this.bone2.push(0);
      this.w2.push(0);
    }
    return i;
  }

  /** Triangle with the winding that matches its vertex normals (Babylon: clockwise front). */
  tri(a: number, b: number, c: number): void {
    const p = this.pos;
    const n = this.nrm;
    const g = (arr: readonly number[], i: number, k: number): number => arr[i * 3 + k] as number;
    const ux = g(p, b, 0) - g(p, a, 0);
    const uy = g(p, b, 1) - g(p, a, 1);
    const uz = g(p, b, 2) - g(p, a, 2);
    const vx = g(p, c, 0) - g(p, a, 0);
    const vy = g(p, c, 1) - g(p, a, 1);
    const vz = g(p, c, 2) - g(p, a, 2);
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-18) return;
    const d =
      cx * (g(n, a, 0) + g(n, b, 0) + g(n, c, 0)) + cy * (g(n, a, 1) + g(n, b, 1) + g(n, c, 1)) + cz * (g(n, a, 2) + g(n, b, 2) + g(n, c, 2));
    if (d > 0) this.idx.push(a, c, b);
    else this.idx.push(a, b, c);
  }

  /**
   * Parametric surface: `f(u, v)` (local space) sampled on `us` × `vs`. Closed surfaces repeat the first
   * column for the UV seam and round the texture to whole repeats, so there is no visible cut.
   */
  grid(m: Matrix, us: readonly number[], vs: readonly number[], f: (u: number, v: number) => P3, o: GridOpts = {}): this {
    const nu = us.length;
    const nv = vs.length;
    const P = new Float32Array(nu * nv * 3);
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const p = f(us[i] as number, vs[j] as number);
        Vector3.TransformCoordinatesFromFloatsToRef(p[0], p[1], p[2], m, v0);
        const k = (j * nu + i) * 3;
        P[k] = v0.x;
        P[k + 1] = v0.y;
        P[k + 2] = v0.z;
      }
    const at = (i: number, j: number, k: number): number => P[(j * nu + i) * 3 + k] as number;
    // row centroids and lengths
    const C = new Float32Array(nv * 3);
    let circ = 0;
    const rowLen = new Float32Array(nv);
    const nc = o.closed ? nu - 1 : nu;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nc; i++) for (let k = 0; k < 3; k++) C[j * 3 + k] = (C[j * 3 + k] as number) + at(i, j, k) / nc;
      for (let i = 0; i < nu - 1; i++) {
        const l = Math.hypot(at(i + 1, j, 0) - at(i, j, 0), at(i + 1, j, 1) - at(i, j, 1), at(i + 1, j, 2) - at(i, j, 2));
        rowLen[j] = (rowLen[j] as number) + l;
        circ = Math.max(circ, rowLen[j] as number);
      }
    }
    // normals: central differences on the final surface
    const N = new Float32Array(nu * nv * 3);
    let vote = 0;
    let ox = 0;
    let oy = 0;
    let oz = 0;
    if (o.out) {
      Vector3.TransformNormalFromFloatsToRef(o.out[0], o.out[1], o.out[2], m, v0);
      ox = v0.x;
      oy = v0.y;
      oz = v0.z;
    }
    for (let j = 0; j < nv; j++) {
      const j0 = Math.max(0, j - 1);
      const j1 = Math.min(nv - 1, j + 1);
      for (let i = 0; i < nu; i++) {
        const i0 = i > 0 ? i - 1 : o.closed ? nu - 2 : 0;
        const i1 = i < nu - 1 ? i + 1 : o.closed ? 1 : nu - 1;
        const ux = at(i1, j, 0) - at(i0, j, 0);
        const uy = at(i1, j, 1) - at(i0, j, 1);
        const uz = at(i1, j, 2) - at(i0, j, 2);
        const vx = at(i, j1, 0) - at(i, j0, 0);
        const vy = at(i, j1, 1) - at(i, j0, 1);
        const vz = at(i, j1, 2) - at(i, j0, 2);
        const k = (j * nu + i) * 3;
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz);
        if (l > 1e-10) {
          N[k] = nx / l;
          N[k + 1] = ny / l;
          N[k + 2] = nz / l;
          vote += o.out
            ? N[k]! * ox + N[k + 1]! * oy + N[k + 2]! * oz
            : N[k]! * (at(i, j, 0) - C[j * 3]!) + N[k + 1]! * (at(i, j, 1) - C[j * 3 + 1]!) + N[k + 2]! * (at(i, j, 2) - C[j * 3 + 2]!);
        }
      }
    }
    const s = vote < 0 ? -1 : 1;
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const k = (j * nu + i) * 3;
        if (N[k] === 0 && N[k + 1] === 0 && N[k + 2] === 0) {
          // pole: along the axis, away from the neighbouring row
          const jn = j > 0 ? j - 1 : Math.min(nv - 1, 1);
          let ax = at(i, j, 0) - C[jn * 3]!;
          let ay = at(i, j, 1) - C[jn * 3 + 1]!;
          let az = at(i, j, 2) - C[jn * 3 + 2]!;
          const l = Math.hypot(ax, ay, az) || 1;
          N[k] = (ax /= l);
          N[k + 1] = (ay /= l);
          N[k + 2] = (az /= l);
        } else {
          N[k] = N[k]! * s;
          N[k + 1] = N[k + 1]! * s;
          N[k + 2] = N[k + 2]! * s;
        }
      }
    // vertices
    const scale = this.uvScale;
    const reps = o.closed ? Math.max(1, Math.round(circ * 0.92 * scale)) : circ * scale;
    const u0 = us[0] as number;
    const uSpan = (us[nu - 1] as number) - u0 || 1;
    const base = this.pos.length / 3;
    let V = 0;
    const fixed = typeof o.color === 'function' ? null : (o.color ?? WHITE);
    for (let j = 0; j < nv; j++) {
      if (j > 0) V += Math.max(Math.hypot(C[j * 3]! - C[j * 3 - 3]!, C[j * 3 + 1]! - C[j * 3 - 2]!, C[j * 3 + 2]! - C[j * 3 - 1]!), Math.abs(rowLen[j]! - rowLen[j - 1]!) / (o.closed ? 6.28 : 2)) * scale;
      for (let i = 0; i < nu; i++) {
        const k = (j * nu + i) * 3;
        const u = us[i] as number;
        const v = vs[j] as number;
        const t = o.uv?.(u, v);
        this.vert(P[k]!, P[k + 1]!, P[k + 2]!, N[k]!, N[k + 1]!, N[k + 2]!, t ? t[0] : ((u - u0) / uSpan) * reps, t ? t[1] : V, fixed ?? (o.color as (u: number, v: number) => RGB)(u, v), o);
      }
    }
    for (let j = 0; j < nv - 1; j++)
      for (let i = 0; i < nu - 1; i++) {
        const a = base + j * nu + i;
        this.tri(a, a + 1, a + nu + 1);
        this.tri(a, a + nu + 1, a + nu);
      }
    for (const [on, j, jn] of [[o.cap0, 0, 1], [o.cap1, nv - 1, nv - 2]] as const) {
      if (!on) continue;
      let ax = C[j * 3]! - C[jn * 3]!;
      let ay = C[j * 3 + 1]! - C[jn * 3 + 1]!;
      let az = C[j * 3 + 2]! - C[jn * 3 + 2]!;
      const l = Math.hypot(ax, ay, az) || 1;
      ax /= l;
      ay /= l;
      az /= l;
      const c = fixed ?? (o.color as (u: number, v: number) => RGB)(us[0] as number, vs[j] as number);
      const ids: number[] = [];
      for (let i = 0; i < nu - 1; i++) {
        const k = (j * nu + i) * 3;
        const uv = o.uv?.(us[i] as number, vs[j] as number);
        ids.push(this.vert(P[k]!, P[k + 1]!, P[k + 2]!, ax, ay, az, uv ? uv[0] : P[k]! * scale, uv ? uv[1] : (P[k + 2]! + P[k + 1]!) * scale, c, o));
      }
      for (let i = 1; i < ids.length - 1; i++) this.tri(ids[0]!, ids[i]!, ids[i + 1]!);
    }
    return this;
  }

  /** Tube along local Y through interpolated cross-sections. */
  tube(m: Matrix, rings: readonly Ring[], o: TubeOpts): this {
    const t = rings.map((r) => r.y);
    const chan = (g: (r: Ring) => number): number[] => rings.map(g);
    const A = chan((r) => r.a);
    const B = chan((r) => r.b);
    const BB = chan((r) => r.bb ?? r.b);
    const X = chan((r) => r.x ?? 0);
    const Z = chan((r) => r.z ?? 0);
    const E = chan((r) => r.n ?? 2);
    const vs: number[] = [];
    rings.forEach((r, i) => {
      if (i === rings.length - 1) return;
      const d = Math.max(1, Math.round((r.div ?? 1) * (o.rows ?? 1)));
      for (let k = 0; k < d; k++) vs.push(i + k / d);
    });
    vs.push(rings.length - 1);
    const us = o.us ?? Array.from({ length: o.nu + 1 }, (_, i) => i / o.nu);
    const full = (us[us.length - 1] as number) - (us[0] as number) > 0.999;
    const seam = o.seam ?? -Math.PI / 2;
    const f = (u: number, v: number): P3 => {
      const i = Math.min(rings.length - 2, Math.floor(v));
      const w = v - i;
      const phi = seam + u * Math.PI * 2;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      const g = (arr: readonly number[]): number => hermite(t, arr, i, w);
      const y = (t[i] as number) + ((t[i + 1] as number) - (t[i] as number)) * w;
      const a = Math.max(1e-4, g(A));
      const b = Math.max(1e-4, s >= 0 ? g(B) : g(BB));
      const n = g(E);
      const r = Math.pow(Math.pow(Math.abs(c) / a, n) + Math.pow(Math.abs(s) / b, n), -1 / n) + (o.disp?.(phi, y) ?? 0);
      return [g(X) + r * c, y, g(Z) + r * s];
    };
    const yOf = (v: number): number => {
      const i = Math.min(rings.length - 2, Math.floor(v));
      return (t[i] as number) + ((t[i + 1] as number) - (t[i] as number)) * (v - i);
    };
    const { uvAt, tint } = o;
    const g: GridOpts = { ...o, closed: full };
    if (uvAt) g.uv = (u, v) => uvAt(u, yOf(v));
    if (tint) g.color = (u, v) => tint(seam + u * Math.PI * 2, yOf(v));
    return this.grid(m, us, vs, f, g);
  }

  /**
   * Shell lying on a cylinder of radius `R` (axis = local Y, outward = local +Z at the origin): rounded
   * outline 2hw × 2hh, rim `t` thick, centre raised by `dome`. Pads, plates, cups, goggle frames.
   */
  shell(m: Matrix, p: { R: number; hw: number; hh: number; t: number; dome?: number; n?: number; top?: number; ry?: number; lift?: (s: number, t: number) => number }, nu: number, rings: readonly number[], o: GridOpts = {}): this {
    const n = p.n ?? 3;
    const us = Array.from({ length: nu + 1 }, (_, i) => i / nu);
    // rows: centre … 1 = top of the rim, 2 = foot of the rim
    const vs = [...rings, 1, 2];
    return this.grid(
      m,
      us,
      vs,
      (u, v) => {
        const phi = u * Math.PI * 2;
        const c = Math.cos(phi);
        const s = Math.sin(phi);
        const r = Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), -1 / n);
        const rho = Math.min(1, v);
        const sx = r * c * rho;
        const sy = r * s * rho;
        const k = v > 1.5 ? 1.03 : 1;
        const x = sx * p.hw * k * (1 + ((p.top ?? 1) - 1) * Math.max(0, sy));
        const y = sy * p.hh * k;
        const h = v > 1.5 ? 0 : p.t * (rho > 0.99 ? 0.82 : 1) + (p.dome ?? 0) * (1 - rho * rho) + (p.lift?.(sx, sy) ?? 0);
        const a = x / p.R;
        const bend = p.ry ? (y * y) / (2 * p.ry) : 0;
        return [Math.sin(a) * (p.R + h), y, Math.cos(a) * (p.R + h) - p.R - bend];
      },
      { ...o, closed: true, out: [0, 0, 1], cap0: o.cap0 ?? (rings[0] as number) > 0 },
    );
  }

  /**
   * Box with rounded edges for 44 triangles: the bevels interpolate between face normals. `puff` tilts the
   * face normals outwards (stuffed pouches); `tx`/`tz` scale the +Y end (tapers).
   * `sink`: the local -Z side is left out and its rim goes that much deeper (pouches on a curved body).
   */
  softBox(m: Matrix, sx: number, sy: number, sz: number, r: number, o: SkinOpts & { puff?: number; tx?: number; tz?: number; sink?: number } = {}): this {
    if (this.coarse) return this.bit(m, sx, sy, sz, o);
    const back = o.sink === undefined;
    const h: P3 = [sx / 2, sy / 2, sz / 2];
    const c = Math.min(r, sx * 0.45, sy * 0.45, sz * 0.45);
    const puff = o.puff ?? 0.18;
    const ids: number[] = [];
    const col = typeof o.color === 'function' ? o.color(0, 0) : (o.color ?? WHITE);
    const key = (a: number, i: number, j: number, k: number): number => ids[a * 8 + i * 4 + j * 2 + k] as number;
    for (let a = 0; a < 3; a++)
      for (const i of [-1, 1])
        for (const j of [-1, 1])
          for (const k of [-1, 1]) {
            const q: P3 = [i * (h[0] - (a === 0 ? 0 : c)), j * (h[1] - (a === 1 ? 0 : c)), k * (h[2] - (a === 2 ? 0 : c))];
            const n: P3 = [i * (a === 0 ? 1 : puff), j * (a === 1 ? 1 : puff), k * (a === 2 ? 1 : puff)];
            const f = q[1] / sy + 0.5;
            const X = q[0] * (1 + ((o.tx ?? 1) - 1) * f);
            const Z = q[2] * (1 + ((o.tz ?? 1) - 1) * f) - (k < 0 ? (o.sink ?? 0) : 0);
            Vector3.TransformCoordinatesFromFloatsToRef(X, q[1], Z, m, v0);
            const x = v0.x;
            const y = v0.y;
            const z = v0.z;
            Vector3.TransformNormalFromFloatsToRef(n[0], n[1], n[2], m, v0);
            const l = v0.length() || 1;
            const s = this.uvScale;
            const uv = a === 0 ? [q[2] * s, q[1] * s] : a === 1 ? [q[0] * s, q[2] * s] : [q[0] * s, q[1] * s];
            ids.push(this.vert(x, y, z, v0.x / l, v0.y / l, v0.z / l, uv[0]!, uv[1]!, col, o));
          }
    const quad = (p: number, q: number, s: number, t: number): void => {
      this.tri(p, q, s);
      this.tri(p, s, t);
    };
    for (const e of [0, 1]) {
      const z = e === 1 || back;
      quad(key(0, e, 0, 0), key(0, e, 1, 0), key(0, e, 1, 1), key(0, e, 0, 1));
      quad(key(1, 0, e, 0), key(1, 1, e, 0), key(1, 1, e, 1), key(1, 0, e, 1));
      if (z) quad(key(2, 0, 0, e), key(2, 1, 0, e), key(2, 1, 1, e), key(2, 0, 1, e));
      for (const g of [0, 1]) {
        quad(key(0, e, g, 0), key(0, e, g, 1), key(1, e, g, 1), key(1, e, g, 0));
        if (g === 1 || back) quad(key(0, e, 0, g), key(0, e, 1, g), key(2, e, 1, g), key(2, e, 0, g));
        if (g === 1 || back) quad(key(1, 0, e, g), key(1, 1, e, g), key(2, 1, e, g), key(2, 0, e, g));
        for (const w of back ? [0, 1] : [1]) this.tri(key(0, e, g, w), key(1, e, g, w), key(2, e, g, w));
      }
    }
    return this;
  }

  /** Tiny hard part (12 triangles, softened normals): bolts, buckle bars, zip pulls. */
  bit(m: Matrix, sx: number, sy: number, sz: number, o: SkinOpts = {}): this {
    const col = typeof o.color === 'function' ? o.color(0, 0) : (o.color ?? WHITE);
    for (let a = 0; a < 3; a++)
      for (const e of [-1, 1]) {
        const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
          const p: P3 = [0, 0, 0];
          p[a] = e;
          p[(a + 1) % 3] = u!;
          p[(a + 2) % 3] = v!;
          Vector3.TransformCoordinatesFromFloatsToRef((p[0] * sx) / 2, (p[1] * sy) / 2, (p[2] * sz) / 2, m, v0);
          const c: P3 = [v0.x, v0.y, v0.z];
          Vector3.TransformNormalFromFloatsToRef(p[0] * (a === 0 ? 1 : 0.35), p[1] * (a === 1 ? 1 : 0.35), p[2] * (a === 2 ? 1 : 0.35), m, v0);
          const l = v0.length() || 1;
          return this.vert(c[0], c[1], c[2], v0.x / l, v0.y / l, v0.z / l, u! * sx * this.uvScale, v! * sy * this.uvScale, col, o);
        });
        this.tri(q[0]!, q[1]!, q[2]!);
        this.tri(q[0]!, q[2]!, q[3]!);
      }
    return this;
  }

  /** Webbing / cable cover along a path of [point, normal]: flat top and two edges (6 triangles per segment, 2 if the batch is `flatStraps`). */
  strap(m: Matrix, path: readonly (readonly [number, number, number, number, number, number])[], w: number, t: number, o: SkinOpts & { ends?: boolean } = {}): this {
    const n = path.length;
    const flat = this.flatStraps && t < 0.004;
    const Q = path.map((p) => {
      Vector3.TransformCoordinatesFromFloatsToRef(p[0], p[1], p[2], m, v0);
      const q: P3 = [v0.x, v0.y, v0.z];
      Vector3.TransformNormalFromFloatsToRef(p[3], p[4], p[5], m, v0);
      const l = v0.length() || 1;
      return { q, n: [v0.x / l, v0.y / l, v0.z / l] as P3 };
    });
    let V = 0;
    let prev: number[] | null = null;
    const s = this.uvScale;
    const all: number[][] = [];
    for (let i = 0; i < n; i++) {
      const A = Q[Math.max(0, i - 1)]!.q;
      const B = Q[Math.min(n - 1, i + 1)]!.q;
      const { q, n: N } = Q[i]!;
      const T: P3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
      let S: P3 = [T[1] * N[2] - T[2] * N[1], T[2] * N[0] - T[0] * N[2], T[0] * N[1] - T[1] * N[0]];
      const l = Math.hypot(...S) || 1;
      S = [S[0] / l, S[1] / l, S[2] / l];
      if (i > 0) V += Math.hypot(q[0] - Q[i - 1]!.q[0], q[1] - Q[i - 1]!.q[1], q[2] - Q[i - 1]!.q[2]) * s;
      const col = typeof o.color === 'function' ? o.color(i / (n - 1), 0) : (o.color ?? WHITE);
      const put = (side: number, up: number, k: P3, u: number): number =>
        this.vert(q[0] + S[0] * side * w * 0.5 + N[0] * up, q[1] + S[1] * side * w * 0.5 + N[1] * up, q[2] + S[2] * side * w * 0.5 + N[2] * up, k[0], k[1], k[2], u, V, col, o);
      const tl = (sd: number): P3 => [N[0] * 0.96 + S[0] * sd * 0.28, N[1] * 0.96 + S[1] * sd * 0.28, N[2] * 0.96 + S[2] * sd * 0.28];
      const sn: P3 = S;
      const sm: P3 = [-S[0], -S[1], -S[2]];
      const row = flat ? [put(-1, t, tl(-1), 0), put(1, t, tl(1), w * s)] : [put(-1, t, tl(-1), 0), put(1, t, tl(1), w * s), put(1, t, sn, 0), put(1, 0, sn, t * s), put(-1, t, sm, 0), put(-1, 0, sm, t * s)];
      if (prev) for (const [a, b] of flat ? ([[0, 1]] as const) : ([[0, 1], [2, 3], [4, 5]] as const)) {
        this.tri(prev[a]!, prev[b]!, row[b]!);
        this.tri(prev[a]!, row[b]!, row[a]!);
      }
      prev = row;
      all.push(row);
    }
    if (!flat && (o.ends ?? true))
      for (const [i, j] of [[0, 1], [n - 1, n - 2]] as const) {
        const a = Q[i]!.q;
        const b = Q[j]!.q;
        const d: P3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
        const l = Math.hypot(...d) || 1;
        const row = all[i]!;
        const c = [row[0]!, row[1]!, row[3]!, row[5]!].map((k) => this.vert(this.pos[k * 3]!, this.pos[k * 3 + 1]!, this.pos[k * 3 + 2]!, d[0] / l, d[1] / l, d[2] / l, 0, 0, [this.col[k * 4]!, this.col[k * 4 + 1]!, this.col[k * 4 + 2]!], o));
        this.tri(c[0]!, c[1]!, c[2]!);
        this.tri(c[0]!, c[2]!, c[3]!);
      }
    return this;
  }

  /** Round cord / cable along points (no caps: the ends sit inside other parts). */
  cord(m: Matrix, pts: readonly P3[], r: number, nu: number, o: SkinOpts = {}): this {
    const us = Array.from({ length: nu + 1 }, (_, i) => i / nu);
    const vs = pts.map((_, i) => i);
    const frames = pts.map((_, i) => {
      const a = pts[Math.max(0, i - 1)] as P3;
      const b = pts[Math.min(pts.length - 1, i + 1)] as P3;
      const T = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      const ref = Math.abs(T.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
      const X = Vector3.Cross(ref, T).normalize();
      return { X, Y: Vector3.Cross(T, X) };
    });
    return this.grid(
      m,
      us,
      vs,
      (u, v) => {
        const p = pts[v] as P3;
        const f = frames[v]!;
        const c = Math.cos(u * Math.PI * 2) * r;
        const s = Math.sin(u * Math.PI * 2) * r;
        return [p[0] + f.X.x * c + f.Y.x * s, p[1] + f.X.y * c + f.Y.y * s, p[2] + f.X.z * c + f.Y.z * s];
      },
      { ...o, closed: true },
    );
  }
}
