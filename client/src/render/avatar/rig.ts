/**
 * Code skeleton: a TransformNode hierarchy (one node per bone; rest pose = translations only,
 * identity rotations, limbs hanging along -Y) linked to a Babylon Skeleton so that the whole body
 * is drawn as ONE skinned mesh per material (at most 2 influences per vertex).
 *
 * Animate by writing `node(name).rotationQuaternion` / `.position`; the skeleton copies the node
 * transforms every frame. Weapons/effects can be parented to any bone node.
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Bone } from '@babylonjs/core/Bones/bone';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { tr, under } from '../geo';
import { SkinGeo } from './skinGeo';

export interface BoneSpec {
  name: string;
  parent: string | null;
  /** Rest offset from the parent joint (m). */
  x: number;
  y: number;
  z: number;
}

/** What the geometry builders need from a skeleton: bone indices and rest frames. */
export interface RestFrames {
  idx(name: string): number;
  at(name: string, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number, sx?: number, sy?: number, sz?: number): Matrix;
  frame(name: string): Matrix;
}

/** Rest pose of a bone list without any scene object (geometry can be built and cached before the rig). */
export class RestPose implements RestFrames {
  private readonly index = new Map<string, number>();
  private readonly model: Vector3[] = [];

  constructor(specs: readonly BoneSpec[]) {
    specs.forEach((s, i) => {
      const p = s.parent ? (this.model[this.idx(s.parent)] as Vector3) : Vector3.Zero();
      this.model.push(new Vector3(p.x + s.x, p.y + s.y, p.z + s.z));
      this.index.set(s.name, i);
    });
  }

  idx(name: string): number {
    const i = this.index.get(name);
    if (i === undefined) throw new Error(`RestPose: unknown bone '${name}'`);
    return i;
  }

  at(name: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): Matrix {
    return under(this.frame(name), tr(x, y, z, rx, ry, rz, sx, sy, sz));
  }

  frame(name: string): Matrix {
    const p = this.model[this.idx(name)] as Vector3;
    return Matrix.Translation(p.x, p.y, p.z);
  }
}

/** Finished vertex buffers of one material (shareable between soldiers with the same look). */
export interface SkinData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors: Float32Array;
  indices: Uint16Array | Uint32Array;
  bones: Float32Array;
  weights: Float32Array;
}

export function freeze(g: SkinGeo): SkinData {
  const n = g.bones.length;
  const bones = new Float32Array(n * 4);
  const weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const w = g.w2[i] ?? 0;
    bones[i * 4] = g.bones[i] ?? 0;
    bones[i * 4 + 1] = g.bone2[i] ?? 0;
    weights[i * 4] = 1 - w;
    weights[i * 4 + 1] = w;
  }
  return {
    positions: new Float32Array(g.pos),
    normals: new Float32Array(g.nrm),
    uvs: new Float32Array(g.uv),
    colors: new Float32Array(g.col),
    indices: n > 65535 ? new Uint32Array(g.idx) : new Uint16Array(g.idx),
    bones,
    weights,
  };
}

let rigCounter = 0;

export class Rig implements RestFrames {
  readonly nodes: TransformNode[] = [];
  readonly skeleton: Skeleton;
  /** Model-space rest joint positions. */
  readonly restModel: Vector3[] = [];
  /** Rest local positions. */
  readonly restLocal: Vector3[] = [];
  private readonly index = new Map<string, number>();
  private posed: Skeleton | null = null;

  constructor(
    readonly scene: Scene,
    name: string,
    readonly root: TransformNode,
    specs: readonly BoneSpec[],
  ) {
    const id = ++rigCounter;
    this.skeleton = new Skeleton(`${name}:skel#${id}`, `${name}#${id}`, scene);
    const bones: Bone[] = [];
    specs.forEach((s, i) => {
      const parentIdx = s.parent ? this.index.get(s.parent) : undefined;
      if (s.parent && parentIdx === undefined) throw new Error(`Rig: parent '${s.parent}' must precede '${s.name}'`);
      const node = new TransformNode(`${name}:${s.name}#${id}`, scene);
      node.parent = parentIdx !== undefined ? (this.nodes[parentIdx] as TransformNode) : root;
      node.position.set(s.x, s.y, s.z);
      node.rotationQuaternion = Quaternion.Identity();
      this.nodes.push(node);
      this.index.set(s.name, i);
      const local = new Vector3(s.x, s.y, s.z);
      this.restLocal.push(local);
      const pm = parentIdx !== undefined ? (this.restModel[parentIdx] as Vector3) : Vector3.Zero();
      this.restModel.push(pm.add(local));
      const bone = new Bone(s.name, this.skeleton, parentIdx !== undefined ? (bones[parentIdx] as Bone) : null, Matrix.Translation(s.x, s.y, s.z));
      bone.linkTransformNode(node);
      bones.push(bone);
    });
  }

