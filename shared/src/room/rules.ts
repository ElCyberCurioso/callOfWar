/**
 * Saneado de reglas y ajustes de sala (rangos, coherencia modo↔mapa, competitividad).
 */
import { MAX_PLAYERS_PER_ROOM } from '../constants/index';
import { DEFAULT_RULES, MODE_BY_ID, MUTATOR_BY_ID, resolveRules } from '../content/modes';
import { WEAPON_BY_ID } from '../content/weapons';
import type { ModeDef, ModeId, RulesConfig } from '../types/content';

type NumKey = { [K in keyof RulesConfig]: RulesConfig[K] extends number ? K : never }[keyof RulesConfig];

/** Rangos [min, max] y si es entero, de cada regla numérica. */
export const RULE_LIMITS: Record<NumKey, [number, number, boolean]> = {
  timeLimitSec: [0, 3600, true],
  scoreLimit: [1, 10_000, true],
  maxHealth: [1, 1000, true],
  regenDelayMs: [0, 60_000, true],
  regenPerSec: [0, 1000, false],
  respawnDelayMs: [0, 30_000, true],
  spawnProtectionMs: [0, 15_000, true],
  roundsToWin: [0, 30, true],
  roundTimeSec: [0, 1800, true],
  botCount: [0, MAX_PLAYERS_PER_ROOM - 1, true],
  gravityMult: [0.1, 3, false],
  speedMult: [0.5, 2, false],
};

/** Reglas que NO convierten una partida en "modificada" (no afectan a la competitividad). */
export const NON_COMPETITIVE_KEYS: ReadonlySet<keyof RulesConfig> = new Set<keyof RulesConfig>([
  'botCount',
  'botDifficulty',
  'allowJoinInProgress',
  'killcam',
]);

export function clampRule(key: NumKey, v: number): number {
  const [min, max, int] = RULE_LIMITS[key];
  const n = Number.isFinite(v) ? v : (DEFAULT_RULES[key] as number);
  const c = Math.min(max, Math.max(min, n));
  return int ? Math.round(c) : Math.round(c * 1000) / 1000;
}

/** Devuelve una copia saneada (rangos, listas válidas) de unas reglas completas. */
export function sanitizeRules(r: RulesConfig): RulesConfig {
  const out: RulesConfig = { ...r };
  for (const key of Object.keys(RULE_LIMITS) as NumKey[]) out[key] = clampRule(key, out[key]);
  if (out.allowedWeapons) {
    const ids = out.allowedWeapons.filter((id) => Object.hasOwn(WEAPON_BY_ID, id));
    out.allowedWeapons = ids.length ? [...new Set(ids)] : null;
  }
  if (out.allowedWeaponClasses) out.allowedWeaponClasses = [...new Set(out.allowedWeaponClasses)];
  return out;
}

export function sanitizeMutators(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id) => Object.hasOwn(MUTATOR_BY_ID, id)))].slice(0, 8);
}

/** Reglas finales = modo → mutadores → overrides explícitos, saneadas. */
export function buildRules(modeId: ModeId, overrides: Partial<RulesConfig>, mutators: readonly string[]): RulesConfig {
  return sanitizeRules(resolveRules(modeId, overrides, [...mutators]));
}

/** ¿Difieren las reglas de las del modo en algo que afecte a la competitividad? */
export function rulesModified(modeId: ModeId, rules: RulesConfig): boolean {
  const base = resolveRules(modeId);
  for (const key of Object.keys(base) as Array<keyof RulesConfig>) {
    if (NON_COMPETITIVE_KEYS.has(key)) continue;
    if (JSON.stringify(base[key]) !== JSON.stringify(rules[key])) return true;
  }
  return false;
}

/** Partida competitiva: el modo lo es, no hay "todo desbloqueado", ni mutadores ni reglas modificadas. */
export function isRanked(modeId: ModeId, rules: RulesConfig, mutators: readonly string[]): boolean {
  const mode = MODE_BY_ID[modeId];
  return !!mode && mode.ranked && !rules.unlockAll && mutators.length === 0 && !rulesModified(modeId, rules);
}

/** Información mínima de un mapa que necesita la sala. */
export interface RoomMapInfo {
  id: string;
  name: string;
  objectives: { domination: boolean; hardpoints: boolean; bombSites: boolean };
}

export function mapSupportsMode(map: RoomMapInfo, mode: ModeDef): boolean {
  return mode.requires.every((req) => map.objectives[req]);
}
