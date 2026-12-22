import { h } from '../dom';
import { t } from '../../localization';
import { ensureName, offlineNotice, onServerKnown, onlineAvailable, type ScreenFactory } from '../app';
import { api, ApiError, type CreateRoomBody } from '../../net/api';
import { badge, emptyBlock, errorBlock, field, loadingBlock, numberInput, select, tabs, textInput, toast, sfx, toggle } from '../components/kit';
import { extractRoomCode } from '../../core/router';
import { isMockMode } from '../../core/config';
import { listMaps, type MapInfoLite } from '../../core/maps';
import { MODES, MODE_BY_ID } from '@zf/shared/content/index';
import type { ModeId } from '@zf/shared/types/content';
import type { PublicRoomEntry } from '@zf/shared/protocol/lobby';
import { MAX_PASSWORD_LEN, MAX_PLAYERS_PER_ROOM, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@zf/shared/constants/index';
import { getProfile, setAdminToken } from '../../core/state';
import { eventsPanel } from '../components/events';

function mockCode(): string { let s = ''; for (let i = 0; i < ROOM_CODE_LENGTH; i++) s += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)]; return s; }

/** Crea sala (API o mock en dev) y navega a ella guardando el token de administración. */
export async function createRoomAndGo(body: CreateRoomBody, go: (p: string) => void): Promise<void> {
  if (!(await ensureName())) return;
  try {
    if (isMockMode()) { const code = mockCode(); setAdminToken(code, 'mock'); go(`/room/${code}`); return; }
    const r = await api.createRoom(body);
    setAdminToken(r.code, r.adminToken);
    go(`/room/${r.code}`);
  } catch (e) { toast(t(e instanceof ApiError ? e.messageKey : 'err.generic'), 'error'); }
}

