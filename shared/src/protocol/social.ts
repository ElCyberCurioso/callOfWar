/** Formas JSON de la API HTTP social (amigos, bloqueos, eventos y torneos). */
import type { ModeId } from '../types/content';
import type { Tournament, TournamentError, TournamentMatch } from '../room/tournament';
import type { RoomPhase } from './lobby';

/** Sala en la que está un amigo mutuo que no oculta su presencia. */
export interface FriendRoom {
  code: string;
  name: string;
  phase: RoomPhase;
  mapId: string;
  modeId: ModeId;
  players: number;
  maxPlayers: number;
  hasPassword: boolean;
}

export interface FriendView {
  id: string;
  name: string;
  level: number;
  status: 'friend' | 'sent' | 'received';
  /** 0 si aún no sois amigos. */
  lastSeen: number;
  since: number;
  /** El servidor solo sabe si está en una sala, no si tiene el juego abierto. */
  room: FriendRoom | null;
}

export interface FriendsResponse {
  friends: FriendView[];
  blocked: Array<{ id: string; name: string }>;
}

export interface EventsResponse {
  key: string;
  id: string;
  startsAt: number;
  endsAt: number;
  xpBonusPct: number;
}

export interface TournamentResponse {
  tournament: Tournament;
  serverTime: number;
}

export interface TournamentRoomResponse {
  roomCode: string;
  match: TournamentMatch;
}

export type { Tournament, TournamentError, TournamentMatch };
