import { h, fmtNum, fmtDuration, pct, ratio } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { emptyBlock, errorBlock, loadingBlock } from '../components/kit';
import { artImg } from '../components/art';
import { hbar, ring, spark, timeline } from '../components/charts';
import { factList } from '../components/items';
import { emptyArt, more, screenHead, tip } from '../components/visual';
import { api, ApiError } from '../../net/api';
import { isOnlineConfigured } from '../../core/config';
import { MODE_BY_ID, WEAPON_BY_ID } from '@zf/shared/content/index';
import { getProfile } from '../../core/state';
import type { MatchSummary } from '../../progression/model';
import { listMaps } from '../../core/maps';

const screen: ScreenFactory = async ({ router }) => {
  const p = getProfile(); const T = p.totals;
  const maps = await listMaps();
  const favWeapon = Object.entries(p.weaponTotals).sort((a, b) => b[1].kills - a[1].kills)[0];
  const favMap = Object.entries(p.mapMatches).sort((a, b) => b[1] - a[1])[0];
  const mins = Math.max(1, T.timeMs / 60000);
  const kv = (label: string, v: string): HTMLElement => h('div', null, h('b', null, v), h('span', null, label));
  const hist = p.history;
  const kd = hist.map((m: MatchSummary) => (m.deaths > 0 ? m.kills / m.deaths : m.kills));
  const spm = hist.map((m) => m.spm);
  const acc = hist.map((m) => (m.shots > 0 ? (m.hits / m.shots) * 100 : 0));
  const mapName = (id: string): string => maps.find((m) => m.id === id)?.name ?? id;
  const result = (m: MatchSummary): string => (m.won === null ? t('stats.draw') : m.won ? t('stats.win') : t('stats.loss'));
  // ---- Lo que ha verificado el servidor (partidas competitivas en línea de la cuenta)
  const server = h('div');
  const loadServer = async (): Promise<void> => {
    const acc = p.account;
    if (!isOnlineConfigured()) { server.replaceChildren(h('p', { class: 'muted' }, t('net.notConfigured'))); return; }
    if (!acc) { server.replaceChildren(h('p', { class: 'muted' }, t('stats.serverNoAccount'))); return; }
    server.replaceChildren(loadingBlock());
    try {
      const [sp, matches] = await Promise.all([api.getProfile(acc.id), api.matchHistory(acc.id)]);
      const n = (k: string): number => sp.stats[k] ?? 0;
      server.replaceChildren(
        h('div', { class: 'kv' },
          kv(t('common.lvl'), `${sp.prestige ? `P${sp.prestige} ` : ''}${sp.level}`), kv('XP', fmtNum(sp.xp)), kv(t('stats.matches'), fmtNum(n('matches'))), kv(t('stats.wins'), fmtNum(n('wins'))),
          kv(t('stats.kills'), fmtNum(n('kills'))), kv(t('stats.deaths'), fmtNum(n('deaths'))), kv('K/D', ratio(n('kills'), n('deaths'))), kv(t('stats.accuracy'), pct(n('hits'), n('shots')))),
        matches.length ? h('table', { class: 'table server-matches' }, h('thead', null, h('tr', null, [t('stats.date'), t('room.mode'), t('room.map'), t('stats.result'), 'K', 'D', 'A', 'XP', ''].map((x, i) => h('th', { class: i > 3 && i < 8 ? 'num' : '' }, x)))),
          h('tbody', null, matches.map((m) => h('tr', null, h('td', null, new Date(m.endedAt).toLocaleString()), h('td', null, MODE_BY_ID[m.modeId]?.name ?? m.modeId), h('td', null, maps.find((x) => x.id === m.mapId)?.name ?? m.mapId), h('td', null, m.won ? t('stats.win') : '—'),
            h('td', { class: 'num' }, m.kills), h('td', { class: 'num' }, m.deaths), h('td', { class: 'num' }, m.assists), h('td', { class: 'num' }, fmtNum(m.xp)), h('td', { class: 'muted' }, m.ranked ? '' : t('stats.unrankedTag')))))) : emptyBlock(t('stats.noMatches')));
    } catch (e) { server.replaceChildren(errorBlock(t(e instanceof ApiError ? e.messageKey : 'err.generic'), () => void loadServer())); }
  };
  void loadServer();
  const weaponRows = Object.entries(p.weaponTotals).filter(([id]) => WEAPON_BY_ID[id]).sort((a, b) => b[1].kills - a[1].kills);
  const topKills = Math.max(1, weaponRows[0]?.[1].kills ?? 1);
  const div = (a: number, b: number): number => (b > 0 ? a / b : 0);
  const recent = hist.slice(-24);
  const none = (): HTMLElement => emptyArt('matches', t('stats.noMatches'), h('button', { class: 'btn primary', onclick: () => router.navigate('/play') }, t('menu.play')));
  const separate = (label: string, r: typeof p.training, note: string): HTMLElement => h('div', { class: 'row between' }, h('b', null, label, ' ', tip(note)), h('span', { class: 'muted' }, `${fmtNum(r.matches)} ${t('stats.matches').toLowerCase()}, ${fmtNum(r.kills)} ${t('stats.kills').toLowerCase()}, ${fmtNum(r.deaths)} ${t('stats.deaths').toLowerCase()}, ${fmtDuration(r.timeMs)}`));
  const el = h('div', null, screenHead(t('menu.stats'), () => router.navigate('/')),
    h('div', { class: 'stack' },
      h('div', { class: 'stats-top' },
        h('section', { class: 'panel rings', 'aria-label': t('stats.overview') },
          ring(div(T.wins, T.matches), { value: pct(T.wins, T.matches), label: t('stats.winPct').replace('% ', ''), size: 118 }), ring(div(T.hits, T.shots), { value: pct(T.hits, T.shots), label: t('stats.accuracy'), size: 118 }), ring(div(T.headshots, T.kills), { value: pct(T.headshots, T.kills), label: t('stats.headshots'), size: 118 })),
        h('section', { class: 'panel' }, factList([[ratio(T.kills, T.deaths), 'K/D'], [fmtNum(T.kills), t('stats.kills')], [fmtNum(T.deaths), t('stats.deaths')], [fmtNum(T.assists), t('stats.assists')], [fmtNum(T.matches), t('stats.matches')], [fmtNum(T.wins), t('stats.wins')], [fmtNum(T.losses), t('stats.losses')],
          [fmtDuration(T.timeMs), t('stats.time')], [fmtNum(T.score / mins, 0), 'SPM'], [fmtNum(T.bestStreak), t('stats.bestStreak')], [fmtNum(T.objectives), t('stats.objectives')], [fmtNum(T.streaksUsed), t('stats.streaksUsed')]]))),
      hist.length ? h('div', { class: 'stats-mid' },
        h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, t('stats.lastMatches', { n: recent.length })), timeline(recent.map((m) => ({ up: m.kills, down: m.deaths, state: m.won === null ? 'draw' : m.won ? 'win' : 'loss', title: `${result(m)}, ${m.kills}/${m.deaths}/${m.assists}, ${MODE_BY_ID[m.modeId]?.name ?? m.modeId}, ${mapName(m.mapId)}` })), t('stats.lastMatches', { n: recent.length })),
          h('div', { class: 'legend' }, h('span', null, h('i', { class: 'c-ally' }), t('stats.kills')), h('span', null, h('i'), t('stats.deaths')), h('span', null, h('i', { class: 'c-good' }), t('stats.win')), h('span', null, h('i', { class: 'c-bad' }), t('stats.loss')))),
        h('section', { class: 'panel col' }, spark(kd, 'K/D'), spark(spm, 'SPM', (v) => v.toFixed(0)), spark(acc, t('stats.accuracy'), (v) => `${v.toFixed(0)}%`))) : h('div', { class: 'panel' }, none()),
      hist.length || weaponRows.length ? h('div', { class: 'grid fav' }, favWeapon && WEAPON_BY_ID[favWeapon[0]] ? h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, t('stats.favWeapon')), artImg('weapons', favWeapon[0]), h('b', null, WEAPON_BY_ID[favWeapon[0]]?.name)) : null,
        favMap ? h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, t('stats.favMap')), h('div', { class: 'fav-map' }, artImg('maps', favMap[0])), h('b', null, mapName(favMap[0]))) : null,
        weaponRows.length ? h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, t('stats.weapons')), h('table', { class: 'table guns' }, h('thead', null, h('tr', null, h('th', { colspan: 2 }, t('stats.weapon')), h('th', { colspan: 2 }, t('stats.kills')), h('th', { class: 'num' }, t('stats.accuracy')), h('th', { class: 'num' }, t('stats.headshots')))),
          h('tbody', null, weaponRows.map(([id, w]) => h('tr', null, h('td', { class: 'gun' }, artImg('weapons', id)), h('td', null, WEAPON_BY_ID[id]?.name ?? id), h('td', { class: 'num' }, fmtNum(w.kills)), h('td', { class: 'bar-cell' }, hbar(w.kills / topKills)), h('td', { class: 'num' }, pct(w.hits, w.shots)), h('td', { class: 'num' }, fmtNum(w.headshots))))))) : null) : null,
      hist.length ? h('div', { class: 'panel' }, more(t('stats.history'), false, null, h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', null, h('tr', null, [t('stats.date'), t('room.mode'), t('room.map'), t('stats.result'), 'K', 'D', 'A', 'SPM', 'XP'].map((x, i) => h('th', { class: i > 3 ? 'num' : '' }, x)))),
        h('tbody', null, [...hist].reverse().map((m) => h('tr', null, h('td', null, new Date(m.at).toLocaleString()), h('td', null, MODE_BY_ID[m.modeId]?.name ?? m.modeId), h('td', null, mapName(m.mapId)),
          h('td', null, result(m)), h('td', { class: 'num' }, m.kills), h('td', { class: 'num' }, m.deaths), h('td', { class: 'num' }, m.assists), h('td', { class: 'num' }, m.spm), h('td', { class: 'num' }, fmtNum(m.xp))))))))) : null,
      h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, t('stats.server'), tip(t('stats.serverNote'))), server),
      h('section', { class: 'panel col' }, separate(t('stats.unranked'), p.unranked, t('stats.unrankedNote')), separate(t('stats.training'), p.training, t('stats.trainingNote')))));
  return { el };
};
export default screen;
