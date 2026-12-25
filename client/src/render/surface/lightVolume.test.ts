import { runAll } from '../../core/slices';
import { describe, expect, it } from 'vitest';
import { MAP_INFOS, loadMap } from '@zf/shared/maps/index';
import { bakeLightVolume, sampleVolume, type VolumeBox, type VolumeInput } from './lightVolume';
import { lightVolumeOf } from '../mapRenderer';

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: VolumeBox['color'] = [0.5, 0.5, 0.5]): VolumeBox => ({
  min: { x: x0, y: y0, z: z0 },
  max: { x: x1, y: y1, z: z1 },
  color,
  emissive: null,
});
const input = (boxes: VolumeBox[], over: Partial<VolumeInput> = {}): VolumeInput => ({
  boxes: [box(-10, -1, -10, 10, 0, 10), ...boxes],
  bounds: { min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 8, z: 10 } },
  sky: () => [1, 1, 1],
  toSun: { x: 0, y: 1, z: 0 },
  sun: [0, 0, 0],
  lamps: [],
  ambient: [0, 0, 0],
  ...over,
});
const at = (v: ReturnType<typeof bakeLightVolume>, x: number, y: number, z: number): { light: number; sky: number } => sampleVolume(v.irradiance, x, y, z, { light: 0, sky: 0 });

const room = (): VolumeBox[] => [box(-5, 3, -5, 5, 3.5, 5), box(-5, 0, -5, -4.5, 3, 5), box(4.5, 0, -5, 5, 3, 5), box(-5, 0, -5, 5, 3, -4.5), box(-5, 0, 4.5, 5, 3, 5)];

describe('bakeLightVolume', () => {
  it('a cielo abierto se ve todo el cielo; en una habitación cerrada, nada', () => {
    const v = bakeLightVolume(input(room()));
    expect(at(v, 8, 2, 8).sky).toBeGreaterThan(0.8);
    expect(at(v, 0, 1.5, 0)).toEqual({ light: 0, sky: 0 });
  });

  it('una lámpara ilumina la habitación por rebote y no atraviesa las paredes', () => {
    const lamp = { x: 0, y: 2.5, z: 0, color: [2, 2, 2] as const, range: 12, refDist: 4 };
    const v = bakeLightVolume(input(room(), { sky: () => [0, 0, 0], lamps: [lamp] }));
    expect(at(v, 0, 1.5, 0).light).toBeGreaterThan(0.1);
    expect(at(v, 8, 1.5, 0).light).toBeLessThan(0.02);
  });

  it('el rebote toma el color de la superficie soleada', () => {
    const red = box(3, 0, -5, 4, 5, 5, [0.8, 0.05, 0.05]);
    const v = bakeLightVolume(input([red], { sky: () => [0, 0, 0], sun: [1.5, 1.5, 1.5], toSun: { x: -0.7, y: 0.71, z: 0 } }));
    const g = v.irradiance;
    const i = ((Math.floor(0 - g.min.z) * g.ny + Math.floor(1.5 - g.min.y)) * g.nx + Math.floor(1.5 - g.min.x)) * 4;
    expect(g.data[i]!).toBeGreaterThan(g.data[i + 1]! * 1.1);
  });

  it('la ocupación marca lo sólido', () => {
    const o = bakeLightVolume(input([])).occupancy;
    const y = (h: number): number => o.data[((o.nz >> 1) * o.ny + Math.floor((h - o.min.y) / o.cell)) * o.nx + (o.nx >> 1)]!;
    expect(y(-0.5)).toBe(255);
    expect(y(2)).toBe(0);
  });

  it('todos los mapas: hay luz en cada aparición y se calcula una sola vez', async () => {
    for (const m of MAP_INFOS) {
      const map = await loadMap(m.id);
      const v = runAll(lightVolumeOf(map));
      expect(runAll(lightVolumeOf(map))).toBe(v);
      let max = 0;
      for (const s of map.spawns) max = Math.max(max, at(v, s.pos.x, s.pos.y + 1.6, s.pos.z).light);
      expect(max, m.id).toBeGreaterThan(0.03);
    }
  });
});
