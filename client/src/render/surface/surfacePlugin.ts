/**
 * Material plugin of the static map surfaces: everything that depends on WHERE a surface is rather than what it is.
 *
 *  - baked indirect light + ambient occlusion from the LightVolume (replaces the flat hemispheric light)
 *  - no visible tiling: second offset sample of the textures mixed by noise, large-scale value/roughness variation
 *  - dirt where surfaces meet, streaks down walls, worn paint on exposed edges
 *  - weather on top: snow, blown sand, soot or wet ground with puddles, only under open sky
 */
import { Constants } from '@babylonjs/core/Engines/constants';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { RawTexture3D } from '@babylonjs/core/Materials/Textures/rawTexture3D';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { SCANS, type ScanId } from '../../engine/scans.generated';
import { mulberry32 } from '../../engine/proceduralTextures';
import { GI_RANGE, type Grid3, type LightVolume } from './lightVolume';

export type Cover = 'none' | 'snow' | 'sand' | 'soot' | 'wet';

export interface SurfaceLook {
  cover: Cover;
  /** Light the theme gives everywhere, so shade stays readable. */
  ambientFloor: number;
  /** Multiplier of the baked light. */
  ambientScale: number;
}

const COVER: Record<Cover, { color: [number, number, number]; amount: number; wet: number }> = {
  none: { color: [0.2, 0.19, 0.17], amount: 0.12, wet: 0 },
  snow: { color: [0.72, 0.76, 0.82], amount: 1, wet: 0 },
  sand: { color: [0.5, 0.39, 0.25], amount: 0.75, wet: 0 },
  soot: { color: [0.05, 0.043, 0.038], amount: 0.6, wet: 0.35 },
  wet: { color: [0.04, 0.045, 0.05], amount: 0.1, wet: 1 },
};

/** RGBA tileable noise: R, G = independent cloud noise, B = fine grain, A = ridged (scratches, chips). */
function noiseTexture(scene: Scene, n = 256): RawTexture {
  const rng = mulberry32(90210);
  const cloud = (base: number, oct: number, ridged = false): Float32Array => {
    const out = new Float32Array(n * n);
    let amp = 1;
    let sum = 0;
    for (let o = 0, f = base; o < oct; o++, f *= 2, amp *= 0.55) {
      const lat = new Float32Array(f * f);
      for (let i = 0; i < lat.length; i++) lat[i] = rng();
      sum += amp;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const u = (x / n) * f;
          const v = (y / n) * f;
          const x0 = u | 0;
          const y0 = v | 0;
          let a = u - x0;
          let b = v - y0;
          a = a * a * (3 - 2 * a);
          b = b * b * (3 - 2 * b);
          const x1 = (x0 + 1) % f;
          const y1 = (y0 + 1) % f;
          let w = (lat[y0 * f + x0]! * (1 - a) + lat[y0 * f + x1]! * a) * (1 - b) + (lat[y1 * f + x0]! * (1 - a) + lat[y1 * f + x1]! * a) * b;
          if (ridged) w = 1 - Math.abs(w * 2 - 1);
          out[y * n + x]! += w * amp;
        }
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of out) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (let i = 0; i < out.length; i++) out[i] = (out[i]! - lo) / (hi - lo || sum);
    return out;
  };
  const ch = [cloud(4, 6), cloud(5, 6), cloud(48, 3), cloud(8, 5, true)];
  const px = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) for (let c = 0; c < 4; c++) px[i * 4 + c] = ch[c]![i]! * 255;
  const t = RawTexture.CreateRGBATexture(px, n, n, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.name = 'surface:noise';
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 4;
  return t;
}

/** Textures and uniforms shared by every surface of a map. */
export class SurfaceShared {
  readonly noise: RawTexture;
  readonly occ: RawTexture3D;
  readonly gi: RawTexture3D;
  /** Indirect light under open sky (ground beyond the volume). */
  readonly open: number;

