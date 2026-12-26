/**
 * Joints of the left glove of the first person view. The glove is modelled closed around a grip; these bones let it
 * open, hold a flat thing between thumb and fingers, or press a button. The four fingers move together.
 *
 * Hand frame (left): origin in the wrist, -Y towards the fingers, +X out of the palm, +Z on the side of the thumb.
 */
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { lerp, smoothstep } from '../../animation/easing';
import type { BoneSpec } from './rig';

/** Size of the glove (tools/blender/arms.py) over the measures of tools/blender/hand.py. */
const K = 1.04;
/** Bend of each phalanx in the modelled glove, from straight (-Y) towards the palm (+X). */
const CURL = [0.45, 1.5, 2.5] as const;
const SEG = [0.049 * K, 0.028 * K, 0.024 * K] as const;
const KNUCKLE = [0.002 * K, -0.083 * K] as const;
/** Length of each finger over the middle one, from the index. */
const LENS = [1, 1.08, 1, 0.82] as const;
const PITCH = 0.0197 * K;
const FIRST = 0.0295 * K;

type V3 = readonly [number, number, number];
const unit = (x: number, y: number, z: number): V3 => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
/** Thumb: root, and direction and length of its two parts. */
const T0: V3 = [0.012 * K, -0.027 * K, 0.032 * K];
const D1 = unit(0.18 + 0.95 * 0.2, -0.55, 0.75);
const D2 = unit(0.35 + 0.95 * 0.5, -0.5, 0.45 - 0.95 * 0.3);
const L1 = 0.043 * K;
const L2 = 0.038 * K;

const joint = (i: number): readonly [number, number] => {
  let x: number = KNUCKLE[0];
  let y: number = KNUCKLE[1];
  for (let j = 0; j < i; j++) {
    x += Math.sin(CURL[j]!) * SEG[j]! * 0.98;
    y -= Math.cos(CURL[j]!) * SEG[j]! * 0.98;
  }
  return [x, y];
};
const J1 = joint(1);
const J2 = joint(2);

/** Append to the bones of the arms: without them the glove stays as it was modelled. */
export const FP_HAND_BONES: readonly BoneSpec[] = [
  { name: 'fingersL1', parent: 'handL', x: KNUCKLE[0], y: KNUCKLE[1], z: 0 },
  { name: 'fingersL2', parent: 'fingersL1', x: J1[0] - KNUCKLE[0], y: J1[1] - KNUCKLE[1], z: 0 },
  { name: 'fingersL3', parent: 'fingersL2', x: J2[0] - J1[0], y: J2[1] - J1[1], z: 0 },
  { name: 'thumbL1', parent: 'handL', x: T0[0], y: T0[1], z: T0[2] },
  { name: 'thumbL2', parent: 'thumbL1', x: D1[0] * L1, y: D1[1] * L1, z: D1[2] * L1 },
];

export type FpHandBone = 'handL' | 'fingersL1' | 'fingersL2' | 'fingersL3' | 'thumbL1' | 'thumbL2';
export interface HandWeight {
  a: FpHandBone;
  b: FpHandBone;
  /** Weight of `b`. */
  w: number;
}

const FINGERS = ['handL', 'fingersL1', 'fingersL2', 'fingersL3'] as const;

/** Distance from a point to a segment, squared, and how far along it lies (0..1, unclamped in `u`). */
function toSegment(p: V3, a: V3, d: V3, len: number, out: { d2: number; u: number }): void {
  const u = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / len;
  const c = Math.min(1, Math.max(0, u)) * len;
  out.u = u;
  out.d2 = (p[0] - a[0] - d[0] * c) ** 2 + (p[1] - a[1] - d[1] * c) ** 2 + (p[2] - a[2] - d[2] * c) ** 2;
}

const s1 = { d2: 0, u: 0 };
const s2 = { d2: 0, u: 0 };

