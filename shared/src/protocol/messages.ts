/**
 * Mensajes del protocolo WebSocket (JSON de texto). Uniones discriminadas por `t`.
 * Ver docs/NETWORKING.md para frecuencias, ejemplos y contrato de predicción.
 */
import type { InputCmd } from '../sim/input';
import type { ClassLoadout, ModeId, PlayerCosmetics, RulesConfig, WeaponLoadout } from '../types/content';
import type { GameAction, GameEvent, MatchResult, Scoreboard } from '../types/game';
import type { Vec3 } from '../types/math';
import type { EncodedSnapshot } from './codec';
import type { ErrorCode, HostAction, JoinRequest, LobbyState, StartableVote, VoteState } from './lobby';

export type ChatChannel = 'all' | 'team';
export type MarkerKind = 'enemy' | 'help' | 'defend' | 'attack' | 'generic';
export const MARKER_KINDS: readonly MarkerKind[] = ['enemy', 'help', 'defend', 'attack', 'generic'];

/** Máximo de InputCmd por mensaje `in` (el cliente agrupa ~2 pasos de 60 Hz por paquete a 30 Hz). */
export const MAX_INPUTS_PER_MSG = 8;
/** Tamaño máximo del payload de señalización WebRTC. */
export const MAX_RTC_DATA = 8192;
/** Tiempo máximo para enviar `hello` tras abrir el socket. */
export const HELLO_TIMEOUT_MS = 10_000;

// =====================================================================================
// Cliente → servidor
// =====================================================================================
export type HelloMsg = { t: 'hello'; v: number } & JoinRequest;

export type C2S =
  | HelloMsg
  /** c = reloj local del cliente; rtt = último RTT medido por el cliente (para mostrarlo en la sala). */
  | { t: 'ping'; c: number; rtt?: number }
  | { t: 'in'; cmds: InputCmd[] }
  | { t: 'chat'; ch: ChatChannel; text: string }
  | { t: 'quick'; msg: number }
  | { t: 'marker'; pos: Vec3; kind: MarkerKind }
  | { t: 'ready'; ready: boolean }
  | { t: 'team'; team: number }
  | { t: 'loadout'; loadout: ClassLoadout }
  | { t: 'cosmetics'; cosmetics: PlayerCosmetics }
  | { t: 'host'; action: HostAction }
  | { t: 'vote'; choice: number }
  /** Propone una votación de mayoría; `option` = mapa ('change_map') o modo ('next_mode'). */
  | { t: 'vote_start'; kind: StartableVote; option?: string }
  | { t: 'act'; action: GameAction }
  | { t: 'spectate'; target: number | null }
  /** Señalización WebRTC (voz) reenviada a otro jugador de la misma sala. */
  | { t: 'rtc'; to: number; data: string }
  /** Pide un snapshot completo (el decodificador detectó una desincronización). */
  | { t: 'resync' }
  | { t: 'leave' };

export type C2SType = C2S['t'];

// =====================================================================================
// Servidor → cliente
// =====================================================================================
export interface RosterEntry {
  id: number;
  name: string;
  team: number;
  bot: boolean;
  level: number;
  prestige: number;
  cosmetics: PlayerCosmetics;
  primary: WeaponLoadout;
  secondary: WeaponLoadout;
}

export interface MatchStartMsg {
  t: 'start';
  mapId: string;
  modeId: ModeId;
  rules: RulesConfig;
  seed: number;
  tickHz: number;
  roster: RosterEntry[];
  /** Reloj del servidor (ms) al iniciar. */
  startedAt: number;
  matchNumber: number;
  ranked: boolean;
  /** true si el receptor solo observa (equipo espectador). */
  spectator: boolean;
}

export interface XpAward {
  total: number;
  breakdown: Record<string, number>;
}

export interface MatchEndMsg {
  t: 'end';
  result: MatchResult;
  xp: Record<number, XpAward>;
  nextVote: VoteState | null;
  /** Reloj del servidor (ms) en el que la sala vuelve al lobby. */
  returnToLobbyAt: number;
}

export type SnapshotMsg = { t: 's' } & EncodedSnapshot;

export type S2C =
  | {
      t: 'welcome';
      you: number;
      reconnectToken: string;
      serverTime: number;
      tickHz: number;
      room: LobbyState;
      isAdmin: boolean;
      protocol: number;
      /** true si se recuperó una plaza reservada (reconexión). */
      resumed: boolean;
    }
  | { t: 'pong'; c: number; s: number }
  | { t: 'lobby'; room: LobbyState }
  | {
      t: 'chat';
      from: number;
      name: string;
      ch: ChatChannel;
      text: string;
      ts: number;
      /** Mensaje del sistema (from = 0); `key`/`params` permiten localizarlo en el cliente. */
      system?: boolean;
      key?: string;
      params?: Record<string, string | number>;
    }
  | MatchStartMsg
  | SnapshotMsg
  | { t: 'ev'; evs: GameEvent[] }
  | ({ t: 'sb' } & Scoreboard)
  | MatchEndMsg
  | { t: 'err'; code: ErrorCode; msg: string }
  | { t: 'kicked'; reason: string }
  | { t: 'closed'; reason: string }
  | { t: 'rtc'; from: number; data: string }
  /** Cambios de plantilla durante la partida. */
  | { t: 'roster'; joined?: RosterEntry[]; left?: number[]; updated?: RosterEntry[] };

export type S2CType = S2C['t'];

/** Códigos de cierre WebSocket usados por el servidor. */
export const CloseCode = {
  NORMAL: 1000,
  GOING_AWAY: 1001,
  BAD_MESSAGE: 4400,
  AUTH_FAILED: 4401,
  KICKED: 4403,
  NOT_FOUND: 4404,
  HELLO_TIMEOUT: 4408,
  ROOM_FULL: 4409,
  ROOM_CLOSED: 4410,
  /** Otra conexión reclamó la misma plaza (reconexión desde otra pestaña). */
  REPLACED: 4411,
  IN_PROGRESS: 4423,
  VERSION: 4426,
  RATE_LIMITED: 4429,
  ORIGIN: 4430,
  INTERNAL: 4500,
} as const;
export type CloseCodeValue = (typeof CloseCode)[keyof typeof CloseCode];
