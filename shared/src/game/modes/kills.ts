/**
 * Kill-limit modes: tdm / snipers / training (team kills) and ffa (individual kills).
 */
import type { Game, SimPlayer } from '../state';
import { isEnemy } from '../state';
import { BaseMode, endMatch } from './common';
import type { KillInfo } from './types';

export class TeamKillsMode extends BaseMode {
  override onKill(g: Game, victim: SimPlayer, killer: SimPlayer | null, _info: KillInfo): void {
    if (!killer || killer === victim || !isEnemy(g, killer, victim)) return;
    const t = killer.team as 0 | 1;
    if (t !== 0 && t !== 1) return;
    g.teamScore[t]++;
    if (g.rules.scoreLimit > 0 && g.teamScore[t] >= g.rules.scoreLimit) endMatch(g, 'score', t, null);
  }
}

export class FfaMode extends BaseMode {
  override onKill(g: Game, victim: SimPlayer, killer: SimPlayer | null, _info: KillInfo): void {
    if (!killer || killer === victim) return;
    if (g.rules.scoreLimit > 0 && killer.stats.kills >= g.rules.scoreLimit) endMatch(g, 'score', null, killer.id);
  }
}
