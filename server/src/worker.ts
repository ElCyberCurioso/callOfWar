/**
 * Worker de Cloudflare: API HTTP + enrutado de WebSockets al Durable Object de cada sala.
 *   /ws/:code   → RoomDO (idFromName(code)), tras validar Origin, formato de código y registro.
 *   /api/*      → API común (src/http/api.ts) con Registry (RegistryDO "global") y D1.
 */
import { CloseCode } from '@zf/shared/protocol/messages';
import { normalizeRoomCode } from '@zf/shared/protocol/sanitize';
import { clampEventPct } from '@zf/shared/room/events';
import type { RoomSummary } from '@zf/shared/room/types';
import type { Env } from './env';
import { handleApi } from './http/api';
import type { ApiDeps, RoomInitParams } from './http/api';
import { HttpError, corsHeaders, cryptoRandomBytes, errorResponse, ipKey, originAllowed, parseOrigins, withHeaders } from './http/util';
import { D1Persistence } from './persistence/D1Persistence';
import type { Persistence } from './persistence/Persistence';
import type { RegistryApi } from './registry/RegistryCore';

export { RoomDO } from './rooms/RoomDO';
export { RegistryDO } from './registry/RegistryDO';

function registryStub(env: Env) {
  return env.REGISTRY.get(env.REGISTRY.idFromName('global'));
}

function registryApi(env: Env): RegistryApi {
  const stub = registryStub(env);
  return {
    createRoom: (ip) => stub.createRoom(ip),
    lookup: (code, ip) => stub.lookup(code, ip),
    listPublic: (limit) => stub.listPublic(limit),
    update: (code, s, extra) => stub.update(code, s, extra),
    remove: (code) => stub.remove(code),
    rateLimit: (key, limit, windowMs) => stub.rateLimit(key, limit, windowMs),
    stats: () => stub.stats(),
    presence: (ids) => stub.presence(ids),
    exists: (code) => stub.exists(code),
  } as RegistryApi;
}

/** Persistencia nula si no hay D1 configurado (perfiles deshabilitados → 503). */
function noPersistence(): Persistence {
  const fail = () => Promise.reject(new HttpError(503, 'persistence_disabled', 'D1 database not configured'));
  return new Proxy({} as Persistence, { get: () => fail });
}

/** Socket aceptado y cerrado inmediatamente con un código de aplicación (el navegador lo puede leer). */
function rejectSocket(code: number, errCode: string, msg: string): Response {
  const pair = new WebSocketPair();
  const server = pair[1];
  server.accept();
  server.send(JSON.stringify({ t: 'err', code: errCode, msg }));
  server.close(code, msg);
  return new Response(null, { status: 101, webSocket: pair[0] });
}

async function handleWs(req: Request, env: Env, rawCode: string, allowed: string[], ip: string): Promise<Response> {
  if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return errorResponse(426, 'upgrade_required');
  if (!originAllowed(req.headers.get('origin'), allowed)) return rejectSocket(CloseCode.ORIGIN, 'origin_not_allowed', 'origin not allowed');
  const code = normalizeRoomCode(rawCode);
  const look = await registryStub(env).lookup(code ?? `invalid:${rawCode.slice(0, 16)}`, ip);
  if (look.status === 'rate_limited') return rejectSocket(CloseCode.RATE_LIMITED, 'rate_limited', 'rate limited');
  if (look.status !== 'ok' || !code) return rejectSocket(CloseCode.NOT_FOUND, 'room_not_found', 'room not found');
  // Petición nueva: solo pasan las cabeceras necesarias (no se confía en x-zf-ip del cliente).
  const headers = new Headers({ upgrade: 'websocket', 'x-zf-ip': ip });
  const proto = req.headers.get('sec-websocket-protocol');
  if (proto) headers.set('sec-websocket-protocol', proto);
  const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
  return stub.fetch(new Request(req.url, { headers }));
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const allowed = parseOrigins(env.ALLOWED_ORIGINS);
    const ip = await ipKey(req.headers.get('cf-connecting-ip') ?? 'unknown', env.IP_SALT ?? 'zero-front');
    try {
      const ws = /^\/ws\/([^/]+)\/?$/.exec(url.pathname);
      if (ws) return await handleWs(req, env, decodeURIComponent(ws[1]!), allowed, ip);
      if (url.pathname === '/' || url.pathname === '') {
        return new Response('ZERO FRONT server. See /api/health', { headers: { 'content-type': 'text/plain' } });
      }
      const deps: ApiDeps = {
        region: env.REGION ?? 'cf',
        allowedOrigins: allowed,
        persistence: env.DB ? new D1Persistence(env.DB) : noPersistence(),
        registry: registryApi(env),
        rooms: {
          init: (p: RoomInitParams): Promise<RoomSummary> => env.ROOMS.get(env.ROOMS.idFromName(p.code)).init(p) as Promise<RoomSummary>,
        },
        randomBytes: cryptoRandomBytes,
        now: () => Date.now(),
        publicWsBase: env.PUBLIC_WS_URL ?? null,
        eventXpPct: clampEventPct(env.EVENT_XP_BONUS),
      };
      return await handleApi(req, deps, ip);
    } catch (err) {
      console.error('worker error', err);
      void ctx;
      return withHeaders(errorResponse(500, 'internal'), corsHeaders(req.headers.get('origin'), allowed));
    }
  },
} satisfies ExportedHandler<Env>;
