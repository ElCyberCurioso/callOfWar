/**
 * Map renderer: turns a declarative MapDef into an optimised Babylon scene.
 *
 *  - Visible boxes are merged into ONE mesh per material *signature* (pattern + roughness +
 *    metallic); the per-material albedo travels as a vertex colour, so e.g. all container colours
 *    share one draw call. UVs are world-space (triplanar-style per face) in metres / material.tile,
 *    so textures tile consistently across merged boxes. Emissive and translucent materials keep
 *    their own meshes (glow layer / alpha sorting).
 *  - Shadows: one ShadowGenerator on the sun (gfx.shadows) whose static caster is a single merged
 *    position-only PROXY mesh (no-op draw for the main camera, see SHADOW_PROXY_NAME): the whole
 *    map costs 1 draw call in the shadow pass. Dynamic casters register via sceneRegistry.
 *  - Lights: hemispheric ambient + directional sun (theme), up to maxMapLights(gfx) point lights in
 *    the clustered light container (or 3 regular lights as fallback), with optional flicker.
 *  - Sky dome + IBL environment (sky.ts), exp2 fog (theme, at least dense enough to hide the far
 *    plane at gfx.drawDistance), glow layer when gfx.bloom, weather (weather.ts), water surfaces.
 *  - Everything belongs to AssetManager scope `map:<id>` and is freed by dispose().
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import '@babylonjs/core/Layers/effectLayerSceneComponent';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Material } from '@babylonjs/core/Materials/material';
import { Scene } from '@babylonjs/core/scene';
import type { MapBox, MapDef, MapTheme, MaterialDef } from '@zf/shared/types/map';
import type { Vec3 } from '@zf/shared/types/math';
import { PATTERN_SCAN, SCANS, hexColor, type AssetManager, type ScanId } from '../engine/assets';
import { maxMapLights, useCheapMaterials, type GraphicsSettings } from '../engine/graphicsSettings';
import { sceneLook } from '../engine/sceneLook';
import { DEFAULT_TILE_METERS, WINDOWS_LIT, generateSurface, heightToNormalCanvas, type SurfacePattern } from '../engine/proceduralTextures';
import { GeoBatch } from './geo';
import { SkyGradient, createSky, resolveSunDirection, type SkyHandle } from './sky';
import { addClusteredLight, addGlowMesh, getLightCluster, getSceneGlowLayer, setGroundSampler, setSceneGlowLayer, setSceneShadowGenerator } from './sceneRegistry';
import { runAll, type Steps } from '../core/slices';
import { propsSteps, type BuiltProps, type WaterRequest } from './props/index';
import { mapModules, propsMaterial, propsModel } from './props/modules';
import { PROP_MATERIALS, liftAlbedo, vertexColor, type SurfaceAttach } from './props/common';
import { lightVolumeSteps, sampleVolume, type LightVolume, type ProbeSample, type VolumeBox } from './surface/lightVolume';
import { SurfacePlugin, SurfaceShared, type Cover } from './surface/surfacePlugin';
import { mapDetailsSteps, type MapDetails } from './details/index';
import { adapt, targetExposure } from './exposure';
import { buildMinimap, type MinimapData } from './minimap';
import { WeatherSystem } from './weather';

export type { MinimapData } from './minimap';

/**
 * The merged static-geometry proxy is drawn by the main camera with colour AND depth writes
 * disabled (a no-op draw), is the only static shadow caster, and is temporarily switched to a
 * black depth-writing occluder inside the glow layer pass so emissive lamps don't glow through walls.
 */
export const SHADOW_PROXY_NAME = 'map:shadowProxy';

export interface MapVisualStats {
  staticMeshes: number;
  materials: number;
  boxes: number;
  props: number;
  mapLights: number;
  clustered: boolean;
  unknownPropKinds: string[];
}

export interface MapVisual {
  readonly root: TransformNode;
  readonly map: MapDef;
  readonly minimap: MinimapData;
  readonly stats: MapVisualStats;
  setGraphics(gfx: GraphicsSettings): void;
  setWeatherEnabled(b: boolean): void;
  /** Indirect light and sky visibility at a point (null without a light volume): drives the camera exposure. */
  probe(x: number, y: number, z: number, out: ProbeSample): ProbeSample | null;
  /** Per frame: weather follows the camera, light flicker, water animation, deferred freezing. */
  update(dtMs: number, cameraPos: Vec3 | Vector3): void;
  /** Height of the highest collidable surface at (x, z) at or below fromY (−Infinity if none). */
  groundHeightAt(x: number, z: number, fromY: number): number;
  /** Highest visible geometry above (x, z) (roof test; −Infinity if open sky). */
  coverHeightAt(x: number, z: number): number;
  dispose(): void;
}

const SUN_DISTANCE = 150;

/**
 * Layer bit that static map geometry does NOT carry. Lights restricted to it (`map-actors`) light
 * avatars, entities and effects only, so enemies separate from the walls behind them.
 */
export const ACTOR_LAYER = 0x08000000;
/** Layer mask of static map meshes (world camera mask 0x0fffffff without ACTOR_LAYER). */
export const STATIC_LAYER = 0x0fffffff & ~ACTOR_LAYER;

/** Map lighting derived from the theme: the theme's mood with a legibility floor in shadow. */
export interface MapMood {
  hemiSky: Color3;
  hemiGround: Color3;
  hemiIntensity: number;
  /** Sky direction of the hemispheric light (tilted towards the sun: walls get different shades). */
  hemiDir: Vector3;
  actorSky: Color3;
  actorGround: Color3;
  actorIntensity: number;
  envIntensity: number;
  contrast: number;
}

const luma = (c: Color3): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/**
 * Shadowed surfaces at player height are lit by the hemispheric light (+ environment) only. Its
 * irradiance gets a floor (luma 0.7 of the theme's hue) so containers in shade keep their shape;
 * colour stays the theme's, slightly desaturated as it is lifted. `lightDir` = sun light direction.
 */
