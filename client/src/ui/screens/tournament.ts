/** Torneos privados: crear, inscribirse por enlace y seguir el cuadro. Los resultados los pone el servidor. */
import { h, copyText, fmtTime } from '../dom';
import { t } from '../../localization';
import { offlineNotice, onServerKnown, onlineAvailable, type ScreenFactory } from '../app';
import { badge, confirmDialog, emptyBlock, errorBlock, field, loadingBlock, panel, slider, textInput, toast, toggle } from '../components/kit';
import { choiceGrid, more, screenHead } from '../components/visual';
import { bracketScheme, modeScheme } from '../components/schemes';
import { icon } from '../icons';
import { apiErrorText } from '../components/social';
import { getProfile, getSocial, updateSocial } from '../../core/state';
import { api } from '../../net/api';
import { isOnlineConfigured, tournamentUrl } from '../../core/config';
import { MODE_BY_ID } from '@zf/shared/content/index';
import type { ModeId } from '@zf/shared/types/content';
import { DEFAULT_MAP_CATALOG } from '@zf/shared/room/catalog';
import { NO_SHOW_MS, TOURNAMENT_MAX_PLAYERS, TOURNAMENT_MIN_PLAYERS, TOURNAMENT_MODES } from '@zf/shared/room/tournament';
import type { Tournament, TournamentMatch, TournamentSlot } from '@zf/shared/room/tournament';

const REFRESH_MS = 5000;
const rulesFold = (): HTMLElement => h('section', { class: 'panel' }, more(t('tour.limitsTitle'), false, null, h('p', { class: 'muted' }, t('tour.limits'))));
const mapName = (id: string): string => DEFAULT_MAP_CATALOG.find((m) => m.id === id)?.name ?? id;

