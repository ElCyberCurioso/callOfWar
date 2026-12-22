/** Récords de las pruebas de habilidad (puro: fusión y saneado; el guardado lo hace `core/state`). */
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';

export const SKILL_TEST_IDS = ['precision', 'reaction', 'tracking', 'handling', 'recoil'] as const;
export type SkillTestId = (typeof SKILL_TEST_IDS)[number];

export interface SkillTestResult {
  testId: SkillTestId;
  weaponId: string;
  score: number;
  /** Duración de la prueba (ms, sin la cuenta atrás). */
  timeMs: number;
  shots: number;
  hits: number;
  headshots: number;
  /** 0..1 */
  accuracy: number;
  /** Medida propia de la prueba: reacción media (ms), fracción de tiempo sobre la diana (0..1) o desviación media (grados); 0 si no aplica. */
  metric: number;
  /** false si se acabó el tiempo antes de completarla. */
  completed: boolean;
}

export interface RangeTestRecord {
  testId: SkillTestId;
  bestScore: number;
  weaponId: string;
  timeMs: number;
  accuracy: number;
  metric: number;
  runs: number;
  at: number;
}

export type RangeTestBook = Partial<Record<SkillTestId, RangeTestRecord>>;

/** Fusiona un resultado con el récord previo. Un empate conserva el anterior; las repeticiones siempre cuentan. */
export function mergeTestRecord(prev: RangeTestRecord | undefined, r: SkillTestResult, at: number): { record: RangeTestRecord; best: boolean } {
  const runs = (prev?.runs ?? 0) + 1;
  if (prev && r.score <= prev.bestScore) return { record: { ...prev, runs }, best: false };
  return {
    record: { testId: r.testId, bestScore: r.score, weaponId: r.weaponId, timeMs: r.timeMs, accuracy: r.accuracy, metric: r.metric, runs, at },
    best: r.score > 0,
  };
}

const num = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

/** Sanea lo leído del almacén: nunca lanza y descarta entradas irreconocibles. */
export function sanitizeTestBook(raw: unknown): RangeTestBook {
  const out: RangeTestBook = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const id of SKILL_TEST_IDS) {
    const r = (raw as Record<string, unknown>)[id];
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (typeof o.weaponId !== 'string' || !WEAPON_BY_ID[o.weaponId]) continue;
    out[id] = {
      testId: id, weaponId: o.weaponId, bestScore: Math.round(num(o.bestScore, 0, 1e6)), timeMs: num(o.timeMs, 0, 1e7),
      accuracy: num(o.accuracy, 0, 1), metric: num(o.metric, 0, 1e6), runs: Math.round(num(o.runs, 1, 1e6)), at: num(o.at, 0, Number.MAX_SAFE_INTEGER),
    };
  }
  return out;
}
