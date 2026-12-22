/**
 * Code skeleton: a TransformNode hierarchy (one node per bone; rest pose = translations only,
 * identity rotations, limbs hanging along -Y) linked to a Babylon Skeleton so that the whole body
 * is drawn as ONE skinned mesh per material (rigid skinning, 1 influence per vertex).
 *
 * Animate by writing `node(name).rotationQuaternion` / `.position`; the skeleton copies the node
 * transforms every frame. Weapons/effects can be parented to any bone node.
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Bone } from '@babylonjs/core/Bones/bone';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import { GeoBatch, tr, under } from '../geo';

export interface BoneSpec {
  name: string;
  parent: string | null;
  /** Rest offset from the parent joint (m). */
  x: number;
  y: number;
  z: number;
}

let rigCounter = 0;

export class Rig {
  readonly nodes: TransformNode[] = [];
  readonly skeleton: Skeleton;
  /** Model-space rest joint positions. */
  readonly restModel: Vector3[] = [];
  /** Rest local positions. */
  readonly restLocal: Vector3[] = [];
  private readonly index = new Map<string, number>();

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
   * Builds one skinned mesh per batch. `bounds` = conservative AABB in rig-root space covering
   * every pose (skinned bounds are not recomputed per frame).
   */
  buildSkinned(batches: Iterable<{ key: string; mat: Material; geo: GeoBatch }>, prefix: string, bounds: { min: Vector3; max: Vector3 }): Mesh[] {
    const out: Mesh[] = [];
    for (const b of batches) {
      const mesh = b.geo.build(`${prefix}:${b.key}`, this.scene, b.mat, this.root, { skinned: true });
      if (!mesh) continue;
      mesh.skeleton = this.skeleton;
      mesh.numBoneInfluencers = 1;
      mesh.isPickable = false;
      mesh.setBoundingInfo(new BoundingInfo(bounds.min, bounds.max));
      // the bounds are fixed in LOCAL space but must follow the root: with doNotSyncBoundingInfo the
      // body was culled against the place where it was first seen and vanished once the player moved
      mesh.doNotSyncBoundingInfo = false;
      mesh.metadata = { matKey: b.key };
      out.push(mesh);
    }
    return out;
  }

  dispose(): void {
    this.skeleton.dispose();
    for (const n of this.nodes) if (!n.isDisposed()) n.dispose(true, false);
  }
}

/** Per-material batch collection for skinned builds. */
export class SkinBatches {
  readonly map = new Map<string, { key: string; mat: Material; geo: GeoBatch }>();

  constructor(private readonly uvScaleOf: (mat: Material) => number) {}

  get(key: string, mat: Material): GeoBatch {
    let b = this.map.get(key);
    if (!b) {
      b = { key, mat, geo: new GeoBatch(this.uvScaleOf(mat)) };
      this.map.set(key, b);
    }
    return b.geo;
  }

  values(): IterableIterator<{ key: string; mat: Material; geo: GeoBatch }> {
    return this.map.values();
  }
}
