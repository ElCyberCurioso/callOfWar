import { h } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { modal, panel, toast } from '../components/kit';
import { artImg } from '../components/art';
import { factList } from '../components/items';
import { emptyArt, screenHead, tip } from '../components/visual';
import { weaponListPanel } from './armory';
import { WEAPON_BY_ID } from '@zf/shared/content/index';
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
  el: h('div', null, screenHead(t('menu.credits'), () => router.navigate('/')),
    h('div', { class: 'credits' },
      h('section', { class: 'credits-hero' }, artImg('operators', 'tactical_black', { eager: true }), h('div', null, h('div', { class: 'credits-logo' }, 'ZERO ', h('b', null, 'FRONT')), h('p', null, t('credits.original')), h('span', { class: 'muted' }, `v${config.version}`))),
      h('div', { class: 'grid cols-3' },
        h('section', { class: 'panel col' }, h('div', { class: 'credits-pics' }, artImg('weapons', 'ax14'), artImg('streaks', 'gunship')), h('b', null, t('credits.models')), h('span', { class: 'muted' }, t('credits.modelsText'))),
        h('section', { class: 'panel col' }, h('div', { class: 'credits-pics' }, h('div', { class: 'wave-bars', 'aria-hidden': 'true' }, [3, 6, 11, 18, 26, 34, 22, 29, 16, 21, 12, 8, 14, 7, 4].map((n) => h('i', { style: `height:${n * 2.4}px` })))), h('b', null, t('credits.sound')), h('span', { class: 'muted' }, t('credits.soundText'))),
        h('section', { class: 'panel col' }, h('ul', { class: 'credits-libs' }, [['Babylon.js', 'Apache-2.0'], ['qrcode', 'MIT'], ['dijkstrajs', 'MIT']].map(([n, l]) => h('li', null, h('b', null, n), h('span', { class: 'badge' }, l)))), h('b', null, t('credits.licenses')), h('span', { class: 'muted' }, t('credits.licensesText')),
          h('button', { class: 'btn', onclick: () => void showLicenses() }, t('credits.showLicenses')))))),
});

export const range: ScreenFactory = ({ route, router }) => {
  let weaponId = route.query.weapon && WEAPON_BY_ID[route.query.weapon] ? route.query.weapon : activeClass().primary.weaponId;
  const compareId = route.query.compare;
  const compare = compareId && WEAPON_BY_ID[compareId] ? weaponConfig(compareId) : null;
  const hero = h('div'), list = h('div', { class: 'panel wlist-host' });
  const drawHero = (): void => {
    const r = getRangeRecords()[weaponId], w = WEAPON_BY_ID[weaponId];
    hero.replaceChildren(h('section', { class: 'panel range-hero' }, artImg('weapons', weaponId, { eager: true }),
      h('div', { class: 'row between' }, h('div', null, h('h2', { class: 'wname' }, w?.name), h('span', { class: 'row muted' }, t(`wclass.${w?.class ?? 'ar'}`), tip(t('range.howto', { panel: codeLabel(getSettings().controls.bindings.scoreboard) })))),
        r ? factList([[`${Math.round(r.bestAccuracy * 100)}%`, t('stats.accuracy')], [r.bestTtkMs > 0 ? `${Math.round(r.bestTtkMs)} ms` : '—', t('range.fastKill')]]) : h('span', { class: 'muted' }, t('range.weaponNone'))),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary big', onclick: () => { const wl = weaponConfig(weaponId); void launchRange({ weaponId, attachments: wl.attachments, camo: wl.camo, ...(compare ? { compare } : {}) }); } }, t('range.start')),
        h('button', { class: 'btn', onclick: () => router.navigate(`/armory/${weaponId}`) }, t('range.customize')))));
  };
  const drawList = (): void => { const top = list.scrollTop; list.replaceChildren(weaponListPanel(weaponId, (id) => { weaponId = id; drawList(); drawHero(); list.querySelector<HTMLElement>('.sel')?.focus({ preventScroll: true }); })); list.scrollTop = top; };
  drawHero(); drawList();
  requestAnimationFrame(() => list.querySelector<HTMLElement>('.sel')?.scrollIntoView({ block: 'nearest' }));
  const records = panel(t('range.records'));
  const drawRecords = (): void => { records.querySelector('.range-tests')?.remove(); records.appendChild(testRows()); };
  drawRecords();
  const el = h('div', null, screenHead(t('menu.range'), () => router.navigate('/'), { help: t('range.sub') }),
    h('div', { class: 'arsenal' }, list, h('div', { class: 'stack' }, hero, records)));
  const onRecords = listen(document, 'zf:range-exit', () => { drawHero(); drawRecords(); });
  return { el, dispose: onRecords };
};

export const game: ScreenFactory = ({ router }) => ({
  el: h('div', { class: 'panel' }, emptyArt('matches', t('game.none'), h('button', { class: 'btn', onclick: () => router.navigate('/') }, t('common.home')))),
});

export const notfound: ScreenFactory = ({ router }) => ({
  el: h('div', { class: 'panel' }, emptyArt('spectre', h('h2', null, t('notfound.title')), h('button', { class: 'btn primary', onclick: () => router.navigate('/') }, t('common.home')))),
});
