/** Lógica pura de la cuenta local (`#/dev/account`): conversiones, preajustes y copia de seguridad validada. */
import type { ClassLoadout, ModeId } from '@zf/shared/types/content';
import {
  CAMO_BY_ID, CARD_BY_ID, CHALLENGES, DEFAULT_COSMETICS, EMBLEM_BY_ID, GLOVE_BY_ID, MAX_CUSTOM_CLASSES, MAX_LEVEL,
  MAX_PRESTIGE, MODE_BY_ID, OPERATOR_BY_ID, WEAPONS, WEAPON_BY_ID, WEAPON_MAX_LEVEL, levelFromXp, sanitizeLoadout,
  weaponXpForLevel, xpForLevel, xpToAdvance,
} from '@zf/shared/content/index';
import type { ChallengeDef } from '@zf/shared/content/types';
import { GAME_EVENTS, currentEvent, rewardKey } from '@zf/shared/room/events';
import { MAX_NAME_LEN, MIN_NAME_LEN } from '@zf/shared/constants/index';
import { sanitizeTestBook, type RangeTestBook } from '../range/records';
import type { RangeRecord } from '../persistence/repos';
import { dailyChallenges, rolloverChallenges, weeklyChallenges } from './apply';
import {
  HISTORY_LIMIT, createProfile, emptyTotals, sanitizeProfile, type ChallengeBucket, type MatchSummary,
  type ProfileData, type TrainingRecord, type WeaponTotals,
} from './model';

export const MAX_COUNT = 999_999_999;
export const MAX_BACKUP_CHARS = 2_000_000;
export const HELMETS = ['none', 'cap', 'tactical', 'heavy', 'hood'] as const;
export const MASKS = ['none', 'balaclava', 'respirator', 'visor', 'goggles'] as const;

export const int = (v: unknown, lo = 0, hi = MAX_COUNT): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : lo;

// ---------------- Nivel <-> XP
/** XP total para estar en `level` con `into` XP dentro del nivel (sin llegar a saltar al siguiente). */
export function xpFromLevel(level: number, into = 0): number {
  const L = int(level, 1, MAX_LEVEL);
  return xpForLevel(L) + int(into, 0, Math.max(0, xpToAdvance(L) - 1));
}

/** XP que abarca un nivel de arma (0 en el máximo). */
export const weaponSpan = (level: number): number =>
  level >= WEAPON_MAX_LEVEL ? 0 : weaponXpForLevel(level + 1) - weaponXpForLevel(level);

export function weaponXpFromLevel(level: number, into = 0): number {
  const L = int(level, 1, WEAPON_MAX_LEVEL);
  return weaponXpForLevel(L) + int(into, 0, Math.max(0, weaponSpan(L) - 1));
}

/** Sube (nunca baja) nivel y prestigio hasta lo que exige un elemento, para que el juego lo aplique. */
export function withRequirement(p: ProfileData, level: number, prestige = 0): ProfileData {
  const xp = levelFromXp(p.xp).level >= level ? p.xp : xpFromLevel(level);
  return { ...p, xp, prestige: Math.max(p.prestige, int(prestige, 0, MAX_PRESTIGE)) };
}

export function withWeaponXp(p: ProfileData, weaponId: string, xp: number): ProfileData {
  const weaponXp = { ...p.weaponXp };
  if (xp > 0) weaponXp[weaponId] = int(xp);
  else delete weaponXp[weaponId];
  return { ...p, weaponXp };
}

export function withAllWeapons(p: ProfileData, level: number): ProfileData {
  return WEAPONS.reduce((acc, w) => withWeaponXp(acc, w.id, weaponXpFromLevel(level)), p);
}

export function validName(raw: string): string | null {
  const s = raw.trim();
  return s.length >= MIN_NAME_LEN && s.length <= MAX_NAME_LEN && /^[\p{L}\p{N} _.\-]+$/u.test(s) ? s : null;
}

// ---------------- Desafíos y evento
export type ChallengeScopeId = 'daily' | 'weekly' | 'permanent';

export function challengeDefs(scope: ChallengeScopeId, now: number): ChallengeDef[] {
  return scope === 'daily' ? dailyChallenges(now) : scope === 'weekly' ? weeklyChallenges(now) : CHALLENGES;
}

