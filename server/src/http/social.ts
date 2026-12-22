/** Rutas HTTP de amigos, bloqueos y torneos (Worker y Node). Todas exigen perfil salvo leer un torneo. */
import { sanitizeName, sanitizeRoomName, normalizeRoomCode } from '@zf/shared/protocol/sanitize';
import type { FriendView, FriendsResponse, TournamentResponse, TournamentRoomResponse } from '@zf/shared/protocol/social';
import { generateRoomCode } from '@zf/shared/room/codes';
import * as bracket from '@zf/shared/room/tournament';
import type { Tournament } from '@zf/shared/room/tournament';
import type { ModeId } from '@zf/shared/types/content';
import type { RoomPresence } from '../registry/RegistryCore';
import { loadTournament, mutateTournament, randomInt, tournamentMaps } from '../tournaments/service';
import type { MutateResult } from '../tournaments/service';
import type { ApiDeps } from './api';
import { HttpError, errorResponse, json, readJson, sha256Hex } from './util';

export const FRIEND_REQUESTS_PER_HOUR = 30;
export const TOURNAMENTS_PER_HOUR = 10;
/** Escrituras de torneo por perfil y minuto. */
export const TOURNAMENT_WRITES_PER_MIN = 30;
/** Códigos de torneo inexistentes por IP cada 10 min (anti-enumeración). */
export const TOURNAMENT_MISS_PER_WINDOW = 20;

export const PROFILE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

interface Auth {
  id: string;
}
type AuthFn = () => Promise<Auth>;

async function targetIdFrom(req: Request): Promise<string> {
  const body = (await readJson(req, 1024)) as { targetId?: unknown } | null;
  const id = body && typeof body === 'object' ? body.targetId : undefined;
  if (typeof id !== 'string' || !PROFILE_ID_RE.test(id)) throw new HttpError(400, 'bad_request', 'targetId required');
  return id;
}

export async function friendsRoute(req: Request, deps: ApiDeps, auth: Auth, target: string | undefined): Promise<Response> {
  const m = req.method;
  const db = deps.persistence;
  if (!target && m === 'GET') {
    const [friends, blocked] = await Promise.all([db.listFriends(auth.id), db.listBlocks(auth.id)]);
    // Solo se pregunta por la presencia de amistades aceptadas por los dos.
    const mutual = friends.filter((f) => f.status === 'friend').map((f) => f.id);
    const where: Record<string, RoomPresence> = mutual.length ? await deps.registry.presence(mutual) : {};
    const out: FriendsResponse = {
      friends: friends.map((f): FriendView => ({ ...f, room: (f.status === 'friend' && where[f.id]) || null })),
      blocked,
    };
    return json(out);
  }
  if (!target && m === 'POST') {
    const targetId = await targetIdFrom(req);
    if (!(await deps.registry.rateLimit(`friend:${auth.id}`, FRIEND_REQUESTS_PER_HOUR, 3_600_000))) return errorResponse(429, 'rate_limited');
    const r = await db.addFriend(auth.id, targetId, deps.now());
    switch (r) {
      case 'not_found':
        return errorResponse(404, 'profile_not_found');
      case 'self':
        return errorResponse(400, 'bad_request', 'cannot befriend yourself');
      case 'limit':
        return errorResponse(409, 'friend_limit');
      case 'blocked':
        return errorResponse(409, 'friend_unavailable');
      default:
        return json({ ok: true, status: r }, r === 'exists' ? 200 : 201);
    }
  }
  if (target && m === 'DELETE') {
    if (!PROFILE_ID_RE.test(target)) return errorResponse(404, 'not_found');
    return (await db.removeFriend(auth.id, target)) ? json({ ok: true }) : errorResponse(404, 'not_found');
  }
  return errorResponse(405, 'method_not_allowed');
}

