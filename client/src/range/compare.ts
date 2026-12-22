/** Comparación de dos configuraciones completas (arma + accesorios). Pura: la usan el campo de tiro y el Arsenal. */
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import { ATTACHMENT_BY_ID } from '@zf/shared/content/attachments';
import { resolveWeaponStats } from '@zf/shared/sim/weapon';
import type { AttachmentDef, StatModKey, WeaponLoadout, WeaponStats } from '@zf/shared/types/content';
import { BAR_STATS, quality } from '../ui/weaponStats';
import { theoreticalTtk } from './stats';

export const COMPARE_DISTANCES = [10, 25, 50] as const;

export interface CompareRow {
  /** Clave i18n de la fila y sus parámetros. */
  label: string;
  params?: Record<string, number>;
  a: string;
  b: string;
  /** Calidad 0..1 para la barra (solo estadísticas). */
  qa?: number;
  qb?: number;
  better: 'a' | 'b' | null;
}

export function statsOf(w: WeaponLoadout): WeaponStats | null {
  const def = WEAPON_BY_ID[w.weaponId];
  return def ? resolveWeaponStats(def, w.attachments.map((id) => ATTACHMENT_BY_ID[id]).filter((a): a is AttachmentDef => !!a)) : null;
}

export function sameConfig(a: WeaponLoadout, b: WeaponLoadout): boolean {
  return a.weaponId === b.weaponId && [...a.attachments].sort().join() === [...b.attachments].sort().join();
}

/** Estadísticas y tiempo teórico para abatir (pecho) a varias distancias, con el ganador de cada fila. */
export function compareConfigs(a: WeaponLoadout, b: WeaponLoadout): CompareRow[] {
  const sa = statsOf(a), sb = statsOf(b), da = WEAPON_BY_ID[a.weaponId], db = WEAPON_BY_ID[b.weaponId];
  if (!sa || !sb || !da || !db) return [];
  const rows: CompareRow[] = BAR_STATS.map(({ key, label, fmt }) => {
    const va = sa[key as StatModKey] as number, vb = sb[key as StatModKey] as number;
    const qa = quality(key, va), qb = quality(key, vb);
    return { label, a: fmt(va), b: fmt(vb), qa, qb, better: Math.abs(va - vb) < 1e-6 || qa === qb ? null : qa > qb ? 'a' : 'b' };
  });
  for (const m of COMPARE_DISTANCES) {
    const ta = theoreticalTtk(da, sa, 'chest', m), tb = theoreticalTtk(db, sb, 'chest', m);
    const ms = (x: typeof ta): number => (x ? x.ttkMs : Infinity);
    const txt = (x: typeof ta): string => (x ? `${Math.round(x.ttkMs)} ms (${x.shots})` : '—');
    const d = ms(ta) - ms(tb);
    rows.push({ label: 'compare.ttk', params: { m }, a: txt(ta), b: txt(tb), better: !(Math.abs(d) >= 0.5) ? null : d < 0 ? 'a' : 'b' });
  }
  return rows;
}
