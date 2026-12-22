import { describe, expect, it } from 'vitest';
import { DEFAULT_CLASSES } from '../content/classes';
import { DEFAULT_COSMETICS } from '../content/cosmetics';
import { DEFAULT_RULES } from '../content/modes';
import { StubMatchSim, stubMap } from '../room/testing/stubMatchSim';
import type { EntityState, PlayerPublic, SnapshotData } from '../types/game';
import { PF } from '../types/game';
import { SnapshotDecoder, SnapshotEncoder, utf8Length } from './codec';
import type { EncodedSnapshot } from './codec';

// `shared` compila sin DOM ni tipos de Node; los tests solo necesitan esto.
declare const console: { log(...args: unknown[]): void };

function player(id: number, t: number): PlayerPublic {
  const p: PlayerPublic = {
    id,
    team: id % 2,
    pos: { x: 10 * Math.sin(t / 10 + id) + id, y: 0.0001 * id, z: 10 * Math.cos(t / 10 + id) - id },
    vel: { x: 4.123456 * Math.cos(t / 10 + id), y: id === 3 ? -2.5 : 0, z: -4.987654 * Math.sin(t / 10 + id) },
    yaw: (t / 10 + id) % (2 * Math.PI),
    pitch: 0.1 * Math.sin(t / 7),
    stance: (id % 3) as 0 | 1 | 2,
    flags: PF.ALIVE | (t % 20 < 10 ? PF.SPRINT : 0),
    weaponId: id % 2 ? 'ax14' : 'vx9',
  };
  if (id % 2 === 0) p.hp = 100 - (t % 50) + 0.37;
  return p;
}

function entity(id: number, t: number): EntityState {
  const e: EntityState = { id, kind: 'frag', owner: 1, team: 0, pos: { x: id + t * 0.1, y: 1, z: 2 } };
  if (id % 2) e.timeLeftMs = 3000 - t * 33;
  if (id === 101) {
    e.hp = 50;
    e.maxHp = 100;
    e.state = 2;
    e.yaw = 1.2345;
  }
  return e;
}

function snap(t: number, nPlayers: number, nEnt = 0, selfOn = true): SnapshotData {
  const players = Array.from({ length: nPlayers }, (_, i) => player(i + 1, t));
  const sim = new StubMatchSim({ map: stubMap(), modeId: 'tdm', rules: DEFAULT_RULES, seed: 1, ranked: false });
  sim.addPlayer({ id: 1, name: 'A', team: 0, bot: false, loadout: DEFAULT_CLASSES[0]!, cosmetics: DEFAULT_COSMETICS, level: 1 }, 0);
  const self = selfOn ? sim.snapshotFor(1).self : null;
  if (self) {
    self.hp = 100 - (t % 7);
    self.move.pos = { ...players[0]!.pos };
    self.move.vel = { ...players[0]!.vel };
  }
  return {
    tick: t,
    time: t * 33.333,
    ack: t * 2,
    self,
    players,
    entities: Array.from({ length: nEnt }, (_, i) => entity(100 + i, t)),
    objective: { mode: 'dom', zones: [{ id: 'A', pos: { x: 1, y: 0, z: 2 }, radius: 5, owner: -1, capturingTeam: t > 5 ? 0 : -1, progress: Math.min(1, t / 37), contested: false, active: true }] },
    timeLeftMs: 600_000 - t * 33.333,
  };
}

