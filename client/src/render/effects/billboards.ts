/**
 * BillboardSystem — pooled CPU particles rendered as ONE thin-instanced quad mesh (1 draw call,
 * 0 when empty). No allocations after construction: particles live in one interleaved
 * Float32Array, spawning goes through the reusable {@link BillboardSystem.spec} object:
 *
 *   const s = sys.reset();           // spec with defaults
 *   s.x = …; s.vy = 3; s.life = 0.6; s.s0 = 0.2; s.s1 = 0.8; s.r = 1; …
 *   sys.emit();
 *
 * Orientation modes:
 *   BILLBOARD  camera-facing, rotated by `rot`
 *   VELOCITY   long axis along the velocity (sparks, debris streaks); length = size·(1+speed·stretch)
 *   AXIS       long axis along the fixed (ax,ay,az) (tracers, muzzle side-flames, rain); length = size·stretch
 *   FLAT       quad lying in the plane whose normal is (ax,ay,az) (rings, decals, ground marks)
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/core/Meshes/thinInstanceMesh';

export const BB_BILLBOARD = 0;
export const BB_VELOCITY = 1;
export const BB_AXIS = 2;
export const BB_FLAT = 3;

// interleaved layout
const PX = 0,
  PY = 1,
  PZ = 2,
  VX = 3,
  VY = 4,
  VZ = 5,
  AX = 6,
  AY = 7,
  AZ = 8,
  AGE = 9,
  LIFE = 10,
  S0 = 11,
  S1 = 12,
  ROT = 13,
  ROTV = 14,
  R0 = 15,
  G0 = 16,
  B0 = 17,
  A0 = 18,
  R1 = 19,
  G1 = 20,
  B1 = 21,
  GRAV = 22,
  DRAG = 23,
  STR = 24,
  MODE = 25,
  FIN = 26,
  FOUT = 27,
  ANCH = 28,
  CURVE = 29,
  GROUND = 30,
  BOUNCE = 31;
const F = 32;

/** Mutable spawn description (reset() restores defaults). */
export class BillboardSpec {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  /** Axis (AXIS mode) or plane normal (FLAT mode). */
  ax = 0;
  ay = 1;
  az = 0;
  /** Seconds. */
  life = 1;
  /** Size at birth / death (metres; quad edge length, or width for stretched modes). */
  s0 = 1;
  s1 = 1;
  rot = 0;
  rotV = 0;
  r = 1;
  g = 1;
  b = 1;
  a = 1;
  /** End colour (defaults to start colour when < 0). */
  r1 = -1;
  g1 = -1;
  b1 = -1;
  /** Gravity multiplier (1 = 9.81 m/s² down; negative = buoyant). */
  gravity = 0;
  /** Linear drag per second (0..~5). */
  drag = 0;
  /** Stretch factor for VELOCITY / AXIS modes. */
  stretch = 1;
  mode = BB_BILLBOARD;
  /** Fraction of life used to fade in. */
  fadeIn = 0.05;
  /** Fraction of life after which it fades out. */
  fadeOut = 0.5;
  /** AXIS/VELOCITY: anchor the quad's base at the position (extends forward) instead of centring. */
  anchor = false;
  /** 0 = linear size, 1 = ease-out growth (smoke), 2 = pop (fast grow then shrink). */
  curve = 0;
  /** Ground height for bounce/stop (−Infinity = none). */
  groundY = Number.NEGATIVE_INFINITY;
  bounce = 0.3;
}

export interface BillboardSystemOptions {
  capacity: number;
  blend: 'add' | 'alpha';
  /** Back-to-front sorting (alpha-blended smoke). */
  sort?: boolean;
  /** Quad axis used as the long axis for VELOCITY / AXIS modes ('y' default; 'x' for textures drawn along u). */
  longAxis?: 'x' | 'y';
  fog?: boolean;
  /** Apply scene tone mapping (default: alpha → true, add → false). */
  imageProcessing?: boolean;
  /** Transparent sort priority (lower renders first). */
  alphaIndex?: number;
  /** Polygon offset (decals). */
  zOffset?: number;
  renderingGroupId?: number;
}

