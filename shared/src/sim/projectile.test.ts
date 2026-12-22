import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../constants/index';
import type { MapBox } from '../types/map';
import { CollisionWorld } from './collision';
import { createProjectile, explosionFalloff, stepProjectile, throwVelocity } from './projectile';
import type { ProjectileParams } from './projectile';

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<MapBox> = {}): MapBox {
  return { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, material: 'm', surface: 'concrete', ...extra };
}

const FRAG: ProjectileParams = { gravity: 20, bounce: 0.45, sticky: false, radius: 0.08 };

describe('projectiles', () => {
  it('bounces off the floor and settles', () => {
    const world = new CollisionWorld([box(-50, -1, -50, 50, 0, 50, { surface: 'metal' })]);
    const p = createProjectile({ x: 0, y: 3, z: 0 }, { x: 2, y: 0, z: 0 });
    let bounces = 0;
    let surface: string | undefined;
    let settledAt = -1;
    for (let i = 0; i < 600; i++) {
      const r = stepProjectile(p, world, SIM_DT, FRAG);
      if (r.bounced) {
        bounces++;
        surface = r.surface;
      }
      expect(p.pos.y).toBeGreaterThanOrEqual(FRAG.radius - 1e-9);
      if (r.settled) {
        settledAt = i;
        break;
      }
    }
    expect(bounces).toBeGreaterThanOrEqual(1);
    expect(surface).toBe('metal');
    expect(settledAt).toBeGreaterThan(0);
    expect(p.settled).toBe(true);
    expect(p.pos.y).toBeCloseTo(FRAG.radius, 9);
    expect(p.vel).toEqual({ x: 0, y: 0, z: 0 });
    expect(p.pos.x).toBeGreaterThan(0.5);
  });

  it('does not tunnel through a 0.2 m wall at 30 m/s', () => {
    const world = new CollisionWorld([box(-50, -1, -50, 50, 0, 50), box(-5, 0, 5, 5, 4, 5.2)]);
    const p = createProjectile({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: 30 });
    let bounced = false;
    for (let i = 0; i < 300; i++) {
      const r = stepProjectile(p, world, SIM_DT, FRAG);
      bounced ||= r.bounced;
      expect(p.pos.z).toBeLessThanOrEqual(5 - FRAG.radius + 1e-9);
    }
    expect(bounced).toBe(true);
    expect(p.vel.z).toBeLessThanOrEqual(0);
  });

  it('sticky projectiles stick on first contact', () => {
    const world = new CollisionWorld([box(-50, -1, -50, 50, 0, 50), box(-5, 0, 5, 5, 4, 5.2, { surface: 'wood' })]);
    const p = createProjectile({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 2, z: 25 });
    let stuckEvents = 0;
    for (let i = 0; i < 60; i++) {
      const r = stepProjectile(p, world, SIM_DT, { ...FRAG, sticky: true, bounce: 0 });
      if (r.stuck) {
        stuckEvents++;
        expect(r.surface).toBe('wood');
      }
    }
    expect(stuckEvents).toBe(1);
    expect(p.stuck).toBe(true);
    expect(p.stuckBox).toBe(1);
    expect(p.pos.z).toBeCloseTo(5 - FRAG.radius, 6);
  });

  it('explosion falloff: linear by distance, cover reduces the factor', () => {
    const world = new CollisionWorld([box(-50, -1, -50, 50, 0, 50), box(-3, 0, 2, 3, 3, 2.3)]);
    const c = { x: 0, y: 0.08, z: 0 };
    expect(explosionFalloff(c, 6, { x: 0, y: 0, z: -3 }, world)).toBeCloseTo(0.5, 4);
    expect(explosionFalloff(c, 6, { x: 0, y: 0, z: 0 }, world)).toBeCloseTo(1 - 0.02 / 6, 9);
    expect(explosionFalloff(c, 6, { x: 0, y: 0, z: -7 }, world)).toBe(0);
    // Mismo distancia, detrás del muro (pecho y cabeza tapados) → ×0.25.
    const open = explosionFalloff(c, 6, { x: 0, y: 0, z: -3 }, world);
    const covered = explosionFalloff(c, 6, { x: 0, y: 0, z: 3 }, world);
    expect(covered).toBeCloseTo(open * 0.25, 9);
    // Muro bajo (solo tapa el pecho): sin reducción.
    const lowWall = new CollisionWorld([box(-50, -1, -50, 50, 0, 50), box(-3, 0, 2, 3, 0.8, 2.3)]);
    expect(explosionFalloff(c, 6, { x: 0, y: 0, z: 3 }, lowWall)).toBeCloseTo(open, 9);
  });

  it('throwVelocity adds loft and inherits velocity', () => {
    const v = throwVelocity(0, 0, 20, { x: 2, y: 0, z: 0 });
    expect(v.y).toBeGreaterThan(0);
    expect(v.x).toBeCloseTo(1, 9);
    expect(Math.hypot(v.x - 1, v.y, v.z)).toBeCloseTo(20, 9);
  });
});
