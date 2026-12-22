import { h } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { field, modal, panel, select, toast } from '../components/kit';
import { WEAPONS, WEAPON_BY_ID } from '@zf/shared/content/index';
import { activeClass, weaponConfig } from '../../core/state';
import { launchRange } from '../launch';
import { config } from '../../core/config';
import { getRangeRecords, getSettings } from '../../core/state';
import { testRows } from '../../range/rangePanel';
import { codeLabel } from '../../settings/model';
import { listen } from '../dom';

/** Textos íntegros incluidos en la aplicación (se descargan al abrirlos). */
async function showLicenses(): Promise<void> {
  try {
    const { LICENSE_TEXTS } = await import('../licenses');
    modal(t('credits.licenses'), h('div', { class: 'col licenses' }, LICENSE_TEXTS.map((l, i) => h('details', { open: i === 0 }, h('summary', null, l.title), h('pre', null, l.text)))), [], { wide: true });
  } catch { toast(t('credits.licensesFailed'), 'error'); }
}

export const credits: ScreenFactory = ({ router }) => ({
  el: h('div', null, h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.credits'))),
    h('div', { class: 'col', style: 'max-width:720px' },
      panel(null, h('h2', null, 'ZERO FRONT'), h('p', null, t('credits.original')), h('p', { class: 'muted' }, `v${config.version}`)),
      panel(t('credits.assets'), h('p', null, t('credits.procedural'))),
      panel(t('credits.licenses'), h('p', null, t('credits.licensesText')), h('p', { class: 'muted' }, 'Babylon.js (Apache-2.0) · qrcode (MIT) · dijkstrajs (MIT)'),
        h('button', { class: 'btn', onclick: () => void showLicenses() }, t('credits.showLicenses')))))
});

export const range: ScreenFactory = ({ route, router }) => {
  let weaponId = route.query.weapon && WEAPON_BY_ID[route.query.weapon] ? route.query.weapon : activeClass().primary.weaponId;
  const compareId = route.query.compare;
  const compare = compareId && WEAPON_BY_ID[compareId] ? weaponConfig(compareId) : null;
  const practice = h('p', { class: 'muted' });
  const drawPractice = (): void => {
    const r = getRangeRecords()[weaponId];
    practice.textContent = r ? t('range.weaponBest', { acc: `${Math.round(r.bestAccuracy * 100)} %`, ttk: r.bestTtkMs > 0 ? `${Math.round(r.bestTtkMs)} ms` : '—' }) : t('range.weaponNone');
  };
  drawPractice();
  const records = panel(t('range.records'));
  const drawRecords = (): void => { records.querySelector('.range-tests')?.remove(); records.appendChild(testRows()); };
  drawRecords();
  const el = h('div', null, h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.range')), h('span', { class: 'sub' }, t('range.sub'))),
    h('div', { class: 'col', style: 'max-width:520px' },
      panel(null, field(t('range.weapon'), select(weaponId, WEAPONS.map((w) => [w.id, w.name] as [string, string]), (v) => { weaponId = v; drawPractice(); })), practice,
        h('div', { class: 'row', style: 'margin-top:12px' },
          h('button', { class: 'btn primary', onclick: () => { const wl = weaponConfig(weaponId); void launchRange({ weaponId, attachments: wl.attachments, camo: wl.camo, ...(compare ? { compare } : {}) }); } }, t('range.start')),
          h('button', { class: 'btn', onclick: () => router.navigate(`/armory/${weaponId}`) }, t('range.customize'))),
        h('p', { class: 'muted' }, t('range.howto', { panel: codeLabel(getSettings().controls.bindings.scoreboard) }))),
      records));
  const onRecords = listen(document, 'zf:range-exit', () => { drawPractice(); drawRecords(); });
  return { el, dispose: onRecords };
};

export const game: ScreenFactory = ({ router }) => ({
  el: h('div', { class: 'col' }, h('p', { class: 'muted' }, t('game.none')), h('div', null, h('button', { class: 'btn', onclick: () => router.navigate('/') }, t('common.home')))),
});

export const notfound: ScreenFactory = ({ router }) => ({
  el: h('div', { class: 'col' }, h('h2', null, t('notfound.title')), h('div', null, h('button', { class: 'btn primary', onclick: () => router.navigate('/') }, t('common.home')))),
});
