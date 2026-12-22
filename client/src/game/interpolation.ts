/**
 * Interpolación de entidades remotas.
 *
 * Cada jugador remoto guarda un búfer circular de muestras (tiempo de servidor del snapshot). El render
 * se dibuja en `serverNow − INTERP_DELAY_MS` (el mismo instante que se envía como `rt` en los inputs para
 * la compensación de latencia) interpolando entre las dos muestras que lo rodean; si faltan datos se
 * extrapola con la velocidad hasta `MAX_EXTRAPOLATION_MS` y luego se congela.
 *
 * Sin asignaciones en el camino por frame (muestras preasignadas, salida reutilizable).
 */
import { INTERP_DELAY_MS } from '@zf/shared/constants/index';
import type { Stance } from '@zf/shared/sim/movement';
import type { PlayerPublic } from '@zf/shared/types/game';
import type { Vec3 } from '@zf/shared/types/math';

export const MAX_EXTRAPOLATION_MS = 100;
const BUF = 32;

export interface RemoteSample {
  t: number;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  stance: Stance;
  flags: number;
  weaponId: string;
  team: number;
}

export interface RemotePose {
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  stance: Stance;
  flags: number;
  weaponId: string;
  team: number;
  /** ms extrapolados (0 = interpolación pura). */
  extrapolatedMs: number;
}

function newSample(): RemoteSample {
  return { t: -Infinity, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, stance: 0, flags: 0, weaponId: '', team: 0 };
}

export function newPose(): RemotePose {
  return { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, stance: 0, flags: 0, weaponId: '', team: 0, extrapolatedMs: 0 };
}

/** Diferencia angular más corta b−a en (−π, π]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

export class RemoteBuffer {
  private readonly s: RemoteSample[] = [];
  private head = 0;
  private count = 0;
  /** Último tiempo de snapshot en el que apareció (para retirar ausentes). */
  lastSeen = -Infinity;
  /** Teletransporte detectado (reaparición): no interpolar a través de él. */
  private cutAt = -Infinity;
  /** Primer snapshot recibido SIN este jugador (Infinity = presente): desde ese instante no existe para el cliente. */
  private absentFrom = Infinity;
  /** Última ausencia ya terminada, [gapFrom, gapTo). */
  private gapFrom = Infinity;
  private gapTo = -Infinity;

  constructor() {
    for (let i = 0; i < BUF; i++) this.s.push(newSample());
  }

  get size(): number { return this.count; }

  clear(): void {
    this.head = 0; this.count = 0; this.cutAt = -Infinity; this.lastSeen = -Infinity;
    this.absentFrom = this.gapFrom = Infinity; this.gapTo = -Infinity;
  }

  /** El snapshot de `t` no incluye a este jugador (oculto por la gestión de interés, muerto o fuera). */
  markAbsent(t: number): void { if (this.absentFrom === Infinity && t > this.lastSeen) this.absentFrom = t; }

  /** ¿Existía para el cliente en el instante `t`? (Un corte de red no cuenta como ausencia.) */
  presentAt(t: number): boolean { return t < this.absentFrom && !(t >= this.gapFrom && t < this.gapTo); }

  private at(i: number): RemoteSample { return this.s[(this.head + i) % BUF] as RemoteSample; }

  newest(): RemoteSample | null { return this.count ? this.at(this.count - 1) : null; }

  /** Añade una muestra (tiempos crecientes; duplicados/antiguos se ignoran). */
  push(t: number, p: PlayerPublic): void {
    const last = this.newest();
    if (last && t <= last.t) return;
    this.lastSeen = t;
    if (this.absentFrom !== Infinity) {
      // Reaparece: sin deslizarlo desde donde se dejó de ver.
      this.gapFrom = this.absentFrom; this.gapTo = t; this.absentFrom = Infinity;
      this.cutAt = t;
    }
    if (last) {
      const dx = p.pos.x - last.pos.x, dy = p.pos.y - last.pos.y, dz = p.pos.z - last.pos.z;
      const dt = Math.max(1, t - last.t) / 1000;
      // > 30 m/s implícitos (o reaparición): corte duro
      if ((dx * dx + dy * dy + dz * dz) > (30 * dt + 1) ** 2 || ((last.flags & 1) === 0 && (p.flags & 1) !== 0)) this.cutAt = t;
    }
    let slot: RemoteSample;
    if (this.count < BUF) { slot = this.at(this.count); this.count++; }
    else { slot = this.at(0); this.head = (this.head + 1) % BUF; }
    slot.t = t;
    slot.pos.x = p.pos.x; slot.pos.y = p.pos.y; slot.pos.z = p.pos.z;
    slot.vel.x = p.vel.x; slot.vel.y = p.vel.y; slot.vel.z = p.vel.z;
    slot.yaw = p.yaw; slot.pitch = p.pitch; slot.stance = p.stance; slot.flags = p.flags;
    slot.weaponId = p.weaponId; slot.team = p.team;
  }

  /** Pose en el instante `t` (ms de servidor). Devuelve false si no hay muestras o no estaba presente. */
  sample(t: number, out: RemotePose): boolean {
    const n = this.count;
    if (n === 0 || !this.presentAt(t)) return false;
    const first = this.at(0);
    if (t <= first.t || n === 1) { copyPose(out, first, 0); out.extrapolatedMs = 0; return true; }
    // buscar [a,b] con a.t ≤ t < b.t
    for (let i = n - 1; i > 0; i--) {
      const a = this.at(i - 1);
      if (a.t <= t) {
        const b = this.at(i);
        if (b.t <= t) break; // t por delante de la más nueva → extrapolar
        if (this.cutAt > a.t && this.cutAt <= b.t) {
          copyPose(out, t - a.t < b.t - t ? a : b, 0);
          return true;
        }
        const k = (t - a.t) / (b.t - a.t);
        out.pos.x = a.pos.x + (b.pos.x - a.pos.x) * k;
        out.pos.y = a.pos.y + (b.pos.y - a.pos.y) * k;
        out.pos.z = a.pos.z + (b.pos.z - a.pos.z) * k;
        out.vel.x = a.vel.x + (b.vel.x - a.vel.x) * k;
        out.vel.y = a.vel.y + (b.vel.y - a.vel.y) * k;
        out.vel.z = a.vel.z + (b.vel.z - a.vel.z) * k;
        out.yaw = a.yaw + angleDelta(a.yaw, b.yaw) * k;
        out.pitch = a.pitch + (b.pitch - a.pitch) * k;
        const src = k < 0.5 ? a : b;
        out.stance = src.stance; out.flags = src.flags; out.weaponId = src.weaponId; out.team = src.team;
        out.extrapolatedMs = 0;
        return true;
      }
    }
    // extrapolación limitada desde la última muestra
    const last = this.at(n - 1);
    const ex = Math.min(MAX_EXTRAPOLATION_MS, Math.max(0, t - last.t));
    copyPose(out, last, ex);
    out.extrapolatedMs = ex;
    return true;
  }
}

