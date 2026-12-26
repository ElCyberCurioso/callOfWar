/** Social: amigos y presencia, jugadores recientes, silenciados y bloqueados, voz y atajos. */
import { h, copyText, fmtDuration } from '../dom';
import { t } from '../../localization';
import { ensureName, offlineNotice, onServerKnown, onlineAvailable, type ScreenFactory } from '../app';
import { badge, confirmDialog, emptyBlock, errorBlock, loadingBlock, panel, tabs, textInput, toast, toggle } from '../components/kit';
import { artImg } from '../components/art';
import { modeScheme, voiceScheme } from '../components/schemes';
import { emptyArt, screenHead, tip } from '../components/visual';
import { icon } from '../icons';
import { apiErrorText, playerActions, requestFriend, setPlayerBlocked, shortcutsPanel, voicePanel } from '../components/social';
import { getBlocks, getProfile, getRecent, getSocial, setBlocked, stateEvents, toggleBlock, updateProfile, updateSocial } from '../../core/state';
import { api } from '../../net/api';
import { listMaps } from '../../core/maps';
import { MODE_BY_ID } from '@zf/shared/content/index';
import type { FriendView, FriendsResponse } from '@zf/shared/protocol/social';
import { voice } from '../../voice/voice';

const REFRESH_MS = 15_000;
const ago = (at: number): string => (at > 0 ? t('social.ago', { t: fmtDuration(Math.max(60_000, Date.now() - at)) }) : '—');