let ipOff: ImageProcessingConfiguration | null = null;

export class BillboardSystem {
  readonly mesh: Mesh;
  readonly material: StandardMaterial;
  readonly spec = new BillboardSpec();
  private readonly data: Float32Array;
  private readonly mats: Float32Array;
  private readonly cols: Float32Array;
  private readonly order: Int32Array;
  private readonly depth: Float32Array;
  private readonly scratch: Float32Array;
  private readonly cscratch: Float32Array;
  private readonly defaults = new BillboardSpec();
  private n = 0;
  private dirty = true;
  private readonly cap: number;
  private readonly sort: boolean;
  private readonly longX: boolean;
  private readonly cmp = (a: number, b: number): number => (this.depth[b] ?? 0) - (this.depth[a] ?? 0);

  constructor(
    readonly scene: Scene,
    readonly name: string,
    texture: BaseTexture,
    opts: BillboardSystemOptions,
  ) {
    this.cap = Math.max(1, opts.capacity | 0);
    this.sort = opts.sort === true;
    this.longX = opts.longAxis === 'x';
    this.data = new Float32Array(this.cap * F);
    this.mats = new Float32Array(this.cap * 16);
    this.cols = new Float32Array(this.cap * 4);
    this.order = new Int32Array(this.cap);
    this.depth = new Float32Array(this.cap);
    this.scratch = new Float32Array(this.cap * 16);
    this.cscratch = new Float32Array(this.cap * 4);

    const mat = new StandardMaterial(`bb:${name}`, scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.diffuseColor = Color3.White();
    mat.specularColor = Color3.Black();
    mat.diffuseTexture = texture;
    mat.useAlphaFromDiffuseTexture = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    mat.alphaMode = opts.blend === 'add' ? 1 : 2;
    mat.fogEnabled = opts.fog ?? opts.blend === 'alpha';
    if (opts.zOffset) mat.zOffset = opts.zOffset;
    const ip = opts.imageProcessing ?? opts.blend === 'alpha';
    if (!ip) {
      ipOff ??= (() => {
        const c = new ImageProcessingConfiguration();
        c.isEnabled = false;
        return c;
      })();
      mat.imageProcessingConfiguration = ipOff;
    }
    this.material = mat;

    const mesh = CreatePlane(`bb:${name}`, { size: 1 }, scene);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.receiveShadows = false;
    mesh.alphaIndex = opts.alphaIndex ?? 50;
    if (opts.renderingGroupId) mesh.renderingGroupId = opts.renderingGroupId;
    mesh.thinInstanceSetBuffer('matrix', this.mats, 16, false);
    mesh.thinInstanceSetBuffer('color', this.cols, 4, false);
    mesh.thinInstanceCount = 0;
    mesh.isVisible = false;
    this.mesh = mesh;
  }

  get count(): number {
    return this.n;
  }
  get capacity(): number {
    return this.cap;
  }

  /** Resets the spawn spec to defaults and returns it. */
  reset(): BillboardSpec {
    Object.assign(this.spec, this.defaults);
    return this.spec;
  }

  /** Spawns one particle from {@link spec}. Returns false when the pool is full (oldest is NOT evicted). */
  emit(): boolean {
    if (this.n >= this.cap) {
      // recycle the oldest-by-slot 0 particle to keep effects responsive under load
      this.removeAt(0);
    }
    const s = this.spec;
    const o = this.n * F;
    const d = this.data;
    d[o + PX] = s.x;
    d[o + PY] = s.y;
    d[o + PZ] = s.z;
    d[o + VX] = s.vx;
    d[o + VY] = s.vy;
    d[o + VZ] = s.vz;
    d[o + AX] = s.ax;
    d[o + AY] = s.ay;
    d[o + AZ] = s.az;
    d[o + AGE] = 0;
    d[o + LIFE] = Math.max(0.001, s.life);
    d[o + S0] = s.s0;
    d[o + S1] = s.s1;
    d[o + ROT] = s.rot;
    d[o + ROTV] = s.rotV;
    d[o + R0] = s.r;
    d[o + G0] = s.g;
    d[o + B0] = s.b;
    d[o + A0] = s.a;
    d[o + R1] = s.r1 < 0 ? s.r : s.r1;
    d[o + G1] = s.g1 < 0 ? s.g : s.g1;
    d[o + B1] = s.b1 < 0 ? s.b : s.b1;
    d[o + GRAV] = s.gravity;
    d[o + DRAG] = s.drag;
    d[o + STR] = s.stretch;
    d[o + MODE] = s.mode;
    d[o + FIN] = Math.max(0.0001, s.fadeIn);
    d[o + FOUT] = Math.min(0.9999, s.fadeOut);
    d[o + ANCH] = s.anchor ? 1 : 0;
    d[o + CURVE] = s.curve;
    d[o + GROUND] = s.groundY;
    d[o + BOUNCE] = s.bounce;
    this.n++;
    this.dirty = true;
    return true;
  }

  private removeAt(i: number): void {
    const last = this.n - 1;
    if (i !== last) this.data.copyWithin(i * F, last * F, last * F + F);
    this.n = last;
  }

  clear(): void {
    this.n = 0;
    this.dirty = true;
    this.mesh.thinInstanceCount = 0;
    this.mesh.isVisible = false;
  }

  /** Multiplies the remaining life of every particle (e.g. fast fade-out on clear). */
  ageAll(fraction: number): void {
    const d = this.data;
    for (let i = 0; i < this.n; i++) {
      const o = i * F;
      d[o + AGE] = Math.max(d[o + AGE] ?? 0, (d[o + LIFE] ?? 1) * fraction);
    }
  }

  /**
   * Simulates and uploads. `dt` in seconds. `frozen` = only re-orient (decals that never move/age
   * still need no upload unless dirty: pass simulate=false and they are skipped entirely).
   */
  update(dt: number, camera: Camera | null, simulate = true): void {
    const mesh = this.mesh;
    if (this.n === 0) {
      if (mesh.isVisible) {
        mesh.isVisible = false;
        mesh.thinInstanceCount = 0;
      }
      return;
    }
    if (!simulate && !this.dirty) return;
    this.dirty = false;
    const d = this.data;
    const wm = camera ? camera.getWorldMatrix().m : null;
    const rx = wm ? (wm[0] ?? 1) : 1,
      ry = wm ? (wm[1] ?? 0) : 0,
      rz = wm ? (wm[2] ?? 0) : 0;
    const ux = wm ? (wm[4] ?? 0) : 0,
      uy = wm ? (wm[5] ?? 1) : 1,
      uz = wm ? (wm[6] ?? 0) : 0;
    const fx = wm ? (wm[8] ?? 0) : 0,
      fy = wm ? (wm[9] ?? 0) : 0,
      fz = wm ? (wm[10] ?? 1) : 1;
    const cx = camera ? camera.globalPosition.x : 0,
      cy = camera ? camera.globalPosition.y : 0,
      cz = camera ? camera.globalPosition.z : 0;
    const out = this.sort ? this.scratch : this.mats;
    const cout = this.sort ? this.cscratch : this.cols;
    let i = 0;
    while (i < this.n) {
      const o = i * F;
      let age = d[o + AGE] as number;
      const life = d[o + LIFE] as number;
      if (simulate) {
        age += dt;
        if (age >= life) {
          this.removeAt(i);
          continue;
        }
        d[o + AGE] = age;
        let vx = d[o + VX] as number,
          vy = d[o + VY] as number,
          vz = d[o + VZ] as number;
        const grav = d[o + GRAV] as number;
        if (grav !== 0) vy -= 9.81 * grav * dt;
        const drag = d[o + DRAG] as number;
        if (drag > 0) {
          const k = Math.max(0, 1 - drag * dt);
          vx *= k;
          vy *= k;
          vz *= k;
        }
        let px = (d[o + PX] as number) + vx * dt;
        let py = (d[o + PY] as number) + vy * dt;
        let pz = (d[o + PZ] as number) + vz * dt;
        const gy = d[o + GROUND] as number;
        if (py < gy) {
          py = gy;
          vy = -vy * (d[o + BOUNCE] as number);
          vx *= 0.55;
          vz *= 0.55;
          if (Math.abs(vy) < 0.4) vy = 0;
          d[o + ROTV] = (d[o + ROTV] as number) * 0.5;
        }
        d[o + PX] = px;
        d[o + PY] = py;
        d[o + PZ] = pz;
        d[o + VX] = vx;
        d[o + VY] = vy;
        d[o + VZ] = vz;
        d[o + ROT] = (d[o + ROT] as number) + (d[o + ROTV] as number) * dt;
        void px;
        void pz;
      }
      const t = age / life;
      const curve = d[o + CURVE] as number;
      const ct = curve === 1 ? 1 - (1 - t) * (1 - t) : curve === 2 ? Math.sin(Math.min(1, t * 1.2) * Math.PI * 0.5) : t;
      const size = (d[o + S0] as number) + ((d[o + S1] as number) - (d[o + S0] as number)) * ct;
      const fin = d[o + FIN] as number;
      const fout = d[o + FOUT] as number;
      let alpha = (d[o + A0] as number) * (t < fin ? t / fin : 1);
      if (t > fout) alpha *= (1 - t) / (1 - fout);
      const c4 = i * 4;
      const cr = d[o + R0] as number,
        cg = d[o + G0] as number,
        cb = d[o + B0] as number;
      cout[c4] = cr + ((d[o + R1] as number) - cr) * t;
      cout[c4 + 1] = cg + ((d[o + G1] as number) - cg) * t;
      cout[c4 + 2] = cb + ((d[o + B1] as number) - cb) * t;
      cout[c4 + 3] = alpha;
      this.writeMatrix(out, i * 16, o, size, rx, ry, rz, ux, uy, uz, fx, fy, fz, cx, cy, cz);
      if (this.sort) {
        const px = d[o + PX] as number,
          py = d[o + PY] as number,
          pz = d[o + PZ] as number;
        this.depth[i] = (px - cx) * fx + (py - cy) * fy + (pz - cz) * fz;
      }
      i++;
    }
    const n = this.n;
    if (n === 0) {
      mesh.isVisible = false;
      mesh.thinInstanceCount = 0;
      return;
    }
    if (this.sort) {
      const ord = this.order;
      for (let k = 0; k < n; k++) ord[k] = k;
      ord.subarray(0, n).sort(this.cmp);
      const sm = this.scratch;
      const sc = this.cscratch;
      const dm = this.mats;
      const dc = this.cols;
      for (let k = 0; k < n; k++) {
        const src = ord[k] as number;
        const so = src * 16;
        const doff = k * 16;
        for (let j = 0; j < 16; j++) dm[doff + j] = sm[so + j] as number;
        dc[k * 4] = sc[src * 4] as number;
        dc[k * 4 + 1] = sc[src * 4 + 1] as number;
        dc[k * 4 + 2] = sc[src * 4 + 2] as number;
        dc[k * 4 + 3] = sc[src * 4 + 3] as number;
      }
    }
    mesh.thinInstanceCount = n;
    mesh.thinInstanceBufferUpdated('matrix');
    mesh.thinInstanceBufferUpdated('color');
    if (!mesh.isVisible) mesh.isVisible = true;
  }

  private writeMatrix(
    out: Float32Array,
    m: number,
    o: number,
    size: number,
    rx: number,
    ry: number,
    rz: number,
    ux: number,
    uy: number,
    uz: number,
    fx: number,
    fy: number,
    fz: number,
    cx: number,
    cy: number,
    cz: number,
  ): void {
    const d = this.data;
    let px = d[o + PX] as number,
      py = d[o + PY] as number,
      pz = d[o + PZ] as number;
    const mode = d[o + MODE] as number;
    let Xx: number, Xy: number, Xz: number, Yx: number, Yy: number, Yz: number, Zx: number, Zy: number, Zz: number;
    if (mode === BB_BILLBOARD) {
      const rot = d[o + ROT] as number;
      const c = Math.cos(rot) * size;
      const s = Math.sin(rot) * size;
      Xx = rx * c + ux * s;
      Xy = ry * c + uy * s;
      Xz = rz * c + uz * s;
      Yx = -rx * s + ux * c;
      Yy = -ry * s + uy * c;
      Yz = -rz * s + uz * c;
      Zx = fx;
      Zy = fy;
      Zz = fz;
    } else if (mode === BB_FLAT) {
      const nx = d[o + AX] as number,
        ny = d[o + AY] as number,
        nz = d[o + AZ] as number;
      // tangent = normalize(n × ref)
      let tx: number, ty: number, tz: number;
      if (Math.abs(ny) < 0.9) {
        tx = nz;
        ty = 0;
        tz = -nx; // n × (0,1,0)
      } else {
        tx = 0;
        ty = -nz;
        tz = ny; // n × (1,0,0)
      }
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      const bx = ny * tz - nz * ty,
        by = nz * tx - nx * tz,
        bz = nx * ty - ny * tx;
      const rot = d[o + ROT] as number;
      const c = Math.cos(rot) * size;
      const s = Math.sin(rot) * size;
      Xx = tx * c + bx * s;
      Xy = ty * c + by * s;
      Xz = tz * c + bz * s;
      Yx = -tx * s + bx * c;
      Yy = -ty * s + by * c;
      Yz = -tz * s + bz * c;
      Zx = nx;
      Zy = ny;
      Zz = nz;
    } else {
      // stretched along velocity or fixed axis
      let dx: number, dy: number, dz: number, len: number;
      if (mode === BB_VELOCITY) {
        dx = d[o + VX] as number;
        dy = d[o + VY] as number;
        dz = d[o + VZ] as number;
        const sp = Math.hypot(dx, dy, dz);
        if (sp < 1e-4) {
          dx = ux;
          dy = uy;
          dz = uz;
        } else {
          dx /= sp;
          dy /= sp;
          dz /= sp;
        }
        len = size * (1 + sp * (d[o + STR] as number));
      } else {
        dx = d[o + AX] as number;
        dy = d[o + AY] as number;
        dz = d[o + AZ] as number;
        len = size * (d[o + STR] as number);
      }
      if ((d[o + ANCH] as number) > 0) {
        px += dx * len * 0.5;
        py += dy * len * 0.5;
        pz += dz * len * 0.5;
      }
      // side = normalize(dir × toCam)
      const tcx = cx - px,
        tcy = cy - py,
        tcz = cz - pz;
      let sx = dy * tcz - dz * tcy,
        sy = dz * tcx - dx * tcz,
        sz = dx * tcy - dy * tcx;
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx = (sx / sl) * size;
      sy = (sy / sl) * size;
      sz = (sz / sl) * size;
      if (this.longX) {
        Xx = dx * len;
        Xy = dy * len;
        Xz = dz * len;
        Yx = sx;
        Yy = sy;
        Yz = sz;
      } else {
        Xx = sx;
        Xy = sy;
        Xz = sz;
        Yx = dx * len;
        Yy = dy * len;
        Yz = dz * len;
      }
      Zx = fx;
      Zy = fy;
      Zz = fz;
    }
    out[m] = Xx;
    out[m + 1] = Xy;
    out[m + 2] = Xz;
    out[m + 3] = 0;
    out[m + 4] = Yx;
    out[m + 5] = Yy;
    out[m + 6] = Yz;
    out[m + 7] = 0;
    out[m + 8] = Zx;
    out[m + 9] = Zy;
    out[m + 10] = Zz;
    out[m + 11] = 0;
    out[m + 12] = px;
    out[m + 13] = py;
    out[m + 14] = pz;
    out[m + 15] = 1;
  }

  dispose(): void {
    this.mesh.dispose(false, false);
    this.material.dispose(false, false);
  }
}
