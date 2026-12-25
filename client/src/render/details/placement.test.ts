import { describe, expect, it } from 'vitest';
import { MAP as blackcurrent } from '@zf/shared/maps/blackcurrent';
import { MAP as foundry } from '@zf/shared/maps/foundry';
import { MAP as mirage } from '@zf/shared/maps/mirage';
import { MAP as range } from '@zf/shared/maps/range';
import { MAP as skyline } from '@zf/shared/maps/skyline';
import { MAP as terminal09 } from '@zf/shared/maps/terminal09';
import { MAP as whiteout } from '@zf/shared/maps/whiteout';
import {
  DEBRIS_MAX_HEIGHT,
  PLANT_MAX_HEIGHT,
  facePoint,
  halfExtent,
  nearKeepOut,
  planDebris,
  planDecals,
  planPiles,
  planPlants,
  solidBoxes,
  visibleBoxes,
} from './placement';
import { themeOf } from './themes';

const MAPS = [foundry, mirage, whiteout, terminal09, blackcurrent, skyline, range];

describe.each(MAPS.map((m) => [m.id, m] as const))('dressing of %s', (id, map) => {
  const theme = themeOf(id);

  it('puts rubble heaps on free floor against masonry, away from spawns and objectives', () => {
    const piles = planPiles(map, theme.piles);
    if (theme.piles) expect(piles.length).toBeGreaterThan(theme.piles / 2);
    expect(piles).toEqual(planPiles(map, theme.piles));
    const index = solidBoxes(map);
    for (const p of piles) {
      expect(nearKeepOut(map, p.x, p.y, p.z, 2.5, 3)).toBe(false);
      const [x, z] = [p.x + Math.sin(p.yaw) * 0.4, p.z + Math.cos(p.yaw) * 0.4];
      expect(Math.abs(index.floorAt(x, z, p.y + 0.05) - p.y)).toBeLessThan(0.03);
    }
  });

  it('keeps every decal inside its face and out of other boxes', () => {
    const decals = planDecals(map, 950);
    expect(decals.length).toBeGreaterThan(100);
    const index = visibleBoxes(map);
    for (const d of decals) {
      const [ex, ey] = halfExtent(d.w, d.h, d.rot);
      expect(d.u - ex).toBeGreaterThanOrEqual(d.face.u0 - 1e-6);
      expect(d.u + ex).toBeLessThanOrEqual(d.face.u1 + 1e-6);
      expect(d.v - ey).toBeGreaterThanOrEqual(d.face.v0 - 1e-6);
      expect(d.v + ey).toBeLessThanOrEqual(d.face.v1 + 1e-6);
      const [x, y, z] = facePoint(d.face, d.u, d.v, 0.004);
      expect(index.overlaps(x - 1e-4, y - 1e-4, z - 1e-4, x + 1e-4, y + 1e-4, z + 1e-4, d.face.box)).toBe(false);
    }
  });

  it('is deterministic', () => {
    expect(planDecals(map, 300)).toEqual(planDecals(map, 300));
    expect(planDebris(map, theme.debris, 40)).toEqual(planDebris(map, theme.debris, 40));
    if (theme.plants) expect(planPlants(map, theme.plants)).toEqual(planPlants(map, theme.plants));
  });

  it('leaves debris low, supported and outside solid boxes', () => {
    const pieces = planDebris(map, theme.debris, theme.clusters);
    expect(pieces.length).toBeGreaterThan(30);
    expect(DEBRIS_MAX_HEIGHT).toBeLessThanOrEqual(0.12);
    const index = solidBoxes(map);
    for (const p of pieces) {
      expect(index.overlaps(p.x - 0.01, p.y + 0.01, p.z - 0.01, p.x + 0.01, p.y + 0.02, p.z + 0.01)).toBe(false);
      expect(Math.abs(index.floorAt(p.x, p.z, p.y + 0.02) - p.y)).toBeLessThan(0.03);
    }
  });

  it('never grows tall plants or plants on spawns and objectives', () => {
    if (!theme.plants) return;
    for (const p of planPlants(map, theme.plants)) {
      expect(p.height).toBeLessThanOrEqual(PLANT_MAX_HEIGHT);
      expect(nearKeepOut(map, p.x, p.y, p.z, 1, 1.6)).toBe(false);
    }
  });
});
