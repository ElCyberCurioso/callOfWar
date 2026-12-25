/** Dianas: impactos con la balística compartida, perdigones, abatibles, móviles y explosiones. */
import { describe, expect, it } from 'vitest';
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import { RANGE_TARGETS } from '@zf/shared/maps/range';
import { computeHitDamage } from '@zf/shared/sim/ballistics';
import { CollisionWorld } from '@zf/shared/sim/collision';
import type { WeaponDef } from '@zf/shared/types/content';
import type { Vec3 } from '@zf/shared/types/math';
import { FLIP_MS, HEAL_MS, TARGET_HP, TargetField, shuttle } from './targets';

const world = new CollisionWorld([]); // sin geometría: solo las dianas
const ar = WEAPON_BY_ID.ax14 as WeaponDef;
const shotgun = Object.values(WEAPON_BY_ID).find((w) => (w.pellets ?? 1) > 1) as WeaponDef;

function aimAt(from: Vec3, to: Vec3): Vec3 {
  const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const l = Math.hypot(d.x, d.y, d.z);
  return { x: d.x / l, y: d.y / l, z: d.z / l };
}

describe('range targets', () => {
  const eye = { x: -2, y: 1.62, z: -4 };

  it('resolves zone and damage exactly like the match (head and chest of T02 at ~14 m)', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t2 = f.byName('T02')!;
    const head = f.shoot(world, eye, [aimAt(eye, { x: t2.pose.pos.x, y: 1.65, z: t2.pose.pos.z })], ar, ar.stats);
    expect(head.hits).toHaveLength(1);
    const h = head.hits[0]!;
    expect(h.target.name).toBe('T02');
    expect(h.zone).toBe('head');
    expect(h.headshot).toBe(true);
    expect(h.damage).toBe(computeHitDamage(ar, ar.stats, 'head', h.dist));
    expect(h.dist).toBeGreaterThan(13);
    expect(h.dist).toBeLessThan(15);
    const chest = f.shoot(world, eye, [aimAt(eye, { x: t2.pose.pos.x, y: 1.3, z: t2.pose.pos.z })], ar, ar.stats);
    expect(chest.hits[0]!.zone).toBe('chest');
    expect(t2.hp).toBe(TARGET_HP - h.damage - chest.hits[0]!.damage);
  });

  it('misses report Infinity per pellet and do not touch any target', () => {
    const f = new TargetField(RANGE_TARGETS);
    const out = f.shoot(world, eye, [{ x: 0, y: 1, z: 0 }], ar, ar.stats);
    expect(out.hits).toHaveLength(0);
    expect(out.pelletDist).toEqual([Infinity]);
    expect(f.targets.every((x) => x.hp === TARGET_HP)).toBe(true);
  });

  it('adds every pellet of a shotgun blast on the same target', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t2 = f.byName('T02')!;
    const n = shotgun.pellets ?? 1;
    const dir = aimAt(eye, { x: t2.pose.pos.x, y: 1.3, z: t2.pose.pos.z });
    const out = f.shoot(world, eye, Array.from({ length: n }, () => dir), shotgun, shotgun.stats);
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]!.pellets).toBe(n);
    expect(out.hits[0]!.damage).toBeCloseTo(n * computeHitDamage(shotgun, shotgun.stats, 'chest', out.hits[0]!.dist), 6);
  });

  it('a downed target is not hittable; it rises again in free mode and reports time to kill', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t2 = f.byName('T02')!;
    const dir = aimAt(eye, { x: t2.pose.pos.x, y: 1.65, z: t2.pose.pos.z });
    let killed = null;
    for (let i = 0; i < 10 && !killed; i++) {
      f.update(100);
      killed = f.shoot(world, eye, [dir], ar, ar.stats).hits.find((h) => h.killed) ?? null;
    }
    expect(killed).not.toBeNull();
    expect(killed!.ttkMs).toBeGreaterThan(0);
    f.update(FLIP_MS + 10);
    expect(f.isUp(t2)).toBe(false);
    expect(f.shoot(world, eye, [dir], ar, ar.stats).hits).toHaveLength(0);
    for (let i = 0; i < 30; i++) f.update(100);
    expect(f.isUp(t2)).toBe(true);
    expect(t2.hp).toBe(TARGET_HP);
  });

  it('a damaged target heals after a pause, so time to kill covers one engagement', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t2 = f.byName('T02')!;
    const dir = aimAt(eye, { x: t2.pose.pos.x, y: 1.3, z: t2.pose.pos.z });
    f.shoot(world, eye, [dir], ar, ar.stats);
    f.update(HEAL_MS - 10);
    expect(t2.hp).toBeLessThan(TARGET_HP);
    f.update(20);
    expect(t2.hp).toBe(TARGET_HP);
    expect(t2.firstHitAt).toBe(-1);
  });

  it('test mode lowers everything until raised; invulnerable targets keep their health', () => {
    const f = new TargetField(RANGE_TARGETS);
    f.setTest();
    f.update(FLIP_MS + 10);
    expect(f.targets.some((x) => f.isUp(x))).toBe(false);
    const t5 = f.byName('T05')!;
    f.raise(t5);
    f.invulnerable = true;
    f.update(FLIP_MS + 10);
    const out = f.shoot(world, eye, [aimAt(eye, { x: t5.pose.pos.x, y: 1.3, z: t5.pose.pos.z })], ar, ar.stats);
    expect(out.hits[0]?.target).toBe(t5);
    expect(t5.hp).toBe(TARGET_HP);
  });

  it('moving targets shuttle within their span', () => {
    expect(shuttle(0, 8)).toBeCloseTo(0);
    expect(shuttle(4, 8)).toBeCloseTo(4);
    expect(shuttle(8, 8)).toBeCloseTo(0);
    expect(shuttle(12, 8)).toBeCloseTo(-4);
    const f = new TargetField(RANGE_TARGETS);
    const t12 = f.byName('T12')!;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 200; i++) { f.update(50); lo = Math.min(lo, t12.pose.pos.x); hi = Math.max(hi, t12.pose.pos.x); }
    expect(lo).toBeCloseTo(t12.def.pos.x - 4, 1);
    expect(hi).toBeCloseTo(t12.def.pos.x + 4, 1);
  });

  it('explosions damage targets in radius with the shared falloff', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t2 = f.byName('T02')!;
    const hits = f.explode(world, { x: t2.pose.pos.x + 1, y: 0.2, z: t2.pose.pos.z }, 5.5, 120);
    expect(hits.map((h) => h.target.name)).toContain('T02');
    expect(hits.find((h) => h.target === t2)!.damage).toBeGreaterThan(0);
    expect(hits.find((h) => h.target === t2)!.damage).toBeLessThan(120);
    expect(hits.some((h) => h.target.name === 'T09')).toBe(false);
  });

  it('reports every pellet and blast with its direction for the visuals', () => {
    const f = new TargetField(RANGE_TARGETS);
    const seen: { name: string; z: number; dz: number; bullet: boolean }[] = [];
    f.onImpact = (x, point, dir, _damage, bullet) => seen.push({ name: x.name, z: point.z, dz: dir.z, bullet });
    const t2 = f.byName('T02')!;
    const dir = aimAt(eye, { x: t2.pose.pos.x, y: 1.3, z: t2.pose.pos.z });
    f.shoot(world, eye, [dir, dir], ar, ar.stats);
    expect(seen).toHaveLength(2);
    expect(seen[0]!.name).toBe('T02');
    expect(seen[0]!.z).toBeCloseTo(t2.pose.pos.z - 0.16, 2);
    expect(seen[0]!.dz).toBeGreaterThan(0.9);
    f.explode(world, { x: t2.pose.pos.x, y: 0.2, z: t2.pose.pos.z + 1 }, 5.5, 120);
    const blast = seen.find((x) => !x.bullet && x.name === 'T02')!;
    expect(blast.dz).toBeCloseTo(-1);
  });
});
