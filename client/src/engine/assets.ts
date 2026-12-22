/**
 * AssetManager — central cache for procedural textures and materials of ONE Babylon scene.
 *
 * - Textures are generated on demand with Canvas 2D (see proceduralTextures.ts), cached by key and
 *   shared by every material that uses them. Texture tiling is NOT done with uScale/vScale:
 *   geometry builders bake `metres / tile` into the UVs (see {@link AssetManager.uvScaleOf}), so
 *   one GPU texture serves materials with different tile sizes.
 * - Materials are cached by key. Each cached resource belongs to a *scope* ('global' by default,
 *   e.g. 'map:foundry' for map resources); {@link AssetManager.disposeScope} frees a scope.
 * - Quality: with `useCheapMaterials(gfx)` (verylow) StandardMaterial is used instead of PBR.
 *
 * One AssetManager per Scene (textures/materials belong to a scene). Dispose it with the scene.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Scene } from '@babylonjs/core/scene';
import type { MaterialDef } from '@zf/shared/types/map';
import type { CamoDef } from '@zf/shared/types/content';
import { useCheapMaterials, type GraphicsSettings } from './graphicsSettings';
import {
  DEFAULT_TILE_METERS,
  generateCamo,
  generateSprite,
  generateSurface,
  hashString,
  heightToNormalCanvas,
  type SpriteKind,
  type SurfacePattern,
} from './proceduralTextures';

export type { SurfacePattern, SpriteKind } from './proceduralTextures';

/** Parameters for {@link AssetManager.material}. Colours are hex strings ('#rrggbb') or Color3. */
export interface MatParams {
  color: string | Color3;
  roughness?: number;
  metallic?: number;
  /** Detail texture pattern (multiplied with color). null/undefined = untextured. */
  pattern?: SurfacePattern | null;
  /** Metres per texture repeat. Informational: builders query it via uvScaleOf(key). */
  tile?: number;
  emissive?: string | Color3;
  emissiveIntensity?: number;
  /** <1 = alpha blended. */
  alpha?: number;
  /** Use texture alpha as cut-out (grates, foliage). */
  alphaTest?: boolean;
  backFaceCulling?: boolean;
  /** Normal map strength (0 = none). Default 1. */
  normalStrength?: number;
  /** No lighting: color/emissive only. */
  unlit?: boolean;
  /** Environment (IBL) contribution multiplier. Default 1. */
  envIntensity?: number;
  /** Apply scene fog. Default true. */
  fog?: boolean;
  /** Multiply by mesh vertex colours. */
  vertexColors?: boolean;
  /** Camo: textured with the camo pattern (overrides pattern/color for 'pattern' kinds). */
  camo?: CamoDef | null;
  /** Force PBR even on verylow (e.g. weapons in menus). */
  forcePbr?: boolean;
  /** Disable depth write (for transparent glows). */
  noDepthWrite?: boolean;
  /** Additive blending (effects). */
  additive?: boolean;
  /** Explicit texture instead of a generated pattern. */
  texture?: BaseTexture | null;
}

interface Entry<T> {
  value: T;
  scope: string;
}

/** Converts '#rrggbb' to a linear-ish Color3 (Babylon treats Color3 as gamma for materials). */
export function hexColor(hex: string, mul = 1): Color3 {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return new Color3(0.5 * mul, 0.5 * mul, 0.5 * mul);
  return new Color3((((n >> 16) & 255) / 255) * mul, (((n >> 8) & 255) / 255) * mul, ((n & 255) / 255) * mul);
}

/**
 * Resolves a public asset URL respecting Vite's BASE_URL (works under GitHub Pages sub-paths).
 * Use for optional external overrides placed in client/public (e.g. assetUrl('textures/x.png')).
 */
export function assetUrl(path: string): string {
  const base = (import.meta.env.BASE_URL as string | undefined) ?? '/';
  const b = base.endsWith('/') ? base : base + '/';
  return b + path.replace(/^\/+/, '');
}

export class AssetManager {
  private readonly textures = new Map<string, Entry<BaseTexture>>();
  private readonly materials = new Map<string, Entry<Material>>();
  private readonly uvScales = new Map<string, number>();
  private gfx: GraphicsSettings;
  private disposed = false;
  /** Texture resolution for surface patterns (256 on low presets, 512 otherwise). */
  private surfaceSize: number;

