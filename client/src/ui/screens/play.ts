import { h } from '../dom';
import { t } from '../../localization';
import { ensureName, offlineNotice, onServerKnown, onlineAvailable, type ScreenFactory } from '../app';
import { api, ApiError, type CreateRoomBody } from '../../net/api';
import { badge, errorBlock, field, loadingBlock, numberInput, select, tabs, textInput, toast, sfx, toggle } from '../components/kit';
import { artImg } from '../components/art';
import { emptyArt, mapChoices, modeChoices, screenHead, tip } from '../components/visual';
import { modeScheme } from '../components/schemes';
import { icon } from '../icons';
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

/** Mapa y modo elegidos en una sola imagen. La descripción del modo queda en su ayuda. */
export function briefing(mapId: string, mapName: string, modeId: ModeId): HTMLElement {
  const m = MODE_BY_ID[modeId];
  return h('div', { class: 'briefing' }, artImg('maps', mapId), h('div', { class: 'over' }, modeScheme(modeId), h('div', null, h('b', null, mapName), h('span', { class: 'row' }, m?.name ?? modeId, m ? tip(m.description) : null))));
}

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
    out.append(h('section', { class: 'go' }, artImg('maps', maps[0]?.id ?? 'foundry', { eager: true }), h('div', null, h('h2', null, t('play.quickTitle')), h('p', null, t('play.quickDesc'))), h('button', { class: 'btn primary big', onclick: () => void run() }, t('menu.quick'))),
      eventsPanel((body) => void createRoomAndGo(body, go)));
    return out;
  };

  const create = (): HTMLElement => {
    const st = { name: `${getProfile().name || 'ZF'}`, isPublic: false, password: '', mapId: maps[0]?.id ?? 'foundry', modeId: 'tdm' as ModeId, maxPlayers: 12 };
    const card = h('div');
    const drawCard = (): void => card.replaceChildren(briefing(st.mapId, maps.find((m) => m.id === st.mapId)?.name ?? st.mapId, st.modeId));
    drawCard();
    return h('div', { class: 'setup' },
      h('div', { class: 'stack' },
        h('section', null, h('h3', { class: 'sec' }, t('room.map')), mapChoices(maps, st.mapId, (v) => { st.mapId = v; drawCard(); })),
        h('section', null, h('h3', { class: 'sec' }, t('room.mode')), modeChoices(st.modeId, (v) => { st.modeId = v; drawCard(); }))),
      h('div', { class: 'col side' }, card,
        field(t('room.name'), textInput(st.name, (v) => (st.name = v), { max: 32 })),
        field(t('room.password'), textInput('', (v) => (st.password = v), { max: MAX_PASSWORD_LEN, password: true, placeholder: t('room.passwordOptional') })),
        h('div', { class: 'row between' }, h('label', { class: 'field', style: 'width:130px' }, h('span', { class: 'field-label' }, t('room.maxPlayers')), numberInput(st.maxPlayers, 2, MAX_PLAYERS_PER_ROOM, (v) => (st.maxPlayers = v))), toggle(st.isPublic, (v) => (st.isPublic = v), t('room.public'))),
        h('button', { class: 'btn primary big', onclick: () => {
          const mode = MODE_BY_ID[st.modeId];
          const body: CreateRoomBody = { name: st.name.trim() || 'ZF', isPublic: st.isPublic, mapId: st.mapId, modeId: st.modeId, maxPlayers: Math.min(st.maxPlayers, mode?.maxPlayers ?? 12) };
          if (st.password) body.password = st.password;
          void createRoomAndGo(body, go);
        } }, t('room.createBtn'))));
  };

  const join = (): HTMLElement => {
    const input = h('input', { type: 'text', placeholder: t('play.codeOrLink'), spellcheck: 'false', maxlength: 200, autofocus: true });
    let watch = false;
    const doJoin = async (): Promise<void> => {
      const code = extractRoomCode(input.value);
      if (!code) { toast(t('play.invalidCode'), 'error'); sfx('ui_error'); return; }
      router.navigate(`/room/${code}`, watch ? { spectate: 1 } : undefined);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') void doJoin(); });
    return h('div', { class: 'panel col codebox', style: 'max-width:560px' }, field(t('menu.joinRoom'), input),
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
        list.replaceChildren(rooms.length === 0
          ? emptyArt('matches', t('play.noRooms'), h('button', { class: 'btn primary', onclick: () => { tab = 'create'; render(); } }, t('menu.createRoom')))
          : h('div', { class: 'rooms' }, rooms.map((r) => {
            const full = r.players >= r.maxPlayers;
            return h('article', { class: 'room-card', 'aria-label': r.name },
              h('div', { class: 'top' }, artImg('maps', r.mapId), modeScheme(r.modeId)),
              h('div', { class: 'in' },
                h('div', { class: 'row' }, h('b', null, r.name), r.hasPassword ? h('span', { title: t('room.password') }, icon('lock', 14)) : null, r.phase === 'playing' ? badge(t('phase.playing'), 'amber') : null),
                h('div', { class: 'muted' }, `${maps.find((m) => m.id === r.mapId)?.name ?? r.mapId}, ${MODE_BY_ID[r.modeId]?.name ?? r.modeId}`),
                h('div', { class: 'seats', 'aria-hidden': 'true' }, Array.from({ length: r.maxPlayers }, (_, i) => h('i', { class: i < r.players ? 'on' : '' }))),
                h('div', { class: 'row between' }, h('span', { class: 'mono muted', title: t('play.region') }, `${r.players}/${r.maxPlayers} ${r.region}`),
                  h('span', { class: 'row' }, r.phase === 'playing' ? h('button', { class: 'btn small ghost', disabled: full, onclick: () => router.navigate(`/room/${r.code}`, { spectate: 1 }) }, t('room.watch')) : null,
                    h('button', { class: 'btn small primary', disabled: full, onclick: () => go(`/room/${r.code}`) }, t('play.join'))))));
          })));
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
  const el = h('div', null, screenHead(t('menu.play'), () => router.navigate('/')), host);
  const off = isMockMode() ? null : onServerKnown(render);
  return { el, dispose() { off?.(); } };
};
export default screen;
