/**
 * Graphics settings for ZERO FRONT.
 *
 * Pure data + helpers (no Babylon imports) so UI/settings code can use it freely.
 * Every render module receives a resolved {@link GraphicsSettings} and must adapt to it
 * (via its own `setGraphics(gfx)` method where that makes sense).
 */

export type GraphicsPreset = 'verylow' | 'low' | 'medium' | 'high' | 'ultra' | 'custom';
export type NamedGraphicsPreset = Exclude<GraphicsPreset, 'custom'>;
export type ShadowQuality = 'off' | 'low' | 'high';
export type ParticleQuality = 'low' | 'medium' | 'high';
export type FpsLimit = 0 | 30 | 60 | 90 | 120 | 144 | 165;

/** Height of the 3D image in pixels; 0 = follow the display (native). */
export type ResolutionHeight = 0 | 540 | 720 | 900 | 1080 | 1440 | 2160;
export const RESOLUTIONS: readonly ResolutionHeight[] = [0, 540, 720, 900, 1080, 1440, 2160];

export interface GraphicsSettings {
  preset: GraphicsPreset;
  /** Resolution of the 3D image before `renderScale` (user preference, not part of the presets). */
  resolution: ResolutionHeight;
  /** Internal resolution multiplier (0.5–1.5). 1 = native CSS-pixel resolution (×DPR, capped at 1.5). */
  renderScale: number;
  shadows: ShadowQuality;
  particles: ParticleQuality;
  /** FXAA post-process. */
  antialias: boolean;
  /** Screen-space ambient occlusion (expensive; high/ultra only by default). */
  ssao: boolean;
  /** Glow on emissive surfaces (GlowLayer). */
  bloom: boolean;
  /** Combat-camera look: colour grading, vignette, fine grain and slightly soft edges while aiming. */
  cinematic: boolean;
  /** 0 = unlimited (vsync). */
  fpsLimit: FpsLimit;
  /** Automatically lowers the internal resolution to hold the target frame rate. */
  dynamicResolution: boolean;
  /** Weather particles (snow, rain, dust, embers). */
  weather: boolean;
  /** World field of view in degrees, horizontal at a 16:9 reference aspect (60–110). */
  fov: number;
  /** First-person weapon/arms FOV, same convention as `fov` (50–90). */
  viewmodelFov: number;
  /** Photosensitivity: dims flashes, muzzle lights and explosion flashes. */
  reduceFlashes: boolean;
  /** Motion sickness: no head bob, no sprint FOV kick, softer shakes and sway. */
  reduceMotion: boolean;
  /** Bullet-hole decals. */
  decals: boolean;
  /** Camera far plane / fog end in metres (80–600). */
  drawDistance: number;
}

type QualityKey =
  | 'renderScale'
  | 'shadows'
  | 'particles'
  | 'antialias'
  | 'ssao'
  | 'bloom'
  | 'cinematic'
  | 'dynamicResolution'
  | 'weather'
  | 'decals'
  | 'drawDistance';

/** Keys that define a preset. Changing any of them turns the preset into 'custom'. */
export const QUALITY_KEYS: readonly QualityKey[] = [
  'renderScale',
  'shadows',
  'particles',
  'antialias',
  'ssao',
  'bloom',
  'cinematic',
  'dynamicResolution',
  'weather',
  'decals',
  'drawDistance',
];

const USER_DEFAULTS = {
  resolution: 0 as ResolutionHeight,
  fpsLimit: 0 as FpsLimit,
  fov: 90,
  viewmodelFov: 68,
  reduceFlashes: false,
  reduceMotion: false,
};

export const GRAPHICS_PRESETS: Readonly<Record<NamedGraphicsPreset, Readonly<GraphicsSettings>>> = {
  verylow: {
    preset: 'verylow',
    renderScale: 0.6,
    shadows: 'off',
    particles: 'low',
    antialias: false,
    ssao: false,
    bloom: false,
    cinematic: false,
    dynamicResolution: true,
    weather: false,
    decals: false,
    drawDistance: 120,
    ...USER_DEFAULTS,
  },
  low: {
    preset: 'low',
    renderScale: 0.8,
    shadows: 'off',
    particles: 'low',
    antialias: true,
    ssao: false,
    bloom: false,
    cinematic: false,
    dynamicResolution: true,
    weather: true,
    decals: true,
    drawDistance: 180,
    ...USER_DEFAULTS,
  },
  medium: {
    preset: 'medium',
    renderScale: 1,
    shadows: 'low',
    particles: 'medium',
    antialias: true,
    ssao: false,
    bloom: true,
    cinematic: true,
    dynamicResolution: true,
    weather: true,
    decals: true,
    drawDistance: 250,
    ...USER_DEFAULTS,
  },
  high: {
    preset: 'high',
    renderScale: 1,
    shadows: 'high',
    particles: 'high',
    antialias: true,
    ssao: false,
    bloom: true,
    cinematic: true,
    dynamicResolution: false,
    weather: true,
    decals: true,
    drawDistance: 350,
    ...USER_DEFAULTS,
  },
  ultra: {
    preset: 'ultra',
    renderScale: 1.25,
    shadows: 'high',
    particles: 'high',
    antialias: true,
    ssao: true,
    bloom: true,
    cinematic: true,
    dynamicResolution: false,
    weather: true,
    decals: true,
    drawDistance: 500,
    ...USER_DEFAULTS,
  },
};

export const DEFAULT_GRAPHICS: Readonly<GraphicsSettings> = GRAPHICS_PRESETS.medium;

const FPS_LIMITS: readonly FpsLimit[] = [0, 30, 60, 90, 120, 144, 165];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}
function oneOf<T extends string | number>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

