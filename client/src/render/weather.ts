/**
 * Weather particles that follow the camera: snow, rain streaks, dust, embers.
 *
 * Particles keep WORLD positions and are wrapped into a box centred on the camera, so they don't
 * move with the camera but the volume is effectively infinite. Particles below a roof/overhang
 * (coverAt(x, z) > y) are skipped, so it doesn't rain indoors. Each layer is one thin-instanced quad
 * mesh (1 draw call). Counts scale with particleScale(gfx). Zero allocations per frame.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { MapTheme } from '@zf/shared/types/map';
import type { AssetManager, SpriteKind } from '../engine/assets';
import { particleScale, type GraphicsSettings } from '../engine/graphicsSettings';
import { mulberry32 } from '../engine/proceduralTextures';
import '@babylonjs/core/Meshes/thinInstanceMesh';

export type WeatherKind = MapTheme['weather'];

interface LayerConfig {
  sprite: SpriteKind;
  count: number;
  /** Half extents of the wrap box (xz, y). */
  hxz: number;
  hy: number;
  /** Base velocity (m/s) and random spread. */
  vel: [number, number, number];
  spread: [number, number, number];
  size: [number, number];
  /** Rain: long axis along velocity with this length (m). 0 = billboard. */
  streak: number;
  color: [number, number, number];
  alpha: number;
  additive: boolean;
  /** Horizontal sway amplitude (m/s) and frequency. */
  sway: number;
  swayFreq: number;
  /** Alpha flicker (embers). */
  flicker: number;
  /** Respect roofs. */
  covered: boolean;
}

const LAYERS: Record<Exclude<WeatherKind, 'none'>, LayerConfig[]> = {
  snow: [
    { sprite: 'snowflake', count: 1500, hxz: 14, hy: 9, vel: [2.2, -1.6, 0.8], spread: [0.8, 0.5, 0.8], size: [0.05, 0.1], streak: 0, color: [1, 1, 1], alpha: 0.9, additive: false, sway: 0.7, swayFreq: 1.3, flicker: 0, covered: true },
    { sprite: 'dust', count: 40, hxz: 18, hy: 5, vel: [3.5, -0.3, 1.2], spread: [0.6, 0.2, 0.6], size: [3.5, 6], streak: 0, color: [0.92, 0.95, 1], alpha: 0.1, additive: false, sway: 0.3, swayFreq: 0.3, flicker: 0, covered: true },
  ],
  rain: [
    { sprite: 'raindrop', count: 1700, hxz: 12, hy: 8, vel: [1.5, -15, 0.6], spread: [0.4, 2.5, 0.4], size: [0.014, 0.02], streak: 0.65, color: [0.72, 0.78, 0.85], alpha: 0.38, additive: false, sway: 0, swayFreq: 0, flicker: 0, covered: true },
  ],
  dust: [
    { sprite: 'soft', count: 320, hxz: 14, hy: 5, vel: [1.4, 0.05, 0.4], spread: [0.6, 0.15, 0.6], size: [0.025, 0.06], streak: 0, color: [0.95, 0.85, 0.66], alpha: 0.55, additive: false, sway: 0.25, swayFreq: 0.6, flicker: 0, covered: false },
    { sprite: 'dust', count: 36, hxz: 20, hy: 4, vel: [2.2, 0.0, 0.7], spread: [0.5, 0.1, 0.5], size: [4, 7], streak: 0, color: [0.86, 0.74, 0.55], alpha: 0.09, additive: false, sway: 0.2, swayFreq: 0.2, flicker: 0, covered: false },
  ],
  embers: [
    { sprite: 'ember', count: 180, hxz: 14, hy: 7, vel: [0.4, 0.9, 0.2], spread: [0.5, 0.5, 0.5], size: [0.03, 0.065], streak: 0, color: [1, 0.55, 0.18], alpha: 1, additive: true, sway: 0.6, swayFreq: 1.7, flicker: 0.6, covered: false },
    { sprite: 'dust', count: 24, hxz: 18, hy: 4, vel: [0.6, 0.15, 0.3], spread: [0.3, 0.1, 0.3], size: [4, 7], streak: 0, color: [0.45, 0.33, 0.28], alpha: 0.08, additive: false, sway: 0.1, swayFreq: 0.2, flicker: 0, covered: false },
  ],
};

class WeatherLayer {
  readonly mesh: Mesh;
  private readonly mat: StandardMaterial;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly misc: Float32Array; // size, phase
  private readonly mats: Float32Array;
  private readonly cols: Float32Array;
  private active: number;
  private time = 0;

