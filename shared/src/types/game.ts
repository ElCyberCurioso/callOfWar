/**
 * Contrato entre la simulación de partida (shared/src/game → MatchSim),
 * la sala transport-agnostic (shared/src/room → RoomCore) y el cliente.
 *
 * MatchSim es AUTORITATIVA: la ejecuta el servidor (Durable Object / Node) para
 * partidas online y el propio cliente (Web Worker) para entrenamiento sin conexión.
 */
import type { Vec3 } from './math';
import type { MapDef, SurfaceType } from './map';
import type {
  AbilityId,
  BotDifficulty,
  BotProfile,
  ClassLoadout,
  EquipmentId,
  ModeId,
  PlayerCosmetics,
  RulesConfig,
  StreakId,
  WeaponLoadout,
} from './content';
import type { InputCmd } from '../sim/input';
import type { MoveState, Stance } from '../sim/movement';
import type { WeaponRuntime } from '../sim/weapon';

/** Flags públicos de jugador (bitmask) visibles para otros clientes. */
export const PF = {
  ALIVE: 1 << 0,
  SPRINT: 1 << 1,
  ADS: 1 << 2,
  RELOAD: 1 << 3,
  SLIDE: 1 << 4,
  MANTLE: 1 << 5,
  AIR: 1 << 6,
  PROTECTED: 1 << 7,
  BOOST: 1 << 8,
  ARMOR: 1 << 9,
  /** Revelado legítimamente (radar, pulso, sensor, disparo sin silenciador en radar). */
  REVEALED: 1 << 10,
  STUNNED: 1 << 11,
  BLINDED: 1 << 12,
  /** Ha disparado en este tick. */
  FIRING: 1 << 13,
  SWITCHING: 1 << 14,
  INSPECT: 1 << 15,
  /** Plantando/desactivando/interactuando. */
  INTERACTING: 1 << 16,
  /** Cuerpo a cuerpo en curso. */
  MELEE: 1 << 17,
  /** Lanzando equipamiento. */
  THROWING: 1 << 18,
  /** Llevando el dispositivo (Eliminación táctica). */
  CARRIER: 1 << 19,
  /** Jugador desconectado con plaza reservada. */
  DISCONNECTED: 1 << 20,
  /** Se le oye menos de lo normal (ventaja): solo mientras hace ruido cerca de quien recibe el snapshot. */
  QUIET: 1 << 21,
  /** Usando un aparato con la mano izquierda (habilidad o racha): `BUSY` del arma en curso. */
  DEVICE: 1 << 22,
  /** Encarado a un mapa o radio para pedir una racha (va siempre con `DEVICE`). */
  CALLING: 1 << 23,
} as const;

/** Estado público de un jugador tal y como lo ve otro cliente (tras gestión de interés). */
export interface PlayerPublic {
  id: number;
  team: number;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  stance: Stance;
  flags: number;
  weaponId: string;
  /** Solo se envía al propio jugador y a sus aliados. */
  hp?: number;
}

export interface ActiveEffects {
  blindMs: number;
  stunMs: number;
  empMs: number;
  boostMs: number;
  armorMs: number;
  /** Dentro de una nube de humo. */
  inSmoke: boolean;
  /** Bajo efecto de un inhibidor de radar enemigo. */
  jammed: boolean;
}

/** Estado completo del jugador local (predicción, reconciliación y HUD). */
export interface SelfState {
  id: number;
  alive: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  move: MoveState;
  weapon: WeaponRuntime;
  /** IDs de armas [primaria, secundaria] en uso (juego de armas puede cambiarlas). */
  weapons: [string, string];
  /** Versión del loadout activo; cambia al reaparecer con otra clase. */
  loadoutVersion: number;
  /** `armed`: hay cargas remotas propias listas para detonar. */
  lethal: { id: EquipmentId; count: number; armed: boolean };
  tactical: { id: EquipmentId; count: number };
  ability: { id: AbilityId | null; cooldownMs: number; activeMs: number; ready: boolean };
  /** Puntos de racha en la vida actual. */
  streakPoints: number;
  /** Rachas seleccionadas para esta partida (3). */
  streakSlots: [StreakId | null, StreakId | null, StreakId | null];
  /** Rachas obtenidas y pendientes de usar (por slot). Se conservan al morir. */
  streakReady: [boolean, boolean, boolean];
  effects: ActiveEffects;
  /** ms hasta poder reaparecer (si muerto). */
  respawnInMs: number;
  /** Nivel en Juego de armas. */
  gunLevel: number;
  /** ID del jugador observado (muerto / espectador). */
  spectating: number | null;
}

/** Entidades dinámicas no-jugador (proyectiles, desplegables, rachas, objetivos). */
export type EntityKind =
  | EquipmentId
  | 'barrier'
  | 'med_station'
  | 'supply_box'
  | 'jammer_field'
  | 'holo_decoy'
  | 'scout_drone'
  | 'combat_drone'
  | 'auto_turret'
  | 'gunship'
  | 'strike_marker'
  | 'strike_missile'
  | 'supply_drop'
  | 'dog_tag'
  | 'bomb'
  | 'ping_marker';

