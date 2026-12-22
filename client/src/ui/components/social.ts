/**
 * Piezas sociales compartidas por la sala y la pausa: acciones sobre un jugador, panel del anfitrión,
 * votaciones, voz y atajos. Los diálogos se redibujan solos cuando cambia la sala.
 */
import type { LobbyPlayer, LobbyState, StartableVote, VoteState } from '@zf/shared/protocol/lobby';
import type { BotDifficulty, ModeId } from '@zf/shared/types/content';
import { BOT_DIFFICULTIES, CARD_BY_ID, MODES, MODE_BY_ID, OPERATOR_BY_ID } from '@zf/shared/content/index';
import type { PlayerCosmetics } from '@zf/shared/types/content';
import { DEFAULT_MAP_CATALOG } from '@zf/shared/room/catalog';
import { mapSupportsMode } from '@zf/shared/room/rules';
import { h } from '../dom';
import { t } from '../../localization';
import { api, ApiError } from '../../net/api';
import type { RoomSession } from '../../core/services';
import { DEFAULT_SOCIAL_KEYS, type SocialKey } from '../../persistence/repos';
import { getBlocks, getProfile, getSettings, getSocial, isBlocked, setBlocked, stateEvents, toggleBlock, updateSocial } from '../../core/state';
import { codeLabel } from '../../settings/model';
import { voice } from '../../voice/voice';
import { badge, confirmDialog, emptyBlock, field, modal, panel, select, slider, toast, type ModalHandle } from './kit';

export const apiErrorText = (e: unknown): string => t(e instanceof ApiError ? e.messageKey : 'err.generic');

/** Diálogo que se vuelve a pintar con cada cambio de la sala y se cierra si la sesión termina. */
export function liveDialog(title: string, s: RoomSession, render: (close: () => void) => HTMLElement, onClose?: () => void): ModalHandle {
  const host = h('div', { class: 'col' });
  const offs: Array<() => void> = [];
  const m = modal(title, host, [], { wide: true, onClose: () => { for (const off of offs) off(); onClose?.(); } });
  const draw = (): void => {
    // No se destruye un desplegable o deslizador que se está usando.
    const a = document.activeElement;
    // Un deslizador enfocado solo al abrir el panel no cuenta: congelaría quién habla.
    if (a && host.contains(a) && /^(SELECT|INPUT)$/.test(a.tagName) && !(a.matches('input[type=range]') && !a.matches(':active, :focus-visible'))) return;
    host.replaceChildren(render(() => m.close()));
  };
  host.replaceChildren(render(() => m.close()));
  offs.push(s.on('lobby', draw), s.on('closed', () => m.close()), s.on('kicked', () => m.close()), stateEvents.on('blocks', draw), voice.events.on('change', draw));
  return m;
}

// ------------------------------------------------------------------ jugador
/** Bloquea en este dispositivo y, si los dos tienen cuenta, también en el servidor. */
export async function setPlayerBlocked(name: string, profileId: string | undefined, on: boolean): Promise<void> {
  setBlocked(name, profileId, on);
  toast(t(on ? 'social.blockedToast' : 'social.unblockedToast', { name }));
  const acc = getProfile().account;
  if (!acc || !profileId) return;
  try { await (on ? api.addBlock(acc, profileId) : api.removeBlock(acc, profileId)); } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) toast(t('social.blockLocalOnly', { why: apiErrorText(e) }), 'warn');
  }
}

export async function requestFriend(targetId: string): Promise<void> {
  const acc = getProfile().account;
  if (!acc) { toast(t('social.needAccount'), 'warn'); return; }
  try {
    const { status } = await api.addFriend(acc, targetId);
    toast(t(`social.req.${status}`), 'success');
  } catch (e) { toast(apiErrorText(e), 'error'); }
}

export function playerActions(p: Pick<LobbyPlayer, 'name' | 'profileId'>): HTMLElement[] {
  const muted = getBlocks().muted.includes(p.name);
  const blocked = isBlocked(p.name, p.profileId);
  return [
    h('button', { class: 'btn small ghost', onclick: () => { const on = toggleBlock('muted', p.name); toast(t(on ? 'lobby.muted' : 'lobby.unmuted', { name: p.name })); } }, t(muted ? 'social.unmute' : 'social.mute')),
    h('button', {
      class: `btn small ghost${blocked ? '' : ' danger'}`, onclick: async () => {
        if (blocked || (await confirmDialog(t('social.block'), t('social.blockConfirm', { name: p.name }), { danger: true }))) await setPlayerBlocked(p.name, p.profileId, !blocked);
      },
    }, t(blocked ? 'social.unblock' : 'social.block')),
    ...(p.profileId && !blocked && p.profileId !== getProfile().account?.id ? [h('button', { class: 'btn small', onclick: () => void requestFriend(p.profileId!) }, t('social.addFriend'))] : []),
  ];
}

