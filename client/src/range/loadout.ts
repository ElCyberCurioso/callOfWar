/** Clase del campo de tiro: el arma elegida en su ranura, sin ventajas ni habilidad (dejan presupuesto a los accesorios). */
import { CLASS_BUDGET, loadoutCost } from '@zf/shared/content/classes';
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import { sanitizeForMatch } from '@zf/shared/game/loadout';
import type { ClassLoadout, EquipmentId, RulesConfig, WeaponLoadout } from '@zf/shared/types/content';

export interface RangeSetup {
  loadout: ClassLoadout;
  /** Ranura del arma en prueba (0 primaria, 1 secundaria). */
  slot: 0 | 1;
}

export const slotOf = (weaponId: string): 0 | 1 => (WEAPON_BY_ID[weaponId]?.slot === 'secondary' ? 1 : 0);

export function initialSetup(base: ClassLoadout, o: { weaponId?: string; attachments?: string[]; camo?: string }, rules: RulesConfig): RangeSetup {
  const l: ClassLoadout = { ...base, id: 'range', name: 'Range', perks: [null, null, null], ability: null, streaks: [null, null, null] };
  const id = o.weaponId && WEAPON_BY_ID[o.weaponId] ? o.weaponId : base.primary.weaponId;
  const own = [base.primary, base.secondary].find((x) => x.weaponId === id);
  return withWeapon({ loadout: l, slot: 0 }, { weaponId: id, attachments: o.attachments ?? own?.attachments ?? [], camo: o.camo ?? own?.camo ?? base.primary.camo }, rules);
}

/**
 * Cambia el arma en prueba. Si los accesorios no caben en el presupuesto, cede la OTRA arma (se queda sin
 * accesorios) antes que la que se está probando. Lo devuelto es exactamente lo que equipará la simulación.
 */
export function withWeapon(s: RangeSetup, w: WeaponLoadout, rules: RulesConfig): RangeSetup {
  const slot = slotOf(w.weaponId);
  const key = slot === 0 ? 'primary' : 'secondary';
  const other = slot === 0 ? 'secondary' : 'primary';
  let l: ClassLoadout = { ...s.loadout, [key]: { ...w, attachments: [...w.attachments] } };
  if (loadoutCost(l) > CLASS_BUDGET) l = { ...l, [other]: { ...l[other], attachments: [] } };
  return { loadout: sanitizeForMatch(l, rules, 1), slot };
}

export function withEquipment(s: RangeSetup, kind: 'lethal' | 'tactical', id: EquipmentId, rules: RulesConfig): RangeSetup {
  return { ...s, loadout: sanitizeForMatch({ ...s.loadout, [kind]: id }, rules, 1) };
}

export const testedWeapon = (s: RangeSetup): WeaponLoadout => (s.slot === 0 ? s.loadout.primary : s.loadout.secondary);
