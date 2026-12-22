/** Sesión local del campo de tiro: arranque, cambio de arma en el sitio, munición ilimitada y cierre. */
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CLASSES } from '@zf/shared/content/classes';
import { DEFAULT_COSMETICS } from '@zf/shared/content/cosmetics';
import { loadMap } from '@zf/shared/maps/index';
import { NetRoomSession } from '../net/roomService';
import { initialSetup, withWeapon } from './loadout';
import { RANGE_TARGETS } from '@zf/shared/maps/range';
import { FIRING_POINT, RANGE_PLAYER_ID, RangeTransport } from './rangeTransport';
import { TargetField } from './targets';
import type { GameEvent } from '@zf/shared/types/game';

let session: NetRoomSession | null = null;
afterEach(() => { session?.leave(); session = null; });
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 5000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await wait(10); }
}

describe('range transport', () => {
  it('starts a one-player range match and swaps weapons in place', async () => {
    const tr = new RangeTransport(loadMap);
    const setup = initialSetup(DEFAULT_CLASSES[0]!, { weaponId: 'atlas_r' }, tr.rules);
    expect(setup.loadout.primary.weaponId).toBe('atlas_r');
    const s = new NetRoomSession('RANGE1', tr, { name: 'T', level: 1, prestige: 0, cosmetics: DEFAULT_COSMETICS, loadout: setup.loadout, weaponLevels: {} }, { offline: true });
    session = s;
    await s.open();
    await until(() => s.startMsg !== null && s.lastSnapshot?.self?.alive === true);
    expect(s.startMsg).toMatchObject({ mapId: 'range', modeId: 'training', ranked: false, spectator: false });
    expect(s.roster.size).toBe(1);
    const p = tr.sim!.g.players.get(RANGE_PLAYER_ID)!;
    const at = { ...p.move.pos };
    expect(at.x).toBeCloseTo(FIRING_POINT.x, 1);
    expect(at.z).toBeCloseTo(FIRING_POINT.z, 1);
    // desde el puesto se ve el pecho de todas las dianas fijas
    const eye = { x: at.x, y: 1.62, z: at.z };
    for (const x of new TargetField(RANGE_TARGETS).targets) expect([x.name, tr.sim!.g.world.segmentClear(eye, { x: x.pose.pos.x, y: 1.3, z: x.pose.pos.z }, 'bullet')]).toEqual([x.name, true]);

    const events: GameEvent[] = [];
    s.onGame('events', (e) => events.push(...e));
    const pistol = withWeapon(setup, { weaponId: 'hades_44', attachments: [], camo: '' }, tr.rules);
    expect(pistol.slot).toBe(1);
    tr.nextSlot = pistol.slot;
    s.setLoadout(pistol.loadout);
    await until(() => events.some((e) => e.e === 'spawn' && e.secondary.weaponId === 'hades_44'));
    await until(() => s.lastSnapshot!.self!.weapons[1] === 'hades_44');
    await until(() => s.lastSnapshot!.self!.weapon.active === 1);
    expect(Math.hypot(p.move.pos.x - at.x, p.move.pos.z - at.z)).toBeLessThan(0.01);

    // munición: con ilimitada la reserva no baja al recargar
    tr.setInfiniteAmmo(true);
    p.weapon.ammo[1] = 0;
    const reserve = p.weapon.reserve[1];
    tr.refill();
    expect(p.weapon.ammo[1]).toBeGreaterThan(0);
    expect(p.weapon.reserve[1]).toBeGreaterThanOrEqual(reserve);

    // equipo gastado: vuelve solo con munición ilimitada
    p.lethalCount = 0;
    await until(() => p.lethalCount === p.lo.lethalMax, 3000);

    s.leave();
    await wait(20);
    expect(tr.state).toBe('closed');
    const before = s.snapshotsIn;
    await wait(120);
    expect(s.snapshotsIn).toBe(before);
  }, 15_000);
});
