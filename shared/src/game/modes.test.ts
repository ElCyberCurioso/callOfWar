import { describe, it, expect } from 'vitest';
import { Btn } from '../constants/index';
import { GUN_GAME_PROGRESSION, MODE_PARAMS } from '../content/modes';
import type { OutEvent } from '../types/game';
import type { Vec3 } from '../types/math';
import { applyDamage } from './combat';
import { setLevel } from './modes/gun';
import type { MatchSim } from './match';
import { drive, flatMap, humanSim, idle, P, place } from './testkit';

function kill(sim: MatchSim, killer: number, victim: number, opts: { melee?: boolean } = {}): void {
  const k = P(sim, killer);
  const v = P(sim, victim);
  if (!v.alive) place(sim, victim, { x: 5, y: 0, z: 5 });
  v.protectedUntil = 0;
  applyDamage(sim.g, v, 9999, {
    attacker: killer === victim ? v : k,
    cause: opts.melee ? 'melee' : killer === victim ? 'suicide' : k.lo.weaponIds[0],
    fromPos: k.move.pos,
    melee: opts.melee === true,
  });
}

function objEvents(evs: OutEvent[], kind?: string): Array<{ kind: string; objId: string; team: number }> {
  const out: Array<{ kind: string; objId: string; team: number }> = [];
  for (const e of evs) if (e.ev.e === 'objective' && (!kind || e.ev.kind === kind)) out.push({ kind: e.ev.kind, objId: e.ev.objId, team: e.ev.team });
  return out;
}

function hold(sim: MatchSim, ids: number[], ms: number, btn = 0): OutEvent[] {
  const evs: OutEvent[] = [];
  const n = Math.round(ms / (1000 / 60));
  for (let i = 0; i < n && !sim.g.ended; i++) {
    const cmds: Record<number, { btn: number }> = {};
    for (const id of ids) cmds[id] = { btn };
    drive(sim, cmds);
    evs.push(...sim.drainEvents());
  }
  return evs;
}

