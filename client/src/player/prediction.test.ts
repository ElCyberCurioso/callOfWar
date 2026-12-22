/**
 * Predicción + reconciliación contra el MatchSim real (mismo código que el servidor) con latencia y
 * jitter simulados sobre un canal ordenado (WebSocket/TCP), y snapshots codificados/decodificados.
 */
import { describe, expect, it } from 'vitest';
import { Btn } from '@zf/shared/constants/index';
import { DEFAULT_CLASSES } from '@zf/shared/content/classes';
import { DEFAULT_COSMETICS } from '@zf/shared/content/cosmetics';
import { resolveRules } from '@zf/shared/content/modes';
import { createMatchSim } from '@zf/shared/game/index';
import { weaponSeedFor, type PlayerStepInputs } from '@zf/shared/game/playerStep';
import { loadMap } from '@zf/shared/maps/index';
import { SnapshotDecoder, SnapshotEncoder } from '@zf/shared/protocol/codec';
import { CollisionWorld } from '@zf/shared/sim/collision';
import type { InputCmd } from '@zf/shared/sim/input';
import type { ClassLoadout } from '@zf/shared/types/content';
import { resolvePredictionLoadout } from '../weapons/weaponInfo';
import { FixedStepper, Predictor, STEP_MS } from './prediction';

const SEED = 4242;
const ME = 1;

/** Guion de entrada: recorrido con sprint, saltos, agacharse, girar, disparar y recargar. */
function script(i: number, c: InputCmd): void {
  const s = i / 60;
  c.fwd = Math.floor(s) % 7 === 6 ? -1 : 1;
  c.str = Math.floor(s / 1.5) % 3 === 1 ? 0.5 : 0;
  c.yaw = Math.round(Math.sin(s * 0.7) * 2.4 * 1e5) / 1e5;
  c.pitch = 0;
  let b = 0;
  if (Math.floor(s) % 3 !== 2) b |= Btn.SPRINT;
  if (i % 95 < 3) b |= Btn.JUMP;
  if (i % 260 > 230) b |= Btn.CROUCH;
  if (i % 200 > 120 && i % 200 < 165) b |= Btn.FIRE;
  if (i % 200 === 170) b |= Btn.RELOAD;
  if (i % 340 > 300) b |= Btn.ADS;
  c.btn = b;
}

async function run(oneWayMs: number, jitterMs: number, seconds: number) {
  const map = await loadMap('foundry');
  const rules = resolveRules('tdm');
  const cls = JSON.parse(JSON.stringify(DEFAULT_CLASSES[0])) as ClassLoadout;
  const sim = createMatchSim({ map, modeId: 'tdm', rules, seed: SEED, ranked: false });
  let rnd = 99;
  const jit = (): number => { rnd = (Math.imul(rnd, 1103515245) + 12345) >>> 0; return (rnd / 2 ** 32) * jitterMs; };
  let now = 1000;
  sim.addPlayer({ id: ME, name: 'Me', team: 0, bot: false, loadout: cls, cosmetics: DEFAULT_COSMETICS, level: 1 }, now);

  const lo = resolvePredictionLoadout(cls, null, rules, 'tdm', 1, 0, null);
  const inputs: PlayerStepInputs = { stats: lo.stats, defs: lo.defs, perks: lo.perks, rules, stunned: false, boosted: false, alive: false, frozen: false, seed: weaponSeedFor(SEED, ME) };
  const pred = new Predictor(new CollisionWorld(map.boxes), inputs);
  const enc = new SnapshotEncoder();
  const dec = new SnapshotDecoder();
  const up: Array<{ at: number; text: string }> = [];
  const down: Array<{ at: number; text: string }> = [];
  let lastUp = 0, lastDown = 0;
  let batch: InputCmd[] = [];
  let step = 0, maxErr = 0, sumErr = 0, nErr = 0, maxPending = 0, maxFrameJump = 0, traveled = 0;
  let shotsLocal = 0, spawns = 0;
  let nextTick = now;
  const eye = { x: 0, y: 0, z: 0 };
  const prev = { x: NaN, y: 0, z: 0 };
  const stepper = new FixedStepper();
  const end = now + seconds * 1000;
  const frame = 1000 / 144;
  while (now < end) {
    now += frame;
    // servidor (30 Hz)
    while (up.length && up[0]!.at <= now) for (const c of JSON.parse(up.shift()!.text) as InputCmd[]) sim.queueInput(ME, c);
    if (now >= nextTick) {
      nextTick += 1000 / 30;
      sim.step(now);
      sim.drainEvents();
      lastDown = Math.max(lastDown, now + oneWayMs + jit());
      down.push({ at: lastDown, text: JSON.stringify(enc.encode(sim.snapshotFor(ME))) });
    }
    // cliente
    while (down.length && down[0]!.at <= now) {
      const snap = dec.decode(JSON.parse(down.shift()!.text));
      const self = snap.self!;
      // La aparición es un teletransporte legítimo (muerto en el origen → punto de aparición): se mide aparte.
      const spawned = self.alive && !inputs.alive;
      if (spawned) spawns++;
      inputs.alive = self.alive;
      const was = pred.ready && !spawned;
      const e = pred.reconcile(self, snap.ack);
      if (spawned) { pred.snapVisual(); prev.x = NaN; }
      if (was) { maxErr = Math.max(maxErr, e); sumErr += e; nErr++; }
    }
    if (!pred.ready) continue;
    const n = stepper.advance(frame);
    for (let k = 0; k < n; k++) {
      const c: InputCmd = { seq: 0, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: 0, rt: Math.round(now) };
      script(step++, c);
      const r = pred.step(c);
      shotsLocal += r.weapon.shots.length;
      batch.push({ ...c });
      if (batch.length >= 2) {
        lastUp = Math.max(lastUp, now + oneWayMs + jit());
        up.push({ at: lastUp, text: JSON.stringify(batch) });
        batch = [];
      }
    }
    maxPending = Math.max(maxPending, pred.pendingCount);
    pred.decay(frame);
    pred.renderEye(stepper.alpha, eye);
    if (Number.isFinite(prev.x)) {
      const d = Math.hypot(eye.x - prev.x, eye.z - prev.z);
      maxFrameJump = Math.max(maxFrameJump, d);
      traveled += d;
    }
    prev.x = eye.x; prev.y = eye.y; prev.z = eye.z;
  }
  return { maxErr, avgErr: sumErr / Math.max(1, nErr), nErr, maxPending, maxFrameJump, traveled, shotsLocal, spawns, snaps: pred.snaps, stats: sim.getStats()[ME]! };
}

