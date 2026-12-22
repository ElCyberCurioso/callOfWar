/**
 * Pruebas de habilidad del campo de tiro (puras: no conocen Babylon, el DOM ni la red).
 *
 * Ciclo: `countdown` (3 s) → `running` → `done`. El controlador llama a `update` una vez por frame y reenvía
 * los disparos resueltos (`onShot`) y los eventos del arma predicha (`onWeapon`). Al terminar, `result` se
 * guarda como récord. Cancelar una prueba no genera resultado.
 */
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import { fireIntervalMs } from '@zf/shared/sim/weapon';
import type { HitZone } from '@zf/shared/types/content';
import type { SkillTestId, SkillTestResult } from './records';
import type { TargetField, TargetHit, TargetState } from './targets';

export const COUNTDOWN_MS = 3000;

export type TestPhase = 'countdown' | 'running' | 'done';
/** Instrucción en pantalla: clave i18n `range.do.*` + parámetros. */
export interface TestPrompt { key: string; params?: Record<string, string | number> }

export interface TestInput {
  /** Diana bajo la puntería (solo la usa la prueba de seguimiento). */
  aimed: TargetState | null;
}

export interface WeaponSignals { reloadDone: boolean; switchDone: boolean }

export abstract class SkillTest {
  phase: TestPhase = 'countdown';
  /** ms restantes de cuenta atrás. */
  countdownMs = COUNTDOWN_MS;
  /** ms desde el inicio real. */
  elapsedMs = 0;
  score = 0;
  shots = 0;
  hits = 0;
  headshots = 0;
  abstract readonly id: SkillTestId;
  /** Límite de tiempo (ms). */
  abstract readonly limitMs: number;

  constructor(protected readonly field: TargetField, protected readonly weaponId: string, protected readonly rng: () => number) {
    field.setTest();
  }

  get timeLeftMs(): number { return Math.max(0, this.limitMs - this.elapsedMs); }
  /** Progreso legible ("3/10"). */
  abstract get progress(): string;
  abstract get prompt(): TestPrompt;

  update(dtMs: number, input: TestInput): void {
    if (this.phase === 'done') return;
    if (this.phase === 'countdown') {
      this.countdownMs -= dtMs;
      if (this.countdownMs > 0) return;
      this.countdownMs = 0;
      this.phase = 'running';
      this.onStart();
      return;
    }
    const step = Math.min(dtMs, this.limitMs - this.elapsedMs);
    this.elapsedMs += step;
    this.onUpdate(step, input);
    if (this.phase === 'running' && this.elapsedMs >= this.limitMs) this.finish(false);
  }

  /**
   * Disparo ya resuelto contra las dianas. Los disparos durante la cuenta atrás no cuentan.
   * `yaw`/`pitch` = puntería real del disparo, con la subida del retroceso y sin la dispersión.
   */
  shot(hits: readonly TargetHit[], yaw = 0, pitch = 0): void {
    if (this.phase !== 'running') return;
    if (!this.accepts()) { this.onIgnored(); return; }
    this.shots++;
    if (hits.length > 0) this.hits++;
    if (hits.some((h) => h.headshot)) this.headshots++;
    this.onShot(hits, yaw, pitch);
  }

  weapon(s: WeaponSignals): void { if (this.phase === 'running') this.onWeapon(s); }

  protected finish(completed: boolean): void {
    this.phase = 'done';
    this.completed = completed;
    this.field.setFree();
  }
  protected completed = false;

  result(): SkillTestResult | null {
    if (this.phase !== 'done') return null;
    return {
      testId: this.id, weaponId: this.weaponId, score: Math.max(0, Math.round(this.score)), timeMs: Math.round(this.elapsedMs),
      shots: this.shots, hits: this.hits, headshots: this.headshots, accuracy: this.shots > 0 ? this.hits / this.shots : 0,
      metric: this.metric(), completed: this.completed,
    };
  }

  /** ¿Cuenta un disparo ahora mismo? */
  protected accepts(): boolean { return true; }
  protected metric(): number { return 0; }
  protected abstract onStart(): void;
  protected onUpdate(_dtMs: number, _input: TestInput): void { /* opcional */ }
  protected onShot(_hits: readonly TargetHit[], _yaw: number, _pitch: number): void { /* opcional */ }
  /** Disparo que no cuenta (`accepts` lo ha rechazado). */
  protected onIgnored(): void { /* opcional */ }
  protected onWeapon(_s: WeaponSignals): void { /* opcional */ }
}

