/**
 * API HTTP compartida por el Worker de Cloudflare y el servidor Node (mismas rutas y formas JSON).
 * El transporte WebSocket (/ws/:code) lo resuelve cada plataforma; aquí solo la parte HTTP.
 */
import { MAX_PASSWORD_LEN } from '@zf/shared/constants/index';
import type { CreateRoomResponse, HostAction, PublicRoomEntry, RoomInfoResponse } from '@zf/shared/protocol/lobby';
import { normalizeRoomCode, sanitizeName, sanitizeRoomName } from '@zf/shared/protocol/sanitize';
import { parseHostAction } from '@zf/shared/protocol/validate';
import { base64url } from '@zf/shared/room/codes';
import type { RoomSummary } from '@zf/shared/room/types';
import type { TournamentRoomRef } from '@zf/shared/room/tournament';
import { DEFAULT_EVENT_XP_PCT, currentEvent } from '@zf/shared/room/events';
import type { EventsResponse } from '@zf/shared/protocol/social';
import type { Persistence } from '../persistence/Persistence';
import { LEADERBOARD_METRICS, MAX_SYNC_BYTES } from '../persistence/Persistence';
import type { LeaderboardMetric } from '../persistence/Persistence';
import type { RegistryApi } from '../registry/RegistryCore';
import { PROFILE_ID_RE, blocksRoute, friendsRoute, tournamentsRoute } from './social';
import {
  HttpError,
  corsHeaders,
  errorResponse,
  intParam,
  json,
  originAllowed,
  readJson,
  readText,
  sha256Hex,
  withHeaders,
  wsUrlFor,
} from './util';

export const API_VERSION = '1';
/** Perfiles creados por IP por hora. */
export const PROFILE_CREATE_PER_HOUR = 20;
/** Fallos de autenticación de perfil por IP por 10 min. */
export const AUTH_FAIL_PER_WINDOW = 30;

export type SettingsPatch = Extract<HostAction, { a: 'settings' }>['settings'];

export interface RoomInitParams {
  code: string;
  adminTokenHash: string;
  name?: string;
  isPublic?: boolean;
  password?: string | null;
  settings?: SettingsPatch;
  /** Solo la pone el servidor al crear la sala de un enfrentamiento (nunca llega de un cliente). */
  tournament?: TournamentRoomRef;
}

export interface RoomsApi {
  /** Crea/inicializa la sala (Durable Object o RoomCore en proceso). Devuelve su resumen. */
  init(p: RoomInitParams): Promise<RoomSummary>;
}

export interface ApiDeps {
  region: string;
  allowedOrigins: string[];
  persistence: Persistence;
  registry: RegistryApi;
  rooms: RoomsApi;
  randomBytes(n: number): Uint8Array;
  now(): number;
  /** Base pública ws(s):// opcional (si hay proxy delante). */
  publicWsBase?: string | null;
  /** Métricas de proceso (solo Node). */
  metrics?(): Promise<unknown> | unknown;
  /** % de XP extra del modo destacado (EVENT_XP_BONUS). */
  eventXpPct?: number;
  version?: string;
}

const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

interface Auth {
  id: string;
  token: string;
}

/** `Authorization: Bearer <profileId>.<token>` (o solo `<token>` si el id va en la ruta). */
function parseAuth(req: Request, pathId?: string): Auth | null {
  const h = req.headers.get('authorization');
  if (!h) return null;
  const m = /^Bearer\s+([A-Za-z0-9_.-]+)$/i.exec(h.trim());
  if (!m) return null;
  const val = m[1]!;
  const dot = val.indexOf('.');
  let id: string | undefined = pathId;
  let token = val;
  if (dot >= 0) {
    id = val.slice(0, dot);
    token = val.slice(dot + 1);
    if (pathId && id !== pathId) return null;
  }
  if (!id || !PROFILE_ID_RE.test(id) || !TOKEN_RE.test(token)) return null;
  return { id, token };
}

function publicEntry(s: RoomSummary): PublicRoomEntry {
  return {
    code: s.code,
    name: s.name,
    players: s.players,
    maxPlayers: s.maxPlayers,
    phase: s.phase,
    mapId: s.mapId,
    modeId: s.modeId,
    hasPassword: s.hasPassword,
    region: s.region,
  };
}

/** Punto de entrada HTTP. `clientIpKey` = hash opaco de la IP. */
export async function handleApi(req: Request, deps: ApiDeps, clientIpKey: string): Promise<Response> {
  const origin = req.headers.get('origin');
  const cors = corsHeaders(origin, deps.allowedOrigins);
  if (!originAllowed(origin, deps.allowedOrigins)) return withHeaders(errorResponse(403, 'origin_not_allowed'), cors);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    const res = await route(req, deps, clientIpKey);
    return withHeaders(res, cors);
  } catch (err) {
    if (err instanceof HttpError) return withHeaders(errorResponse(err.status, err.code, err.message), cors);
    console.error('[api] unhandled', err);
    return withHeaders(errorResponse(500, 'internal'), cors);
  }
}

