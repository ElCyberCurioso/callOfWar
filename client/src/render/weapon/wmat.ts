/**
 * Weapon materials (shared through the AssetManager cache, so every weapon of the same colours
 * reuses the same Material instances):
 *
 *   body  — receiver / handguard / stock shells: anodised aluminium in the weapon's colour, or the camo
 *           (solid, metal, pattern, animated) painted over it. Polymer parts of it use FIN.polymer.
 *   sec   — secondary-colour polymer furniture (grips, rail covers, cheek pads).
 *   metal — blued steel (barrel, bolts, pins, sights).
 *   dark  — hard-anodised black aluminium (rails, optic housings) and, with FIN.rubber, pads and grip panels.
 *   mag   — black polymer / phosphated steel magazines.
 *   glass — optic lenses (alpha blended, multicoated: reflections tinted by the coating).
 *   emit  — small emissive parts (laser emitter, flashlight lens, tritium dots).
 *   ret   — reticle sprite (additive, unlit) per reticle style.
 *
 * Colours are converted to linear here (Babylon takes albedoColor as linear) and pulled into the range of real
 * finishes: see finishColor(). The surface detail comes from GunSurfacePlugin (wsurf.ts), on camos too. On
 * `verylow` (StandardMaterial) WeaponGeo bakes the finishes and the edge wear into the vertex colours instead.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Scene } from '@babylonjs/core/scene';
import type { Observer } from '@babylonjs/core/Misc/observable';
import type { CamoDef } from '@zf/shared/types/content';
import { hexColor, type AssetManager, type MatParams } from '../../engine/assets';
import { useCheapMaterials } from '../../engine/graphicsSettings';
import { CHEAP_TONE, GunSurfacePlugin, SUBSTANCE, type GunSurface } from './wsurf';
import { weaponTextures } from './wtex';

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

const lum = (c: Color3): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/**
 * Linear albedo of a finish from the design colour. Real gun finishes are dark: brightness is compressed into
 * lo..hi while the hue is kept (metals: F0 between dark anodising and a sand coating; polymer: black to FDE).
 */
export function finishColor(hex: string, kind: 'alu' | 'polymer'): Color3 {
  const c = hexColor(hex).toLinearSpace();
  const [lo, hi] = kind === 'alu' ? [0.058, 0.15] : [0.011, 0.085];
  const L = Math.max(1e-4, lum(c));
  const k = (lo + (hi - lo) * (1 - Math.exp(-L / (hi * 1.1)))) / L;
  // pigments in polymer and in baked coatings are dull: a third of the saturation goes
  const g = L * 0.32;
  c.set(c.r * 0.68 + g, c.g * 0.68 + g, c.b * 0.68 + g);
  // almost neutral greys get the slightly warm cast of hard anodising
  const w = kind === 'alu' ? 1 : 0;
  return new Color3(c.r * k * (1 + 0.05 * w), c.g * k, c.b * k * (1 - 0.1 * w));
}

/** Weapon material: PBR + surface plugin, or a plain StandardMaterial on `verylow`. `color` is linear. */
function gunMaterial(assets: AssetManager, key: string, color: Color3, surf: GunSurface, extra: Partial<MatParams> = {}): Material {
  const hit = assets.getMaterial(key);
  if (hit) return hit;
  const cheap = useCheapMaterials(assets.graphics);
  const mat = assets.material(key, {
    color: cheap ? color.toGammaSpace().scale(surf.painted ? 0.75 : CHEAP_TONE) : color,
    roughness: surf.roughness,
    metallic: surf.metallic,
    pattern: cheap ? 'grunge' : null,
    normalStrength: 0,
    ...extra,
    tile: CAMO_TILE_M,
  });
  if (mat instanceof PBRMaterial) new GunSurfacePlugin(mat, weaponTextures(assets), surf, CAMO_TILE_M);
  return mat;
}