  constructor(
    scene: Scene,
    assets: AssetManager,
    readonly cfg: LayerConfig,
    private readonly max: number,
    count: number,
    seed: number,
  ) {
    const rng = mulberry32(seed);
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.misc = new Float32Array(max * 2);
    this.mats = new Float32Array(max * 16);
    this.cols = new Float32Array(max * 4);
    for (let i = 0; i < max; i++) {
      this.pos[i * 3] = (rng() * 2 - 1) * cfg.hxz;
      this.pos[i * 3 + 1] = (rng() * 2 - 1) * cfg.hy;
      this.pos[i * 3 + 2] = (rng() * 2 - 1) * cfg.hxz;
      this.vel[i * 3] = cfg.vel[0] + (rng() * 2 - 1) * cfg.spread[0];
      this.vel[i * 3 + 1] = cfg.vel[1] + (rng() * 2 - 1) * cfg.spread[1];
      this.vel[i * 3 + 2] = cfg.vel[2] + (rng() * 2 - 1) * cfg.spread[2];
      this.misc[i * 2] = cfg.size[0] + rng() * (cfg.size[1] - cfg.size[0]);
      this.misc[i * 2 + 1] = rng() * Math.PI * 2;
    }
    this.active = Math.min(max, count);
    const mat = new StandardMaterial(`weather:${cfg.sprite}`, scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.diffuseColor = Color3.White();
    mat.specularColor = Color3.Black();
    mat.diffuseTexture = assets.sprite(cfg.sprite, cfg.size[1] > 1 ? 128 : 64);
    mat.useAlphaFromDiffuseTexture = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    mat.alphaMode = cfg.additive ? 1 : 2;
    mat.fogEnabled = !cfg.additive;
    this.mat = mat;
    const mesh = CreatePlane(`weather:${cfg.sprite}`, { size: 1 }, scene);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.alphaIndex = 5;
    mesh.thinInstanceSetBuffer('matrix', this.mats, 16, false);
    mesh.thinInstanceSetBuffer('color', this.cols, 4, false);
    mesh.thinInstanceCount = 0;
    this.mesh = mesh;
  }

  setCount(n: number): void {
    this.active = Math.max(0, Math.min(this.max, n | 0));
  }

  update(dt: number, cx: number, cy: number, cz: number, wm: ArrayLike<number>, coverAt: ((x: number, z: number) => number) | null): void {
    const c = this.cfg;
    this.time += dt;
    const rx = wm[0] ?? 1,
      ry = wm[1] ?? 0,
      rz = wm[2] ?? 0;
    const ux = wm[4] ?? 0,
      uy = wm[5] ?? 1,
      uz = wm[6] ?? 0;
    const fx = wm[8] ?? 0,
      fy = wm[9] ?? 0,
      fz = wm[10] ?? 1;
    const hxz = c.hxz;
    const hy = c.hy;
    const twoXZ = hxz * 2;
    const twoY = hy * 2;
    let out = 0;
    const P = this.pos;
    const V = this.vel;
    const M = this.misc;
    const mats = this.mats;
    const cols = this.cols;
    const t = this.time;
    for (let i = 0; i < this.active; i++) {
      const i3 = i * 3;
      const phase = M[i * 2 + 1] as number;
      let sx = 0,
        sz = 0;
      if (c.sway > 0) {
        sx = Math.sin(t * c.swayFreq + phase) * c.sway;
        sz = Math.cos(t * c.swayFreq * 0.8 + phase * 1.3) * c.sway;
      }
      const vx = (V[i3] as number) + sx;
      const vy = V[i3 + 1] as number;
      const vz = (V[i3 + 2] as number) + sz;
      // world position wrapped into the camera box
      let x = (P[i3] as number) + vx * dt;
      let y = (P[i3 + 1] as number) + vy * dt;
      let z = (P[i3 + 2] as number) + vz * dt;
      let dx = x - cx;
      let dy = y - cy;
      let dz = z - cz;
      if (dx < -hxz || dx > hxz) dx = ((((dx + hxz) % twoXZ) + twoXZ) % twoXZ) - hxz;
      if (dy < -hy || dy > hy) dy = ((((dy + hy) % twoY) + twoY) % twoY) - hy;
      if (dz < -hxz || dz > hxz) dz = ((((dz + hxz) % twoXZ) + twoXZ) % twoXZ) - hxz;
      x = cx + dx;
      y = cy + dy;
      z = cz + dz;
      P[i3] = x;
      P[i3 + 1] = y;
      P[i3 + 2] = z;
      if (c.covered && coverAt && coverAt(x, z) > y) continue;
      // fade at the box border and right in front of the lens
      const ex = 1 - Math.max(Math.abs(dx) / hxz, Math.abs(dz) / hxz, Math.abs(dy) / hy);
      let a = c.alpha * Math.min(1, ex * 4);
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 0.36) a *= d2 / 0.36;
      if (c.flicker > 0) a *= 1 - c.flicker * (0.5 + 0.5 * Math.sin(t * 9 + phase * 7));
      if (a <= 0.003) continue;
      const size = M[i * 2] as number;
      const m = out * 16;
      if (c.streak > 0) {
        const sp = Math.hypot(vx, vy, vz) || 1;
        const ax = vx / sp,
          ay = vy / sp,
          az = vz / sp;
        let sxv = ay * -dz - az * -dy,
          syv = az * -dx - ax * -dz,
          szv = ax * -dy - ay * -dx;
        const sl = Math.hypot(sxv, syv, szv) || 1;
        sxv = (sxv / sl) * size;
        syv = (syv / sl) * size;
        szv = (szv / sl) * size;
        mats[m] = sxv;
        mats[m + 1] = syv;
        mats[m + 2] = szv;
        mats[m + 4] = ax * c.streak;
        mats[m + 5] = ay * c.streak;
        mats[m + 6] = az * c.streak;
      } else {
        mats[m] = rx * size;
        mats[m + 1] = ry * size;
        mats[m + 2] = rz * size;
        mats[m + 4] = ux * size;
        mats[m + 5] = uy * size;
        mats[m + 6] = uz * size;
      }
      mats[m + 3] = 0;
      mats[m + 7] = 0;
      mats[m + 8] = fx;
      mats[m + 9] = fy;
      mats[m + 10] = fz;
      mats[m + 11] = 0;
      mats[m + 12] = x;
      mats[m + 13] = y;
      mats[m + 14] = z;
      mats[m + 15] = 1;
      const o4 = out * 4;
      cols[o4] = c.color[0];
      cols[o4 + 1] = c.color[1];
      cols[o4 + 2] = c.color[2];
      cols[o4 + 3] = a;
      out++;
    }
    this.mesh.thinInstanceCount = out;
    if (out > 0) {
      this.mesh.thinInstanceBufferUpdated('matrix');
      this.mesh.thinInstanceBufferUpdated('color');
    }
    this.mesh.isVisible = out > 0;
  }

