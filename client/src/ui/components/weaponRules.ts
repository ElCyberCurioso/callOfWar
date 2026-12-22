/** Armas permitidas por las reglas (puro): mantiene coherentes la lista de clases y la de armas sueltas. */
import { WEAPONS } from '@zf/shared/content/weapons';
import type { RulesConfig, WeaponClass, WeaponDef } from '@zf/shared/types/content';

export const WEAPON_CLASSES: readonly WeaponClass[] = ['ar', 'smg', 'sniper', 'shotgun', 'lmg', 'tactical', 'pistol'];

type WeaponRules = Pick<RulesConfig, 'allowedWeapons' | 'allowedWeaponClasses'>;

/** Armas que se pueden elegir con las clases permitidas (el orden es el del catálogo). */
export function weaponsOfClasses(r: Pick<WeaponRules, 'allowedWeaponClasses'>): WeaponDef[] {
  return WEAPONS.filter((w) => !r.allowedWeaponClasses || r.allowedWeaponClasses.includes(w.class));
}

/** Ninguna o todas = sin restricción (`null`): una lista vacía dejaría a la partida sin armas. */
export function toggleWeapon(r: WeaponRules, id: string): Partial<RulesConfig> {
  const all = weaponsOfClasses(r).map((w) => w.id);
  const on = new Set(r.allowedWeapons ?? all);
  if (!on.delete(id)) on.add(id);
  const next = all.filter((x) => on.has(x));
  return { allowedWeapons: next.length === 0 || next.length === all.length ? null : next };
}

/** Cambia las clases y descarta las armas sueltas que ya no encajan (juntas podrían no permitir ninguna). */
export function setClasses(r: WeaponRules, classes: readonly WeaponClass[]): Partial<RulesConfig> {
  const allowedWeaponClasses = classes.length === 0 || classes.length === WEAPON_CLASSES.length ? null : [...classes];
  if (!r.allowedWeapons) return { allowedWeaponClasses, allowedWeapons: null };
  const all = weaponsOfClasses({ allowedWeaponClasses }).map((w) => w.id);
  const next = r.allowedWeapons.filter((id) => all.includes(id));
  return { allowedWeaponClasses, allowedWeapons: next.length === 0 || next.length === all.length ? null : next };
}