  constructor(
    readonly scene: Scene,
    gfx: GraphicsSettings,
  ) {
    this.gfx = gfx;
    this.surfaceSize = this.pickSurfaceSize(gfx);
  }

  get graphics(): GraphicsSettings {
    return this.gfx;
  }

  /** New materials follow the new settings; existing cached materials are kept. */
  setGraphics(gfx: GraphicsSettings): void {
    this.gfx = gfx;
    this.surfaceSize = this.pickSurfaceSize(gfx);
  }

  private pickSurfaceSize(gfx: GraphicsSettings): number {
    return gfx.preset === 'verylow' || gfx.preset === 'low' ? 256 : 512;
  }

  // ------------------------------------------------------------------ textures

  private putTexture(key: string, tex: BaseTexture, scope: string): BaseTexture {
    this.textures.set(key, { value: tex, scope });
    return tex;
  }

  private canvasTexture(name: string, canvas: HTMLCanvasElement, mip = true, sampling = Texture.TRILINEAR_SAMPLINGMODE): DynamicTexture {
    const t = new DynamicTexture(name, canvas, this.scene, mip, sampling);
    t.update(false);
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    return t;
  }

  /** Albedo detail texture for a surface pattern (cached, global scope). */
  surfaceTexture(pattern: SurfacePattern): BaseTexture {
    const key = `surf:${pattern}:${this.surfaceSize}`;
    const hit = this.textures.get(key);
    if (hit) return hit.value;
    const data = generateSurface(pattern, this.surfaceSize);
    const tex = this.canvasTexture(key, data.albedo);
    tex.hasAlpha = data.hasAlpha;
    tex.anisotropicFilteringLevel = this.gfx.preset === 'ultra' || this.gfx.preset === 'high' ? 8 : 4;
    this.putTexture(key, tex, 'global');
    if (data.height) {
      const nkey = `norm:${pattern}:${this.surfaceSize}`;
      const ntex = this.canvasTexture(nkey, heightToNormalCanvas(data.height, data.size, pattern === 'plates' || pattern === 'panel' ? 3 : 2));
      ntex.anisotropicFilteringLevel = tex.anisotropicFilteringLevel;
      this.putTexture(nkey, ntex, 'global');
    }
    return tex;
  }

  /** Normal map for a pattern, or null if the pattern is flat. */
  normalTexture(pattern: SurfacePattern): BaseTexture | null {
    this.surfaceTexture(pattern);
    return this.textures.get(`norm:${pattern}:${this.surfaceSize}`)?.value ?? null;
  }

  /** Camo texture (cached by camo id + colours). */
  camoTexture(camo: CamoDef): BaseTexture | null {
    if (camo.kind === 'solid' || camo.kind === 'metal') return null;
    const kind = camo.pattern && camo.pattern !== 'none' ? camo.pattern : camo.kind === 'animated' ? 'splinter' : 'none';
    const key = `camo:${camo.id}:${kind}:${camo.colors.join(',')}`;
    const hit = this.textures.get(key);
    if (hit) return hit.value;
    const size = this.gfx.preset === 'verylow' ? 128 : 256;
    const tex = this.canvasTexture(key, generateCamo(kind, camo.colors, size, hashString(camo.id)));
    return this.putTexture(key, tex, 'global');
  }

  /** Effect / decal / reticle sprite (cached). */
  sprite(kind: SpriteKind, size = 128): BaseTexture {
    const key = `sprite:${kind}:${size}`;
    const hit = this.textures.get(key);
    if (hit) return hit.value;
    const tex = this.canvasTexture(key, generateSprite(kind, size), true, Texture.TRILINEAR_SAMPLINGMODE);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return this.putTexture(key, tex, 'global');
  }

  /** Registers an externally created texture so it is disposed with its scope. */
  adoptTexture(key: string, tex: BaseTexture, scope = 'global'): BaseTexture {
    const old = this.textures.get(key);
    if (old && old.value !== tex) old.value.dispose();
    return this.putTexture(key, tex, scope);
  }

