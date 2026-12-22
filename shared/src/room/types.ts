/**
 * Interfaces inyectadas en RoomCore. RoomCore es independiente del transporte y del entorno:
 * se ejecuta en un Durable Object de Cloudflare, en el servidor Node y en un Web Worker del
 * navegador (entrenamiento sin conexión).
 */
import type { PublicRoomEntry } from '../protocol/lobby';
import type { XpAward } from '../protocol/messages';
import type { IMatchSim, MatchConfig, MatchResult } from '../types/game';
import type { MapDef } from '../types/map';
import type { RoomMapInfo } from './rules';
import type { TournamentRoomRef } from './tournament';

export type TimerHandle = unknown;
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface MatchParticipant {
  id: number;
  name: string;
  /** Solo si el perfil fue verificado con su token. */
  profileId?: string;
  bot: boolean;
  team: number;
  /** Seguía en la sala al terminar (para el bonus de completar partida). */
  finished: boolean;
}

/** Resumen de sala para el registro/explorador (throttled). */
export type RoomSummary = PublicRoomEntry & {
  humans: number;
  isPublic: boolean;
  allowJoinInProgress: boolean;
  /**
   * Perfiles verificados conectados que no ocultan su presencia. Solo para el registro (estado de los
   * amigos): la API pública nunca lo copia a una respuesta.
   */
  profileIds?: string[];
  /** Sala de un enfrentamiento de torneo. */
  tournament?: boolean;
};

/** Cómo acabó un enfrentamiento de torneo según la simulación de la sala. */
export interface TournamentOutcome {
  /** null = empate (se repite). */
  winnerProfileId: string | null;
  /** En el orden de `TournamentRoomRef.players`. */
  scores: [number, number];
  reason: 'played' | 'forfeit';
}

export interface VerifiedProfile {
  level: number;
  prestige: number;
  weaponLevels?: Record<string, number>;
  /** Cosméticos ganados en eventos ("emblem:id", "card:id"), válidos aunque falte nivel. */
  grants?: string[];
}

export interface RoomHost {
  now(): number;
  /** Reloj de alta resolución opcional (métricas de tick). Por defecto now(). */
  perfNow?(): number;
  setInterval(fn: () => void, ms: number): TimerHandle;
  clearInterval(h: TimerHandle): void;
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(h: TimerHandle): void;
  randomBytes(n: number): Uint8Array;
  /** SHA-256 hex (minúsculas) del texto UTF-8. */
  sha256(text: string): Promise<string>;
  loadMap(id: string): Promise<MapDef>;
  createMatchSim(cfg: MatchConfig): IMatchSim;
  /** Persistir resultado (una vez por partida, nunca por tick). */
  persistMatch?(result: MatchResult, participants: MatchParticipant[], xp: Record<number, XpAward>, roomCode: string): Promise<void> | void;
  /** Resultado de una sala de torneo (una vez por partida terminada). */
  onTournamentResult?(ref: TournamentRoomRef, outcome: TournamentOutcome, roomCode: string): Promise<void> | void;
  /** Verifica un perfil persistente (id + token). null = no válido. */
  verifyProfile?(profileId: string, token: string): Promise<VerifiedProfile | null>;
  onSummary?(summary: RoomSummary): void;
  /** Ya no quedan humanos conectados (la capa DO/Node programa la caducidad). */
  onEmpty?(): void;
  /** La sala se cerró definitivamente. */
  onClosed?(): void;
  /** El estado serializable de lobby cambió (persistir `serialize()` para hibernación). */
  onStateChange?(): void;
  log(level: LogLevel, msg: string, data?: unknown): void;
  region: string;
}

export interface RoomConnection {
  send(text: string): void;
  close(code: number, reason: string): void;
  /** Bytes pendientes de envío (contrapresión). */
  bufferedAmount?(): number;
  /** Identificador opaco del cliente remoto (p. ej. hash de IP) para límites. */
  remoteId: string;
  /**
   * Llamado cuando la conexión queda asociada a un jugador (unión o reconexión). El Durable Object
   * lo guarda en el attachment del socket para re-vincularlo tras hibernar.
   */
  onJoined?(playerId: number): void;
}

export interface RoomCoreOptions {
  adminTokenHash?: string;
  tickHz?: number;
  maxPlayers?: number;
  /** Catálogo de mapas (por defecto el de shared/src/maps). */
  maps?: RoomMapInfo[];
  /** Umbral de bytes en cola a partir del cual se omiten snapshots. */
  backpressureBytes?: number;
  /** Sala de torneo: solo juegan esos dos perfiles, sin anfitrión, bots ni votaciones. */
  tournament?: TournamentRoomRef;
  /** % de XP extra en el modo destacado de la semana (servidor: EVENT_XP_BONUS). */
  eventXpPct?: number;
}

export interface RoomMetrics {
  phase: string;
  players: number;
  humans: number;
  connections: number;
  ticks: number;
  tickAvgMs: number;
  tickP95Ms: number;
  tickMaxMs: number;
  msgsIn: number;
  msgsOut: number;
  bytesOut: number;
  snapshotsSent: number;
  snapshotsDropped: number;
  snapshotBytes: number;
  invalidMessages: number;
  rateLimited: number;
  inputAnomalies: number;
}
