/** Armas permitidas: nunca se llega a una partida sin armas ni a listas contradictorias. */
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '@zf/shared/content/weapons';
import { weaponAllowedByRules } from '@zf/shared/content/classes';
import { resolveRules } from '@zf/shared/content/modes';
import { resolveLoadout } from '@zf/shared/game/loadout';
import { DEFAULT_CLASSES } from '@zf/shared/content/classes';
import { parsePartialRules } from '@zf/shared/protocol/validate';
import { setClasses, toggleWeapon, weaponsOfClasses } from './weaponRules';

describe('allowed weapons', () => {
  const base = resolveRules('tdm', {}, []);
  it('removing one weapon bans only that one, and the sim honours it', () => {
    const id = DEFAULT_CLASSES[0]!.primary.weaponId;
    const r = resolveRules('tdm', toggleWeapon(base, id), []);
    expect(WEAPONS.filter((w) => !weaponAllowedByRules(w.id, r)).map((w) => w.id)).toEqual([id]);
    expect(resolveLoadout(DEFAULT_CLASSES[0]!, r, 'tdm', 999).weaponIds).not.toContain(id);
    expect(toggleWeapon(r, id).allowedWeapons).toBeNull();
    expect(parsePartialRules({ allowedWeapons: r.allowedWeapons, equalLoadouts: true })).toEqual({ allowedWeapons: r.allowedWeapons, equalLoadouts: true });
  });
  it('emptying the list removes the restriction', () => {
    expect(toggleWeapon({ ...base, allowedWeapons: ['ax14'] }, 'ax14').allowedWeapons).toBeNull();
  });
  it('changing classes drops weapons that no longer fit', () => {
    const pistol = weaponsOfClasses({ allowedWeaponClasses: ['pistol'] })[0]!.id;
    const r = { ...base, allowedWeapons: ['ax14', pistol] };
    expect(setClasses(r, ['pistol']).allowedWeapons).toEqual([pistol]);
    expect(setClasses(r, ['sniper'])).toEqual({ allowedWeaponClasses: ['sniper'], allowedWeapons: null });
    expect(setClasses(r, []).allowedWeaponClasses).toBeNull();
  });
});
