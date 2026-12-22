import { describe, expect, it } from 'vitest';
import type { MatchResult, PlayerMatchStats } from '@zf/shared/types/game';
import { CHALLENGES, xpForLevel, MAX_LEVEL } from '@zf/shared/content/index';
import { currentEvent, rewardKey } from '@zf/shared/room/events';
import { applyMatchResult, applyPrestige, dailyChallenges, daySeed, weekSeed } from './apply';
import { createProfile, sanitizeProfile } from './model';

function stats(over: Partial<PlayerMatchStats> = {}): PlayerMatchStats {
  return {
    kills: 10, deaths: 5, assists: 2, score: 1500, shots: 100, hits: 40, headshots: 4, damage: 1200, objectives: 1,
    captures: 1, defends: 0, bestStreak: 6, streaksUsed: 1, abilitiesUsed: 1, medals: ['headshot'], timePlayedMs: 600_000,
    weapons: { ax14: { kills: 10, shots: 100, hits: 40, headshots: 4, xp: 0 } }, classesUsed: ['a', 'b'], ...over,
  };
}
function result(over: Partial<MatchResult> = {}, s = stats()): MatchResult {
  return {
    modeId: 'tdm', mapId: 'foundry', winnerTeam: 0, winnerId: null, teamScores: [75, 60],
    rows: [{ id: 1, name: 'Yo', team: 0, bot: false, kills: 10, deaths: 5, assists: 2, score: 1500, objectives: 1, bestStreak: 6, gunLevel: 0, alive: true, ping: 20 }],
    mvpId: 1, durationMs: 600_000, reason: 'score', stats: { 1: s }, bestPlay: null, ranked: true, ...over,
  };
}
const NOW = Date.UTC(2026, 5, 10, 12);

