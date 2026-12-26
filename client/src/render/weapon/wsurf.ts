/**
 * Surface plugin of the weapon materials. One material (= one draw call) holds parts of different substances: every
 * vertex carries a finish id, its edge wear, its grime and the strength of the grip stipple (GUN_FX_KIND buffer,
 * written by WeaponGeo), and the shader turns them into albedo, metalness, roughness and normal:
 *
 *  - bevels lose their coating down to bare steel, broken up by noise (polymer only gets polished)
 *  - hairline scratches, oily clouds around the action, dust in recesses, fingerprints that only show in reflections
 *  - micro relief: phosphate grain and brushing on metal, moulded pebbles on polymer and rubber
 */
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Scene } from '@babylonjs/core/scene';
import { GUN_FX_KIND } from '../geo';
import type { WeaponTextures } from './wtex';

/** Substance of a part. `base` = whatever the layer's material says; the rest is the same on every weapon. */
export const FIN = {
  base: 0,
  /** Moulded polymer in the layer's own colour (furniture inside the body layer). */
  polymer: 1,
  /** Bare steel: bolt carrier, chambers, polished controls. */
  bare: 2,
  /** Blued / phosphated steel. */
  steel: 3,
  rubber: 4,
  brass: 5,
  /** Inside of holes and bores. */
  void: 6,
  /** Hard-anodised black aluminium. */
  anod: 7,
  /** Copper-jacketed bullet. */
  copper: 8,
  /** Red plastic of a shotgun shell. */
  hull: 9,
} as const;
export type Finish = (typeof FIN)[keyof typeof FIN];

interface Substance {
  /** Linear albedo (F0 when metallic). */
  color: readonly [number, number, number];
  metallic: number;
  roughness: number;
  /** Pebble relief. */
  stipple: number;
}

export const SUBSTANCE: Record<Exclude<keyof typeof FIN, 'base' | 'polymer'>, Substance> = {
  bare: { color: [0.5, 0.49, 0.47], metallic: 1, roughness: 0.27, stipple: 0 },
  steel: { color: [0.108, 0.116, 0.13], metallic: 1, roughness: 0.34, stipple: 0 },
  rubber: { color: [0.0135, 0.0135, 0.0145], metallic: 0, roughness: 0.9, stipple: 0.45 },
  brass: { color: [0.75, 0.5, 0.2], metallic: 1, roughness: 0.28, stipple: 0 },
  void: { color: [0.004, 0.004, 0.0045], metallic: 0, roughness: 1, stipple: 0 },
  anod: { color: [0.09, 0.0875, 0.085], metallic: 0.9, roughness: 0.5, stipple: 0 },
  copper: { color: [0.62, 0.3, 0.17], metallic: 1, roughness: 0.34, stipple: 0 },
  hull: { color: [0.33, 0.018, 0.014], metallic: 0, roughness: 0.42, stipple: 0 },
};

/** What the layer's own material is made of. */
export interface GunSurface {
  metallic: number;
  roughness: number;
  stipple: number;
  /** Painted (camo): polymer and metal parts share the look of the paint. */
  painted: boolean;
  /** 0..1 multiplier of the edge wear. */
  wear: number;
}

/**
 * Without the shader there is no metalness: a reflectance painted as a matt colour looks several times too bright, so
 * the StandardMaterial colours (gamma) are scaled down.
 */
export const CHEAP_TONE = 0.5;

/** Polymer parts of the body layer. */
export const POLYMER = { metallic: 0, roughness: 0.7, stipple: 0.55 } as const;

class GunDefines {
  ZF_GUN = false;
}

const v3 = (c: readonly number[]): string => `vec3(${c.map((x) => x.toFixed(4)).join(', ')})`;
const pick = (id: number, s: Substance): string =>
  `if (f == ${id}) { gC = ${v3(s.color)}; gM = ${s.metallic.toFixed(3)}; gR = ${s.roughness.toFixed(3)}; gS = ${s.stipple.toFixed(3)}; }`;

const VERTEX_DEFS = `
attribute vec4 ${GUN_FX_KIND};
varying vec4 vGun;
varying vec2 vGunUV;
`;
const VERTEX_MAIN = `
vGun = ${GUN_FX_KIND};
#ifdef UV1
vGunUV = uv * zfGunB.z;
#else
vGunUV = position.zy;
#endif
`;

