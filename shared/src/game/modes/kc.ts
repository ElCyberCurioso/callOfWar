/**
 * Kill Confirmed: every death drops a dog tag. Enemy pickup = confirm (team point), ally pickup = deny.
 */
import type { Vec3 } from '../../types/math';
import { MODE_PARAMS } from '../../content/modes';
import { SCORE_VALUES } from '../../content/scoring';
import type { Game, SimPlayer } from '../state';
import { ES, emit } from '../state';
import { addStreakPoints, awardScore } from '../scoring';
import { destroyEntity, spawnEntity } from '../entities';
import { BaseMode, endMatch } from './common';
import type { BotObjective, KillInfo } from './types';

export class KcMode extends BaseMode {
  override onKill(g: Game, victim: SimPlayer, _killer: SimPlayer | null, _info: KillInfo): void {
    const pos = { x: victim.move.pos.x, y: victim.move.pos.y + 0.9, z: victim.move.pos.z };
    const e = spawnEntity(g, 'dog_tag', null, pos, {
      state: ES.ACTIVE,
      global: true,
      expiresAt: g.time + MODE_PARAMS.kc.tagLifetimeMs,
    });
    e.team = victim.team;
    e.owner = victim.id;
    e.group = -1;
  }

  override tick(g: Game, _dtMs: number): void {
    const r = MODE_PARAMS.kc.pickupRadius;
    for (const e of [...g.entities.values()]) {
      if (e.kind !== 'dog_tag' || e.dead) continue;
      for (const p of g.list) {
        if (!p.alive || p.team < 0) continue;
        const dx = p.move.pos.x - e.pos.x;
        const dz = p.move.pos.z - e.pos.z;
        if (dx * dx + dz * dz > r * r || Math.abs(p.move.pos.y + 0.9 - e.pos.y) > 1.8) continue;
        destroyEntity(g, e, null, false);
        p.stats.objectives++;
        if (p.team !== e.team) {
          awardScore(g, p, SCORE_VALUES.tagConfirmed, 'tag_confirmed', { objective: true, noStreak: true });
          addStreakPoints(g, p, MODE_PARAMS.kc.confirmStreakPoints, false);
          emit(g, 'all', { e: 'objective', kind: 'tag_confirmed', objId: `tag${e.owner}`, team: p.team, by: p.id });
          const t = p.team as 0 | 1;
          g.teamScore[t] += MODE_PARAMS.kc.confirmPoints;
          if (g.rules.scoreLimit > 0 && g.teamScore[t] >= g.rules.scoreLimit) endMatch(g, 'score', t, null);
        } else {
          awardScore(g, p, SCORE_VALUES.tagDenied, 'tag_denied', { objective: true, noStreak: true });
          addStreakPoints(g, p, MODE_PARAMS.kc.confirmStreakPoints, false);
          emit(g, 'all', { e: 'objective', kind: 'tag_denied', objId: `tag${e.owner}`, team: p.team, by: p.id });
          const t = p.team as 0 | 1;
          if (MODE_PARAMS.kc.denyPoints > 0) g.teamScore[t] += MODE_PARAMS.kc.denyPoints;
        }
        break;
      }
    }
  }

  override hotZones(_g: Game): Array<{ pos: Vec3; radius: number }> {
    return [];
  }

  override botObjectives(g: Game, p: SimPlayer): BotObjective[] {
    const out: BotObjective[] = [];
    for (const e of g.entities.values()) {
      if (e.kind !== 'dog_tag' || e.dead) continue;
      const d = Math.hypot(e.pos.x - p.move.pos.x, e.pos.z - p.move.pos.z);
      if (d > 30) continue;
      out.push({ kind: 'collect', pos: e.pos, radius: 0.8, priority: e.team === p.team ? 1.5 : 2.5, interact: false, id: `tag${e.id}` });
    }
    return out;
  }
}
