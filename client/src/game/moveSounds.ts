/**
 * Sonidos de movimiento de los demás (salto, caída, deslizamiento) deducidos de su pose interpolada: el
 * servidor no manda eventos para esto. Puro y sin asignaciones por frame.
 */
import { PERK_BY_ID } from '@zf/shared/content/perks';
import { PF } from '@zf/shared/types/game';

/** Volumen de los pasos con la ventaja de sigilo (dato público del contenido). */
export const QUIET_VOLUME = PERK_BY_ID.quiet?.effects.footstepVolumeMult ?? 0.3;
/** Umbral propio de caída fuerte (igual que en `Feedback.onLocalStep`). */
const HARD_FALL = 8;
/** Un salto se reconoce por la subida al dejar el suelo; bajar un escalón no suena. */
const JUMP_VY = 1.5;
const JUMP_WINDOW_MS = 150;
/** Menos tiempo en el aire que esto es un bordillo o una escalera. */
const MIN_AIR_MS = 160;
const MIN_FALL = 2;

export const enum MoveSound { None, Jump, LandSoft, LandHard, Slide }

export interface MoveSoundState {
  known: boolean;
  air: boolean;
  slide: boolean;
  airSince: number;
  jumped: boolean;
  /** Mayor velocidad de caída vista en este vuelo. */
  fall: number;
  /** Factor de volumen del último instante con ruido (al aterrizar quieto ya no llega la marca). */
  volume: number;
}

export function newMoveSoundState(): MoveSoundState {
  return { known: false, air: false, slide: false, airSince: 0, jumped: false, fall: 0, volume: 1 };
}

/** Volumen relativo de una caída, igual que la propia. */
export const landVolume = (fall: number): number => Math.min(1, 0.35 + fall / 12);

/** Avanza un frame. `s.volume` queda con el factor (1 o sigilo) que aplicar al sonido devuelto. */
export function stepMoveSounds(s: MoveSoundState, flags: number, velY: number, now: number): MoveSound {
  const air = (flags & PF.AIR) !== 0;
  const slide = (flags & PF.SLIDE) !== 0;
  const wasAir = s.air;
  const wasSlide = s.slide;
  s.air = air;
  s.slide = slide;
  if ((flags & PF.QUIET) !== 0) s.volume = QUIET_VOLUME;
  else if (!(wasAir && !air)) s.volume = 1;
  if (!s.known) {
    // Recién visto: si ya iba por el aire, de su salto no se sabe nada.
    s.known = true;
    s.airSince = now; s.jumped = true; s.fall = 0;
    return MoveSound.None;
  }
  if (air) {
    if (!wasAir) { s.airSince = now; s.jumped = (flags & PF.MANTLE) !== 0; s.fall = 0; }
    if (-velY > s.fall) s.fall = -velY;
    if (!s.jumped && velY > JUMP_VY && now - s.airSince <= JUMP_WINDOW_MS) { s.jumped = true; return MoveSound.Jump; }
    return MoveSound.None;
  }
  if (wasAir && now - s.airSince >= MIN_AIR_MS && s.fall > MIN_FALL) return s.fall > HARD_FALL ? MoveSound.LandHard : MoveSound.LandSoft;
  if (slide && !wasSlide) return MoveSound.Slide;
  return MoveSound.None;
}
