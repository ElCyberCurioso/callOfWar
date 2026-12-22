/**
 * RoomService/RoomSession reales sobre cualquier transporte (WebSocket online o Worker offline).
 * Además del contrato de la UI (lobby, chat, host, votos…) expone el flujo de partida para GameScreen:
 * snapshots decodificados, eventos, marcador, plantilla, reloj sincronizado e inputs.
 */
import { PROTOCOL_VERSION } from '@zf/shared/constants/index';
import { ClockSync } from '@zf/shared/protocol/clock';
import { SnapshotDecoder } from '@zf/shared/protocol/codec';
import type { ErrorCode, HostAction, JoinRequest, LobbyState, StartableVote } from '@zf/shared/protocol/lobby';
import type { MarkerKind, MatchEndMsg, MatchStartMsg, RosterEntry, S2C } from '@zf/shared/protocol/messages';
import type { InputCmd } from '@zf/shared/sim/input';
import type { ClassLoadout, PlayerCosmetics } from '@zf/shared/types/content';
import type { GameAction, GameEvent, Scoreboard, SnapshotData } from '@zf/shared/types/game';
import type { Vec3 } from '@zf/shared/types/math';
import { Emitter } from '../core/emitter';
import { registerRoomService, type ChatChannel, type ConnectionState, type RoomService, type RoomSession, type RoomSessionEvents } from '../core/services';
import { getSettings, stateEvents } from '../core/state';
import { t, hasKey } from '../localization';
import { clearActiveSession, setActiveSession } from './active';
import type { Transport } from './transport';
import { WsTransport, roomWsUrl } from './wsTransport';

export type SpawnEvent = Extract<GameEvent, { e: 'spawn' }>;
export type RosterMsg = Extract<S2C, { t: 'roster' }>;

/** Flujo de partida (consumido por GameScreen). */
export interface GameStreamEvents {
  start: MatchStartMsg;
  snapshot: SnapshotData;
  events: GameEvent[];
  scoreboard: Scoreboard;
  roster: RosterMsg;
  end: MatchEndMsg;
  /** (Re)unión aceptada; con `resumed` la predicción debe esperar al primer snapshot. */
  welcome: { resumed: boolean };
}

const CLOSE_TO_ERROR: Record<number, ErrorCode | 'replaced'> = {
  4401: 'bad_password', 4403: 'kicked', 4404: 'room_not_found', 4409: 'room_full', 4410: 'room_closed',
  4411: 'replaced', 4423: 'in_progress_locked', 4426: 'version_mismatch', 4429: 'rate_limited', 4430: 'internal', 4500: 'internal',
};

export interface SessionOptions {
  offline?: boolean;
}

const PING_INTERVAL_MS = 1500;

/**
 * Token de reconexión de la plaza por sala, en `sessionStorage`: propio de la pestaña y sobrevive a F5,
 * así que recargar a mitad de partida recupera el mismo jugador (mientras dure la reserva del servidor).
 */
const seatToken = {
  key: (code: string): string => `zf.seat.${code}`,
  load(code: string): string | undefined {
    try {
      const v = JSON.parse(sessionStorage.getItem(this.key(code)) ?? 'null') as { token?: unknown } | null;
      return v && typeof v.token === 'string' ? v.token : undefined;
    } catch { return undefined; }
  },
  save(code: string, token: string): void { try { sessionStorage.setItem(this.key(code), JSON.stringify({ token })); } catch { /* sin almacenamiento */ } },
  clear(code: string): void { try { sessionStorage.removeItem(this.key(code)); } catch { /* sin almacenamiento */ } },
};

export class NetRoomSession implements RoomSession {
  you = 0;
  isAdmin = false;
  lobby!: LobbyState;
  readonly offline: boolean;
  readonly clock = new ClockSync();
  readonly game = new Emitter<GameStreamEvents>();
  /** Último `start` recibido (partida en curso o última jugada). */
  startMsg: MatchStartMsg | null = null;
  lastSnapshot: SnapshotData | null = null;
  scoreboard: Scoreboard | null = null;
  lastEnd: MatchEndMsg | null = null;
  /** Último evento `spawn` propio (armas efectivas para la predicción). */
  lastSpawn: SpawnEvent | null = null;
  readonly roster = new Map<number, RosterEntry>();
  /** Clase enviada al servidor (la predicción la usa al reaparecer). */
  loadout: ClassLoadout;
  /** Contadores de diagnóstico. */
  snapshotsIn = 0;
  lastSnapshotAt = 0;
  snapshotIntervalMs = 33;

