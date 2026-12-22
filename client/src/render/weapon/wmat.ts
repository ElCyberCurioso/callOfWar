/**
 * Weapon materials (shared through the AssetManager cache, so every weapon of the same colours
 * reuses the same Material instances):
 *
 *   body  — receiver / handguard / stock shells. Carries the camo (solid, metal, pattern, animated).
 *   sec   — secondary-colour polymer furniture (grips, pads, accents).
 *   metal — dark parkerized steel (barrel, rails, bolts, pins, sights).
 *   dark  — black rubber / polymer (butt pads, grip panels, optic housings).
 *   mag   — magazine finish (dark anodized).
 *   glass — optic lenses (alpha blended, glossy, slight amber/cyan coating tint).
 *   emit  — small emissive parts (laser emitter, flashlight lens, tritium dots).
 *   ret   — reticle sprite (additive, unlit) per reticle style.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import type { Observer } from '@babylonjs/core/Misc/observable';
import type { CamoDef } from '@zf/shared/types/content';
import { hexColor, type AssetManager } from '../../engine/assets';

export type WeaponLayer = 'body' | 'sec' | 'metal' | 'dark' | 'mag' | 'glass' | 'emit' | 'ret' | 'beam';
export type ReticleKind = 'dot' | 'holo' | 'chevron' | 'scope';

/** Metres per camo texture repeat on weapons. */
export const CAMO_TILE_M = 0.34;

const animatedScenes = new WeakMap<Scene, { mats: Set<Material>; obs: Observer<Scene> | null; t: number }>();

function registerAnimated(scene: Scene, mat: Material): void {
  let rec = animatedScenes.get(scene);
  if (!rec) {
    rec = { mats: new Set(), obs: null, t: 0 };
    animatedScenes.set(scene, rec);
    const r = rec;
    r.obs = scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
      r.t += dt;
      for (const m of r.mats) {
        const pulse = 0.5 + 0.5 * Math.sin(r.t * 2.4);
        if (m instanceof PBRMaterial) {
          const tex = m.albedoTexture as Texture | null;
          if (tex) tex.uOffset = (r.t * 0.06) % 1;
          const base = (m.metadata as { pulseColor?: Color3 } | null)?.pulseColor;
          if (base) base.scaleToRef(0.15 + pulse * 0.45, m.emissiveColor);
        } else if (m instanceof StandardMaterial) {
          const tex = m.diffuseTexture as Texture | null;
          if (tex) tex.uOffset = (r.t * 0.06) % 1;
          const base = (m.metadata as { pulseColor?: Color3 } | null)?.pulseColor;
          if (base) base.scaleToRef(0.15 + pulse * 0.45, m.emissiveColor);
        }
      }
    });
    scene.onDisposeObservable.addOnce(() => animatedScenes.delete(scene));
  }
  if (!rec.mats.has(mat)) {
    rec.mats.add(mat);
    const r = rec;
    mat.onDisposeObservable.addOnce(() => r.mats.delete(mat));
  }
}

/** Body material for a camo (or the weapon's base colour when camo is null). */
export function bodyMaterial(assets: AssetManager, baseColor: string, camo: CamoDef | null): Material {
  if (!camo) {
    return assets.material(`wpn:body:base:${baseColor}`, {
      color: baseColor,
      roughness: 0.5,
      metallic: 0.25,
      pattern: 'grunge',
      tile: 0.5,
      normalStrength: 0.35,
    });
  }
  const key = `wpn:body:camo:${camo.id}`;
  if (assets.hasMaterial(key)) return assets.getMaterial(key) as Material;
  const textured = camo.kind === 'pattern' || camo.kind === 'animated';
  const mat = assets.material(key, {
    color: camo.colors[0] ?? '#444444',
    roughness: camo.roughness,
    metallic: camo.metallic,
    camo: textured ? camo : null,
    pattern: textured ? null : camo.kind === 'metal' ? 'metal' : 'grunge',
    tile: textured ? CAMO_TILE_M : 0.5,
    normalStrength: camo.kind === 'metal' ? 0.15 : 0.3,
  });
  if (mat instanceof PBRMaterial) {
    if (camo.id === 'iridescent' || (camo.kind === 'metal' && camo.colors.length >= 3)) {
      mat.iridescence.isEnabled = true;
      mat.iridescence.intensity = 1;
      mat.iridescence.indexOfRefraction = 1.4;
      mat.iridescence.minimumThickness = 180;
      mat.iridescence.maximumThickness = 520;
    } else if (camo.kind === 'metal' && camo.colors.length === 2) {
      // two-tone metal (obsidian): dark base with a tinted clear coat
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.9;
      mat.clearCoat.roughness = 0.08;
      mat.clearCoat.isTintEnabled = true;
      mat.clearCoat.tintColor = hexColor(camo.colors[1] ?? '#2a1f3d', 1.6);
      mat.clearCoat.tintThickness = 1.2;
    }
  }
  if (camo.kind === 'animated') {
    const pulse = hexColor(camo.colors[1] ?? '#35c2d6', 0.55);
    mat.metadata = { pulseColor: pulse };
    registerAnimated(assets.scene, mat);
  }
  return mat;
}