export function mapMood(theme: MapTheme, lightDir: Vector3): MapMood {
  const sky = hexColor(theme.ambientColor);
  const y = luma(sky) * theme.ambientIntensity;
  const k = Math.max(1, 0.7 / Math.max(0.02, y));
  const g = luma(sky);
  const mix = 0.3 * (1 - 1 / k);
  const hemiSky = new Color3(sky.r * (1 - mix) + g * mix, sky.g * (1 - mix) + g * mix, sky.b * (1 - mix) + g * mix);
  const hemiDir = new Vector3(-lightDir.x * 0.35, 1, -lightDir.z * 0.35).normalize();
  // actor fill: neutral-ish version of the ambient hue, stronger at night
  const n = Math.max(1e-3, luma(hemiSky));
  const actorSky = new Color3(0.5 + (0.5 * hemiSky.r) / n, 0.5 + (0.5 * hemiSky.g) / n, 0.5 + (0.5 * hemiSky.b) / n).scale(0.5);
  return {
    hemiSky,
    hemiGround: hemiSky.scale(0.6),
    hemiIntensity: theme.ambientIntensity * k,
    hemiDir,
    actorSky,
    actorGround: actorSky.scale(0.55),
    actorIntensity: theme.night ? 0.75 : 0.4,
    envIntensity: theme.night ? 0.7 : 0.85,
    contrast: 1.0,
  };
}

/** The sun was as strong as the flat ambient light, which hid every shape: physical surfaces get a stronger one. */
const SUN_BOOST = 1.7;
/** Babylon divides sun and lamp light by π for PBR surfaces, but not the ambient light. */
const DIRECT = 1 / Math.PI;

const COVER_OF: Record<MapTheme['weather'], Cover> = { none: 'none', snow: 'snow', dust: 'sand', embers: 'soot', rain: 'wet' };
/** Scans without a regular structure: a second offset sample hides the repeats. */
const UNTILE: ReadonlySet<ScanId> = new Set<ScanId>(['concreteFloor', 'asphalt', 'metal', 'rust', 'snow', 'sand', 'dirt']);
const LOOSE: ReadonlySet<string> = new Set(['snow', 'sand', 'dirt', 'asphalt', 'wood']);

const volumes = new Map<string, LightVolume>();

/** Light volume of a map (computed once per map and kept: it only depends on the map definition). */
export function* lightVolumeOf(map: MapDef): Steps<LightVolume> {
  const hit = volumes.get(map.id);
  if (hit) return hit;
  const theme = map.theme;
  const toSun = resolveSunDirection(theme);
  const grad = new SkyGradient(theme, toSun);
  const lin = (c: Color3): [number, number, number] => [c.r, c.g, c.b];
  const linear = (v: number): number => Math.pow(Math.min(2, v), 2.2);
  // half of the hue only: a camera's white balance takes the rest out of the shade
  const soft = (c: readonly number[]): [number, number, number] => {
    const r = linear(c[0] ?? 0);
    const g = linear(c[1] ?? 0);
    const b = linear(c[2] ?? 0);
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return [(r + y) / 2, (g + y) / 2, (b + y) / 2];
  };
  // sky radiance keeps its hue; its mean is the theme's ambient light
  let mean = 0;
  for (let i = 0; i < 64; i++) {
    const y = (i + 0.5) / 64;
    const r = Math.sqrt(1 - y * y);
    const c = soft(grad.sample(Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r, false));
    mean += (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 64;
  }
  const ambient = Math.max(theme.night ? 0.36 : 0.56, luma(hexColor(theme.ambientColor)) * theme.ambientIntensity);
  const k = ambient / Math.max(0.01, mean);
  const boxes: VolumeBox[] = [];
  for (const b of map.boxes) {
    const def = map.materials[b.material] ?? FALLBACK_DEF;
    if (b.visible === false || b.surface === 'water' || (def.alpha ?? 1) < 1 || def.pattern === 'grate') continue;
    boxes.push({
      min: b.min,
      max: b.max,
      color: lin(liftAlbedo(hexColor(def.albedo).toLinearSpace())),
      emissive: def.emissive ? lin(hexColor(def.emissive).scale((def.emissiveIntensity ?? 1) * 0.8 * (def.pattern === 'windows' ? WINDOWS_LIT : 1))) : null,
    });
  }
  const amb = hexColor(theme.ambientColor);
  const vol = yield* lightVolumeSteps({
    boxes,
    bounds: map.bounds,
    sky: (x, y, z) => {
      const c = soft(grad.sample(x, y, z, false));
      return [c[0] * k, c[1] * k, c[2] * k];
    },
    toSun,
    sun: lin(hexColor(theme.sunColor, theme.sunIntensity * SUN_BOOST * DIRECT)),
    lamps: map.lights.map((l) => ({ x: l.pos.x, y: l.pos.y, z: l.pos.z, color: lin(hexColor(l.color, l.intensity * DIRECT)), range: l.range, refDist: l.range * 0.35 })),
    ambient: lin(amb.scale((0.2 * ambient) / Math.max(0.05, luma(amb)))),
  });
  volumes.set(map.id, vol);
  return vol;
}

/** Scan of a map box: horizontal concrete slabs use the poured-floor scan instead of the formwork one. */
function scanOf(def: MaterialDef, b?: MapBox): ScanId | null {
  if (def.pattern === 'concrete' && b) {
    const h = b.max.y - b.min.y;
    if (h < 0.35 * Math.min(b.max.x - b.min.x, b.max.z - b.min.z)) return 'concreteFloor';
  }
  return PATTERN_SCAN[def.pattern as SurfacePattern] ?? null;
}

/** Scanned textures a map needs (materials of its boxes and props). */
export function mapScans(map: MapDef): ScanId[] {
  const out = new Set<ScanId>();
  for (const def of Object.values(map.materials)) {
    const s = PATTERN_SCAN[def.pattern as SurfacePattern];
    if (s) out.add(s);
    if (s === 'concrete') out.add('concreteFloor');
  }
  if (map.props.length > 0) for (const p of Object.values(PROP_MATERIALS)) if (p.scan) out.add(p.scan);
  return [...out];
}

/** Metallic cap of static map surfaces (see buildStatic). */
const MAP_METAL_MAX = 0.5;

const FALLBACK_DEF: MaterialDef = { albedo: '#808080', roughness: 0.8, metallic: 0, pattern: 'plain' };

function q(v: number, step = 0.05): number {
  return Math.round(v / step) * step;
}

function tileOf(def: MaterialDef): number {
  return Math.max(0.05, def.tile ?? DEFAULT_TILE_METERS[def.pattern as SurfacePattern] ?? 4);
}

interface Group {
  key: string;
  mat: Material;
  geo: GeoBatch;
  kind: 'opaque' | 'alphaTest' | 'emissive' | 'alpha' | 'exterior';
  colors: boolean;
}

/** Spatial hash of boxes for ground sampling + a roof-height grid for weather. */
class MapGrid {
  private readonly cells: Int32Array[];
  private readonly cover: Float32Array;
  readonly minX: number;
  readonly minZ: number;
  readonly nx: number;
  readonly nz: number;
  private readonly cnx: number;
  private readonly cnz: number;
  private static readonly CELL = 2;
  private static readonly COVER_CELL = 1;

  constructor(private readonly boxes: readonly MapBox[], map: MapDef) {
    const pad = 4;
    this.minX = map.bounds.min.x - pad;
    this.minZ = map.bounds.min.z - pad;
    const w = map.bounds.max.x - map.bounds.min.x + pad * 2;
    const d = map.bounds.max.z - map.bounds.min.z + pad * 2;
    this.nx = Math.max(1, Math.ceil(w / MapGrid.CELL));
    this.nz = Math.max(1, Math.ceil(d / MapGrid.CELL));
    const lists: number[][] = Array.from({ length: this.nx * this.nz }, () => []);
    boxes.forEach((b, i) => {
      if (b.collide === false) return;
      const x0 = Math.max(0, Math.floor((b.min.x - this.minX) / MapGrid.CELL));
      const x1 = Math.min(this.nx - 1, Math.floor((b.max.x - this.minX) / MapGrid.CELL));
      const z0 = Math.max(0, Math.floor((b.min.z - this.minZ) / MapGrid.CELL));
      const z1 = Math.min(this.nz - 1, Math.floor((b.max.z - this.minZ) / MapGrid.CELL));
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) lists[z * this.nx + x]?.push(i);
    });
    this.cells = lists.map((l) => Int32Array.from(l));
    this.cnx = Math.max(1, Math.ceil(w / MapGrid.COVER_CELL));
    this.cnz = Math.max(1, Math.ceil(d / MapGrid.COVER_CELL));
    this.cover = new Float32Array(this.cnx * this.cnz).fill(Number.NEGATIVE_INFINITY);
    for (const b of boxes) {
      if (b.visible === false) continue;
      const x0 = Math.max(0, Math.floor((b.min.x - this.minX) / MapGrid.COVER_CELL));
      const x1 = Math.min(this.cnx - 1, Math.floor((b.max.x - this.minX - 1e-3) / MapGrid.COVER_CELL));
      const z0 = Math.max(0, Math.floor((b.min.z - this.minZ) / MapGrid.COVER_CELL));
      const z1 = Math.min(this.cnz - 1, Math.floor((b.max.z - this.minZ - 1e-3) / MapGrid.COVER_CELL));
      // only fully covered cells (avoid "dry" rings around thin walls)
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++) {
          const cx0 = this.minX + x * MapGrid.COVER_CELL;
          const cz0 = this.minZ + z * MapGrid.COVER_CELL;
          const covered = b.min.x <= cx0 + 0.5 && b.max.x >= cx0 + 0.5 && b.min.z <= cz0 + 0.5 && b.max.z >= cz0 + 0.5;
          if (!covered) continue;
          const i = z * this.cnx + x;
          if (b.max.y > (this.cover[i] as number)) this.cover[i] = b.max.y;
        }
    }
  }

  ground(x: number, z: number, fromY: number): number {
    const cx = Math.floor((x - this.minX) / MapGrid.CELL);
    const cz = Math.floor((z - this.minZ) / MapGrid.CELL);
    if (cx < 0 || cz < 0 || cx >= this.nx || cz >= this.nz) return Number.NEGATIVE_INFINITY;
    const list = this.cells[cz * this.nx + cx];
    let best = Number.NEGATIVE_INFINITY;
    if (!list) return best;
    for (let k = 0; k < list.length; k++) {
      const b = this.boxes[list[k] as number] as MapBox;
      if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z) continue;
      if (b.max.y <= fromY + 0.05 && b.max.y > best) best = b.max.y;
    }
    return best;
  }

  coverAt(x: number, z: number): number {
    const cx = Math.floor((x - this.minX) / MapGrid.COVER_CELL);
    const cz = Math.floor((z - this.minZ) / MapGrid.COVER_CELL);
    if (cx < 0 || cz < 0 || cx >= this.cnx || cz >= this.cnz) return Number.NEGATIVE_INFINITY;
    return this.cover[cz * this.cnx + cx] as number;
  }
}

