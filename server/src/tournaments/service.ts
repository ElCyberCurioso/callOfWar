/**
 * Torneos en el servidor: leer, modificar y guardar el documento con concurrencia optimista (dos salas
 * pueden acabar a la vez), y aplicar los resultados que llegan de las salas. Las reglas del cuadro están
 * en shared/src/room/tournament.ts.
 */
import { DEFAULT_MAP_CATALOG } from '@zf/shared/room/catalog';
import { mapSupportsMode } from '@zf/shared/room/rules';
import { MODE_BY_ID } from '@zf/shared/content/modes';
import * as bracket from '@zf/shared/room/tournament';
import type { Tournament, TournamentError, TournamentRoomRef } from '@zf/shared/room/tournament';
import type { TournamentOutcome } from '@zf/shared/room/types';
import type { ModeId } from '@zf/shared/types/content';
import type { Persistence } from '../persistence/Persistence';

const MAX_ATTEMPTS = 8;

export type MutateResult = { ok: true; t: Tournament } | { ok: false; error: TournamentError | 'not_found' | 'conflict' };

export async function loadTournament(p: Persistence, code: string): Promise<{ t: Tournament; version: number } | null> {
  const doc = await p.getTournament(code);
  return doc ? { t: JSON.parse(doc.data) as Tournament, version: doc.version } : null;
}

/** `fn` cambia el documento o devuelve un error; si otro escribió entretanto, se repite sobre lo nuevo. */
export async function mutateTournament(
  p: Persistence,
  code: string,
  now: number,
  fn: (t: Tournament) => { ok: true } | { ok: false; error: TournamentError },
): Promise<MutateResult> {
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const cur = await loadTournament(p, code);
    if (!cur) return { ok: false, error: 'not_found' };
    const r = fn(cur.t);
    if (!r.ok) return r;
    if (await p.saveTournament(code, JSON.stringify(cur.t), cur.version, now)) return { ok: true, t: cur.t };
  }
  return { ok: false, error: 'conflict' };
}

export function tournamentMaps(modeId: ModeId): string[] {
  return DEFAULT_MAP_CATALOG.filter((m) => mapSupportsMode(m, MODE_BY_ID[modeId])).map((m) => m.id);
}

/** Entero uniforme en [0, n) con los bytes del host. */
export function randomInt(randomBytes: (n: number) => Uint8Array): (n: number) => number {
  return (n) => {
    const b = randomBytes(4);
    return (((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0) % n;
  };
}

/** Llamado por la sala (nunca por HTTP) al acabar una partida de torneo. */
export async function applyRoomResult(
  p: Persistence,
  ref: TournamentRoomRef,
  outcome: TournamentOutcome,
  roomCode: string,
  now: number,
): Promise<MutateResult> {
  return mutateTournament(p, ref.code, now, (t) =>
    bracket.reportResult(t, ref.matchId, roomCode, { winnerId: outcome.winnerProfileId, scores: outcome.scores, reason: outcome.reason }, now),
  );
}
