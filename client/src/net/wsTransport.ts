/**
 * WebSocket hacia `${wsUrl}/ws/:code` con reconexión automática (backoff) mientras dure la plaza
 * reservada del servidor (RECONNECT_GRACE_MS). La sesión reenvía `hello` (con el token de
 * reconexión más reciente) en cada `onOpen`.
 */
import { RECONNECT_GRACE_MS } from '@zf/shared/constants/index';
import type { C2S } from '@zf/shared/protocol/messages';
import { config } from '../core/config';
import { NO_RETRY_CODES, backoffMs, createStats, frameToText, parseS2C, textBytes, type Transport, type TransportState, type TransportStats } from './transport';

export function roomWsUrl(code: string, base: string = config.wsUrl): string {
  const b = base.replace(/\/+$/, '');
  return `${b}/ws/${encodeURIComponent(code)}`;
}

export interface WsTransportOptions {
  url: string;
  autoReconnect: boolean;
  /** Ventana máxima de reintentos (ms). */
  retryWindowMs?: number;
  /** Fábrica (pruebas). */
  create?: (url: string) => WebSocket;
}

export class WsTransport implements Transport {
  readonly kind = 'ws' as const;
  readonly stats: TransportStats = createStats();
  onOpen: (() => void) | null = null;
  onMessage: Transport['onMessage'] = null;
  onClose: Transport['onClose'] = null;
  onState: ((s: TransportState) => void) | null = null;
  private ws: WebSocket | null = null;
  private st: TransportState = 'idle';
  private auto: boolean;
  private attempt = 0;
  private lostAt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  /** Bloquea reintentos (p. ej. tras un `err` definitivo del servidor). */
  noRetry = false;

  constructor(private readonly o: WsTransportOptions) {
    this.auto = o.autoReconnect;
  }

  get state(): TransportState { return this.st; }

  private setState(s: TransportState): void {
    if (this.st === s) return;
    this.st = s;
    this.onState?.(s);
  }

  setAutoReconnect(on: boolean): void { this.auto = on; }

  connect(): void {
    if (this.closedByUser) return;
    this.setState(this.attempt === 0 ? 'connecting' : 'reconnecting');
    let ws: WebSocket;
    try {
      ws = this.o.create ? this.o.create(this.o.url) : new WebSocket(this.o.url);
    } catch (e) {
      console.warn('[ws] no se pudo abrir', e);
      this.handleClose(1006, 'open failed');
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.lostAt = 0;
      this.setState('open');
      this.onOpen?.();
    };
    ws.onmessage = (ev: MessageEvent) => {
      if (this.ws !== ws) return;
      const text = frameToText(ev.data);
      if (text === null) return;
      const bytes = textBytes(text);
      this.stats.bytesIn += bytes;
      this.stats.msgsIn++;
      const msg = parseS2C(text);
      if (msg) this.onMessage?.(msg, bytes);
    };
    ws.onclose = (ev: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.handleClose(ev.code, ev.reason);
    };
    ws.onerror = () => { /* onclose llega a continuación */ };
  }

  private handleClose(code: number, reason: string): void {
    if (this.closedByUser) { this.setState('closed'); return; }
    const now = Date.now();
    if (this.lostAt === 0) this.lostAt = now;
    const window = this.o.retryWindowMs ?? RECONNECT_GRACE_MS;
    const retry = this.auto && !this.noRetry && !NO_RETRY_CODES.has(code) && now - this.lostAt < window;
    this.onClose?.(code, reason, retry);
    if (!retry) { this.setState('closed'); return; }
    this.setState('reconnecting');
    const delay = backoffMs(this.attempt++);
    this.retryTimer = setTimeout(() => { this.retryTimer = null; this.connect(); }, delay);
  }

  send(msg: C2S): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return;
    const text = JSON.stringify(msg);
    try {
      ws.send(text);
      this.stats.bytesOut += textBytes(text);
      this.stats.msgsOut++;
    } catch { /* socket cerrándose */ }
  }

  close(code = 1000, reason = 'bye'): void {
    this.closedByUser = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try { ws.close(code, reason); } catch { /* ignorado */ }
    }
    this.setState('closed');
  }
}