/** Fija el avance de varios desafíos; al llegar al objetivo quedan completados. */
export function withChallenges(p: ProfileData, scope: ChallengeScopeId, defs: ChallengeDef[], value: (d: ChallengeDef) => number, now: number): ProfileData {
  const q = rolloverChallenges(p, now);
  const ch = q.challenges;
  const progress = { ...(scope === 'permanent' ? ch.permanent : ch[scope].progress) };
  const done = { ...(scope === 'permanent' ? ch.permanentDone : ch[scope].done) };
  for (const d of defs) {
    const v = int(value(d), 0, d.target);
    if (v > 0) progress[d.id] = v; else delete progress[d.id];
    if (v >= d.target) done[d.id] = true; else delete done[d.id];
  }
  const challenges = scope === 'permanent'
    ? { ...ch, permanent: progress, permanentDone: done }
    : { ...ch, [scope]: { ...ch[scope], progress, done } };
  return { ...q, challenges };
}

/** Avance del desafío del evento de esta semana; completarlo concede su recompensa. */
export function withEventProgress(p: ProfileData, value: number, now: number): ProfileData {
  const ev = currentEvent(now);
  const target = ev.def.challenge.target;
  const progress = int(value, 0, target);
  const key = rewardKey(ev.def.reward);
  const others = p.eventGrants.filter((g) => g !== key);
  return { ...p, event: { key: ev.key, progress, done: progress >= target }, eventGrants: progress >= target ? [...others, key] : others };
}

export const ALL_EVENT_GRANTS: readonly string[] = [...new Set(GAME_EVENTS.map((e) => rewardKey(e.reward)))];

// ---------------- Preajustes
export type PresetId = 'fresh' | 'mid' | 'max';

export function sampleHistory(now: number, count = 12): MatchSummary[] {
  const modes: ModeId[] = (Object.keys(MODE_BY_ID) as ModeId[]).filter((m) => MODE_BY_ID[m].ranked);
  return Array.from({ length: count }, (_, i) => {
    const kills = 8 + ((i * 7) % 17), deaths = 6 + ((i * 5) % 11), shots = 220 + ((i * 37) % 160);
    return {
      at: now - (count - i) * 3_600_000, modeId: modes[i % modes.length] as ModeId, mapId: i % 2 ? 'foundry' : 'skyline', won: i % 3 !== 0,
      durationMs: 600_000, kills, deaths, assists: (i * 3) % 7, score: kills * 120 + 400, shots,
      hits: Math.round(shots * (0.18 + (i % 5) * 0.02)), headshots: Math.round(kills * 0.25), xp: kills * 100 + 900,
      spm: Math.round((kills * 120 + 400) / 10), bestStreak: 3 + (i % 6),
    };
  });
}

export function applyPreset(p: ProfileData, id: PresetId, now: number): ProfileData {
  const fresh: ProfileData = { ...createProfile(p.name, now, p.guestId), account: p.account, createdAt: p.createdAt };
  if (id === 'fresh') return fresh;
  if (id === 'mid') {
    let q = withAllWeapons({ ...fresh, xp: xpFromLevel(27, Math.round(xpToAdvance(27) * 0.4)) }, 12);
    q = {
      ...q,
      totals: {
        ...emptyTotals(), matches: 84, timeMs: 84 * 600_000, wins: 46, losses: 36, draws: 2, kills: 1190, deaths: 930,
        assists: 310, shots: 21_400, hits: 4_650, headshots: 268, damage: 131_000, score: 176_000, objectives: 140,
        captures: 71, defends: 38, bestStreak: 11, streaksUsed: 57, abilitiesUsed: 96, medals: 205,
      },
      mapMatches: { foundry: 31, skyline: 22 },
      weaponTotals: Object.fromEntries(WEAPONS.slice(0, 4).map((w, i) => [w.id, { kills: 420 - i * 90, shots: 7000 - i * 1200, hits: 1500 - i * 270, headshots: 95 - i * 18 }])),
      history: sampleHistory(now),
    };
    return withChallenges(q, 'permanent', CHALLENGES.filter((c) => !c.weaponId), (d) => Math.round(d.target * 0.5), now);
  }
  let q: ProfileData = withAllWeapons({ ...p, xp: xpFromLevel(MAX_LEVEL), prestige: MAX_PRESTIGE, eventGrants: [...ALL_EVENT_GRANTS] }, WEAPON_MAX_LEVEL);
  for (const scope of ['permanent', 'daily', 'weekly'] as const) q = withChallenges(q, scope, challengeDefs(scope, now), (d) => d.target, now);
  return withEventProgress(q, MAX_COUNT, now);
}

