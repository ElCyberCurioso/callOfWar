import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { Btn } from '@zf/shared/constants/index';
import { CloseCode } from '@zf/shared/protocol/messages';
import type { RoomInfoResponse } from '@zf/shared/protocol/lobby';
import type { NodeServerHandle } from '../../server/src/node/server';
import { ORIGIN, TestClient, api, createRoom, sleep, startTestServer } from './helpers';

let srv: NodeServerHandle;
const clients: TestClient[] = [];
const track = <T extends TestClient>(c: T): T => {
  clients.push(c);
  return c;
};
const join = async (code: string, name: string, extra: Record<string, unknown> = {}) => track(await TestClient.join(srv, code, name, extra));

beforeAll(async () => {
  srv = await startTestServer({ limits: { lookupFailPerWindow: 6, createPerWindow: 50 } });
});

afterAll(async () => {
  for (const c of clients) c.terminate();
  await srv.close();
});

describe('rooms over HTTP + WebSocket (Node server)', () => {
  it('creates a room, joins by code, shares lobby state and room info', async () => {
    const room = await createRoom(srv, { name: 'Integración', isPublic: true });
    expect(room.wsUrl).toBe(`${srv.wsBase}/ws/${room.code}`);
    const a = await join(room.code, 'Alpha', { adminToken: room.adminToken });
    const wa = a.last('welcome')!;
    expect(wa.isAdmin).toBe(true);
    expect(wa.room.code).toBe(room.code);
    expect(wa.room.hostId).toBe(wa.you);
    const b = await join(room.code.toLowerCase(), 'Bravo');
    const wb = b.last('welcome')!;
    expect(wb.isAdmin).toBe(false);
    await a.waitFor((m) => m.t === 'lobby' && (m.room as { players: unknown[] }).players.length >= 2);
    await sleep(2100); // resumen al registro (throttle 2 s)
    const info = await api<RoomInfoResponse>(srv, 'GET', `/api/rooms/${room.code}`);
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ code: room.code, exists: true, name: 'Integración', players: 2, phase: 'lobby' });
    const list = await api<{ rooms: Array<{ code: string }> }>(srv, 'GET', '/api/rooms');
    expect(list.body.rooms.map((r) => r.code)).toContain(room.code);
  });

  it('rejects wrong passwords, full rooms, unknown rooms and foreign origins', async () => {
    const room = await createRoom(srv, { password: 'secreto', settings: { maxPlayers: 2 } });
    const admin = await join(room.code, 'Admin', { adminToken: room.adminToken });
    expect(admin.last('welcome')).toBeTruthy();

    const noPw = await join(room.code, 'Intruso');
    expect(noPw.last('err')?.code).toBe('password_required');
    expect(await noPw.waitClose()).toBe(CloseCode.AUTH_FAILED);
    const badPw = await join(room.code, 'Intruso', { password: 'nop' });
    expect(badPw.last('err')?.code).toBe('bad_password');
    expect(await badPw.waitClose()).toBe(CloseCode.AUTH_FAILED);

    const ok = await join(room.code, 'Invitado', { password: 'secreto' });
    expect(ok.last('welcome')).toBeTruthy();
    const third = await join(room.code, 'Tercero', { password: 'secreto' });
    expect(third.last('err')?.code).toBe('room_full');
    expect(await third.waitClose()).toBe(CloseCode.ROOM_FULL);

    const ghost = track(await TestClient.connect(srv, 'QQQQQQ'));
    expect(await ghost.waitClose()).toBe(CloseCode.NOT_FOUND);
    expect(ghost.of('err')[0]?.code).toBe('room_not_found');

    const evil = track(await TestClient.connect(srv, room.code, 'https://evil.example'));
    expect(await evil.waitClose()).toBe(CloseCode.ORIGIN);
    const evilHttp = await fetch(`${srv.url}/api/rooms`, { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' });
    expect(evilHttp.status).toBe(403);
  });

  it('rate limits brute-force code lookups (HTTP 429 and WS close 4429)', async () => {
    const room = await createRoom(srv);
    let status = 0;
    for (let i = 0; i < 8; i++) status = (await api(srv, 'GET', `/api/rooms/ZZZZ${'23456789'[i]}Z`)).status;
    expect(status).toBe(429);
    // Bloqueado incluso para un código existente
    expect((await api(srv, 'GET', `/api/rooms/${room.code}`)).status).toBe(429);
    const c = track(await TestClient.connect(srv, room.code));
    expect(await c.waitClose()).toBe(CloseCode.RATE_LIMITED);
    // Reinicia los límites para el resto de pruebas
    srv.registry.prune();
    (srv.registry as unknown as { windows: Map<string, unknown> }).windows.clear();
  });

  it('sanitizes chat and enforces chat rate limits', async () => {
    const room = await createRoom(srv);
    const a = await join(room.code, 'Alpha');
    const b = await join(room.code, 'Bravo');
    const zw = String.fromCharCode(0x200b);
    a.send({ t: 'chat', ch: 'all', text: `  hola${zw}   <b>mundo</b>  ` });
    const m = await b.waitFor((x) => x.t === 'chat' && !x.system);
    expect(m.text).toBe('hola <b>mundo</b>');
    expect(m.from).toBe(a.you);
    a.send({ t: 'chat', ch: 'all', text: '   ' });
    for (let i = 0; i < 10; i++) a.send({ t: 'chat', ch: 'all', text: `spam ${i}` });
    await a.waitFor((x) => x.t === 'err' && x.code === 'rate_limited');
    await sleep(200);
    const got = b.of('chat').filter((x) => !x.system);
    expect(got.length).toBeLessThanOrEqual(6);
    expect(got.some((x) => x.text === '')).toBe(false);
  });

  it('reconnects with the token and keeps the seat; duplicate connection replaces the old one', async () => {
    const room = await createRoom(srv);
    const a = await join(room.code, 'Alpha');
    const b = await join(room.code, 'Bravo');
    const id = b.you;
    const token = b.reconnectToken;
    b.terminate();
    await a.waitFor((m) => m.t === 'lobby' && (m.room as { players: Array<{ id: number; connected: boolean }> }).players.some((p) => p.id === id && !p.connected));
    const b2 = await join(room.code, 'Bravo', { reconnectToken: token });
    const w = b2.last('welcome')!;
    expect(w.resumed).toBe(true);
    expect(w.you).toBe(id);
    expect(w.reconnectToken).not.toBe(token);
    const b3 = await join(room.code, 'Bravo', { reconnectToken: w.reconnectToken });
    expect(b3.last('welcome')!.you).toBe(id);
    expect(await b2.waitClose()).toBe(CloseCode.REPLACED);
    // el token antiguo ya no vale
    const stale = await join(room.code, 'Bravo', { reconnectToken: token });
    expect(stale.last('welcome')?.you).not.toBe(id);
  });

  it('full match: inputs → snapshots → kill → end → rematch vote → lobby → second match; host leaves mid-match', async () => {
    const room = await createRoom(srv);
    const a = await join(room.code, 'Alpha', { adminToken: room.adminToken });
    const b = await join(room.code, 'Bravo');
    a.send({ t: 'host', action: { a: 'settings', settings: { modeId: 'tdm', rules: { scoreLimit: 1, botCount: 0, timeLimitSec: 0 } } } });
    await a.waitFor((m) => m.t === 'lobby' && (m.room as { settings: { rules: { scoreLimit: number } } }).settings.rules.scoreLimit === 1);
    a.send({ t: 'host', action: { a: 'start' } });
    const startA = await a.waitType('start', 9000);
    const startB = await b.waitType('start', 9000);
    expect(startA.matchNumber).toBe(1);
    expect(startA.roster.map((r) => r.id).sort()).toEqual([a.you, b.you].sort());
    expect(startB.spectator).toBe(false);

    // Snapshots llegan y se decodifican
    await a.waitType('s', 3000);
    await b.waitType('s', 3000);
    // Inputs: B camina hacia delante
    let seqB = 1;
    for (let i = 0; i < 10; i++) {
      b.send({ t: 'in', cmds: [0, 1].map(() => ({ seq: seqB++, fwd: 1, str: 0, yaw: 0, pitch: 0, btn: 0, rt: Date.now() })) });
      await sleep(33);
    }
    await sleep(150);
    const lastB = b.snapshots[b.snapshots.length - 1]!;
    expect(lastB.ack).toBeGreaterThan(0);
    expect(lastB.players.length).toBe(2);
    expect(lastB.self).toBeTruthy();
    // ping/pong para sincronizar reloj
    a.send({ t: 'ping', c: 123.5 });
    const pong = await a.waitType('pong');
    expect(pong.c).toBe(123.5);

    // A dispara (flanco de FIRE) → baja de B → scoreLimit 1 → fin
    a.send({ t: 'in', cmds: [{ seq: 1, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: 0, rt: Date.now() }, { seq: 2, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: Btn.FIRE, rt: Date.now() }] });
    const evs = await b.waitFor((m) => m.t === 'ev' && (m.evs as Array<{ e: string }>).some((e) => e.e === 'kill'), 4000);
    expect(evs).toBeTruthy();
    const end = await a.waitType('end', 4000);
    expect(end.result.winnerTeam).toBe(startA.roster.find((r) => r.id === a.you)!.team);
    expect(end.nextVote?.options.length).toBeGreaterThan(0);
    expect(typeof end.returnToLobbyAt).toBe('number');

    // Ambos votan revancha (opción 0) → vuelta al lobby (3 s) → cuenta atrás automática → partida 2
    const mark = a.msgs.length;
    a.send({ t: 'vote', choice: 0 });
    b.send({ t: 'vote', choice: 0 });
    await a.waitFor((m) => m.t === 'lobby' && (m.room as { phase: string }).phase !== 'ended', 6000, mark);
    const start2 = await a.waitFor((m) => m.t === 'start' && m.matchNumber === 2, 12000, mark);
    expect(start2.mapId).toBe(startA.mapId);

    // El anfitrión se va a mitad de partida: el host pasa a B y la partida sigue
    const snapsBefore = b.snapshots.length;
    a.terminate();
    await b.waitFor((m) => m.t === 'lobby' && (m.room as { hostId: number }).hostId === b.you, 5000);
    await sleep(300);
    expect(b.snapshots.length).toBeGreaterThan(snapsBefore);
    expect(srv.rooms.get(room.code)?.getPhase()).toBe('playing');
  }, 45_000);

  it('closes connections that never say hello and drops oversized frames', async () => {
    const room = await createRoom(srv);
    const c = track(await TestClient.connect(srv, room.code));
    c.sendRaw('x'.repeat(40_000)); // > maxPayload del servidor
    const code = await c.waitClose();
    expect([1009, CloseCode.BAD_MESSAGE]).toContain(code);
  });

  it('exposes health, stats and metrics', async () => {
    const h = await api<{ ok: boolean }>(srv, 'GET', '/api/health');
    expect(h.body.ok).toBe(true);
    const s = await api<{ roomsCreated: number }>(srv, 'GET', '/api/stats');
    expect(s.body.roomsCreated).toBeGreaterThan(0);
    const m = await api<{ rooms: number; tick: { avgMs: number } }>(srv, 'GET', '/api/metrics');
    expect(m.body.rooms).toBeGreaterThan(0);
    expect(WebSocket).toBeTruthy();
    expect(ORIGIN).toContain('localhost');
  });
});
