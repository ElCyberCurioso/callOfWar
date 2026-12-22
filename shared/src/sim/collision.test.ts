import { describe, expect, it } from 'vitest';
import type { MapBox } from '../types/map';
import { CollisionWorld } from './collision';

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<MapBox> = {}): MapBox {
  return { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, material: 'm', surface: 'concrete', ...extra };
}

describe('CollisionWorld.raycast', () => {
  const world = new CollisionWorld([
    box(-100, -1, -100, 100, 0, 100, { surface: 'dirt' }), // suelo enorme (lista "grande")
    box(0, 0, 0, 1, 1, 1, { surface: 'metal' }),
    box(10, 0, -1, 10.2, 3, 1, { blocksBullets: false, surface: 'metal' }), // rejilla
    box(20, 0, -1, 20.2, 3, 1, { blocksSight: false, surface: 'glass' }), // cristal
    box(30, 0, -1, 30.2, 3, 1, { collide: false }), // decorativa
  ]);

  it('hits the -X face with the correct normal and point', () => {
    const hit = world.raycast({ x: -5, y: 0.5, z: 0.5 }, { x: 1, y: 0, z: 0 }, 100, 'bullet');
    expect(hit).not.toBeNull();
    expect(hit!.dist).toBeCloseTo(5, 9);
    expect(hit!.normal).toEqual({ x: -1, y: 0, z: 0 });
    expect(hit!.point.x).toBeCloseTo(0, 9);
    expect(hit!.boxIndex).toBe(1);
    expect(hit!.surface).toBe('metal');
  });

  it('hits the top face from above and the +Z face from behind', () => {
    const top = world.raycast({ x: 0.5, y: 5, z: 0.5 }, { x: 0, y: -1, z: 0 }, 100, 'move');
    expect(top!.dist).toBeCloseTo(4, 9);
    expect(top!.normal).toEqual({ x: 0, y: 1, z: 0 });
    const back = world.raycast({ x: 0.5, y: 0.5, z: 7 }, { x: 0, y: 0, z: -1 }, 100, 'move');
    expect(back!.dist).toBeCloseTo(6, 9);
    expect(back!.normal).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('diagonal ray hits the floor', () => {
    const s = Math.SQRT1_2;
    const hit = world.raycast({ x: 50, y: 2, z: 50 }, { x: s, y: -s, z: 0 }, 100, 'bullet');
    expect(hit!.boxIndex).toBe(0);
    expect(hit!.point.y).toBeCloseTo(0, 9);
    expect(hit!.normal.y).toBe(1);
    expect(hit!.surface).toBe('dirt');
  });

  it('respects maxDist', () => {
    expect(world.raycast({ x: -5, y: 0.5, z: 0.5 }, { x: 1, y: 0, z: 0 }, 4.9, 'bullet')).toBeNull();
  });

  it('bullets pass boxes that do not block bullets; sight passes glass; decorative never blocks', () => {
    const o = { x: 5, y: 1.5, z: 0 };
    const d = { x: 1, y: 0, z: 0 };
    expect(world.raycast(o, d, 100, 'bullet')!.boxIndex).toBe(3); // atraviesa la rejilla, choca con el cristal
    expect(world.raycast(o, d, 100, 'move')!.boxIndex).toBe(2); // la rejilla sí bloquea movimiento
    expect(world.raycast(o, d, 100, 'sight')).toBeNull(); // rejilla y cristal no bloquean visión
    expect(world.segmentClear({ x: 25, y: 1, z: 0 }, { x: 35, y: 1, z: 0 }, 'bullet')).toBe(true);
    expect(world.segmentClear({ x: 15, y: 1, z: 0 }, { x: 25, y: 1, z: 0 }, 'bullet')).toBe(false);
  });

  it('origin inside a box reports dist 0', () => {
    const hit = world.raycast({ x: 0.5, y: 0.5, z: 0.5 }, { x: 1, y: 0, z: 0 }, 10, 'bullet');
    expect(hit!.dist).toBe(0);
  });
});

describe('CollisionWorld queries', () => {
  it('overlap / query / sweep / groundHeight', () => {
    const world = new CollisionWorld([box(-50, -1, -50, 50, 0, 50), box(2, 0, -1, 3, 1, 1)]);
    // Tocar no es solapar.
    expect(world.overlapsAABB({ x: -0.3, y: 0, z: -0.3 }, { x: 0.3, y: 1.8, z: 0.3 })).toBe(false);
    expect(world.overlapsAABB({ x: 1.9, y: 0.5, z: 0 }, { x: 2.1, y: 0.6, z: 0.1 })).toBe(true);
    expect(world.queryAABB({ x: 1.9, y: -0.5, z: 0 }, { x: 2.1, y: 0.6, z: 0.1 })).toEqual([0, 1]);
    // Barrido hacia la caja: se detiene en la cara.
    const allowed = world.sweepAxis({ x: -0.35, y: 0, z: -0.35 }, { x: 0.35, y: 1.8, z: 0.35 }, 0, 10);
    expect(allowed).toBeCloseTo(2 - 0.35, 9);
    expect(world.sweepHit).toBe(1);
    expect(world.groundHeight(2.5, 0, 5)).toBe(1);
    expect(world.groundHeight(2.5, 0, 0.5)).toBe(0);
    expect(world.groundHeight(1.8, 0, 5, 0.3)).toBe(1);
    expect(world.groundHeight(1.6, 0, 5, 0.3)).toBe(0);
    expect(world.groundHeight(200, 0, 5)).toBe(-Infinity);
  });

  it('dynamic boxes can be added and removed', () => {
    const world = new CollisionWorld([box(-50, -1, -50, 50, 0, 50)]);
    const o = { x: 0, y: 1, z: 0 };
    const d = { x: 0, y: 0, z: 1 };
    expect(world.raycast(o, d, 20, 'bullet')).toBeNull();
    const id = world.addDynamicBox({ min: { x: -1, y: 0, z: 5 }, max: { x: 1, y: 2, z: 5.2 } });
    const hit = world.raycast(o, d, 20, 'bullet');
    expect(hit!.boxIndex).toBe(id);
    expect(hit!.dist).toBeCloseTo(5, 9);
    expect(world.isDynamic(id)).toBe(true);
    expect(world.removeDynamicBox(id)).toBe(true);
    expect(world.removeDynamicBox(id)).toBe(false);
    expect(world.raycast(o, d, 20, 'bullet')).toBeNull();
    // Fuera de la rejilla también funciona.
    const far = world.addDynamicBox({ min: { x: 300, y: 0, z: 300 }, max: { x: 301, y: 2, z: 301 } });
    expect(world.raycast({ x: 290, y: 1, z: 300.5 }, { x: 1, y: 0, z: 0 }, 50, 'move')!.boxIndex).toBe(far);
  });

  it('long rays across many grid cells find the nearest box', () => {
    const boxes: MapBox[] = [];
    for (let i = 0; i < 40; i++) boxes.push(box(i * 5, 0, 30, i * 5 + 1, 2, 31));
    boxes.push(box(-60, 0, 100, 260, 4, 101)); // muro largo
    const world = new CollisionWorld(boxes);
    const hit = world.raycast({ x: 102.5, y: 1, z: -50 }, { x: 0, y: 0, z: 1 }, 500, 'bullet');
    expect(hit!.boxIndex).toBe(40);
    expect(hit!.dist).toBeCloseTo(150, 9);
    const n = Math.SQRT1_2;
    const diag = world.raycast({ x: 0.5 - 20, y: 1, z: 30.5 - 20 - 0.5 }, { x: n, y: 0, z: n }, 500, 'bullet');
    expect(diag).not.toBeNull();
    expect(diag!.boxIndex).toBe(0);
  });
});
