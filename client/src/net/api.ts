/** Cliente REST tipado (solo HTTP). Los errores se mapean a claves i18n. */
import type { CreateRoomResponse, ErrorCode, PublicRoomEntry, RoomInfoResponse, RoomSettings } from '@zf/shared/protocol/lobby';
import type { EventsResponse, FriendsResponse, TournamentResponse, TournamentRoomResponse } from '@zf/shared/protocol/social';
import type { ModeId } from '@zf/shared/types/content';
import { config } from '../core/config';

export type ApiErrorKind = 'not_configured' | 'offline' | 'timeout' | 'network' | 'http' | 'parse';

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    /** Clave i18n del mensaje de usuario. */
    readonly messageKey: string,
    readonly status = 0,
    readonly code?: ErrorCode | string,
  ) {
    super(`${kind}:${status}:${code ?? ''}`);
    this.name = 'ApiError';
  }
}

const KNOWN_CODES: readonly string[] = [
  'room_not_found', 'room_full', 'bad_password', 'password_required', 'kicked', 'room_closed', 'rate_limited',
  'bad_message', 'not_host', 'invalid_action', 'version_mismatch', 'name_invalid', 'in_progress_locked', 'server_full', 'internal',
];

/** Errores propios de la API HTTP (clave `err.api.<código>`). */
const API_CODES: readonly string[] = [
  'profile_not_found', 'friend_limit', 'friend_unavailable', 'block_limit', 'prestige_level', 'prestige_max', 'unauthorized',
  'tournament_not_found', 'tournament_not_open', 'tournament_full', 'tournament_already_in', 'tournament_not_in', 'tournament_not_owner',
  'tournament_not_enough', 'tournament_not_running', 'tournament_no_match', 'tournament_not_ready', 'tournament_too_early',
  'tournament_wrong_room', 'tournament_not_participant', 'tournament_conflict',
];

/** Clave i18n para un ErrorCode del protocolo o de la API. */
export function errorKey(code: string | undefined): string {
  if (code && API_CODES.includes(code)) return `err.api.${code}`;
  return code && KNOWN_CODES.includes(code) ? `err.${code}` : 'err.generic';
}

/** Hasta la 0.1 se subía `{data: …}` y el servidor lo guardaba tal cual: esas copias se leen igual. */
export function unwrapSync(data: unknown): unknown {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const keys = Object.keys(data);
    if (keys.length === 1 && keys[0] === 'data') return (data as { data: unknown }).data;
  }
  return data;
}

export function buildUrl(base: string, path: string, query?: Record<string, string | number | boolean | undefined | null>): string {
  const b = base.replace(/\/+$/, '');
  const qs = query
    ? Object.entries(query)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  return `${b}${path.startsWith('/') ? path : '/' + path}${qs ? '?' + qs : ''}`;
}

export interface ServerStats { playersOnline: number; rooms?: number; region?: string }
export interface HealthInfo { ok: boolean; version?: string; region?: string }
export interface ProfileCreateResult { id: string; token: string; name: string }
export interface LeaderboardEntry { rank: number; name: string; level: number; prestige: number; value: number; id?: string }
/** Datos verificados por el servidor (partidas competitivas en línea). */
export interface ServerProfile {
  id: string; name: string; xp: number; level: number; prestige: number; createdAt: number; lastSeen: number;
  stats: Record<string, number>;
  weapons: Array<{ weaponId: string; kills: number; shots: number; hits: number; headshots: number; xp: number; level: number }>;
  event?: { key: string; progress: number; done: boolean };
  grants?: string[];
}
export interface ServerMatch {
  matchId: string; mapId: string; modeId: ModeId; endedAt: number; durationMs?: number; ranked?: boolean; won: boolean;
  kills: number; deaths: number; assists: number; score: number; xp: number;
}
/** Cuenta con la que se firman las peticiones sociales. */
export interface AccountAuth { id: string; token: string }
export interface CreateRoomBody {
  name: string; isPublic: boolean; password?: string; mapId: string; modeId: ModeId; maxPlayers: number;
  settings?: Partial<RoomSettings>;
}
export interface DiagnosticsResult { rttMs: number; jitterMs: number; samples: number[]; lost: number }

