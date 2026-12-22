/**
 * Línea de tiempo de una repetición (`KillcamData`): pura, sin Babylon.
 *
 * El servidor graba a ~15 Hz solo los fotogramas en los que tirador y víctima estaban vivos, y añade uno final
 * en el instante de la baja. Si hubo un hueco (uno de los dos reapareció dentro de la ventana), la repetición
 * empieza después de él: interpolar a través de una reaparición arrastraría la cámara por el mapa.
 *
 * `sample` y `nextShot` no asignan memoria y están pensados para tiempos crecientes (cursor), aunque también
 * admiten retroceder.
 */
import { isReplayable, MAX_FRAME_GAP_MS, MIN_CLIP_MS, segmentStart } from '@zf/shared/game/replayable';
import { GAME_TUNING } from '@zf/shared/game/tuning';
import { eyeHeightForHull } from '@zf/shared/sim/movement';
import type { Stance } from '@zf/shared/sim/movement';
import type { KillcamData, KillcamFrame } from '@zf/shared/types/game';
import type { Vec3 } from '@zf/shared/types/math';
import { angleDelta } from '../interpolation';

// La regla de «se puede reproducir» es la misma con la que el servidor elige la mejor jugada.
export { isReplayable, MAX_FRAME_GAP_MS, MIN_CLIP_MS, segmentStart };
/** Espera entre la muerte y el arranque de la repetición (se ve la propia caída). */
export const KILLCAM_DELAY_MS = 500;
/** La mejor jugada no se omite con el teclado hasta pasado esto: al acabar la partida aún se está jugando. */
export const SKIP_GUARD_MS = 800;
const SAFETY_MS = 200;
const FULL_LEAD_MS = 5000;

const HULL = [1.8, 1.2, 0.6] as const;
const eyeOf = (s: Stance): number => eyeHeightForHull(HULL[s] ?? 1.8);

export interface ReplayPose {
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  stance: Stance;
  /** Altura de los ojos sobre los pies, suavizada entre posturas. */
  eyeH: number;
  flags: number;
  weaponId: string;
}

export function newReplayPose(): ReplayPose {
  return { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, stance: 0, eyeH: eyeOf(0), flags: 0, weaponId: '' };
}

/**
 * ¿Esta pulsación omite la mejor jugada? No valen la repetición automática de una tecla que ya estaba pulsada
 * (saltar justo cuando termina la partida) ni las pulsaciones de los primeros instantes.
 */
export function isSkipPress(k: { code: string; repeat: boolean }, shownMs: number): boolean {
  return !k.repeat && shownMs >= SKIP_GUARD_MS && (k.code === 'Space' || k.code === 'Enter' || k.code === 'Escape');
}

export type ReplayShot = KillcamData['shots'][number];
export interface ClipLength { leadMs: number; holdMs: number }

/**
 * Cuánto se muestra antes y después de la baja para que la repetición acabe ANTES de la reaparición automática
 * del servidor. Sin reaparición (eliminación) se muestra entera.
 */
export function killcamLength(respawnDelayMs: number, canRespawn: boolean): ClipLength {
  if (!canRespawn) return { leadMs: FULL_LEAD_MS, holdMs: 1400 };
  const budget = Math.max(0, respawnDelayMs) + GAME_TUNING.autoRespawnExtraMs - KILLCAM_DELAY_MS - SAFETY_MS;
  const holdMs = Math.min(1000, Math.max(300, budget * 0.22));
  return { leadMs: Math.min(FULL_LEAD_MS, budget - holdMs), holdMs };
}

export class ReplayTimeline {
  /** Instante de la baja (reloj del servidor). */
  readonly killAt: number;
  readonly startAt: number;
  readonly endAt: number;
  private readonly first: number;
  private readonly frames: readonly KillcamFrame[];
  private readonly shots: readonly ReplayShot[];
  private cur: number;
  private shotCur = 0;

  constructor(data: KillcamData, len: ClipLength) {
    this.frames = data.frames;
    this.first = segmentStart(data.frames);
    this.killAt = (data.frames[data.frames.length - 1] as KillcamFrame).t;
    this.startAt = Math.max((data.frames[this.first] as KillcamFrame).t, this.killAt - len.leadMs);
    this.endAt = this.killAt + len.holdMs;
    this.shots = [...(data.shots ?? [])].sort((a, b) => a.t - b.t);
    this.cur = this.first;
    this.rewind();
  }

  get durationMs(): number { return this.endAt - this.startAt; }

  rewind(): void {
    this.cur = this.first;
    this.shotCur = 0;
    while (this.shotCur < this.shots.length && (this.shots[this.shotCur] as ReplayShot).t < this.startAt) this.shotCur++;
  }

  /** Poses del tirador y de la víctima en `t`. Tras la baja, el tirador queda congelado. */
  sample(t: number, killer: ReplayPose, victim: ReplayPose): void {
    const f = this.frames;
    const last = f.length - 1;
    if (t < (f[this.cur] as KillcamFrame).t) this.cur = this.first;
    while (this.cur < last - 1 && (f[this.cur + 1] as KillcamFrame).t <= t) this.cur++;
    const a = f[this.cur] as KillcamFrame;
    const b = f[this.cur + 1] as KillcamFrame;
    const span = b.t - a.t;
    const k = span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 1;
    // El fotograma final llega sin marcas de estado: valen las del anterior.
    const near = k < 0.5 || this.cur + 1 === last ? a : b;
    const moving = t < b.t;
    blend(killer, a.killer, b.killer, near.killer, k, span, moving);
    killer.weaponId = near.killer.weaponId;
    blend(victim, a.victim, b.victim, near.victim, k, span, moving);
  }

  /** Siguiente disparo del tirador con hora ≤ `t`, o `null`. Llamar en bucle cada frame. */
  nextShot(t: number): ReplayShot | null {
    const s = this.shots[this.shotCur];
    if (!s || s.t > t) return null;
    this.shotCur++;
    return s;
  }
}

type FramePose = KillcamFrame['victim'];

function blend(out: ReplayPose, a: FramePose, b: FramePose, near: FramePose, k: number, spanMs: number, moving: boolean): void {
  out.pos.x = a.pos.x + (b.pos.x - a.pos.x) * k;
  out.pos.y = a.pos.y + (b.pos.y - a.pos.y) * k;
  out.pos.z = a.pos.z + (b.pos.z - a.pos.z) * k;
  const inv = moving && spanMs > 0 ? 1000 / spanMs : 0;
  out.vel.x = (b.pos.x - a.pos.x) * inv;
  out.vel.y = (b.pos.y - a.pos.y) * inv;
  out.vel.z = (b.pos.z - a.pos.z) * inv;
  out.yaw = a.yaw + angleDelta(a.yaw, b.yaw) * k;
  out.pitch = a.pitch + (b.pitch - a.pitch) * k;
  out.stance = near.stance;
  out.eyeH = eyeOf(a.stance) + (eyeOf(b.stance) - eyeOf(a.stance)) * k;
  out.flags = near.flags;
}
