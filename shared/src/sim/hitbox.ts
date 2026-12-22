import type { Vec3 } from '../types/math';
import type { HitZone } from '../types/content';
import { PLAYER_HEIGHT_CROUCH, PLAYER_HEIGHT_PRONE, PLAYER_HEIGHT_STAND } from '../constants/index';
import type { Stance } from './movement';
import { stanceHeight } from './movement';

/**
 * Hitboxes de jugador en espacio LOCAL: origen en los pies (centro XZ), +Z = adelante (dirección del yaw),
 * +X = derecha, +Y = arriba. Mundo = pos + rotY(yaw)·(local con Y escalada).
 *   world.x = pos.x + lx·cos(yaw) + lz·sin(yaw)
 *   world.z = pos.z − lx·sin(yaw) + lz·cos(yaw)
 *   world.y = pos.y + ly·scaleY
 * Tres disposiciones (de pie / agachado / tumbado). La disposición se elige por la ALTURA actual del casco
 * (para que coincida con el casco y el avatar durante las transiciones) y en de pie/agachado se escala en Y
 * por height / nominalHeight. Tumbado: el cuerpo se extiende hacia atrás (−Z) desde la cabeza, que queda
 * sobre el centro del casco a la altura de los ojos.
 */

export type HitboxPart = 'head' | 'chest' | 'stomach' | 'armL' | 'armR' | 'legL' | 'legR';

export interface HitboxDef {
  part: HitboxPart;
  zone: HitZone;
  min: Vec3;
  max: Vec3;
}

export interface HitboxLayout {
  name: 'stand' | 'crouch' | 'prone';
  stance: Stance;
  /** Altura de casco para la que está definida (escala Y = 1). */
  nominalHeight: number;
  boxes: readonly HitboxDef[];
  /** AABB local que envuelve todas las cajas. */
  bounds: { min: Vec3; max: Vec3 };
}

/** Pose mínima para el test de impactos (compatible con MoveState y con muestras de PoseHistory). */
export interface HitPose {
  pos: Vec3;
  yaw: number;
  stance: Stance;
  height: number;
}

export interface PlayerHit {
  dist: number;
  zone: HitZone;
  part: HitboxPart;
  point: Vec3;
}

function hb(part: HitboxPart, zone: HitZone, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): HitboxDef {
  return { part, zone, min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } };
}

function makeLayout(name: HitboxLayout['name'], stance: Stance, nominalHeight: number, boxes: HitboxDef[]): HitboxLayout {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const b of boxes) {
    min.x = Math.min(min.x, b.min.x);
    min.y = Math.min(min.y, b.min.y);
    min.z = Math.min(min.z, b.min.z);
    max.x = Math.max(max.x, b.max.x);
    max.y = Math.max(max.y, b.max.y);
    max.z = Math.max(max.z, b.max.z);
  }
  return { name, stance, nominalHeight, boxes, bounds: { min, max } };
}

/** De pie (1.8 m, ojos 1.62). */
export const HITBOX_STAND: HitboxLayout = makeLayout('stand', 0, PLAYER_HEIGHT_STAND, [
  hb('head', 'head', -0.13, 1.47, -0.13, 0.13, 1.8, 0.15),
  hb('chest', 'chest', -0.25, 1.1, -0.15, 0.25, 1.47, 0.16),
  hb('stomach', 'stomach', -0.22, 0.84, -0.14, 0.22, 1.1, 0.15),
  hb('armL', 'limb', -0.36, 0.86, -0.12, -0.25, 1.44, 0.2),
  hb('armR', 'limb', 0.25, 0.86, -0.12, 0.36, 1.44, 0.2),
  hb('legL', 'limb', -0.22, 0, -0.13, -0.01, 0.84, 0.13),
  hb('legR', 'limb', 0.01, 0, -0.13, 0.22, 0.84, 0.13),
]);