/**
 * Builds a complete, validated settings object from a partial one (e.g. loaded from storage).
 *
 * - `preset` (if a named preset) provides the base values; otherwise 'medium' is the base.
 * - Explicit quality keys override the base. If they differ from the named preset, the result's
 *   preset becomes 'custom'. User preferences (fov, fpsLimit, accessibility) never affect the preset.
 * - All numbers are clamped to their valid ranges; unknown enum values fall back to the base.
 */
export function resolveGraphics(partial?: Partial<GraphicsSettings> | null): GraphicsSettings {
  const p = partial ?? {};
  const named: NamedGraphicsPreset =
    p.preset && p.preset !== 'custom' && p.preset in GRAPHICS_PRESETS ? (p.preset as NamedGraphicsPreset) : 'medium';
  const base = GRAPHICS_PRESETS[named];
  const out: GraphicsSettings = {
    preset: named,
    resolution: oneOf(p.resolution, RESOLUTIONS, base.resolution),
    renderScale: clamp(num(p.renderScale, base.renderScale), 0.5, 1.5),
    shadows: oneOf(p.shadows, ['off', 'low', 'high'] as const, base.shadows),
    particles: oneOf(p.particles, ['low', 'medium', 'high'] as const, base.particles),
    antialias: bool(p.antialias, base.antialias),
    ssao: bool(p.ssao, base.ssao),
    bloom: bool(p.bloom, base.bloom),
    cinematic: bool(p.cinematic, base.cinematic),
    fpsLimit: oneOf(p.fpsLimit, FPS_LIMITS, base.fpsLimit),
    dynamicResolution: bool(p.dynamicResolution, base.dynamicResolution),
    weather: bool(p.weather, base.weather),
    fov: clamp(num(p.fov, base.fov), 60, 110),
    viewmodelFov: clamp(num(p.viewmodelFov, base.viewmodelFov), 50, 90),
    reduceFlashes: bool(p.reduceFlashes, base.reduceFlashes),
    reduceMotion: bool(p.reduceMotion, base.reduceMotion),
    decals: bool(p.decals, base.decals),
    drawDistance: clamp(num(p.drawDistance, base.drawDistance), 80, 600),
  };
  const differs = QUALITY_KEYS.some((k) => out[k] !== base[k]);
  if (differs || p.preset === 'custom') out.preset = 'custom';
  return out;
}

/** Applies a named preset while keeping the user's preferences (fov, fps cap, accessibility). */
export function applyPreset(current: GraphicsSettings, preset: NamedGraphicsPreset): GraphicsSettings {
  const base = GRAPHICS_PRESETS[preset];
  return {
    ...base,
    resolution: current.resolution,
    fpsLimit: current.fpsLimit,
    fov: current.fov,
    viewmodelFov: current.viewmodelFov,
    reduceFlashes: current.reduceFlashes,
    reduceMotion: current.reduceMotion,
  };
}

/**
 * Render pixels per CSS pixel. With a fixed `resolution` the image has that many lines whatever the window
 * size or the display's DPR; otherwise it follows the DPR (capped). `renderScale` and the dynamic factor apply on top.
 */
export function pixelRatioFor(gfx: GraphicsSettings, cssHeight: number, dpr: number, dynScale = 1): number {
  const base = gfx.resolution > 0 && cssHeight > 0 ? gfx.resolution / cssHeight : Math.min(dpr || 1, gfx.preset === 'ultra' ? 2 : 1.5);
  return Math.max(0.2, gfx.renderScale * dynScale * base);
}

/** Multiplier for particle counts/emission rates. */
export function particleScale(gfx: GraphicsSettings): number {
  return gfx.particles === 'high' ? 1 : gfx.particles === 'medium' ? 0.6 : 0.3;
}

/** Max simultaneous dynamic point lights from the map (clustered lighting). */
export function maxMapLights(gfx: GraphicsSettings): number {
  switch (gfx.preset) {
    case 'verylow':
      return 0;
    case 'low':
      return 6;
    case 'medium':
      return 16;
    case 'high':
      return 32;
    case 'ultra':
      return 64;
    default:
      return gfx.shadows === 'off' ? 8 : gfx.shadows === 'low' ? 16 : 32;
  }
}

/** True when cheap StandardMaterial shading should be used instead of PBR. */
export function useCheapMaterials(gfx: GraphicsSettings): boolean {
  return gfx.preset === 'verylow';
}

/** Whether transient effect lights (muzzle flashes, explosions) are allowed. */
export function allowEffectLights(gfx: GraphicsSettings): boolean {
  return gfx.preset !== 'verylow' && gfx.preset !== 'low' && !gfx.reduceFlashes;
}

/**
 * Converts a horizontal FOV (degrees, defined at a 16:9 reference aspect) to the vertical FOV in
 * radians that Babylon cameras use. Keeps vertical FOV constant across aspect ratios (Hor+).
 */
export function horizontalFovToVerticalRad(hfovDeg: number, referenceAspect = 16 / 9): number {
  const h = (hfovDeg * Math.PI) / 180;
  return 2 * Math.atan(Math.tan(h / 2) / referenceAspect);
}

/** Very rough capability heuristic for a first-launch default. */
export function detectRecommendedPreset(gl: { software: boolean } = { software: false }): NamedGraphicsPreset {
  if (gl.software) return 'verylow'; // the CPU draws every pixel: medium runs at 2-3 fps
  if (typeof navigator === 'undefined') return 'medium';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency || 4;
  const mem = nav.deviceMemory ?? 8;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(nav.userAgent);
  if (mobile) return mem >= 6 ? 'low' : 'verylow';
  if (cores <= 2 || mem <= 2) return 'verylow';
  if (cores <= 4 || mem <= 4) return 'low';
  if (cores >= 12 && mem >= 16) return 'high';
  return 'medium';
}
