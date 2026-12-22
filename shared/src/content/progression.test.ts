import { describe, expect, it } from 'vitest';
import {
  CHALLENGES, CHALLENGE_METRICS, LEVEL_REWARDS, MAX_LEVEL, MAX_PRESTIGE, WEAPON_MAX_LEVEL, WEAPONS, XP_VALUES,
  MEDALS, STREAK_POINTS_FROM_STREAKS_CAP, SCORE_VALUES, generateDailyChallenges, generateWeeklyChallenges,
  isUnlocked, levelFromXp, weaponLevelFromXp, xpForLevel, weaponXpForLevel, streakPointsFor, WEAPON_BY_ID,
  WEAPON_LEVEL_REWARDS,
} from './index';

describe('xp curve', () => {
  it('constants', () => {
    expect(MAX_LEVEL).toBe(55);
    expect(MAX_PRESTIGE).toBe(10);
    expect(WEAPON_MAX_LEVEL).toBe(25);
  });

  it('xpForLevel is cumulative and strictly increasing', () => {
    expect(xpForLevel(1)).toBe(0);
    for (let l = 2; l <= MAX_LEVEL; l++) expect(xpForLevel(l)).toBeGreaterThan(xpForLevel(l - 1));
    expect(xpForLevel(100)).toBe(xpForLevel(MAX_LEVEL));
  });

  it('level 55 is reachable in ~60-80 matches of ~2500 xp', () => {
    const total = xpForLevel(MAX_LEVEL);
    expect(total / 2500).toBeGreaterThan(55);
    expect(total / 2500).toBeLessThan(80);
    expect(total / 3500).toBeLessThan(60);
    expect(total / 2000).toBeLessThan(100);
  });

  it('levelFromXp is monotonic and consistent', () => {
    let prev = 0;
    for (let xp = 0; xp <= xpForLevel(MAX_LEVEL) + 5000; xp += 137) {
      const r = levelFromXp(xp);
      expect(r.level).toBeGreaterThanOrEqual(prev);
      prev = r.level;
      if (r.level < MAX_LEVEL) {
        expect(xp).toBe(xpForLevel(r.level) + r.xpIntoLevel);
        expect(xp + r.xpForNext).toBe(xpForLevel(r.level + 1));
        expect(r.xpForNext).toBeGreaterThan(0);
      } else {
        expect(r.xpForNext).toBe(0);
      }
    }
    for (let l = 1; l <= MAX_LEVEL; l++) {
      expect(levelFromXp(xpForLevel(l)).level).toBe(l);
      if (l > 1) expect(levelFromXp(xpForLevel(l) - 1).level).toBe(l - 1);
    }
    expect(levelFromXp(-5).level).toBe(1);
    expect(levelFromXp(NaN).level).toBe(1);
    expect(levelFromXp(1e12).level).toBe(MAX_LEVEL);
  });

  it('weapon levels', () => {
    expect(weaponLevelFromXp(0).level).toBe(1);
    expect(weaponLevelFromXp(1e9).level).toBe(WEAPON_MAX_LEVEL);
    for (let l = 1; l <= WEAPON_MAX_LEVEL; l++) expect(weaponLevelFromXp(weaponXpForLevel(l)).level).toBe(l);
    expect(weaponXpForLevel(WEAPON_MAX_LEVEL) / XP_VALUES.weaponKill).toBeLessThan(300);
  });

  it('xp values include medals', () => {
    for (const m of MEDALS) expect(XP_VALUES.medals[m.id]).toBe(m.xp);
    expect(XP_VALUES.kill).toBe(100);
  });
});

describe('scoring caps', () => {
  it('score values from spec', () => {
    expect(SCORE_VALUES.kill).toBe(100);
    expect(SCORE_VALUES.assist).toBe(50);
    expect(SCORE_VALUES.capture).toBe(200);
    expect(SCORE_VALUES.defend).toBe(125);
    expect(SCORE_VALUES.destroyEquipment).toBe(50);
    expect(SCORE_VALUES.reconAssist).toBe(25);
    expect(SCORE_VALUES.healMaxPerLife).toBe(50);
  });

  it('streak kills count 25% and cap at 200 per life', () => {
    expect(STREAK_POINTS_FROM_STREAKS_CAP.killFactor).toBe(0.25);
    expect(streakPointsFor(100, false, 999)).toBe(100);
    expect(streakPointsFor(100, true, 0)).toBe(25);
    let earned = 0;
    for (let i = 0; i < 50; i++) earned += streakPointsFor(100, true, earned);
    expect(earned).toBe(STREAK_POINTS_FROM_STREAKS_CAP.maxPerLife);
  });
});

