/**
 * RoomCore: sala de espera + orquestación de partida, independiente del transporte.
 *
 * Responsabilidades: unión (hello) y reconexión con plaza reservada, anfitrión y acciones de
 * anfitrión, equipos, bots, chat, ajustes validados, cuenta atrás, ciclo de vida de la partida
 * (MatchSim autoritativa + bucle de tick + snapshots delta + eventos enrutados), fin de partida,
 * XP, votación del siguiente mapa, vuelta al lobby, límites de tasa y validación.
 */
import {
  CHAT_RATE_PER_10S,
  DEFAULT_TICK_HZ,
  LOBBY_COUNTDOWN_MS,
  MAX_PLAYERS_PER_ROOM,
  MAX_QUEUED_INPUTS,
  MAX_TICK_HZ,
  MIN_TICK_HZ,
  MSG_BURST,
  MSG_RATE_PER_SEC,
  POST_MATCH_MS,
  PROTOCOL_VERSION,
  RECONNECT_GRACE_MS,
  SIM_HZ,
  SPECTATOR_TEAM,
  TEAM_A,
  TEAM_B,
  TEAM_NONE,
} from '../constants/index';
import { BOT_NAMES, BOT_PROFILE_IDS } from '../content/bots';
import { DEFAULT_CLASSES, sanitizeLoadout } from '../content/classes';
import { DEFAULT_COSMETICS, OPERATORS } from '../content/cosmetics';
import { MAX_LEVEL } from '../content/progression';
import { MODE_BY_ID } from '../content/modes';
import type { ValidateContext } from '../content/types';
import { SnapshotEncoder, roundDeep, utf8Length } from '../protocol/codec';
import type {
  ErrorCode,
  HostAction,
  LobbyPlayer,
  LobbyState,
  RoomPhase,
  RoomSettings,
  StartableVote,
  VoteState,
} from '../protocol/lobby';
import { CloseCode, HELLO_TIMEOUT_MS } from '../protocol/messages';
import type { C2S, ChatChannel, HelloMsg, RosterEntry, S2C, XpAward } from '../protocol/messages';
import { nameKey, sanitizeChat, sanitizeName, sanitizeRoomName } from '../protocol/sanitize';
import { parseC2SDetailed } from '../protocol/validate';
import type { InputCmd } from '../sim/input';
import type { BotDifficulty, BotProfile, ClassLoadout, ModeId, PlayerCosmetics, RulesConfig } from '../types/content';
import type {
  GameAction,
  GameEvent,
  IMatchSim,
  MatchConfig,
  MatchResult,
  OutEvent,
  PlayerMatchStats,
  Scoreboard,
  SimPlayerInit,
  SnapshotData,
} from '../types/game';
import type { Vec3 } from '../types/math';
import { DEFAULT_MAP_CATALOG } from './catalog';
import { generateToken, randomSeed, timingSafeEqual } from './codes';
import { balanceTeams, clampLevel, clampPrestige, computeXp, sanitizeCosmetics } from './helpers';
import { DEFAULT_EVENT_XP_PCT, eventXpPct } from './events';
import { SlidingWindow, TokenBucket } from './rateLimit';
import { buildRules, isRanked, mapSupportsMode, sanitizeMutators } from './rules';
import type { RoomMapInfo } from './rules';
import type {
  MatchParticipant,
  RoomConnection,
  RoomCoreOptions,
  RoomHost,
  RoomMetrics,
  RoomSummary,
  TimerHandle,
  TournamentOutcome,
  VerifiedProfile,
} from './types';
import type { TournamentRoomRef } from './tournament';

// ------------------------------------------------------------------ constantes internas
/** Mensajes inválidos tolerados antes de expulsar (se recuperan 1 cada 10 s). */
/** Contraseñas erróneas permitidas por cliente remoto y ventana. */
export const AUTH_FAIL_LIMIT = 5;
export const AUTH_FAIL_WINDOW_MS = 60_000;
export const INVALID_MSG_LIMIT = 10;
/** Contrapresión por defecto: bytes en cola por encima de los cuales se omiten snapshots. */
export const DEFAULT_BACKPRESSURE_BYTES = 256 * 1024;
/** Mensajes en cola mientras se autentica el hello. */
const MAX_PENDING_QUEUE = 64;
/** Conexiones sin unir simultáneas permitidas. */
const MAX_PENDING_CONNS = 24;
/** Intervalo mínimo entre scoreboards. */
const SCOREBOARD_INTERVAL_MS = 1000;
/** Throttle de resúmenes al registro. */
const SUMMARY_INTERVAL_MS = 2000;
/** Retardo tras votar todos antes de volver al lobby. */
const ALL_VOTED_DELAY_MS = 3000;
/** Opciones de la votación de siguiente mapa. */
const VOTE_OPTIONS = 3;
/** Señalización WebRTC: tasa por conexión. */
export const RTC_RATE_PER_SEC = 20;
export const RTC_BURST = 60;
/** Duración de una votación propuesta por un jugador. */
export const POLL_MS = 30_000;
/** Espera de quien propuso una votación antes de proponer otra. */
export const POLL_COOLDOWN_MS = 60_000;
/** Respiro de toda la sala tras una votación rechazada. */
export const POLL_ROOM_COOLDOWN_MS = 10_000;
const SERIAL_VERSION = 1;

type ConnPhase = 'pending' | 'auth' | 'joined' | 'closed';

interface ConnState {
  conn: RoomConnection;
  serial: number;
  phase: ConnPhase;
  playerId: number | null;
  helloTimer: TimerHandle | null;
  bucket: TokenBucket;
  violations: TokenBucket;
  invalid: TokenBucket;
  rtc: TokenBucket;
  inputBudget: TokenBucket;
  chat: SlidingWindow;
  lastRateErrAt: number;
  lastResyncAt: number;
  queue: string[];
  encoder: SnapshotEncoder;
  lastSeq: number;
  inputsThisTick: number;
  inputAnomalies: number;
  lastAnomalyLogAt: number;
  bytesOut: number;
  droppedSnapshots: number;
}

interface PlayerRec {
  id: number;
  name: string;
  key: string;
  team: number;
  level: number;
  prestige: number;
  ready: boolean;
  ping: number;
  lastPingBroadcast: number;
  bot: boolean;
  botDifficulty?: BotDifficulty;
  botProfile?: BotProfile;
  connected: boolean;
  cosmetics: PlayerCosmetics;
  loadout: ClassLoadout;
  weaponLevels: Record<string, number>;
  /** Nivel que abre desbloqueos: el mayor entre el declarado y el verificado. */
  unlockLevel: number;
  /** Nivel calculado por el servidor (perfiles registrados). */
  verifiedLevel?: number;
  /** Cosméticos de eventos concedidos por el servidor. */
  grants?: string[];
  hidePresence?: boolean;
  profileId?: string;
  tokenHash?: string;
  isAdmin: boolean;
  joinOrder: number;
  conn: ConnState | null;
  reserveUntil: number | null;
  reserveTimer: TimerHandle | null;
  inMatch: boolean;
}

interface MatchCtx {
  sim: IMatchSim;
  startedAt: number;
  seed: number;
  mapId: string;
  modeId: ModeId;
  rules: RulesConfig;
  ranked: boolean;
  tickTimer: TimerHandle | null;
  lastSbAt: number;
  lastSbJson: string;
  participants: Map<number, MatchParticipant>;
  positions: Map<number, Vec3>;
}

/** Forma serializada (solo estado de lobby) para hibernación de Durable Objects. */
export interface RoomSerialized {
  v: number;
  code: string;
  settings: RoomSettings;
  ruleOverrides: Partial<RulesConfig>;
  hostId: number;
  teamsLocked: boolean;
  passwordHash: string | null;
  salt: string;
  adminTokenHash: string | null;
  matchNumber: number;
  nextId: number;
  joinCounter: number;
  closed: boolean;
  bans: { names: string[]; tokens: string[]; profiles: string[] };
  players: Array<
    Omit<PlayerRec, 'conn' | 'reserveTimer' | 'inMatch' | 'lastPingBroadcast'> & { wasConnected: boolean }
  >;
  tickHz: number;
  capacity: number;
  tournament?: TournamentRoomRef | null;
  tournamentWinner?: string | null;
}

const BOT_LEVEL: Record<BotDifficulty, number> = { recruit: 4, normal: 15, veteran: 30, expert: 48 };

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]!;
}

export class RoomCore {
  readonly code: string;
  private readonly host: RoomHost;
  readonly tickHz: number;
  private capacity: number;
  private readonly maps: RoomMapInfo[];
  private readonly backpressureBytes: number;
  private adminTokenHash: string | null;

  private phase: RoomPhase = 'lobby';
  private settings: RoomSettings;
  private ruleOverrides: Partial<RulesConfig> = {};
  private readonly players = new Map<number, PlayerRec>();
  private hostId = 0;
  private teamsLocked = false;
  private passwordHash: string | null = null;
  private salt: string;
  private matchNumber = 1;
  private nextId = 1;
  private joinCounter = 0;
  private readonly bans = { names: new Set<string>(), tokens: new Set<string>(), profiles: new Set<string>() };
  private readonly conns = new Map<RoomConnection, ConnState>();
  private connSerial = 0;
  private closed = false;

  private countdownEndsAt: number | null = null;
  private countdownPaused = false;
  private countdownRemaining = 0;
  private countdownTimer: TimerHandle | null = null;
  private loadingMatch = false;

  private match: MatchCtx | null = null;
  private vote: VoteState | null = null;
  private voteTimer: TimerHandle | null = null;
  private returnToLobbyAt = 0;
  private pollTimer: TimerHandle | null = null;
  private readonly pollBy = new Map<number, number>();
  private pollBlockedUntil = 0;
  /** Modo aprobado en votación durante la partida: se aplica al volver al lobby. */
  private pendingMode: ModeId | null = null;

  private tournament: TournamentRoomRef | null;
  /** Perfil ganador del enfrentamiento (la sala ya no admite más partidas). */
  private tournamentWinner: string | null = null;
  private readonly eventXpPct: number;

  private dirtyLobby = false;
  private dirtyState = false;
  private flushing = false;
  private hadHumans = false;
  private summaryTimer: TimerHandle | null = null;
  private lastSummaryAt = -Infinity;
  private lastSummaryJson = '';

  private readonly tickTimes: number[] = [];
  private readonly m = {
    ticks: 0,
    tickMaxMs: 0,
    msgsIn: 0,
    msgsOut: 0,
    bytesOut: 0,
    snapshotsSent: 0,
    snapshotsDropped: 0,
    snapshotBytes: 0,
    invalidMessages: 0,
    rateLimited: 0,
    inputAnomalies: 0,
  };

  constructor(code: string, host: RoomHost, opts: RoomCoreOptions = {}) {
    this.code = code;
    this.host = host;
    this.tickHz = Math.min(MAX_TICK_HZ, Math.max(MIN_TICK_HZ, Math.round(opts.tickHz ?? DEFAULT_TICK_HZ)));
    this.capacity = Math.min(MAX_PLAYERS_PER_ROOM, Math.max(1, Math.round(opts.maxPlayers ?? MAX_PLAYERS_PER_ROOM)));
    this.maps = opts.maps && opts.maps.length ? opts.maps : DEFAULT_MAP_CATALOG;
    this.backpressureBytes = opts.backpressureBytes ?? DEFAULT_BACKPRESSURE_BYTES;
    this.adminTokenHash = opts.adminTokenHash ?? null;
    this.tournament = opts.tournament ?? null;
    this.eventXpPct = opts.eventXpPct ?? DEFAULT_EVENT_XP_PCT;
    this.salt = generateToken((n) => host.randomBytes(n), 12);
    const modeId: ModeId = 'tdm';
    const map = this.maps.find((mp) => mapSupportsMode(mp, MODE_BY_ID[modeId])) ?? this.maps[0];
    this.settings = {
      mapId: map ? map.id : 'foundry',
      modeId,
      rules: buildRules(modeId, {}, []),
      mutators: [],
      maxPlayers: this.capacity,
      isPublic: false,
      name: `Sala ${code}`,
    };
  }