const screen: ScreenFactory = async ({ route, router }) => {
  let tab = route.query.tab ?? 'quick';
  const maps = await listMaps();
  const host = h('div');
  const go = (p: string): void => router.navigate(p);
  const online = (): boolean => onlineAvailable() || isMockMode();

  const quick = (): HTMLElement => {
    const out = h('div', { class: 'col' });
    const run = async (): Promise<void> => {
      out.replaceChildren(loadingBlock(t('play.searching')));
      if (isMockMode()) { void createRoomAndGo({ name: 'Mock', isPublic: true, mapId: maps[0]?.id ?? 'foundry', modeId: 'tdm', maxPlayers: 12 }, go); return; }
      try {
        const rooms = await api.listPublicRooms();
        const pick = rooms.filter((r) => !r.hasPassword && r.players < r.maxPlayers && r.phase !== 'ended').sort((a, b) => b.players - a.players)[0];
        if (pick) { if (await ensureName()) go(`/room/${pick.code}`); return; }
        out.replaceChildren(h('p', null, t('play.noRoomCreating')));
        await createRoomAndGo({ name: `${getProfile().name || 'ZF'} · ${t('play.quickName')}`, isPublic: true, mapId: maps[0]?.id ?? 'foundry', modeId: 'tdm', maxPlayers: 12 }, go);
      } catch (e) { out.replaceChildren(errorBlock(t(e instanceof ApiError ? e.messageKey : 'err.generic'), () => void run())); }
    };
    out.append(h('p', { class: 'muted' }, t('play.quickDesc')), h('div', null, h('button', { class: 'btn primary', onclick: () => void run() }, t('menu.quick'))),
      eventsPanel((body) => void createRoomAndGo(body, go)));
    return out;
  };

  const create = (): HTMLElement => {
    const st = { name: `${getProfile().name || 'ZF'}`, isPublic: false, password: '', mapId: maps[0]?.id ?? 'foundry', modeId: 'tdm' as ModeId, maxPlayers: 12 };
    const form = h('div', { class: 'col', style: 'max-width:520px' },
      field(t('room.name'), textInput(st.name, (v) => (st.name = v), { max: 32 })),
      h('div', { class: 'switch-wrap' }, toggle(st.isPublic, (v) => (st.isPublic = v)), h('span', null, t('room.public'))),
      field(t('room.password'), textInput('', (v) => (st.password = v), { max: MAX_PASSWORD_LEN, password: true, placeholder: t('room.passwordOptional') })),
      field(t('room.map'), select(st.mapId, maps.map((m) => [m.id, m.name] as [string, string]), (v) => (st.mapId = v))),
      field(t('room.mode'), select<ModeId>(st.modeId, MODES.filter((m) => m.id !== 'training').map((m) => [m.id, m.name] as [ModeId, string]), (v) => (st.modeId = v))),
      field(t('room.maxPlayers'), numberInput(st.maxPlayers, 2, MAX_PLAYERS_PER_ROOM, (v) => (st.maxPlayers = v))),
      h('div', null, h('button', { class: 'btn primary', onclick: () => {
        const mode = MODE_BY_ID[st.modeId];
        const body: CreateRoomBody = { name: st.name.trim() || 'ZF', isPublic: st.isPublic, mapId: st.mapId, modeId: st.modeId, maxPlayers: Math.min(st.maxPlayers, mode?.maxPlayers ?? 12) };
        if (st.password) body.password = st.password;
        void createRoomAndGo(body, go);
      } }, t('room.createBtn'))));
    return form;
  };

  const join = (): HTMLElement => {
    const input = h('input', { type: 'text', placeholder: t('play.codeOrLink'), maxlength: 200, autofocus: true });
    let watch = false;
    const doJoin = async (): Promise<void> => {
      const code = extractRoomCode(input.value);
      if (!code) { toast(t('play.invalidCode'), 'error'); sfx('ui_error'); return; }
      router.navigate(`/room/${code}`, watch ? { spectate: 1 } : undefined);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') void doJoin(); });
    return h('div', { class: 'col', style: 'max-width:520px' }, field(t('menu.joinRoom'), input),
      toggle(false, (v) => (watch = v), t('play.asSpectator')),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => void doJoin() }, t('play.join')),
        h('button', { class: 'btn', onclick: async () => { try { input.value = await navigator.clipboard.readText(); } catch { toast(t('play.pasteFailed'), 'warn'); } } }, t('play.paste'))));
  };

  const browse = (): HTMLElement => {
    const list = h('div');
    const f = { mode: '', map: '' };
    const load = async (): Promise<void> => {
      list.replaceChildren(loadingBlock());
      try {
        let rooms: PublicRoomEntry[] = isMockMode() ? [] : await api.listPublicRooms({ mode: f.mode, map: f.map });
        rooms = rooms.filter((r) => (!f.mode || r.modeId === f.mode) && (!f.map || r.mapId === f.map));
        list.replaceChildren(rooms.length === 0 ? emptyBlock(t('play.noRooms')) : h('table', { class: 'table' },
          h('thead', null, h('tr', null, [t('room.name'), t('room.map'), t('room.mode'), t('play.players'), t('play.region'), ''].map((x) => h('th', null, x)))),
          h('tbody', null, rooms.map((r) => h('tr', null,
            h('td', null, r.name, ' ', r.hasPassword ? badge('🔒') : null, r.phase === 'playing' ? badge(t('phase.playing'), 'amber') : null),
            h('td', null, maps.find((m) => m.id === r.mapId)?.name ?? r.mapId), h('td', null, MODE_BY_ID[r.modeId]?.name ?? r.modeId),
            h('td', { class: 'num' }, `${r.players}/${r.maxPlayers}`), h('td', null, r.region),
            h('td', null, h('button', { class: 'btn small', disabled: r.players >= r.maxPlayers, onclick: () => go(`/room/${r.code}`) }, t('play.join')),
              r.phase === 'playing' ? h('button', { class: 'btn small ghost', disabled: r.players >= r.maxPlayers, onclick: () => router.navigate(`/room/${r.code}`, { spectate: 1 }) }, t('room.watch')) : null))))));
      } catch (e) { list.replaceChildren(errorBlock(t(e instanceof ApiError ? e.messageKey : 'err.generic'), () => void load())); }
    };
    void load();
    return h('div', { class: 'col' },
      h('div', { class: 'row' },
        select<string>('', [['', t('play.allModes')], ...MODES.filter((m) => m.id !== 'training').map((m) => [m.id, m.name] as [string, string])], (v) => { f.mode = v; void load(); }),
        select<string>('', [['', t('play.allMaps')], ...maps.map((m: MapInfoLite) => [m.id, m.name] as [string, string])], (v) => { f.map = v; void load(); }),
        h('button', { class: 'btn', onclick: () => void load() }, t('common.refresh'))), list);
  };

  const render = (): void => {
    host.replaceChildren(
      tabs([['quick', t('menu.quick')], ['create', t('menu.createRoom')], ['join', t('menu.joinRoom')], ['browse', t('menu.browse')], ['tournament', t('tour.title')]], tab, (id) => { if (id === 'tournament') { go('/tournament'); return; } tab = id; render(); }),
      !online() ? offlineNotice() : null,
      !online() ? null : tab === 'create' ? create() : tab === 'join' ? join() : tab === 'browse' ? browse() : quick());
  };
  render();
  const el = h('div', null, h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.play'))), host);
  const off = isMockMode() ? null : onServerKnown(render);
  return { el, dispose() { off?.(); } };
};
export default screen;
