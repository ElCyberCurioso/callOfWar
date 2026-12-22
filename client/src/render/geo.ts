/**
 * Geometry accumulation helpers used by every procedural builder (map, props, weapons, avatars,
 * entities). Shapes are appended into a {@link GeoBatch} (one per material) with a transform and
 * metric UVs, then turned into a single Mesh → one draw call per material.
 *
 * All transforms here are build-time only (allocations are fine).
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Color3 } from '@babylonjs/core/Maths/math.color';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinderVertexData } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphereVertexData } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorusVertexData } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { CreateCapsuleVertexData } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { CreatePlaneVertexData } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateDiscVertexData } from '@babylonjs/core/Meshes/Builders/discBuilder';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import type { AssetManager } from '../engine/assets';

export type UvMode = 'box' | 'world' | 'keep';

export interface PartOpts {
  /** Vertex colour (only used if the batch is built with vertex colours). */
  color?: Color4 | Color3 | null;
  /** Bone index for skinned batches (rigid skinning, weight 1). */
  bone?: number;
  /** UV metres→uv scale override (default: batch uvScale). */
  uv?: number;
  /** UV generation mode (default 'box'). */
  uvMode?: UvMode;
}

/** Translation + Euler rotation (radians, Babylon YXZ order) + optional scale. */
export function tr(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): Matrix {
  return Matrix.Compose(new Vector3(sx, sy, sz), Quaternion.FromEulerAngles(rx, ry, rz), new Vector3(x, y, z));
}

/** child-local matrix composed under parent: result = local * parent (Babylon row-vector order). */
export function under(parent: Matrix, local: Matrix): Matrix {
  return local.multiply(parent);
}

const tmpV = new Vector3();
const tmpN = new Vector3();

