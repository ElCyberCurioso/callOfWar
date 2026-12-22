import { h } from '../dom';
import { t } from '../../localization';
import { conn, onConn, type ScreenFactory } from '../app';
import { sfx } from '../components/kit';
import { isOnlineConfigured, isMockMode } from '../../core/config';

interface Item { key: string; path: string; sub?: boolean }
const ITEMS: Item[] = [
  { key: 'play', path: '/play' }, { key: 'training', path: '/training' }, { key: 'range', path: '/range' },
  { key: 'classes', path: '/classes' }, { key: 'armory', path: '/armory' }, { key: 'operators', path: '/operators' },
  { key: 'streaks', path: '/streaks' }, { key: 'challenges', path: '/challenges' }, { key: 'profile', path: '/profile' },
  { key: 'stats', path: '/stats' }, { key: 'leaderboard', path: '/leaderboard' }, { key: 'settings', path: '/settings' }, { key: 'credits', path: '/credits' },
];
const PLAY_SUB: Array<[string, string]> = [['quick', 'menu.quick'], ['create', 'menu.createRoom'], ['join', 'menu.joinRoom'], ['browse', 'menu.browse']];

const screen: ScreenFactory = ({ router }) => {
  let playOpen = false;
  const menu = h('nav', { class: 'main-menu', 'aria-label': t('menu.main') });
  const notice = h('div');
  const online = (): boolean => conn.state === 'online' || isMockMode();
  const render = (): void => {
    menu.replaceChildren();
    for (const it of ITEMS) {
      const isPlay = it.key === 'play';
      const needsOnline = isPlay;
      const btn = h('button', { class: `menu-item${needsOnline && !online() ? ' disabled' : ''}`, 'aria-expanded': isPlay ? String(playOpen) : null }, t(`menu.${it.key}`),
        needsOnline && !online() ? h('small', null, t('menu.offlineTag')) : null);
      btn.addEventListener('mouseenter', () => { sfx('ui_hover'); btn.focus({ preventScroll: true }); });
      btn.addEventListener('click', () => {
        sfx('ui_click');
        if (isPlay) { playOpen = !playOpen; render(); (menu.querySelector('.menu-item') as HTMLElement | null)?.focus(); return; }
        router.navigate(it.path);
      });
      menu.appendChild(btn);
      if (isPlay && playOpen) {
        menu.appendChild(h('div', { class: 'sub-menu' }, PLAY_SUB.map(([tab, label]) => {
          const b = h('button', { class: 'menu-item' }, t(label));
          b.addEventListener('mouseenter', () => { sfx('ui_hover'); b.focus({ preventScroll: true }); });
          b.addEventListener('click', () => { sfx('ui_click'); router.navigate('/play', { tab }); });
          return b;
        })));
      }
    }
    notice.replaceChildren(!online() ? h('div', { class: 'notice' }, isOnlineConfigured() ? t('net.unavailable') : t('net.notConfigured')) : null);
  };
  render();
  const off = onConn(render);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...menu.querySelectorAll<HTMLElement>('.menu-item')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const n = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
    if (n) { e.preventDefault(); n.focus(); sfx('ui_hover'); }
  };
  document.addEventListener('keydown', onKey);
  return { el: h('div', null, menu, notice), dispose() { off(); document.removeEventListener('keydown', onKey); } };
};
export default screen;
