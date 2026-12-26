/**
 * Shared per-input player stepping. The server (MatchSim) and the client prediction MUST both call
 * `stepPlayerCore` with the same inputs so that prediction matches the authoritative result exactly.
 *
 * One InputCmd = one SIM_DT step: build MoveParams → stepMove → build WeaponCtx from the post-move state →
 * stepWeapon. What equipment, abilities and interactions do, and damage, is server-only (events/snapshots); the time
 * they keep the hands busy is part of the step.
 */
import { SIM_DT } from '../constants/index';
import type { PerkEffects, RulesConfig, WeaponStats } from '../types/content';
import type { CollisionWorld } from '../sim/collision';
import type { HandsReady } from '../sim/hands';
import type { InputCmd } from '../sim/input';
import type { MoveEvents, MoveParams, MoveState } from '../sim/movement';
import { createMoveEvents, defaultMoveParams, stepMove } from '../sim/movement';
import type { WeaponCtx, WeaponEvents, WeaponFireDef, WeaponRuntime } from '../sim/weapon';
import { adsMoveMultiplier, createWeaponEvents, stepWeapon } from '../sim/weapon';
import { hash2 } from '../sim/rng';
import { ABILITY_BY_ID } from '../content/abilities';
import { EQUIPMENT_BY_ID } from '../content/equipment';

/** Neutral perk effects (no perk equipped). */
export function neutralPerkEffects(): PerkEffects {
  return {
    sprintDurationMult: 1,
    moveSpeedMult: 1,
    mantleSpeedMult: 1,
    stanceSpeedMult: 1,
    switchSpeedMult: 1,
    recoilMult: 1,
    flinchMult: 1,
    ammoRegenPerSec: 0,
    footstepVolumeMult: 1,
    empResist: 0,
    detectEquipment: false,
    radarImmune: false,
  };
}

/** Deterministic per-player spread seed (client needs the match seed + its player id). */
export function weaponSeedFor(matchSeed: number, playerId: number): number {
  return hash2(matchSeed | 0, playerId | 0);
}

/** Everything that parameterizes one player step (server: from SimPlayer; client: from SelfState + loadout). */
export interface PlayerStepInputs {
  stats: readonly [WeaponStats, WeaponStats];
  defs: readonly [WeaponFireDef, WeaponFireDef];
  perks: PerkEffects;
  rules: Pick<RulesConfig, 'speedMult' | 'gravityMult' | 'infiniteAmmo'>;
  /** SelfState.effects.stunMs > 0 */
  stunned: boolean;
  /** SelfState.effects.boostMs > 0 (kinetic_boost) */
  boosted: boolean;
  alive: boolean;
  /** Pre-round freeze (ObjectiveState.round.phase === 'prematch') or match ended. */
  frozen: boolean;
  /** weaponSeedFor(matchSeed, playerId) */
  seed: number;
  /** Equipment and ability at hand (none while undefined). */
  hands?: HandsReady;
}

/** Slow multiplier of the stun grenade and speed multiplier of kinetic boost (content values). */
const STUN_SLOW = EQUIPMENT_BY_ID.stun.params.slowMult ?? 0.5;
const BOOST_MULT = ABILITY_BY_ID.kinetic_boost.params.speedMult ?? 1.3;

/** Fills `out` (MoveParams) for one step. */
export function buildMoveParams(inp: PlayerStepInputs, rt: WeaponRuntime, out: MoveParams = defaultMoveParams()): MoveParams {
  const st = inp.stats[rt.active];
  out.adsMult = adsMoveMultiplier(st, rt.adsT);
  out.weaponMult = st.moveSpeedMult;
  out.perkMoveMult = inp.perks.moveSpeedMult;
  out.perkSprintDurationMult = inp.perks.sprintDurationMult;
  out.perkMantleSpeedMult = inp.perks.mantleSpeedMult;
  out.perkStanceSpeedMult = inp.perks.stanceSpeedMult;
  let speed = inp.rules.speedMult;
  if (inp.boosted) speed *= BOOST_MULT;
  if (inp.stunned) speed *= STUN_SLOW;
  out.speedMult = speed;
  out.gravityMult = inp.rules.gravityMult;
  out.canMove = inp.alive && !inp.frozen;
  out.canSprint = !inp.stunned;
  out.canJump = !inp.frozen;
  out.fireStopsSprint = true;
  return out;
}

