/**
 * Per-scene shared rendering services, so independent modules (map, avatars, effects, entities)
 * can cooperate without knowing each other:
 *   - shadow generator (casters registered before the map exists are queued),
 *   - glow layer (bloom) with included-only meshes,
 *   - clustered light container for many point lights (map lights + transient effect lights),
 *   - ground height sampler (used by shells/debris physics), provided by the map renderer.
 */
import type { Scene } from '@babylonjs/core/scene';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import type { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import type { Light } from '@babylonjs/core/Lights/light';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { ClusteredLightContainer } from '@babylonjs/core/Lights/Clustered/clusteredLightContainer';
import '@babylonjs/core/Lights/Clustered/clusteredLightingSceneComponent';

/** Returns the height of the walkable surface below (x, fromY, z), or -Infinity if none. */
export type GroundSampler = (x: number, z: number, fromY: number) => number;

interface Registry {
  shadow: ShadowGenerator | null;
  pendingCasters: Set<AbstractMesh>;
  glow: GlowLayer | null;
  pendingGlow: Set<Mesh>;
  glowCamera: Camera | null;
  cluster: ClusteredLightContainer | null;
  clusterTried: boolean;
  ground: GroundSampler | null;
}

const registries = new WeakMap<Scene, Registry>();

function reg(scene: Scene): Registry {
  let r = registries.get(scene);
  if (!r) {
    r = {
      shadow: null,
      pendingCasters: new Set(),
      glow: null,
      pendingGlow: new Set(),
      glowCamera: null,
      cluster: null,
      clusterTried: false,
      ground: null,
    };
    registries.set(scene, r);
    scene.onDisposeObservable.addOnce(() => registries.delete(scene));
  }
  return r;
}

// ------------------------------------------------------------------ shadows

export function setSceneShadowGenerator(scene: Scene, gen: ShadowGenerator | null): void {
  const r = reg(scene);
  r.shadow = gen;
  if (gen) {
    for (const m of r.pendingCasters) if (!m.isDisposed()) gen.addShadowCaster(m, false);
  }
}

export function getSceneShadowGenerator(scene: Scene): ShadowGenerator | null {
  return reg(scene).shadow;
}

/** Registers a dynamic shadow caster (avatars, entities). Safe to call before the map exists. */
export function addShadowCaster(scene: Scene, mesh: AbstractMesh): void {
  const r = reg(scene);
  r.pendingCasters.add(mesh);
  r.shadow?.addShadowCaster(mesh, false);
  mesh.onDisposeObservable.addOnce(() => {
    r.pendingCasters.delete(mesh);
    r.shadow?.removeShadowCaster(mesh, false);
  });
}

export function removeShadowCaster(scene: Scene, mesh: AbstractMesh): void {
  const r = reg(scene);
  r.pendingCasters.delete(mesh);
  r.shadow?.removeShadowCaster(mesh, false);
}

// ------------------------------------------------------------------ glow

export function setSceneGlowLayer(scene: Scene, glow: GlowLayer | null): void {
  const r = reg(scene);
  r.glow = glow;
  if (glow) for (const m of r.pendingGlow) if (!m.isDisposed()) glow.addIncludedOnlyMesh(m);
  applyGlowCamera(r);
}

/**
 * Restricts bloom to one camera. Without it Babylon renders, blurs and composites the glow layer
 * once per active camera, i.e. a second (empty) time over the viewmodel.
 */
export function setSceneGlowCamera(scene: Scene, camera: Camera | null): void {
  const r = reg(scene);
  r.glowCamera = camera;
  applyGlowCamera(r);
}

function applyGlowCamera(r: Registry): void {
  // GlowLayer only takes the camera at construction; the layer it wraps has a public setter
  const thin = (r.glow as unknown as { _thinEffectLayer?: { camera: Camera | null } } | null)?._thinEffectLayer;
  if (thin) thin.camera = r.glowCamera;
}

export function getSceneGlowLayer(scene: Scene): GlowLayer | null {
  return reg(scene).glow;
}

/** Makes an emissive mesh contribute to bloom (no-op cost when bloom is off). */
export function addGlowMesh(scene: Scene, mesh: Mesh): void {
  const r = reg(scene);
  r.pendingGlow.add(mesh);
  r.glow?.addIncludedOnlyMesh(mesh);
  mesh.onDisposeObservable.addOnce(() => {
    r.pendingGlow.delete(mesh);
    r.glow?.removeIncludedOnlyMesh(mesh);
  });
}

// ------------------------------------------------------------------ clustered lights

/**
 * Clustered light container shared by the scene (WebGL2/WebGPU). Returns null when unsupported;
 * callers then fall back to a few regular lights.
 */
export function getLightCluster(scene: Scene): ClusteredLightContainer | null {
  const r = reg(scene);
  if (!r.clusterTried) {
    r.clusterTried = true;
    try {
      const c = new ClusteredLightContainer('zf-cluster', [], scene);
      if (c.isSupported) {
        c.horizontalTiles = 32;
        c.verticalTiles = 18;
        c.depthSlices = 16;
        c.maxRange = 40;
        r.cluster = c;
      } else {
        c.dispose();
      }
    } catch (e) {
      console.warn('[sceneRegistry] clustered lighting unavailable', e);
      r.cluster = null;
    }
  }
  return r.cluster;
}

/** Adds a point/spot light to the cluster if possible. Returns true if clustered. */
export function addClusteredLight(scene: Scene, light: Light): boolean {
  const c = getLightCluster(scene);
  if (!c || !ClusteredLightContainer.IsLightSupported(light)) return false;
  c.addLight(light);
  return true;
}

export function disposeLightCluster(scene: Scene): void {
  const r = reg(scene);
  r.cluster?.dispose();
  r.cluster = null;
  r.clusterTried = false;
}

// ------------------------------------------------------------------ ground

export function setGroundSampler(scene: Scene, fn: GroundSampler | null): void {
  reg(scene).ground = fn;
}

export function sampleGround(scene: Scene, x: number, z: number, fromY: number): number {
  const g = reg(scene).ground;
  return g ? g(x, z, fromY) : 0;
}
