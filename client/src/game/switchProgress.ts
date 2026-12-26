import { WEAPON_TUNING, type WeaponRuntime } from '@zf/shared/sim/weapon';

/**
 * Avance del cambio de arma para el viewmodel: 0..0,5 guarda la que se lleva y 0,5..1 saca la otra, dure lo que dure
 * cada parte. Al recibir un arma nueva, la vieja aguanta un instante en las manos antes de irse.
 */
export function switchProgress(w: Pick<WeaponRuntime, 'switchLeftMs' | 'switchTotalMs' | 'switchSwapMs' | 'switchFresh'>): number | null {
  if (w.switchLeftMs <= 0) return null;
  if (w.switchLeftMs <= w.switchSwapMs) return 0.5 + 0.5 * (1 - w.switchLeftMs / Math.max(1, w.switchSwapMs));
  const stow = w.switchTotalMs - w.switchSwapMs;
  const beat = w.switchFresh ? Math.min(stow * 0.6, WEAPON_TUNING.swapBeatMs) : 0;
  return 0.499 * Math.max(0, (w.switchTotalMs - w.switchLeftMs - beat) / Math.max(1, stow - beat));
}
