/**
 * WeaponGeo — build-time accumulator for weapon parts.
 *
 * Weapon space: +Z = muzzle direction, +Y = up, +X = right, metres. Origin = trigger position at
 * bore-axis height (bore axis = Y 0). Parts are appended per (group, layer). Each group is a
 * separately transformable node ('static', 'mag', 'action'); its geometry is stored relative to
 * the group's pivot so the node can be animated (mag drop, bolt travel, slide, pump, cylinder).
 *
 * The layer picks the material (= draw call); the *finish* (see FIN and {@link WeaponGeo.as}) says what a part is
 * made of inside that layer. Every vertex carries finish, edge wear and grime for the surface shader; when the
 * materials are StandardMaterial (`cheap`), the same information is baked into the vertex colours.
 */
import { Color4, type Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { GeoBatch, roundRectLoop, tr, under, type LoftOpts, type PartOpts, type Ring } from '../geo';
import { CHEAP_TONE, FIN, SUBSTANCE, type Finish } from './wsurf';
import type { WeaponLayer } from './wmat';

export type WeaponGroup = 'static' | 'mag' | 'action';

/** Brightness of worn edges (chamfers) per layer without the surface shader. */
const EDGE: Partial<Record<WeaponLayer, number>> = { body: 1.35, sec: 1.2, metal: 1.55, dark: 1.45, mag: 1.3 };

/** Extra traits of the parts built inside {@link WeaponGeo.as}. */
export interface PartLook {
  /** Dust in recesses (0..1) or oil film (-1..0). Default 0. */
  grime?: number;
  /** Brightness (cavities < 1). Default 1. */
  tone?: number;
  /** Grip stipple (0..1), on top of the relief of the finish. */
  stipple?: number;
  /** Edge wear multiplier. Default 1. */
  wear?: number;
}

/** Cross-section of {@link WeaponGeo.rrLoft}: rounded rectangle w × h centred at (x, y), at height z of the frame. */
export interface Section {
  z: number;
  w: number;
  h: number;
  x?: number;
  y?: number;
  /** Corner radius (default: 30 % of the smallest side). */
  r?: number;
}

export class WeaponGeo {
  readonly batches = new Map<string, { group: WeaponGroup; layer: WeaponLayer; geo: GeoBatch }>();
  readonly pivots: Record<WeaponGroup, Vector3> = {
    static: Vector3.Zero(),
    mag: Vector3.Zero(),
    action: Vector3.Zero(),
  };
  /** Active group for helper calls (set with `inGroup`). */
  group: WeaponGroup = 'static';
  private fin: Finish = FIN.base;
  private look: PartLook = {};
  private scratch: GeoBatch | null = null;

  constructor(
    readonly lod: 0 | 1,
    private readonly uvScaleOf: (layer: WeaponLayer) => number,
    /** Base colour (gamma) of a layer when the materials have no surface shader, null otherwise. */
    private readonly cheap: ((layer: WeaponLayer) => Color3 | null) | null = null,
  ) {}

  /** Tessellation adjusted for LOD. */
  t(n: number): number {
    return this.lod === 1 ? Math.max(6, Math.round(n * 0.5)) : n;
  }

  /** True when small details should be built (LOD 0 only). */
  get detail(): boolean {
    return this.lod === 0;
  }

  setPivot(g: WeaponGroup, x: number, y: number, z: number): void {
    this.pivots[g].set(x, y, z);
  }

  /** Runs `fn` with helpers targeting group `g`. */
  inGroup(g: WeaponGroup, fn: () => void): void {
    const prev = this.group;
    this.group = g;
    try {
      fn();
    } finally {
      this.group = prev;
    }
  }

  /** Runs `fn` with every part made of `fin` (and the given traits). */
  as(fin: Finish, fn: () => void, look: PartLook = {}): this {
    const prev = this.fin;
    const prevLook = this.look;
    this.fin = fin;
    this.look = look;
    try {
      fn();
    } finally {
      this.fin = prev;
      this.look = prevLook;
    }
    return this;
  }

  batch(layer: WeaponLayer, group: WeaponGroup = this.group): GeoBatch {
    if (this.scratch && layer !== 'glass' && layer !== 'ret') return this.scratch;
    const key = `${group}|${layer}`;
    let b = this.batches.get(key);
    if (!b) {
      b = { group, layer, geo: new GeoBatch(this.uvScaleOf(layer)) };
      this.batches.set(key, b);
    }
    return b.geo;
  }

  /** Runs `fn` without keeping its geometry (a baked model replaces it) except lenses and reticles. */
  without<T>(replaced: boolean, fn: () => T): T {
    if (!replaced || this.scratch) return fn();
    this.scratch = new GeoBatch(1);
    try {
      return fn();
    } finally {
      this.scratch = null;
    }
  }

  /** Transform adjusted by the active group's pivot. */
  m(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): Matrix {
    const p = this.pivots[this.group];
    return tr(x - p.x, y - p.y, z - p.z, rx, ry, rz, sx, sy, sz);
  }

  /** Composes a local matrix under a frame matrix, then pivot-adjusts. */
  mm(frame: Matrix, local: Matrix): Matrix {
    const p = this.pivots[this.group];
    return under(Matrix.Translation(-p.x, -p.y, -p.z), under(frame, local));
  }

  /** Vertex data of the active finish for a layer. */
  private o(l: WeaponLayer, extra: PartOpts = {}): PartOpts {
    if (EDGE[l] === undefined) return { ...extra };
    const { grime = 0, tone = 1, stipple = 0, wear = 1 } = this.look;
    if (this.cheap) {
      const base = this.cheap(l);
      const s = this.fin === FIN.base || this.fin === FIN.polymer ? null : SUBSTANCE[(Object.keys(FIN) as (keyof typeof FIN)[])[this.fin] as keyof typeof SUBSTANCE];
      const f = (c: number, b: number): number => ((Math.pow(c, 1 / 2.2) * CHEAP_TONE) / Math.max(0.03, b)) * tone;
      const color = s && base ? new Color4(f(s.color[0], base.r), f(s.color[1], base.g), f(s.color[2], base.b), 1) : new Color4(tone, tone, tone, 1);
      return { uvMode: 'gun', ...extra, color };
    }
    return { uvMode: 'gun', ...extra, color: new Color4(tone, tone, tone, 1), fx: [this.fin, wear, grime, stipple] };
  }

  /** Factor written on bevels: brightness without the shader, 1 + wear with it. */
  private edge(l: WeaponLayer): number {
    return this.cheap ? (this.fin === FIN.void || this.fin === FIN.rubber ? 1 : (EDGE[l] ?? 1)) : 2;
  }

  /** Chamfer width for a part whose smallest side is `min` (0 = plain box: LOD 1 and tiny parts). */
  private chamfer(l: WeaponLayer, min: number): number {
    return this.detail && EDGE[l] !== undefined && this.fin !== FIN.void && min >= 0.005 ? Math.min(0.0016, min * 0.14) : 0;
  }

  private addPrism(l: WeaponLayer, m: Matrix, profile: readonly number[], width: number): void {
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < profile.length; i += 2) {
      y0 = Math.min(y0, profile[i] ?? 0);
      y1 = Math.max(y1, profile[i] ?? 0);
    }
    const c = this.chamfer(l, Math.min(width, y1 - y0));
    if (c > 0) this.batch(l).bevelPrism(m, profile, width, c, this.edge(l), this.o(l), true);
    else this.batch(l).prism(m, profile, width, this.o(l));
  }

  // ------------------------------------------------------------------ primitives

  box(l: WeaponLayer, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): this {
    const m = this.m(x, y, z, rx, ry, rz);
    const c = this.chamfer(l, Math.min(sx, sy, sz));
    if (c > 0) this.batch(l).bevelBox(m, sx, sy, sz, c, this.edge(l), this.o(l), true);
    else this.batch(l).box(m, sx, sy, sz, this.o(l));
    return this;
  }

  /** Box without bevels (hidden, tiny or repeated parts). */
  plainBox(l: WeaponLayer, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): this {
    this.batch(l).box(this.m(x, y, z, rx, ry, rz), sx, sy, sz, this.o(l));
    return this;
  }

  /** Box placed from Z range (z0..z1) at given centre x/y. */
  boxZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, sx: number, sy: number): this {
    return this.box(l, x, y, (z0 + z1) / 2, sx, sy, Math.abs(z1 - z0));
  }

  /**
   * Turned part: `profile` = [z0, r0, z1, r1, ...] along local Z of `m`. Bands marked in `bevel` wear like edges.
   * The profile may turn back inside (hollow muzzles); a single [z, r] with cap1 is a disc facing +Z.
   */
  lathe(l: WeaponLayer, m: Matrix, profile: readonly number[], tess: number, o: { cap0?: boolean; cap1?: boolean; bevel?: readonly number[]; inside?: boolean } = {}): this {
    const n = this.t(tess);
    const rings: Ring[] = [];
    for (let i = 0; i < profile.length; i += 2) {
      const z = profile[i] ?? 0;
      const r = profile[i + 1] ?? 0;
      rings.push(Array.from({ length: n }, (_, k): [number, number, number] => [Math.cos((k / n) * Math.PI * 2) * r, Math.sin((k / n) * Math.PI * 2) * r, z]));
    }
    this.batch(l).loft(m, rings, { edge: this.edge(l), cap0: o.cap0, cap1: o.cap1, inside: o.inside, crease: 0.6, rows: rings.slice(1).map((_, i) => o.bevel?.includes(i) ?? false) }, this.o(l, { uvMode: 'keep' }));
    return this;
  }

  /** {@link lathe} along the weapon's Z at (x, y); profile z in weapon space. */
  latheZ(l: WeaponLayer, x: number, y: number, profile: readonly number[], tess: number, o?: { cap0?: boolean; cap1?: boolean; bevel?: readonly number[]; inside?: boolean }): this {
    return this.lathe(l, this.m(x, y, 0), profile, tess, o);
  }

  /** Dark bore: inner wall from the mouth at z back to z - depth, closed at the bottom. */
  bore(l: WeaponLayer, x: number, y: number, z: number, r: number, depth: number, tess = 12): this {
    return this.as(FIN.void, () => this.latheZ(l, x, y, [z - depth, 0.0001, z - depth, r * 1.06, z, r * 1.06], tess, { inside: true }));
  }

  /** Muzzle hole on a flat face at z: dark disc inside a turned, light-catching rim. */
  muzzleHole(l: WeaponLayer, x: number, y: number, z: number, r: number): this {
    this.latheZ(l, x, y, [z - 0.0005, r * 1.4, z + 0.0011, r * 1.22, z + 0.0011, r], 14, { bevel: [0, 1] });
    return this.as(FIN.void, () => this.latheZ(l, x, y, [z + 0.0006, r * 1.03], 14, { cap1: true }));
  }

  private turned(l: WeaponLayer, m: Matrix, d0: number, d1: number, len: number, tess: number): this {
    const d = Math.min(d0, d1);
    const c = this.detail && EDGE[l] !== undefined && this.fin !== FIN.void && d >= 0.0125 && tess >= 10 && len >= 0.004 ? Math.min(0.0011, d * 0.09, len * 0.22) : 0;
    if (c > 0) {
      const k = (d1 - d0) / 2 / len;
      return this.lathe(l, m, [-len / 2, d0 / 2 - c, -len / 2 + c, d0 / 2 + k * c, len / 2 - c, d1 / 2 - k * c, len / 2, d1 / 2 - c], tess, { cap0: true, cap1: true, bevel: [0, 2] });
    }
    this.batch(l).cyl(under(m, tr(0, 0, 0, Math.PI / 2, 0, 0)), d1, d0, len, this.t(tess), this.o(l, { arc: Math.PI * Math.max(d0, d1) }));
    return this;
  }

  /** Cylinder along Z centred at (x,y,z). d1 = front (+Z) diameter, d0 = back diameter. */
  cylZ(l: WeaponLayer, x: number, y: number, z: number, d0: number, d1: number, len: number, tess = 16, rx = 0, ry = 0): this {
    return this.turned(l, this.m(x, y, z, rx, ry, 0), d0, d1, len, tess);
  }

  /** Cylinder along Z from z0 to z1. */
  tubeZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, d0: number, d1 = d0, tess = 16): this {
    return this.cylZ(l, x, y, (z0 + z1) / 2, d0, d1, Math.abs(z1 - z0), tess);
  }

  cylX(l: WeaponLayer, x: number, y: number, z: number, d: number, len: number, tess = 12): this {
    return this.turned(l, this.m(x, y, z, 0, Math.PI / 2, 0), d, d, len, tess);
  }

  /** Cylinder along Y: d0 = bottom, d1 = top diameter. */
  cylY(l: WeaponLayer, x: number, y: number, z: number, d0: number, d1: number, len: number, tess = 12, rx = 0, rz = 0): this {
    return this.turned(l, under(this.m(x, y, z, rx, 0, rz), tr(0, 0, 0, -Math.PI / 2, 0, 0)), d0, d1, len, tess);
  }

  sphere(l: WeaponLayer, x: number, y: number, z: number, d: number, seg = 8): this {
    this.batch(l).sphere(this.m(x, y, z), d, Math.max(4, this.lod ? seg >> 1 : seg), this.o(l, { arc: Math.PI * d }));
    return this;
  }

  ellipsoid(l: WeaponLayer, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, seg = 10): this {
    this.batch(l).ellipsoid(this.m(x, y, z, rx, 0, 0), sx, sy, sz, this.t(seg), this.o(l, { arc: Math.PI * Math.max(sx, sz) }));
    return this;
  }

  torusZ(l: WeaponLayer, x: number, y: number, z: number, d: number, thick: number, tess = 16): this {
    this.batch(l).torus(this.m(x, y, z, Math.PI / 2, 0, 0), d, thick, this.t(tess), this.o(l, { arc: Math.PI * d }));
    return this;
  }

  /** Open tube along Z (see-through): outer / inner radii at the back (z0) and at the front (z1). */
  ringZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, ro0: number, ri0: number, ro1 = ro0, ri1 = ri0, tess = 28): this {
    return this.latheZ(l, x, y, [z0, ri0, z0, ro0, z1, ro1, z1, ri1, z0, ri0], tess);
  }

  /** Open rounded-rectangle frame along Z: clear opening w × h, wall thickness `t`. */
  frameZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, w: number, h: number, t: number, r = 0.004): this {
    const seg = this.lod ? 1 : 4;
    const outer = roundRectLoop(w + t * 2, h + t * 2, r + t, seg);
    const inner = roundRectLoop(w, h, r, seg);
    this.batch(l).loopShell(this.m(x, y, 0), { outer0: outer, outer1: outer, inner0: inner, inner1: inner }, z0, z1, this.cheap ? (EDGE[l] ?? 1) : 1.4, this.o(l));
    return this;
  }

  /** Loft through explicit rings (weapon space, or the space of `frame`). */
  loft(l: WeaponLayer, rings: readonly Ring[], o: Omit<LoftOpts, 'edge'>, frame?: Matrix): this {
    this.batch(l).loft(frame ? this.mm(frame, Matrix.Identity()) : this.m(0, 0, 0), rings, { ...o, edge: this.edge(l) }, this.o(l, { uvMode: 'keep' }));
    return this;
  }

  /**
   * Loft through rounded-rectangle sections along local Z of `frame` (default: the weapon's Z). `seg` = segments per
   * corner; both ends get a bevel of width `bevel` (LOD 0). Corners tighter than 3 mm wear like edges.
   */
  rrLoft(l: WeaponLayer, secs: readonly Section[], seg = 2, bevel = 0.0012, frame?: Matrix): this {
    const s = this.lod ? 1 : seg;
    const rOf = (q: Section): number => Math.min(q.r ?? Math.min(q.w, q.h) * 0.3, Math.min(q.w, q.h) * 0.499);
    const ring = (q: Section, z: number, inset: number): Ring =>
      roundRectLoop(q.w - inset * 2, q.h - inset * 2, Math.max(0.0002, rOf(q) - inset), s).map(([x, y]): [number, number, number] => [x + (q.x ?? 0), y + (q.y ?? 0), z]);
    const rings: Ring[] = [];
    const rows: boolean[] = [];
    const first = secs[0] as Section;
    const last = secs[secs.length - 1] as Section;
    const dir = Math.sign(last.z - first.z) || 1;
    const b = this.lod ? 0 : bevel;
    if (b > 0) {
      rings.push(ring(first, first.z, b));
      rows.push(true);
    }
    secs.forEach((q, i) => {
      rings.push(ring(q, q.z + (b > 0 && i === 0 ? dir * b : b > 0 && i === secs.length - 1 ? -dir * b : 0), 0));
      if (i < secs.length - 1) rows.push(false);
    });
    if (b > 0) {
      rows.push(true);
      rings.push(ring(last, last.z, b));
    }
    const tight = !this.lod && Math.min(...secs.map(rOf)) < 0.003;
    const sides = Array.from({ length: 4 * (s + 1) }, (_, j) => tight && j % (s + 1) < s);
    return this.loft(l, rings, { cap0: true, cap1: true, rows, sides, crease: 0.69 }, frame);
  }

  /**
   * Loft through rounded-rectangle sections in the XZ plane at decreasing heights (grips, magazines, magwells).
   * `d` = depth along Z, `a` = tilt of the section around X. Bands listed in `ribs` wear and shade like bevels.
   */
  column(l: WeaponLayer, secs: readonly { y: number; z: number; w: number; d: number; x?: number; r?: number; a?: number }[], seg = 2, bevel = 0.001, ribs: readonly number[] = []): this {
    const s = this.lod ? 1 : seg;
    const ring = (q: (typeof secs)[number], inset: number, dy: number): Ring => {
      const r = Math.min(q.r ?? Math.min(q.w, q.d) * 0.3, Math.min(q.w, q.d) * 0.499);
      const c = Math.cos(q.a ?? 0);
      const n = Math.sin(q.a ?? 0);
      return roundRectLoop(q.w - inset * 2, q.d - inset * 2, Math.max(0.0002, r - inset), s).map(([x, z]): [number, number, number] => [x + (q.x ?? 0), q.y + z * n - dy * c, q.z + z * c + dy * n]);
    };
    const b = this.lod ? 0 : bevel;
    const rings: Ring[] = [];
    const rows: boolean[] = [];
    const first = secs[0] as (typeof secs)[number];
    const last = secs[secs.length - 1] as (typeof secs)[number];
    if (b > 0) {
      rings.push(ring(first, b, 0));
      rows.push(true);
    }
    secs.forEach((q, i) => {
      rings.push(ring(q, 0, b > 0 && i === 0 ? b : b > 0 && i === secs.length - 1 ? -b : 0));
      if (i < secs.length - 1) rows.push(ribs.includes(i));
    });
    if (b > 0) {
      rows.push(true);
      rings.push(ring(last, b, 0));
    }
    return this.loft(l, rings, { cap0: true, cap1: true, rows, crease: 0.69 });
  }

  /**
   * Bar along Z from z0 to z1 with a polygonal XY section ([x0,y0, x1,y1, ...], convex): every corner is cut by `cut`
   * and wears like an edge, both ends are bevelled. `z` may be per point ([back, front]) for raked ends.
   */
  barZ(l: WeaponLayer, section: readonly number[], z0: number, z1: number, cut = 0.0014, rake?: (y: number) => readonly [number, number]): this {
    const n = section.length / 2;
    const pts: [number, number][] = [];
    const sides: boolean[] = [];
    const at = (i: number): [number, number] => [section[((i + n) % n) * 2] ?? 0, section[((i + n) % n) * 2 + 1] ?? 0];
    for (let i = 0; i < n; i++) {
      const p = at(i);
      if (this.lod) {
        pts.push(p);
        sides.push(false);
        continue;
      }
      for (const q of [at(i - 1), at(i + 1)]) {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const k = Math.min(cut, d * 0.45) / d;
        pts.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]);
      }
      sides.push(true, false);
    }
    let cx = 0;
    let cy = 0;
    for (const p of pts) {
      cx += p[0] / pts.length;
      cy += p[1] / pts.length;
    }
    const c = this.lod ? 0 : cut * 0.8;
    const ring = (front: boolean, inset: number, dz: number): Ring =>
      pts.map(([x, y]): [number, number, number] => {
        const d = Math.hypot(x - cx, y - cy) || 1;
        const r = rake?.(y) ?? [0, 0];
        return [x - ((x - cx) / d) * inset * 1.2, y - ((y - cy) / d) * inset * 1.2, (front ? z1 + r[1] : z0 + r[0]) + dz];
      });
    const rings = c > 0 ? [ring(false, c, 0), ring(false, 0, c), ring(true, 0, -c), ring(true, c, 0)] : [ring(false, 0, 0), ring(true, 0, 0)];
    return this.loft(l, rings, { cap0: true, cap1: true, rows: c > 0 ? [true, false, true] : [false], sides });
  }

  /**
   * Side-profile prism: `profile` = [y0,z0, y1,z1, ...] (convex, any winding) in weapon YZ,
   * extruded along X by `width`, centred at x.
   */
  prism(l: WeaponLayer, x: number, profile: readonly number[], width: number, rx = 0, ry = 0, rz = 0): this {
    this.addPrism(l, this.m(x, 0, 0, rx, ry, rz), profile, width);
    return this;
  }

  /**
   * Like {@link prism} with every outline corner rounded by `cut` and a wider bevel towards the sides (`edge` metres):
   * shells that should not read as slabs.
   */
  shell(l: WeaponLayer, x: number, profile: readonly number[], width: number, cut = 0.004, edge = 0.0025): this {
    const n = profile.length / 2;
    const at = (i: number): [number, number] => [profile[((i + n) % n) * 2] ?? 0, profile[((i + n) % n) * 2 + 1] ?? 0];
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const p = at(i);
      if (this.lod) {
        pts.push(p);
        continue;
      }
      for (const q of [at(i - 1), at(i + 1)]) {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const k = Math.min(cut, d * 0.4) / d;
        pts.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]);
      }
    }
    // inset outline: every side moved inwards by `edge`
    const N = pts.length;
    let area = 0;
    for (let i = 0; i < N; i++) {
      const p = pts[i] as [number, number];
      const q = pts[(i + 1) % N] as [number, number];
      area += p[0] * q[1] - q[0] * p[1];
    }
    const sg = area > 0 ? 1 : -1;
    const nrm = pts.map((p, i): [number, number] => {
      const q = pts[(i + 1) % N] as [number, number];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [(-(q[1] - p[1]) / d) * sg, ((q[0] - p[0]) / d) * sg];
    });
    const inset = pts.map((p, i): [number, number] => {
      const a = nrm[(i + N - 1) % N] as [number, number];
      const b = nrm[i] as [number, number];
      const k = edge / Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]);
      return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k];
    });
    const hx = width / 2;
    const ring = (q: [number, number][], rx: number): Ring => q.map(([y, z]): [number, number, number] => [x + rx, y, z]);
    if (this.lod) return this.loft(l, [ring(pts, -hx), ring(pts, hx)], { cap0: true, cap1: true });
    return this.loft(l, [ring(inset, -hx), ring(pts, -hx + edge), ring(pts, hx - edge), ring(inset, hx)], { cap0: true, cap1: true, rows: [true, false, true], crease: 0.69 });
  }

  /** Prism with an explicit frame (for rotated profiles). */
  prismM(l: WeaponLayer, frame: Matrix, profile: readonly number[], width: number): this {
    this.addPrism(l, this.mm(frame, Matrix.Identity()), profile, width);
    return this;
  }

  /** Quad facing -Z (visible from behind the weapon), centred at (x,y,z). */
  quad(l: WeaponLayer, x: number, y: number, z: number, w: number, h: number, ry = 0): this {
    // Babylon planes face -Z by default (visible from behind the weapon). ry = PI faces forward.
    this.batch(l).plane(this.m(x, y, z, 0, ry, 0), w, h, this.o(l, { uvMode: 'keep', uv: 1 }));
    return this;
  }

  disc(l: WeaponLayer, x: number, y: number, z: number, r: number, ry = 0, tess = 20): this {
    this.batch(l).disc(this.m(x, y, z, 0, ry, 0), r, this.t(tess), this.o(l, { uvMode: 'keep', uv: 1 }));
    return this;
  }

  // ------------------------------------------------------------------ composite helpers

  /**
   * Accessory rail along Z: dovetail teeth over a continuous core. `roll` turns it around the weapon's axis
   * direction (0 = top, PI/2 = left side, -PI/2 = right side, PI = bottom); (x, y) = centre of the mounting face.
   */
  rail(l: WeaponLayer, x: number, y: number, z0: number, z1: number, roll = 0, width = 0.021): this {
    const len = z1 - z0;
    if (len < 0.008) return this;
    const frame = this.m(x, y, 0, 0, 0, roll);
    const w = width / 2;
    const zc = (z0 + z1) / 2;
    if (!this.detail) {
      this.batch(l).box(under(frame, tr(0, 0.0055, zc)), width, 0.011, len, this.o(l));
      return this;
    }
    this.batch(l).box(under(frame, tr(0, 0.0031, zc)), width * 0.72, 0.0064, len, { ...this.o(l), color: this.dim(l, 0.55) });
    const tooth: [number, number][] = [
      [w * 0.74, 0.011],
      [-w * 0.74, 0.011],
      [-w, 0.0082],
      [-w * 0.74, 0.0045],
      [w * 0.74, 0.0045],
      [w, 0.0082],
    ];
    const n = Math.max(1, Math.round(len / 0.0128));
    const pitch = len / n;
    const half = pitch * 0.26;
    const o = this.o(l, { uvMode: 'keep' });
    for (let i = 0; i < n; i++) {
      const z = z0 + pitch * (i + 0.5);
      const ring = (q: number): Ring => tooth.map(([a, b]): [number, number, number] => [a, b, q]);
      this.batch(l).loft(frame, [ring(z - half), ring(z + half)], { edge: this.edge(l), cap0: true, cap1: true, sides: [false, true, false, false, false, true] }, o);
    }
    return this;
  }

  /** Vertex colour of the current look darkened by k (cavities). */
  private dim(l: WeaponLayer, k: number): Color4 {
    const c = this.o(l).color as Color4;
    return new Color4(c.r * k, c.g * k, c.b * k, 1);
  }

  /** Accessory rail on top of a surface at height y. */
  railZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, width = 0.021): this {
    return this.rail(l, x, y, z0, z1, 0, width);
  }

  /** Side rail (on the +X or -X side) along Z, centred at height y. */
  sideRailZ(l: WeaponLayer, side: 1 | -1, x: number, y: number, z0: number, z1: number): this {
    return this.rail(l, x, y, z0, z1, side * -Math.PI / 2);
  }

  /** Bottom rail. */
  bottomRailZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number): this {
    return this.rail(l, x, y, z0, z1, Math.PI);
  }

  /** Socket-head screw / pin on the ±X face: bevelled head with a dark hex recess. */
  pin(l: WeaponLayer, x: number, y: number, z: number, d = 0.006, len = 0.0022): this {
    if (!this.detail) return this;
    const s = x < 0 ? -1 : 1;
    const m = this.m(x, y, z, 0, (s * Math.PI) / 2, 0);
    this.lathe(l, m, [0, d / 2, len, d * 0.4], 8, { cap1: true, bevel: [0] });
    this.as(FIN.void, () => this.lathe(l, m, [len + 0.0001, d * 0.2], 6, { cap1: true }));
    return this;
  }

  /** Pins on both sides of a body of half-width hw. */
  pins2(l: WeaponLayer, hw: number, y: number, z: number, d = 0.006): this {
    this.pin(l, hw, y, z, d);
    this.pin(l, -hw, y, z, d);
    return this;
  }

  /** Oblong slot (dark, slightly proud of the face so it never fights with it) on a face with normal `roll` (see rail). */
  slot(l: WeaponLayer, x: number, y: number, z: number, len: number, h: number, roll: number): this {
    if (!this.detail) return this;
    const frame = this.m(x, y, z, 0, 0, roll);
    const r = h / 2;
    const e = len / 2 - r;
    const pts: [number, number][] = [
      [r, e],
      [r * 0.5, e + r * 0.87],
      [-r * 0.5, e + r * 0.87],
      [-r, e],
      [-r, -e],
      [-r * 0.5, -e - r * 0.87],
      [r * 0.5, -e - r * 0.87],
      [r, -e],
    ];
    const ring = (k: number, up: number): Ring => pts.map(([a, b]): [number, number, number] => [a * k, up, b < 0 ? b - (k - 1) * r : b + (k - 1) * r]);
    // bright rim, dark floor
    this.batch(l).loft(frame, [ring(1.22, -0.0004), ring(1.0, 0.0005)], { edge: this.edge(l), rows: [true] }, this.o(l, { uvMode: 'keep' }));
    this.as(FIN.void, () => this.batch(l).loft(frame, [ring(1.0, 0.00045)], { edge: 1, cap1: true }, this.o(l, { uvMode: 'keep' })));
    return this;
  }

  /** Row of vent slots on both sides between z0..z1. */
  ventsZ(l: WeaponLayer, hw: number, y: number, z0: number, z1: number, n: number, slotH = 0.012, slotL = 0.018): this {
    if (!this.detail) return this;
    const pitch = (z1 - z0) / n;
    for (let i = 0; i < n; i++) {
      const z = z0 + pitch * (i + 0.5);
      this.slot(l, hw, y, z, Math.min(slotL, pitch * 0.75), Math.min(slotH, pitch * 0.6), -Math.PI / 2);
      this.slot(l, -hw, y, z, Math.min(slotL, pitch * 0.75), Math.min(slotH, pitch * 0.6), Math.PI / 2);
    }
    return this;
  }

  /** Rings of countersunk round holes on a tube. */
  holesAroundZ(l: WeaponLayer, y: number, z0: number, z1: number, radius: number, rows: number, perRow: number, holeD: number): this {
    if (!this.detail) return this;
    for (let r = 0; r < rows; r++) {
      const z = z0 + ((z1 - z0) * (r + 0.5)) / rows;
      for (let i = 0; i < perRow; i++) {
        const a = (i / perRow) * Math.PI * 2 + (r % 2) * (Math.PI / perRow);
        // local Z → radial direction
        const m = this.mm(under(tr(0, y, z, 0, 0, a), tr(radius, 0, 0, 0, Math.PI / 2, 0)), Matrix.Identity());
        this.lathe(l, m, [-0.0012, holeD * 0.62, 0.0003, holeD / 2], 8, { bevel: [0] });
        this.as(FIN.void, () => this.lathe(l, m, [0.00025, holeD / 2], 8, { cap1: true }));
      }
    }
    return this;
  }
}
