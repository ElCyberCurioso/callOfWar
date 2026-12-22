/** Funciones sociales contra el servidor Node real y sus salas: amigos y presencia, torneos. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreateRoomResponse } from '@zf/shared/protocol/lobby';
import type { FriendsResponse, TournamentResponse, TournamentRoomResponse } from '@zf/shared/protocol/social';
import type { NodeServerHandle } from '../../server/src/node/server';
import { StubMatchSim, createStubMatchSim } from '@zf/shared/room/testing/stubMatchSim';
import { TestClient, api, startTestServer } from './helpers';

let srv: NodeServerHandle;
/** Simulaciones creadas por las salas, en orden. */
const sims: StubMatchSim[] = [];
beforeAll(async () => {
  srv = await startTestServer({ createMatchSim: (o) => { const s = createStubMatchSim(o); sims.push(s); return s; } });
});
afterAll(() => srv.close());

type Acc = { id: string; token: string; name: string };
class HttpError extends Error {
  constructor(readonly code: string) { super(code); }
}
async function call<T>(method: string, path: string, body?: unknown, a?: Pick<Acc, 'id' | 'token'>): Promise<T> {
  const r = await api<T & { error?: string }>(srv, method, path, body, a ? { authorization: `Bearer ${a.id}.${a.token}` } : {});
  if (r.status >= 400) throw new HttpError(r.body?.error ?? String(r.status));
  return r.body;
}
const client = {
  createRoom: (settings: Record<string, unknown>) => call<CreateRoomResponse>('POST', '/api/rooms', { name: 'Mi sala', isPublic: true, settings }),
  friends: (a: Pick<Acc, 'id' | 'token'>) => call<FriendsResponse>('GET', '/api/friends', undefined, a),
  addFriend: (a: Acc, targetId: string) => call('POST', '/api/friends', { targetId }, a),
  addBlock: (a: Acc, targetId: string) => call('POST', '/api/blocks', { targetId }, a),
  removeBlock: (a: Acc, id: string) => call('DELETE', `/api/blocks/${id}`, undefined, a),
  createTournament: (a: Acc, body: unknown) => call<TournamentResponse>('POST', '/api/tournaments', body, a),
  getTournament: (code: string) => call<TournamentResponse>('GET', `/api/tournaments/${code}`),
  tournamentAction: (a: Acc, code: string, action: string) => call<TournamentResponse>('POST', `/api/tournaments/${code}/${action}`, {}, a),
  tournamentRoom: (a: Acc, code: string, m: string) => call<TournamentRoomResponse>('POST', `/api/tournaments/${code}/matches/${m}/room`, {}, a),
  tournamentWalkover: (a: Acc, code: string, m: string, winnerId: string) => call('POST', `/api/tournaments/${code}/matches/${m}/walkover`, { winnerId }, a),
};
const account = (name: string): Promise<Acc> => call('POST', '/api/profiles', { name });
const as = (a: Acc) => ({ profileId: a.id, profileToken: a.token });
const codeOf = async (p: Promise<unknown>): Promise<unknown> => p.then(() => 'ok', (e: HttpError) => e.code);

describe('friends', () => {
  it('needs a valid account and shows the room only to mutual friends', async () => {
    const [a, b, c] = [await account('Ana'), await account('Beto'), await account('Caro')];
    expect(await codeOf(client.friends({ id: a.id, token: b.token }))).toBe('unauthorized');
    expect(await client.addFriend(a, b.id)).toMatchObject({ status: 'ok' });
    const room = await client.createRoom({ mapId: 'skyline', modeId: 'ffa', maxPlayers: 6 });
    const ws = await TestClient.join(srv, room.code, 'Beto', as(b));
    // Primero se espera a que un amigo de verdad vea la sala: sin eso, el null de una solicitud pendiente no probaría nada.
    const d = await account('Dani');
    await client.addFriend(d, b.id);
    await client.addFriend(b, d.id);
    await expect.poll(async () => (await client.friends(d)).friends[0]?.room?.code, { timeout: 5000 }).toBe(room.code);
    expect((await client.friends(a)).friends).toMatchObject([{ id: b.id, status: 'sent', lastSeen: 0, room: null }]);
    expect(await client.addFriend(b, a.id)).toMatchObject({ status: 'accepted' });
    await expect.poll(async () => (await client.friends(a)).friends[0]?.room, { timeout: 5000 })
      .toMatchObject({ code: room.code, mapId: 'skyline', modeId: 'ffa', maxPlayers: 6, players: 1 });
    // Ni la lista pública ni la ficha de la sala dicen qué perfiles hay dentro.
    for (const path of ['/api/rooms', `/api/rooms/${room.code}`]) expect(JSON.stringify((await api(srv, 'GET', path)).body)).not.toContain(b.id);
    expect((await client.friends(c)).friends).toEqual([]);
    ws.send({ t: 'leave' });
    await expect.poll(async () => (await client.friends(a)).friends[0]?.room, { timeout: 5000 }).toBeNull();
    const hidden = await TestClient.join(srv, room.code, 'Beto', { ...as(b), hidePresence: true });
    await new Promise((r) => setTimeout(r, 2500)); // más que el intervalo de resumen de sala (2 s)
    expect((await client.friends(a)).friends[0]?.room).toBeNull();
    hidden.send({ t: 'leave' });

    await client.addBlock(b, a.id);
    expect((await client.friends(a)).friends).toEqual([]);
    expect(await codeOf(client.addFriend(a, b.id))).toBe('friend_unavailable');
    expect((await client.friends(b)).blocked).toEqual([{ id: a.id, name: 'Ana' }]);
    await client.removeBlock(b, a.id);
    expect(await client.addFriend(a, b.id)).toMatchObject({ status: 'ok' });
  });

  it('limits friend requests per profile', async () => {
    const a = await account('Spam');
    const codes: unknown[] = [];
    for (let i = 0; i < 31; i++) codes.push(await codeOf(client.addFriend(a, `unknown-profile-${1000 + i}`)));
    expect(codes.slice(0, 30).every((c) => c === 'profile_not_found')).toBe(true);
    expect(codes[30]).toBe('rate_limited');
  });
});

