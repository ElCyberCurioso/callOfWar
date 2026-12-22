/**
 * Score & scorestreak points. Every scored action goes through `awardScore`, which feeds the per-life
 * streak points (streak-earned kills capped with STREAK_POINTS_FROM_STREAKS_CAP via streakPointsFor).
 */
import { SCORE_VALUES, streakPointsFor } from '../content/scoring';
import { STREAK_BY_ID } from '../content/streaks';
import { MEDAL_BY_ID } from '../content/scoring';
import type { Game, SimPlayer } from './state';
import { emit } from './state';

export interface ScoreOpts {
  /** Points come from a kill made by a scorestreak. */
  fromStreak?: boolean;
  /** Count as objective score. */
  objective?: boolean;
  /** Do not feed streak points. */
  noStreak?: boolean;
}

export function awardScore(g: Game, p: SimPlayer, amount: number, reason: string, opts: ScoreOpts = {}): void {
  if (amount === 0 || g.ended) return;
  p.stats.score += amount;
  emit(g, { player: p.id }, { e: 'score', id: p.id, amount, reason });
  if (amount > 0 && !opts.noStreak && p.alive) addStreakPoints(g, p, amount, opts.fromStreak === true);
}

export function addStreakPoints(g: Game, p: SimPlayer, base: number, fromStreak: boolean): void {
  if (!g.rules.streaks) return;
  const pts = streakPointsFor(base, fromStreak, p.streakFromStreaks);
  if (pts <= 0) return;
  if (fromStreak) p.streakFromStreaks += pts;
  p.streakPoints += pts;
  checkStreakThresholds(g, p);
}

export function checkStreakThresholds(g: Game, p: SimPlayer): void {
  for (let i = 0; i < 3; i++) {
    const id = p.lo.streaks[i];
    if (!id) continue;
    const def = STREAK_BY_ID[id];
    if (!def) continue;
    if (p.streakEarned[i] || p.streakReady[i]) continue;
    if (p.streakPoints >= def.cost) {
      p.streakEarned[i] = true;
      p.streakReady[i] = true;
      emit(g, { player: p.id }, { e: 'streak_ready', slot: i, streak: id });
    }
  }
}

/** Healing score: SCORE_VALUES.healPerAction per healHpPerAction healed, capped per life. */
export function awardHealing(g: Game, healer: SimPlayer, hpHealed: number, acc: { v: number }): void {
  acc.v += hpHealed;
  while (acc.v >= SCORE_VALUES.healHpPerAction) {
    acc.v -= SCORE_VALUES.healHpPerAction;
    if (healer.healPoints + SCORE_VALUES.healPerAction > SCORE_VALUES.healMaxPerLife) return;
    healer.healPoints += SCORE_VALUES.healPerAction;
    awardScore(g, healer, SCORE_VALUES.healPerAction, 'heal');
  }
}

export function awardMedal(g: Game, p: SimPlayer, medal: string): void {
  if (!MEDAL_BY_ID[medal]) return;
  p.stats.medals.push(medal);
  emit(g, { player: p.id }, { e: 'medal', id: p.id, medal });
}

/** Reset per-life streak state (ready streaks are kept). */
export function resetLifeStreak(p: SimPlayer): void {
  p.streakPoints = 0;
  p.streakFromStreaks = 0;
  p.healPoints = 0;
  p.streakEarned = [false, false, false];
  p.killsThisLife = 0;
}
