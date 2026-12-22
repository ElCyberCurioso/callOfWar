import type {
  MapBox,
  MapDef,
  MapLight,
  MapObjectives,
  MapProp,
  MapTheme,
  MaterialDef,
  ObjectivePoint,
  SpawnPoint,
  SurfaceType,
} from '../types/map';
import type { AABB, Vec3 } from '../types/math';
import { surfaceForPattern, type MaterialSpec, type Palette } from './materials';

/*
 * MapBuilder — API fluida para construir mapas declarativos (MapDef) a base de cajas AABB.
 *
 * Convenciones (ver shared/src/maps/README.md):
 *  - +X este, +Y arriba, +Z norte. Metros. El suelo base tiene la cara superior en y = 0.
 *  - Todas las cajas son AABB. Escaleras = cajas escalón (subida ≤ MAX_STEP_RISE).
 *  - Las "aperturas" de muros se dan en coordenadas ABSOLUTAS del eje del muro.
 *  - Los props son solo visuales. Los props sólidos (vehículos, barriles, depósitos...) añaden
 *    además cajas de colisión INVISIBLES dimensionadas con PROP_BASE_SIZES × scale.
 */

// ---------------------------------------------------------------------------------------------
// Constantes de construcción
// ---------------------------------------------------------------------------------------------

/** Subida máxima por escalón que generan los ayudantes (STEP_HEIGHT del jugador = 0.45). */
export const MAX_STEP_RISE = 0.32;
/** Profundidad por defecto de un escalón. */
export const DEFAULT_STEP_DEPTH = 0.35;
export const RAIL_HEIGHT = 1.05;
export const RAIL_THICKNESS = 0.08;
export const DOOR_HEIGHT = 2.5;
/** Contenedor marítimo de 20 pies. Largo a lo largo del eje indicado. */
export const CONTAINER_SIZE = { length: 6.06, width: 2.44, height: 2.59 } as const;
/** Altura de cobertura baja (saltable/encaramable) y alta. */
export const COVER_LOW = 1.0;
export const COVER_HIGH = 2.2;

/**
 * Tamaño (en metros) de cada tipo de prop SÓLIDO a escala 1: x = ancho, y = alto, z = largo
 * (espacio local, antes de aplicar rotY). El renderer debería dimensionar sus modelos
 * procedurales con estos valores × prop.scale para coincidir con la colisión.
 * El origen del prop (pos) es el CENTRO DE LA BASE (apoyado en el suelo).
 */
export const PROP_BASE_SIZES: Record<string, Vec3> = {
  vehicle: { x: 1.9, y: 1.55, z: 4.4 },
  forklift: { x: 1.2, y: 2.2, z: 2.6 },
  barrel: { x: 0.62, y: 0.92, z: 0.62 },
  tank: { x: 3, y: 3.2, z: 3 },
  satellite_dish: { x: 4, y: 4.5, z: 4 },
  generator: { x: 1.4, y: 1.4, z: 2.4 },
  console: { x: 1.2, y: 1.1, z: 0.7 },
  tree_dead: { x: 0.5, y: 5, z: 0.5 },
};

// ---------------------------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------------------------

export type Dir = '+x' | '-x' | '+z' | '-z';
/** n = +Z, s = -Z, e = +X, w = -X */
export type Side = 'n' | 's' | 'e' | 'w';

export interface BoxOpts {
  surface?: SurfaceType;
  collide?: boolean;
  visible?: boolean;
  blocksBullets?: boolean;
  blocksSight?: boolean;
  tag?: string;
}

/** Hueco en un muro. `from`/`to` en coordenadas absolutas del eje del muro. */
export interface Opening {
  from: number;
  to: number;
  /** Altura inferior relativa a la base del muro (0 = puerta). */
  bottom?: number;
  /** Altura superior relativa a la base del muro (por defecto DOOR_HEIGHT). */
  top?: number;
  /** Si se indica, rellena el hueco con un panel de cristal de este material (atravesable por balas). */
  glass?: string;
}

export interface RoomSpec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y0: number;
  height: number;
  wall: string;
  thickness?: number;
  /** Material de suelo interior (caja bajo y0). Omitir si el suelo ya existe. */
  floor?: string;
  floorThickness?: number;
  /** Material del techo (omitir = sin techo). */
  roof?: string;
  roofThickness?: number;
  openings?: Partial<Record<Side, Opening[]>>;
  wallOpts?: BoxOpts;
  tag?: string;
}

export type RailSpec = true | Array<[number, number]>;

export interface PlatformOpts {
  thickness?: number;
  /** Barandillas por lado: true = completa, o lista de huecos [from,to] en coordenadas absolutas. */
  rails?: Partial<Record<Side, RailSpec>>;
  railMaterial?: string;
  railHeight?: number;
  /** Separación de pilares de soporte (0/undefined = sin soportes). Se colocan en el perímetro. */
  supports?: number;
  supportMaterial?: string;
  supportSize?: number;
  /** Y inferior de los soportes (por defecto 0). */
  supportBase?: number;
  surface?: SurfaceType;
  tag?: string;
}

export interface StairsOpts extends BoxOpts {
  /** Y inferior de los bloques de escalón (por defecto start.y → escalones macizos). */
  base?: number;
  maxRise?: number;
}

export interface PropOpts {
  rotY?: number;
  scale?: Vec3;
  color?: string;
  text?: string;
}

interface PendingSpawn {
  pos: Vec3;
  team: -1 | 0 | 1;
  yaw?: number;
}

export interface BuildMeta {
  id: string;
  name: string;
  description: string;
  size: 'small' | 'medium';
  uiColor: string;
  theme: MapTheme;
}

// ---------------------------------------------------------------------------------------------
// Utilidades geométricas
// ---------------------------------------------------------------------------------------------

export const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/**
 * Resta agujeros rectangulares a un rectángulo y devuelve rectángulos disjuntos que cubren el
 * resto (barrido en X + fusión de franjas iguales). Útil para suelos con huecos de escalera.
 */