  private readonly em = new Emitter<RoomSessionEvents>();
  private readonly decoder = new SnapshotDecoder();
  private token: string | null;
  private welcomed = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastResyncAt = 0;
  private rtt = 0;
  private left = false;
  private startDelivered = false;
  private bufferedEvents: GameEvent[] = [];
  private pendingConnect: { resolve: (s: NetRoomSession) => void; reject: (e: unknown) => void } | null = null;
  private lastErr: ErrorCode | null = null;
  private unsubSettings: (() => void) | null = null;

  constructor(readonly code: string, readonly transport: Transport, private join: JoinRequest, opts: SessionOptions = {}) {
    this.offline = opts.offline ?? false;
    this.loadout = join.loadout;
    this.token = join.reconnectToken ?? null;
    transport.onOpen = () => this.onOpen();
    transport.onMessage = (m) => this.onMessage(m);
    transport.onClose = (code, reason, willRetry) => this.onClose(code, reason, willRetry);
    transport.onState = () => this.em.emit('connection', this.connectionState());
    this.unsubSettings = stateEvents.on('settings', (s) => transport.setAutoReconnect(s.network.autoReconnect));
  }

  /** Abre el transporte y resuelve al recibir `welcome` (rechaza con `{code}`). */
  open(): Promise<NetRoomSession> {
    return new Promise((resolve, reject) => {
      this.pendingConnect = { resolve, reject };
      this.transport.connect();
    });
  }

  // ------------------------------------------------------------------ transporte
  private onOpen(): void {
    const hello = { t: 'hello' as const, v: PROTOCOL_VERSION, ...this.join };
    if (this.token) hello.reconnectToken = this.token;
    else delete hello.reconnectToken;
    if (this.welcomed) delete hello.password;
    hello.loadout = this.loadout;
    this.transport.send(hello);
    this.sendPing();
    if (!this.pingTimer) this.pingTimer = setInterval(() => this.sendPing(), PING_INTERVAL_MS);
  }

  private sendPing(): void {
    this.transport.send(this.rtt > 0 ? { t: 'ping', c: performance.now(), rtt: Math.round(this.rtt) } : { t: 'ping', c: performance.now() });
  }

  private onClose(code: number, reason: string, willRetry: boolean): void {
    if (willRetry) { this.em.emit('connection', 'reconnecting'); return; }
    this.stopPing();
    const err = this.lastErr ?? CLOSE_TO_ERROR[code];
    // Sala cerrada o plaza en otra pestaña: el token ya no sirve aquí. Tras una expulsión (4403) se conserva
    // a propósito: el servidor aplica el veto también por token.
    if (code >= 4400 && code < 4500 && code !== 4403) seatToken.clear(this.code);
    if (!this.welcomed && this.pendingConnect) {
      const p = this.pendingConnect;
      this.pendingConnect = null;
      p.reject(Object.assign(new Error(`room closed ${code} ${reason}`), { code: err ?? (code === 1006 ? 'network' : 'internal') }));
      return;
    }
    if (this.left) return;
    clearActiveSession(this);
    if (code === 4403) this.em.emit('kicked', { reason });
    else this.em.emit('closed', { reason: err ?? (reason || 'connection_lost') });
    this.em.emit('connection', 'closed');
  }

