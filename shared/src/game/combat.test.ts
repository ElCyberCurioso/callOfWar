import { describe, it, expect } from 'vitest';
import { Btn, MAX_LAG_COMP_MS } from '../constants/index';
import { hitboxCenterWorld } from '../sim/hitbox';
import { rewindTime } from '../sim/lagcomp';
import type { OutEvent } from '../types/game';
import { applyDamage, killPlayer, revealToEnemies, setReveal } from './combat';
import { isReplayable } from './replayable';
import { box, drive, flatMap, humanSim, idle, P, place } from './testkit';
import { playerEye, yawTo, pitchTo } from './util';

function aimAt(sim: ReturnType<typeof humanSim>, from: number, to: number, part: 'head' | 'chest' = 'chest'): { yaw: number; pitch: number } {
  const a = P(sim, from);
  const b = P(sim, to);
  const c = hitboxCenterWorld(b.move, part);
  const eye = playerEye(a);
  return { yaw: yawTo(eye, c), pitch: pitchTo(eye, c) };
}

function fireUntil(sim: ReturnType<typeof humanSim>, shooter: number, victim: number, maxSteps = 240, part: 'head' | 'chest' = 'chest', extraBtn = 0): OutEvent[] {
  const all: OutEvent[] = [];
  for (let i = 0; i < maxSteps && P(sim, victim).alive; i++) {
    const aim = aimAt(sim, shooter, victim, part);
    // Pulse the trigger so semi-auto weapons fire too.
    drive(sim, { [shooter]: { ...aim, btn: (i % 2 === 0 ? Btn.FIRE : 0) | extraBtn } });
    all.push(...sim.drainEvents());
  }
  return all;
}

