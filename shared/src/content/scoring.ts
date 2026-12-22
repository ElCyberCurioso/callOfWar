import type { MedalDef } from './types';

/** Puntos de puntuación de partida (alimentan también las rachas). */
export const SCORE_VALUES = {
  kill: 100,
  assist: 50,
  headshotBonus: 25,
  /** Bonus por baja a más de 40 m. */
  longshotBonus: 25,
  revengeBonus: 25,
  /** Baja con arma cuerpo a cuerpo. */
  meleeBonus: 50,
  capture: 200,
  defend: 125,
  /** Baja a un enemigo que capturaba/defendía un objetivo. */
  objectiveKillBonus: 25,
  /** Por tick de zona mantenida (dominio/punto móvil). */
  objectiveTick: 10,
  plant: 150,
  defuse: 200,
  /** Baja que impide la plantación/desactivación. */
  bombCarrierKill: 50,
  tagConfirmed: 100,
  tagDenied: 75,
  destroyEquipment: 50,
  destroyStreak: 100,
  reconAssist: 25,
  /** Curar: 10 puntos por cada 20 PV curados, máx. 50 por vida. */
  healPerAction: 10,
  healHpPerAction: 20,
  healMaxPerLife: 50,
  /** Salvar a un aliado (medalla Rescate). */
  rescue: 50,
  /** Ganar rondas en modos con rondas. */
  roundWin: 100,
} as const;

/**
 * Límite de puntos de racha obtenidos por bajas hechas con rachas (dron, torreta, nave…):
 * cuentan al 25% y como máximo 200 por vida para evitar cadenas infinitas.
 */
export const STREAK_POINTS_FROM_STREAKS_CAP = {
  killFactor: 0.25,
  maxPerLife: 200,
} as const;

/**
 * Puntos de racha que otorga una acción puntuable.
 * @param points puntos base de la acción
 * @param fromStreakKill la acción proviene de una baja con racha
 * @param earnedFromStreaksThisLife puntos de racha ya obtenidos por bajas con racha en esta vida
 */
export function streakPointsFor(points: number, fromStreakKill: boolean, earnedFromStreaksThisLife: number): number {
  if (!fromStreakKill) return points;
  const scaled = Math.floor(points * STREAK_POINTS_FROM_STREAKS_CAP.killFactor);
  const room = Math.max(0, STREAK_POINTS_FROM_STREAKS_CAP.maxPerLife - earnedFromStreaksThisLife);
  return Math.min(scaled, room);
}

export const MEDALS: MedalDef[] = [
  { id: 'first_blood', name: 'Primera sangre', description: 'Consigue la primera baja de la partida.', xp: 100 },
  { id: 'double_kill', name: 'Doble baja', description: 'Elimina a 2 enemigos con menos de 4 s entre bajas.', xp: 50 },
  { id: 'triple_kill', name: 'Triple baja', description: 'Elimina a 3 enemigos con menos de 4 s entre bajas.', xp: 100 },
  { id: 'multi_kill', name: 'Multibaja', description: 'Elimina a 4 o más enemigos en rápida sucesión.', xp: 200 },
  { id: 'headshot', name: 'Disparo a la cabeza', description: 'Elimina a un enemigo con un disparo a la cabeza.', xp: 25 },
  { id: 'longshot', name: 'Tiro lejano', description: 'Elimina a un enemigo a más de 40 m.', xp: 50 },
  { id: 'revenge', name: 'Venganza', description: 'Elimina a quien te eliminó en tu vida anterior.', xp: 50 },
  { id: 'rescue', name: 'Rescate', description: 'Elimina a un enemigo que estaba a punto de eliminar a un aliado.', xp: 75 },
  { id: 'objective_defense', name: 'Defensa del objetivo', description: 'Elimina a un enemigo que ataca tu objetivo.', xp: 75 },
  { id: 'decisive_capture', name: 'Captura decisiva', description: 'Captura, planta o desactiva el objetivo que cambia el liderato o decide la ronda.', xp: 150 },
  { id: 'streak_5', name: 'Racha de 5', description: 'Consigue 5 bajas sin morir.', xp: 100 },
  { id: 'streak_10', name: 'Racha de 10', description: 'Consigue 10 bajas sin morir.', xp: 250 },
  { id: 'streak_15', name: 'Racha de 15', description: 'Consigue 15 bajas sin morir.', xp: 400 },
  { id: 'streak_20', name: 'Racha de 20', description: 'Consigue 20 bajas sin morir.', xp: 600 },
  { id: 'last_bullet', name: 'Última bala', description: 'Elimina a un enemigo con la última bala del cargador.', xp: 50 },
];

export const MEDAL_BY_ID: Record<string, MedalDef> = Object.fromEntries(MEDALS.map((m) => [m.id, m]));
