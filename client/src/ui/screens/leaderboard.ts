import { h, fmtNum } from '../dom';
import { t } from '../../localization';
import { onServerKnown, onlineAvailable, type ScreenFactory } from '../app';
import { emptyBlock, errorBlock, loadingBlock, tabs } from '../components/kit';
import { api, ApiError } from '../../net/api';

const screen: ScreenFactory = ({ router }) => {
  let board = 'xp';
  const host = h('div');
  const load = async (): Promise<void> => {
    host.replaceChildren(tabs([['xp', 'XP'], ['kills', t('stats.kills')], ['wins', t('stats.wins')]], board, (b) => { board = b; void load(); }));
    if (!onlineAvailable()) { host.append(h('div', { class: 'notice' }, t('leaderboard.offline'))); return; }
    const body = h('div', null, loadingBlock()); host.append(body);
    try {
      const rows = await api.leaderboard(board, 50);
      body.replaceChildren(rows.length === 0 ? emptyBlock(t('leaderboard.empty')) : h('table', { class: 'table' }, h('thead', null, h('tr', null, ['#', t('name.label'), t('common.lvl'), t('leaderboard.value')].map((x, i) => h('th', { class: i === 0 || i > 1 ? 'num' : '' }, x)))),
        h('tbody', null, rows.map((r, i) => h('tr', null, h('td', { class: 'num' }, r.rank ?? i + 1), h('td', null, r.name), h('td', { class: 'num' }, `${r.prestige ? 'P' + r.prestige + ' ' : ''}${r.level}`), h('td', { class: 'num' }, fmtNum(r.value)))))));
    } catch (e) { body.replaceChildren(errorBlock(t(e instanceof ApiError ? e.messageKey : 'err.generic'), () => void load())); }
  };
  void load();
  return { el: h('div', null, h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.leaderboard'))), host), dispose: onServerKnown(() => void load()) };
};
export default screen;
