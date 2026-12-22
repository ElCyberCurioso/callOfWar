/**
 * Torneos privados: eliminación directa 1 contra 1 entre perfiles registrados. Lógica pura (sin red ni
 * reloj propios); el servidor guarda el documento, crea las salas y aplica aquí los resultados.
 *
 * Quién gana un enfrentamiento solo puede salir de tres sitios:
 *  - el resultado autoritativo de la sala del enfrentamiento (`reportResult`),
 *  - que un jugador abandone el torneo (`leave`),
 *  - que el organizador dé la victoria por incomparecencia, pasado un plazo (`walkover`).
 * Ningún cliente envía marcadores.
 */
import type { ModeId } from '../types/content';

export const TOURNAMENT_MIN_PLAYERS = 2;
export const TOURNAMENT_MAX_PLAYERS = 16;
/** Plazo desde que el enfrentamiento está listo hasta que se puede dar por perdido a quien no aparece. */
export const NO_SHOW_MS = 5 * 60_000;
export const TOURNAMENT_TTL_MS = 30 * 86_400_000;
/** Modos que tienen sentido uno contra uno. */
export const TOURNAMENT_MODES: readonly ModeId[] = ['duel', 'ffa', 'gun', 'tdm', 'snipers', 'kc'];

export interface TournamentPlayer {
  id: string;
  name: string;
  /** Abandonó: pierde lo que le quede por jugar. */
  out: boolean;
}

/** Hueco de un enfrentamiento: pendiente de otro resultado, vacío (nadie llega) o con jugador. */
export type TournamentSlot = { state: 'pending' } | { state: 'empty' } | { state: 'player'; id: string };

export type TournamentWinReason = 'played' | 'forfeit' | 'walkover' | 'bye' | 'void';

export interface TournamentMatch {
  id: string;
  round: number;
  index: number;
  slots: [TournamentSlot, TournamentSlot];
  status: 'waiting' | 'ready' | 'done';
  mapId: string;
  /** Sala en la que se juega (la crea el servidor cuando entra el primero). */
  roomCode: string | null;
  winnerId: string | null;
  reason: TournamentWinReason | null;
  /** Marcador de la partida jugada, en el orden de `slots`. */
  scores: [number, number] | null;
  /** Empates ya jugados (se repite la partida en la misma sala). */
  draws: number;
  readyAt: number | null;
}

export type TournamentStatus = 'open' | 'running' | 'finished' | 'cancelled';

