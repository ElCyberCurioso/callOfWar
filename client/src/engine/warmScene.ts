/**
 * Compiles the shaders of a scene before it is shown. Babylon prepares a material the first time it draws it, so the
 * first frames of a match used to pay for all of them at once (≈1 s frozen), and turning around paid for the rest.
 * The render loop must not be drawing the scene meanwhile (`GameEngine.held`).
 */
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { nextTurn, runInSlices, type Steps } from '../core/slices';

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** One mesh: its material, its shadow pass and the glow pass. */
function ready(scene: Scene, mesh: AbstractMesh): boolean {
  if (!mesh.isReady(true)) return false;
  const instanced = (mesh as Mesh).hasThinInstances || ((mesh as Mesh).instances?.length ?? 0) > 0;
  let ok = true;
  for (const step of scene._isReadyForMeshStage) if (!step.action(mesh, instanced)) ok = false;
  return ok;
}

const drawable = (m: AbstractMesh): boolean => !!m.subMeshes?.length;
const shown = (m: AbstractMesh): boolean => m.isEnabled() && m.isVisible;

/** Asks for the shaders of every mesh; the driver compiles them in parallel. */
function* request(scene: Scene, list: readonly AbstractMesh[]): Steps<void> {
  for (const m of list) {
    if (!m.isDisposed()) ready(scene, m);
    yield;
  }
}

/**
 * Resolves when what is visible can be drawn, or after `limitMs` (Babylon then leaves out what is missing until it is
 * ready). Hidden meshes (grenades, streaks, the other weapon…) follow in the background. False if `alive` stopped holding.
 */
export async function warmScene(scene: Scene, alive: () => boolean, limitMs = 4000): Promise<boolean> {
  const until = performance.now() + limitMs;
  const engine = scene.getEngine();
  const now: AbstractMesh[] = [];
  const later: AbstractMesh[] = [];
  for (const m of scene.meshes) if (drawable(m)) (shown(m) ? now : later).push(m);
  await runInSlices(request(scene, now), alive);
  // Post-processes, glow and outlines only ask for theirs when drawing: a few frames nobody sees.
  for (let frames = 0; frames < 2; ) {
    while (!engine.areAllEffectsReady() && performance.now() < until) {
      await pause(5);
      if (!alive()) return false;
    }
    if (!alive()) return false;
    scene.render();
    frames++;
    await nextTurn();
  }
  if (!alive()) return false;
  void warmLater(scene, later, alive);
  return true;
}

/** Small bites with rests in between, so that no frame notices. */
async function warmLater(scene: Scene, list: readonly AbstractMesh[], alive: () => boolean): Promise<void> {
  for (const m of list) {
    await pause(12);
    if (!alive() || scene.isDisposed) return;
    if (!m.isDisposed()) ready(scene, m);
  }
}