describe('private tournaments', () => {
  type T = TournamentResponse['tournament'];
  const get = async (code: string): Promise<T> => (await client.getTournament(code)).tournament;
  const ready = (t: T) => t.matches.find((m) => m.status === 'ready')!;

  /** Entran los dos participantes, se marcan listos y `win` gana la partida en la simulación. */
  async function play(t: T, accs: Acc[], win: (ids: [string, string]) => string): Promise<{ clients: TestClient[]; room: string }> {
    const m = ready(t);
    const ids = m.slots.map((s) => (s.state === 'player' ? s.id : '')) as [string, string];
    const two = ids.map((id) => accs.find((x) => x.id === id)!);
    const rooms = await Promise.all(two.map((x) => client.tournamentRoom(x, t.code, m.id)));
    expect(rooms[0]!.roomCode).toBe(rooms[1]!.roomCode);
    const room = rooms[0]!.roomCode;
    const clients = [];
    for (const x of two) clients.push(await TestClient.join(srv, room, x.name, as(x)));
    const n = sims.length;
    for (const c of clients) c.send({ t: 'ready', ready: true });
    await Promise.all(clients.map((c) => c.waitFor((x) => x.t === 'start', 10_000)));
    const sim = sims[n]!;
    const w = ids.indexOf(win(ids));
    sim.stubKill(clients[w]!.you, clients[1 - w]!.you);
    return { clients, room };
  }

  it('four players: results come from the rooms and a dropout forfeits', { timeout: 60_000 }, async () => {
    const accs = [await account('Uno'), await account('Dos'), await account('Tres'), await account('Cuatro')];
    const outsider = await account('Intruso');
    const [owner] = accs as [Acc];
    const created = (await client.createTournament(owner, { name: 'Copa', modeId: 'duel', maxPlayers: 4, play: true })).tournament;
    const code = created.code;
    for (const x of accs.slice(1)) await client.tournamentAction(x, code, 'join');
    expect(await codeOf(client.tournamentAction(outsider, code, 'join'))).toBe('tournament_full');
    expect(await codeOf(client.tournamentAction(accs[1]!, code, 'start'))).toBe('tournament_not_owner');
    let t = (await client.tournamentAction(owner, code, 'start')).tournament;
    expect(t.matches).toHaveLength(3);
    const first = ready(t);
    expect(await codeOf(client.tournamentRoom(outsider, code, first.id))).toBe('tournament_not_participant');
    expect(await codeOf(client.tournamentWalkover(owner, code, first.id, (first.slots[0] as { id: string }).id))).toBe('tournament_too_early');
    // No hay forma de enviar un marcador.
    for (const path of ['result', 'report', '']) {
      const r = await api(srv, 'POST', `/api/tournaments/${code}/matches/${first.id}/${path}`, { winnerId: owner.id }, { authorization: `Bearer ${owner.id}.${owner.token}` });
      expect(r.status).toBe(404);
    }

    // Semifinal 1: se juega hasta el final.
    const g1 = await play(t, accs, (ids) => ids[1]);
    sims.at(-1)!.forceEnd();
    await expect.poll(async () => (await get(code)).matches.find((m) => m.id === first.id)?.status, { timeout: 5000 }).toBe('done');
    t = await get(code);
    expect(t.matches.find((m) => m.id === first.id)).toMatchObject({ winnerId: (first.slots[1] as { id: string }).id, reason: 'played' });
    expect(g1.clients[0]!.last('lobby')?.room.tournament?.winner).toBeTruthy();

    // Semifinal 2: el que iba ganando abandona a mitad.
    const second = ready(t);
    const g2 = await play(t, accs, (ids) => ids[0]);
    g2.clients[0]!.send({ t: 'leave' });
    await expect.poll(async () => (await get(code)).matches.find((m) => m.id === second.id)?.status, { timeout: 5000 }).toBe('done');
    t = await get(code);
    expect(t.matches.find((m) => m.id === second.id)).toMatchObject({ winnerId: (second.slots[1] as { id: string }).id, reason: 'forfeit' });

    // Final: uno se retira del torneo sin jugarla.
    const final = ready(t);
    const [f0, f1] = final.slots.map((s) => (s as { id: string }).id);
    t = (await client.tournamentAction(accs.find((x) => x.id === f0)!, code, 'leave')).tournament;
    expect(t).toMatchObject({ status: 'finished', championId: f1 });
    for (const c of [...g1.clients, ...g2.clients]) c.ws.close();
  });

  it('a normal room can never feed a tournament', async () => {
    const r = await api<{ code: string }>(srv, 'POST', '/api/rooms', { tournament: { code: 'X', matchId: 'r1m1', name: 'x', players: [] } });
    expect(r.status).toBe(201);
    const c = await TestClient.join(srv, r.body.code, 'Host');
    expect(c.last('welcome')?.room.tournament).toBeUndefined();
    c.ws.close();
  });
});