/** Albedo of a camo: its pattern (which carries the colours) or its plain colour, linear. */
export function camoAlbedo(assets: AssetManager, camo: CamoDef): { color: Color3; textured: boolean; texture: BaseTexture | null } {
  const textured = camo.kind === 'pattern' || camo.kind === 'animated';
  const lin = hexColor(camo.colors[0] ?? '#444444').toLinearSpace();
  // polished metals: the design colour is what one sees, the reflectance behind it is higher
  const k = camo.kind === 'metal' ? 1.45 : 1;
  const color = textured ? Color3.White() : new Color3(Math.min(1, lin.r * k), Math.min(1, lin.g * k), Math.min(1, lin.b * k));
  return { color, textured, texture: textured ? assets.camoTexture(camo) : null };
}

/** Coats of the special camos: iridescence, tinted clear coat, animated glow. */
export function camoFinish(assets: AssetManager, mat: Material, camo: CamoDef): void {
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
}

/** Body material for a camo (or the weapon's base colour when camo is null). */
export function bodyMaterial(assets: AssetManager, baseColor: string, camo: CamoDef | null): Material {
  if (!camo) {
    // black anodising shows the metal below; sand / olive are ceramic coatings, half pigment
    const light = Math.min(1, lum(hexColor(baseColor).toLinearSpace()) / 0.3);
    return gunMaterial(assets, `wpn:body:base:${baseColor}`, finishColor(baseColor, 'alu'), { metallic: 0.9 - 0.3 * light, roughness: 0.48 + 0.07 * light, stipple: 0, painted: false, wear: 1 });
  }
  const key = `wpn:body:camo:${camo.id}`;
  const hit = assets.getMaterial(key);
  if (hit) return hit;
  const { color, textured } = camoAlbedo(assets, camo);
  const surf: GunSurface = { metallic: camo.metallic, roughness: camo.roughness, stipple: 0.3, painted: true, wear: camo.kind === 'metal' ? 0.35 : 0.8 };
  const mat = gunMaterial(assets, key, color, surf, textured ? { camo, pattern: null } : {});
  camoFinish(assets, mat, camo);
  return mat;
}

export function secMaterial(assets: AssetManager, color: string): Material {
  return gunMaterial(assets, `wpn:sec:${color}`, finishColor(color, 'polymer'), { metallic: 0, roughness: 0.72, stipple: 0.6, painted: false, wear: 0.8 });
}

const substance = (assets: AssetManager, key: string, s: { color: readonly [number, number, number]; metallic: number; roughness: number; stipple: number }, wear: number): Material =>
  gunMaterial(assets, key, new Color3(s.color[0], s.color[1], s.color[2]), { metallic: s.metallic, roughness: s.roughness, stipple: s.stipple, painted: false, wear });

export function metalMaterial(assets: AssetManager): Material {
  return substance(assets, 'wpn:metal', SUBSTANCE.steel, 1);
}

export function darkMaterial(assets: AssetManager): Material {
  return substance(assets, 'wpn:dark', SUBSTANCE.anod, 0.85);
}

export function magMaterial(assets: AssetManager): Material {
  return substance(assets, 'wpn:mag', { color: [0.017, 0.017, 0.018], metallic: 0, roughness: 0.66, stipple: 0.4 }, 0.8);
}

/**
 * Coated lens: clear when looked through (dielectric reflectance only), with the violet-to-green shift of a thin
 * film coating in its reflections.
 */
export function glassMaterial(assets: AssetManager): Material {
  const key = 'wpn:glass';
  const hit = assets.getMaterial(key);
  if (hit) return hit;
  const mat = assets.material(key, {
    color: new Color3(0.006, 0.012, 0.014),
    roughness: 0.03,
    metallic: 0,
    alpha: 0.1,
    backFaceCulling: false,
    forcePbr: true,
  });
  if (mat instanceof PBRMaterial) {
    mat.indexOfRefraction = 1.62;
    mat.environmentIntensity = 1.8;
    mat.iridescence.isEnabled = true;
    mat.iridescence.intensity = 0.85;
    mat.iridescence.indexOfRefraction = 1.9;
    mat.iridescence.minimumThickness = 330;
    mat.iridescence.maximumThickness = 330;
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
