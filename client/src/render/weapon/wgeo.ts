/**
 * WeaponGeo — build-time accumulator for weapon parts.
 *
 * Weapon space: +Z = muzzle direction, +Y = up, +X = right, metres. Origin = trigger position at
 * bore-axis height (bore axis = Y 0). Parts are appended per (group, layer). Each group is a
 * separately transformable node ('static', 'mag', 'action'); its geometry is stored relative to
 * the group's pivot so the node can be animated (mag drop, bolt travel, slide, pump, cylinder).
 */
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { GeoBatch, circleLoop, roundRectLoop, tr, under } from '../geo';
import type { WeaponLayer } from './wmat';

export type WeaponGroup = 'static' | 'mag' | 'action';

/** Brightness of worn edges (chamfers) per layer: bare metal shows on metal/paint, polymer barely. */
const EDGE: Partial<Record<WeaponLayer, number>> = { body: 1.5, sec: 1.3, metal: 2.1, dark: 1.8, mag: 1.7 };

export class WeaponGeo {
  readonly batches = new Map<string, { group: WeaponGroup; layer: WeaponLayer; geo: GeoBatch }>();
  readonly pivots: Record<WeaponGroup, Vector3> = {
    static: Vector3.Zero(),
    mag: Vector3.Zero(),
    action: Vector3.Zero(),
  };
  /** Active group for helper calls (set with `inGroup`). */
  group: WeaponGroup = 'static';

  constructor(
    readonly lod: 0 | 1,
    private readonly uvScaleOf: (layer: WeaponLayer) => number,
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

  batch(layer: WeaponLayer, group: WeaponGroup = this.group): GeoBatch {
    const key = `${group}|${layer}`;
    let b = this.batches.get(key);
    if (!b) {
      b = { group, layer, geo: new GeoBatch(this.uvScaleOf(layer)) };
      this.batches.set(key, b);
    }
    return b.geo;
  }

  /** Transform adjusted by the active group's pivot. */
  m(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): Matrix {
    const p = this.pivots[this.group];
    return tr(x - p.x, y - p.y, z - p.z, rx, ry, rz, sx, sy, sz);
  }

  /** Composes a local matrix under a frame matrix, then pivot-adjusts. */
  mm(frame: Matrix, local: Matrix): Matrix {
    const p = this.pivots[this.group];
    return under(under(frame, local), Matrix.Translation(-p.x, -p.y, -p.z));
  }

  /** Chamfer width for a part whose smallest side is `min` (0 = plain box: LOD 1 and tiny parts). */
  private chamfer(l: WeaponLayer, min: number): number {
    return this.detail && EDGE[l] !== undefined && min >= 0.0055 ? Math.min(0.0016, min * 0.13) : 0;
  }

  private addPrism(l: WeaponLayer, m: Matrix, profile: readonly number[], width: number): void {
    const o = { uvMode: l === 'body' ? 'world' : 'box' } as const;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < profile.length; i += 2) {
      y0 = Math.min(y0, profile[i] ?? 0);
      y1 = Math.max(y1, profile[i] ?? 0);
    }
    const c = this.chamfer(l, Math.min(width, y1 - y0));
    if (c > 0) this.batch(l).bevelPrism(m, profile, width, c, EDGE[l] ?? 1, o);
    else this.batch(l).prism(m, profile, width, o);
  }

  // ------------------------------------------------------------------ primitives

  box(l: WeaponLayer, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): this {
    const o = { uvMode: l === 'body' ? 'world' : 'box' } as const;
    const m = this.m(x, y, z, rx, ry, rz);
    const c = this.chamfer(l, Math.min(sx, sy, sz));
    if (c > 0) this.batch(l).bevelBox(m, sx, sy, sz, c, EDGE[l] ?? 1, o);
    else this.batch(l).box(m, sx, sy, sz, o);
    return this;
  }

