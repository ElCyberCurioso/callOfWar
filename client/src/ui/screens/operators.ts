import { h } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { field, panel, select, sfx, segmented } from '../components/kit';
import { CARDS, EMBLEMS, GLOVES, OPERATORS, OPERATOR_BY_ID, isUnlocked, DEFAULT_COSMETICS } from '@zf/shared/content/index';
import type { OperatorDef, PlayerCosmetics } from '@zf/shared/types/content';
import { getProfile, unlockCtx, updateProfile } from '../../core/state';
import { services } from '../../core/services';
import { emblemSvg } from '../icons';

const HELMETS: Array<OperatorDef['helmet']> = ['none', 'cap', 'tactical', 'heavy', 'hood'];
const MASKS: Array<OperatorDef['mask']> = ['none', 'balaclava', 'respirator', 'visor', 'goggles'];

export function cardStyle(c: { gradient: [string, string]; angle: number }): string { return `background:linear-gradient(${c.angle}deg,${c.gradient[0]},${c.gradient[1]})`; }

const screen: ScreenFactory = ({ router }) => {
  const host = h('div', { class: 'col' });
  const preview = h('div', { class: 'preview-slot' }, h('div', { class: 'hint' }, t('operators.previewHint')));
  const set = (patch: Partial<PlayerCosmetics>): void => { const p = updateProfile((pr) => ({ ...pr, cosmetics: { ...pr.cosmetics, ...patch } })); services.scene.setOperator(p.cosmetics); draw(); };
  const draw = (): void => {
    const c = getProfile().cosmetics;
    const ctx = unlockCtx(false);
    const grants = getProfile().eventGrants;
    const op = OPERATOR_BY_ID[c.operator] ?? OPERATORS[0] as OperatorDef;
    const color = (key: 'uniformColor' | 'vestColor' | 'accentColor', def: string, label: string): HTMLElement => {
      const i = h('input', { type: 'color', value: c[key] ?? def });
      i.addEventListener('change', () => set({ [key]: i.value } as Partial<PlayerCosmetics>));
      return field(label, h('div', { class: 'row' }, i, h('button', { class: 'btn small ghost', onclick: () => set({ [key]: null } as Partial<PlayerCosmetics>) }, t('operators.default'))));
    };
    host.replaceChildren(
      panel(t('operators.select'), h('div', { class: 'cards' }, OPERATORS.map((o) => {
        const un = isUnlocked('operator', o.id, ctx);
        const b = h('button', { class: `card${c.operator === o.id ? ' sel' : ''}${un ? '' : ' locked'}`, disabled: !un },
          h('span', { class: 't' }, o.name), h('span', { class: 'd' }, un ? o.description : t('armory.unlockAt', { n: o.unlockLevel })),
          h('div', { class: 'row' }, [o.uniform, o.vest, o.accent].map((col) => h('i', { style: `width:16px;height:16px;background:${col};display:inline-block;border:1px solid #fff3` }))));
        b.addEventListener('click', () => { sfx('ui_click'); set({ operator: o.id, uniformColor: null, vestColor: null, accentColor: null, helmet: null, mask: null }); });
        return b;
      }))),
      panel(t('operators.customize'), h('div', { class: 'rules-grid' },
        color('uniformColor', op.uniform, t('operators.uniform')), color('vestColor', op.vest, t('operators.vest')), color('accentColor', op.accent, t('operators.accent')),
        field(t('operators.helmet'), select<string>(c.helmet ?? op.helmet, HELMETS.map((x) => [x, t(`helmet.${x}`)] as [string, string]), (v) => set({ helmet: v as OperatorDef['helmet'] }))),
        field(t('operators.mask'), select<string>(c.mask ?? op.mask, MASKS.map((x) => [x, t(`mask.${x}`)] as [string, string]), (v) => set({ mask: v as OperatorDef['mask'] }))),
        field(t('operators.gloves'), select(c.gloves, GLOVES.map((g) => [g.id, g.name] as [string, string]), (v) => set({ gloves: v }))))),
      panel(t('operators.emblem'), h('div', { class: 'row' }, EMBLEMS.map((e) => {
        const un = isUnlocked('emblem', e.id, ctx) || grants.includes(`emblem:${e.id}`);
        const b = h('button', { class: `icon-btn${c.emblem === e.id ? ' sel' : ''}`, disabled: !un, title: `${e.name}${un ? '' : ` (${t('common.lvl')} ${e.unlockLevel}${e.unlockPrestige ? ' P' + e.unlockPrestige : ''})`}`, style: `${un ? '' : 'opacity:.3'};${c.emblem === e.id ? 'outline:2px solid var(--amber)' : ''}` }, emblemSvg(e.id, 40));
        b.addEventListener('click', () => set({ emblem: e.id })); return b;
      }))),
      panel(t('operators.card'), h('div', { class: 'cards' }, CARDS.map((cd) => {
        const un = isUnlocked('card', cd.id, ctx) || grants.includes(`card:${cd.id}`);
        const b = h('button', { class: `card${c.card === cd.id ? ' sel' : ''}${un ? '' : ' locked'}`, disabled: !un, style: cardStyle(cd) }, h('span', { class: 't' }, cd.title), h('span', { class: 'd' }, un ? cd.name : t('armory.unlockAt', { n: cd.unlockLevel })));
        b.addEventListener('click', () => set({ card: cd.id })); return b;
      }))),
      h('div', null, h('button', { class: 'btn ghost', onclick: () => set({ ...DEFAULT_COSMETICS }) }, t('operators.resetAll'))));
    void segmented;
  };
  draw();
  services.scene.setMode('operator'); services.scene.setOperator(getProfile().cosmetics);
  const offInput = services.scene.attachInput(preview);
  const el = h('div', null,
    h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.operators'))),
    h('div', { class: 'split', style: 'grid-template-columns:1fr 1fr' }, host, preview));
  return { el, dispose() { offInput(); services.scene.setMode('background'); } };
};
export default screen;