describe('modes', () => {
  it('tdm: score limit ends the match with winner and MVP', () => {
    const sim = humanSim({ map: flatMap(), mode: 'tdm', rules: { scoreLimit: 3 }, players: [{ id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 });
    for (let i = 0; i < 3; i++) {
      expect(sim.getResult()).toBeNull();
      kill(sim, 1, i % 2 === 0 ? 2 : 3);
    }
    const r = sim.getResult();
    expect(r).not.toBeNull();
    expect(r!.winnerTeam).toBe(0);
    expect(r!.reason).toBe('score');
    expect(r!.mvpId).toBe(1);
    expect(r!.teamScores).toEqual([3, 0]);
    expect(r!.stats[1]!.kills).toBe(3);
  });

  it('tdm: time limit', () => {
    const sim = humanSim({ map: flatMap(), mode: 'tdm', rules: { timeLimitSec: 5, scoreLimit: 0 }, players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 });
    kill(sim, 1, 2);
    idle(sim, 5200);
    const r = sim.getResult();
    expect(r?.reason).toBe('time');
    expect(r?.winnerTeam).toBe(0);
    expect(sim.snapshotSpectator().timeLeftMs).toBe(0);
  });

  it('ffa: first to the kill limit wins', () => {
    const sim = humanSim({ map: flatMap(), mode: 'ffa', rules: { scoreLimit: 2 }, players: [{ id: 1, team: -1 }, { id: 2, team: -1 }, { id: 3, team: -1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 });
    kill(sim, 2, 3);
    kill(sim, 1, 2);
    expect(sim.getResult()).toBeNull();
    kill(sim, 1, 3);
    const r = sim.getResult();
    expect(r?.winnerId).toBe(1);
    expect(r?.winnerTeam).toBeNull();
  });

  it('domination: capture by presence, contest blocks, ticks score', () => {
    const sim = humanSim({ map: flatMap(), mode: 'dom', rules: { scoreLimit: 0, timeLimitSec: 0 }, players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 });
    place(sim, 2, { x: 30, y: 0, z: 30 });
    const half = hold(sim, [1, 2], MODE_PARAMS.dom.captureTimeMs * 0.5);
    expect(objEvents(half, 'captured')).toEqual([]);
    const zoneB = () => sim.snapshotSpectator().objective.zones.find((z) => z.id === 'B')!;
    expect(zoneB().capturingTeam).toBe(0);
    // Enemy arrives: contested, no progress.
    place(sim, 2, { x: 1, y: 0, z: 0 });
    const p0 = zoneB().progress;
    const cont = hold(sim, [1, 2], 2000);
    expect(objEvents(cont, 'contested').length).toBe(1);
    expect(zoneB().contested).toBe(true);
    expect(zoneB().progress).toBeCloseTo(p0, 5);
    // Enemy leaves: capture completes.
    place(sim, 2, { x: 30, y: 0, z: 30 });
    const rest = hold(sim, [1, 2], MODE_PARAMS.dom.captureTimeMs * 0.6);
    expect(objEvents(rest, 'captured')).toEqual([{ kind: 'captured', objId: 'B', team: 0 }]);
    expect(zoneB().owner).toBe(0);
    expect(P(sim, 1).stats.captures).toBe(1);
    const before = sim.g.teamScore[0];
    hold(sim, [1, 2], MODE_PARAMS.dom.tickIntervalMs + 100);
    expect(sim.g.teamScore[0]).toBeGreaterThan(before);
    expect(sim.g.teamScore[1]).toBe(0);
  });

  it('hardpoint: first hill after the delay, then rotates', () => {
    const P0 = MODE_PARAMS.hardpoint;
    const sim = humanSim({ map: flatMap(), mode: 'hardpoint', rules: { scoreLimit: 0, timeLimitSec: 0 }, players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    const zones = () => sim.snapshotSpectator().objective.zones;
    expect(zones().filter((z) => z.active).length).toBe(0);
    idle(sim, P0.firstHillDelayMs + 100);
    const first = zones().find((z) => z.active)!;
    expect(first).toBeDefined();
    place(sim, 1, { ...first.pos });
    place(sim, 2, { x: 35, y: 0, z: -35 });
    const evs = hold(sim, [1, 2], P0.captureTimeMs + P0.tickIntervalMs + 200);
    expect(objEvents(evs, 'captured').length).toBe(1);
    expect(sim.g.teamScore[0]).toBeGreaterThan(0);
    const evs2: OutEvent[] = [];
    idle(sim, P0.rotateMs);
    evs2.push(...sim.drainEvents());
    expect(objEvents(evs2, 'moved').length).toBe(1);
    expect(evs2.some((e) => e.ev.e === 'msg' && e.ev.key === 'hardpoint_moving')).toBe(true);
    const next = zones().find((z) => z.active)!;
    expect(next.id).not.toBe(first.id);
  });

  describe('search & destroy', () => {
    const setup = () => {
      const sim = humanSim({ map: flatMap(), mode: 'sd', rules: { roundsToWin: 3 }, players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
      return sim;
    };
    const st = (sim: MatchSim) => sim.snapshotSpectator().objective;
    const site = (sim: MatchSim, id: string): Vec3 => sim.config.map.objectives.bombSites.find((s) => s.id === id)!.pos;

    it('freeze time, plant, defuse; side swap; detonation; match end', () => {
      const sim = setup();
      expect(st(sim).round?.phase).toBe('prematch');
      expect(P(sim, 1).carrier).toBe(true);
      // Frozen: movement inputs do nothing.
      const p1 = P(sim, 1);
      const z0 = p1.move.pos.z;
      drive(sim, { 1: { fwd: 1 } }, 30);
      expect(p1.move.pos.z).toBeCloseTo(z0, 3);
      idle(sim, MODE_PARAMS.sd.freezeTimeMs);
      expect(st(sim).round?.phase).toBe('live');
      // Plant at A.
      place(sim, 1, { ...site(sim, 'A') });
      const pl = hold(sim, [1, 2], MODE_PARAMS.sd.plantTimeMs + 100, Btn.INTERACT);
      expect(objEvents(pl, 'planted').length).toBe(1);
      expect(st(sim).bomb?.planted).toBe(true);
      // Defuse.
      const bomb = [...sim.g.entities.values()].find((e) => e.kind === 'bomb')!;
      place(sim, 2, { x: bomb.pos.x + 1, y: 0, z: bomb.pos.z });
      const df: OutEvent[] = [];
      for (let i = 0; i < Math.round((MODE_PARAMS.sd.defuseTimeMs + 200) / (1000 / 60)) && objEvents(df, 'defused').length === 0; i++) {
        drive(sim, { 1: {}, 2: { btn: Btn.INTERACT } });
        df.push(...sim.drainEvents());
      }
      expect(objEvents(df, 'defused').length).toBe(1);
      expect(P(sim, 2).stats.medals).toContain('decisive_capture');
      expect(P(sim, 1).stats.medals).not.toContain('decisive_capture'); // the plant was undone
      const end1 = df.find((e) => e.ev.e === 'round' && e.ev.kind === 'end');
      expect(end1 && end1.ev.e === 'round' ? end1.ev.winnerTeam : -1).toBe(1);
      // Round 2 (attackers still team 0): attackers win by detonation.
      idle(sim, MODE_PARAMS.sd.endRoundDelayMs + MODE_PARAMS.sd.freezeTimeMs + 100);
      expect(st(sim).round?.number).toBe(2);
      expect(st(sim).round?.attackers).toBe(0);
      place(sim, 1, { ...site(sim, 'B') });
      place(sim, 2, { x: -35, y: 0, z: -35 });
      expect(P(sim, 1).carrier).toBe(true);
      hold(sim, [1, 2], MODE_PARAMS.sd.plantTimeMs + 100, Btn.INTERACT);
      place(sim, 1, { x: -35, y: 0, z: -33 });
      const det: OutEvent[] = [];
      for (let t = 0; t < MODE_PARAMS.sd.bombTimerMs + 1000 && objEvents(det, 'detonated').length === 0; t += 100) {
        idle(sim, 100);
        det.push(...sim.drainEvents());
      }
      expect(objEvents(det, 'detonated').length).toBe(1);
      expect(P(sim, 1).stats.medals.filter((m) => m === 'decisive_capture').length).toBe(1);
      expect(sim.g.teamScore).toEqual([1, 1]);
      // Side swap after roundsToWin-1 = 2 rounds.
      idle(sim, MODE_PARAMS.sd.endRoundDelayMs + 100);
      expect(st(sim).round?.number).toBe(3);
      expect(st(sim).round?.attackers).toBe(1);
      expect(P(sim, 2).carrier).toBe(true);
      // Round 3: defenders (team 0) eliminate the attacker → match over (team 0 has 2 wins? no: 1+1).
      idle(sim, MODE_PARAMS.sd.freezeTimeMs + 100);
      kill(sim, 1, 2);
      idle(sim, 100);
      expect(sim.g.teamScore).toEqual([2, 1]);
      // Dropped bomb on the carrier's death.
      expect([...sim.g.entities.values()].some((e) => e.kind === 'bomb')).toBe(true);
      idle(sim, MODE_PARAMS.sd.endRoundDelayMs + MODE_PARAMS.sd.freezeTimeMs + 100);
      kill(sim, 1, 2);
      idle(sim, 100);
      const r = sim.getResult();
      expect(r?.reason).toBe('rounds');
      expect(r?.winnerTeam).toBe(0);
    }, 30000);

    it('defenders win when the round time runs out without a plant', () => {
      const sim = humanSim({ map: flatMap(), mode: 'sd', rules: { roundTimeSec: 10 }, players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
      const evs: OutEvent[] = [];
      for (let i = 0; i < 160; i++) {
        idle(sim, 100);
        evs.push(...sim.drainEvents());
      }
      const end = evs.find((e) => e.ev.e === 'round' && e.ev.kind === 'end');
      expect(end && end.ev.e === 'round' ? [end.ev.winnerTeam, end.ev.reason] : null).toEqual([1, 'time']);
    });
  });

  it('duel: elimination wins the round', () => {
    const sim = humanSim({ map: flatMap(), mode: 'duel', players: [{ id: 1, team: 0 }, { id: 2, team: 1 }] });
    expect(P(sim, 1).alive && P(sim, 2).alive).toBe(true);
    idle(sim, MODE_PARAMS.duel.prepMs + 100);
    kill(sim, 1, 2);
    idle(sim, 50);
    expect(sim.g.teamScore).toEqual([1, 0]);
    expect(sim.drainEvents().some((e) => e.ev.e === 'round' && e.ev.kind === 'end')).toBe(true);
  });

  it('kill confirmed: confirm scores, deny does not', () => {
    const sim = humanSim({ map: flatMap(), mode: 'kc', rules: { scoreLimit: 0 }, players: [{ id: 1, team: 0 }, { id: 2, team: 1 }, { id: 3, team: 1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 });
    place(sim, 2, { x: 10, y: 0, z: 10 });
    place(sim, 3, { x: -10, y: 0, z: 10 });
    kill(sim, 1, 2);
    expect(sim.g.teamScore).toEqual([0, 0]);
    const tag = [...sim.g.entities.values()].find((e) => e.kind === 'dog_tag')!;
    expect(tag).toBeDefined();
    place(sim, 1, { x: tag.pos.x, y: 0, z: tag.pos.z });
    idle(sim, 50);
    const ev = sim.drainEvents();
    expect(objEvents(ev, 'tag_confirmed').length).toBe(1);
    expect(sim.g.teamScore).toEqual([1, 0]);
    // Deny: teammate of the victim picks the tag up.
    place(sim, 2, { x: 10, y: 0, z: -10 });
    kill(sim, 1, 2);
    const tag2 = [...sim.g.entities.values()].find((e) => e.kind === 'dog_tag')!;
    place(sim, 3, { x: tag2.pos.x, y: 0, z: tag2.pos.z });
    idle(sim, 50);
    expect(objEvents(sim.drainEvents(), 'tag_denied').length).toBe(1);
    expect(sim.g.teamScore).toEqual([1, 0]);
    expect(P(sim, 3).stats.objectives).toBe(1);
  });

  it('gun game: the new weapon has to be drawn before it shoots', () => {
    const sim = humanSim({ map: flatMap(), mode: 'gun', players: [{ id: 1, team: -1 }, { id: 2, team: -1 }] });
    const p = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 20, y: 0, z: 20 }, 0);
    setLevel(sim.g, p, 1);
    const w = p.weapon;
    expect(w.switchFresh).toBe(true);
    // there is time to see the old one go before the new one comes up
    expect(w.switchTotalMs - w.switchSwapMs).toBeGreaterThan(300);
    const total = w.switchTotalMs;
    sim.drainEvents();
    drive(sim, { 1: { btn: Btn.FIRE } }, Math.floor((total / 1000) * 60) - 1);
    expect(sim.drainEvents().some((x) => x.ev.e === 'shot')).toBe(false);
    drive(sim, { 1: { btn: 0 } }, 4);
    drive(sim, { 1: { btn: Btn.FIRE } }, 2);
    expect(sim.drainEvents().some((x) => x.ev.e === 'shot')).toBe(true);
  });

  it('gun game: progression, demotion and win with the last weapon', () => {
    const sim = humanSim({ map: flatMap(), mode: 'gun', players: [{ id: 1, team: -1 }, { id: 2, team: -1 }] });
    place(sim, 1, { x: 0, y: 0, z: 0 });
    place(sim, 2, { x: 5, y: 0, z: 5 });
    expect(P(sim, 1).lo.weaponIds[0]).toBe(GUN_GAME_PROGRESSION[0]);
    kill(sim, 1, 2);
    expect(P(sim, 1).gunLevel).toBe(1);
    expect(P(sim, 1).lo.weaponIds[0]).toBe(GUN_GAME_PROGRESSION[1]);
    // Melee demotes the victim.
    kill(sim, 2, 1, { melee: true });
    expect(P(sim, 1).gunLevel).toBe(0);
    // Suicide demotes.
    place(sim, 2, { x: 5, y: 0, z: 5 });
    setLevel(sim.g, P(sim, 2), 3);
    kill(sim, 2, 2);
    expect(P(sim, 2).gunLevel).toBe(2);
    // Final weapon kill wins.
    place(sim, 1, { x: 0, y: 0, z: 0 });
    setLevel(sim.g, P(sim, 1), GUN_GAME_PROGRESSION.length - 1);
    expect(sim.getResult()).toBeNull();
    kill(sim, 1, 2);
    expect(sim.getResult()?.winnerId).toBe(1);
  });
});