  dispose(): void {
    this.mesh.dispose(false, false);
    this.mat.dispose(false, false);
  }
}

export class WeatherSystem {
  private readonly layers: WeatherLayer[] = [];
  private enabled = true;
  private gfx: GraphicsSettings;

  constructor(
    readonly scene: Scene,
    readonly kind: WeatherKind,
    assets: AssetManager,
    gfx: GraphicsSettings,
    private readonly coverAt: ((x: number, z: number) => number) | null = null,
  ) {
    this.gfx = gfx;
    if (kind === 'none') return;
    const cfgs = LAYERS[kind] ?? [];
    let seed = 41;
    for (const c of cfgs) {
      this.layers.push(new WeatherLayer(scene, assets, c, c.count, Math.round(c.count * this.scale(c)), seed++));
    }
    this.applyEnabled();
  }

  private scale(c: LayerConfig): number {
    // big haze puffs are cheap and define the atmosphere: keep at least half of them
    const s = particleScale(this.gfx);
    return c.size[1] > 1 ? Math.max(0.5, s) : s;
  }

  private applyEnabled(): void {
    const on = this.enabled && this.gfx.weather;
    for (const l of this.layers) l.mesh.setEnabled(on);
  }

  get active(): boolean {
    return this.layers.length > 0 && this.enabled && this.gfx.weather;
  }

  setEnabled(b: boolean): void {
    this.enabled = b;
    this.applyEnabled();
  }

  setGraphics(gfx: GraphicsSettings): void {
    this.gfx = gfx;
    for (const l of this.layers) l.setCount(Math.round(l.cfg.count * this.scale(l.cfg)));
    this.applyEnabled();
  }

  /** dtMs: frame time; camera world matrix gives billboard orientation (falls back to scene camera). */
  update(dtMs: number, cx: number, cy: number, cz: number): void {
    if (!this.active) return;
    const cam = this.scene.activeCamera;
    if (!cam) return;
    const wm = cam.getWorldMatrix().m;
    const dt = Math.min(0.1, dtMs / 1000);
    for (const l of this.layers) l.update(dt, cx, cy, cz, wm, this.coverAt);
  }

  dispose(): void {
    for (const l of this.layers) l.dispose();
    this.layers.length = 0;
  }
}
