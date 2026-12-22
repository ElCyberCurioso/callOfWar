import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StubMatchSim } from '@zf/shared/room/testing/stubMatchSim';
import type { NodeServerHandle } from '../../server/src/node/server';
import { TestClient, api, createRoom, startTestServer } from './helpers';

let srv: NodeServerHandle;
const clients: TestClient[] = [];

beforeAll(async () => {
  srv = await startTestServer();
});
afterAll(async () => {
  for (const c of clients) c.terminate();
  await srv.close();
});

interface Created {
  id: string;
  token: string;
  name: string;
}

describe('profiles + ranked match persistence (Node server)', () => {
  it('verified profiles get XP, stats and history after a natural ranked match end', async () => {
    const pa = (await api<Created>(srv, 'POST', '/api/profiles', { name: 'Alpha' })).body;
    const pb = (await api<Created>(srv, 'POST', '/api/profiles', { name: 'Bravo' })).body;
    const room = await createRoom(srv);
    const a = await TestClient.join(srv, room.code, 'Alpha', { adminToken: room.adminToken, profileId: pa.id, profileToken: pa.token });
    const b = await TestClient.join(srv, room.code, 'Bravo', { profileId: pb.id, profileToken: pb.token });
    // Perfil con token falso: se une como invitado (sin verificar), no se rechaza
    const c = await TestClient.join(srv, room.code, 'Charlie', { profileId: pb.id, profileToken: 'x'.repeat(43) });
    clients.push(a, b, c);
    expect(c.last('welcome')).toBeTruthy();

    a.send({ t: 'host', action: { a: 'settings', settings: { rules: { botCount: 0 } } } });
    a.send({ t: 'host', action: { a: 'start' } });
    const start = await a.waitType('start', 9000);
    expect(start.ranked).toBe(true);
    const sim = srv.rooms.get(room.code)!.getSim() as StubMatchSim;
    sim.stubKill(a.you, b.you);
    sim.forceEnd('score');
    const end = await a.waitType('end', 4000);
    expect(end.result.ranked).toBe(true);
    expect(end.xp[a.you]!.total).toBeGreaterThan(0);

    // la persistencia es asíncrona
    type Prof = { xp: number; stats: { matches: number; kills: number } };
    let prof: Prof | null = null;
    for (let i = 0; i < 20; i++) {
      prof = (await api<Prof>(srv, 'GET', `/api/profiles/${pa.id}`)).body;
      if (prof && prof.stats.matches > 0) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(prof!.stats.matches).toBe(1);
    expect(prof!.stats.kills).toBe(1);
    expect(prof!.xp).toBe(end.xp[a.you]!.total);
    const hist = await api<{ matches: Array<{ roomCode: string; kills: number }> }>(srv, 'GET', `/api/profiles/${pa.id}/matches`);
    expect(hist.body.matches[0]).toMatchObject({ roomCode: room.code, kills: 1 });
    const lb = await api<{ entries: Array<{ id: string }> }>(srv, 'GET', '/api/leaderboard?metric=xp');
    expect(lb.body.entries[0]?.id).toBe(pa.id);
    // Charlie (perfil no verificado) no suma nada a Bravo
    const pbNow = (await api<{ stats: { matches: number } }>(srv, 'GET', `/api/profiles/${pb.id}`)).body;
    expect(pbNow.stats.matches).toBe(1);
    const stats = await api<{ matchesPlayed: number }>(srv, 'GET', '/api/stats');
    expect(stats.body.matchesPlayed).toBeGreaterThanOrEqual(1);
  }, 30_000);
});