  getTexture(key: string): BaseTexture | null {
    return this.textures.get(key)?.value ?? null;
  }

  // ------------------------------------------------------------------ materials

  /** UV scale (1 / metres per repeat) to bake into geometry using material `key`. Default 1. */
  uvScaleOf(key: string): number {
    return this.uvScales.get(key) ?? 1;
  }

  hasMaterial(key: string): boolean {
    return this.materials.has(key);
  }

  getMaterial(key: string): Material | null {
    return this.materials.get(key)?.value ?? null;
  }

  /** Registers an externally created material (disposed with its scope). */
  adoptMaterial(key: string, mat: Material, scope = 'global', uvScale = 1): Material {
    this.materials.set(key, { value: mat, scope });
    this.uvScales.set(key, uvScale);
    return mat;
  }

  /** Gets or creates a material. Same key → same Material instance (params of later calls ignored). */
  material(key: string, p: MatParams, scope = 'global'): Material {
    const hit = this.materials.get(key);
    if (hit) return hit.value;
    const tile = p.tile ?? (p.pattern ? DEFAULT_TILE_METERS[p.pattern] : 1);
    this.uvScales.set(key, 1 / Math.max(0.01, tile));
    const mat = useCheapMaterials(this.gfx) && !p.forcePbr ? this.buildStandard(key, p) : this.buildPbr(key, p);
    this.materials.set(key, { value: mat, scope });
    return mat;
  }

  /** Material for a map MaterialDef (scoped, e.g. 'map:foundry'). */
  mapMaterial(key: string, def: MaterialDef, scope: string): Material {
    const pattern: SurfacePattern | null = def.pattern === 'plain' ? 'plain' : def.pattern;
    const alpha = def.alpha ?? 1;
    return this.material(
      key,
      {
        color: def.albedo,
        roughness: def.roughness,
        metallic: def.metallic,
        pattern,
        tile: def.tile ?? DEFAULT_TILE_METERS[def.pattern],
        emissive: def.emissive,
        emissiveIntensity: def.emissiveIntensity,
        alpha,
        alphaTest: def.pattern === 'grate',
        backFaceCulling: def.pattern !== 'grate' && alpha >= 1,
      },
      scope,
    );
  }

  private buildPbr(key: string, p: MatParams): PBRMaterial {
    const m = new PBRMaterial(key, this.scene);
    const col = typeof p.color === 'string' ? hexColor(p.color) : p.color;
    m.albedoColor = col;
    m.metallic = p.metallic ?? 0;
    m.roughness = p.roughness ?? 0.7;
    m.maxSimultaneousLights = 6;
    m.environmentIntensity = p.envIntensity ?? 1;
    m.useHorizonOcclusion = false;
    m.enableSpecularAntiAliasing = true;
    let tex: BaseTexture | null = p.texture ?? null;
    if (!tex && p.camo && (p.camo.kind === 'pattern' || p.camo.kind === 'animated')) {
      tex = this.camoTexture(p.camo);
      if (tex) m.albedoColor = Color3.White();
    }
    if (!tex && p.pattern) tex = this.surfaceTexture(p.pattern);
    if (tex) m.albedoTexture = tex;
    if (p.pattern && (p.normalStrength ?? 1) > 0 && this.gfx.preset !== 'verylow') {
      const n = this.normalTexture(p.pattern);
      if (n) {
        m.bumpTexture = n;
        n.level = p.normalStrength ?? 1;
      }
    }
    if (p.emissive) {
      const e = typeof p.emissive === 'string' ? hexColor(p.emissive) : p.emissive.clone();
      m.emissiveColor = e.scale(p.emissiveIntensity ?? 1);
    }
    if (p.alphaTest) {
      m.useAlphaFromAlbedoTexture = true;
      m.transparencyMode = Material.MATERIAL_ALPHATEST;
      m.alphaCutOff = 0.5;
    }
    if ((p.alpha ?? 1) < 1) {
      m.alpha = p.alpha ?? 1;
      m.transparencyMode = Material.MATERIAL_ALPHABLEND;
    }
    if (p.backFaceCulling === false) m.backFaceCulling = false;
    if (p.unlit) m.unlit = true;
    if (p.fog === false) m.fogEnabled = false;
    if (p.vertexColors) {
      // PBR multiplies albedo by vertex colour when the mesh has a color buffer.
    }
    if (p.noDepthWrite) m.disableDepthWrite = true;
    if (p.additive) {
      m.alphaMode = 1; // ALPHA_ADD
      m.transparencyMode = Material.MATERIAL_ALPHABLEND;
    }
    return m;
  }

