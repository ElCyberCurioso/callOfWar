/**
 * Server-side loadout resolution: sanitize against the match rules, resolve weapon stats with attachments,
 * merge perk effects, equipment counts. Also used by the client to rebuild the prediction context
 * (`resolveLoadout(SelfState-derived loadout, rules)` gives the same stats as the server).
 */
import type {
  AbilityId,
  ClassLoadout,
  EquipmentId,
  PerkEffects,
  RulesConfig,
  StreakId,
  WeaponDef,
  WeaponLoadout,
  WeaponStats,
} from '../types/content';
import type { ModeId } from '../types/content';
import { ATTACHMENT_BY_ID } from '../content/attachments';
import { DEFAULT_CLASSES, sanitizeLoadout, weaponAllowedByRules } from '../content/classes';
import { EQUIPMENT_BY_ID } from '../content/equipment';
import { GUN_GAME_PROGRESSION } from '../content/modes';
import { PERK_BY_ID } from '../content/perks';
import { WEAPON_BY_ID, WEAPONS } from '../content/weapons';
import { resolveWeaponStats } from '../sim/weapon';
import { neutralPerkEffects } from './playerStep';
import type { AttachmentDef } from '../types/content';

export interface ResolvedLoadout {
  loadout: ClassLoadout;
  weaponLoadouts: [WeaponLoadout, WeaponLoadout];
  weaponIds: [string, string];
  defs: [WeaponDef, WeaponDef];
  stats: [WeaponStats, WeaponStats];
  suppressed: [boolean, boolean];
  perks: PerkEffects;
  lethal: EquipmentId | null;
  tactical: EquipmentId | null;
  lethalMax: number;
  tacticalMax: number;
  ability: AbilityId | null;
  streaks: [StreakId | null, StreakId | null, StreakId | null];
}

/** Merge the perks' effects (multiplicative for mults, additive for regen/resist, OR for flags). */
export function mergePerks(perkIds: readonly (string | null)[]): PerkEffects {
  const out = neutralPerkEffects();
  for (const id of perkIds) {
    if (!id) continue;
    const p = PERK_BY_ID[id];
    if (!p) continue;
    const e = p.effects;
    if (e.sprintDurationMult !== undefined) out.sprintDurationMult *= e.sprintDurationMult;
    if (e.moveSpeedMult !== undefined) out.moveSpeedMult *= e.moveSpeedMult;
    if (e.mantleSpeedMult !== undefined) out.mantleSpeedMult *= e.mantleSpeedMult;
    if (e.stanceSpeedMult !== undefined) out.stanceSpeedMult *= e.stanceSpeedMult;
    if (e.switchSpeedMult !== undefined) out.switchSpeedMult *= e.switchSpeedMult;
    if (e.recoilMult !== undefined) out.recoilMult *= e.recoilMult;
    if (e.flinchMult !== undefined) out.flinchMult *= e.flinchMult;
    if (e.footstepVolumeMult !== undefined) out.footstepVolumeMult *= e.footstepVolumeMult;
    if (e.ammoRegenPerSec !== undefined) out.ammoRegenPerSec += e.ammoRegenPerSec;
    if (e.empResist !== undefined) out.empResist = Math.min(1, out.empResist + e.empResist);
    if (e.detectEquipment) out.detectEquipment = true;
    if (e.radarImmune) out.radarImmune = true;
  }
  return out;
}

function firstAllowed(slot: 'primary' | 'secondary', rules: RulesConfig): string | null {
  for (const w of WEAPONS) if (w.slot === slot && weaponAllowedByRules(w.id, rules)) return w.id;
  return null;
}

function attachmentsOf(wl: WeaponLoadout, def: WeaponDef): AttachmentDef[] {
  const out: AttachmentDef[] = [];
  for (const id of wl.attachments) {
    const a = ATTACHMENT_BY_ID[id];
    if (a && def.allowedAttachments.includes(id)) out.push(a);
  }
  return out;
}

/** Enforce the match rules on a (room-validated) loadout. */
export function sanitizeForMatch(raw: unknown, rules: RulesConfig, level: number): ClassLoadout {
  // Unlocks were validated by the room (the sim does not know weapon levels): unlockAll here, rules enforced.
  return sanitizeLoadout(raw, { level, prestige: 0, weaponLevels: {}, unlockAll: true, rules });
}

/** The fixed loadout used when rules.equalLoadouts is set (duel, gun game). */
export function equalLoadout(rules: RulesConfig): ClassLoadout {
  return sanitizeForMatch(DEFAULT_CLASSES[0], rules, 1);
}

/**
 * Resolve a loadout for play. `gunLevel` (gun game) overrides both weapon slots with the ladder weapon.
 */
export function resolveLoadout(
  raw: ClassLoadout,
  rules: RulesConfig,
  modeId: ModeId,
  level: number,
  gunLevel = 0,
): ResolvedLoadout {
  const loadout = rules.equalLoadouts ? equalLoadout(rules) : sanitizeForMatch(raw, rules, level);
  let p: WeaponLoadout = { ...loadout.primary, attachments: [...loadout.primary.attachments] };
  let s: WeaponLoadout = { ...loadout.secondary, attachments: [...loadout.secondary.attachments] };
  if (!weaponAllowedByRules(p.weaponId, rules)) {
    const alt = firstAllowed('primary', rules);
    p = alt ? { weaponId: alt, attachments: [], camo: p.camo } : { ...s, attachments: [...s.attachments] };
  }
  if (!weaponAllowedByRules(s.weaponId, rules)) {
    const alt = firstAllowed('secondary', rules);
    s = alt ? { weaponId: alt, attachments: [], camo: s.camo } : { ...p, attachments: [...p.attachments] };
  }
  if (modeId === 'gun') {
    const idx = Math.max(0, Math.min(GUN_GAME_PROGRESSION.length - 1, gunLevel));
    const wid = GUN_GAME_PROGRESSION[idx] ?? 'ax14';
    p = { weaponId: wid, attachments: [], camo: p.camo };
    s = { weaponId: wid, attachments: [], camo: p.camo };
  }
  const dp = WEAPON_BY_ID[p.weaponId] ?? (WEAPONS[0] as WeaponDef);
  const ds = WEAPON_BY_ID[s.weaponId] ?? (WEAPONS[0] as WeaponDef);
  const ap = attachmentsOf(p, dp);
  const as = attachmentsOf(s, ds);
  const perks = mergePerks(loadout.perks);
  const lethalDef = EQUIPMENT_BY_ID[loadout.lethal];
  const tacticalDef = EQUIPMENT_BY_ID[loadout.tactical];
  const noEquip = modeId === 'gun';
  return {
    loadout,
    weaponLoadouts: [p, s],
    weaponIds: [dp.id, ds.id],
    defs: [dp, ds],
    stats: [resolveWeaponStats(dp, ap), resolveWeaponStats(ds, as)],
    suppressed: [ap.some((a) => a.suppressed === true), as.some((a) => a.suppressed === true)],
    perks,
    lethal: noEquip ? null : (lethalDef?.id ?? null),
    tactical: noEquip ? null : (tacticalDef?.id ?? null),
    lethalMax: noEquip ? 0 : (lethalDef?.maxCarry ?? 0),
    tacticalMax: noEquip ? 0 : (tacticalDef?.maxCarry ?? 0),
    ability: rules.abilities ? loadout.ability : null,
    streaks: rules.streaks ? [loadout.streaks[0], loadout.streaks[1], loadout.streaks[2]] : [null, null, null],
  };
}
