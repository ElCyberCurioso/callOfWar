/**
 * Spawn selection. Candidates are scored by: distance to the nearest enemy (prefer > spawnSafeDist),
 * enemy line of sight (heavy penalty, sight raycasts from enemy eyes), enemies facing the point,
 * nearby allies (bonus), recent deaths (decaying penalty), hot objective zones, crowding and recent reuse.
 * Ties are broken with the match RNG (deterministic).
 */
import type { Vec3 } from '../types/math';
import type { SpawnPoint } from '../types/map';
import { PLAYER_HEIGHT_STAND, PLAYER_RADIUS, EYE_HEIGHT_STAND } from '../constants/index';
import { rngNext } from '../sim/rng';
import { GAME_TUNING } from './tuning';
import type { Game, SimPlayer } from './state';
import { isEnemy } from './state';
import { playerEye, sightClear } from './util';

export interface SpawnChoice {
  pos: Vec3;
  yaw: number;
  index: number;
  score: number;
}

/** Default candidate pool: team spawns for the initial spawn (first ~10 s of the match), then every spawn. */
export function defaultSpawnPool(g: Game, p: SimPlayer): SpawnPoint[] {
  const spawns = g.cfg.map.spawns;
  const early = g.time - g.t0 < 10000 && p.spawnCount === 0;
  if (g.teams && early) {
    const own = spawns.filter((s) => s.team === p.team);
    if (own.length > 0) return own;
  }
  if (!g.teams && early) {
    const ffa = spawns.filter((s) => s.team === -1);
    if (ffa.length >= 4) return ffa;
  }
  return spawns;
}

const _eye: Vec3 = { x: 0, y: 0, z: 0 };

export function scoreSpawn(g: Game, p: SimPlayer, s: SpawnPoint): number {
  const T = g.time;
  const tune = GAME_TUNING;
  const head = { x: s.pos.x, y: s.pos.y + EYE_HEIGHT_STAND, z: s.pos.z };
  const chest = { x: s.pos.x, y: s.pos.y + 1.0, z: s.pos.z };
  let score = 0;
  let nearest = Infinity;
  let allies = 0;
  for (const q of g.list) {
    if (!q.alive || q === p) continue;
    const dx = q.move.pos.x - s.pos.x;
    const dy = q.move.pos.y - s.pos.y;
    const dz = q.move.pos.z - s.pos.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    // Crowding (any player): never on top of someone.
    if (d < 1.2) score -= 400;
    else if (d < 4) score -= 15;
    if (isEnemy(g, p, q)) {
      if (d < nearest) nearest = d;
      if (d < tune.spawnSightRange) {
        playerEye(q, _eye);
        if (sightClear(g, _eye, head, true) || sightClear(g, _eye, chest, true)) {
          score -= 120 * (1 - (d / tune.spawnSightRange) * 0.5);
        } else {
          // Enemy facing the point (even without LOS): avoid spawning in front of enemies.
          const fx = Math.sin(q.move.yaw);
          const fz = Math.cos(q.move.yaw);
          const dh = Math.sqrt(dx * dx + dz * dz);
          if (dh > 0.1 && d < 30) {
            const c = (-dx * fx + -dz * fz) / dh;
            if (c > 0.7) score -= 15;
          }
        }
      }
    } else if (g.teams && d < 18) {
      allies++;
    }
  }
  if (Number.isFinite(nearest)) {
    score += Math.min(1, nearest / tune.spawnSafeDist) * 60 + Math.min(nearest, 45) * 0.6;
    if (nearest < 8) score -= 80;
  } else {
    score += 70;
  }
  score += Math.min(3, allies) * 8;
  for (const d of g.deaths) {
    const age = T - d.t;
    if (age > tune.spawnDeathMemoryMs) continue;
    const dx = d.pos.x - s.pos.x;
    const dz = d.pos.z - s.pos.z;
    if (dx * dx + dz * dz > tune.spawnDeathRadius * tune.spawnDeathRadius) continue;
    score -= 30 * (1 - age / tune.spawnDeathMemoryMs);
  }
  for (const z of g.modeCtl.hotZones(g)) {
    const dx = z.pos.x - s.pos.x;
    const dz = z.pos.z - s.pos.z;
    const r = z.radius + 6;
    if (dx * dx + dz * dz < r * r) score -= 35;
  }
  return score;
}

/** Hull fits at the spawn point (static + dynamic boxes). */
function spawnFits(g: Game, pos: Vec3): boolean {
  const r = PLAYER_RADIUS;
  return !g.world.overlapsAABB(
    { x: pos.x - r, y: pos.y + 0.02, z: pos.z - r },
    { x: pos.x + r, y: pos.y + PLAYER_HEIGHT_STAND, z: pos.z + r },
    'move',
  );
}

export function selectSpawn(g: Game, p: SimPlayer, pool?: SpawnPoint[] | null): SpawnChoice {
  const candidates = pool && pool.length > 0 ? pool : defaultSpawnPool(g, p);
  const all = g.cfg.map.spawns;
  let best: SpawnChoice | null = null;
  for (const s of candidates) {
    const index = all.indexOf(s);
    if (!spawnFits(g, s.pos)) continue;
    let sc = scoreSpawn(g, p, s);
    const used = g.spawnUsedAt.get(index >= 0 ? index : -1 - candidates.indexOf(s));
    if (used !== undefined && g.time - used < GAME_TUNING.spawnReuseMs) sc -= 40;
    sc += rngNext(g.rng) * 3;
    if (!best || sc > best.score) best = { pos: s.pos, yaw: s.yaw, index, score: sc };
  }
  if (!best) {
    const s = candidates[0] ?? all[0] ?? { pos: { x: 0, y: 0, z: 0 }, yaw: 0, team: -1 as const };
    best = { pos: s.pos, yaw: s.yaw, index: all.indexOf(s as SpawnPoint), score: -Infinity };
  }
  g.spawnUsedAt.set(best.index >= 0 ? best.index : -1, g.time);
  return best;
}