export async function blocksRoute(req: Request, deps: ApiDeps, auth: Auth, target: string | undefined): Promise<Response> {
  const m = req.method;
  if (!target && m === 'POST') {
    const r = await deps.persistence.addBlock(auth.id, await targetIdFrom(req), deps.now());
    if (r === 'not_found') return errorResponse(404, 'profile_not_found');
    if (r === 'self') return errorResponse(400, 'bad_request', 'cannot block yourself');
    if (r === 'limit') return errorResponse(409, 'block_limit');
    return json({ ok: true, status: r }, r === 'ok' ? 201 : 200);
  }
  if (target && m === 'DELETE') {
    if (!PROFILE_ID_RE.test(target)) return errorResponse(404, 'not_found');
    return (await deps.persistence.removeBlock(auth.id, target)) ? json({ ok: true }) : errorResponse(404, 'not_found');
  }
  return errorResponse(405, 'method_not_allowed');
}

// ------------------------------------------------------------------ torneos
const STATUS: Partial<Record<string, number>> = { not_found: 404, no_match: 404, not_owner: 403, not_participant: 403, conflict: 503 };
const view = (t: Tournament, now: number, status = 200): Response => json({ tournament: t, serverTime: now } satisfies TournamentResponse, status);
const failed = (error: string): Response => errorResponse(STATUS[error] ?? 409, error === 'not_found' ? 'tournament_not_found' : `tournament_${error}`);
const answer = (r: MutateResult, now: number): Response => (r.ok ? view(r.t, now) : failed(r.error));

export async function tournamentsRoute(req: Request, deps: ApiDeps, ipKey: string, parts: string[], authenticate: AuthFn): Promise<Response> {
  const [rawCode, action, matchId, sub, extra] = parts;
  const m = req.method;
  const now = deps.now();
  const db = deps.persistence;
  if (extra) return errorResponse(404, 'not_found');

  if (!rawCode) {
    if (m !== 'POST') return errorResponse(405, 'method_not_allowed');
    return createTournament(req, deps, await authenticate());
  }
  const code = normalizeRoomCode(rawCode);
  if (!action && m === 'GET') {
    const found = code ? await loadTournament(db, code) : null;
    if (found) return view(found.t, now);
    if (!(await deps.registry.rateLimit(`tmiss:${ipKey}`, TOURNAMENT_MISS_PER_WINDOW, 10 * 60_000))) return errorResponse(429, 'rate_limited');
    return errorResponse(404, 'tournament_not_found');
  }
  if (m !== 'POST') return errorResponse(405, 'method_not_allowed');
  const auth = await authenticate();
  if (!code) return errorResponse(404, 'tournament_not_found');
  if (!(await deps.registry.rateLimit(`twrite:${auth.id}`, TOURNAMENT_WRITES_PER_MIN, 60_000))) return errorResponse(429, 'rate_limited');

  if (!matchId) {
    switch (action) {
      case 'join': {
        const p = await db.getProfile(auth.id);
        if (!p) return errorResponse(404, 'profile_not_found');
        return answer(await mutateTournament(db, code, now, (t) => bracket.join(t, { id: p.id, name: p.name })), now);
      }
      case 'leave':
        return answer(await mutateTournament(db, code, now, (t) => bracket.leave(t, auth.id, now)), now);
      case 'start':
        return answer(
          await mutateTournament(db, code, now, (t) => bracket.start(t, auth.id, tournamentMaps(t.modeId), randomInt(deps.randomBytes), now)),
          now,
        );
      case 'cancel':
        return answer(await mutateTournament(db, code, now, (t) => bracket.cancel(t, auth.id, now)), now);
      default:
        return errorResponse(404, 'not_found');
    }
  }
  if (action !== 'matches') return errorResponse(404, 'not_found');
  if (sub === 'room') return enterMatchRoom(deps, auth, code, matchId);
  if (sub === 'walkover') {
    const body = (await readJson(req, 512)) as { winnerId?: unknown } | null;
    const winnerId = typeof body?.winnerId === 'string' ? body.winnerId : '';
    return answer(await mutateTournament(db, code, now, (t) => bracket.walkover(t, auth.id, matchId, winnerId, now)), now);
  }
  return errorResponse(404, 'not_found');
}

