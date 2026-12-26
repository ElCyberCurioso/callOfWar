import { h } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { field, panel, sfx } from '../components/kit';
import { artImg } from '../components/art';
import { choiceGrid, keepFocus, screenHead } from '../components/visual';
import { CARDS, EMBLEMS, GLOVES, OPERATORS, OPERATOR_BY_ID, isUnlocked, DEFAULT_COSMETICS } from '@zf/shared/content/index';
import type { OperatorDef, PlayerCosmetics } from '@zf/shared/types/content';
import { getProfile, unlockCtx, updateProfile } from '../../core/state';
import { services } from '../../core/services';
import { emblemSvg, icon, operatorFigure } from '../icons';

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
      const i = h('input', { type: 'color', value: c[key] ?? def, 'data-key': key });
      i.addEventListener('change', () => set({ [key]: i.value } as Partial<PlayerCosmetics>));
      return field(label, h('div', { class: 'row' }, i, h('button', { class: 'btn small ghost', onclick: () => set({ [key]: null } as Partial<PlayerCosmetics>) }, t('operators.default'))));
    };
    const helmet = c.helmet ?? op.helmet, mask = c.mask ?? op.mask;
    const look = { uniform: c.uniformColor ?? op.uniform, vest: c.vestColor ?? op.vest, accent: c.accentColor ?? op.accent, skin: op.skin, helmet, mask };
    keepFocus(host, () => host.replaceChildren(
      panel(t('operators.select'), choiceGrid({ label: t('operators.select'), value: c.operator, cls: 'ops', onChange: (id) => set({ operator: id, uniformColor: null, vestColor: null, accentColor: null, helmet: null, mask: null }),
        options: OPERATORS.map((o) => ({ id: o.id, label: o.name, title: o.description, art: artImg('operators', o.id), locked: isUnlocked('operator', o.id, ctx) ? null : t('armory.unlockAt', { n: o.unlockLevel }) })) })),
      panel(t('operators.customize'), h('div', { class: 'rules-grid' },
        color('uniformColor', op.uniform, t('operators.uniform')), color('vestColor', op.vest, t('operators.vest')), color('accentColor', op.accent, t('operators.accent'))),
        h('h4', { class: 'sub-h' }, t('operators.helmet')), choiceGrid({ label: t('operators.helmet'), value: helmet, cls: 'heads', onChange: (v) => set({ helmet: v }), options: HELMETS.map((x) => ({ id: x, label: t(`helmet.${x}`), art: operatorFigure({ ...look, helmet: x }, 'head') })) }),
        h('h4', { class: 'sub-h' }, t('operators.mask')), choiceGrid({ label: t('operators.mask'), value: mask, cls: 'heads', onChange: (v) => set({ mask: v }), options: MASKS.map((x) => ({ id: x, label: t(`mask.${x}`), art: operatorFigure({ ...look, mask: x }, 'head') })) }),
        h('h4', { class: 'sub-h' }, t('operators.gloves')), h('div', { class: 'swatches' }, GLOVES.map((g) => h('button', { type: 'button', class: `swatch${c.gloves === g.id ? ' on' : ''}`, 'data-key': `g-${g.id}`, title: g.name, 'aria-label': `${t('operators.gloves')}: ${g.name}`, 'aria-pressed': String(c.gloves === g.id), style: `background:${g.color}`, onclick: () => { sfx('ui_click'); set({ gloves: g.id }); } })))),
      panel(t('operators.emblem'), h('div', { class: 'emblems' }, EMBLEMS.map((e) => {
        const un = isUnlocked('emblem', e.id, ctx) || grants.includes(`emblem:${e.id}`);
        const label = `${e.name}${un ? '' : ` (${t('common.lvl')} ${e.unlockLevel}${e.unlockPrestige ? ' P' + e.unlockPrestige : ''})`}`;
        const b = h('button', { type: 'button', class: `emblem${c.emblem === e.id ? ' on' : ''}`, 'data-key': `e-${e.id}`, disabled: !un, title: label, 'aria-label': label, 'aria-pressed': String(c.emblem === e.id) }, emblemSvg(e.id, 44), un ? null : icon('lock', 13));
        b.addEventListener('click', () => { sfx('ui_click'); set({ emblem: e.id }); }); return b;
      }))),
      panel(t('operators.card'), h('div', { class: 'cards' }, CARDS.map((cd) => {
        const un = isUnlocked('card', cd.id, ctx) || grants.includes(`card:${cd.id}`);
        const b = h('button', { class: `card call-card${c.card === cd.id ? ' sel' : ''}${un ? '' : ' locked'}`, 'data-key': `k-${cd.id}`, disabled: !un, 'aria-pressed': String(c.card === cd.id), title: cd.name, style: cardStyle(cd) }, h('span', { class: 't' }, cd.title), un ? null : h('span', { class: 'lock' }, icon('lock', 13), t('armory.unlockAt', { n: cd.unlockLevel })));
        b.addEventListener('click', () => { sfx('ui_click'); set({ card: cd.id }); }); return b;
      }))),
      h('div', null, h('button', { class: 'btn ghost', 'data-key': 'reset', onclick: () => set({ ...DEFAULT_COSMETICS }) }, t('operators.resetAll')))));
  };
  draw();
  services.scene.setMode('operator'); services.scene.setOperator(getProfile().cosmetics);
  const offInput = services.scene.attachInput(preview);
  const el = h('div', null,
    screenHead(t('menu.operators'), () => router.navigate('/')),
    h('div', { class: 'ops-split' }, host, preview));
  return { el, dispose() { offInput(); services.scene.setMode('background'); } };
};
export default screen;
