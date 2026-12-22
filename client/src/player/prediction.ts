/**
 * Predicción del jugador local con el MISMO paso que el servidor (`stepPlayerCore`).
 *
 * - Cada `InputCmd` = un paso fijo de 1/60 s. `FixedStepper` acumula el tiempo real y decide cuántos
 *   pasos tocan por frame (máx. 8; el resto se descarta tras parones).
 * - `Predictor.step(cmd)` aplica el paso localmente y guarda el comando pendiente.
 * - `Predictor.reconcile(self, ack)`: estado autoritativo del snapshot (en `ack`), descarta los comandos
 *   con `seq ≤ ack`. Si coincide con lo que se predijo para `ack` (salvo el redondeo del snapshot) no
 *   hay nada que corregir; si no, adopta el del servidor y re-simula el resto. El error visual se
 *   suaviza (≈100 ms) si es pequeño y se aplica de golpe si es grande (teletransporte, reaparición).
 *
 *   La comparación no es solo una optimización: `self` viaja redondeado a 1e-4 y re-simular decenas de
 *   comandos desde un estado redondeado junto a escalones o paredes amplifica ese redondeo hasta
 *   decenas de centímetros, aunque la predicción fuese exacta.
 * - `renderEye(alpha)`: posición de los ojos interpolada entre los dos últimos pasos predichos (cámara
 *   suave a cualquier FPS) + corrección pendiente.
 */
import { SIM_DT } from '@zf/shared/constants/index';
import { createPlayerStepScratch, stepPlayerCore, type PlayerStepInputs, type PlayerStepScratch } from '@zf/shared/game/playerStep';
import type { CollisionWorld } from '@zf/shared/sim/collision';
import { sanitizeInput, type InputCmd } from '@zf/shared/sim/input';
import { createMoveEvents, createMoveState, eyeHeight, type MoveEvents, type MoveState } from '@zf/shared/sim/movement';
import { createWeaponEvents, createWeaponRuntime, type WeaponCtx, type WeaponEvents, type WeaponRuntime } from '@zf/shared/sim/weapon';
import type { WeaponStats } from '@zf/shared/types/content';
import type { Vec3 } from '@zf/shared/types/math';

export const STEP_MS = SIM_DT * 1000;
/** Error por encima del cual la corrección es instantánea (m). */
export const SNAP_ERROR_M = 2;
/** Constante de tiempo del suavizado de errores pequeños (s). */
export const SMOOTH_TAU_S = 0.1;
const PENDING_CAP = 256;
/** Diferencia por campo atribuible al redondeo del snapshot (1e-4) y no a una predicción errónea. */
const MATCH_TOLERANCE = 1e-3;

/** Copia profunda sin asignaciones de objetos planos de números/vectores/arrays (MoveState, WeaponRuntime). */
export function copyInto<T extends object>(dst: T, src: T): T {
  const d = dst as Record<string, unknown>;
  const s = src as Record<string, unknown>;
  for (const k in s) {
    const v = s[k];
    if (v !== null && typeof v === 'object') {
      if (Array.isArray(v)) {
        const da = d[k] as unknown[] | undefined;
        if (Array.isArray(da)) { for (let i = 0; i < v.length; i++) da[i] = v[i]; da.length = v.length; }
        else d[k] = v.slice();
      } else {
        const dv = d[k];
        if (dv !== null && typeof dv === 'object') copyInto(dv as object, v as object);
        else d[k] = { ...(v as object) };
      }
    } else d[k] = v;
  }
  return dst;
}

/** ¿`a` coincide con `b` en todos los campos de `b` (números con tolerancia)? Sin asignaciones. */
export function nearlyEqual(a: object, b: object, tol: number): boolean {
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const k in y) {
    const u = x[k];
    const v = y[k];
    if (typeof v === 'number' && typeof u === 'number') {
      if (!(Math.abs(u - v) <= tol)) return false;
    } else if (v !== null && typeof v === 'object' && u !== null && typeof u === 'object') {
      if (!nearlyEqual(u, v, tol)) return false;
    } else if (u !== v) return false;
  }
  return true;
}

export function copyCmd(dst: InputCmd, src: InputCmd): InputCmd {
  dst.seq = src.seq; dst.fwd = src.fwd; dst.str = src.str; dst.yaw = src.yaw; dst.pitch = src.pitch; dst.btn = src.btn; dst.rt = src.rt;
  return dst;
}

