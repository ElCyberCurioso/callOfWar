import { describe, it, expect } from 'vitest';
import { Btn } from '../constants/index';
import { DEFAULT_CLASSES } from '../content/classes';
import { PF } from '../types/game';
import type { ClassLoadout } from '../types/content';
import type { SpawnPoint } from '../types/map';
import { applyDamage } from './combat';
import { selectSpawn } from './spawns';
import { activateStreak } from './streaks';
import { box, drive, flatMap, humanSim, idle, P, place, useHands } from './testkit';

function loadout(patch: Partial<ClassLoadout>): ClassLoadout {
  return { ...(JSON.parse(JSON.stringify(DEFAULT_CLASSES[0])) as ClassLoadout), ...patch };
}

// Wall between z=4.8 and z=5.2 (x -10..10), 4 m high.
const WALL = box({ x: -10, y: 0, z: 4.8 }, { x: 10, y: 4, z: 5.2 });

describe('interest management', () => {
  it('hidden enemies are excluded, visible ones and teammates included; enemy hp is hidden', () => {
    const sim = humanSim({ map: flatMap([WALL]), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 1 }, { id: 4, team: 0 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 12 }, Math.PI); // behind the wall
    place(sim, 3, { x: 15, y: 0, z: 2 }, 0); // in the open
    place(sim, 4, { x: 0, y: 0, z: 30 }, 0); // teammate far behind the wall
    idle(sim, 1200);
    const snap = sim.snapshotFor(1);
    const ids = snap.players.map((p) => p.id).sort();
    expect(ids).toEqual([1, 3, 4]);
    const enemy = snap.players.find((p) => p.id === 3)!;
    expect(enemy.hp).toBeUndefined();
    expect(snap.players.find((p) => p.id === 4)!.hp).toBeDefined();
    expect(snap.self?.hp).toBe(P(sim, 1).hp);
    // Spectator view sees everything.
    expect(sim.snapshotSpectator().players.length).toBe(4);
  });

  it('enemies revealed by unsuppressed fire are included (flag REVEALED)', () => {
    const sim = humanSim({ map: flatMap([WALL]), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 12 }, Math.PI);
    idle(sim, 1200);
    expect(sim.snapshotFor(1).players.some((p) => p.id === 2)).toBe(false);
    drive(sim, { 2: { yaw: 0, pitch: 0.5, btn: Btn.FIRE } });
    const snap = sim.snapshotFor(1);
    const q = snap.players.find((p) => p.id === 2);
    expect(q).toBeDefined();
    expect(q!.flags & PF.REVEALED).toBeTruthy();
  });

  it('QUIET only marks players with the perk while they make noise within earshot', () => {
    const loud = loadout({ perks: ['runner', 'steady', null] });
    const quiet = loadout({ perks: ['runner', 'steady', 'quiet'] });
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0, extra: { loadout: quiet } }, { id: 2, team: 1, extra: { loadout: quiet } }, { id: 3, team: 1, extra: { loadout: loud } }] });
    const isQuiet = (id: number, viewer = 1) => ((sim.snapshotFor(viewer).players.find((p) => p.id === id)?.flags ?? NaN) & PF.QUIET) !== 0;
    place(sim, 1, { x: 0, y: 0, z: 0 });
    place(sim, 2, { x: 3, y: 0, z: 12 });
    place(sim, 3, { x: -3, y: 0, z: 12 });
    idle(sim, 200);
    expect(isQuiet(2)).toBe(false); // standing still: nothing to hear, nothing to tell
    drive(sim, { 1: { fwd: 1 }, 2: { fwd: 1 }, 3: { fwd: 1 } }, 20);
    expect([isQuiet(2), isQuiet(3)]).toEqual([true, false]);
    expect(isQuiet(1)).toBe(false); // never on yourself
    place(sim, 2, { x: 0, y: 0, z: -39 });
    place(sim, 1, { x: 0, y: 0, z: 20 });
    drive(sim, { 2: { fwd: 1 } }, 20);
    expect(sim.snapshotFor(1).players.some((p) => p.id === 2)).toBe(true);
    expect(isQuiet(2)).toBe(false); // visible but too far to be heard
  });

  it('recon radar marks enemies, moving or not, except radar-immune (Espectro) ones', () => {
    const run = (perk: string | null): boolean => {
      const sim = humanSim({
        map: flatMap([WALL]),
        players: [
          { id: 1, team: 0 },
          { id: 2, team: 1, extra: { loadout: loadout({ perks: ['runner', 'steady', perk] }) } },
        ],
      });
      const a = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
      place(sim, 2, { x: 0, y: 0, z: 12 }, Math.PI);
      idle(sim, 1500);
      a.streakReady[0] = true;
      sim.drainEvents();
      expect(activateStreak(sim.g, a, 0)).toBe(true);
      idle(sim, 50);
      expect(sim.snapshotFor(1).players.some((p) => p.id === 2)).toBe(false);
      return sim.drainEvents().some((x) => x.ev.e === 'radar_ping' && x.ev.contacts.length === 1);
    };
    expect(run(null)).toBe(true);
    expect(run('spectre')).toBe(false);
  });

  it('enemy stealth equipment is hidden unless close or Ingeniero', () => {
    const sim = humanSim({
      map: flatMap(),
      players: [
        { id: 1, team: 0 },
        { id: 2, team: 1, extra: { loadout: loadout({ lethal: 'prox_mine' }) } },
        { id: 3, team: 0, extra: { loadout: loadout({ perks: ['runner', 'steady', 'engineer'] }) } },
      ],
    });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 14 }, Math.PI);
    place(sim, 3, { x: 2, y: 0, z: 0 }, 0);
    useHands(sim, 2, Btn.LETHAL, { yaw: Math.PI, pitch: -1.0 });
    idle(sim, 1500);
    const mine = [...sim.g.entities.values()].find((e) => e.kind === 'prox_mine');
    expect(mine).toBeDefined();
    expect(sim.snapshotFor(1).entities.some((e) => e.id === mine!.id)).toBe(false);
    expect(sim.snapshotFor(3).entities.some((e) => e.id === mine!.id)).toBe(true);
    expect(sim.snapshotFor(2).entities.some((e) => e.id === mine!.id)).toBe(true);
  });
});

