import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '@zf/shared/sim/collision';
import { hasRoof, occlusionBetween, probeAcoustics } from './acoustics';
import { attenuation, nearBlend, reverbSend } from './spatial';

type Box = readonly [number, number, number, number, number, number];
const world = (...boxes: Box[]): CollisionWorld =>
  new CollisionWorld(boxes.map(([ax, ay, az, bx, by, bz]) => ({ min: { x: ax, y: ay, z: az }, max: { x: bx, y: by, z: bz }, material: 'm', surface: 'concrete' as const })));

const FLOOR: Box = [-60, -1, -60, 60, 0, 60];
const ear = { x: 0, y: 1.6, z: 0 };
/** Cuatro paredes de 3 m y techo alrededor del origen. */
const room = (r: number): Box[] => [
  [-r, 0, -r, r, 3, -r + 0.2], [-r, 0, r - 0.2, r, 3, r], [-r, 0, -r, -r + 0.2, 3, r], [r - 0.2, 0, -r, r, 3, r], [-r, 3, -r, r, 3.2, r],
];

describe('entorno', () => {
  it('campo abierto: exterior y amplio', () => {
    const e = probeAcoustics(world(FLOOR), ear);
    expect(e.indoor).toBe(0);
    expect(e.size).toBe(1);
  });
  it('cuarto cerrado: interior y pequeño; nave: interior y amplia', () => {
    const small = probeAcoustics(world(FLOOR, ...room(3)), ear);
    expect(small.indoor).toBe(1);
    expect(small.size).toBeLessThan(0.1);
    const big = probeAcoustics(world(FLOOR, ...room(14)), ear);
    expect(big.indoor).toBe(1);
    expect(big.size).toBeGreaterThan(0.7);
  });
  it('un callejón entre dos fachadas sigue siendo exterior', () => {
    const e = probeAcoustics(world(FLOOR, [-60, 0, 2, 60, 12, 3], [-60, 0, -3, 60, 12, -2]), ear);
    expect(e.indoor).toBeLessThan(0.05);
    expect(hasRoof(world(FLOOR), ear)).toBe(false);
    expect(hasRoof(world(FLOOR, ...room(3)), ear)).toBe(true);
  });
});

describe('oclusión', () => {
  const feet = { x: 0, y: 0, z: 12 };
  it('gradual: a la vista < tras una caja < tras una pared < tras un edificio', () => {
    const clear = occlusionBetween(world(FLOOR), ear, feet);
    const crate = occlusionBetween(world(FLOOR, [-0.6, 0, 6, 0.6, 1.5, 7]), ear, feet);
    const wall = occlusionBetween(world(FLOOR, [-30, 0, 6, 30, 8, 6.3]), ear, feet);
    const block = occlusionBetween(world(FLOOR, [-30, 0, 3, 30, 8, 10]), ear, feet);
    expect(clear).toBe(0);
    expect(crate).toBeGreaterThan(0.2);
    expect(crate).toBeLessThan(wall);
    expect(wall).toBeLessThan(block);
    expect(block).toBeLessThan(1);
  });
});

describe('distancia', () => {
  it('de lejos llega proporcionalmente más eco, y tras una pared también', () => {
    const ratio = (d: number, occ = 0): number => reverbSend('gunshot', d, occ) / attenuation('gunshot', d);
    expect(ratio(80)).toBeGreaterThan(ratio(10) * 2);
    expect(ratio(20, 1)).toBeGreaterThan(ratio(20));
  });
  it('las capas cercanas dejan paso al disparo lejano sin saltos', () => {
    expect(nearBlend(10)).toBe(1);
    expect(nearBlend(120)).toBe(0);
    for (let d = 30; d < 95; d += 5) {
      expect(nearBlend(d)).toBeGreaterThanOrEqual(nearBlend(d + 5));
      expect(nearBlend(d) - nearBlend(d + 5)).toBeLessThan(0.16);
    }
  });
});