  private buildStandard(key: string, p: MatParams): StandardMaterial {
    const m = new StandardMaterial(key, this.scene);
    const col = typeof p.color === 'string' ? hexColor(p.color) : p.color;
    m.diffuseColor = col;
    const rough = p.roughness ?? 0.7;
    const metal = p.metallic ?? 0;
    m.specularColor = new Color3(1, 1, 1).scale((1 - rough) * 0.35 + metal * 0.15);
    m.specularPower = 8 + (1 - rough) * 64;
    m.maxSimultaneousLights = 4;
    let tex: BaseTexture | null = p.texture ?? null;
    if (!tex && p.camo && (p.camo.kind === 'pattern' || p.camo.kind === 'animated')) {
      tex = this.camoTexture(p.camo);
      if (tex) m.diffuseColor = Color3.White();
    }
    if (!tex && p.pattern) tex = this.surfaceTexture(p.pattern);
    if (tex) m.diffuseTexture = tex;
    if (p.emissive) {
      const e = typeof p.emissive === 'string' ? hexColor(p.emissive) : p.emissive.clone();
      m.emissiveColor = e.scale(p.emissiveIntensity ?? 1);
    }
    if (p.alphaTest && tex) {
      tex.hasAlpha = true;
      m.useAlphaFromDiffuseTexture = false;
      m.transparencyMode = Material.MATERIAL_ALPHATEST;
    }
    if ((p.alpha ?? 1) < 1) m.alpha = p.alpha ?? 1;
    if (p.backFaceCulling === false) m.backFaceCulling = false;
    if (p.unlit) m.disableLighting = true;
    if (p.fog === false) m.fogEnabled = false;
    if (p.noDepthWrite) m.disableDepthWrite = true;
    if (p.additive) m.alphaMode = 1;
    return m;
  }

  /** Unlit additive/alpha material for effects (always StandardMaterial, cheap). */
  effectMaterial(key: string, tex: BaseTexture | null, color: Color3, opts: { additive?: boolean; alpha?: number; depthWrite?: boolean } = {}): StandardMaterial {
    const hit = this.materials.get(key);
    if (hit) return hit.value as StandardMaterial;
    const m = new StandardMaterial(key, this.scene);
    m.disableLighting = true;
    m.emissiveColor = color;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    if (tex) {
      m.emissiveTexture = tex;
      m.opacityTexture = tex;
    }
    m.alpha = opts.alpha ?? 1;
    m.backFaceCulling = false;
    m.disableDepthWrite = opts.depthWrite !== true;
    m.alphaMode = opts.additive === false ? 2 /* ALPHA_COMBINE */ : 1 /* ALPHA_ADD */;
    m.fogEnabled = false;
    this.materials.set(key, { value: m, scope: 'global' });
    return m;
  }

  // ------------------------------------------------------------------ lifetime

  /** Disposes every texture and material registered under `scope`. */
  disposeScope(scope: string): void {
    for (const [k, e] of this.materials) {
      if (e.scope === scope) {
        e.value.dispose(false, false);
        this.materials.delete(k);
        this.uvScales.delete(k);
      }
    }
    for (const [k, e] of this.textures) {
      if (e.scope === scope) {
        e.value.dispose();
        this.textures.delete(k);
      }
    }
  }

  /** Disposes everything (call when the scene is disposed). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const e of this.materials.values()) e.value.dispose(false, false);
    for (const e of this.textures.values()) e.value.dispose();
    this.materials.clear();
    this.textures.clear();
    this.uvScales.clear();
  }

  /** Rough GPU memory used by cached textures, in MB. */
  textureMemoryMB(): number {
    let bytes = 0;
    for (const e of this.textures.values()) {
      const s = e.value.getSize();
      bytes += s.width * s.height * 4 * 1.33;
    }
    return bytes / (1024 * 1024);
  }
}
