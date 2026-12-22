import type { BotDifficulty, BotProfile } from '../types/content';
import type { BotDifficultyTable, BotProfileTable } from './types';

/**
 * Parámetros de dificultad. Incluso 'expert' mantiene reacción humana (>= 200 ms),
 * error de puntería residual y tiempo de asentamiento: nunca es perfecto.
 */
export const BOT_DIFFICULTY_PARAMS: BotDifficultyTable = {
  recruit: {
    reactionMs: 650, aimErrorDeg: 6.5, aimSettleMs: 750, turnSpeedDegPerSec: 120, burstControl: 0.15,
    accuracyFalloff: 1.2, visionRangeM: 45, fovDeg: 90, hearingRangeM: 15, strafeSkill: 0.1,
    grenadeChance: 0.03, useAbilityChance: 0.05,
  },
  normal: {
    reactionMs: 450, aimErrorDeg: 4, aimSettleMs: 500, turnSpeedDegPerSec: 190, burstControl: 0.4,
    accuracyFalloff: 0.8, visionRangeM: 65, fovDeg: 100, hearingRangeM: 22, strafeSkill: 0.35,
    grenadeChance: 0.08, useAbilityChance: 0.2,
  },
  veteran: {
    reactionMs: 320, aimErrorDeg: 2.4, aimSettleMs: 340, turnSpeedDegPerSec: 270, burstControl: 0.65,
    accuracyFalloff: 0.5, visionRangeM: 80, fovDeg: 110, hearingRangeM: 28, strafeSkill: 0.6,
    grenadeChance: 0.14, useAbilityChance: 0.4,
  },
  expert: {
    reactionMs: 230, aimErrorDeg: 1.3, aimSettleMs: 230, turnSpeedDegPerSec: 360, burstControl: 0.85,
    accuracyFalloff: 0.3, visionRangeM: 95, fovDeg: 120, hearingRangeM: 35, strafeSkill: 0.8,
    grenadeChance: 0.2, useAbilityChance: 0.6,
  },
};

export const BOT_DIFFICULTY_NAMES: Record<BotDifficulty, string> = {
  recruit: 'Recluta',
  normal: 'Soldado',
  veteran: 'Veterano',
  expert: 'Experto',
};

export const BOT_DIFFICULTIES: BotDifficulty[] = ['recruit', 'normal', 'veteran', 'expert'];

export const BOT_PROFILES: BotProfileTable = {
  aggressive: {
    aggression: 0.9, coverSeeking: 0.25, objectiveFocus: 0.4, preferredRange: 12, flankChance: 0.25,
    preferredClasses: ['smg', 'shotgun', 'ar'],
  },
  defensive: {
    aggression: 0.35, coverSeeking: 0.85, objectiveFocus: 0.7, preferredRange: 28, flankChance: 0.05,
    preferredClasses: ['ar', 'lmg', 'tactical'],
  },
  support: {
    aggression: 0.5, coverSeeking: 0.6, objectiveFocus: 0.85, preferredRange: 22, flankChance: 0.1,
    preferredClasses: ['lmg', 'ar', 'tactical'],
  },
  scout: {
    aggression: 0.65, coverSeeking: 0.4, objectiveFocus: 0.3, preferredRange: 18, flankChance: 0.55,
    preferredClasses: ['smg', 'ar', 'tactical'],
  },
  sniper: {
    aggression: 0.2, coverSeeking: 0.9, objectiveFocus: 0.2, preferredRange: 60, flankChance: 0.02,
    preferredClasses: ['sniper', 'tactical'],
  },
};

export const BOT_PROFILE_IDS: BotProfile[] = ['aggressive', 'defensive', 'support', 'scout', 'sniper'];

/** Indicativos originales para bots. */
export const BOT_NAMES: string[] = [
  'Ceniza', 'Relámpago', 'Orión', 'Vesper', 'Argos', 'Tundra', 'Halcón', 'Mistral', 'Brasa', 'Cobalto',
  'Zafiro', 'Nébula', 'Gárgola', 'Ónix', 'Tormenta', 'Sombra-7', 'Quimera', 'Lince', 'Bruma', 'Fénix-3',
  'Dardo', 'Eclipse', 'Gélido', 'Tritón', 'Saeta', 'Alba', 'Cuervo', 'Drift', 'Ámbar', 'Nómada',
  'Pivote', 'Vórtice', 'Cierzo', 'Lobo Gris', 'Kodiak', 'Magnetar', 'Zenit', 'Rastro', 'Umbral', 'Centella',
];