  private onMessage(m: S2C): void {
    switch (m.t) {
      case 'welcome': {
        this.you = m.you;
        this.isAdmin = m.isAdmin;
        this.lobby = m.room;
        this.token = m.reconnectToken;
        if (!this.offline) seatToken.save(this.code, m.reconnectToken);
        this.lastErr = null;
        this.decoder.reset();
        const first = !this.welcomed;
        this.welcomed = true;
        setActiveSession(this);
        this.game.emit('welcome', { resumed: m.resumed });
        if (first && this.pendingConnect) {
          const p = this.pendingConnect;
          this.pendingConnect = null;
          p.resolve(this);
        } else this.em.emit('lobby', this.lobby);
        this.em.emit('connection', this.connectionState());
        break;
      }
      case 'pong': {
        const s = this.clock.addSample(m.c, m.s, performance.now());
        if (s) this.rtt = this.clock.rtt;
        break;
      }
      case 'lobby':
        this.lobby = m.room;
        this.em.emit('lobby', m.room);
        break;
      case 'chat': {
        const channel: ChatChannel = m.system ? 'system' : m.ch === 'team' ? 'team' : 'lobby';
        const params = m.params?.kind ? { ...m.params, kind: t(`vote.${m.params.kind}`) } : m.params;
        const text = m.system && m.key && hasKey(`sys.${m.key}`) ? t(`sys.${m.key}`, params) : m.text;
        this.em.emit('chat', { from: m.from, name: m.name, text, channel, at: Date.now() });
        break;
      }
      case 'start': {
        this.startMsg = m;
        this.lastEnd = null;
        this.lastSnapshot = null;
        this.scoreboard = null;
        this.lastSpawn = null;
        this.bufferedEvents = [];
        this.decoder.reset();
        this.roster.clear();
        for (const r of m.roster) this.roster.set(r.id, r);
        this.game.emit('start', m);
        this.emitStart();
        break;
      }
      case 's': {
        const snap = this.decoder.decode(m);
        if (this.decoder.desynced) this.resync();
        const now = performance.now();
        if (this.lastSnapshotAt > 0) this.snapshotIntervalMs += (now - this.lastSnapshotAt - this.snapshotIntervalMs) * 0.1;
        this.lastSnapshotAt = now;
        this.snapshotsIn++;
        this.lastSnapshot = snap;
        this.game.emit('snapshot', snap);
        break;
      }
      case 'ev': {
        for (const ev of m.evs) if (ev.e === 'spawn' && ev.id === this.you) this.lastSpawn = ev;
        if (this.hasGameListener('events')) this.game.emit('events', m.evs);
        else {
          for (const ev of m.evs) this.bufferedEvents.push(ev);
          if (this.bufferedEvents.length > 256) this.bufferedEvents.splice(0, this.bufferedEvents.length - 256);
        }
        break;
      }
      case 'sb': {
        const { t: _t, ...sb } = m;
        void _t;
        this.scoreboard = sb as Scoreboard;
        this.game.emit('scoreboard', this.scoreboard);
        break;
      }
      case 'roster':
        for (const r of m.joined ?? []) this.roster.set(r.id, r);
        for (const r of m.updated ?? []) this.roster.set(r.id, r);
        for (const id of m.left ?? []) this.roster.delete(id);
        this.game.emit('roster', m);
        break;
      case 'end':
        this.lastEnd = m;
        this.game.emit('end', m);
        this.em.emit('end', { result: m.result });
        break;
      case 'err':
        this.lastErr = m.code;
        if (this.welcomed) this.em.emit('error', { code: m.code, message: m.msg });
        if (this.transport instanceof WsTransport && (m.code === 'room_not_found' || m.code === 'version_mismatch')) this.transport.noRetry = true;
        break;
      case 'kicked':
        this.lastErr = 'kicked';
        if (this.transport instanceof WsTransport) this.transport.noRetry = true;
        break;
      case 'closed':
        this.lastErr = (m.reason === 'replaced' ? 'replaced' : 'room_closed') as ErrorCode;
        if (this.transport instanceof WsTransport) this.transport.noRetry = true;
        break;
      case 'rtc':
        this.em.emit('rtc', { from: m.from, data: m.data });
        break;
    }
  }

  private hasGameListener(ev: keyof GameStreamEvents): boolean {
    return this.gameListeners[ev] > 0;
  }
  private readonly gameListeners: Record<keyof GameStreamEvents, number> = { start: 0, snapshot: 0, events: 0, scoreboard: 0, roster: 0, end: 0, welcome: 0 };

  /** Suscripción al flujo de partida; al suscribirse a `events` se vacía el búfer acumulado. */
  onGame<K extends keyof GameStreamEvents>(ev: K, cb: (v: GameStreamEvents[K]) => void): () => void {
    this.gameListeners[ev]++;
    const off = this.game.on(ev, cb);
    if (ev === 'events' && this.bufferedEvents.length) {
      const evs = this.bufferedEvents;
      this.bufferedEvents = [];
      queueMicrotask(() => (cb as (v: GameEvent[]) => void)(evs));
    }
    let done = false;
    return () => { if (!done) { done = true; this.gameListeners[ev]--; off(); } };
  }

  private emitStart(): void {
    if (!this.startMsg) return;
    this.startDelivered = this.startListeners > 0;
    this.em.emit('start', this.startMsg);
  }
  private startListeners = 0;

