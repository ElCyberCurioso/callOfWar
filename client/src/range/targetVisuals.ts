/**
 * Dibujo de las dianas: un maniquí por diana construido con las MISMAS cajas de impacto que usa la simulación,
 * así que lo que se ve es exactamente lo que recibe el disparo desde cualquier ángulo. Todas comparten geometría.
 */
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import { HITBOX_STAND } from '@zf/shared/sim/hitbox';
import type { AssetManager } from '../engine/assets';
import { addShadowCaster } from '../render/sceneRegistry';
import type { TargetState } from './targets';

const HALF_PI = Math.PI / 2;
/** Holgura visual entre piezas (m por lado). */
const GAP = 0.006;

const COLORS: Record<string, Color4> = {
  head: new Color4(0.94, 0.58, 0.12, 1), chest: new Color4(0.86, 0.87, 0.88, 1), stomach: new Color4(0.6, 0.64, 0.68, 1),
  armL: new Color4(0.36, 0.4, 0.45, 1), armR: new Color4(0.36, 0.4, 0.45, 1), legL: new Color4(0.3, 0.34, 0.38, 1), legR: new Color4(0.3, 0.34, 0.38, 1),
};

export class TargetVisuals {
  private readonly meshes: Mesh[] = [];
  private readonly mats: Record<'idle' | 'lit' | 'hit' | 'head', Material>;

  constructor(scene: Scene, assets: AssetManager, private readonly targets: readonly TargetState[]) {
    const base = { color: '#ffffff', vertexColors: true, roughness: 0.7, metallic: 0.05 };
    this.mats = {
      idle: assets.material('range:target', base),
      lit: assets.material('range:target:lit', { ...base, emissive: '#f0a020', emissiveIntensity: 0.45 }),
      hit: assets.material('range:target:hit', { ...base, emissive: '#ffffff', emissiveIntensity: 0.55 }),
      head: assets.material('range:target:head', { ...base, emissive: '#ff5a2a', emissiveIntensity: 0.8 }),
    };
    let first: Mesh | null = null;
    for (const x of targets) {
      const m: Mesh = first ? first.clone(`range:${x.name}`) : buildDummy(scene);
      first ??= m;
      m.name = `range:${x.name}`;
      m.isPickable = false;
      m.receiveShadows = true;
      m.material = this.mats.idle;
      addShadowCaster(scene, m);
      this.meshes.push(m);
    }
    this.update();
  }

  /** Copia el estado de las dianas a las mallas (cada frame, sin asignaciones). */
  update(): void {
    for (let i = 0; i < this.targets.length; i++) {
      const x = this.targets[i] as TargetState;
      const m = this.meshes[i] as Mesh;
      m.position.set(x.pose.pos.x, x.pose.pos.y, x.pose.pos.z);
      const k = x.up * x.up * (3 - 2 * x.up);
      m.rotation.set(-(1 - k) * HALF_PI - x.wobble * 0.12, x.pose.yaw, 0);
      const mat = x.flashMs > 0 ? (x.flashHead ? this.mats.head : this.mats.hit) : x.lit ? this.mats.lit : this.mats.idle;
      if (m.material !== mat) m.material = mat;
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose(false, false);
    this.meshes.length = 0;
  }
}

function buildDummy(scene: Scene): Mesh {
  const parts = HITBOX_STAND.boxes.map((b) => {
    const c = COLORS[b.part] as Color4;
    const box = CreateBox(`range:${b.part}`, {
      width: b.max.x - b.min.x - GAP * 2, height: b.max.y - b.min.y - GAP * 2, depth: b.max.z - b.min.z - GAP * 2,
      faceColors: [c, c, c, c, c, c],
    }, scene);
    box.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
    return box;
  });
  const merged = Mesh.MergeMeshes(parts, true, true);
  if (!merged) throw new Error('range: no se pudo construir la diana');
  return merged;
}