/** Fills `out` (WeaponCtx) from the post-move state. */
export function buildWeaponCtx(
  inp: PlayerStepInputs,
  move: MoveState,
  params: MoveParams,
  out?: WeaponCtx,
): WeaponCtx {
  const speedRef = Math.max(0.1, params.baseSpeed * params.speedMult);
  const hv = Math.sqrt(move.vel.x * move.vel.x + move.vel.z * move.vel.z);
  const moving = Math.min(1, hv / speedRef);
  const ctx: WeaponCtx = out ?? {
    stats: inp.stats,
    defs: inp.defs,
    sprinting: false,
    sliding: false,
    airborne: false,
    stance: 0,
    moving: 0,
    canAct: true,
    infiniteAmmo: false,
    switchSpeedMult: 1,
    adsAllowed: true,
    seed: inp.seed,
  };
  ctx.stats = inp.stats;
  ctx.defs = inp.defs;
  ctx.sprinting = move.sprinting;
  ctx.sliding = move.slideTime > 0;
  ctx.airborne = !move.onGround;
  ctx.stance = move.stance;
  ctx.moving = moving;
  ctx.canAct = inp.alive && !inp.frozen && move.mantleTime <= 0;
  ctx.infiniteAmmo = inp.rules.infiniteAmmo;
  ctx.switchSpeedMult = inp.perks.switchSpeedMult;
  ctx.adsAllowed = true;
  ctx.seed = inp.seed;
  ctx.frozen = inp.alive && inp.frozen;
  ctx.hands = inp.hands;
  return ctx;
}

/** Reusable scratch objects for stepPlayerCore (one per stepping context; avoids allocations). */
export interface PlayerStepScratch {
  params: MoveParams;
  wctx: WeaponCtx | undefined;
  moveEv: MoveEvents;
  weaponEv: WeaponEvents;
}

export function createPlayerStepScratch(): PlayerStepScratch {
  return { params: defaultMoveParams(), wctx: undefined, moveEv: createMoveEvents(), weaponEv: createWeaponEvents() };
}

/** Alias kept for integration docs: builds both contexts for a step. */
export function buildPlayerStepContext(
  inp: PlayerStepInputs,
  move: MoveState,
  rt: WeaponRuntime,
  scratch: PlayerStepScratch = createPlayerStepScratch(),
): { params: MoveParams; wctx: WeaponCtx } {
  buildMoveParams(inp, rt, scratch.params);
  scratch.wctx = buildWeaponCtx(inp, move, scratch.params, scratch.wctx);
  return { params: scratch.params, wctx: scratch.wctx };
}

/**
 * Steps one player by one InputCmd (SIM_DT). Mutates `move` and `rt`. Returns the scratch event objects
 * (valid until the next call with the same scratch). Identical on server and client.
 */
export function stepPlayerCore(
  move: MoveState,
  rt: WeaponRuntime,
  cmd: InputCmd,
  inp: PlayerStepInputs,
  world: CollisionWorld,
  scratch: PlayerStepScratch,
): { move: MoveEvents; weapon: WeaponEvents } {
  const params = buildMoveParams(inp, rt, scratch.params);
  stepMove(move, cmd, params, world, SIM_DT, scratch.moveEv);
  scratch.wctx = buildWeaponCtx(inp, move, params, scratch.wctx);
  stepWeapon(rt, cmd, scratch.wctx, SIM_DT * 1000, scratch.weaponEv);
  return { move: scratch.moveEv, weapon: scratch.weaponEv };
}