describe('Predictor vs MatchSim', () => {
  for (const [rtt, jitter] of [[0, 0], [30, 5], [80, 10], [150, 20], [250, 30]] as const) {
    it(`stays in sync at ${rtt} ms RTT + ${jitter} ms jitter`, async () => {
      const r = await run(rtt / 2, jitter, 20);
      expect(r.nErr).toBeGreaterThan(400);
      expect(r.traveled).toBeGreaterThan(30);
      // un único salto: la aparición inicial
      expect(r.spawns).toBe(1);
      expect(r.snaps).toBeLessThanOrEqual(1);
      expect(r.avgErr).toBeLessThan(0.001);
      expect(r.maxErr).toBeLessThan(0.02);
      // cámara: a 144 fps y ≤ ~9 m/s nunca más de ~0,1 m por frame
      expect(r.maxFrameJump).toBeLessThan(0.15);
      expect(r.shotsLocal).toBeGreaterThan(20);
      expect(Math.abs(r.shotsLocal - r.stats.shots)).toBeLessThanOrEqual(6);
    });
  }
});

describe('Predictor corrections', () => {
  async function make() {
    const map = await loadMap('foundry');
    const rules = resolveRules('tdm');
    const lo = resolvePredictionLoadout(DEFAULT_CLASSES[0]!, null, rules, 'tdm', 1, 0, null);
    const p = new Predictor(new CollisionWorld(map.boxes), { stats: lo.stats, defs: lo.defs, perks: lo.perks, rules, stunned: false, boosted: false, alive: true, frozen: false, seed: 1 });
    const sp = map.spawns[0]!;
    const self = { move: structuredClone(p.move), weapon: structuredClone(p.weapon) };
    self.move.pos = { ...sp.pos };
    return { p, self };
  }

  it('numbers inputs from ack + 1 and drops acknowledged ones', async () => {
    const { p, self } = await make();
    p.reconcile(self, 41);
    expect(p.nextSeq).toBe(42);
    const c: InputCmd = { seq: 0, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 };
    for (let i = 0; i < 5; i++) p.step(c);
    expect(c.seq).toBe(46);
    p.reconcile(self, 44);
    expect(p.pendingCount).toBe(2);
  });

  it('blends small errors over ~100 ms and snaps big ones', async () => {
    const { p, self } = await make();
    p.reconcile(self, 0);
    const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
    p.renderEye(1, a);
    self.move.pos.x += 0.4;
    expect(p.reconcile(self, 0)).toBeCloseTo(0.4, 5);
    p.renderEye(1, b);
    expect(Math.abs(b.x - a.x)).toBeLessThan(1e-6); // sin salto visible
    for (let i = 0; i < 40; i++) p.decay(1000 / 120);
    p.renderEye(1, b);
    expect(b.x - a.x).toBeGreaterThan(0.38);
    self.move.pos.x += 10;
    p.reconcile(self, 0);
    p.renderEye(1, b);
    expect(b.x - a.x).toBeGreaterThan(10);
    expect(p.snaps).toBe(1);
  });
});

describe('FixedStepper', () => {
  it('runs 60 steps per second at any frame rate and caps stalls', () => {
    for (const fps of [30, 60, 144, 240]) {
      const s = new FixedStepper();
      let n = 0;
      for (let i = 0; i < fps * 2; i++) n += s.advance(1000 / fps);
      expect(Math.abs(n - 120)).toBeLessThanOrEqual(1);
    }
    const s = new FixedStepper();
    expect(s.advance(5000)).toBe(s.maxSteps);
    expect(s.advance(STEP_MS)).toBe(1);
  });
});
