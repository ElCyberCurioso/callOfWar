import type { Vec3 } from '../../types/math';
import type { SpawnPoint } from '../../types/map';
import type { ObjectiveState, ZoneState } from '../../types/game';
import type { Game, SimPlayer } from '../state';
import { emit } from '../state';
import type { BotObjective, KillInfo, ModeController } from './types';

export function endMatch(
  g: Game,
  reason: Game['endReason'],
  winnerTeam: number | null,
  winnerId: number | null,
): void {
  if (g.ended) return;
  g.ended = true;
  g.endReason = reason;
  g.endAt = g.time;
  g.winnerTeam = winnerTeam;
  g.winnerId = winnerId;
  g.durationMs = g.time - g.t0;
  emit(g, 'all', { e: 'msg', key: 'match_end', params: { reason, team: winnerTeam ?? -1, id: winnerId ?? -1 } });
}

/** Winner by team score (null on tie). */
export function teamLeader(g: Game): number | null {
  const [a, b] = g.teamScore;
  return a > b ? 0 : b > a ? 1 : null;
}

/** Best individual by kills, then score (null on tie). */
export function topPlayer(g: Game, key: (p: SimPlayer) => number = (p) => p.stats.kills): SimPlayer | null {
  let best: SimPlayer | null = null;
  let tie = false;
  for (const p of g.list) {
    if (!best) {
      best = p;
      continue;
    }
    const a = key(p);
    const b = key(best);
    if (a > b || (a === b && p.stats.score > best.stats.score)) {
      best = p;
      tie = false;
    } else if (a === b && p.stats.score === best.stats.score) {
      tie = true;
    }
  }
  return tie ? null : best;
}

/** Inside a zone (XZ radius, vertical tolerance). */
export function inZone(p: SimPlayer, pos: Vec3, radius: number, dy = 2.5): boolean {
  const dx = p.move.pos.x - pos.x;
  const dz = p.move.pos.z - pos.z;
  return dx * dx + dz * dz <= radius * radius && Math.abs(p.move.pos.y - pos.y) <= dy;
}

export function zoneCounts(g: Game, pos: Vec3, radius: number): [number, number] {
  const c: [number, number] = [0, 0];
  for (const p of g.list) {
    if (!p.alive || p.team < 0 || p.team > 1) continue;
    if (inZone(p, pos, radius)) c[p.team as 0 | 1]++;
  }
  return c;
}

export function baseObjective(g: Game, zones: ZoneState[] = []): ObjectiveState {
  return { mode: g.cfg.modeId, zones };
}

/** Default (kill-based) controller pieces shared by modes. */
export abstract class BaseMode implements ModeController {
  init(_g: Game): void {}
  tick(_g: Game, _dtMs: number): void {}
  onKill(_g: Game, _victim: SimPlayer, _killer: SimPlayer | null, _info: KillInfo): void {}
  objectiveKillKind(_g: Game, _victim: SimPlayer, _killer: SimPlayer): 'defense' | 'offense' | null {
    return null;
  }
  canRespawn(_g: Game, _p: SimPlayer): boolean {
    return true;
  }
  spawnPool(_g: Game, _p: SimPlayer): SpawnPoint[] | null {
    return null;
  }
  frozen(_g: Game): boolean {
    return false;
  }
  objectiveState(g: Game): ObjectiveState {
    return baseObjective(g);
  }
  onPlayerAdded(_g: Game, _p: SimPlayer): void {}
  onPlayerRemoved(_g: Game, _p: SimPlayer): void {}
  hotZones(_g: Game): Array<{ pos: Vec3; radius: number }> {
    return [];
  }
  botObjectives(_g: Game, _p: SimPlayer): BotObjective[] {
    return [];
  }
  onTimeUp(g: Game): void {
    if (g.teams) endMatch(g, 'time', teamLeader(g), null);
    else {
      const w = topPlayer(g);
      endMatch(g, 'time', null, w ? w.id : null);
    }
  }
  timeLeftMs(_g: Game): number | null {
    return null;
  }
}
