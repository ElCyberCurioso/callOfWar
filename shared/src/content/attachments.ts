import type { AttachmentDef, AttachmentSlot, StatModKey } from '../types/content';

/**
 * Dirección "buena" de cada estadística: true = valor mayor es mejor, false = menor es mejor,
 * null = neutra (no cuenta como ventaja ni inconveniente).
 */
export const HIGHER_IS_BETTER: Record<StatModKey, boolean | null> = {
  damage: true,
  minDamage: true,
  rangeStart: true,
  rangeEnd: true,
  maxRange: true,
  rpm: true,
  magSize: true,
  reserveAmmo: true,
  reloadMs: false,
  reloadEmptyMs: false,
  adsMs: false,
  moveSpeedMult: true,
  adsMoveMult: true,
  switchMs: false,
  sprintToFireMs: false,
  recoilVert: false,
  recoilHoriz: false,
  recoilRecovery: true,
  hipSpread: false,
  adsSpread: false,
  adsZoom: null,
  soundRange: false,
};

/** Clasifica un modificador: 1 = ventaja, -1 = inconveniente, 0 = neutro. */
export function modEffect(key: StatModKey, mult: number): 1 | 0 | -1 {
  const dir = HIGHER_IS_BETTER[key];
  if (dir === null || mult === 1) return 0;
  const up = mult > 1;
  return up === dir ? 1 : -1;
}

export const ATTACHMENT_SLOTS: AttachmentSlot[] = ['optic', 'muzzle', 'barrel', 'grip', 'magazine', 'stock', 'extra'];

