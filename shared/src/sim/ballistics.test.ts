import { describe, expect, it } from 'vitest';
import type { MapBox } from '../types/map';
import { ONE_SHOT_KILL_DAMAGE, computeHitDamage, damageAtDistance, traceShot } from './ballistics';
import { CollisionWorld } from './collision';
import type { HitPose } from './hitbox';

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<MapBox> = {}): MapBox {
  return { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, material: 'm', surface: 'concrete', ...extra };
}

const stats = { damage: 30, minDamage: 20, rangeStart: 20, rangeEnd: 40 };
const def = { zoneMult: { head: 1.5, chest: 1, stomach: 1, limb: 0.8 } };

describe('ballistics', () => {
  it('linear damage dropoff', () => {
    expect(damageAtDistance(stats, 5)).toBe(30);
    expect(damageAtDistance(stats, 20)).toBe(30);
    expect(damageAtDistance(stats, 30)).toBeCloseTo(25, 9);
    expect(damageAtDistance(stats, 40)).toBe(20);
    expect(damageAtDistance(stats, 400)).toBe(20);
  });

  it('hit damage with zones and rule options', () => {
    expect(computeHitDamage(def, stats, 'head', 10)).toBe(45);
    expect(computeHitDamage(def, stats, 'limb', 30)).toBe(20);
    expect(computeHitDamage(def, stats, 'chest', 10, { headshotsOnly: true })).toBe(0);
    expect(computeHitDamage(def, stats, 'head', 10, { headshotsOnly: true })).toBe(45);
    expect(computeHitDamage(def, stats, 'limb', 100, { oneShotKill: true })).toBe(ONE_SHOT_KILL_DAMAGE);
    expect(computeHitDamage(def, stats, 'chest', 10, { hardcoreMult: 1.5 })).toBe(45);
  });

  it('traceShot: nearest of world / players, ignores shooter, grates do not block', () => {
    const world = new CollisionWorld([
      box(-50, -1, -50, 50, 0, 50),
      box(-2, 0, 10, 2, 3, 10.3), // muro
      box(-2, 0, 5, 2, 3, 5.05, { blocksBullets: false }), // rejilla
    ]);
    const p = (x: number, z: number): HitPose => ({ pos: { x, y: 0, z }, yaw: Math.PI, stance: 0, height: 1.8 });
    const targets = [
      { id: 1, pose: p(0, 0) }, // el tirador
      { id: 2, pose: p(0, 8) }, // detrás de la rejilla, delante del muro
      { id: 3, pose: p(0, 15) }, // detrás del muro
    ];
    const origin = { x: 0, y: 1.62, z: 0 };
    const dir = { x: 0, y: 0, z: 1 };
    const r = traceShot(world, origin, dir, 100, targets, 1);
    expect(r.player?.id).toBe(2);
    expect(r.player?.zone).toBe('head');
    expect(r.world).toBeUndefined();
    expect(r.end.z).toBeCloseTo(r.player!.dist, 9);

    const r2 = traceShot(world, origin, dir, 100, [targets[0]!, targets[2]!], 1);
    expect(r2.player).toBeUndefined();
    expect(r2.world?.dist).toBeCloseTo(10, 9);
    expect(r2.world?.normal.z).toBe(-1);

    const r3 = traceShot(world, { x: 10, y: 1, z: 0 }, dir, 30, targets, 1);
    expect(r3.player).toBeUndefined();
    expect(r3.world).toBeUndefined();
    expect(r3.end).toEqual({ x: 10, y: 1, z: 30 });
  });
});
