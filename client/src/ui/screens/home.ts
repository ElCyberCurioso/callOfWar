/** Inicio: cada acceso enseña lo que hay detrás con los datos del propio jugador (su clase, sus rachas, su nivel…). */
import { h, ratio, type Child } from '../dom';
import { t } from '../../localization';
import { conn, onConn, type ScreenFactory } from '../app';
import { sfx } from '../components/kit';
import { isOnlineConfigured, isMockMode } from '../../core/config';
import { activeClass, getPrefs, getProfile, getSettings, levelInfo } from '../../core/state';
import { dailyChallenges, rolloverChallenges } from '../../progression/apply';
import { DEFAULT_MAP_CATALOG } from '@zf/shared/room/catalog';
import { MODE_BY_ID, STREAK_BY_ID } from '@zf/shared/content/index';
import type { ModeId, StreakId } from '@zf/shared/types/content';
import { artImg } from '../components/art';
import { ring, spark } from '../components/charts';
import { podiumScheme } from '../components/schemes';
import { devAccountEntry } from '../components/devEntry';
import { emblemSvg, glyph } from '../icons';
import { renderCrosshair } from '../hud/crosshair';

interface Tile { key: string; path: string; cls?: string; pic: () => Child; note?: () => string | null }
const PLAY_SUB: Array<[string, string]> = [['quick', 'menu.quick'], ['create', 'menu.createRoom'], ['join', 'menu.joinRoom'], ['browse', 'menu.browse']];
const pic = (cls: string, ...c: Child[]): HTMLElement => h('span', { class: `pic ${cls}` }, c);

function lastTraining(): { mapId: string; label: string } | null {
  const l = getPrefs().lastTraining as { mapId?: string; modeId?: ModeId } | undefined;
  const map = DEFAULT_MAP_CATALOG.find((m) => m.id === l?.mapId);
  return map ? { mapId: map.id, label: `${map.name}, ${(l?.modeId && MODE_BY_ID[l.modeId]?.name) || ''}`.replace(/, $/, '') } : null;
}
function today(): { done: number; total: number; frac: number } {
  const now = Date.now(), p = rolloverChallenges(getProfile(), now), l = dailyChallenges(now);
  const frac = l.reduce((s, d) => s + (p.challenges.daily.done[d.id] ? 1 : Math.min(1, (p.challenges.daily.progress[d.id] ?? 0) / d.target)), 0) / (l.length || 1);
  return { done: l.filter((d) => p.challenges.daily.done[d.id]).length, total: l.length, frac };
}

const TILES: Tile[] = [
  { key: 'play', path: '/play', cls: 'play hero', pic: () => pic('', artImg('maps', 'foundry', { eager: true })), note: () => t('menu.playHint') },
  { key: 'training', path: '/training', cls: 'hero', pic: () => pic('', artImg('maps', lastTraining()?.mapId ?? 'whiteout', { eager: true })), note: () => { const l = lastTraining(); return l ? t('menu.last', { what: l.label }) : null; } },
  { key: 'range', path: '/range', cls: 'hero', pic: () => pic('', artImg('maps', 'range', { eager: true })) },
  { key: 'classes', path: '/classes', pic: () => { const c = activeClass(); return pic('', h('span', { class: 'stackw' }, artImg('weapons', c.primary.weaponId), artImg('weapons', c.secondary.weaponId))); }, note: () => activeClass().name },
  { key: 'armory', path: '/armory', pic: () => pic('', h('span', { class: 'guns' }, ['longinus_sa50', 'kestrel_v', 'vx9'].map((w) => artImg('weapons', w)))) },
  { key: 'operators', path: '/operators', pic: () => pic('', artImg('operators', getProfile().cosmetics.operator)) },
  { key: 'streaks', path: '/streaks', pic: () => pic('', h('span', { class: 'trio' }, activeClass().streaks.filter((s): s is StreakId => !!s && !!STREAK_BY_ID[s]).map((s) => artImg('streaks', s)))) },
  { key: 'challenges', path: '/challenges', pic: () => { const d = today(); return pic('', h('span', { class: 'lift' }, ring(d.frac, { value: glyph('wins', 40), size: 76 }))); }, note: () => { const d = today(); return t('menu.done', { n: d.done, m: d.total }); } },
  { key: 'profile', path: '/profile', pic: () => pic('', h('span', { class: 'lift' }, ring(levelInfo().frac, { value: emblemSvg(getProfile().cosmetics.emblem, 44), size: 84 }))), note: () => t('common.level', { n: levelInfo().level }) },
  { key: 'stats', path: '/stats', pic: () => {
    const l = getProfile().history.slice(-12).map((m) => (m.deaths > 0 ? m.kills / m.deaths : m.kills));
    return pic('', h('span', { class: 'lift' , style: 'width:100%;display:grid;place-items:center' }, l.length > 1 ? spark(l, 'K/D') : glyph('damage', 54)));
  }, note: () => { const T = getProfile().totals; return T.matches ? `K/D ${ratio(T.kills, T.deaths)}` : null; } },
  { key: 'leaderboard', path: '/leaderboard', pic: () => pic('', h('span', { class: 'podium-s' }, podiumScheme())) },
  { key: 'settings', path: '/settings', pic: () => { const el = h('span', { class: 'crosshair', style: 'top:36%' }); renderCrosshair(el, { ...getSettings().accessibility.crosshair, size: 14 }, 3); return pic('', el); } },
  { key: 'credits', path: '/credits', pic: () => pic('', h('span', { class: 'logo-word lift' }, 'ZERO ', h('b', null, 'FRONT'))) },
];