async function authenticate(req: Request, deps: ApiDeps, ipKey: string, pathId?: string): Promise<Auth> {
  const auth = parseAuth(req, pathId);
  if (!auth) throw new HttpError(401, 'unauthorized', 'missing or malformed bearer token');
  const ok = await deps.persistence.verifyToken(auth.id, await sha256Hex(auth.token));
  if (!ok) {
    if (!(await deps.registry.rateLimit(`authfail:${ipKey}`, AUTH_FAIL_PER_WINDOW, 10 * 60_000))) {
      throw new HttpError(429, 'rate_limited');
    }
    throw new HttpError(401, 'unauthorized', 'invalid token');
  }
  return auth;
}

async function route(req: Request, deps: ApiDeps, ipKey: string): Promise<Response> {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean); // ['api', ...]
  if (parts[0] !== 'api') return errorResponse(404, 'not_found');
  const [, a, b, c] = parts;
  const m = req.method;

  // ---------------------------------------------------------------- estado
  if (a === 'health' && m === 'GET' && !b) {
    return json({ ok: true, region: deps.region, time: deps.now(), version: deps.version ?? API_VERSION });
  }
  if (a === 'stats' && m === 'GET' && !b) {
    return json(await deps.registry.stats());
  }
  if (a === 'metrics' && m === 'GET' && !b) {
    if (!deps.metrics) return errorResponse(404, 'not_found');
    return json(await deps.metrics());
  }

  if (a === 'events' && m === 'GET' && !b) {
    const e = currentEvent(deps.now());
    const out: EventsResponse = { key: e.key, id: e.def.id, startsAt: e.startsAt, endsAt: e.endsAt, xpBonusPct: deps.eventXpPct ?? DEFAULT_EVENT_XP_PCT };
    return json(out);
  }

  // ---------------------------------------------------------------- salas
  if (a === 'rooms') {
    if (!b && m === 'POST') return createRoom(req, deps, ipKey);
    if (!b && m === 'GET') {
      const limit = intParam(url, 'limit', 50, 1, 100);
      const rooms = await deps.registry.listPublic(limit);
      return json({ rooms: rooms.map(publicEntry), region: deps.region });
    }
    if (b && !c && m === 'GET') {
      const code = normalizeRoomCode(b);
      const res = await deps.registry.lookup(code ?? `invalid:${b.slice(0, 16)}`, ipKey);
      if (res.status === 'rate_limited') return errorResponse(429, 'rate_limited', 'too many failed lookups');
      if (res.status === 'not_found' || !code) return json({ error: 'room_not_found', code: code ?? b.slice(0, 16), exists: false }, 404);
      const s = res.summary;
      const info: RoomInfoResponse = {
        code,
        exists: true,
        name: s?.name ?? `Sala ${code}`,
        hasPassword: s?.hasPassword ?? false,
        players: s?.players ?? 0,
        maxPlayers: s?.maxPlayers ?? 12,
        phase: s?.phase ?? 'lobby',
        mapId: s?.mapId ?? 'foundry',
        modeId: s?.modeId ?? 'tdm',
        allowJoinInProgress: s?.allowJoinInProgress ?? true,
      };
      return json(info);
    }
    return errorResponse(405, 'method_not_allowed');
  }

  // ---------------------------------------------------------------- perfiles
  if (a === 'profiles') {
    if (!b && m === 'POST') return createProfile(req, deps, ipKey);
    if (!b || !PROFILE_ID_RE.test(b)) return errorResponse(404, 'profile_not_found');
    if (!c && m === 'GET') {
      const p = await deps.persistence.getProfile(b);
      return p ? json(p) : errorResponse(404, 'profile_not_found');
    }
    if (c === 'matches' && m === 'GET') {
      const limit = intParam(url, 'limit', 20, 1, 50);
      return json({ matches: await deps.persistence.matchHistory(b, limit) });
    }
    if (c === 'sync') {
      const auth = await authenticate(req, deps, ipKey, b);
      if (m === 'GET') {
        const blob = await deps.persistence.getSync(auth.id);
        if (!blob) return json({ data: null, updatedAt: 0 });
        let data: unknown = null;
        try {
          data = JSON.parse(blob.data);
        } catch {
          data = null;
        }
        return json({ data, updatedAt: blob.updatedAt });
      }
      if (m === 'PUT') {
        const text = await readText(req, MAX_SYNC_BYTES);
        try {
          const parsed: unknown = JSON.parse(text);
          if (parsed === null || typeof parsed !== 'object') throw new Error('not an object');
        } catch {
          throw new HttpError(400, 'bad_json', 'sync body must be a JSON object');
        }
        const now = deps.now();
        await deps.persistence.saveSync(auth.id, text, now);
        return json({ ok: true, updatedAt: now });
      }
      return errorResponse(405, 'method_not_allowed');
    }
    if (c === 'prestige' && m === 'POST') {
      const auth = await authenticate(req, deps, ipKey, b);
      const r = await deps.persistence.prestige(auth.id);
      if (r.ok) return json(r);
      return r.reason === 'not_found' ? errorResponse(404, 'profile_not_found') : errorResponse(409, `prestige_${r.reason}`);
    }
    return errorResponse(404, 'not_found');
  }

  // ---------------------------------------------------------------- clasificación
  if (a === 'leaderboard' && m === 'GET' && !b) {
    const metric = (url.searchParams.get('metric') ?? 'xp') as LeaderboardMetric;
    if (!LEADERBOARD_METRICS.includes(metric)) return errorResponse(400, 'bad_metric', `metric must be one of ${LEADERBOARD_METRICS.join(', ')}`);
    const limit = intParam(url, 'limit', 25, 1, 100);
    return json({ metric, entries: await deps.persistence.leaderboard(metric, limit) });
  }

  // ---------------------------------------------------------------- amigos (perfiles registrados)
  if (a === 'friends') {
    const auth = await authenticate(req, deps, ipKey);
    return c ? errorResponse(404, 'not_found') : friendsRoute(req, deps, auth, b);
  }
  if (a === 'blocks') {
    const auth = await authenticate(req, deps, ipKey);
    return c ? errorResponse(404, 'not_found') : blocksRoute(req, deps, auth, b);
  }

  // ---------------------------------------------------------------- torneos privados
  if (a === 'tournaments') return tournamentsRoute(req, deps, ipKey, parts.slice(2), () => authenticate(req, deps, ipKey));

  return errorResponse(404, 'not_found');
}

