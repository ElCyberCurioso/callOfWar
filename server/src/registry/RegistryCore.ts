/**
 * Lógica del registro global (independiente del entorno): índice de salas, explorador público,
 * jugadores en línea, límites por IP (creación de salas, búsquedas fallidas de códigos, perfiles),
 * MAX_ROOMS y contadores de consumo. RegistryDO (Workers) y el servidor Node lo envuelven.
 */
import { EMPTY_ROOM_TTL_MS } from '@zf/shared/constants/index';
import { generateRoomCode } from '@zf/shared/room/codes';
import type { RandomBytes } from '@zf/shared/room/codes';
import type { RoomSummary } from '@zf/shared/room/types';

export interface RoomIndexEntry {
  code: string;
  summary: RoomSummary | null;
  createdAt: number;
  lastSeen: number;
  /** ms de expiración (sala vacía) o null si hay humanos. */
  expiresAt: number | null;
}

export interface RegistryStats {
  region: string;
  rooms: number;
  publicRooms: number;
  playersOnline: number;
  peakPlayers: number;
  roomsCreated: number;
  messages: number;
  matchesPlayed: number;
  rateLimited: number;
  since: number;
}

/** Dónde está un perfil (se deriva de los resúmenes que envían las salas). */
export type RoomPresence = Pick<RoomSummary, 'code' | 'name' | 'phase' | 'mapId' | 'modeId' | 'players' | 'maxPlayers' | 'hasPassword'>;

export type CreateRoomResult = { ok: true; code: string } | { ok: false; error: 'rate_limited' | 'server_full' };
export type LookupResult = { status: 'ok'; summary: RoomSummary | null } | { status: 'not_found' } | { status: 'rate_limited' };

export interface RegistryLimits {
  maxRooms: number;
  /** Salas creadas por IP por ventana. */
  createPerWindow: number;
  createWindowMs: number;
  /** Búsquedas fallidas (códigos inexistentes) por IP por ventana. */
  lookupFailPerWindow: number;
  lookupWindowMs: number;
}

export const DEFAULT_LIMITS: RegistryLimits = {
  maxRooms: 500,
  createPerWindow: 10,
  createWindowMs: 10 * 60_000,
  lookupFailPerWindow: 20,
  lookupWindowMs: 10 * 60_000,
};

/** Interfaz asíncrona común (RPC de Durable Object o llamada local en Node). */
export interface RegistryApi {
  createRoom(ipKey: string): Promise<CreateRoomResult>;
  lookup(code: string, ipKey: string): Promise<LookupResult>;
  listPublic(limit: number): Promise<RoomSummary[]>;
  update(code: string, summary: RoomSummary, extra?: { messages?: number; matchEnded?: boolean }): Promise<void>;
  remove(code: string): Promise<void>;
  /** Límite genérico (true = permitido). */
  rateLimit(key: string, limit: number, windowMs: number): Promise<boolean>;
  stats(): Promise<RegistryStats>;
  /** Sala de cada perfil conectado (los ausentes no aparecen). El llamante decide quién puede verlo. */
  presence(profileIds: string[]): Promise<Record<string, RoomPresence>>;
  /** ¿Sigue viva la sala? Uso interno: no cuenta como búsqueda fallida. */
  exists(code: string): Promise<boolean>;
}

interface Window {
  start: number;
  count: number;
}

/** Hooks de almacenamiento (RegistryDO persiste el índice para sobrevivir a desalojos). */
export interface RegistryStorage {
  putRoom(e: RoomIndexEntry): void;
  deleteRoom(code: string): void;
  putCounters(c: Record<string, number>): void;
}

const STALE_MS = 24 * 60 * 60_000;

export class RegistryCore {
  readonly rooms = new Map<string, RoomIndexEntry>();
  private readonly windows = new Map<string, Window>();
  counters = { peakPlayers: 0, roomsCreated: 0, messages: 0, matchesPlayed: 0, rateLimited: 0, since: 0 };
  private lastPrune = 0;

  constructor(
    private readonly now: () => number,
    private readonly randomBytes: RandomBytes,
    readonly region: string,
    readonly limits: RegistryLimits = DEFAULT_LIMITS,
    private readonly storage: RegistryStorage | null = null,
  ) {
    this.counters.since = now();
  }

  /** Carga el estado persistido (RegistryDO). */
  load(entries: RoomIndexEntry[], counters?: Partial<RegistryCore['counters']>): void {
    for (const e of entries) this.rooms.set(e.code, e);
    if (counters) Object.assign(this.counters, counters);
  }

  /** Ventana fija por clave. true = permitido (y lo cuenta). */
  hit(key: string, limit: number, windowMs: number): boolean {
    const now = this.now();
    let w = this.windows.get(key);
    if (!w || now - w.start >= windowMs) {
      w = { start: now, count: 0 };
      this.windows.set(key, w);
    }
    if (w.count >= limit) {
      this.counters.rateLimited++;
      return false;
    }
    w.count++;
    if (this.windows.size > 50_000) this.pruneWindows(windowMs);
    return true;
  }

  private peek(key: string, limit: number, windowMs: number): boolean {
    const w = this.windows.get(key);
    return !w || this.now() - w.start >= windowMs || w.count < limit;
  }

  private pruneWindows(maxWindow: number): void {
    const now = this.now();
    for (const [k, w] of this.windows) if (now - w.start >= maxWindow) this.windows.delete(k);
  }

  prune(): void {
    const now = this.now();
    if (now - this.lastPrune < 10_000) return;
    this.lastPrune = now;
    for (const [code, e] of this.rooms) {
      if ((e.expiresAt !== null && e.expiresAt < now) || now - e.lastSeen > STALE_MS) {
        this.rooms.delete(code);
        this.storage?.deleteRoom(code);
      }
    }
    this.pruneWindows(Math.max(this.limits.createWindowMs, this.limits.lookupWindowMs, 3_600_000));
  }