export interface ApiOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class ApiClient {
  private base: string;
  private timeout: number;
  private f: typeof fetch;
  constructor(opts: ApiOptions = {}) {
    this.base = opts.baseUrl ?? config.apiUrl;
    this.timeout = opts.timeoutMs ?? 8000;
    this.f = opts.fetchImpl ?? ((...a) => fetch(...a));
  }
  get configured(): boolean { return this.base.length > 0; }
  isOffline(): boolean { return typeof navigator !== 'undefined' && navigator.onLine === false; }

  async request<T>(
    method: string, path: string,
    o: { query?: Record<string, string | number | boolean | undefined | null>; body?: unknown; token?: string; timeoutMs?: number } = {},
  ): Promise<T> {
    if (!this.configured) throw new ApiError('not_configured', 'err.api.not_configured');
    if (this.isOffline()) throw new ApiError('offline', 'err.api.offline');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? this.timeout);
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (o.body !== undefined) headers['Content-Type'] = 'application/json';
      if (o.token) headers.Authorization = `Bearer ${o.token}`;
      const init: RequestInit = { method, headers, signal: ctrl.signal };
      if (o.body !== undefined) init.body = JSON.stringify(o.body);
      const res = await this.f(buildUrl(this.base, path, o.query), init);
      let data: unknown = null;
      const text = await res.text();
      if (text) {
        try { data = JSON.parse(text); } catch { if (res.ok) throw new ApiError('parse', 'err.api.parse', res.status); }
      }
      if (!res.ok) {
        const code = (data as { error?: string; code?: string } | null)?.error ?? (data as { code?: string } | null)?.code;
        const key = code ? errorKey(code) : res.status === 429 ? 'err.rate_limited' : res.status >= 500 ? 'err.api.server' : 'err.generic';
        throw new ApiError('http', key, res.status, code);
      }
      return data as T;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if ((e as { name?: string }).name === 'AbortError') throw new ApiError('timeout', 'err.api.timeout');
      throw new ApiError('network', 'err.api.network');
    } finally {
      clearTimeout(timer);
    }
  }

  health(): Promise<HealthInfo> { return this.request('GET', '/api/health', { timeoutMs: 5000 }); }
  stats(): Promise<ServerStats> { return this.request('GET', '/api/stats', { timeoutMs: 5000 }); }
  createRoom({ mapId, modeId, maxPlayers, settings, ...rest }: CreateRoomBody): Promise<CreateRoomResponse> {
    return this.request('POST', '/api/rooms', { body: { ...rest, settings: { ...settings, mapId, modeId, maxPlayers } } });
  }
  getRoom(code: string): Promise<RoomInfoResponse> { return this.request('GET', `/api/rooms/${encodeURIComponent(code)}`); }
  async listPublicRooms(filter: { mode?: string; map?: string } = {}): Promise<PublicRoomEntry[]> {
    const r = await this.request<PublicRoomEntry[] | { rooms: PublicRoomEntry[] }>('GET', '/api/rooms', { query: filter });
    return Array.isArray(r) ? r : (r.rooms ?? []);
  }
  createProfile(body: { guestId: string; name: string }): Promise<ProfileCreateResult> { return this.request('POST', '/api/profiles', { body }); }
  getProfile(id: string): Promise<ServerProfile> { return this.request('GET', `/api/profiles/${encodeURIComponent(id)}`); }
  /** Sube de prestigio en el servidor (exige el nivel máximo verificado). */
  prestige(a: AccountAuth): Promise<{ ok: boolean; prestige: number }> {
    return this.request('POST', `/api/profiles/${encodeURIComponent(a.id)}/prestige`, { token: a.token, body: {} });
  }
  syncUp(id: string, token: string, data: unknown): Promise<{ ok: boolean; updatedAt?: number }> {
    return this.request('PUT', `/api/profiles/${encodeURIComponent(id)}/sync`, { token, body: data });
  }
  async syncDown(id: string, token: string): Promise<{ data: unknown; updatedAt?: number }> {
    const r = await this.request<{ data: unknown; updatedAt?: number }>('GET', `/api/profiles/${encodeURIComponent(id)}/sync`, { token });
    return { ...r, data: unwrapSync(r.data) };
  }
  async matchHistory(id: string): Promise<ServerMatch[]> {
    const r = await this.request<{ matches?: ServerMatch[] }>('GET', `/api/profiles/${encodeURIComponent(id)}/matches`);
    return r.matches ?? [];
  }
  async leaderboard(metric = 'xp', limit = 50): Promise<LeaderboardEntry[]> {
    const r = await this.request<LeaderboardEntry[] | { entries: LeaderboardEntry[] }>('GET', '/api/leaderboard', { query: { metric, limit } });
    return Array.isArray(r) ? r : (r.entries ?? []);
  }
  /** Petición firmada con la cuenta (Bearer `<id>.<token>`). */
  private signed<T>(a: AccountAuth, method: string, path: string, body?: unknown): Promise<T> {
    return this.request(method, path, { token: `${a.id}.${a.token}`, ...(body === undefined ? {} : { body }) });
  }
  friends(a: AccountAuth): Promise<FriendsResponse> { return this.signed(a, 'GET', '/api/friends'); }
  /** `status`: 'ok' solicitud enviada, 'accepted' ya sois amigos, 'exists' ya estaba pedida. */
  addFriend(a: AccountAuth, targetId: string): Promise<{ status: 'ok' | 'accepted' | 'exists' }> { return this.signed(a, 'POST', '/api/friends', { targetId }); }
  removeFriend(a: AccountAuth, id: string): Promise<unknown> { return this.signed(a, 'DELETE', `/api/friends/${encodeURIComponent(id)}`); }
  addBlock(a: AccountAuth, targetId: string): Promise<unknown> { return this.signed(a, 'POST', '/api/blocks', { targetId }); }
  removeBlock(a: AccountAuth, id: string): Promise<unknown> { return this.signed(a, 'DELETE', `/api/blocks/${encodeURIComponent(id)}`); }

  events(): Promise<EventsResponse> { return this.request('GET', '/api/events'); }

  createTournament(a: AccountAuth, body: { name: string; modeId: ModeId; maxPlayers: number; play: boolean }): Promise<TournamentResponse> {
    return this.signed(a, 'POST', '/api/tournaments', body);
  }
  getTournament(code: string): Promise<TournamentResponse> { return this.request('GET', `/api/tournaments/${encodeURIComponent(code)}`); }
  tournamentAction(a: AccountAuth, code: string, action: 'join' | 'leave' | 'start' | 'cancel'): Promise<TournamentResponse> {
    return this.signed(a, 'POST', `/api/tournaments/${encodeURIComponent(code)}/${action}`, {});
  }
  tournamentRoom(a: AccountAuth, code: string, matchId: string): Promise<TournamentRoomResponse> {
    return this.signed(a, 'POST', `/api/tournaments/${encodeURIComponent(code)}/matches/${encodeURIComponent(matchId)}/room`, {});
  }
  tournamentWalkover(a: AccountAuth, code: string, matchId: string, winnerId: string): Promise<TournamentResponse> {
    return this.signed(a, 'POST', `/api/tournaments/${encodeURIComponent(code)}/matches/${encodeURIComponent(matchId)}/walkover`, { winnerId });
  }

  /** Mide RTT/jitter con N peticiones a /api/health. */
  async diagnostics(n = 8): Promise<DiagnosticsResult> {
    const samples: number[] = [];
    let lost = 0;
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      try { await this.request('GET', '/api/health', { timeoutMs: 3000, query: { _: i } }); samples.push(performance.now() - t0); }
      catch (e) { if (e instanceof ApiError && (e.kind === 'not_configured' || e.kind === 'offline')) throw e; lost++; }
    }
    return { ...summarizeRtt(samples), samples, lost };
  }
}

export function summarizeRtt(samples: number[]): { rttMs: number; jitterMs: number } {
  if (samples.length === 0) return { rttMs: 0, jitterMs: 0 };
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  let jit = 0;
  for (let i = 1; i < samples.length; i++) jit += Math.abs((samples[i] as number) - (samples[i - 1] as number));
  return { rttMs: Math.round(avg), jitterMs: Math.round(samples.length > 1 ? jit / (samples.length - 1) : 0) };
}

export const api = new ApiClient();