  // =====================================================================================
  // API pública
  // =====================================================================================

  /** Configuración inicial (creación por HTTP). Acepta el mismo parche que la acción 'settings'. */
  async configure(init: {
    name?: string;
    isPublic?: boolean;
    password?: string | null;
    settings?: Extract<HostAction, { a: 'settings' }>['settings'];
  }): Promise<void> {
    const pwHash = init.password ? await this.hashPassword(init.password) : null;
    this.run(() => {
      if (init.settings) this.applySettings(init.settings, true);
      if (init.name !== undefined) {
        const n = sanitizeRoomName(init.name);
        if (n) this.settings.name = n;
      }
      if (init.isPublic !== undefined) this.settings.isPublic = init.isPublic;
      if (pwHash) this.passwordHash = pwHash;
      this.markLobby();
    });
  }

  handleOpen(conn: RoomConnection): void {
    this.run(() => {
      if (this.closed) {
        this.rawSend(conn, { t: 'closed', reason: 'room_closed' });
        conn.close(CloseCode.ROOM_CLOSED, 'room closed');
        return;
      }
      let pending = 0;
      for (const c of this.conns.values()) if (c.phase === 'pending' || c.phase === 'auth') pending++;
      if (pending >= MAX_PENDING_CONNS) {
        this.rawSend(conn, { t: 'err', code: 'rate_limited', msg: 'too many pending connections' });
        conn.close(CloseCode.RATE_LIMITED, 'too many pending connections');
        return;
      }
      const cs = this.newConnState(conn, 'pending');
      cs.helloTimer = this.host.setTimeout(() => {
        this.run(() => {
          cs.helloTimer = null;
          if (cs.phase === 'pending') this.closeConn(cs, CloseCode.HELLO_TIMEOUT, 'hello timeout');
        });
      }, HELLO_TIMEOUT_MS);
    });
  }

  handleMessage(conn: RoomConnection, raw: unknown): void {
    this.run(() => {
      const cs = this.conns.get(conn);
      if (!cs || cs.phase === 'closed') return;
      this.m.msgsIn++;
      const now = this.host.now();
      if (!cs.bucket.take(now)) {
        this.m.rateLimited++;
        if (now - cs.lastRateErrAt > 1000) {
          cs.lastRateErrAt = now;
          this.sendErr(cs, 'rate_limited', 'too many messages');
        }
        if (!cs.violations.take(now)) this.closeConn(cs, CloseCode.RATE_LIMITED, 'rate limited');
        return;
      }
      if (cs.phase === 'auth') {
        if (cs.queue.length < MAX_PENDING_QUEUE && typeof raw === 'string') cs.queue.push(raw);
        return;
      }
      const parsed = parseC2SDetailed(raw);
      if ('error' in parsed) {
        this.invalid(cs, parsed.error);
        return;
      }
      this.dispatch(cs, parsed.msg);
    });
  }

  handleClose(conn: RoomConnection): void {
    this.run(() => {
      const cs = this.conns.get(conn);
      if (!cs) return;
      this.dropConn(cs);
    });
  }

  /**
   * Re-vincula un socket ya unido tras despertar de hibernación (Durable Objects). No envía
   * `welcome`: el cliente sigue conectado y con su estado.
   */
  reattach(conn: RoomConnection, playerId: number): boolean {
    return this.run(() => {
      const p = this.players.get(playerId);
      if (!p || p.bot || this.closed) return false;
      const cs = this.newConnState(conn, 'joined');
      cs.playerId = p.id;
      if (p.conn && p.conn !== cs) this.closeConn(p.conn, CloseCode.REPLACED, 'replaced');
      p.conn = cs;
      p.connected = true;
      this.clearReservation(p);
      this.markLobby();
      return true;
    });
  }

  getLobbyState(): LobbyState {
    const st: LobbyState = {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      settings: structuredCloneJson(this.settings),
      players: [...this.players.values()].sort((a, b) => a.joinOrder - b.joinOrder).map((p) => this.lobbyPlayer(p)),
      teamsLocked: this.teamsLocked,
      hasPassword: this.passwordHash !== null,
      countdownEndsAt: this.countdownEndsAt,
      countdownPaused: this.countdownPaused,
      vote: this.vote ? structuredCloneJson(this.vote) : null,
      matchNumber: this.matchNumber,
    };
    const t = this.tournament;
    if (t) {
      st.tournament = {
        code: t.code,
        matchId: t.matchId,
        name: t.name,
        players: [t.players[0].name, t.players[1].name],
        winner: this.tournamentWinner ? (t.players.find((x) => x.profileId === this.tournamentWinner)?.name ?? '?') : null,
      };
    }
    return st;
  }

  getSummary(): RoomSummary {
    let humans = 0;
    const profileIds: string[] = [];
    for (const p of this.players.values()) {
      if (p.bot) continue;
      humans++;
      if (p.profileId && p.connected && !p.hidePresence) profileIds.push(p.profileId);
    }
    return {
      code: this.code,
      name: this.settings.name,
      players: this.players.size,
      maxPlayers: this.settings.maxPlayers,
      phase: this.phase,
      mapId: this.settings.mapId,
      modeId: this.settings.modeId,
      hasPassword: this.passwordHash !== null,
      region: this.host.region,
      humans,
      isPublic: this.settings.isPublic,
      allowJoinInProgress: this.settings.rules.allowJoinInProgress,
      ...(profileIds.length ? { profileIds } : {}),
      ...(this.tournament ? { tournament: true } : {}),
    };
  }

  /** Humanos con socket abierto. */
  connectedHumans(): number {
    let n = 0;
    for (const p of this.players.values()) if (!p.bot && p.connected) n++;
    return n;
  }

  isEmpty(): boolean {
    return this.connectedHumans() === 0;
  }

  isClosed(): boolean {
    return this.closed;
  }

  getPhase(): RoomPhase {
    return this.phase;
  }

  /** true mientras hay partida en curso (el bucle de tick está activo). */
  isTicking(): boolean {
    return this.match?.tickTimer != null;
  }

  /** Acceso de diagnóstico/pruebas a la simulación actual. */
  getSim(): IMatchSim | null {
    return this.match?.sim ?? null;
  }

  /** Intentos de contraseña fallidos por cliente remoto (ventana fija). */
  private readonly authFails = new Map<string, { start: number; count: number }>();

  private authBlocked(remoteId: string): boolean {
    const w = this.authFails.get(remoteId);
    return !!w && this.host.now() - w.start < AUTH_FAIL_WINDOW_MS && w.count >= AUTH_FAIL_LIMIT;
  }

  private noteAuthFail(remoteId: string): void {
    const now = this.host.now();
    let w = this.authFails.get(remoteId);
    if (!w || now - w.start >= AUTH_FAIL_WINDOW_MS) {
      w = { start: now, count: 0 };
      this.authFails.set(remoteId, w);
    }
    w.count++;
    if (this.authFails.size > 1000) {
      for (const [k, v] of this.authFails) if (now - v.start >= AUTH_FAIL_WINDOW_MS) this.authFails.delete(k);
    }
  }

  getMetrics(): RoomMetrics {
    let humans = 0;
    for (const p of this.players.values()) if (!p.bot) humans++;
    const avg = this.tickTimes.length ? this.tickTimes.reduce((a, b) => a + b, 0) / this.tickTimes.length : 0;
    return {
      phase: this.phase,
      players: this.players.size,
      humans,
      connections: this.conns.size,
      ticks: this.m.ticks,
      tickAvgMs: avg,
      tickP95Ms: percentile(this.tickTimes, 0.95),
      tickMaxMs: this.m.tickMaxMs,
      msgsIn: this.m.msgsIn,
      msgsOut: this.m.msgsOut,
      bytesOut: this.m.bytesOut,
      snapshotsSent: this.m.snapshotsSent,
      snapshotsDropped: this.m.snapshotsDropped,
      snapshotBytes: this.m.snapshotBytes,
      invalidMessages: this.m.invalidMessages,
      rateLimited: this.m.rateLimited,
      inputAnomalies: this.m.inputAnomalies,
    };
  }

  /** Cierra la sala notificando a todos (también la usa la acción de anfitrión 'close'). */
  close(reason = 'room_closed'): void {
    this.run(() => this.closeRoom(reason));
  }

  /** Detiene temporizadores sin notificar (apagado del proceso / pruebas). */
  shutdown(): void {
    this.stopMatchTimers();
    this.clearCountdown();
    this.clearPollTimer();
    if (this.voteTimer) this.host.clearTimeout(this.voteTimer);
    this.voteTimer = null;
    if (this.summaryTimer) this.host.clearTimeout(this.summaryTimer);
    this.summaryTimer = null;
    for (const p of this.players.values()) this.clearReservation(p);
    for (const cs of this.conns.values()) {
      if (cs.helloTimer) this.host.clearTimeout(cs.helloTimer);
      cs.helloTimer = null;
    }
  }

  // ---------------------------------------------------------------- serialización
  serialize(): RoomSerialized {
    return {
      v: SERIAL_VERSION,
      code: this.code,
      settings: structuredCloneJson(this.settings),
      ruleOverrides: structuredCloneJson(this.ruleOverrides),
      hostId: this.hostId,
      teamsLocked: this.teamsLocked,
      passwordHash: this.passwordHash,
      salt: this.salt,
      adminTokenHash: this.adminTokenHash,
      matchNumber: this.matchNumber,
      nextId: this.nextId,
      joinCounter: this.joinCounter,
      closed: this.closed,
      bans: { names: [...this.bans.names], tokens: [...this.bans.tokens], profiles: [...this.bans.profiles] },
      players: [...this.players.values()].map((p) => {
        const { conn: _c, reserveTimer: _r, inMatch: _i, lastPingBroadcast: _l, ...rest } = p;
        return { ...structuredCloneJson(rest), wasConnected: p.connected };
      }),
      tickHz: this.tickHz,
      capacity: this.capacity,
      tournament: this.tournament,
      tournamentWinner: this.tournamentWinner,
    };
  }

  /**
   * Restaura una sala serializada. Los humanos quedan desconectados con plaza reservada hasta que
   * la capa de transporte llame a `reattach` con sus sockets vivos. Una partida en curso NO se
   * restaura (la sala vuelve al lobby).
   */
  static restore(data: RoomSerialized, host: RoomHost, opts: RoomCoreOptions = {}): RoomCore {
    const core = new RoomCore(data.code, host, {
      ...opts,
      adminTokenHash: data.adminTokenHash ?? undefined,
      tickHz: opts.tickHz ?? data.tickHz,
      maxPlayers: data.capacity,
      tournament: data.tournament ?? undefined,
    });
    core.tournamentWinner = data.tournamentWinner ?? null;
    core.settings = data.settings;
    core.ruleOverrides = data.ruleOverrides ?? {};
    core.hostId = data.hostId;
    core.teamsLocked = data.teamsLocked;
    core.passwordHash = data.passwordHash;
    core.salt = data.salt;
    core.matchNumber = data.matchNumber;
    core.nextId = data.nextId;
    core.joinCounter = data.joinCounter;
    core.closed = data.closed;
    for (const n of data.bans.names) core.bans.names.add(n);
    for (const t of data.bans.tokens) core.bans.tokens.add(t);
    for (const pr of data.bans.profiles) core.bans.profiles.add(pr);
    const now = host.now();
    for (const sp of data.players) {
      const { wasConnected, ...rest } = sp;
      const p: PlayerRec = {
        ...rest, unlockLevel: rest.unlockLevel ?? rest.level, conn: null, reserveTimer: null, inMatch: false, lastPingBroadcast: 0, ready: false,
      };
      p.connected = p.bot;
      core.players.set(p.id, p);
      if (!p.bot) {
        const until = wasConnected ? now + RECONNECT_GRACE_MS : (sp.reserveUntil ?? now);
        core.reserveSeat(p, Math.max(0, until - now));
      }
    }
    core.hadHumans = false;
    return core;
  }

