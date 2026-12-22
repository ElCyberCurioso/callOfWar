/**
 * «Lo que ves es donde das»: el cliente apunta a la pose INTERPOLADA que dibuja (≈100 ms en el pasado) de un
 * enemigo que se mueve lateralmente y envía `rt`; el servidor debe rebobinar a ese mismo instante e impactar.
 */
import { describe, expect, it } from 'vitest';
import { Btn } from '@zf/shared/constants/index';
import { createMatchSim } from '@zf/shared/game/index';
import { resolveRules } from '@zf/shared/content/modes';
import { flatMap, place, playerInit } from '@zf/shared/game/testkit';
import type { MatchSim } from '@zf/shared/game/match';
import { SnapshotDecoder, SnapshotEncoder } from '@zf/shared/protocol/codec';
import { Interpolator, newPose } from './interpolation';

function run(oneWay: number, lead: boolean): { shots: number; hits: number } {
  const map = flatMap();
  const sim = createMatchSim({ map, modeId: 'tdm', rules: resolveRules('tdm', { infiniteAmmo: true, maxHealth: 200 }), seed: 5, ranked: false }) as MatchSim;
  let now = 1000;
  sim.addPlayer(playerInit(1, 0), now);
  sim.addPlayer(playerInit(2, 1), now);
  for (let i = 0; i < 10; i++) { now += 1000 / 30; sim.step(now); }
  place(sim, 1, { x: 0, y: 0, z: -9 }, 0);
  place(sim, 2, { x: 0, y: 0, z: 9 }, Math.PI);
  sim.drainEvents();
  const enc = new SnapshotEncoder(), dec = new SnapshotDecoder(), interp = new Interpolator();
  const up: Array<{ at: number; f: () => void }> = [], down: Array<{ at: number; f: () => void }> = [];
  let seqA = sim.lastProcessedSeq(1), seqB = sim.lastProcessedSeq(2);
  const pose = newPose();
  let eye: { x: number; y: number; z: number } | null = null;
  let hits = 0, nextTick = now, step = 0;
  const shots0 = sim.getStats()[1]!.shots;
  const end = now + 10_000;
  while (now < end) {
    now += 1000 / 60;
    while (up.length && up[0]!.at <= now) up.shift()!.f();
    // objetivo: vaivén lateral a velocidad de carrera, sin latencia propia
    sim.queueInput(2, { seq: ++seqB, fwd: 0, str: Math.floor(step / 45) % 2 ? 1 : -1, yaw: Math.PI, pitch: 0, btn: 0, rt: Math.round(now) });
    if (now >= nextTick) {
      nextTick += 1000 / 30;
      sim.step(now);
      const target = sim.g.players.get(2)!;
      target.hp = target.maxHp; // blanco indestructible
      for (const o of sim.drainEvents()) if (o.ev.e === 'hit') hits++;
      const wire = JSON.stringify(enc.encode(sim.snapshotFor(1)));
      down.push({ at: now + oneWay, f: () => {
        const s = dec.decode(JSON.parse(wire));
        interp.ingest(s.time, s.players, 1);
        if (s.self) eye = { x: s.self.move.pos.x, y: s.self.move.pos.y + 1.62, z: s.self.move.pos.z };
      } });
    }
    while (down.length && down[0]!.at <= now) down.shift()!.f();
    step++;
    const rt = interp.renderTime(now); // reloj sincronizado: serverNow = now
    const buf = interp.buffers.get(2);
    let yaw = 0, pitch = 0, btn = 0;
    if (eye && buf?.sample(rt, pose)) {
      const e = eye as { x: number; y: number; z: number };
      const dx = pose.pos.x - e.x, dy = pose.pos.y + 1.2 - e.y, dz = pose.pos.z - e.z;
      yaw = Math.atan2(dx, dz); pitch = Math.atan2(dy, Math.hypot(dx, dz));
      btn = Btn.ADS | (step > 60 && step % 20 < 2 ? Btn.FIRE : 0);
    }
    const cmd = { seq: ++seqA, fwd: 0, str: 0, yaw, pitch, btn, rt: Math.round(lead ? now : rt) };
    up.push({ at: now + oneWay, f: () => sim.queueInput(1, cmd) });
  }
  return { shots: sim.getStats()[1]!.shots - shots0, hits };
}

describe('aim at the rendered (interpolated) enemy', () => {
  for (const oneWay of [0, 40, 75]) {
    it(`hits a strafing target at ${oneWay * 2} ms RTT`, () => {
      const r = run(oneWay, false);
      expect(r.shots).toBeGreaterThan(20);
      expect(r.hits / r.shots).toBeGreaterThan(0.9);
    });
  }
  it('misses if the client lies about the render time (the test discriminates)', () => {
    const good = run(40, false), bad = run(40, true);
    expect(bad.hits / bad.shots).toBeLessThan(good.hits / good.shots);
  });
});
