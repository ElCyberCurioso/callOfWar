/** Movimiento visible de los muñecos: sube a tiempo, cae con rebote y las sacudidas no apartan la silueta. */
import { describe, expect, it } from 'vitest';
import { CYLINDER, hingeY, hingeZ, MAX_LEAN, MAX_SHAKE, MAX_TWIST, REST, ROD, TargetMotion } from './targetMotion';
import { FLIP_MS, UP_THRESHOLD } from './targets';

const MS = 1000 / 60;
const run = (m: TargetMotion, up: boolean, ms: number, dt = MS): number[] => {
  const out: number[] = [];
  for (let t = 0; t < ms; t += dt) { m.update(dt / 1000, up, NaN); out.push(m.tilt); }
  return out;
};

describe('range target motion', () => {
  it('is practically upright by the time the target can be hit, then overshoots a little and settles', () => {
    for (const dt of [1000 / 144, MS, 1000 / 30]) {
      const m = new TargetMotion();
      m.snap(false);
      const track: [number, number][] = [];
      for (let t = dt; t < 600; t += dt) { m.update(dt / 1000, true, NaN); track.push([t, m.tilt]); }
      for (const [t, a] of track) if (t >= FLIP_MS * UP_THRESHOLD) expect(Math.abs(a)).toBeLessThan(0.09);
      expect(track.at(-1)![1]).toBeCloseTo(0, 3);
    }
    const m = new TargetMotion();
    m.snap(false);
    expect(Math.min(...run(m, true, 400, 4))).toBeLessThan(-0.02);
  });

  it('falls faster and faster, bounces on the stop and stays there', () => {
    const m = new TargetMotion();
    const a = run(m, false, 1500, 5);
    const hit = a.findIndex((x) => x >= REST);
    expect(hit * 5).toBeGreaterThan(200);
    expect(hit * 5).toBeLessThan(500);
    expect(a[hit - 1]! - a[hit - 2]!).toBeGreaterThan(2 * (a[2]! - a[1]!));
    expect(Math.min(...a.slice(hit))).toBeLessThan(REST - 0.05);
    expect(Math.max(...a)).toBeLessThanOrEqual(REST);
    expect(a.at(-1)).toBe(REST);
  });

  it('shakes away from the bullet, twists towards the side that was hit and stays within limits under automatic fire', () => {
    const m = new TargetMotion();
    m.hit(0.2, 1.3, 0.15, 0, -1, 1, 'body');
    m.update(0.03, true, NaN);
    expect(m.shake.x).toBeGreaterThan(0);
    expect(m.twist.x).toBeGreaterThan(0);
    for (let i = 0; i < 40; i++) {
      m.hit(0.12, 1.6, 0.15, 0.2, -1, 1.6, 'head');
      m.update(0.05, true, NaN);
      expect(Math.abs(m.shake.x)).toBeLessThanOrEqual(MAX_SHAKE);
      expect(Math.abs(m.twist.x)).toBeLessThanOrEqual(MAX_TWIST);
    }
    run(m, true, 3000);
    expect(Math.abs(m.shake.x) + Math.abs(m.twist.x) + Math.abs(m.nod.x)).toBeLessThan(0.002);
  });

  it('leans on when the carriage reverses and rolls its wheels with the travel', () => {
    const m = new TargetMotion();
    let s = 0;
    for (let i = 0; i < 30; i++) { s += 0.03; m.update(0.016, true, s); }
    expect(m.lean.x).toBe(0);
    expect(m.wheel).toBeLessThan(-20);
    let peak = 0;
    for (let i = 0; i < 20; i++) { s -= 0.03; m.update(0.016, true, s); peak = Math.min(peak, m.lean.x); }
    expect(peak).toBeLessThan(-0.012);
    expect(peak).toBeGreaterThanOrEqual(-MAX_LEAN);
  });

  it('the actuator reaches the lever in both ends of the stroke', () => {
    const len = (a: number): number => Math.hypot(hingeY(ROD.y, ROD.z, a) - CYLINDER.y, hingeZ(ROD.y, ROD.z, a) - CYLINDER.z);
    // cilindro de 0,276 m y vástago de 0,298 m
    for (const a of [0, 0.5, 1, REST]) { expect(len(a)).toBeGreaterThan(0.276); expect(len(a)).toBeLessThan(0.55); }
  });
});
