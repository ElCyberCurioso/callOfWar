/**
 * Gloved hand geometry (multi-part: palm, 4 three-segment fingers, 2-segment thumb, knuckle armour,
 * cuff), shared by avatars and first-person arms.
 *
 * Hand bone frame (RIGHT hand, rest pose hanging at the side): origin = wrist, -Y = towards the
 * fingertips, palm faces -X (body midline), thumb on the +Z side, back of the hand +X.
 * The LEFT hand is the mirror image (pass side = -1): palm faces +X.
 * `curl` 0..1.3 closes the fingers around a grip (1 ≈ pistol grip, 0.7 ≈ handguard support).
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { GeoBatch, tr, under, type PartOpts } from '../geo';

const UP = new Vector3(0, 1, 0);

/** Matrix placing a Y-aligned primitive between points a and b (centre at midpoint). */
export function segmentMatrix(a: Vector3, b: Vector3, sx = 1, sz = 1): { m: Matrix; len: number } {
  const d = b.subtract(a);
  const len = d.length();
  const q = new Quaternion();
  if (len > 1e-6) Quaternion.FromUnitVectorsToRef(UP, d.scale(1 / len), q);
  const mid = a.add(b).scaleInPlace(0.5);
  return { m: Matrix.Compose(new Vector3(sx, 1, sz), q, mid), len };
}

function seg(g: GeoBatch, frame: Matrix, a: Vector3, b: Vector3, w: number, t: number, o: PartOpts): void {
  const { m, len } = segmentMatrix(a, b);
  g.bevelBox(under(frame, m), t, len + w * 0.35, w, Math.min(t, w) * 0.24, 1.06, o);
}

export interface HandOpts {
  curl: number;
  lod: 0 | 1;
  /** Bone index for skinned builds. */
  bone?: number;
  /** Scale (viewmodel hands are slightly larger for readability). */
  scale?: number;
}

/**
 * Appends a gloved hand. `frame` = model-space frame of the wrist (hand bone rest frame).
 * Glove parts go to `glove`, knuckle armour/strap to `gear`, cuff to `cuff` (sleeve material).
 */
export function addHand(glove: GeoBatch, gear: GeoBatch | null, cuff: GeoBatch | null, frame: Matrix, side: 1 | -1, o: HandOpts): void {
  const s = o.scale ?? 1;
  const f = under(frame, Matrix.Scaling(side * s, s, s));
  const po: PartOpts = o.bone !== undefined ? { bone: o.bone } : {};
  // cuff / wrist
  if (cuff) cuff.cyl(under(f, tr(0, 0.012, 0, 0, 0, 0, 1, 1, 0.82)), 0.066, 0.062, 0.03, o.lod ? 8 : 12, po);
  glove.cyl(under(f, tr(0, -0.008, 0, 0, 0, 0, 1, 1, 0.85)), 0.056, 0.058, 0.022, o.lod ? 8 : 12, po);
  // palm block + heel
  if (o.lod) glove.box(under(f, tr(-0.001, -0.052, 0.0)), 0.03, 0.07, 0.08, po);
  else glove.bevelBox(under(f, tr(-0.001, -0.052, 0.0)), 0.03, 0.07, 0.08, 0.008, 1.06, po);
  if (!o.lod) glove.ellipsoid(under(f, tr(-0.006, -0.03, -0.004)), 0.032, 0.05, 0.078, 6, po);
  const curl = o.curl;
  if (o.lod) {
    // mitten: one curled block for the fingers
    const a0 = -curl * 0.9;
    glove.box(under(f, tr(-0.01 + Math.sin(a0) * 0.02, -0.1 + (1 - Math.cos(a0)) * 0.01, 0, 0, 0, a0)), 0.026, 0.05, 0.074, po);
    glove.box(under(f, tr(-0.014, -0.045, 0.045, -0.5, 0, -0.6)), 0.02, 0.05, 0.02, po);
    return;
  }
  // fingers: index (+Z) → pinky (-Z)
  const lens = [1, 1.08, 1.0, 0.82];
  for (let i = 0; i < 4; i++) {
    const z = 0.03 - i * 0.02;
    const L = lens[i] as number;
    const th = i === 3 ? 0.0155 : 0.0175;
    const segs = [0.044 * L, 0.028 * L, 0.022 * L];
    const angs = [-curl * 0.55, -curl * 1.5, -curl * 2.35];
    let p = new Vector3(-0.002, -0.088, z);
    for (let k = 0; k < 3; k++) {
      const a = angs[k] as number;
      const d = new Vector3(Math.sin(a), -Math.cos(a), 0);
      const q = p.add(d.scale(segs[k] as number));
      seg(glove, f, p, q, th, th * 0.95, po);
      p = q;
    }
  }
  // thumb (wraps across the grip)
  const t0 = new Vector3(-0.012, -0.03, 0.036);
  const t1 = t0.add(new Vector3(-0.18 - curl * 0.2, -0.55, 0.75).normalize().scale(0.04));
  const t2 = t1.add(new Vector3(-0.35 - curl * 0.5, -0.5, 0.45 - curl * 0.3).normalize().scale(0.032));
  seg(glove, f, t0, t1, 0.02, 0.019, po);
  seg(glove, f, t1, t2, 0.018, 0.017, po);
  // knuckle armour + back plate + strap
  if (gear) {
    gear.box(under(f, tr(0.017, -0.086, 0.0, 0, 0, 0.1)), 0.008, 0.018, 0.078, po);
    gear.box(under(f, tr(0.016, -0.05, 0.0)), 0.006, 0.036, 0.062, po);
    gear.box(under(f, tr(0.0, -0.012, 0.0)), 0.04, 0.012, 0.064, po);
  }
}
