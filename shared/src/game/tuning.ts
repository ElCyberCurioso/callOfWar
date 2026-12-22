/**
 * Engine-level tuning of the match simulation (NOT balance data: weapon/equipment/streak/mode values live in
 * shared/src/content). These are the knobs of the rules engine itself; documented in docs/GAMEPLAY_SIM.md.
 */
import { SIM_DT } from '../constants/index';

export const SIM_DT_MS = SIM_DT * 1000;

export const GAME_TUNING = {
  // ---- input / ticking
  /** Without inputs for this long a connected human is stepped with an idle command. */
  idleInputAfterMs: 250,
  /** Max world substeps simulated in one step() call (longer stalls skip time). */
  maxSubstepsPerStep: 30,
  /** Max input credit (inputs that may be processed in a burst to catch up). */
  maxInputCredit: 12,
  poseHistoryCapacity: 64,

  // ---- respawn
  /** Extra wait after respawnDelayMs before an automatic respawn (no `skip`). */
  autoRespawnExtraMs: 2000,
  /** Bots respawn this long after the delay (plus jitter). */
  botRespawnExtraMs: 300,

  // ---- combat
  assistWindowMs: 5000,
  assistMinDamage: 20,
  meleeRange: 1.8,
  meleeDamage: 100,
  /** cos of the half-angle of the melee cone. */
  meleeConeCos: Math.cos((40 * Math.PI) / 180),
  /** Headshots ignore this fraction of armour. */
  headshotArmorBypass: 0.5,
  hardcoreDamageMult: 1,
  /** Falls faster than this (m/s) hurt. */
  fallDamageMinSpeed: 13,
  /** Damage per m/s over the threshold. */
  fallDamagePerMs: 9,
  /** Unsuppressed shots reveal the shooter on enemy radar this long (if rules.radar). */
  fireRevealMs: 1500,
  /** Suppressed shot events reach this fraction of the weapon's sound range. */
  suppressedSoundMult: 0.35,
  /** Minimum radius of shot events (tracers are visible further than they are audible). */
  shotEventMinRadius: 45,
  /** Radius of reload / melee / throw sound events. */
  actionSoundRadius: 25,
  explosionEventRadius: 90,
  /** Explosion damage to the thrower's own team only with friendly fire; self-damage always. */
  selfExplosiveMult: 1,

  // ---- medals
  multiKillWindowMs: 4000,
  longshotM: 40,
  rescueWindowMs: 3000,
  objectiveDefenseRadiusPad: 6,

  // ---- interest management
  visGraceMs: 1000,
  alwaysVisibleM: 3,
  /** Movement sounds of other players carry this far (the client uses the same limit). */
  earshotM: 45,
  entityViewRange: 90,
  projectileViewRange: 45,
  /** Enemy mines/charges/sensors are visible without detectEquipment only within this range (and LOS). */
  stealthEquipViewRange: 6,
  detectEquipmentRange: 40,

  // ---- killcam
  killcamHz: 15,
  killcamWindowMs: 5000,
  killcamFramesMax: 75,

  // ---- spawns
  spawnSafeDist: 15,
  spawnDeathMemoryMs: 12000,
  spawnDeathRadius: 9,
  spawnReuseMs: 6000,
  spawnSightRange: 60,

  // ---- misc
  interactRadius: 2.2,
  /** Hit sphere radius used for shootable entities without a specific value. */
  defaultEntityRadius: 0.5,
  pickupRadius: 1.6,
} as const;

/** Hit sphere radii per entity kind (m). */
export const ENTITY_RADIUS: Record<string, number> = {
  prox_mine: 0.3,
  remote_charge: 0.3,
  motion_sensor: 0.3,
  decoy: 0.3,
  med_station: 0.6,
  supply_box: 0.6,
  jammer_field: 0.5,
  holo_decoy: 0.5,
  scout_drone: 0.9,
  combat_drone: 1.0,
  auto_turret: 0.8,
  gunship: 3.5,
  supply_drop: 0.9,
};
