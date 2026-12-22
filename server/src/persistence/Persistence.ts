/**
 * Persistencia de perfiles, estadísticas, historial, clasificaciones y amigos.
 * Implementaciones: D1Persistence (Cloudflare D1 / SQLite) y MemoryPersistence (+ fichero JSON en Node).
 */
import type { MatchParticipant } from '@zf/shared/room/types';
import type { XpAward } from '@zf/shared/protocol/messages';
import type { MatchResult } from '@zf/shared/types/game';

export type LeaderboardMetric = 'xp' | 'kills' | 'wins' | 'kd';
export const LEADERBOARD_METRICS: readonly LeaderboardMetric[] = ['xp', 'kills', 'wins', 'kd'];
/** Partidas mínimas para aparecer en la clasificación de K/D. */
export const KD_MIN_MATCHES = 5;
export const MAX_FRIENDS = 200;
export const MAX_BLOCKS = 200;
export const MAX_SYNC_BYTES = 64 * 1024;

export interface ProfileStats {
  matches: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  shots: number;
  hits: number;
  headshots: number;
  damage: number;
  objectives: number;
  timePlayedMs: number;
  bestStreak: number;
  kd: number;
  accuracy: number;
}

export interface WeaponStatRow {
  weaponId: string;
  kills: number;
  shots: number;
  hits: number;
  headshots: number;
  xp: number;
  level: number;
}

export interface PublicProfile {
  id: string;
  name: string;
  xp: number;
  level: number;
  prestige: number;
  createdAt: number;
  lastSeen: number;
  stats: ProfileStats;
  weapons: WeaponStatRow[];
  /** Desafío del evento de la semana según el servidor. */
  event: { key: string; progress: number; done: boolean };
  grants: string[];
}

export interface MatchHistoryEntry {
  matchId: string;
  roomCode: string;
  modeId: string;
  mapId: string;
  ranked: boolean;
  reason: string;
  endedAt: number;
  durationMs: number;
  team: number;
  won: boolean;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  xp: number;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  name: string;
  level: number;
  prestige: number;
  value: number;
  matches: number;
}

/** 'friend' = aceptada por los dos; 'sent' / 'received' = solicitud pendiente en cada sentido. */
export type FriendStatus = 'friend' | 'sent' | 'received';

export interface FriendEntry {
  id: string;
  name: string;
  level: number;
  status: FriendStatus;
  /** Última actividad; 0 si la amistad aún no es mutua (dato privado). */
  lastSeen: number;
  since: number;
}

export interface BlockEntry {
  id: string;
  name: string;
}

export interface TournamentDoc {
  data: string;
  version: number;
}

export interface SyncBlob {
  data: string;
  updatedAt: number;
}

export interface VerifiedProfileData {
  level: number;
  prestige: number;
  weaponLevels: Record<string, number>;
  /** Cosméticos concedidos por eventos. */
  grants: string[];
}

export interface MatchRecordInput {
  matchId: string;
  roomCode: string;
  result: MatchResult;
  participants: MatchParticipant[];
  xp: Record<number, XpAward>;
  endedAt: number;
}

/** 'ok' = solicitud enviada; 'accepted' = la otra persona ya la había pedido: sois amigos. */
export type AddFriendResult = 'ok' | 'accepted' | 'not_found' | 'self' | 'limit' | 'exists' | 'blocked';
export type BlockResult = 'ok' | 'not_found' | 'self' | 'limit' | 'exists';
export type PrestigeResult = { ok: true; prestige: number } | { ok: false; reason: 'not_found' | 'level' | 'max'; level?: number };

export interface Persistence {
  createProfile(p: { id: string; name: string; tokenHash: string; now: number }): Promise<void>;
  getProfile(id: string): Promise<PublicProfile | null>;
  /** Compara el hash del token en tiempo constante. */
  verifyToken(id: string, tokenHash: string): Promise<boolean>;
  /** Datos de progresión de un perfil verificado (para validar loadouts en la sala). */
  getProgress(id: string): Promise<VerifiedProfileData | null>;
  saveSync(id: string, data: string, now: number): Promise<void>;
  getSync(id: string): Promise<SyncBlob | null>;
  recordMatch(m: MatchRecordInput): Promise<void>;
  leaderboard(metric: LeaderboardMetric, limit: number): Promise<LeaderboardEntry[]>;
  matchHistory(id: string, limit: number): Promise<MatchHistoryEntry[]>;
  /** Solicita la amistad o acepta la pendiente. */
  addFriend(id: string, targetId: string, now: number): Promise<AddFriendResult>;
  /** Amigos y solicitudes (enviadas y recibidas). */
  listFriends(id: string): Promise<FriendEntry[]>;
  /** Deshace la amistad en los dos sentidos (también cancela o rechaza solicitudes). */
  removeFriend(id: string, targetId: string): Promise<boolean>;
  /** Bloquea: rompe la amistad y las solicitudes, e impide nuevas en los dos sentidos. */
  addBlock(id: string, targetId: string, now: number): Promise<BlockResult>;
  listBlocks(id: string): Promise<BlockEntry[]>;
  removeBlock(id: string, targetId: string): Promise<boolean>;
  /** Sube de prestigio si el nivel verificado es el máximo. */
  prestige(id: string): Promise<PrestigeResult>;
  /** false = el código ya existe. */
  createTournament(code: string, data: string, now: number): Promise<boolean>;
  getTournament(code: string): Promise<TournamentDoc | null>;
  /** Guarda solo si la versión sigue siendo `version` (concurrencia optimista). */
  saveTournament(code: string, data: string, version: number, now: number): Promise<boolean>;
  pruneTournaments(olderThan: number): Promise<void>;
}

/** ¿Ganó el participante? (equipo ganador o ganador individual en FFA). */
export function participantWon(result: MatchResult, p: MatchParticipant): boolean {
  if (result.winnerTeam !== null && p.team !== -1) return p.team === result.winnerTeam;
  return result.winnerId !== null && result.winnerId === p.id;
}

/** Hay un ganador definido (no empate). */
export function hasWinner(result: MatchResult): boolean {
  return result.winnerTeam !== null || result.winnerId !== null;
}

export function emptyStats(): ProfileStats {
  return {
    matches: 0,
    wins: 0,
    losses: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    score: 0,
    shots: 0,
    hits: 0,
    headshots: 0,
    damage: 0,
    objectives: 0,
    timePlayedMs: 0,
    bestStreak: 0,
    kd: 0,
    accuracy: 0,
  };
}

export function deriveRatios(s: ProfileStats): ProfileStats {
  s.kd = Math.round((s.kills / Math.max(1, s.deaths)) * 100) / 100;
  s.accuracy = s.shots > 0 ? Math.round((s.hits / s.shots) * 1000) / 1000 : 0;
  return s;
}

/** Entero no negativo acotado (defensa frente a estadísticas corruptas). */
export function nn(v: unknown, max = 1e9): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
