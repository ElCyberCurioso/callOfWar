/** Estadísticas efectivas de arma + normalización para barras de comparación. */
import type { AttachmentSlot, StatModKey, WeaponStats } from '@zf/shared/types/content';
import { ATTACHMENT_BY_ID, HIGHER_IS_BETTER, WEAPONS, WEAPON_BY_ID } from '@zf/shared/content/index';

export function effectiveStats(weaponId: string, attachmentIds: string[]): WeaponStats | null {
  const w = WEAPON_BY_ID[weaponId];
  if (!w) return null;
  const s: WeaponStats = { ...w.stats };
  for (const id of attachmentIds) {
    const a = ATTACHMENT_BY_ID[id];
    if (!a) continue;
    for (const [k, m] of Object.entries(a.mods)) (s as unknown as Record<string, number>)[k] = (s[k as StatModKey] as number) * (m as number);
  }
  return s;
}

export interface BarDef { key: StatModKey; label: string; fmt: (v: number) => string }
export const BAR_STATS: BarDef[] = [
  { key: 'damage', label: 'stat.damage', fmt: (v) => v.toFixed(0) },
  { key: 'rpm', label: 'stat.rpm', fmt: (v) => v.toFixed(0) },
  { key: 'rangeEnd', label: 'stat.range', fmt: (v) => `${v.toFixed(0)}m` },
  { key: 'recoilVert', label: 'stat.recoil', fmt: (v) => v.toFixed(2) },
  { key: 'adsSpread', label: 'stat.accuracy', fmt: (v) => v.toFixed(2) },
  { key: 'adsMs', label: 'stat.ads', fmt: (v) => `${v.toFixed(0)}ms` },
  { key: 'moveSpeedMult', label: 'stat.mobility', fmt: (v) => v.toFixed(2) },
  { key: 'reloadMs', label: 'stat.reload', fmt: (v) => `${(v / 1000).toFixed(1)}s` },
  { key: 'magSize', label: 'stat.mag', fmt: (v) => v.toFixed(0) },
];

const ext = new Map<StatModKey, { min: number; max: number }>();
function extent(k: StatModKey): { min: number; max: number } {
  let e = ext.get(k);
  if (!e) {
    let min = Infinity, max = -Infinity;
    for (const w of WEAPONS) { const v = w.stats[k] as number; if (v > 0) { min = Math.min(min, v); max = Math.max(max, v); } }
    e = { min: min * 0.7, max: max * 1.3 };
    ext.set(k, e);
  }
  return e;
}
/** 0..1 donde 1 = mejor. */
export function quality(k: StatModKey, v: number): number {
  const e = extent(k);
  const hib = HIGHER_IS_BETTER[k];
  const f = (v - e.min) / (e.max - e.min || 1);
  return Math.max(0, Math.min(1, hib === false ? 1 - f : f));
}

export function slotsOf(weaponId: string): AttachmentSlot[] { return WEAPON_BY_ID[weaponId]?.attachmentSlots ?? []; }