  // ------------------------------------------------------------------ RoomSession
  on<K extends keyof RoomSessionEvents>(event: K, cb: (v: RoomSessionEvents[K]) => void): () => void {
    const off = this.em.on(event, cb);
    if (event === 'start') {
      this.startListeners++;
      // Unión a mitad de partida: el `start` pudo llegar antes de que la UI se suscribiera.
      if (!this.startDelivered && this.startMsg && !this.lastEnd) {
        this.startDelivered = true;
        const m = this.startMsg;
        queueMicrotask(() => (cb as (v: unknown) => void)(m));
      }
      return () => { this.startListeners--; off(); };
    }
    return off;
  }
  hostAction(a: HostAction): void { this.transport.send({ t: 'host', action: a }); }
  setReady(ready: boolean): void { this.transport.send({ t: 'ready', ready }); }
  setTeam(team: number): void { this.transport.send({ t: 'team', team }); }
  chat(text: string, channel: ChatChannel): void {
    const tx = text.trim();
    if (!tx) return;
    this.transport.send({ t: 'chat', ch: channel === 'team' ? 'team' : 'all', text: tx });
  }
  vote(choice: number): void { this.transport.send({ t: 'vote', choice }); }
  startVote(kind: StartableVote, option?: string): void { this.transport.send(option === undefined ? { t: 'vote_start', kind } : { t: 'vote_start', kind, option }); }
  sendRtc(to: number, data: string): void { this.transport.send({ t: 'rtc', to, data }); }
  setLoadout(l: ClassLoadout): void {
    this.loadout = l;
    this.join = { ...this.join, loadout: l };
    this.transport.send({ t: 'loadout', loadout: l });
  }
  setCosmetics(c: PlayerCosmetics): void {
    this.join = { ...this.join, cosmetics: c };
    this.transport.send({ t: 'cosmetics', cosmetics: c });
  }
  leave(): void {
    if (this.left) return;
    this.left = true;
    clearActiveSession(this);
    if (!this.offline) seatToken.clear(this.code);
    this.transport.send({ t: 'leave' });
    this.stopPing();
    // Deja salir el `leave` antes de cerrar.
    setTimeout(() => this.transport.close(1000, 'left'), this.offline ? 0 : 60);
    this.unsubSettings?.();
    this.unsubSettings = null;
  }
  ping(): number { return Math.round(this.rtt); }
  connectionState(): ConnectionState {
    const s = this.transport.state;
    return s === 'idle' ? 'connecting' : s;
  }
  get hasLeft(): boolean { return this.left; }

  // ------------------------------------------------------------------ partida
  /** Reloj del servidor estimado (ms). */
  serverNow(clientNow: number = performance.now()): number {
    return this.clock.serverNow(clientNow);
  }
  get clockReady(): boolean { return this.clock.sampleCount > 0; }
  get rttMs(): number { return this.rtt; }
  get jitterMs(): number { return this.clock.jitter; }

  sendInputs(cmds: InputCmd[]): void { if (cmds.length) this.transport.send({ t: 'in', cmds }); }
  act(action: GameAction): void { this.transport.send({ t: 'act', action }); }
  marker(pos: Vec3, kind: MarkerKind): void { this.transport.send({ t: 'marker', pos, kind }); }
  quick(msg: number): void { this.transport.send({ t: 'quick', msg }); }
  spectate(target: number | null): void { this.transport.send({ t: 'spectate', target }); }
  /** Pide un snapshot completo (máx. 1/s). */
  resync(): void {
    const now = performance.now();
    if (now - this.lastResyncAt < 1000) return;
    this.lastResyncAt = now;
    this.transport.send({ t: 'resync' });
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }
}

/** RoomService online (WebSocket). */
export const netRoomService: RoomService = {
  async connect(code: string, join: JoinRequest): Promise<RoomSession> {
    const transport = new WsTransport({ url: roomWsUrl(code), autoReconnect: getSettings().network.autoReconnect });
    const s = new NetRoomSession(code, transport, { ...join, reconnectToken: join.reconnectToken ?? seatToken.load(code) });
    return s.open();
  },
};

export function registerNetRoomService(): void {
  registerRoomService(netRoomService);
}

export function isNetSession(s: RoomSession): s is NetRoomSession {
  return s instanceof NetRoomSession;
}