  // =====================================================================================
  // Infraestructura interna
  // =====================================================================================

  private run<T>(fn: () => T): T {
    try {
      return fn();
    } catch (err) {
      this.host.log('error', 'room handler error', { code: this.code, err: String((err as Error)?.stack ?? err) });
      throw err;
    } finally {
      this.flush();
    }
  }

  private flush(): void {
    if (this.flushing) return;
    this.flushing = true;
    try {
      if (this.dirtyLobby) {
        this.dirtyLobby = false;
        this.broadcast({ t: 'lobby', room: this.getLobbyState() });
        this.scheduleSummary();
      }
      if (this.dirtyState) {
        this.dirtyState = false;
        this.host.onStateChange?.();
      }
      const humans = this.connectedHumans();
      if (humans > 0) this.hadHumans = true;
      else if (this.hadHumans) {
        this.hadHumans = false;
        this.host.onEmpty?.();
      }
    } finally {
      this.flushing = false;
    }
  }

  private markLobby(): void {
    this.dirtyLobby = true;
    this.dirtyState = true;
  }

  private scheduleSummary(): void {
    if (!this.host.onSummary || this.summaryTimer) return;
    const now = this.host.now();
    const wait = this.lastSummaryAt + SUMMARY_INTERVAL_MS - now;
    if (wait <= 0) this.emitSummary();
    else
      this.summaryTimer = this.host.setTimeout(() => {
        this.summaryTimer = null;
        this.emitSummary();
      }, wait);
  }

  private emitSummary(): void {
    const s = this.getSummary();
    const json = JSON.stringify(s);
    this.lastSummaryAt = this.host.now();
    if (json === this.lastSummaryJson) return;
    this.lastSummaryJson = json;
    try {
      this.host.onSummary?.(s);
    } catch (err) {
      this.host.log('warn', 'onSummary failed', String(err));
    }
  }

  private newConnState(conn: RoomConnection, phase: ConnPhase): ConnState {
    const now = this.host.now();
    const cs: ConnState = {
      conn,
      serial: ++this.connSerial,
      phase,
      playerId: null,
      helloTimer: null,
      bucket: new TokenBucket(MSG_BURST, MSG_RATE_PER_SEC, now),
      violations: new TokenBucket(MSG_BURST, MSG_RATE_PER_SEC / 10, now),
      invalid: new TokenBucket(INVALID_MSG_LIMIT, 0.1, now),
      rtc: new TokenBucket(RTC_BURST, RTC_RATE_PER_SEC, now),
      inputBudget: new TokenBucket(MAX_QUEUED_INPUTS * 2, SIM_HZ * 1.25, now),
      chat: new SlidingWindow(CHAT_RATE_PER_10S, 10_000),
      lastRateErrAt: -Infinity,
      lastResyncAt: -Infinity,
      queue: [],
      encoder: new SnapshotEncoder(),
      lastSeq: -1,
      inputsThisTick: 0,
      inputAnomalies: 0,
      lastAnomalyLogAt: -Infinity,
      bytesOut: 0,
      droppedSnapshots: 0,
    };
    this.conns.set(conn, cs);
    return cs;
  }

  private rawSend(conn: RoomConnection, msg: S2C): void {
    try {
      conn.send(JSON.stringify(msg));
    } catch {
      /* socket ya cerrado */
    }
  }

  private sendText(cs: ConnState, text: string): number {
    if (cs.phase === 'closed') return 0;
    try {
      cs.conn.send(text);
    } catch (err) {
      this.host.log('debug', 'send failed', String(err));
      return 0;
    }
    const bytes = utf8Length(text);
    cs.bytesOut += bytes;
    this.m.bytesOut += bytes;
    this.m.msgsOut++;
    return bytes;
  }

  private send(cs: ConnState, msg: S2C): void {
    this.sendText(cs, JSON.stringify(msg));
  }

  private sendErr(cs: ConnState, code: ErrorCode, msg: string): void {
    this.send(cs, { t: 'err', code, msg });
  }

