/**
 * EffectsManager — every transient combat effect, pooled, with no per-frame allocations.
 *
 * Rendering: ~12 thin-instanced BillboardSystems (one draw call each, zero when idle), a decal ring
 * (bullet holes), a scorch ring, a shell-casing pool, 4 pooled "shell" spheres for EMP / recon
 * waves, a camera overlay that darkens the view inside smoke, and up to 4 pooled point lights in
 * the clustered light container (only if allowEffectLights(gfx) and clustering is available).
 *
 * All positions are world space metres ({x,y,z} objects or Babylon Vector3).
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { SurfaceType } from '@zf/shared/types/map';
import type { AssetManager } from '../engine/assets';
import { allowEffectLights, particleScale, type GraphicsSettings } from '../engine/graphicsSettings';
import { generateSprite } from '../engine/proceduralTextures';
import { BB_AXIS, BB_FLAT, BB_VELOCITY, BillboardSystem, type BillboardSpec } from './effects/billboards';
import { DecalRing } from './effects/decals';
import { ShellPool } from './effects/shells';
import { addClusteredLight, sampleGround } from './sceneRegistry';

export type Vec3Like = { readonly x: number; readonly y: number; readonly z: number };
export type ImpactSurface = SurfaceType | 'player' | null | undefined;
export type ExplosionKind = 'frag' | 'incendiary' | 'emp' | 'flash' | 'stun' | 'airstrike' | 'small';

export interface MuzzleFlashOptions {
  suppressed?: boolean;
  /** Shotguns, LMGs, snipers. */
  big?: boolean;
  /** Skip the dynamic light (e.g. many remote shooters). */
  noLight?: boolean;
}

/** Max bullet-hole decals per preset. */
export function maxDecals(gfx: GraphicsSettings): number {
  if (!gfx.decals) return 0;
  switch (gfx.preset) {
    case 'verylow':
    case 'low':
      return 48;
    case 'medium':
      return 96;
    case 'high':
      return 160;
    case 'ultra':
      return 256;
    default:
      return gfx.particles === 'high' ? 160 : 96;
  }
}

interface VolumeRt {
  active: boolean;
  kind: 'smoke' | 'fire';
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  age: number;
  dur: number;
  acc: number;
  light: number;
}

interface LightRt {
  light: PointLight;
  t: number;
  dur: number;
  base: number;
  flicker: boolean;
  /** Owned by a fire volume (id) or -1. */
  owner: number;
}

interface WaveRt {
  mesh: Mesh;
  mat: StandardMaterial;
  t: number;
  dur: number;
  radius: number;
  active: boolean;
}

const SMOKE_GREY: [number, number, number] = [0.6, 0.61, 0.62];
const GROW_MS = 1500;
const SMOKE_PUFF_LIFE = 5;

export class EffectsManager {
  private gfx: GraphicsSettings;
  private k: number;
  private readonly flash: BillboardSystem;
  private readonly flashSide: BillboardSystem;
  private readonly spark: BillboardSystem;
  private readonly glow: BillboardSystem;
  private readonly fireSys: BillboardSystem;
  private readonly smokeSys: BillboardSystem;
  private readonly dust: BillboardSystem;
  private readonly debris: BillboardSystem;
  private readonly shard: BillboardSystem;
  private readonly ring: BillboardSystem;
  private readonly splash: BillboardSystem;
  private readonly systems: BillboardSystem[];
  private readonly holes: DecalRing;
  private readonly scorch: DecalRing;
  private readonly shells: ShellPool;
  private readonly volumes: VolumeRt[] = [];
  private readonly lights: LightRt[] = [];
  private readonly waves: WaveRt[] = [];
  private readonly overlay: Mesh;
  private readonly overlayMat: StandardMaterial;
  private overlayCam: Camera | null = null;
  private nextVolumeId = 1;
  private seed = 12345;
  private disposed = false;
  private readonly hexTex: DynamicTexture;

  constructor(
    readonly scene: Scene,
    readonly assets: AssetManager,
    gfx: GraphicsSettings,
  ) {
    this.gfx = gfx;
    this.k = particleScale(gfx);
    const sp = (kind: Parameters<AssetManager['sprite']>[0], size = 128) => assets.sprite(kind, size);
    this.flash = new BillboardSystem(scene, 'flash', sp('flash'), { capacity: 64, blend: 'add', alphaIndex: 60 });
    this.flashSide = new BillboardSystem(scene, 'flashSide', sp('flashSide'), { capacity: 96, blend: 'add', longAxis: 'x', alphaIndex: 60 });
    this.spark = new BillboardSystem(scene, 'spark', sp('spark', 64), { capacity: 640, blend: 'add', alphaIndex: 61 });
    this.glow = new BillboardSystem(scene, 'glow', sp('soft', 64), { capacity: 384, blend: 'add', alphaIndex: 59 });
    this.fireSys = new BillboardSystem(scene, 'fire', sp('smoke'), { capacity: 384, blend: 'add', alphaIndex: 58 });
    this.smokeSys = new BillboardSystem(scene, 'smoke', sp('smoke'), { capacity: 512, blend: 'alpha', sort: true, alphaIndex: 40 });
    this.dust = new BillboardSystem(scene, 'dust', sp('dust'), { capacity: 384, blend: 'alpha', alphaIndex: 41 });
    this.debris = new BillboardSystem(scene, 'debris', sp('debris', 32), { capacity: 384, blend: 'alpha', alphaIndex: 42 });
    this.shard = new BillboardSystem(scene, 'shard', sp('shard', 32), { capacity: 128, blend: 'alpha', alphaIndex: 43 });
    this.ring = new BillboardSystem(scene, 'ring', sp('ring'), { capacity: 48, blend: 'add', alphaIndex: 57, fog: false });
    this.splash = new BillboardSystem(scene, 'splash', sp('splash', 64), { capacity: 128, blend: 'alpha', alphaIndex: 44 });
    this.systems = [this.flash, this.flashSide, this.spark, this.glow, this.fireSys, this.smokeSys, this.dust, this.debris, this.shard, this.ring, this.splash];
    this.holes = new DecalRing(scene, 'holes', sp('bulletHole', 64), 256, maxDecals(gfx));
    this.scorch = new DecalRing(scene, 'scorch', sp('scorch', 128), 24, gfx.decals ? 24 : 0);
    const brass = assets.material('fx:brass', { color: '#b8913c', metallic: 0.9, roughness: 0.32 });
    this.shells = new ShellPool(scene, brass, 48);
    for (let i = 0; i < 8; i++) this.volumes.push({ active: false, kind: 'smoke', id: 0, x: 0, y: 0, z: 0, radius: 1, age: 0, dur: 0, acc: 0, light: -1 });
    // pooled effect lights (clustered only: regular lights would change every material's shader)
    for (let i = 0; i < 4; i++) {
      const pl = new PointLight(`fx-light-${i}`, new Vector3(0, -1000, 0), scene);
      pl.intensity = 0;
      pl.range = 10;
      pl.specular = Color3.Black();
      pl.setEnabled(false);
      if (!addClusteredLight(scene, pl)) {
        pl.dispose();
        break;
      }
      this.lights.push({ light: pl, t: 0, dur: 0, base: 0, flicker: false, owner: -1 });
    }
    // EMP / recon wave spheres
    const hex = new DynamicTexture('fx:hexgrid', generateSprite('hexGrid', 256), scene, true);
    hex.update(true);
    hex.hasAlpha = true;
    hex.uScale = 6;
    hex.vScale = 3;
    this.hexTex = hex;
    for (let i = 0; i < 4; i++) {
      const mesh = CreateSphere(`fx:wave${i}`, { diameter: 2, segments: 20 }, scene);
      const mat = new StandardMaterial(`fx:wave${i}`, scene);
      mat.disableLighting = true;
      mat.emissiveColor = new Color3(0.5, 0.85, 1);
      mat.emissiveTexture = hex;
      mat.opacityTexture = hex;
      mat.alphaMode = 1;
      // front faces only: seen from inside, back faces would saturate through the fresnel term
      mat.backFaceCulling = true;
      mat.disableDepthWrite = true;
      mat.fogEnabled = false;
      mat.opacityFresnelParameters = new FresnelParameters({ bias: 0.15, power: 2, leftColor: Color3.White(), rightColor: new Color3(0.15, 0.15, 0.15) });
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      mesh.alphaIndex = 56;
      this.waves.push({ mesh, mat, t: 0, dur: 1, radius: 1, active: false });
    }
    // smoke overlay (inside smoke the view is blocked)
    const ov = CreatePlane('fx:smokeOverlay', { size: 1 }, scene);
    const om = new StandardMaterial('fx:smokeOverlay', scene);
    om.disableLighting = true;
    om.emissiveColor = new Color3(SMOKE_GREY[0] * 0.92, SMOKE_GREY[1] * 0.92, SMOKE_GREY[2] * 0.92);
    om.alpha = 0;
    om.disableDepthWrite = true;
    om.backFaceCulling = false;
    om.fogEnabled = false;
    om.transparencyMode = Material.MATERIAL_ALPHABLEND;
    ov.material = om;
    ov.isPickable = false;
    ov.alphaIndex = 1_000_000;
    ov.setEnabled(false);
    this.overlay = ov;
    this.overlayMat = om;
  }