export interface EntityState {
  id: number;
  kind: EntityKind;
  owner: number;
  team: number;
  pos: Vec3;
  yaw?: number;
  pitch?: number;
  hp?: number;
  maxHp?: number;
  /** Estado específico (armado, activo, etc.). */
  state?: number;
  /** ms restantes de vida/efecto. */
  timeLeftMs?: number;
}

export interface ZoneState {
  id: string;
  pos: Vec3;
  radius: number;
  /** -1 neutral. */
  owner: number;
  /** Equipo capturando o -1. */
  capturingTeam: number;
  progress: number; // 0..1
  contested: boolean;
  active: boolean;
}

export interface ObjectiveState {
  mode: ModeId;
  zones: ZoneState[];
  /** ms para el siguiente cambio de punto móvil. */
  hardpointMoveInMs?: number;
  bomb?: {
    carrier: number | null;
    pos: Vec3 | null;
    planted: boolean;
    site: string | null;
    timerMs: number;
    plantProgress: number;
    defuseProgress: number;
  };
  round?: {
    number: number;
    wins: [number, number];
    alive: [number, number];
    /** Equipo atacante (planta el dispositivo). */
    attackers: 0 | 1;
    timeLeftMs: number;
    phase: 'prematch' | 'live' | 'post';
  };
}

export interface ScoreRow {
  id: number;
  name: string;
  team: number;
  bot: boolean;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  objectives: number;
  bestStreak: number;
  gunLevel: number;
  alive: boolean;
  ping: number;
}

export interface Scoreboard {
  teams: [number, number];
  rows: ScoreRow[];
}

/** Snapshot lógico por espectador. La codificación delta en el cable es cosa del protocolo. */
export interface SnapshotData {
  tick: number;
  time: number;
  /** Último InputCmd.seq procesado del espectador. */
  ack: number;
  self: SelfState | null;
  players: PlayerPublic[];
  entities: EntityState[];
  objective: ObjectiveState;
  timeLeftMs: number;
}

export interface KillcamFrame {
  t: number;
  killer: { pos: Vec3; yaw: number; pitch: number; stance: Stance; flags: number; weaponId: string };
  victim: { pos: Vec3; yaw: number; pitch: number; stance: Stance; flags: number };
}

export interface KillcamData {
  killerId: number;
  victimId: number;
  killerName: string;
  victimName: string;
  weaponId: string;
  attachments: string[];
  distance: number;
  hits: number;
  killerHpLeft: number;
  headshot: boolean;
  /** ~10–20 Hz durante los últimos ~4 s. */
  frames: KillcamFrame[];
  shots: Array<{ t: number; origin: Vec3; end: Vec3 }>;
}

export type KillCause = string; // weaponId | EquipmentId | StreakId | 'melee' | 'fall' | 'bounds'

export interface RadarContact {
  x: number;
  z: number;
  /** Hacia dónde mira (solo el radar avanzado). */
  yaw?: number;
}

export type GameEvent =
  | { e: 'spawn'; id: number; pos: Vec3; yaw: number; primary: WeaponLoadout; secondary: WeaponLoadout; protectedMs: number }
  | { e: 'shot'; id: number; weaponId: string; origin: Vec3; ends: Vec3[]; surfaces: Array<SurfaceType | 'player' | null>; suppressed: boolean }
  | { e: 'hit'; target: number; dmg: number; headshot: boolean; killed: boolean; armor: boolean }
  | { e: 'damaged'; amount: number; fromDir: Vec3; source: number | null; cause: KillCause }
  | {
      e: 'kill';
      killer: number | null;
      victim: number;
      cause: KillCause;
      headshot: boolean;
      assister: number | null;
      dist: number;
      lastBullet: boolean;
    }
  | { e: 'medal'; id: number; medal: string }
  | { e: 'score'; id: number; amount: number; reason: string }
  | { e: 'streak_ready'; slot: number; streak: StreakId }
  | { e: 'streak_used'; id: number; streak: StreakId; target?: Vec3 }
  /** Saca el aparato para pedir una racha (se activa al pulsar, con `streak_used`). */
  | { e: 'streak_cast'; id: number; streak: StreakId }
  /** Barrido del radar del grupo: dónde estaba cada enemigo en ese instante. El siguiente llega a los `ms`. */
  | { e: 'radar_ping'; streak: StreakId; ms: number; contacts: RadarContact[] }
  | { e: 'ability'; id: number; ability: AbilityId; pos: Vec3 }
  | { e: 'explosion'; pos: Vec3; kind: string; radius: number }
  | { e: 'effect'; kind: 'blind' | 'stun' | 'emp' | 'reveal' | 'heal' | 'resupply'; ms: number }
  | { e: 'objective'; kind: 'captured' | 'lost' | 'contested' | 'neutralized' | 'planted' | 'defused' | 'detonated' | 'moved' | 'tag_confirmed' | 'tag_denied'; objId: string; team: number; by: number | null }
  | { e: 'round'; kind: 'start' | 'end'; round: number; winnerTeam: number | null; reason: string }
  | { e: 'gun_level'; id: number; level: number; weaponId: string }
  | { e: 'killcam'; data: KillcamData }
  | { e: 'msg'; key: string; params?: Record<string, string | number> }
  | { e: 'marker'; from: number; pos: Vec3; kind: 'enemy' | 'help' | 'defend' | 'attack' | 'generic' }
  | { e: 'quick'; from: number; msg: number }
  | { e: 'reload'; id: number; empty: boolean }
  | { e: 'melee'; id: number }
  | { e: 'throw'; id: number; equip: EquipmentId };

