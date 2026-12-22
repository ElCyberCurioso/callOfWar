import { ABILITIES } from './abilities';
import { ATTACHMENT_BY_ID, ATTACHMENTS } from './attachments';
import { CAMO_BY_ID, CAMOS, CARD_BY_ID, CARDS, EMBLEM_BY_ID, EMBLEMS, OPERATOR_BY_ID, OPERATORS } from './cosmetics';
import { EQUIPMENT } from './equipment';
import { PERKS } from './perks';
import { MEDALS } from './scoring';
import { STREAKS } from './streaks';
import type { LevelProgress, LevelReward, LevelRewardItem, UnlockContext, UnlockKind } from './types';
import { WEAPON_BY_ID, WEAPONS } from './weapons';
import { ABILITY_BY_ID } from './abilities';
import { EQUIPMENT_BY_ID } from './equipment';
import { PERK_BY_ID } from './perks';
import { STREAK_BY_ID } from './streaks';

export const MAX_LEVEL = 55;
export const MAX_PRESTIGE = 10;
export const WEAPON_MAX_LEVEL = 25;

/** XP necesaria para pasar del nivel `level` al siguiente. Lineal: 1500 + 63 por nivel. */
export function xpToAdvance(level: number): number {
  if (level < 1 || level >= MAX_LEVEL) return 0;
  return 1500 + 63 * (level - 1);
}

/**
 * XP total acumulada necesaria para ALCANZAR `level` (nivel 1 = 0 XP).
 * Nivel 55 = 171 153 XP: ~68 partidas de ~2500 XP.
 */
export function xpForLevel(level: number): number {
  const L = Math.min(MAX_LEVEL, Math.max(1, Math.floor(level)));
  const n = L - 1;
  return n * 1500 + (63 * n * (n - 1)) / 2;
}

export function levelFromXp(totalXp: number): LevelProgress {
  const xp = Number.isFinite(totalXp) ? Math.max(0, Math.floor(totalXp)) : 0;
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  if (level >= MAX_LEVEL) return { level: MAX_LEVEL, xpIntoLevel: 0, xpForNext: 0 };
  const base = xpForLevel(level);
  return { level, xpIntoLevel: xp - base, xpForNext: xpForLevel(level + 1) - xp };
}

/** XP de arma total necesaria para alcanzar `level` (nivel 1 = 0). Nivel 25 = 25 440 XP (~250 bajas). */
export function weaponXpForLevel(level: number): number {
  const L = Math.min(WEAPON_MAX_LEVEL, Math.max(1, Math.floor(level)));
  const n = L - 1;
  return n * 600 + (40 * n * (n - 1)) / 2;
}

export function weaponLevelFromXp(totalXp: number): LevelProgress {
  const xp = Number.isFinite(totalXp) ? Math.max(0, Math.floor(totalXp)) : 0;
  let level = 1;
  while (level < WEAPON_MAX_LEVEL && xp >= weaponXpForLevel(level + 1)) level++;
  if (level >= WEAPON_MAX_LEVEL) return { level: WEAPON_MAX_LEVEL, xpIntoLevel: 0, xpForNext: 0 };
  return { level, xpIntoLevel: xp - weaponXpForLevel(level), xpForNext: weaponXpForLevel(level + 1) - xp };
}

/** XP de jugador por acción (se suman a medallas y bonus de partida). */
export const XP_VALUES = {
  kill: 100,
  assist: 50,
  headshot: 25,
  longshot: 25,
  objective: 100,
  capture: 150,
  defend: 100,
  plant: 150,
  defuse: 150,
  tagConfirmed: 50,
  destroyEquipment: 25,
  streakUsed: 25,
  winBonus: 750,
  /** Por completar la partida (no abandonar). */
  matchCompletion: 500,
  /** Bonus por 100 puntos de puntuación adicionales (opcional). */
  scoreToXpRatio: 0,
  /** XP de arma por baja / por disparo a la cabeza. */
  weaponKill: 100,
  weaponHeadshot: 50,
  /** XP de medalla por id (derivada de MEDALS). */
  medals: Object.fromEntries(MEDALS.map((m) => [m.id, m.xp])) as Record<string, number>,
} as const;

// ---------------- Desbloqueos ----------------
function lvl(n: number): number {
  return Math.min(MAX_LEVEL, Math.max(1, n));
}

