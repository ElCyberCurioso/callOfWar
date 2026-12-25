/**
 * Dibujo de las dianas. El modelo (tools/blender/dianas.py) llena de frente las cajas de impacto de la simulación;
 * sin él (preset más bajo o sin red) se dibujan esas mismas cajas. En los dos casos lo que se ve es lo que recibe el
 * disparo, y lo que queda fuera (bisagra, base, carro y vía) es soporte pegado al suelo.
 *
 * Una malla por pieza con instancias: quince dianas cuestan lo mismo que una. El movimiento está en `targetMotion.ts`.
 */
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import type { Material } from '@babylonjs/core/Materials/material';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { CreateBoxVertexData } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreatePlaneVertexData } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { CreateSphereVertexData } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { HITBOX_STAND, type HitboxPart } from '@zf/shared/sim/hitbox';
import type { Vec3 } from '@zf/shared/types/math';
import type { AssetManager } from '../engine/assets';
import { EntityModels, entityMaps } from '../render/entities/baked';
import { PartPool } from '../render/entities/parts';
import { addShadowCaster } from '../render/sceneRegistry';
import { AXLES, BEACON, CYLINDER, HINGE, hingeY, hingeZ, NECK, REST, ROD, SHOULDER, TargetMotion, TRACK_Z } from './targetMotion';
import { FREE_POPUP_IDS, type TargetState } from './targets';

/** Partes que se mueven (se envían cada fotograma) y soportes fijos (una sola vez). */
const MOVING = ['cuerpo', 'cabeza', 'brazos', 'pivote', 'cilindro', 'vastago', 'carro', 'rueda'] as const;
const FIXED = ['lastre', 'maquina', 'via', 'tope'] as const;
type PartId = (typeof MOVING)[number] | (typeof FIXED)[number];
const ALL: readonly PartId[] = [...MOVING, ...FIXED];
/** Partes que son cuerpo: reciben balas, marcas y destello. */
const BODY = ['cuerpo', 'cabeza', 'brazos'] as const;
const CASTERS: ReadonlySet<PartId> = new Set<PartId>([...BODY, 'lastre', 'maquina', 'carro']);

/** Marcas de bala por diana; la más antigua deja sitio a la nueva. */
const MARKS = 14;
/** Radio del disco de acero de la cara y media placa del pecho (m): ahí la bala deja una salpicadura de plomo. */
const FACE = { y: 1.645, r: 0.094 } as const;
const CHEST = { y: 1.285, w: 0.196, h: 0.146 } as const;

const BEACONS = { ready: '#16e04a', busy: '#ff9200', down: '#ff1a0c' } as const;
type Beacon = keyof typeof BEACONS;
const BEACON_IDS = Object.keys(BEACONS) as Beacon[];

const FLASH_MS = 160;

interface Mark {
  /** Parte a la que va pegada (índice en BODY). */
  part: number;
  steel: boolean;
  readonly m: Matrix;
}

interface Dummy {
  readonly x: TargetState;
  readonly motion: TargetMotion;
  readonly kind: 'fixed' | 'popup' | 'rail';
  readonly alongZ: boolean;
  readonly marks: Mark[];
  used: number;
  next: number;
  /** Matrices de este fotograma, en el orden de BODY. */
  readonly pose: readonly [Matrix, Matrix, Matrix];
}

export class TargetVisuals {
  private pools: Record<PartId, PartPool | null>;
  /** Capa aditiva para el destello y el resaltado, con la misma geometría que el cuerpo. */
  private flash: PartPool[] = [];
  private readonly beacons: Record<Beacon, PartPool>;
  private readonly marks: PartPool;
  /** Sombra de contacto bajo los pies y la base. */
  private readonly contact: PartPool;
  private readonly markMat: StandardMaterial;
  private readonly contactMat: StandardMaterial;
  private readonly flashMat: StandardMaterial;
  private readonly dummies: Dummy[];
  private shapes: Record<PartId, VertexData | null>;
  private time = 0;
  private disposed = false;

