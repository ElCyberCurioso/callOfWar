/** Tabla comparativa de dos configuraciones: la usan el Arsenal y el panel del campo de tiro. */
import { ATTACHMENT_BY_ID } from '@zf/shared/content/attachments';
import { WEAPON_BY_ID } from '@zf/shared/content/weapons';
import type { WeaponLoadout } from '@zf/shared/types/content';
import { t } from '../../localization';
import { compareConfigs } from '../../range/compare';
import { h } from '../dom';
import { bar } from './kit';

function head(tag: string, w: WeaponLoadout): HTMLElement {
  return h('th', { scope: 'col' }, `${tag} · ${WEAPON_BY_ID[w.weaponId]?.name ?? w.weaponId}`,
    h('small', null, w.attachments.map((id) => ATTACHMENT_BY_ID[id]?.name ?? id).join(', ') || t('compare.noAtt')));
}

export function compareTable(a: WeaponLoadout, b: WeaponLoadout): HTMLElement {
  const cell = (txt: string, q: number | undefined, win: boolean): HTMLElement => h('td', null, q === undefined ? null : bar(q, win ? 'good' : ''), h('span', { class: win ? 'better' : '' }, txt));
  return h('div', null, h('table', { class: 'compare' }, h('thead', null, h('tr', null, h('td'), head('A', a), head('B', b))),
    h('tbody', null, compareConfigs(a, b).map((r) => h('tr', null, h('th', { scope: 'row' }, t(r.label, r.params)), cell(r.a, r.qa, r.better === 'a'), cell(r.b, r.qb, r.better === 'b'))))),
    h('p', { class: 'muted' }, t('compare.note')));
}