export class GeoBatch {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];
  readonly col: number[] = [];
  readonly bones: number[] = [];
  private hasColor = false;
  private hasBones = false;

  constructor(public uvScale = 1) {}

  get vertexCount(): number {
    return this.pos.length / 3;
  }
  isEmpty(): boolean {
    return this.idx.length === 0;
  }

  /** Appends VertexData transformed by `m`. */
  add(vd: VertexData, m: Matrix, o: PartOpts = {}): this {
    const positions = vd.positions;
    const normals = vd.normals;
    const indices = vd.indices;
    if (!positions || !indices) return this;
    const base = this.pos.length / 3;
    const nm = m.clone();
    nm.invert();
    nm.transpose();
    const det = m.determinant();
    const scale = o.uv ?? this.uvScale;
    const mode: UvMode = o.uvMode ?? 'box';
    const vcount = positions.length / 3;
    let cr = 1,
      cg = 1,
      cb = 1,
      ca = 1;
    if (o.color) {
      this.hasColor = true;
      cr = o.color.r;
      cg = o.color.g;
      cb = o.color.b;
      ca = o.color instanceof Color4 ? o.color.a : 1;
    }
    const bone = o.bone ?? 0;
    if (o.bone !== undefined) this.hasBones = true;
    // per-vertex factors (worn edges) of our own builders only (Babylon builders may return colours)
    const vcol = EDGE_VD.has(vd) ? vd.colors : null;
    if (vcol) this.hasColor = true;
    for (let i = 0; i < vcount; i++) {
      const lx = positions[i * 3] ?? 0;
      const ly = positions[i * 3 + 1] ?? 0;
      const lz = positions[i * 3 + 2] ?? 0;
      tmpV.set(lx, ly, lz);
      Vector3.TransformCoordinatesToRef(tmpV, m, tmpV);
      this.pos.push(tmpV.x, tmpV.y, tmpV.z);
      const nx = normals ? (normals[i * 3] ?? 0) : 0;
      const ny = normals ? (normals[i * 3 + 1] ?? 1) : 1;
      const nz = normals ? (normals[i * 3 + 2] ?? 0) : 0;
      tmpN.set(nx, ny, nz);
      Vector3.TransformNormalToRef(tmpN, nm, tmpN);
      tmpN.normalize();
      this.nrm.push(tmpN.x, tmpN.y, tmpN.z);
      // UVs
      if (mode === 'keep' && vd.uvs) {
        this.uv.push((vd.uvs[i * 2] ?? 0) * scale, (vd.uvs[i * 2 + 1] ?? 0) * scale);
      } else {
        const ax = Math.abs(mode === 'world' ? tmpN.x : nx);
        const ay = Math.abs(mode === 'world' ? tmpN.y : ny);
        const az = Math.abs(mode === 'world' ? tmpN.z : nz);
        const px = mode === 'world' ? tmpV.x : lx;
        const py = mode === 'world' ? tmpV.y : ly;
        const pz = mode === 'world' ? tmpV.z : lz;
        if (ax >= ay && ax >= az) this.uv.push(pz * scale, py * scale);
        else if (ay >= az) this.uv.push(px * scale, pz * scale);
        else this.uv.push(px * scale, py * scale);
      }
      if (vcol) this.col.push(cr * (vcol[i * 4] ?? 1), cg * (vcol[i * 4 + 1] ?? 1), cb * (vcol[i * 4 + 2] ?? 1), ca);
      else this.col.push(cr, cg, cb, ca);
      this.bones.push(bone);
    }
    if (det >= 0) {
      for (let i = 0; i < indices.length; i++) this.idx.push((indices[i] ?? 0) + base);
    } else {
      for (let i = 0; i < indices.length; i += 3) {
        this.idx.push((indices[i] ?? 0) + base, (indices[i + 2] ?? 0) + base, (indices[i + 1] ?? 0) + base);
      }
    }
    return this;
  }

  /** Box centred at the transform origin. */
  box(m: Matrix, sx: number, sy: number, sz: number, o?: PartOpts): this {
    return this.add(CreateBoxVertexData({ width: sx, height: sy, depth: sz }), m, o);
  }

  /** Box with a flat chamfer `c` on its 12 edges; the chamfers carry the `edge` brightness factor. */
  bevelBox(m: Matrix, sx: number, sy: number, sz: number, c: number, edge: number, o?: PartOpts): this {
    return this.add(bevelBoxVertexData(sx, sy, sz, c, edge), m, o);
  }

  /** {@link prism} with chamfered side outlines (see bevelBox). */
  bevelPrism(m: Matrix, profile: readonly number[], width: number, c: number, edge: number, o?: PartOpts): this {
    return this.add(bevelPrismVertexData(profile, width, c, edge), m, o);
  }

  /** Hollow ring extruded along local Z (tubes you can look through, sight windows). See loopShellVertexData. */
  loopShell(m: Matrix, loops: ShellLoops, z0: number, z1: number, edge: number, o?: PartOpts): this {
    return this.add(loopShellVertexData(loops, z0, z1, edge), m, o);
  }

  /** Axis-aligned box from min/max with world-space UVs (map geometry). */
  aabb(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, o: PartOpts = {}): this {
    const m = Matrix.Translation((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    return this.add(CreateBoxVertexData({ width: maxX - minX, height: maxY - minY, depth: maxZ - minZ }), m, { ...o, uvMode: 'world' });
  }

  /** Cylinder along local Y. */
  cyl(m: Matrix, dTop: number, dBottom: number, h: number, tess = 12, o?: PartOpts, cap = true): this {
    return this.add(
      CreateCylinderVertexData({ diameterTop: dTop, diameterBottom: dBottom, height: h, tessellation: tess, cap: cap ? 3 : 0 }),
      m,
      o,
    );
  }

  /** Cylinder along local Z (barrels, pipes along forward). */
  cylZ(m: Matrix, dTop: number, dBottom: number, len: number, tess = 12, o?: PartOpts): this {
    return this.cyl(under(m, tr(0, 0, 0, Math.PI / 2, 0, 0)), dTop, dBottom, len, tess, o);
  }

  /** Cylinder along local X. */
  cylX(m: Matrix, d: number, len: number, tess = 12, o?: PartOpts): this {
    return this.cyl(under(m, tr(0, 0, 0, 0, 0, Math.PI / 2)), d, d, len, tess, o);
  }

  sphere(m: Matrix, d: number, segments = 8, o?: PartOpts, slice = 1): this {
    return this.add(CreateSphereVertexData({ diameter: d, segments, slice }), m, o);
  }

  /** Ellipsoid (sphere scaled). */
  ellipsoid(m: Matrix, sx: number, sy: number, sz: number, segments = 8, o?: PartOpts, slice = 1): this {
    return this.add(CreateSphereVertexData({ diameterX: sx, diameterY: sy, diameterZ: sz, segments, slice }), m, o);
  }

  torus(m: Matrix, d: number, thickness: number, tess = 16, o?: PartOpts): this {
    return this.add(CreateTorusVertexData({ diameter: d, thickness, tessellation: tess }), m, o);
  }

  capsule(m: Matrix, radius: number, height: number, o?: PartOpts, tess = 8): this {
    return this.add(CreateCapsuleVertexData({ radius, height, tessellation: tess, subdivisions: 1, capSubdivisions: 3 }), m, o);
  }

  /** Double-sided-less plane in local XY facing -Z (Babylon default). */
  plane(m: Matrix, w: number, h: number, o?: PartOpts): this {
    return this.add(CreatePlaneVertexData({ width: w, height: h }), m, { uvMode: 'keep', ...o });
  }

  disc(m: Matrix, r: number, tess = 24, o?: PartOpts): this {
    return this.add(CreateDiscVertexData({ radius: r, tessellation: tess }), m, { uvMode: 'keep', ...o });
  }

  /**
   * Convex polygon (profile in the local YZ plane, as [y0,z0, y1,z1, ...] in order) extruded along
   * local X by `width` (centred). Used for side-profile parts: stocks, grips, magazines, guards.
   */
  prism(m: Matrix, profile: readonly number[], width: number, o?: PartOpts): this {
    this.add(prismVertexData(profile, width), m, o);
    return this;
  }

  /** Appends another batch (same material). */
  append(other: GeoBatch): this {
    const base = this.pos.length / 3;
    for (const v of other.pos) this.pos.push(v);
    for (const v of other.nrm) this.nrm.push(v);
    for (const v of other.uv) this.uv.push(v);
    for (const v of other.col) this.col.push(v);
    for (const v of other.bones) this.bones.push(v);
    for (const i of other.idx) this.idx.push(i + base);
    if (other.hasColor) this.hasColor = true;
    if (other.hasBones) this.hasBones = true;
    return this;
  }

  toVertexData(withColors = this.hasColor): VertexData {
    const vd = new VertexData();
    vd.positions = new Float32Array(this.pos);
    vd.normals = new Float32Array(this.nrm);
    vd.uvs = new Float32Array(this.uv);
    vd.indices = this.idx.length / 3 > 0 && this.pos.length / 3 > 65535 ? new Uint32Array(this.idx) : this.idx.slice();
    if (withColors) vd.colors = new Float32Array(this.col);
    return vd;
  }

  /** Builds a mesh (null if empty). */
  build(name: string, scene: Scene, material: Material | null, parent?: Node | null, opts: { colors?: boolean; skinned?: boolean } = {}): Mesh | null {
    if (this.isEmpty()) return null;
    const mesh = new Mesh(name, scene);
    const vd = this.toVertexData(opts.colors ?? this.hasColor);
    vd.applyToMesh(mesh, false);
    if (opts.skinned) {
      const n = this.bones.length;
      const mi = new Float32Array(n * 4);
      const mw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        mi[i * 4] = this.bones[i] ?? 0;
        mw[i * 4] = 1;
      }
      mesh.setVerticesData(VertexBuffer.MatricesIndicesKind, mi, false);
      mesh.setVerticesData(VertexBuffer.MatricesWeightsKind, mw, false);
    }
    mesh.material = material;
    if (parent) mesh.parent = parent;
    return mesh;
  }
}