  constructor(private readonly scene: Scene, private readonly assets: AssetManager, targets: readonly TargetState[]) {
    this.dummies = targets.map((x) => {
      const motion = new TargetMotion();
      motion.snap(x.up > 0.5);
      return {
        x, motion,
        kind: x.def.kind === 'moving' ? 'rail' : FREE_POPUP_IDS.has(x.name) ? 'popup' : 'fixed',
        alongZ: x.def.moveAxis === 'z',
        marks: Array.from({ length: MARKS }, () => ({ part: 0, steel: false, m: Matrix.Identity() })),
        used: 0, next: 0,
        pose: [Matrix.Identity(), Matrix.Identity(), Matrix.Identity()],
      };
    });
    this.flashMat = flashMaterial(scene);
    this.markMat = markMaterial(scene);
    this.marks = new PartPool(scene, 'range:marks', CreatePlaneVertexData({ size: 2 }), this.markMat, true, 32);
    this.marks.mesh.receiveShadows = true;
    this.contactMat = contactMaterial(scene);
    this.contact = new PartPool(scene, 'range:contact', CreatePlaneVertexData({ size: 2 }), this.contactMat, true, 32);
    this.contact.mesh.receiveShadows = false;
    const lens = CreateSphereVertexData({ diameterX: 0.05, diameterY: 0.074, diameterZ: 0.05, segments: 6, slice: 0.5 });
    const beacon = (k: Beacon): PartPool => {
      // sin halo: la capa de brillo se dibuja encima de las piernas aunque lo tapen
      return new PartPool(scene, `range:beacon:${k}`, lens, assets.material(`range:beacon:${k}`, { color: '#0c0c0c', roughness: 0.35, emissive: BEACONS[k], emissiveIntensity: 1 }), false, 16);
    };
    this.beacons = { ready: beacon('ready'), busy: beacon('busy'), down: beacon('down') };

    const gfx = assets.graphics;
    const models = new EntityModels(assets, gfx);
    const baked = models.has('dianas', ALL);
    this.shapes = baked ? bakedShapes(models) : boxShapes();
    this.pools = this.build(baked ? models.material('dianas') : this.boxMaterial());
    this.update(0);
    // Si el modelo no se cargó con la pantalla, se cambia en cuanto llega.
    if (!baked && assets.usesModels) {
      void assets.loadModels(['dianas'], undefined, entityMaps(gfx)).then(() => {
        if (this.disposed || !models.has('dianas', ALL)) return;
        this.release();
        this.shapes = bakedShapes(models);
        this.pools = this.build(models.material('dianas'));
        this.update(0);
      });
    }
  }

  /** Sacude el muñeco y, si es una bala, deja la marca donde ha dado. */
  impact(x: TargetState, point: Vec3, dir: Vec3, damage: number, bullet: boolean): void {
    const d = this.dummies[x.id - 1];
    if (!d) return;
    const p = x.pose;
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const wx = point.x - p.pos.x, wz = point.z - p.pos.z;
    const lx = wx * c - wz * s, ly = point.y - p.pos.y, lz = wx * s + wz * c;
    const dx = dir.x * c - dir.z * s, dz = dir.x * s + dir.z * c;
    const force = Math.min(bullet ? 1.6 : 3, 0.45 + damage / 60);
    d.motion.hit(lx, ly, lz, dx, dz, force, ly > 1.47 ? 'head' : Math.abs(lx) > 0.25 ? 'arm' : 'body');
    if (bullet) this.mark(d, lx, ly, lz, dx, dir.y, dz);
  }

