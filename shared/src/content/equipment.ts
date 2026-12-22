import type { EquipmentDef, EquipmentId } from '../types/content';

export const EQUIPMENT: EquipmentDef[] = [
  // ---------------- LETALES ----------------
  {
    id: 'frag', name: 'Granada de fragmentación', type: 'lethal',
    description: 'Explota a los 3 s. Letal en el centro, daño decreciente hacia el borde.',
    fuseMs: 3000, throwSpeed: 14, bounce: 0.35, radius: 5.5, damage: 120, effectMs: 0, maxCarry: 2,
    params: { minDamageFrac: 0.2, cookable: 1, shakeIntensity: 0.6 },
    unlockLevel: 1, cost: 0,
  },
  {
    id: 'sticky', name: 'Explosivo adhesivo', type: 'lethal',
    description: 'Se adhiere a superficies y jugadores. Explota a los 2.5 s.',
    fuseMs: 2500, throwSpeed: 13, bounce: 0, radius: 4.5, damage: 120, effectMs: 0, maxCarry: 2,
    params: { sticksToPlayers: 1, minDamageFrac: 0.15, shakeIntensity: 0.6 },
    unlockLevel: 4, cost: 1,
  },
  {
    id: 'prox_mine', name: 'Mina de proximidad', type: 'lethal',
    description: 'Se arma en 1.2 s y detona cuando un enemigo entra en su radio de activación.',
    fuseMs: 0, throwSpeed: 6, bounce: 0, radius: 4, damage: 130, effectMs: 0, maxCarry: 1,
    params: { armMs: 1200, triggerRadius: 2.5, hp: 20, detonateDelayMs: 250, visibleToEnemies: 0 },
    unlockLevel: 8, cost: 1,
  },
  {
    id: 'remote_charge', name: 'Carga remota', type: 'lethal',
    description: 'Colócala y detónala manualmente cuando quieras. Se destruye al morir.',
    fuseMs: 0, throwSpeed: 8, bounce: 0, radius: 5, damage: 140, effectMs: 0, maxCarry: 1,
    params: { remoteDetonate: 1, hp: 30, armMs: 600, destroyedOnOwnerDeath: 1 },
    unlockLevel: 14, cost: 1,
  },
  {
    id: 'incendiary', name: 'Granada incendiaria', type: 'lethal',
    description: 'Crea un charco de fuego durante 6 s: daño inicial y quemaduras continuas.',
    fuseMs: 1800, throwSpeed: 13, bounce: 0.2, radius: 4, damage: 25, effectMs: 6000, maxCarry: 1,
    params: { dotPerSec: 18, burnLingerMs: 1500, blocksVision: 0 },
    unlockLevel: 20, cost: 1,
  },
  // ---------------- TÁCTICOS ----------------
  {
    id: 'smoke', name: 'Granada de humo', type: 'tactical',
    description: 'Cortina de humo de 12 s que bloquea la visión.',
    fuseMs: 1200, throwSpeed: 13, bounce: 0.3, radius: 6, damage: 0, effectMs: 12000, maxCarry: 2,
    params: { growMs: 1500, blocksVision: 1 },
    unlockLevel: 1, cost: 0,
  },
  {
    id: 'flash', name: 'Granada cegadora', type: 'tactical',
    description: 'Ciega a quien la mire de frente hasta 3 s. También afecta al lanzador.',
    fuseMs: 1400, throwSpeed: 14, bounce: 0.4, radius: 12, damage: 0, effectMs: 3000, maxCarry: 2,
    params: { minBlindMs: 500, requiresLineOfSight: 1, affectsOwner: 1 },
    unlockLevel: 2, cost: 0,
  },
  {
    id: 'stun', name: 'Granada de aturdimiento', type: 'tactical',
    description: 'Reduce a la mitad la velocidad y distorsiona la puntería durante 3.5 s.',
    fuseMs: 1500, throwSpeed: 14, bounce: 0.35, radius: 9, damage: 0, effectMs: 3500, maxCarry: 2,
    params: { slowMult: 0.5, aimShakeDeg: 2.5, minEffectMs: 800 },
    unlockLevel: 3, cost: 0,
  },
  {
    id: 'emp', name: 'Granada EMP', type: 'tactical',
    description: 'Desactiva equipamiento, miras electrónicas y radar en su radio durante 5 s.',
    fuseMs: 1200, throwSpeed: 13, bounce: 0.3, radius: 10, damage: 0, effectMs: 5000, maxCarry: 1,
    params: { disablesEquipment: 1, disablesRadar: 1, disablesOptics: 1, destroyDroneDamage: 100 },
    unlockLevel: 16, cost: 1,
  },
  {
    id: 'motion_sensor', name: 'Sensor de movimiento', type: 'tactical',
    description: 'Detecta enemigos en movimiento en 14 m y los marca para tu equipo.',
    fuseMs: 0, throwSpeed: 8, bounce: 0, radius: 14, damage: 0, effectMs: 40000, maxCarry: 1,
    params: { hp: 20, pingIntervalMs: 1500, minDetectSpeed: 1.2, armMs: 800 },
    unlockLevel: 10, cost: 1,
  },
  {
    id: 'decoy', name: 'Señuelo sonoro', type: 'tactical',
    description: 'Imita pasos y disparos durante 8 s y aparece en el radar enemigo como un jugador.',
    fuseMs: 1000, throwSpeed: 12, bounce: 0.2, radius: 25, damage: 0, effectMs: 8000, maxCarry: 1,
    params: { fakeShotIntervalMs: 450, fakeFootstepIntervalMs: 380, showOnRadar: 1 },
    unlockLevel: 24, cost: 1,
  },
];

export const EQUIPMENT_BY_ID: Record<EquipmentId, EquipmentDef> = Object.fromEntries(
  EQUIPMENT.map((e) => [e.id, e]),
) as Record<EquipmentId, EquipmentDef>;