/** Tarjeta de visita con el operador elegido: visible para los demás en la sala, al morir y al final. */
export function callingCard(c: PlayerCosmetics): HTMLElement {
  const card = CARD_BY_ID[c.card];
  const op = OPERATOR_BY_ID[c.operator];
  return h('span', {
    class: 'calling-card', title: t('social.cardOf', { operator: op?.name ?? c.operator, card: card?.name ?? c.card }),
    style: card ? `background:linear-gradient(${card.angle}deg,${card.gradient[0]},${card.gradient[1]})` : '',
  },
  h('i', { class: 'skin', style: `background:linear-gradient(90deg,${[c.uniformColor ?? op?.uniform, c.vestColor ?? op?.vest, c.accentColor ?? op?.accent].map((x, i) => `${x ?? '#444'} ${i * 33}% ${(i + 1) * 33}%`).join(',')})` }),
  h('b', null, op?.name ?? c.operator), h('span', null, card?.title ?? ''));
}

export function openPlayersDialog(s: RoomSession, onClose?: () => void): ModalHandle {
  return liveDialog(t('social.players'), s, () => {
    const others = s.lobby.players.filter((p) => !p.bot && p.id !== s.you);
    return h('div', { class: 'col' }, others.length === 0 ? emptyBlock(t('social.alone')) : others.map((p) => h('div', { class: 'social-row' }, h('div', null, h('b', null, p.name), ' ', callingCard(p.cosmetics)), h('div', { class: 'row' }, playerActions(p)))),
      h('p', { class: 'muted' }, t('social.muteVsBlock')));
  }, onClose);
}

// ------------------------------------------------------------------ anfitrión
async function sure(title: string, text: string, fn: () => void): Promise<void> {
  if (await confirmDialog(title, text, { danger: true })) fn();
}

/** Poderes del anfitrión con la partida en marcha. El servidor vuelve a comprobar el permiso en cada acción. */
export function openHostDialog(s: RoomSession, onClose?: () => void): ModalHandle {
  return liveDialog(t('host.title'), s, (close) => {
    const l = s.lobby;
    if (l.hostId !== s.you) return emptyBlock(t('host.notAnymore'));
    const teams = MODE_BY_ID[l.settings.modeId]?.teams;
    const act = (a: Parameters<RoomSession['hostAction']>[0]) => (): void => s.hostAction(a);
    return h('div', { class: 'col' },
      h('div', { class: 'row' },
        l.phase === 'playing' ? h('button', { class: 'btn danger', onclick: () => void sure(t('host.end'), t('host.endConfirm'), () => { s.hostAction({ a: 'end_match' }); close(); }) }, t('host.end')) : null,
        l.phase === 'playing' ? h('button', { class: 'btn danger', onclick: () => void sure(t('host.restart'), t('host.restartConfirm'), () => { s.hostAction({ a: 'restart' }); close(); }) }, t('host.restart')) : null,
        teams ? h('button', { class: 'btn', onclick: act({ a: 'balance' }) }, t('lobby.balance')) : null,
        h('button', { class: 'btn', onclick: act({ a: 'add_bot' }) }, '+ BOT'),
        h('button', { class: 'btn danger ghost', onclick: () => void sure(t('lobby.close'), t('lobby.closeConfirm'), () => { s.hostAction({ a: 'close' }); close(); }) }, t('lobby.close'))),
      h('div', null, l.players.filter((p) => p.id !== s.you).map((p) => h('div', { class: 'social-row' },
        h('div', null, h('b', null, p.name), ' ', p.bot ? badge('BOT') : null, p.connected ? null : badge(t('lobby.disconnected'), 'red')),
        h('div', { class: 'row' },
          p.bot ? select<BotDifficulty>(p.botDifficulty ?? 'normal', BOT_DIFFICULTIES.map((d) => [d, t(`diff.${d}`)] as [BotDifficulty, string]), (d) => s.hostAction({ a: 'bot_difficulty', id: p.id, difficulty: d })) : null,
          teams && p.team <= 1 ? h('button', { class: 'btn small', onclick: act({ a: 'move_team', id: p.id, team: p.team === 0 ? 1 : 0 }) }, t('lobby.moveTeam')) : null,
          p.bot ? h('button', { class: 'btn small danger', onclick: act({ a: 'remove_bot', id: p.id }) }, t('lobby.removeBot'))
            : [
                h('button', { class: 'btn small', onclick: () => void sure(t('lobby.transfer'), t('host.transferConfirm', { name: p.name }), act({ a: 'transfer', id: p.id })) }, t('lobby.transfer')),
                h('button', { class: 'btn small danger', onclick: () => void sure(t('lobby.kick'), t('lobby.kickConfirm', { name: p.name }), act({ a: 'kick', id: p.id })) }, t('lobby.kick')),
              ])))),
      l.players.some((p) => p.bot) && l.phase === 'playing' ? h('p', { class: 'muted' }, t('host.botDiffNote')) : null);
  }, onClose);
}