function copyPose(out: RemotePose, s: RemoteSample, extraMs: number): void {
  const dt = extraMs / 1000;
  const alive = (s.flags & 1) !== 0;
  out.pos.x = s.pos.x + (alive ? s.vel.x * dt : 0);
  out.pos.y = s.pos.y; // sin extrapolación vertical (gravedad/saltos)
  out.pos.z = s.pos.z + (alive ? s.vel.z * dt : 0);
  out.vel.x = s.vel.x; out.vel.y = s.vel.y; out.vel.z = s.vel.z;
  out.yaw = s.yaw; out.pitch = s.pitch; out.stance = s.stance; out.flags = s.flags; out.weaponId = s.weaponId; out.team = s.team;
}

/** Conjunto de búferes por jugador remoto + instante de render. */
export class Interpolator {
  readonly buffers = new Map<number, RemoteBuffer>();
  delayMs = INTERP_DELAY_MS;
  private readonly pool: RemoteBuffer[] = [];

  /** Ingiere los jugadores de un snapshot (excepto `selfId`). */
  ingest(time: number, players: readonly PlayerPublic[], selfId: number): void {
    for (let i = 0; i < players.length; i++) {
      const p = players[i] as PlayerPublic;
      if (p.id === selfId) continue;
      let b = this.buffers.get(p.id);
      if (!b) {
        b = this.pool.pop() ?? new RemoteBuffer();
        b.clear();
        this.buffers.set(p.id, b);
      }
      b.push(time, p);
    }
    for (const b of this.buffers.values()) if (b.lastSeen < time) b.markAbsent(time);
  }

  /** Retira búferes de jugadores que no aparecen desde hace `ms` (fuera de interés / se fueron). */
  prune(serverTime: number, ms = 1500, onRemove?: (id: number) => void): void {
    for (const [id, b] of this.buffers) {
      if (serverTime - b.lastSeen > ms) {
        this.buffers.delete(id);
        b.clear();
        this.pool.push(b);
        onRemove?.(id);
      }
    }
  }

  /** Instante de render para `serverNow`. */
  renderTime(serverNow: number): number { return serverNow - this.delayMs; }

  sample(id: number, t: number, out: RemotePose): boolean {
    const b = this.buffers.get(id);
    return b ? b.sample(t, out) : false;
  }

  clear(): void {
    for (const b of this.buffers.values()) { b.clear(); this.pool.push(b); }
    this.buffers.clear();
  }
}
