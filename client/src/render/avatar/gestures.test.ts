import { describe, expect, it } from 'vitest';
import { PF } from '@zf/shared/types/game';
import { B, Gestures, SWAP_AT, type GestureKind } from './gestures';

const DT = 1 / 60;
const KINDS: readonly (readonly [GestureKind, number])[] = [
  ['switch', PF.SWITCHING], ['melee', PF.MELEE], ['throw', PF.THROWING], ['device', PF.DEVICE], ['call', PF.DEVICE | PF.CALLING],
  ['work', PF.INTERACTING], ['mantle', PF.MANTLE], ['inspect', PF.INSPECT], ['stun', PF.STUNNED], ['blind', PF.BLINDED],
];
const run = (g: Gestures, sec: number, flags: number, speed = 0): void => {
  for (let t = 0; t < sec; t += DT) g.update(DT, flags, false, speed);
};
const size = (g: Gestures): number => Math.max(...[...g.body, ...g.gun].map(Math.abs), g.left.w, g.right.w);
/** Everything that is seen of a gesture. */
const seen = (g: Gestures): number[] => [...g.body, ...g.gun, g.left.w, g.right.w];

describe('gestures of the soldier', () => {
  it('does nothing without flags', () => {
    const g = new Gestures();
    run(g, 0.5, 0);
    expect(size(g)).toBe(0);
    expect(g.prop).toBeNull();
  });

  it.each(KINDS)('%s: starts softly, is seen, and goes away without jumps when its flag drops halfway', (kind, flag) => {
    const g = new Gestures();
    let peak = 0;
    let before = seen(g);
    let jump = 0;
    const step = (flags: number): void => {
      g.update(DT, flags, false, 0);
      const now = seen(g);
      expect(now.every(Number.isFinite)).toBe(true);
      jump = Math.max(jump, ...now.map((v, i) => Math.abs(v - before[i]!)));
      before = now;
      peak = Math.max(peak, size(g));
    };
    for (let i = 0; i < 12; i++) step(flag);
    expect(g.progress(kind)).toBeGreaterThan(0);
    for (let i = 0; i < 90; i++) step(0);
    expect(peak).toBeGreaterThan(0.05);
    expect(jump).toBeLessThan(0.36);
    expect(size(g)).toBe(0);
    expect(g.progress(kind)).toBe(-1);
  });

  it.each(KINDS)('%s: the hands never go further than the arm', (_, flag) => {
    const g = new Gestures();
    for (let t = 0; t < 2.5; t += DT) {
      g.update(DT, flag, false, 0);
      for (const [h, side] of [[g.left, -1], [g.right, 1]] as const) {
        if (h.w < 0.5) continue;
        expect(Math.hypot(h.pos.x - side * 0.205, h.pos.y - 0.2, h.pos.z)).toBeLessThan(0.55);
        expect(h.rot.length()).toBeCloseTo(1, 3);
      }
    }
  });

  it('holds the next weapon back until the old one is out of the way', () => {
    const g = new Gestures();
    expect(g.stowing).toBe(false);
    run(g, 0.78 * SWAP_AT - 0.05, PF.SWITCHING);
    expect(g.stowing).toBe(true);
    run(g, 0.1, PF.SWITCHING);
    expect(g.stowing).toBe(false);
  });

  it('a throw started by its event goes on when the flag arrives later', () => {
    const g = new Gestures();
    g.play('throw');
    run(g, 0.2, 0);
    const p = g.progress('throw');
    run(g, 0.05, PF.THROWING);
    expect(g.progress('throw')).toBeGreaterThan(p);
    g.play('throw');
    expect(g.progress('throw')).toBeGreaterThan(p);
  });

  it('calls a streak with the tablet standing and with the radio on the run, in one gesture', () => {
    for (const [speed, prop] of [[0, 'tableta'], [5, 'radio']] as const) {
      const g = new Gestures();
      run(g, 0.6, PF.DEVICE | PF.CALLING, speed);
      expect(g.prop).toBe(prop);
      expect(g.progress('device')).toBe(-1);
      expect(g.left.w).toBeGreaterThan(0.95);
      expect(g.right.w).toBe(0);
    }
  });

  it('works kneeling and with both hands for as long as it takes', () => {
    const g = new Gestures();
    run(g, 7, PF.INTERACTING);
    expect(g.body[B.crouch]).toBeGreaterThan(0.95);
    expect(Math.min(g.left.w, g.right.w)).toBeGreaterThan(0.95);
  });

  it('reset leaves nothing behind', () => {
    const g = new Gestures();
    run(g, 0.3, PF.THROWING | PF.STUNNED);
    g.reset();
    g.update(DT, 0, false, 0);
    expect(size(g)).toBe(0);
  });
});
