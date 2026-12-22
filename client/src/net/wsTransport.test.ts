import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CLASSES } from '@zf/shared/content/classes';
import { DEFAULT_COSMETICS } from '@zf/shared/content/cosmetics';
import type { C2S } from '@zf/shared/protocol/messages';
import { NetRoomSession, netRoomService } from './roomService';
import { backoffMs } from './transport';
import { WsTransport, roomWsUrl } from './wsTransport';

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  binaryType = '';
  sent: C2S[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { FakeSocket.all.push(this); }
  send(t: string): void { this.sent.push(JSON.parse(t) as C2S); }
  close(): void { this.readyState = 3; }
  open(): void { this.readyState = 1; this.onopen?.(); }
  recv(m: unknown): void { this.onmessage?.({ data: JSON.stringify(m) }); }
  drop(code: number): void { this.readyState = 3; this.onclose?.({ code, reason: '' }); }
}

const last = (): FakeSocket => FakeSocket.all[FakeSocket.all.length - 1]!;
const welcome = (token: string, resumed = false) => ({ t: 'welcome', you: 1, isAdmin: true, room: { code: 'ABC123', players: [] }, reconnectToken: token, resumed, serverTime: 0 });

function make(autoReconnect = true): { s: NetRoomSession; tr: WsTransport } {
  const tr = new WsTransport({ url: 'ws://x/ws/ABC123', autoReconnect, create: () => new FakeSocket() as unknown as WebSocket });
  const s = new NetRoomSession('ABC123', tr, { name: 'A', level: 1, prestige: 0, cosmetics: DEFAULT_COSMETICS, loadout: DEFAULT_CLASSES[0]!, weaponLevels: {} });
  return { s, tr };
}

describe('WsTransport + NetRoomSession', () => {
  beforeEach(() => { FakeSocket.all = []; vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('builds the room URL', () => { expect(roomWsUrl('ABC123', 'ws://localhost:8787/')).toBe('ws://localhost:8787/ws/ABC123'); });

  it('says hello, resolves on welcome and pings every 1–2 s feeding ClockSync', async () => {
    const { s } = make();
    const p = s.open();
    last().open();
    expect(last().sent[0]).toMatchObject({ t: 'hello', name: 'A' });
    last().recv(welcome('tok1'));
    await p;
    const c0 = performance.now();
    vi.advanceTimersByTime(4000);
    const pings = last().sent.filter((m) => m.t === 'ping');
    expect(pings.length).toBeGreaterThanOrEqual(3);
    // reloj del servidor = local + 5000, RTT 80
    for (let i = 0; i < 6; i++) {
      const c = performance.now();
      vi.advanceTimersByTime(80);
      last().recv({ t: 'pong', c, s: c + 40 + 5000 });
      vi.advanceTimersByTime(1000);
    }
    expect(performance.now()).toBeGreaterThan(c0);
    expect(Math.abs(s.serverNow() - (performance.now() + 5000))).toBeLessThan(2);
    expect(s.rttMs).toBeCloseTo(80, 0);
    s.leave();
  });

  it('reconnects with the newest token after a network drop', async () => {
    const { s } = make();
    const states: string[] = [];
    s.on('connection', (c) => states.push(c));
    const p = s.open();
    last().open(); last().recv(welcome('tok1')); await p;
    last().drop(1006);
    expect(states).toContain('reconnecting');
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.all.length).toBeGreaterThan(1);
    last().open();
    expect(last().sent[0]).toMatchObject({ t: 'hello', reconnectToken: 'tok1' });
    last().recv(welcome('tok2', true));
    last().drop(1006);
    vi.advanceTimersByTime(10_000);
    last().open();
    expect(last().sent[0]).toMatchObject({ t: 'hello', reconnectToken: 'tok2' });
    s.leave();
  });

  it('does not retry when the seat was taken by another tab (4411) or kicked', async () => {
    for (const code of [4411, 4403]) {
      FakeSocket.all = [];
      const { s } = make();
      const closed = vi.fn();
      s.on('closed', closed); s.on('kicked', closed);
      const p = s.open();
      last().open(); last().recv(welcome('t')); await p;
      last().drop(code);
      vi.advanceTimersByTime(30_000);
      expect(FakeSocket.all).toHaveLength(1);
      expect(closed).toHaveBeenCalledTimes(1);
    }
  });

  it('keeps the seat token per tab: a page reload (F5) resumes, leaving forgets it', async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
    vi.stubGlobal('WebSocket', class { constructor() { return new FakeSocket(); } });
    try {
      const join = { name: 'A', level: 1, prestige: 0, cosmetics: DEFAULT_COSMETICS, loadout: DEFAULT_CLASSES[0]!, weaponLevels: {} };
      const p1 = netRoomService.connect('ABC123', join);
      last().open();
      expect((last().sent[0] as { reconnectToken?: string }).reconnectToken).toBeUndefined();
      last().recv(welcome('tok1')); await p1;
      // F5: sesión nueva sin `leave`
      const p2 = netRoomService.connect('ABC123', join);
      last().open();
      expect(last().sent[0]).toMatchObject({ t: 'hello', reconnectToken: 'tok1' });
      last().recv(welcome('tok2', true));
      (await p2).leave();
      expect(mem.size).toBe(0);
    } finally { vi.unstubAllGlobals(); }
  });

  it('rejects open() with the server error code', async () => {
    const { s } = make();
    const p = s.open();
    last().open();
    last().recv({ t: 'err', code: 'room_not_found', msg: '' });
    last().drop(4404);
    await expect(p).rejects.toMatchObject({ code: 'room_not_found' });
  });

  it('buffers game events until the game screen subscribes', async () => {
    const { s } = make();
    const p = s.open();
    last().open(); last().recv(welcome('t')); await p;
    last().recv({ t: 'ev', evs: [{ e: 'announce', key: 'x' }] });
    const got: unknown[] = [];
    s.onGame('events', (e) => got.push(...e));
    await Promise.resolve();
    expect(got).toHaveLength(1);
    s.leave();
  });

  it('backoff grows and is bounded', () => {
    expect(backoffMs(0, 0.5)).toBeLessThan(backoffMs(4, 0.5));
    expect(backoffMs(50, 1)).toBeLessThanOrEqual(15_000);
  });
});
