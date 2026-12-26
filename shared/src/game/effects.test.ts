import { describe, it, expect } from 'vitest';
import { Btn } from '../constants/index';
import { EQUIPMENT_BY_ID } from '../content/equipment';
import { ABILITY_BY_ID } from '../content/abilities';
import { STREAK_BY_ID } from '../content/streaks';
import { SCORE_VALUES } from '../content/scoring';
import { createProjectile } from '../sim/projectile';
import { HANDS, streakHandsMs } from '../sim/hands';
import type { ClassLoadout, EquipmentId, StreakId } from '../types/content';
import type { Vec3 } from '../types/math';
import { applyDamage, killPlayer } from './combat';
import { spawnEntity } from './entities';
import { activateStreak } from './streaks';
import { awardScore } from './scoring';
import type { MatchSim } from './match';
import { box, drive, flatMap, humanSim, idle, P, place, playerInit, useHands } from './testkit';
import { DEFAULT_CLASSES } from '../content/classes';

function loadout(patch: Partial<ClassLoadout>): ClassLoadout {
  return { ...(JSON.parse(JSON.stringify(DEFAULT_CLASSES[0])) as ClassLoadout), ...patch };
}

function drop(sim: MatchSim, ownerId: number, id: EquipmentId, pos: Vec3, fuseInMs = 0): void {
  const p = P(sim, ownerId);
  spawnEntity(sim.g, id, p, pos, {
    equip: id,
    proj: createProjectile(pos, { x: 0, y: 0, z: 0 }),
    fuseAt: sim.g.time + fuseInMs,
    expiresAt: sim.g.time + 60000,
    radius: 0.15,
  });
}

describe('equipment', () => {
  it('thrown frag explodes after its fuse and damages players in the open', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    const b = place(sim, 2, { x: 0, y: 0, z: 8 }, Math.PI);
    const count = P(sim, 1).lethalCount;
    drive(sim, { 1: { yaw: 0, pitch: 0.15, btn: Btn.LETHAL } });
    expect(P(sim, 1).lethalCount).toBe(count); // still in the hand
    drive(sim, { 1: { yaw: 0, pitch: 0.15, btn: 0 } }, 20);
    expect(P(sim, 1).lethalCount).toBe(count - 1);
    const evs = sim.drainEvents();
    expect(evs.some((e) => e.ev.e === 'throw')).toBe(true);
    expect([...sim.g.entities.values()].some((e) => e.kind === 'frag')).toBe(true);
    idle(sim, EQUIPMENT_BY_ID.frag.fuseMs + 200);
    const evs2 = sim.drainEvents();
    expect(evs2.some((e) => e.ev.e === 'explosion')).toBe(true);
    expect(b.hp < b.maxHp || !b.alive).toBe(true);
  });

  it('frag behind full cover deals much less damage', () => {
    const wall = box({ x: -4, y: 0, z: 3 }, { x: 4, y: 3, z: 3.4 });
    const sim = humanSim({ map: flatMap([wall]), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: -10 }, 0);
    const b = place(sim, 2, { x: 0, y: 0, z: 5 }, Math.PI);
    drop(sim, 1, 'frag', { x: 0, y: 0.1, z: 1.5 });
    idle(sim, 100);
    const covered = b.maxHp - b.hp;
    // Same distance without the wall.
    const sim2 = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim2, 1, { x: 0, y: 0, z: -10 }, 0);
    const b2 = place(sim2, 2, { x: 0, y: 0, z: 5 }, Math.PI);
    drop(sim2, 1, 'frag', { x: 0, y: 0.1, z: 1.5 });
    idle(sim2, 100);
    const open = b2.maxHp - b2.hp;
    expect(open).toBeGreaterThan(20);
    expect(covered).toBeLessThanOrEqual(open * 0.3);
  });

  it('flash blinds only with line of sight (and more when looking at it)', () => {
    const wall = box({ x: 6, y: 0, z: -4 }, { x: 6.4, y: 4, z: 4 });
    const sim = humanSim({ map: flatMap([wall]), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 1 }, { id: 4, team: 1 }] });
    place(sim, 1, { x: -30, y: 0, z: -30 }, 0);
    const facing = place(sim, 2, { x: 0, y: 0, z: -5 }, 0); // looks toward +z (at the flash)
    const away = place(sim, 3, { x: 0, y: 0, z: 5 }, 0); // flash behind it
    const hidden = place(sim, 4, { x: 9, y: 0, z: 0 }, -Math.PI / 2); // behind the wall
    drop(sim, 1, 'flash', { x: 0, y: 0.3, z: 0 });
    idle(sim, 50);
    expect(facing.fx.blindMs).toBeGreaterThan(0);
    expect(hidden.fx.blindMs).toBe(0);
    expect(facing.fx.blindMs).toBeGreaterThan(away.fx.blindMs);
  });

  it('smoke blocks line of sight for interest management', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 20 }, Math.PI);
    idle(sim, 50);
    expect(sim.snapshotFor(1).players.some((p) => p.id === 2)).toBe(true);
    drop(sim, 1, 'smoke', { x: 0, y: 0.1, z: 10 });
    idle(sim, (EQUIPMENT_BY_ID.smoke.params.growMs ?? 1500) + 200);
    sim.snapshotFor(1);
    idle(sim, 1200); // interest grace
    expect(sim.snapshotFor(1).players.some((p) => p.id === 2)).toBe(false);
    expect(sim.snapshotFor(1).self?.effects.inSmoke).toBe(false);
  });

  it('enemy equipment can be destroyed by shooting it (scored)', () => {
    const sim = humanSim({
      map: flatMap(),
      players: [{ id: 1, team: 0 }, { id: 2, team: 1, extra: { loadout: loadout({ lethal: 'prox_mine' }) } }],
    });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 30, y: 0, z: 30 }, 0);
    const p2 = P(sim, 2);
    spawnEntity(sim.g, 'prox_mine', p2, { x: 0, y: 0.05, z: 6 }, {
      equip: 'prox_mine',
      proj: null,
      shootable: true,
      hp: 20,
      maxHp: 20,
      radius: 0.3,
      expiresAt: sim.g.time + 60000,
      fuseAt: Infinity,
    });
    const score0 = P(sim, 1).stats.score;
    for (let i = 0; i < 120 && [...sim.g.entities.values()].some((e) => e.kind === 'prox_mine'); i++) {
      drive(sim, { 1: { yaw: 0, pitch: Math.atan2(-(1.6 - 0.05), 6), btn: (i % 2 ? 0 : Btn.FIRE) | Btn.ADS } });
    }
    expect([...sim.g.entities.values()].some((e) => e.kind === 'prox_mine')).toBe(false);
    expect(P(sim, 1).stats.score - score0).toBeGreaterThanOrEqual(SCORE_VALUES.destroyEquipment);
  });
});