describe('progression', () => {
  it('applies xp, totals, history, win', () => {
    const { profile, report } = applyMatchResult(createProfile('Yo', NOW), result(), 1, undefined, NOW);
    expect(report.won).toBe(true);
    expect(report.xpGained).toBeGreaterThan(1000);
    expect(profile.xp).toBe(report.xpGained);
    expect(profile.totals.kills).toBe(10);
    expect(profile.totals.wins).toBe(1);
    expect(profile.history).toHaveLength(1);
    expect(profile.weaponXp.ax14).toBeGreaterThan(0);
    expect(profile.weaponTotals.ax14?.kills).toBe(10);
  });
  it('levels up and lists unlocks', () => {
    const p = createProfile('Yo', NOW);
    p.xp = xpForLevel(2) - 10;
    const { report, profile } = applyMatchResult(p, result(), 1, 5000, NOW);
    expect(report.levelAfter).toBeGreaterThan(report.levelBefore);
    expect(report.levelUps[0]).toBe(2);
    expect(profile.unseenUnlocks.length).toBe(report.newUnlocks.length);
  });
  it('weapon level ups', () => {
    const p = createProfile('Yo', NOW);
    const s = stats({ weapons: { ax14: { kills: 20, shots: 1, hits: 1, headshots: 0, xp: 5000 } } });
    const { report } = applyMatchResult(p, result({}, s), 1, 100, NOW);
    expect(report.weaponLevelUps[0]?.weaponId).toBe('ax14');
    expect(report.weaponLevelUps[0]?.to).toBeGreaterThan(1);
  });
  it('permanent challenges progress and complete', () => {
    const { profile, report } = applyMatchResult(createProfile('Yo', NOW), result(), 1, 100, NOW);
    expect(Object.keys(profile.challenges.permanent).length).toBeGreaterThan(0);
    expect(report.challengeDeltas.length).toBeGreaterThan(0);
  });
  it('daily and weekly use date seeds and roll over', () => {
    const { profile } = applyMatchResult(createProfile('Yo', NOW), result(), 1, 100, NOW);
    expect(profile.challenges.daily.seed).toBe(daySeed(NOW));
    expect(profile.challenges.weekly.seed).toBe(weekSeed(NOW));
    expect(dailyChallenges(NOW).map((c) => c.id)).toEqual(dailyChallenges(NOW).map((c) => c.id));
    const next = applyMatchResult(profile, result(), 1, 100, NOW + 3 * 86_400_000).profile;
    expect(next.challenges.daily.seed).toBe(daySeed(NOW + 3 * 86_400_000));
  });
  it('training results never touch competitive stats', () => {
    const base = createProfile('Yo', NOW);
    const { profile, report } = applyMatchResult(base, result({ modeId: 'training', ranked: false }), 1, 9999, NOW);
    expect(report.training).toBe(true);
    expect(profile.xp).toBe(0);
    expect(profile.totals.matches).toBe(0);
    expect(profile.history).toHaveLength(0);
    expect(profile.training.matches).toBe(1);
    expect(profile.training.kills).toBe(10);
  });
  it('FFA winner and losses', () => {
    const r = result({ winnerTeam: null, winnerId: 2 });
    r.rows[0]!.team = -1;
    const { profile } = applyMatchResult(createProfile('Yo', NOW), r, 1, 100, NOW);
    expect(profile.totals.losses).toBe(1);
  });
  it('history capped at 50 and prestige resets xp', () => {
    let p = createProfile('Yo', NOW);
    for (let i = 0; i < 55; i++) p = applyMatchResult(p, result(), 1, 10, NOW + i).profile;
    expect(p.history).toHaveLength(50);
    p.xp = xpForLevel(MAX_LEVEL);
    const pr = applyPrestige(p);
    expect(pr.xp).toBe(0);
    expect(pr.prestige).toBe(1);
  });
  it('sanitizeProfile tolerates garbage', () => {
    expect(sanitizeProfile(null).totals.kills).toBe(0);
    expect(sanitizeProfile({ xp: 'x', name: 5, history: 3 }).history).toEqual([]);
  });

  it('unranked online matches have their own place, apart from training and stats', () => {
    const { profile, report } = applyMatchResult(createProfile('Yo', NOW), result({ ranked: false }), 1, 5000, NOW, true);
    expect(profile.unranked).toMatchObject({ matches: 1, kills: 10 });
    expect(profile.training.matches).toBe(0);
    expect(profile.totals.matches).toBe(0);
    expect(report.xpGained).toBe(0);
    const local = applyMatchResult(createProfile('Yo', NOW), result({ ranked: false }), 1, undefined, NOW).profile;
    expect([local.training.matches, local.unranked.matches]).toEqual([1, 0]);
  });
  it('assists and weapon challenges also give weapon XP', () => {
    const run = (assists: number) => applyMatchResult(createProfile('Yo', NOW), result({}, stats({ assists })), 1, 100, NOW).profile.weaponXp.ax14 ?? 0;
    expect(run(5) - run(0)).toBeGreaterThan(0);
    const def = CHALLENGES.find((c) => c.metric === 'weapon_kills')!;
    const w = def.weaponId!;
    const p = createProfile('Yo', NOW);
    const s = stats({ assists: 0, weapons: { [w]: { kills: 1, shots: 1, hits: 1, headshots: 0, xp: 0 } } });
    const before = applyMatchResult(p, result({}, s), 1, 100, NOW).profile.weaponXp[w]!;
    p.challenges.permanent[def.id] = def.target - 1;
    const r = applyMatchResult(p, result({}, s), 1, 100, NOW);
    expect(r.report.challengesCompleted.some((c) => c.def.id === def.id)).toBe(true);
    expect(r.profile.weaponXp[w]! - before).toBe(def.rewardXp);
  });
  it('the event challenge pays once and grants its cosmetic', () => {
    const ev = currentEvent(NOW);
    const c = ev.def.challenge;
    const p = createProfile('Yo', NOW);
    p.event = { key: ev.key, progress: c.target - 1, done: false };
    const s = stats({ captures: 1, headshots: 1, kills: 1, assists: 1 });
    const a = applyMatchResult(p, result({}, s), 1, 100, NOW);
    expect(a.report.event).toMatchObject({ after: c.target, completed: true });
    expect(a.report.breakdown.find((l) => l.key === 'eventChallenge')?.amount).toBe(c.rewardXp);
    expect(a.profile.eventGrants).toEqual([rewardKey(ev.def.reward)]);
    const b = applyMatchResult(a.profile, result({}, s), 1, 100, NOW);
    expect(b.report.event).toBeNull();
    // Al cambiar de semana el progreso empieza de cero y la recompensa se conserva.
    const next = applyMatchResult(a.profile, result({}, s), 1, 100, NOW + 7 * 86_400_000).profile;
    expect(next.event.key).not.toBe(ev.key);
    expect(next.eventGrants).toEqual(expect.arrayContaining(a.profile.eventGrants));
    expect(sanitizeProfile(JSON.parse(JSON.stringify(a.profile))).event).toEqual(a.profile.event);
    expect(sanitizeProfile({ name: 'old' }).unranked.matches).toBe(0);
  });
});
