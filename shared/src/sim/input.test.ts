import { describe, expect, it } from 'vitest';
import { Btn } from '../constants/index';
import { BTN_ALL_MASK, MAX_PITCH_RAD, pressed, released, sanitizeInput } from './input';
import { createRng, hash2, hash32, hash4, hashString, rngInt, rngNext } from './rng';
import { dirFromYawPitch, wrapAngle } from './vec';

describe('sanitizeInput', () => {
  it('clamps, normalizes and drops garbage', () => {
    const c = sanitizeInput({ seq: 12.7, fwd: 1, str: 1, yaw: 3 * Math.PI, pitch: 5, btn: Btn.FIRE | (1 << 30), rt: -5 });
    expect(c.seq).toBe(12);
    expect(Math.hypot(c.fwd, c.str)).toBeCloseTo(1, 12);
    expect(c.fwd).toBeCloseTo(Math.SQRT1_2, 12);
    expect(c.yaw).toBeCloseTo(Math.PI, 12);
    expect(c.pitch).toBe(MAX_PITCH_RAD);
    expect(c.btn).toBe(Btn.FIRE);
    expect(c.rt).toBe(0);
    const g = sanitizeInput({ seq: NaN, fwd: Infinity, str: 'x' as unknown as number, yaw: NaN, pitch: -Infinity, btn: -1, rt: NaN });
    expect(g).toEqual({ seq: 0, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: BTN_ALL_MASK, rt: 0 });
    expect(sanitizeInput({})).toEqual({ seq: 0, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 });
    const inPlace = { seq: 1, fwd: 0.5, str: -0.5, yaw: 0.2, pitch: -0.3, btn: Btn.JUMP, rt: 1234 };
    expect(sanitizeInput(inPlace, inPlace)).toBe(inPlace);
    expect(inPlace).toEqual({ seq: 1, fwd: 0.5, str: -0.5, yaw: 0.2, pitch: -0.3, btn: Btn.JUMP, rt: 1234 });
  });

  it('edge helpers', () => {
    expect(pressed(Btn.JUMP, 0, Btn.JUMP)).toBe(true);
    expect(pressed(Btn.JUMP, Btn.JUMP, Btn.JUMP)).toBe(false);
    expect(released(0, Btn.JUMP, Btn.JUMP)).toBe(true);
  });
});

describe('rng / vec', () => {
  it('rng is deterministic and in range', () => {
    const a = createRng(7);
    const b = createRng(7);
    for (let i = 0; i < 100; i++) {
      const x = rngNext(a);
      expect(x).toBe(rngNext(b));
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    const r = createRng(1);
    for (let i = 0; i < 100; i++) {
      const v = rngInt(r, 3, 5);
      expect(v === 3 || v === 4 || v === 5).toBe(true);
    }
    expect(hash2(1, 2)).toBe(hash32(1, 2));
    expect(hash4(1, 2, 3, 4)).toBe(hash32(1, 2, 3, 4));
    expect(hash32(1, 2)).not.toBe(hash32(2, 1));
    expect(hashString('abc')).toBe(hashString('abc'));
  });

  it('dirFromYawPitch follows the coordinate convention', () => {
    const f = dirFromYawPitch(0, 0);
    expect(f.z).toBeCloseTo(1, 12);
    const r = dirFromYawPitch(Math.PI / 2, 0);
    expect(r.x).toBeCloseTo(1, 12);
    const up = dirFromYawPitch(0, Math.PI / 4);
    expect(up.y).toBeCloseTo(Math.SQRT1_2, 12);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(7)).toBeCloseTo(7 - 2 * Math.PI, 12);
  });
});