// ------------------------------------------------------------------ votaciones
const mapsFor = (mode: ModeId): Array<[string, string]> =>
  DEFAULT_MAP_CATALOG.filter((m) => mapSupportsMode(m, MODE_BY_ID[mode])).map((m) => [m.id, m.name]);

export function voteLabel(v: Pick<VoteState, 'kind' | 'target'>): string {
  const target = v.target ? DEFAULT_MAP_CATALOG.find((m) => m.id === v.target)?.name ?? MODE_BY_ID[v.target as ModeId]?.name ?? v.target : '';
  return t(`vote.${v.kind}`) + (target ? `: ${target}` : '');
}
export function pollCounts(l: LobbyState): { yes: number; no: number; need: number } {
  const b = Object.values(l.vote?.ballots ?? {});
  const humans = l.players.filter((p) => !p.bot && p.connected).length;
  return { yes: b.filter((x) => x === 0).length, no: b.filter((x) => x === 1).length, need: Math.floor(humans / 2) + 1 };
}
/** ¿Tiene sentido ofrecer votaciones ahora? */
export const canStartVote = (s: RoomSession): boolean =>
  !!s.startVote && !s.offline && !s.lobby.tournament && !s.lobby.vote && (s.lobby.phase === 'lobby' || s.lobby.phase === 'playing');

export function openVoteDialog(s: RoomSession, onClose?: () => void): ModalHandle {
  return liveDialog(t('vote.propose'), s, (close) => {
    if (!canStartVote(s)) return emptyBlock(t('vote.unavailable'));
    const l = s.lobby;
    const go = (kind: StartableVote, option?: string): void => { s.startVote?.(kind, option); close(); };
    const maps = mapsFor(l.settings.modeId).filter(([id]) => id !== l.settings.mapId);
    const modes = MODES.filter((m) => m.id !== 'training' && m.id !== l.settings.modeId && mapsFor(m.id).length > 0).map((m) => [m.id, m.name] as [string, string]);
    const pick = (kind: StartableVote, opts: Array<[string, string]>): HTMLElement | null => {
      if (!opts.length) return null;
      let v = opts[0]![0];
      return h('div', { class: 'social-row' }, h('b', null, t(`vote.do.${kind}`)), h('div', { class: 'row' }, select(v, opts, (x) => (v = x)), h('button', { class: 'btn small', onclick: () => go(kind, v) }, t('vote.start'))));
    };
    const plain = (kind: StartableVote): HTMLElement => h('div', { class: 'social-row' }, h('b', null, t(`vote.do.${kind}`)), h('button', { class: 'btn small', onclick: () => go(kind) }, t('vote.start')));
    return h('div', { class: 'col' },
      pick('change_map', maps), pick('next_mode', modes),
      l.phase === 'playing' ? plain('restart') : l.matchNumber > 1 ? plain('rematch') : null,
      MODE_BY_ID[l.settings.modeId]?.teams ? plain('balance') : null,
      h('p', { class: 'muted' }, t('vote.rules')));
  }, onClose);
}

// ------------------------------------------------------------------ atajos
export const SOCIAL_KEYS: readonly SocialKey[] = ['talk', 'voteYes', 'voteNo'];
/** Tecla ya usada por el juego o por otro atajo social. */
export function keyTaken(key: SocialKey, code: string): boolean {
  return Object.values(getSettings().controls.bindings).includes(code) || SOCIAL_KEYS.some((k) => k !== key && getSocial().keys[k] === code);
}