  private mark(d: Dummy, x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    // la bala entra por la caja de impacto: la marca va en la superficie que hay detrás
    let best = 0.4;
    let part = -1;
    for (let i = 0; i < BODY.length; i++) {
      const g = this.shapes[BODY[i] as PartId];
      const t = g ? rayMesh(g, x - dx * 0.05, y - dy * 0.05, z - dz * 0.05, dx, dy, dz, best) : Infinity;
      if (t < best) { best = t; part = i; HIT_N.x = RAY_N.x; HIT_N.y = RAY_N.y; HIT_N.z = RAY_N.z; }
    }
    if (part < 0) return;
    const px = x + dx * (best - 0.05), py = y + dy * (best - 0.05), pz = z + dz * (best - 0.05);
    const k = d.marks[d.next] as Mark;
    d.next = (d.next + 1) % MARKS;
    d.used = Math.min(MARKS, d.used + 1);
    k.part = part;
    k.steel = pz > 0.13 && (part === 1 ? Math.hypot(px, py - FACE.y) < FACE.r : part === 0 && Math.abs(px) < CHEST.w && Math.abs(py - CHEST.y) < CHEST.h);
    markMatrix(px, py, pz, HIT_N, (k.steel ? 0.029 : 0.021) * (0.85 + Math.random() * 0.35), Math.random() * Math.PI * 2, k.m);
  }

  /** Copia el estado de las dianas a las mallas (cada fotograma, sin asignaciones). */
  update(dtMs: number): void {
    const dt = Math.min(0.1, dtMs / 1000);
    this.time += dt;
    for (const id of MOVING) this.pools[id]?.begin();
    for (const p of this.flash) p.begin();
    for (const k of BEACON_IDS) this.beacons[k].begin();
    this.marks.begin();
    this.contact.begin();
    for (let i = 0; i < this.dummies.length; i++) this.draw(this.dummies[i] as Dummy, dt);
    for (const id of MOVING) this.pools[id]?.end();
    for (const p of this.flash) p.end();
    for (const k of BEACON_IDS) this.beacons[k].end();
    this.marks.end();
    this.contact.end();
  }

