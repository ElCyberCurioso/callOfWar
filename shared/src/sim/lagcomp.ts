import type { Vec3 } from '../types/math';
import { MAX_LAG_COMP_MS } from '../constants/index';
import type { Stance } from './movement';
import { lerpAngle } from './vec';

/**
 * Historial de poses por jugador para compensación de latencia (rebobinado del servidor).
 * Búfer circular de capacidad fija con entradas preasignadas (sin asignaciones en push/sample).
 */

export interface HistoryPose {
  /** Tiempo de servidor (ms). */
  t: number;
  pos: Vec3;
  yaw: number;
  pitch: number;
  stance: Stance;
  height: number;
}

export interface PoseSource {
  pos: Vec3;
  yaw: number;
  pitch: number;
  stance: Stance;
  height: number;
}

export function createHistoryPose(): HistoryPose {
  return { t: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, stance: 0, height: 0 };
}

function copyPose(dst: HistoryPose, t: number, src: PoseSource): void {
  dst.t = t;
  dst.pos.x = src.pos.x;
  dst.pos.y = src.pos.y;
  dst.pos.z = src.pos.z;
  dst.yaw = src.yaw;
  dst.pitch = src.pitch;
  dst.stance = src.stance;
  dst.height = src.height;
}

export class PoseHistory {
  readonly capacity: number;
  private readonly buf: HistoryPose[];
  /** Índice físico de la entrada más antigua. */
  private head = 0;
  private count = 0;

  constructor(capacity = 64) {
    this.capacity = Math.max(2, Math.floor(capacity));
    this.buf = [];
    for (let i = 0; i < this.capacity; i++) this.buf.push(createHistoryPose());
  }

  get size(): number {
    return this.count;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  /** Entrada i-ésima en orden cronológico (0 = más antigua). Referencia interna: no mutar. */
  at(i: number): HistoryPose | undefined {
    if (i < 0 || i >= this.count) return undefined;
    return this.buf[(this.head + i) % this.capacity];
  }

  oldestTime(): number {
    return this.count > 0 ? this.buf[this.head]!.t : NaN;
  }

  newestTime(): number {
    return this.count > 0 ? this.buf[(this.head + this.count - 1) % this.capacity]!.t : NaN;
  }

  /**
   * Añade una pose en el instante t (ms). Tiempos no crecientes: igual al último → lo sobrescribe;
   * menor → se ignora. Al llenarse descarta la más antigua.
   */
  push(t: number, pose: PoseSource): void {
    if (!Number.isFinite(t)) return;
    if (this.count > 0) {
      const lastIdx = (this.head + this.count - 1) % this.capacity;
      const last = this.buf[lastIdx]!;
      if (t < last.t) return;
      if (t === last.t) {
        copyPose(last, t, pose);
        return;
      }
    }
    let idx: number;
    if (this.count < this.capacity) {
      idx = (this.head + this.count) % this.capacity;
      this.count++;
    } else {
      idx = this.head;
      this.head = (this.head + 1) % this.capacity;
    }
    copyPose(this.buf[idx]!, t, pose);
  }

  /**
   * Pose interpolada en t (ms), acotada al rango disponible. Posición/altura/pitch lineales, yaw por el
   * camino corto, postura discreta de la muestra más cercana. null si el historial está vacío.
   */
  sample(t: number, out: HistoryPose = createHistoryPose()): HistoryPose | null {
    const n = this.count;
    if (n === 0) return null;
    const cap = this.capacity;
    const first = this.buf[this.head]!;
    const last = this.buf[(this.head + n - 1) % cap]!;
    if (n === 1 || !(t > first.t)) {
      copyPose(out, first.t, first);
      return out;
    }
    if (t >= last.t) {
      copyPose(out, last.t, last);
      return out;
    }
    // Búsqueda binaria del último índice cronológico con time <= t.
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.buf[(this.head + mid) % cap]!.t <= t) lo = mid;
      else hi = mid;
    }
    const a = this.buf[(this.head + lo) % cap]!;
    const b = this.buf[(this.head + hi) % cap]!;
    const span = b.t - a.t;
    const f = span > 0 ? (t - a.t) / span : 0;
    out.t = t;
    out.pos.x = a.pos.x + (b.pos.x - a.pos.x) * f;
    out.pos.y = a.pos.y + (b.pos.y - a.pos.y) * f;
    out.pos.z = a.pos.z + (b.pos.z - a.pos.z) * f;
    out.yaw = lerpAngle(a.yaw, b.yaw, f);
    out.pitch = a.pitch + (b.pitch - a.pitch) * f;
    out.height = a.height + (b.height - a.height) * f;
    out.stance = f < 0.5 ? a.stance : b.stance;
    return out;
  }
}

/**
 * Instante (ms) al que rebobinar para validar un disparo: el `rt` del cliente acotado a
 * [nowMs − maxMs, nowMs]. rt no finito → nowMs.
 */
export function rewindTime(nowMs: number, clientRt: number, maxMs: number = MAX_LAG_COMP_MS): number {
  if (!Number.isFinite(clientRt)) return nowMs;
  const lo = nowMs - Math.max(0, maxMs);
  return clientRt < lo ? lo : clientRt > nowMs ? nowMs : clientRt;
}
