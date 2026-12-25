/**
 * Avatar / viewmodel-arm materials, shared through the AssetManager cache (keyed by colour), so
 * any number of soldiers with the same cosmetics reuse the same Material instances.
 *
 *   uniform — woven cloth (linen scan + wrinkle detail map), matte
 *   vest    — nylon: carrier, pouches, webbing, helmet cover (finer weave)
 *   gear    — white base × absolute vertex colours: boots, pads, holster, shells (leather / moulded polymer)
 *   metal   — bare metal: buckles, eyelets, zips
 *   skin    — painted face, pores, sweat, translucency
 *   gloves  — knitted cloth; accent — patches; rel — team strips; lens — coated goggles
 *   baked   — body made in Blender: one atlas (colour variation, normals, AO/roughness/metal) × vertex paint;
 *             face is the same atlas with light bleeding through the skin
 *   far     — LOD 1: everything but the strips in one draw call (white base × baked colours)
 *
 * Colour space: PBR works in linear light, StandardMaterial (verylow) in gamma. Vertex colours follow it.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import type { OperatorDef, PlayerCosmetics } from '@zf/shared/types/content';
import { GLOVE_BY_ID } from '@zf/shared/content/index';
import { hexColor, type AssetManager, type MatParams, type ScanId } from '../../engine/assets';
import { useCheapMaterials } from '../../engine/graphicsSettings';
import { SKIN_BASE, clothDetail, skinTextures } from './atex';
import type { RGB } from './skinGeo';

export type Relation = 'ally' | 'enemy' | 'self';

/** Readable, non-neon team accents. */
export const RELATION_COLORS: Record<Relation, string> = {
  ally: '#3bb4c6',
  enemy: '#c9473b',
  self: '#3bb4c6',
};

export interface ResolvedLook {
  uniform: string;
  vest: string;
  accent: string;
  skin: string;
  gloves: string;
  helmet: OperatorDef['helmet'];
  mask: OperatorDef['mask'];
}

export function resolveLook(c: PlayerCosmetics, op: OperatorDef): ResolvedLook {
  return {
    uniform: c.uniformColor ?? op.uniform,
    vest: c.vestColor ?? op.vest,
    accent: c.accentColor ?? op.accent,
    skin: op.skin,
    gloves: GLOVE_BY_ID[c.gloves]?.color ?? (c.gloves.startsWith('#') ? c.gloves : '#2b2f33'),
    helmet: c.helmet ?? op.helmet,
    mask: c.mask ?? op.mask,
  };
}

export type AvatarMatKey = 'uniform' | 'vest' | 'gear' | 'metal' | 'skin' | 'gloves' | 'accent' | 'rel' | 'lens' | 'far' | 'baked' | 'face';

/** Metres per texture repeat (also baked into the cached geometry). */
export const TILE = { uniform: 0.18, vest: 0.11, gear: 0.24, metal: 0.2, skin: 1, gloves: 0.12, accent: 0.09, rel: 1, lens: 1, far: 0.18, baked: 1, face: 1 } as const satisfies Record<AvatarMatKey, number>;

const cheapOf = (a: AssetManager): boolean => useCheapMaterials(a.graphics);
/** Detail map, translucency: medium presets and up. */
const rich = (a: AssetManager): boolean => !cheapOf(a) && a.graphics.preset !== 'low';

/** Albedo curves [floor, gain, exponent]: carrier and gloves always end up darker than the uniform. */
const CURVE = {
  uniform: [0.108, 0.62, 0.8],
  sleeve: [0.13, 0.62, 0.8],
  vest: [0.07, 0.6, 0.9],
  gloves: [0.055, 0.6, 0.9],
} as const;

/**
 * Hex paint → linear albedo. Worn "black" cloth reflects 7–10 % and typical uniform cloth 14–22 %: the
 * palette is lifted to that range, or an enemy in the shade is a hole in the picture.
 */