export function secMaterial(assets: AssetManager, color: string): Material {
  return assets.material(`wpn:sec:${color}`, {
    color,
    roughness: 0.78,
    metallic: 0.02,
    pattern: 'noise',
    tile: 0.3,
    normalStrength: 0.4,
  });
}

export function metalMaterial(assets: AssetManager): Material {
  return assets.material('wpn:metal', {
    color: '#565b62',
    roughness: 0.33,
    metallic: 0.8,
    pattern: 'metal',
    tile: 0.4,
    normalStrength: 0.25,
  });
}

export function darkMaterial(assets: AssetManager): Material {
  return assets.material('wpn:dark', {
    color: '#1d1f22',
    roughness: 0.78,
    metallic: 0.05,
    pattern: 'rubber',
    tile: 0.2,
    normalStrength: 0.5,
  });
}

export function magMaterial(assets: AssetManager, color = '#33373c'): Material {
  return assets.material(`wpn:mag:${color}`, {
    color,
    roughness: 0.42,
    metallic: 0.5,
    pattern: 'grunge',
    tile: 0.3,
    normalStrength: 0.3,
  });
}

export function glassMaterial(assets: AssetManager): Material {
  const key = 'wpn:glass';
  if (assets.hasMaterial(key)) return assets.getMaterial(key) as Material;
  const mat = assets.material(key, {
    color: '#1b2a30',
    roughness: 0.04,
    metallic: 0.2,
    alpha: 0.32,
    backFaceCulling: false,
    forcePbr: true,
  });
  if (mat instanceof PBRMaterial) {
    mat.reflectivityColor = new Color3(0.6, 0.5, 0.25);
    mat.environmentIntensity = 1.6;
    mat.emissiveColor = new Color3(0.02, 0.025, 0.02);
  }
  return mat;
}

/** Small emissive parts. `tone` selects the colour (laser red/green, warm light, tritium). */
export function emitMaterial(assets: AssetManager, tone: 'laser' | 'light' | 'tritium'): Material {
  const key = `wpn:emit:${tone}`;
  const hit = assets.getMaterial(key);
  if (hit) return hit;
  const m = new StandardMaterial(key, assets.scene);
  m.disableLighting = true;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor =
    tone === 'laser' ? new Color3(1, 0.18, 0.12) : tone === 'light' ? new Color3(1, 0.93, 0.78) : new Color3(0.55, 0.95, 0.45);
  m.fogEnabled = true;
  return assets.adoptMaterial(key, m);
}

/** Laser beam material (additive, unlit). */
export function beamMaterial(assets: AssetManager): Material {
  return assets.effectMaterial('wpn:beam', assets.sprite('beam', 64), new Color3(1, 0.12, 0.08), { additive: true, alpha: 0.55 });
}

/** Reticle sprite material (alpha blended: an additive red dot vanishes on snow and sky). */
export function reticleMaterial(assets: AssetManager, kind: ReticleKind): Material {
  const sprite = kind === 'dot' ? 'reticleDot' : kind === 'holo' ? 'reticleHolo' : kind === 'chevron' ? 'reticleChevron' : 'reticleScope';
  const color = kind === 'scope' ? new Color3(0.05, 0.05, 0.05) : kind === 'chevron' ? new Color3(1, 0.55, 0.15) : new Color3(1, 0.2, 0.12);
  const key = `wpn:ret:${kind}`;
  const hit = assets.getMaterial(key);
  if (hit) return hit;
  const m = assets.effectMaterial(key, assets.sprite(sprite, 128), color, { additive: false, alpha: kind === 'scope' ? 0.9 : 1 });
  m.disableDepthWrite = true;
  return m;
}

export interface WeaponMaterialSet {
  body: Material;
  sec: Material;
  metal: Material;
  dark: Material;
  mag: Material;
  glass: Material;
  emit: Material;
  ret: Material | null;
  beam: Material;
}

export function weaponMaterials(
  assets: AssetManager,
  primary: string,
  secondary: string,
  camo: CamoDef | null,
  reticle: ReticleKind | null,
  emitTone: 'laser' | 'light' | 'tritium',
): WeaponMaterialSet {
  return {
    body: bodyMaterial(assets, primary, camo),
    sec: secMaterial(assets, secondary),
    metal: metalMaterial(assets),
    dark: darkMaterial(assets),
    mag: magMaterial(assets),
    glass: glassMaterial(assets),
    emit: emitMaterial(assets, emitTone),
    ret: reticle ? reticleMaterial(assets, reticle) : null,
    beam: beamMaterial(assets),
  };
}

/** UV scale (1/m) for a layer's batch. */
export function layerUvScale(assets: AssetManager, mat: Material, layer: WeaponLayer): number {
  if (layer === 'ret' || layer === 'beam') return 1;
  return assets.uvScaleOf(mat.name);
}