interface MapLightRt {
  light: PointLight;
  base: number;
  flicker: boolean;
  phase: number;
}

interface WaterRt {
  mesh: Mesh;
  tex: Texture | null;
}

class MapVisualImpl implements MapVisual {
  readonly root: TransformNode;
  minimap!: MinimapData;
  stats!: MapVisualStats;
  private readonly scope: string;
  private gfx: GraphicsSettings;
  private cheap: boolean;
  private sky: SkyHandle | null = null;
  private hemi!: HemisphericLight;
  private sun!: DirectionalLight;
  private actors!: HemisphericLight;
  private mood!: MapMood;
  private readonly prevContrast: number;
  private shadowGen: ShadowGenerator | null = null;
  private glow: GlowLayer | null = null;
  private ownsGlow = false;
  private staticMeshes: Mesh[] = [];
  private glowMeshes: Mesh[] = [];
  private alphaTestCasters: Mesh[] = [];
  private proxy: Mesh | null = null;
  private water: WaterRt[] = [];
  private lights: MapLightRt[] = [];
  private weather: WeatherSystem | null = null;
  private weatherEnabled = true;
  private grid!: MapGrid;
  private freezeIn = 30;
  private frozen = false;
  private glowHooked: GlowLayer | null = null;
  private glowObs: Array<{ remove(): void }> = [];
  private time = 0;
  private disposed = false;
  private readonly prevEnv: Scene['environmentTexture'];
  private surface: SurfaceShared | null = null;
  private details: MapDetails | null = null;
  private readonly probeOut: ProbeSample = { light: 0, sky: 0 };
  private exposure = 0;
  private readonly prevExposure: number;

  constructor(
    readonly scene: Scene,
    readonly map: MapDef,
    gfx: GraphicsSettings,
    readonly assets: AssetManager,
  ) {
    this.gfx = gfx;
    this.cheap = useCheapMaterials(gfx);
    this.scope = `map:${map.id}`;
    this.root = new TransformNode(`map:${map.id}`, scene);
    this.prevEnv = scene.environmentTexture;
    this.prevContrast = scene.imageProcessingConfiguration.contrast;
    this.prevExposure = scene.imageProcessingConfiguration.exposure;
  }

