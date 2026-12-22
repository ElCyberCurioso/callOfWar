/** Sala offline completa en proceso (sin Worker): mismo RoomCore + MatchSim que el modo online. */
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CLASSES } from '@zf/shared/content/classes';
import { DEFAULT_COSMETICS } from '@zf/shared/content/cosmetics';
import { createMatchSim } from '@zf/shared/game/index';
import { loadMap } from '@zf/shared/maps/index';
import type { GameEvent, SnapshotData } from '@zf/shared/types/game';
import { NetRoomSession } from '../net/roomService';
import { LOCAL_ROOM_CODE } from './localRoom';
import { InProcessTransport } from './localTransport';

let session: NetRoomSession | null = null;
afterEach(() => { session?.leave(); session = null; });

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 8000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await wait(10);
  }
}

describe('offline room host', () => {
  it('runs a training match with bots, processes inputs and syncs the clock', async () => {
    const s = new NetRoomSession(LOCAL_ROOM_CODE, new InProcessTransport({ loadMap, createMatchSim, fastCountdownMs: 50 }), {
      name: 'Tester', level: 1, prestige: 0, cosmetics: DEFAULT_COSMETICS, loadout: DEFAULT_CLASSES[0]!, weaponLevels: {},
    }, { offline: true });
    session = s;
    await s.open();
    expect(s.lobby.hostId).toBe(s.you); // anfitrión: puede configurar e iniciar
    s.hostAction({ a: 'settings', settings: { mapId: 'foundry', modeId: 'tdm', rules: { botCount: 5, botDifficulty: 'normal' }, mutators: [] } });
    s.hostAction({ a: 'start' });
    await until(() => s.startMsg !== null);
    expect(s.startMsg!.mapId).toBe('foundry');
    expect(s.startMsg!.modeId).toBe('tdm');

    const snaps: SnapshotData[] = [];
    const events: GameEvent[] = [];
    s.onGame('snapshot', (x) => snaps.push(x));
    s.onGame('events', (x) => events.push(...x));
    await until(() => snaps.some((x) => x.self?.alive === true));
    const first = snaps.find((x) => x.self?.alive)!;
    let seq = first.ack;
    const from = { ...first.self!.move.pos };
    for (let i = 0; i < 60; i++) {
      s.sendInputs([{ seq: ++seq, fwd: 1, str: 0, yaw: first.self!.move.yaw, pitch: 0, btn: 0, rt: Math.round(s.serverNow()) }]);
      await wait(16);
    }
    await until(() => s.lastSnapshot!.ack >= seq - 12);
    const to = s.lastSnapshot!.self!.move.pos;
    expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeGreaterThan(0.5);

    expect(s.roster.size).toBe(6);
    expect([...s.roster.values()].filter((r) => r.bot)).toHaveLength(5);
    expect(events.some((e) => e.e === 'spawn')).toBe(true);
    // mismo reloj → el tiempo del snapshot queda por detrás del reloj del servidor estimado, y cerca
    expect(s.clockReady).toBe(true);
    expect(Math.abs(s.serverNow() - s.lastSnapshot!.time)).toBeLessThan(250);
    // ~30 Hz
    expect(s.snapshotIntervalMs).toBeGreaterThan(15);
    expect(s.snapshotIntervalMs).toBeLessThan(80);
  }, 20_000);
});