// ---------------- Saneado estricto
const ID = /^[\w:@.\-]{1,64}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
function entries<T>(v: unknown, ok: (k: string) => boolean, map: (x: unknown) => T | undefined): Record<string, T> {
  const out: Array<[string, T]> = [];
  for (const [k, x] of Object.entries(obj(v))) {
    if (k === '__proto__' || !ok(k)) continue;
    const m = map(x);
    if (m !== undefined) out.push([k, m]);
  }
  return Object.fromEntries(out);
}
const isId = (k: string): boolean => ID.test(k);
const known = (table: Record<string, unknown>) => (k: string): boolean => Object.hasOwn(table, k);
const pick = <T>(v: unknown, table: Record<string, unknown>, d: T): string | T => (typeof v === 'string' && Object.hasOwn(table, v) ? v : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | null => (list.includes(v as T) ? (v as T) : null);
const training = (v: unknown): TrainingRecord => {
  const r = obj(v);
  return { matches: int(r.matches), kills: int(r.kills), deaths: int(r.deaths), timeMs: int(r.timeMs, 0, 1e13), lastAt: int(r.lastAt, 0, 1e14) };
};
const bucket = (b: ChallengeBucket): ChallengeBucket => ({
  seed: int(b.seed, -1, 1e9), progress: entries(b.progress, isId, (x) => int(x)), done: entries(b.done, isId, (x) => (x === true ? true : undefined)),
});

function historyEntry(v: unknown): MatchSummary | null {
  const m = obj(v);
  if (typeof m.modeId !== 'string' || !Object.hasOwn(MODE_BY_ID, m.modeId) || typeof m.mapId !== 'string' || !isId(m.mapId)) return null;
  return {
    at: int(m.at, 0, 1e14), modeId: m.modeId as ModeId, mapId: m.mapId, won: typeof m.won === 'boolean' ? m.won : null,
    durationMs: int(m.durationMs), kills: int(m.kills), deaths: int(m.deaths), assists: int(m.assists), score: int(m.score),
    shots: int(m.shots), hits: int(m.hits), headshots: int(m.headshots), xp: int(m.xp), spm: int(m.spm), bestStreak: int(m.bestStreak),
  };
}

/** Perfil importado: solo ids que existen y números en rango. La identidad y la cuenta vinculada son las de `keep`. */
export function cleanProfile(raw: unknown, keep: ProfileData): ProfileData {
  const p = sanitizeProfile(raw);
  const c = obj(p.cosmetics);
  const color = (v: unknown): string | null => (typeof v === 'string' && COLOR.test(v) ? v : null);
  const totals = emptyTotals();
  for (const k of Object.keys(totals) as Array<keyof typeof totals>) totals[k] = int(p.totals[k], 0, k === 'timeMs' ? 1e13 : MAX_COUNT);
  const grant = (g: string): boolean => {
    const [kind, id, more] = g.split(':');
    return more === undefined && !!id && ((kind === 'emblem' && Object.hasOwn(EMBLEM_BY_ID, id)) || (kind === 'card' && Object.hasOwn(CARD_BY_ID, id)));
  };
  return {
    ...p,
    guestId: keep.guestId,
    account: keep.account,
    name: validName(p.name) ?? keep.name,
    xp: int(p.xp),
    prestige: int(p.prestige, 0, MAX_PRESTIGE),
    cosmetics: {
      operator: pick(c.operator, OPERATOR_BY_ID, DEFAULT_COSMETICS.operator),
      uniformColor: color(c.uniformColor), vestColor: color(c.vestColor), accentColor: color(c.accentColor),
      helmet: oneOf(c.helmet, HELMETS), mask: oneOf(c.mask, MASKS),
      gloves: pick(c.gloves, GLOVE_BY_ID, DEFAULT_COSMETICS.gloves),
      emblem: pick(c.emblem, EMBLEM_BY_ID, DEFAULT_COSMETICS.emblem),
      card: pick(c.card, CARD_BY_ID, DEFAULT_COSMETICS.card),
    },
    weaponXp: entries(p.weaponXp, known(WEAPON_BY_ID), (x) => int(x)),
    weaponCamos: entries(p.weaponCamos, known(WEAPON_BY_ID), (x) => (typeof x === 'string' && Object.hasOwn(CAMO_BY_ID, x) ? x : undefined)),
    totals,
    mapMatches: entries(p.mapMatches, isId, (x) => int(x)),
    weaponTotals: entries<WeaponTotals>(p.weaponTotals, known(WEAPON_BY_ID), (x) => {
      const w = obj(x);
      return { kills: int(w.kills), shots: int(w.shots), hits: int(w.hits), headshots: int(w.headshots) };
    }),
    history: p.history.map(historyEntry).filter((m): m is MatchSummary => m !== null).slice(-HISTORY_LIMIT),
    challenges: {
      permanent: entries(p.challenges.permanent, isId, (x) => int(x)),
      permanentDone: entries(p.challenges.permanentDone, isId, (x) => (x === true ? true : undefined)),
      daily: bucket(p.challenges.daily), weekly: bucket(p.challenges.weekly),
      classesUsed: p.challenges.classesUsed.filter((x) => typeof x === 'string' && x.length <= 40).slice(0, 100),
    },
    training: training(p.training),
    unranked: training(p.unranked),
    event: { key: p.event.key.slice(0, 64), progress: int(p.event.progress), done: p.event.done },
    eventGrants: [...new Set(p.eventGrants.filter(grant))],
    unseenUnlocks: p.unseenUnlocks.filter(isId).slice(0, 500),
  };
}

export function cleanClasses(raw: unknown): Array<ClassLoadout | null> {
  const arr = Array.isArray(raw) ? raw : [];
  const all = { level: MAX_LEVEL, prestige: MAX_PRESTIGE, weaponLevels: {}, unlockAll: true };
  return Array.from({ length: MAX_CUSTOM_CLASSES }, (_, i) => {
    const c = obj(arr[i]);
    return c.primary && c.secondary ? { ...sanitizeLoadout(c, all), id: `custom_${i + 1}` } : null;
  });
}

export function cleanRange(raw: unknown): Record<string, RangeRecord> {
  const rows = entries(raw, known(WEAPON_BY_ID), (x) => obj(x));
  return Object.fromEntries(Object.entries(rows).map(([id, r]) => [id, {
    weaponId: id, bestScore: int(r.bestScore, 0, 1e6),
    bestAccuracy: typeof r.bestAccuracy === 'number' && Number.isFinite(r.bestAccuracy) ? Math.min(1, Math.max(0, r.bestAccuracy)) : 0,
    bestTtkMs: int(r.bestTtkMs, 0, 1e6), runs: int(r.runs, 1, 1e6), at: int(r.at, 0, 1e14),
  }]));
}

// ---------------- Copia de seguridad
export interface Snapshot {
  profile: ProfileData;
  classes: Array<ClassLoadout | null>;
  activeClass: string;
  range: Record<string, RangeRecord>;
  rangeTests: RangeTestBook;
}

/** JSON para descargar. Nunca lleva la cuenta vinculada (su token da acceso al perfil del servidor). */
export function exportBackup(s: Snapshot, now: number): string {
  const { account: _account, ...profile } = s.profile;
  return JSON.stringify({ app: 'zero-front', kind: 'local-profile', version: 1, exportedAt: now, ...s, profile }, null, 2);
}

/** Valida una copia. Lo que el fichero no traiga (clases, récords) se conserva. null = no es un perfil. */
export function parseBackup(text: string, current: Snapshot): Snapshot | null {
  if (text.length > MAX_BACKUP_CHARS) return null;
  let raw: Record<string, unknown>;
  try { raw = obj(JSON.parse(text)); } catch { return null; }
  if (obj(raw.profile).version !== 1) return null;
  const activeClass = typeof raw.activeClass === 'string' && isId(raw.activeClass) ? raw.activeClass : current.activeClass;
  return {
    profile: cleanProfile(raw.profile, current.profile),
    classes: Array.isArray(raw.classes) ? cleanClasses(raw.classes) : current.classes,
    activeClass,
    range: raw.range === undefined ? current.range : cleanRange(raw.range),
    rangeTests: raw.rangeTests === undefined ? current.rangeTests : sanitizeTestBook(raw.rangeTests),
  };
}