async function createTournament(req: Request, deps: ApiDeps, auth: Auth): Promise<Response> {
  const o = ((await readJson(req, 2048)) ?? {}) as Record<string, unknown>;
  const name = sanitizeRoomName(o.name);
  if (!name) throw new HttpError(400, 'bad_request', 'invalid name');
  const modeId = o.modeId as ModeId;
  if (!bracket.TOURNAMENT_MODES.includes(modeId)) throw new HttpError(400, 'bad_request', 'invalid mode');
  const maxPlayers = o.maxPlayers;
  if (typeof maxPlayers !== 'number' || !Number.isInteger(maxPlayers) || maxPlayers < bracket.TOURNAMENT_MIN_PLAYERS || maxPlayers > bracket.TOURNAMENT_MAX_PLAYERS)
    throw new HttpError(400, 'bad_request', 'invalid maxPlayers');
  if (!(await deps.registry.rateLimit(`tcreate:${auth.id}`, TOURNAMENTS_PER_HOUR, 3_600_000))) return errorResponse(429, 'rate_limited');
  const owner = await deps.persistence.getProfile(auth.id);
  if (!owner) return errorResponse(404, 'profile_not_found');
  const now = deps.now();
  await deps.persistence.pruneTournaments(now - bracket.TOURNAMENT_TTL_MS);
  for (let i = 0; i < 5; i++) {
    const code = generateRoomCode((n) => deps.randomBytes(n));
    const t = bracket.createTournament({
      code, name, modeId, maxPlayers, owner: { id: owner.id, name: sanitizeName(owner.name) ?? owner.name }, play: o.play !== false, now,
    });
    if (await deps.persistence.createTournament(code, JSON.stringify(t), now)) return view(t, now, 201);
  }
  return errorResponse(503, 'internal');
}

/**
 * Sala del enfrentamiento: la crea el primero que entra y todos reciben la misma. La sala conoce a los
 * dos perfiles y avisa ella del resultado (`onTournamentResult`); por aquí no entra ningún marcador.
 */
async function enterMatchRoom(deps: ApiDeps, auth: Auth, code: string, matchId: string): Promise<Response> {
  const db = deps.persistence;
  const cur = await loadTournament(db, code);
  if (!cur) return failed('not_found');
  const isIn = cur.t.ownerId === auth.id || cur.t.players.some((p) => p.id === auth.id);
  if (!isIn) return failed('not_participant');
  const r = bracket.roomRef(cur.t, matchId);
  if (!r.ok) return failed(r.error);
  const old = r.match.roomCode;
  if (old && (await deps.registry.exists(old))) return json({ roomCode: old, match: r.match } satisfies TournamentRoomResponse);

  const created = await deps.registry.createRoom(`tournament:${code}`);
  if (!created.ok) return created.error === 'rate_limited' ? errorResponse(429, 'rate_limited') : errorResponse(503, 'server_full');
  try {
    const summary = await deps.rooms.init({
      code: created.code,
      // Nadie recibe esta credencial: la sala no tiene administrador.
      adminTokenHash: await sha256Hex(`${created.code}:${Array.from(deps.randomBytes(24)).join(',')}`),
      name: cur.t.name,
      isPublic: false,
      settings: { modeId: cur.t.modeId, mapId: r.match.mapId, rules: { botCount: 0, allowJoinInProgress: false } },
      tournament: r.ref,
    });
    await deps.registry.update(created.code, summary);
  } catch (err) {
    await deps.registry.remove(created.code);
    throw err;
  }
  // Si los dos entraron a la vez, vale la sala que se guardó primero.
  let winner = created.code;
  const saved = await mutateTournament(db, code, deps.now(), (t) => {
    const x = bracket.roomRef(t, matchId);
    if (!x.ok) return x;
    if (x.match.roomCode && x.match.roomCode !== old) winner = x.match.roomCode;
    else {
      winner = created.code;
      x.match.roomCode = created.code;
    }
    return { ok: true };
  });
  if (!saved.ok) return failed(saved.error);
  return json({ roomCode: winner, match: saved.t.matches.find((x) => x.id === matchId)! } satisfies TournamentRoomResponse, 201);
}
