/** Progresión: aplica el resultado de una partida a un perfil (puro: devuelve un perfil nuevo). */
import type { MatchResult, PlayerMatchStats } from '@zf/shared/types/game';
import type { ChallengeDef, LevelRewardItem } from '@zf/shared/content/types';
import {
  CHALLENGES, LEVEL_REWARDS, MAX_METRICS, WEAPON_LEVEL_REWARDS, XP_VALUES, MEDAL_BY_ID, generateDailyChallenges,
  generateWeeklyChallenges, levelFromXp, weaponLevelFromXp,
} from '@zf/shared/content/index';
import { currentEvent, eventProgressFrom, rewardKey, type GameEventDef } from '@zf/shared/room/events';
import { matchWeaponXp } from '@zf/shared/room/weaponXp';
import {
  HISTORY_LIMIT, emptyTotals, type ChallengeBucket, type MatchSummary, type ProfileData, type WeaponTotals,
} from './model';

export interface XpLine { key: string; amount: number }
export type XpAward = number | { total: number; breakdown?: XpLine[] };

export interface MatchProgressReport {
  training: boolean;
  won: boolean | null;
  xpGained: number;
  breakdown: XpLine[];
  levelBefore: number; levelAfter: number;
  /** Fracción dentro del nivel antes/después (para barra animada). */
  fracBefore: number; fracAfter: number;
  levelUps: number[];
  newUnlocks: LevelRewardItem[];
  weaponLevelUps: Array<{ weaponId: string; from: number; to: number; unlocks: LevelRewardItem[] }>;
  challengesCompleted: Array<{ def: ChallengeDef; scope: 'permanent' | 'daily' | 'weekly' }>;
  challengeDeltas: Array<{ def: ChallengeDef; before: number; after: number }>;
  /** Avance en el desafío del evento de la semana (null = esta partida no suma). */
  event: { def: GameEventDef; before: number; after: number; completed: boolean } | null;
  medals: string[];
  summary: MatchSummary | null;
}

export const DAY_MS = 86_400_000;
export const daySeed = (now: number): number => Math.floor(now / DAY_MS);
/** Semanas que empiezan en lunes UTC (el día 0 de la época fue jueves). */
export const weekSeed = (now: number): number => Math.floor((Math.floor(now / DAY_MS) + 3) / 7);

export function dailyChallenges(now: number): ChallengeDef[] { return generateDailyChallenges(daySeed(now)); }
export function weeklyChallenges(now: number): ChallengeDef[] { return generateWeeklyChallenges(weekSeed(now)); }

/** Reinicia los cubos diario/semanal si cambió la semilla. */
export function rolloverChallenges(p: ProfileData, now: number): ProfileData {
  const d = daySeed(now), w = weekSeed(now);
  const fresh = (seed: number): ChallengeBucket => ({ seed, progress: {}, done: {} });
  if (p.challenges.daily.seed === d && p.challenges.weekly.seed === w) return p;
  return {
    ...p,
    challenges: {
      ...p.challenges,
      daily: p.challenges.daily.seed === d ? p.challenges.daily : fresh(d),
      weekly: p.challenges.weekly.seed === w ? p.challenges.weekly : fresh(w),
    },
  };
}

/** Cálculo por defecto del XP a partir de estadísticas (si el juego no aporta el desglose). */
export function computeXpBreakdown(s: PlayerMatchStats, won: boolean | null, completed = true): XpLine[] {
  const lines: XpLine[] = [];
  const add = (key: string, amount: number): void => { if (amount > 0) lines.push({ key, amount: Math.round(amount) }); };
  add('kills', s.kills * XP_VALUES.kill);
  add('assists', s.assists * XP_VALUES.assist);
  add('headshots', s.headshots * XP_VALUES.headshot);
  add('objectives', s.objectives * XP_VALUES.objective);
  add('streaks', s.streaksUsed * XP_VALUES.streakUsed);
  let med = 0;
  for (const m of s.medals) med += MEDAL_BY_ID[m]?.xp ?? 0;
  add('medals', med);
  if (completed) add('completion', XP_VALUES.matchCompletion);
  if (won === true) add('win', XP_VALUES.winBonus);
  return lines;
}