describe('unlocks', () => {
  const ctx = (level: number, extra = {}) => ({ level, prestige: 0, weaponLevels: {}, unlockAll: false, ...extra });

  it('isUnlocked', () => {
    expect(isUnlocked('weapon', 'ax14', ctx(1))).toBe(true);
    expect(isUnlocked('weapon', 'halcyon_g3', ctx(37))).toBe(false);
    expect(isUnlocked('weapon', 'halcyon_g3', ctx(38))).toBe(true);
    expect(isUnlocked('weapon', 'halcyon_g3', ctx(1, { unlockAll: true }))).toBe(true);
    expect(isUnlocked('weapon', 'nope', ctx(55, { unlockAll: true }))).toBe(false);
    expect(isUnlocked('attachment', 'optic_precision', ctx(55, { weaponId: 'ax14', weaponLevels: { ax14: 16 } }))).toBe(false);
    expect(isUnlocked('attachment', 'optic_precision', ctx(1, { weaponId: 'ax14', weaponLevels: { ax14: 17 } }))).toBe(true);
    expect(isUnlocked('camo', 'gold', ctx(1, { weaponLevels: { vx9: 25 } }))).toBe(true);
    expect(isUnlocked('emblem', 'emblem_prestige_1', ctx(55))).toBe(false);
    expect(isUnlocked('emblem', 'emblem_prestige_1', ctx(55, { prestige: 1 }))).toBe(true);
  });

  it('level rewards cover every level-gated item exactly once', () => {
    expect(LEVEL_REWARDS.length).toBe(MAX_LEVEL);
    const seen = new Set<string>();
    for (const r of LEVEL_REWARDS) {
      for (const i of r.rewards) {
        const k = `${i.kind}:${i.id}`;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
    }
    for (const w of WEAPONS) expect(seen.has(`weapon:${w.id}`)).toBe(true);
    expect(LEVEL_REWARDS[0]!.rewards.length).toBeGreaterThan(0);
    expect(WEAPON_LEVEL_REWARDS.length).toBe(WEAPON_MAX_LEVEL);
    expect(WEAPON_BY_ID['ax14']!.unlockLevel).toBe(1);
  });
});

describe('challenges', () => {
  it('permanent challenges are well formed and per weapon', () => {
    const ids = CHALLENGES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CHALLENGES) {
      expect(c.scope).toBe('permanent');
      expect(CHALLENGE_METRICS[c.metric], c.metric).toBeDefined();
      expect(c.target).toBeGreaterThan(0);
      expect(c.rewardXp).toBeGreaterThan(0);
      if (c.weaponId) expect(WEAPON_BY_ID[c.weaponId]).toBeDefined();
    }
    for (const w of WEAPONS) expect(CHALLENGES.some((c) => c.weaponId === w.id && c.metric === 'weapon_kills')).toBe(true);
  });

  it('daily and weekly generators are deterministic', () => {
    for (const seed of [0, 1, 19999, 20500, 123456789]) {
      expect(generateDailyChallenges(seed)).toEqual(generateDailyChallenges(seed));
      expect(generateWeeklyChallenges(seed)).toEqual(generateWeeklyChallenges(seed));
      const d = generateDailyChallenges(seed);
      const w = generateWeeklyChallenges(seed);
      expect(d.length).toBe(3);
      expect(w.length).toBe(4);
      expect(new Set(d.map((c) => c.metric)).size).toBe(3);
      for (const c of d) {
        expect(c.scope).toBe('daily');
        expect(CHALLENGE_METRICS[c.metric]).toBeDefined();
        expect(c.target).toBeGreaterThan(0);
        expect(c.rewardXp).toBeGreaterThan(0);
        expect(c.description).not.toMatch(/\{/);
        if (c.metric === 'weapon_kills') expect(WEAPON_BY_ID[c.weaponId!]).toBeDefined();
      }
      for (const c of w) expect(c.scope).toBe('weekly');
    }
    expect(generateDailyChallenges(10)).not.toEqual(generateDailyChallenges(11));
  });
});
