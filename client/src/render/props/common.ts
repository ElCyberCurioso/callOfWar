/**
 * Shared infrastructure for procedural map props (and reused by the map renderer for boxes).
 *
 * Every prop is accumulated into a handful of map-wide batches, one per *shared material*
 * (painted metal, bare metal, rubber, wood...). Colour variation is carried by VERTEX COLOURS, so
 * e.g. all painted props of a map (barrels, forklifts, cranes, vehicles...) are a single draw call.
 *
 * Colour space: PBR materials expect linear albedo, StandardMaterial (verylow preset) gamma. Use
 * {@link PropCtx.c} (or {@link vertexColor}) to get a vertex colour in the right space.
 */
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import type { MapProp } from '@zf/shared/types/map';
import type { AssetManager, MatParams, ScanId } from '../../engine/assets';
import { hexColor } from '../../engine/assets';
import { useCheapMaterials, type GraphicsSettings } from '../../engine/graphicsSettings';
import { mulberry32, type Rng, type SurfacePattern } from '../../engine/proceduralTextures';
import { GeoBatch } from '../geo';

/** Shared vertex-coloured prop materials. */
export type PropMat =
  | 'paint' // painted steel (grunge detail)
  | 'metal' // bare brushed metal
  | 'dark' // dark machinery / plastics
  | 'rubber'
  | 'wood'
  | 'concrete'
  | 'grate' // alpha-tested grating
  | 'glass' // translucent
  | 'fabric'
  | 'rust'
  | 'plastic'
  | 'chrome';

interface PropMatSpec {
  pattern: SurfacePattern | null;
  roughness: number;
  metallic: number;
  tile: number;
  alpha?: number;
  alphaTest?: boolean;
  normalStrength?: number;
  backFaceCulling?: boolean;
  /** Scanned texture used on map props (entities keep the light procedural pattern). */
  scan?: ScanId;
}

/** Adds the position-dependent surface treatment of the map (light volume, dirt, weather) to a material. */
export type SurfaceAttach = (mat: Material, scan: ScanId | null, wear: 'none' | 'metal' | 'stone', dirt?: number) => void;

export const PROP_MATERIALS: Record<PropMat, PropMatSpec> = {
  paint: { pattern: 'grunge', roughness: 0.55, metallic: 0.3, tile: 1.6, normalStrength: 0.6, scan: 'metal' },
  metal: { pattern: 'metal', roughness: 0.38, metallic: 0.6, tile: 1.5, scan: 'metal' },
  dark: { pattern: 'noise', roughness: 0.7, metallic: 0.25, tile: 1.2, normalStrength: 0.4, scan: 'metal' },
  rubber: { pattern: 'rubber', roughness: 0.92, metallic: 0, tile: 0.5, normalStrength: 0.5 },
  wood: { pattern: 'wood', roughness: 0.8, metallic: 0, tile: 1.2, scan: 'wood' },
  concrete: { pattern: 'concrete', roughness: 0.9, metallic: 0, tile: 2.5, scan: 'concreteFloor' },
  grate: { pattern: 'grate', roughness: 0.5, metallic: 0.5, tile: 0.8, alphaTest: true, backFaceCulling: false },
  glass: { pattern: null, roughness: 0.06, metallic: 0.2, tile: 1, alpha: 0.38 },
  fabric: { pattern: 'fabric', roughness: 0.95, metallic: 0, tile: 0.4, backFaceCulling: false, scan: 'linen' },
  rust: { pattern: 'rust', roughness: 0.85, metallic: 0.35, tile: 2, scan: 'rust' },
  plastic: { pattern: 'noise', roughness: 0.5, metallic: 0, tile: 1, normalStrength: 0.2 },
  chrome: { pattern: null, roughness: 0.15, metallic: 1, tile: 1 },
};

/** Gamma hex → Color3 in the colour space the current material class expects. */
export function vertexColor(hex: string, cheap: boolean, mul = 1): Color4 {
  const lin = liftAlbedo(Color3.FromHexString(normHex(hex)).toLinearSpace());
  const out = cheap ? lin.toGammaSpace() : lin;
  return new Color4(Math.min(1, out.r * mul), Math.min(1, out.g * mul), Math.min(1, out.b * mul), 1);
}

/**
 * Albedo floor (linear): near-black paints (luma < ~0.035) read as holes once in shadow. Real
 * materials rarely go below 3-4 %; very dark colours are lifted towards that, hue kept.
 */
export function liftAlbedo(c: Color3): Color3 {
  const y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const t = Math.max(y, 0.026 + 0.5 * y);
  if (t <= y) return c;
  if (y < 1e-4) return new Color3(t, t, t);
  const k = t / y;
  return new Color3(c.r * k, c.g * k, c.b * k);
}

export function normHex(hex: string): string {
  let h = hex.trim();
  if (!h.startsWith('#')) h = '#' + h;
  if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  return /^#[0-9a-fA-F]{6}$/.test(h.slice(0, 7)) ? h.slice(0, 7) : '#808080';
}

/** Mixes two hex colours (t=0 → a). */
export function mixHex(a: string, b: string, t: number): string {
  const ca = Color3.FromHexString(normHex(a));
  const cb = Color3.FromHexString(normHex(b));
  return Color3.Lerp(ca, cb, t).toHexString();
}

/** Material key of a vertex-coloured shared material. */
export function propMatKey(scope: string, m: PropMat, cheap: boolean): string {
  return `${scope}:pm:${m}:${cheap ? 'c' : 'p'}`;
}

