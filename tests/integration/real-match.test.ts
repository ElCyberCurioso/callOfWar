/**
 * Partida completa con la simulación REAL (shared/src/game) y un mapa real (FOUNDRY)
 * sobre el servidor Node: humano + bots, movimiento predicho por inputs, fin forzado por el host.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMatchSim } from '@zf/shared/game/index';
import { loadMap } from '@zf/shared/maps/index';
import type { NodeServerHandle } from '../../server/src/node/server';
import { TestClient, createRoom, sleep, startTestServer } from './helpers';

let srv: NodeServerHandle;

beforeAll(async () => {
  srv = await startTestServer({ loadMap, createMatchSim });
});
afterAll(async () => {
  await srv?.close();
});

describe('real MatchSim over the Node server', () => {
  it('runs a TDM match on FOUNDRY with bots: snapshots, movement, events, host end → results', async () => {
    const room = await createRoom(srv);
    const a = await TestClient.join(srv, room.code, 'Alpha', { adminToken: room.adminToken });
    a.send({ t: 'host', action: { a: 'settings', settings: { mapId: 'foundry', modeId: 'tdm', rules: { botCount: 0, timeLimitSec: 0 } } } });
    await a.waitFor((m) => m.t === 'lobby' && (m.room as { settings: { mapId: string } }).settings.mapId === 'foundry');
    a.send({ t: 'host', action: { a: 'add_bot', difficulty: 'normal' } });
    a.send({ t: 'host', action: { a: 'add_bot', difficulty: 'normal' } });
    a.send({ t: 'host', action: { a: 'add_bot', difficulty: 'normal' } });
    await a.waitFor((m) => m.t === 'lobby' && (m.room as { players: unknown[] }).players.length === 4, 5000);

    a.send({ t: 'host', action: { a: 'start' } });
    const start = await a.waitType('start', 12_000);
    expect(start.mapId).toBe('foundry');
    expect(typeof start.seed).toBe('number');
    expect(start.roster.length).toBe(4);

    await a.waitType('s', 5000);
    // Esperar a estar vivo (puede haber pre-partida / reaparición)
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline && !a.snapshots[a.snapshots.length - 1]?.self?.alive) await sleep(50);
    const first = a.snapshots[a.snapshots.length - 1]!;
    expect(first.self?.alive).toBe(true);
    const p0 = { ...first.self!.move.pos };

    // Caminar hacia delante ~1 s (60 inputs de 1/60 s en lotes de 2 a ~30 Hz)
    let seq = first.ack + 1;
    const yaw = first.self!.move.yaw;
    for (let i = 0; i < 30; i++) {
      a.send({ t: 'in', cmds: [0, 1].map(() => ({ seq: seq++, fwd: 1, str: 0, yaw, pitch: 0, btn: 0, rt: Date.now() - 100 })) });
      await sleep(33);
    }
    await sleep(200);
    const last = a.snapshots[a.snapshots.length - 1]!;
    expect(last.ack).toBeGreaterThan(first.ack);
    const p1 = last.self!.move.pos;
    const moved = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    // Puede chocar con algo tras ~1 m, pero debe haberse movido de verdad y nunca más que la velocidad máxima.
    if (last.self!.alive) {
      expect(moved).toBeGreaterThan(0.5);
      expect(moved).toBeLessThan(8);
    }
    expect(last.objective.mode).toBe('tdm');

    // Los bots juegan: dejar correr la partida y esperar algún evento de combate (disparos/bajas)
    await a.waitFor((m) => m.t === 'ev' || m.t === 'sb', 15_000);

    a.send({ t: 'host', action: { a: 'end_match' } });
    const end = await a.waitType('end', 8000);
    expect(end.result.modeId).toBe('tdm');
    expect(end.result.mapId).toBe('foundry');
    expect(end.result.rows.length).toBe(4);
    a.close();
  }, 60_000);
});