export interface Tournament {
  v: 1;
  code: string;
  name: string;
  modeId: ModeId;
  ownerId: string;
  ownerName: string;
  maxPlayers: number;
  status: TournamentStatus;
  players: TournamentPlayer[];
  rounds: number;
  matches: TournamentMatch[];
  championId: string | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

/** Referencia que lleva la sala de un enfrentamiento. */
export interface TournamentRoomRef {
  code: string;
  matchId: string;
  name: string;
  players: [{ profileId: string; name: string }, { profileId: string; name: string }];
}

export type TournamentError =
  | 'not_open' | 'full' | 'already_in' | 'not_in' | 'not_owner' | 'not_enough' | 'not_running' | 'no_match'
  | 'not_ready' | 'too_early' | 'wrong_room' | 'not_participant';

type Result = { ok: true } | { ok: false; error: TournamentError };
const OK: Result = { ok: true };
const no = (error: TournamentError): Result => ({ ok: false, error });

export function createTournament(o: {
  code: string; name: string; modeId: ModeId; maxPlayers: number; owner: { id: string; name: string }; play: boolean; now: number;
}): Tournament {
  return {
    v: 1, code: o.code, name: o.name, modeId: o.modeId, ownerId: o.owner.id, ownerName: o.owner.name,
    maxPlayers: Math.min(TOURNAMENT_MAX_PLAYERS, Math.max(TOURNAMENT_MIN_PLAYERS, Math.round(o.maxPlayers))),
    status: 'open', players: o.play ? [{ id: o.owner.id, name: o.owner.name, out: false }] : [],
    rounds: 0, matches: [], championId: null, createdAt: o.now, startedAt: null, finishedAt: null,
  };
}

export function join(t: Tournament, p: { id: string; name: string }): Result {
  if (t.status !== 'open') return no('not_open');
  if (t.players.some((x) => x.id === p.id)) return no('already_in');
  if (t.players.length >= t.maxPlayers) return no('full');
  t.players.push({ id: p.id, name: p.name, out: false });
  return OK;
}

/** Antes de empezar libera la plaza; con el torneo en marcha da por perdido lo que le quede. */
export function leave(t: Tournament, playerId: string, now: number): Result {
  const p = t.players.find((x) => x.id === playerId);
  if (!p || p.out) return no('not_in');
  if (t.status === 'open') {
    t.players = t.players.filter((x) => x !== p);
    return OK;
  }
  if (t.status !== 'running') return no('not_running');
  p.out = true;
  const m = t.matches.find((x) => x.status === 'ready' && slotOf(x, playerId) >= 0);
  if (m) settle(t, m, now);
  return OK;
}

export function start(t: Tournament, byId: string, maps: readonly string[], rnd: (n: number) => number, now: number): Result {
  if (byId !== t.ownerId) return no('not_owner');
  if (t.status !== 'open') return no('not_open');
  if (t.players.length < TOURNAMENT_MIN_PLAYERS || maps.length === 0) return no('not_enough');
  const order = shuffled(t.players, rnd);
  let size = 2;
  while (size < order.length) size *= 2;
  t.rounds = Math.round(Math.log2(size));
  t.players = order;
  t.status = 'running';
  t.startedAt = now;
  t.matches = [];
  // Mapas al azar sin repetir hasta agotar la lista.
  let bag: string[] = [];
  const nextMap = (): string => {
    if (!bag.length) bag = shuffled(maps, rnd);
    return bag.pop()!;
  };
  for (let round = 0; round < t.rounds; round++) {
    for (let index = 0; index < size >> (round + 1); index++) {
      t.matches.push({
        id: `r${round + 1}m${index + 1}`, round, index, slots: [{ state: 'pending' }, { state: 'pending' }], status: 'waiting',
        mapId: nextMap(), roomCode: null, winnerId: null, reason: null, scores: null, draws: 0, readyAt: null,
      });
    }
  }
  // Primera ronda: los huecos libres quedan repartidos (nunca dos en el mismo enfrentamiento).
  const first = t.matches.filter((m) => m.round === 0);
  first.forEach((m, i) => {
    const a = order[i];
    const b = order[size - 1 - i];
    m.slots = [a ? { state: 'player', id: a.id } : { state: 'empty' }, b ? { state: 'player', id: b.id } : { state: 'empty' }];
  });
  for (const m of first) settle(t, m, now);
  return OK;
}

/** Resultado de una partida jugada en la sala del enfrentamiento. `winnerId` null = empate: se repite. */
export function reportResult(
  t: Tournament, matchId: string, roomCode: string,
  r: { winnerId: string | null; scores: [number, number]; reason: 'played' | 'forfeit' }, now: number,
): Result {
  const m = t.matches.find((x) => x.id === matchId);
  if (t.status !== 'running') return no('not_running');
  if (!m) return no('no_match');
  if (m.status !== 'ready') return no('not_ready');
  if (m.roomCode !== roomCode) return no('wrong_room');
  if (r.winnerId === null) {
    m.draws++;
    m.scores = r.scores;
    return OK;
  }
  if (slotOf(m, r.winnerId) < 0) return no('not_participant');
  m.scores = r.scores;
  finish(t, m, r.winnerId, r.reason, now);
  return OK;
}

/** Victoria por incomparecencia: solo el organizador, y solo pasado el plazo. */
export function walkover(t: Tournament, byId: string, matchId: string, winnerId: string, now: number): Result {
  if (byId !== t.ownerId) return no('not_owner');
  if (t.status !== 'running') return no('not_running');
  const m = t.matches.find((x) => x.id === matchId);
  if (!m) return no('no_match');
  if (m.status !== 'ready' || m.readyAt === null) return no('not_ready');
  if (now - m.readyAt < NO_SHOW_MS) return no('too_early');
  if (slotOf(m, winnerId) < 0) return no('not_participant');
  finish(t, m, winnerId, 'walkover', now);
  return OK;
}

export function cancel(t: Tournament, byId: string, now: number): Result {
  if (byId !== t.ownerId) return no('not_owner');
  if (t.status !== 'open' && t.status !== 'running') return no('not_running');
  t.status = 'cancelled';
  t.finishedAt = now;
  return OK;
}

/** Datos de la sala del enfrentamiento, o por qué no se puede jugar ahora. */
export function roomRef(t: Tournament, matchId: string): { ok: true; match: TournamentMatch; ref: TournamentRoomRef } | { ok: false; error: TournamentError } {
  if (t.status !== 'running') return { ok: false, error: 'not_running' };
  const m = t.matches.find((x) => x.id === matchId);
  if (!m) return { ok: false, error: 'no_match' };
  const [a, b] = m.slots;
  if (m.status !== 'ready' || a.state !== 'player' || b.state !== 'player') return { ok: false, error: 'not_ready' };
  const nameOf = (id: string): string => t.players.find((p) => p.id === id)?.name ?? '?';
  return {
    ok: true, match: m,
    ref: { code: t.code, matchId: m.id, name: t.name, players: [{ profileId: a.id, name: nameOf(a.id) }, { profileId: b.id, name: nameOf(b.id) }] },
  };
}

// ------------------------------------------------------------------ internos
const slotOf = (m: TournamentMatch, id: string): number => m.slots.findIndex((s) => s.state === 'player' && s.id === id);

/** Decide lo que ya se sabe de un enfrentamiento con sus dos huecos resueltos (bye, bajas) o lo deja listo. */
function settle(t: Tournament, m: TournamentMatch, now: number): void {
  if (m.status === 'done') return;
  const [a, b] = m.slots;
  if (a.state === 'pending' || b.state === 'pending') return;
  const present = [a, b].filter((s): s is { state: 'player'; id: string } => s.state === 'player');
  const active = present.filter((s) => !t.players.find((p) => p.id === s.id)?.out);
  if (active.length === 2) {
    m.status = 'ready';
    m.readyAt = now;
  } else if (active.length === 1) finish(t, m, active[0]!.id, present.length === 2 ? 'forfeit' : 'bye', now);
  else finish(t, m, null, 'void', now);
}

function finish(t: Tournament, m: TournamentMatch, winnerId: string | null, reason: TournamentWinReason, now: number): void {
  m.status = 'done';
  m.winnerId = winnerId;
  m.reason = reason;
  const next = t.matches.find((x) => x.round === m.round + 1 && x.index === m.index >> 1);
  if (!next) {
    t.status = 'finished';
    t.championId = winnerId;
    t.finishedAt = now;
    return;
  }
  next.slots[(m.index & 1) as 0 | 1] = winnerId ? { state: 'player', id: winnerId } : { state: 'empty' };
  settle(t, next, now);
}

/** Fisher-Yates; `rnd(n)` devuelve un entero en [0, n). */
function shuffled<T>(list: readonly T[], rnd: (n: number) => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
