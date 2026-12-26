/**
 * Internal state of the match simulation (players, entities, world). Plain data + small helpers;
 * the logic lives in the sibling modules (combat, equipment, modes/…), all operating on `Game`.
 */
import type { Vec3 } from '../types/math';
import type {
  AbilityId,
  BotDifficulty,
  BotProfile,
  ClassLoadout,
  EquipmentId,
  ModeDef,
  PlayerCosmetics,
  RulesConfig,
  StreakId,
} from '../types/content';
import type {
  EntityKind,
  GameEvent,
  EventTarget,
  KillcamData,
  MatchConfig,
  OutEvent,
  PlayerMatchStats,
} from '../types/game';
import type { InputCmd } from '../sim/input';
import type { MoveState } from '../sim/movement';
import type { WeaponRuntime } from '../sim/weapon';
import type { ProjectileState } from '../sim/projectile';
import type { RngState } from '../sim/rng';
import { CollisionWorld } from '../sim/collision';
import { PoseHistory } from '../sim/lagcomp';
import type { ResolvedLoadout } from './loadout';
import type { PlayerStepInputs, PlayerStepScratch } from './playerStep';
import type { ModeController } from './modes/types';
import type { BotBrain } from './bots/brain';
import type { KillcamBuffer } from './killcam';
import type { NavGraph } from './bots/nav';

/** EntityState.state values (see README). */
export const ES = {
  /** In flight / rolling / inactive. */
  IDLE: 0,
  /** Effect running (smoke cloud, fire, decoy, deployed ability, streak active). */
  ACTIVE: 1,
  /** Armed (mines, remote charges, motion sensors). */
  ARMED: 2,
  /** Triggered (mine about to detonate). */
  TRIGGERED: 3,
  /** Disabled by EMP / jammer. */
  DISABLED: 4,
  /** Falling (supply drop / missile) or planted bomb ticking. */
  FALLING: 5,
} as const;

export interface DamageRec {
  from: number;
  amount: number;
  t: number;
}

export interface PlayerFx {
  blindMs: number;
  stunMs: number;
  empMs: number;
  boostMs: number;
  armorMs: number;
  burnMs: number;
  burnOwner: number | null;
  /** Computed each tick: inside an enemy jammer field or team jammed by radar_jammer. */
  jammed: boolean;
  /** Computed each tick. */
  inSmoke: boolean;
}

export interface SimPlayer {
  id: number;
  name: string;
  team: number;
  bot: boolean;
  difficulty: BotDifficulty;
  profile: BotProfile;
  level: number;
  cosmetics: PlayerCosmetics;
  rawLoadout: ClassLoadout;
  pendingLoadout: ClassLoadout | null;
  lo: ResolvedLoadout;
  loadoutVersion: number;
  classesUsed: string[];
  connected: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  move: MoveState;
  weapon: WeaponRuntime;
  history: PoseHistory;
  seed: number;
  scratch: PlayerStepScratch;
  /** Step context inputs (refreshed before every step). */
  inputs: PlayerStepInputs;
  queue: InputCmd[];
  lastSeq: number;
  lastCmd: InputCmd;
  lastInputAt: number;
  credit: number;
  /** Buttons of the previous processed command (server-side edges for actions). */
  prevBtn: number;
  lethalCount: number;
  tacticalCount: number;
  abilityCooldownMs: number;
  abilityActiveMs: number;
  fx: PlayerFx;
  protectedUntil: number;
  spawnAt: number;
  spawnCount: number;
  lastDamageAt: number;
  deathAt: number;
  respawnAllowedAt: number;
  autoRespawnAt: number;
  wantRespawn: boolean;
  /** Damage received (assists / rescue). */
  damageLog: DamageRec[];
  /** Damage dealt to other players (rescue medal). */
  dealtLog: DamageRec[];
  streakPoints: number;
  streakFromStreaks: number;
  healPoints: number;
  streakReady: [boolean, boolean, boolean];
  streakEarned: [boolean, boolean, boolean];
  killsThisLife: number;
  killChain: number;
  lastKillAt: number;
  lastKilledBy: number | null;
  stats: PlayerMatchStats;
  gunLevel: number;
  spectating: number | null;
  /** group → revealed until (ms). */
  reveal: Map<number, number>;
  /** group → author of the recon that is marking this player (recon assist). */
  revealBy: Map<number, { by: number; until: number }>;
  lastFireAt: number;
  lastFireTick: number;
  lastFireSuppressed: boolean;
  /** INTERACT held time (ms) for plant/defuse/pickups. */
  interactMs: number;
  interacting: boolean;
  carrier: boolean;
  /** Last loud noise (footstep/shot) for bot hearing. */
  noisePos: Vec3;
  noiseAt: number;
  noiseLoud: number;
  /** viewerId → last time visible (interest grace). */
  visibleTo: Map<number, number>;
  /** Bot AI (null for humans). */
  brain: BotBrain | null;
  joinedAt: number;
  /** Lag-comp rewind target of the input currently being processed. */
  rewindT: number;
  lastMeleeAt: number;
  /** Racha pedida: se activa cuando termina el gesto (`HANDS.STREAK`). */
  cast: { slot: number; target: Vec3 | undefined; streak: StreakId; until: number } | null;
  ammoRegenAcc: number;
}

