/**
 * Durable Object de sala (una instancia por código). Usa la WebSocket Hibernation API:
 * - Los sockets se aceptan con `ctx.acceptWebSocket` y llevan un attachment {cid, remoteId, playerId}.
 * - El estado de lobby se serializa (debounce) en el almacenamiento del DO en cada cambio.
 * - Si el runtime hiberna/desaloja el objeto (solo puede ocurrir sin temporizadores pendientes, es
 *   decir: en lobby inactivo), el constructor restaura RoomCore y re-vincula los sockets vivos.
 * - Sala vacía: alarma a EMPTY_ROOM_TTL_MS → cierre, baja del registro y borrado del almacenamiento.
 * - Durante una partida el bucle de tick (setInterval) mantiene el objeto activo.
 */
import { DurableObject } from 'cloudflare:workers';
import { DEFAULT_TICK_HZ, EMPTY_ROOM_TTL_MS, MAX_TICK_HZ, MIN_TICK_HZ } from '@zf/shared/constants/index';
import { CloseCode } from '@zf/shared/protocol/messages';
import { RoomCore } from '@zf/shared/room/RoomCore';
import { clampEventPct } from '@zf/shared/room/events';
import type { RoomSerialized } from '@zf/shared/room/RoomCore';
import type { RoomConnection, RoomSummary } from '@zf/shared/room/types';
import type { RoomInitParams } from '../http/api';
import type { Env } from '../env';
import { D1Persistence } from '../persistence/D1Persistence';
import { createServerRoomHost } from './roomHost';

interface Attachment {
  cid: string;
  remoteId: string;
  playerId: number | null;
}

const STATE_KEY = 'room';
const SAVE_DEBOUNCE_MS = 400;

function tickHzFrom(env: Env): number {
  const n = Number(env.TICK_HZ ?? DEFAULT_TICK_HZ);
  return Number.isFinite(n) ? Math.min(MAX_TICK_HZ, Math.max(MIN_TICK_HZ, Math.round(n))) : DEFAULT_TICK_HZ;
}

