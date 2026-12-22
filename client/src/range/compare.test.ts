/** Comparación de configuraciones completas: ganador por fila y efecto de los accesorios. */
import { describe, expect, it } from 'vitest';
import type { WeaponLoadout } from '@zf/shared/types/content';
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import { COMPARE_DISTANCES, compareConfigs, sameConfig, statsOf } from './compare';

const w = (weaponId: string, ...attachments: string[]): WeaponLoadout => ({ weaponId, attachments, camo: 'none' });
const extMag = WEAPON_BY_ID.ax14!.allowedAttachments.find((id) => statsOf(w('ax14', id))!.magSize > WEAPON_BY_ID.ax14!.stats.magSize)!;

describe('weapon comparison', () => {
  it('counts the attachments of BOTH sides', () => {
    const row = (a: WeaponLoadout, b: WeaponLoadout) => compareConfigs(a, b).find((r) => r.label === 'stat.mag')!;
    expect(row(w('ax14'), w('ax14', extMag)).better).toBe('b');
    expect(row(w('ax14', extMag), w('ax14')).better).toBe('a');
    expect(row(w('ax14', extMag), w('ax14', extMag)).better).toBeNull();
  });
  it('lower is better where it should be, and swapping sides swaps every winner', () => {
    const ab = compareConfigs(w('ax14'), w('vx9')), ba = compareConfigs(w('vx9'), w('ax14'));
    const ads = ab.find((r) => r.label === 'stat.ads')!;
    expect(ads.better).toBe(statsOf(w('ax14'))!.adsMs < statsOf(w('vx9'))!.adsMs ? 'a' : 'b');
    ab.forEach((r, i) => expect(ba[i]!.better, r.label).toBe(r.better === null ? null : r.better === 'a' ? 'b' : 'a'));
    expect(ab.filter((r) => r.label === 'compare.ttk').map((r) => r.params!.m)).toEqual([...COMPARE_DISTANCES]);
  });
  it('same setup regardless of attachment order; unknown weapons give no rows', () => {
    expect(sameConfig(w('ax14', 'a', 'b'), w('ax14', 'b', 'a'))).toBe(true);
    expect(sameConfig(w('ax14', 'a'), w('ax14'))).toBe(false);
    expect(compareConfigs(w('ax14'), w('nope'))).toEqual([]);
  });
});