/** Which joints carry a vertex of the left glove, given in the hand frame. */
export function handWeight(x: number, y: number, z: number, out: HandWeight): HandWeight {
  const p: V3 = [x, y, z];
  out.a = 'handL';
  out.b = 'handL';
  out.w = 0;
  // thumb: beyond the edge of the palm
  const t1: V3 = [T0[0] + D1[0] * L1, T0[1] + D1[1] * L1, T0[2] + D1[2] * L1];
  toSegment(p, T0, D1, L1, s1);
  toSegment(p, t1, D2, L2, s2);
  const palmSide = z < 0.0435 && y < -0.07; // index finger, right under the thumb
  if (!palmSide && z > 0.024 && Math.min(s1.d2, s2.d2) < 0.021 ** 2) {
    if (s2.d2 < s1.d2 || s1.u > 0.8) {
      out.a = 'thumbL1';
      out.b = 'thumbL2';
      out.w = smoothstep(-0.18, 0.22, s2.d2 < s1.d2 ? s2.u : s1.u - 1);
    } else {
      out.b = 'thumbL1';
      out.w = smoothstep(-0.05, 0.55, s1.u) * smoothstep(0.024, 0.036, z);
    }
    return out;
  }
  if (y > -0.066) return out;
  // fingers: the nearest one, and how far along it
  const f = Math.min(3, Math.max(0, Math.round((FIRST - z) / PITCH)));
  let ax: number = KNUCKLE[0];
  let ay: number = KNUCKLE[1];
  let best = Infinity;
  let along = 0;
  let done = 0;
  const ends = [0, 0, 0];
  for (let j = 0; j < 3; j++) {
    const len = SEG[j]! * LENS[f]!;
    const d: V3 = [Math.sin(CURL[j]!), -Math.cos(CURL[j]!), 0];
    toSegment([x, y, 0], [ax, ay, 0], d, len, s1);
    if (s1.d2 < best) {
      best = s1.d2;
      along = done + (j === 0 ? Math.min(1, s1.u) : Math.min(1, Math.max(0, s1.u))) * len;
    }
    done += len;
    ends[j] = done;
    ax += d[0] * len;
    ay += d[1] * len;
  }
  const knees = [0.001, ends[0]!, ends[1]!];
  let k = 0;
  while (k < 2 && along > (knees[k]! + knees[k + 1]!) / 2) k++;
  out.a = FINGERS[k]!;
  out.b = FINGERS[k + 1]!;
  const r = k === 0 ? 0.011 : 0.0075;
  out.w = smoothstep(knees[k]! - r, knees[k]! + r, along);
  return out;
}

/** What the glove does: bend of the three phalanges (absolute, 0 = straight) and direction of the two parts of the thumb. */
export interface HandShape {
  curl: V3;
  thumb: readonly [V3, V3];
}
/** As modelled: closed around a grip. */
export const GRIP: HandShape = { curl: CURL, thumb: [D1, D2] };

/** Directions of the two parts of the thumb that put its tip at `tip` (hand frame), bulging towards `bulge`. */
export function thumbTo(tip: V3, bulge: V3): readonly [V3, V3] {
  const v: V3 = [tip[0] - T0[0], tip[1] - T0[1], tip[2] - T0[2]];
  const len = Math.min(L1 + L2 - 1e-4, Math.max(Math.abs(L1 - L2) + 1e-3, Math.hypot(...v)));
  const d = unit(...v);
  const c = (L1 * L1 + len * len - L2 * L2) / (2 * L1 * len);
  const s = Math.sqrt(Math.max(0, 1 - c * c));
  const k = bulge[0] * d[0] + bulge[1] * d[1] + bulge[2] * d[2];
  const b = unit(bulge[0] - d[0] * k, bulge[1] - d[1] * k, bulge[2] - d[2] * k);
  const a: V3 = [d[0] * c + b[0] * s, d[1] * c + b[1] * s, d[2] * c + b[2] * s];
  return [a, unit(d[0] * len - a[0] * L1, d[1] * len - a[1] * L1, d[2] * len - a[2] * L1)];
}

const vA = new Vector3();
const vB = new Vector3();
const qA = new Quaternion();

/** Turn that takes direction `a` to direction `b` the short way. */
function arc(a: Vector3, b: Vector3, out: Quaternion): void {
  const c = Vector3.Dot(a, b);
  out.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x, 1 + c);
  out.normalize();
}

/** The five joints under a hand node, or null when the arms have been built without them. */
export class HandJoints {
  private constructor(private readonly n: readonly TransformNode[]) {}

  static of(hand: TransformNode): HandJoints | null {
    const all = hand.getChildTransformNodes(false);
    const n = FP_HAND_BONES.map((b) => all.find((x) => x.name.split(/[:#]/)[1] === b.name));
    return n.every((x) => x !== undefined) ? new HandJoints(n as TransformNode[]) : null;
  }

  /** `k` = 0: shape `a`; 1: shape `b`. */
  pose(a: HandShape, b: HandShape, k: number): void {
    const bend = (i: 0 | 1 | 2): number => lerp(a.curl[i], b.curl[i], k) - CURL[i];
    let up = 0;
    for (const i of [0, 1, 2] as const) {
      const d = bend(i);
      (this.n[i]!.rotationQuaternion as Quaternion).set(0, 0, Math.sin((d - up) / 2), Math.cos((d - up) / 2));
      up = d;
    }
    const mix = (i: 0 | 1, out: Vector3): Vector3 =>
      out.set(lerp(a.thumb[i][0], b.thumb[i][0], k), lerp(a.thumb[i][1], b.thumb[i][1], k), lerp(a.thumb[i][2], b.thumb[i][2], k)).normalize();
    const q1 = this.n[3]!.rotationQuaternion as Quaternion;
    arc(vB.set(D1[0], D1[1], D1[2]), mix(0, vA), q1);
    Quaternion.InverseToRef(q1, qA);
    mix(1, vA).rotateByQuaternionToRef(qA, vA);
    arc(vB.set(D2[0], D2[1], D2[2]), vA, this.n[4]!.rotationQuaternion as Quaternion);
  }

  rest(): void {
    for (const n of this.n) (n.rotationQuaternion as Quaternion).set(0, 0, 0, 1);
  }
}