  /** Builds everything, a piece per step. Must run to the end before anything else is called. */
  *build(): Steps<void> {
    const { scene, map, assets, gfx } = this;
    const theme = map.theme;

    // --- sky + environment
    this.buildSky();

    // --- lights
    const lightDir = this.sky?.lightDir ?? new Vector3(-0.4, -1, -0.3).normalize();
    const mood = mapMood(theme, lightDir);
    this.mood = mood;
    this.hemi = new HemisphericLight('map-hemi', mood.hemiDir.clone(), scene);
    this.hemi.diffuse = mood.hemiSky;
    this.hemi.groundColor = mood.hemiGround;
    this.hemi.specular = Color3.Black();
    this.hemi.intensity = mood.hemiIntensity;
    yield;
    yield* this.setupSurface();
    yield;
    this.actors = new HemisphericLight('map-actors', new Vector3(0, 1, 0), scene);
    this.actors.diffuse = mood.actorSky;
    this.actors.groundColor = mood.actorGround;
    this.actors.specular = Color3.Black();
    this.actors.intensity = mood.actorIntensity;
    this.actors.includeOnlyWithLayerMask = ACTOR_LAYER;
    this.applyLook();
    scene.imageProcessingConfiguration.contrast = mood.contrast;
    if (this.surface) scene.imageProcessingConfiguration.exposure = 1.001;
    this.sun = new DirectionalLight('map-sun', lightDir.clone(), scene);
    this.sun.diffuse = hexColor(theme.sunColor);
    this.sun.specular = hexColor(theme.sunColor, 0.6);
    this.sun.intensity = theme.sunIntensity * (this.surface ? SUN_BOOST : 1);
    const c = map.bounds;
    const center = new Vector3((c.min.x + c.max.x) / 2, (c.min.y + c.max.y) / 2, (c.min.z + c.max.z) / 2);
    this.sun.position = center.subtract(lightDir.scale(SUN_DISTANCE));
    // fixed shadow frustum fitted to the playable bounds (texel density independent of the backdrop)
    this.sun.autoUpdateExtends = false;
    this.sun.autoCalcShadowZBounds = false;
    this.sun.shadowFrustumSize = Math.hypot(c.max.x - c.min.x, c.max.z - c.min.z) + 6;
    this.sun.shadowMinZ = SUN_DISTANCE - 90;
    this.sun.shadowMaxZ = SUN_DISTANCE + 90;

    // --- fog
    this.applyFog();

    // --- static geometry
    this.grid = new MapGrid(map.boxes, map);
    setGroundSampler(scene, (x, z, fromY) => this.grid.ground(x, z, fromY));
    yield;
    const built = yield* this.buildStatic();

    // --- point lights, shadows, glow
    this.buildMapLights();
    this.applyShadows();
    this.applyGlow();
    yield;

    // --- weather
    this.weather = new WeatherSystem(scene, theme.weather, assets, gfx, (x, z) => this.grid.coverAt(x, z));

    yield;
    // --- minimap
    this.minimap = buildMinimap(map);

    this.stats = {
      staticMeshes: this.staticMeshes.length,
      materials: new Set(this.staticMeshes.map((m) => m.material)).size,
      boxes: map.boxes.length,
      props: map.props.length,
      mapLights: this.lights.length,
      clustered: getLightCluster(scene) !== null,
      unknownPropKinds: built.unknownKinds,
    };
    if (built.unknownKinds.length) console.info(`[map] props with generic fallback: ${built.unknownKinds.join(', ')}`);
  }

  // ------------------------------------------------------------------ sky / fog

  private buildSky(): void {
    this.sky?.dispose();
    const radius = Math.max(70, Math.min(400, this.gfx.drawDistance * 0.8));
    this.sky = createSky(this.scene, this.map.theme, this.assets, radius, { environment: !this.cheap, stars: this.map.theme.night });
    this.sky.root.parent = this.root;
    if (this.sky.envTexture) {
      this.scene.environmentTexture = this.sky.envTexture;
      this.scene.environmentIntensity = mapMood(this.map.theme, this.sky.lightDir ?? new Vector3(0, -1, 0)).envIntensity;
    }
  }

  private applyFog(): void {
    const t = this.map.theme;
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = hexColor(t.fogColor);
    this.scene.fogDensity = Math.max(t.fogDensity, 1.98 / Math.max(60, this.gfx.drawDistance));
    this.scene.clearColor.set(this.scene.fogColor.r, this.scene.fogColor.g, this.scene.fogColor.b, 1);
  }

  // ------------------------------------------------------------------ static geometry

  /** Light volume and shared textures of the surface plugin (WebGL2 and PBR only). */
  private *setupSurface(): Steps<void> {
    this.surface?.dispose();
    this.surface = null;
    if (!this.cheap && (this.scene.getEngine() as { webGLVersion?: number }).webGLVersion !== 1) {
      const { weather, night } = this.map.theme;
      this.surface = new SurfaceShared(this.scene, yield* lightVolumeOf(this.map), { cover: COVER_OF[weather], ambientFloor: night ? 0.18 : 0.2, ambientScale: 2.2 });
    }
    // the volume lights the static geometry; the flat light stays for actors and effects
    this.hemi.includeOnlyWithLayerMask = this.surface ? ACTOR_LAYER : 0;
  }

  private readonly attach: SurfaceAttach = (mat, scan, wear, dirt = 1) => {
    if (!this.surface || !(mat instanceof PBRMaterial) || mat.pluginManager?.getPlugin('ZfSurface')) return;
    const has = scan && this.assets.hasScan(scan) ? scan : null;
    new SurfacePlugin(mat, this.surface, { untile: has !== null && UNTILE.has(has), wear, dirt, scan: has });
  };