// ---------------------------------------------------------------- precisión
export const PRECISION_SEQUENCE = ['T02', 'T05', 'T08', 'T04', 'T10', 'T01', 'T07', 'T06', 'T11', 'T09'] as const;
const PRECISION_ZONE: Record<HitZone, number> = { head: 100, chest: 70, stomach: 50, limb: 30 };

/** Puntos de un impacto de precisión: zona × distancia (10 m ×1,1 … 75 m ×1,75). */
export function precisionPoints(zone: HitZone, distance: number): number {
  return Math.round(PRECISION_ZONE[zone] * (1 + distance / 100));
}

/** Tras cambiar de diana, los disparos no cuentan durante este tiempo (resto de una ráfaga o del gatillo). */
export const PRECISION_GRACE_MS = 350;

/** Diez dianas a distinta distancia y UN disparo para cada una: acierte o falle, pasa a la siguiente. */
export class PrecisionTest extends SkillTest {
  readonly id = 'precision' as const;
  readonly limitMs = 60_000;
  private index = 0;
  private graceMs = 0;

  get progress(): string { return `${Math.min(this.index + 1, PRECISION_SEQUENCE.length)}/${PRECISION_SEQUENCE.length}`; }
  get prompt(): TestPrompt { return { key: 'range.do.precision', params: { m: this.current?.def.distance ?? 0 } }; }
  private get current(): TargetState | undefined { const n = PRECISION_SEQUENCE[this.index]; return n ? this.field.byName(n) : undefined; }

  protected onStart(): void { this.next(0); }
  private next(i: number): void {
    const prev = this.current;
    if (prev) this.field.lower(prev);
    this.index = i;
    const cur = this.current;
    this.graceMs = PRECISION_GRACE_MS;
    if (cur) this.field.raise(cur); else this.finish(true);
  }
  protected override accepts(): boolean { return this.graceMs <= 0; }
  protected override onUpdate(dtMs: number): void { this.graceMs -= dtMs; }
  protected override onShot(hits: readonly TargetHit[]): void {
    const cur = this.current;
    const hit = hits.find((h) => h.target === cur);
    if (hit && cur) this.score += precisionPoints(hit.zone, cur.def.distance);
    this.next(this.index + 1);
  }
}

// ---------------------------------------------------------------- reacción
export const REACTION_ROUNDS = 12;
export const REACTION_WINDOW_MS = 1800;
const REACTION_MISS_PENALTY = 5;

/** 150 puntos al instante, decreciendo hasta 10 al final de la ventana; +25 a la cabeza. */
export function reactionPoints(ms: number, headshot: boolean): number {
  const k = 1 - Math.min(1, Math.max(0, ms / REACTION_WINDOW_MS));
  return Math.max(10, Math.round(150 * k)) + (headshot ? 25 : 0);
}

/** Dianas abatibles que aparecen en un sitio y un momento imprevisibles. */
export class ReactionTest extends SkillTest {
  readonly id = 'reaction' as const;
  readonly limitMs = 90_000;
  private round = 0;
  private waitMs = 0;
  private upMs = 0;
  private current: TargetState | null = null;
  private last: TargetState | null = null;
  private reactionSum = 0;
  private downed = 0;

  get progress(): string { return `${Math.min(this.round, REACTION_ROUNDS)}/${REACTION_ROUNDS}`; }
  get prompt(): TestPrompt { return { key: this.current ? 'range.do.reactionNow' : 'range.do.reactionWait' }; }

  protected onStart(): void { this.waitMs = this.delay(); }
  private delay(): number { return 500 + this.rng() * 1000; }

  protected override onUpdate(dtMs: number): void {
    if (this.current) {
      this.upMs += dtMs;
      if (this.upMs >= REACTION_WINDOW_MS) this.endRound();
      return;
    }
    this.waitMs -= dtMs;
    if (this.waitMs > 0) return;
    const pool = this.field.targets.filter((x) => x.def.kind === 'static' && x.def.distance <= 50 && x !== this.last);
    this.current = pool[Math.min(pool.length - 1, Math.floor(this.rng() * pool.length))] ?? null;
    if (!this.current) { this.finish(false); return; }
    this.field.raise(this.current);
    this.upMs = 0;
    this.round++;
  }

  private endRound(): void {
    if (this.current) this.field.lower(this.current);
    this.last = this.current;
    this.current = null;
    this.waitMs = this.delay();
    if (this.round >= REACTION_ROUNDS) this.finish(true);
  }

