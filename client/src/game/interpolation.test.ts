import { describe, expect, it } from 'vitest';
import { PF, type PlayerPublic } from '@zf/shared/types/game';
import { Interpolator, MAX_EXTRAPOLATION_MS, RemoteBuffer, angleDelta, newPose } from './interpolation';

const P = (x: number, o: Partial<PlayerPublic> = {}): PlayerPublic => ({
  id: 2, team: 1, pos: { x, y: 0, z: 0 }, vel: { x: 5, y: 0, z: 0 }, yaw: 0, pitch: 0, stance: 0, flags: PF.ALIVE, weaponId: 'ax14', ...o,
});

describe('interpolation', () => {
  it('interpolates between the surrounding snapshots', () => {
    const b = new RemoteBuffer();
    for (let i = 0; i < 6; i++) b.push(1000 + i * 33, P(i));
    const out = newPose();
    expect(b.sample(1000 + 2.5 * 33, out)).toBe(true);
    expect(out.pos.x).toBeCloseTo(2.5, 5);
    expect(out.extrapolatedMs).toBe(0);
  });

  it('takes the short way around for yaw', () => {
    const b = new RemoteBuffer();
    b.push(0, P(0, { yaw: 3.1 })); b.push(100, P(0, { yaw: -3.1 }));
    const out = newPose();
    b.sample(50, out);
    expect(Math.abs(angleDelta(out.yaw, Math.PI))).toBeLessThan(0.01);
  });

  it('extrapolates with velocity up to the limit on gaps and then freezes', () => {
    const b = new RemoteBuffer();
    b.push(0, P(0)); b.push(33, P(1));
    const out = newPose();
    b.sample(83, out);
    expect(out.pos.x).toBeCloseTo(1 + 5 * 0.05, 5);
    b.sample(33 + MAX_EXTRAPOLATION_MS, out); const lim = out.pos.x;
    b.sample(5000, out);
    expect(out.pos.x).toBe(lim);
  });

  it('does not slide across a respawn/teleport', () => {
    const b = new RemoteBuffer();
    b.push(0, P(0, { flags: 0 })); b.push(33, P(40));
    const out = newPose();
    b.sample(10, out); expect(out.pos.x).toBe(0);
    b.sample(30, out); expect(out.pos.x).toBe(40);
  });

  it('ignores duplicated/out-of-order samples and wraps the ring buffer', () => {
    const b = new RemoteBuffer();
    for (let i = 0; i < 100; i++) { b.push(i * 33, P(i)); b.push(i * 33 - 10, P(-99)); }
    const out = newPose();
    b.sample(98.5 * 33, out);
    expect(out.pos.x).toBeCloseTo(98.5, 4);
  });

  it('hides a player as soon as newer snapshots omit them (no frozen ghost) and does not slide on return', () => {
    const it2 = new Interpolator();
    const out = newPose();
    for (let i = 0; i <= 3; i++) it2.ingest(i * 33, [P(i)], 1);
    it2.ingest(132, [], 1); // el servidor deja de enviarlo
    expect(it2.sample(2, 120, out)).toBe(true);
    expect(it2.sample(2, 132, out)).toBe(false);
    it2.ingest(165, [], 1);
    it2.ingest(500, [P(10)], 1); // vuelve a verse en otro sitio
    it2.ingest(533, [P(10.2)], 1);
    expect(it2.sample(2, 300, out)).toBe(false);
    expect(it2.sample(2, 500, out)).toBe(true);
    expect(out.pos.x).toBeCloseTo(10, 5);
  });

  it('a network gap is not an absence: keeps extrapolating', () => {
    const it2 = new Interpolator();
    const out = newPose();
    it2.ingest(0, [P(0)], 1); it2.ingest(33, [P(1)], 1);
    expect(it2.sample(2, 400, out)).toBe(true);
    expect(out.extrapolatedMs).toBe(MAX_EXTRAPOLATION_MS);
  });

  it('Interpolator excludes the local player and prunes players that left', () => {
    const it2 = new Interpolator();
    it2.ingest(1000, [P(0, { id: 1 }), P(3, { id: 2 })], 1);
    expect([...it2.buffers.keys()]).toEqual([2]);
    const removed: number[] = [];
    it2.ingest(4000, [], 1);
    it2.prune(4000, 1500, (id) => removed.push(id));
    expect(removed).toEqual([2]);
    expect(it2.renderTime(1000)).toBe(900);
  });
});
