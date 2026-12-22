/** El cliente HTTP contra la API real del servidor (en memoria, sin red): rutas, cuerpos y firmas coinciden. */
import { describe, expect, it } from 'vitest';
import { cryptoRandomBytes } from '../../../server/src/http/util';
import { handleApi, type ApiDeps, type RoomInitParams } from '../../../server/src/http/api';
import { MemoryPersistence } from '../../../server/src/persistence/MemoryPersistence';
import { RegistryCore } from '../../../server/src/registry/RegistryCore';
import { ApiClient, type ApiError } from './api';

function setup() {
  const inits: RoomInitParams[] = [];
  const registry = new RegistryCore(() => Date.now(), cryptoRandomBytes, 'test');
  const deps: ApiDeps = {
    region: 'test', allowedOrigins: ['http://localhost:5173'], persistence: new MemoryPersistence(), registry: registry.asApi(),
    rooms: {
      async init(p) {
        inits.push(p);
        return { code: p.code, name: p.name ?? '', players: 0, maxPlayers: 2, phase: 'lobby', mapId: 'foundry', modeId: 'duel', hasPassword: false, region: 'test', humans: 0, isPublic: false, allowJoinInProgress: false };
      },
    },
    randomBytes: cryptoRandomBytes, now: () => Date.now(),
  };
  const api = new ApiClient({ baseUrl: 'http://srv', fetchImpl: (u, i) => handleApi(new Request(u as string, { ...i, headers: { ...(i?.headers as Record<string, string>), origin: 'http://localhost:5173' } }), deps, 'ip') });
  return { api, inits };
}
const codeOf = (p: Promise<unknown>): Promise<unknown> => p.then(() => 'ok', (e: ApiError) => e.code);

describe('client and server agree', () => {
  it('uploads and downloads progress, also copies stored wrapped by older versions', async () => {
    const { api } = setup();
    const a = await api.createProfile({ guestId: 'g', name: 'Sync' });
    expect((await api.syncDown(a.id, a.token)).data).toBeNull();
    await api.syncUp(a.id, a.token, { profile: { xp: 1234 }, classes: [null] });
    expect((await api.syncDown(a.id, a.token)).data).toEqual({ profile: { xp: 1234 }, classes: [null] });
    await api.request('PUT', `/api/profiles/${a.id}/sync`, { token: a.token, body: { data: { profile: { xp: 7 } } } });
    expect((await api.syncDown(a.id, a.token)).data).toEqual({ profile: { xp: 7 } });
  });

  it('room creation carries map, mode and size', async () => {
    const { api, inits } = setup();
    await api.createRoom({ name: 'S', isPublic: true, mapId: 'skyline', modeId: 'ffa', maxPlayers: 6, settings: { mutators: ['no_radar'] } });
    expect(inits[0]).toMatchObject({ name: 'S', isPublic: true, settings: { mapId: 'skyline', modeId: 'ffa', maxPlayers: 6, mutators: ['no_radar'] } });
  });

  it('friends, blocks, stats and events', async () => {
    const { api } = setup();
    const [a, b] = [await api.createProfile({ guestId: 'g', name: 'Ana' }), await api.createProfile({ guestId: 'g', name: 'Beto' })];
    expect(await codeOf(api.friends({ id: a.id, token: 'x'.repeat(40) }))).toBe('unauthorized');
    expect((await api.addFriend(a, b.id)).status).toBe('ok');
    expect((await api.addFriend(b, a.id)).status).toBe('accepted');
    expect((await api.friends(a)).friends).toMatchObject([{ id: b.id, status: 'friend', room: null }]);
    await api.addBlock(a, b.id);
    expect(await api.friends(a)).toEqual({ friends: [], blocked: [{ id: b.id, name: 'Beto' }] });
    expect(await codeOf(api.addFriend(b, a.id))).toBe('friend_unavailable');
    await api.removeBlock(a, b.id);
    expect(await codeOf(api.removeFriend(a, b.id))).toBe('not_found');
    expect((await api.getProfile(a.id)).event).toMatchObject({ progress: 0, done: false });
    expect(await api.matchHistory(a.id)).toEqual([]);
    expect(await api.leaderboard('kd')).toEqual([]);
    expect(await codeOf(api.prestige(a))).toBe('prestige_level');
    expect((await api.events()).xpBonusPct).toBe(25);
  });

  it('tournament calls', async () => {
    const { api, inits } = setup();
    const [a, b] = [await api.createProfile({ guestId: 'g', name: 'Ana' }), await api.createProfile({ guestId: 'g', name: 'Beto' })];
    const { code } = (await api.createTournament(a, { name: 'Copa', modeId: 'duel', maxPlayers: 4, play: true })).tournament;
    expect(await codeOf(api.tournamentAction(a, code, 'start'))).toBe('tournament_not_enough');
    await api.tournamentAction(b, code, 'join');
    const t = (await api.tournamentAction(a, code, 'start')).tournament;
    const r = await api.tournamentRoom(b, code, t.matches[0]!.id);
    expect(inits[0]).toMatchObject({ code: r.roomCode, tournament: { code, matchId: 'r1m1' } });
    expect(await codeOf(api.tournamentWalkover(a, code, 'r1m1', a.id))).toBe('tournament_too_early');
    expect((await api.tournamentAction(b, code, 'leave')).tournament).toMatchObject({ status: 'finished', championId: a.id });
    expect((await api.getTournament(code)).tournament.status).toBe('finished');
  });
});
