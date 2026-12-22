/**
 * Sistema de eventos. Todo se calcula a partir de la fecha UTC (misma semana y mismo día para todos,
 * sin base de datos ni red), así que el servidor y el cliente obtienen el mismo evento.
 *
 * - Semana: un evento con modo destacado (bonificación de XP en partidas competitivas de ese modo), un
 *   desafío temporal y una recompensa cosmética que se entrega antes de su nivel normal.
 * - Día: una lista especial (modo + mutadores + mapa). Lleva mutadores, así que no es competitiva.
 *
 * La bonificación y el progreso que cuentan para un perfil registrado los calcula el servidor con el
 * resultado autoritativo de la partida (RoomCore y persistencia); nunca llegan del cliente.
 */
import type { ModeId } from '../types/content';
import type { MatchResult } from '../types/game';

export type EventMetric = 'kills' | 'headshots' | 'wins' | 'matches' | 'captures' | 'assists';

export interface EventReward {
  kind: 'emblem' | 'card';
  id: string;
}

export interface GameEventDef {
  id: string;
  name: { es: string; en: string };
  description: { es: string; en: string };
  /** Modo con bonificación de XP durante la semana. */
  featuredMode: ModeId;
  challenge: { metric: EventMetric; target: number; rewardXp: number };
  reward: EventReward;
}

export interface SpecialPlaylist {
  modeId: ModeId;
  mutators: string[];
}

export interface ActiveEvent {
  /** Identificador único de la edición (evento + semana): clave del progreso. */
  key: string;
  def: GameEventDef;
  startsAt: number;
  endsAt: number;
}

/** Bonificación por defecto (%). Se cambia en el servidor con EVENT_XP_BONUS. */
export const DEFAULT_EVENT_XP_PCT = 25;
export const MAX_EVENT_XP_PCT = 100;

export const GAME_EVENTS: readonly GameEventDef[] = [
  {
    id: 'frontline', featuredMode: 'dom',
    name: { es: 'Línea del frente', en: 'Frontline' },
    description: { es: 'Semana de Dominio: las zonas mandan.', en: 'Domination week: zones rule.' },
    challenge: { metric: 'captures', target: 10, rewardXp: 1500 },
    reward: { kind: 'emblem', id: 'emblem_circle_wing' },
  },
  {
    id: 'marksman', featuredMode: 'snipers',
    name: { es: 'Pulso firme', en: 'Steady hands' },
    description: { es: 'Semana de Francotiradores.', en: 'Snipers week.' },
    challenge: { metric: 'headshots', target: 20, rewardXp: 1500 },
    reward: { kind: 'emblem', id: 'emblem_star_target' },
  },
  {
    id: 'manhunt', featuredMode: 'kc',
    name: { es: 'Caza de chapas', en: 'Tag hunt' },
    description: { es: 'Semana de Baja confirmada.', en: 'Kill Confirmed week.' },
    challenge: { metric: 'kills', target: 75, rewardXp: 1500 },
    reward: { kind: 'card', id: 'card_crimson_hex' },
  },
  {
    id: 'duelists', featuredMode: 'duel',
    name: { es: 'Cara a cara', en: 'Face to face' },
    description: { es: 'Semana de duelos 1v1.', en: '1v1 duels week.' },
    challenge: { metric: 'wins', target: 5, rewardXp: 1500 },
    reward: { kind: 'emblem', id: 'emblem_diamond_eye' },
  },
  {
    id: 'squad', featuredMode: 'tdm',
    name: { es: 'Unidad', en: 'Squad' },
    description: { es: 'Semana de Duelo por equipos.', en: 'Team Deathmatch week.' },
    challenge: { metric: 'assists', target: 25, rewardXp: 1500 },
    reward: { kind: 'card', id: 'card_night_chevrons' },
  },
  {
    id: 'hotzone', featuredMode: 'hardpoint',
    name: { es: 'Zona caliente', en: 'Hot zone' },
    description: { es: 'Semana de Punto móvil.', en: 'Hardpoint week.' },
    challenge: { metric: 'matches', target: 8, rewardXp: 1500 },
    reward: { kind: 'card', id: 'card_steel_grid' },
  },
];

/** Una por día; el mapa rota aparte. */
export const SPECIAL_PLAYLISTS: readonly SpecialPlaylist[] = [
  { modeId: 'ffa', mutators: ['low_gravity', 'infinite_ammo'] },
  { modeId: 'tdm', mutators: ['pistols_only', 'speed_boost'] },
  { modeId: 'tdm', mutators: ['one_shot', 'no_radar'] },
  { modeId: 'dom', mutators: ['speed_boost', 'no_abilities'] },
  { modeId: 'ffa', mutators: ['snipers_only', 'low_gravity'] },
  { modeId: 'kc', mutators: ['reduced_health', 'no_streaks'] },
  { modeId: 'gun', mutators: ['speed_boost', 'no_radar'] },
];

const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** El día 0 de la época fue jueves: con +3 días las semanas empiezan en lunes UTC. */
const WEEK_OFFSET = 3 * DAY;

export function eventWeek(now: number): number {
  return Math.floor((now + WEEK_OFFSET) / WEEK);
}

export function currentEvent(now: number): ActiveEvent {
  const week = eventWeek(now);
  const def = GAME_EVENTS[((week % GAME_EVENTS.length) + GAME_EVENTS.length) % GAME_EVENTS.length]!;
  const startsAt = week * WEEK - WEEK_OFFSET;
  return { key: `${def.id}@${week}`, def, startsAt, endsAt: startsAt + WEEK };
}

/** Lista especial del día. `maps` = mapas que admiten cada modo (el llamante los filtra). */
export function specialOfDay(now: number, mapsFor: (modeId: ModeId) => string[]): SpecialPlaylist & { mapId: string | null; endsAt: number } {
  const day = Math.floor(now / DAY);
  const n = SPECIAL_PLAYLISTS.length;
  const pl = SPECIAL_PLAYLISTS[((day % n) + n) % n]!;
  const maps = mapsFor(pl.modeId);
  return { modeId: pl.modeId, mutators: [...pl.mutators], mapId: maps.length ? maps[day % maps.length]! : null, endsAt: (day + 1) * DAY };
}

export function clampEventPct(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(MAX_EVENT_XP_PCT, Math.max(0, Math.round(n))) : DEFAULT_EVENT_XP_PCT;
}

/** % de XP extra para una partida: solo competitiva y en el modo destacado de la semana. */
export function eventXpPct(result: Pick<MatchResult, 'modeId' | 'ranked'>, now: number, pct: number): number {
  return result.ranked && currentEvent(now).def.featuredMode === result.modeId ? clampEventPct(pct) : 0;
}

/** Avance del desafío de la semana que aporta una partida (0 si no es competitiva). */
export function eventProgressFrom(result: MatchResult, playerId: number, won: boolean, now: number): number {
  if (!result.ranked) return 0;
  const s = result.stats[playerId];
  if (!s) return 0;
  const metric = currentEvent(now).def.challenge.metric;
  const v = metric === 'wins' ? (won ? 1 : 0) : metric === 'matches' ? 1 : s[metric];
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

export const rewardKey = (r: EventReward): string => `${r.kind}:${r.id}`;
