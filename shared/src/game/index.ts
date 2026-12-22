/**
 * Gameplay simulation (authoritative match): server RoomCore and the offline Web Worker use the same code.
 * See README.md in this folder.
 */
export { createMatchSim, MatchSim } from './match';
export { SIM_DT_MS, GAME_TUNING, ENTITY_RADIUS } from './tuning';
export {
  buildPlayerStepContext,
  buildMoveParams,
  buildWeaponCtx,
  createPlayerStepScratch,
  neutralPerkEffects,
  stepPlayerCore,
  weaponSeedFor,
} from './playerStep';
export type { PlayerStepInputs, PlayerStepScratch } from './playerStep';
export { resolveLoadout, mergePerks, sanitizeForMatch, equalLoadout } from './loadout';
export type { ResolvedLoadout } from './loadout';
export { barrierBox } from './abilities';
export { ES } from './state';
export { multiKillMedalId, streakMedalId } from './medals';
export {
  buildNavGraph,
  getNavGraph,
  findPath,
  nearestNode,
  smoothPath,
  reachableFrom,
  nodePos,
  NAV_CELL,
  NAV_MAX_DROP,
  EDGE_WALK,
  EDGE_MANTLE,
  EDGE_DROP,
} from './bots/nav';
export type { NavGraph, AvoidArea } from './bots/nav';
export { BotBrain } from './bots/brain';
