/**
 * What a soldier holds in the left hand while making a gesture, as others see it: the same models as the first person
 * (heldDevice.ts, heldGrenade.ts), shrunk to one mesh and gripped with the closed glove. Built the first time it is shown.
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AssetManager } from '../../engine/assets';
import { EntityModels, type EntityModelId } from '../entities/baked';
import type { PropKind } from './gestures';

type V3 = readonly [number, number, number];
interface Prop {
  file: EntityModelId;
  /** Groups of the model and where each one goes. */
  parts: readonly (readonly [group: string, x?: number, y?: number, z?: number])[];
  scale: number;
  /** Where its origin and its axes fall in the hand (frame of hands.ts). */
  at: V3;
  x: V3;
  y: V3;
  z: V3;
  /** Without the model: a box of this size. */
  size: V3;
}

const PROPS: Readonly<Record<PropKind, Prop>> = {
  tableta: { file: 'manos', parts: [['tableta'], ['tableta_boton', 0.08, 0.012, 0.0094]], scale: 1, at: [0.128, -0.1, 0], x: [-1, 0, 0], y: [0, 0, 1], z: [0, 1, 0], size: [0.2, 0.14, 0.02] },
  radio: { file: 'manos', parts: [['radio'], ['radio_ptt', 0.028, 0.034, 0]], scale: 1, at: [0.042, -0.104, 0.022], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0], size: [0.056, 0.13, 0.033] },
  detonador: { file: 'manos', parts: [['detonador'], ['detonador_boton', 0, 0.06, 0.001]], scale: 1, at: [0.0365, -0.102, -0.005], x: [-1, 0, 0], y: [0, 0, 1], z: [0, 1, 0], size: [0.034, 0.12, 0.034] },
  granada: { file: 'equipo', parts: [['frag']], scale: 0.86, at: [0.036, -0.092, 0.004], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0], size: [0.06, 0.09, 0.06] },
};

const shapes = new WeakMap<AssetManager, Map<string, VertexData>>();

function shapeOf(models: EntityModels, assets: AssetManager, kind: PropKind, made: boolean): VertexData {
  let m = shapes.get(assets);
  if (!m) shapes.set(assets, (m = new Map()));
  const key = `${kind}:${made}`;
  let d = m.get(key);
  if (!d) {
    const p = PROPS[kind];
    if (made) {
      const list = p.parts.map(([g, x = 0, y = 0, z = 0]) => (models.geometry(p.file, [g]) as VertexData).transform(Matrix.Translation(x, y, z)));
      d = list[0] as VertexData;
      if (list.length > 1) d.merge(list.slice(1));
    } else d = CreateBoxVertexData({ width: p.size[0], height: p.size[1], depth: p.size[2] });
    m.set(key, d);
  }
  return d;
}

export class HandProp {
  private readonly built = new Map<PropKind, Mesh>();
  private shown: Mesh | null = null;

  constructor(private readonly scene: Scene, private readonly assets: AssetManager, private readonly hand: TransformNode) {}

  /** `visibility`: that of the body. */
  show(kind: PropKind | null, visibility: number): void {
    const m = kind && this.mesh(kind);
    if (m !== this.shown) {
      this.shown?.setEnabled(false);
      m?.setEnabled(true);
      this.shown = m;
    }
    if (m) m.visibility = visibility;
  }

  get drawCalls(): number {
    return this.shown ? 1 : 0;
  }

  private mesh(kind: PropKind): Mesh {
    const hit = this.built.get(kind);
    if (hit) return hit;
    const p = PROPS[kind];
    const models = new EntityModels(this.assets, this.assets.graphics);
    const made = models.has(p.file, p.parts.map((q) => q[0]));
    const m = new Mesh(`avatar:prop:${kind}`, this.scene);
    shapeOf(models, this.assets, kind, made).applyToMesh(m);
    m.material = made ? models.material(p.file) : this.assets.material('avatar:prop', { color: '#2b2d28', roughness: 0.7, metallic: 0.1 });
    m.parent = this.hand;
    m.position.set(...p.at);
    m.scaling.setAll(p.scale);
    m.rotationQuaternion = Quaternion.RotationQuaternionFromAxis(new Vector3(...p.x), new Vector3(...p.y), new Vector3(...p.z));
    m.isPickable = false;
    m.receiveShadows = true;
    this.built.set(kind, m);
    return m;
  }

  dispose(): void {
    for (const m of this.built.values()) m.dispose(false, false);
    this.built.clear();
    this.shown = null;
  }
}
