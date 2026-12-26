import { describe, expect, it } from 'vitest';
import { WEAPON_TUNING, createWeaponRuntime, drawFresh } from '@zf/shared/sim/weapon';
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import { switchProgress } from './switchProgress';

const st = WEAPON_BY_ID.ax14!.stats;

describe('avance del cambio de arma', () => {
  it('una nueva espera un instante, guarda la vieja hasta la mitad y saca la otra', () => {
    const w = createWeaponRuntime(st, st);
    expect(switchProgress(w)).toBeNull();
    drawFresh(w, [st, st], 0, st);
    const total = w.switchTotalMs;
    const at = (ms: number): number => switchProgress({ ...w, switchLeftMs: total - ms }) as number;
    expect(at(0)).toBe(0);
    expect(at(WEAPON_TUNING.swapBeatMs * 0.5)).toBe(0);
    let last = 0;
    for (let ms = 0; ms < total; ms += 10) {
      const v = at(ms);
      expect(v).toBeGreaterThanOrEqual(last);
      expect(v < 0.5).toBe(total - ms > w.switchSwapMs);
      last = v;
    }
    expect(last).toBeGreaterThan(0.97);
  });

  it('al reaparecer solo se saca', () => {
    const w = createWeaponRuntime(st, st);
    drawFresh(w, [st, st], 0, null);
    expect(switchProgress(w)).toBe(0.5);
  });
});