export type EventTarget =
  | 'all'
  | { player: number }
  | { team: number }
  /** Jugadores dentro de radio (sonidos, disparos lejanos…). */
  | { near: Vec3; radius: number; except?: number };

export interface OutEvent {
  to: EventTarget;
  ev: GameEvent;
}

export interface MatchConfig {
  map: MapDef;
  modeId: ModeId;
  rules: RulesConfig;
  seed: number;
  /** Partida competitiva (afecta a progresión). */
  ranked: boolean;
}

export interface SimPlayerInit {
  id: number;
  name: string;
  team: number;
  bot: boolean;
  botDifficulty?: BotDifficulty;
  botProfile?: BotProfile;
  loadout: ClassLoadout;
  cosmetics: PlayerCosmetics;
  level: number;
}

export type GameAction =
  /** Activar racha del slot (0..2) con objetivo opcional (mapa táctico). */
  | { a: 'streak'; slot: number; target?: Vec3 }
  /** Cambiar clase: se aplica al reaparecer. */
  | { a: 'loadout'; loadout: ClassLoadout }
  | { a: 'marker'; pos: Vec3; kind: 'enemy' | 'help' | 'defend' | 'attack' | 'generic' }
  | { a: 'quick'; msg: number }
  | { a: 'spectate'; target: number | null }
  /** Omitir killcam / pedir reaparición. */
  | { a: 'skip' };

export interface WeaponMatchStats {
  kills: number;
  shots: number;
  hits: number;
  headshots: number;
  xp: number;
}

export interface PlayerMatchStats {
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  shots: number;
  hits: number;
  headshots: number;
  damage: number;
  objectives: number;
  captures: number;
  defends: number;
  bestStreak: number;
  streaksUsed: number;
  abilitiesUsed: number;
  medals: string[];
  timePlayedMs: number;
  weapons: Record<string, WeaponMatchStats>;
  /** Clases distintas usadas. */
  classesUsed: string[];
}

export interface MatchResult {
  modeId: ModeId;
  mapId: string;
  winnerTeam: number | null;
  winnerId: number | null;
  teamScores: [number, number];
  rows: ScoreRow[];
  mvpId: number | null;
  durationMs: number;
  reason: 'score' | 'time' | 'rounds' | 'forfeit' | 'host';
  stats: Record<number, PlayerMatchStats>;
  bestPlay: KillcamData | null;
  ranked: boolean;
}

export interface IMatchSim {
  readonly config: MatchConfig;
  /** Alta de jugador (también a mitad de partida si las reglas lo permiten). */
  addPlayer(p: SimPlayerInit, nowMs: number): void;
  removePlayer(id: number): void;
  setPlayerConnected(id: number, connected: boolean): void;
  /** Sustituye un bot por un humano conservando equipo y puntuación del hueco. */
  replaceBot(botId: number, human: SimPlayerInit): void;
  changeTeam(id: number, team: number): void;
  /** Cambia la dificultad de un bot en plena partida (sin efecto en humanos). */
  setBotDifficulty(id: number, difficulty: BotDifficulty): void;
  /** Encola un input ya saneado (sanitizeInput). */
  queueInput(id: number, cmd: InputCmd): void;
  action(id: number, a: GameAction): void;
  /** Avanza la simulación hasta nowMs en pasos fijos SIM_DT. Llamar en cada tick del servidor. */
  step(nowMs: number): void;
  drainEvents(): OutEvent[];
  /** Snapshot con gestión de interés (sin enemigos ocultos salvo revelados). */
  snapshotFor(viewerId: number): SnapshotData;
  /** Snapshot de espectador libre (sin restricciones de equipo; solo si las reglas lo permiten). */
  snapshotSpectator(): SnapshotData;
  lastProcessedSeq(id: number): number;
  getScoreboard(): Scoreboard;
  /** Resultado si la partida ha terminado, si no null. */
  getResult(): MatchResult | null;
  getStats(): Record<number, PlayerMatchStats>;
  /** Número de entidades activas (diagnóstico). */
  entityCount(): number;
}
