import type { Vec3 } from '../types/math';
import type { HitZone, WeaponDef, WeaponStats } from '../types/content';
import type { CollisionWorld, RayHit } from './collision';
import { createRayHit } from './collision';
import type { HitPose, PlayerHit } from './hitbox';
import { raycastPlayer } from './hitbox';

/** Daño devuelto con el mutador "una bala = una eliminación". */
export const ONE_SHOT_KILL_DAMAGE = 10000;

/** Daño base por distancia: `damage` hasta rangeStart, caída lineal hasta `minDamage` en rangeEnd. */
export function damageAtDistance(stats: Pick<WeaponStats, 'damage' | 'minDamage' | 'rangeStart' | 'rangeEnd'>, dist: number): number {
  if (dist <= stats.rangeStart) return stats.damage;
  if (dist >= stats.rangeEnd || stats.rangeEnd <= stats.rangeStart) return stats.minDamage;
  const t = (dist - stats.rangeStart) / (stats.rangeEnd - stats.rangeStart);
  return stats.damage + (stats.minDamage - stats.damage) * t;
}

export interface HitDamageOptions {
  /** Solo los disparos a la cabeza hacen daño. */
  headshotsOnly?: boolean;
  /** Cualquier impacto mata (devuelve ONE_SHOT_KILL_DAMAGE). */
  oneShotKill?: boolean;
  /** Multiplicador global (hardcore). Por defecto 1. */
  hardcoreMult?: number;
}

/**
 * Daño de un impacto (por bala o perdigón): damageAtDistance × zoneMult[zone] × hardcoreMult.
 * Redondeado a entero (mínimo 1 si > 0). 0 si headshotsOnly y la zona no es la cabeza.
 */
export function computeHitDamage(
  def: Pick<WeaponDef, 'zoneMult'>,
  stats: Pick<WeaponStats, 'damage' | 'minDamage' | 'rangeStart' | 'rangeEnd'>,
  zone: HitZone,
  dist: number,
  opts: HitDamageOptions = {},
): number {
  if (opts.headshotsOnly && zone !== 'head') return 0;
  if (opts.oneShotKill) return ONE_SHOT_KILL_DAMAGE;
  const dmg = damageAtDistance(stats, dist) * def.zoneMult[zone] * (opts.hardcoreMult ?? 1);
  if (!(dmg > 0)) return 0;
  return Math.max(1, Math.round(dmg));
}

export interface ShotTarget {
  id: number;
  pose: HitPose;
}

export interface TraceResult {
  /** Jugador impactado (más cercano que cualquier pared que bloquee balas). */
  player?: { id: number; zone: HitZone; part: PlayerHit['part']; dist: number; point: Vec3 };
  /** Impacto contra el mundo (si no hubo jugador más cerca). */
  world?: RayHit;
  /** Punto final del trazo (impacto o origen + dir·maxRange). */
  end: Vec3;
}

const _phit: PlayerHit = { dist: 0, zone: 'chest', part: 'chest', point: { x: 0, y: 0, z: 0 } };

/**
 * Traza un disparo hitscan: mundo (máscara 'bullet': solo cajas con blocksBullets) y jugadores
 * (hitboxes), devolviendo el impacto más cercano. `dir` unitario. `ignoreId` = tirador.
 */
export function traceShot(
  world: CollisionWorld,
  origin: Vec3,
  dir: Vec3,
  maxRange: number,
  targets: Iterable<ShotTarget>,
  ignoreId: number,
): TraceResult {
  const wh = world.raycast(origin, dir, maxRange, 'bullet', createRayHit());
  let limit = wh ? wh.dist : maxRange;
  let found = false;
  let bestId = 0;
  let bestZone: HitZone = 'chest';
  let bestPart: PlayerHit['part'] = 'chest';
  let bestDist = Infinity;
  for (const t of targets) {
    if (t.id === ignoreId) continue;
    const h = raycastPlayer(origin, dir, limit, t.pose, _phit);
    if (h && h.dist < bestDist) {
      found = true;
      bestDist = h.dist;
      bestId = t.id;
      bestZone = h.zone;
      bestPart = h.part;
      limit = h.dist;
    }
  }
  if (found) {
    const point = {
      x: origin.x + dir.x * bestDist,
      y: origin.y + dir.y * bestDist,
      z: origin.z + dir.z * bestDist,
    };
    return {
      player: { id: bestId, zone: bestZone, part: bestPart, dist: bestDist, point },
      end: { x: point.x, y: point.y, z: point.z },
    };
  }
  if (wh) return { world: wh, end: { x: wh.point.x, y: wh.point.y, z: wh.point.z } };
  return {
    end: { x: origin.x + dir.x * maxRange, y: origin.y + dir.y * maxRange, z: origin.z + dir.z * maxRange },
  };
}
