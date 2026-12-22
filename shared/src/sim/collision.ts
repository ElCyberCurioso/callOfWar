import type { Vec3 } from '../types/math';
import type { MapBox, SurfaceType } from '../types/map';

/**
 * Mundo de colisión AABB construido a partir de MapBox[].
 *  - Cada caja deriva flags: collide (def. true), blocksBullets (def. = collide), blocksSight (def. = blocksBullets).
 *  - Broadphase: rejilla uniforme XZ (celdas de 4 m por defecto). Las cajas enormes (suelos, cielos) van
 *    a una lista aparte que se comprueba siempre.
 *  - Cajas dinámicas (barreras desplegables): addDynamicBox / removeDynamicBox.
 *  - Sin asignaciones en las consultas (salvo `out` omitido en raycast/queryAABB).
 * Convención de contacto: dos AABB que solo se tocan (separación <= COLLISION_EPS) NO se solapan.
 */

export type CollisionMask = 'bullet' | 'sight' | 'move';

export const BOXFLAG_COLLIDE = 1;
export const BOXFLAG_BULLETS = 2;
export const BOXFLAG_SIGHT = 4;

/** Tolerancia geométrica (m) para contactos. */
export const COLLISION_EPS = 1e-5;

export function maskBits(mask: CollisionMask): number {
  return mask === 'move' ? BOXFLAG_COLLIDE : mask === 'bullet' ? BOXFLAG_BULLETS : BOXFLAG_SIGHT;
}

/** Flags derivados de una MapBox según las reglas por defecto del contrato. */
export function boxFlags(box: { collide?: boolean; blocksBullets?: boolean; blocksSight?: boolean }): number {
  const collide = box.collide !== false;
  const bullets = box.blocksBullets ?? collide;
  const sight = box.blocksSight ?? bullets;
  return (collide ? BOXFLAG_COLLIDE : 0) | (bullets ? BOXFLAG_BULLETS : 0) | (sight ? BOXFLAG_SIGHT : 0);
}

export interface RayHit {
  /** Distancia a lo largo de `dir` (en metros si dir es unitario). 0 = el origen estaba dentro de la caja. */
  dist: number;
  point: Vec3;
  /** Normal de la cara impactada (unitaria, eje). Si el origen estaba dentro: -dir. */
  normal: Vec3;
  /** Índice de caja: < staticCount = índice en MapDef.boxes; >= staticCount = id dinámico. */
  boxIndex: number;
  surface: SurfaceType;
}

export function createRayHit(): RayHit {
  return { dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, boxIndex: -1, surface: 'concrete' };
}

export interface DynamicBoxDef {
  min: Vec3;
  max: Vec3;
  surface?: SurfaceType;
  collide?: boolean;
  blocksBullets?: boolean;
  blocksSight?: boolean;
}

export interface BoxInfo {
  index: number;
  min: Vec3;
  max: Vec3;
  surface: SurfaceType;
  flags: number;
  dynamic: boolean;
  active: boolean;
}

export interface CollisionWorldOptions {
  /** Tamaño de celda XZ (m). Por defecto 4. */
  cellSize?: number;
  /** Cajas que ocupen más celdas que esto van a la lista "grande" (se prueban siempre). Por defecto 64. */
  maxCellsPerBox?: number;
}

interface BoxRec {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  flags: number;
  surface: SurfaceType;
  active: boolean;
  dynamic: boolean;
  big: boolean;
  stamp: number;
}

const MAX_GRID_CELLS = 65536;

// Resultado auxiliar del test de rayo (evita asignaciones).
let slabAxis = -1;

/**
 * Test rayo-AABB por slabs. Devuelve t de entrada (0 si el origen está dentro) o Infinity si no hay
 * impacto en [0, limit]. Deja en `slabAxis` el eje de la cara de entrada (-1 si estaba dentro).
 */