  // ------------------------------------------------------------------ helpers

  private r(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }
  private rr(a: number, b: number): number {
    return a + (b - a) * this.r();
  }
  /** Scaled particle count (at least `min`). */
  private n(base: number, min = 1): number {
    return Math.max(min, Math.round(base * this.k));
  }
  private ground(x: number, y: number, z: number): number {
    const g = sampleGround(this.scene, x, z, y + 0.2);
    return Number.isFinite(g) ? g : y - 50;
  }
  private dim(): number {
    return this.gfx.reduceFlashes ? 0.35 : 1;
  }

  /** Random unit vector in a cone around (dx,dy,dz) with half-angle ~ spread (radians-ish). */
  private cone(s: BillboardSpec, dx: number, dy: number, dz: number, spread: number, speed: number): void {
    let x = dx + (this.r() * 2 - 1) * spread;
    let y = dy + (this.r() * 2 - 1) * spread;
    let z = dz + (this.r() * 2 - 1) * spread;
    const l = Math.hypot(x, y, z) || 1;
    x /= l;
    y /= l;
    z /= l;
    s.vx = x * speed;
    s.vy = y * speed;
    s.vz = z * speed;
  }

  private flashLight(x: number, y: number, z: number, r: number, g: number, b: number, intensity: number, range: number, durS: number, owner = -1, flicker = false): number {
    if (!allowEffectLights(this.gfx) || this.lights.length === 0) return -1;
    let best = -1;
    let bestLeft = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i] as LightRt;
      if (l.owner >= 0) continue;
      const left = l.dur - l.t;
      if (left < bestLeft) {
        bestLeft = left;
        best = i;
      }
    }
    if (best < 0) return -1;
    const l = this.lights[best] as LightRt;
    l.light.position.set(x, y, z);
    l.light.diffuse.set(r, g, b);
    l.light.range = range;
    l.base = intensity * range * range * 0.12;
    l.light.intensity = l.base;
    l.t = 0;
    l.dur = durS;
    l.owner = owner;
    l.flicker = flicker;
    l.light.setEnabled(true);
    return best;
  }

  // ------------------------------------------------------------------ weapons

  muzzleFlash(pos: Vec3Like, dir: Vec3Like, opts: MuzzleFlashOptions = {}): void {
    const sup = opts.suppressed === true;
    const big = opts.big === true;
    const dm = this.dim();
    const sz = (sup ? 0.09 : big ? 0.42 : 0.28) * (0.85 + this.r() * 0.3);
    let s = this.flash.reset();
    s.x = pos.x + dir.x * 0.03;
    s.y = pos.y + dir.y * 0.03;
    s.z = pos.z + dir.z * 0.03;
    s.life = sup ? 0.035 : 0.05;
    s.s0 = sz;
    s.s1 = sz * 1.15;
    s.rot = this.r() * Math.PI * 2;
    s.r = 1;
    s.g = sup ? 0.75 : 0.88;
    s.b = sup ? 0.55 : 0.65;
    s.a = (sup ? 0.45 : 1) * dm;
    s.fadeIn = 0.01;
    s.fadeOut = 0.3;
    this.flash.emit();
    if (!sup) {
      const side = this.flashSide;
      for (let i = 0; i < 2; i++) {
        s = side.reset();
        s.mode = BB_AXIS;
        s.anchor = true;
        s.x = pos.x;
        s.y = pos.y;
        s.z = pos.z;
        s.ax = dir.x;
        s.ay = dir.y;
        s.az = dir.z;
        s.life = 0.05;
        s.s0 = (big ? 0.13 : 0.085) * (0.8 + this.r() * 0.4);
        s.s1 = s.s0 * 1.2;
        s.stretch = big ? 4.2 : 3.4;
        s.r = 1;
        s.g = 0.85;
        s.b = 0.6;
        s.a = 0.95 * dm;
        s.fadeIn = 0.01;
        s.fadeOut = 0.3;
        side.emit();
      }
      if (!opts.noLight) this.flashLight(pos.x + dir.x * 0.3, pos.y + dir.y * 0.3, pos.z + dir.z * 0.3, 1, 0.72, 0.42, big ? 2.4 : 1.6, big ? 9 : 7, 0.05);
    }
    // a little gun smoke
    s = this.smokeSys.reset();
    s.x = pos.x + dir.x * 0.08;
    s.y = pos.y + dir.y * 0.08;
    s.z = pos.z + dir.z * 0.08;
    s.vx = dir.x * 0.6;
    s.vy = dir.y * 0.6 + 0.25;
    s.vz = dir.z * 0.6;
    s.drag = 1.5;
    s.life = sup ? 0.9 : 0.6;
    s.s0 = 0.05;
    s.s1 = sup ? 0.35 : 0.28;
    s.curve = 1;
    s.rot = this.r() * 6;
    s.rotV = this.rr(-1, 1);
    s.r = s.g = s.b = 0.7;
    s.a = sup ? 0.22 : 0.16;
    s.fadeIn = 0.05;
    s.fadeOut = 0.3;
    this.smokeSys.emit();
  }

  tracer(from: Vec3Like, to: Vec3Like): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1.5) return;
    const ux = dx / dist,
      uy = dy / dist,
      uz = dz / dist;
    const len = Math.min(4, dist * 0.45);
    const speed = 420;
    const s = this.spark.reset();
    s.mode = BB_AXIS;
    s.x = from.x + ux * (len * 0.5 + 0.6);
    s.y = from.y + uy * (len * 0.5 + 0.6);
    s.z = from.z + uz * (len * 0.5 + 0.6);
    s.vx = ux * speed;
    s.vy = uy * speed;
    s.vz = uz * speed;
    s.ax = ux;
    s.ay = uy;
    s.az = uz;
    s.life = Math.max(0.016, (dist - len - 0.6) / speed);
    s.s0 = s.s1 = 0.035;
    s.stretch = len / 0.035;
    s.r = 1;
    s.g = 0.82;
    s.b = 0.5;
    s.a = 0.85;
    s.fadeIn = 0.001;
    s.fadeOut = 0.92;
    this.spark.emit();
  }

  /** Bullet impact on a map surface (normal = surface normal, unit). */
  impact(point: Vec3Like, normal: Vec3Like, surface: ImpactSurface): void {
    if (surface === 'player') {
      this.playerHit(point, { x: -normal.x, y: -normal.y, z: -normal.z });
      return;
    }
    const surf: SurfaceType = surface ?? 'concrete';
    const nx = normal.x,
      ny = normal.y,
      nz = normal.z;
    const px = point.x + nx * 0.02,
      py = point.y + ny * 0.02,
      pz = point.z + nz * 0.02;
    const gy = this.ground(px, py, pz);
    let s: BillboardSpec;
    // --- surface-specific particles
    if (surf === 'metal') {
      const cnt = this.n(10, 4);
      for (let i = 0; i < cnt; i++) {
        s = this.spark.reset();
        s.mode = BB_VELOCITY;
        s.x = px;
        s.y = py;
        s.z = pz;
        this.cone(s, nx, ny, nz, 0.9, this.rr(3, 9));
        s.gravity = 1;
        s.drag = 0.5;
        s.life = this.rr(0.15, 0.4);
        s.s0 = s.s1 = 0.014;
        s.stretch = 0.012;
        s.r = 1;
        s.g = this.rr(0.6, 0.85);
        s.b = 0.35;
        s.a = 1;
        s.fadeOut = 0.6;
        s.groundY = gy;
        s.bounce = 0.3;
        this.spark.emit();
      }
      s = this.glow.reset();
      s.x = px;
      s.y = py;
      s.z = pz;
      s.life = 0.06;
      s.s0 = 0.12;
      s.s1 = 0.22;
      s.r = 1;
      s.g = 0.75;
      s.b = 0.45;
      s.a = 0.9 * this.dim();
      s.fadeIn = 0.01;
      this.glow.emit();
      this.puff(this.dust, px, py, pz, nx, ny, nz, 1, 0.55, 0.55, 0.56, 0.35, 0.08, 0.35, 0.6);
    } else if (surf === 'water') {
      const cnt = this.n(5, 3);
      for (let i = 0; i < cnt; i++) {
        s = this.splash.reset();
        s.x = px + this.rr(-0.06, 0.06);
        s.y = py;
        s.z = pz + this.rr(-0.06, 0.06);
        s.vx = this.rr(-0.4, 0.4);
        s.vy = this.rr(2, 4);
        s.vz = this.rr(-0.4, 0.4);
        s.gravity = 1;
        s.life = this.rr(0.4, 0.7);
        s.s0 = 0.08;
        s.s1 = this.rr(0.25, 0.45);
        s.curve = 1;
        s.r = 0.85;
        s.g = 0.92;
        s.b = 1;
        s.a = 0.7;
        s.fadeOut = 0.4;
        this.splash.emit();
      }
      s = this.ring.reset();
      s.mode = BB_FLAT;
      s.x = px;
      s.y = point.y + 0.01;
      s.z = pz;
      s.ax = 0;
      s.ay = 1;
      s.az = 0;
      s.life = 0.6;
      s.s0 = 0.1;
      s.s1 = 0.9;
      s.curve = 1;
      s.r = s.g = s.b = 0.8;
      s.a = 0.5;
      this.ring.emit();
      return; // no decal on water
    } else if (surf === 'glass') {
      const cnt = this.n(9, 4);
      for (let i = 0; i < cnt; i++) {
        s = this.shard.reset();
        s.x = px;
        s.y = py;
        s.z = pz;
        this.cone(s, nx, ny, nz, 1.1, this.rr(1.5, 4.5));
        s.gravity = 1;
        s.life = this.rr(0.5, 0.9);
        s.s0 = s.s1 = this.rr(0.025, 0.06);
        s.rot = this.r() * 6;
        s.rotV = this.rr(-14, 14);
        s.r = 0.8;
        s.g = 0.92;
        s.b = 1;
        s.a = 0.85;
        s.groundY = gy;
        s.bounce = 0.2;
        this.shard.emit();
      }
      s = this.glow.reset();
      s.x = px;
      s.y = py;
      s.z = pz;
      s.life = 0.08;
      s.s0 = 0.1;
      s.s1 = 0.18;
      s.r = 0.8;
      s.g = 0.9;
      s.b = 1;
      s.a = 0.6 * this.dim();
      this.glow.emit();
    } else if (surf === 'snow') {
      this.puff(this.dust, px, py, pz, nx, ny, nz, this.n(4, 2), 0.95, 0.97, 1, 0.75, 0.15, 0.7, 0.9);
      this.chips(px, py, pz, nx, ny, nz, gy, this.n(5, 2), 0.95, 0.97, 1, 0.03);
    } else if (surf === 'wood') {
      this.chips(px, py, pz, nx, ny, nz, gy, this.n(8, 3), 0.55, 0.4, 0.25, 0.035);
      this.puff(this.dust, px, py, pz, nx, ny, nz, this.n(2, 1), 0.6, 0.5, 0.38, 0.45, 0.08, 0.45, 0.7);
    } else if (surf === 'sand' || surf === 'dirt' || surf === 'gravel') {
      const sand = surf === 'sand';
      this.puff(this.dust, px, py, pz, nx, ny, nz, this.n(4, 2), sand ? 0.86 : 0.5, sand ? 0.74 : 0.42, sand ? 0.55 : 0.32, 0.7, 0.12, 0.75, 1.1);
      this.chips(px, py, pz, nx, ny, nz, gy, this.n(6, 2), sand ? 0.75 : 0.35, sand ? 0.63 : 0.28, sand ? 0.45 : 0.2, 0.03);
    } else if (surf === 'tile') {
      this.chips(px, py, pz, nx, ny, nz, gy, this.n(8, 3), 0.85, 0.84, 0.8, 0.03);
      this.puff(this.dust, px, py, pz, nx, ny, nz, this.n(2, 1), 0.8, 0.8, 0.78, 0.45, 0.08, 0.4, 0.6);
    } else {
      // concrete (default)
      this.puff(this.dust, px, py, pz, nx, ny, nz, this.n(3, 2), 0.66, 0.64, 0.6, 0.6, 0.1, 0.55, 0.9);
      this.chips(px, py, pz, nx, ny, nz, gy, this.n(7, 3), 0.55, 0.54, 0.52, 0.03);
      if (this.r() < 0.35) {
        s = this.spark.reset();
        s.mode = BB_VELOCITY;
        s.x = px;
        s.y = py;
        s.z = pz;
        this.cone(s, nx, ny, nz, 0.8, this.rr(3, 6));
        s.gravity = 1;
        s.life = 0.15;
        s.s0 = s.s1 = 0.012;
        s.stretch = 0.01;
        s.r = 1;
        s.g = 0.75;
        s.b = 0.4;
        this.spark.emit();
      }
    }
    // --- decal
    const tint = surf === 'snow' ? 0.55 : surf === 'glass' ? 0.9 : surf === 'wood' ? 0.85 : 1;
    this.holes.add(point.x, point.y, point.z, nx, ny, nz, this.rr(0.07, 0.1), this.r() * 6.28, tint, tint, tint, surf === 'glass' ? 0.7 : 0.95, 30);
  }

  private puff(sys: BillboardSystem, x: number, y: number, z: number, nx: number, ny: number, nz: number, count: number, r: number, g: number, b: number, a: number, s0: number, s1: number, life: number): void {
    for (let i = 0; i < count; i++) {
      const s = sys.reset();
      s.x = x;
      s.y = y;
      s.z = z;
      this.cone(s, nx, ny, nz, 0.6, this.rr(0.4, 1.6));
      s.vy += 0.15;
      s.drag = 2.2;
      s.life = life * this.rr(0.75, 1.25);
      s.s0 = s0;
      s.s1 = s1 * this.rr(0.8, 1.2);
      s.curve = 1;
      s.rot = this.r() * 6.28;
      s.rotV = this.rr(-0.8, 0.8);
      s.r = r;
      s.g = g;
      s.b = b;
      s.a = a;
      s.fadeIn = 0.04;
      s.fadeOut = 0.35;
      sys.emit();
    }
  }

  private chips(x: number, y: number, z: number, nx: number, ny: number, nz: number, gy: number, count: number, r: number, g: number, b: number, size: number): void {
    for (let i = 0; i < count; i++) {
      const s = this.debris.reset();
      s.x = x;
      s.y = y;
      s.z = z;
      this.cone(s, nx, ny, nz, 1.0, this.rr(2, 5.5));
      s.gravity = 1;
      s.life = this.rr(0.45, 0.9);
      s.s0 = s.s1 = size * this.rr(0.6, 1.4);
      s.rot = this.r() * 6.28;
      s.rotV = this.rr(-12, 12);
      s.r = r;
      s.g = g;
      s.b = b;
      s.a = 1;
      s.fadeOut = 0.7;
      s.groundY = gy;
      s.bounce = 0.25;
      this.debris.emit();
    }
  }

  /** Stylised, non-gory hit puff on a player (dir = bullet travel direction). */
  playerHit(point: Vec3Like, dir: Vec3Like): void {
    const cnt = this.n(3, 2);
    for (let i = 0; i < cnt; i++) {
      const s = this.smokeSys.reset();
      s.x = point.x;
      s.y = point.y;
      s.z = point.z;
      this.cone(s, dir.x, dir.y, dir.z, 0.7, this.rr(0.8, 2));
      s.drag = 3;
      s.life = this.rr(0.3, 0.45);
      s.s0 = 0.1;
      s.s1 = this.rr(0.35, 0.5);
      s.curve = 1;
      s.rot = this.r() * 6.28;
      s.r = 0.2;
      s.g = 0.16;
      s.b = 0.16;
      s.a = 0.7;
      s.fadeIn = 0.02;
      s.fadeOut = 0.3;
      this.smokeSys.emit();
    }
    const gy = this.ground(point.x, point.y, point.z);
    const flecks = this.n(5, 2);
    for (let i = 0; i < flecks; i++) {
      const s = this.debris.reset();
      s.x = point.x;
      s.y = point.y;
      s.z = point.z;
      this.cone(s, dir.x, dir.y, dir.z, 0.6, this.rr(1.5, 3.5));
      s.gravity = 1;
      s.life = this.rr(0.3, 0.5);
      s.s0 = s.s1 = 0.018;
      s.r = 0.16;
      s.g = 0.12;
      s.b = 0.12;
      s.groundY = gy;
      this.debris.emit();
    }
  }

  /** Ejected casing at the ejection port; dir = ejection direction (unit). scale: pistol 0.75, rifle 1, shotgun 1.6. */
  shell(pos: Vec3Like, dir: Vec3Like, scale = 1): void {
    this.shells.spawn(pos.x, pos.y, pos.z, dir.x, dir.y, dir.z, scale);
  }

  // ------------------------------------------------------------------ explosions

  explosion(pos: Vec3Like, radius: number, kind: ExplosionKind = 'frag', durationMs = 6000): void {
    const R = Math.max(0.5, radius);
    const x = pos.x,
      y = pos.y,
      z = pos.z;
    const gy = this.ground(x, y + 0.5, z);
    const onGround = y - gy < 1.2;
    const dm = this.dim();
    switch (kind) {
      case 'frag':
      case 'airstrike':
      case 'small': {
        const big = kind === 'airstrike';
        const small = kind === 'small';
        const S = small ? R * 0.5 : R;
        this.coreFlash(x, y + 0.3, z, S * (big ? 1.6 : 1.2), 1, 0.8, 0.5, 0.14, dm);
        this.fireBurst(x, y + 0.3, z, S, this.n(big ? 16 : small ? 3 : 9, 2));
        this.smokeBurst(x, y + 0.3, z, S, this.n(big ? 18 : small ? 3 : 10, 2), 0.28, big ? 5 : 3.5);
        this.debrisBurst(x, y + 0.2, z, S, gy, this.n(big ? 40 : small ? 6 : 22, 3));
        this.sparkBurst(x, y + 0.3, z, S, this.n(big ? 40 : small ? 8 : 26, 4), 1, 0.7, 0.35);
        if (onGround) {
          this.dustRing(x, gy, z, S, this.n(big ? 16 : small ? 3 : 10, 2), 0.42, 0.38, 0.33);
          this.shockRing(x, gy + 0.05, z, S * 2.4, 1, 0.75, 0.45, 0.35);
          if (!small) this.scorch.add(x, gy + 0.01, z, 0, 1, 0, S * (big ? 1.4 : 1.0), this.r() * 6.28, 1, 1, 1, 0.95, 40);
        }
        if (big) this.dustColumn(x, gy, z, S);
        this.flashLight(x, y + 0.8, z, 1, 0.6, 0.3, big ? 6 : small ? 2 : 4, S * (big ? 6 : 4), big ? 0.45 : 0.28);
        break;
      }
      case 'incendiary': {
        this.coreFlash(x, y + 0.3, z, R * 0.8, 1, 0.6, 0.25, 0.12, dm);
        this.fireBurst(x, y + 0.2, z, R * 0.8, this.n(12, 4));
        this.sparkBurst(x, y + 0.2, z, R * 0.7, this.n(30, 6), 1, 0.55, 0.2);
        if (onGround) this.scorch.add(x, gy + 0.01, z, 0, 1, 0, R * 0.9, this.r() * 6.28, 1, 0.9, 0.85, 0.9, 30);
        this.fire({ x, y: onGround ? gy : y, z }, R, durationMs);
        break;
      }
      case 'emp': {
        this.coreFlash(x, y + 0.3, z, R * 0.6, 0.6, 0.85, 1, 0.18, dm);
        this.sparkBurst(x, y + 0.3, z, R * 0.8, this.n(40, 8), 0.55, 0.85, 1);
        this.glowSparkles(x, y + 0.5, z, R * 0.6, this.n(30, 6), 0.55, 0.85, 1, 0.8);
        this.smokeBurst(x, y + 0.3, z, R * 0.25, this.n(4, 1), 0.45, 2);
        this.empWave(pos, R);
        this.flashLight(x, y + 1, z, 0.55, 0.8, 1, 3, R * 2.5, 0.35);
        break;
      }
      case 'flash': {
        const f = this.gfx.reduceFlashes ? 0.3 : 1;
        this.coreFlash(x, y + 0.3, z, R * 0.45, 1, 1, 1, 0.2, f);
        this.coreFlash(x, y + 0.3, z, R * 0.15, 1, 1, 0.95, 0.45, f);
        this.sparkBurst(x, y + 0.3, z, R * 0.4, this.n(16, 4), 1, 1, 0.9);
        this.smokeBurst(x, y + 0.3, z, R * 0.12, this.n(4, 2), 0.7, 2.5);
        this.flashLight(x, y + 0.5, z, 1, 1, 1, 8, R * 1.2, 0.25);
        break;
      }
      case 'stun': {
        this.coreFlash(x, y + 0.3, z, R * 0.35, 1, 0.92, 0.6, 0.18, dm);
        this.shockRing(x, (onGround ? gy : y) + 0.05, z, R * 2, 1, 0.85, 0.4, 0.5);
        this.glowSparkles(x, y + 0.6, z, R * 0.45, this.n(36, 8), 1, 0.9, 0.55, 1.2);
        this.smokeBurst(x, y + 0.3, z, R * 0.15, this.n(4, 2), 0.65, 2.5);
        this.flashLight(x, y + 0.5, z, 1, 0.9, 0.6, 3, R * 1.5, 0.25);
        break;
      }
    }
  }

  private coreFlash(x: number, y: number, z: number, size: number, r: number, g: number, b: number, life: number, a: number): void {
    let s = this.flash.reset();
    s.x = x;
    s.y = y;
    s.z = z;
    s.life = life;
    s.s0 = size * 0.6;
    s.s1 = size * 1.3;
    s.curve = 2;
    s.rot = this.r() * 6.28;
    s.r = r;
    s.g = g;
    s.b = b;
    s.a = a;
    s.fadeIn = 0.02;
    s.fadeOut = 0.2;
    this.flash.emit();
    s = this.glow.reset();
    s.x = x;
    s.y = y;
    s.z = z;
    s.life = life * 2.2;
    s.s0 = size * 1.2;
    s.s1 = size * 2.4;
    s.curve = 1;
    s.r = r;
    s.g = g;
    s.b = b;
    s.a = 0.55 * a;
    s.fadeIn = 0.02;
    s.fadeOut = 0.15;
    this.glow.emit();
  }

  private fireBurst(x: number, y: number, z: number, R: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const s = this.fireSys.reset();
      s.x = x + this.rr(-0.2, 0.2) * R;
      s.y = y + this.rr(0, 0.3) * R;
      s.z = z + this.rr(-0.2, 0.2) * R;
      this.cone(s, 0, 0.6, 0, 1.2, this.rr(2, 5) * Math.min(1.5, R / 4));
      s.drag = 3;
      s.gravity = -0.12;
      s.life = this.rr(0.35, 0.7);
      s.s0 = R * 0.25;
      s.s1 = R * this.rr(0.6, 0.9);
      s.curve = 1;
      s.rot = this.r() * 6.28;
      s.rotV = this.rr(-1.5, 1.5);
      s.r = 1;
      s.g = 0.72;
      s.b = 0.32;
      s.r1 = 0.55;
      s.g1 = 0.12;
      s.b1 = 0.03;
      s.a = 0.9;
      s.fadeIn = 0.05;
      s.fadeOut = 0.4;
      this.fireSys.emit();
    }
  }

  private smokeBurst(x: number, y: number, z: number, R: number, count: number, grey: number, life: number): void {
    for (let i = 0; i < count; i++) {
      const s = this.smokeSys.reset();
      s.x = x + this.rr(-0.3, 0.3) * R;
      s.y = y + this.rr(0, 0.4) * R;
      s.z = z + this.rr(-0.3, 0.3) * R;
      this.cone(s, 0, 0.7, 0, 1.0, this.rr(1, 3) * Math.min(1.5, R / 4));
      s.drag = 1.6;
      s.gravity = -0.03;
      s.life = life * this.rr(0.7, 1.2);
      s.s0 = R * 0.3;
      s.s1 = R * this.rr(0.9, 1.4);
      s.curve = 1;
      s.rot = this.r() * 6.28;
      s.rotV = this.rr(-0.4, 0.4);
      const gl = grey * this.rr(0.85, 1.15);
      s.r = gl;
      s.g = gl;
      s.b = gl * 1.02;
      s.a = 0.75;
      s.fadeIn = 0.08;
      s.fadeOut = 0.45;
      this.smokeSys.emit();
    }
  }

  private debrisBurst(x: number, y: number, z: number, R: number, gy: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const s = this.debris.reset();
      s.x = x;
      s.y = y;
      s.z = z;
      this.cone(s, 0, 0.8, 0, 1.0, this.rr(5, 13) * Math.min(1.4, R / 4));
      s.gravity = 1;
      s.drag = 0.2;
      s.life = this.rr(0.8, 1.6);
      s.s0 = s.s1 = this.rr(0.04, 0.12);
      s.rot = this.r() * 6.28;
      s.rotV = this.rr(-10, 10);
      const c = this.rr(0.12, 0.3);
      s.r = c;
      s.g = c * 0.95;
      s.b = c * 0.9;
      s.fadeOut = 0.8;
      s.groundY = gy;
      s.bounce = 0.25;
      this.debris.emit();
    }
  }

  private sparkBurst(x: number, y: number, z: number, R: number, count: number, r: number, g: number, b: number): void {
    for (let i = 0; i < count; i++) {
      const s = this.spark.reset();
      s.mode = BB_VELOCITY;
      s.x = x;
      s.y = y;
      s.z = z;
      this.cone(s, 0, 0.5, 0, 1.3, this.rr(6, 16) * Math.min(1.3, R / 4));
      s.gravity = 0.8;
      s.drag = 0.8;
      s.life = this.rr(0.3, 0.8);
      s.s0 = s.s1 = 0.025;
      s.stretch = 0.012;
      s.r = r;
      s.g = g;
      s.b = b;
      s.fadeOut = 0.6;
      this.spark.emit();
    }
  }

  private glowSparkles(x: number, y: number, z: number, R: number, count: number, r: number, g: number, b: number, life: number): void {
    for (let i = 0; i < count; i++) {
      const s = this.glow.reset();
      s.x = x + this.rr(-1, 1) * R;
      s.y = y + this.rr(-0.3, 1) * R * 0.6;
      s.z = z + this.rr(-1, 1) * R;
      s.vx = this.rr(-0.5, 0.5);
      s.vy = this.rr(-0.2, 0.6);
      s.vz = this.rr(-0.5, 0.5);
      s.life = life * this.rr(0.5, 1.2);
      s.s0 = this.rr(0.05, 0.14);
      s.s1 = 0.01;
      s.r = r;
      s.g = g;
      s.b = b;
      s.a = 0.9;
      s.fadeIn = 0.1;
      s.fadeOut = 0.4;
      this.glow.emit();
    }
  }

  private dustRing(x: number, gy: number, z: number, R: number, count: number, r: number, g: number, b: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this.r() * 0.4;
      const s = this.dust.reset();
      s.x = x + Math.sin(a) * R * 0.2;
      s.y = gy + 0.3;
      s.z = z + Math.cos(a) * R * 0.2;
      const sp = this.rr(4, 8) * Math.min(1.4, R / 4);
      s.vx = Math.sin(a) * sp;
      s.vy = this.rr(0.2, 0.8);
      s.vz = Math.cos(a) * sp;
      s.drag = 2.5;
      s.life = this.rr(1.5, 2.5);
      s.s0 = R * 0.2;
      s.s1 = R * this.rr(0.6, 0.9);
      s.curve = 1;
      s.rot = this.r() * 6.28;
      s.r = r;
      s.g = g;
      s.b = b;
      s.a = 0.55;
      s.fadeIn = 0.05;
      s.fadeOut = 0.4;
      this.dust.emit();
    }
  }

  private dustColumn(x: number, gy: number, z: number, R: number): void {
    const cnt = this.n(10, 4);
    for (let i = 0; i < cnt; i++) {
      const s = this.smokeSys.reset();
      s.x = x + this.rr(-0.3, 0.3) * R;
      s.y = gy + this.rr(0.5, 1.5);
      s.z = z + this.rr(-0.3, 0.3) * R;
      s.vx = this.rr(-0.5, 0.5);
      s.vy = this.rr(5, 11);
      s.vz = this.rr(-0.5, 0.5);
      s.drag = 1.2;
      s.life = this.rr(3, 5);
      s.s0 = R * 0.4;
      s.s1 = R * this.rr(1.2, 1.8);
      s.curve = 1;
      s.rot = this.r() * 6.28;
      s.r = s.g = 0.32;
      s.b = 0.3;
      s.a = 0.7;
      s.fadeOut = 0.5;
      this.smokeSys.emit();
    }
  }

  private shockRing(x: number, y: number, z: number, size: number, r: number, g: number, b: number, life: number): void {
    const s = this.ring.reset();
    s.mode = BB_FLAT;
    s.x = x;
    s.y = y;
    s.z = z;
    s.ax = 0;
    s.ay = 1;
    s.az = 0;
    s.life = life;
    s.s0 = size * 0.1;
    s.s1 = size;
    s.curve = 1;
    s.r = r;
    s.g = g;
    s.b = b;
    s.a = 0.8 * this.dim();
    s.fadeIn = 0.02;
    s.fadeOut = 0.3;
    this.ring.emit();
  }

  // ------------------------------------------------------------------ waves

  private wave(pos: Vec3Like, radius: number, r: number, g: number, b: number, dur: number): void {
    let w = this.waves.find((v) => !v.active) ?? null;
    if (!w) {
      w = this.waves[0] as WaveRt;
      for (const v of this.waves) if (v.t / v.dur > w.t / w.dur) w = v;
    }
    w.active = true;
    w.t = 0;
    w.dur = dur;
    w.radius = radius;
    w.mesh.position.set(pos.x, pos.y, pos.z);
    w.mesh.scaling.setAll(0.1);
    w.mat.emissiveColor.set(r, g, b);
    w.mat.alpha = 1;
    w.mesh.setEnabled(true);
  }

  /** Expanding electric wave (EMP). */
  empWave(pos: Vec3Like, radius: number): void {
    this.wave(pos, radius, 0.45, 0.8, 1, 0.75);
    const gy = this.ground(pos.x, pos.y + 0.5, pos.z);
    this.shockRing(pos.x, (pos.y - gy < 1.5 ? gy : pos.y) + 0.05, pos.z, radius * 2, 0.5, 0.85, 1, 0.7);
  }

  /** Expanding scan pulse (recon ability). */
  reconPulse(pos: Vec3Like, radius: number): void {
    this.wave(pos, radius, 1, 0.66, 0.15, 1.3);
    const gy = this.ground(pos.x, pos.y + 0.5, pos.z);
    const y = (pos.y - gy < 2 ? gy : pos.y) + 0.05;
    this.shockRing(pos.x, y, pos.z, radius * 2, 1, 0.68, 0.18, 1.2);
    this.shockRing(pos.x, y, pos.z, radius * 1.2, 1, 0.68, 0.18, 0.9);
  }

  // ------------------------------------------------------------------ volumes

  private allocVolume(kind: 'smoke' | 'fire', pos: Vec3Like, radius: number, durationMs: number): VolumeRt {
    let v = this.volumes.find((q) => !q.active);
    if (!v) {
      v = this.volumes[0] as VolumeRt;
      for (const q of this.volumes) if (q.dur - q.age < v.dur - v.age) v = q;
      this.releaseVolumeLight(v);
    }
    v.active = true;
    v.kind = kind;
    v.id = this.nextVolumeId++;
    v.x = pos.x;
    v.y = pos.y;
    v.z = pos.z;
    v.radius = Math.max(0.5, radius);
    v.age = 0;
    v.dur = Math.max(0.1, durationMs / 1000);
    v.acc = 0;
    v.light = -1;
    return v;
  }

  private releaseVolumeLight(v: VolumeRt): void {
    if (v.light >= 0) {
      const l = this.lights[v.light];
      if (l && l.owner === v.id) {
        l.owner = -1;
        l.t = l.dur;
      }
      v.light = -1;
    }
  }

  /** Dense smoke cloud that blocks vision (grows for 1.5 s). Returns an id for stopVolume(). */
  smoke(pos: Vec3Like, radius: number, durationMs: number): number {
    return this.allocVolume('smoke', pos, radius, durationMs).id;
  }

  /** Burning area (flames, embers, dark smoke, flickering light). Returns an id for stopVolume(). */
  fire(pos: Vec3Like, radius: number, durationMs: number): number {
    const v = this.allocVolume('fire', pos, radius, durationMs);
    v.light = this.flashLight(pos.x, pos.y + 0.8, pos.z, 1, 0.5, 0.18, 2.2, radius * 3, v.dur, v.id, true);
    return v.id;
  }

  /** Ends a smoke/fire volume early (existing particles fade naturally). */
  stopVolume(id: number): void {
    for (const v of this.volumes)
      if (v.active && v.id === id) {
        v.dur = Math.min(v.dur, v.age);
      }
  }

  /** 0..1 view-blocking density of smoke at a world point (cameraFx / audio / HUD may use it). */
  smokeDensityAt(x: number, y: number, z: number): number {
    let d = 0;
    for (const v of this.volumes) {
      if (!v.active || v.kind !== 'smoke') continue;
      const grow = Math.min(1, (v.age * 1000) / GROW_MS);
      const fade = v.age > v.dur ? Math.max(0, 1 - (v.age - v.dur) / 3) : 1;
      const R = v.radius * (0.35 + 0.65 * grow);
      const dist = Math.hypot(x - v.x, (y - (v.y + R * 0.35)) * 1.3, z - v.z);
      const t = Math.max(0, Math.min(1, (R * 1.05 - dist) / (R * 0.5)));
      const f = t * t * (3 - 2 * t) * fade * grow;
      if (f > d) d = f;
    }
    return d;
  }

  private updateVolumes(dt: number): void {
    for (const v of this.volumes) {
      if (!v.active) continue;
      v.age += dt;
      const ending = v.age > v.dur;
      if (ending && v.age > v.dur + (v.kind === 'smoke' ? SMOKE_PUFF_LIFE : 2)) {
        v.active = false;
        this.releaseVolumeLight(v);
        continue;
      }
      if (ending) {
        this.releaseVolumeLight(v);
        continue;
      }
      if (v.kind === 'smoke') this.emitSmoke(v, dt);
      else this.emitFire(v, dt);
    }
  }

  private emitSmoke(v: VolumeRt, dt: number): void {
    // view blocking must not depend on the particle preset: fixed density, bigger puffs on low
    const target = 46 + Math.round(22 * this.k);
    const rate = target / SMOKE_PUFF_LIFE;
    // quick fill: the cloud must block vision within ~1 s
    v.acc += rate * dt * (v.age < 0.9 ? 6 : 1);
    const grow = Math.min(1, (v.age * 1000) / GROW_MS);
    const R = v.radius * (0.35 + 0.65 * grow);
    while (v.acc >= 1) {
      v.acc -= 1;
      const s = this.smokeSys.reset();
      const a = this.r() * Math.PI * 2;
      const rad = Math.sqrt(this.r()) * R * 0.85;
      s.x = v.x + Math.sin(a) * rad;
      const hy = this.r();
      s.y = v.y + (0.25 + hy * hy * 0.85) * R * 0.8;
      s.z = v.z + Math.cos(a) * rad;
      s.vx = Math.sin(a) * 0.25;
      s.vy = this.rr(0.02, 0.12);
      s.vz = Math.cos(a) * 0.25;
      s.drag = 0.4;
      s.life = SMOKE_PUFF_LIFE * this.rr(0.8, 1.15);
      const size = v.radius * (0.75 + 0.25 / Math.max(0.3, this.k));
      s.s0 = size * 0.55;
      s.s1 = size * this.rr(0.95, 1.15);
      s.curve = 1;
      s.rot = this.r() * 6.28;
      s.rotV = this.rr(-0.15, 0.15);
      const gl = this.rr(0.92, 1.05);
      s.r = SMOKE_GREY[0] * gl;
      s.g = SMOKE_GREY[1] * gl;
      s.b = SMOKE_GREY[2] * gl;
      s.a = 1;
      s.fadeIn = 0.08;
      s.fadeOut = 0.75;
      this.smokeSys.emit();
    }
  }

  private emitFire(v: VolumeRt, dt: number): void {
    const R = v.radius;
    v.acc += (14 + 26 * this.k) * Math.min(2, R / 3) * dt;
    while (v.acc >= 1) {
      v.acc -= 1;
      const a = this.r() * Math.PI * 2;
      const rad = Math.sqrt(this.r()) * R * 0.85;
      const x = v.x + Math.sin(a) * rad;
      const z = v.z + Math.cos(a) * rad;
      let s = this.fireSys.reset();
      s.x = x;
      s.y = v.y + 0.1;
      s.z = z;
      s.vx = this.rr(-0.2, 0.2);
      s.vy = this.rr(1.2, 2.6);
      s.vz = this.rr(-0.2, 0.2);
      s.drag = 0.8;
      s.life = this.rr(0.45, 0.9);
      s.s0 = this.rr(0.35, 0.6);
      s.s1 = this.rr(0.1, 0.25);
      s.rot = this.r() * 6.28;
      s.rotV = this.rr(-2, 2);
      s.r = 1;
      s.g = 0.75;
      s.b = 0.3;
      s.r1 = 0.9;
      s.g1 = 0.22;
      s.b1 = 0.04;
      s.a = 0.85;
      s.fadeIn = 0.1;
      s.fadeOut = 0.5;
      this.fireSys.emit();
      if (this.r() < 0.35) {
        s = this.glow.reset();
        s.x = x;
        s.y = v.y + this.rr(0.2, 1);
        s.z = z;
        s.vx = this.rr(-0.6, 0.6);
        s.vy = this.rr(1.5, 3.5);
        s.vz = this.rr(-0.6, 0.6);
        s.drag = 0.5;
        s.life = this.rr(0.8, 1.6);
        s.s0 = this.rr(0.03, 0.06);
        s.s1 = 0.01;
        s.r = 1;
        s.g = 0.55;
        s.b = 0.15;
        s.fadeOut = 0.5;
        this.glow.emit();
      }
      if (this.r() < 0.12) {
        s = this.smokeSys.reset();
        s.x = x;
        s.y = v.y + 1.2;
        s.z = z;
        s.vx = this.rr(-0.2, 0.2);
        s.vy = this.rr(0.8, 1.6);
        s.vz = this.rr(-0.2, 0.2);
        s.drag = 0.3;
        s.life = this.rr(2, 3);
        s.s0 = 0.6;
        s.s1 = this.rr(1.6, 2.4);
        s.curve = 1;
        s.rot = this.r() * 6.28;
        s.r = s.g = s.b = 0.12;
        s.a = 0.35;
        s.fadeIn = 0.15;
        s.fadeOut = 0.5;
        this.smokeSys.emit();
      }
    }
  }

  // ------------------------------------------------------------------ frame

  setGraphics(gfx: GraphicsSettings): void {
    this.gfx = gfx;
    this.k = particleScale(gfx);
    this.holes.setMax(maxDecals(gfx));
    this.scorch.setMax(gfx.decals ? 24 : 0);
    if (!allowEffectLights(gfx)) {
      for (const l of this.lights) {
        l.light.setEnabled(false);
        l.t = l.dur;
        l.owner = -1;
      }
    }
  }

  update(dtMs: number): void {
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    const cam = this.scene.activeCamera;
    this.updateVolumes(dt);
    for (const sys of this.systems) sys.update(dt, cam);
    this.holes.update(dt);
    this.scorch.update(dt);
    this.shells.update(dt);
    // lights
    for (const l of this.lights) {
      if (!l.light.isEnabled()) continue;
      l.t += dt;
      if (l.t >= l.dur && l.owner < 0) {
        l.light.setEnabled(false);
        continue;
      }
      if (l.flicker) {
        const ph = l.t * 9;
        l.light.intensity = l.base * (0.75 + 0.15 * Math.sin(ph) + 0.1 * Math.sin(ph * 2.3 + 1));
      } else {
        const f = 1 - l.t / l.dur;
        l.light.intensity = l.base * f * f;
      }
    }
    // waves
    for (const w of this.waves) {
      if (!w.active) continue;
      w.t += dt;
      const t = w.t / w.dur;
      if (t >= 1) {
        w.active = false;
        w.mesh.setEnabled(false);
        continue;
      }
      const e = 1 - (1 - t) * (1 - t);
      w.mesh.scaling.setAll(Math.max(0.05, w.radius * e));
      w.mat.alpha = (1 - t) * 0.9;
    }
    this.updateOverlay(cam);
  }

  private updateOverlay(cam: Camera | null): void {
    if (!cam) return;
    const p = cam.globalPosition;
    const d = this.smokeDensityAt(p.x, p.y, p.z);
    if (d <= 0.01) {
      if (this.overlay.isEnabled()) this.overlay.setEnabled(false);
      return;
    }
    if (this.overlayCam !== cam) {
      this.overlayCam = cam;
      this.overlay.parent = cam;
      const dist = Math.max(0.06, cam.minZ * 1.5);
      this.overlay.position.set(0, 0, dist);
      this.overlay.scaling.setAll(dist * 8);
    }
    this.overlayMat.alpha = Math.min(0.97, d * 1.05);
    if (!this.overlay.isEnabled()) this.overlay.setEnabled(true);
  }

  /**
   * Spawns one invisible element in every pool far below the map so all effect shaders compile
   * during loading (no hitch on the first shot / explosion). Call once after the map is built.
   */
  prewarm(): void {
    const Y = -5000;
    for (const sys of this.systems) {
      const s = sys.reset();
      s.y = Y;
      s.life = 0.1;
      s.a = 0.001;
      sys.emit();
    }
    this.holes.add(0, Y, 0, 0, 1, 0, 0.01, 0, 1, 1, 1, 0.001, 0.2);
    this.scorch.add(0, Y, 0, 0, 1, 0, 0.01, 0, 1, 1, 1, 0.001, 0.2);
    this.shells.spawn(0, Y, 0, 1, 0, 0, 0.01);
    this.wave({ x: 0, y: Y, z: 0 }, 0.01, 0, 0, 0, 0.1);
  }

  /** Live particle count (diagnostics). */
  particleCount(): number {
    let n = this.shells.count + this.holes.count;
    for (const s of this.systems) n += s.count;
    return n;
  }

  /** Removes every active effect (map change, round restart). */
  clear(): void {
    for (const s of this.systems) s.clear();
    this.holes.clear();
    this.scorch.clear();
    this.shells.clear();
    for (const v of this.volumes) v.active = false;
    for (const l of this.lights) {
      l.light.setEnabled(false);
      l.owner = -1;
      l.t = l.dur;
    }
    for (const w of this.waves) {
      w.active = false;
      w.mesh.setEnabled(false);
    }
    this.overlay.setEnabled(false);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.systems) s.dispose();
    this.holes.dispose();
    this.scorch.dispose();
    this.shells.dispose();
    for (const l of this.lights) l.light.dispose();
    for (const w of this.waves) {
      w.mesh.dispose(false, false);
      w.mat.dispose(false, false);
    }
    this.overlay.dispose(false, false);
    this.overlayMat.dispose(false, false);
    this.hexTex.dispose();
  }
}