  constructor(
    scene: Scene,
    readonly volume: LightVolume,
    readonly look: SurfaceLook,
  ) {
    const g = volume.irradiance.data;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < g.length; i += 4) {
      if ((g[i + 3] ?? 0) < 230) continue;
      sum += ((g[i + 1] ?? 0) / 255) ** 2 * GI_RANGE;
      n++;
    }
    this.open = n > 0 ? sum / n : 0.2;
    this.noise = noiseTexture(scene);
    const tex3 = (g: Grid3, format: number, name: string): RawTexture3D => {
      const t = new RawTexture3D(g.data, g.nx, g.ny, g.nz, format, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
      t.name = name;
      t.wrapU = t.wrapV = t.wrapR = Texture.CLAMP_ADDRESSMODE;
      return t;
    };
    this.occ = tex3(volume.occupancy, Constants.TEXTUREFORMAT_RED, 'surface:occupancy');
    this.gi = tex3(volume.irradiance, Constants.TEXTUREFORMAT_RGBA, 'surface:irradiance');
  }

  dispose(): void {
    this.noise.dispose();
    this.occ.dispose();
    this.gi.dispose();
  }
}

export interface SurfaceKind {
  /** Mix a second, offset sample of the textures (patterns without a regular structure). */
  untile: boolean;
  /** Painted / hard surface whose exposed edges wear down to bare metal or raw material. */
  wear: 'none' | 'metal' | 'stone';
  /** Scan the material uses (null = procedural pattern). */
  scan: ScanId | null;
  /** Strength of dirt and weather (0..1). */
  dirt: number;
}

class SurfaceDefines {
  ZF_SURFACE = false;
  ZF_UNTILE = false;
  ZF_WEAR = 0;
}

const DEFS = `
uniform highp sampler3D zfOcc;
uniform highp sampler3D zfGiTex;
uniform sampler2D zfNoise;
vec3 zfNg; vec4 zfNz; vec4 zfNf; vec4 zfNs; vec3 zfGi; float zfSky; float zfAo; float zfDirt; float zfEdge; float zfCover; float zfWet; float zfMix;
#ifdef ZF_UNTILE
vec4 zfTex(sampler2D s, vec2 uv) { return mix(texture2D(s, uv), texture2D(s, uv * 0.79 + vec2(0.37, 0.61)), zfMix); }
#else
#define zfTex(s, uv) texture2D(s, uv)
#endif
`;

const BEGIN = `
{
  zfNg = normalize(vNormalW);
  vec3 a = abs(zfNg);
  vec2 q = a.y > max(a.x, a.z) ? vPositionW.xz : (a.x > a.z ? vPositionW.zy : vPositionW.xy);
  zfNz = texture2D(zfNoise, q * 0.043);
  zfNf = texture2D(zfNoise, q * 0.37 + 0.31);
  zfNs = texture2D(zfNoise, vec2(q.x * 0.55, q.y * 0.045));
  zfMix = smoothstep(0.42, 0.58, zfNz.g * 0.8 + zfNf.r * 0.2);
  vec3 g = (vPositionW + zfNg * 0.75 - zfGiMin.xyz) * zfGiInv.xyz;
  vec3 o = clamp(g, 0.0, 1.0);
  float inside = 1.0 - smoothstep(0.0, 0.04, length(g - o));
  vec4 v = texture(zfGiTex, o);
  zfGi = mix(vec3(zfAmb.z), v.rgb * v.rgb * ${GI_RANGE.toFixed(1)}, inside);
  zfSky = mix(1.0, v.a, inside);
  float near = texture(zfOcc, (vPositionW + zfNg * 0.42 - zfOccMin.xyz) * zfOccInv.xyz).r;
  float far = texture(zfOcc, (vPositionW + zfNg * 0.95 - zfOccMin.xyz) * zfOccInv.xyz).r;
  float corner = (smoothstep(0.03, 0.62, near) * 0.75 + smoothstep(0.05, 0.8, far) * 0.35) * inside;
  zfAo = 1.0 - min(0.75, corner * 0.8);
  zfDirt = clamp(corner * (0.5 + zfNf.r) + smoothstep(0.55, 0.85, zfNs.g) * (1.0 - a.y) * 0.45, 0.0, 1.0) * zfKind.x;
  float self = texture(zfOcc, (vPositionW - zfNg * 0.02 - zfOccMin.xyz) * zfOccInv.xyz).r;
  // 0 = the surface is not a map box (props): no edge to be found
  zfEdge = smoothstep(0.4, 0.18, self) * smoothstep(0.03, 0.1, self) * smoothstep(0.45, 0.62, zfNf.a * 0.65 + zfNf.b * 0.35) * inside * zfKind.x;
  float open = smoothstep(0.35, 0.8, zfSky);
  float up = smoothstep(0.55, 0.95, zfNg.y);
  float drift = clamp(zfNz.r * 1.1 + corner * 0.6 + zfNf.r * 0.35 - 0.45, 0.0, 1.0);
  zfCover = up * mix(0.25, 1.0, open) * smoothstep(0.1, 0.55, drift) * zfCov.w * zfKind.x;
  zfWet = up * open * zfAmb.w * zfKind.x * (0.45 + 0.55 * smoothstep(0.52, 0.4, zfNz.r * 0.75 + zfNf.g * 0.25));
}
`;