function collectPlayerLevelItems(): Array<{ level: number; item: LevelRewardItem }> {
  const out: Array<{ level: number; item: LevelRewardItem }> = [];
  for (const w of WEAPONS) out.push({ level: lvl(w.unlockLevel), item: { kind: 'weapon', id: w.id, name: w.name } });
  for (const p of PERKS) out.push({ level: lvl(p.unlockLevel), item: { kind: 'perk', id: p.id, name: p.name } });
  for (const a of ABILITIES) out.push({ level: lvl(a.unlockLevel), item: { kind: 'ability', id: a.id, name: a.name } });
  for (const s of STREAKS) out.push({ level: lvl(s.unlockLevel), item: { kind: 'streak', id: s.id, name: s.name } });
  for (const e of EQUIPMENT) out.push({ level: lvl(e.unlockLevel), item: { kind: 'equipment', id: e.id, name: e.name } });
  for (const o of OPERATORS) out.push({ level: lvl(o.unlockLevel), item: { kind: 'operator', id: o.id, name: o.name } });
  for (const e of EMBLEMS) out.push({ level: lvl(e.unlockLevel), item: { kind: 'emblem', id: e.id, name: e.name } });
  for (const c of CARDS) out.push({ level: lvl(c.unlockLevel), item: { kind: 'card', id: c.id, name: c.name } });
  return out;
}

/** Recompensas por nivel de jugador (1..MAX_LEVEL), derivadas de los `unlockLevel` de cada definición. */
export const LEVEL_REWARDS: LevelReward[] = (() => {
  const items = collectPlayerLevelItems();
  const result: LevelReward[] = [];
  for (let level = 1; level <= MAX_LEVEL; level++) {
    result.push({ level, rewards: items.filter((i) => i.level === level).map((i) => i.item) });
  }
  return result;
})();

/** Recompensas por nivel de arma (1..WEAPON_MAX_LEVEL): accesorios y camuflajes. */
export const WEAPON_LEVEL_REWARDS: LevelReward[] = (() => {
  const result: LevelReward[] = [];
  for (let level = 1; level <= WEAPON_MAX_LEVEL; level++) {
    const rewards: LevelRewardItem[] = [];
    for (const a of ATTACHMENTS) if (a.unlockWeaponLevel === level) rewards.push({ kind: 'attachment', id: a.id, name: a.name });
    for (const c of CAMOS) if (c.unlockWeaponLevel === level) rewards.push({ kind: 'camo', id: c.id, name: c.name });
    result.push({ level, rewards });
  }
  return result;
})();

function weaponLevelFor(ctx: UnlockContext): number {
  if (ctx.weaponId) return ctx.weaponLevels[ctx.weaponId] ?? 1;
  let best = 1;
  for (const v of Object.values(ctx.weaponLevels)) if (v > best) best = v;
  return best;
}

/** Nivel de jugador requerido (o de arma para accesorios/camuflajes); null si el id no existe. */
export function unlockRequirement(kind: UnlockKind, id: string): number | null {
  switch (kind) {
    case 'weapon': return WEAPON_BY_ID[id]?.unlockLevel ?? null;
    case 'perk': return PERK_BY_ID[id]?.unlockLevel ?? null;
    case 'ability': return (ABILITY_BY_ID as Record<string, { unlockLevel: number } | undefined>)[id]?.unlockLevel ?? null;
    case 'streak': return (STREAK_BY_ID as Record<string, { unlockLevel: number } | undefined>)[id]?.unlockLevel ?? null;
    case 'equipment': return (EQUIPMENT_BY_ID as Record<string, { unlockLevel: number } | undefined>)[id]?.unlockLevel ?? null;
    case 'operator': return OPERATOR_BY_ID[id]?.unlockLevel ?? null;
    case 'emblem': return EMBLEM_BY_ID[id]?.unlockLevel ?? null;
    case 'card': return CARD_BY_ID[id]?.unlockLevel ?? null;
    case 'attachment': return ATTACHMENT_BY_ID[id]?.unlockWeaponLevel ?? null;
    case 'camo': return CAMO_BY_ID[id]?.unlockWeaponLevel ?? null;
  }
}

/**
 * Comprueba si un elemento está desbloqueado. Devuelve false para ids inexistentes.
 * Accesorios/camuflajes usan el nivel de `ctx.weaponId` (o el mayor nivel de arma si falta).
 */
export function isUnlocked(kind: UnlockKind, id: string, ctx: UnlockContext): boolean {
  const req = unlockRequirement(kind, id);
  if (req === null) return false;
  if (ctx.unlockAll) return true;
  if (kind === 'attachment' || kind === 'camo') return weaponLevelFor(ctx) >= req;
  if (kind === 'emblem') {
    const prestigeReq = EMBLEM_BY_ID[id]?.unlockPrestige ?? 0;
    if (ctx.prestige < prestigeReq) return false;
  }
  return ctx.level >= req;
}
