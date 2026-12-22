/** Clase del campo de tiro: las 18 armas con accesorios a tope y la otra arma cediendo presupuesto. */
import { describe, expect, it } from 'vitest';
import { CLASS_BUDGET, DEFAULT_CLASSES, MAX_ATTACHMENTS_PER_WEAPON, loadoutCost } from '@zf/shared/content/classes';
import { ATTACHMENT_BY_ID } from '@zf/shared/content/attachments';
import { WEAPONS } from '@zf/shared/content/weapons';
import { initialSetup, testedWeapon, withEquipment, withWeapon } from './loadout';
import { rangeRules } from './rangeTransport';

const rules = rangeRules();
const base = DEFAULT_CLASSES[0]!;

/** Un accesorio por ranura, hasta el máximo. */
function fullKit(weaponId: string): string[] {
  const w = WEAPONS.find((x) => x.id === weaponId)!;
  const out: string[] = [];
  for (const slot of w.attachmentSlots) {
    const a = w.allowedAttachments.find((id) => ATTACHMENT_BY_ID[id]?.slot === slot);
    if (a && out.length < MAX_ATTACHMENTS_PER_WEAPON) out.push(a);
  }
  return out;
}

describe('range loadout', () => {
  it('has 18 weapons and every one is equipped as-is with a full kit', () => {
    expect(WEAPONS).toHaveLength(18);
    let s = initialSetup(base, {}, rules);
    for (const w of WEAPONS) {
      const kit = fullKit(w.id);
      s = withWeapon(s, { weaponId: w.id, attachments: kit, camo: '' }, rules);
      const tw = testedWeapon(s);
      expect(tw.weaponId).toBe(w.id);
      expect([...tw.attachments].sort()).toEqual([...kit].sort());
      expect(s.slot).toBe(w.slot === 'secondary' ? 1 : 0);
      expect(loadoutCost(s.loadout)).toBeLessThanOrEqual(CLASS_BUDGET);
    }
  });

  it('the other weapon gives up its attachments when over budget', () => {
    const pistol = WEAPONS.find((w) => w.slot === 'secondary')!;
    const rifle = WEAPONS.find((w) => w.slot === 'primary')!;
    let s = initialSetup(base, { weaponId: pistol.id, attachments: fullKit(pistol.id) }, rules);
    s = withWeapon(s, { weaponId: rifle.id, attachments: fullKit(rifle.id), camo: '' }, rules);
    expect(testedWeapon(s).attachments.length).toBe(fullKit(rifle.id).length);
    expect(s.loadout.secondary.weaponId).toBe(pistol.id);
    if (loadoutCost({ ...s.loadout, secondary: { ...s.loadout.secondary, attachments: fullKit(pistol.id) } }) > CLASS_BUDGET) {
      expect(s.loadout.secondary.attachments).toEqual([]);
    }
  });

  it('no perks, ability or streaks; equipment can be changed', () => {
    const s = initialSetup(base, { weaponId: 'nope' }, rules);
    expect(s.loadout.primary.weaponId).toBe(base.primary.weaponId);
    expect(s.loadout.perks).toEqual([null, null, null]);
    expect(s.loadout.ability).toBeNull();
    const e = withEquipment(s, 'lethal', 'sticky', rules);
    expect(e.loadout.lethal).toBe('sticky');
  });
});
