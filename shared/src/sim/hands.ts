/**
 * Manos ocupadas: lanzar equipamiento, usar una habilidad, detonar una carga o pedir una racha lleva su tiempo.
 * Mientras dura el gesto no se dispara, ni se apunta, ni se recarga, ni se cambia de arma, y el efecto no llega
 * al pulsar la tecla sino en el instante del gesto en que la mano suelta el objeto o aprieta el botón.
 *
 * El reloj vive en `WeaponRuntime` (`busy`, `busyLeftMs`, `busyTotalMs`) y lo avanza `stepWeapon`, igual en el
 * servidor que en la predicción del cliente.
 */
import type { AbilityId, EquipmentId, StreakId } from '../types/content';

export const HANDS = { NONE: 0, LETHAL: 1, TACTICAL: 2, ABILITY: 3, STREAK: 4, DETONATE: 5 } as const;
export type HandsUse = (typeof HANDS)[keyof typeof HANDS];

/** Lo que las manos pueden empezar a hacer ahora mismo: ms del gesto, 0 = no disponible. */
export interface HandsReady {
  lethal: number;
  tactical: number;
  ability: number;
  /** Hay cargas propias armadas: la tecla del letal las detona en vez de lanzar otra. */
  detonate: boolean;
}

/** Fracción del gesto en la que se suelta lo lanzado. */
export const THROW_RELEASE = 0.42;
/** Fracción del gesto en la que se aprieta el botón, se deja el objeto en el suelo o se confirma la petición. */
export const DEVICE_RELEASE = 0.62;

export function releaseFrac(use: number): number {
  return use === HANDS.LETHAL || use === HANDS.TACTICAL ? THROW_RELEASE : DEVICE_RELEASE;
}

const THROW_MS = 650;
/** Minas, cargas y sensores: se lanzan cerca y con más cuidado. */
const PLACE_MS = 800;
const PLACED: ReadonlySet<EquipmentId> = new Set<EquipmentId>(['prox_mine', 'remote_charge', 'motion_sensor']);

export function equipmentHandsMs(id: EquipmentId): number {
  return PLACED.has(id) ? PLACE_MS : THROW_MS;
}

export const DETONATE_MS = 620;

const ABILITY_MS: Readonly<Record<AbilityId, number>> = {
  kinetic_boost: 700,
  recon_pulse: 650,
  barrier: 850,
  med_station: 900,
  armor_plate: 950,
  supply_box: 850,
  holo_decoy: 750,
  jammer: 850,
};

export function abilityHandsMs(id: AbilityId): number {
  return ABILITY_MS[id];
}

const STREAK_MS: Readonly<Record<StreakId, number>> = {
  recon_radar: 1500,
  supply_drop: 1350,
  radar_jammer: 1500,
  scout_drone: 1500,
  auto_turret: 1400,
  precision_strike: 1600,
  combat_drone: 1600,
  advanced_radar: 1500,
  gunship: 1800,
  emp_storm: 1700,
};

export function streakHandsMs(id: StreakId): number {
  return STREAK_MS[id];
}