export interface SimEntity {
  id: number;
  kind: EntityKind;
  owner: number;
  team: number;
  /** Interest/visibility group of the owner (team, or 1000+id in FFA). */
  group: number;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  radius: number;
  state: number;
  bornAt: number;
  expiresAt: number;
  proj: ProjectileState | null;
  stuckTo: number | null;
  stuckOffset: Vec3 | null;
  fuseAt: number;
  armedAt: number;
  triggerAt: number;
  nextAt: number;
  boxId: number;
  target: Vec3 | null;
  dead: boolean;
  disabledUntil: number;
  used: number[];
  shootable: boolean;
  equip: EquipmentId | null;
  ability: AbilityId | null;
  streak: StreakId | null;
  /** Generic counters (missiles left, acquire timer…). */
  n0: number;
  n1: number;
  /** Generic target id (turret/drone target). */
  tgt: number;
  /** Shown to everyone regardless of visibility (barriers: needed for client collision). */
  global: boolean;
  /** Owner team only (unless detectEquipment / very close). */
  stealth: boolean;
}

export interface ShotRecord {
  t: number;
  shooter: number;
  origin: Vec3;
  end: Vec3;
}

export interface Game {
  cfg: MatchConfig;
  rules: RulesConfig;
  mode: ModeDef;
  teams: boolean;
  world: CollisionWorld;
  rng: RngState;
  players: Map<number, SimPlayer>;
  /** Players in insertion order (rebuilt when membership changes). */
  list: SimPlayer[];
  entities: Map<number, SimEntity>;
  nextEntityId: number;
  events: OutEvent[];
  started: boolean;
  t0: number;
  tick: number;
  time: number;
  ended: boolean;
  endReason: 'score' | 'time' | 'rounds' | 'forfeit' | 'host';
  endAt: number;
  winnerTeam: number | null;
  winnerId: number | null;
  teamScore: [number, number];
  modeCtl: ModeController;
  firstBlood: boolean;
  /** Recent deaths for spawn scoring. */
  deaths: Array<{ pos: Vec3; t: number }>;
  /** Spawn index → last use time. */
  spawnUsedAt: Map<number, number>;
  /** group → jammed until (radar_jammer). */
  jammedUntil: Map<number, number>;
  /** group → recon radar until / next sweep / advanced radar until, and what the last sweep saw. */
  radar: Map<number, { reconUntil: number; nextSweep: number; advUntil: number; nextAdv: number; owner: number; sweep: number; contacts: Array<{ id: number; pos: Vec3 }> }>;
  shots: ShotRecord[];
  killcam: KillcamBuffer;
  bestPlay: { score: number; data: KillcamData } | null;
  nav: NavGraph | null;
  /** Smoke spheres refreshed each substep (center, radius). */
  smokes: Array<{ c: Vec3; r: number }>;
  visCache: Map<number, number>;
  visCacheTick: number;
  lastStepNow: number;
  durationMs: number;
}

export function emit(g: Game, to: EventTarget, ev: GameEvent): void {
  g.events.push({ to, ev });
}

export function groupOf(g: Game, p: { team: number; id: number }): number {
  return g.teams ? p.team : 1000 + p.id;
}

export function entityGroupFor(g: Game, team: number, owner: number): number {
  return g.teams ? team : 1000 + owner;
}

/** Are a and b enemies? (FFA: everyone else). */
export function isEnemy(g: Game, a: { team: number; id: number }, b: { team: number; id: number }): boolean {
  if (a.id === b.id) return false;
  if (!g.teams) return true;
  return a.team !== b.team;
}

export function isEnemyOfGroup(g: Game, p: { team: number; id: number }, group: number): boolean {
  return groupOf(g, p) !== group;
}

export function rebuildList(g: Game): void {
  g.list = [...g.players.values()];
}

export function newPoseHistory(cap: number): PoseHistory {
  return new PoseHistory(cap);
}

export function emptyStats(): PlayerMatchStats {
  return {
    kills: 0,
    deaths: 0,
    assists: 0,
    score: 0,
    shots: 0,
    hits: 0,
    headshots: 0,
    damage: 0,
    objectives: 0,
    captures: 0,
    defends: 0,
    bestStreak: 0,
    streaksUsed: 0,
    abilitiesUsed: 0,
    medals: [],
    timePlayedMs: 0,
    weapons: {},
    classesUsed: [],
  };
}

export function weaponStats(p: SimPlayer, weaponId: string): PlayerMatchStats['weapons'][string] {
  let w = p.stats.weapons[weaponId];
  if (!w) {
    w = { kills: 0, shots: 0, hits: 0, headshots: 0, xp: 0 };
    p.stats.weapons[weaponId] = w;
  }
  return w;
}
