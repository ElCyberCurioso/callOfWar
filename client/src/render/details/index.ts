/**
 * Small-scale dressing of a map on top of its boxes and props: decals (cracks, stains, leaks), debris, vegetation that
 * moves with the wind, floating dust and distant smoke. Purely visual: nothing here collides or hides a player.
 */
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { MapDef } from '@zf/shared/types/map';
import type { AssetManager } from '../../engine/assets';
import type { GraphicsSettings } from '../../engine/graphicsSettings';
import type { SurfaceAttach } from '../props/common';
import type { Steps } from '../../core/slices';
import { buildAir, type Air } from './air';
import { decalAtlasSteps, prewarmDecalAtlas } from './atlas';
import { debrisSteps } from './debris';
import { buildDecals } from './decals';
import { themeOf } from './themes';
import { buildVegetation, type Wind } from './vegetation';

export interface DetailContext {
  scene: Scene;
  map: MapDef;
  assets: AssetManager;
  gfx: GraphicsSettings;
  /** Asset scope of the map: materials and textures registered under it are freed with the map. */
  scope: string;
  root: TransformNode;
  /** Baked light, dirt and weather for lit materials (see surface/surfacePlugin.ts). */
  attach: SurfaceAttach;
  /** Highest collidable surface at (x, z) at or below fromY (−Infinity if none). */
  groundAt(x: number, z: number, fromY: number): number;
  /** Highest visible geometry above (x, z) (−Infinity under open sky). */
  coverAt(x: number, z: number): number;
}

export interface MapDetails {
  /** Per frame, with the camera position. No allocations. */
  update(dtMs: number, x: number, y: number, z: number): void;
  dispose(): void;
}

prewarmDecalAtlas();

/** Builds the dressing, a piece per step. Null when the preset is too low for it. */
export function* mapDetailsSteps(ctx: DetailContext): Steps<MapDetails | null> {
  const { gfx } = ctx;
  if (gfx.preset === 'verylow') return null;
  const theme = themeOf(ctx.map.id);
  const full = gfx.preset !== 'low';
  const meshes: Mesh[] = [];
  const wantDecals = full || gfx.decals;
  if (wantDecals) yield* decalAtlasSteps();
  const decals = wantDecals ? buildDecals(ctx) : null;
  if (decals) meshes.push(decals);
  const wind: Wind = { time: 0, strength: gfx.reduceMotion ? 0.2 : 1 };
  let air: Air | null = null;
  yield;
  if (full) {
    meshes.push(...(yield* debrisSteps(ctx, theme)));
    yield;
    const plants = buildVegetation(ctx, theme, wind);
    if (plants) meshes.push(plants);
    yield;
    if (gfx.weather) air = buildAir(ctx, theme);
    if (air) meshes.push(...air.meshes);
  }
  if (!meshes.length) return null;
  return {
    update(dtMs, x, y, z) {
      const dt = Math.min(0.1, dtMs / 1000);
      wind.time = (wind.time + dt * (gfx.reduceMotion ? 0.5 : 1)) % 3600;
      air?.update(dt, x, y, z);
    },
    dispose() {
      // materials and textures live in the map's asset scope
      for (const m of meshes) m.dispose(false, false);
      meshes.length = 0;
    },
  };
}
