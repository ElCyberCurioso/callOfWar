import type { PerkDef } from '../types/content';

/**
 * Ventajas: una por categoría (1 Movilidad, 2 Combate, 3 Tecnología).
 * Convención de multiplicadores: *SpeedMult > 1 = más rápido; recoilMult/flinchMult < 1 = menos.
 */
export const PERKS: PerkDef[] = [
  // ---------------- Categoría 1: Movilidad ----------------
  {
    id: 'runner', name: 'Corredor', category: 1,
    description: 'Puedes esprintar un 50% más de tiempo antes de agotarte.',
    effects: { sprintDurationMult: 1.5 }, unlockLevel: 1, cost: 1,
  },
  {
    id: 'light', name: 'Ligero', category: 1,
    description: 'Te mueves un 6% más rápido con cualquier arma.',
    effects: { moveSpeedMult: 1.06 }, unlockLevel: 3, cost: 1,
  },
  {
    id: 'acrobat', name: 'Acróbata', category: 1,
    description: 'Trepas obstáculos un 40% más rápido.',
    effects: { mantleSpeedMult: 1.4 }, unlockLevel: 12, cost: 1,
  },
  {
    id: 'agility', name: 'Agilidad', category: 1,
    description: 'Cambias entre de pie, agachado y tumbado un 35% más rápido.',
    effects: { stanceSpeedMult: 1.35 }, unlockLevel: 22, cost: 1,
  },
  // ---------------- Categoría 2: Combate ----------------
  {
    id: 'steady', name: 'Estabilidad', category: 2,
    description: 'Reduce el retroceso de todas las armas un 20%.',
    effects: { recoilMult: 0.8 }, unlockLevel: 1, cost: 1,
  },
  {
    id: 'quick_hands', name: 'Manos rápidas', category: 2,
    description: 'Sacas y cambias de arma un 35% más rápido.',
    effects: { switchSpeedMult: 1.35 }, unlockLevel: 4, cost: 1,
  },
  {
    id: 'focus', name: 'Concentración', category: 2,
    description: 'Los impactos recibidos desvían tu puntería un 50% menos.',
    effects: { flinchMult: 0.5 }, unlockLevel: 14, cost: 1,
  },
  {
    id: 'resupply', name: 'Reabastecimiento', category: 2,
    description: 'Recuperas munición de reserva lentamente (4% de un cargador por segundo).',
    effects: { ammoRegenPerSec: 0.04 }, unlockLevel: 26, cost: 1,
  },
  // ---------------- Categoría 3: Tecnología ----------------
  {
    id: 'quiet', name: 'Discreto', category: 3,
    description: 'Tus pasos, saltos, caídas y deslizamientos suenan un 70% más bajo.',
    effects: { footstepVolumeMult: 0.3 }, unlockLevel: 2, cost: 1,
  },
  {
    id: 'static', name: 'Interferencia', category: 3,
    description: 'Resistes un 75% de los efectos electrónicos (EMP, interferencia).',
    effects: { empResist: 0.75 }, unlockLevel: 10, cost: 1,
  },
  {
    id: 'engineer', name: 'Ingeniero', category: 3,
    description: 'Detectas equipamiento enemigo cercano (minas, sensores, torretas) a través de los muros.',
    effects: { detectEquipment: true }, unlockLevel: 18, cost: 1,
  },
  {
    id: 'spectre', name: 'Espectro', category: 3,
    description: 'No apareces en radares ni pulsos de reconocimiento enemigos.',
    effects: { radarImmune: true }, unlockLevel: 30, cost: 1,
  },
];

export const PERK_BY_ID: Record<string, PerkDef> = Object.fromEntries(PERKS.map((p) => [p.id, p]));
