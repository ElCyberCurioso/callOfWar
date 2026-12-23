/**
 * Gloved hand geometry (lofted palm with thenar pad, 4 three-segment fingers, thumb, moulded knuckle guard,
 * finger armour, leather palm, wrist strap), shared by avatars and first-person arms.
 *
 * Hand bone frame (RIGHT hand, rest pose hanging at the side): origin = wrist, -Y = towards the
 * fingertips, palm faces -X (body midline), thumb on the +Z side, back of the hand +X.
 * The LEFT hand is the mirror image (pass side = -1): palm faces +X.
 * `curl` 0..1.3 closes the fingers around a grip (1 ≈ pistol grip, 0.7 ≈ handguard support).
 */
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { tr, under } from '../geo';
import { PAINT, type Kit } from './kit';
import { gauss } from './cloth';
import { smooth, type P3, type RGB, type Ring, type SkinGeo, type SkinOpts } from './skinGeo';

export interface HandOpts {
  curl: number;
  /** 0 = mitten (far), 1 = soldier, 2 = first person. */
  detail: 0 | 1 | 2;
  bone: number;
  /** Scale (viewmodel hands are slightly larger for readability). */
  scale?: number;
  /** Forearm bone and model height of the wrist: the glove's wrist follows both when the hand bends. */
  wrist?: { bone: number; y: number };
}

/** Palm cross-sections: x = thickness (back of the hand +), z = width. */
const PALM: readonly Ring[] = [
  { y: 0.03, a: 0.027, b: 0.031, n: 2.2 },
  { y: 0.026, a: 0.031, b: 0.035, n: 2.2 },
  { y: 0.002, a: 0.0275, b: 0.0305, n: 2.2, div: 2 },
  { y: -0.014, a: 0.0245, b: 0.03, bb: 0.03, n: 2.3 },
  { y: -0.034, a: 0.021, b: 0.037, bb: 0.036, n: 2.6, div: 2 },
  { y: -0.062, a: 0.0185, b: 0.0405, bb: 0.0405, n: 3, div: 2 },
  { y: -0.088, a: 0.0165, b: 0.0405, bb: 0.0405, n: 3.2 },
  { y: -0.097, a: 0.011, b: 0.036, bb: 0.036, n: 3 },
];

/** Tapered finger along a polyline of joints, thicker at the knuckles, closed at the tip. */
function finger(g: SkinGeo, f: Matrix, joints: readonly Vector3[], r0: number, r1: number, nu: number, per: number, o: SkinOpts & { shade?: (t: number) => RGB }): { p: Vector3; t: Vector3; r: number }[] {
  // rows: `per` per phalanx, plus a rounded tip
  const rows: { p: Vector3; t: Vector3; r: number }[] = [];
  const n = joints.length - 1;
  const dir = (i: number): Vector3 => (joints[i + 1] as Vector3).subtract(joints[i] as Vector3).normalize();
  for (let i = 0; i < n; i++)
    for (let k = 0; k < per; k++) {
      const w = k / per;
      const p = Vector3.Lerp(joints[i] as Vector3, joints[i + 1] as Vector3, w);
      const d = dir(i);
      const t = k === 0 && i > 0 ? d.add(dir(i - 1)).normalize() : d;
      const s = (i + w) / n;
      // knuckle swelling, glove creases next to the joints
      const kn = i > 0 ? gauss(w / 0.22) : 0;
      const kn2 = i < n - 1 ? gauss((1 - w) / 0.22) : 0;
      rows.push({ p, t, r: (r0 + (r1 - r0) * s) * (1 + 0.07 * (kn + kn2) - 0.05 * gauss((w - 0.3) / 0.12) * (i > 0 ? 1 : 0)) });
    }
  const e = joints[n] as Vector3;
  const d = dir(n - 1);
  if (per > 3) rows.push({ p: e.subtract(d.scale(r1 * 0.75)), t: d, r: r1 });
  rows.push({ p: e.subtract(d.scale(r1 * 0.25)), t: d, r: r1 * 0.8 });
  rows.push({ p: e, t: d, r: r1 * 0.34 });
  const Z = new Vector3(0, 0, 1);
  const fr = rows.map((q) => {
    const x = Vector3.Cross(q.t, Z).normalize();
    return { x, z: Vector3.Cross(x, q.t).normalize() };
  });
  g.grid(
    f,
    Array.from({ length: nu + 1 }, (_, i) => i / nu),
    rows.map((_, i) => i),
    (u, v) => {
      const q = rows[v]!;
      const a = u * Math.PI * 2;
      const c = Math.cos(a) * q.r;
      const s = Math.sin(a) * q.r * 0.94;
      const { x, z } = fr[v]!;
      return [q.p.x + x.x * c + z.x * s, q.p.y + x.y * c + z.y * s, q.p.z + x.z * c + z.z * s];
    },
    { ...o, closed: true, cap1: true, color: o.shade ? (_u, v) => o.shade!(v / (rows.length - 1)) : o.color },
  );
  return rows;
}

