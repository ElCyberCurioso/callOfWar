/**
 * RNG determinista con semilla (mulberry32) y hashes enteros sin estado.
 * Todo funciona con enteros de 32 bits (Math.imul) → idéntico en cualquier motor JS.
 * El estado (RngState) es un objeto plano serializable a JSON.
 */

export interface RngState {
  /** Estado interno de 32 bits (entero con signo). */
  s: number;
}

export function createRng(seed: number): RngState {
  return { s: seed | 0 };
}

/** Siguiente número en [0, 1). Muta el estado. */
export function rngNext(r: RngState): number {
  r.s = (r.s + 0x6d2b79f5) | 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Siguiente entero sin signo de 32 bits. */
export function rngNextU32(r: RngState): number {
  return Math.floor(rngNext(r) * 4294967296) >>> 0;
}

/** Real uniforme en [min, max). */
export function rngRange(r: RngState, min: number, max: number): number {
  return min + (max - min) * rngNext(r);
}

/** Entero uniforme en [min, maxInclusive]. */
export function rngInt(r: RngState, min: number, maxInclusive: number): number {
  return min + Math.floor(rngNext(r) * (maxInclusive - min + 1));
}

export function rngBool(r: RngState, pTrue = 0.5): boolean {
  return rngNext(r) < pTrue;
}

export function rngPick<T>(r: RngState, arr: readonly T[]): T | undefined {
  if (arr.length === 0) return undefined;
  return arr[Math.floor(rngNext(r) * arr.length)];
}

/** Baraja in situ (Fisher-Yates). */
export function rngShuffle<T>(r: RngState, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rngNext(r) * (i + 1));
    const tmp = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = tmp;
  }
  return arr;
}

/** Variante con cierre (no serializable): útil para generación procedural puntual. */
export function mulberry32(seed: number): () => number {
  const st = createRng(seed);
  return () => rngNext(st);
}

// ------------------------------------------------------------------ hashes

function mixK(h: number, k: number): number {
  k = Math.imul(k | 0, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  k = Math.imul(k, 0x1b873593);
  h ^= k;
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

function fmix(h: number, n: number): number {
  h ^= n;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const HASH_SEED = 0x9747b28c | 0;

/** Hash de 32 bits (sin signo) de una lista de enteros (estilo murmur3). Los no enteros se truncan con `|0`. */
export function hash32(...ints: number[]): number {
  let h = HASH_SEED;
  for (let i = 0; i < ints.length; i++) h = mixK(h, ints[i] as number);
  return fmix(h, ints.length);
}

/** Variantes sin rest-args (sin asignación) para rutas calientes. Mismo resultado que hash32(a, b, ...). */
export function hash2(a: number, b: number): number {
  return fmix(mixK(mixK(HASH_SEED, a), b), 2);
}

export function hash3(a: number, b: number, c: number): number {
  return fmix(mixK(mixK(mixK(HASH_SEED, a), b), c), 3);
}

export function hash4(a: number, b: number, c: number, d: number): number {
  return fmix(mixK(mixK(mixK(mixK(HASH_SEED, a), b), c), d), 4);
}

/** Convierte un hash de 32 bits en un real en [0, 1). */
export function hashToUnit(h: number): number {
  return (h >>> 0) / 4294967296;
}

/** Hash FNV-1a de una cadena (para derivar semillas de IDs). */
export function hashString(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