  has(name: string): boolean {
    return this.index.has(name);
  }

  idx(name: string): number {
    const i = this.index.get(name);
    if (i === undefined) throw new Error(`Rig: unknown bone '${name}'`);
    return i;
  }

  node(name: string): TransformNode {
    return this.nodes[this.idx(name)] as TransformNode;
  }

  /** Model-space matrix for a part attached to bone `name` (offset/rotation relative to the joint). */
  at(name: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): Matrix {
    return under(this.frame(name), tr(x, y, z, rx, ry, rz, sx, sy, sz));
  }

  /** Model-space rest frame of a bone (translation only). */
  frame(name: string): Matrix {
    const p = this.restModel[this.idx(name)] as Vector3;
    return Matrix.Translation(p.x, p.y, p.z);
  }

  resetPose(): void {
    this.nodes.forEach((n, i) => {
      n.position.copyFrom(this.restLocal[i] as Vector3);
      (n.rotationQuaternion as Quaternion).set(0, 0, 0, 1);
      n.scaling.set(1, 1, 1);
    });
  }

  /**
   * Builds one skinned mesh per part. `bounds` = conservative AABB in rig-root space covering
   * every pose (skinned bounds are not recomputed per frame).
   */
  buildSkinned(parts: Iterable<{ key: string; mat: Material; data: SkinData; bind?: ReadonlyMap<string, Matrix> | null }>, prefix: string, bounds: { min: Vector3; max: Vector3 }): Mesh[] {
    const out: Mesh[] = [];
    for (const p of parts) {
      const d = p.data;
      if (d.indices.length === 0) continue;
      const mesh = new Mesh(`${prefix}:${p.key}`, this.scene);
      const vd = new VertexData();
      vd.positions = d.positions;
      vd.normals = d.normals;
      vd.uvs = d.uvs;
      vd.colors = d.colors;
      vd.indices = d.indices;
      vd.applyToMesh(mesh, false);
      mesh.setVerticesData(VertexBuffer.MatricesIndicesKind, d.bones, false);
      mesh.setVerticesData(VertexBuffer.MatricesWeightsKind, d.weights, false);
      mesh.material = p.mat;
      mesh.parent = this.root;
      mesh.skeleton = p.bind ? this.bound(p.bind) : this.skeleton;
      mesh.numBoneInfluencers = p.bind ? 4 : 2;
      mesh.hasVertexAlpha = false;
      mesh.isPickable = false;
      mesh.setBoundingInfo(new BoundingInfo(bounds.min, bounds.max));
      // the bounds are fixed in LOCAL space but must follow the root: with doNotSyncBoundingInfo the
      // body was culled against the place where it was first seen and vanished once the player moved
      mesh.doNotSyncBoundingInfo = false;
      mesh.metadata = { matKey: p.key };
      out.push(mesh);
    }
    return out;
  }

  /**
   * Second skeleton moved by the same nodes, for meshes modelled in another pose (arms apart instead of hanging).
   * `bind` holds the model-space matrix of each bone in that pose.
   */
  private bound(bind: ReadonlyMap<string, Matrix>): Skeleton {
    if (this.posed) return this.posed;
    const sk = new Skeleton(`${this.skeleton.name}:bind`, `${this.skeleton.id}:bind`, this.scene);
    const bones: Bone[] = [];
    this.skeleton.bones.forEach((b, i) => {
      const up = b.getParent();
      const at = (x: Bone): Matrix => bind.get(x.name) ?? x.getAbsoluteInverseBindMatrix().clone().invert();
      const local = up ? at(b).multiply(Matrix.Invert(at(up))) : at(b).clone();
      const bone = new Bone(b.name, sk, up ? (bones[this.skeleton.bones.indexOf(up)] as Bone) : null, local.clone(), local.clone(), local);
      bone.linkTransformNode(this.nodes[i] as TransformNode);
      bones.push(bone);
    });
    return (this.posed = sk);
  }

  dispose(): void {
    this.posed?.dispose();
    this.skeleton.dispose();
    for (const n of this.nodes) if (!n.isDisposed()) n.dispose(true, false);
  }
}

/** Per-material batch collection for skinned builds (`tile` = metres per texture repeat of each key). */
export class SkinBatches<K extends string = string> {
  readonly map = new Map<K, SkinGeo>();

  constructor(private readonly tile: Readonly<Record<K, number>>) {}

  get(key: K): SkinGeo {
    let g = this.map.get(key);
    if (!g) this.map.set(key, (g = new SkinGeo(1 / this.tile[key])));
    return g;
  }
}