/** Gets/creates a shared vertex-coloured material (white albedo × vertex colour). */
export function getPropMaterial(assets: AssetManager, scope: string, m: PropMat, gfx: GraphicsSettings, attach?: SurfaceAttach): Material {
  const cheap = useCheapMaterials(gfx);
  const spec = PROP_MATERIALS[m];
  const p: MatParams = {
    color: '#ffffff',
    roughness: spec.roughness,
    metallic: spec.metallic,
    pattern: spec.pattern,
    tile: spec.tile,
    vertexColors: true,
    normalStrength: spec.normalStrength ?? 1,
  };
  if (spec.alpha !== undefined) p.alpha = spec.alpha;
  if (spec.alphaTest) p.alphaTest = true;
  if (spec.backFaceCulling === false || (spec.alpha ?? 1) < 1) p.backFaceCulling = false;
  const key = propMatKey(scope, m, cheap);
  if (!attach || cheap) return assets.material(key, p, scope);
  if (assets.hasMaterial(key)) return assets.getMaterial(key) as Material;
  p.scan = spec.scan ?? null;
  const mat = assets.material(key, p, scope);
  attach(mat, spec.scan ?? null, m === 'paint' || m === 'metal' || m === 'dark' ? 'metal' : m === 'concrete' ? 'stone' : 'none', m === 'glass' ? 0.3 : m === 'chrome' ? 0.5 : 1);
  return mat;
}

/** Gets/creates an emissive material for lamp lenses, screens, strips (keyed by colour). */
export function getEmissiveMaterial(assets: AssetManager, scope: string, color: string, intensity: number, gfx: GraphicsSettings): Material {
  const cheap = useCheapMaterials(gfx);
  const hex = normHex(color);
  const key = `${scope}:em:${hex}:${intensity.toFixed(2)}:${cheap ? 'c' : 'p'}`;
  return assets.material(key, { color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.4, metallic: 0, pattern: null }, scope);
}

/** Opaque batch kinds that cast shadows through the proxy. */
export const SHADOW_CASTING_MATS: ReadonlySet<PropMat> = new Set<PropMat>(['paint', 'metal', 'dark', 'rubber', 'wood', 'concrete', 'rust', 'plastic', 'chrome', 'fabric']);

export interface SignRequest {
  text: string;
  color: string;
  /** World transform of the sign face centre (front faces local +Z). */
  m: Matrix;
  w: number;
  h: number;
}

export interface WaterRequest {
  x: number;
  y: number;
  z: number;
  sx: number;
  sz: number;
  rotY: number;
  color: string;
}

/** Accumulation context passed to every prop generator. */
export class PropCtx {
  readonly cheap: boolean;
  readonly rng: Rng;
  readonly batches = new Map<PropMat, GeoBatch>();
  /** Emissive batches keyed by `${hex}|${intensity}`. */
  readonly emissive = new Map<string, GeoBatch>();
  readonly signs: SignRequest[] = [];
  readonly water: WaterRequest[] = [];
  private readonly colorCache = new Map<string, Color4>();

  constructor(
    readonly scene: Scene,
    readonly assets: AssetManager,
    readonly gfx: GraphicsSettings,
    readonly scope: string,
    seed = 1,
  ) {
    this.cheap = useCheapMaterials(gfx);
    this.rng = mulberry32(seed);
  }

  /** Batch of a shared vertex-coloured material. */
  b(m: PropMat): GeoBatch {
    let g = this.batches.get(m);
    if (!g) {
      g = new GeoBatch(1 / PROP_MATERIALS[m].tile);
      this.batches.set(m, g);
    }
    return g;
  }

  /** Batch of an emissive material (lamp lenses, LEDs, screens). */
  glow(color: string, intensity = 2): GeoBatch {
    const key = `${normHex(color)}|${intensity.toFixed(2)}`;
    let g = this.emissive.get(key);
    if (!g) {
      g = new GeoBatch(1);
      this.emissive.set(key, g);
    }
    return g;
  }

  /** Vertex colour for a gamma hex colour (cached). */
  c(hex: string, mul = 1): { color: Color4 } {
    const key = `${hex}|${mul}`;
    let col = this.colorCache.get(key);
    if (!col) {
      col = vertexColor(hex, this.cheap, mul);
      this.colorCache.set(key, col);
    }
    return { color: col };
  }

  /** Deterministic pseudo-random in [a, b). */
  r(a = 0, b = 1): number {
    return a + (b - a) * this.rng();
  }
}

/** Signature of a generator: adds the prop's geometry under world transform `m`. */
export type PropGenerator = (ctx: PropCtx, p: MapProp, m: Matrix, s: { x: number; y: number; z: number }) => void;

/** Default prop paint colours when MapProp.color is absent (industrial palette). */
export const PROP_COLORS = {
  steel: '#6c7379',
  steelDark: '#3a3f44',
  graphite: '#2b2e32',
  charcoal: '#1f2124',
  offWhite: '#d9d5cb',
  amber: '#d99a1c',
  hazard: '#d8b31c',
  rust: '#7a4a2c',
  olive: '#4f5a3a',
  rubber: '#1b1c1e',
  wood: '#8a6a43',
  concrete: '#8d8a84',
  glass: '#9fc4d8',
  copper: '#a8683a',
  brass: '#b08d3a',
} as const;

export { hexColor };
