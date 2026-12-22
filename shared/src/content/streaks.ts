import type { StreakDef, StreakId } from '../types/content';

export const STREAKS: StreakDef[] = [
  {
    id: 'recon_radar', name: 'Radar de reconocimiento',
    description: 'Muestra en el minimapa a los enemigos en movimiento o que disparan sin silenciador.',
    cost: 300, durationMs: 25000, activation: 'instant',
    params: { refreshMs: 4000, revealStationary: 0 },
    counterable: false, icon: 'radar', unlockLevel: 1,
  },
  {
    id: 'supply_drop', name: 'Cápsula de suministros',
    description: 'Lanza una cápsula a tu posición con munición y equipamiento para el equipo.',
    cost: 450, durationMs: 30000, activation: 'instant',
    params: { ammoRefillPct: 100, equipmentRefill: 1, dropDelayMs: 3000, hp: 60 },
    counterable: true, icon: 'crate', unlockLevel: 1,
  },
  {
    id: 'radar_jammer', name: 'Inhibidor de radar',
    description: 'Los radares y minimapas enemigos solo muestran ruido durante 20 segundos.',
    cost: 550, durationMs: 20000, activation: 'instant',
    params: { noiseIntensity: 1, affectsEnemyStreakRadars: 1 },
    counterable: false, icon: 'jammer', unlockLevel: 2,
  },
  {
    id: 'scout_drone', name: 'Dron explorador',
    description: 'Dron de vigilancia que marca enemigos en 35 m. Puede ser derribado.',
    cost: 650, durationMs: 40000, activation: 'instant',
    params: { hp: 100, scanRadius: 35, speed: 8, altitude: 12, markDurationMs: 4000 },
    counterable: true, icon: 'drone_scout', unlockLevel: 3,
  },
  {
    id: 'auto_turret', name: 'Torreta automática',
    description: 'Coloca una torreta que dispara a los enemigos en su cono de visión durante 45 segundos.',
    cost: 800, durationMs: 45000, activation: 'placed',
    params: { hp: 150, damage: 14, rpm: 600, range: 35, fovDeg: 120, turnSpeedDegPerSec: 90, acquireMs: 450 },
    counterable: true, icon: 'turret', unlockLevel: 4,
  },
  {
    id: 'precision_strike', name: 'Ataque de precisión',
    description: 'Marca un punto en el mapa táctico: tres impactos de artillería tras un breve retardo.',
    cost: 950, durationMs: 6000, activation: 'target',
    params: { strikes: 3, radius: 6, damage: 150, delayMs: 3500, strikeIntervalMs: 800, warnRadius: 8 },
    counterable: false, icon: 'strike', unlockLevel: 7,
  },
  {
    id: 'combat_drone', name: 'Dron de combate',
    description: 'Dron armado que patrulla y ataca a enemigos visibles durante 35 segundos.',
    cost: 1100, durationMs: 35000, activation: 'instant',
    params: { hp: 200, damage: 12, rpm: 500, range: 40, speed: 9, altitude: 8 },
    counterable: true, icon: 'drone_combat', unlockLevel: 12,
  },
  {
    id: 'advanced_radar', name: 'Radar avanzado',
    description: 'Revela a todos los enemigos con su dirección de mirada, estén quietos o no.',
    cost: 1250, durationMs: 30000, activation: 'instant',
    params: { refreshMs: 1500, showFacing: 1, revealStationary: 1 },
    counterable: false, icon: 'radar_adv', unlockLevel: 17,
  },
  {
    id: 'gunship', name: 'Nave de apoyo',
    description: 'Una nave sobrevuela la zona marcada y ataca a los enemigos durante 30 segundos.',
    cost: 1500, durationMs: 30000, activation: 'target',
    params: { hp: 600, damage: 22, rpm: 400, radius: 14, orbitRadius: 30, altitude: 45, targetsPerSec: 2 },
    counterable: true, icon: 'gunship', unlockLevel: 24,
  },
  {
    id: 'emp_storm', name: 'Tormenta EMP',
    description: 'Desactiva equipamiento, rachas, radares y miras electrónicas enemigas durante 15 segundos.',
    cost: 2000, durationMs: 15000, activation: 'instant',
    params: { disableEquipment: 1, disableStreaks: 1, disableRadar: 1, disableOptics: 1 },
    counterable: false, icon: 'emp_storm', unlockLevel: 32,
  },
];

export const STREAK_BY_ID: Record<StreakId, StreakDef> = Object.fromEntries(
  STREAKS.map((s) => [s.id, s]),
) as Record<StreakId, StreakDef>;