/** Extruded convex polygon. */
export function prismVertexData(profile: readonly number[], width: number): VertexData {
  const n = profile.length / 2;
  const hx = width / 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  // signed area to know orientation in YZ plane
  let area = 0;
  for (let i = 0; i < n; i++) {
    const y0 = profile[i * 2] ?? 0;
    const z0 = profile[i * 2 + 1] ?? 0;
    const y1 = profile[((i + 1) % n) * 2] ?? 0;
    const z1 = profile[((i + 1) % n) * 2 + 1] ?? 0;
    area += y0 * z1 - y1 * z0;
  }
  const ccw = area > 0;
  // caps
  for (const side of [-1, 1]) {
    const base = positions.length / 3;
    for (let i = 0; i < n; i++) {
      positions.push(side * hx, profile[i * 2] ?? 0, profile[i * 2 + 1] ?? 0);
      normals.push(side, 0, 0);
      uvs.push(profile[i * 2 + 1] ?? 0, profile[i * 2] ?? 0);
    }
    for (let i = 1; i < n - 1; i++) {
      // choose winding so the face points to `side`
      const flip = (side > 0) !== ccw;
      if (flip) indices.push(base, base + i, base + i + 1);
      else indices.push(base, base + i + 1, base + i);
    }
  }
  // sides
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const y0 = profile[i * 2] ?? 0;
    const z0 = profile[i * 2 + 1] ?? 0;
    const y1 = profile[j * 2] ?? 0;
    const z1 = profile[j * 2 + 1] ?? 0;
    let ny = z1 - z0;
    let nz = -(y1 - y0);
    if (!ccw) {
      ny = -ny;
      nz = -nz;
    }
    const l = Math.hypot(ny, nz) || 1;
    ny /= l;
    nz /= l;
    const base = positions.length / 3;
    positions.push(-hx, y0, z0, hx, y0, z0, hx, y1, z1, -hx, y1, z1);
    for (let k = 0; k < 4; k++) normals.push(0, ny, nz);
    const len = Math.hypot(y1 - y0, z1 - z0);
    uvs.push(0, 0, width, 0, width, len, 0, len);
    // winding: face should point along (0,ny,nz)
    const flip = ccw;
    if (flip) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  return vd;
}

