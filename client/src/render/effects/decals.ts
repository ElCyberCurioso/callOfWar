/**
 * DecalRing — FIFO ring buffer of flat, surface-aligned quads (bullet holes, scorch marks) drawn as
 * one thin-instanced mesh. Oldest decals are overwritten; decals fade out at the end of their life.
 * No allocations after construction.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/core/Meshes/thinInstanceMesh';

export class DecalRing {
  readonly mesh: Mesh;
  readonly material: StandardMaterial;
  private readonly mats: Float32Array;
  private readonly cols: Float32Array;
  private readonly baseA: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private next = 0;
  private filled = 0;
  private max: number;
  private live = 0;
  private dirty = false;
  private acc = 0;

  constructor(
    scene: Scene,
    name: string,
    texture: BaseTexture,
    readonly capacity: number,
    max: number,
  ) {
    this.max = Math.min(capacity, max);
    this.mats = new Float32Array(capacity * 16);
    this.cols = new Float32Array(capacity * 4);
    this.baseA = new Float32Array(capacity);
    this.age = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    const mat = new StandardMaterial(`decal:${name}`, scene);
    mat.diffuseTexture = texture;
    mat.useAlphaFromDiffuseTexture = true;
    mat.diffuseColor = Color3.White();
    mat.emissiveColor = new Color3(0.08, 0.08, 0.08);
    mat.specularColor = Color3.Black();
    mat.disableLighting = false;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.zOffset = -2;
    mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    mat.alphaMode = 2;
    mat.maxSimultaneousLights = 2;
    this.material = mat;
    const mesh = CreatePlane(`decal:${name}`, { size: 1 }, scene);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.alphaIndex = 1;
    mesh.receiveShadows = false;
    mesh.thinInstanceSetBuffer('matrix', this.mats, 16, false);
    mesh.thinInstanceSetBuffer('color', this.cols, 4, false);
    mesh.thinInstanceCount = 0;
    mesh.isVisible = false;
    this.mesh = mesh;
  }

  get count(): number {
    return this.live;
  }

  setMax(max: number): void {
    const m = Math.max(0, Math.min(this.capacity, max | 0));
    if (m !== this.max) {
      this.max = m;
      this.clear();
    }
  }

  clear(): void {
    this.next = 0;
    this.filled = 0;
    this.live = 0;
    this.mesh.thinInstanceCount = 0;
    this.mesh.isVisible = false;
  }

  /** Adds a decal at (x,y,z) on a surface with unit normal (nx,ny,nz). */
  add(x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number, rot: number, r: number, g: number, b: number, a: number, lifeS: number): void {
    if (this.max <= 0) return;
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    if (this.filled < this.max) this.filled++;
    // basis: Z = normal (quad faces -Z → visible from the normal side requires facing +normal)
    let tx: number, ty: number, tz: number;
    if (Math.abs(ny) < 0.9) {
      tx = nz;
      ty = 0;
      tz = -nx;
    } else {
      tx = 0;
      ty = -nz;
      tz = ny;
    }
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    const bx = ny * tz - nz * ty,
      by = nz * tx - nx * tz,
      bz = nx * ty - ny * tx;
    const c = Math.cos(rot) * size;
    const s = Math.sin(rot) * size;
    const m = i * 16;
    const M = this.mats;
    // plane mesh faces -Z: map local -Z to +normal so the front face is visible (Z axis = -n)
    M[m] = tx * c + bx * s;
    M[m + 1] = ty * c + by * s;
    M[m + 2] = tz * c + bz * s;
    M[m + 3] = 0;
    M[m + 4] = -tx * s + bx * c;
    M[m + 5] = -ty * s + by * c;
    M[m + 6] = -tz * s + bz * c;
    M[m + 7] = 0;
    M[m + 8] = -nx;
    M[m + 9] = -ny;
    M[m + 10] = -nz;
    M[m + 11] = 0;
    M[m + 12] = x + nx * 0.004;
    M[m + 13] = y + ny * 0.004;
    M[m + 14] = z + nz * 0.004;
    M[m + 15] = 1;
    const o = i * 4;
    this.cols[o] = r;
    this.cols[o + 1] = g;
    this.cols[o + 2] = b;
    this.cols[o + 3] = a;
    this.baseA[i] = a;
    this.age[i] = 0;
    this.life[i] = lifeS;
    this.live = this.filled;
    this.dirty = true;
  }

  update(dt: number): void {
    if (this.filled === 0) return;
    // ageing/fade is evaluated at ~8 Hz (cheap; decals fade slowly)
    this.acc += dt;
    if (this.acc >= 0.125) {
      const step = this.acc;
      this.acc = 0;
      for (let i = 0; i < this.filled; i++) {
        const life = this.life[i] as number;
        const age = (this.age[i] as number) + step;
        this.age[i] = age;
        const t = age / life;
        const a = t >= 1 ? 0 : t > 0.75 ? ((1 - t) / 0.25) * (this.baseA[i] as number) : (this.baseA[i] as number);
        if (this.cols[i * 4 + 3] !== a) {
          this.cols[i * 4 + 3] = a;
          this.dirty = true;
        }
      }
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.mesh.thinInstanceCount = this.filled;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('color');
    this.mesh.isVisible = true;
  }

  dispose(): void {
    this.mesh.dispose(false, false);
    this.material.dispose(false, false);
  }
}