export function shortcutsPanel(): HTMLElement {
  const host = h('div', { class: 'col' });
  const draw = (): void => {
    host.replaceChildren(...SOCIAL_KEYS.map((k) => {
      const code = getSocial().keys[k];
      const btn = h('button', { class: 'btn small bind' }, codeLabel(code));
      btn.addEventListener('click', () => {
        btn.textContent = t('social.pressKey');
        const on = (e: KeyboardEvent): void => {
          e.preventDefault(); e.stopPropagation();
          window.removeEventListener('keydown', on, true);
          if (e.code !== 'Escape') {
            if (keyTaken(k, e.code)) toast(t('social.keyTaken', { key: codeLabel(e.code) }), 'error');
            else updateSocial({ keys: { ...getSocial().keys, [k]: e.code } });
          }
          draw();
        };
        window.addEventListener('keydown', on, true);
      });
      return h('div', { class: 'social-row' }, h('span', null, t(`social.key.${k}`)), h('div', { class: 'row' }, keyTaken(k, code) ? badge(t('social.keyClash'), 'red') : null, btn));
    }), h('div', null, h('button', { class: 'btn small ghost', onclick: () => { updateSocial({ keys: { ...DEFAULT_SOCIAL_KEYS } }); draw(); } }, t('social.keysReset'))));
  };
  draw();
  return host;
}

// ------------------------------------------------------------------ voz
export async function toggleVoice(): Promise<void> {
  if (voice.status !== 'off') { voice.disable(); return; }
  // Antes de pedir el micrófono: con WebRTC los demás ven la IP.
  if (!(await confirmDialog(t('voice.enable'), t('voice.ipNotice'), { ok: t('voice.enableOk') }))) return;
  const err = await voice.enable();
  if (err) toast(t(`voice.err.${err}`), 'error');
}

export function voicePanel(s: RoomSession | null): HTMLElement {
  const soc = getSocial();
  const peers = new Map(voice.list().map((p) => [p.id, p]));
  const others = s && !s.offline ? s.lobby.players.filter((p) => !p.bot && p.id !== s.you) : [];
  return h('div', { class: 'col' },
    !voice.supported ? h('div', { class: 'notice bad' }, t('voice.err.unsupported')) : h('div', { class: 'row' },
      h('button', { class: `btn ${voice.status === 'off' ? 'primary' : 'danger'}`, disabled: voice.status === 'starting', onclick: () => void toggleVoice() }, t(voice.status === 'off' ? 'voice.enable' : voice.status === 'starting' ? 'voice.starting' : 'voice.disable')),
      h('span', { class: 'muted' }, t(voice.status === 'on' ? 'voice.hold' : 'voice.offNote', { key: codeLabel(soc.keys.talk) }))),
    field(t('voice.volume'), slider(soc.voiceVolume, 0, 1, 0.05, (v) => updateSocial({ voiceVolume: v }), (v) => `${Math.round(v * 100)}%`)),
    voice.status === 'on' ? (others.length === 0 ? h('p', { class: 'muted' }, t('voice.nobody')) : others.map((p) => {
      const peer = peers.get(p.id);
      return h('div', { class: 'social-row' },
        h('div', null, h('b', null, p.name), ' ', badge(t(isBlocked(p.name, p.profileId) ? 'voice.st.blocked' : peer?.connected ? 'voice.st.on' : peer ? 'voice.st.connecting' : 'voice.st.off'), peer?.connected ? 'green' : ''), peer?.speaking ? badge(t('voice.speaking'), 'amber') : null),
        h('div', { class: 'row' },
          slider(soc.playerVolume[p.name] ?? 1, 0, 1, 0.05, (v) => updateSocial({ playerVolume: { ...getSocial().playerVolume, [p.name]: v } }), (v) => `${Math.round(v * 100)}%`),
          playerActions(p).slice(0, 2)));
    })) : null,
    h('p', { class: 'muted' }, t('voice.teamNote')));
}

export function openVoiceDialog(s: RoomSession, onClose?: () => void): ModalHandle {
  return liveDialog(t('voice.title'), s, () => h('div', { class: 'col' }, voicePanel(s), panel(t('social.shortcuts'), shortcutsPanel())), onClose);
}