/** VertexData whose colours are edge-wear factors (see FaceSink). */
const EDGE_VD = new WeakSet<VertexData>();

/** Small builder for flat-shaded polygons with an explicit outward normal. */
class FaceSink {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];

  /** Convex polygon; the winding is chosen so the face points along its normal (Babylon: clockwise front). */
  face(pts: readonly (readonly [number, number, number])[], n: readonly [number, number, number], c: number, normals?: readonly (readonly [number, number, number])[]): void {
    const base = this.pos.length / 3;
    pts.forEach((p, i) => {
      const k = normals?.[i] ?? n;
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(k[0], k[1], k[2]);
      this.col.push(c, c, c, 1);
    });
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[0] as readonly number[];
      const b = pts[i] as readonly number[];
      const d = pts[i + 1] as readonly number[];
      const ux = (b[0] as number) - (a[0] as number);
      const uy = (b[1] as number) - (a[1] as number);
      const uz = (b[2] as number) - (a[2] as number);
      const vx = (d[0] as number) - (a[0] as number);
      const vy = (d[1] as number) - (a[1] as number);
      const vz = (d[2] as number) - (a[2] as number);
      const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
      if (Math.abs(dot) < 1e-16) continue;
      if (dot > 0) this.idx.push(base, base + i + 1, base + i);
      else this.idx.push(base, base + i, base + i + 1);
    }
  }

  build(): VertexData {
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.normals = this.nrm;
    vd.colors = this.col;
    vd.indices = this.idx;
    EDGE_VD.add(vd);
    return vd;
  }
}

type V3 = [number, number, number];
const unit = (x: number, y: number, z: number): V3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

