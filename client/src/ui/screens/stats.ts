import { h, fmtNum, fmtDuration, pct, ratio } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { panel, emptyBlock, errorBlock, loadingBlock } from '../components/kit';
import { api, ApiError } from '../../net/api';
import { isOnlineConfigured } from '../../core/config';
import { MODE_BY_ID, WEAPON_BY_ID } from '@zf/shared/content/index';
import { getProfile } from '../../core/state';
import type { MatchSummary } from '../../progression/model';
import { listMaps } from '../../core/maps';

export function drawLineChart(canvas: HTMLCanvasElement, values: number[], color: string, label: string): void {
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const w = canvas.clientWidth || 300, hgt = canvas.clientHeight || 150;
  canvas.width = w * dpr; canvas.height = hgt * dpr;
  const g = canvas.getContext('2d'); if (!g) return;
  g.scale(dpr, dpr); g.clearRect(0, 0, w, hgt);
  g.fillStyle = '#8a939e'; g.font = '11px monospace'; g.fillText(label, 8, 14);
  if (values.length === 0) return;
  const max = Math.max(...values, 0.0001), min = Math.min(0, ...values);
  const X = (i: number): number => 10 + (values.length === 1 ? (w - 20) / 2 : (i / (values.length - 1)) * (w - 20));
  const Y = (v: number): number => hgt - 14 - ((v - min) / (max - min || 1)) * (hgt - 36);
  g.strokeStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.moveTo(10, Y(0)); g.lineTo(w - 10, Y(0)); g.stroke();
  g.strokeStyle = color; g.lineWidth = 2; g.beginPath();
  values.forEach((v, i) => (i === 0 ? g.moveTo(X(i), Y(v)) : g.lineTo(X(i), Y(v)))); g.stroke();
  g.fillStyle = color; values.forEach((v, i) => { g.beginPath(); g.arc(X(i), Y(v), 2.5, 0, 7); g.fill(); });
  g.fillStyle = '#e6e4df'; g.fillText(max.toFixed(max < 10 ? 2 : 0), w - 44, 14);
}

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
  const c1 = h('canvas', { class: 'chart' }), c2 = h('canvas', { class: 'chart' }), c3 = h('canvas', { class: 'chart' });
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
        h('p', { class: 'muted' }, t('stats.serverNote')),
        h('div', { class: 'kv' },
          kv(t('common.lvl'), `${sp.prestige ? `P${sp.prestige} ` : ''}${sp.level}`), kv('XP', fmtNum(sp.xp)), kv(t('stats.matches'), fmtNum(n('matches'))), kv(t('stats.wins'), fmtNum(n('wins'))),
          kv(t('stats.kills'), fmtNum(n('kills'))), kv(t('stats.deaths'), fmtNum(n('deaths'))), kv('K/D', ratio(n('kills'), n('deaths'))), kv(t('stats.accuracy'), pct(n('hits'), n('shots')))),
        matches.length ? h('table', { class: 'table server-matches' }, h('thead', null, h('tr', null, [t('stats.date'), t('room.mode'), t('room.map'), t('stats.result'), 'K', 'D', 'A', 'XP', ''].map((x, i) => h('th', { class: i > 3 && i < 8 ? 'num' : '' }, x)))),
          h('tbody', null, matches.map((m) => h('tr', null, h('td', null, new Date(m.endedAt).toLocaleString()), h('td', null, MODE_BY_ID[m.modeId]?.name ?? m.modeId), h('td', null, maps.find((x) => x.id === m.mapId)?.name ?? m.mapId), h('td', null, m.won ? t('stats.win') : '—'),
            h('td', { class: 'num' }, m.kills), h('td', { class: 'num' }, m.deaths), h('td', { class: 'num' }, m.assists), h('td', { class: 'num' }, fmtNum(m.xp)), h('td', { class: 'muted' }, m.ranked ? '' : t('stats.unrankedTag')))))) : emptyBlock(t('stats.noMatches')));
    } catch (e) { server.replaceChildren(errorBlock(t(e instanceof ApiError ? e.messageKey : 'err.generic'), () => void loadServer())); }
  };
  void loadServer();
  const weaponRows = Object.entries(p.weaponTotals).sort((a, b) => b[1].kills - a[1].kills);
  const el = h('div', null,
    h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.stats'))),
    h('div', { class: 'col' },
      panel(t('stats.overview'), h('div', { class: 'kv' },
        kv(t('stats.matches'), fmtNum(T.matches)), kv(t('stats.time'), fmtDuration(T.timeMs)), kv(t('stats.wins'), fmtNum(T.wins)), kv(t('stats.losses'), fmtNum(T.losses)),
        kv(t('stats.winPct'), pct(T.wins, T.matches)), kv(t('stats.kills'), fmtNum(T.kills)), kv(t('stats.deaths'), fmtNum(T.deaths)), kv(t('stats.assists'), fmtNum(T.assists)),
        kv('K/D', ratio(T.kills, T.deaths)), kv(t('stats.accuracy'), pct(T.hits, T.shots)), kv(t('stats.headshots'), fmtNum(T.headshots)), kv(t('stats.bestStreak'), fmtNum(T.bestStreak)),
        kv('SPM', fmtNum(T.score / mins, 0)), kv(t('stats.objectives'), fmtNum(T.objectives)), kv(t('stats.streaksUsed'), fmtNum(T.streaksUsed)),
        kv(t('stats.favWeapon'), favWeapon ? WEAPON_BY_ID[favWeapon[0]]?.name ?? favWeapon[0] : '—'),
        kv(t('stats.favMap'), favMap ? maps.find((m) => m.id === favMap[0])?.name ?? favMap[0] : '—'))),
      hist.length ? h('div', { class: 'grid cols-3' }, c1, c2, c3) : panel(null, emptyBlock(t('stats.noMatches'))),
      panel(t('stats.weapons'), weaponRows.length ? h('table', { class: 'table' }, h('thead', null, h('tr', null, [t('stats.weapon'), t('stats.kills'), t('stats.accuracy'), t('stats.headshots')].map((x, i) => h('th', { class: i ? 'num' : '' }, x)))),
        h('tbody', null, weaponRows.map(([id, w]) => h('tr', null, h('td', null, WEAPON_BY_ID[id]?.name ?? id), h('td', { class: 'num' }, fmtNum(w.kills)), h('td', { class: 'num' }, pct(w.hits, w.shots)), h('td', { class: 'num' }, fmtNum(w.headshots)))))) : emptyBlock(t('stats.noMatches'))),
      panel(t('stats.history'), hist.length ? h('table', { class: 'table' }, h('thead', null, h('tr', null, [t('stats.date'), t('room.mode'), t('room.map'), t('stats.result'), 'K', 'D', 'A', 'SPM', 'XP'].map((x, i) => h('th', { class: i > 3 ? 'num' : '' }, x)))),
        h('tbody', null, [...hist].reverse().map((m) => h('tr', null, h('td', null, new Date(m.at).toLocaleString()), h('td', null, MODE_BY_ID[m.modeId]?.name ?? m.modeId), h('td', null, maps.find((x) => x.id === m.mapId)?.name ?? m.mapId),
          h('td', null, m.won === null ? t('stats.draw') : m.won ? t('stats.win') : t('stats.loss')), h('td', { class: 'num' }, m.kills), h('td', { class: 'num' }, m.deaths), h('td', { class: 'num' }, m.assists), h('td', { class: 'num' }, m.spm), h('td', { class: 'num' }, fmtNum(m.xp)))))) : emptyBlock(t('stats.noMatches'))),
      panel(t('stats.server'), server),
      panel(t('stats.unranked'), h('div', { class: 'mono muted' }, `${t('stats.matches')}: ${p.unranked.matches} · ${t('stats.kills')}: ${p.unranked.kills} · ${t('stats.deaths')}: ${p.unranked.deaths} · ${fmtDuration(p.unranked.timeMs)} — ${t('stats.unrankedNote')}`)),
      panel(t('stats.training'), h('div', { class: 'mono muted' }, `${t('stats.matches')}: ${p.training.matches} · ${t('stats.kills')}: ${p.training.kills} · ${t('stats.deaths')}: ${p.training.deaths} · ${fmtDuration(p.training.timeMs)} — ${t('stats.trainingNote')}`))));
  requestAnimationFrame(() => { if (hist.length) { drawLineChart(c1, kd, '#3cc8e6', 'K/D'); drawLineChart(c2, spm, '#f0a020', 'SPM'); drawLineChart(c3, acc, '#5fd18a', t('stats.accuracy') + ' %'); } });
  return { el };
};
export default screen;