describe('combat', () => {
  it('kill flow: hits, kill event to all, stats, score, killcam to the victim only', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 12 }, Math.PI);
    const evs = fireUntil(sim, 1, 2);
    const kill = evs.find((e) => e.ev.e === 'kill');
    expect(kill).toBeDefined();
    expect(kill!.to).toBe('all');
    if (kill!.ev.e === 'kill') {
      expect(kill!.ev.killer).toBe(1);
      expect(kill!.ev.victim).toBe(2);
      expect(kill!.ev.dist).toBeGreaterThan(11);
    }
    expect(evs.some((e) => e.ev.e === 'hit' && typeof e.to === 'object' && 'player' in e.to && e.to.player === 1)).toBe(true);
    expect(evs.some((e) => e.ev.e === 'damaged' && typeof e.to === 'object' && 'player' in e.to && e.to.player === 2)).toBe(true);
    const kc = evs.filter((e) => e.ev.e === 'killcam');
    expect(kc.length).toBe(1);
    expect(kc[0]!.to).toEqual({ player: 2 });
    expect(P(sim, 1).stats.kills).toBe(1);
    expect(P(sim, 2).stats.deaths).toBe(1);
    expect(P(sim, 1).stats.score).toBeGreaterThanOrEqual(100);
    expect(P(sim, 1).stats.medals).toContain('first_blood');
    expect(P(sim, 2).alive).toBe(false);
  });

  it('assists need >= 20 damage within 5 s', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 0 }, { id: 4, team: 0 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 12 }, Math.PI);
    place(sim, 3, { x: 5, y: 0, z: 0 }, 0);
    place(sim, 4, { x: -5, y: 0, z: 0 }, 0);
    applyDamage(sim.g, P(sim, 2), 25, { attacker: P(sim, 3), cause: 'ax14', fromPos: P(sim, 3).move.pos });
    applyDamage(sim.g, P(sim, 2), 10, { attacker: P(sim, 4), cause: 'ax14', fromPos: P(sim, 4).move.pos });
    const evs = fireUntil(sim, 1, 2);
    const kill = evs.find((e) => e.ev.e === 'kill');
    expect(kill && kill.ev.e === 'kill' ? kill.ev.assister : -1).toBe(3);
    expect(P(sim, 3).stats.assists).toBe(1);
    expect(P(sim, 4).stats.assists).toBe(0);
  });

  it('health regenerates after the delay (not in hardcore)', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    const b = place(sim, 2, { x: 0, y: 0, z: 12 }, Math.PI);
    applyDamage(sim.g, b, 60, { attacker: P(sim, 1), cause: 'ax14', fromPos: null });
    expect(b.hp).toBe(b.maxHp - 60);
    idle(sim, sim.g.rules.regenDelayMs - 200);
    expect(b.hp).toBe(b.maxHp - 60);
    idle(sim, 8000);
    expect(b.hp).toBe(b.maxHp);

    const hc = humanSim({ map: flatMap(), hardcore: true, players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    const h = place(hc, 2, { x: 0, y: 0, z: 12 }, Math.PI);
    expect(h.maxHp).toBe(30);
    applyDamage(hc.g, h, 10, { attacker: P(hc, 1), cause: 'ax14', fromPos: null });
    idle(hc, 10000);
    expect(h.hp).toBe(20);
  });

  it('spawn protection blocks damage and is cancelled by firing', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    const b = place(sim, 2, { x: 0, y: 0, z: 12 }, Math.PI, true);
    expect(b.protectedUntil).toBeGreaterThan(sim.g.time);
    const r = applyDamage(sim.g, b, 50, { attacker: P(sim, 1), cause: 'ax14', fromPos: null });
    expect(r.dealt).toBe(0);
    drive(sim, { 2: { btn: Btn.FIRE } }, 2);
    expect(b.protectedUntil).toBeLessThanOrEqual(sim.g.time);
    const r2 = applyDamage(sim.g, b, 50, { attacker: P(sim, 1), cause: 'ax14', fromPos: null });
    expect(r2.dealt).toBe(50);
  });

  it('headshots deal more damage and are reported', () => {
    const run = (part: 'head' | 'chest'): { dmg: number; head: boolean } => {
      const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
      place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
      place(sim, 2, { x: 0, y: 0, z: 6 }, Math.PI);
      // ADS first (tight spread), then a single trigger pull.
      for (let i = 0; i < 30; i++) drive(sim, { 1: { ...aimAt(sim, 1, 2, part), btn: Btn.ADS } });
      sim.drainEvents();
      drive(sim, { 1: { ...aimAt(sim, 1, 2, part), btn: Btn.ADS | Btn.FIRE } });
      drive(sim, { 1: { ...aimAt(sim, 1, 2, part), btn: Btn.ADS } }, 2);
      const hit = sim.drainEvents().find((e) => e.ev.e === 'hit');
      return hit && hit.ev.e === 'hit' ? { dmg: hit.ev.dmg, head: hit.ev.headshot } : { dmg: 0, head: false };
    };
    const head = run('head');
    const chest = run('chest');
    expect(chest.dmg).toBeGreaterThan(0);
    expect(head.head).toBe(true);
    expect(chest.head).toBe(false);
    expect(head.dmg).toBeGreaterThan(chest.dmg);
  });

  it('friendly fire: off by default, on in hardcore', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 0 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    const mate = place(sim, 2, { x: 0, y: 0, z: 8 }, 0);
    fireUntil(sim, 1, 2, 60);
    expect(mate.hp).toBe(mate.maxHp);
    const hc = humanSim({ map: flatMap(), hardcore: true, players: [{ id: 1, team: 0 }, { id: 2, team: 0 }] });
    place(hc, 1, { x: 0, y: 0, z: 0 }, 0);
    place(hc, 2, { x: 0, y: 0, z: 8 }, 0);
    const evs = fireUntil(hc, 1, 2, 60);
    expect(P(hc, 2).alive).toBe(false);
    const kill = evs.find((e) => e.ev.e === 'kill');
    expect(kill).toBeDefined();
    expect(P(hc, 1).stats.kills).toBe(0);
  });

  it('lag compensation rewinds the target to the client render time (clamped)', () => {
    const scenario = (useRewind: boolean): { hit: boolean; rewindT: number; t0: number; sim: ReturnType<typeof humanSim> } => {
      const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
      place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
      place(sim, 2, { x: 0, y: 0, z: 15 }, Math.PI);
      // Shooter aims down sights at the target's initial position (what a lagging client still renders).
      for (let i = 0; i < 20; i++) drive(sim, { 1: { ...aimAt(sim, 1, 2, 'chest'), btn: Btn.ADS } });
      const aim = aimAt(sim, 1, 2, 'chest');
      const t0 = sim.g.time;
      drive(sim, { 2: { str: 1, btn: Btn.SPRINT } }, 12);
      expect(Math.abs(P(sim, 2).move.pos.x)).toBeGreaterThan(0.6);
      sim.drainEvents();
      drive(sim, { 1: { ...aim, btn: Btn.ADS | Btn.FIRE, rt: useRewind ? t0 : sim.g.time + 16 } });
      const hit = sim.drainEvents().some((e) => e.ev.e === 'hit');
      return { hit, rewindT: P(sim, 1).rewindT, t0, sim };
    };
    const rewound = scenario(true);
    expect(rewound.hit).toBe(true);
    expect(rewound.rewindT).toBe(rewound.t0);
    const live = scenario(false);
    expect(live.hit).toBe(false);
    // Clamp: a render time older than MAX_LAG_COMP_MS is clamped.
    expect(rewindTime(10000, 9000)).toBe(10000 - MAX_LAG_COMP_MS);
    const sim = rewound.sim;
    drive(sim, { 1: { btn: Btn.ADS, rt: sim.g.time - 5000 } });
    expect(P(sim, 1).rewindT).toBe(sim.g.time - MAX_LAG_COMP_MS);
  });

  it('melee kills in one hit within range and in front', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 1.4 }, Math.PI);
    drive(sim, { 1: { yaw: 0, pitch: 0, btn: Btn.MELEE } });
    drive(sim, { 1: { yaw: 0, pitch: 0, btn: 0 } }, 20);
    const evs = sim.drainEvents();
    expect(P(sim, 2).alive).toBe(false);
    const kill = evs.find((e) => e.ev.e === 'kill');
    expect(kill && kill.ev.e === 'kill' ? kill.ev.cause : '').toBe('melee');
    // Behind the attacker: no damage.
    const s2 = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(s2, 1, { x: 0, y: 0, z: 0 }, 0);
    place(s2, 2, { x: 0, y: 0, z: -1.4 }, 0);
    drive(s2, { 1: { yaw: 0, pitch: 0, btn: Btn.MELEE } });
    drive(s2, { 1: { yaw: 0, pitch: 0, btn: 0 } }, 20);
    expect(P(s2, 2).hp).toBe(P(s2, 2).maxHp);
  });

  it('walls block bullets', () => {
    const sim = humanSim({ map: flatMap([box({ x: -3, y: 0, z: 5 }, { x: 3, y: 4, z: 5.5 })]), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: 10 }, Math.PI);
    fireUntil(sim, 1, 2, 60);
    expect(P(sim, 2).hp).toBe(P(sim, 2).maxHp);
  });

  it('falling out of bounds kills (suicide, no killer credit)', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    const a = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    a.move.pos.y = -20;
    drive(sim, { 1: {} }, 2);
    const evs = sim.drainEvents();
    expect(a.alive).toBe(false);
    const kill = evs.find((e) => e.ev.e === 'kill');
    expect(kill && kill.ev.e === 'kill' ? kill.ev.killer : 99).toBeNull();
    expect(a.stats.deaths).toBe(1);
  });
});