  /** Envía a todas las conexiones unidas (filtro opcional por jugador). */
  private broadcast(msg: S2C, filter?: (p: PlayerRec) => boolean): void {
    const text = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (!p.conn || p.conn.phase !== 'joined') continue;
      if (filter && !filter(p)) continue;
      this.sendText(p.conn, text);
    }
  }

  private closeConn(cs: ConnState, code: number, reason: string): void {
    if (cs.phase === 'closed') return;
    try {
      cs.conn.close(code, reason);
    } catch {
      /* ignore */
    }
    this.dropConn(cs);
  }

  /** Quita la conexión del registro y gestiona la desconexión del jugador (plaza reservada). */
  private dropConn(cs: ConnState): void {
    if (cs.helloTimer) this.host.clearTimeout(cs.helloTimer);
    cs.helloTimer = null;
    const wasJoined = cs.phase === 'joined';
    cs.phase = 'closed';
    this.conns.delete(cs.conn);
    if (!wasJoined || cs.playerId === null) return;
    const p = this.players.get(cs.playerId);
    if (!p || p.conn !== cs) return;
    p.conn = null;
    p.connected = false;
    if (this.match && p.inMatch) this.match.sim.setPlayerConnected(p.id, false);
    this.reserveSeat(p, RECONNECT_GRACE_MS);
    if (this.hostId === p.id) this.transferHost(p.id);
    this.cancelTournamentCountdown(p);
    this.evaluatePoll();
    this.markLobby();
  }

  private invalid(cs: ConnState, why: string): void {
    this.m.invalidMessages++;
    const now = this.host.now();
    if (!cs.invalid.take(now)) {
      this.sendErr(cs, 'bad_message', 'too many invalid messages');
      this.closeConn(cs, CloseCode.BAD_MESSAGE, 'too many invalid messages');
      return;
    }
    this.sendErr(cs, 'bad_message', why);
  }

  private reserveSeat(p: PlayerRec, ms: number): void {
    this.clearReservation(p);
    p.reserveUntil = this.host.now() + ms;
    p.reserveTimer = this.host.setTimeout(() => {
      this.run(() => {
        p.reserveTimer = null;
        if (!p.connected && this.players.get(p.id) === p) this.removePlayer(p, 'timeout');
      });
    }, ms);
  }

  private clearReservation(p: PlayerRec): void {
    if (p.reserveTimer) this.host.clearTimeout(p.reserveTimer);
    p.reserveTimer = null;
    p.reserveUntil = null;
  }

  private async hashPassword(pw: string): Promise<string> {
    return this.host.sha256(`zf-room-pw:${this.salt}:${pw}`);
  }

  // =====================================================================================
  // Hello / unión / reconexión
  // =====================================================================================

  private async handleHello(cs: ConnState, msg: HelloMsg): Promise<void> {
    const fail = (code: ErrorCode, text: string, close: number) => {
      this.run(() => {
        this.sendErr(cs, code, text);
        this.closeConn(cs, close, code);
      });
    };
    if (msg.v !== PROTOCOL_VERSION) return fail('version_mismatch', `protocol ${PROTOCOL_VERSION} required`, CloseCode.VERSION);
    if (this.closed) return fail('room_closed', 'room closed', CloseCode.ROOM_CLOSED);
    const name = sanitizeName(msg.name);
    if (!name) return fail('name_invalid', 'invalid name', CloseCode.BAD_MESSAGE);

    // ---- todo el trabajo asíncrono primero; la decisión es síncrona después.
    let adminOk = false;
    let reconnectHash: string | null = null;
    let pwHash: string | null = null;
    let profile: VerifiedProfile | null = null;
    let newToken = '';
    let newTokenHash = '';
    try {
      if (msg.adminToken && this.adminTokenHash) {
        adminOk = timingSafeEqual(await this.host.sha256(msg.adminToken), this.adminTokenHash);
      }
      if (msg.reconnectToken) reconnectHash = await this.host.sha256(msg.reconnectToken);
      if (msg.password !== undefined && this.passwordHash) pwHash = await this.hashPassword(msg.password);
      if (msg.profileId && msg.profileToken && this.host.verifyProfile) {
        profile = await this.host.verifyProfile(msg.profileId, msg.profileToken);
      }
      newToken = generateToken((n) => this.host.randomBytes(n));
      newTokenHash = await this.host.sha256(newToken);
    } catch (err) {
      this.host.log('error', 'hello async failure', String(err));
      return fail('internal', 'internal error', CloseCode.INTERNAL);
    }

    this.run(() => {
      if (cs.phase !== 'auth') return; // se cerró mientras tanto
      if (this.closed) {
        this.sendErr(cs, 'room_closed', 'room closed');
        this.closeConn(cs, CloseCode.ROOM_CLOSED, 'room closed');
        return;
      }
      // ---- reconexión
      if (reconnectHash) {
        for (const p of this.players.values()) {
          if (!p.bot && p.tokenHash && timingSafeEqual(p.tokenHash, reconnectHash)) {
            this.resumePlayer(cs, p, adminOk, newToken, newTokenHash);
            return;
          }
        }
      }
      const reject = (code: ErrorCode, text: string, close: number) => {
        this.sendErr(cs, code, text);
        this.closeConn(cs, close, code);
      };
      // ---- torneo: el mismo perfil recupera su plaza aunque llegue sin token de reconexión
      const seat = profile && msg.profileId ? this.tournamentSeat(msg.profileId) : -1;
      if (seat >= 0) {
        for (const p of this.players.values()) {
          if (!p.bot && p.profileId === msg.profileId) {
            this.resumePlayer(cs, p, adminOk, newToken, newTokenHash);
            return;
          }
        }
      }
      // ---- baneos (el administrador es inmune)
      if (!adminOk) {
        if (this.bans.names.has(nameKey(name)) || (reconnectHash && this.bans.tokens.has(reconnectHash)) ||
          (profile && msg.profileId && this.bans.profiles.has(msg.profileId))) {
          this.send(cs, { t: 'kicked', reason: 'banned' });
          reject('kicked', 'banned from this room', CloseCode.KICKED);
          return;
        }
      }
      // ---- contraseña (con límite de intentos fallidos por cliente remoto)
      if (this.passwordHash && !adminOk) {
        if (msg.password === undefined || msg.password === '') return reject('password_required', 'password required', CloseCode.AUTH_FAILED);
        if (this.authBlocked(cs.conn.remoteId)) return reject('rate_limited', 'too many failed attempts', CloseCode.RATE_LIMITED);
        if (!pwHash || !timingSafeEqual(pwHash, this.passwordHash)) {
          this.noteAuthFail(cs.conn.remoteId);
          return reject('bad_password', 'wrong password', CloseCode.AUTH_FAILED);
        }
      }
      // ---- fase
      const inMatch = this.phase === 'playing' || this.loadingMatch;
      // Quien solo mira no altera la partida: puede entrar aunque esté en curso y cerrada a jugadores.
      const spectate = this.tournament ? seat < 0 : msg.spectate === true;
      if (inMatch && !spectate && !this.settings.rules.allowJoinInProgress && !adminOk) {
        return reject('in_progress_locked', 'match in progress', CloseCode.IN_PROGRESS);
      }
      // ---- capacidad
      let humans = 0;
      let bots = 0;
      for (const p of this.players.values()) {
        if (p.bot) bots++;
        else humans++;
      }
      if (humans >= this.settings.maxPlayers) return reject('room_full', 'room is full', CloseCode.ROOM_FULL);
      const needSeat = humans + bots >= this.settings.maxPlayers;
      // Un espectador no expulsa a un bot, ni ocupa la plaza de un participante del torneo que falta.
      if (spectate && needSeat) return reject('room_full', 'room is full', CloseCode.ROOM_FULL);
      if (this.tournament && spectate) {
        const missing = this.tournament.players.filter((x) => !this.playerByProfile(x.profileId)).length;
        if (humans + missing >= this.settings.maxPlayers) return reject('room_full', 'room is full', CloseCode.ROOM_FULL);
      }

      // ---- alta
      // El nivel declarado solo abre desbloqueos y se muestra; un invitado que crea cuenta conserva los
      // suyos. Lo competitivo (XP, estadísticas, clasificación) sale siempre de lo que calcula el servidor.
      const claimed = { level: clampLevel(msg.level), prestige: clampPrestige(msg.prestige) };
      const verified = profile ? { level: clampLevel(profile.level), prestige: clampPrestige(profile.prestige) } : null;
      const useVerified = !!verified && (verified.prestige - claimed.prestige || verified.level - claimed.level) > 0;
      const { level, prestige } = useVerified ? verified! : claimed;
      const weaponLevels: Record<string, number> = { ...(msg.weaponLevels ?? {}) };
      for (const [w, l] of Object.entries(profile?.weaponLevels ?? {})) weaponLevels[w] = Math.max(l, weaponLevels[w] ?? 1);
      const p: PlayerRec = {
        id: this.nextId++,
        name: this.uniqueName(name),
        key: nameKey(name),
        team: TEAM_NONE,
        level,
        prestige,
        ready: false,
        ping: 0,
        lastPingBroadcast: 0,
        bot: false,
        connected: true,
        cosmetics: DEFAULT_COSMETICS,
        loadout: DEFAULT_CLASSES[0]!,
        weaponLevels,
        unlockLevel: Math.max(claimed.level, verified?.level ?? 1),
        verifiedLevel: verified?.level,
        grants: profile?.grants,
        hidePresence: msg.hidePresence || undefined,
        profileId: profile && msg.profileId ? msg.profileId : undefined,
        tokenHash: newTokenHash,
        isAdmin: adminOk,
        joinOrder: ++this.joinCounter,
        conn: cs,
        reserveUntil: null,
        reserveTimer: null,
        inMatch: false,
      };
      p.cosmetics = sanitizeCosmetics(msg.cosmetics, this.unlockCtx(p), p.grants);
      p.loadout = sanitizeLoadout(msg.loadout, this.validateCtx(p));

      let replacedBot: PlayerRec | null = null;
      if (needSeat) {
        replacedBot = this.pickBotToReplace();
        if (!replacedBot) return reject('room_full', 'room is full', CloseCode.ROOM_FULL);
      }
      if (cs.helloTimer) this.host.clearTimeout(cs.helloTimer);
      cs.helloTimer = null;
      cs.phase = 'joined';
      cs.playerId = p.id;

      if (replacedBot) {
        p.team = replacedBot.team === SPECTATOR_TEAM ? this.autoTeam() : replacedBot.team;
        if (this.match && replacedBot.inMatch) {
          // Sustituye al bot dentro de la simulación conservando su hueco.
          this.players.delete(replacedBot.id);
          this.players.set(p.id, p);
          p.inMatch = true;
          this.match.sim.replaceBot(replacedBot.id, this.simInit(p));
          this.trackParticipant(p);
          this.broadcast({ t: 'roster', joined: [this.rosterEntry(p)], left: [replacedBot.id] }, (o) => o.id !== p.id);
        } else {
          this.players.delete(replacedBot.id);
          this.players.set(p.id, p);
        }
        this.syncBotCountRule();
      } else {
        p.team = spectate ? SPECTATOR_TEAM : seat >= 0 && this.modeHasTeams() ? seat : this.autoTeam();
        this.players.set(p.id, p);
        if (this.match && p.team !== SPECTATOR_TEAM) {
          p.inMatch = true;
          this.match.sim.addPlayer(this.simInit(p), this.host.now());
          this.trackParticipant(p);
          this.broadcast({ t: 'roster', joined: [this.rosterEntry(p)] }, (o) => o.id !== p.id);
        }
      }
      if (adminOk || this.hostId === 0 || !this.players.has(this.hostId)) this.setHost(p.id);
      else if (!this.isHostConnected()) this.setHost(p.id);

      this.welcome(cs, p, newToken, false);
      this.systemChat('join', { name: p.name });
      this.markLobby();
      this.drainQueue(cs);
    });
  }

  private resumePlayer(cs: ConnState, p: PlayerRec, adminOk: boolean, token: string, tokenHash: string): void {
    if (p.conn && p.conn !== cs) {
      const old = p.conn;
      p.conn = null;
      this.send(old, { t: 'closed', reason: 'replaced' });
      try {
        old.conn.close(CloseCode.REPLACED, 'replaced');
      } catch {
        /* ignore */
      }
      old.phase = 'closed';
      this.conns.delete(old.conn);
      if (old.helloTimer) this.host.clearTimeout(old.helloTimer);
    }
    if (cs.helloTimer) this.host.clearTimeout(cs.helloTimer);
    cs.helloTimer = null;
    cs.phase = 'joined';
    cs.playerId = p.id;
    p.conn = cs;
    p.connected = true;
    if (adminOk) p.isAdmin = true;
    this.clearReservation(p);
    if (this.match && p.inMatch) this.match.sim.setPlayerConnected(p.id, true);
    // Nuevo token en cada reconexión (el anterior deja de valer).
    p.tokenHash = tokenHash;
    if (adminOk || !this.isHostConnected()) this.setHost(p.id);
    this.welcome(cs, p, token, true);
    this.systemChat('rejoin', { name: p.name });
    this.markLobby();
    this.drainQueue(cs);
  }

  private welcome(cs: ConnState, p: PlayerRec, token: string, resumed: boolean): void {
    try {
      cs.conn.onJoined?.(p.id);
    } catch (err) {
      this.host.log('warn', 'onJoined failed', String(err));
    }
    this.send(cs, {
      t: 'welcome',
      you: p.id,
      reconnectToken: token,
      serverTime: this.host.now(),
      tickHz: this.tickHz,
      room: this.getLobbyState(),
      isAdmin: p.isAdmin,
      protocol: PROTOCOL_VERSION,
      resumed,
    });
    if (this.match) {
      this.send(cs, this.startMessage(p));
      // El marcador periódico solo se envía si cambia: quien entra a mitad de partida lo recibe ya.
      this.send(cs, { t: 'sb', ...this.currentScoreboard(this.match) });
      cs.encoder.reset();
      cs.lastSeq = -1;
    }
  }

  private drainQueue(cs: ConnState): void {
    const q = cs.queue;
    cs.queue = [];
    for (const raw of q) {
      if (cs.phase !== 'joined') break;
      const parsed = parseC2SDetailed(raw);
      if ('error' in parsed) this.invalid(cs, parsed.error);
      else this.dispatch(cs, parsed.msg);
    }
  }

  private uniqueName(name: string): string {
    const taken = new Set([...this.players.values()].map((p) => nameKey(p.name)));
    if (!taken.has(nameKey(name))) return name;
    for (let i = 2; i < 100; i++) {
      const suffix = `#${i}`;
      const base = [...name].slice(0, Math.max(1, 16 - suffix.length)).join('');
      const cand = `${base}${suffix}`;
      if (!taken.has(nameKey(cand))) return cand;
    }
    return `${[...name].slice(0, 10).join('')}#${this.nextId}`;
  }

  private pickBotToReplace(): PlayerRec | null {
    const target = this.autoTeam();
    let best: PlayerRec | null = null;
    for (const p of this.players.values()) {
      if (!p.bot) continue;
      if (!best || (p.team === target && best.team !== target)) best = p;
    }
    return best;
  }

  private isHostConnected(): boolean {
    const h = this.players.get(this.hostId);
    return !!h && !h.bot && h.connected;
  }

  private setHost(id: number): void {
    if (this.hostId === id || this.tournament) return;
    this.hostId = id;
    this.markLobby();
  }

  /** Transfiere el anfitrión al humano conectado más antiguo (excluyendo `exceptId`). */
  private transferHost(exceptId: number): void {
    if (this.tournament) return;
    let best: PlayerRec | null = null;
    for (const p of this.players.values()) {
      if (p.bot || !p.connected || p.id === exceptId) continue;
      if (!best || Number(p.isAdmin) > Number(best.isAdmin) || (p.isAdmin === best.isAdmin && p.joinOrder < best.joinOrder)) best = p;
    }
    const prev = this.hostId;
    this.hostId = best ? best.id : this.players.has(exceptId) ? exceptId : 0;
    if (best && best.id !== prev) this.systemChat('host', { name: best.name });
    this.markLobby();
  }

  // =====================================================================================
  // Despacho de mensajes
  // =====================================================================================

  private dispatch(cs: ConnState, msg: C2S): void {
    if (cs.phase === 'pending') {
      if (msg.t === 'hello') {
        cs.phase = 'auth';
        void this.handleHello(cs, msg).catch((err) => this.host.log('error', 'hello failed', String(err)));
      } else if (msg.t === 'ping') {
        this.send(cs, { t: 'pong', c: msg.c, s: this.host.now() });
      } else {
        this.sendErr(cs, 'bad_message', 'hello required');
        this.closeConn(cs, CloseCode.BAD_MESSAGE, 'hello required');
      }
      return;
    }
    if (cs.phase !== 'joined' || cs.playerId === null) return;
    const p = this.players.get(cs.playerId);
    if (!p) return;
    const now = this.host.now();
    switch (msg.t) {
      case 'hello':
        return this.invalid(cs, 'already joined');
      case 'ping': {
        this.send(cs, { t: 'pong', c: msg.c, s: now });
        if (msg.rtt !== undefined) {
          const ping = Math.round(msg.rtt);
          const prev = p.ping;
          p.ping = ping;
          if (this.phase === 'lobby' && Math.abs(ping - prev) > 20 && now - p.lastPingBroadcast > 5000) {
            p.lastPingBroadcast = now;
            this.dirtyLobby = true;
          }
        }
        return;
      }
      case 'in':
        return this.onInputs(cs, p, msg.cmds, now);
      case 'chat':
        return this.onChat(cs, p, msg.ch, msg.text, now);
      case 'quick':
        if (this.match && p.inMatch) this.match.sim.action(p.id, { a: 'quick', msg: msg.msg });
        return;
      case 'marker':
        if (this.match && p.inMatch) this.match.sim.action(p.id, { a: 'marker', pos: msg.pos, kind: msg.kind });
        return;
      case 'ready':
        if (this.phase === 'lobby' || this.phase === 'countdown') {
          if (p.ready !== msg.ready) {
            p.ready = msg.ready;
            this.markLobby();
            if (this.tournament) this.checkTournamentReady(cs);
          }
        }
        return;
      case 'team':
        return this.onTeamRequest(cs, p, msg.team);
      case 'loadout': {
        p.loadout = sanitizeLoadout(msg.loadout, this.validateCtx(p));
        this.dirtyState = true;
        if (this.match && p.inMatch) this.match.sim.action(p.id, { a: 'loadout', loadout: p.loadout });
        return;
      }
      case 'cosmetics':
        p.cosmetics = sanitizeCosmetics(msg.cosmetics, this.unlockCtx(p), p.grants);
        this.markLobby();
        if (this.match && p.inMatch) this.broadcast({ t: 'roster', updated: [this.rosterEntry(p)] });
        return;
      case 'host':
        return this.onHostAction(cs, p, msg.action);
      case 'vote':
        return this.onVote(cs, p, msg.choice);
      case 'vote_start':
        return this.onVoteStart(cs, p, msg.kind, msg.option, now);
      case 'act':
        return this.onGameAction(cs, p, msg.action);
      case 'spectate':
        if (this.match && p.inMatch) this.match.sim.action(p.id, { a: 'spectate', target: msg.target });
        return;
      case 'rtc': {
        if (!cs.rtc.take(now)) {
          this.m.rateLimited++;
          return;
        }
        const target = this.players.get(msg.to);
        if (!target || target.bot || target.id === p.id || !target.conn || target.conn.phase !== 'joined') return;
        this.send(target.conn, { t: 'rtc', from: p.id, data: msg.data });
        return;
      }
      case 'resync':
        if (now - cs.lastResyncAt >= 1000) {
          cs.lastResyncAt = now;
          cs.encoder.reset();
        }
        return;
      case 'leave':
        this.removePlayer(p, 'left');
        this.closeConn(cs, CloseCode.NORMAL, 'left');
        return;
    }
  }

  private onInputs(cs: ConnState, p: PlayerRec, cmds: InputCmd[], now: number): void {
    if (!this.match || !p.inMatch || this.phase !== 'playing') return;
    for (const cmd of cmds) {
      if (cmd.seq <= cs.lastSeq) continue; // duplicado / antiguo (reenvío redundante del cliente)
      if (cs.inputsThisTick >= MAX_QUEUED_INPUTS || !cs.inputBudget.take(now)) {
        cs.inputAnomalies++;
        this.m.inputAnomalies++;
        if (now - cs.lastAnomalyLogAt > 5000) {
          cs.lastAnomalyLogAt = now;
          this.host.log('info', 'inputs dropped (network stall or flood)', { room: this.code, player: p.id, anomalies: cs.inputAnomalies });
        }
        continue;
      }
      cs.lastSeq = cmd.seq;
      cs.inputsThisTick++;
      this.match.sim.queueInput(p.id, cmd);
    }
  }

  private onChat(cs: ConnState, p: PlayerRec, ch: ChatChannel, raw: string, now: number): void {
    if (!cs.chat.hit(now)) {
      this.m.rateLimited++;
      this.sendErr(cs, 'rate_limited', 'chat rate limited');
      return;
    }
    const text = sanitizeChat(raw);
    if (!text) return this.invalid(cs, 'empty chat');
    let channel: ChatChannel = ch;
    if (channel === 'team' && p.team === TEAM_NONE) channel = 'all';
    const msg: S2C = { t: 'chat', from: p.id, name: p.name, ch: channel, text, ts: now };
    if (channel === 'team') this.broadcast(msg, (o) => o.team === p.team);
    else this.broadcast(msg);
  }

  private systemChat(key: string, params: Record<string, string | number>): void {
    const text =
      key === 'join'
        ? `${params.name} se ha unido`
        : key === 'rejoin'
          ? `${params.name} ha vuelto`
          : key === 'left'
            ? `${params.name} ha salido`
            : key === 'timeout'
              ? `${params.name} se ha desconectado`
              : key === 'kicked'
                ? `${params.name} ha sido expulsado`
                : key === 'host'
                  ? `${params.name} es ahora el anfitrión`
                  : key === 'vote_start'
                    ? `${params.name} propone una votación`
                    : key === 'vote_pass'
                      ? 'Votación aprobada'
                      : key === 'vote_fail'
                        ? 'Votación rechazada'
                        : key;
    this.broadcast({ t: 'chat', from: 0, name: '', ch: 'all', text, ts: this.host.now(), system: true, key, params });
  }

  private onGameAction(cs: ConnState, p: PlayerRec, action: GameAction): void {
    if (!this.match || !p.inMatch) return;
    if (action.a === 'loadout') {
      p.loadout = sanitizeLoadout(action.loadout, this.validateCtx(p));
      this.dirtyState = true;
      this.match.sim.action(p.id, { a: 'loadout', loadout: p.loadout });
      return;
    }
    this.match.sim.action(p.id, action);
  }

  // ---------------------------------------------------------------- equipos
  private modeHasTeams(modeId: ModeId = this.settings.modeId): boolean {
    return MODE_BY_ID[modeId]?.teams ?? true;
  }

  private teamCounts(excludeId?: number): [number, number] {
    const c: [number, number] = [0, 0];
    for (const p of this.players.values()) {
      if (p.id === excludeId) continue;
      if (p.team === TEAM_A) c[0]++;
      else if (p.team === TEAM_B) c[1]++;
    }
    return c;
  }

  private autoTeam(): number {
    if (!this.modeHasTeams()) return TEAM_NONE;
    const [a, b] = this.teamCounts();
    return a <= b ? TEAM_A : TEAM_B;
  }

  private isTeamValidForMode(team: number): boolean {
    if (team === SPECTATOR_TEAM) return true;
    return this.modeHasTeams() ? team === TEAM_A || team === TEAM_B : team === TEAM_NONE;
  }

  private onTeamRequest(cs: ConnState, p: PlayerRec, team: number): void {
    if (p.team === team) return;
    if (!this.isTeamValidForMode(team)) return this.sendErr(cs, 'invalid_action', 'invalid team for mode');
    const isHost = p.id === this.hostId;
    if (this.phase === 'ended') return this.sendErr(cs, 'invalid_action', 'match ended');
    if (this.tournament) return this.sendErr(cs, 'invalid_action', 'teams are fixed in a tournament match');
    if (this.match && (team === SPECTATOR_TEAM || p.team === SPECTATOR_TEAM || !p.inMatch)) {
      return this.sendErr(cs, 'invalid_action', 'cannot switch to/from spectator during a match');
    }
    if (!isHost) {
      if (this.teamsLocked) return this.sendErr(cs, 'invalid_action', 'teams are locked');
      if (team === TEAM_A || team === TEAM_B) {
        const [a, b] = this.teamCounts(p.id);
        const after = team === TEAM_A ? a + 1 - b : b + 1 - a;
        if (after > 1) return this.sendErr(cs, 'invalid_action', 'teams would be unbalanced');
      }
    }
    this.setTeam(p, team);
  }

  private setTeam(p: PlayerRec, team: number): void {
    p.team = team;
    if (this.match && p.inMatch) {
      this.match.sim.changeTeam(p.id, team);
      const part = this.match.participants.get(p.id);
      if (part) part.team = team; // la victoria se atribuye al equipo con el que acaba
      this.broadcast({ t: 'roster', updated: [this.rosterEntry(p)] });
    }
    this.markLobby();
  }

  /** Reasigna equipos cuando el modo pasa de FFA a equipos o viceversa. */
  private reassignTeamsForMode(): void {
    const teams = this.modeHasTeams();
    const members = [...this.players.values()].filter((p) => p.team !== SPECTATOR_TEAM);
    if (!teams) {
      for (const p of members) p.team = TEAM_NONE;
    } else if (members.some((p) => p.team !== TEAM_A && p.team !== TEAM_B)) {
      for (const p of members) p.team = -2; // sin asignar
      for (const p of members.sort((a, b) => a.joinOrder - b.joinOrder)) p.team = this.autoTeam();
    }
  }

  // ---------------------------------------------------------------- anfitrión
  private onHostAction(cs: ConnState, p: PlayerRec, action: HostAction): void {
    if (p.id !== this.hostId) return this.sendErr(cs, 'not_host', 'only the host can do that');
    const fail = (msg: string) => this.sendErr(cs, 'invalid_action', msg);
    switch (action.a) {
      case 'start':
        if (this.phase !== 'lobby') return fail('already started');
        return this.startCountdown(cs);
      case 'pause_countdown':
        if (this.phase !== 'countdown' || this.loadingMatch) return fail('no countdown');
        return this.pauseCountdown(action.paused);
      case 'kick': {
        const t = this.players.get(action.id);
        if (!t || t.id === p.id) return fail('invalid target');
        if (t.bot) return this.removeBot(t);
        if (t.isAdmin && !p.isAdmin) return fail('cannot kick the room admin');
        this.kick(t, 'kicked by host');
        return;
      }
      case 'transfer': {
        const t = this.players.get(action.id);
        if (!t || t.bot || !t.connected) return fail('invalid target');
        this.setHost(t.id);
        this.systemChat('host', { name: t.name });
        return;
      }
      case 'add_bot': {
        if (this.phase === 'ended') return fail('match ended');
        if (this.players.size >= this.settings.maxPlayers) return fail('room is full');
        if (action.team !== undefined && !this.isTeamValidForMode(action.team)) return fail('invalid team');
        this.addBot(action.difficulty ?? this.settings.rules.botDifficulty, action.team);
        this.syncBotCountRule();
        return;
      }
      case 'remove_bot': {
        const t = this.players.get(action.id);
        if (!t || !t.bot) return fail('not a bot');
        return this.removeBot(t);
      }
      case 'bot_difficulty': {
        const targets = [...this.players.values()].filter((b) => b.bot && (action.id === 'all' || b.id === action.id));
        if (!targets.length) return fail('no such bot');
        for (const b of targets) {
          b.botDifficulty = action.difficulty;
          b.level = BOT_LEVEL[action.difficulty];
          if (b.inMatch) this.match?.sim.setBotDifficulty(b.id, action.difficulty);
        }
        if (action.id === 'all') {
          this.ruleOverrides.botDifficulty = action.difficulty;
          this.recomputeRules();
        }
        this.markLobby();
        return;
      }
      case 'balance': {
        if (!this.modeHasTeams()) return fail('mode has no teams');
        if (this.phase === 'ended') return fail('match ended');
        return this.balance();
      }
      case 'lock_teams':
        this.teamsLocked = action.locked;
        this.markLobby();
        return;
      case 'move_team': {
        const t = this.players.get(action.id);
        if (!t) return fail('invalid target');
        if (!this.isTeamValidForMode(action.team)) return fail('invalid team for mode');
        if (this.match && (action.team === SPECTATOR_TEAM || t.team === SPECTATOR_TEAM)) return fail('not during a match');
        if (t.team !== action.team) this.setTeam(t, action.team);
        return;
      }
      case 'password': {
        const pw = action.password;
        if (pw === null) {
          this.passwordHash = null;
          this.markLobby();
          return;
        }
        void this.hashPassword(pw).then((h) =>
          this.run(() => {
            this.passwordHash = h;
            this.markLobby();
          }),
        );
        return;
      }
      case 'visibility':
        this.settings.isPublic = action.isPublic;
        this.markLobby();
        return;
      case 'settings': {
        const err = this.applySettings(action.settings, false);
        if (err) return fail(err);
        this.markLobby();
        return;
      }
      case 'restart':
        if (this.phase !== 'playing' && this.phase !== 'ended') return fail('no match to restart');
        this.abortMatch(false);
        this.startCountdown(cs);
        return;
      case 'end_match':
        if (this.phase !== 'playing' || !this.match) return fail('no match in progress');
        this.endMatch(this.forcedResult(this.match), 'host');
        return;
      case 'close':
        this.closeRoom('host_closed');
        return;
    }
  }

  private balance(): void {
    const plan = balanceTeams([...this.players.values()].filter((x) => !this.match || x.inMatch || x.team === SPECTATOR_TEAM));
    for (const [id, team] of plan) {
      const t = this.players.get(id);
      if (t && t.team !== team) this.setTeam(t, team);
    }
    this.markLobby();
  }

  /** Aplica un parche de ajustes. Devuelve un mensaje de error o null. */
  private applySettings(patch: Extract<HostAction, { a: 'settings' }>['settings'], initial: boolean): string | null {
    const lockedPhase = this.phase === 'playing' || this.loadingMatch;
    const gameplayChange =
      patch.mapId !== undefined || patch.modeId !== undefined || patch.rules !== undefined || patch.mutators !== undefined;
    if (gameplayChange && lockedPhase && !initial) return 'cannot change map/mode/rules during a match';

    let modeId = this.settings.modeId;
    if (patch.modeId !== undefined) {
      if (!Object.hasOwn(MODE_BY_ID, patch.modeId)) return 'unknown mode';
      modeId = patch.modeId;
    }
    const mode = MODE_BY_ID[modeId];
    let mapId = this.settings.mapId;
    if (patch.mapId !== undefined) {
      const mp = this.maps.find((x) => x.id === patch.mapId);
      if (!mp) return 'unknown map';
      if (!mapSupportsMode(mp, mode)) return `map ${mp.id} does not support mode ${modeId}`;
      mapId = mp.id;
    } else {
      const cur = this.maps.find((x) => x.id === mapId);
      if (!cur || !mapSupportsMode(cur, mode)) {
        const alt = this.maps.find((x) => mapSupportsMode(x, mode));
        if (!alt) return `no map supports mode ${modeId}`;
        mapId = alt.id;
      }
    }
    const modeChanged = modeId !== this.settings.modeId;
    if (modeChanged) {
      const bots = this.botCount();
      this.ruleOverrides = {};
      const def = buildRules(modeId, {}, []);
      if (bots > def.botCount) this.ruleOverrides.botCount = bots;
    }
    if (patch.mutators !== undefined) this.settings.mutators = sanitizeMutators(patch.mutators);
    if (patch.rules) {
      for (const [k, v] of Object.entries(patch.rules)) {
        if (v !== undefined && Object.hasOwn(this.settings.rules, k)) (this.ruleOverrides as Record<string, unknown>)[k] = v;
      }
    }
    this.settings.modeId = modeId;
    this.settings.mapId = mapId;
    this.recomputeRules();
    if (modeChanged) this.reassignTeamsForMode();
    if (patch.name !== undefined) {
      const n = sanitizeRoomName(patch.name);
      if (n) this.settings.name = n;
    }
    if (patch.isPublic !== undefined) this.settings.isPublic = patch.isPublic;
    if (patch.maxPlayers !== undefined) {
      this.settings.maxPlayers = Math.min(this.capacity, Math.max(2, this.players.size, Math.round(patch.maxPlayers)));
    }
    // Sincroniza bots con rules.botCount (solo fuera de partida).
    if (!lockedPhase) this.syncBotsToRule();
    return null;
  }

  private recomputeRules(): void {
    this.settings.rules = buildRules(this.settings.modeId, this.ruleOverrides, this.settings.mutators);
  }

  private botCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (p.bot) n++;
    return n;
  }

  /** rules.botCount refleja el número de bots de la sala. */
  private syncBotCountRule(): void {
    const n = this.botCount();
    if (this.settings.rules.botCount !== n) {
      this.ruleOverrides.botCount = n;
      this.recomputeRules();
    }
    this.markLobby();
  }

  /** Añade/quita bots hasta igualar rules.botCount (respetando la capacidad). */
  private syncBotsToRule(): void {
    const want = this.settings.rules.botCount;
    let have = this.botCount();
    while (have < want && this.players.size < this.settings.maxPlayers) {
      this.addBot(this.settings.rules.botDifficulty);
      have++;
    }
    if (have > want) {
      const bots = [...this.players.values()].filter((p) => p.bot).sort((a, b) => b.joinOrder - a.joinOrder);
      for (const b of bots.slice(0, have - want)) this.removeBot(b, true);
    }
    this.syncBotCountRule();
  }

  private addBot(difficulty: BotDifficulty, team?: number): PlayerRec {
    const used = new Set([...this.players.values()].map((p) => p.key));
    const rnd = this.host.randomBytes(4);
    const start = (rnd[0]! << 8) | rnd[1]!;
    let name = `Bot ${this.nextId}`;
    for (let i = 0; i < BOT_NAMES.length; i++) {
      const cand = BOT_NAMES[(start + i) % BOT_NAMES.length]!;
      if (!used.has(nameKey(cand))) {
        name = cand;
        break;
      }
    }
    const loadout = DEFAULT_CLASSES[rnd[2]! % DEFAULT_CLASSES.length]!;
    const operator = OPERATORS[rnd[3]! % Math.max(1, OPERATORS.length)];
    const p: PlayerRec = {
      id: this.nextId++,
      name,
      key: nameKey(name),
      team: team ?? this.autoTeam(),
      level: BOT_LEVEL[difficulty],
      unlockLevel: MAX_LEVEL,
      prestige: 0,
      ready: true,
      ping: 0,
      lastPingBroadcast: 0,
      bot: true,
      botDifficulty: difficulty,
      botProfile: BOT_PROFILE_IDS[rnd[1]! % BOT_PROFILE_IDS.length],
      connected: true,
      cosmetics: { ...DEFAULT_COSMETICS, operator: operator ? operator.id : DEFAULT_COSMETICS.operator },
      loadout,
      weaponLevels: {},
      isAdmin: false,
      joinOrder: ++this.joinCounter,
      conn: null,
      reserveUntil: null,
      reserveTimer: null,
      inMatch: false,
    };
    this.players.set(p.id, p);
    if (this.match && p.team !== SPECTATOR_TEAM) {
      p.inMatch = true;
      this.match.sim.addPlayer(this.simInit(p), this.host.now());
      this.trackParticipant(p);
      this.broadcast({ t: 'roster', joined: [this.rosterEntry(p)] });
    }
    this.markLobby();
    return p;
  }

  private removeBot(b: PlayerRec, silentRuleSync = false): void {
    this.players.delete(b.id);
    if (this.match && b.inMatch) {
      this.match.sim.removePlayer(b.id);
      this.broadcast({ t: 'roster', left: [b.id] });
    }
    if (!silentRuleSync) this.syncBotCountRule();
    this.markLobby();
  }

  private kick(t: PlayerRec, reason: string): void {
    this.bans.names.add(t.key);
    if (t.tokenHash) this.bans.tokens.add(t.tokenHash);
    if (t.profileId) this.bans.profiles.add(t.profileId);
    const cs = t.conn;
    this.removePlayer(t, 'kicked');
    if (cs) {
      this.send(cs, { t: 'kicked', reason });
      this.closeConn(cs, CloseCode.KICKED, 'kicked');
    }
  }

  /** Baja definitiva de un jugador (salida, expulsión o plaza caducada). */
  private removePlayer(p: PlayerRec, why: 'left' | 'kicked' | 'timeout'): void {
    if (this.players.get(p.id) !== p) return;
    this.clearReservation(p);
    this.players.delete(p.id);
    if (this.match && p.inMatch) {
      const part = this.match.participants.get(p.id);
      if (part) part.finished = false;
      this.match.sim.removePlayer(p.id);
      this.broadcast({ t: 'roster', left: [p.id] });
    }
    if (this.vote) delete this.vote.ballots[p.id];
    this.pollBy.delete(p.id);
    if (this.hostId === p.id) this.transferHost(p.id);
    if (this.hostId === p.id) this.hostId = 0;
    this.systemChat(why, { name: p.name });
    this.markLobby();
    // Sin humanos en absoluto: no tiene sentido seguir simulando solo con bots.
    let humans = 0;
    for (const o of this.players.values()) if (!o.bot) humans++;
    if (humans === 0 && (this.match || this.phase === 'countdown')) this.abortMatch(true);
    this.cancelTournamentCountdown(p);
    this.forfeitTournament(p);
    this.evaluatePoll();
  }

  // ---------------------------------------------------------------- torneo
  private tournamentSeat(profileId: string | undefined): number {
    return this.tournament && profileId ? this.tournament.players.findIndex((x) => x.profileId === profileId) : -1;
  }

  private playerByProfile(profileId: string): PlayerRec | null {
    for (const p of this.players.values()) if (!p.bot && p.profileId === profileId) return p;
    return null;
  }

  /** Sin anfitrión: la cuenta atrás arranca cuando los dos participantes están conectados y listos. */
  private checkTournamentReady(cs: ConnState): void {
    if (!this.tournament || this.phase !== 'lobby') return;
    if (this.tournamentWinner) return this.sendErr(cs, 'invalid_action', 'tournament match already decided');
    if (this.tournament.players.every((x) => { const p = this.playerByProfile(x.profileId); return !!p && p.connected && p.ready; })) this.startCountdown(cs);
  }

  private cancelTournamentCountdown(p: PlayerRec): void {
    if (this.tournament && this.phase === 'countdown' && this.tournamentSeat(p.profileId) >= 0) this.abortMatch(false);
  }

  /** Un participante deja la partida (sale o agota la reserva): gana el que sigue. */
  private forfeitTournament(p: PlayerRec): void {
    const seat = this.tournamentSeat(p.profileId);
    if (seat < 0 || !this.match || this.phase !== 'playing') return;
    const rival = this.playerByProfile(this.tournament!.players[seat === 0 ? 1 : 0].profileId);
    const base = this.forcedResult(this.match);
    const teams = this.modeHasTeams(this.match.modeId);
    this.endMatch({ ...base, reason: 'forfeit', winnerTeam: teams && rival ? rival.team : null, winnerId: !teams && rival ? rival.id : null }, 'forfeit');
  }

  private reportTournament(res: MatchResult, participants: MatchParticipant[], how: 'natural' | 'host' | 'forfeit'): void {
    const t = this.tournament;
    if (!t) return;
    const seats = t.players.map((x) => participants.find((q) => q.profileId === x.profileId));
    const wins = (q: MatchParticipant | undefined): boolean => !!q && (res.winnerTeam !== null ? q.team === res.winnerTeam : res.winnerId === q.id);
    const winner = wins(seats[0]) ? 0 : wins(seats[1]) ? 1 : -1;
    const winnerProfileId = winner === -1 ? null : t.players[winner].profileId;
    const score = (i: 0 | 1): number => {
      const q = seats[i];
      if (!q) return 0;
      return q.team === TEAM_A || q.team === TEAM_B ? res.teamScores[q.team]! : (res.rows.find((r) => r.id === q.id)?.kills ?? res.stats[q.id]?.kills ?? 0);
    };
    if (winnerProfileId) this.tournamentWinner = winnerProfileId;
    const outcome: TournamentOutcome = { winnerProfileId, scores: [score(0), score(1)], reason: how === 'forfeit' ? 'forfeit' : 'played' };
    void Promise.resolve(this.host.onTournamentResult?.(t, outcome, this.code)).catch((err) =>
      this.host.log('error', 'tournament result failed', String(err)),
    );
  }

  // ---------------------------------------------------------------- votaciones propuestas por jugadores
  private onVoteStart(cs: ConnState, p: PlayerRec, kind: StartableVote, option: string | undefined, now: number): void {
    const fail = (msg: string) => this.sendErr(cs, 'invalid_action', msg);
    if (this.tournament) return fail('no votes in a tournament match');
    if (this.vote) return fail('a vote is already in progress');
    if ((this.phase !== 'lobby' && this.phase !== 'playing') || this.loadingMatch) return fail('cannot vote now');
    const err = this.pollProblem(kind, option);
    if (err) return fail(err);
    if (now < this.pollBlockedUntil || now < (this.pollBy.get(p.id) ?? -Infinity) + POLL_COOLDOWN_MS) {
      return this.sendErr(cs, 'rate_limited', 'wait before proposing another vote');
    }
    this.pollBy.set(p.id, now);
    this.vote = { kind, options: ['yes', 'no'], ballots: { [p.id]: 0 }, endsAt: now + POLL_MS, by: p.id };
    if (option !== undefined) this.vote.target = option;
    this.pollTimer = this.host.setTimeout(() => {
      this.pollTimer = null;
      this.run(() => this.finishPoll(false));
    }, POLL_MS);
    this.systemChat('vote_start', { name: p.name, kind });
    this.markLobby();
    this.evaluatePoll();
  }

  /** Por qué no se puede aplicar ahora esta propuesta (null = se puede). */
  private pollProblem(kind: StartableVote, option: string | undefined): string | null {
    const mode = MODE_BY_ID[this.settings.modeId];
    switch (kind) {
      case 'change_map': {
        const mp = this.maps.find((x) => x.id === option);
        if (!mp || !mapSupportsMode(mp, mode)) return 'invalid map';
        return mp.id === this.settings.mapId ? 'already on that map' : null;
      }
      case 'next_mode': {
        if (!option || option === 'training' || !Object.hasOwn(MODE_BY_ID, option)) return 'invalid mode';
        const target = MODE_BY_ID[option as ModeId];
        if (option === this.settings.modeId) return 'already in that mode';
        if (!this.maps.some((x) => mapSupportsMode(x, target))) return 'no map supports that mode';
        return null;
      }
      case 'restart':
        return this.phase === 'playing' ? null : 'no match in progress';
      case 'rematch':
        return this.phase === 'lobby' && this.matchNumber > 1 ? null : 'no previous match';
      case 'balance':
        return this.modeHasTeams() ? null : 'mode has no teams';
    }
  }

  private isPoll(): boolean {
    return !!this.vote && this.vote.kind !== 'next_map';
  }

  private clearPollTimer(): void {
    if (this.pollTimer) this.host.clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  /** Mayoría absoluta de los humanos conectados. Se recalcula al votar y cuando alguien entra o sale. */
  private evaluatePoll(): void {
    if (!this.isPoll() || !this.vote) return;
    let humans = 0;
    let yes = 0;
    let no = 0;
    for (const o of this.players.values()) {
      if (o.bot || !o.connected) continue;
      humans++;
      if (this.vote.ballots[o.id] === 0) yes++;
      else if (this.vote.ballots[o.id] === 1) no++;
    }
    if (yes * 2 > humans) this.finishPoll(true);
    else if (humans === 0 || no * 2 >= humans) this.finishPoll(false);
  }

  private finishPoll(passed: boolean): void {
    const v = this.vote;
    if (!v || !this.isPoll()) return;
    const kind = v.kind as StartableVote;
    this.clearPollTimer();
    this.vote = null;
    this.markLobby();
    // El estado pudo cambiar mientras se votaba (acabó la partida, el anfitrión cambió el mapa…).
    if (!passed || this.pollProblem(kind, v.target)) {
      this.pollBlockedUntil = this.host.now() + POLL_ROOM_COOLDOWN_MS;
      this.systemChat('vote_fail', { kind });
      return;
    }
    this.systemChat('vote_pass', { kind });
    const playing = this.phase === 'playing';
    switch (kind) {
      case 'change_map':
        if (playing) this.abortMatch(false);
        this.applySettings({ mapId: v.target }, false);
        if (playing) this.startCountdown();
        break;
      case 'next_mode':
        if (playing) this.pendingMode = v.target as ModeId;
        else this.applySettings({ modeId: v.target as ModeId, mutators: [] }, false);
        break;
      case 'restart':
        this.abortMatch(false);
        this.startCountdown();
        break;
      case 'rematch':
        this.startCountdown();
        break;
      case 'balance':
        this.balance();
        break;
    }
    this.markLobby();
  }

  private closeRoom(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.stopMatchTimers();
    this.match = null;
    this.clearCountdown();
    this.clearPollTimer();
    if (this.voteTimer) this.host.clearTimeout(this.voteTimer);
    this.voteTimer = null;
    this.broadcast({ t: 'closed', reason });
    for (const cs of [...this.conns.values()]) {
      try {
        cs.conn.close(CloseCode.ROOM_CLOSED, reason);
      } catch {
        /* ignore */
      }
      cs.phase = 'closed';
      if (cs.helloTimer) this.host.clearTimeout(cs.helloTimer);
    }
    this.conns.clear();
    for (const p of this.players.values()) {
      this.clearReservation(p);
      p.conn = null;
      p.connected = p.bot;
    }
    this.hadHumans = false;
    this.dirtyState = true;
    this.emitSummary();
    this.host.onClosed?.();
  }

  // =====================================================================================
  // Cuenta atrás y partida
  // =====================================================================================

  private startCountdown(cs?: ConnState): void {
    const mode = MODE_BY_ID[this.settings.modeId];
    let active = 0;
    for (const p of this.players.values()) if (p.team !== SPECTATOR_TEAM) active++;
    if (mode && active > mode.maxPlayers) {
      if (cs) this.sendErr(cs, 'invalid_action', `mode allows at most ${mode.maxPlayers} players`);
      return;
    }
    if (active === 0) {
      if (cs) this.sendErr(cs, 'invalid_action', 'no players');
      return;
    }
    this.phase = 'countdown';
    this.countdownPaused = false;
    this.countdownRemaining = LOBBY_COUNTDOWN_MS;
    this.armCountdown();
    this.markLobby();
  }

  private armCountdown(): void {
    if (this.countdownTimer) this.host.clearTimeout(this.countdownTimer);
    this.countdownEndsAt = this.host.now() + this.countdownRemaining;
    this.countdownTimer = this.host.setTimeout(() => {
      this.countdownTimer = null;
      void this.beginMatch();
    }, this.countdownRemaining);
  }

  private pauseCountdown(paused: boolean): void {
    if (paused === this.countdownPaused) return;
    if (paused) {
      this.countdownRemaining = Math.max(0, (this.countdownEndsAt ?? this.host.now()) - this.host.now());
      if (this.countdownTimer) this.host.clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
      this.countdownPaused = true;
      // countdownEndsAt se mantiene "congelado" con el tiempo restante desde ahora.
      this.countdownEndsAt = this.host.now() + this.countdownRemaining;
    } else {
      this.countdownPaused = false;
      this.armCountdown();
    }
    this.markLobby();
  }

  private clearCountdown(): void {
    if (this.countdownTimer) this.host.clearTimeout(this.countdownTimer);
    this.countdownTimer = null;
    this.countdownEndsAt = null;
    this.countdownPaused = false;
  }

  private async beginMatch(): Promise<void> {
    if (this.phase !== 'countdown' || this.closed || this.loadingMatch) return;
    this.loadingMatch = true;
    const mapId = this.settings.mapId;
    const matchNo = this.matchNumber;
    let map;
    try {
      map = await this.host.loadMap(mapId);
    } catch (err) {
      this.loadingMatch = false;
      this.host.log('error', 'loadMap failed', { mapId, err: String(err) });
      this.run(() => {
        this.phase = 'lobby';
        this.clearCountdown();
        this.broadcast({ t: 'err', code: 'internal', msg: `could not load map ${mapId}` });
        this.markLobby();
      });
      return;
    }
    this.loadingMatch = false;
    this.run(() => {
      if (this.phase !== 'countdown' || this.closed || matchNo !== this.matchNumber || this.settings.mapId !== mapId) {
        if (this.phase === 'countdown' && !this.closed) this.armCountdownFallback();
        return;
      }
      const now = this.host.now();
      const modeId = this.settings.modeId;
      const rules = structuredCloneJson(this.settings.rules);
      const ranked = isRanked(modeId, rules, this.settings.mutators);
      const seed = randomSeed((n) => this.host.randomBytes(n));
      const cfg: MatchConfig = { map, modeId, rules, seed, ranked };
      let sim: IMatchSim;
      try {
        sim = this.host.createMatchSim(cfg);
      } catch (err) {
        this.host.log('error', 'createMatchSim failed', String(err));
        this.phase = 'lobby';
        this.clearCountdown();
        this.broadcast({ t: 'err', code: 'internal', msg: 'could not start match' });
        this.markLobby();
        return;
      }
      this.clearCountdown();
      const ctx: MatchCtx = {
        sim,
        startedAt: now,
        seed,
        mapId,
        modeId,
        rules,
        ranked,
        tickTimer: null,
        lastSbAt: -Infinity,
        lastSbJson: '',
        participants: new Map(),
        positions: new Map(),
      };
      this.match = ctx;
      const ordered = [...this.players.values()].sort((a, b) => a.joinOrder - b.joinOrder);
      for (const p of ordered) {
        if (p.team === SPECTATOR_TEAM) continue;
        if (!this.isTeamValidForMode(p.team)) p.team = this.autoTeam();
        p.inMatch = true;
        sim.addPlayer(this.simInit(p), now);
        if (!p.bot && !p.connected) sim.setPlayerConnected(p.id, false);
        this.trackParticipant(p);
      }
      this.phase = 'playing';
      for (const p of this.players.values()) {
        if (p.bot || !p.conn || p.conn.phase !== 'joined') continue;
        p.conn.encoder.reset();
        p.conn.lastSeq = -1;
        p.conn.inputsThisTick = 0;
        this.send(p.conn, this.startMessage(p));
      }
      ctx.tickTimer = this.host.setInterval(() => this.run(() => this.tick()), 1000 / this.tickHz);
      this.markLobby();
      this.host.log('info', 'match started', { room: this.code, mapId, modeId, players: this.players.size, ranked });
    });
  }

  /** El mapa cambió mientras se cargaba: reintenta con el nuevo. */
  private armCountdownFallback(): void {
    this.countdownRemaining = 0;
    this.armCountdown();
  }

  private trackParticipant(p: PlayerRec): void {
    if (!this.match) return;
    this.match.participants.set(p.id, {
      id: p.id,
      name: p.name,
      profileId: p.profileId,
      bot: p.bot,
      team: p.team,
      finished: true,
    });
  }

  private simInit(p: PlayerRec): SimPlayerInit {
    const init: SimPlayerInit = {
      id: p.id,
      name: p.name,
      team: p.team,
      bot: p.bot,
      loadout: sanitizeLoadout(p.loadout, this.validateCtx(p)),
      cosmetics: p.cosmetics,
      level: p.level,
    };
    if (p.bot) {
      init.botDifficulty = p.botDifficulty ?? 'normal';
      if (p.botProfile) init.botProfile = p.botProfile;
    }
    return init;
  }

  private unlockCtx(p: PlayerRec): ValidateContext {
    return {
      level: p.unlockLevel,
      prestige: p.prestige,
      weaponLevels: p.weaponLevels,
      unlockAll: p.bot,
    };
  }

  private validateCtx(p: PlayerRec): ValidateContext {
    return { ...this.unlockCtx(p), rules: this.match?.rules ?? this.settings.rules };
  }

  private rosterEntry(p: PlayerRec): RosterEntry {
    return {
      id: p.id,
      name: p.name,
      team: p.team,
      bot: p.bot,
      level: p.level,
      prestige: p.prestige,
      cosmetics: p.cosmetics,
      primary: p.loadout.primary,
      secondary: p.loadout.secondary,
    };
  }

  private startMessage(p: PlayerRec): S2C {
    const m = this.match!;
    return {
      t: 'start',
      mapId: m.mapId,
      modeId: m.modeId,
      rules: m.rules,
      seed: m.seed,
      tickHz: this.tickHz,
      roster: [...this.players.values()].filter((x) => x.inMatch).map((x) => this.rosterEntry(x)),
      startedAt: m.startedAt,
      matchNumber: this.matchNumber,
      ranked: m.ranked,
      spectator: !p.inMatch,
    };
  }

  /** Marcador de la simulación con el ping medido por la sala. */
  private currentScoreboard(m: MatchCtx): Scoreboard {
    const sb = m.sim.getScoreboard();
    for (const row of sb.rows) {
      const pr = this.players.get(row.id);
      if (pr && !pr.bot) row.ping = pr.ping;
    }
    return sb;
  }

  private stopMatchTimers(): void {
    if (this.match?.tickTimer) this.host.clearInterval(this.match.tickTimer);
    if (this.match) this.match.tickTimer = null;
  }

  // ---------------------------------------------------------------- tick
  private tick(): void {
    const m = this.match;
    if (!m || this.phase !== 'playing') return;
    const perf = this.host.perfNow ?? this.host.now;
    const t0 = perf.call(this.host);
    const now = this.host.now();
    try {
      m.sim.step(now);
      const events = m.sim.drainEvents();
      let spectatorSnap: SnapshotData | null = null;
      const recipients: PlayerRec[] = [];
      for (const p of this.players.values()) {
        if (p.bot || !p.conn || p.conn.phase !== 'joined') continue;
        const cs = p.conn;
        cs.inputsThisTick = 0;
        recipients.push(p);
        const buffered = cs.conn.bufferedAmount ? cs.conn.bufferedAmount() : 0;
        if (buffered > this.backpressureBytes) {
          cs.droppedSnapshots++;
          this.m.snapshotsDropped++;
          continue;
        }
        let snap: SnapshotData;
        if (p.inMatch) snap = m.sim.snapshotFor(p.id);
        else snap = spectatorSnap ??= m.sim.snapshotSpectator();
        const pos = snapshotPosition(snap, p.id);
        if (pos) m.positions.set(p.id, pos);
        const text = JSON.stringify({ t: 's', ...cs.encoder.encode(snap) });
        const bytes = this.sendText(cs, text);
        this.m.snapshotsSent++;
        this.m.snapshotBytes += bytes;
      }
      if (events.length) this.routeEvents(events, recipients, m);
      if (now - m.lastSbAt >= SCOREBOARD_INTERVAL_MS) {
        m.lastSbAt = now;
        const sb = this.currentScoreboard(m);
        const json = JSON.stringify(sb);
        if (json !== m.lastSbJson) {
          m.lastSbJson = json;
          const text = JSON.stringify({ t: 'sb', ...sb });
          for (const p of recipients) this.sendText(p.conn!, text);
        }
      }
      const result = m.sim.getResult();
      if (result) this.endMatch(result, 'natural');
    } catch (err) {
      this.host.log('error', 'tick failed', { room: this.code, err: String((err as Error)?.stack ?? err) });
    }
    const dt = perf.call(this.host) - t0;
    this.m.ticks++;
    this.tickTimes.push(dt);
    if (this.tickTimes.length > 600) this.tickTimes.shift();
    if (dt > this.m.tickMaxMs) this.m.tickMaxMs = dt;
  }

  private routeEvents(events: OutEvent[], recipients: PlayerRec[], m: MatchCtx): void {
    const out = new Map<PlayerRec, GameEvent[]>();
    const push = (p: PlayerRec, ev: GameEvent) => {
      let list = out.get(p);
      if (!list) out.set(p, (list = []));
      list.push(ev);
    };
    for (const { to, ev } of events) {
      if (to === 'all') {
        for (const p of recipients) push(p, ev);
      } else if ('player' in to) {
        const p = this.players.get(to.player);
        if (p && recipients.includes(p)) push(p, ev);
      } else if ('team' in to) {
        for (const p of recipients) if (p.team === to.team && p.inMatch) push(p, ev);
      } else if ('near' in to) {
        const r2 = to.radius * to.radius;
        for (const p of recipients) {
          if (p.id === to.except) continue;
          if (!p.inMatch) {
            push(p, ev); // espectadores libres: sin posición conocida
            continue;
          }
          const pos = m.positions.get(p.id);
          if (!pos) continue;
          const dx = pos.x - to.near.x;
          const dy = pos.y - to.near.y;
          const dz = pos.z - to.near.z;
          if (dx * dx + dy * dy + dz * dz <= r2) push(p, ev);
        }
      }
    }
    for (const [p, evs] of out) {
      if (p.conn) this.sendText(p.conn, JSON.stringify({ t: 'ev', evs: roundDeep(evs, 1000) }));
    }
  }

  // ---------------------------------------------------------------- fin de partida
  private forcedResult(m: MatchCtx): MatchResult {
    const sb = m.sim.getScoreboard();
    const teams = this.modeHasTeams(m.modeId);
    const rows = [...sb.rows].sort((a, b) => b.score - a.score);
    let winnerTeam: number | null = null;
    if (teams && sb.teams[0] !== sb.teams[1]) winnerTeam = sb.teams[0] > sb.teams[1] ? TEAM_A : TEAM_B;
    const top = rows[0];
    return {
      modeId: m.modeId,
      mapId: m.mapId,
      winnerTeam,
      winnerId: !teams && top ? top.id : null,
      teamScores: [sb.teams[0], sb.teams[1]],
      rows: sb.rows,
      mvpId: top ? top.id : null,
      durationMs: Math.max(0, this.host.now() - m.startedAt),
      reason: 'host',
      stats: m.sim.getStats() as Record<number, PlayerMatchStats>,
      bestPlay: null,
      ranked: false,
    };
  }

  private endMatch(result: MatchResult, how: 'natural' | 'host' | 'forfeit'): void {
    const m = this.match;
    if (!m || this.phase !== 'playing') return;
    this.stopMatchTimers();
    this.match = null;
    this.phase = 'ended';
    // Nunca se confía en el flag de la simulación por encima del de la sala.
    const ranked = m.ranked && result.ranked && how === 'natural';
    const res: MatchResult = { ...result, ranked };
    const xp: Record<number, XpAward> = {};
    const bonus = eventXpPct(res, this.host.now(), this.eventXpPct);
    const participants = [...m.participants.values()];
    for (const part of participants) {
      const stillHere = this.players.get(part.id);
      part.finished = !!stillHere && part.finished;
      if (stillHere) part.name = stillHere.name;
      if (!part.bot) xp[part.id] = computeXp(res, part.id, part.finished, bonus);
    }
    this.reportTournament(res, participants, how);
    if (this.host.persistMatch) {
      try {
        void Promise.resolve(this.host.persistMatch(res, participants, xp, this.code)).catch((err) =>
          this.host.log('error', 'persistMatch failed', String(err)),
        );
      } catch (err) {
        this.host.log('error', 'persistMatch failed', String(err));
      }
    }
    for (const p of this.players.values()) p.inMatch = false;
    const now = this.host.now();
    this.clearPollTimer();
    this.vote = this.tournament ? null : this.makeNextMapVote(now + POST_MATCH_MS, m.mapId);
    this.returnToLobbyAt = now + POST_MATCH_MS;
    this.armVoteTimer(POST_MATCH_MS);
    this.broadcast({ t: 'end', result: roundDeep(res, 1000), xp, nextVote: this.vote, returnToLobbyAt: this.returnToLobbyAt });
    this.markLobby();
    this.host.log('info', 'match ended', { room: this.code, how, durationMs: res.durationMs });
  }

  private makeNextMapVote(endsAt: number, currentMap: string): VoteState | null {
    const mode = MODE_BY_ID[this.pendingMode ?? this.settings.modeId];
    const compatible = this.maps.filter((mp) => mapSupportsMode(mp, mode)).map((mp) => mp.id);
    if (!compatible.length) return null;
    const others = compatible.filter((id) => id !== currentMap);
    // Barajado con bytes aleatorios inyectados.
    const rnd = this.host.randomBytes(others.length + 1);
    for (let i = others.length - 1; i > 0; i--) {
      const j = rnd[i]! % (i + 1);
      [others[i], others[j]] = [others[j]!, others[i]!];
    }
    const first = compatible.includes(currentMap) ? currentMap : others.shift()!;
    const options = [first, ...others].slice(0, VOTE_OPTIONS);
    return { kind: 'next_map', options, ballots: {}, endsAt };
  }

  private armVoteTimer(ms: number): void {
    if (this.voteTimer) this.host.clearTimeout(this.voteTimer);
    this.voteTimer = this.host.setTimeout(() => {
      this.voteTimer = null;
      this.run(() => this.returnToLobby());
    }, ms);
  }

  private onVote(cs: ConnState, p: PlayerRec, choice: number): void {
    if (!this.vote) return this.sendErr(cs, 'invalid_action', 'no vote in progress');
    if (choice >= this.vote.options.length) return this.invalid(cs, 'invalid choice');
    this.vote.ballots[p.id] = choice;
    this.markLobby();
    if (this.isPoll()) return this.evaluatePoll();
    let humans = 0;
    let voted = 0;
    for (const o of this.players.values()) {
      if (o.bot || !o.connected) continue;
      humans++;
      if (this.vote.ballots[o.id] !== undefined) voted++;
    }
    const now = this.host.now();
    if (humans > 0 && voted >= humans && this.returnToLobbyAt - now > ALL_VOTED_DELAY_MS) {
      this.returnToLobbyAt = now + ALL_VOTED_DELAY_MS;
      this.vote.endsAt = this.returnToLobbyAt;
      this.armVoteTimer(ALL_VOTED_DELAY_MS);
    }
  }

  /**
   * Fin de la pantalla de resultados: aplica el mapa ganador y vuelve al lobby con los mismos
   * jugadores. La opción 0 es siempre el mapa actual ("revancha"): si gana con votos, la cuenta
   * atrás arranca automáticamente.
   */
  private returnToLobby(): void {
    if (this.phase !== 'ended') return;
    let rematch = false;
    if (this.pendingMode) {
      // Antes del mapa: las opciones de la votación ya eran compatibles con el modo nuevo.
      this.phase = 'lobby';
      this.applySettings({ modeId: this.pendingMode, mutators: [] }, false);
      this.pendingMode = null;
    }
    if (this.vote && this.vote.options.length) {
      const counts = new Array<number>(this.vote.options.length).fill(0);
      for (const c of Object.values(this.vote.ballots)) if (c < counts.length) counts[c]!++;
      let best = 0;
      for (let i = 1; i < counts.length; i++) if (counts[i]! > counts[best]!) best = i;
      const chosen = this.vote.options[best]!;
      if (counts[best]! > 0) {
        this.settings.mapId = chosen;
        rematch = best === 0;
      }
    }
    this.vote = null;
    this.phase = 'lobby';
    this.matchNumber++;
    for (const p of this.players.values()) {
      p.ready = p.bot;
      p.inMatch = false;
    }
    this.markLobby();
    if (rematch) this.startCountdown();
  }

  /** Cancela la partida/cuenta atrás actual sin resultados ni persistencia. */
  private abortMatch(becauseEmpty: boolean): void {
    this.stopMatchTimers();
    const hadMatch = !!this.match;
    this.match = null;
    this.clearCountdown();
    this.clearPollTimer();
    this.pendingMode = null;
    if (this.voteTimer) this.host.clearTimeout(this.voteTimer);
    this.voteTimer = null;
    this.vote = null;
    for (const p of this.players.values()) {
      p.inMatch = false;
      p.ready = p.bot;
    }
    if (hadMatch || this.phase === 'ended') this.matchNumber++;
    this.phase = 'lobby';
    this.markLobby();
    if (becauseEmpty) this.host.log('info', 'match aborted (no humans)', { room: this.code });
  }

  private lobbyPlayer(p: PlayerRec): LobbyPlayer {
    const lp: LobbyPlayer = {
      id: p.id,
      name: p.name,
      team: p.team,
      level: p.level,
      prestige: p.prestige,
      ready: p.ready,
      ping: p.ping,
      bot: p.bot,
      connected: p.connected,
      host: p.id === this.hostId,
      cosmetics: p.cosmetics,
    };
    if (p.bot) lp.botDifficulty = p.botDifficulty;
    if (p.profileId) lp.profileId = p.profileId;
    if (p.verifiedLevel !== undefined) lp.verifiedLevel = p.verifiedLevel;
    return lp;
  }
}

// ------------------------------------------------------------------ utilidades
function structuredCloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Posición del espectador en su snapshot (self.move.pos o su entrada en players). */
function snapshotPosition(snap: SnapshotData, id: number): Vec3 | null {
  const self = snap.self as unknown as { move?: { pos?: Vec3 } } | null;
  if (self?.move?.pos) return self.move.pos;
  const me = snap.players.find((pl) => pl.id === id);
  return me ? me.pos : null;
}
