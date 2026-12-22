/**
 * Procedural sky: gradient dome (vertex colours), sun/moon disc, optional stars, plus a matching
 * low-resolution environment cube (IBL reflections + irradiance) generated from the same gradient.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import '@babylonjs/core/Materials/Textures/baseTexture.polynomial';
import { CubeMapToSphericalPolynomialTools } from '@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Scene } from '@babylonjs/core/scene';
import type { MapTheme } from '@zf/shared/types/map';
import type { AssetManager } from '../engine/assets';
import { GeoBatch, tr } from './geo';
import { mulberry32 } from '../engine/proceduralTextures';

export interface SkyHandle {
  root: TransformNode;
  /** Unit vector pointing TOWARDS the sun/moon. */
  toSun: Vector3;
  /** Direction light travels (for DirectionalLight). */
  lightDir: Vector3;
  envTexture: RawCubeTexture | null;
  dispose(): void;
}

type RGB = [number, number, number];

function hex(h: string): RGB {
  let s = h.replace('#', '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  const n = parseInt(s.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0.5, 0.5, 0.5];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Resolves theme.sunDir (either "towards sun" or "light travel" convention) to a towards-sun vector. */
export function resolveSunDirection(theme: MapTheme): Vector3 {
  const d = new Vector3(theme.sunDir.x, theme.sunDir.y, theme.sunDir.z);
  if (d.lengthSquared() < 1e-6) d.set(-0.4, -1, -0.3);
  d.normalize();
  // A sun below the horizon makes no sense: if y < 0 the vector is the light travel direction.
  if (d.y < 0) d.scaleInPlace(-1);
  if (d.y < 0.08) {
    d.y = 0.08;
    d.normalize();
  }
  return d;
}

export class SkyGradient {
  readonly top: RGB;
  readonly horizon: RGB;
  readonly ground: RGB;
  readonly fog: RGB;
  readonly sun: RGB;
  constructor(
    theme: MapTheme,
    readonly toSun: Vector3,
  ) {
    this.top = hex(theme.skyTop);
    this.horizon = hex(theme.skyHorizon);
    this.fog = hex(theme.fogColor);
    const g = mix(this.fog, hex(theme.ambientColor), 0.3);
    this.ground = [g[0] * 0.45, g[1] * 0.45, g[2] * 0.45];
    this.sun = hex(theme.sunColor);
    this.night = theme.night;
  }
  readonly night: boolean;

  /** Sky colour (gamma space 0..1+) for a unit direction. */
  sample(dx: number, dy: number, dz: number, withSun = true): RGB {
    let c: RGB;
    if (dy >= 0) {
      const t = Math.pow(clamp01(dy), 0.45);
      c = mix(this.horizon, this.top, t);
      // haze band blending into fog colour near the horizon
      c = mix(c, this.fog, (1 - clamp01(dy / 0.12)) * 0.55);
    } else {
      c = mix(mix(this.horizon, this.fog, 0.6), this.ground, clamp01(-dy / 0.25));
    }
    if (withSun) {
      const s = Math.max(0, dx * this.toSun.x + dy * this.toSun.y + dz * this.toSun.z);
      const k = this.night ? 0.12 : 1;
      const glow = Math.pow(s, 8) * 0.35 * k + Math.pow(s, 64) * 0.6 * k;
      c = [c[0] + this.sun[0] * glow, c[1] + this.sun[1] * glow, c[2] + this.sun[2] * glow];
    }
    return c;
  }
}

const FACES: Array<{ n: [number, number, number]; u: [number, number, number]; v: [number, number, number] }> = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, -1, 0] }, // right +X
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, -1, 0] }, // left -X
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] }, // up +Y
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1] }, // down -Y
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, -1, 0] }, // front +Z
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, -1, 0] }, // back -Z
];

function buildEnvironment(scene: Scene, grad: SkyGradient, size = 32): RawCubeTexture | null {
  try {
    const bytes: Uint8Array[] = [];
    const floats: Float32Array[] = [];
    for (const f of FACES) {
      const b = new Uint8Array(size * size * 4);
      const fl = new Float32Array(size * size * 3);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = ((x + 0.5) / size) * 2 - 1;
          const v = ((y + 0.5) / size) * 2 - 1;
          let dx = f.n[0] + f.u[0] * u + f.v[0] * v;
          let dy = f.n[1] + f.u[1] * u + f.v[1] * v;
          let dz = f.n[2] + f.u[2] * u + f.v[2] * v;
          const l = Math.hypot(dx, dy, dz);
          dx /= l;
          dy /= l;
          dz /= l;
          const c = grad.sample(dx, dy, dz, true);
          const i = y * size + x;
          b[i * 4] = Math.min(255, c[0] * 255);
          b[i * 4 + 1] = Math.min(255, c[1] * 255);
          b[i * 4 + 2] = Math.min(255, c[2] * 255);
          b[i * 4 + 3] = 255;
          // linear for SH
          fl[i * 3] = Math.pow(Math.min(c[0], 4), 2.2);
          fl[i * 3 + 1] = Math.pow(Math.min(c[1], 4), 2.2);
          fl[i * 3 + 2] = Math.pow(Math.min(c[2], 4), 2.2);
        }
      bytes.push(b);
      floats.push(fl);
    }
    const tex = new RawCubeTexture(scene, bytes, size, Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_UNSIGNED_BYTE, true, false);
    tex.gammaSpace = true;
    const sp = CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
      right: floats[0] ?? null,
      left: floats[1] ?? null,
      up: floats[2] ?? null,
      down: floats[3] ?? null,
      front: floats[4] ?? null,
      back: floats[5] ?? null,
      size,
      format: Constants.TEXTUREFORMAT_RGB,
      type: Constants.TEXTURETYPE_FLOAT,
      gammaSpace: false,
    });
    tex.sphericalPolynomial = sp;
    return tex;
  } catch (e) {
    console.warn('[sky] environment generation failed', e);
    return null;
  }
}

