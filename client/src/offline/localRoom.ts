/**
 * Sala local (entrenamiento sin conexión): RoomCore con un RoomHost del navegador y una única conexión
 * que habla el MISMO protocolo de texto que el WebSocket. Se ejecuta dentro de un Web Worker
 * (`roomWorker.ts`) o, como respaldo/pruebas, en el mismo hilo (`InProcessTransport`).
 *
 * Sin dependencias del DOM: lo usan el worker, el hilo principal y las pruebas de Node.
 */
import { LOBBY_COUNTDOWN_MS } from '@zf/shared/constants/index';
import { RoomCore } from '@zf/shared/room/RoomCore';
import { sha256Hex } from '@zf/shared/room/sha256';
import type { LogLevel, RoomConnection, RoomHost } from '@zf/shared/room/types';
import type { IMatchSim, MatchConfig } from '@zf/shared/types/game';
import type { MapDef } from '@zf/shared/types/map';

export const LOCAL_ROOM_CODE = 'LOCAL1';

export interface PreciseHandle { t: ReturnType<typeof setTimeout> | null; stopped: boolean }

/** setInterval con compensación de deriva (los temporizadores de 33,3 ms no son exactos en Windows). */
export function preciseInterval(fn: () => void, ms: number, clock: () => number): PreciseHandle {
  const h: PreciseHandle = { t: null, stopped: false };
  let next = clock() + ms;
  const loop = (): void => {
    if (h.stopped) return;
    fn();
    if (h.stopped) return;
    next += ms;
    const now = clock();
    // Periodos perdidos en un parón: no se recuperan. La simulación avanza por reloj; repetirlos duplicaría el tick.
    if (now > next) next = now + ms;
    h.t = setTimeout(loop, Math.max(0, next - now));
  };
  h.t = setTimeout(loop, ms);
  return h;
}

export interface LocalHostDeps {
  loadMap(id: string): Promise<MapDef>;
  createMatchSim(cfg: MatchConfig): IMatchSim;
  now?: () => number;
  log?: (level: LogLevel, msg: string, data?: unknown) => void;
  /**
   * Entrenamiento: la cuenta atrás del lobby (5 s) se acorta a `fastCountdownMs` cuando la arma el
   * propio mensaje `host start` (ver LocalRoom.message).
   */
  fastCountdownMs?: number;
}

/** Estado compartido host↔sala para acortar solo el temporizador de la cuenta atrás. */
export interface LocalHostControl { shortenCountdown: boolean }

function cryptoBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) c.getRandomValues(out);
  else for (let i = 0; i < n; i++) out[i] = (Math.random() * 256) | 0;
  return out;
}

async function sha256(text: string): Promise<string> {
  const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (subtle) {
    try {
      const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
      const b = new Uint8Array(buf);
      let s = '';
      for (let i = 0; i < b.length; i++) s += (b[i] as number).toString(16).padStart(2, '0');
      return s;
    } catch { /* contexto no seguro: JS puro */ }
  }
  return sha256Hex(text);
}

/** RoomHost del navegador: reloj real, temporizadores, crypto, mapas y MatchSim; sin persistencia. */
export function createLocalRoomHost(d: LocalHostDeps, ctl: LocalHostControl = { shortenCountdown: false }): RoomHost {
  const now = d.now ?? (() => Date.now());
  const fast = d.fastCountdownMs;
  const perf = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  return {
    region: 'local',
    now,
    perfNow: perf,
    setInterval: (fn, ms) => preciseInterval(fn, ms, perf),
    clearInterval: (h) => {
      const p = h as PreciseHandle | null;
      if (!p) return;
      p.stopped = true;
      if (p.t) clearTimeout(p.t);
    },
    setTimeout: (fn, ms) => setTimeout(fn, fast !== undefined && ctl.shortenCountdown && ms === LOBBY_COUNTDOWN_MS ? fast : ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    randomBytes: cryptoBytes,
    sha256,
    loadMap: (id) => d.loadMap(id),
    createMatchSim: (cfg) => d.createMatchSim(cfg),
    log: d.log ?? ((level, msg, data) => {
      if (level === 'error') console.error(`[local room] ${msg}`, data ?? '');
      else if (level === 'warn') console.warn(`[local room] ${msg}`, data ?? '');
    }),
  };
}

export interface LocalSink {
  send(text: string): void;
  close(code: number, reason: string): void;
}

/** Sala local con una conexión a la vez (el jugador); reabrir sustituye a la anterior. */
export class LocalRoom {
  readonly core: RoomCore;
  readonly host: RoomHost;
  private conn: (RoomConnection & { dead: boolean }) | null = null;
  private readonly ctl: LocalHostControl = { shortenCountdown: false };

  constructor(deps: LocalHostDeps, code = LOCAL_ROOM_CODE) {
    this.host = createLocalRoomHost(deps, this.ctl);
    this.core = new RoomCore(code, this.host, { maxPlayers: 12 });
  }

  open(sink: LocalSink): void {
    this.closeConn();
    const conn: RoomConnection & { dead: boolean } = {
      dead: false,
      remoteId: 'local',
      send: (text) => { if (!conn.dead) sink.send(text); },
      close: (code, reason) => {
        if (conn.dead) return;
        conn.dead = true;
        sink.close(code, reason);
      },
      bufferedAmount: () => 0,
    };
    this.conn = conn;
    this.core.handleOpen(conn);
  }

  message(text: string): void {
    if (!this.conn || this.conn.dead) return;
    this.ctl.shortenCountdown = text.includes('"host"') && text.includes('"start"');
    try { this.core.handleMessage(this.conn, text); } finally { this.ctl.shortenCountdown = false; }
  }

  closeConn(): void {
    const c = this.conn;
    this.conn = null;
    if (!c) return;
    c.dead = true;
    this.core.handleClose(c);
  }

  dispose(): void {
    this.closeConn();
    this.core.shutdown();
  }
}

// ---------------------------------------------------------------- protocolo hilo principal ↔ worker
export type ToWorker = { op: 'open' } | { op: 'msg'; text: string } | { op: 'close' } | { op: 'dispose' };
export type FromWorker = { op: 'ready' } | { op: 'msg'; text: string } | { op: 'close'; code: number; reason: string } | { op: 'error'; msg: string };
