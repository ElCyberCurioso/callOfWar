import { describe, expect, it } from 'vitest';
import type { RoomSummary } from '@zf/shared/room/types';
import { MemoryPersistence } from '../persistence/MemoryPersistence';
import { RegistryCore } from '../registry/RegistryCore';
import { handleApi } from './api';
import type { ApiDeps, RoomInitParams } from './api';
import { cryptoRandomBytes } from './util';

const ORIGIN = 'http://localhost:5173';

function summary(code: string, extra: Partial<RoomSummary> = {}): RoomSummary {
  return {
    code, name: `Sala ${code}`, players: 0, maxPlayers: 12, phase: 'lobby', mapId: 'foundry', modeId: 'tdm',
    hasPassword: false, region: 'test', humans: 0, isPublic: false, allowJoinInProgress: true, ...extra,
  };
}

function setup(limits: Partial<RegistryCore['limits']> = {}) {
  let now = 1_000_000;
  const registry = new RegistryCore(() => now, cryptoRandomBytes, 'test', {
    maxRooms: 5, createPerWindow: 3, createWindowMs: 60_000, lookupFailPerWindow: 4, lookupWindowMs: 60_000, ...limits,
  });
  const inits: RoomInitParams[] = [];
  const persistence = new MemoryPersistence();
  const deps: ApiDeps = {
    region: 'test',
    allowedOrigins: [ORIGIN],
    persistence,
    registry: registry.asApi(),
    rooms: {
      async init(p) {
        inits.push(p);
        return summary(p.code, { name: p.name ?? `Sala ${p.code}`, isPublic: !!p.isPublic, hasPassword: !!p.password });
      },
    },
    randomBytes: cryptoRandomBytes,
    now: () => now,
  };
  const call = (method: string, path: string, opts: { body?: unknown; headers?: Record<string, string>; ip?: string; raw?: string } = {}) =>
    handleApi(
      new Request(`http://localhost:8787${path}`, {
        method,
        headers: { origin: ORIGIN, 'content-type': 'application/json', ...opts.headers },
        body: opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
      }),
      deps,
      opts.ip ?? 'ip1',
    );
  return { registry, inits, persistence, deps, call, advance: (ms: number) => (now += ms) };
}