export function createSky(
  scene: Scene,
  theme: MapTheme,
  assets: AssetManager,
  radius: number,
  opts: { environment?: boolean; stars?: boolean } = {},
): SkyHandle {
  const root = new TransformNode('sky', scene);
  const toSun = resolveSunDirection(theme);
  const grad = new SkyGradient(theme, toSun);

  // --- dome
  const dome = CreateSphere('sky-dome', { diameter: radius * 2, segments: 32, sideOrientation: Mesh.BACKSIDE }, scene);
  const pos = dome.getVerticesData(VertexBuffer.PositionKind);
  if (pos) {
    const cols = new Float32Array((pos.length / 3) * 4);
    for (let i = 0; i < pos.length / 3; i++) {
      const x = pos[i * 3] ?? 0;
      const y = pos[i * 3 + 1] ?? 0;
      const z = pos[i * 3 + 2] ?? 0;
      const l = Math.hypot(x, y, z) || 1;
      const c = grad.sample(x / l, y / l, z / l, true);
      cols[i * 4] = c[0];
      cols[i * 4 + 1] = c[1];
      cols[i * 4 + 2] = c[2];
      cols[i * 4 + 3] = 1;
    }
    dome.setVerticesData(VertexBuffer.ColorKind, cols, false);
  }
  const noIp = new ImageProcessingConfiguration();
  noIp.isEnabled = false;
  const domeMat = new StandardMaterial('sky-dome-mat', scene);
  domeMat.disableLighting = true;
  domeMat.emissiveColor = Color3.White();
  domeMat.diffuseColor = Color3.Black();
  domeMat.specularColor = Color3.Black();
  domeMat.fogEnabled = false;
  domeMat.disableDepthWrite = true;
  domeMat.backFaceCulling = false;
  domeMat.imageProcessingConfiguration = noIp;
  dome.material = domeMat;
  dome.infiniteDistance = true;
  dome.applyFog = false;
  dome.isPickable = false;
  dome.parent = root;
  dome.alphaIndex = -1000;
  dome.freezeWorldMatrix();
  domeMat.freeze();

  // --- sun / moon disc
  const disc = CreatePlane('sky-sun', { size: radius * (theme.night ? 0.05 : 0.09) }, scene);
  const sunMat = new StandardMaterial('sky-sun-mat', scene);
  sunMat.disableLighting = true;
  const sc = grad.sun;
  sunMat.emissiveColor = theme.night ? new Color3(0.75, 0.8, 0.9) : new Color3(Math.min(1, sc[0] * 1.4), Math.min(1, sc[1] * 1.35), Math.min(1, sc[2] * 1.25));
  sunMat.emissiveTexture = assets.sprite('flare');
  sunMat.opacityTexture = sunMat.emissiveTexture;
  sunMat.alphaMode = 1;
  sunMat.disableDepthWrite = true;
  sunMat.fogEnabled = false;
  sunMat.imageProcessingConfiguration = noIp;
  disc.material = sunMat;
  disc.billboardMode = Mesh.BILLBOARDMODE_ALL;
  disc.position.copyFrom(toSun.scale(radius * 0.9));
  disc.infiniteDistance = true;
  disc.applyFog = false;
  disc.isPickable = false;
  disc.parent = root;

  // --- stars (night)
  if (theme.night && opts.stars !== false) {
    const rng = mulberry32(99);
    const g = new GeoBatch(1);
    for (let i = 0; i < 420; i++) {
      const u = rng() * 2 - 1;
      const a = rng() * Math.PI * 2;
      const y = Math.abs(u) * 0.95 + 0.05;
      const r = Math.sqrt(1 - y * y);
      const dir = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      const p = dir.scale(radius * 0.85);
      const s = radius * (0.002 + rng() * 0.004);
      // face the centre
      const yaw = Math.atan2(dir.x, dir.z);
      const pitch = -Math.asin(dir.y);
      g.plane(tr(p.x, p.y, p.z, pitch, yaw, 0), s, s, { uvMode: 'keep' });
    }
    const starMat = new StandardMaterial('sky-stars-mat', scene);
    starMat.disableLighting = true;
    starMat.emissiveColor = new Color3(0.85, 0.9, 1);
    starMat.emissiveTexture = assets.sprite('ember', 32);
    starMat.opacityTexture = starMat.emissiveTexture;
    starMat.alphaMode = 1;
    starMat.disableDepthWrite = true;
    starMat.fogEnabled = false;
    starMat.backFaceCulling = false;
    starMat.imageProcessingConfiguration = noIp;
    const stars = g.build('sky-stars', scene, starMat, root);
    if (stars) {
      stars.infiniteDistance = true;
      stars.applyFog = false;
      stars.isPickable = false;
    }
  }

  const envTexture = opts.environment === false ? null : buildEnvironment(scene, grad);
  return {
    root,
    toSun,
    lightDir: toSun.scale(-1),
    envTexture,
    dispose(): void {
      root.dispose(false, true);
      envTexture?.dispose();
    },
  };
}
