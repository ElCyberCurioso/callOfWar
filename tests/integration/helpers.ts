/**
 * Utilidades de pruebas de integración: servidor Node real en puerto aleatorio + clientes `ws`.
 */
import WebSocket from 'ws';
import { DEFAULT_CLASSES } from '@zf/shared/content/classes';
import { DEFAULT_COSMETICS } from '@zf/shared/content/cosmetics';
import { PROTOCOL_VERSION } from '@zf/shared/constants/index';
import { SnapshotDecoder } from '@zf/shared/protocol/codec';
import type { C2S, S2C } from '@zf/shared/protocol/messages';
import type { CreateRoomResponse } from '@zf/shared/protocol/lobby';
import { createStubMatchSim, stubMap } from '@zf/shared/room/testing/stubMatchSim';
import type { SnapshotData } from '@zf/shared/types/game';
import { startNodeServer } from '../../server/src/node/server';
import type { NodeServerHandle, NodeServerOptions } from '../../server/src/node/server';

export const ORIGIN = 'http://localhost:5173';

export async function startTestServer(opts: NodeServerOptions = {}): Promise<NodeServerHandle> {
  return startNodeServer({
    port: 0,
    host: '127.0.0.1',
    allowedOrigins: [ORIGIN],
    dataFile: null,
    logLevel: 'error',
    // Mapa mínimo con spawns cercanos (la simulación de pruebas no usa geometría real).
    loadMap: async (id) => stubMap(id),
    // Por defecto la simulación de pruebas (determinista, con stubKill); real-match.test.ts usa la real.
    createMatchSim: createStubMatchSim,
    ...opts,
  });
}

export async function api<T = unknown>(
  srv: NodeServerHandle,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: T }> {
  const res = await fetch(`${srv.url}${path}`, {
    method,
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

export async function createRoom(srv: NodeServerHandle, body: Record<string, unknown> = {}): Promise<CreateRoomResponse> {
  const r = await api<CreateRoomResponse>(srv, 'POST', '/api/rooms', body);
  if (r.status !== 201) throw new Error(`create room failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

export function helloMsg(name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { t: 'hello', v: PROTOCOL_VERSION, name, level: 10, prestige: 0, cosmetics: DEFAULT_COSMETICS, loadout: DEFAULT_CLASSES[0], ...extra };
}

type Msg = S2C & Record<string, unknown>;

export class TestClient {
  readonly ws: WebSocket;
  readonly msgs: Msg[] = [];
  closeCode: number | null = null;
  closeReason = '';
  bytesIn = 0;
  readonly decoder = new SnapshotDecoder();
  readonly snapshots: SnapshotData[] = [];
  you = -1;
  reconnectToken = '';
  private waiters: Array<() => void> = [];
  private readonly opened: Promise<void>;

  constructor(url: string, origin: string | null = ORIGIN) {
    this.ws = new WebSocket(url, origin ? { headers: { origin } } : {});
    this.opened = new Promise((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', reject);
      this.ws.once('close', () => resolve());
    });
    this.ws.on('message', (data) => {
      const text = data.toString();
      this.bytesIn += Buffer.byteLength(text);
      const m = JSON.parse(text) as Msg;
      if (m.t === 'welcome') {
        this.you = m.you as number;
        this.reconnectToken = m.reconnectToken as string;
      }
      if (m.t === 's') {
        const snap = this.decoder.decode(m as never);
        if (snap) this.snapshots.push(snap);
      }
      if (m.t === 'start') this.decoder.reset();
      this.msgs.push(m);
      this.wake();
    });
    this.ws.on('close', (code, reason) => {
      this.closeCode = code;
      this.closeReason = reason.toString();
      this.wake();
    });
    this.ws.on('error', () => this.wake());
  }

  static async connect(srv: NodeServerHandle, code: string, origin: string | null = ORIGIN): Promise<TestClient> {
    const c = new TestClient(`${srv.wsBase}/ws/${code}`, origin);
    await c.opened;
    return c;
  }

  static async join(srv: NodeServerHandle, code: string, name: string, extra: Record<string, unknown> = {}): Promise<TestClient> {
    const c = await TestClient.connect(srv, code);
    c.send(helloMsg(name, extra));
    await c.waitFor((m) => m.t === 'welcome' || m.t === 'err');
    return c;
  }

  private wake(): void {
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f();
  }

  send(msg: C2S | Record<string, unknown>): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  sendRaw(text: string): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(text);
  }

  of<T extends S2C['t']>(t: T): Array<Extract<S2C, { t: T }>> {
    return this.msgs.filter((m) => m.t === t) as never;
  }

  last<T extends S2C['t']>(t: T): Extract<S2C, { t: T }> | undefined {
    const all = this.of(t);
    return all[all.length - 1];
  }

  /** Espera un mensaje que cumpla `pred` (a partir del índice `from`). */
  async waitFor(pred: (m: Msg) => boolean, timeoutMs = 8000, from = 0): Promise<Msg> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      for (let i = from; i < this.msgs.length; i++) if (pred(this.msgs[i]!)) return this.msgs[i]!;
      if (this.closeCode !== null) throw new Error(`socket closed (${this.closeCode} ${this.closeReason}) while waiting`);
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`timeout waiting for message; got: ${this.msgs.map((m) => m.t).join(',')}`);
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, left);
        this.waiters.push(() => {
          clearTimeout(t);
          resolve();
        });
      });
    }
  }

  waitType<T extends S2C['t']>(t: T, timeoutMs = 8000, from = 0): Promise<Extract<S2C, { t: T }>> {
    return this.waitFor((m) => m.t === t, timeoutMs, from) as never;
  }

  async waitClose(timeoutMs = 5000): Promise<number> {
    const deadline = Date.now() + timeoutMs;
    while (this.closeCode === null) {
      if (Date.now() > deadline) throw new Error('timeout waiting for close');
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 50);
        this.waiters.push(() => {
          clearTimeout(t);
          resolve();
        });
      });
    }
    return this.closeCode;
  }

  close(): void {
    try {
      this.ws.close(1000, 'bye');
    } catch {
      /* ignore */
    }
  }

  terminate(): void {
    this.ws.terminate();
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
