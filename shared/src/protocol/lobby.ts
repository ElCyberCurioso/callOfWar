import type { BotDifficulty, ClassLoadout, ModeId, PlayerCosmetics, RulesConfig } from '../types/content';

/**
 * Tipos de la sala de espera (lobby). Compartidos por RoomCore (shared/src/room),
 * el servidor y la UI del cliente.
 */

export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'ended';

export interface RoomSettings {
  mapId: string;
  modeId: ModeId;
  rules: RulesConfig;
  /** IDs de mutadores aplicados (ya incorporados en rules). */
  mutators: string[];
  maxPlayers: number;
  /** Visible en el explorador de salas públicas. */
  isPublic: boolean;
  /** Nombre visible de la sala. */
  name: string;
}

export interface LobbyPlayer {
  id: number;
  name: string;
  /** 0/1 equipos, -1 FFA, 9 espectador. */
  team: number;
  level: number;
  prestige: number;
  ready: boolean;
  /** ms (último medido). */
  ping: number;
  bot: boolean;
  botDifficulty?: BotDifficulty;
  /** false = desconectado con plaza reservada. */
  connected: boolean;
  host: boolean;
  cosmetics: PlayerCosmetics;
  /** Id público del perfil registrado, solo si el servidor verificó su token (amigos, torneos). */
  profileId?: string;
  /**
   * Nivel calculado por el servidor (solo perfiles registrados). `level` es el nivel declarado por el
   * cliente: abre desbloqueos, pero nunca entra en estadísticas ni clasificaciones.
   */
  verifiedLevel?: number;
}

export interface VoteState {
  kind: VoteKind;
  options: string[];
  /** playerId -> índice de opción */
  ballots: Record<number, number>;
  endsAt: number;
  /** Mapa o modo propuesto (votaciones iniciadas por un jugador; sus opciones son 'yes' y 'no'). */
  target?: string;
  /** Jugador que propuso la votación. */
  by?: number;
}

export type VoteKind = 'next_map' | 'change_map' | 'restart' | 'rematch' | 'next_mode' | 'balance';
/** Votaciones que puede proponer cualquier jugador (`next_map` la abre el servidor al acabar). */
export type StartableVote = Exclude<VoteKind, 'next_map'>;
export const STARTABLE_VOTES: readonly StartableVote[] = ['change_map', 'restart', 'rematch', 'next_mode', 'balance'];

/** Enfrentamiento de torneo que se juega en esta sala. */
export interface RoomTournamentInfo {
  code: string;
  matchId: string;
  name: string;
  players: [string, string];
  /** Nombre del ganador cuando el enfrentamiento ya está decidido. */
  winner: string | null;
}

export interface LobbyState {
  code: string;
  phase: RoomPhase;
  hostId: number;
  settings: RoomSettings;
  players: LobbyPlayer[];
  teamsLocked: boolean;
  hasPassword: boolean;
  /** ms de servidor en que termina la cuenta atrás (phase 'countdown'). */
  countdownEndsAt: number | null;
  countdownPaused: boolean;
  vote: VoteState | null;
  /** Número de partida encadenada en esta sala. */
  matchNumber: number;
  /** Presente solo en salas de torneo (sin anfitrión: empieza cuando ambos están listos). */
  tournament?: RoomTournamentInfo;
}

export type HostAction =
  | { a: 'start' }
  | { a: 'pause_countdown'; paused: boolean }
  | { a: 'kick'; id: number }
  | { a: 'transfer'; id: number }
  | { a: 'add_bot'; team?: number; difficulty?: BotDifficulty }
  | { a: 'remove_bot'; id: number }
  | { a: 'bot_difficulty'; id: number | 'all'; difficulty: BotDifficulty }
  | { a: 'balance' }
  | { a: 'lock_teams'; locked: boolean }
  | { a: 'move_team'; id: number; team: number }
  | { a: 'password'; password: string | null }
  | { a: 'visibility'; isPublic: boolean }
  | { a: 'settings'; settings: Partial<Omit<RoomSettings, 'rules'>> & { rules?: Partial<RulesConfig> } }
  | { a: 'restart' }
  | { a: 'end_match' }
  | { a: 'close' };

export type ErrorCode =
  | 'room_not_found'
  | 'room_full'
  | 'bad_password'
  | 'password_required'
  | 'kicked'
  | 'room_closed'
  | 'rate_limited'
  | 'bad_message'
  | 'not_host'
  | 'invalid_action'
  | 'version_mismatch'
  | 'name_invalid'
  | 'in_progress_locked'
  | 'server_full'
  | 'internal';

/** Respuesta HTTP de POST /api/rooms */
export interface CreateRoomResponse {
  code: string;
  /** Credencial de administración independiente (guardar en local). */
  adminToken: string;
  wsUrl: string;
}

/** Respuesta HTTP de GET /api/rooms/:code */
export interface RoomInfoResponse {
  code: string;
  exists: boolean;
  name: string;
  hasPassword: boolean;
  players: number;
  maxPlayers: number;
  phase: RoomPhase;
  mapId: string;
  modeId: ModeId;
  allowJoinInProgress: boolean;
}

/** Entrada del explorador de salas públicas GET /api/rooms */
export interface PublicRoomEntry {
  code: string;
  name: string;
  players: number;
  maxPlayers: number;
  phase: RoomPhase;
  mapId: string;
  modeId: ModeId;
  hasPassword: boolean;
  region: string;
}

/** Datos que un cliente envía al entrar en una sala. */
export interface JoinRequest {
  name: string;
  password?: string;
  /** Token de reconexión emitido por el servidor en 'welcome'. */
  reconnectToken?: string;
  /** Credencial de administración (creador de la sala). */
  adminToken?: string;
  /** ID de perfil persistente opcional + token de sesión. */
  profileId?: string;
  profileToken?: string;
  level: number;
  prestige: number;
  cosmetics: PlayerCosmetics;
  loadout: ClassLoadout;
  /**
   * (Aditivo, opcional) Niveles de arma declarados por el cliente (weaponId → nivel) para validar
   * accesorios/camuflajes del loadout. Si el perfil está verificado, el servidor usa los suyos.
   */
  weaponLevels?: Record<string, number>;
  /** Entrar solo a mirar. Permite entrar con la partida en curso sin ocupar un hueco de jugador en ella. */
  spectate?: boolean;
  /** No mostrar a los amigos que este perfil está en la sala. */
  hidePresence?: boolean;
}