  protected override onShot(hits: readonly TargetHit[]): void {
    const hit = this.current ? hits.find((h) => h.target === this.current) : undefined;
    if (!hit) { this.score = Math.max(0, this.score - REACTION_MISS_PENALTY); return; }
    this.score += reactionPoints(this.upMs, hit.headshot);
    this.reactionSum += this.upMs;
    this.downed++;
    this.endRound();
  }

  protected override metric(): number { return this.downed > 0 ? this.reactionSum / this.downed : 0; }
}

// ---------------------------------------------------------------- seguimiento
export const TRACKING_MS = 20_000;
export const TRACKING_TARGET = 'T12';

/** Mantener la mira sobre una diana móvil que acelera de ×1 a ×2. 1000 puntos = todo el tiempo encima. */
export class TrackingTest extends SkillTest {
  readonly id = 'tracking' as const;
  readonly limitMs = TRACKING_MS;
  onTargetMs = 0;
  private target: TargetState | undefined;

  get progress(): string { return `${Math.round(this.metric() * 100)} %`; }
  get prompt(): TestPrompt { return { key: 'range.do.tracking' }; }

  protected onStart(): void {
    this.target = this.field.byName(TRACKING_TARGET);
    this.field.invulnerable = true;
    if (this.target) this.field.raise(this.target); else this.finish(false);
  }
  protected override onUpdate(dtMs: number, input: TestInput): void {
    this.field.speedMult = 1 + this.elapsedMs / TRACKING_MS;
    if (this.target && input.aimed === this.target) this.onTargetMs += dtMs;
    this.score = (1000 * this.onTargetMs) / TRACKING_MS;
    if (this.elapsedMs >= TRACKING_MS) this.finish(true);
  }
  protected override metric(): number { return this.elapsedMs > 0 ? this.onTargetMs / this.elapsedMs : 0; }
}

// ---------------------------------------------------------------- manejo (recarga y cambio de arma)
export type HandlingStep = 'hit' | 'reload' | 'swap';
export const HANDLING_STEPS: readonly HandlingStep[] = ['hit', 'reload', 'hit', 'swap', 'hit', 'reload', 'hit', 'swap', 'hit'];
export const HANDLING_LIMIT_MS = 60_000;
const HANDLING_TARGET = 'T02';

/** Menos tiempo = más puntos: 6000 al instante, 0 al agotar el minuto. */
export function handlingScore(ms: number): number {
  return Math.max(0, Math.round((HANDLING_LIMIT_MS - ms) / 10));
}

/** Circuito cronometrado: impactar, recargar, impactar, cambiar de arma… Solo avanza el paso que toca. */
export class HandlingTest extends SkillTest {
  readonly id = 'handling' as const;
  readonly limitMs = HANDLING_LIMIT_MS;
  private step = 0;

  get progress(): string { return `${Math.min(this.step + 1, HANDLING_STEPS.length)}/${HANDLING_STEPS.length}`; }
  get currentStep(): HandlingStep | undefined { return HANDLING_STEPS[this.step]; }
  get prompt(): TestPrompt { return { key: `range.do.${this.currentStep ?? 'hit'}` }; }

  protected onStart(): void { this.raise(); }
  private raise(): void { const x = this.field.byName(HANDLING_TARGET); if (x) this.field.raise(x); }
  private advance(): void {
    this.step++;
    if (this.step >= HANDLING_STEPS.length) { this.score = handlingScore(this.elapsedMs); this.finish(true); return; }
    const x = this.field.byName(HANDLING_TARGET);
    if (!x) return;
    if (this.currentStep === 'hit') this.field.raise(x); else this.field.lower(x);
  }
  protected override onShot(hits: readonly TargetHit[]): void {
    if (this.currentStep === 'hit' && hits.some((h) => h.target.name === HANDLING_TARGET)) this.advance();
  }
  protected override onWeapon(s: WeaponSignals): void {
    if ((this.currentStep === 'reload' && s.reloadDone) || (this.currentStep === 'swap' && s.switchDone)) this.advance();
  }
}

// ---------------------------------------------------------------- control del retroceso
export const RECOIL_SERIES = 3;
export const RECOIL_SHOTS = 10;
export const RECOIL_TARGET = 'T02';
/** Desviación (grados) respecto al primer disparo de la serie a partir de la cual un disparo ya no puntúa. */
export const RECOIL_MAX_DEG = 1.5;
/** Entre series hay que soltar el gatillo este tiempo: así cada una empieza con el arma asentada. */
export const RECOIL_REST_MS = 700;