/** Matrix with +Z = outward normal and +Y = along the finger, at a point. */
function facing(p: Vector3, out: Vector3, along: Vector3): Matrix {
  const z = out.normalizeToNew();
  const y = along.subtract(z.scale(Vector3.Dot(along, z))).normalize();
  const x = Vector3.Cross(y, z);
  return Matrix.FromValues(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, p.x, p.y, p.z, 1);
}

/** Appends a gloved hand. `frame` = model-space frame of the wrist (hand bone rest frame). */
export function addHand(k: Kit, frame: Matrix, side: 1 | -1, o: HandOpts): void {
  const s = o.scale ?? 1;
  const f = under(frame, Matrix.Scaling(side * s, s, s));
  const H = k.g('gloves');
  const G = k.g('gear');
  const po = { bone: o.bone };
  const curl = o.curl;
  const d2 = o.detail === 2;
  if (o.detail === 0) {
    H.tube(f, [PALM[1]!, PALM[3]!, PALM[5]!, PALM[7]!], { nu: 7, ...po, cap1: true });
    const a0 = -curl * 0.9;
    H.softBox(under(f, tr(-0.01 + Math.sin(a0) * 0.02, -0.1 + (1 - Math.cos(a0)) * 0.01, 0, 0, 0, a0)), 0.028, 0.052, 0.076, 0.008, po);
    H.softBox(under(f, tr(-0.016, -0.045, 0.043, -0.5, 0, -0.6)), 0.021, 0.052, 0.021, 0.006, po);
    return;
  }
  const palmDark = k.tone(0.6);
  const wr = o.wrist;
  const soft: SkinOpts = wr ? { weight: (_x, y) => [o.bone, wr.bone, smooth(wr.y - 0.014, wr.y + 0.03, y)] } : po;
  H.tube(f, PALM, {
    nu: d2 ? 26 : 9,
    rows: d2 ? 2.4 : 1,
    seam: 0,
    ...soft,
    cap1: true,
    disp: (p, y) => {
      const c = Math.cos(p);
      const n = Math.sin(p);
      // thenar and hypothenar pads, tendons, wrist creases
      const thenar = 0.011 * gauss((y + 0.036) / 0.02) * smooth(0.2, -0.7, c) * smooth(-0.3, 0.6, n);
      const heel = 0.005 * gauss((y + 0.04) / 0.022) * smooth(0.2, -0.7, c) * smooth(0.3, -0.6, n);
      const tendon = c > 0.3 ? 0.0011 * Math.cos(n * 10.5) * smooth(-0.03, -0.075, y) : 0;
      const crease = 0.0022 * Math.sin(y * 330 + 1.5 * Math.sin(p * 2)) * gauss((y + 0.006) / 0.013);
      return thenar + heel + tendon + crease;
    },
    tint: (p) => (Math.cos(p) < -0.25 ? palmDark : [1, 1, 1]),
  });

  // fingers: index (+Z) → pinky (-Z)
  const lens = [1, 1.08, 1.0, 0.82];
  const angs = [-curl * 0.55, -curl * 1.5, -curl * 2.35];
  const rubber = k.paint(PAINT.rubber, 1.15);
  const poly = k.paint(PAINT.poly, 1.2);
  const nu = d2 ? 12 : 6;
  const per = d2 ? 5 : 2;
  for (let i = 0; i < 4; i++) {
    const z = 0.0295 - i * 0.0197;
    const L = lens[i] as number;
    const r = i === 3 ? 0.0084 : 0.0095;
    const segs = [0.044 * L, 0.028 * L, 0.024 * L];
    const joints = [new Vector3(-0.002, -0.083, z)];
    for (let j = 0; j < 3; j++) {
      const a = angs[j] as number;
      const l = (segs[j] as number) + (j === 0 ? 0.005 : 0);
      joints.push((joints[j] as Vector3).add(new Vector3(Math.sin(a) * l, -Math.cos(a) * l, 0)));
    }
    finger(H, f, joints, r * 1.04, r * 0.84, nu, per, { ...po, shade: (t) => (t > 0.86 ? k.tone(0.72) : [1, 1, 1]) });
    // armour on the back of the first two phalanges, seam piping
    for (let j = 0; j < (d2 ? 2 : 1); j++) {
      const a = angs[j] as number;
      const back = new Vector3(Math.cos(a), Math.sin(a), 0);
      const along = new Vector3(-Math.sin(a), Math.cos(a), 0);
      const mid = Vector3.Lerp(joints[j] as Vector3, joints[j + 1] as Vector3, j === 0 ? 0.6 : 0.5).add(back.scale(r * 0.9));
      if (d2) G.shell(under(f, facing(mid, back, along)), { R: r * 1.35, hw: r * 0.78, hh: (segs[j] as number) * 0.3, t: 0.0028, dome: 0.0014, n: 3.4 }, 12, [0, 0.7], { ...po, color: poly });
      else G.bit(under(f, facing(mid, back, along)), r * 1.5, (segs[j] as number) * 0.55, 0.004, { ...po, color: poly });
    }
    if (d2)
      for (const sd of [1, -1]) {
        const path = [0.35, 1, 1.5, 2, 2.5, 2.85].map((q): [number, number, number, number, number, number] => {
          const j = Math.min(2, Math.floor(q));
          const p = Vector3.Lerp(joints[j] as Vector3, joints[j + 1] as Vector3, q - j);
          return [p.x, p.y, p.z + sd * r * (0.985 - 0.045 * q), 0, 0, sd];
        });
        H.strap(f, path, 0.0016, 0.0007, { ...po, color: k.tone(0.45), ends: false });
      }
  }
  // thumb (wraps across the grip)
  const t0 = new Vector3(-0.012, -0.027, 0.032);
  const t1 = t0.add(new Vector3(-0.18 - curl * 0.2, -0.55, 0.75).normalize().scale(0.043));
  const t2 = t1.add(new Vector3(-0.35 - curl * 0.5, -0.5, 0.45 - curl * 0.3).normalize().scale(0.038));
  finger(H, f, [t0, t1, t2], 0.0128, 0.0094, nu, d2 ? 6 : 2, { ...po, shade: (t) => (t > 0.8 ? k.tone(0.72) : [1, 1, 1]) });

  // knuckle guard: one moulded shell with four bumps
  const kn = under(f, tr(0.0115, -0.083, 0, 0, Math.PI / 2, 0.16));
  G.shell(kn, { R: 0.09, hw: 0.0385, hh: 0.0135, t: 0.0052, n: 3.2, lift: (x) => 0.0038 * Math.pow(Math.abs(Math.sin((x * 2 + 2) * Math.PI * 0.5)), 0.7) }, d2 ? 40 : 10, d2 ? [0, 0.35, 0.7, 0.9] : [0, 0.7], { ...po, color: poly });
  // back-of-hand panel
  if (d2) G.shell(under(f, tr(0.0135, -0.052, 0, 0, Math.PI / 2, 0.08)), { R: 0.07, hw: 0.026, hh: 0.0145, t: 0.0035, dome: 0.001, n: 4 }, 24, [0, 0.8], { ...po, color: rubber });
  else G.softBox(under(f, tr(0.0185, -0.052, 0, 0, 0, 0.08)), 0.005, 0.028, 0.05, 0.002, { ...po, color: rubber });

  // leather palm: grip patch and thumb crotch
  if (d2) {
    G.shell(under(f, tr(-0.0135, -0.066, -0.004, 0, -Math.PI / 2, 0)), { R: 0.08, hw: 0.033, hh: 0.021, t: 0.0055, n: 3.5 }, 24, [0.4, 0.85], { ...po, color: k.paint([0.05, 0.042, 0.034]) });
    for (let i = 0; i < 3; i++) H.strap(f, [-0.028, -0.01, 0.01, 0.028].map((z): [number, number, number, number, number, number] => [0.0185 - z * z * 4, -0.028 - i * 0.0042, z, 1, 0, z * 8]), 0.0014, 0.0008, { ...po, color: k.tone(0.45), ends: false });
  }

  // wrist strap: webbing with a hook-and-loop end and a pull tab
  const ring = (y: number, off: number, n: number, a0: number, a1: number): [number, number, number, number, number, number][] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = a0 + ((a1 - a0) * i) / n;
      const p: P3 = [Math.cos(a) * (0.0255 + off), y, Math.sin(a) * (0.0302 + off)];
      return [...p, Math.cos(a), 0, Math.sin(a) * 0.85];
    });
  G.strap(f, ring(-0.009, 0.0008, d2 ? 26 : 10, 0, Math.PI * 2), d2 ? 0.019 : 0.018, 0.0028, { ...soft, color: rubber, ends: false });
  G.strap(f, ring(-0.009, 0.0036, d2 ? 7 : 3, -0.75, 0.75), 0.0165, 0.0022, { ...soft, color: k.paint(PAINT.polyGrey, 0.75) });
  if (d2) {
    G.strap(f, ring(-0.009, 0.006, 3, 0.78, 1.15), 0.012, 0.0014, { ...soft, color: k.paint(k.vest, 1) });
    // gauntlet hem
    H.tube(f, [{ y: 0.024, a: 0.0312, b: 0.0352, n: 2.2 }, { y: 0.0265, a: 0.0328, b: 0.0368, n: 2.2 }, { y: 0.0305, a: 0.0328, b: 0.0368, n: 2.2 }, { y: 0.032, a: 0.0305, b: 0.0345, n: 2.2 }, { y: 0.028, a: 0.0275, b: 0.0315, n: 2.2 }], { nu: 26, seam: 0, ...soft, color: k.tone(0.7) });
  }
}