  createRoom(ipKey: string): CreateRoomResult {
    this.prune();
    if (!this.hit(`create:${ipKey}`, this.limits.createPerWindow, this.limits.createWindowMs)) {
      return { ok: false, error: 'rate_limited' };
    }
    if (this.rooms.size >= this.limits.maxRooms) return { ok: false, error: 'server_full' };
    let code = '';
    for (let i = 0; i < 20; i++) {
      code = generateRoomCode(this.randomBytes);
      if (!this.rooms.has(code)) break;
    }
    if (this.rooms.has(code)) return { ok: false, error: 'server_full' };
    const now = this.now();
    const e: RoomIndexEntry = { code, summary: null, createdAt: now, lastSeen: now, expiresAt: now + EMPTY_ROOM_TTL_MS };
    this.rooms.set(code, e);
    this.counters.roomsCreated++;
    this.storage?.putRoom(e);
    this.storage?.putCounters(this.counters);
    return { ok: true, code };
  }

  lookup(code: string, ipKey: string): LookupResult {
    this.prune();
    const key = `lookup:${ipKey}`;
    // Bloqueado por demasiados fallos: se rechaza incluso si el código existe (anti-enumeración).
    if (!this.peek(key, this.limits.lookupFailPerWindow, this.limits.lookupWindowMs)) {
      this.counters.rateLimited++;
      return { status: 'rate_limited' };
    }
    const e = this.rooms.get(code);
    if (!e || (e.expiresAt !== null && e.expiresAt < this.now())) {
      this.hit(key, this.limits.lookupFailPerWindow, this.limits.lookupWindowMs);
      return { status: 'not_found' };
    }
    return { status: 'ok', summary: e.summary };
  }

  listPublic(limit: number): RoomSummary[] {
    this.prune();
    const out: RoomSummary[] = [];
    for (const e of this.rooms.values()) {
      const s = e.summary;
      if (!s || !s.isPublic || s.humans === 0) continue;
      out.push(s);
    }
    out.sort((a, b) => b.humans - a.humans || (a.phase === 'lobby' ? -1 : 1));
    return out.slice(0, Math.min(100, Math.max(1, limit)));
  }

  update(code: string, summary: RoomSummary, extra?: { messages?: number; matchEnded?: boolean }): void {
    const now = this.now();
    const e = this.rooms.get(code) ?? { code, summary: null, createdAt: now, lastSeen: now, expiresAt: null };
    const wasEmpty = e.summary === null || e.summary.humans === 0;
    e.summary = summary;
    e.lastSeen = now;
    if (summary.humans > 0) e.expiresAt = null;
    else if (!wasEmpty || e.expiresAt === null) e.expiresAt = now + EMPTY_ROOM_TTL_MS;
    this.rooms.set(code, e);
    if (extra?.messages) this.counters.messages += Math.max(0, Math.floor(extra.messages));
    if (extra?.matchEnded) this.counters.matchesPlayed++;
    const online = this.playersOnline();
    if (online > this.counters.peakPlayers) this.counters.peakPlayers = online;
    this.storage?.putRoom(e);
    this.storage?.putCounters(this.counters);
  }

  remove(code: string): void {
    if (this.rooms.delete(code)) this.storage?.deleteRoom(code);
  }

  presence(profileIds: string[]): Record<string, RoomPresence> {
    this.prune();
    const want = new Set(profileIds);
    const out: Record<string, RoomPresence> = {};
    const seen: Record<string, number> = {};
    for (const e of this.rooms.values()) {
      const s = e.summary;
      for (const id of s?.profileIds ?? []) {
        if (!s || !want.has(id) || (seen[id] ?? -1) >= e.lastSeen) continue;
        seen[id] = e.lastSeen;
        out[id] = {
          code: s.code, name: s.name, phase: s.phase, mapId: s.mapId, modeId: s.modeId,
          players: s.players, maxPlayers: s.maxPlayers, hasPassword: s.hasPassword,
        };
      }
    }
    return out;
  }

  exists(code: string): boolean {
    const e = this.rooms.get(code);
    return !!e && (e.expiresAt === null || e.expiresAt >= this.now());
  }

  playersOnline(): number {
    let n = 0;
    for (const e of this.rooms.values()) n += e.summary?.humans ?? 0;
    return n;
  }

  stats(): RegistryStats {
    this.prune();
    let pub = 0;
    for (const e of this.rooms.values()) if (e.summary?.isPublic) pub++;
    return {
      region: this.region,
      rooms: this.rooms.size,
      publicRooms: pub,
      playersOnline: this.playersOnline(),
      peakPlayers: this.counters.peakPlayers,
      roomsCreated: this.counters.roomsCreated,
      messages: this.counters.messages,
      matchesPlayed: this.counters.matchesPlayed,
      rateLimited: this.counters.rateLimited,
      since: this.counters.since,
    };
  }

  /** Adaptador asíncrono para usarlo en proceso (Node). */
  asApi(): RegistryApi {
    return {
      createRoom: async (ip) => this.createRoom(ip),
      lookup: async (code, ip) => this.lookup(code, ip),
      listPublic: async (limit) => this.listPublic(limit),
      update: async (code, s, extra) => this.update(code, s, extra),
      remove: async (code) => this.remove(code),
      rateLimit: async (key, limit, windowMs) => this.hit(key, limit, windowMs),
      stats: async () => this.stats(),
      presence: async (ids) => this.presence(ids),
      exists: async (code) => this.exists(code),
    };
  }
}
