import { describe, it, expect } from 'vitest';
import { Btn } from '../constants/index';
import { DEFAULT_CLASSES } from '../content/classes';
import { WEAPON_BY_ID } from '../content/weapons';
import { resolveRules } from '../content/modes';
import type { ClassLoadout } from '../types/content';
import { MAP as foundry } from '../maps/foundry';
import { applyDamage } from './combat';
import { createMatchSim } from './index';
import type { MatchSim } from './match';
import { botInit, drive, flatMap, humanSim, idle, makeSim, P, place, playerInit, runFor } from './testkit';
import { SIM_DT_MS } from './tuning';

function loadout(patch: Partial<ClassLoadout>): ClassLoadout {
  return { ...(JSON.parse(JSON.stringify(DEFAULT_CLASSES[0])) as ClassLoadout), ...patch };
}

describe('MatchSim API', () => {
  it('createMatchSim implements IMatchSim', () => {
    const sim = createMatchSim({ map: flatMap(), modeId: 'tdm', rules: resolveRules('tdm'), seed: 7, ranked: false });
    sim.addPlayer(playerInit(1, 0), 1000);
    sim.step(1100);
    expect(sim.snapshotFor(1).self).not.toBeNull();
    expect(sim.getScoreboard().rows.length).toBe(1);
    expect(sim.getResult()).toBeNull();
    expect(sim.entityCount()).toBe(0);
    expect(Array.isArray(sim.drainEvents())).toBe(true);
  });

  it('processes one queued input per substep, acks seq, ignores stale seqs', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    const base = sim.lastProcessedSeq(1);
    for (let i = 1; i <= 5; i++) sim.queueInput(1, { seq: base + i, fwd: 1, str: 0, yaw: 0, pitch: 0, btn: 0, rt: sim.g.time });
    sim.queueInput(1, { seq: base + 2, fwd: -1, str: 0, yaw: 0, pitch: 0, btn: 0, rt: sim.g.time }); // stale
    sim.step(sim.g.time + SIM_DT_MS * 2);
    expect(sim.lastProcessedSeq(1)).toBeGreaterThanOrEqual(base + 2);
    sim.step(sim.g.time + SIM_DT_MS * 3);
    expect(sim.lastProcessedSeq(1)).toBe(base + 5);
    expect(P(sim, 1).move.pos.z).toBeGreaterThan(0);
    expect(sim.snapshotFor(1).ack).toBe(base + 5);
  });

  it('input credit lets a client catch up a burst, bounded', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }] });
    const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    idle(sim, 100); // builds credit (6 substeps)
    const base = sim.lastProcessedSeq(1);
    for (let i = 1; i <= 20; i++) sim.queueInput(1, { seq: base + i, fwd: 1, str: 0, yaw: 0, pitch: 0, btn: 0, rt: sim.g.time });
    sim.step(sim.g.time + SIM_DT_MS);
    const done = sim.lastProcessedSeq(1) - base;
    expect(done).toBeGreaterThan(1);
    expect(done).toBeLessThan(20);
    expect(p.queue.length).toBe(20 - done);
  });

  it('starved or disconnected players get idle inputs (keep stance, stop moving)', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }] });
    const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    drive(sim, { 1: { fwd: 1, btn: Btn.CROUCH } }, 30);
    const z1 = p.move.pos.z;
    idle(sim, 1000);
    expect(p.move.pos.z - z1).toBeLessThan(1.0);
    expect(p.move.stance).toBe(1);
    sim.setPlayerConnected(1, false);
    sim.queueInput(1, { seq: 999999, fwd: 1, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 });
    expect(p.queue.length).toBe(0);
    idle(sim, 500);
    expect(sim.snapshotFor(1).players.find((q) => q.id === 1)!.flags).toBeGreaterThan(0);
  });

  it('loadout changes apply on the next spawn; rules restrict weapons', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    const v0 = p.loadoutVersion;
    sim.action(1, { a: 'loadout', loadout: loadout({ primary: { weaponId: 'vx9', attachments: [], camo: 'none' } }) });
    expect(p.lo.weaponIds[0]).toBe('ax14');
    applyDamage(sim.g, p, 9999, { attacker: P(sim, 2), cause: 'ax14', fromPos: null });
    sim.action(1, { a: 'skip' });
    idle(sim, sim.g.rules.respawnDelayMs + 200);
    expect(p.alive).toBe(true);
    expect(p.lo.weaponIds[0]).toBe('vx9');
    expect(p.loadoutVersion).toBeGreaterThan(v0);
    // Snipers mode: only sniper-class primaries.
    const sn = humanSim({ map: flatMap(), mode: 'snipers', players: [{ id: 1, team: 0 }] });
    const q = P(sn, 1);
    expect(WEAPON_BY_ID[q.lo.weaponIds[0]]!.class).toBe('sniper');
    // Equal loadouts: everyone gets the same class.
    const eq = humanSim({ map: flatMap(), rules: { equalLoadouts: true }, players: [{ id: 1, team: 0, extra: { loadout: loadout({ primary: { weaponId: 'vx9', attachments: [], camo: 'none' } }) } }] });
    expect(P(eq, 1).lo.weaponIds[0]).toBe(DEFAULT_CLASSES[0]!.primary.weaponId);
  });

  it('mid-match join, replaceBot keeps team/score, changeTeam respawns on the other side', () => {
    const sim = makeSim({ map: flatMap(), mode: 'tdm' });
    sim.addPlayer(botInit(1, 0), 0);
    sim.addPlayer(botInit(2, 1), 0);
    runFor(sim, 0, 3000);
    sim.addPlayer(playerInit(3, 0), sim.g.time);
    idle(sim, 500);
    expect(P(sim, 3).alive).toBe(true);
    P(sim, 1).stats.score = 450;
    P(sim, 1).stats.kills = 3;
    sim.replaceBot(1, playerInit(10, 1));
    expect(sim.g.players.has(1)).toBe(false);
    const h = P(sim, 10);
    expect(h.bot).toBe(false);
    expect(h.team).toBe(0);
    expect(h.stats.score).toBe(450);
    expect(h.brain).toBeNull();
    // changeTeam
    sim.changeTeam(3, 1);
    expect(P(sim, 3).team).toBe(1);
    expect(P(sim, 3).alive).toBe(false);
    idle(sim, sim.g.rules.respawnDelayMs + 2500);
    expect(P(sim, 3).alive).toBe(true);
    // removePlayer keeps stats for the result
    sim.removePlayer(2);
    sim.forceEnd();
    const r = sim.getResult()!;
    expect(r.stats[2]).toBeDefined();
    expect(r.reason).toBe('host');
  });

  it('markers and quick messages go to the team; spectate a teammate while dead', () => {
    const sim = humanSim({ map: flatMap(), players: [{ id: 1, team: 0 }, { id: 2, team: 0 }, { id: 3, team: 1 }] });
    sim.action(1, { a: 'marker', pos: { x: 1, y: 0, z: 2 }, kind: 'enemy' });
    sim.action(1, { a: 'quick', msg: 0 });
    const evs = sim.drainEvents();
    const m = evs.find((e) => e.ev.e === 'marker');
    expect(m?.to).toEqual({ team: 0 });
    expect(evs.filter((e) => e.ev.e === 'quick').length).toBe(0); // rate limited (800 ms)
    idle(sim, 900);
    sim.action(1, { a: 'quick', msg: 0 });
    expect(sim.drainEvents().some((e) => e.ev.e === 'quick')).toBe(true);
    P(sim, 1).protectedUntil = 0;
    applyDamage(sim.g, P(sim, 1), 9999, { attacker: P(sim, 3), cause: 'ax14', fromPos: null });
    expect(P(sim, 1).alive).toBe(false);
    sim.action(1, { a: 'spectate', target: 3 }); // enemy: refused
    expect(P(sim, 1).spectating).toBeNull();
    sim.action(1, { a: 'spectate', target: 2 });
    expect(P(sim, 1).spectating).toBe(2);
  });
});