describe('killcam', () => {
  it('contains only the killer and the victim', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 10 }, Math.PI);
    place(sim, 3, { x: 5, y: 0, z: 5 }, 0);
    idle(sim, 2000);
    applyDamage(sim.g, P(sim, 2), 9999, { attacker: P(sim, 1), cause: 'ax14', fromPos: P(sim, 1).move.pos });
    const kc = sim.drainEvents().find((e) => e.ev.e === 'killcam');
    expect(kc).toBeDefined();
    if (kc && kc.ev.e === 'killcam') {
      const d = kc.ev.data;
      expect(d.killerId).toBe(1);
      expect(d.victimId).toBe(2);
      expect(d.frames.length).toBeGreaterThan(20);
      expect(d.frames.length).toBeLessThanOrEqual(76);
      for (const f of d.frames) {
        expect(Object.keys(f).sort()).toEqual(['killer', 't', 'victim']);
        expect(f.t).toBeLessThanOrEqual(sim.g.time);
      }
      expect(JSON.stringify(d)).not.toContain('"id":3');
      expect(d.frames[d.frames.length - 1]!.killer.pos.z).toBeCloseTo(0, 1);
    }
  });

  it('is not sent when the rules disable it', () => {
    const sim = humanSim({ map: flatMap(), rules: { killcam: false }, players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 10 }, Math.PI);
    applyDamage(sim.g, P(sim, 2), 9999, { attacker: P(sim, 1), cause: 'ax14', fromPos: null });
    expect(sim.drainEvents().some((e) => e.ev.e === 'killcam')).toBe(false);
  });
});

describe('spawn selection', () => {
  it('avoids spawns in enemy line of sight', () => {
    const spawns: SpawnPoint[] = [
      { pos: { x: 0, y: 0, z: 20 }, yaw: 0, team: 0 }, // exposed (enemy at origin looks at it)
      { pos: { x: 0, y: 0, z: -20 }, yaw: 0, team: 0 }, // behind a wall, same distance
      { pos: { x: 30, y: 0, z: 30 }, yaw: 0, team: 1 },
    ];
    const wall = box({ x: -6, y: 0, z: -12 }, { x: 6, y: 4, z: -11.5 });
    const sim = humanSim({ map: flatMap([wall], spawns), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    idle(sim, 11000); // past the initial-spawn window
    place(sim, 2, { x: 0, y: 0, z: 0 }, 0);
    const p = P(sim, 1);
    applyDamage(sim.g, p, 9999, { attacker: P(sim, 2), cause: 'ax14', fromPos: null });
    for (let i = 0; i < 5; i++) {
      const c = selectSpawn(sim.g, p, spawns.filter((s) => s.team === 0));
      expect(c.pos.z).toBe(-20);
    }
    // And the actual respawn lands there.
    idle(sim, sim.g.rules.respawnDelayMs + 2500);
    expect(p.alive).toBe(true);
    expect(p.move.pos.z).toBeCloseTo(-20, 3);
  });

  it('team-based initial spawns use the team spawn points', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    expect(P(sim, 1).alive).toBe(true);
    expect(P(sim, 1).move.pos.z).toBeLessThan(0);
    expect(P(sim, 2).move.pos.z).toBeGreaterThan(0);
  });
});