const screen: ScreenFactory = ({ router }) => {
  let playOpen = false;
  const menu = h('nav', { class: 'main-menu', 'aria-label': t('menu.main') });
  const foot = h('div', { class: 'home-foot' });
  const online = (): boolean => conn.state === 'online' || isMockMode();
  const hover = (b: HTMLElement): void => { b.addEventListener('mouseenter', () => { sfx('ui_hover'); b.focus({ preventScroll: true }); }); };
  const render = (): void => {
    const focused = menu.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.go : undefined;
    menu.replaceChildren();
    for (const it of TILES) {
      const isPlay = it.key === 'play';
      const off = isPlay && !online();
      const note = off ? t('menu.offlineTag') : it.note?.() ?? null;
      const btn = h('button', { class: `menu-item menu-tile ${it.cls ?? ''}${off ? ' disabled' : ''}`, 'data-go': it.key, 'aria-label': t(`menu.${it.key}`), 'aria-describedby': note ? `mt-${it.key}` : null, 'aria-expanded': isPlay ? String(playOpen) : null },
        it.pic(), h('span', { class: 'cap' }, h('span', { class: 'nm' }, t(`menu.${it.key}`)), note ? h('small', { id: `mt-${it.key}` }, note) : null));
      hover(btn);
      btn.addEventListener('click', () => {
        sfx('ui_click');
        if (isPlay) { playOpen = !playOpen; render(); (menu.querySelector(playOpen ? '.sub-menu .menu-item' : '.menu-item') as HTMLElement | null)?.focus(); return; }
        router.navigate(it.path);
      });
      menu.appendChild(btn);
      if (isPlay && playOpen) {
        menu.appendChild(h('div', { class: 'sub-menu' }, PLAY_SUB.map(([tab, label]) => {
          const b = h('button', { class: 'menu-item', 'data-go': `play-${tab}` }, t(label));
          hover(b);
          b.addEventListener('click', () => { sfx('ui_click'); router.navigate('/play', { tab }); });
          return b;
        })));
      }
    }
    foot.replaceChildren(!online() ? h('div', { class: 'notice' }, conn.state === 'checking' ? t('net.checking') : isOnlineConfigured() ? t('net.unavailable') : t('net.notConfigured')) : null, devAccountEntry());
    if (focused) menu.querySelector<HTMLElement>(`[data-go="${focused}"]`)?.focus({ preventScroll: true });
  };
  render();
  const off = onConn(render);
  /** Flechas: se va a la ficha más cercana en esa dirección, como se ve en pantalla. */
  const onKey = (e: KeyboardEvent): void => {
    const dir = ({ ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] } as Record<string, [number, number]>)[e.key];
    if (e.key === 'Escape' && playOpen) { playOpen = false; render(); menu.querySelector<HTMLElement>('.menu-item')?.focus(); return; }
    const from = document.activeElement as HTMLElement | null;
    if (!dir || document.querySelector('.modal-back')) return;
    const items = [...menu.querySelectorAll<HTMLElement>('.menu-item')];
    if (!from || !menu.contains(from)) { items[0]?.focus(); return; }
    const mid = (el: HTMLElement): [number, number] => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const [x, y] = mid(from);
    let best: HTMLElement | null = null, score = Infinity;
    for (const el of items) {
      if (el === from || (playOpen && el.classList.contains('play') && from.closest('.sub-menu') && dir[1] >= 0)) continue;
      const [a, b] = mid(el), along = (a - x) * dir[0] + (b - y) * dir[1], side = Math.abs((a - x) * dir[1]) + Math.abs((b - y) * dir[0]);
      if (along > 8 && along + side * 2 < score) { score = along + side * 2; best = el; }
    }
    if (best) { e.preventDefault(); best.focus(); sfx('ui_hover'); }
  };
  document.addEventListener('keydown', onKey);
  return { el: h('div', { class: 'home' }, menu, foot), dispose() { off(); document.removeEventListener('keydown', onKey); } };
};
export default screen;
