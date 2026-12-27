/**
 * Compiles the shaders of a scene before it is shown. Babylon prepares a material the first time it draws it, so the
 * first frames of a match used to pay for all of them at once (≈1 s frozen), and turning around paid for the rest.
 * The render loop must not be drawing the scene meanwhile (`GameEngine.held`).
 */
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Node } from '@babylonjs/core/node';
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
 * Resolves when everything can be drawn, or after `limitMs` (Babylon then leaves out what is missing until it is ready).
 * Hidden meshes (grenades, streaks, the other weapon…) are included: preparing one takes ≈15 ms, which during the match
 * is a dropped frame each. `variant` puts the scene in another state that needs its own shaders (fading, highlighted…)
 * and returns how to undo it. False if `alive` stopped holding.
 */
export async function warmScene(scene: Scene, alive: () => boolean, variant?: () => () => void, limitMs = 8000): Promise<boolean> {
  const until = performance.now() + limitMs;
  const passes = variant ? [undefined, variant] : [undefined];
  for (const set of passes) if (!(await pass(scene, alive, until, set?.()))) return false;
  return true;
}

async function pass(scene: Scene, alive: () => boolean, until: number, undo?: () => void): Promise<boolean> {
  const engine = scene.getEngine();
  const list = scene.meshes.filter(drawable);
  await runInSlices(request(scene, [...list.filter(shown), ...list.filter((m) => !shown(m))]), alive);
  // Post-processes, glow and outlines only ask for theirs when drawing, and Direct3D finishes compiling a shader the
  // first time something is drawn with it (up to 0.25 s each): a few frames with everything in them, that nobody sees.
  const canvas = engine.getRenderingCanvas();
  const restore = showAll(scene, list);
  if (canvas) canvas.style.visibility = 'hidden';
  try {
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
    await drawn(engine, () => alive() && performance.now() < until);
  } finally {
    if (canvas) canvas.style.visibility = '';
    if (!scene.isDisposed) {
      restore();
      undo?.();
    }
  }
  return alive();
}

/** Everything enabled, visible and inside the view. Returns how to leave it as it was. */
function showAll(scene: Scene, list: readonly AbstractMesh[]): () => void {
  const off = new Set<Node>();
  const unseen: AbstractMesh[] = [];
  for (const m of list) {
    for (let n: Node | null = m; n; n = n.parent) if (!n.isEnabled(false)) off.add(n);
    if (!m.isVisible) unseen.push(m);
  }
  const clip = scene.skipFrustumClipping;
  scene.skipFrustumClipping = true;
  for (const n of off) n.setEnabled(true);
  for (const m of unseen) m.isVisible = true;
  return () => {
    scene.skipFrustumClipping = clip;
    for (const n of off) if (!n.isDisposed()) n.setEnabled(false);
    for (const m of unseen) if (!m.isDisposed()) m.isVisible = false;
  };
}

/** Waits for the graphics card to finish what it was sent, without blocking the page. */
async function drawn(engine: AbstractEngine, waiting: () => boolean): Promise<void> {
  const gl = (engine as { _gl?: WebGL2RenderingContext })._gl;
  const fence = gl?.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!gl || !fence) return;
  gl.flush();
  while (waiting() && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) await pause(5);
  gl.deleteSync(fence);
}