function metricsOf(s: PlayerMatchStats, won: boolean | null): Record<string, number> {
  return {
    kills: s.kills, headshots: s.headshots, wins: won ? 1 : 0, matches: 1, captures: s.captures, defends: s.defends,
    killstreak_max: s.bestStreak, assists: s.assists, streaks_used: s.streaksUsed, abilities_used: s.abilitiesUsed,
    damage: s.damage, medals: s.medals.length,
  };
}

function metricFor(def: ChallengeDef, s: PlayerMatchStats, m: Record<string, number>, classes: number): number {
  if (def.metric === 'weapon_kills') return s.weapons[def.weaponId ?? '']?.kills ?? 0;
  if (def.metric === 'weapon_headshots') return s.weapons[def.weaponId ?? '']?.headshots ?? 0;
  if (def.metric === 'classes_used') return classes;
  return m[def.metric] ?? 0;
}

function advance(prev: number, def: ChallengeDef, value: number): number {
  if (MAX_METRICS.includes(def.metric)) return Math.max(prev, value);
  return prev + value;
}

export function isTrainingResult(r: MatchResult): boolean { return r.modeId === 'training' || !r.ranked; }

export function didWin(r: MatchResult, myId: number): boolean | null {
  const row = r.rows.find((x) => x.id === myId);
  if (!row) return null;
  if (row.team >= 0 && row.team <= 1) return r.winnerTeam === null ? null : r.winnerTeam === row.team;
  return r.winnerId === null ? null : r.winnerId === myId;
}

const EMPTY_STATS: PlayerMatchStats = {
  kills: 0, deaths: 0, assists: 0, score: 0, shots: 0, hits: 0, headshots: 0, damage: 0, objectives: 0, captures: 0,
  defends: 0, bestStreak: 0, streaksUsed: 0, abilitiesUsed: 0, medals: [], timePlayedMs: 0, weapons: {}, classesUsed: [],
};

/**
 * Aplica el resultado de una partida. Las que no son competitivas no tocan XP, totales ni desafíos: las
 * de entrenamiento se cuentan en `profile.training` y las jugadas en línea en `profile.unranked`.
 */
