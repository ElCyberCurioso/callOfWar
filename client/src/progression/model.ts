/** Modelo de datos del perfil local (persistido). */
import type { ModeId, PlayerCosmetics } from '@zf/shared/types/content';
import { DEFAULT_COSMETICS } from '@zf/shared/content/index';

export interface Totals {
  matches: number; timeMs: number; wins: number; losses: number; draws: number;
  kills: number; deaths: number; assists: number; shots: number; hits: number; headshots: number;
  damage: number; score: number; objectives: number; captures: number; defends: number;
  bestStreak: number; streaksUsed: number; abilitiesUsed: number; medals: number;
}

export interface WeaponTotals { kills: number; shots: number; hits: number; headshots: number }

export interface MatchSummary {
  at: number; modeId: ModeId; mapId: string; won: boolean | null; durationMs: number;
  kills: number; deaths: number; assists: number; score: number; shots: number; hits: number;
  headshots: number; xp: number; spm: number; bestStreak: number;
}

export interface ChallengeBucket { seed: number; progress: Record<string, number>; done: Record<string, boolean> }
export interface ChallengeProgress {
  permanent: Record<string, number>;
  permanentDone: Record<string, boolean>;
  daily: ChallengeBucket;
  weekly: ChallengeBucket;
  /** Para métricas de conjunto (classes_used). */
  classesUsed: string[];
}

export interface TrainingRecord { matches: number; kills: number; deaths: number; timeMs: number; lastAt: number }

/** Desafío del evento de la semana en este dispositivo. */
export interface EventProgress { key: string; progress: number; done: boolean }

export interface LinkedAccount { id: string; token: string; name: string }

export interface ProfileData {
  version: 1;
  guestId: string;
  name: string;
  xp: number;
  prestige: number;
  cosmetics: PlayerCosmetics;
  weaponXp: Record<string, number>;
  weaponCamos: Record<string, string>;
  totals: Totals;
  mapMatches: Record<string, number>;
  weaponTotals: Record<string, WeaponTotals>;
  history: MatchSummary[];
  challenges: ChallengeProgress;
  training: TrainingRecord;
  /** Partidas en línea no competitivas: aparte de las estadísticas y del entrenamiento. */
  unranked: TrainingRecord;
  event: EventProgress;
  /** Cosméticos ganados en eventos ("emblem:id", "card:id"). */
  eventGrants: string[];
  /** Desbloqueos nuevos aún no vistos ("kind:id"). */
  unseenUnlocks: string[];
  account: LinkedAccount | null;
  createdAt: number;
  updatedAt: number;
}

export const HISTORY_LIMIT = 50;

export function emptyTotals(): Totals {
  return {
    matches: 0, timeMs: 0, wins: 0, losses: 0, draws: 0, kills: 0, deaths: 0, assists: 0, shots: 0, hits: 0,
    headshots: 0, damage: 0, score: 0, objectives: 0, captures: 0, defends: 0, bestStreak: 0, streaksUsed: 0,
    abilitiesUsed: 0, medals: 0,
  };
}

export function newGuestId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'g-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function createProfile(name = '', now = Date.now(), guestId = newGuestId()): ProfileData {
  return {
    version: 1, guestId, name, xp: 0, prestige: 0, cosmetics: { ...DEFAULT_COSMETICS },
    weaponXp: {}, weaponCamos: {}, totals: emptyTotals(), mapMatches: {}, weaponTotals: {}, history: [],
    challenges: {
      permanent: {}, permanentDone: {},
      daily: { seed: -1, progress: {}, done: {} }, weekly: { seed: -1, progress: {}, done: {} }, classesUsed: [],
    },
    training: { matches: 0, kills: 0, deaths: 0, timeMs: 0, lastAt: 0 },
    unranked: { matches: 0, kills: 0, deaths: 0, timeMs: 0, lastAt: 0 },
    event: { key: '', progress: 0, done: false }, eventGrants: [],
    unseenUnlocks: [], account: null, createdAt: now, updatedAt: now,
  };
}

/** Completa/valida un perfil cargado de disco (tolerante a datos antiguos o parciales). */
export function sanitizeProfile(raw: unknown, now = Date.now()): ProfileData {
  const base = createProfile('', now);
  if (raw === null || typeof raw !== 'object') return base;
  const r = raw as Partial<ProfileData>;
  const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const rec = <T>(v: unknown): Record<string, T> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, T>) : {});
  const bucket = (v: unknown): ChallengeBucket => {
    const b = (v ?? {}) as Partial<ChallengeBucket>;
    return { seed: num(b.seed, -1), progress: rec<number>(b.progress), done: rec<boolean>(b.done) };
  };
  const ch = (r.challenges ?? {}) as Partial<ChallengeProgress>;
  const totals = emptyTotals();
  for (const k of Object.keys(totals) as Array<keyof Totals>) totals[k] = num((r.totals as Partial<Totals> | undefined)?.[k], 0);
  return {
    ...base,
    guestId: typeof r.guestId === 'string' && r.guestId ? r.guestId : base.guestId,
    name: typeof r.name === 'string' ? r.name.slice(0, 16) : '',
    xp: Math.max(0, num(r.xp, 0)),
    prestige: Math.max(0, Math.floor(num(r.prestige, 0))),
    cosmetics: { ...DEFAULT_COSMETICS, ...(r.cosmetics ?? {}) },
    weaponXp: rec<number>(r.weaponXp), weaponCamos: rec<string>(r.weaponCamos),
    totals, mapMatches: rec<number>(r.mapMatches), weaponTotals: rec<WeaponTotals>(r.weaponTotals),
    history: Array.isArray(r.history) ? (r.history as MatchSummary[]).slice(-HISTORY_LIMIT) : [],
    challenges: {
      permanent: rec<number>(ch.permanent), permanentDone: rec<boolean>(ch.permanentDone),
      daily: bucket(ch.daily), weekly: bucket(ch.weekly), classesUsed: Array.isArray(ch.classesUsed) ? ch.classesUsed : [],
    },
    training: { ...base.training, ...(r.training ?? {}) },
    unranked: { ...base.unranked, ...(r.unranked ?? {}) },
    event: { key: typeof r.event?.key === 'string' ? r.event.key : '', progress: num(r.event?.progress, 0), done: r.event?.done === true },
    eventGrants: Array.isArray(r.eventGrants) ? r.eventGrants.filter((x) => typeof x === 'string') : [],
    unseenUnlocks: Array.isArray(r.unseenUnlocks) ? r.unseenUnlocks.filter((x) => typeof x === 'string') : [],
    account: r.account && typeof r.account === 'object' ? (r.account as LinkedAccount) : null,
    createdAt: num(r.createdAt, now), updatedAt: num(r.updatedAt, now),
  };
}
