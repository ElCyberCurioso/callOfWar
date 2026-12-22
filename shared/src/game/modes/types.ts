import type { Vec3 } from '../../types/math';
import type { SpawnPoint } from '../../types/map';
import type { ObjectiveState } from '../../types/game';
import type { Game, SimPlayer } from '../state';

export interface KillInfo {
  cause: string;
  headshot: boolean;
  melee: boolean;
  /** Kill by a scorestreak entity. */
  streak: boolean;
  explosive: boolean;
}

export type BotObjectiveKind = 'capture' | 'defend' | 'hold' | 'plant' | 'defuse' | 'pickup' | 'collect' | 'escort';

/** Hint for bots: where the objective play is (all public information). */
export interface BotObjective {
  kind: BotObjectiveKind;
  pos: Vec3;
  radius: number;
  /** Higher = more important. */
  priority: number;
  /** Requires holding INTERACT inside the radius. */
  interact: boolean;
  id: string;
}

export interface ModeController {
  init(g: Game): void;
  /** Every world substep (after players and entities). */
  tick(g: Game, dtMs: number): void;
  /** A player died (killer null = environment/suicide; killer === victim = suicide). */
  onKill(g: Game, victim: SimPlayer, killer: SimPlayer | null, info: KillInfo): void;
  /** Objective context of a kill for medals/score: killer defended (victim attacked the killer's objective) or attacked. */
  objectiveKillKind(g: Game, victim: SimPlayer, killer: SimPlayer): 'defense' | 'offense' | null;
  canRespawn(g: Game, p: SimPlayer): boolean;
  /** Spawn candidates override; null = default pool. */
  spawnPool(g: Game, p: SimPlayer): SpawnPoint[] | null;
  /** Players frozen (pre-round). */
  frozen(g: Game): boolean;
  objectiveState(g: Game): ObjectiveState;
  onPlayerAdded(g: Game, p: SimPlayer): void;
  onPlayerRemoved(g: Game, p: SimPlayer): void;
  /** Zones currently contested/active (spawns avoid them). */
  hotZones(g: Game): Array<{ pos: Vec3; radius: number }>;
  botObjectives(g: Game, p: SimPlayer): BotObjective[];
  /** Time limit reached: decide the winner and end. */
  onTimeUp(g: Game): void;
  /** Mode-specific time left (rounds) or null to use the match time limit. */
  timeLeftMs(g: Game): number | null;
}