const screen: ScreenFactory = ({ route, router }) => {
  const code = (route.params.code ?? '').toUpperCase();
  const host = h('div', { class: 'col' });
  let current: Tournament | null = null;
  /** Diferencia con el reloj del servidor (plazos de incomparecencia). */
  let skew = 0;
  let shown = '';
  const me = (): { id: string; token: string } | null => getProfile().account;

  const show = (r: { tournament: Tournament; serverTime: number }): void => {
    current = r.tournament;
    skew = r.serverTime - Date.now();
    const known = getSocial().tournaments.filter((x) => x.code !== current!.code);
    if (getSocial().tournaments[0]?.code !== current.code) updateSocial({ tournaments: [{ code: current.code, name: current.name, at: Date.now() }, ...known].slice(0, 20) });
    draw();
  };
  const run = async (fn: () => Promise<{ tournament: Tournament; serverTime: number }>): Promise<void> => {
    try { show(await fn()); } catch (e) { toast(apiErrorText(e), 'error'); void load(); }
  };
  const load = async (): Promise<void> => {
    try { show(await api.getTournament(code)); } catch (e) { if (!current) host.replaceChildren(errorBlock(apiErrorText(e), () => void load())); }
  };

  const accountNotice = (): HTMLElement => h('div', { class: 'notice' }, t('tour.needAccount'), ' ', h('button', { class: 'btn small', onclick: () => router.navigate('/friends') }, t('profile.createAccount')));

  const index = (): HTMLElement[] => {
    const st = { name: `${getProfile().name || 'ZF'} Cup`, modeId: TOURNAMENT_MODES[0] as ModeId, maxPlayers: 8, play: true };
    let join = '';
    const recent = getSocial().tournaments;
    const pic = h('div', { class: 'tour-pic' }, bracketScheme(st.maxPlayers));
    return [
      panel(t('tour.create'), me() ? h('div', { class: 'tour-new' }, h('div', { class: 'col' },
        field(t('tour.name'), textInput(st.name, (v) => (st.name = v), { max: 32 })),
        choiceGrid<ModeId>({ label: t('room.mode'), value: st.modeId, cls: 'modes', onChange: (v) => (st.modeId = v), options: TOURNAMENT_MODES.map((m) => ({ id: m, label: MODE_BY_ID[m].name, title: MODE_BY_ID[m].description, art: modeScheme(m) })) }),
        field(t('room.maxPlayers'), slider(st.maxPlayers, TOURNAMENT_MIN_PLAYERS, TOURNAMENT_MAX_PLAYERS, 1, (v) => { st.maxPlayers = v; pic.replaceChildren(bracketScheme(v)); })),
        toggle(true, (v) => (st.play = v), t('tour.iPlay')),
        h('div', null, h('button', { class: 'btn primary', onclick: async () => {
          try { const r = await api.createTournament(me()!, { ...st, name: st.name.trim() }); router.navigate(`/tournament/${r.tournament.code}`); } catch (e) { toast(apiErrorText(e), 'error'); }
        } }, t('tour.createBtn')))), pic) : h('div', { class: 'tour-new' }, accountNotice(), pic)),
      panel(t('tour.open'), h('div', { class: 'row' }, textInput('', (v) => (join = v), { max: 200, placeholder: t('tour.codePlaceholder') }), h('button', { class: 'btn', onclick: () => {
        const c = /tournament\/([A-Za-z0-9]{4,10})/.exec(join)?.[1] ?? join.trim();
        if (/^[A-Za-z0-9]{4,10}$/.test(c)) router.navigate(`/tournament/${c.toUpperCase()}`); else toast(t('play.invalidCode'), 'error');
      } }, t('tour.openBtn'))),
      recent.length ? h('div', { class: 'maplist' }, recent.map((x) => h('button', { class: 'chip', onclick: () => router.navigate(`/tournament/${x.code}`) }, `${x.name} · ${x.code}`))) : null),
      rulesFold(),
    ];
  };

  const enter = async (m: TournamentMatch): Promise<void> => {
    try { const r = await api.tournamentRoom(me()!, code, m.id); router.navigate(`/room/${r.roomCode}`); } catch (e) { toast(apiErrorText(e), 'error'); void load(); }
  };

  const matchCard = (x: Tournament, m: TournamentMatch): HTMLElement => {
    const id = me()?.id;
    const nameOf = (s: TournamentSlot): string => (s.state === 'player' ? x.players.find((p) => p.id === s.id)?.name ?? '?' : t(s.state === 'pending' ? 'tour.pending' : 'tour.empty'));
    const mine = m.slots.some((s) => s.state === 'player' && s.id === id);
    const inside = !!id && (x.ownerId === id || x.players.some((p) => p.id === id));
    const waitMs = m.readyAt === null ? 0 : m.readyAt + NO_SHOW_MS - (Date.now() + skew);
    return h('div', { class: `tour-match st-${m.status}${mine ? ' mine' : ''}`, 'data-match': m.id },
      m.slots.map((s, i) => h('div', { class: `slot${s.state === 'player' && s.id === m.winnerId ? ' win' : ''}${s.state === 'player' ? '' : ' muted'}` }, h('span', null, s.state === 'player' && s.id === m.winnerId ? icon('check', 13) : null, nameOf(s)), h('span', { class: 'mono' }, m.scores ? m.scores[i] : ''))),
      h('div', { class: 'muted' }, mapName(m.mapId), m.reason && m.reason !== 'played' ? ` · ${t(`tour.reason.${m.reason}`)}` : '', m.status === 'ready' && m.draws ? ` · ${t('tour.draws', { n: m.draws })}` : ''),
      m.status === 'ready' && x.status === 'running' ? h('div', { class: 'row' },
        inside ? h('button', { class: `btn small${mine ? ' primary' : ''}`, onclick: () => void enter(m) }, t(mine ? 'tour.playMatch' : 'room.watch')) : null,
        x.ownerId === id ? (waitMs > 0 ? h('span', { class: 'mono muted' }, t('tour.noShowIn', { t: fmtTime(waitMs) }))
          : m.slots.map((s) => (s.state === 'player' ? h('button', { class: 'btn small ghost', onclick: async () => {
            if (await confirmDialog(t('tour.walkover'), t('tour.walkoverConfirm', { name: nameOf(s) }), { danger: true })) await run(() => api.tournamentWalkover(me()!, code, m.id, s.id));
          } }, t('tour.giveWin', { name: nameOf(s) })) : null))) : null) : null);
  };

  const draw = (): void => {
    const x = current;
    if (!x) return;
    const a = me();
    const isOwner = a?.id === x.ownerId;
    const mine = x.players.find((p) => p.id === a?.id);
    // Sin cambios no se repinta (conserva el foco); los plazos solo los ve el organizador.
    const sig = JSON.stringify([x, a?.id, isOwner && x.status === 'running' ? Math.floor(Date.now() / REFRESH_MS) : 0]);
    if (sig === shown) return;
    shown = sig;
    const action = (k: 'join' | 'leave' | 'start' | 'cancel', cls: string, label: string, confirm?: string): HTMLElement => h('button', { class: `btn ${cls}`, onclick: async () => {
      if (!confirm || (await confirmDialog(label, confirm, { danger: true }))) await run(() => api.tournamentAction(a!, code, k));
    } }, label);
    const champion = x.players.find((p) => p.id === x.championId);
    host.replaceChildren(
      panel(null,
        h('div', { class: 'row between' }, h('div', null, h('h2', null, x.name), h('div', { class: 'muted' }, `${MODE_BY_ID[x.modeId]?.name ?? x.modeId} · ${t('tour.by', { name: x.ownerName })} · `, badge(t(`tour.st.${x.status}`), x.status === 'running' ? 'green' : ''))),
          h('div', { class: 'row' }, h('span', { class: 'code-big' }, x.code), h('button', { class: 'btn', onclick: async () => toast(t((await copyText(tournamentUrl(x.code))) ? 'common.copied' : 'common.copyFailed')) }, t('tour.copyLink')))),
        champion ? h('div', { class: 'winner-banner win' }, icon('crown', 44), ' ', t('tour.champion', { name: champion.name })) : x.status === 'finished' ? h('p', null, t('tour.noChampion')) : null,
        !a ? accountNotice() : h('div', { class: 'row' },
          x.status === 'open' && !mine ? action('join', 'primary', t('tour.join')) : null,
          x.status === 'open' && isOwner ? h('button', { class: 'btn primary', disabled: x.players.length < TOURNAMENT_MIN_PLAYERS, onclick: () => void run(() => api.tournamentAction(a, code, 'start')) }, t('tour.start')) : null,
          mine && !mine.out && (x.status === 'open' || x.status === 'running') ? action('leave', 'ghost', t('tour.leave'), x.status === 'running' ? t('tour.leaveConfirm') : undefined) : null,
          isOwner && (x.status === 'open' || x.status === 'running') ? action('cancel', 'danger ghost', t('tour.cancel'), t('tour.cancelConfirm')) : null)),
      panel(t('tour.players', { n: x.players.length, max: x.maxPlayers }), x.players.length ? h('div', { class: 'maplist' }, x.players.map((p) => h('span', { class: `badge${p.out ? ' red' : p.id === a?.id ? ' green' : ''}` }, p.name + (p.out ? ` · ${t('tour.out')}` : '')))) : emptyBlock(t('tour.noPlayers'))),
      x.matches.length ? panel(t('tour.bracket'), h('div', { class: 'bracket' }, Array.from({ length: x.rounds }, (_, r) => h('div', { class: 'round' }, h('h4', null, r === x.rounds - 1 ? t('tour.final') : t('tour.round', { n: r + 1 })), x.matches.filter((m) => m.round === r).map((m) => matchCard(x, m)))))) : h('span'),
      rulesFold());
  };

  let timer: ReturnType<typeof setInterval> | null = null;
  const first = (): void => {
    if (!code && onlineAvailable()) host.replaceChildren(...index());
    else if (!code || !isOnlineConfigured()) host.replaceChildren(offlineNotice() ?? '', h('div', { class: 'panel tour-pic lone' }, bracketScheme(8)), rulesFold());
  };
  first();
  const off = code ? null : onServerKnown(first);
  if (code && isOnlineConfigured()) {
    // Con un enlace directo la comprobación del servidor puede no haber terminado: se pregunta igualmente.
    host.replaceChildren(loadingBlock());
    void load();
    timer = setInterval(() => { if (!document.hidden && current?.status !== 'finished' && current?.status !== 'cancelled') void load(); }, REFRESH_MS);
  }
  return {
    el: h('div', null, screenHead(t('tour.title'), () => router.navigate(code ? '/tournament' : '/play'), code ? { sub: h('span', { class: 'mono' }, code) } : {}), host),
    dispose() { off?.(); if (timer) clearInterval(timer); },
  };
};
export default screen;