/** Agachado (1.2 m, ojos 1.05). */
export const HITBOX_CROUCH: HitboxLayout = makeLayout('crouch', 1, PLAYER_HEIGHT_CROUCH, [
  hb('head', 'head', -0.13, 0.91, -0.06, 0.13, 1.2, 0.22),
  hb('chest', 'chest', -0.25, 0.6, -0.14, 0.25, 0.91, 0.18),
  hb('stomach', 'stomach', -0.22, 0.4, -0.15, 0.22, 0.6, 0.15),
  hb('armL', 'limb', -0.36, 0.42, -0.08, -0.25, 0.88, 0.26),
  hb('armR', 'limb', 0.25, 0.42, -0.08, 0.36, 0.88, 0.26),
  hb('legL', 'limb', -0.23, 0, -0.25, -0.01, 0.4, 0.35),
  hb('legR', 'limb', 0.01, 0, -0.25, 0.23, 0.4, 0.35),
]);

/** Tumbado (0.6 m, ojos 0.42). Cabeza delante (sobre el centro), piernas hacia −Z. */
export const HITBOX_PRONE: HitboxLayout = makeLayout('prone', 2, PLAYER_HEIGHT_PRONE, [
  hb('head', 'head', -0.13, 0.2, -0.05, 0.13, 0.5, 0.24),
  hb('chest', 'chest', -0.25, 0, -0.5, 0.25, 0.32, -0.05),
  hb('stomach', 'stomach', -0.22, 0, -0.85, 0.22, 0.28, -0.5),
  hb('armL', 'limb', -0.36, 0, -0.3, -0.2, 0.22, 0.45),
  hb('armR', 'limb', 0.2, 0, -0.3, 0.36, 0.22, 0.45),
  hb('legL', 'limb', -0.24, 0, -1.7, -0.01, 0.2, -0.85),
  hb('legR', 'limb', 0.01, 0, -1.7, 0.24, 0.2, -0.85),
]);

/** Indexado por Stance. */
export const HITBOX_LAYOUTS: readonly [HitboxLayout, HitboxLayout, HitboxLayout] = [HITBOX_STAND, HITBOX_CROUCH, HITBOX_PRONE];

const STAND_CROUCH_SPLIT = (PLAYER_HEIGHT_STAND + PLAYER_HEIGHT_CROUCH) / 2;
const CROUCH_PRONE_SPLIT = (PLAYER_HEIGHT_CROUCH + PLAYER_HEIGHT_PRONE) / 2;

function poseHeight(pose: HitPose): number {
  return Number.isFinite(pose.height) && pose.height > 0 ? pose.height : stanceHeight(pose.stance);
}

/** Disposición de hitboxes para la pose (según la altura actual del casco). */
export function selectHitboxLayout(pose: HitPose): HitboxLayout {
  const h = poseHeight(pose);
  if (h > STAND_CROUCH_SPLIT) return HITBOX_STAND;
  if (h > CROUCH_PRONE_SPLIT) return HITBOX_CROUCH;
  return HITBOX_PRONE;
}

/** Escala vertical aplicada a la disposición (1 en tumbado). */
export function hitboxScaleY(pose: HitPose, layout: HitboxLayout = selectHitboxLayout(pose)): number {
  if (layout.stance === 2) return 1;
  const s = poseHeight(pose) / layout.nominalHeight;
  return s < 0.7 ? 0.7 : s > 1.3 ? 1.3 : s;
}

/** Centro en mundo de una parte (útil para apuntado de bots y depuración). */
export function hitboxCenterWorld(pose: HitPose, part: HitboxPart, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
  const layout = selectHitboxLayout(pose);
  const sy = hitboxScaleY(pose, layout);
  let b: HitboxDef | undefined;
  for (const x of layout.boxes) {
    if (x.part === part) {
      b = x;
      break;
    }
  }
  const lx = b ? (b.min.x + b.max.x) * 0.5 : 0;
  const ly = b ? (b.min.y + b.max.y) * 0.5 : layout.nominalHeight * 0.5;
  const lz = b ? (b.min.z + b.max.z) * 0.5 : 0;
  const c = Math.cos(pose.yaw);
  const sn = Math.sin(pose.yaw);
  out.x = pose.pos.x + lx * c + lz * sn;
  out.y = pose.pos.y + ly * sy;
  out.z = pose.pos.z - lx * sn + lz * c;
  return out;
}

