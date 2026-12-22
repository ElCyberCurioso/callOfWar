/**
 * Utilidades de RoomCore dependientes del contenido: cosméticos, XP de fin de partida, equipos.
 */
import { SPECTATOR_TEAM, TEAM_A, TEAM_B } from '../constants/index';
import { DEFAULT_COSMETICS, GLOVE_BY_ID, OPERATOR_BY_ID } from '../content/cosmetics';
import { MAX_LEVEL, MAX_PRESTIGE, XP_VALUES, isUnlocked } from '../content/progression';
import type { XpAward } from '../protocol/messages';
import type { BotDifficulty, PlayerCosmetics } from '../types/content';
import type { MatchResult, PlayerMatchStats } from '../types/game';
import type { UnlockContext } from '../content/types';

// ------------------------------------------------------------------ cosméticos
/** Sustituye ids inexistentes o bloqueados por los valores por defecto. `grants` = ganados en eventos. */
export function sanitizeCosmetics(c: PlayerCosmetics, ctx: UnlockContext, grants: readonly string[] = []): PlayerCosmetics {
  const has = (kind: 'emblem' | 'card', id: string): boolean => isUnlocked(kind, id, ctx) || grants.includes(`${kind}:${id}`);
  const out: PlayerCosmetics = { ...DEFAULT_COSMETICS, ...pickColors(c) };
  out.operator = Object.hasOwn(OPERATOR_BY_ID, c.operator) && isUnlocked('operator', c.operator, ctx) ? c.operator : DEFAULT_COSMETICS.operator;
  out.emblem = has('emblem', c.emblem) ? c.emblem : DEFAULT_COSMETICS.emblem;
  out.card = has('card', c.card) ? c.card : DEFAULT_COSMETICS.card;
  const glove = Object.hasOwn(GLOVE_BY_ID, c.gloves) ? GLOVE_BY_ID[c.gloves] : undefined;
  out.gloves = glove && (ctx.unlockAll || ctx.level >= glove.unlockLevel) ? glove.id : DEFAULT_COSMETICS.gloves;
  out.helmet = c.helmet;
  out.mask = c.mask;
  return out;
}

function pickColors(c: PlayerCosmetics): Partial<PlayerCosmetics> {
  return { uniformColor: c.uniformColor, vestColor: c.vestColor, accentColor: c.accentColor };
}

export function clampLevel(level: number): number {
  return Math.min(MAX_LEVEL, Math.max(1, Math.floor(Number.isFinite(level) ? level : 1)));
}

export function clampPrestige(p: number): number {
  return Math.min(MAX_PRESTIGE, Math.max(0, Math.floor(Number.isFinite(p) ? p : 0)));
}

// ------------------------------------------------------------------ XP
/** Tope de XP por partida (defensa en profundidad frente a estadísticas anómalas). */
export const MAX_MATCH_XP = 25_000;
const cap = (n: unknown, max: number): number =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : 0;

/**
 * XP de un humano al terminar la partida. Calculada SOLO en el servidor a partir de las
 * estadísticas autoritativas de la simulación. 0 si la partida no es competitiva.
 */
export function computeXp(result: MatchResult, playerId: number, finished: boolean, bonusPct = 0): XpAward {
  const breakdown: Record<string, number> = {};
  if (!result.ranked) return { total: 0, breakdown };
  const s: PlayerMatchStats | undefined = result.stats[playerId];
  const row = result.rows.find((r) => r.id === playerId);
  if (!s) return { total: 0, breakdown };
  const add = (key: string, v: number) => {
    if (v > 0) breakdown[key] = (breakdown[key] ?? 0) + v;
  };
  const kills = cap(s.kills, 1000);
  const assists = cap(s.assists, 1000);
  const headshots = Math.min(cap(s.headshots, 1000), kills);
  const captures = cap(s.captures, 500);
  const defends = cap(s.defends, 500);
  const objectives = cap(s.objectives, 1000);
  add('kills', kills * XP_VALUES.kill);
  add('assists', assists * XP_VALUES.assist);
  add('headshots', headshots * XP_VALUES.headshot);
  add('captures', captures * XP_VALUES.capture);
  add('defends', defends * XP_VALUES.defend);
  add('objectives', Math.max(0, objectives - captures - defends) * XP_VALUES.objective);
  add('streaks', cap(s.streaksUsed, 100) * XP_VALUES.streakUsed);
  let medalXp = 0;
  for (const m of Array.isArray(s.medals) ? s.medals.slice(0, 300) : []) medalXp += XP_VALUES.medals[m] ?? 0;
  add('medals', medalXp);
  if (XP_VALUES.scoreToXpRatio > 0) add('score', Math.floor((cap(s.score, 1e6) / 100) * XP_VALUES.scoreToXpRatio));
  const won =
    result.winnerTeam !== null && row && row.team !== -1
      ? row.team === result.winnerTeam
      : result.winnerId !== null && result.winnerId === playerId;
  if (won) add('win', XP_VALUES.winBonus);
  if (finished) add('completion', XP_VALUES.matchCompletion);
  if (bonusPct > 0) add('event', Math.floor((Object.values(breakdown).reduce((a, b) => a + b, 0) * bonusPct) / 100));
  let total = 0;
  for (const v of Object.values(breakdown)) total += v;
  if (total > MAX_MATCH_XP) {
    const k = MAX_MATCH_XP / total;
    total = 0;
    for (const key of Object.keys(breakdown)) {
      breakdown[key] = Math.floor(breakdown[key]! * k);
      total += breakdown[key]!;
    }
  }
  return { total, breakdown };
}

// ------------------------------------------------------------------ equipos
export interface TeamMember {
  id: number;
  team: number;
  level: number;
  prestige: number;
  bot: boolean;
  botDifficulty?: BotDifficulty;
}

const BOT_SKILL: Record<BotDifficulty, number> = { recruit: 5, normal: 20, veteran: 35, expert: 50 };

/** Heurística de habilidad: nivel + prestigio (o dificultad para bots). */
export function skillOf(m: TeamMember): number {
  if (m.bot) return BOT_SKILL[m.botDifficulty ?? 'normal'];
  return m.level + m.prestige * MAX_LEVEL;
}

/**
 * Reparte jugadores (no espectadores) en dos equipos de tamaño ±1 equilibrando la habilidad
 * total (voraz: de mayor a menor habilidad, al equipo con menos jugadores / menos habilidad).
 */
export function balanceTeams(members: TeamMember[]): Map<number, number> {
  const active = members.filter((m) => m.team !== SPECTATOR_TEAM).sort((a, b) => skillOf(b) - skillOf(a) || a.id - b.id);
  const size = [0, 0];
  const skill = [0, 0];
  const out = new Map<number, number>();
  const half = Math.ceil(active.length / 2);
  for (const m of active) {
    let t: number;
    if (size[TEAM_A]! >= half) t = TEAM_B;
    else if (size[TEAM_B]! >= half) t = TEAM_A;
    else t = skill[TEAM_A]! <= skill[TEAM_B]! ? TEAM_A : TEAM_B;
    size[t]!++;
    skill[t]! += skillOf(m);
    out.set(m.id, t);
  }
  return out;
}