const ALBEDO = `
{
  #ifdef VERTEXCOLOR
  {
    // paint colour of the map over the scan: see scanTint() in assets.ts
    vec3 L = vec3(0.2126, 0.7152, 0.0722);
    vec3 paint = mix(vec3(dot(vColor.rgb, L)), vColor.rgb, 0.85);
    surfaceAlbedo = surfaceAlbedo / max(vColor.rgb, vec3(1e-3)) * mix(vec3(dot(paint, L) / dot(zfMean.rgb, L)), paint / zfMean.rgb, zfMean.w);
  }
  #endif
  surfaceAlbedo *= 0.8 + 0.4 * zfNz.r;
  surfaceAlbedo *= mix(vec3(1.0), vec3(0.98, 0.93, 0.86) * (0.62 + 0.5 * zfNf.g), smoothstep(0.55, 0.8, zfNz.g) * 0.55 * zfKind.x);
  #if ZF_WEAR==1
  surfaceAlbedo = mix(surfaceAlbedo, vec3(0.36, 0.35, 0.33) * (0.7 + 0.5 * zfNf.b), zfEdge * 0.75);
  #elif ZF_WEAR==2
  surfaceAlbedo *= 1.0 + zfEdge * 0.45;
  #endif
  surfaceAlbedo *= mix(vec3(1.0), vec3(0.42, 0.38, 0.33), zfDirt * 0.75);
  surfaceAlbedo = mix(surfaceAlbedo, zfCov.rgb * (0.8 + 0.4 * zfNf.r), zfCover);
  surfaceAlbedo *= mix(1.0, 0.5, zfWet);
}
`;

const ROUGH = `
#if ZF_WEAR==1
metallicRoughness.r = mix(metallicRoughness.r, 0.85, zfEdge * 0.75);
metallicRoughness.g = mix(metallicRoughness.g, 0.42, zfEdge * 0.75);
#endif
metallicRoughness.r *= 1.0 - max(zfCover, zfDirt * 0.8);
metallicRoughness.g += (zfNz.g - 0.5) * 0.22 + zfDirt * 0.2;
metallicRoughness.g = mix(metallicRoughness.g, 0.92, zfCover);
metallicRoughness.g = clamp(mix(metallicRoughness.g, 0.07, smoothstep(0.35, 1.0, zfWet)), 0.05, 1.0);
`;

const NORMAL = `
normalW = normalize(mix(normalW, zfNg, max(zfCover * 0.6, smoothstep(0.5, 1.0, zfWet) * 0.95)));
`;

const FINAL = `
#ifndef UNLIT
{
  // sky side of the surfaces a little brighter: the volume has no direction
  vec3 amb = (zfGi * zfAmb.y + zfAmb.x * (0.35 + 0.65 * zfAo)) * (0.86 + 0.14 * normalW.y) * zfAo;
  finalDiffuse = finalDiffuse * mix(0.72, 1.0, zfAo) + amb * surfaceAlbedo.rgb;
  #ifdef REFLECTION
  finalIrradiance *= 0.0;
  finalRadianceScaled *= mix(0.12, 1.0, zfSky) * zfAo;
  #endif
}
#endif
`;

