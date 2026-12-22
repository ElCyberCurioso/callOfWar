/** Reglas del chat de voz sin WebRTC: quién oye a quién y qué se dicen los clientes por `rtc`. */
import type { LobbyPlayer, LobbyState } from '@zf/shared/protocol/lobby';
import { MAX_RTC_DATA } from '@zf/shared/protocol/messages';

export type Signal =
  /** «Tengo la voz activada.» Quien no la tiene no contesta, y así nunca enseña su IP. */
  | { k: 'hi'; reply: boolean }
  | { k: 'offer' | 'answer'; sdp: string }
  | { k: 'bye' };

export function encodeSignal(s: Signal): string | null {
  const text = JSON.stringify(s);
  return text.length <= MAX_RTC_DATA ? text : null;
}

/** Los datos vienen de otro cliente: se valida todo. */
export function decodeSignal(data: string): Signal | null {
  let v: Record<string, unknown>;
  try { v = JSON.parse(data) as Record<string, unknown>; } catch { return null; }
  if (!v || typeof v !== 'object') return null;
  if (v.k === 'hi') return { k: 'hi', reply: v.reply === true };
  if (v.k === 'bye') return { k: 'bye' };
  if ((v.k === 'offer' || v.k === 'answer') && typeof v.sdp === 'string' && v.sdp.startsWith('v=0')) return { k: v.k, sdp: v.sdp };
  return null;
}

/** En el lobby se oyen todos; en partida, solo el mismo equipo (los espectadores, entre ellos). */
export function sameChannel(phase: LobbyState['phase'], a: Pick<LobbyPlayer, 'team'>, b: Pick<LobbyPlayer, 'team'>): boolean {
  return phase !== 'playing' || a.team === b.team;
}
