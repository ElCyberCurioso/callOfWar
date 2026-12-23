/** Acústica del lugar: cuánto techo y espacio rodea al oyente y cuánto tapa la geometría cada sonido. Puro: solo lanza rayos. */
import type { Vec3 } from '@zf/shared/types/math';

/** Lo que se usa de `CollisionWorld`. */
export interface AcousticWorld {
  segmentClear(from: Vec3, to: Vec3, mask: 'bullet'): boolean;
  raycast(origin: Vec3, dir: Vec3, maxDist: number, mask: 'bullet'): { dist: number } | null;
}

export interface Acoustics {
  /** 0 al aire libre .. 1 bajo techo. */
  indoor: number;
  /** 0 cuarto pequeño .. 1 nave o calle ancha. */
  size: number;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const D = Math.SQRT1_2;
const UP: Vec3 = { x: 0, y: 1, z: 0 };
const TILTED: readonly Vec3[] = [{ x: D, y: D, z: 0 }, { x: -D, y: D, z: 0 }, { x: 0, y: D, z: D }, { x: 0, y: D, z: -D }];
const AROUND: readonly Vec3[] = Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4), y: 0, z: Math.sin((i * Math.PI) / 4) }));
const ROOF_REACH = 14;
const WALL_REACH = 20;

/** Sondea el entorno del oyente (13 rayos). Pensado para unas pocas veces por segundo. */
export function probeAcoustics(world: AcousticWorld, at: Vec3): Acoustics {
  let roof = world.raycast(at, UP, ROOF_REACH, 'bullet') ? 2 : 0;
  for (const d of TILTED) if (world.raycast(at, d, ROOF_REACH, 'bullet')) roof++;
  let sum = 0;
  for (const d of AROUND) sum += world.raycast(at, d, WALL_REACH, 'bullet')?.dist ?? WALL_REACH;
  // Entre dos fachadas los rayos inclinados chocan, pero el cielo sigue abierto: hace falta también el de arriba.
  return { indoor: clamp01((roof / 6 - 0.35) / 0.45), size: clamp01((sum / AROUND.length - 3.5) / 9) };
}

/** Consulta barata para otro punto del mapa (el que dispara): ¿tiene techo encima? */
export function hasRoof(world: AcousticWorld, at: Vec3): boolean {
  return world.raycast(at, UP, ROOF_REACH, 'bullet') !== null;
}

const BYPASS_SIDE = 1.8;
const BYPASS_UP = 2.2;

/**
 * Cuánto tapa la geometría un sonido: 0 a la vista; ~0.4 si solo hay que rodear un obstáculo (llega por el borde);
 * 0.7 a través de una pared fina; 0.95 detrás de un edificio.
 */
export function occlusionBetween(world: AcousticWorld, from: Vec3, to: Vec3): number {
  // Los pasos suenan a ras de suelo: se levanta el punto para no chocar con él.
  const src: Vec3 = { x: to.x, y: to.y + 0.35, z: to.z };
  if (world.segmentClear(from, src, 'bullet')) return 0;
  const over: Vec3 = { x: src.x, y: src.y + BYPASS_UP, z: src.z };
  if (world.segmentClear(from, over, 'bullet') && world.segmentClear(over, src, 'bullet')) return 0.35;
  const dx = src.x - from.x;
  const dy = src.y - from.y;
  const dz = src.z - from.z;
  const flat = Math.hypot(dx, dz);
  if (flat > 0.5) {
    for (const side of [BYPASS_SIDE, -BYPASS_SIDE]) {
      const via: Vec3 = { x: (from.x + src.x) / 2 - (dz / flat) * side, y: (from.y + src.y) / 2, z: (from.z + src.z) / 2 + (dx / flat) * side };
      if (world.segmentClear(from, via, 'bullet') && world.segmentClear(via, src, 'bullet')) return 0.45;
    }
  }
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir: Vec3 = { x: dx / len, y: dy / len, z: dz / len };
  const back: Vec3 = { x: -dir.x, y: -dir.y, z: -dir.z };
  const near = world.raycast(from, dir, len, 'bullet')?.dist ?? 0;
  const far = world.raycast(src, back, len, 'bullet')?.dist ?? 0;
  return len - near - far < 1.2 ? 0.7 : 0.95;
}