  /** Box placed from Z range (z0..z1) at given centre x/y. */
  boxZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, sx: number, sy: number): this {
    return this.box(l, x, y, (z0 + z1) / 2, sx, sy, Math.abs(z1 - z0));
  }

  /** Cylinder along Z centred at (x,y,z). d1 = front (+Z) diameter, d0 = back diameter. */
  cylZ(l: WeaponLayer, x: number, y: number, z: number, d0: number, d1: number, len: number, tess = 16, rx = 0, ry = 0): this {
    // CreateCylinder: diameterTop at +Y. Rotating +90° about X maps +Y → +Z.
    this.batch(l).cyl(this.m(x, y, z, Math.PI / 2 + rx, ry, 0), d1, d0, len, this.t(tess), { uvMode: l === 'body' ? 'world' : 'box' });
    return this;
  }

  /** Cylinder along Z from z0 to z1. */
  tubeZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, d0: number, d1 = d0, tess = 16): this {
    return this.cylZ(l, x, y, (z0 + z1) / 2, d0, d1, Math.abs(z1 - z0), tess);
  }

  cylX(l: WeaponLayer, x: number, y: number, z: number, d: number, len: number, tess = 12): this {
    this.batch(l).cyl(this.m(x, y, z, 0, 0, Math.PI / 2), d, d, len, this.t(tess), { uvMode: l === 'body' ? 'world' : 'box' });
    return this;
  }

  cylY(l: WeaponLayer, x: number, y: number, z: number, d0: number, d1: number, len: number, tess = 12, rx = 0, rz = 0): this {
    this.batch(l).cyl(this.m(x, y, z, rx, 0, rz), d1, d0, len, this.t(tess), { uvMode: l === 'body' ? 'world' : 'box' });
    return this;
  }

  sphere(l: WeaponLayer, x: number, y: number, z: number, d: number, seg = 8): this {
    this.batch(l).sphere(this.m(x, y, z), d, Math.max(4, this.lod ? seg >> 1 : seg));
    return this;
  }

  torusZ(l: WeaponLayer, x: number, y: number, z: number, d: number, thick: number, tess = 16): this {
    this.batch(l).torus(this.m(x, y, z, Math.PI / 2, 0, 0), d, thick, this.t(tess));
    return this;
  }

  /** Open tube along Z (see-through): outer / inner radii at the back (z0) and at the front (z1). */
  ringZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, ro0: number, ri0: number, ro1 = ro0, ri1 = ri0, tess = 28): this {
    const n = this.t(tess);
    this.batch(l).loopShell(
      this.m(x, y, 0),
      { outer0: circleLoop(ro0, n), outer1: circleLoop(ro1, n), inner0: circleLoop(ri0, n), inner1: circleLoop(ri1, n), smooth: true },
      z0,
      z1,
      EDGE[l] ?? 1,
    );
    return this;
  }

  /** Open rounded-rectangle frame along Z: clear opening w × h, wall thickness `t`. */
  frameZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, w: number, h: number, t: number, r = 0.004): this {
    const seg = this.lod ? 1 : 4;
    const outer = roundRectLoop(w + t * 2, h + t * 2, r + t, seg);
    const inner = roundRectLoop(w, h, r, seg);
    this.batch(l).loopShell(this.m(x, y, 0), { outer0: outer, outer1: outer, inner0: inner, inner1: inner }, z0, z1, EDGE[l] ?? 1);
    return this;
  }

  /**
   * Side-profile prism: `profile` = [y0,z0, y1,z1, ...] (convex, any winding) in weapon YZ,
   * extruded along X by `width`, centred at x.
   */
  prism(l: WeaponLayer, x: number, profile: readonly number[], width: number, rx = 0, ry = 0, rz = 0): this {
    this.addPrism(l, this.m(x, 0, 0, rx, ry, rz), profile, width);
    return this;
  }

  /** Prism with an explicit frame (for rotated profiles). */
  prismM(l: WeaponLayer, frame: Matrix, profile: readonly number[], width: number): this {
    const p = this.pivots[this.group];
    this.addPrism(l, under(frame, Matrix.Translation(-p.x, -p.y, -p.z)), profile, width);
    return this;
  }

  /** Quad facing -Z (visible from behind the weapon), centred at (x,y,z). */
  quad(l: WeaponLayer, x: number, y: number, z: number, w: number, h: number, ry = 0): this {
    // Babylon planes face -Z by default (visible from behind the weapon). ry = PI faces forward.
    this.batch(l).plane(this.m(x, y, z, 0, ry, 0), w, h, { uvMode: 'keep', uv: 1 });
    return this;
  }

  disc(l: WeaponLayer, x: number, y: number, z: number, r: number, ry = 0, tess = 20): this {
    this.batch(l).disc(this.m(x, y, z, 0, ry, 0), r, this.t(tess), { uvMode: 'keep', uv: 1 });
    return this;
  }

  // ------------------------------------------------------------------ composite helpers

  /** Picatinny rail along Z on top of a surface at height y (base + cross slots). */
  railZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number, width = 0.021): this {
    const len = z1 - z0;
    this.box(l, x, y + 0.004, (z0 + z1) / 2, width, 0.008, len);
    if (this.detail) {
      const n = Math.max(2, Math.floor(len / 0.01));
      const pitch = len / n;
      for (let i = 0; i < n; i++) {
        const z = z0 + pitch * (i + 0.5);
        this.box(l, x, y + 0.0095, z, width * 1.02, 0.003, pitch * 0.55);
      }
    } else {
      this.box(l, x, y + 0.0095, (z0 + z1) / 2, width * 0.96, 0.003, len);
    }
    return this;
  }

  /** Side rail (on the +X or -X side) along Z, centred at height y. */
  sideRailZ(l: WeaponLayer, side: 1 | -1, x: number, y: number, z0: number, z1: number): this {
    const len = z1 - z0;
    this.box(l, x + side * 0.004, y, (z0 + z1) / 2, 0.008, 0.019, len);
    if (this.detail) {
      const n = Math.max(2, Math.floor(len / 0.01));
      const pitch = len / n;
      for (let i = 0; i < n; i++) this.box(l, x + side * 0.0095, y, z0 + pitch * (i + 0.5), 0.003, 0.02, pitch * 0.55);
    }
    return this;
  }

  /** Bottom rail. */
  bottomRailZ(l: WeaponLayer, x: number, y: number, z0: number, z1: number): this {
    const len = z1 - z0;
    this.box(l, x, y - 0.004, (z0 + z1) / 2, 0.021, 0.008, len);
    if (this.detail) {
      const n = Math.max(2, Math.floor(len / 0.01));
      const pitch = len / n;
      for (let i = 0; i < n; i++) this.box(l, x, y - 0.0095, z0 + pitch * (i + 0.5), 0.0214, 0.003, pitch * 0.55);
    }
    return this;
  }

  /** Small screw/pin head on the ±X face. */
  pin(l: WeaponLayer, x: number, y: number, z: number, d = 0.006, len = 0.004): this {
    if (!this.detail) return this;
    return this.cylX(l, x, y, z, d, len, 8);
  }

  /** Pins on both sides of a body of half-width hw. */
  pins2(l: WeaponLayer, hw: number, y: number, z: number, d = 0.006): this {
    this.pin(l, hw, y, z, d);
    this.pin(l, -hw, y, z, d);
    return this;
  }

  /** Row of vent slots (dark recessed boxes) on both sides between z0..z1. */
  ventsZ(l: WeaponLayer, hw: number, y: number, z0: number, z1: number, n: number, slotH = 0.012, slotL = 0.018): this {
    if (!this.detail) return this;
    const pitch = (z1 - z0) / n;
    for (let i = 0; i < n; i++) {
      const z = z0 + pitch * (i + 0.5);
      this.box(l, hw, y, z, 0.004, slotH, Math.min(slotL, pitch * 0.7));
      this.box(l, -hw, y, z, 0.004, slotH, Math.min(slotL, pitch * 0.7));
    }
    return this;
  }

  /** Ring of round holes approximated by short dark cylinders around a tube. */
  holesAroundZ(l: WeaponLayer, y: number, z0: number, z1: number, radius: number, rows: number, perRow: number, holeD: number): this {
    if (!this.detail) return this;
    for (let r = 0; r < rows; r++) {
      const z = z0 + ((z1 - z0) * (r + 0.5)) / rows;
      for (let i = 0; i < perRow; i++) {
        const a = (i / perRow) * Math.PI * 2 + (r % 2) * (Math.PI / perRow);
        const cx = Math.cos(a) * radius;
        const cy = Math.sin(a) * radius;
        // hole cylinder oriented radially: rotate Y-axis cylinder to the radial direction (in XY plane)
        this.batch(l).cyl(this.m(cx, y + cy, z, 0, 0, a - Math.PI / 2), holeD, holeD, 0.004, 6);
      }
    }
    return this;
  }
}