describe('abilities', () => {
  it('activation sets the cooldown and rejects a second use while cooling down', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0, extra: { loadout: loadout({ ability: 'armor_plate' }) } }, { id: 2, team: 1 }] });
    const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    drive(sim, { 1: { btn: Btn.ABILITY } });
    expect(p.armor).toBe(0); // the plate is on its way
    useHands(sim, 1, 0);
    expect(p.abilityCooldownMs).toBeGreaterThan(ABILITY_BY_ID.armor_plate.cooldownMs - 500);
    expect(p.armor).toBeGreaterThan(0);
    sim.drainEvents();
    drive(sim, { 1: { btn: Btn.ABILITY } });
    const evs = sim.drainEvents();
    expect(evs.some((e) => e.ev.e === 'msg' && e.ev.key === 'ability_cooldown')).toBe(true);
    expect(evs.some((e) => e.ev.e === 'ability')).toBe(false);
    const self = sim.snapshotFor(1).self!;
    expect(self.ability?.ready).toBe(false);
  });

  it('barrier adds collision that blocks bullets', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0, extra: { loadout: loadout({ ability: 'barrier' }) } }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    useHands(sim, 1, Btn.ABILITY, { yaw: 0 });
    const bar = [...sim.g.entities.values()].find((e) => e.kind === 'barrier');
    expect(bar).toBeDefined();
    expect(bar!.boxId).not.toBeNull();
    const eye = { x: 0, y: 1.6, z: 0 };
    expect(sim.g.world.segmentClear(eye, { x: 0, y: 1.0, z: 10 }, 'bullet')).toBe(false);
  });
});

