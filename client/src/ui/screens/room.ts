import { h, copyText } from '../dom';
import { t } from '../../localization';
import { ensureName, type ScreenFactory } from '../app';
import { api, ApiError } from '../../net/api';
import { badge, confirmDialog, emptyBlock, errorBlock, loadingBlock, modal, panel, promptDialog, select, sfx, toast, toggle } from '../components/kit';
import { draftFromRules, resolveDraft, rulesEditor } from '../components/rulesEditor';
import { listMaps, type MapInfoLite } from '../../core/maps';
import { hasRealLauncher, services, type ChatMessage, type RoomSession } from '../../core/services';
import { isMockMode, inviteUrl } from '../../core/config';
import { lobbyPlayer } from '../../net/active';
import { callingCard, canStartVote, openPlayersDialog, openVoiceDialog, openVoteDialog, pollCounts, voteLabel } from '../components/social';
import { mockRoomService } from '../../core/mockRoom';
import { activeClass, addRecent, allClassesForPicker, getAdminToken, getProfile, getSocial, isMuted, levelInfo, updatePrefs, weaponLevels } from '../../core/state';
import { MODE_BY_ID, BOT_DIFFICULTIES, DEFAULT_COSMETICS } from '@zf/shared/content/index';
import type { BotDifficulty } from '@zf/shared/types/content';
import type { ErrorCode, LobbyPlayer, LobbyState } from '@zf/shared/protocol/lobby';
import { emblemSvg, icon } from '../icons';
import { MAX_CHAT_LEN, MAX_PASSWORD_LEN, SPECTATOR_TEAM, TEAM_NONE } from '@zf/shared/constants/index';
import { showEndOfMatch } from '../overlays/endOfMatch';
import { launchEnterMatch } from '../launch';
import { artImg } from '../components/art';
import { keepFocus, mapChoices, modeChoices, more, screenHead, tip } from '../components/visual';
import { briefing } from './play';
import { loadoutStrip } from './classes';

function errText(code: string): string { return t(`err.${code}`) === `err.${code}` ? t('err.generic') : t(`err.${code}`); }

async function connect(code: string, password?: string, spectate = false): Promise<RoomSession> {
  const svc = services.room ?? (isMockMode() ? mockRoomService : null);
  if (!svc) throw Object.assign(new Error('no room service'), { code: 'unavailable' });
  const p = getProfile();
  const loadout = activeClass();
  const req = {
    name: p.name, level: levelInfo().level, prestige: p.prestige, cosmetics: p.cosmetics ?? DEFAULT_COSMETICS, loadout, weaponLevels: weaponLevels(),
  } as Parameters<typeof svc.connect>[1];
  if (spectate) req.spectate = true;
  if (getSocial().hidePresence) req.hidePresence = true;
  if (password) req.password = password;
  const admin = getAdminToken(code);
  if (admin) req.adminToken = admin;
  if (p.account) { req.profileId = p.account.id; req.profileToken = p.account.token; }
  return svc.connect(code.toUpperCase(), req);
}