const DEFS = `
uniform sampler2D zfGunN;
uniform sampler2D zfGunS;
varying vec4 vGun;
varying vec2 vGunUV;
vec3 gC; float gM; float gR; float gS; float gBare; float gDust; float gOil; vec4 gA; vec4 gB; float gMet;
`;

const BEGIN = `
{
  int f = int(vGun.x + 0.5);
  gC = vec3(-1.0); gM = zfGunA.x; gR = zfGunA.y; gS = zfGunA.z;
  if (f == 1 && zfGunA.w < 0.5) { gM = ${POLYMER.metallic.toFixed(2)}; gR = ${POLYMER.roughness.toFixed(3)}; gS = ${POLYMER.stipple.toFixed(3)}; }
  if (f == 1 && zfGunA.w > 0.5) gS = 0.3;
  ${(Object.keys(SUBSTANCE) as (keyof typeof SUBSTANCE)[]).map((k) => pick(FIN[k], SUBSTANCE[k])).join('\n  ')}
  gS = max(gS, vGun.w);
  // what is under the coating (paint on a receiver still sits on metal)
  gMet = f == 6 ? 0.0 : (zfGunA.w > 0.5 && f < 2 ? 1.0 - float(f) : step(0.5, gM));
  bool coated = f != 2 && f != 5 && f != 6 && f < 8;
  gA = texture2D(zfGunS, vGunUV * 4.3);
  gB = texture2D(zfGunS, vGunUV.xy * 15.7 + vec2(0.37, 0.61));
  // long stretches keep their coating, corners that rub lose it
  float n = gA.a * 0.35 + gA.r * 0.3 + gB.r * 0.35;
  // edges: 0 on faces, 1 on bevels
  float w = vGun.y * zfGunB.x;
  gBare = coated ? smoothstep(n - 0.04, n + 0.16, w * 0.6) * step(0.01, w) : 0.0;
  // hairlines through the coating
  gBare = max(gBare, coated ? smoothstep(0.55, 1.0, gA.b) * smoothstep(0.35, 0.7, gA.r) * 0.4 * gMet : 0.0);
  float cloud = gA.a * 0.6 + gB.r * 0.4;
  gDust = f == 6 ? 0.0 : clamp(max(vGun.z, 0.0) * smoothstep(0.25, 0.75, cloud) + smoothstep(0.62, 0.98, cloud) * 0.16, 0.0, 1.0);
  gOil = max(-vGun.z, 0.0) * smoothstep(0.2, 0.6, gA.a * 0.7 + gB.a * 0.3);
}
`;

const ALBEDO = `
{
  #ifdef VERTEXCOLOR
  vec3 tone = vColor.rgb;
  #else
  vec3 tone = vec3(1.0);
  #endif
  if (gC.r >= 0.0) surfaceAlbedo = gC * tone;
  // the layer colour is a metal reflectance: moulded parts next to it are darker, like the dye they imitate
  else if (int(vGun.x + 0.5) == 1 && zfGunA.w < 0.5) surfaceAlbedo *= 0.38;
  surfaceAlbedo *= 0.84 + 0.32 * gA.r;
  surfaceAlbedo *= mix(1.0, 0.62, gOil);
  vec3 worn = mix(surfaceAlbedo * 1.5 + 0.012, ${v3([0.3, 0.295, 0.285])}, gMet);
  surfaceAlbedo = mix(surfaceAlbedo, worn, gBare);
  surfaceAlbedo = mix(surfaceAlbedo, vec3(0.115, 0.1, 0.08), gDust * 0.55);
}
`;

const ROUGH = `
{
  float r = gR;
  r = mix(r, gMet > 0.5 ? 0.3 : r * 0.72, gBare);
  // fingerprints and wiped patches: invisible head-on, they break up the reflections
  r += (gA.g - 0.42) * mix(0.2, 0.34, gMet) * (1.0 - gBare);
  r += gB.b * 0.12 * gMet;
  r = mix(r, r * 0.55, gOil);
  r = mix(r, 0.92, gDust * 0.7);
  metallicRoughness.g = clamp(r, 0.07, 1.0);
  metallicRoughness.r = mix(gM, 1.0, gBare * gMet) * (1.0 - gDust * 0.6);
}
`;