export class RoomDO extends DurableObject<Env> {
  private core: RoomCore | null = null;
  private code: string | null = null;
  private readonly conns = new Map<string, RoomConnection>();
  private readonly byWs = new WeakMap<WebSocket, RoomConnection>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private cidCounter = 0;
  private pendingMessages = 0;
  private persistence: D1Persistence | null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.persistence = env.DB ? new D1Persistence(env.DB) : null;
    ctx.blockConcurrencyWhile(async () => {
      const data = await ctx.storage.get<RoomSerialized>(STATE_KEY);
      if (!data) return;
      this.code = data.code;
      this.core = RoomCore.restore(data, this.makeHost(data.code), { tickHz: tickHzFrom(env), eventXpPct: clampEventPct(env.EVENT_XP_BONUS) });
      // Re-vincula los sockets que siguieron abiertos durante la hibernación.
      for (const ws of ctx.getWebSockets()) {
        const att = ws.deserializeAttachment() as Attachment | null;
        if (!att) {
          ws.close(CloseCode.INTERNAL, 'lost state');
          continue;
        }
        const conn = this.makeConn(ws, att);
        if (att.playerId === null) this.core.handleOpen(conn);
        else if (!this.core.reattach(conn, att.playerId)) ws.close(CloseCode.ROOM_CLOSED, 'session lost');
      }
    });
  }

  // ------------------------------------------------------------------ RPC (desde el Worker)

  /** Inicializa la sala recién creada. Idempotente si ya existía. */
  async init(p: RoomInitParams): Promise<RoomSummary> {
    if (this.core) return this.core.getSummary();
    this.code = p.code;
    const core = new RoomCore(p.code, this.makeHost(p.code), {
      adminTokenHash: p.adminTokenHash,
      tickHz: tickHzFrom(this.env),
      tournament: p.tournament,
      eventXpPct: clampEventPct(this.env.EVENT_XP_BONUS),
    });
    this.core = core;
    await core.configure({ name: p.name, isPublic: p.isPublic, password: p.password ?? null, settings: p.settings });
    await this.saveNow();
    await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS);
    return core.getSummary();
  }

  async summary(): Promise<RoomSummary | null> {
    return this.core?.getSummary() ?? null;
  }

  // ------------------------------------------------------------------ WebSocket

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const remoteId = request.headers.get('x-zf-ip') ?? 'unknown';
    if (!this.core || this.core.isClosed()) {
      server.accept();
      server.send(JSON.stringify({ t: 'err', code: 'room_not_found', msg: 'room not found' }));
      server.close(CloseCode.NOT_FOUND, 'room not found');
      return new Response(null, { status: 101, webSocket: client });
    }
    const att: Attachment = { cid: `${Date.now().toString(36)}-${(this.cidCounter++).toString(36)}`, remoteId, playerId: null };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(att);
    const conn = this.makeConn(server, att);
    this.core.handleOpen(conn);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const conn = this.connOf(ws);
    if (!conn || !this.core) {
      ws.close(CloseCode.INTERNAL, 'unknown connection');
      return;
    }
    this.pendingMessages++;
    this.core.handleMessage(conn, message);
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.onSocketGone(ws);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      /* ya cerrado */
    }
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.onSocketGone(ws);
  }

  // ------------------------------------------------------------------ alarma: sala vacía

  override async alarm(): Promise<void> {
    const core = this.core;
    if (!core) {
      await this.ctx.storage.deleteAll();
      return;
    }
    if (core.isClosed() || core.isEmpty()) {
      core.close('expired');
      await this.destroy();
    }
  }

  // ------------------------------------------------------------------ internos

  private onSocketGone(ws: WebSocket): void {
    const conn = this.connOf(ws);
    if (!conn) return;
    const att = ws.deserializeAttachment() as Attachment | null;
    if (att) this.conns.delete(att.cid);
    this.core?.handleClose(conn);
  }

  private connOf(ws: WebSocket): RoomConnection | null {
    const cached = this.byWs.get(ws);
    if (cached) return cached;
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att) return null;
    const conn = this.conns.get(att.cid) ?? null;
    if (conn) this.byWs.set(ws, conn);
    return conn;
  }

  private makeConn(ws: WebSocket, att: Attachment): RoomConnection {
    const conn: RoomConnection = {
      remoteId: att.remoteId,
      send: (text) => {
        try {
          ws.send(text);
        } catch {
          /* socket cerrado */
        }
      },
      close: (code, reason) => {
        try {
          ws.close(code, reason.slice(0, 120));
        } catch {
          /* ignore */
        }
      },
      onJoined: (playerId) => {
        att.playerId = playerId;
        try {
          ws.serializeAttachment(att);
        } catch {
          /* ignore */
        }
      },
    };
    this.conns.set(att.cid, conn);
    this.byWs.set(ws, conn);
    return conn;
  }

  private registry() {
    return this.env.REGISTRY.get(this.env.REGISTRY.idFromName('global'));
  }

  private makeHost(code: string) {
    return createServerRoomHost({
      code,
      region: this.env.REGION ?? 'cf',
      persistence: this.persistence,
      logLevel: 'warn',
      onSummary: (s) => {
        const messages = this.pendingMessages;
        this.pendingMessages = 0;
        this.ctx.waitUntil(this.registry().update(code, s, { messages }).catch((e: unknown) => console.warn('registry update failed', e)));
      },
      onMatchEnded: () => {
        const s = this.core?.getSummary();
        if (s) this.ctx.waitUntil(this.registry().update(code, s, { matchEnded: true }).catch(() => undefined));
      },
      onStateChange: () => this.scheduleSave(),
      onEmpty: () => {
        this.ctx.waitUntil(this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS));
      },
      onClosed: () => {
        this.ctx.waitUntil(this.destroy());
      },
    });
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.ctx.waitUntil(this.saveNow());
    }, SAVE_DEBOUNCE_MS);
  }

  private async saveNow(): Promise<void> {
    if (!this.core || this.core.isClosed()) return;
    await this.ctx.storage.put(STATE_KEY, this.core.serialize());
  }

  private async destroy(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const code = this.code;
    this.core?.shutdown();
    this.core = null;
    this.conns.clear();
    try {
      if (code) await this.registry().remove(code);
    } catch (e) {
      console.warn('registry remove failed', e);
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
