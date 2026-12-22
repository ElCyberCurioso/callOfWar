/**
 * Tipos adicionales de la capa de contenido (progresión, medallas, desafíos,
 * emblemas, tarjetas, bots, etc.). Los tipos "contrato" viven en ../types/content.
 */
import type { BotDifficulty, BotProfile, RulesConfig, WeaponClass } from '../types/content';

// ---- Progresión ----
export type UnlockKind =
  | 'weapon'
  | 'attachment'
  | 'camo'
  | 'perk'
  | 'ability'
  | 'streak'
  | 'equipment'
  | 'operator'
  | 'emblem'
  | 'card';

export interface UnlockContext {
  level: number;
  prestige: number;
  /** weaponId -> nivel de arma (1 si falta). */
  weaponLevels: Record<string, number>;
  /** Todo desbloqueado (sala privada libre). */
  unlockAll: boolean;
  /**
   * Para 'attachment' y 'camo': arma sobre la que se comprueba el nivel de arma.
   * Si falta se usa el mayor nivel de arma del jugador.
   */
  weaponId?: string;
}

export interface LevelProgress {
  level: number;
  xpIntoLevel: number;
  /** XP que falta dentro del nivel actual para el siguiente (0 en nivel máximo). */
  xpForNext: number;
}

export interface LevelRewardItem {
  kind: UnlockKind;
  id: string;
  name: string;
}

export interface LevelReward {
  level: number;
  rewards: LevelRewardItem[];
}

export interface ValidateContext extends UnlockContext {
  rules?: RulesConfig;
}

export interface LoadoutValidation {
  ok: boolean;
  errors: string[];
  cost: number;
}

// ---- Puntuación y medallas ----
export interface MedalDef {
  id: string;
  name: string;
  description: string;
  xp: number;
}

// ---- Desafíos ----
export type ChallengeScope = 'permanent' | 'daily' | 'weekly';

export interface ChallengeDef {
  id: string;
  name: string;
  description: string;
  /** Ver CHALLENGE_METRICS en challenges.ts. */
  metric: string;
  target: number;
  scope: ChallengeScope;
  weaponId?: string;
  rewardXp: number;
}

// ---- Cosméticos ----
export type EmblemShape = 'circle' | 'shield' | 'diamond' | 'hexagon' | 'star' | 'triangle' | 'square' | 'chevron';

export interface EmblemDef {
  id: string;
  name: string;
  shape: EmblemShape;
  /** [fondo, borde, glifo] (hex). */
  colors: [string, string, string];
  glyph: string;
  unlockLevel: number;
  /** Prestigio mínimo (opcional). */
  unlockPrestige?: number;
}

export interface CardDef {
  id: string;
  name: string;
  /** Texto del título impreso en la tarjeta. */
  title: string;
  gradient: [string, string];
  /** Ángulo del degradado en grados. */
  angle: number;
  pattern: 'none' | 'stripes' | 'grid' | 'dots' | 'chevrons' | 'hex' | 'noise';
  patternColor: string;
  unlockLevel: number;
}

export interface GloveDef {
  id: string;
  name: string;
  color: string;
  unlockLevel: number;
}

// ---- Bots ----
export interface BotDifficultyParams {
  /** Tiempo desde ver un enemigo hasta reaccionar. */
  reactionMs: number;
  /** Error de puntería base (grados, semiángulo). */
  aimErrorDeg: number;
  /** Tiempo en asentar la mira sobre el objetivo. */
  aimSettleMs: number;
  turnSpeedDegPerSec: number;
  /** 0..1: disciplina de ráfagas cortas. */
  burstControl: number;
  /** Grados extra de error por cada 10 m de distancia. */
  accuracyFalloff: number;
  visionRangeM: number;
  fovDeg: number;
  hearingRangeM: number;
  /** 0..1 */
  strafeSkill: number;
  /** Probabilidad (0..1) por oportunidad. */
  grenadeChance: number;
  useAbilityChance: number;
}

export interface BotProfileParams {
  /** 0..1 pesos de comportamiento. */
  aggression: number;
  coverSeeking: number;
  objectiveFocus: number;
  /** Distancia preferida de combate (m). */
  preferredRange: number;
  flankChance: number;
  preferredClasses: WeaponClass[];
}

export type BotDifficultyTable = Record<BotDifficulty, BotDifficultyParams>;
export type BotProfileTable = Record<BotProfile, BotProfileParams>;

// ---- Social ----
export interface QuickMessage {
  id: string;
  es: string;
  en: string;
}
