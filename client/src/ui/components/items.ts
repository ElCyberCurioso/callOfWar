/** Ficha visual de cualquier pieza de la clase: imagen, esquema de alcance o efecto y los números que importan. */
import { ABILITY_BY_ID, EQUIPMENT_BY_ID, PERKS, STREAK_BY_ID } from '@zf/shared/content/index';
import type { AbilityId, EquipmentId, StreakId } from '@zf/shared/types/content';
import { fmtNum, h } from '../dom';
import { t } from '../../localization';
import { glyph } from '../icons';
import { artImg } from './art';
import { reachScheme, streakScheme } from './schemes';

export type ItemKind = 'equipment' | 'ability' | 'perk' | 'streak';
export interface ItemInfo { name: string; description: string; cost: number; unlockLevel: number }

export function itemInfo(kind: ItemKind, id: string): ItemInfo | undefined {
  return kind === 'equipment' ? EQUIPMENT_BY_ID[id as EquipmentId] : kind === 'ability' ? ABILITY_BY_ID[id as AbilityId] : kind === 'streak' ? STREAK_BY_ID[id as StreakId] : PERKS.find((p) => p.id === id);
}
export function itemArt(kind: ItemKind, id: string): Node {
  return kind === 'equipment' ? artImg('equipment', id) : kind === 'ability' ? artImg('abilities', id) : kind === 'streak' ? artImg('streaks', id) : glyph(id, 60);
}
export const secs = (ms: number): string => `${Math.round(ms / 100) / 10} s`;

/** Datos en pares número/etiqueta: solo los que la pieza tiene de verdad. */
export function itemFacts(kind: ItemKind, id: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  if (kind === 'equipment') {
    const e = EQUIPMENT_BY_ID[id as EquipmentId]; if (!e) return out;
    if (e.damage > 0) out.push([fmtNum(e.damage), t('item.damage')]);
    if (e.radius > 0) out.push([`${e.radius} m`, t('item.radius')]);
    if (e.effectMs > 0) out.push([secs(e.effectMs), t('item.effect')]);
    if (e.fuseMs > 0) out.push([secs(e.fuseMs), t('item.fuse')]);
    out.push([`x${e.maxCarry}`, t('item.carry')]);
  } else if (kind === 'ability') {
    const a = ABILITY_BY_ID[id as AbilityId]; if (!a) return out;
    if (a.durationMs > 0) out.push([secs(a.durationMs), t('item.duration')]);
    out.push([secs(a.cooldownMs), t('item.cooldown')]);
  } else if (kind === 'streak') {
    const s = STREAK_BY_ID[id as StreakId]; if (!s) return out;
    out.push([fmtNum(s.cost), t('streaks.points')], [secs(s.durationMs), t('item.duration')]);
  }
  return out;
}
export function factList(facts: Array<[string, string]>): HTMLElement {
  return h('div', { class: 'big-n' }, facts.map(([v, l]) => h('div', null, h('b', null, v), h('span', null, l))));
}

export function itemDetail(kind: ItemKind, id: string): HTMLElement {
  const it = itemInfo(kind, id);
  if (!it) return h('div');
  const s = kind === 'streak' ? STREAK_BY_ID[id as StreakId] : null;
  const a = kind === 'ability' ? ABILITY_BY_ID[id as AbilityId] : null;
  const reach = kind === 'equipment' ? (EQUIPMENT_BY_ID[id as EquipmentId]?.radius ?? 0) > 0 : (a?.params.radius ?? 0) > 0;
  return h('div', { class: 'item-detail' },
    h('div', { class: 'item-hero' }, itemArt(kind, id)),
    h('h3', null, it.name),
    s ? streakScheme(s.id) : reach ? reachScheme(kind === 'equipment' ? 'equipment' : 'abilities', id) : null,
    factList(itemFacts(kind, id)),
    h('p', null, it.description),
    s ? h('p', { class: 'muted' }, t(`item.act.${s.activation}`), s.counterable ? ` ${t('item.counterable')}` : '') : null,
    a?.counters ? h('p', { class: 'muted' }, t('item.counters', { text: a.counters })) : null,
    s ? null : h('p', { class: 'muted' }, t('armory.cost', { n: it.cost })));
}
