/**
 * Datos de armas para el cliente: nombres, definiciones para viewmodel/avatar, loadout de predicción.
 */
import { ATTACHMENT_BY_ID } from '@zf/shared/content/attachments';
import { CAMO_BY_ID } from '@zf/shared/content/cosmetics';
import { WEAPON_BY_ID, WEAPONS } from '@zf/shared/content/weapons';
import { resolveLoadout, type ResolvedLoadout } from '@zf/shared/game/loadout';
import type { AttachmentDef, CamoDef, ClassLoadout, ModeId, RulesConfig, WeaponDef, WeaponLoadout } from '@zf/shared/types/content';

export function weaponDef(id: string): WeaponDef {
  return WEAPON_BY_ID[id] ?? (WEAPONS[0] as WeaponDef);
}

export function weaponName(id: string): string {
  return WEAPON_BY_ID[id]?.name ?? id;
}

export function attachmentDefs(ids: readonly string[]): AttachmentDef[] {
  const out: AttachmentDef[] = [];
  for (const id of ids) {
    const a = ATTACHMENT_BY_ID[id];
    if (a) out.push(a);
  }
  return out;
}

export function camoDef(id: string | null | undefined): CamoDef | null {
  return id ? (CAMO_BY_ID[id] ?? null) : null;
}

export interface VisualWeapon {
  def: WeaponDef;
  attachments: AttachmentDef[];
  camo: CamoDef | null;
}

export function visualWeapon(w: WeaponLoadout): VisualWeapon {
  return { def: weaponDef(w.weaponId), attachments: attachmentDefs(w.attachments), camo: camoDef(w.camo) };
}

/** Clave de igualdad de un WeaponLoadout (reconstruir modelos solo si cambia). */
export function weaponKey(w: WeaponLoadout | null | undefined): string {
  return w ? `${w.weaponId}|${w.attachments.join(',')}|${w.camo}` : '';
}

/**
 * Loadout de predicción: la clase enviada al servidor con las armas efectivas del último `spawn`.
 * Si el servidor usa armas distintas (juego de armas, reglas), se sustituyen por las de `SelfState.weapons`.
 */
export function resolvePredictionLoadout(
  cls: ClassLoadout,
  spawn: { primary: WeaponLoadout; secondary: WeaponLoadout } | null,
  rules: RulesConfig,
  modeId: ModeId,
  level: number,
  gunLevel: number,
  actualWeapons: readonly [string, string] | null,
): ResolvedLoadout {
  const raw: ClassLoadout = spawn ? { ...cls, primary: spawn.primary, secondary: spawn.secondary } : cls;
  let lo = resolveLoadout(raw, rules, modeId, level, gunLevel);
  if (actualWeapons && (lo.weaponIds[0] !== actualWeapons[0] || lo.weaponIds[1] !== actualWeapons[1])) {
    const fix = (w: WeaponLoadout, id: string): WeaponLoadout => (w.weaponId === id ? w : { weaponId: id, attachments: [], camo: w.camo });
    const raw2: ClassLoadout = { ...raw, primary: fix(lo.weaponLoadouts[0], actualWeapons[0]), secondary: fix(lo.weaponLoadouts[1], actualWeapons[1]) };
    lo = resolveLoadout(raw2, { ...rules, equalLoadouts: false }, modeId === 'gun' ? 'tdm' : modeId, Math.max(level, 999), gunLevel);
  }
  return lo;
}

/** ¿El arma es de las que llevan disparo "grande" (fogonazo de escopeta, LMG, francotirador)? */
export function isBigGun(def: WeaponDef): boolean {
  return def.class === 'shotgun' || def.class === 'lmg' || def.class === 'sniper';
}
