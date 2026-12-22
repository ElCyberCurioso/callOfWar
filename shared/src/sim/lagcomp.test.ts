import { describe, expect, it } from 'vitest';
import { MAX_LAG_COMP_MS } from '../constants/index';
import { PoseHistory, rewindTime } from './lagcomp';
import type { Stance } from './movement';

const pose = (x: number, yaw: number, stance: Stance = 0, height = 1.8) => ({
  pos: { x, y: 0, z: -x },
  yaw,
  pitch: x * 0.01,
  stance,
  height,
});

describe('PoseHistory', () => {
  it('interpolates between samples and clamps to the available range', () => {
    const h = new PoseHistory(8);
    expect(h.sample(0)).toBeNull();
    h.push(100, pose(0, 0));
    h.push(200, pose(10, 1));
    h.push(300, pose(20, 2, 1, 1.2));
    const s = h.sample(150)!;
    expect(s.pos.x).toBeCloseTo(5, 9);
    expect(s.pos.z).toBeCloseTo(-5, 9);
    expect(s.yaw).toBeCloseTo(0.5, 9);
    expect(s.pitch).toBeCloseTo(0.05, 9);
    expect(s.t).toBe(150);
    const s2 = h.sample(275)!;
    expect(s2.pos.x).toBeCloseTo(17.5, 9);
    expect(s2.height).toBeCloseTo(1.35, 9);
    expect(s2.stance).toBe(1);
    expect(h.sample(50)!.pos.x).toBe(0);
    expect(h.sample(999)!.pos.x).toBe(20);
    expect(h.sample(200)!.pos.x).toBe(10);
  });

  it('interpolates yaw along the shortest path', () => {
    const h = new PoseHistory(4);
    h.push(0, pose(0, Math.PI - 0.1));
    h.push(100, pose(0, -Math.PI + 0.1));
    expect(Math.abs(h.sample(50)!.yaw)).toBeCloseTo(Math.PI, 9);
  });

  it('ring buffer drops the oldest; non-monotonic pushes are ignored / overwrite', () => {
    const h = new PoseHistory(4);
    for (let i = 0; i < 10; i++) h.push(i * 10, pose(i, 0));
    expect(h.size).toBe(4);
    expect(h.oldestTime()).toBe(60);
    expect(h.newestTime()).toBe(90);
    h.push(50, pose(100, 0));
    expect(h.newestTime()).toBe(90);
    h.push(90, pose(42, 0));
    expect(h.sample(90)!.pos.x).toBe(42);
    expect(h.sample(75)!.pos.x).toBeCloseTo(7.5, 9);
    h.clear();
    expect(h.size).toBe(0);
  });

  it('rewindTime clamps the client render time', () => {
    expect(rewindTime(1000, 900)).toBe(900);
    expect(rewindTime(1000, 1200)).toBe(1000);
    expect(rewindTime(1000, 100)).toBe(1000 - MAX_LAG_COMP_MS);
    expect(rewindTime(1000, NaN)).toBe(1000);
    expect(rewindTime(1000, 500, 600)).toBe(500);
  });
});