async function createRoom(req: Request, deps: ApiDeps, ipKey: string): Promise<Response> {
  const body = await readJson(req, 8 * 1024);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'bad_request');
  const o = body as Record<string, unknown>;
  const init: Omit<RoomInitParams, 'code' | 'adminTokenHash'> = {};
  if (o.name !== undefined) {
    const n = sanitizeRoomName(o.name);
    if (!n) throw new HttpError(400, 'bad_request', 'invalid room name');
    init.name = n;
  }
  if (o.isPublic !== undefined) {
    if (typeof o.isPublic !== 'boolean') throw new HttpError(400, 'bad_request', 'isPublic must be boolean');
    init.isPublic = o.isPublic;
  }
  if (o.password !== undefined && o.password !== null && o.password !== '') {
    if (typeof o.password !== 'string' || o.password.length > MAX_PASSWORD_LEN) throw new HttpError(400, 'bad_request', 'invalid password');
    init.password = o.password;
  }
  if (o.settings !== undefined) {
    const action = parseHostAction({ a: 'settings', settings: o.settings });
    if (!action || action.a !== 'settings') throw new HttpError(400, 'bad_request', 'invalid settings');
    init.settings = action.settings;
  }
  const created = await deps.registry.createRoom(ipKey);
  if (!created.ok) {
    return created.error === 'rate_limited'
      ? errorResponse(429, 'rate_limited', 'too many rooms created, try later')
      : errorResponse(503, 'server_full', 'no room capacity available');
  }
  const adminToken = base64url(deps.randomBytes(24));
  const adminTokenHash = await sha256Hex(adminToken);
  let summary: RoomSummary;
  try {
    summary = await deps.rooms.init({ code: created.code, adminTokenHash, ...init });
  } catch (err) {
    await deps.registry.remove(created.code);
    throw err;
  }
  await deps.registry.update(created.code, summary);
  const out: CreateRoomResponse = { code: created.code, adminToken, wsUrl: wsUrlFor(req, created.code, deps.publicWsBase) };
  return json(out, 201);
}

async function createProfile(req: Request, deps: ApiDeps, ipKey: string): Promise<Response> {
  if (!(await deps.registry.rateLimit(`profile:${ipKey}`, PROFILE_CREATE_PER_HOUR, 3_600_000))) {
    return errorResponse(429, 'rate_limited', 'too many profiles created');
  }
  const body = (await readJson(req, 1024)) as Record<string, unknown> | null;
  const raw = body && typeof body === 'object' ? body.name : undefined;
  const id = base64url(deps.randomBytes(16));
  const token = base64url(deps.randomBytes(32));
  const name = (raw !== undefined && sanitizeName(raw)) || `Soldado-${id.slice(0, 4).toUpperCase()}`;
  await deps.persistence.createProfile({ id, name, tokenHash: await sha256Hex(token), now: deps.now() });
  return json({ id, token, name }, 201);
}