describe('scorestreaks', () => {
  it('points accumulate per life, reset on death, earned streaks are kept, streak-kill points are capped', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    expect(p.lo.streaks[0]).toBe('recon_radar');
    awardScore(sim.g, p, STREAK_BY_ID.recon_radar.cost, 'test');
    expect(p.streakReady[0]).toBe(true);
    expect(sim.drainEvents().some((e) => e.ev.e === 'streak_ready')).toBe(true);
    applyDamage(sim.g, p, 9999, { attacker: P(sim, 2), cause: 'ax14', fromPos: null });
    expect(p.streakPoints).toBe(0);
    expect(p.streakReady[0]).toBe(true); // kept
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    // Streak-kill points are scaled and capped per life.
    for (let i = 0; i < 40; i++) awardScore(sim.g, p, 100, 'kill', { fromStreak: true });
    expect(p.streakFromStreaks).toBeLessThanOrEqual(200);
    expect(p.streakPoints).toBeLessThanOrEqual(200);
    // Each streak is earned once per life.
    expect(activateStreak(sim.g, p, 0)).toBe(true); // kept from the previous life
    awardScore(sim.g, p, 5000, 'test');
    expect(p.streakReady[0]).toBe(true); // earned in this life
    expect(p.streakReady[1]).toBe(true);
    expect(activateStreak(sim.g, p, 0)).toBe(true);
    awardScore(sim.g, p, 5000, 'test');
    expect(p.streakReady[0]).toBe(false); // once per life
    // Disabled by rules.
    const off = humanSim({ map: flatMap(), rules: { streaks: false }, players: [{ id: 1, team: 0 }] });
    const q = place(off, 1, { x: 0, y: 0, z: 0 }, 0);
    awardScore(off.g, q, 5000, 'test');
    expect(q.streakReady.some(Boolean)).toBe(false);
  });

  const ALL: StreakId[] = ['recon_radar', 'supply_drop', 'radar_jammer', 'scout_drone', 'auto_turret', 'precision_strike', 'combat_drone', 'advanced_radar', 'gunship', 'emp_storm'];
  for (const id of ALL) {
    it(`${id} activation produces its effect`, () => {
      const sim = humanSim({
        map: flatMap(),
        players: [
          { id: 1, team: 0, extra: { loadout: loadout({ streaks: [id, null, null] }) } },
          { id: 2, team: 1 },
        ],
      });
      const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
      const e = place(sim, 2, { x: 20, y: 0, z: 20 }, 0);
      p.streakReady[0] = true;
      expect(activateStreak(sim.g, p, 0, { x: 20, y: 0, z: 20 })).toBe(true);
      expect(p.streakReady[0]).toBe(false);
      const evs = sim.drainEvents();
      expect(evs.some((x) => x.ev.e === 'streak_used')).toBe(true);
      idle(sim, 300);
      const kinds = new Set([...sim.g.entities.values()].map((x) => x.kind));
      const grp = 0;
      switch (id) {
        case 'recon_radar':
          expect((sim.g.radar.get(grp)?.reconUntil ?? 0) > sim.g.time).toBe(true);
          break;
        case 'advanced_radar':
          expect((sim.g.radar.get(grp)?.advUntil ?? 0) > sim.g.time).toBe(true);
          expect(evs.concat(sim.drainEvents()).some((x) => x.ev.e === 'radar_ping')).toBe(true);
          break;
        case 'radar_jammer':
          expect((sim.g.jammedUntil.get(1) ?? 0) > sim.g.time).toBe(true);
          expect(sim.snapshotFor(2).self?.effects.jammed).toBe(true);
          break;
        case 'supply_drop':
          expect(kinds.has('supply_drop')).toBe(true);
          break;
        case 'scout_drone':
          expect(kinds.has('scout_drone')).toBe(true);
          break;
        case 'auto_turret':
          expect(kinds.has('auto_turret')).toBe(true);
          break;
        case 'precision_strike':
          expect(kinds.has('strike_marker') || kinds.has('strike_missile')).toBe(true);
          break;
        case 'combat_drone':
          expect(kinds.has('combat_drone')).toBe(true);
          break;
        case 'gunship':
          expect(kinds.has('gunship')).toBe(true);
          break;
        case 'emp_storm':
          expect(e.fx.empMs).toBeGreaterThan(0);
          expect(p.fx.empMs).toBe(0);
          break;
      }
    });
  }

  it('asking for a streak takes the device out: it starts when the button is pressed, and dying keeps it', () => {
    const sim = humanSim({
      map: flatMap(),
      players: [{ id: 1, team: 0, extra: { loadout: loadout({ streaks: ['scout_drone', null, null] }) } }, { id: 2, team: 1 }],
    });
    const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 20, y: 0, z: 20 }, 0);
    p.streakReady[0] = true;
    const drones = (): number => [...sim.g.entities.values()].filter((x) => x.kind === 'scout_drone').length;
    sim.action(1, { a: 'streak', slot: 0 });
    drive(sim, { 1: { btn: 0 } }, 12);
    expect(p.weapon.busy).toBe(HANDS.STREAK);
    expect(sim.drainEvents().some((x) => x.ev.e === 'streak_cast')).toBe(true);
    expect([drones(), p.streakReady[0]]).toEqual([0, true]);
    // no shooting meanwhile
    drive(sim, { 1: { btn: Btn.FIRE } }, 6);
    expect(sim.drainEvents().some((x) => x.ev.e === 'shot')).toBe(false);
    killPlayer(sim.g, p, { attacker: null, cause: 'fall', fromPos: null });
    idle(sim, 100);
    expect([drones(), p.streakReady[0]]).toEqual([0, true]);

    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    expect(p.cast).toBeNull();
    sim.action(1, { a: 'streak', slot: 0 });
    drive(sim, { 1: { btn: 0 } }, Math.ceil((streakHandsMs('scout_drone') / 1000) * 60) + 2);
    expect([drones(), p.streakReady[0], p.weapon.busy]).toEqual([1, false, 0]);
  });

  it('a radar sends where everybody was at every sweep, not where they go', () => {
    const sim = humanSim({
      map: flatMap(),
      players: [
        { id: 1, team: 0, extra: { loadout: loadout({ streaks: ['recon_radar', 'advanced_radar', null] }) } },
        { id: 2, team: 1 },
        { id: 3, team: 0 },
      ],
    });
    const p = place(sim, 1, { x: 0, y: 0, z: -35 }, Math.PI);
    place(sim, 3, { x: 5, y: 0, z: -35 }, Math.PI);
    place(sim, 2, { x: 0, y: 0, z: 0 }, 0);
    sim.g.world.addDynamicBox({ min: { x: -40, y: 0, z: -20 }, max: { x: 40, y: 6, z: -19 }, surface: 'metal' });
    idle(sim, 1500);
    p.streakReady[0] = true;
    sim.drainEvents();
    activateStreak(sim.g, p, 0);
    const pings: Array<{ to: unknown; t: number; ms: number; z: number; yaw: number | undefined }> = [];
    const refresh = STREAK_BY_ID.recon_radar.params.refreshMs!;
    for (let i = 0; i < (refresh * 2.5 * 60) / 1000; i++) {
      drive(sim, { 2: { fwd: 1, yaw: 0 } });
      for (const x of sim.drainEvents()) {
        if (x.ev.e === 'radar_ping') pings.push({ to: x.to, t: sim.g.time, ms: x.ev.ms, z: x.ev.contacts[0]!.z, yaw: x.ev.contacts[0]!.yaw });
      }
      expect(sim.snapshotFor(1).players.some((q) => q.id === 2)).toBe(false); // the live position never leaves the server
    }
    const mine = pings.filter((x) => JSON.stringify(x.to) === '{"player":1}');
    expect(mine.length).toBe(3);
    expect(pings.length).toBe(6); // the ally gets it too, the enemy does not
    expect(pings.every((x) => JSON.stringify(x.to) !== '{"player":2}')).toBe(true);
    expect(mine[1]!.t - mine[0]!.t).toBeCloseTo(refresh, -2);
    expect(mine[1]!.z).toBeGreaterThan(mine[0]!.z + 3);
    expect(mine[0]!.yaw).toBeUndefined();
  });

  it('auto turret shoots an enemy in range', () => {
    const sim = humanSim({
      map: flatMap(),
      players: [{ id: 1, team: 0, extra: { loadout: loadout({ streaks: ['auto_turret', null, null] }) } }, { id: 2, team: 1 }],
    });
    const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    const e = place(sim, 2, { x: 0, y: 0, z: 14 }, 0);
    p.streakReady[0] = true;
    activateStreak(sim.g, p, 0);
    place(sim, 1, { x: -30, y: 0, z: -30 }, 0);
    idle(sim, 6000);
    expect(e.hp < e.maxHp || !e.alive || e.stats.deaths > 0).toBe(true);
  });

  it('activation is refused under EMP', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }] });
    const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    p.streakReady[0] = true;
    p.fx.empMs = 5000;
    expect(activateStreak(sim.g, p, 0)).toBe(false);
    expect(p.streakReady[0]).toBe(true);
  });
});

void playerInit;