describe('recon assist', () => {
  const setup = () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 0 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 });
    place(sim, 2, { x: 0, y: 0, z: 12 });
    place(sim, 3, { x: 20, y: 0, z: 0 });
    return sim;
  };
  const kill = (sim: ReturnType<typeof setup>) => {
    sim.drainEvents();
    killPlayer(sim.g, P(sim, 2), { attacker: P(sim, 1), cause: 'ax14', fromPos: null });
    return sim.drainEvents().flatMap((e) => (e.ev.e === 'score' && e.ev.reason === 'recon_assist' ? [[e.ev.id, e.ev.amount]] : []));
  };

  it('goes to the ally whose recon still marks the victim', () => {
    const sim = setup();
    setReveal(P(sim, 2), 0, sim.g.time + 1000, 3);
    revealToEnemies(sim.g, P(sim, 2), sim.g.time + 5000, false); // the victim also fired: that has no author
    expect(kill(sim)).toEqual([[3, 25]]);
  });

  it('not once it expired, nor to the killer, nor on top of a damage assist, nor for a reveal by firing', () => {
    let sim = setup();
    setReveal(P(sim, 2), 0, sim.g.time + 200, 3);
    idle(sim, 400);
    expect(kill(sim)).toEqual([]);
    sim = setup();
    setReveal(P(sim, 2), 0, sim.g.time + 1000, 1);
    expect(kill(sim)).toEqual([]);
    sim = setup();
    setReveal(P(sim, 2), 0, sim.g.time + 1000, 3);
    applyDamage(sim.g, P(sim, 2), 30, { attacker: P(sim, 3), cause: 'ax14', fromPos: null });
    expect(kill(sim)).toEqual([]);
    sim = setup();
    revealToEnemies(sim.g, P(sim, 2), sim.g.time + 5000, false);
    expect(kill(sim)).toEqual([]);
  });

  it('the recon pulse itself signs its marks', () => {
    const sim = setup();
    const p3 = P(sim, 3);
    place(sim, 3, { x: 5, y: 0, z: 5 });
    p3.lo.ability = 'recon_pulse';
    p3.abilityCooldownMs = 0;
    drive(sim, { 3: { btn: Btn.ABILITY } }, 2);
    expect(kill(sim)).toEqual([[3, 25]]);
  });
});

describe('best play', () => {
  it('is always a kill that can be replayed', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 });
    place(sim, 2, { x: 0, y: 0, z: 12 });
    place(sim, 3, { x: 5, y: 0, z: 12 });
    idle(sim, 1000);
    killPlayer(sim.g, P(sim, 2), { attacker: P(sim, 1), cause: 'ax14', fromPos: null });
    expect(sim.g.bestPlay?.data.victimId).toBe(2);
    // The killer dies and his grenade makes a double kill 1.5 s later: more points, no footage of him.
    killPlayer(sim.g, P(sim, 1), { attacker: null, cause: 'fall', fromPos: null });
    idle(sim, 1500);
    P(sim, 1).lastKillAt = sim.g.time;
    P(sim, 1).killChain = 1;
    killPlayer(sim.g, P(sim, 3), { attacker: P(sim, 1), cause: 'frag', fromPos: null, explosive: true });
    expect(P(sim, 1).killChain).toBe(2);
    expect(sim.g.bestPlay?.data.victimId).toBe(2);
    expect(isReplayable(sim.g.bestPlay?.data)).toBe(true);
  });
});