function expectClose(dec: SnapshotData, orig: SnapshotData) {
  expect(dec.tick).toBe(orig.tick);
  expect(dec.ack).toBe(orig.ack);
  expect(Math.abs(dec.time - orig.time)).toBeLessThan(0.001);
  expect(Math.abs(dec.timeLeftMs - orig.timeLeftMs)).toBeLessThanOrEqual(50);
  const op = [...orig.players].sort((a, b) => a.id - b.id);
  expect(dec.players.map((p) => p.id)).toEqual(op.map((p) => p.id));
  dec.players.forEach((d, i) => {
    const o = op[i]!;
    expect(d.team).toBe(o.team);
    expect(d.stance).toBe(o.stance);
    expect(d.flags).toBe(o.flags);
    expect(d.weaponId).toBe(o.weaponId);
    for (const k of ['x', 'y', 'z'] as const) {
      expect(Math.abs(d.pos[k] - o.pos[k])).toBeLessThanOrEqual(0.005 + 1e-9);
      expect(Math.abs(d.vel[k] - o.vel[k])).toBeLessThanOrEqual(0.005 + 1e-9);
    }
    expect(Math.abs(d.yaw - o.yaw)).toBeLessThanOrEqual(0.0005 + 1e-9);
    expect(Math.abs(d.pitch - o.pitch)).toBeLessThanOrEqual(0.0005 + 1e-9);
    if (o.hp === undefined) expect('hp' in d).toBe(false);
    else expect(Math.abs(d.hp! - o.hp)).toBeLessThan(1);
  });
  const oe = [...orig.entities].sort((a, b) => a.id - b.id);
  expect(dec.entities.map((e) => e.id)).toEqual(oe.map((e) => e.id));
  dec.entities.forEach((d, i) => {
    const o = oe[i]!;
    expect(d.kind).toBe(o.kind);
    expect(Object.keys(d).sort()).toEqual(Object.keys(o).sort());
    if (o.timeLeftMs !== undefined) expect(Math.abs(d.timeLeftMs! - o.timeLeftMs)).toBeLessThanOrEqual(50);
    if (o.yaw !== undefined) expect(Math.abs(d.yaw! - o.yaw)).toBeLessThanOrEqual(0.0005 + 1e-9);
  });
  if (orig.self === null) expect(dec.self).toBeNull();
  else {
    expect(dec.self).not.toBeNull();
    expect(dec.self!.hp).toBe(orig.self.hp);
    expect(Math.abs(dec.self!.move.pos.x - orig.self.move.pos.x)).toBeLessThan(1e-4);
    expect(dec.self!.weapons).toEqual(orig.self.weapons);
    expect(Object.keys(dec.self!).sort()).toEqual(Object.keys(orig.self).sort());
  }
  expect(dec.objective.zones[0]?.progress ?? 0).toBeCloseTo(orig.objective.zones[0]?.progress ?? 0, 3);
}

describe('SnapshotEncoder/Decoder', () => {
  it('round-trips a stream of snapshots (deltas, additions, removals, self null)', () => {
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    for (let t = 0; t < 120; t++) {
      const s = snap(t, t < 40 ? 6 : t < 80 ? 12 : 8, t % 30 < 15 ? 3 : 1, !(t >= 50 && t < 55));
      if (t === 60) s.players = s.players.filter((p) => p.id !== 4); // desaparece (interés) y vuelve
      const msg: EncodedSnapshot = JSON.parse(JSON.stringify(enc.encode(s)));
      const out = dec.decode(msg);
      expectClose(out, s);
      expect(dec.desynced).toBe(false);
    }
  });

  it('sends only changed fields and omits unchanged players/objective/time', () => {
    const enc = new SnapshotEncoder();
    const s0 = snap(0, 4);
    const first = enc.encode(s0);
    expect(first.f).toBe(1);
    expect(first.p).toHaveLength(4);
    const s1 = { ...s0, tick: 1, players: s0.players.map((p) => ({ ...p })) };
    s1.players[0]!.pos = { ...s1.players[0]!.pos, x: s1.players[0]!.pos.x + 1 };
    s1.players[1]!.pos = { ...s1.players[1]!.pos, x: s1.players[1]!.pos.x + 0.001 }; // < cuantización
    const second = enc.encode(s1);
    expect(second.f).toBeUndefined();
    expect(second.p).toHaveLength(1);
    expect(second.p![0]![0]).toBe(s1.players[0]!.id);
    expect(second.p![0]!).toHaveLength(3); // id, máscara, x
    expect(second.o).toBeUndefined();
    expect(second.tl).toBeUndefined();
    expect(second.sf).toBeUndefined();
    const s2 = { ...s1, players: s1.players.slice(1) };
    const third = enc.encode(s2);
    expect(third.pr).toEqual([s1.players[0]!.id]);
  });

  it('reset() forces a full snapshot and the decoder recovers from desync', () => {
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    dec.decode(enc.encode(snap(0, 3)));
    enc.encode(snap(1, 3)); // perdido para el decodificador (simulación de baseline rota)
    const fresh = new SnapshotDecoder();
    fresh.decode(enc.encode(snap(2, 4)));
    expect(fresh.desynced).toBe(true);
    enc.reset();
    const full = enc.encode(snap(3, 4));
    expect(full.f).toBe(1);
    const out = fresh.decode(full);
    expect(fresh.desynced).toBe(false);
    expectClose(out, snap(3, 4));
  });

  it('measures bytes per snapshot for 12 players', () => {
    const enc = new SnapshotEncoder();
    const sizes: number[] = [];
    let full = 0;
    for (let t = 0; t < 90; t++) {
      const text = JSON.stringify({ t: 's', ...enc.encode(snap(t, 12, 4)) });
      if (t === 0) full = utf8Length(text);
      else sizes.push(utf8Length(text));
    }
    const avg = sizes.reduce((a, b) => a + b, 0) / sizes.length;
    // eslint-disable-next-line no-console
    console.log(`[codec] 12 players + 4 entities: full=${full} B, delta avg=${avg.toFixed(0)} B, max=${Math.max(...sizes)} B`);
    expect(avg).toBeLessThan(1400);
    expect(full).toBeLessThan(4000);
  });
});