describe('HTTP API', () => {
  it('health, CORS and origin enforcement', async () => {
    const { call, deps } = setup();
    const h = await call('GET', '/api/health');
    expect(h.status).toBe(200);
    expect(h.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(await h.json()).toMatchObject({ ok: true, region: 'test' });
    const pre = await call('OPTIONS', '/api/rooms');
    expect(pre.status).toBe(204);
    const bad = await handleApi(new Request('http://x/api/health', { headers: { origin: 'https://evil.example' } }), deps, 'ip');
    expect(bad.status).toBe(403);
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
    expect((await call('GET', '/api/nope')).status).toBe(404);
  });

  it('creates rooms, validates input, rate limits creation and lookups', async () => {
    const { call, inits } = setup();
    const r = await call('POST', '/api/rooms', { body: { name: 'Mi sala', isPublic: true, password: 'pw', settings: { modeId: 'ffa' } } });
    expect(r.status).toBe(201);
    const body = (await r.json()) as { code: string; adminToken: string; wsUrl: string };
    expect(body.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(body.adminToken.length).toBeGreaterThanOrEqual(32);
    expect(body.wsUrl).toBe(`ws://localhost:8787/ws/${body.code}`);
    expect(inits[0]).toMatchObject({ code: body.code, name: 'Mi sala', isPublic: true, password: 'pw', settings: { modeId: 'ffa' } });
    expect(inits[0]!.adminTokenHash).toMatch(/^[0-9a-f]{64}$/);

    const info = await call('GET', `/api/rooms/${body.code.toLowerCase()}`);
    expect(info.status).toBe(200);
    expect(await info.json()).toMatchObject({ code: body.code, exists: true, hasPassword: true, name: 'Mi sala' });

    expect((await call('POST', '/api/rooms', { body: { isPublic: 'yes' } })).status).toBe(400);
    expect((await call('POST', '/api/rooms', { body: { settings: { modeId: 'nope' } } })).status).toBe(400);
    expect((await call('POST', '/api/rooms', { raw: '{bad' })).status).toBe(400);
    expect((await call('POST', '/api/rooms', { body: {} })).status).toBe(201);
    expect((await call('POST', '/api/rooms', { body: {} })).status).toBe(201);
    expect((await call('POST', '/api/rooms', { body: {} })).status).toBe(429); // 3 por ventana

    // Búsquedas fallidas → 429 (también para códigos existentes una vez bloqueado)
    for (let i = 0; i < 4; i++) expect((await call('GET', `/api/rooms/ZZZZZ${i + 2}`, { ip: 'scanner' })).status).toBe(404);
    expect((await call('GET', '/api/rooms/ZZZZZ9', { ip: 'scanner' })).status).toBe(429);
    expect((await call('GET', `/api/rooms/${body.code}`, { ip: 'scanner' })).status).toBe(429);
    expect((await call('GET', `/api/rooms/${body.code}`, { ip: 'other' })).status).toBe(200);
  });

  it('enforces MAX_ROOMS and lists only public rooms with humans', async () => {
    const { call, registry } = setup({ createPerWindow: 100 });
    const codes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await call('POST', '/api/rooms', { body: { isPublic: i % 2 === 0 } });
      codes.push(((await r.json()) as { code: string }).code);
    }
    expect((await call('POST', '/api/rooms', { body: {} })).status).toBe(503);
    registry.update(codes[0]!, summary(codes[0]!, { isPublic: true, humans: 3, players: 3 }));
    registry.update(codes[1]!, summary(codes[1]!, { isPublic: false, humans: 2, players: 2 }));
    const list = (await (await call('GET', '/api/rooms')).json()) as { rooms: Array<{ code: string }> };
    expect(list.rooms.map((x) => x.code)).toEqual([codes[0]]);
    const stats = (await (await call('GET', '/api/stats')).json()) as { rooms: number; playersOnline: number };
    expect(stats).toMatchObject({ rooms: 5, playersOnline: 5 });
  });

  it('profiles, sync with bearer auth, leaderboard and friends', async () => {
    const { call } = setup();
    const a = (await (await call('POST', '/api/profiles', { body: { name: 'Alpha' } })).json()) as { id: string; token: string; name: string };
    const b = (await (await call('POST', '/api/profiles', { body: {} })).json()) as { id: string; token: string; name: string };
    expect(a.name).toBe('Alpha');
    expect(b.name).toMatch(/^Soldado-/);
    expect((await call('GET', `/api/profiles/${a.id}`)).status).toBe(200);
    expect((await call('GET', '/api/profiles/doesnotexist0000')).status).toBe(404);

    const auth = { authorization: `Bearer ${a.token}` };
    expect((await call('GET', `/api/profiles/${a.id}/sync`)).status).toBe(401);
    expect((await call('GET', `/api/profiles/${a.id}/sync`, { headers: { authorization: `Bearer ${b.token}` } })).status).toBe(401);
    expect(await (await call('GET', `/api/profiles/${a.id}/sync`, { headers: auth })).json()).toEqual({ data: null, updatedAt: 0 });
    expect((await call('PUT', `/api/profiles/${a.id}/sync`, { headers: auth, body: { loadouts: [1, 2, 3] } })).status).toBe(200);
    expect(await (await call('GET', `/api/profiles/${a.id}/sync`, { headers: auth })).json()).toMatchObject({ data: { loadouts: [1, 2, 3] } });
    expect((await call('PUT', `/api/profiles/${a.id}/sync`, { headers: auth, raw: JSON.stringify({ x: 'y'.repeat(70_000) }) })).status).toBe(413);
    expect((await call('PUT', `/api/profiles/${a.id}/sync`, { headers: auth, raw: '"str"' })).status).toBe(400);

    expect((await call('GET', '/api/leaderboard?metric=bogus')).status).toBe(400);
    const lb = (await (await call('GET', '/api/leaderboard?metric=xp&limit=5')).json()) as { entries: unknown[] };
    expect(Array.isArray(lb.entries)).toBe(true);
    expect((await call('GET', `/api/profiles/${a.id}/matches`)).status).toBe(200);

    const fa = { authorization: `Bearer ${a.id}.${a.token}` };
    expect((await call('GET', '/api/friends')).status).toBe(401);
    expect((await call('POST', '/api/friends', { headers: fa, body: { targetId: b.id } })).status).toBe(201);
    expect((await call('POST', '/api/friends', { headers: fa, body: { targetId: a.id } })).status).toBe(400);
    const fl = (await (await call('GET', '/api/friends', { headers: fa })).json()) as { friends: Array<{ id: string }> };
    expect(fl.friends.map((f) => f.id)).toEqual([b.id]);
    expect((await call('DELETE', `/api/friends/${b.id}`, { headers: fa })).status).toBe(200);
    expect((await call('DELETE', `/api/friends/${b.id}`, { headers: fa })).status).toBe(404);
  });

  it('rate limits profile creation per IP', async () => {
    const { call } = setup();
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await call('POST', '/api/profiles', { body: {}, ip: 'farm' })).status;
    expect(last).toBe(429);
    expect((await call('POST', '/api/profiles', { body: {}, ip: 'someone-else' })).status).toBe(201);
  });
});

describe('RegistryCore', () => {
  it('expires empty rooms and keeps occupied ones', () => {
    let now = 0;
    const reg = new RegistryCore(() => now, cryptoRandomBytes, 'r');
    const c = reg.createRoom('ip');
    if (!c.ok) throw new Error('create failed');
    expect(reg.lookup(c.code, 'ip').status).toBe('ok');
    reg.update(c.code, summary(c.code, { humans: 1, players: 1 }));
    now += 10 * 60_000;
    expect(reg.lookup(c.code, 'ip').status).toBe('ok');
    reg.update(c.code, summary(c.code, { humans: 0 }));
    now += 6 * 60_000;
    expect(reg.lookup(c.code, 'ip').status).toBe('not_found');
    expect(reg.stats().peakPlayers).toBe(1);
  });
});