export function applyMatchResult(
  profile: ProfileData, result: MatchResult, myId: number, xpAward?: XpAward, now = Date.now(), online = false,
): { profile: ProfileData; report: MatchProgressReport } {
  const stats = result.stats[myId] ?? EMPTY_STATS;
  const won = didWin(result, myId);
  const lvBefore = levelFromXp(profile.xp);
  const empty: MatchProgressReport = {
    training: false, won, xpGained: 0, breakdown: [], levelBefore: lvBefore.level, levelAfter: lvBefore.level,
    fracBefore: fracOf(lvBefore), fracAfter: fracOf(lvBefore), levelUps: [], newUnlocks: [], weaponLevelUps: [],
    challengesCompleted: [], challengeDeltas: [], event: null, medals: stats.medals, summary: null,
  };

  if (isTrainingResult(result)) {
    const where = online ? 'unranked' : 'training';
    const old = profile[where];
    const p: ProfileData = {
      ...profile, updatedAt: now,
      [where]: {
        matches: old.matches + 1, kills: old.kills + stats.kills, deaths: old.deaths + stats.deaths,
        timeMs: old.timeMs + (stats.timePlayedMs || result.durationMs), lastAt: now,
      },
    };
    return { profile: p, report: { ...empty, training: true } };
  }

  let p = rolloverChallenges(profile, now);
  // ---- XP ----
  let breakdown: XpLine[];
  let total: number;
  if (typeof xpAward === 'number') { total = xpAward; breakdown = [{ key: 'total', amount: xpAward }]; }
  else if (xpAward) { total = xpAward.total; breakdown = xpAward.breakdown ?? [{ key: 'total', amount: xpAward.total }]; }
  else { breakdown = computeXpBreakdown(stats, won); total = breakdown.reduce((a, l) => a + l.amount, 0); }

  // ---- Totales ----
  const t = { ...emptyTotals(), ...p.totals };
  t.matches += 1; t.timeMs += stats.timePlayedMs || result.durationMs;
  if (won === true) t.wins += 1; else if (won === false) t.losses += 1; else t.draws += 1;
  t.kills += stats.kills; t.deaths += stats.deaths; t.assists += stats.assists; t.shots += stats.shots;
  t.hits += stats.hits; t.headshots += stats.headshots; t.damage += stats.damage; t.score += stats.score;
  t.objectives += stats.objectives; t.captures += stats.captures; t.defends += stats.defends;
  t.bestStreak = Math.max(t.bestStreak, stats.bestStreak); t.streaksUsed += stats.streaksUsed;
  t.abilitiesUsed += stats.abilitiesUsed; t.medals += stats.medals.length;

  // ---- Desafíos ----
  const classes = [...new Set([...p.challenges.classesUsed, ...stats.classesUsed])];
  const m = metricsOf(stats, won);
  const permanent = { ...p.challenges.permanent };
  const permanentDone = { ...p.challenges.permanentDone };
  const daily = { seed: p.challenges.daily.seed, progress: { ...p.challenges.daily.progress }, done: { ...p.challenges.daily.done } };
  const weekly = { seed: p.challenges.weekly.seed, progress: { ...p.challenges.weekly.progress }, done: { ...p.challenges.weekly.done } };
  const completed: MatchProgressReport['challengesCompleted'] = [];
  const deltas: MatchProgressReport['challengeDeltas'] = [];
  let challengeXp = 0;
  const run = (defs: ChallengeDef[], prog: Record<string, number>, done: Record<string, boolean>, scope: 'permanent' | 'daily' | 'weekly'): void => {
    for (const def of defs) {
      if (done[def.id]) continue;
      const v = metricFor(def, stats, m, classes.length);
      if (v <= 0) continue;
      const before = prog[def.id] ?? 0;
      const after = Math.min(def.target, advance(before, def, v));
      if (after === before) continue;
      prog[def.id] = after;
      deltas.push({ def, before, after });
      if (after >= def.target) { done[def.id] = true; completed.push({ def, scope }); challengeXp += def.rewardXp; }
    }
  };
  run(CHALLENGES, permanent, permanentDone, 'permanent');
  run(dailyChallenges(now), daily.progress, daily.done, 'daily');
  run(weeklyChallenges(now), weekly.progress, weekly.done, 'weekly');
  if (challengeXp > 0) { breakdown = [...breakdown, { key: 'challenges', amount: challengeXp }]; total += challengeXp; }

  // ---- Evento de la semana (mismas reglas que el servidor) ----
  const ev = currentEvent(now);
  const evBefore = p.event.key === ev.key ? p.event : { key: ev.key, progress: 0, done: false };
  const evAfter = Math.min(ev.def.challenge.target, evBefore.progress + eventProgressFrom(result, myId, won === true, now));
  const evDone = !evBefore.done && evAfter >= ev.def.challenge.target;
  let eventGrants = p.eventGrants;
  if (evDone) {
    breakdown = [...breakdown, { key: 'eventChallenge', amount: ev.def.challenge.rewardXp }];
    total += ev.def.challenge.rewardXp;
    eventGrants = [...new Set([...eventGrants, rewardKey(ev.def.reward)])];
  }

  // ---- Armas: bajas, cabezazos, asistencias y los desafíos propios de cada arma ----
  const gains = matchWeaponXp(stats);
  for (const { def } of completed) if (def.weaponId) gains[def.weaponId] = (gains[def.weaponId] ?? 0) + def.rewardXp;
  const weaponXp = { ...p.weaponXp };
  const weaponTotals: Record<string, WeaponTotals> = { ...p.weaponTotals };
  const weaponLevelUps: MatchProgressReport['weaponLevelUps'] = [];
  for (const wid of new Set([...Object.keys(stats.weapons), ...Object.keys(gains)])) {
    const before = weaponLevelFromXp(weaponXp[wid] ?? 0).level;
    weaponXp[wid] = (weaponXp[wid] ?? 0) + (gains[wid] ?? 0);
    const after = weaponLevelFromXp(weaponXp[wid] ?? 0).level;
    const ws = stats.weapons[wid];
    if (ws) {
      const prev = weaponTotals[wid] ?? { kills: 0, shots: 0, hits: 0, headshots: 0 };
      weaponTotals[wid] = {
        kills: prev.kills + ws.kills, shots: prev.shots + ws.shots, hits: prev.hits + ws.hits, headshots: prev.headshots + ws.headshots,
      };
    }
    if (after > before) {
      const unlocks: LevelRewardItem[] = [];
      for (let l = before + 1; l <= after; l++) unlocks.push(...(WEAPON_LEVEL_REWARDS[l - 1]?.rewards ?? []));
      weaponLevelUps.push({ weaponId: wid, from: before, to: after, unlocks });
    }
  }

  // ---- Nivel ----
  const xpAfter = p.xp + total;
  const lvAfter = levelFromXp(xpAfter);
  const levelUps: number[] = [];
  const newUnlocks: LevelRewardItem[] = [];
  for (let l = lvBefore.level + 1; l <= lvAfter.level; l++) {
    levelUps.push(l);
    newUnlocks.push(...(LEVEL_REWARDS[l - 1]?.rewards ?? []));
  }

  // ---- Historial ----
  const minutes = Math.max(1, (stats.timePlayedMs || result.durationMs) / 60000);
  const summary: MatchSummary = {
    at: now, modeId: result.modeId, mapId: result.mapId, won, durationMs: result.durationMs, kills: stats.kills,
    deaths: stats.deaths, assists: stats.assists, score: stats.score, shots: stats.shots, hits: stats.hits,
    headshots: stats.headshots, xp: total, spm: Math.round(stats.score / minutes), bestStreak: stats.bestStreak,
  };
  p = {
    ...p, xp: xpAfter, totals: t, weaponXp, weaponTotals, updatedAt: now,
    mapMatches: { ...p.mapMatches, [result.mapId]: (p.mapMatches[result.mapId] ?? 0) + 1 },
    history: [...p.history, summary].slice(-HISTORY_LIMIT),
    challenges: { permanent, permanentDone, daily, weekly, classesUsed: classes },
    event: { key: ev.key, progress: evAfter, done: evBefore.done || evDone }, eventGrants,
    unseenUnlocks: [...p.unseenUnlocks, ...newUnlocks.map((u) => `${u.kind}:${u.id}`)],
  };
  return {
    profile: p,
    report: {
      training: false, won, xpGained: total, breakdown, levelBefore: lvBefore.level, levelAfter: lvAfter.level,
      fracBefore: fracOf(lvBefore), fracAfter: fracOf(lvAfter), levelUps, newUnlocks, weaponLevelUps,
      challengesCompleted: completed, challengeDeltas: deltas, medals: stats.medals, summary,
      event: evAfter > evBefore.progress ? { def: ev.def, before: evBefore.progress, after: evAfter, completed: evDone } : null,
    },
  };
}

function fracOf(l: { xpIntoLevel: number; xpForNext: number }): number {
  const span = l.xpIntoLevel + l.xpForNext;
  return span <= 0 ? 1 : l.xpIntoLevel / span;
}

/** Prestigio: disponible al nivel máximo. Reinicia XP (conserva armas y cosméticos). */
export function applyPrestige(p: ProfileData, now = Date.now()): ProfileData {
  return { ...p, xp: 0, prestige: p.prestige + 1, updatedAt: now };
}
