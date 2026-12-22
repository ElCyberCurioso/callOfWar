/**
 * Medal rules (ids from content/medals). Awarding is done through scoring.awardMedal, which records the
 * medal in PlayerMatchStats.medals and emits a 'medal' event to the player.
 *
 *  first_blood        first kill of the match
 *  headshot           kill with a head hit
 *  longshot           weapon kill from > GAME_TUNING.longshotM
 *  revenge            kill the last player who killed you
 *  rescue             kill an enemy who damaged a living ally within GAME_TUNING.rescueWindowMs
 *  objective_defense  kill near/inside an objective you hold (mode decides: objectiveKillKind)
 *  decisive_capture   capture that gives the team the majority of zones (dom) / plant or defuse that wins the round
 *  double/triple/multi_kill  kills within GAME_TUNING.multiKillWindowMs of each other
 *  streak_5/10/15/20  kills in a single life
 *  last_bullet        kill with the last round of the magazine
 */
export { awardMedal } from './scoring';

export function multiKillMedalId(chain: number): string | null {
  if (chain === 2) return 'double_kill';
  if (chain === 3) return 'triple_kill';
  if (chain >= 4) return 'multi_kill';
  return null;
}

export function streakMedalId(killsThisLife: number): string | null {
  return killsThisLife === 5 || killsThisLife === 10 || killsThisLife === 15 || killsThisLife === 20 ? `streak_${killsThisLife}` : null;
}
