/**
 * Ejected shell casings: pooled thin instances of one small brass cylinder with simple physics
 * (gravity, tumbling, ground bounce via sceneRegistry.sampleGround, settle, fade). 1 draw call.
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import { sampleGround } from '../sceneRegistry';
import '@babylonjs/core/Meshes/thinInstanceMesh';

const F = 14; // px,py,pz,vx,vy,vz,yaw,pitch,roll,wy,wp,age,scale,groundY

export class ShellPool {
  readonly mesh: Mesh;
  private readonly d: Float32Array;
  private readonly mats: Float32Array;
  private n = 0;
  private readonly tq = new Quaternion();
  private readonly tm = new Matrix();
  private readonly ts = new Vector3();
  private readonly tp = new Vector3();
  private seed = 1;

  constructor(
    readonly scene: Scene,
    material: Material,
    readonly capacity = 48,
    readonly lifeS = 5,
  ) {
    this.d = new Float32Array(capacity * F);
    this.mats = new Float32Array(capacity * 16);
    const mesh = CreateCylinder('fx:shell', { diameter: 0.011, height: 0.045, tessellation: 8 }, scene);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer('matrix', this.mats, 16, false);
    mesh.thinInstanceCount = 0;
    mesh.isVisible = false;
    this.mesh = mesh;
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  get count(): number {
    return this.n;
  }

  /** Ejects a casing at (x,y,z) towards (dx,dy,dz) (unit, usually the weapon's right). scale 1 = rifle. */
  spawn(x: number, y: number, z: number, dx: number, dy: number, dz: number, scale = 1): void {
    if (this.n >= this.capacity) {
      // drop the oldest (slot 0) by moving the last into it
      this.d.copyWithin(0, (this.n - 1) * F, this.n * F);
      this.n--;
    }
    const o = this.n * F;
    const d = this.d;
    const sp = 1.8 + this.rnd() * 1.2;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = dx * sp + (this.rnd() - 0.5) * 0.6;
    d[o + 4] = dy * sp + 1.4 + this.rnd() * 0.9;
    d[o + 5] = dz * sp + (this.rnd() - 0.5) * 0.6;
    d[o + 6] = this.rnd() * Math.PI * 2;
    d[o + 7] = Math.PI / 2;
    d[o + 8] = 0;
    d[o + 9] = (this.rnd() - 0.5) * 30;
    d[o + 10] = (this.rnd() - 0.5) * 40;
    d[o + 11] = 0;
    d[o + 12] = scale;
    const g = sampleGround(this.scene, x, z, y);
    d[o + 13] = Number.isFinite(g) ? g : y - 1.6;
    this.n++;
  }

  clear(): void {
    this.n = 0;
    this.mesh.thinInstanceCount = 0;
    this.mesh.isVisible = false;
  }

  update(dt: number): void {
    if (this.n === 0) {
      if (this.mesh.isVisible) this.mesh.isVisible = false;
      return;
    }
    const d = this.d;
    let i = 0;
    while (i < this.n) {
      const o = i * F;
      const age = (d[o + 11] as number) + dt;
      if (age >= this.lifeS) {
        const last = (this.n - 1) * F;
        if (o !== last) d.copyWithin(o, last, last + F);
        this.n--;
        continue;
      }
      d[o + 11] = age;
      const gy = (d[o + 13] as number) + 0.006;
      let py = d[o + 1] as number;
      let vy = d[o + 4] as number;
      if (py > gy || vy > 0) {
        vy -= 9.81 * dt;
        d[o] = (d[o] as number) + (d[o + 3] as number) * dt;
        py += vy * dt;
        d[o + 2] = (d[o + 2] as number) + (d[o + 5] as number) * dt;
        d[o + 6] = (d[o + 6] as number) + (d[o + 9] as number) * dt;
        d[o + 7] = (d[o + 7] as number) + (d[o + 10] as number) * dt;
        if (py <= gy) {
          py = gy;
          if (Math.abs(vy) > 1.2) {
            vy = -vy * 0.3;
            d[o + 3] = (d[o + 3] as number) * 0.45;
            d[o + 5] = (d[o + 5] as number) * 0.45;
            d[o + 9] = (d[o + 9] as number) * 0.5;
            d[o + 10] = (d[o + 10] as number) * 0.4;
          } else {
            // settle lying on its side
            vy = 0;
            d[o + 3] = 0;
            d[o + 5] = 0;
            d[o + 7] = Math.PI / 2;
          }
        }
        d[o + 1] = py;
        d[o + 4] = vy;
      }
      const fade = age > this.lifeS - 0.6 ? (this.lifeS - age) / 0.6 : 1;
      const sc = (d[o + 12] as number) * fade;
      this.ts.set(sc, sc, sc);
      this.tp.set(d[o] as number, py, d[o + 2] as number);
      Quaternion.RotationYawPitchRollToRef(d[o + 6] as number, d[o + 7] as number, d[o + 8] as number, this.tq);
      Matrix.ComposeToRef(this.ts, this.tq, this.tp, this.tm);
      this.mats.set(this.tm.m, i * 16);
      i++;
    }
    this.mesh.thinInstanceCount = this.n;
    if (this.n > 0) this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.isVisible = this.n > 0;
  }

  dispose(): void {
    this.mesh.dispose(false, false);
  }
}
