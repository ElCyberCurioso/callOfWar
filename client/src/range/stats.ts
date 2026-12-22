/** Estadísticas en vivo del campo de tiro (puras): daño, DPS, precisión, TTK y trazado de dispersión/retroceso. */
import { computeHitDamage } from '@zf/shared/sim/ballistics';
import { fireIntervalMs } from '@zf/shared/sim/weapon';
import type { HitZone, WeaponDef, WeaponStats } from '@zf/shared/types/content';
import type { Vec3 } from '@zf/shared/types/math';
import type { TargetHit } from './targets';

/** Sin impactos durante este tiempo, el siguiente abre una nueva ráfaga de DPS. */
export const DPS_GAP_MS = 1500;
/** El trazado empieza de nuevo tras esta pausa o si la vista se aleja de la referencia. */
export const TRACE_GAP_MS = 2000;
export const TRACE_MAX_DEG = 8;
export const TRACE_CAP = 160;

const DEG = 180 / Math.PI;

export interface TtkEstimate { shots: number; ttkMs: number }

/**
 * TTK teórico: disparos para `hp` a esa distancia y zona y tiempo entre el primero y el último, contando la
 * pausa entre ráfagas. En escopetas supone que entran todos los perdigones. `null` si el arma no hace daño.
 */
export function theoreticalTtk(def: WeaponDef, stats: WeaponStats, zone: HitZone, dist: number, hp = 100): TtkEstimate | null {
  const perShot = computeHitDamage(def, stats, zone, dist) * Math.max(1, def.pellets ?? 1);
  if (!(perShot > 0) || dist > stats.maxRange) return null;
  const shots = Math.ceil(hp / perShot);
  const iv = fireIntervalMs(stats);
  const burst = def.fireMode === 'burst' ? Math.max(1, def.burstCount ?? 1) : 1;
  if (burst === 1) return { shots, ttkMs: (shots - 1) * iv };
  const cycle = (burst - 1) * iv + Math.max(iv, def.burstDelayMs ?? 0);
  const k = shots - 1;
  return { shots, ttkMs: Math.floor(k / burst) * cycle + (k % burst) * iv };
}

export interface TracePoint {
  /** Desviación (grados) respecto a la puntería del primer disparo: +x derecha, +y arriba. */
  x: number;
  y: number;
  hit: boolean;
  /** Primer perdigón de su disparo (los demás no se unen con la línea). */
  lead: boolean;
}

export class RangeStats {
  shots = 0;
  hits = 0;
  headshots = 0;
  damage = 0;
  kills = 0;
  lastDamage = 0;
  lastDist = 0;
  lastZone: HitZone | null = null;
  lastTtkMs = -1;
  bestTtkMs = -1;
  readonly trace: TracePoint[] = [];
  /** Cambia cada vez que hay algo nuevo que pintar. */
  version = 0;
  private burstDamage = 0;
  private burstStart = 0;
  private burstLast = -Infinity;
  private burstInterval = 100;
  private refYaw = 0;
  private refPitch = 0;
  private lastShotAt = -Infinity;

  get accuracy(): number { return this.shots > 0 ? this.hits / this.shots : 0; }
  get headshotRate(): number { return this.hits > 0 ? this.headshots / this.hits : 0; }
  /** Daño por segundo de la última ráfaga con impactos. */
  get dps(): number {
    if (this.burstDamage <= 0) return 0;
    return this.burstDamage / ((this.burstLast - this.burstStart + this.burstInterval) / 1000);
  }

  reset(): void {
    this.shots = this.hits = this.headshots = this.damage = this.kills = 0;
    this.lastDamage = this.lastDist = 0;
    this.lastZone = null;
    this.lastTtkMs = this.bestTtkMs = -1;
    this.burstDamage = 0;
    this.burstLast = -Infinity;
    this.resetTrace();
  }

  resetTrace(): void { this.trace.length = 0; this.lastShotAt = -Infinity; this.version++; }

  /** Registra un disparo ya resuelto. `aimYaw/aimPitch` = puntería real del comando (con la subida del retroceso). */
  onShot(now: number, aimYaw: number, aimPitch: number, pellets: readonly Vec3[], pelletDist: readonly number[], hits: readonly TargetHit[], intervalMs: number): void {
    this.shots++;
    if (hits.length > 0) this.hits++;
    let head = false;
    for (const h of hits) if (h.headshot) head = true;
    if (head) this.headshots++;
    this.onDamage(now, hits, intervalMs);
    this.addTrace(now, aimYaw, aimPitch, pellets, pelletDist);
    this.version++;
  }

  /** Daño que no viene de un disparo (explosivos): cuenta para daño/DPS/TTK, no para la precisión. */
  onDamage(now: number, hits: readonly TargetHit[], intervalMs: number): void {
    if (hits.length === 0) return;
    let dmg = 0;
    for (const h of hits) {
      dmg += h.damage;
      if (h.killed) {
        this.kills++;
        this.lastTtkMs = h.ttkMs;
        if (this.bestTtkMs < 0 || h.ttkMs < this.bestTtkMs) this.bestTtkMs = h.ttkMs;
      }
    }
    const top = hits.reduce((a, b) => (b.damage > a.damage ? b : a));
    this.lastDamage = top.damage;
    this.lastDist = top.dist;
    this.lastZone = top.zone;
    this.damage += dmg;
    if (now - this.burstLast > DPS_GAP_MS) { this.burstStart = now; this.burstDamage = 0; }
    this.burstDamage += dmg;
    this.burstLast = now;
    this.burstInterval = Math.max(1, intervalMs);
    this.version++;
  }

  private addTrace(now: number, aimYaw: number, aimPitch: number, pellets: readonly Vec3[], pelletDist: readonly number[]): void {
    const away = Math.hypot(wrap(aimYaw - this.refYaw) * DEG, (aimPitch - this.refPitch) * DEG) > TRACE_MAX_DEG;
    if (this.trace.length === 0 || now - this.lastShotAt > TRACE_GAP_MS || away) {
      this.trace.length = 0;
      this.refYaw = aimYaw;
      this.refPitch = aimPitch;
    }
    this.lastShotAt = now;
    for (let i = 0; i < pellets.length; i++) {
      const d = pellets[i] as Vec3;
      const yaw = Math.atan2(d.x, d.z);
      const pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
      this.trace.push({ x: wrap(yaw - this.refYaw) * DEG, y: (pitch - this.refPitch) * DEG, hit: Number.isFinite(pelletDist[i] ?? Infinity), lead: i === 0 });
    }
    if (this.trace.length > TRACE_CAP) this.trace.splice(0, this.trace.length - TRACE_CAP);
  }
}

function wrap(a: number): number {
  let x = a % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  else if (x < -Math.PI) x += Math.PI * 2;
  return x;
}
