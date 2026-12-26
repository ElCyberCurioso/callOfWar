import { h, fmtNum } from '../dom';
import { t } from '../../localization';
import { onServerKnown, onlineAvailable, type ScreenFactory } from '../app';
import { errorBlock, loadingBlock, tabs } from '../components/kit';
import { api, ApiError } from '../../net/api';
import { hbar } from '../components/charts';
import { podiumScheme } from '../components/schemes';
import { screenHead } from '../components/visual';
import { getProfile } from '../../core/state';

const BOARDS: Array<[string, string]> = [['xp', 'XP'], ['kills', 'stats.kills'], ['wins', 'stats.wins']];

const screen: ScreenFactory = ({ router }) => {
  let board = 'xp';
  const host = h('div');
  const blank = (text: string): HTMLElement => h('div', { class: 'panel board-empty' }, podiumScheme(), h('p', null, text));
  const load = async (): Promise<void> => {
    host.replaceChildren(tabs(BOARDS.map(([id, l]) => [id, id === 'xp' ? l : t(l)] as [string, string]), board, (b) => { board = b; void load(); }));
    if (!onlineAvailable()) { host.append(blank(t('leaderboard.offline'))); return; }
    const body = h('div', null, loadingBlock()); host.append(body);
    try {
      const rows = await api.leaderboard(board, 50);
      const top = Math.max(1, ...rows.map((r) => r.value)), mine = getProfile().account?.name;
      const lvl = (r: (typeof rows)[number]): string => `${r.prestige ? `P${r.prestige} ` : ''}${t('common.lvl')} ${r.level}`;
      // Podio en el orden en que se ve: segundo, primero, tercero.
      const podium = rows.length >= 3 ? h('div', { class: 'board-podium', 'aria-hidden': 'true' }, [1, 0, 2].map((i) => { const r = rows[i]!; return h('div', { class: `p${i + 1}` }, h('b', null, r.name), h('span', null, fmtNum(r.value)), h('i', null, i + 1)); })) : null;
      body.replaceChildren(rows.length === 0 ? blank(t('leaderboard.empty')) : h('div', { class: 'stack' }, podium, h('table', { class: 'table board' }, h('thead', null, h('tr', null, ['#', t('name.label'), t('common.lvl'), t('leaderboard.value'), ''].map((x, i) => h('th', { class: i === 0 || i === 2 || i === 3 ? 'num' : '' }, x)))),
        h('tbody', null, rows.map((r, i) => h('tr', { class: mine && r.name === mine ? 'mine' : '' }, h('td', { class: 'num' }, r.rank ?? i + 1), h('td', null, r.name), h('td', { class: 'num' }, lvl(r)), h('td', { class: 'num' }, fmtNum(r.value)), h('td', { class: 'bar-cell' }, hbar(r.value / top))))))));
    } catch (e) { body.replaceChildren(errorBlock(t(e instanceof ApiError ? e.messageKey : 'err.generic'), () => void load())); }
  };
  void load();
  return { el: h('div', null, screenHead(t('menu.leaderboard'), () => router.navigate('/')), host), dispose: onServerKnown(() => void load()) };
};
export default screen;