/** Acumulador de pasos fijos. */
export class FixedStepper {
  acc = 0;
  maxSteps = 8;
  /** Devuelve los pasos a ejecutar para `dtMs` de tiempo real. */
  advance(dtMs: number): number {
    this.acc += Math.max(0, dtMs);
    let n = Math.floor(this.acc / STEP_MS);
    if (n > this.maxSteps) { n = this.maxSteps; this.acc = 0; }
    else this.acc -= n * STEP_MS;
    return n;
  }
  /** Fracción [0,1) del paso en curso (interpolación de render). */
  get alpha(): number { return Math.min(1, this.acc / STEP_MS); }
  reset(): void { this.acc = 0; }
}

export interface StepResult { move: MoveEvents; weapon: WeaponEvents }

const ZERO_STATS = null as unknown as WeaponStats;

export class Predictor {
  readonly move: MoveState;
  readonly weapon: WeaponRuntime;
  inputs: PlayerStepInputs;
  world: CollisionWorld;
  /** false hasta el primer snapshot con `self` (tras `start` o reconexión). */
  ready = false;
  nextSeq = 1;
  /** Corrección visual pendiente (m), se amortigua a 0. */
  readonly err: Vec3 = { x: 0, y: 0, z: 0 };
  /** Diagnóstico: magnitud de la última corrección y media móvil. */
  lastCorrection = 0;
  avgCorrection = 0;
  corrections = 0;
  snaps = 0;

  private readonly pending: InputCmd[] = [];
  private pHead = 0;
  private pCount = 0;
  /** Estado predicho tras cada comando (anillo por `seq`), para compararlo con el del servidor. */
  private readonly history: Array<{ seq: number; move: MoveState; weapon: WeaponRuntime }> = [];
  private readonly scratch: PlayerStepScratch = createPlayerStepScratch();
  private readonly replayScratch: PlayerStepScratch = createPlayerStepScratch();
  private readonly prevPos: Vec3 = { x: 0, y: 0, z: 0 };
  private prevEyeH = 1.62;
  private readonly before: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly cmdTmp: InputCmd = { seq: 0, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 };
  /** Resultado vacío (jugador muerto: el servidor no simula sus comandos). */
  private readonly idle: StepResult = { move: createMoveEvents(), weapon: createWeaponEvents() };

  constructor(world: CollisionWorld, inputs: PlayerStepInputs) {
    this.world = world;
    this.inputs = inputs;
    this.move = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    this.weapon = createWeaponRuntime(inputs.stats[0] ?? ZERO_STATS, inputs.stats[1] ?? ZERO_STATS);
    for (let i = 0; i < PENDING_CAP; i++) {
      this.pending.push({ seq: 0, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 });
      this.history.push({ seq: -1, move: createMoveState({ x: 0, y: 0, z: 0 }, 0), weapon: createWeaponRuntime(inputs.stats[0] ?? ZERO_STATS, inputs.stats[1] ?? ZERO_STATS) });
    }
  }

  private record(seq: number): void {
    const h = this.history[seq % PENDING_CAP]!;
    h.seq = seq;
    copyInto(h.move, this.move);
    copyInto(h.weapon, this.weapon);
  }

  private matches(self: { move: MoveState; weapon: WeaponRuntime }, ack: number): boolean {
    const h = this.history[ack % PENDING_CAP]!;
    return h.seq === ack && nearlyEqual(h.move, self.move, MATCH_TOLERANCE) && nearlyEqual(h.weapon, self.weapon, MATCH_TOLERANCE);
  }

  private clearHistory(): void { for (const h of this.history) h.seq = -1; }

  get pendingCount(): number { return this.pCount; }
  /** Contexto de arma del último paso predicho (dispersión de la mira). */
  get weaponCtx(): WeaponCtx | undefined { return this.scratch.wctx; }

  /** Estado autoritativo inicial (primer snapshot): numera desde `ack + 1`. */
  start(self: { move: MoveState; weapon: WeaponRuntime }, ack: number): void {
    copyInto(this.move, self.move);
    copyInto(this.weapon, self.weapon);
    this.pCount = 0;
    this.pHead = 0;
    this.nextSeq = Math.max(1, ack + 1);
    this.clearHistory();
    this.record(ack);
    this.ready = true;
    this.err.x = this.err.y = this.err.z = 0;
    this.syncPrev();
  }

  /** Sin snapshot propio (reconexión, nueva partida): espera al siguiente. */
  reset(): void {
    this.ready = false;
    this.pCount = 0;
    this.pHead = 0;
  }

  private syncPrev(): void {
    this.prevPos.x = this.move.pos.x; this.prevPos.y = this.move.pos.y; this.prevPos.z = this.move.pos.z;
    this.prevEyeH = eyeHeight(this.move);
  }