  private draw(d: Dummy, dt: number): void {
    const { x, motion: mo, pose } = d;
    const p = x.pose.pos;
    let s = NaN;
    if (d.kind === 'rail') s = d.alongZ ? p.z - x.def.pos.z : x.def.pos.x - p.x;
    mo.update(dt, x.wantUp, s);
    if (d.used > 0 && x.firstHitAt < 0) d.used = d.next = 0;

    rootMatrix(x, p.x, p.z, ROOT);
    this.push('pivote', ROOT);
    // con el muñeco caído la mancha se alarga debajo de él
    const down = Math.min(1, mo.tilt / REST);
    Matrix.FromValuesToRef(0.6, 0, 0, 0, 0, 0, 0.6 + down * 0.65, 0, 0, -1, 0, 0, 0, 0.034, -0.3 - down * 0.75, 1, LOCAL);
    LOCAL.multiplyToRef(ROOT, OUT);
    this.contact.push(OUT, 1, 1, 1, 1);
    // cuerpo: torsión y caída sobre la bisagra, y la inercia del carro según la vía
    const pitch = mo.pitch - (d.alongZ ? mo.lean.x : 0);
    pivot(0, HINGE.y, HINGE.z, -pitch, mo.twist.x, d.alongZ ? 0 : mo.lean.x, ROOT, pose[0]);
    pivot(0, NECK.y, NECK.z, -mo.nod.x, mo.turn.x, 0, pose[0], pose[1]);
    pivot(0, SHOULDER.y, SHOULDER.z, mo.arms.x, 0, 0, pose[0], pose[2]);
    for (let i = 0; i < BODY.length; i++) this.push(BODY[i] as PartId, pose[i] as Matrix);

    if (d.kind === 'popup') {
      const by = hingeY(ROD.y, ROD.z, pitch), bz = hingeZ(ROD.y, ROD.z, pitch);
      Matrix.RotationXToRef(-Math.atan2(by - CYLINDER.y, bz - CYLINDER.z), LOCAL);
      LOCAL.setTranslationFromFloats(0, CYLINDER.y, CYLINDER.z);
      LOCAL.multiplyToRef(ROOT, OUT);
      this.push('cilindro', OUT);
      LOCAL.setTranslationFromFloats(0, by, bz);
      LOCAL.multiplyToRef(ROOT, OUT);
      this.push('vastago', OUT);
    } else if (d.kind === 'rail') {
      railMatrix(d.alongZ, ROOT, CART);
      this.push('carro', CART);
      for (const z of AXLES.z) {
        for (let e = -1; e <= 1; e += 2) {
          // la pestaña va por dentro de la vía
          Matrix.RotationYawPitchRollToRef(z < TRACK_Z ? 0 : Math.PI, 0, z < TRACK_Z ? mo.wheel : -mo.wheel, LOCAL);
          LOCAL.setTranslationFromFloats(e * AXLES.x, AXLES.y, z);
          LOCAL.multiplyToRef(CART, OUT);
          this.push('rueda', OUT);
        }
      }
    }

    const busy = x.lit || (x.firstHitAt >= 0 && x.hp > 0);
    Matrix.TranslationToRef(BEACON.x, BEACON.y, BEACON.z, LOCAL);
    LOCAL.multiplyToRef(ROOT, OUT);
    this.beacons[!x.wantUp || mo.tilt > 0.5 ? 'down' : busy ? 'busy' : 'ready'].push(OUT, 1, 1, 1, 1);

    for (let i = 0; i < d.used; i++) {
      const k = d.marks[i] as Mark;
      k.m.multiplyToRef(pose[k.part] as Matrix, OUT);
      if (k.steel) this.marks.push(OUT, 1, 1, 1, 1);
      else this.marks.push(OUT, 0.42, 0.4, 0.38, 1);
    }

    const f = x.flashMs / FLASH_MS;
    const pulse = x.lit ? 0.4 + 0.13 * Math.sin(this.time * 7) : 0;
    if (f <= 0 && pulse <= 0) return;
    for (let i = 0; i < BODY.length; i++) {
      // el destello solo en lo que ha recibido la bala: rojo la cabeza, blanco el cuerpo
      const k = f > 0 && (i === 1) === x.flashHead ? f * f : 0;
      const r = pulse + k * (x.flashHead ? 0.8 : 0.5), g = pulse * 0.58 + k * (x.flashHead ? 0.09 : 0.48), b = pulse * 0.08 + k * (x.flashHead ? 0.05 : 0.44);
      if (r > 0) this.flash[i]?.push(pose[i] as Matrix, r, g, b, 1);
    }
  }

  private push(id: PartId, m: Matrix): void { this.pools[id]?.push(m, 1, 1, 1, 1); }

  private build(mat: Material): Record<PartId, PartPool | null> {
    const pools = {} as Record<PartId, PartPool | null>;
    for (const id of ALL) {
      const g = this.shapes[id];
      const p = g ? new PartPool(this.scene, `range:${id}`, g, mat, true, 16) : null;
      if (p && CASTERS.has(id)) addShadowCaster(this.scene, p.mesh);
      pools[id] = p;
    }
    this.flash = BODY.map((id) => {
      const p = new PartPool(this.scene, `range:flash:${id}`, this.shapes[id] as VertexData, this.flashMat, true, 4);
      p.mesh.receiveShadows = false;
      return p;
    });
    this.placeFixed(pools);
    return pools;
  }