/** 0..1: la agrupación perfecta vale 1; a `RECOIL_MAX_DEG` o más, 0. */
export const recoilShotPoints = (deg: number): number => Math.max(0, 1 - deg / RECOIL_MAX_DEG);

/**
 * Tres series de disparos seguidos sobre una diana cercana que no cae. Se puntúa cuánto se aparta la puntería
 * de cada disparo de la del primero de su serie, así que mide la compensación del jugador y no la dispersión
 * aleatoria. Fallar la diana o soltar el gatillo a mitad de serie vale cero en los disparos que falten.
 */
export class RecoilTest extends SkillTest {
  readonly id = 'recoil' as const;
  readonly limitMs = 60_000;
  /** Disparos por serie: los del cargador si es más corto. */
  readonly seriesShots: number;
  private readonly gapMs: number;
  private series = 0;
  private fired = 0;
  private restMs = 0;
  private sinceMs = 0;
  private refYaw = 0;
  private refPitch = 0;
  private points = 0;
  private devSum = 0;
  private devShots = 0;

  constructor(field: TargetField, weaponId: string, rng: () => number) {
    super(field, weaponId, rng);
    const w = WEAPON_BY_ID[weaponId];
    this.seriesShots = Math.max(2, Math.min(RECOIL_SHOTS, w?.stats.magSize ?? RECOIL_SHOTS));
    this.gapMs = w ? Math.max(400, fireIntervalMs(w.stats) * 2.5 + (w.burstDelayMs ?? 0)) : 400;
  }

  get progress(): string { return `${Math.min(this.series + 1, RECOIL_SERIES)}/${RECOIL_SERIES}`; }
  get prompt(): TestPrompt {
    return this.restMs > 0 ? { key: 'range.do.recoilRest' } : { key: 'range.do.recoil', params: { n: this.seriesShots - this.fired } };
  }

  protected onStart(): void {
    const x = this.field.byName(RECOIL_TARGET);
    this.field.invulnerable = true;
    if (x) this.field.raise(x); else this.finish(false);
  }
  protected override accepts(): boolean { return this.restMs <= 0; }
  protected override onIgnored(): void { this.restMs = RECOIL_REST_MS; }
  protected override onUpdate(dtMs: number): void {
    if (this.restMs > 0) { this.restMs -= dtMs; return; }
    if (this.fired === 0) return;
    this.sinceMs += dtMs;
    if (this.sinceMs <= this.gapMs) return;
    // Un solo disparo suelto aún no ha puntuado nada: la serie vuelve a empezar sin coste.
    if (this.fired === 1) this.fired = 0; else this.endSeries();
  }
  protected override onShot(hits: readonly TargetHit[], yaw: number, pitch: number): void {
    this.sinceMs = 0;
    this.fired++;
    if (this.fired === 1) { this.refYaw = yaw; this.refPitch = pitch; return; }
    const dy = Math.atan2(Math.sin(yaw - this.refYaw), Math.cos(yaw - this.refYaw));
    const deg = Math.hypot(dy, pitch - this.refPitch) * (180 / Math.PI);
    this.devSum += deg;
    this.devShots++;
    if (hits.some((h) => h.target.name === RECOIL_TARGET)) this.points += recoilShotPoints(deg);
    this.score = (1000 * this.points) / (RECOIL_SERIES * (this.seriesShots - 1));
    if (this.fired >= this.seriesShots) this.endSeries();
  }
  private endSeries(): void {
    this.series++;
    this.fired = 0;
    this.sinceMs = 0;
    this.restMs = RECOIL_REST_MS;
    if (this.series >= RECOIL_SERIES) this.finish(true);
  }
  protected override metric(): number { return this.devShots > 0 ? this.devSum / this.devShots : 0; }
}

export function createSkillTest(id: SkillTestId, field: TargetField, weaponId: string, rng: () => number = Math.random): SkillTest {
  switch (id) {
    case 'precision': return new PrecisionTest(field, weaponId, rng);
    case 'reaction': return new ReactionTest(field, weaponId, rng);
    case 'tracking': return new TrackingTest(field, weaponId, rng);
    case 'handling': return new HandlingTest(field, weaponId, rng);
    case 'recoil': return new RecoilTest(field, weaponId, rng);
  }
}
