/**
 * Avatar / viewmodel-arm materials, shared through the AssetManager cache (keyed by colour), so
 * any number of soldiers with the same cosmetics reuse the same Material instances.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import type { OperatorDef, PlayerCosmetics } from '@zf/shared/types/content';
import { GLOVE_BY_ID } from '@zf/shared/content/index';
import { hexColor, type AssetManager } from '../../engine/assets';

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

export type AvatarMatKey = 'uniform' | 'vest' | 'gear' | 'skin' | 'gloves' | 'accent' | 'rel' | 'lens';

export function uniformMat(a: AssetManager, color: string): Material {
  return a.material(`av:uni:${color}`, { color, roughness: 0.93, metallic: 0, pattern: 'fabric', tile: 0.22, normalStrength: 0.6 });
}
/** First-person sleeve: same cloth, weave at real scale (seen from 40 cm). */
export function sleeveMat(a: AssetManager, color: string): Material {
  return a.material(`vm:sleeve:${color}`, { color, roughness: 0.9, metallic: 0, pattern: 'fabric', tile: 0.06, normalStrength: 0.6 });
}
export function vestMat(a: AssetManager, color: string): Material {
  return a.material(`av:vest:${color}`, { color, roughness: 0.86, metallic: 0.02, pattern: 'fabric', tile: 0.16, normalStrength: 0.8 });
}
export function gearMat(a: AssetManager): Material {
  return a.material('av:gear', { color: '#1c1d1f', roughness: 0.72, metallic: 0.08, pattern: 'rubber', tile: 0.3, normalStrength: 0.4 });
}
export function skinMat(a: AssetManager, color: string): Material {
  return a.material(`av:skin:${color}`, { color, roughness: 0.58, metallic: 0, pattern: 'noise', tile: 0.4, normalStrength: 0.15 });
}
export function glovesMat(a: AssetManager, color: string): Material {
  return a.material(`av:glove:${color}`, { color, roughness: 0.8, metallic: 0.02, pattern: 'fabric', tile: 0.12, normalStrength: 0.5 });
}
export function accentMat(a: AssetManager, color: string): Material {
  return a.material(`av:acc:${color}`, { color, roughness: 0.62, metallic: 0.1, pattern: 'fabric', tile: 0.12, normalStrength: 0.3 });
}
export function relationMat(a: AssetManager, rel: Relation): Material {
  const color = RELATION_COLORS[rel];
  return a.material(`av:rel:${rel}`, { color, roughness: 0.45, metallic: 0.1, emissive: color, emissiveIntensity: 0.55 });
}
export function lensMat(a: AssetManager): Material {
  const key = 'av:lens';
  if (a.hasMaterial(key)) return a.getMaterial(key) as Material;
  const m = a.material(key, { color: '#0d1114', roughness: 0.08, metallic: 0.7 });
  if (m instanceof PBRMaterial) {
    m.reflectivityColor = new Color3(0.55, 0.45, 0.25);
    m.emissiveColor = hexColor('#16202a', 0.4);
  }
  return m;
}

export interface AvatarMaterials {
  uniform: Material;
  vest: Material;
  gear: Material;
  skin: Material;
  gloves: Material;
  accent: Material;
  rel: Material;
  lens: Material;
}

export function avatarMaterials(a: AssetManager, look: ResolvedLook, rel: Relation): AvatarMaterials {
  return {
    uniform: uniformMat(a, look.uniform),
    vest: vestMat(a, look.vest),
    gear: gearMat(a),
    skin: skinMat(a, look.skin),
    gloves: glovesMat(a, look.gloves),
    accent: accentMat(a, look.accent),
    rel: relationMat(a, rel),
    lens: lensMat(a),
  };
}