export function linearPaint(hex: string, curve: keyof typeof CURVE = 'uniform'): RGB {
  const c = hexColor(hex).toLinearSpace();
  const y = Math.max(1e-4, 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
  const [floor, gain, exp] = CURVE[curve];
  const k = Math.max(y, floor + gain * Math.pow(y, exp)) / y;
  // dyed cloth is less saturated than a screen colour, and lifted darks would turn garish
  Color3.LerpToRef(c, new Color3(y, y, y), 0.2 + 0.4 * (1 - 1 / k), c);
  // white cloth reflects 75 % at most
  const top = Math.min(k, 0.74 / Math.max(c.r, c.g, c.b, 1e-4));
  return [c.r * top, c.g * top, c.b * top];
}

/** Linear colour → vertex colour of the material class in use. */
export function paintVertex(c: RGB, cheap: boolean): RGB {
  if (!cheap) return c;
  const g = new Color3(c[0], c[1], c[2]).toGammaSpace();
  return [g.r, g.g, g.b];
}

/** The StandardMaterial lights of verylow are not normalised: paint this much darker matches the PBR presets. */
const CHEAP_GAIN = 0.6;

/** MatParams.color for a linear colour: gamma for scans and StandardMaterial, linear for plain PBR. */
function paint(a: AssetManager, c: RGB, scan: ScanId | null): Color3 {
  const k = new Color3(c[0], c[1], c[2]);
  if (cheapOf(a)) return k.toGammaSpace().scale(CHEAP_GAIN);
  return scan && a.hasScan(scan) ? k.toGammaSpace() : k;
}

interface Cloth {
  detail?: number;
  /** Detail repeats per weave repeat. */
  detailScale?: number;
  bump?: number;
  /** Seen from arm's length: uneven yarns, deeper wrinkles. */
  close?: boolean;
}

function textured(a: AssetManager, key: string, c: RGB, scan: ScanId, p: Omit<MatParams, 'color' | 'scan'>, d: Cloth = {}): Material {
  if (a.hasMaterial(key)) return a.getMaterial(key) as Material;
  const m = a.material(key, { ...p, color: paint(a, c, scan), scan, metallic: 0 });
  if (m instanceof PBRMaterial && rich(a) && d.detail) {
    // own copy of the detail texture: the UV scale differs per material
    const t = clothDetail(a, d.close).clone();
    if (t) {
      const tex = a.adoptTexture(`${key}:detail`, t) as Texture;
      tex.uScale = tex.vScale = d.detailScale ?? 0.25;
      m.detailMap.texture = tex;
      m.detailMap.isEnabled = true;
      m.detailMap.diffuseBlendLevel = d.detail;
      m.detailMap.roughnessBlendLevel = d.detail * 0.7;
      m.detailMap.bumpLevel = d.bump ?? 1;
    }
  }
  return m;
}

export function uniformMat(a: AssetManager, color: string): Material {
  return textured(a, `av:uni:${color}`, linearPaint(color), 'linen', { roughness: 0.9, pattern: 'fabric', tile: TILE.uniform, normalStrength: 0.6 }, { detail: 1, bump: 2.5 });
}
/** First-person sleeve: same cloth, weave at real scale (seen from 40 cm), lighter than any glove. */
export function sleeveMat(a: AssetManager, color: string): Material {
  const [r, g, b] = linearPaint(color, 'sleeve');
  // verylow: the viewmodel light is harder than the one on the soldiers
  const k = cheapOf(a) ? 0.42 : 1;
  return textured(a, `vm:sleeve:${color}`, [r * k, g * k, b * k], 'linen', { roughness: 0.9, pattern: 'fabric', tile: SLEEVE_TILE, normalStrength: 1.2 }, { detail: 1, detailScale: 0.25, bump: 3, close: true });
}
export const SLEEVE_TILE = 0.09;
export function vestMat(a: AssetManager, color: string): Material {
  return textured(a, `av:vest:${color}`, linearPaint(color, 'vest'), 'linen', { roughness: 0.82, pattern: 'fabric', tile: TILE.vest, normalStrength: 0.8 }, { detail: 0.8, detailScale: 0.2, bump: 0.3 });
}
/** Hard gear. Colours come from the vertices. */
export function gearMat(a: AssetManager): Material {
  return textured(a, 'av:gear', [1, 1, 1], 'leather', { roughness: 0.64, pattern: 'rubber', tile: TILE.gear, normalStrength: 0.4 }, { detail: 0.9, detailScale: 0.4, bump: 0.2 });
}
/** Painted metal: the gear finish without its woven detail, which takes 0.1 s to paint. */
export function grenadeMat(a: AssetManager): Material {
  return textured(a, 'av:grenade', [1, 1, 1], 'leather', { roughness: 0.64, pattern: 'rubber', tile: TILE.gear, normalStrength: 0.4 });
}
export function metalMat(a: AssetManager): Material {
  return a.material('av:metal', { color: paint(a, [0.4, 0.39, 0.37], null), roughness: 0.28, metallic: 1, pattern: null, tile: TILE.metal });
}
/** Skin tone pulled towards measured reflectance (the screen colours are too orange in linear light). */
export function skinPaint(hex: string): RGB {
  const c = hexColor(hex).toLinearSpace();
  const y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  Color3.LerpToRef(c, new Color3(y * 1.42, y * 0.9, y * 0.68), 0.55, c);
  return [c.r, c.g, c.b];
}
/** Thin-skin translucency (no scattering prepass): light wraps past the terminator, tinted by blood. */
function translucentSkin(m: PBRMaterial): void {
  m.subSurface.isTranslucencyEnabled = true;
  m.subSurface.translucencyIntensity = 0.22;
  m.subSurface.tintColor = new Color3(0.85, 0.28, 0.17);
  m.subSurface.tintColorAtDistance = 0.012;
  m.subSurface.minimumThickness = 0.004;
  m.subSurface.maximumThickness = 0.012;
}
export function skinMat(a: AssetManager, color: string): Material {
  const key = `av:skin:${color}`;
  if (a.hasMaterial(key)) return a.getMaterial(key) as Material;
  const cheap = cheapOf(a);
  const t = skinTextures(a);
  const [r, g, b] = skinPaint(color);
  const lin = new Color3(r, g, b);
  const base = Math.pow(SKIN_BASE, 2.2);
  const col = cheap ? lin.toGammaSpace().scale(CHEAP_GAIN / SKIN_BASE) : lin.scale(1 / base);
  const m = a.material(key, { color: col, roughness: cheap ? 0.55 : 1, metallic: 0, tile: 1, texture: t.color, orm: cheap ? null : t.orm, bump: cheap ? null : t.normal });
  if (m instanceof PBRMaterial && rich(a)) {
    translucentSkin(m);
  }
  return m;
}
export function glovesMat(a: AssetManager, color: string): Material {
  return textured(a, `av:glove:${color}`, linearPaint(color, 'gloves'), 'jersey', { roughness: 0.84, pattern: 'fabric', tile: TILE.gloves, normalStrength: 0.5 }, { detail: 0.7, detailScale: 0.3, bump: 0.35 });
}
export function accentMat(a: AssetManager, color: string): Material {
  return textured(a, `av:acc:${color}`, linearPaint(color), 'linen', { roughness: 0.85, pattern: 'fabric', tile: TILE.accent, normalStrength: 0.3 });
}
export function relationMat(a: AssetManager, rel: Relation): Material {
  const hex = RELATION_COLORS[rel];
  const color = cheapOf(a) ? hexColor(hex).scale(0.7) : hexColor(hex).toLinearSpace();
  return a.material(`av:rel:${rel}`, { color, roughness: 0.5, metallic: 0, emissive: color, emissiveIntensity: 0.45 });
}
export function lensMat(a: AssetManager): Material {
  const key = 'av:lens';
  if (a.hasMaterial(key)) return a.getMaterial(key) as Material;
  const m = a.material(key, { color: cheapOf(a) ? '#1b1f22' : new Color3(0.36, 0.28, 0.17), roughness: 0.14, metallic: 1 });
  return m;
}
/** LOD 1: baked vertex colours on cloth. */
export function farMat(a: AssetManager): Material {
  return textured(a, 'av:far', [1, 1, 1], 'linen', { roughness: 0.84, pattern: 'fabric', tile: TILE.far, normalStrength: 0.4 });
}

/** Atlas of the soldier baked in Blender. The colour map only holds variation (mean 0.8): the paint is in the vertices. */
export function bakedMat(a: AssetManager, face = false): Material {
  if (!a.model('soldier')) return gearMat(a);
  const m = atlasMat(a, 'soldier', face ? 'av:face' : 'av:baked');
  if (face && rich(a) && m instanceof PBRMaterial && !m.metadata) {
    m.metadata = { translucent: true };
    translucentSkin(m);
  }
  return m;
}

/** First-person arms baked in Blender (arms.glb). */
export const bakedArmsMat = (a: AssetManager): Material => atlasMat(a, 'arms', 'av:arms');

function atlasMat(a: AssetManager, id: 'soldier' | 'arms', key: string): Material {
  if (a.hasMaterial(key)) return a.getMaterial(key) as Material;
  const m = a.material(key, {
    color: Color3.White(),
    roughness: 1,
    metallic: 1,
    texture: a.modelTexture(id, 'color'),
    bump: a.modelTexture(id, 'normal'),
    orm: a.modelTexture(id, 'orm'),
    vertexColors: true,
  });
  if (m instanceof PBRMaterial) m.invertNormalMapX = true; // the geometry is a mirror image of the glTF one
  return m;
}

export type AvatarMaterials = Record<AvatarMatKey, Material>;

/**
 * Each material is made when it is first asked for: painting the cloth and skin textures takes tenths of a second, and the
 * models made in Blender do not use them.
 */
export function onDemand<T extends object>(make: { [K in keyof T]: () => T[K] }): T {
  const out = {} as T;
  for (const k of Object.keys(make) as (keyof T)[]) {
    const keep = (value: T[keyof T]): T[keyof T] => {
      Object.defineProperty(out, k, { value, writable: true, enumerable: true, configurable: true });
      return value;
    };
    Object.defineProperty(out, k, { get: () => keep(make[k]()), set: keep, enumerable: true, configurable: true });
  }
  return out;
}

export function avatarMaterials(a: AssetManager, look: ResolvedLook, rel: Relation): AvatarMaterials {
  return onDemand<AvatarMaterials>({
    uniform: () => uniformMat(a, look.uniform),
    vest: () => vestMat(a, look.vest),
    gear: () => gearMat(a),
    metal: () => metalMat(a),
    skin: () => skinMat(a, look.skin),
    gloves: () => glovesMat(a, look.gloves),
    accent: () => accentMat(a, look.accent),
    rel: () => relationMat(a, rel),
    lens: () => lensMat(a),
    far: () => farMat(a),
    baked: () => bakedMat(a),
    face: () => bakedMat(a, true),
  });
}