  /**
   * Un paso predicho. `cmd` se sanea igual que en el servidor, recibe `seq` y se guarda como pendiente.
   * Devuelve los eventos del paso (válidos hasta el siguiente `step`).
   */
  step(cmd: InputCmd): StepResult {
    cmd.seq = this.nextSeq++;
    sanitizeInput(cmd, cmd);
    this.syncPrev();
    const slot = (this.pHead + this.pCount) % PENDING_CAP;
    if (this.pCount === PENDING_CAP) { this.pHead = (this.pHead + 1) % PENDING_CAP; this.pCount--; }
    copyCmd(this.pending[slot] as InputCmd, cmd);
    this.pCount++;
    const r = this.inputs.alive ? stepPlayerCore(this.move, this.weapon, cmd, this.inputs, this.world, this.scratch) : this.idle;
    this.record(cmd.seq);
    return r;
  }

  /**
   * Reconciliación con el estado autoritativo en `ack`. Devuelve el error de posición (m) antes de suavizar.
   */
  reconcile(self: { move: MoveState; weapon: WeaponRuntime }, ack: number): number {
    if (!this.ready) { this.start(self, ack); return 0; }
    // 1) descartar confirmados
    while (this.pCount > 0 && (this.pending[this.pHead] as InputCmd).seq <= ack) {
      this.pHead = (this.pHead + 1) % PENDING_CAP;
      this.pCount--;
    }
    // ack por delante de lo enviado (reinicio del servidor/reconexión): renumerar
    if (ack >= this.nextSeq) this.nextSeq = ack + 1;
    if (this.matches(self, ack)) {
      this.lastCorrection = 0;
      this.avgCorrection *= 0.95;
      return 0;
    }
    const b = this.before;
    b.x = this.move.pos.x; b.y = this.move.pos.y; b.z = this.move.pos.z;
    const eyeBefore = eyeHeight(this.move);
    // 2) estado autoritativo + re-simulación de los pendientes
    copyInto(this.move, self.move);
    copyInto(this.weapon, self.weapon);
    this.record(ack);
    for (let i = 0; i < this.pCount; i++) {
      const c = copyCmd(this.cmdTmp, this.pending[(this.pHead + i) % PENDING_CAP] as InputCmd);
      if (this.inputs.alive) stepPlayerCore(this.move, this.weapon, c, this.inputs, this.world, this.replayScratch);
      this.record(c.seq);
    }
    // 3) error visual
    const ex = b.x - this.move.pos.x;
    const ey = b.y - this.move.pos.y;
    const ez = b.z - this.move.pos.z;
    const e = Math.sqrt(ex * ex + ey * ey + ez * ez);
    this.lastCorrection = e;
    this.avgCorrection += (e - this.avgCorrection) * 0.05;
    if (e > 1e-4) this.corrections++;
    if (e > SNAP_ERROR_M) {
      this.snaps++;
      this.err.x = this.err.y = this.err.z = 0;
      this.syncPrev();
    } else {
      this.err.x += ex; this.err.y += ey; this.err.z += ez;
      // el punto anterior de la interpolación de render se desplaza igual que el actual
      this.prevPos.x -= ex; this.prevPos.y -= ey; this.prevPos.z -= ez;
      this.prevEyeH += eyeHeight(this.move) - eyeBefore;
    }
    return e;
  }

  /** Amortigua la corrección visual (llamar una vez por frame). */
  decay(dtMs: number): void {
    const k = Math.exp(-dtMs / 1000 / SMOOTH_TAU_S);
    this.err.x *= k; this.err.y *= k; this.err.z *= k;
    if (Math.abs(this.err.x) + Math.abs(this.err.y) + Math.abs(this.err.z) < 1e-5) this.err.x = this.err.y = this.err.z = 0;
  }

  /** Posición de los ojos para el render: interpolación entre pasos + corrección. */
  renderEye(alpha: number, out: Vec3): Vec3 {
    const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    const p = this.move.pos;
    const eh = this.prevEyeH + (eyeHeight(this.move) - this.prevEyeH) * a;
    out.x = this.prevPos.x + (p.x - this.prevPos.x) * a + this.err.x;
    out.y = this.prevPos.y + (p.y - this.prevPos.y) * a + this.err.y + eh;
    out.z = this.prevPos.z + (p.z - this.prevPos.z) * a + this.err.z;
    return out;
  }

  /** Teletransporte (reaparición): sin interpolación ni corrección. */
  snapVisual(): void {
    this.err.x = this.err.y = this.err.z = 0;
    this.syncPrev();
  }
}
