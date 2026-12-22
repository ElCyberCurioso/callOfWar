/** Sesión de sala abierta en esta pestaña: la usan los overlays de partida y el chat de voz. */
import type { LobbyPlayer } from '@zf/shared/protocol/lobby';
import type { PlayerCosmetics } from '@zf/shared/types/content';
import type { RoomSession } from '../core/services';
import { isMuted } from '../core/state';

let current: RoomSession | null = null;
const listeners = new Set<(s: RoomSession | null) => void>();

export const activeSession = (): RoomSession | null => current;
/** Solo si es una sala en línea (las del Worker local no tienen a nadie más). */
export const onlineSession = (): RoomSession | null => (current && !current.offline ? current : null);

export function setActiveSession(s: RoomSession): void {
  if (current === s) return;
  current = s;
  for (const l of [...listeners]) l(s);
}
/** Olvida la sesión, salvo que ya se haya abierto otra. */
export function clearActiveSession(s: RoomSession): void {
  if (current !== s) return;
  current = null;
  for (const l of [...listeners]) l(null);
}
export function onActiveSession(cb: (s: RoomSession | null) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export const lobbyPlayer = (name: string): LobbyPlayer | undefined => current?.lobby?.players.find((p) => p.name === name);

/** ¿Está silenciado o bloqueado? Por nombre y, si se conoce, por perfil (el nombre se puede cambiar). */
export const isSilenced = (name: string): boolean => isMuted(name, lobbyPlayer(name)?.profileId);

/** Aspecto de un jugador de la partida o de la sala (muerte, podio). */
export function cosmeticsOf(who: { id?: number; name: string }): PlayerCosmetics | undefined {
  const r = who.id !== undefined ? current?.roster?.get(who.id) : [...(current?.roster?.values() ?? [])].find((x) => x.name === who.name);
  return r?.cosmetics ?? lobbyPlayer(who.name)?.cosmetics;
}