export const ATTACHMENTS: AttachmentDef[] = [
  // ---------------- ÓPTICAS ----------------
  {
    id: 'optic_red_dot',
    name: 'Mira de punto rojo R1',
    slot: 'optic',
    description: 'Punto rojo sin aumento. Imagen limpia, algo más lenta de poner a punto.',
    mods: { adsSpread: 0.85, recoilHoriz: 0.95, adsMs: 1.03 },
    opticZoom: 0.9,
    reticle: 'dot',
    unlockWeaponLevel: 1,
    cost: 1,
  },
  {
    id: 'optic_holo',
    name: 'Mira holográfica H2',
    slot: 'optic',
    description: 'Retícula holográfica amplia: más precisión al apuntar a costa de velocidad de apuntado.',
    mods: { adsSpread: 0.8, recoilVert: 0.96, adsMs: 1.06 },
    opticZoom: 0.85,
    reticle: 'holo',
    unlockWeaponLevel: 5,
    cost: 1,
  },
  {
    id: 'optic_mid',
    name: 'Visor de media distancia M3',
    slot: 'optic',
    description: 'Aumento medio (x2.5). Excelente a distancia, torpe en combate cercano.',
    mods: { adsSpread: 0.7, rangeStart: 1.05, adsMs: 1.12, adsMoveMult: 0.95 },
    opticZoom: 0.5,
    reticle: 'chevron',
    unlockWeaponLevel: 11,
    cost: 1,
  },
  {
    id: 'optic_precision',
    name: 'Mira de precisión P6',
    slot: 'optic',
    description: 'Mira telescópica de alto aumento (x6). Muy lenta de apuntar y peor desde la cadera.',
    mods: { adsSpread: 0.5, rangeStart: 1.1, maxRange: 1.1, adsMs: 1.25, adsMoveMult: 0.9, hipSpread: 1.1 },
    opticZoom: 0.25,
    reticle: 'scope',
    unlockWeaponLevel: 17,
    cost: 1,
  },
  // ---------------- BOCACHA ----------------
  {
    id: 'muzzle_suppressor',
    name: 'Silenciador S-40',
    slot: 'muzzle',
    description: 'Elimina tu marca en el radar al disparar. Reduce daño a larga distancia.',
    mods: { soundRange: 0.4, rangeStart: 0.9, rangeEnd: 0.92, minDamage: 0.95 },
    suppressed: true,
    unlockWeaponLevel: 7,
    cost: 1,
  },
  {
    id: 'muzzle_compensator',
    name: 'Compensador C3',
    slot: 'muzzle',
    description: 'Controla el retroceso vertical, pero el disparo se oye más lejos.',
    mods: { recoilVert: 0.85, soundRange: 1.15 },
    unlockWeaponLevel: 2,
    cost: 1,
  },
  {
    id: 'muzzle_brake',
    name: 'Freno de boca B2',
    slot: 'muzzle',
    description: 'Reduce el desvío horizontal y acelera la recuperación. Más ruido y apuntado algo más lento.',
    mods: { recoilHoriz: 0.8, recoilRecovery: 1.1, soundRange: 1.1, adsMs: 1.03 },
    unlockWeaponLevel: 13,
    cost: 1,
  },
  // ---------------- CAÑÓN ----------------
  {
    id: 'barrel_short',
    name: 'Cañón corto',
    slot: 'barrel',
    description: 'Arma más manejable y rápida, con menos alcance efectivo.',
    mods: { adsMs: 0.92, moveSpeedMult: 1.02, hipSpread: 0.92, rangeStart: 0.85, rangeEnd: 0.88 },
    unlockWeaponLevel: 6,
    cost: 1,
  },
  {
    id: 'barrel_standard_plus',
    name: 'Cañón reforzado',
    slot: 'barrel',
    description: 'Cañón estándar mejorado: algo más de alcance y menos retroceso, apuntado más lento.',
    mods: { rangeStart: 1.08, recoilVert: 0.95, adsMs: 1.04 },
    unlockWeaponLevel: 3,
    cost: 1,
  },
  {
    id: 'barrel_long',
    name: 'Cañón largo',
    slot: 'barrel',
    description: 'Mucho más alcance. Más pesado de apuntar y de mover.',
    mods: { rangeStart: 1.18, rangeEnd: 1.12, maxRange: 1.1, adsMs: 1.1, moveSpeedMult: 0.97 },
    unlockWeaponLevel: 12,
    cost: 1,
  },
  {
    id: 'barrel_heavy',
    name: 'Cañón pesado',
    slot: 'barrel',
    description: 'Estabiliza el disparo a costa de movilidad y velocidad de apuntado.',
    mods: { recoilVert: 0.88, adsSpread: 0.85, moveSpeedMult: 0.95, adsMs: 1.12 },
    unlockWeaponLevel: 18,
    cost: 1,
  },
  // ---------------- EMPUÑADURA ----------------
  {
    id: 'grip_vertical',
    name: 'Empuñadura vertical V1',
    slot: 'grip',
    description: 'Reduce el retroceso vertical. Apuntado más lento y algo más de dispersión en cadera.',
    mods: { recoilVert: 0.88, adsMs: 1.05, hipSpread: 1.05 },
    unlockWeaponLevel: 1,
    cost: 1,
  },
  {
    id: 'grip_angled',
    name: 'Empuñadura angulada A2',
    slot: 'grip',
    description: 'Apuntado y salida del sprint más rápidos; el retroceso vertical aumenta un poco.',
    mods: { adsMs: 0.93, sprintToFireMs: 0.85, recoilVert: 1.05 },
    unlockWeaponLevel: 4,
    cost: 1,
  },
  {
    id: 'grip_ergo',
    name: 'Empuñadura ergonómica E3',
    slot: 'grip',
    description: 'Menos desvío lateral y dispersión en cadera, cambio de arma más lento.',
    mods: { recoilHoriz: 0.85, hipSpread: 0.9, switchMs: 1.08 },
    unlockWeaponLevel: 9,
    cost: 1,
  },
  // ---------------- CARGADOR ----------------
  {
    id: 'mag_standard_plus',
    name: 'Cargador reforzado',
    slot: 'magazine',
    description: 'Algo más de capacidad a costa de recargas ligeramente más lentas.',
    mods: { magSize: 1.2, reloadMs: 1.05, reloadEmptyMs: 1.05 },
    unlockWeaponLevel: 1,
    cost: 1,
  },
  {
    id: 'mag_extended',
    name: 'Cargador extendido',
    slot: 'magazine',
    description: 'Gran capacidad y más reserva. Recarga lenta y arma más pesada.',
    mods: { magSize: 1.5, reserveAmmo: 1.15, reloadMs: 1.18, reloadEmptyMs: 1.18, moveSpeedMult: 0.98 },
    unlockWeaponLevel: 15,
    cost: 1,
  },
  {
    id: 'mag_fast',
    name: 'Cargador de recarga rápida',
    slot: 'magazine',
    description: 'Recargas mucho más rápidas con menos balas por cargador.',
    mods: { reloadMs: 0.75, reloadEmptyMs: 0.75, magSize: 0.9 },
    unlockWeaponLevel: 8,
    cost: 1,
  },
  // ---------------- CULATA ----------------
  {
    id: 'stock_light',
    name: 'Culata ligera',
    slot: 'stock',
    description: 'Más agilidad al moverse y apuntar, pero menos control del retroceso.',
    mods: { moveSpeedMult: 1.03, adsMs: 0.93, sprintToFireMs: 0.85, recoilVert: 1.1, recoilHoriz: 1.1 },
    unlockWeaponLevel: 5,
    cost: 1,
  },
  {
    id: 'stock_tactical',
    name: 'Culata táctica',
    slot: 'stock',
    description: 'Cambio de arma y salida del sprint más rápidos. Apuntado algo más lento.',
    mods: { switchMs: 0.9, sprintToFireMs: 0.9, recoilVert: 0.95, adsMs: 1.04 },
    unlockWeaponLevel: 10,
    cost: 1,
  },
  {
    id: 'stock_stabilized',
    name: 'Culata estabilizada',
    slot: 'stock',
    description: 'Máximo control del retroceso. Pesada: movimiento, apuntado y cambio más lentos.',
    mods: { recoilVert: 0.85, recoilRecovery: 1.15, adsSpread: 0.85, moveSpeedMult: 0.96, adsMs: 1.08, switchMs: 1.1 },
    unlockWeaponLevel: 20,
    cost: 1,
  },
  // ---------------- EXTRA ----------------
  {
    id: 'extra_laser',
    name: 'Puntero láser',
    slot: 'extra',
    description: 'Reduce mucho la dispersión en cadera. El láser delata tu posición y apuntas más lento.',
    mods: { hipSpread: 0.75, adsMs: 1.04 },
    laser: true,
    unlockWeaponLevel: 3,
    cost: 1,
  },
  {
    id: 'extra_flashlight',
    name: 'Linterna táctica',
    slot: 'extra',
    description: 'Ilumina zonas oscuras y mejora la reacción en cadera; la luz te delata.',
    mods: { hipSpread: 0.92, sprintToFireMs: 0.9, adsMs: 1.04 },
    flashlight: true,
    unlockWeaponLevel: 6,
    cost: 1,
  },
  {
    id: 'extra_rear_grip',
    name: 'Agarre trasero',
    slot: 'extra',
    description: 'Cambio de arma y salida del sprint más rápidos a costa de más retroceso vertical.',
    mods: { sprintToFireMs: 0.8, switchMs: 0.9, recoilVert: 1.08 },
    unlockWeaponLevel: 14,
    cost: 1,
  },
];

export const ATTACHMENT_BY_ID: Record<string, AttachmentDef> = Object.fromEntries(
  ATTACHMENTS.map((a) => [a.id, a]),
);

/** Ids de accesorio por ranura (en orden de definición). */
export function attachmentIdsForSlot(slot: AttachmentSlot): string[] {
  return ATTACHMENTS.filter((a) => a.slot === slot).map((a) => a.id);
}