/** Radio XZ (m) que envuelve todas las disposiciones (para broadphase). */
export const HITBOX_MAX_RADIUS_XZ: number = (() => {
  let r = 0;
  for (const l of HITBOX_LAYOUTS) {
    for (const b of l.boxes) {
      for (const x of [b.min.x, b.max.x]) {
        for (const z of [b.min.z, b.max.z]) r = Math.max(r, Math.sqrt(x * x + z * z));
      }
    }
  }
  return r;
})();

function slab(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  limit: number,
): number {
  let tmin = 0;
  let tmax = limit;
  if (dx > -1e-12 && dx < 1e-12) {
    if (ox < minX || ox > maxX) return Infinity;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  if (dy > -1e-12 && dy < 1e-12) {
    if (oy < minY || oy > maxY) return Infinity;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  if (dz > -1e-12 && dz < 1e-12) {
    if (oz < minZ || oz > maxZ) return Infinity;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}

/**
 * Rayo contra las hitboxes de un jugador. `dir` unitario. Devuelve el impacto más cercano en [0, maxDist]
 * (zona, parte, distancia y punto en mundo) o null.
 */
export function raycastPlayer(origin: Vec3, dir: Vec3, maxDist: number, pose: HitPose, out?: PlayerHit): PlayerHit | null {
  // Rechazo rápido: distancia del rayo al eje vertical del jugador en XZ.
  const wx = origin.x - pose.pos.x;
  const wy = origin.y - pose.pos.y;
  const wz = origin.z - pose.pos.z;
  const hd2 = dir.x * dir.x + dir.z * dir.z;
  if (hd2 > 1e-12) {
    let t = -(wx * dir.x + wz * dir.z) / hd2;
    if (t < 0) t = 0;
    else if (t > maxDist) t = maxDist;
    const cx = wx + dir.x * t;
    const cz = wz + dir.z * t;
    const rr = HITBOX_MAX_RADIUS_XZ + 0.05;
    if (cx * cx + cz * cz > rr * rr) return null;
  } else if (wx * wx + wz * wz > (HITBOX_MAX_RADIUS_XZ + 0.05) ** 2) {
    return null;
  }

  const layout = selectHitboxLayout(pose);
  const sy = hitboxScaleY(pose, layout);
  const c = Math.cos(pose.yaw);
  const sn = Math.sin(pose.yaw);
  // Inversa de la rotación: lx = wx·cos − wz·sin ; lz = wx·sin + wz·cos
  const ox = wx * c - wz * sn;
  const oz = wx * sn + wz * c;
  const oy = wy / sy;
  const dx = dir.x * c - dir.z * sn;
  const dz = dir.x * sn + dir.z * c;
  const dy = dir.y / sy;

  const bb = layout.bounds;
  if (slab(bb.min.x, bb.min.y, bb.min.z, bb.max.x, bb.max.y, bb.max.z, ox, oy, oz, dx, dy, dz, maxDist) === Infinity) {
    return null;
  }
  let best = maxDist;
  let bestBox: HitboxDef | null = null;
  for (const b of layout.boxes) {
    const t = slab(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, ox, oy, oz, dx, dy, dz, best);
    if (t < best || (bestBox === null && t <= best)) {
      best = t;
      bestBox = b;
    }
  }
  if (!bestBox) return null;
  const hit = out ?? { dist: 0, zone: 'chest', part: 'chest', point: { x: 0, y: 0, z: 0 } };
  hit.dist = best;
  hit.zone = bestBox.zone;
  hit.part = bestBox.part;
  hit.point.x = origin.x + dir.x * best;
  hit.point.y = origin.y + dir.y * best;
  hit.point.z = origin.z + dir.z * best;
  return hit;
}
