/**
 * Analytic two-bone IK (shoulder→elbow→hand, hip→knee→ankle). Allocation-free.
 *
 * Bone convention used by avatar.ts and viewmodel.ts: each limb bone points along its local -Y
 * axis (hangs down at rest) and the middle joint bends about the bone's local +X axis. The middle
 * joint is pushed towards `pole`; the end bone folds back away from it, so:
 *   - knees: pole = forward (+Z) → shins fold backwards,
 *   - elbows: pole = down/out/back → forearms fold forward.
 */
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';

const _d = new Vector3();
const _p = new Vector3();
const _u = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _t = new Vector3();

export interface TwoBoneResult {
  /** Rotation of the middle joint about local +X (radians, >= 0). */
  bend: number;
  /** Distance root→target after clamping to reach. */
  reach: number;
  /** True if the target was out of reach (limb fully extended). */
  stretched: boolean;
}

const result: TwoBoneResult = { bend: 0, reach: 0, stretched: false };

/**
 * Solves the limb in the parent space of the upper bone.
 * @param root upper bone pivot (shoulder/hip) in parent space
 * @param target desired end-effector position in parent space
 * @param pole direction the middle joint should point to (parent space; need not be normalized)
 * @param outUpper receives the upper bone rotation (parent space)
 * @returns shared result object (copy values if you need to keep them)
 */
export function solveTwoBone(
  root: Vector3,
  target: Vector3,
  pole: Vector3,
  l1: number,
  l2: number,
  outUpper: Quaternion,
): TwoBoneResult {
  target.subtractToRef(root, _d);
  let dist = _d.length();
  const maxReach = (l1 + l2) * 0.9995;
  const minReach = Math.abs(l1 - l2) + 1e-4;
  result.stretched = dist > maxReach;
  if (dist < 1e-6) {
    _d.set(0, -1, 0);
    dist = minReach;
  } else {
    _d.scaleInPlace(1 / dist);
  }
  dist = Math.min(maxReach, Math.max(minReach, dist));
  result.reach = dist;
  const cA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
  const a = Math.acos(Math.min(1, Math.max(-1, cA)));
  const cB = (l1 * l1 + l2 * l2 - dist * dist) / (2 * l1 * l2);
  const b = Math.acos(Math.min(1, Math.max(-1, cB)));
  result.bend = Math.PI - b;

  // pole component orthogonal to d
  const pd = Vector3.Dot(pole, _d);
  _d.scaleToRef(pd, _t);
  _p.copyFrom(pole).subtractInPlace(_t);
  if (_p.lengthSquared() < 1e-8) {
    // degenerate: pick any perpendicular
    _p.set(0, 0, 1);
    if (Math.abs(_d.z) > 0.9) _p.set(1, 0, 0);
    _d.scaleToRef(Vector3.Dot(_p, _d), _t);
    _p.subtractInPlace(_t);
  }
  _p.normalize();
  // upper bone direction
  _p.scaleToRef(Math.sin(a), _t);
  _u.copyFrom(_d).scaleInPlace(Math.cos(a)).addInPlace(_t);
  _u.normalize();
  // local axes: Y = -u, Z = pole-ish orthogonal to u, X = Y × Z
  _y.copyFrom(_u).scaleInPlace(-1);
  const pu = Vector3.Dot(_p, _u);
  _u.scaleToRef(pu, _t);
  _z.copyFrom(_p).subtractInPlace(_t).normalize();
  Vector3.CrossToRef(_y, _z, _x);
  _x.normalize();
  Quaternion.RotationQuaternionFromAxisToRef(_x, _y, _z, outUpper);
  return result;
}

/** Sets a quaternion to a rotation about the X axis (allocation-free helper). */
export function quatRotX(angle: number, out: Quaternion): Quaternion {
  const h = angle * 0.5;
  out.set(Math.sin(h), 0, 0, Math.cos(h));
  return out;
}