/** Box with chamfered edges. Faces keep vertex colour 1; chamfers and corners get `edge`. */
export function bevelBoxVertexData(sx: number, sy: number, sz: number, c: number, edge: number): VertexData {
  const f = new FaceSink();
  const h: V3 = [sx / 2, sy / 2, sz / 2];
  const at = (axis: number, s: number, u: number, v: number): V3 => {
    const p: V3 = [0, 0, 0];
    p[axis] = s;
    p[(axis + 1) % 3] = u;
    p[(axis + 2) % 3] = v;
    return p;
  };
  for (let a = 0; a < 3; a++) {
    const u = (h[(a + 1) % 3] as number) - c;
    const v = (h[(a + 2) % 3] as number) - c;
    for (const s of [-1, 1]) {
      const d = s * (h[a] as number);
      f.face([at(a, d, -u, -v), at(a, d, u, -v), at(a, d, u, v), at(a, d, -u, v)], at(a, s, 0, 0), 1);
      // chamfers along axis a+2 between faces a and a+1
      const hb = h[(a + 1) % 3] as number;
      for (const t of [-1, 1]) {
        const n = at(a, s * Math.SQRT1_2, t * Math.SQRT1_2, 0);
        f.face([at(a, d, t * u, -v), at(a, d, t * u, v), at(a, d - s * c, t * hb, v), at(a, d - s * c, t * hb, -v)], n, edge);
      }
    }
  }
  for (const i of [-1, 1])
    for (const j of [-1, 1])
      for (const k of [-1, 1]) {
        f.face([[i * h[0], j * (h[1] - c), k * (h[2] - c)], [i * (h[0] - c), j * h[1], k * (h[2] - c)], [i * (h[0] - c), j * (h[1] - c), k * h[2]]], unit(i, j, k), edge);
      }
  return f.build();
}

/** Extruded convex polygon (see prismVertexData) whose two side outlines are chamfered. */
export function bevelPrismVertexData(profile: readonly number[], width: number, c: number, edge: number): VertexData {
  const n = profile.length / 2;
  const P: [number, number][] = [];
  for (let i = 0; i < n; i++) P.push([profile[i * 2] ?? 0, profile[i * 2 + 1] ?? 0]);
  let cy = 0;
  let cz = 0;
  for (const p of P) {
    cy += p[0] / n;
    cz += p[1] / n;
  }
  // outward normals of every side, then the inset polygon (vertices moved along both adjacent sides)
  const N = P.map((p, i): [number, number] => {
    const q = P[(i + 1) % n] as [number, number];
    let ny = q[1] - p[1];
    let nz = -(q[0] - p[0]);
    const l = Math.hypot(ny, nz) || 1;
    ny /= l;
    nz /= l;
    const out = ((p[0] + q[0]) / 2 - cy) * ny + ((p[1] + q[1]) / 2 - cz) * nz >= 0;
    return out ? [ny, nz] : [-ny, -nz];
  });
  const I = P.map((p, i): [number, number] => {
    const a = N[(i + n - 1) % n] as [number, number];
    const b = N[i] as [number, number];
    const k = Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] - ((a[0] + b[0]) * c) / k, p[1] - ((a[1] + b[1]) * c) / k];
  });
  const hx = width / 2;
  const f = new FaceSink();
  for (const s of [-1, 1]) f.face(I.map((p): V3 => [s * hx, p[0], p[1]]), [s, 0, 0], 1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const p = P[i] as [number, number];
    const q = P[j] as [number, number];
    const m = N[i] as [number, number];
    f.face([[-(hx - c), p[0], p[1]], [hx - c, p[0], p[1]], [hx - c, q[0], q[1]], [-(hx - c), q[0], q[1]]], [0, m[0], m[1]], 1);
    const ip = I[i] as [number, number];
    const iq = I[j] as [number, number];
    for (const s of [-1, 1]) {
      f.face([[s * (hx - c), p[0], p[1]], [s * (hx - c), q[0], q[1]], [s * hx, iq[0], iq[1]], [s * hx, ip[0], ip[1]]], unit(s, m[0], m[1]), edge);
    }
  }
  return f.build();
}

/** Closed 2D outlines (same point count) at both ends of a {@link loopShellVertexData}. */
export interface ShellLoops {
  outer0: readonly (readonly [number, number])[];
  outer1: readonly (readonly [number, number])[];
  inner0: readonly (readonly [number, number])[];
  inner1: readonly (readonly [number, number])[];
  /** Radial normals (circles) instead of one flat normal per segment. */
  smooth?: boolean;
}