  /** Bases y vías: no se mueven, se envían una vez. */
  private placeFixed(pools: Record<PartId, PartPool | null>): void {
    for (const id of FIXED) pools[id]?.begin();
    for (const { x, kind, alongZ } of this.dummies) {
      rootMatrix(x, x.def.pos.x, x.def.pos.z, ROOT);
      if (kind !== 'rail') { pools[kind === 'popup' ? 'maquina' : 'lastre']?.push(ROOT, 1, 1, 1, 1); continue; }
      railMatrix(alongZ, ROOT, CART);
      const n = Math.ceil((x.def.moveSpan ?? 0) + 1);
      for (let i = 0; i < n; i++) {
        Matrix.TranslationToRef(i - (n - 1) / 2, 0, 0, LOCAL);
        LOCAL.multiplyToRef(CART, OUT);
        pools.via?.push(OUT, 1, 1, 1, 1);
      }
      for (let e = -1; e <= 1; e += 2) {
        Matrix.RotationYToRef(e > 0 ? 0 : Math.PI, LOCAL);
        LOCAL.setTranslationFromFloats(e * (n / 2 - 0.05), 0, e > 0 ? 0 : TRACK_Z * 2);
        LOCAL.multiplyToRef(CART, OUT);
        pools.tope?.push(OUT, 1, 1, 1, 1);
      }
    }
    for (const id of FIXED) pools[id]?.end();
  }

  private boxMaterial(): Material {
    return this.assets.material('range:target', { color: '#ffffff', vertexColors: true, roughness: 0.7, metallic: 0.05 });
  }

  private release(): void {
    for (const id of ALL) this.pools[id]?.dispose();
    for (const p of this.flash) p.dispose();
  }

  dispose(): void {
    this.disposed = true;
    this.release();
    this.marks.dispose();
    this.contact.dispose();
    this.contactMat.dispose(false, true);
    for (const k of BEACON_IDS) this.beacons[k].dispose();
    this.markMat.dispose(false, true);
    this.flashMat.dispose();
  }
}

// ------------------------------------------------------------------ matrices

const ROOT = Matrix.Identity();
const CART = Matrix.Identity();
const LOCAL = Matrix.Identity();
const OUT = Matrix.Identity();
const TMP = Matrix.Identity();
const RAY_N: Vec3 = { x: 0, y: 0, z: 1 };
const HIT_N: Vec3 = { x: 0, y: 0, z: 1 };

function rootMatrix(x: TargetState, wx: number, wz: number, out: Matrix): void {
  Matrix.RotationYToRef(x.pose.yaw, out);
  out.setTranslationFromFloats(wx, x.pose.pos.y, wz);
}

/** Espacio del carro: la vía va detrás del muñeco, o a su lado si el recorrido es hacia el tirador. */
function railMatrix(alongZ: boolean, root: Matrix, out: Matrix): void {
  if (!alongZ) { out.copyFrom(root); return; }
  Matrix.RotationYToRef(Math.PI / 2, TMP);
  TMP.multiplyToRef(root, out);
}

/** Giro alrededor de un punto del padre: cabeceo (X), torsión (Y) y balanceo (Z). */
function pivot(x: number, y: number, z: number, rx: number, ry: number, rz: number, parent: Matrix, out: Matrix): void {
  Matrix.RotationYawPitchRollToRef(ry, rx, rz, TMP);
  const m = TMP.m;
  TMP.setTranslationFromFloats(
    x - (x * m[0]! + y * m[4]! + z * m[8]!),
    y - (x * m[1]! + y * m[5]! + z * m[9]!),
    z - (x * m[2]! + y * m[6]! + z * m[10]!),
  );
  TMP.multiplyToRef(parent, out);
}

/** Calcomanía sobre la superficie: el plano de Babylon mira a −Z, así que su eje Z va contra la normal. */
function markMatrix(x: number, y: number, z: number, n: Vec3, r: number, turn: number, out: Matrix): void {
  const up = Math.abs(n.y) > 0.9;
  let ux = up ? 0 : n.z, uz = up ? -n.y : -n.x;
  let uy = up ? n.z : 0;
  const l = Math.hypot(ux, uy, uz) || 1;
  ux /= l; uy /= l; uz /= l;
  // u × n: con el orden contrario la base queda reflejada y la marca se descarta como cara trasera
  const vx = uy * n.z - uz * n.y, vy = uz * n.x - ux * n.z, vz = ux * n.y - uy * n.x;
  const c = Math.cos(turn) * r, s = Math.sin(turn) * r;
  Matrix.FromValuesToRef(
    ux * c + vx * s, uy * c + vy * s, uz * c + vz * s, 0,
    vx * c - ux * s, vy * c - uy * s, vz * c - uz * s, 0,
    -n.x, -n.y, -n.z, 0,
    x + n.x * 0.001, y + n.y * 0.001, z + n.z * 0.001, 1,
    out,
  );
}