export class SurfacePlugin extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private readonly shared: SurfaceShared,
    private readonly kind: SurfaceKind,
  ) {
    super(material, 'ZfSurface', 180, new SurfaceDefines() as unknown as Record<string, boolean | number>, true, true);
  }

  override getClassName(): string {
    return 'ZfSurfacePlugin';
  }

  override isCompatible(): boolean {
    return true;
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines['ZF_SURFACE'] = true;
    defines['ZF_UNTILE'] = this.kind.untile;
    defines['ZF_WEAR'] = this.kind.wear === 'metal' ? 1 : this.kind.wear === 'stone' ? 2 : 0;
  }

  override isReadyForSubMesh(): boolean {
    return this.shared.noise.isReadyOrNotBlocking() && this.shared.occ.isReadyOrNotBlocking() && this.shared.gi.isReadyOrNotBlocking();
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('zfOcc', 'zfGiTex', 'zfNoise');
  }

  override getActiveTextures(out: BaseTexture[]): void {
    out.push(this.shared.noise, this.shared.occ, this.shared.gi);
  }

  override hasTexture(t: BaseTexture): boolean {
    return t === this.shared.noise || t === this.shared.occ || t === this.shared.gi;
  }

  override getUniforms(): { ubo: { name: string; size: number; type: string }[]; fragment: string } {
    const names = ['zfOccMin', 'zfOccInv', 'zfGiMin', 'zfGiInv', 'zfAmb', 'zfCov', 'zfKind', 'zfMean'];
    return { ubo: names.map((name) => ({ name, size: 4, type: 'vec4' })), fragment: names.map((n) => `uniform vec4 ${n};`).join('\n') };
  }

  override bindForSubMesh(ubo: UniformBuffer, _scene: Scene, _engine: AbstractEngine): void {
    const { volume, look } = this.shared;
    const put = (name: string, g: Grid3): void => {
      ubo.updateFloat4(`${name}Min`, g.min.x, g.min.y, g.min.z, 0);
      ubo.updateFloat4(`${name}Inv`, 1 / (g.nx * g.cell), 1 / (g.ny * g.cell), 1 / (g.nz * g.cell), 0);
    };
    put('zfOcc', volume.occupancy);
    put('zfGi', volume.irradiance);
    const c = COVER[look.cover];
    ubo.updateFloat4('zfAmb', look.ambientFloor, look.ambientScale, this.shared.open, c.wet);
    ubo.updateFloat4('zfCov', c.color[0], c.color[1], c.color[2], c.amount);
    ubo.updateFloat4('zfKind', this.kind.dirt, 0, 0, 0);
    const scan = this.kind.scan ? SCANS[this.kind.scan] : null;
    if (scan) ubo.updateFloat4('zfMean', Math.max(0.01, scan.mean[0]), Math.max(0.01, scan.mean[1]), Math.max(0.01, scan.mean[2]), scan.tint);
    else ubo.updateFloat4('zfMean', 1, 1, 1, 1);
    ubo.setTexture('zfOcc', this.shared.occ);
    ubo.setTexture('zfGiTex', this.shared.gi);
    ubo.setTexture('zfNoise', this.shared.noise);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: DEFS,
      CUSTOM_FRAGMENT_MAIN_BEGIN: BEGIN,
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: ALBEDO,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: ROUGH,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: NORMAL,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: FINAL,
      // with the `;`: Babylon adds a line break after the replacement and its preprocessor drops a line with only `;`
      '!TEXRD\\(albedoSampler,vAlbedoUV\\+uvOffset\\);': 'zfTex(albedoSampler,vAlbedoUV+uvOffset);',
      '!TEXRD\\(reflectivitySampler,vReflectivityUV\\+uvOffset\\);': 'zfTex(reflectivitySampler,vReflectivityUV+uvOffset);',
      '!TEXRD\\(bumpSampler,vBumpUV\\+uvOffset\\)': 'zfTex(bumpSampler,vBumpUV+uvOffset)',
    };
  }
}