/** Hollow shell between an outer and an inner outline, from z0 to z1, with annular end faces (`edge` factor). */
export function loopShellVertexData(L: ShellLoops, z0: number, z1: number, edge: number): VertexData {
  const f = new FaceSink();
  const n = L.outer0.length;
  const side = (a: ShellLoops['outer0'], b: ShellLoops['outer0'], sign: number): void => {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p = a[i] as readonly [number, number];
      const q = a[j] as readonly [number, number];
      const r = b[j] as readonly [number, number];
      const t = b[i] as readonly [number, number];
      let nx = q[1] - p[1];
      let ny = -(q[0] - p[0]);
      const mx = (p[0] + q[0]) / 2;
      const my = (p[1] + q[1]) / 2;
      if ((nx * mx + ny * my) * sign < 0) {
        nx = -nx;
        ny = -ny;
      }
      const smooth = L.smooth ? [p, q, r, t].map((v) => unit(v[0] * sign, v[1] * sign, 0)) : undefined;
      f.face([[p[0], p[1], z0], [q[0], q[1], z0], [r[0], r[1], z1], [t[0], t[1], z1]], unit(nx, ny, 0), 1, smooth);
    }
  };
  side(L.outer0, L.outer1, 1);
  side(L.inner0, L.inner1, -1);
  for (const [o, i, z, s] of [[L.outer0, L.inner0, z0, -1], [L.outer1, L.inner1, z1, 1]] as const) {
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      const a = o[k] as readonly [number, number];
      const b = o[j] as readonly [number, number];
      const c = i[j] as readonly [number, number];
      const d = i[k] as readonly [number, number];
      f.face([[a[0], a[1], z], [b[0], b[1], z], [c[0], c[1], z], [d[0], d[1], z]], [0, 0, s], edge);
    }
  }
  return f.build();
}

/** Circle outline for {@link loopShellVertexData}. */
export function circleLoop(r: number, n: number): [number, number][] {
  return Array.from({ length: n }, (_, i): [number, number] => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r]);
}

/** Rounded rectangle outline (w × h, 4 × (seg + 1) points) for {@link loopShellVertexData}. */
export function roundRectLoop(w: number, h: number, r: number, seg = 3): [number, number][] {
  const out: [number, number][] = [];
  const corners: [number, number, number][] = [
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, Math.PI / 2],
    [-w / 2 + r, -h / 2 + r, Math.PI],
    [w / 2 - r, -h / 2 + r, Math.PI * 1.5],
  ];
  for (const [x, y, a0] of corners)
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      out.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    }
  return out;
}

/**
 * A set of batches keyed by material key. Builders add parts with `ps.get(key)`;
 * `build` creates one mesh per material.
 */
export class PartSet {
  private readonly batches = new Map<string, { mat: Material; geo: GeoBatch }>();

  constructor(private readonly assets: AssetManager) {}

  /** Batch for an existing (or registered) material key. */
  get(key: string): GeoBatch {
    let b = this.batches.get(key);
    if (!b) {
      const mat = this.assets.getMaterial(key);
      if (!mat) throw new Error(`PartSet: material '${key}' not registered`);
      b = { mat, geo: new GeoBatch(this.assets.uvScaleOf(key)) };
      this.batches.set(key, b);
    }
    return b.geo;
  }

  /** Batch with an explicit material (registered on the fly). */
  getWith(key: string, mat: Material, uvScale = 1): GeoBatch {
    let b = this.batches.get(key);
    if (!b) {
      b = { mat, geo: new GeoBatch(uvScale) };
      this.batches.set(key, b);
    }
    return b.geo;
  }

  keys(): string[] {
    return [...this.batches.keys()];
  }

  build(scene: Scene, parent: Node | null, prefix: string, opts: { colors?: boolean; skinned?: boolean } = {}): Mesh[] {
    const out: Mesh[] = [];
    for (const [key, b] of this.batches) {
      const m = b.geo.build(`${prefix}:${key}`, scene, b.mat, parent, opts);
      if (m) {
        m.metadata = { matKey: key };
        out.push(m);
      }
    }
    return out;
  }
}