/** Distancia del rayo al primer triángulo que lo mira (Infinity si ninguno); la normal queda en `RAY_N`. */
function rayMesh(g: VertexData, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, limit: number): number {
  const p = g.positions as ArrayLike<number>, q = g.indices as ArrayLike<number>;
  let best = Infinity;
  for (let i = 0; i < q.length; i += 3) {
    const a = q[i]! * 3, b = q[i + 1]! * 3, c = q[i + 2]! * 3;
    const ax = p[a]!, ay = p[a + 1]!, az = p[a + 2]!;
    const e1x = p[b]! - ax, e1y = p[b + 1]! - ay, e1z = p[b + 2]! - az;
    const e2x = p[c]! - ax, e2y = p[c + 1]! - ay, e2z = p[c + 2]! - az;
    const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-12) continue;
    const sx = ox - ax, sy = oy - ay, sz = oz - az;
    const u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < 0 || u > 1) continue;
    const kx = sy * e1z - sz * e1y, ky = sz * e1x - sx * e1z, kz = sx * e1y - sy * e1x;
    const v = (dx * kx + dy * ky + dz * kz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * kx + e2y * ky + e2z * kz) / det;
    if (t <= 0 || t >= best || t >= limit) continue;
    best = t;
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = (Math.hypot(nx, ny, nz) || 1) * (nx * dx + ny * dy + nz * dz > 0 ? -1 : 1);
    nx /= l; ny /= l; nz /= l;
    RAY_N.x = nx; RAY_N.y = ny; RAY_N.z = nz;
  }
  return best;
}

// ------------------------------------------------------------------ geometría

function bakedShapes(models: EntityModels): Record<PartId, VertexData | null> {
  const out = {} as Record<PartId, VertexData | null>;
  for (const id of ALL) out[id] = models.geometry('dianas', [id]);
  return out;
}

/** Reserva: las cajas de impacto, y soportes sencillos. */
const GAP = 0.006;
const PAINT: Record<HitboxPart, Color4> = {
  head: new Color4(0.94, 0.58, 0.12, 1), chest: new Color4(0.86, 0.87, 0.88, 1), stomach: new Color4(0.6, 0.64, 0.68, 1),
  armL: new Color4(0.36, 0.4, 0.45, 1), armR: new Color4(0.36, 0.4, 0.45, 1), legL: new Color4(0.3, 0.34, 0.38, 1), legR: new Color4(0.3, 0.34, 0.38, 1),
};
const FRAME = new Color4(0.24, 0.27, 0.24, 1);

