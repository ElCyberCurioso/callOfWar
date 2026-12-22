import type { Vec3 } from '../types/math';
import { eyeHeightForHull } from '../sim/movement';
import type { Game, SimPlayer } from './state';

export const v = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const cloneV = (a: Vec3): Vec3 => ({ x: a.x, y: a.y, z: a.z });

export function dist3(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function distSq3(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

export function distXZ(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function roundV(a: Vec3): Vec3 {
  return { x: Math.round(a.x * 1000) / 1000, y: Math.round(a.y * 1000) / 1000, z: Math.round(a.z * 1000) / 1000 };
}

/** Eye position of a player (current pose). */
export function playerEye(p: SimPlayer, out: Vec3 = v()): Vec3 {
  out.x = p.move.pos.x;
  out.y = p.move.pos.y + eyeHeightForHull(p.move.height);
  out.z = p.move.pos.z;
  return out;
}

/** Point at fraction `f` of the player's hull height. */
export function playerPoint(p: SimPlayer, f: number, out: Vec3 = v()): Vec3 {
  out.x = p.move.pos.x;
  out.y = p.move.pos.y + p.move.height * f;
  out.z = p.move.pos.z;
  return out;
}

/** Ray (origin, unit dir) vs sphere: entry distance or -1. */
export function raySphere(o: Vec3, d: Vec3, c: Vec3, r: number, maxDist: number): number {
  const ox = o.x - c.x;
  const oy = o.y - c.y;
  const oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  if (cc > 0 && b > 0) return -1;
  const disc = b * b - cc;
  if (disc < 0) return -1;
  let t = -b - Math.sqrt(disc);
  if (t < 0) t = 0;
  return t <= maxDist ? t : -1;
}

/** Does segment a→b pass through sphere (c, r)? (endpoints inside count) */
export function segmentHitsSphere(a: Vec3, b: Vec3, c: Vec3, r: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  let t = len2 > 1e-9 ? ((c.x - a.x) * dx + (c.y - a.y) * dy + (c.z - a.z) * dz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = a.x + dx * t - c.x;
  const py = a.y + dy * t - c.y;
  const pz = a.z + dz * t - c.z;
  return px * px + py * py + pz * pz <= r * r;
}

/** Smoke blocks a→b? (segment through a smoke sphere, unless both ends inside the same cloud → visible up close). */
export function smokeBlocks(g: Game, a: Vec3, b: Vec3): boolean {
  for (const s of g.smokes) {
    if (s.r <= 0.5) continue;
    if (segmentHitsSphere(a, b, s.c, s.r)) {
      // Very close inside the same cloud: still see each other within 2 m.
      if (distSq3(a, b) < 4) continue;
      return true;
    }
  }
  return false;
}

/** Line of sight a→b for vision (world sight mask + smoke). */
export function sightClear(g: Game, a: Vec3, b: Vec3, ignoreSmoke = false): boolean {
  if (!g.world.segmentClear(a, b, 'sight')) return false;
  if (!ignoreSmoke && g.smokes.length > 0 && smokeBlocks(g, a, b)) return false;
  return true;
}

const _pt = v();
/** Can `fromEye` see any of the player's head/chest/feet points? */
export function canSeePlayer(g: Game, fromEye: Vec3, target: SimPlayer, ignoreSmoke = false): boolean {
  playerPoint(target, 0.9, _pt);
  if (sightClear(g, fromEye, _pt, ignoreSmoke)) return true;
  playerPoint(target, 0.55, _pt);
  if (sightClear(g, fromEye, _pt, ignoreSmoke)) return true;
  playerPoint(target, 0.15, _pt);
  return sightClear(g, fromEye, _pt, ignoreSmoke);
}

export function yawTo(from: Vec3, to: Vec3): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

export function pitchTo(from: Vec3, to: Vec3): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return Math.atan2(to.y - from.y, Math.sqrt(dx * dx + dz * dz));
}

export function normalize(a: Vec3): Vec3 {
  const l = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  if (l < 1e-9) return { x: 0, y: 0, z: 0 };
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

/** Ground height below a point (feet), or `fallback` if none. */
export function groundBelow(g: Game, x: number, z: number, fromY: number, fallback: number): number {
  const h = g.world.groundHeight(x, z, fromY, 0.2);
  return Number.isFinite(h) ? h : fallback;
}