  private *buildStatic(): Steps<BuiltProps> {
    const { scene, map, assets, scope } = this;
    const cheap = this.cheap;
    const groups = new Map<string, Group>();
    const waterBoxes: MapBox[] = [];
    const getGroup = (b: MapBox, def: MaterialDef, scan: ScanId | null): Group => {
      let key: string;
      let kind: Group['kind'];
      if (def.emissive) {
        key = `em:${b.material}`;
        kind = 'emissive';
      } else if ((def.alpha ?? 1) < 1) {
        key = `a:${b.material}`;
        kind = 'alpha';
      } else {
        key = `s:${scan ?? def.pattern}:${q(def.roughness)}:${q(def.metallic)}`;
        kind = def.pattern === 'grate' ? 'alphaTest' : 'opaque';
      }
      let g = groups.get(key);
      if (!g) {
        let mat: Material;
        let colors = false;
        if (kind === 'opaque' || kind === 'alphaTest') {
          colors = true;
          mat = assets.material(
            `${scope}:sig:${scan ?? def.pattern}:${q(def.roughness)}:${q(def.metallic)}:${cheap ? 'c' : 'p'}`,
            {
              color: '#ffffff',
              roughness: q(def.roughness),
              // large metal surfaces only reflect the (dark) sky: capped so walls keep a diffuse term
              metallic: Math.min(MAP_METAL_MAX, q(def.metallic)),
              pattern: def.pattern as SurfacePattern,
              scan,
              tile: 1,
              alphaTest: kind === 'alphaTest',
              backFaceCulling: kind !== 'alphaTest',
              vertexColors: true,
            },
            scope,
          );
          const loose = LOOSE.has(def.pattern);
          this.attach(mat, scan, loose ? 'none' : scan === 'metal' || scan === 'panel' || scan === 'plates' || def.pattern === 'hazard' || def.pattern === 'stripes' ? 'metal' : 'stone', def.pattern === 'snow' ? 0.25 : def.pattern === 'sand' ? 0.4 : 1);
        } else {
          mat = assets.mapMaterial(`${scope}:m:${b.material}:${cheap ? 'c' : 'p'}`, { ...def, metallic: Math.min(MAP_METAL_MAX, def.metallic) }, scope);
          if (kind === 'alpha') this.attach(mat, null, 'none', 0.35);
        }
        g = { key, mat, geo: new GeoBatch(1), kind, colors };
        groups.set(key, g);
      }
      return g;
    };

    // covers, crates and ruins wear the modules made in Blender
    const doc = propsModel(assets, this.gfx);
    const modules = doc ? mapModules(map, doc) : null;
    for (const b of map.boxes) {
      if (b.visible === false) continue;
      if (b.max.x - b.min.x <= 0 || b.max.y - b.min.y <= 0 || b.max.z - b.min.z <= 0) continue;
      if (b.surface === 'water') {
        waterBoxes.push(b);
        continue;
      }
      if (modules?.add(b)) continue;
      const def = map.materials[b.material] ?? FALLBACK_DEF;
      const scan = this.usableScan(scanOf(def, b));
      const known = groups.size;
      const g = getGroup(b, def, scan);
      if (groups.size > known) yield; // a new material may have painted its texture
      const uv = 1 / (scan ? SCANS[scan].tile : tileOf(def));
      if (g.colors) g.geo.aabb(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, { uv, color: vertexColor(def.albedo, cheap) });
      else g.geo.aabb(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, { uv });
    }

    // exterior ground beyond the bounds (fogged out towards the horizon)
    const gm = map.theme.groundMaterial;
    if (gm && map.materials[gm]) {
      const def = map.materials[gm] as MaterialDef;
      let gy = 0;
      let bestArea = -1;
      for (const b of map.boxes) {
        if (b.material !== gm || b.visible === false) continue;
        const a = (b.max.x - b.min.x) * (b.max.z - b.min.z);
        if (a > bestArea) {
          bestArea = a;
          gy = b.max.y;
        }
      }
      // maps with deep drops (rooftops over a street, platforms over the sea) get no exterior plane
      let lowestTop = gy;
      for (const b of map.boxes) if (b.visible !== false && b.max.y < lowestTop) lowestTop = b.max.y;
      const deep = gy - lowestTop > 5 || gy - map.bounds.min.y > 12;
      const fake: MapBox = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 }, material: gm, surface: 'concrete' };
      const raw = PATTERN_SCAN[def.pattern as SurfacePattern] ?? null;
      const scan = this.usableScan(raw === 'concrete' ? 'concreteFloor' : raw);
      const sig = deep ? null : getGroup(fake, { ...def, emissive: undefined, alpha: undefined }, scan);
      // own batch (same material) so the huge exterior quads stay out of the shadow proxy
      const g = sig ? { ...sig, key: `ext:${gm}`, geo: new GeoBatch(1), kind: 'exterior' as const } : null;
      if (g) groups.set(g.key, g);
      const B = map.bounds;
      const R = Math.max(150, this.gfx.drawDistance);
      const y0 = gy - 0.5;
      const y1 = gy - 0.03;
      const col = vertexColor(def.albedo, cheap, 0.92);
      const uv = 1 / (scan ? SCANS[scan].tile : tileOf(def));
      const ring: Array<[number, number, number, number]> = [
        [B.min.x - R, B.min.z - R, B.max.x + R, B.min.z],
        [B.min.x - R, B.max.z, B.max.x + R, B.max.z + R],
        [B.min.x - R, B.min.z, B.min.x, B.max.z],
        [B.max.x, B.min.z, B.max.x + R, B.max.z],
      ];
      if (g) for (const [x0, z0, x1, z1] of ring) g.geo.aabb(x0, y0, z0, x1, y1, z1, { uv, color: col });
    }

    // props
    yield;
    const props = yield* propsSteps(scene, map.props, assets, this.gfx, scope, this.root, hashSeed(map.id), this.attach);

    // meshes from groups
    const shadowBatches: GeoBatch[] = [];
    if (modules && !modules.geo.isEmpty()) {
      const mesh = modules.geo.build('map:modules', scene, propsMaterial(assets, scope, this.attach), this.root, { colors: true });
      if (mesh) {
        mesh.receiveShadows = true;
        this.staticMeshes.push(mesh);
        shadowBatches.push(modules.casters);
      }
    }
    const B = map.bounds;
    for (const g of groups.values()) {
      yield;
      const mesh = g.geo.build(`map:${g.key}`, scene, g.mat, this.root, { colors: g.colors });
      if (!mesh) continue;
      mesh.receiveShadows = g.kind === 'opaque' || g.kind === 'alphaTest' || g.kind === 'exterior';
      this.staticMeshes.push(mesh);
      if (g.kind === 'emissive') {
        this.glowMeshes.push(mesh);
      } else if (g.kind === 'opaque') {
        shadowBatches.push(g.geo);
      } else if (g.kind === 'alphaTest') {
        this.alphaTestCasters.push(mesh);
      } else if (g.kind === 'exterior') {
        // nothing: receives only
      } else {
        mesh.alphaIndex = 100;
      }
    }
    for (const m of props.meshes) this.staticMeshes.push(m);
    for (const m of props.glowMeshes) this.glowMeshes.push(m);
    for (const m of props.alphaTestMeshes) this.alphaTestCasters.push(m);

    yield;
    // shadow proxy: opaque geometry near the playable bounds + opaque props
    const proxyBatches = shadowBatches.concat(props.casterBatches);
    this.proxy = buildShadowProxy(scene, proxyBatches, this.root, {
      minX: B.min.x - 6,
      maxX: B.max.x + 6,
      minZ: B.min.z - 6,
      maxZ: B.max.z + 6,
    });

    // water
    const waterReqs: WaterRequest[] = props.water.slice();
    for (const b of waterBoxes) {
      const def = map.materials[b.material];
      waterReqs.push({
        x: (b.min.x + b.max.x) / 2,
        y: b.max.y,
        z: (b.min.z + b.max.z) / 2,
        sx: b.max.x - b.min.x,
        sz: b.max.z - b.min.z,
        rotY: 0,
        color: def?.albedo ?? '#0f2a33',
      });
    }
    for (const w of waterReqs) {
      yield;
      this.water.push(this.buildWater(w));
    }

    for (const m of this.staticMeshes) {
      m.layerMask = STATIC_LAYER;
      m.isPickable = false;
      m.doNotSyncBoundingInfo = true;
      m.freezeWorldMatrix();
    }
    for (const m of this.glowMeshes) addGlowMesh(scene, m);
    if (this.proxy) addGlowMesh(scene, this.proxy);
    yield;
    yield* this.buildDetails();
    this.freezeIn = 30;
    this.frozen = false;
    return props;
  }

  /** Decals, debris, plants and air: their own scope, so that a preset change can redo them alone. */
  private *buildDetails(): Steps<void> {
    this.details = yield* mapDetailsSteps({
      scene: this.scene,
      map: this.map,
      assets: this.assets,
      gfx: this.gfx,
      scope: `${this.scope}:dress`,
      root: this.root,
      attach: this.attach,
      groundAt: (x, z, fromY) => this.grid.ground(x, z, fromY),
      coverAt: (x, z) => this.grid.coverAt(x, z),
    });
  }

  private disposeDetails(): void {
    this.details?.dispose();
    this.details = null;
    this.assets.disposeScope(`${this.scope}:dress`);
  }

  /** A scan only works with the surface plugin (it applies the paint colour) and once its textures are loaded. */
  private usableScan(id: ScanId | null): ScanId | null {
    return id && this.surface && this.assets.hasScan(id) ? id : null;
  }

  private buildWater(w: WaterRequest): WaterRt {
    const { scene, assets, scope } = this;
    const mesh = CreateGround(`water:${this.water.length}`, { width: w.sx, height: w.sz, subdivisions: 1 }, scene);
    mesh.position.set(w.x, w.y, w.z);
    mesh.rotation.y = w.rotY;
    mesh.parent = this.root;
    mesh.isPickable = false;
    const key = `${scope}:water:${this.water.length}`;
    let tex: Texture | null = null;
    if (!this.cheap) {
      const surf = generateSurface('noise', 256, 913);
      if (surf.height) {
        const dt = new DynamicTexture(`${key}:n`, heightToNormalCanvas(surf.height, surf.size, 3), scene, true);
        dt.update(false);
        dt.wrapU = Texture.WRAP_ADDRESSMODE;
        dt.wrapV = Texture.WRAP_ADDRESSMODE;
        dt.uScale = w.sx / 6;
        dt.vScale = w.sz / 6;
        assets.adoptTexture(`${key}:n`, dt, scope);
        tex = dt;
      }
      const m = new PBRMaterial(key, scene);
      m.albedoColor = Color3.FromHexString(w.color.length === 7 ? w.color : '#0f2a33').toLinearSpace();
      m.metallic = 0.05;
      m.roughness = 0.12;
      m.alpha = 0.86;
      m.transparencyMode = Material.MATERIAL_ALPHABLEND;
      m.environmentIntensity = 1.2;
      if (tex) {
        m.bumpTexture = tex;
        tex.level = 0.45;
      }
      m.backFaceCulling = false;
      assets.adoptMaterial(key, m, scope);
      mesh.material = m;
    } else {
      const m = new StandardMaterial(key, scene);
      m.diffuseColor = hexColor(w.color);
      m.specularColor = new Color3(0.4, 0.45, 0.5);
      m.specularPower = 64;
      m.alpha = 0.85;
      assets.adoptMaterial(key, m, scope);
      mesh.material = m;
    }
    mesh.alphaIndex = 90;
    mesh.receiveShadows = false;
    return { mesh, tex };
  }

  private disposeStatic(): void {
    this.disposeDetails();
    for (const m of this.staticMeshes) m.dispose(false, false);
    for (const w of this.water) w.mesh.dispose(false, false);
    this.proxy?.dispose(false, false);
    this.staticMeshes = [];
    this.glowMeshes = [];
    this.alphaTestCasters = [];
    this.water = [];
    this.proxy = null;
  }

  // ------------------------------------------------------------------ lights / shadows / glow

  private buildMapLights(): void {
    for (const l of this.lights) l.light.dispose();
    this.lights = [];
    const max = maxMapLights(this.gfx);
    if (max <= 0) return;
    const clustered = getLightCluster(this.scene) !== null;
    const cap = clustered ? max : Math.min(max, 3);
    const sorted = this.map.lights.slice().sort((a, b) => b.intensity * b.range - a.intensity * a.range);
    let i = 0;
    for (const def of sorted) {
      if (i >= cap) break;
      const pl = new PointLight(`map-light-${i}`, new Vector3(def.pos.x, def.pos.y, def.pos.z), this.scene);
      pl.diffuse = hexColor(def.color);
      pl.specular = hexColor(def.color, 0.5);
      pl.range = def.range;
      // PBR point lights use physical inverse-square falloff: scale the designer intensity so that
      // it reads as `intensity` at ~35% of the range.
      const base = def.intensity * Math.pow(def.range * 0.35, 2) * (this.cheap ? 0.08 : 1);
      pl.intensity = base;
      pl.shadowEnabled = false;
      if (clustered) addClusteredLight(this.scene, pl);
      this.lights.push({ light: pl, base, flicker: def.flicker === true, phase: i * 1.7 });
      i++;
    }
  }

  private applyShadows(): void {
    const want = this.gfx.shadows;
    const ultra = want === 'high' && this.gfx.preset === 'ultra';
    const size = ultra ? 4096 : want === 'high' ? 2048 : 1024;
    if (want === 'off') {
      if (this.shadowGen) {
        this.shadowGen.dispose();
        this.shadowGen = null;
        setSceneShadowGenerator(this.scene, null);
      }
      return;
    }
    if (this.shadowGen && this.shadowGen.getShadowMap()?.getSize().width === size) {
      this.refreshCasters();
      return;
    }
    if (this.shadowGen) {
      this.shadowGen.dispose();
      this.shadowGen = null;
    }
    const sg = new ShadowGenerator(size, this.sun);
    if (ultra) {
      // sharp at the contact, softer with distance from what casts it
      sg.useContactHardeningShadow = true;
      sg.contactHardeningLightSizeUVRatio = 0.006;
      sg.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    } else {
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = want === 'high' ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_LOW;
    }
    sg.bias = 0.0025;
    sg.normalBias = 0.015;
    // with the light volume the shade already has its own light: the shadow removes the sun completely
    sg.darkness = this.surface ? 0 : this.map.theme.night ? 0.35 : 0.15;
    sg.transparencyShadow = false;
    this.shadowGen = sg;
    this.refreshCasters();
    setSceneShadowGenerator(this.scene, sg);
  }

  private refreshCasters(): void {
    const sg = this.shadowGen;
    if (!sg) return;
    if (this.proxy) sg.addShadowCaster(this.proxy, false);
    for (const m of this.alphaTestCasters) sg.addShadowCaster(m, false);
  }

  private applyGlow(): void {
    const existing = getSceneGlowLayer(this.scene);
    if (this.gfx.bloom) {
      if (!existing) {
        const gl = new GlowLayer('zf-glow', this.scene, { mainTextureRatio: 0.5, blurKernelSize: 32 });
        gl.intensity = 0.5;
        this.glow = gl;
        this.ownsGlow = true;
        setSceneGlowLayer(this.scene, gl);
      }
      const gl = getSceneGlowLayer(this.scene);
      if (gl) this.hookGlow(gl);
    } else if (existing && this.ownsGlow) {
      this.unhookGlow();
      setSceneGlowLayer(this.scene, null);
      existing.dispose();
      this.glow = null;
      this.ownsGlow = false;
    }
  }

  /** Turns the proxy into a black occluder only while the glow layer renders it. */
  private hookGlow(gl: GlowLayer): void {
    if (this.glowHooked === gl) return;
    this.unhookGlow();
    this.glowHooked = gl;
    const before = gl.onBeforeRenderMeshToEffect.add((m) => {
      if (m === this.proxy && m.material) {
        m.material.disableColorWrite = false;
        m.material.disableDepthWrite = false;
      }
    });
    const after = gl.onAfterRenderMeshToEffect.add((m) => {
      if (m === this.proxy && m.material) {
        m.material.disableColorWrite = true;
        m.material.disableDepthWrite = true;
      }
    });
    this.glowObs = [
      { remove: () => gl.onBeforeRenderMeshToEffect.remove(before) },
      { remove: () => gl.onAfterRenderMeshToEffect.remove(after) },
    ];
  }

  private unhookGlow(): void {
    for (const o of this.glowObs) o.remove();
    this.glowObs = [];
    this.glowHooked = null;
  }

  // ------------------------------------------------------------------ public API

  setGraphics(gfx: GraphicsSettings): void {
    if (this.disposed) return;
    const prev = this.gfx;
    this.gfx = gfx;
    this.unfreeze();
    const cheap = useCheapMaterials(gfx);
    if (cheap !== this.cheap) {
      this.cheap = cheap;
      runAll(this.setupSurface());
      this.sun.intensity = this.map.theme.sunIntensity * (this.surface ? SUN_BOOST : 1);
      this.rebuildStatic();
      // leaving `verylow`: the scans were never loaded
      if (!cheap) {
        void this.assets.loadScans(mapScans(this.map)).then(() => {
          if (this.disposed || this.cheap) return;
          this.rebuildStatic();
          this.applyShadows();
        });
      }
    } else {
      if (prev.drawDistance !== gfx.drawDistance) this.buildSky();
      if (prev.preset !== gfx.preset || prev.decals !== gfx.decals || prev.weather !== gfx.weather || prev.reduceMotion !== gfx.reduceMotion) {
        this.disposeDetails();
        runAll(this.buildDetails());
      }
    }
    this.applyFog();
    if (maxMapLights(prev) !== maxMapLights(gfx) || cheap !== useCheapMaterials(prev)) this.buildMapLights();
    this.applyShadows();
    this.applyGlow();
    this.weather?.setGraphics(gfx);
  }

  /** Colour grading of the theme (used by the `cinematic` pass). */
  private applyLook(): void {
    const { night, weather } = this.map.theme;
    const look = sceneLook(this.scene);
    look.saturation = night ? 0.88 : weather === 'dust' ? 0.78 : 0.82;
    look.contrast = night ? 0 : 0.14;
    look.shadowTint = night ? [-0.002, 0.002, 0.008] : [-0.002, 0.001, 0.006];
    look.highlightTint = weather === 'snow' ? [0.985, 1, 1.012] : [1.014, 1, 0.975];
  }

  private updateExposure(dtMs: number, x: number, y: number, z: number): void {
    const p = this.probe(x, y, z, this.probeOut);
    if (!p) return;
    const t = targetExposure(p, this.map.theme.night ? 0 : this.sun.intensity * DIRECT);
    this.exposure = this.exposure === 0 ? t : adapt(this.exposure, t, dtMs);
    // Written without the setter: it would mark every material dirty each frame. Materials read the value when they
    // are bound; the shader only leaves exposure out if it is exactly 1.
    (this.scene.imageProcessingConfiguration as unknown as { _exposure: number })._exposure = Math.abs(this.exposure - 1) < 1e-3 ? 1.001 : this.exposure;
    // actors have their own fill light: without this they would glow in dark places
    const k = Math.pow(this.exposure, -0.8);
    this.hemi.intensity = this.mood.hemiIntensity * k;
    this.actors.intensity = this.mood.actorIntensity * Math.sqrt(k);
  }

  private rebuildStatic(): void {
    this.disposeStatic();
    this.assets.disposeScope(this.scope);
    this.buildSky();
    runAll(this.buildStatic());
    if (this.shadowGen) {
      this.shadowGen.dispose();
      this.shadowGen = null;
    }
  }

  probe(x: number, y: number, z: number, out: ProbeSample): ProbeSample | null {
    return this.surface ? sampleVolume(this.surface.volume.irradiance, x, y, z, out) : null;
  }

  setWeatherEnabled(b: boolean): void {
    this.weatherEnabled = b;
    this.weather?.setEnabled(b);
  }

  update(dtMs: number, cameraPos: Vec3 | Vector3): void {
    if (this.disposed) return;
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    if (this.weatherEnabled) this.weather?.update(dtMs, cameraPos.x, cameraPos.y, cameraPos.z);
    this.updateExposure(dtMs, cameraPos.x, cameraPos.y, cameraPos.z);
    this.details?.update(dtMs, cameraPos.x, cameraPos.y, cameraPos.z);
    for (const l of this.lights) {
      if (!l.flicker) continue;
      const t = this.time * 7 + l.phase;
      const n = 0.82 + 0.1 * Math.sin(t) + 0.06 * Math.sin(t * 2.7 + 1.3) + 0.04 * Math.sin(t * 6.1);
      l.light.intensity = l.base * n;
    }
    for (const w of this.water) {
      if (w.tex) {
        w.tex.uOffset = (w.tex.uOffset + dt * 0.012) % 1;
        w.tex.vOffset = (w.tex.vOffset + dt * 0.007) % 1;
      }
    }
    if (!this.frozen && --this.freezeIn <= 0) this.freeze();
  }

  private freeze(): void {
    this.frozen = true;
    const waterMats = new Set(this.water.map((w) => w.mesh.material));
    for (const m of this.staticMeshes) {
      const mat = m.material;
      if (mat && !waterMats.has(mat) && !mat.isFrozen) mat.freeze();
    }
  }

  private unfreeze(): void {
    this.frozen = false;
    this.freezeIn = 30;
    for (const m of this.staticMeshes) if (m.material?.isFrozen) m.material.unfreeze();
  }

  groundHeightAt(x: number, z: number, fromY: number): number {
    return this.grid.ground(x, z, fromY);
  }

  coverHeightAt(x: number, z: number): number {
    return this.grid.coverAt(x, z);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.weather?.dispose();
    this.weather = null;
    for (const l of this.lights) l.light.dispose();
    this.lights = [];
    if (this.shadowGen) {
      this.shadowGen.dispose();
      this.shadowGen = null;
      setSceneShadowGenerator(this.scene, null);
    }
    this.unhookGlow();
    if (this.ownsGlow && this.glow) {
      setSceneGlowLayer(this.scene, null);
      this.glow.dispose();
      this.glow = null;
    }
    this.disposeStatic();
    if (this.sky) {
      if (this.scene.environmentTexture === this.sky.envTexture) this.scene.environmentTexture = this.prevEnv ?? null;
      this.sky.dispose();
      this.sky = null;
    }
    this.surface?.dispose();
    this.surface = null;
    // a build that was abandoned may not have them yet
    (this.hemi as HemisphericLight | undefined)?.dispose();
    (this.sun as DirectionalLight | undefined)?.dispose();
    (this.actors as HemisphericLight | undefined)?.dispose();
    this.scene.imageProcessingConfiguration.contrast = this.prevContrast;
    this.scene.imageProcessingConfiguration.exposure = this.prevExposure;
    setGroundSampler(this.scene, null);
    this.scene.fogMode = Scene.FOGMODE_NONE;
    this.root.dispose(false, true);
    this.assets.disposeScope(this.scope);
  }
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Position-only merged caster mesh; triangles entirely outside the XZ rect are dropped. */
function buildShadowProxy(
  scene: Scene,
  batches: readonly GeoBatch[],
  parent: TransformNode,
  rect: { minX: number; maxX: number; minZ: number; maxZ: number },
): Mesh | null {
  let vcount = 0;
  for (const b of batches) vcount += b.pos.length / 3;
  if (vcount === 0) return null;
  const pos = new Float32Array(vcount * 3);
  const idx: number[] = [];
  let base = 0;
  for (const b of batches) {
    pos.set(b.pos, base * 3);
    const P = b.pos;
    for (let i = 0; i < b.idx.length; i += 3) {
      const a = b.idx[i] as number;
      const c = b.idx[i + 1] as number;
      const d = b.idx[i + 2] as number;
      // drop triangles fully outside the rect (far backdrop)
      const ax = P[a * 3] as number,
        az = P[a * 3 + 2] as number;
      const cx = P[c * 3] as number,
        cz = P[c * 3 + 2] as number;
      const dx = P[d * 3] as number,
        dz = P[d * 3 + 2] as number;
      if (Math.max(ax, cx, dx) < rect.minX || Math.min(ax, cx, dx) > rect.maxX || Math.max(az, cz, dz) < rect.minZ || Math.min(az, cz, dz) > rect.maxZ) continue;
      idx.push(a + base, c + base, d + base);
    }
    base += b.pos.length / 3;
  }
  const mesh = new Mesh(SHADOW_PROXY_NAME, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = vcount > 65535 ? new Uint32Array(idx) : idx;
  vd.applyToMesh(mesh, false);
  mesh.parent = parent;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const mat = new StandardMaterial('map:shadowProxyMat', scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.emissiveColor = Color3.Black();
  mat.disableColorWrite = true;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.fogEnabled = false;
  mesh.material = mat;
  mesh.onDisposeObservable.addOnce(() => mat.dispose());
  mesh.freezeWorldMatrix();
  return mesh;
}

/**
 * Builds the visual representation of a map in one go (≈1.5 s the first time). Call `dispose()` before building another map in the same scene.
 */
export function buildMapVisual(scene: Scene, map: MapDef, gfx: GraphicsSettings, assets: AssetManager): MapVisual {
  return runAll(mapVisualSteps(scene, map, gfx, assets));
}

/** The same, a piece per step: a match loads with `runInSlices` so that the page keeps responding. */
export function* mapVisualSteps(scene: Scene, map: MapDef, gfx: GraphicsSettings, assets: AssetManager): Steps<MapVisual> {
  const v = new MapVisualImpl(scene, map, gfx, assets);
  let done = false;
  try {
    yield* v.build();
    done = true;
  } finally {
    if (!done && !scene.isDisposed) v.dispose();
  }
  return v;
}