export function rectsMinusHoles(r: Rect, holes: Rect[]): Rect[] {
  const hs = holes
    .map((h) => ({
      x0: Math.max(r.x0, Math.min(h.x0, h.x1)),
      x1: Math.min(r.x1, Math.max(h.x0, h.x1)),
      z0: Math.max(r.z0, Math.min(h.z0, h.z1)),
      z1: Math.min(r.z1, Math.max(h.z0, h.z1)),
    }))
    .filter((h) => h.x1 - h.x0 > 1e-6 && h.z1 - h.z0 > 1e-6);
  const xs = [r.x0, r.x1, ...hs.flatMap((h) => [h.x0, h.x1])].sort((a, b) => a - b);
  const ux: number[] = [];
  for (const x of xs) if (ux.length === 0 || x - (ux[ux.length - 1] as number) > 1e-6) ux.push(x);
  const strips: Array<{ x0: number; x1: number; segs: Array<[number, number]> }> = [];
  for (let i = 0; i + 1 < ux.length; i++) {
    const x0 = ux[i] as number;
    const x1 = ux[i + 1] as number;
    const mid = (x0 + x1) / 2;
    const blocked = hs
      .filter((h) => h.x0 < mid && h.x1 > mid)
      .map((h) => [h.z0, h.z1] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    const segs: Array<[number, number]> = [];
    let cur = r.z0;
    for (const [b0, b1] of blocked) {
      if (b0 > cur + 1e-6) segs.push([cur, b0]);
      cur = Math.max(cur, b1);
    }
    if (r.z1 > cur + 1e-6) segs.push([cur, r.z1]);
    const prev = strips[strips.length - 1];
    if (
      prev &&
      Math.abs(prev.x1 - x0) < 1e-6 &&
      prev.segs.length === segs.length &&
      prev.segs.every((s, k) => {
        const o = segs[k] as [number, number];
        return Math.abs(s[0] - o[0]) < 1e-6 && Math.abs(s[1] - o[1]) < 1e-6;
      })
    ) {
      prev.x1 = x1;
    } else {
      strips.push({ x0, x1, segs });
    }
  }
  const out: Rect[] = [];
  for (const s of strips) for (const [z0, z1] of s.segs) out.push({ x0: s.x0, x1: s.x1, z0, z1 });
  return out;
}

/** Segmentos de [a0,a1] que quedan fuera de los huecos dados. */
export function segmentsMinusGaps(a0: number, a1: number, gaps: Array<[number, number]>): Array<[number, number]> {
  const lo = Math.min(a0, a1);
  const hi = Math.max(a0, a1);
  const gs = gaps
    .map(([g0, g1]) => [Math.max(lo, Math.min(g0, g1)), Math.min(hi, Math.max(g0, g1))] as [number, number])
    .filter(([g0, g1]) => g1 - g0 > 1e-6)
    .sort((p, q) => p[0] - q[0]);
  const out: Array<[number, number]> = [];
  let cur = lo;
  for (const [g0, g1] of gs) {
    if (g0 > cur + 1e-6) out.push([cur, g0]);
    cur = Math.max(cur, g1);
  }
  if (hi > cur + 1e-6) out.push([cur, hi]);
  return out;
}

/** Número de escalones, subida real y longitud horizontal de una escalera. */
export function stairsInfo(totalRise: number, stepDepth = DEFAULT_STEP_DEPTH, maxRise = MAX_STEP_RISE) {
  const steps = Math.max(1, Math.ceil(totalRise / maxRise - 1e-9));
  return { steps, rise: totalRise / steps, run: steps * stepDepth };
}

/** Yaw (rad) para mirar desde (fx,fz) hacia (tx,tz). yaw 0 = +Z; positivo gira hacia +X. */
export function yawTowards(fx: number, fz: number, tx: number, tz: number): number {
  return Math.atan2(tx - fx, tz - fz);
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const rv = (p: Vec3): Vec3 => ({ x: round(p.x), y: round(p.y), z: round(p.z) });

// ---------------------------------------------------------------------------------------------
// Vistas con simetría
// ---------------------------------------------------------------------------------------------

/** Transformación de una vista: identidad, giro de 180° (x,z)→(-x,-z) o espejo en X / Z. */
export type Transform = 'id' | 'rot180' | 'mirrorX' | 'mirrorZ';

const SIDE_MAP: Record<Transform, Record<Side, Side>> = {
  id: { n: 'n', s: 's', e: 'e', w: 'w' },
  rot180: { n: 's', s: 'n', e: 'w', w: 'e' },
  mirrorX: { n: 'n', s: 's', e: 'w', w: 'e' },
  mirrorZ: { n: 's', s: 'n', e: 'e', w: 'w' },
};
const DIR_MAP: Record<Transform, Record<Dir, Dir>> = {
  id: { '+x': '+x', '-x': '-x', '+z': '+z', '-z': '-z' },
  rot180: { '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' },
  mirrorX: { '+x': '-x', '-x': '+x', '+z': '+z', '-z': '-z' },
  mirrorZ: { '+x': '+x', '-x': '-x', '+z': '-z', '-z': '+z' },
};

const normAngle = (a: number) => {
  let r = a;
  while (r > Math.PI) r -= 2 * Math.PI;
  while (r <= -Math.PI) r += 2 * Math.PI;
  return r;
};

/**
 * Vista transformada de un MapBuilder: mismas operaciones de trazado, con coordenadas (y
 * orientaciones, lados, direcciones de escalera, huecos) transformadas. Permite construir una
 * mitad del mapa y obtener la otra por simetría. `swapTeams` intercambia equipos 0↔1 en spawns.
 */
export class MapView {
  constructor(
    readonly b: MapBuilder,
    readonly t: Transform,
    readonly swapTeams = false,
  ) {}

  private get fx() {
    return this.t === 'rot180' || this.t === 'mirrorX' ? -1 : 1;
  }
  private get fz() {
    return this.t === 'rot180' || this.t === 'mirrorZ' ? -1 : 1;
  }
  X(x: number) {
    return x * this.fx;
  }
  Z(z: number) {
    return z * this.fz;
  }
  rot(r: number) {
    switch (this.t) {
      case 'id':
        return r;
      case 'rot180':
        return normAngle(r + Math.PI);
      case 'mirrorX':
        return normAngle(-r);
      case 'mirrorZ':
        return normAngle(Math.PI - r);
    }
  }
  private gapsX(g: Array<[number, number]>) {
    return g.map(([a, c]) => [this.X(a), this.X(c)] as [number, number]);
  }
  private gapsZ(g: Array<[number, number]>) {
    return g.map(([a, c]) => [this.Z(a), this.Z(c)] as [number, number]);
  }

  rect(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, material: string, opts: BoxOpts = {}): this {
    this.b.rect(this.X(x0), this.Z(z0), this.X(x1), this.Z(z1), y0, y1, material, opts);
    return this;
  }
  deco(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, material: string, tag?: string): this {
    this.b.deco(this.X(x0), this.Z(z0), this.X(x1), this.Z(z1), y0, y1, material, tag);
    return this;
  }
  ground(x0: number, z0: number, x1: number, z1: number, material: string, holes: Rect[] = [], top = 0, thickness = 1, opts: BoxOpts = {}): this {
    const tr = (r: Rect): Rect => {
      const xa = this.X(r.x0);
      const xb = this.X(r.x1);
      const za = this.Z(r.z0);
      const zb = this.Z(r.z1);
      return { x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: Math.min(za, zb), z1: Math.max(za, zb) };
    };
    const r = tr({ x0, z0, x1, z1 });
    this.b.ground(r.x0, r.z0, r.x1, r.z1, material, holes.map(tr), top, thickness, opts);
    return this;
  }
  floor(x0: number, z0: number, x1: number, z1: number, top: number, material: string, thickness = 0.5, opts: BoxOpts = {}): this {
    this.b.floor(this.X(x0), this.Z(z0), this.X(x1), this.Z(z1), top, material, thickness, opts);
    return this;
  }
  wall(x1: number, z1: number, x2: number, z2: number, y0: number, height: number, thickness: number, material: string, opts: BoxOpts = {}): this {
    this.b.wall(this.X(x1), this.Z(z1), this.X(x2), this.Z(z2), y0, height, thickness, material, opts);
    return this;
  }
  wallWithOpenings(x1: number, z1: number, x2: number, z2: number, y0: number, height: number, thickness: number, material: string, openings: Opening[], opts: BoxOpts = {}): this {
    const alongX = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
    const f = alongX ? this.fx : this.fz;
    const ops = openings.map((o) => ({ ...o, from: o.from * f, to: o.to * f }));
    this.b.wallWithOpenings(this.X(x1), this.Z(z1), this.X(x2), this.Z(z2), y0, height, thickness, material, ops, opts);
    return this;
  }
  room(s: RoomSpec): this {
    const sm = SIDE_MAP[this.t];
    const openings: Partial<Record<Side, Opening[]>> = {};
    for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      const list = s.openings?.[side];
      if (!list) continue;
      const f = side === 'n' || side === 's' ? this.fx : this.fz;
      openings[sm[side]] = list.map((o) => ({ ...o, from: o.from * f, to: o.to * f }));
    }
    const xa = this.X(s.x0);
    const xb = this.X(s.x1);
    const za = this.Z(s.z0);
    const zb = this.Z(s.z1);
    this.b.room({ ...s, x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: Math.min(za, zb), z1: Math.max(za, zb), openings });
    return this;
  }
  stairs(start: Vec3, dir: Dir, width: number, totalRise: number, stepDepth: number, material: string, opts: StairsOpts = {}): this {
    this.b.stairs(v(this.X(start.x), start.y, this.Z(start.z)), DIR_MAP[this.t][dir], width, totalRise, stepDepth, material, opts);
    return this;
  }
  railing(x1: number, z1: number, x2: number, z2: number, y: number, opts: { height?: number; gaps?: Array<[number, number]>; material?: string } = {}): this {
    const alongX = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
    const gaps = opts.gaps ? (alongX ? this.gapsX(opts.gaps) : this.gapsZ(opts.gaps)) : undefined;
    this.b.railing(this.X(x1), this.Z(z1), this.X(x2), this.Z(z2), y, { ...opts, ...(gaps ? { gaps } : {}) });
    return this;
  }
  glassWall(x1: number, z1: number, x2: number, z2: number, y0: number, height: number, material = 'glass', gaps: Array<[number, number]> = []): this {
    const alongX = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
    this.b.glassWall(this.X(x1), this.Z(z1), this.X(x2), this.Z(z2), y0, height, material, alongX ? this.gapsX(gaps) : this.gapsZ(gaps));
    return this;
  }
  platform(x0: number, z0: number, x1: number, z1: number, top: number, material: string, o: PlatformOpts = {}): this {
    const sm = SIDE_MAP[this.t];
    let rails: PlatformOpts['rails'];
    if (o.rails) {
      rails = {};
      for (const side of ['n', 's', 'e', 'w'] as Side[]) {
        const r = o.rails[side];
        if (r === undefined) continue;
        rails[sm[side]] = r === true ? true : side === 'n' || side === 's' ? this.gapsX(r) : this.gapsZ(r);
      }
    }
    const xa = this.X(x0);
    const xb = this.X(x1);
    const za = this.Z(z0);
    const zb = this.Z(z1);
    this.b.platform(Math.min(xa, xb), Math.min(za, zb), Math.max(xa, xb), Math.max(za, zb), top, material, { ...o, ...(rails ? { rails } : {}) });
    return this;
  }
  catwalk(x0: number, z0: number, x1: number, z1: number, top: number, o: PlatformOpts & { material?: string } = {}): this {
    return this.platform(x0, z0, x1, z1, top, o.material ?? 'grate', { thickness: 0.2, ...o, tag: o.tag ?? 'catwalk' });
  }
  pillar(x: number, z: number, size: number, y0: number, height: number, material: string, opts: BoxOpts = {}): this {
    this.b.pillar(this.X(x), this.Z(z), size, y0, height, material, opts);
    return this;
  }
  crate(x: number, z: number, size = 1.2, y0 = 0, material = 'crate', height = size): this {
    this.b.crate(this.X(x), this.Z(z), size, y0, material, height);
    return this;
  }
  crateStack(x: number, z: number, layers: number, size = 1.1, material = 'crate'): this {
    this.b.crateStack(this.X(x), this.Z(z), layers, size, material);
    return this;
  }
  container(x: number, z: number, alongZ: boolean, material: string, o: { y0?: number; open?: boolean; stack?: number } = {}): this {
    this.b.container(this.X(x), this.Z(z), alongZ, material, o);
    return this;
  }
  cover(x: number, z: number, length: number, kind: 'low' | 'high', alongZ: boolean, material: string, thickness = 0.6): this {
    this.b.cover(this.X(x), this.Z(z), length, kind, alongZ, material, thickness);
    return this;
  }
  solidProp(kind: string, x: number, y: number, z: number, o: PropOpts = {}, boxes?: Array<[number, number, number, number, number, number]>): this {
    this.b.solidProp(kind, this.X(x), y, this.Z(z), { ...o, rotY: this.rot(o.rotY ?? 0) }, boxes);
    return this;
  }
  vehicle(x: number, z: number, rotY: number, color: string, y = 0): this {
    this.b.vehicle(this.X(x), this.Z(z), this.rot(rotY), color, y);
    return this;
  }
  truck(x: number, z: number, alongZ: boolean, cabFront: 1 | -1, cabMaterial: string, cargoMaterial: string, length = 8): this {
    const f = alongZ ? this.fz : this.fx;
    this.b.truck(this.X(x), this.Z(z), alongZ, (cabFront * f) as 1 | -1, cabMaterial, cargoMaterial, length);
    return this;
  }
  barrel(x: number, z: number, color?: string, y = 0): this {
    this.b.barrel(this.X(x), this.Z(z), color, y);
    return this;
  }
  barrels(x: number, z: number, n: number, color?: string): this {
    this.b.barrels(this.X(x), this.Z(z), n, color);
    return this;
  }
  prop(kind: string, x: number, y: number, z: number, o: PropOpts = {}): this {
    this.b.prop(kind, this.X(x), y, this.Z(z), { ...o, ...(o.rotY !== undefined || this.t !== 'id' ? { rotY: this.rot(o.rotY ?? 0) } : {}) });
    return this;
  }
  sign(x: number, y: number, z: number, text: string, rotY = 0, color?: string, scale?: Vec3): this {
    this.b.sign(this.X(x), y, this.Z(z), text, this.rot(rotY), color, scale);
    return this;
  }
  lamp(x: number, y: number, z: number, material = 'lamp_warm', sx = 0.8, sz = 0.25, sy = 0.1): this {
    // el tamaño también rota (sx sobre X, sz sobre Z): un giro de 180° o espejo no los intercambia
    this.b.lamp(this.X(x), y, this.Z(z), material, sx, sz, sy);
    return this;
  }
  light(x: number, y: number, z: number, color: string, intensity: number, range: number, flicker = false): this {
    this.b.light(this.X(x), y, this.Z(z), color, intensity, range, flicker);
    return this;
  }
  spawn(x: number, y: number, z: number, team: -1 | 0 | 1, yaw?: number): this {
    const t: -1 | 0 | 1 = this.swapTeams && team !== -1 ? (team === 0 ? 1 : 0) : team;
    this.b.spawn(this.X(x), y, this.Z(z), t, yaw === undefined ? undefined : this.rot(yaw));
    return this;
  }
}

// ---------------------------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------------------------

export class MapBuilder {
  readonly bounds: AABB;
  readonly materials: Palette;
  readonly boxes: MapBox[] = [];
  readonly props: MapProp[] = [];
  readonly lights: MapLight[] = [];
  private readonly pendingSpawns: PendingSpawn[] = [];
  private readonly objectives: MapObjectives = { domination: [], hardpoints: [], bombSites: [] };
  /** Punto al que miran por defecto los spawns sin yaw explícito. */
  focus: { x: number; z: number };

  constructor(opts: { bounds: AABB; materials: Palette; focus?: { x: number; z: number } }) {
    this.bounds = opts.bounds;
    this.materials = opts.materials;
    this.focus = opts.focus ?? {
      x: (opts.bounds.min.x + opts.bounds.max.x) / 2,
      z: (opts.bounds.min.z + opts.bounds.max.z) / 2,
    };
  }

  // ---------------- primitivas ----------------

  private surfaceOf(material: string): SurfaceType {
    const m = this.materials[material];
    if (!m) throw new Error(`MapBuilder: material desconocido "${material}"`);
    return m.surface ?? surfaceForPattern(m.pattern);
  }

  /** Caja por esquinas (se normalizan). Las cajas degeneradas (< 5 mm) se descartan. */
  box(min: Vec3, max: Vec3, material: string, surface?: SurfaceType, opts: BoxOpts = {}): this {
    const lo = v(Math.min(min.x, max.x), Math.min(min.y, max.y), Math.min(min.z, max.z));
    const hi = v(Math.max(min.x, max.x), Math.max(min.y, max.y), Math.max(min.z, max.z));
    if (hi.x - lo.x < 0.005 || hi.y - lo.y < 0.005 || hi.z - lo.z < 0.005) return this;
    const b: MapBox = {
      min: rv(lo),
      max: rv(hi),
      material,
      surface: surface ?? opts.surface ?? this.surfaceOf(material),
    };
    if (opts.collide !== undefined) b.collide = opts.collide;
    if (opts.visible !== undefined) b.visible = opts.visible;
    if (opts.blocksBullets !== undefined) b.blocksBullets = opts.blocksBullets;
    if (opts.blocksSight !== undefined) b.blocksSight = opts.blocksSight;
    if (opts.tag !== undefined) b.tag = opts.tag;
    this.boxes.push(b);
    return this;
  }

  /** Caja por centro (verdadero centro 3D) y tamaño. */
  boxAt(center: Vec3, size: Vec3, material: string, surface?: SurfaceType, opts: BoxOpts = {}): this {
    return this.box(
      v(center.x - size.x / 2, center.y - size.y / 2, center.z - size.z / 2),
      v(center.x + size.x / 2, center.y + size.y / 2, center.z + size.z / 2),
      material,
      surface,
      opts,
    );
  }

  /** Caja por huella (x0,z0)-(x1,z1) y alturas y0..y1. El ayudante más usado al trazar en planta. */
  rect(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, material: string, opts: BoxOpts = {}): this {
    return this.box(v(x0, y0, z0), v(x1, y1, z1), material, opts.surface, opts);
  }

  /** Caja decorativa sin colisión (no bloquea balas ni visión). */
  deco(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, material: string, tag?: string): this {
    return this.rect(x0, z0, x1, z1, y0, y1, material, { collide: false, ...(tag ? { tag } : {}) });
  }

  /** Losa de suelo con la cara superior en `top`. */
  floor(x0: number, z0: number, x1: number, z1: number, top: number, material: string, thickness = 0.5, opts: BoxOpts = {}): this {
    return this.rect(x0, z0, x1, z1, top - thickness, top, material, opts);
  }

  /**
   * Suelo base (cara superior en `top`, por defecto 0) con agujeros rectangulares
   * (huecos de escalera a túneles, fosos...). Genera el mínimo de cajas por barrido.
   */
  ground(x0: number, z0: number, x1: number, z1: number, material: string, holes: Rect[] = [], top = 0, thickness = 1, opts: BoxOpts = {}): this {
    for (const r of rectsMinusHoles({ x0, z0, x1, z1 }, holes)) {
      this.rect(r.x0, r.z0, r.x1, r.z1, top - thickness, top, material, opts);
    }
    return this;
  }

  // ---------------- muros ----------------

  /** Segmento de muro sobre un eje: a0..a1 a lo largo del eje, centrado en `c` con grosor t. */
  private axisBox(alongX: boolean, c: number, t: number, a0: number, a1: number, y0: number, y1: number, material: string, opts: BoxOpts): void {
    if (alongX) this.rect(a0, c - t / 2, a1, c + t / 2, y0, y1, material, opts);
    else this.rect(c - t / 2, a0, c + t / 2, a1, y0, y1, material, opts);
  }

  /** Muro alineado a un eje entre (x1,z1) y (x2,z2), grosor centrado en la línea. */
  wall(x1: number, z1: number, x2: number, z2: number, y0: number, height: number, thickness: number, material: string, opts: BoxOpts = {}): this {
    const alongX = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
    if (alongX) this.axisBox(true, z1, thickness, Math.min(x1, x2), Math.max(x1, x2), y0, y0 + height, material, opts);
    else this.axisBox(false, x1, thickness, Math.min(z1, z2), Math.max(z1, z2), y0, y0 + height, material, opts);
    return this;
  }

  /**
   * Muro alineado con huecos (puertas/ventanas). Los huecos usan coordenadas absolutas a lo largo
   * del eje del muro. Genera dinteles, antepechos y cristales (no bloquean balas ni visión).
   */
  wallWithOpenings(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    y0: number,
    height: number,
    thickness: number,
    material: string,
    openings: Opening[],
    opts: BoxOpts = {},
  ): this {
    const alongX = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
    const c = alongX ? z1 : x1;
    const a0 = alongX ? Math.min(x1, x2) : Math.min(z1, z2);
    const a1 = alongX ? Math.max(x1, x2) : Math.max(z1, z2);
    const gaps = openings.map((o) => [o.from, o.to] as [number, number]);
    for (const [s0, s1] of segmentsMinusGaps(a0, a1, gaps)) {
      this.axisBox(alongX, c, thickness, s0, s1, y0, y0 + height, material, opts);
    }
    for (const o of openings) {
      const f = Math.max(a0, Math.min(o.from, o.to));
      const t = Math.min(a1, Math.max(o.from, o.to));
      if (t - f < 1e-3) continue;
      const bottom = o.bottom ?? 0;
      const top = Math.min(height, o.top ?? DOOR_HEIGHT);
      if (bottom > 0) this.axisBox(alongX, c, thickness, f, t, y0, y0 + bottom, material, opts);
      if (top < height) this.axisBox(alongX, c, thickness, f, t, y0 + top, y0 + height, material, opts);
      if (o.glass) {
        this.axisBox(alongX, c, Math.min(0.06, thickness * 0.4), f, t, y0 + bottom, y0 + top, o.glass, {
          blocksBullets: false,
          blocksSight: false,
          tag: 'glass',
        });
      }
    }
    return this;
  }

  /**
   * Habitación: 4 muros dentro de la huella (las caras exteriores coinciden con la huella),
   * suelo y techo opcionales, y huecos por lado en coordenadas absolutas.
   */
  room(s: RoomSpec): this {
    const t = s.thickness ?? 0.3;
    const o = s.openings ?? {};
    const wo = s.wallOpts ?? (s.tag ? { tag: s.tag } : {});
    const h = s.height;
    // Sur/Norte: a lo largo de X ocupando toda la huella.
    this.wallWithOpenings(s.x0, s.z0 + t / 2, s.x1, s.z0 + t / 2, s.y0, h, t, s.wall, o.s ?? [], wo);
    this.wallWithOpenings(s.x0, s.z1 - t / 2, s.x1, s.z1 - t / 2, s.y0, h, t, s.wall, o.n ?? [], wo);
    // Oeste/Este: a lo largo de Z entre los muros sur y norte.
    this.wallWithOpenings(s.x0 + t / 2, s.z0 + t, s.x0 + t / 2, s.z1 - t, s.y0, h, t, s.wall, o.w ?? [], wo);
    this.wallWithOpenings(s.x1 - t / 2, s.z0 + t, s.x1 - t / 2, s.z1 - t, s.y0, h, t, s.wall, o.e ?? [], wo);
    if (s.floor) this.rect(s.x0, s.z0, s.x1, s.z1, s.y0 - (s.floorThickness ?? 0.3), s.y0, s.floor, s.tag ? { tag: s.tag } : {});
    if (s.roof) this.rect(s.x0, s.z0, s.x1, s.z1, s.y0 + h, s.y0 + h + (s.roofThickness ?? 0.3), s.roof, { tag: 'roof' });
    return this;
  }

  // ---------------- circulación vertical ----------------

  /**
   * Escalera recta. `start` = pie de la escalera (centro del ancho, en el borde del primer escalón,
   * a la altura del suelo inferior). Sube `totalRise` avanzando en `dir`. Cada escalón ≤ maxRise
   * (0.32 m) y `stepDepth` de huella. Longitud horizontal = stairsInfo(...).run.
   * El último escalón queda a ras de start.y + totalRise.
   */
  stairs(start: Vec3, dir: Dir, width: number, totalRise: number, stepDepth: number, material: string, opts: StairsOpts = {}): this {
    const { steps, rise } = stairsInfo(totalRise, stepDepth, opts.maxRise ?? MAX_STEP_RISE);
    const base = opts.base ?? start.y;
    const hw = width / 2;
    const bo: BoxOpts = { ...opts, tag: opts.tag ?? 'stairs' };
    for (let i = 0; i < steps; i++) {
      const d0 = i * stepDepth;
      const d1 = (i + 1) * stepDepth;
      const top = start.y + (i + 1) * rise;
      switch (dir) {
        case '+x':
          this.rect(start.x + d0, start.z - hw, start.x + d1, start.z + hw, base, top, material, bo);
          break;
        case '-x':
          this.rect(start.x - d1, start.z - hw, start.x - d0, start.z + hw, base, top, material, bo);
          break;
        case '+z':
          this.rect(start.x - hw, start.z + d0, start.x + hw, start.z + d1, base, top, material, bo);
          break;
        case '-z':
          this.rect(start.x - hw, start.z - d1, start.x + hw, start.z - d0, base, top, material, bo);
          break;
      }
    }
    return this;
  }

  /** Barandilla: bloquea movimiento pero NO balas ni visión. Huecos en coordenadas absolutas. */
  railing(x1: number, z1: number, x2: number, z2: number, y: number, opts: { height?: number; gaps?: Array<[number, number]>; material?: string } = {}): this {
    const alongX = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
    const c = alongX ? z1 : x1;
    const a0 = alongX ? Math.min(x1, x2) : Math.min(z1, z2);
    const a1 = alongX ? Math.max(x1, x2) : Math.max(z1, z2);
    const h = opts.height ?? RAIL_HEIGHT;
    for (const [s0, s1] of segmentsMinusGaps(a0, a1, opts.gaps ?? [])) {
      this.axisBox(alongX, c, RAIL_THICKNESS, s0, s1, y, y + h, opts.material ?? 'railing', {
        blocksBullets: false,
        blocksSight: false,
        tag: 'railing',
      });
    }
    return this;
  }

  /**
   * Mampara/muro de cristal (colisiona, pero no bloquea balas ni visión) con huecos de paso en
   * coordenadas absolutas. Grosor 0.06 m.
   */
  glassWall(x1: number, z1: number, x2: number, z2: number, y0: number, height: number, material = 'glass', gaps: Array<[number, number]> = []): this {
    const alongX = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
    const c = alongX ? z1 : x1;
    const a0 = alongX ? Math.min(x1, x2) : Math.min(z1, z2);
    const a1 = alongX ? Math.max(x1, x2) : Math.max(z1, z2);
    for (const [s0, s1] of segmentsMinusGaps(a0, a1, gaps)) {
      this.axisBox(alongX, c, 0.06, s0, s1, y0, y0 + height, material, { blocksBullets: false, blocksSight: false, tag: 'glass' });
    }
    return this;
  }

  /**
   * Plataforma elevada (cara superior en `top`) con barandillas por lado y soportes opcionales.
   */
  platform(x0: number, z0: number, x1: number, z1: number, top: number, material: string, o: PlatformOpts = {}): this {
    const t = o.thickness ?? 0.3;
    this.rect(x0, z0, x1, z1, top - t, top, material, { ...(o.surface ? { surface: o.surface } : {}), tag: o.tag ?? 'platform' });
    const rails = o.rails ?? {};
    const inset = RAIL_THICKNESS / 2;
    const ro = { material: o.railMaterial ?? 'railing', height: o.railHeight ?? RAIL_HEIGHT };
    const gapsOf = (r: RailSpec) => (r === true ? [] : r);
    if (rails.s) this.railing(x0, z0 + inset, x1, z0 + inset, top, { ...ro, gaps: gapsOf(rails.s) });
    if (rails.n) this.railing(x0, z1 - inset, x1, z1 - inset, top, { ...ro, gaps: gapsOf(rails.n) });
    if (rails.w) this.railing(x0 + inset, z0, x0 + inset, z1, top, { ...ro, gaps: gapsOf(rails.w) });
    if (rails.e) this.railing(x1 - inset, z0, x1 - inset, z1, top, { ...ro, gaps: gapsOf(rails.e) });
    if (o.supports && o.supports > 0) {
      const ss = o.supportSize ?? 0.25;
      const sb = o.supportBase ?? 0;
      const sm = o.supportMaterial ?? 'steel_dark';
      const longX = x1 - x0 >= z1 - z0;
      const len = longX ? x1 - x0 : z1 - z0;
      const n = Math.max(1, Math.round(len / o.supports));
      for (let i = 0; i <= n; i++) {
        const a = (longX ? x0 : z0) + (len * i) / n;
        const ca = Math.min(Math.max(a, (longX ? x0 : z0) + ss / 2), (longX ? x1 : z1) - ss / 2);
        for (const side of [0, 1]) {
          const cb = side === 0 ? (longX ? z0 : x0) + ss / 2 : (longX ? z1 : x1) - ss / 2;
          const px = longX ? ca : cb;
          const pz = longX ? cb : ca;
          this.rect(px - ss / 2, pz - ss / 2, px + ss / 2, pz + ss / 2, sb, top - t, sm, { tag: 'support' });
        }
      }
    }
    return this;
  }

  /** Pasarela metálica: plataforma de rejilla con barandillas (por defecto en todos los lados indicados). */
  catwalk(x0: number, z0: number, x1: number, z1: number, top: number, o: PlatformOpts & { material?: string } = {}): this {
    return this.platform(x0, z0, x1, z1, top, o.material ?? 'grate', { thickness: 0.2, ...o, tag: o.tag ?? 'catwalk' });
  }

  // ---------------- elementos de cobertura ----------------

  /** Pilar cuadrado centrado en (x,z). */
  pillar(x: number, z: number, size: number, y0: number, height: number, material: string, opts: BoxOpts = {}): this {
    return this.rect(x - size / 2, z - size / 2, x + size / 2, z + size / 2, y0, y0 + height, material, { tag: 'pillar', ...opts });
  }

  /** Caja de madera/munición centrada en (x,z), apoyada en y0. 1.2 m = encaramable. */
  crate(x: number, z: number, size = 1.2, y0 = 0, material = 'crate', height = size): this {
    return this.rect(x - size / 2, z - size / 2, x + size / 2, z + size / 2, y0, y0 + height, material, { tag: 'crate' });
  }

  /**
   * Pila de cajas: `layers` cajas apiladas, cada capa algo más pequeña y desplazada para leer
   * como bultos distintos. Con 2 capas de 1.1 m forma una cobertura alta de ~2.1 m.
   */
  crateStack(x: number, z: number, layers: number, size = 1.1, material = 'crate'): this {
    let y = 0;
    for (let i = 0; i < layers; i++) {
      const s = size * (1 - i * 0.12);
      const off = i % 2 === 0 ? 0 : size * 0.06;
      this.crate(x + off, z - off, s, y, material, size);
      y += size;
    }
    return this;
  }

  /**
   * Contenedor marítimo (macizo, o abierto por los extremos si `open`). (x,z) = centro de la base.
   * `alongZ` orienta el largo sobre Z. `stack` = número de alturas (solo macizo).
   */
  container(x: number, z: number, alongZ: boolean, material: string, o: { y0?: number; open?: boolean; stack?: number } = {}): this {
    const { length: L, width: W, height: H } = CONTAINER_SIZE;
    const hx = (alongZ ? W : L) / 2;
    const hz = (alongZ ? L : W) / 2;
    const y0 = o.y0 ?? 0;
    if (!o.open) {
      const n = o.stack ?? 1;
      for (let i = 0; i < n; i++) {
        this.rect(x - hx, z - hz, x + hx, z + hz, y0 + i * H, y0 + (i + 1) * H, material, { tag: 'container' });
      }
      return this;
    }
    const wt = 0.08;
    const ft = 0.12;
    // suelo, techo y dos laterales; extremos abiertos.
    this.rect(x - hx, z - hz, x + hx, z + hz, y0, y0 + ft, material, { tag: 'container' });
    this.rect(x - hx, z - hz, x + hx, z + hz, y0 + H - 0.1, y0 + H, material, { tag: 'container' });
    if (alongZ) {
      this.rect(x - hx, z - hz, x - hx + wt, z + hz, y0 + ft, y0 + H - 0.1, material, { tag: 'container' });
      this.rect(x + hx - wt, z - hz, x + hx, z + hz, y0 + ft, y0 + H - 0.1, material, { tag: 'container' });
    } else {
      this.rect(x - hx, z - hz, x + hx, z - hz + wt, y0 + ft, y0 + H - 0.1, material, { tag: 'container' });
      this.rect(x - hx, z + hz - wt, x + hx, z + hz, y0 + ft, y0 + H - 0.1, material, { tag: 'container' });
    }
    return this;
  }

  /** Cobertura lineal: baja (1.0 m, encaramable) o alta (2.2 m). Centrada en (x,z). */
  cover(x: number, z: number, length: number, kind: 'low' | 'high', alongZ: boolean, material: string, thickness = 0.6): this {
    const h = kind === 'low' ? COVER_LOW : COVER_HIGH;
    const hx = (alongZ ? thickness : length) / 2;
    const hz = (alongZ ? length : thickness) / 2;
    return this.rect(x - hx, z - hz, x + hx, z + hz, 0, h, material, { tag: `cover_${kind}` });
  }

  // ---------------- props sólidos ----------------

  /**
   * Prop visual + colisión invisible ajustada a PROP_BASE_SIZES[kind] × scale (huella rotada → AABB).
   * `boxes` permite sustituir la colisión por varias cajas locales [x0,y0,z0,x1,y1,z1] (en metros,
   * relativas a pos, antes de rotar).
   */
  solidProp(kind: string, x: number, y: number, z: number, o: PropOpts = {}, boxes?: Array<[number, number, number, number, number, number]>): this {
    const base = PROP_BASE_SIZES[kind] ?? { x: 1, y: 1, z: 1 };
    const sc = o.scale ?? { x: 1, y: 1, z: 1 };
    const sx = base.x * sc.x;
    const sy = base.y * sc.y;
    const sz = base.z * sc.z;
    this.prop(kind, x, y, z, o);
    const local = boxes ?? [[-sx / 2, 0, -sz / 2, sx / 2, sy, sz / 2]];
    const rot = o.rotY ?? 0;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    for (const [ax, ay, az, bx, by, bz] of local) {
      // Rotación local→mundo coherente con yaw: x' = x·cos + z·sin ; z' = -x·sin + z·cos.
      const xs: number[] = [];
      const zs: number[] = [];
      for (const [lx, lz] of [
        [ax, az],
        [ax, bz],
        [bx, az],
        [bx, bz],
      ] as Array<[number, number]>) {
        xs.push(lx * c + lz * s);
        zs.push(-lx * s + lz * c);
      }
      this.rect(x + Math.min(...xs), z + Math.min(...zs), x + Math.max(...xs), z + Math.max(...zs), y + ay, y + by, 'clip', {
        visible: false,
        surface: 'metal',
        tag: `solid:${kind}`,
      });
    }
    return this;
  }

  /** Turismo/todoterreno abandonado: prop 'vehicle' + colisión (carrocería baja encaramable + cabina). */
  vehicle(x: number, z: number, rotY: number, color: string, y = 0): this {
    const b = PROP_BASE_SIZES.vehicle as Vec3;
    const hx = b.x / 2;
    const hz = b.z / 2;
    return this.solidProp('vehicle', x, y, z, { rotY, color }, [
      [-hx, 0, -hz, hx, 1.0, hz],
      [-hx * 0.92, 1.0, -hz * 0.5, hx * 0.92, b.y, hz * 0.35],
    ]);
  }

  /**
   * Camión construido con cajas visibles (cabina + caja de carga), con ruedas decorativas.
   * (x,z) = centro; `alongZ` orienta el largo; `cabFront` = +1 si la cabina mira a +eje.
   */
  truck(x: number, z: number, alongZ: boolean, cabFront: 1 | -1, cabMaterial: string, cargoMaterial: string, length = 8): this {
    const W = 2.5;
    const cabL = 2.3;
    const cargoL = length - cabL - 0.2;
    const a0 = -length / 2;
    const segs: Array<[number, number, number, number, string]> = [];
    // a lo largo del eje local: carga [a0, a0+cargoL], hueco, cabina [length/2-cabL, length/2]
    const cargo: [number, number] = [a0, a0 + cargoL];
    const cab: [number, number] = [length / 2 - cabL, length / 2];
    const flip = (p: [number, number]): [number, number] => (cabFront === 1 ? p : [-p[1], -p[0]]);
    segs.push([...flip(cargo), 0, 3.3, cargoMaterial]);
    segs.push([...flip(cab), 0, 2.9, cabMaterial]);
    // chasis entre cabina y carga
    segs.push([...flip([a0 + cargoL, length / 2 - cabL]), 0, 1.2, 'steel_dark']);
    for (const [s0, s1, y0, y1, m] of segs) {
      if (alongZ) this.rect(x - W / 2, z + s0, x + W / 2, z + s1, y0, y1, m, { tag: 'truck' });
      else this.rect(x + s0, z - W / 2, x + s1, z + W / 2, y0, y1, m, { tag: 'truck' });
    }
    // parabrisas y ruedas decorativas
    const ws = cabFront * (length / 2);
    if (alongZ) {
      this.deco(x - 1.0, z + ws - 0.02 * cabFront, x + 1.0, z + ws + 0.03 * cabFront, 1.6, 2.6, 'vehicle_glass');
    } else {
      this.deco(x + ws - 0.02 * cabFront, z - 1.0, x + ws + 0.03 * cabFront, z + 1.0, 1.6, 2.6, 'vehicle_glass');
    }
    for (const at of [cab[0] + 1.0, cargo[0] + 1.0, cargo[1] - 1.2]) {
      const a = cabFront === 1 ? at : -at;
      for (const sd of [-1, 1]) {
        const px = alongZ ? x + sd * (W / 2 + 0.02) : x + a;
        const pz = alongZ ? z + a : z + sd * (W / 2 + 0.02);
        if (alongZ) this.deco(px - 0.18, pz - 0.5, px + 0.18, pz + 0.5, 0, 1.0, 'tire');
        else this.deco(px - 0.5, pz - 0.18, px + 0.5, pz + 0.18, 0, 1.0, 'tire');
      }
    }
    return this;
  }

  /** Barril (prop + colisión invisible). */
  barrel(x: number, z: number, color = '#3a5f8a', y = 0): this {
    return this.solidProp('barrel', x, y, z, { color });
  }

  /** Grupo de barriles en rejilla compacta (n ≤ 4). */
  barrels(x: number, z: number, n: number, color = '#3a5f8a'): this {
    const offs: Array<[number, number]> = [
      [-0.34, -0.34],
      [0.34, -0.34],
      [-0.34, 0.34],
      [0.34, 0.34],
    ];
    for (let i = 0; i < Math.min(4, n); i++) {
      const o = offs[i] as [number, number];
      this.barrel(x + o[0], z + o[1], color);
    }
    return this;
  }

  // ---------------- límites ----------------

  /**
   * Muros invisibles en el perímetro de los límites (por fuera, 1 m de grosor) desde min.y hasta
   * max.y. La caída por debajo de bounds.min.y es muerte (lo aplica la simulación).
   */
  boundary(bounds: AABB = this.bounds, thickness = 1): this {
    const { min, max } = bounds;
    const o: BoxOpts = { visible: false, tag: 'boundary' };
    this.rect(min.x - thickness, min.z - thickness, min.x, max.z + thickness, min.y, max.y, 'clip', o);
    this.rect(max.x, min.z - thickness, max.x + thickness, max.z + thickness, min.y, max.y, 'clip', o);
    this.rect(min.x, min.z - thickness, max.x, min.z, min.y, max.y, 'clip', o);
    this.rect(min.x, max.z, max.x, max.z + thickness, min.y, max.y, 'clip', o);
    return this;
  }

  // ---------------- props, luces, spawns ----------------

  prop(kind: string, x: number, y: number, z: number, o: PropOpts = {}): this {
    const p: MapProp = { kind, pos: rv(v(x, y, z)) };
    if (o.rotY !== undefined && o.rotY !== 0) p.rotY = round(o.rotY);
    if (o.scale) p.scale = rv(o.scale);
    if (o.color) p.color = o.color;
    if (o.text) p.text = o.text;
    this.props.push(p);
    return this;
  }

  /** Cartel con texto. El frente del cartel mira hacia +Z rotado por rotY. */
  sign(x: number, y: number, z: number, text: string, rotY = 0, color?: string, scale?: Vec3): this {
    return this.prop('sign', x, y, z, { rotY, text, ...(color ? { color } : {}), ...(scale ? { scale } : {}) });
  }

  /** Luminaria emisiva (caja decorativa). No cuenta como luz real. */
  lamp(x: number, y: number, z: number, material = 'lamp_warm', sx = 0.8, sz = 0.25, sy = 0.1): this {
    return this.deco(x - sx / 2, z - sz / 2, x + sx / 2, z + sz / 2, y - sy / 2, y + sy / 2, material, 'lamp');
  }

  /** Luz puntual real (máximo 12 por mapa). */
  light(x: number, y: number, z: number, color: string, intensity: number, range: number, flicker = false): this {
    const l: MapLight = { pos: rv(v(x, y, z)), color, intensity, range };
    if (flicker) l.flicker = true;
    this.lights.push(l);
    return this;
  }

  /** Punto de aparición (pos = pies). Sin yaw → mira hacia `focus` (centro del mapa por defecto). */
  spawn(x: number, y: number, z: number, team: -1 | 0 | 1, yaw?: number): this {
    this.pendingSpawns.push({ pos: v(x, y, z), team, ...(yaw !== undefined ? { yaw } : {}) });
    return this;
  }

  // ---------------- objetivos ----------------

  domination(id: string, x: number, y: number, z: number, radius = 4): this {
    this.objectives.domination.push({ id, pos: rv(v(x, y, z)), radius });
    return this;
  }

  hardpoint(id: string, x: number, y: number, z: number, radius = 4.5): this {
    this.objectives.hardpoints.push({ id, pos: rv(v(x, y, z)), radius });
    return this;
  }

  bombSite(id: string, x: number, y: number, z: number, radius = 3): this {
    this.objectives.bombSites.push({ id, pos: rv(v(x, y, z)), radius });
    return this;
  }

  duelArea(x0: number, z0: number, x1: number, z1: number, y0?: number, y1?: number): this {
    this.objectives.duelArea = {
      min: v(Math.min(x0, x1), y0 ?? this.bounds.min.y, Math.min(z0, z1)),
      max: v(Math.max(x0, x1), y1 ?? this.bounds.max.y, Math.max(z0, z1)),
    };
    return this;
  }

  /** Vista transformada (simetría). `swapTeams` intercambia los equipos 0↔1 de los spawns. */
  view(t: Transform, swapTeams = false): MapView {
    return new MapView(this, t, swapTeams);
  }

  // ---------------- salida ----------------

  /** Construye el MapDef final. Solo incluye los materiales referenciados. */
  build(meta: BuildMeta): MapDef {
    const used = new Set<string>(this.boxes.map((b) => b.material));
    if (meta.theme.groundMaterial) used.add(meta.theme.groundMaterial);
    const materials: Record<string, MaterialDef> = {};
    for (const key of [...used].sort()) {
      const spec = this.materials[key];
      if (!spec) continue; // validateMap lo detectará
      const { surface: _s, ...def } = spec as MaterialSpec;
      materials[key] = def;
    }
    const spawns: SpawnPoint[] = this.pendingSpawns.map((s) => ({
      pos: rv(s.pos),
      yaw: round(s.yaw ?? yawTowards(s.pos.x, s.pos.z, this.focus.x, this.focus.z)),
      team: s.team,
    }));
    const cloneObj = (o: ObjectivePoint): ObjectivePoint => ({ id: o.id, pos: { ...o.pos }, radius: o.radius });
    const objectives: MapObjectives = {
      domination: this.objectives.domination.map(cloneObj),
      hardpoints: this.objectives.hardpoints.map(cloneObj),
      bombSites: this.objectives.bombSites.map(cloneObj),
      ...(this.objectives.duelArea ? { duelArea: { min: { ...this.objectives.duelArea.min }, max: { ...this.objectives.duelArea.max } } } : {}),
    };
    return {
      id: meta.id,
      name: meta.name,
      description: meta.description,
      size: meta.size,
      bounds: { min: { ...this.bounds.min }, max: { ...this.bounds.max } },
      materials,
      boxes: this.boxes,
      props: this.props,
      lights: this.lights,
      theme: meta.theme,
      spawns,
      objectives,
      uiColor: meta.uiColor,
    };
  }
}