function rayBox(b: BoxRec, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, limit: number): number {
  let tmin = -Infinity;
  let tmax = limit;
  let axis = -1;
  // X
  if (dx > -1e-12 && dx < 1e-12) {
    if (ox < b.x0 || ox > b.x1) return Infinity;
  } else {
    const inv = 1 / dx;
    let t1 = (b.x0 - ox) * inv;
    let t2 = (b.x1 - ox) * inv;
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = 0;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  // Y
  if (dy > -1e-12 && dy < 1e-12) {
    if (oy < b.y0 || oy > b.y1) return Infinity;
  } else {
    const inv = 1 / dy;
    let t1 = (b.y0 - oy) * inv;
    let t2 = (b.y1 - oy) * inv;
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = 1;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  // Z
  if (dz > -1e-12 && dz < 1e-12) {
    if (oz < b.z0 || oz > b.z1) return Infinity;
  } else {
    const inv = 1 / dz;
    let t1 = (b.z0 - oz) * inv;
    let t2 = (b.z1 - oz) * inv;
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = 2;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  // tmax <= 0: la caja queda detrás (incluye partir exactamente de la cara de salida).
  if (tmax <= 0) return Infinity;
  if (tmin <= 0) {
    // Origen dentro (o sobre la cara de entrada): impacto inmediato.
    slabAxis = tmin === 0 ? axis : -1;
    return 0;
  }
  slabAxis = axis;
  return tmin;
}

function makeRec(min: Vec3, max: Vec3, flags: number, surface: SurfaceType, dynamic: boolean): BoxRec {
  return {
    x0: Math.min(min.x, max.x),
    y0: Math.min(min.y, max.y),
    z0: Math.min(min.z, max.z),
    x1: Math.max(min.x, max.x),
    y1: Math.max(min.y, max.y),
    z1: Math.max(min.z, max.z),
    flags,
    surface,
    active: true,
    dynamic,
    big: false,
    stamp: 0,
  };
}

export class CollisionWorld {
  /** Número de cajas estáticas (índices 0..staticCount-1 = índices de MapDef.boxes). */
  readonly staticCount: number;
  readonly cellSize: number;
  /** Caja que limitó el último sweepAxis (-1 = ninguna). */
  sweepHit = -1;
  /** Caja que dio la altura en el último groundHeight (-1 = ninguna). */
  groundHit = -1;

  private readonly boxes: BoxRec[] = [];
  private readonly cells: number[][];
  private readonly big: number[] = [];
  private readonly free: number[] = [];
  private readonly gx0: number;
  private readonly gz0: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly maxCellsPerBox: number;
  private stampId = 0;
  private readonly cand: number[] = [];
  private dynCount = 0;

  constructor(boxes: readonly MapBox[], opts: CollisionWorldOptions = {}) {
    this.maxCellsPerBox = Math.max(1, opts.maxCellsPerBox ?? 64);
    let cs = Math.max(0.5, opts.cellSize ?? 4);

    for (const b of boxes) this.boxes.push(makeRec(b.min, b.max, boxFlags(b), b.surface, false));
    this.staticCount = this.boxes.length;

    // Límites de la rejilla a partir de cajas "normales" (no enormes, con algún flag).
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const r of this.boxes) {
      if (r.flags === 0) continue;
      if (this.footprintCells(r, cs) > this.maxCellsPerBox) {
        r.big = true;
        continue;
      }
      if (r.x0 < minX) minX = r.x0;
      if (r.z0 < minZ) minZ = r.z0;
      if (r.x1 > maxX) maxX = r.x1;
      if (r.z1 > maxZ) maxZ = r.z1;
    }
    if (minX === Infinity) {
      minX = -cs;
      minZ = -cs;
      maxX = cs;
      maxZ = cs;
    }
    while ((Math.ceil((maxX - minX) / cs) + 2) * (Math.ceil((maxZ - minZ) / cs) + 2) > MAX_GRID_CELLS) cs *= 2;
    this.cellSize = cs;
    this.gx0 = Math.floor(minX / cs) * cs - cs;
    this.gz0 = Math.floor(minZ / cs) * cs - cs;
    this.nx = Math.max(1, Math.ceil((maxX - this.gx0) / cs) + 1);
    this.nz = Math.max(1, Math.ceil((maxZ - this.gz0) / cs) + 1);
    this.cells = [];
    for (let i = 0; i < this.nx * this.nz; i++) this.cells.push([]);

    for (let i = 0; i < this.boxes.length; i++) {
      const r = this.boxes[i]!;
      if (r.flags === 0) continue;
      if (r.big) this.big.push(i);
      else this.insert(i, r);
    }
  }

  // ------------------------------------------------------------ gestión de cajas

  get boxCount(): number {
    return this.boxes.length;
  }

  get dynamicCount(): number {
    return this.dynCount;
  }

  /**
   * Añade una caja dinámica (p.ej. barrera desplegable). Devuelve su id (= boxIndex en RayHit).
   * Flags con las mismas reglas por defecto que MapBox. Superficie por defecto 'metal'.
   */
  addDynamicBox(def: DynamicBoxDef): number {
    const rec = makeRec(def.min, def.max, boxFlags(def), def.surface ?? 'metal', true);
    const id = this.free.length > 0 ? (this.free.pop() as number) : this.boxes.length;
    if (id === this.boxes.length) this.boxes.push(rec);
    else this.boxes[id] = rec;
    this.dynCount++;
    if (rec.flags === 0) return id;
    const gx1 = this.gx0 + this.nx * this.cellSize;
    const gz1 = this.gz0 + this.nz * this.cellSize;
    const outside = rec.x0 < this.gx0 || rec.z0 < this.gz0 || rec.x1 > gx1 || rec.z1 > gz1;
    if (outside || this.footprintCells(rec, this.cellSize) > this.maxCellsPerBox) {
      rec.big = true;
      this.big.push(id);
    } else {
      this.insert(id, rec);
    }
    return id;
  }

  /** Elimina una caja dinámica. Devuelve false si el id no es una caja dinámica activa. */
  removeDynamicBox(id: number): boolean {
    const rec = this.boxes[id];
    if (!rec || !rec.dynamic || !rec.active) return false;
    rec.active = false;
    if (rec.flags !== 0) {
      if (rec.big) {
        const k = this.big.indexOf(id);
        if (k >= 0) this.big.splice(k, 1);
      } else {
        this.forCells(rec, (cell) => {
          const k = cell.indexOf(id);
          if (k >= 0) cell.splice(k, 1);
        });
      }
    }
    this.free.push(id);
    this.dynCount--;
    return true;
  }

  isDynamic(index: number): boolean {
    return this.boxes[index]?.dynamic ?? false;
  }

  boxSurface(index: number): SurfaceType {
    return this.boxes[index]?.surface ?? 'concrete';
  }

  boxFlagsAt(index: number): number {
    const r = this.boxes[index];
    return r && r.active ? r.flags : 0;
  }

  /** Información de una caja (asigna; para depuración/herramientas). */
  getBox(index: number): BoxInfo | null {
    const r = this.boxes[index];
    if (!r) return null;
    return {
      index,
      min: { x: r.x0, y: r.y0, z: r.z0 },
      max: { x: r.x1, y: r.y1, z: r.z1 },
      surface: r.surface,
      flags: r.flags,
      dynamic: r.dynamic,
      active: r.active,
    };
  }

  // ------------------------------------------------------------ consultas

  /**
   * Rayo contra el mundo (DDA sobre la rejilla + slabs). `dir` debe ser unitario.
   * Devuelve el impacto más cercano en [0, maxDist] o null. Si el origen está dentro de una caja → dist 0.
   */
  raycast(origin: Vec3, dir: Vec3, maxDist: number, mask: CollisionMask, out?: RayHit): RayHit | null {
    const idx = this.castRay(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxDist, maskBits(mask), false);
    if (idx < 0) return null;
    const hit = out ?? createRayHit();
    const t = this.rayT;
    hit.dist = t;
    hit.point.x = origin.x + dir.x * t;
    hit.point.y = origin.y + dir.y * t;
    hit.point.z = origin.z + dir.z * t;
    const axis = this.rayAxis;
    if (axis === 0) {
      hit.normal.x = dir.x > 0 ? -1 : 1;
      hit.normal.y = 0;
      hit.normal.z = 0;
    } else if (axis === 1) {
      hit.normal.x = 0;
      hit.normal.y = dir.y > 0 ? -1 : 1;
      hit.normal.z = 0;
    } else if (axis === 2) {
      hit.normal.x = 0;
      hit.normal.y = 0;
      hit.normal.z = dir.z > 0 ? -1 : 1;
    } else {
      hit.normal.x = -dir.x;
      hit.normal.y = -dir.y;
      hit.normal.z = -dir.z;
    }
    hit.boxIndex = idx;
    hit.surface = this.boxes[idx]!.surface;
    return hit;
  }

  /** true si el segmento a→b no atraviesa ninguna caja de la máscara (un contacto exacto en b no cuenta). */
  segmentClear(a: Vec3, b: Vec3, mask: CollisionMask): boolean {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-9) return true;
    const inv = 1 / d;
    return this.castRay(a.x, a.y, a.z, dx * inv, dy * inv, dz * inv, Math.max(0, d - 1e-4), maskBits(mask), true) < 0;
  }

  /** ¿Solapa (estrictamente) el AABB con alguna caja de la máscara? */
  overlapsAABB(min: Vec3, max: Vec3, mask: CollisionMask = 'move'): boolean {
    const bits = maskBits(mask);
    const n = this.gather(min.x, min.z, max.x, max.z);
    const cand = this.cand;
    const e = COLLISION_EPS;
    for (let k = 0; k < n; k++) {
      const r = this.boxes[cand[k]!]!;
      if ((r.flags & bits) === 0) continue;
      if (
        r.x0 < max.x - e &&
        r.x1 > min.x + e &&
        r.y0 < max.y - e &&
        r.y1 > min.y + e &&
        r.z0 < max.z - e &&
        r.z1 > min.z + e
      )
        return true;
    }
    return false;
  }

  /** Índices de las cajas que solapan (estrictamente) el AABB. Escribe en `out` (se vacía antes). */
  queryAABB(min: Vec3, max: Vec3, mask: CollisionMask = 'move', out: number[] = []): number[] {
    out.length = 0;
    const bits = maskBits(mask);
    const n = this.gather(min.x, min.z, max.x, max.z);
    const cand = this.cand;
    const e = COLLISION_EPS;
    for (let k = 0; k < n; k++) {
      const i = cand[k]!;
      const r = this.boxes[i]!;
      if ((r.flags & bits) === 0) continue;
      if (
        r.x0 < max.x - e &&
        r.x1 > min.x + e &&
        r.y0 < max.y - e &&
        r.y1 > min.y + e &&
        r.z0 < max.z - e &&
        r.z1 > min.z + e
      )
        out.push(i);
    }
    return out;
  }

  /**
   * Barrido de un AABB a lo largo de un eje (0=X, 1=Y, 2=Z). Devuelve el desplazamiento permitido
   * (mismo signo que delta, |permitido| <= |delta|) sin penetrar ninguna caja. Las cajas que ya solapan
   * el AABB se ignoran (permite salir de una interpenetración). Cubre todo el volumen barrido → sin
   * efecto túnel a cualquier velocidad. Deja en `sweepHit` la caja limitante (-1 si ninguna).
   */
  sweepAxis(min: Vec3, max: Vec3, axis: 0 | 1 | 2, delta: number, mask: CollisionMask = 'move'): number {
    this.sweepHit = -1;
    if (delta === 0 || !Number.isFinite(delta)) return 0;
    const bits = maskBits(mask);
    let qx0 = min.x;
    let qx1 = max.x;
    let qz0 = min.z;
    let qz1 = max.z;
    if (axis === 0) {
      if (delta > 0) qx1 += delta;
      else qx0 += delta;
    } else if (axis === 2) {
      if (delta > 0) qz1 += delta;
      else qz0 += delta;
    }
    const n = this.gather(qx0, qz0, qx1, qz1);
    const cand = this.cand;
    const e = COLLISION_EPS;
    let allowed = delta;
    for (let k = 0; k < n; k++) {
      const i = cand[k]!;
      const r = this.boxes[i]!;
      if ((r.flags & bits) === 0) continue;
      let bMin: number;
      let bMax: number;
      let hMin: number;
      let hMax: number;
      if (axis === 0) {
        if (!(r.y0 < max.y - e && r.y1 > min.y + e && r.z0 < max.z - e && r.z1 > min.z + e)) continue;
        bMin = r.x0;
        bMax = r.x1;
        hMin = min.x;
        hMax = max.x;
      } else if (axis === 1) {
        if (!(r.x0 < max.x - e && r.x1 > min.x + e && r.z0 < max.z - e && r.z1 > min.z + e)) continue;
        bMin = r.y0;
        bMax = r.y1;
        hMin = min.y;
        hMax = max.y;
      } else {
        if (!(r.x0 < max.x - e && r.x1 > min.x + e && r.y0 < max.y - e && r.y1 > min.y + e)) continue;
        bMin = r.z0;
        bMax = r.z1;
        hMin = min.z;
        hMax = max.z;
      }
      if (delta > 0) {
        if (bMin >= hMax - e) {
          const gap = bMin - hMax;
          if (gap < allowed) {
            allowed = gap > 0 ? gap : 0;
            this.sweepHit = i;
          }
        }
      } else if (bMax <= hMin + e) {
        const gap = bMax - hMin;
        if (gap > allowed) {
          allowed = gap < 0 ? gap : 0;
          this.sweepHit = i;
        }
      }
    }
    return allowed;
  }

  /**
   * Altura del techo caminable más alto (box.max.y) <= fromY cuya huella XZ solapa el cuadrado
   * [x±halfWidth, z±halfWidth] (halfWidth 0 = punto). -Infinity si no hay. Deja la caja en `groundHit`.
   */
  groundHeight(x: number, z: number, fromY: number, halfWidth = 0): number {
    this.groundHit = -1;
    const hw = Math.max(0, halfWidth);
    const n = this.gather(x - hw, z - hw, x + hw, z + hw);
    const cand = this.cand;
    const e = hw > 0 ? COLLISION_EPS : 0;
    let best = -Infinity;
    for (let k = 0; k < n; k++) {
      const i = cand[k]!;
      const r = this.boxes[i]!;
      if ((r.flags & BOXFLAG_COLLIDE) === 0) continue;
      if (r.y1 > fromY + COLLISION_EPS || r.y1 <= best) continue;
      if (hw > 0) {
        if (!(r.x0 < x + hw - e && r.x1 > x - hw + e && r.z0 < z + hw - e && r.z1 > z - hw + e)) continue;
      } else if (!(r.x0 <= x && r.x1 >= x && r.z0 <= z && r.z1 >= z)) continue;
      best = r.y1;
      this.groundHit = i;
    }
    return best;
  }

  // ------------------------------------------------------------ internos

  private rayT = 0;
  private rayAxis = -1;

  private castRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    bits: number,
    anyHit: boolean,
  ): number {
    let best = maxDist;
    let bestIdx = -1;
    let bestAxis = -1;
    const sid = this.nextStamp();
    const boxes = this.boxes;

    const big = this.big;
    for (let k = 0; k < big.length; k++) {
      const i = big[k]!;
      const r = boxes[i]!;
      if (!r.active || (r.flags & bits) === 0) continue;
      const t = rayBox(r, ox, oy, oz, dx, dy, dz, best);
      if (t <= best) {
        best = t;
        bestIdx = i;
        bestAxis = slabAxis;
        if (anyHit) return this.finishRay(best, bestAxis, bestIdx);
      }
    }

    // Entrada del rayo en el rectángulo XZ de la rejilla.
    const cs = this.cellSize;
    const gx0 = this.gx0;
    const gz0 = this.gz0;
    const nx = this.nx;
    const nz = this.nz;
    const gx1 = gx0 + nx * cs;
    const gz1 = gz0 + nz * cs;
    let tEnter = 0;
    let tExit = best;
    if (dx > -1e-12 && dx < 1e-12) {
      if (ox < gx0 || ox > gx1) return this.finishRay(best, bestAxis, bestIdx);
    } else {
      const t1 = (gx0 - ox) / dx;
      const t2 = (gx1 - ox) / dx;
      tEnter = Math.max(tEnter, Math.min(t1, t2));
      tExit = Math.min(tExit, Math.max(t1, t2));
    }
    if (dz > -1e-12 && dz < 1e-12) {
      if (oz < gz0 || oz > gz1) return this.finishRay(best, bestAxis, bestIdx);
    } else {
      const t1 = (gz0 - oz) / dz;
      const t2 = (gz1 - oz) / dz;
      tEnter = Math.max(tEnter, Math.min(t1, t2));
      tExit = Math.min(tExit, Math.max(t1, t2));
    }
    if (tEnter > tExit) return this.finishRay(best, bestAxis, bestIdx);

    const px = ox + dx * tEnter;
    const pz = oz + dz * tEnter;
    let cx = Math.floor((px - gx0) / cs);
    let cz = Math.floor((pz - gz0) / cs);
    if (cx < 0) cx = 0;
    else if (cx >= nx) cx = nx - 1;
    if (cz < 0) cz = 0;
    else if (cz >= nz) cz = nz - 1;

    const stepX = dx > 1e-12 ? 1 : dx < -1e-12 ? -1 : 0;
    const stepZ = dz > 1e-12 ? 1 : dz < -1e-12 ? -1 : 0;
    let tMaxX = stepX > 0 ? (gx0 + (cx + 1) * cs - ox) / dx : stepX < 0 ? (gx0 + cx * cs - ox) / dx : Infinity;
    let tMaxZ = stepZ > 0 ? (gz0 + (cz + 1) * cs - oz) / dz : stepZ < 0 ? (gz0 + cz * cs - oz) / dz : Infinity;
    const tDeltaX = stepX !== 0 ? cs / Math.abs(dx) : Infinity;
    const tDeltaZ = stepZ !== 0 ? cs / Math.abs(dz) : Infinity;
    const cells = this.cells;

    for (;;) {
      const cell = cells[cz * nx + cx]!;
      for (let k = 0; k < cell.length; k++) {
        const i = cell[k]!;
        const r = boxes[i]!;
        if (r.stamp === sid) continue;
        r.stamp = sid;
        if ((r.flags & bits) === 0) continue;
        const t = rayBox(r, ox, oy, oz, dx, dy, dz, best);
        if (t <= best) {
          best = t;
          bestIdx = i;
          bestAxis = slabAxis;
          if (anyHit) return this.finishRay(best, bestAxis, bestIdx);
        }
      }
      const tNext = tMaxX < tMaxZ ? tMaxX : tMaxZ;
      // Todo impacto en celdas posteriores ocurre en t >= tNext.
      if (tNext >= best || tNext > tExit) break;
      if (tMaxX < tMaxZ) {
        cx += stepX;
        if (cx < 0 || cx >= nx) break;
        tMaxX += tDeltaX;
      } else {
        cz += stepZ;
        if (cz < 0 || cz >= nz) break;
        tMaxZ += tDeltaZ;
      }
    }
    return this.finishRay(best, bestAxis, bestIdx);
  }

  private finishRay(t: number, axis: number, idx: number): number {
    this.rayT = t;
    this.rayAxis = axis;
    return idx;
  }

  /** Rellena this.cand con las cajas activas candidatas para el rectángulo XZ. Devuelve el número. */
  private gather(x0: number, z0: number, x1: number, z1: number): number {
    const cand = this.cand;
    let n = 0;
    const boxes = this.boxes;
    const big = this.big;
    for (let k = 0; k < big.length; k++) {
      const i = big[k]!;
      if (boxes[i]!.active) cand[n++] = i;
    }
    const cs = this.cellSize;
    const nx = this.nx;
    const nz = this.nz;
    let cx0 = Math.floor((x0 - this.gx0) / cs);
    let cx1 = Math.floor((x1 - this.gx0) / cs);
    let cz0 = Math.floor((z0 - this.gz0) / cs);
    let cz1 = Math.floor((z1 - this.gz0) / cs);
    if (cx0 < 0) cx0 = 0;
    if (cz0 < 0) cz0 = 0;
    if (cx1 >= nx) cx1 = nx - 1;
    if (cz1 >= nz) cz1 = nz - 1;
    if (cx0 > cx1 || cz0 > cz1) {
      // Clamp de consultas totalmente fuera: usar la celda de borde más cercana.
      cx0 = Math.min(Math.max(cx0, 0), nx - 1);
      cx1 = Math.min(Math.max(cx1, 0), nx - 1);
      cz0 = Math.min(Math.max(cz0, 0), nz - 1);
      cz1 = Math.min(Math.max(cz1, 0), nz - 1);
      if (cx0 > cx1) cx0 = cx1;
      if (cz0 > cz1) cz0 = cz1;
    }
    if (cx0 === cx1 && cz0 === cz1) {
      const cell = this.cells[cz0 * nx + cx0]!;
      for (let k = 0; k < cell.length; k++) cand[n++] = cell[k]!;
      return n;
    }
    const sid = this.nextStamp();
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = this.cells[cz * nx + cx]!;
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k]!;
          const r = boxes[i]!;
          if (r.stamp === sid) continue;
          r.stamp = sid;
          cand[n++] = i;
        }
      }
    }
    return n;
  }

  private nextStamp(): number {
    this.stampId++;
    if (this.stampId >= 0x3fffffff) {
      for (const r of this.boxes) r.stamp = 0;
      this.stampId = 1;
    }
    return this.stampId;
  }

  private footprintCells(r: BoxRec, cs: number): number {
    return (Math.floor(r.x1 / cs) - Math.floor(r.x0 / cs) + 1) * (Math.floor(r.z1 / cs) - Math.floor(r.z0 / cs) + 1);
  }

  private insert(i: number, r: BoxRec): void {
    this.forCells(r, (cell) => cell.push(i));
  }

  private forCells(r: BoxRec, fn: (cell: number[]) => void): void {
    const cs = this.cellSize;
    const nx = this.nx;
    const nz = this.nz;
    const cx0 = Math.min(nx - 1, Math.max(0, Math.floor((r.x0 - this.gx0) / cs)));
    const cx1 = Math.min(nx - 1, Math.max(0, Math.floor((r.x1 - this.gx0) / cs)));
    const cz0 = Math.min(nz - 1, Math.max(0, Math.floor((r.z0 - this.gz0) / cs)));
    const cz1 = Math.min(nz - 1, Math.max(0, Math.floor((r.z1 - this.gz0) / cs)));
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) fn(this.cells[cz * nx + cx]!);
    }
  }
}