function slab(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Color4): VertexData {
  const d = CreateBoxVertexData({ width: x1 - x0, height: y1 - y0, depth: z1 - z0, faceColors: [c, c, c, c, c, c] });
  d.transform(Matrix.Translation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  return d;
}

function join(list: VertexData[]): VertexData {
  const [first, ...rest] = list as [VertexData, ...VertexData[]];
  return rest.length ? first.merge(rest) : first;
}

function boxShapes(): Record<PartId, VertexData | null> {
  const parts = (...ids: HitboxPart[]): VertexData => join(HITBOX_STAND.boxes.filter((b) => ids.includes(b.part)).map((b) =>
    slab(b.min.x + GAP, b.min.y + GAP, b.min.z + GAP, b.max.x - GAP, b.max.y - GAP, b.max.z - GAP, PAINT[b.part])));
  const base = (): VertexData => slab(-0.3, 0, -0.95, 0.3, 0.06, -0.14, FRAME);
  return {
    cuerpo: parts('chest', 'stomach', 'legL', 'legR'), cabeza: parts('head'), brazos: parts('armL', 'armR'),
    pivote: join([slab(-0.18, 0.02, -0.2, 0.18, 0.15, -0.14, FRAME), slab(0.29, 0.02, -0.21, 0.36, 0.11, -0.14, FRAME)]),
    cilindro: null, vastago: null, rueda: null,
    lastre: base(), maquina: base(),
    carro: slab(-0.45, 0.055, -0.64, 0.45, 0.11, -0.2, FRAME),
    via: join([slab(-0.5, 0, -0.6, 0.5, 0.05, -0.56, FRAME), slab(-0.5, 0, -0.32, 0.5, 0.05, -0.28, FRAME)]),
    tope: slab(0, 0, -0.64, 0.05, 0.12, -0.24, FRAME),
  };
}

// ------------------------------------------------------------------ materiales

/** Aditivo y más fuerte en el contorno: enciende el muñeco sin tapar el dibujo de las zonas. */
function flashMaterial(scene: Scene): StandardMaterial {
  const m = new StandardMaterial('range:flash', scene);
  m.disableLighting = true;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = Color3.White();
  m.emissiveFresnelParameters = new FresnelParameters({ bias: 0.1, power: 1.6, leftColor: Color3.White(), rightColor: new Color3(0.5, 0.5, 0.5) });
  m.disableDepthWrite = true;
  m.alpha = 0.99;
  m.alphaMode = 1; // aditivo
  m.zOffset = -1;
  return m;
}

/** Impacto: agujero oscuro con el borde levantado (las instancias dan el tono de la salpicadura). */
function markMaterial(scene: Scene): StandardMaterial {
  const n = 64;
  const tex = new DynamicTexture('range:mark', { width: n, height: n }, scene, true);
  const c = tex.getContext() as unknown as CanvasRenderingContext2D;
  c.clearRect(0, 0, n, n);
  // rayos de plomo
  c.strokeStyle = 'rgba(205,205,210,0.75)';
  for (let i = 0; i < 17; i++) {
    const a = i * 2.399, r = 17 + ((i * 7) % 13);
    c.lineWidth = 1.2 + (i % 3) * 0.9;
    c.beginPath();
    c.moveTo(32 + Math.cos(a) * 9, 32 + Math.sin(a) * 9);
    c.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    c.stroke();
  }
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 20);
  g.addColorStop(0, 'rgba(6,6,7,1)');
  g.addColorStop(0.42, 'rgba(14,14,15,1)');
  g.addColorStop(0.56, 'rgba(215,215,220,1)');
  g.addColorStop(0.72, 'rgba(150,150,156,0.85)');
  g.addColorStop(1, 'rgba(110,110,115,0)');
  c.fillStyle = g;
  c.beginPath();
  c.arc(32, 32, 20, 0, Math.PI * 2);
  c.fill();
  tex.update(true);
  tex.hasAlpha = true;
  const m = new StandardMaterial('range:mark', scene);
  m.diffuseTexture = tex;
  m.useAlphaFromDiffuseTexture = true;
  m.specularColor = new Color3(0.12, 0.12, 0.12);
  m.disableDepthWrite = true;
  m.zOffset = -2;
  return m;
}

/** Mancha oscura y difusa en el suelo. */
function contactMaterial(scene: Scene): StandardMaterial {
  const tex = new DynamicTexture('range:contact', { width: 64, height: 64 }, scene, true);
  const c = tex.getContext() as unknown as CanvasRenderingContext2D;
  c.clearRect(0, 0, 64, 64);
  const g = c.createRadialGradient(32, 32, 4, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.72)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  tex.update(true);
  tex.hasAlpha = true;
  const m = new StandardMaterial('range:contact', scene);
  m.disableLighting = true;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.opacityTexture = tex;
  m.disableDepthWrite = true;
  m.zOffset = -1;
  return m;
}