const screen: ScreenFactory = async ({ route, router }) => {
  const maps = await listMaps();
  let tab = route.query.tab ?? 'friends';
  let data: FriendsResponse | null = null;
  let failed: string | null = null;
  const host = h('div', { class: 'col' });
  const acc = (): { id: string; token: string } | null => getProfile().account;

  const load = async (): Promise<void> => {
    const a = acc();
    if (!a || !onlineAvailable()) return;
    try {
      data = await api.friends(a);
      failed = null;
      // Lo bloqueado en el servidor (p. ej. desde otro dispositivo) también se silencia aquí.
      for (const b of data.blocked) if (!getBlocks().ids.includes(b.id)) setBlocked(b.name, b.id, true);
    } catch (e) { failed = apiErrorText(e); }
    if (tab === 'friends') draw();
  };
  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    try { await fn(); } catch (e) { toast(apiErrorText(e), 'error'); }
    await load();
  };

  const friendRow = (f: FriendView): HTMLElement => {
    const a = acc()!;
    const r = f.room;
    const where = r ? t('social.inRoom', { room: r.name, map: maps.find((m) => m.id === r.mapId)?.name ?? r.mapId, mode: MODE_BY_ID[r.modeId]?.name ?? r.modeId, n: r.players, max: r.maxPlayers }) : t('social.notInRoom', { t: ago(f.lastSeen) });
    return h('div', { class: 'social-row friend', 'data-friend': f.name },
      r ? h('div', { class: 'fr-pic' }, artImg('maps', r.mapId), modeScheme(r.modeId)) : h('span', { class: 'avatar', 'aria-hidden': 'true' }, f.name.slice(0, 1).toUpperCase()),
      h('div', { class: 'fr-main' }, h('b', null, f.name), ' ', h('span', { class: 'mono muted' }, `${t('common.lvl')} ${f.level}`), ' ', r ? badge(t(`phase.${r.phase}`), 'green') : null, r?.hasPassword ? h('span', { class: 'lock', title: t('room.password') }, icon('lock', 13)) : null,
        h('div', { class: 'muted' }, f.status === 'friend' ? where : t(`social.st.${f.status}`))),
      h('div', { class: 'row' },
        r ? h('button', { class: 'btn small primary', disabled: r.players >= r.maxPlayers, onclick: () => router.navigate(`/room/${r.code}`) }, t('play.join')) : null,
        r?.phase === 'playing' ? h('button', { class: 'btn small', disabled: r.players >= r.maxPlayers, onclick: () => router.navigate(`/room/${r.code}`, { spectate: 1 }) }, t('room.watch')) : null,
        f.status === 'received' ? h('button', { class: 'btn small primary', onclick: () => void run(() => api.addFriend(a, f.id)) }, t('common.accept')) : null,
        h('button', { class: 'btn small ghost', onclick: async () => { if (f.status !== 'friend' || (await confirmDialog(t('social.remove'), t('social.removeConfirm', { name: f.name }), { danger: true }))) await run(() => api.removeFriend(a, f.id)); } }, t(f.status === 'friend' ? 'social.remove' : f.status === 'sent' ? 'social.cancelReq' : 'social.reject')),
        h('button', { class: 'btn small danger ghost', onclick: async () => { if (await confirmDialog(t('social.block'), t('social.blockConfirm', { name: f.name }), { danger: true })) { await setPlayerBlocked(f.name, f.id, true); await load(); } } }, t('social.block'))));
  };

  const friendsTab = (): HTMLElement => {
    const a = acc();
    const offline = offlineNotice();
    if (offline) return offline;
    if (!a) {
      return h('section', { class: 'panel' }, emptyArt('assists', t('social.accountWhy'), h('button', { class: 'btn primary', onclick: async () => {
        if (!(await ensureName())) return;
        await run(async () => { const r = await api.createProfile({ guestId: getProfile().guestId, name: getProfile().name }); updateProfile((x) => ({ ...x, account: { id: r.id, token: r.token, name: r.name || x.name } })); toast(t('profile.created'), 'success'); });
        draw();
      } }, t('profile.createAccount'))));
    }
    let target = '';
    const input = textInput('', (v) => (target = v), { max: 200, placeholder: t('social.idPlaceholder') });
    const add = async (): Promise<void> => {
      const id = /add=([A-Za-z0-9_-]{16,64})/.exec(target)?.[1] ?? target.trim();
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) { toast(t('social.badId'), 'error'); return; }
      await requestFriend(id);
      await load();
    };
    const link = `${location.origin}${location.pathname}#/friends?add=${a.id}`;
    const list = data?.friends ?? [];
    const group = (title: string, l: FriendView[]): HTMLElement | null => (l.length ? h('div', null, h('h4', null, `${title} (${l.length})`), l.map(friendRow)) : null);
    return h('div', { class: 'col' },
      panel(t('social.add'), h('div', { class: 'row' }, input, h('button', { class: 'btn primary', onclick: () => void add() }, t('social.addFriend'))),
        h('div', { class: 'row' }, h('span', { class: 'mono muted' }, `${t('social.yourId')}: ${a.id}`), h('button', { class: 'btn small', onclick: async () => toast(t((await copyText(link)) ? 'common.copied' : 'common.copyFailed')) }, t('social.copyLink')))),
      panel(t('social.friends'), failed ? errorBlock(failed, () => void load()) : data === null ? loadingBlock() : list.length === 0 ? emptyArt('assists', t('social.noFriends')) : h('div', { class: 'col' },
        group(t('social.st.received'), list.filter((f) => f.status === 'received')),
        group(t('social.friends'), list.filter((f) => f.status === 'friend').sort((x, y) => Number(!!y.room) - Number(!!x.room))),
        group(t('social.st.sent'), list.filter((f) => f.status === 'sent'))),
      h('div', { class: 'row', style: 'margin-top:14px' }, toggle(getSocial().hidePresence, (v) => { updateSocial({ hidePresence: v }); toast(t('social.hideNext')); }, t('social.hidePresence')), tip(t('social.presenceNote')))));
  };

  const recentTab = (): HTMLElement => {
    const l = getRecent();
    return panel(t('social.recent'), l.length === 0 ? emptyArt('matches', t('social.noRecent')) : l.map((r) => h('div', { class: 'social-row' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, r.name.slice(0, 1).toUpperCase()),
      h('div', { class: 'fr-main' }, h('b', null, r.name), h('div', { class: 'muted' }, `${ago(r.at)}${r.roomCode ? ` · ${r.roomCode}` : ''}${r.profileId ? '' : ` · ${t('social.guestTag')}`}`)),
      h('div', { class: 'row' }, playerActions(r)))));
  };

  const blocksTab = (): HTMLElement => {
    const b = getBlocks();
    const idOf = (name: string): string | undefined => data?.blocked.find((x) => x.name === name)?.id ?? getRecent().find((r) => r.name === name)?.profileId;
    const row = (name: string, label: string, fn: () => void): HTMLElement => h('div', { class: 'social-row' }, h('b', null, name), h('button', { class: 'btn small', onclick: fn }, label));
    return h('div', { class: 'grid cols-2' },
      panel(t('social.blockedList'), b.blocked.length === 0 ? emptyBlock(t('social.noBlocked')) : b.blocked.map((n) => row(n, t('social.unblock'), () => void setPlayerBlocked(n, idOf(n), false).then(load)))),
      panel(t('social.mutedList'), b.muted.length === 0 ? emptyBlock(t('social.noMuted')) : b.muted.map((n) => row(n, t('social.unmute'), () => toggleBlock('muted', n)))),
      h('div', { class: 'row muted' }, tip(t('social.muteVsBlock')), t('social.muteOrBlock')));
  };

  const draw = (): void => {
    // Lo que se está escribiendo no se pierde con el refresco periódico.
    if (tab === 'friends' && document.activeElement instanceof HTMLInputElement && host.contains(document.activeElement)) return;
    host.replaceChildren(
      tabs([['friends', t('social.friends')], ['recent', t('social.recent')], ['blocks', t('social.blocks')], ['voice', t('voice.title')], ['tournament', t('tour.title')]], tab, (id) => { if (id === 'tournament') { router.navigate('/tournament'); return; } tab = id; draw(); }),
      tab === 'recent' ? recentTab() : tab === 'blocks' ? blocksTab()
        : tab === 'voice' ? h('div', { class: 'col' }, panel(t('voice.title'), h('div', { class: 'voice-top' }, voiceScheme(voice.status === 'on'), h('div', { class: 'col' }, h('p', { class: 'muted', style: 'margin:0' }, t('voice.about')), voicePanel(null)))), panel(t('social.shortcuts'), shortcutsPanel()))
          : friendsTab());
  };
  draw();
  void load();
  const add = route.query.add;
  if (add && /^[A-Za-z0-9_-]{16,64}$/.test(add) && add !== acc()?.id) {
    void confirmDialog(t('social.addFriend'), t('social.addLinkConfirm')).then(async (ok) => { router.replace('/friends'); if (ok) await requestFriend(add); });
  }
  const timer = setInterval(() => { if (tab === 'friends' && !document.hidden) void load(); }, REFRESH_MS);
  const offs = [onServerKnown(() => { if (tab === 'friends') draw(); void load(); }), stateEvents.on('blocks', () => { if (tab === 'blocks' || tab === 'recent') draw(); }), voice.events.on('change', () => { if (tab === 'voice') draw(); })];
  return {
    el: h('div', null, screenHead(t('social.title'), () => router.navigate('/')), host),
    dispose() { clearInterval(timer); for (const off of offs) off(); },
  };
};
export default screen;