const NORMAL = `
{
  vec2 uvN = vGunUV * 9.1;
  vec3 dp1 = dFdx(vPositionW);
  vec3 dp2 = dFdy(vPositionW);
  vec2 du1 = dFdx(uvN);
  vec2 du2 = dFdy(uvN);
  vec4 t = texture2D(zfGunN, uvN) * 2.0 - 1.0;
  // both reliefs fade out before they alias
  float px = max(dot(du1, du1), dot(du2, du2)) * 262144.0;
  float fade = 1.0 / (1.0 + px * 0.05);
  vec2 d = (gMet > 0.5 ? t.xy * zfGunB.y * (1.0 - gBare * 0.5) : t.zw * gS * 0.62) * fade;
  if (gC.r >= 0.0 && gC.r < 0.006) d = vec2(0.0);
  vec3 p2 = cross(dp2, normalW);
  vec3 p1 = cross(normalW, dp1);
  vec3 T = p2 * du1.x + p1 * du2.x;
  vec3 B = p2 * du1.y + p1 * du2.y;
  float inv = 1.0 / sqrt(max(max(dot(T, T), dot(B, B)), 1e-24));
  // screen winding: without it the relief turns inside out on mirrored views
  if (dot(dp1, p2) < 0.0) inv = -inv;
  normalW = normalize(normalW + (T * d.x + B * d.y) * inv);
}
`;

/**
 * The sky probe is all that dark metal can mirror, so a sunset turns a whole receiver into copper. In reality half of
 * what it sees is grey ground and the shooter: pull part of the hue out of the mirrored light.
 */
const REFLECT = `
{
  #if defined(REFLECTION)
  finalRadianceScaled = mix(finalRadianceScaled, vec3(dot(finalRadianceScaled, vec3(0.2126, 0.7152, 0.0722))), zfGunB.w * gMet);
  #endif
}
`;

/** Share of the hue taken out of the mirrored light on metal. */
const NEUTRAL = 0.5;

export class GunSurfacePlugin extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private readonly tex: WeaponTextures,
    private readonly surf: GunSurface,
    /** Metres per UV unit of the geometry. */
    private readonly uvMetres: number,
  ) {
    super(material, 'ZfGun', 190, new GunDefines() as unknown as Record<string, boolean | number>, true, true);
  }

  override getClassName(): string {
    return 'ZfGunSurfacePlugin';
  }

  override isCompatible(): boolean {
    return true;
  }

  override prepareDefinesBeforeAttributes(defines: MaterialDefines): void {
    defines._needUVs = true;
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines['ZF_GUN'] = true;
  }

  override isReadyForSubMesh(): boolean {
    return this.tex.normal.isReadyOrNotBlocking() && this.tex.mask.isReadyOrNotBlocking();
  }

  override getAttributes(attributes: string[]): void {
    attributes.push(GUN_FX_KIND);
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('zfGunN', 'zfGunS');
  }

  override getActiveTextures(out: BaseTexture[]): void {
    out.push(this.tex.normal, this.tex.mask);
  }

  override hasTexture(t: BaseTexture): boolean {
    return t === this.tex.normal || t === this.tex.mask;
  }

  override getUniforms(): { ubo: { name: string; size: number; type: string }[]; vertex: string; fragment: string } {
    const decl = 'uniform vec4 zfGunA;\nuniform vec4 zfGunB;';
    return { ubo: ['zfGunA', 'zfGunB'].map((name) => ({ name, size: 4, type: 'vec4' })), vertex: decl, fragment: decl };
  }

  override bindForSubMesh(ubo: UniformBuffer, _scene: Scene, _engine: AbstractEngine): void {
    const s = this.surf;
    ubo.updateFloat4('zfGunA', s.metallic, s.roughness, s.stipple, s.painted ? 1 : 0);
    ubo.updateFloat4('zfGunB', s.wear, 0.3, this.uvMetres, s.painted ? 0 : NEUTRAL);
    ubo.setTexture('zfGunN', this.tex.normal);
    ubo.setTexture('zfGunS', this.tex.mask);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: VERTEX_DEFS, CUSTOM_VERTEX_MAIN_END: VERTEX_MAIN };
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: DEFS,
      CUSTOM_FRAGMENT_MAIN_BEGIN: BEGIN,
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: ALBEDO,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: ROUGH,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: NORMAL,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: REFLECT,
    };
  }
}