const screen: ScreenFactory = async ({ route, router }) => {
  const code = (route.params.code ?? '').toUpperCase();
  const host = h('div');
  const unsubs: Array<() => void> = [];
  let session: RoomSession | null = null;
  let disposed = false;
  let spectate = route.query.spectate === '1';
  const home = (): void => router.navigate('/play');
  const head = (title: string): HTMLElement => screenHead(title, home, { sub: h('span', { class: 'mono' }, code) });
  const fail = (msg: string, retry?: () => void): void => { host.replaceChildren(head(t('room.title')), errorBlock(msg, retry)); };
  /** Partida en curso cerrada a jugadores: queda la opción de mirar. */
  const failLocked = (password?: string): void => {
    fail(errText('in_progress_locked'));
    host.append(h('div', { class: 'row', style: 'justify-content:center' }, h('button', { class: 'btn primary', onclick: () => { spectate = true; void start(password); } }, t('room.watch'))));
  };

  const askPassword = (error?: string): Promise<string | null> => promptDialog(t('room.passwordNeeded'), t('room.password'), { password: true, max: MAX_PASSWORD_LEN, error });

  async function start(password?: string): Promise<void> {
    host.replaceChildren(head(t('room.title')), loadingBlock(t('room.connecting')));
    // 1) ¿existe la sala?
    let needsPassword = false;
    if (!isMockMode()) {
      try {
        const info = await api.getRoom(code);
        if (info.exists === false) return fail(errText('room_not_found'));
        if (info.players >= info.maxPlayers && !getAdminToken(code)) return fail(errText('room_full'));
        needsPassword = info.hasPassword && !getAdminToken(code);
      } catch (e) { return fail(t(e instanceof ApiError ? e.messageKey : 'err.generic'), () => void start(password)); }
    }
    if (!(await ensureName())) return home();
    if (needsPassword && password === undefined) {
      const pw = await askPassword();
      if (pw === null) return home();
      return start(pw);
    }
    try {
      session = await connect(code, password, spectate);
      if (disposed) { session.leave(); return; }
      updatePrefs({ lastRoom: code });
      mountLobby(session);
    } catch (e) {
      const c = (e as { code?: string }).code;
      if (c === 'unavailable') return fail(t('room.noService'));
      if (c === 'bad_password' || c === 'password_required') { const pw = await askPassword(errText(c)); return pw === null ? home() : start(pw); }
      if (c === 'in_progress_locked') return failLocked(password);
      fail(c ? errText(c) : t('err.generic'), () => void start(password));
    }
  }

  function mountLobby(s: RoomSession): void {
    const maps: MapInfoLite[] = mapsCache;
    let lobby: LobbyState = s.lobby;
    const chatLog = h('div', { class: 'chat-log', 'aria-live': 'polite' });
    const chatInput = h('input', { type: 'text', maxlength: MAX_CHAT_LEN, placeholder: t('chat.placeholder'), 'data-key': 'chat' });
    /** Lo desplegado por el usuario sobrevive a cada actualización de la sala. */
    const open = new Set<string>();
    const fold = (id: string, label: string, ...c: HTMLElement[]): HTMLElement => more(label, open.has(id), (v) => { if (v) open.add(id); else open.delete(id); }, ...c);
    let channel: 'lobby' | 'team' = 'lobby';
    const chanSel = select<'lobby' | 'team'>('lobby', [['lobby', t('chat.all')], ['team', t('chat.team')]], (v) => (channel = v));
    const addChat = (m: ChatMessage): void => {
      if (m.channel !== 'system' && isMuted(m.name, lobbyPlayer(m.name)?.profileId)) return;
      chatLog.appendChild(h('div', { class: `l ${m.channel === 'team' ? 'team' : m.channel === 'system' ? 'sys' : ''}` }, m.channel === 'system' ? m.text : [h('b', null, m.name + ': '), m.text]));
      chatLog.scrollTop = chatLog.scrollHeight;
    };
    const sendChat = (): void => { const v = chatInput.value.trim(); if (!v) return; s.chat(v.slice(0, MAX_CHAT_LEN), channel); chatInput.value = ''; };
    chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); e.stopPropagation(); });
    let qrOn = false;
    const qrBox = h('div');

    const body = h('div');
    const isHost = (): boolean => lobby.hostId === s.you;
    const me = (): LobbyPlayer | undefined => lobby.players.find((p) => p.id === s.you);

    const playerRow = (p: LobbyPlayer): HTMLElement => {
      const mine = p.id === s.you;
      const ctrl: HTMLElement[] = [];
      if (isHost() && !mine) {
        if (p.bot) ctrl.push(select<BotDifficulty>(p.botDifficulty ?? 'normal', BOT_DIFFICULTIES.map((d) => [d, t(`diff.${d}`)] as [BotDifficulty, string]), (d) => s.hostAction({ a: 'bot_difficulty', id: p.id, difficulty: d })));
        if (!p.bot) ctrl.push(h('button', { class: 'btn small', title: t('lobby.transfer'), 'aria-label': t('lobby.transfer'), onclick: () => s.hostAction({ a: 'transfer', id: p.id }) }, icon('crown', 14)));
        if (MODE_BY_ID[lobby.settings.modeId]?.teams) ctrl.push(h('button', { class: 'btn small', title: t('lobby.moveTeam'), 'aria-label': t('lobby.moveTeam'), onclick: () => s.hostAction({ a: 'move_team', id: p.id, team: p.team === 0 ? 1 : 0 }) }, icon('swap', 14)));
        ctrl.push(h('button', { class: 'btn small danger', title: p.bot ? t('lobby.removeBot') : t('lobby.kick'), 'aria-label': p.bot ? t('lobby.removeBot') : t('lobby.kick'), onclick: () => void (p.bot ? s.hostAction({ a: 'remove_bot', id: p.id }) : confirmDialog(t('lobby.kick'), t('lobby.kickConfirm', { name: p.name }), { danger: true }).then((ok) => { if (ok) s.hostAction({ a: 'kick', id: p.id }); })) }, icon('close', 14)));
      }
      if (!mine && !p.bot) ctrl.push(h('button', { class: 'btn small ghost', title: t('social.playerActions'), 'aria-label': t('social.playerActions'), onclick: () => void openPlayersDialog(s) }, icon('dots', 14)));
      return h('div', { class: `player${mine ? ' me' : ''}${p.connected ? '' : ' off'}` },
        emblemSvg(p.cosmetics.emblem, 20),
        h('div', null, p.host ? icon('crown', 13) : null, ' ', p.name, ' ', p.bot ? badge(`BOT · ${t(`diff.${p.botDifficulty ?? 'normal'}`)}`) : null, !p.connected ? badge(t('lobby.disconnected'), 'red') : null, h('div', null, callingCard(p.cosmetics))),
        h('div', { class: 'row' }, h('span', { class: 'lvl', title: p.verifiedLevel !== undefined ? t('lobby.verified', { n: p.verifiedLevel }) : t('lobby.unverified') }, `${p.prestige ? 'P' + p.prestige + ' ' : ''}${p.level}`), h('span', { class: p.ready ? 'ready' : 'notready', title: p.ready ? t('lobby.ready') : t('lobby.waiting') }, p.ready ? [icon('check', 13), ' ', t('lobby.ready')] : icon('clock', 13)), p.bot ? null : h('span', { class: 'mono muted' }, `${p.ping}ms`)),
        ctrl.length ? h('div', { class: 'row ctrl' }, ctrl) : null);
    };

    /** Pasar a espectador / volver a jugar. El servidor solo lo admite en el lobby. */
    const observeRow = (myP: LobbyPlayer | undefined, teams: boolean): HTMLElement | null => {
      if (!myP || lobby.phase !== 'lobby' || lobby.tournament) return null;
      if (myP.team !== SPECTATOR_TEAM) {
        if (lobby.teamsLocked && !isHost()) return null;
        return h('div', { class: 'row' }, h('button', { class: 'btn small', title: t('lobby.observeHint'), onclick: () => s.setTeam(SPECTATOR_TEAM) }, t('lobby.observe')));
      }
      return h('div', { class: 'row' }, h('span', { class: 'muted' }, t('lobby.observing')),
        // Por equipos se vuelve con el botón «Unirse» de cada columna.
        teams ? null : h('button', { class: 'btn small', onclick: () => s.setTeam(TEAM_NONE) }, t('lobby.playAgain')));
    };

    const render = (): void => {
      const mode = MODE_BY_ID[lobby.settings.modeId];
      const hostMode = isHost();
      const myP = me();
      const teams = mode?.teams ?? true;
      const col = (team: number, label: string, cls: string): HTMLElement => {
        const list = lobby.players.filter((p) => p.team === team);
        return h('div', { class: `team-col ${cls}` }, h('h4', null, h('span', null, label), h('span', null, `${list.length}`)),
          list.map(playerRow),
          !lobby.teamsLocked && !lobby.tournament && myP && myP.team !== team ? h('button', { class: 'btn small', onclick: () => s.setTeam(team) }, t('lobby.joinTeam')) : null);
      };
      const spectators = lobby.players.filter((p) => p.team === SPECTATOR_TEAM);
      const cd = lobby.countdownEndsAt ? Math.max(0, Math.ceil((lobby.countdownEndsAt - Date.now()) / 1000)) : null;
      const draft = draftFromRules(lobby.settings.modeId, lobby.settings.rules, lobby.settings.mutators);
      const hostBar = hostMode ? panel(t('lobby.hostControls'), h('div', { class: 'row' },
        h('button', { class: 'btn primary', disabled: lobby.phase !== 'lobby', title: lobby.phase === 'ended' ? t('lobby.startWait') : '', onclick: () => s.hostAction({ a: 'start' }) }, t('lobby.start')),
        lobby.phase === 'countdown' ? h('button', { class: 'btn', onclick: () => s.hostAction({ a: 'pause_countdown', paused: !lobby.countdownPaused }) }, lobby.countdownPaused ? t('lobby.resume') : t('lobby.pause')) : null,
        h('button', { class: 'btn', onclick: () => s.hostAction({ a: 'add_bot' }) }, icon('bot', 15), t('lobby.addBot')),
        h('button', { class: 'btn', onclick: () => s.hostAction({ a: 'balance' }) }, t('lobby.balance')),
        h('button', { class: 'btn', onclick: () => s.hostAction({ a: 'lock_teams', locked: !lobby.teamsLocked }) }, lobby.teamsLocked ? t('lobby.unlockTeams') : t('lobby.lockTeams')),
        h('button', { class: 'btn', onclick: () => s.hostAction({ a: 'visibility', isPublic: !lobby.settings.isPublic }) }, lobby.settings.isPublic ? t('lobby.makePrivate') : t('lobby.makePublic')),
        h('button', { class: 'btn', onclick: async () => { const pw = await promptDialog(t('lobby.setPassword'), t('room.password'), { max: MAX_PASSWORD_LEN, placeholder: t('lobby.emptyRemoves') }); if (pw !== null) s.hostAction({ a: 'password', password: pw || null }); } }, lobby.hasPassword ? t('lobby.changePassword') : t('lobby.setPassword')),
        h('select', { onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value as BotDifficulty; if (v) s.hostAction({ a: 'bot_difficulty', id: 'all', difficulty: v }); } }, h('option', { value: '' }, t('lobby.allBotsDiff')), BOT_DIFFICULTIES.map((d) => h('option', { value: d }, t(`diff.${d}`)))),
        lobby.phase === 'playing' ? h('button', { class: 'btn danger', onclick: async () => { if (await confirmDialog(t('host.end'), t('host.endConfirm'), { danger: true })) s.hostAction({ a: 'end_match' }); } }, t('host.end')) : null,
        lobby.phase === 'playing' || lobby.phase === 'ended' ? h('button', { class: 'btn', onclick: async () => { if (lobby.phase !== 'playing' || (await confirmDialog(t('host.restart'), t('host.restartConfirm'), { danger: true }))) s.hostAction({ a: 'restart' }); } }, t('lobby.restart')) : null,
        h('button', { class: 'btn danger', onclick: async () => { if (await confirmDialog(t('lobby.close'), t('lobby.closeConfirm'), { danger: true })) s.hostAction({ a: 'close' }); } }, t('lobby.close')))) : null;

      const vote = lobby.vote ? panel(t('lobby.vote.title', { kind: voteLabel(lobby.vote) }), lobby.vote.kind === 'next_map' ? null : h('p', { class: 'muted' }, t('vote.need', { n: pollCounts(lobby).need, by: lobby.players.find((p) => p.id === lobby.vote?.by)?.name ?? '?' })), h('div', { class: 'vote' }, lobby.vote.options.map((o, i) => {
        const count = Object.values(lobby.vote?.ballots ?? {}).filter((b) => b === i).length;
        const label = maps.find((m) => m.id === o)?.name ?? (MODE_BY_ID[o as keyof typeof MODE_BY_ID]?.name ?? (o === 'yes' ? t('common.yes') : o === 'no' ? t('common.no') : o));
        return h('button', { class: `btn${lobby.vote?.ballots[s.you] === i ? ' mine' : ''}`, 'data-key': `v${i}`, onclick: () => { sfx('ui_click'); s.vote(i); } }, maps.some((m) => m.id === o) ? artImg('maps', o) : null, `${label} (${count})`);
      }))) : null;

      const tour = lobby.tournament;
      const tourPanel = tour ? panel(t('tour.matchOf', { name: tour.name }), h('div', { class: 'tour-vs' }, tour.players[0], h('span', { class: 'muted' }, ' vs '), tour.players[1]),
        tour.winner ? h('p', { class: 'muted' }, t('tour.roomWinner', { name: tour.winner })) : tip(t('tour.roomHint')),
        h('div', null, h('button', { class: `btn${tour.winner ? ' primary' : ''}`, onclick: () => router.navigate(`/tournament/${tour.code}`) }, t('tour.backToBracket')))) : null;

      const classOpts = allClassesForPicker();
      const classSel = select(activeClass().id, classOpts.map((c) => [c.id, c.name] as [string, string]), (id) => {
        updatePrefs({ activeClass: id }); s.setLoadout(activeClass()); toast(t('lobby.classSet'), 'success');
      });

      keepFocus(body, () => body.replaceChildren(h('div', { class: 'lobby' },
        h('div', { class: 'col' },
          panel(null, h('div', { class: 'row between' },
            h('div', null, h('div', { class: 'muted' }, lobby.settings.name), h('div', { class: 'code-big' }, lobby.code)),
            h('div', { class: 'row' },
              h('span', { class: 'mono muted' }, `${t(`phase.${lobby.phase}`)} · ${t(`link.${s.connectionState()}`)} · ${s.ping()}ms`),
              h('button', { class: 'btn', onclick: async () => { toast(t((await copyText(inviteUrl(lobby.code))) ? 'common.copied' : 'common.copyFailed')); } }, icon('link', 14), ' ', t('lobby.copyLink')),
              h('button', { class: 'btn', onclick: () => { qrOn = !qrOn; void renderQr(); } }, 'QR'))),
            qrBox,
            lobby.phase === 'countdown' ? h('div', { class: 'countdown' }, lobby.countdownPaused ? t('lobby.paused') : String(cd ?? '')) : null),
          tourPanel,
          vote,
          panel(t('lobby.players', { n: lobby.players.length, max: lobby.settings.maxPlayers }),
            h('div', { class: `teams${teams ? '' : ' ffa'}` }, teams ? [col(0, t('lobby.teamA'), 't0'), col(1, t('lobby.teamB'), 't1')] : [h('div', { class: 'team-col' }, lobby.players.filter((p) => p.team !== SPECTATOR_TEAM).map(playerRow))]),
            spectators.length ? h('div', null, h('h4', { class: 'muted' }, t('lobby.spectators')), spectators.map(playerRow)) : null,
            observeRow(myP, teams),
            h('div', { class: 'row', style: 'margin-top:12px' },
              h('button', { class: `btn big ${myP?.ready ? '' : 'primary'}`, onclick: () => s.setReady(!myP?.ready) }, myP?.ready ? t('lobby.notReady') : t('lobby.imReady')),
              canStartVote(s) ? h('button', { class: 'btn', onclick: () => void openVoteDialog(s) }, t('vote.propose')) : null,
              s.sendRtc && !s.offline ? h('button', { class: 'btn', onclick: () => void openVoiceDialog(s) }, t('voice.title')) : null,
              h('button', { class: 'btn danger ghost', style: 'margin-left:auto', onclick: () => { s.leave(); home(); } }, t('lobby.leave')))),
          panel(t('lobby.class'), h('div', { class: 'my-class' }, loadoutStrip(activeClass()),
            h('div', { class: 'col' }, h('label', { class: 'field' }, h('span', { class: 'field-label' }, t('lobby.chosen')), classSel), h('button', { class: 'btn', onclick: () => void openClassEditor(s) }, t('lobby.editClass'))))),
          hostBar,
          panel(t('room.rules') + (hostMode ? '' : ` (${t('lobby.readOnly')})`),
            rulesEditor(draft, (_d, rules) => { s.hostAction({ a: 'settings', settings: { mutators: _d.mutators, rules } }); }, { readOnly: !hostMode, open }))),
        h('div', { class: 'col' },
          h('section', { class: 'panel col' }, briefing(lobby.settings.mapId, maps.find((m) => m.id === lobby.settings.mapId)?.name ?? lobby.settings.mapId, lobby.settings.modeId),
            hostMode ? fold('map', t('lobby.changeMap'), mapChoices(maps, lobby.settings.mapId, (id) => s.hostAction({ a: 'settings', settings: { mapId: id } }))) : null,
            hostMode ? fold('mode', t('lobby.changeMode'), modeChoices(lobby.settings.modeId, (m) => s.hostAction({ a: 'settings', settings: { modeId: m, mutators: [], rules: resolveDraft({ modeId: m, overrides: { botCount: lobby.settings.rules.botCount }, mutators: [], hardcore: false }) } }))) : null),
          panel(t('chat.title'), h('div', { class: 'chat' }, chatLog, h('div', { class: 'chat-in' }, chanSel, chatInput, h('button', { class: 'btn', 'aria-label': t('chat.send'), title: t('chat.send'), onclick: sendChat }, icon('send', 16)))))))));
      void renderQr();
    };

    async function renderQr(): Promise<void> {
      qrBox.replaceChildren();
      if (!qrOn) return;
      try {
        const QR = (await import('qrcode')).default;
        const url = await QR.toDataURL(inviteUrl(lobby.code), { margin: 1, width: 176 });
        qrBox.replaceChildren(h('div', { class: 'qr' }, h('img', { src: url, alt: 'QR' })));
      } catch { qrBox.replaceChildren(emptyBlock(t('err.generic'))); }
    }

    host.replaceChildren(head(lobby.settings.name || t('room.title')), body);
    render();
    const tick = setInterval(() => { if (lobby.phase === 'countdown') render(); }, 1000);
    unsubs.push(() => clearInterval(tick));
    // Jugadores recientes: los que ya estaban y los que van entrando.
    const seen = new Set<number>([s.you]);
    const noteRecent = (): void => {
      for (const p of lobby.players) {
        if (p.bot || seen.has(p.id)) continue;
        seen.add(p.id);
        addRecent({ name: p.name, at: Date.now(), roomCode: lobby.code, ...(p.profileId ? { profileId: p.profileId } : {}) });
      }
    };
    noteRecent();
    unsubs.push(s.on('lobby', (l) => { lobby = l; noteRecent(); render(); }));
    unsubs.push(s.on('chat', addChat));
    unsubs.push(s.on('error', (e) => toast(errText(e.code as ErrorCode), 'error')));
    unsubs.push(s.on('kicked', () => { toast(errText('kicked'), 'error'); home(); }));
    unsubs.push(s.on('closed', () => { toast(errText('room_closed'), 'warn'); home(); }));
    unsubs.push(s.on('connection', (c) => { if (c === 'reconnecting') toast(t('conn.reconnecting'), 'warn'); render(); }));
    unsubs.push(s.on('start', () => { void launchEnterMatch(s); }));
    // Dentro de la partida, GameScreen muestra su propio fin de partida.
    unsubs.push(s.on('end', (e) => { if (e.result && !document.body.classList.contains('in-game')) showEndOfMatch(e.result, s.you, { context: 'online', spectator: !e.result.rows.some((r) => r.id === s.you), onClose: () => undefined }); }));

    if (!hasRealLauncher() && isMockMode()) addChat({ from: 0, name: '', text: t('room.mockNote'), channel: 'system', at: Date.now() });
  }

  let mapsCache: MapInfoLite[] = [];
  mapsCache = await listMaps();
  void start();
  return {
    el: host,
    dispose() { disposed = true; for (const u of unsubs) u(); session?.leave(); },
  };
};

async function openClassEditor(s: RoomSession): Promise<void> {
  const { buildClassPicker } = await import('./classes');
  const m = modal(t('lobby.editClass'), buildClassPicker({ onSelect: (c) => { updatePrefs({ activeClass: c.id }); s.setLoadout(c); toast(t('lobby.classSet'), 'success'); m.close(); } }), [], { wide: true });
}
void toggle;
export default screen;