describe('determinism', () => {
  const run = (seed: number): string => {
    const sim = makeSim({ map: foundry, mode: 'dom', seed, rules: { scoreLimit: 0, timeLimitSec: 0 } });
    for (let i = 1; i <= 6; i++) sim.addPlayer(botInit(i, i <= 3 ? 0 : 1, 'veteran'), 0);
    sim.addPlayer(playerInit(20, 0), 0);
    let seq = 0;
    const snaps: string[] = [];
    runFor(sim, 0, 15000, 1000 / 30, (now) => {
      // Scripted human input: walk forward, turn, fire periodically.
      for (let k = 0; k < 2; k++) {
        seq++;
        sim.queueInput(20, { seq, fwd: 1, str: Math.sin(seq / 20), yaw: seq * 0.01, pitch: 0, btn: seq % 40 < 10 ? Btn.FIRE : 0, rt: now - 50 });
      }
      if (Math.round(now) % 1000 < 34) snaps.push(JSON.stringify(sim.snapshotFor(20)));
    });
    snaps.push(JSON.stringify(sim.snapshotSpectator()));
    snaps.push(JSON.stringify(sim.getScoreboard()));
    return snaps.join('\n');
  };

  it('two sims with the same seed and inputs produce identical snapshots', () => {
    const a = run(42);
    const b = run(42);
    expect(a.length).toBeGreaterThan(1000);
    expect(a === b).toBe(true);
    const c = run(43);
    expect(c === a).toBe(false);
  }, 60000);
});

void (null as unknown as MatchSim);
