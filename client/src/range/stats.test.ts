/** Estadísticas en vivo: precisión, DPS, TTK y trazado. */
import { describe, expect, it } from 'vitest';
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import { computeHitDamage } from '@zf/shared/sim/ballistics';
import { fireIntervalMs } from '@zf/shared/sim/weapon';
import type { WeaponDef } from '@zf/shared/types/content';
import { RangeStats, TRACE_GAP_MS, theoreticalTtk } from './stats';
import { TargetField, type TargetHit } from './targets';
import { RANGE_TARGETS } from '@zf/shared/maps/range';

const field = new TargetField(RANGE_TARGETS);
const target = field.targets[0]!;
const hit = (damage: number, o: Partial<TargetHit> = {}): TargetHit => ({ target, damage, zone: 'chest', headshot: false, dist: 12, pellets: 1, killed: false, ttkMs: 0, point: { x: 0, y: 0, z: 0 }, ...o });
const fwd = [{ x: 0, y: 0, z: 1 }];

describe('theoretical time to kill', () => {
  it('automatic rifle: shots × interval', () => {
    const w = WEAPON_BY_ID.ax14 as WeaponDef;
    const per = computeHitDamage(w, w.stats, 'chest', 10);
    const shots = Math.ceil(100 / per);
    expect(theoreticalTtk(w, w.stats, 'chest', 10)).toEqual({ shots, ttkMs: (shots - 1) * fireIntervalMs(w.stats) });
  });
  it('one-shot weapons are 0 ms; out of range is null', () => {
    const sniper = Object.values(WEAPON_BY_ID).find((w) => w.class === 'sniper' && computeHitDamage(w, w.stats, 'chest', 30) >= 100)!;
    expect(theoreticalTtk(sniper, sniper.stats, 'chest', 30)).toEqual({ shots: 1, ttkMs: 0 });
    expect(theoreticalTtk(sniper, sniper.stats, 'chest', sniper.stats.maxRange + 1)).toBeNull();
  });
  it('burst weapons pay the pause between bursts', () => {
    const burst = Object.values(WEAPON_BY_ID).find((w) => w.fireMode === 'burst')!;
    const r = theoreticalTtk(burst, burst.stats, 'limb', 60)!;
    const iv = fireIntervalMs(burst.stats);
    expect(r.shots).toBeGreaterThan(burst.burstCount ?? 3);
    expect(r.ttkMs).toBeGreaterThan((r.shots - 1) * iv);
  });
});

describe('live stats', () => {
  it('accuracy, headshots, kills and DPS of a burst', () => {
    const s = new RangeStats();
    s.onShot(0, 0, 0, fwd, [12], [hit(30)], 100);
    s.onShot(100, 0, 0, fwd, [Infinity], [], 100);
    s.onShot(200, 0, 0, fwd, [12], [hit(45, { zone: 'head', headshot: true, killed: true, ttkMs: 200 })], 100);
    expect(s.shots).toBe(3);
    expect(s.hits).toBe(2);
    expect(s.accuracy).toBeCloseTo(2 / 3);
    expect(s.headshots).toBe(1);
    expect(s.kills).toBe(1);
    expect(s.lastTtkMs).toBe(200);
    expect(s.bestTtkMs).toBe(200);
    expect(s.lastZone).toBe('head');
    // 75 de daño en 200 ms + un intervalo de disparo
    expect(s.dps).toBeCloseTo(75 / 0.3, 6);
    s.onShot(5000, 0, 0, fwd, [12], [hit(20)], 100);
    expect(s.dps).toBeCloseTo(20 / 0.1, 6); // nueva ráfaga tras la pausa
  });

  it('traces pellets relative to the first shot and restarts after a pause', () => {
    const s = new RangeStats();
    const up = Math.sin(0.01);
    s.onShot(0, 0, 0, fwd, [12], [hit(30)], 100);
    s.onShot(100, 0, 0.01, [{ x: 0, y: up, z: Math.cos(0.01) }], [Infinity], [], 100);
    expect(s.trace).toHaveLength(2);
    expect(s.trace[1]!.y).toBeCloseTo(0.573, 2);
    expect(s.trace[1]!.hit).toBe(false);
    s.onShot(100 + TRACE_GAP_MS + 1, 0.5, 0, fwd, [12], [hit(30)], 100);
    expect(s.trace).toHaveLength(1);
    s.reset();
    expect(s.shots).toBe(0);
    expect(s.trace).toHaveLength(0);
  });
});
