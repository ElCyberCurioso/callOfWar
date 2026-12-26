import { describe, expect, it } from 'vitest';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { ABILITIES } from '@zf/shared/content/abilities';
import { STREAKS } from '@zf/shared/content/streaks';
import { Track } from '../../animation/track';
import { DEVICE_ACT, DEVICE_DROPS, deviceHand, deviceHandTurn, HeldDevice, type DeviceKind } from './heldDevice';
import { GRIP, handWeight, thumbTo, type HandWeight } from '../avatar/fpHand';

const KINDS = Object.keys(DEVICE_DROPS) as DeviceKind[];
const snap = (k: DeviceKind, g: number): number[] => {
  const h = deviceHand(k, g);
  return [h.x, h.y, h.z, h.free, h.look, ...Object.values(h.gun)];
};

describe('hand that holds the devices', () => {
  it.each(KINDS)('%s: comes from the weapon and goes back to it', (k) => {
    for (const g of [0, 1]) {
      const h = deviceHand(k, g);
      expect(h.free).toBeCloseTo(0, 4);
      expect(h.look).toBeCloseTo(0, 4);
      for (const v of Object.values(h.gun)) expect(v).toBeCloseTo(0, 4);
    }
    expect(deviceHand(k, DEVICE_ACT).free).toBe(1);
  });

  it.each(KINDS)('%s: moves without jumps, neither in place nor in turn', (k) => {
    const N = 400;
    const q = new Quaternion();
    let a = snap(k, 0);
    let qa = deviceHandTurn(deviceHand(k, 0), new Quaternion());
    for (let i = 1; i <= N; i++) {
      const b = snap(k, i / N);
      expect(b.every(Number.isFinite)).toBe(true);
      expect(Math.max(...b.map((v, j) => Math.abs(v - a[j]!)))).toBeLessThan(0.05);
      deviceHandTurn(deviceHand(k, i / N), q);
      expect(2 * Math.acos(Math.min(1, Math.abs(Quaternion.Dot(q, qa))))).toBeLessThan(0.12);
      a = b;
      qa = q.clone();
    }
  });

  it('every streak and ability has something to hold', () => {
    for (const s of STREAKS) expect(KINDS).toContain(HeldDevice.kindForStreak(s.id));
    for (const s of ABILITIES) expect(KINDS).toContain(HeldDevice.kindForAbility(s.id));
  });
});

describe('joints of the glove', () => {
  const w = (x: number, y: number, z: number): HandWeight => handWeight(x, y, z, { a: 'handL', b: 'handL', w: 0 });
  it('the wrist and the palm stay with the hand; fingertips and thumb do not', () => {
    expect(w(0, 0, 0)).toEqual({ a: 'handL', b: 'handL', w: 0 });
    expect(w(0.01, -0.05, 0)).toEqual({ a: 'handL', b: 'handL', w: 0 });
    expect(w(0.05, -0.085, 0).b).toMatch(/^fingersL/);
    expect(w(0.03, -0.055, 0.075).a).toMatch(/^thumbL/);
  });
  it('the thumb reaches where it is told', () => {
    const [d1, d2] = thumbTo([0.05, -0.08, 0.04], [0, 0.2, 1]);
    for (const d of [d1, d2, ...GRIP.thumb]) expect(Math.hypot(...d)).toBeCloseTo(1, 5);
  });
});

describe('Track', () => {
  const t = new Track([[0, 0, 5], [0.5, 1, 5], [1, 0, 5]]);
  const out = new Float64Array(2);
  it('goes through its keys and stays at the ends', () => {
    expect(t.width).toBe(2);
    expect([...t.at(0.5, out)]).toEqual([1, 5]);
    expect([...t.at(-1, out)]).toEqual([0, 5]);
    expect([...t.at(2, out)]).toEqual([0, 5]);
  });
});
