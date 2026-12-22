/** Espectador: rotación de objetivos y de vistas. */
import { describe, expect, it } from 'vitest';
import { cycleTarget, nextView } from './spectator';

describe('spectator target cycling', () => {
  const ids = [3, 7, 12];
  it('walks forward and backward with wrap-around', () => {
    expect(cycleTarget(ids, null, 1)).toBe(3);
    expect(cycleTarget(ids, null, -1)).toBe(12);
    expect(cycleTarget(ids, 3, 1)).toBe(7);
    expect(cycleTarget(ids, 12, 1)).toBe(3);
    expect(cycleTarget(ids, 3, -1)).toBe(12);
    expect(cycleTarget(ids, 7, -1)).toBe(3);
  });
  it('continues from the gap when the watched player is gone', () => {
    expect(cycleTarget(ids, 8, 1)).toBe(12);
    expect(cycleTarget(ids, 8, -1)).toBe(7);
    expect(cycleTarget(ids, 20, 1)).toBe(3);
    expect(cycleTarget(ids, 1, -1)).toBe(12);
  });
  it('nobody to watch', () => {
    expect(cycleTarget([], 3, 1)).toBeNull();
    expect(cycleTarget([5], 5, 1)).toBe(5);
  });
  it('free camera only for real spectators', () => {
    expect(nextView('first', false)).toBe('third');
    expect(nextView('third', false)).toBe('first');
    expect(nextView('third', true)).toBe('free');
    expect(nextView('free', true)).toBe('first');
  });
});
