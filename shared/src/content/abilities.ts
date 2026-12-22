import type { AbilityDef, AbilityId } from '../types/content';

export const ABILITIES: AbilityDef[] = [
  {
    id: 'kinetic_boost', name: 'Impulso cinético',
    description: 'Multiplica tu velocidad de movimiento por 1.3 durante 4 segundos.',
    durationMs: 4000, cooldownMs: 30000,
    params: { speedMult: 1.3 },
    counters: 'Controla el terreno y las rutas: el enemigo acelerado sigue siendo un blanco directo. Las granadas de aturdimiento reducen su velocidad.',
    unlockLevel: 1, cost: 1,
  },
  {
    id: 'recon_pulse', name: 'Pulso de reconocimiento',
    description: 'Revela a los enemigos en un radio de 25 m durante 2.5 segundos, incluso tras los muros.',
    durationMs: 2500, cooldownMs: 40000,
    params: { radius: 25, revealThroughWalls: 1 },
    counters: 'La ventaja Espectro oculta al jugador del pulso. Un inhibidor lo anula en su radio.',
    unlockLevel: 2, cost: 1,
  },
  {
    id: 'barrier', name: 'Barrera desplegable',
    description: 'Despliega una cobertura de 2.4 x 1.6 x 0.25 m con 300 de vida durante 20 segundos.',
    durationMs: 20000, cooldownMs: 40000,
    params: { width: 2.4, height: 1.6, thickness: 0.25, hp: 300 },
    counters: 'Se destruye con explosivos o fuego concentrado. Rodéala y flanquea al ocupante.',
    unlockLevel: 3, cost: 1,
  },
  {
    id: 'med_station', name: 'Estación médica',
    description: 'Cura 20 PV/s a los aliados en un radio de 5 m durante 8 segundos.',
    durationMs: 8000, cooldownMs: 45000,
    params: { healPerSec: 20, radius: 5, hp: 120 },
    counters: 'Es destructible (120 PV). Una granada incendiaria sobre la zona obliga a abandonarla.',
    unlockLevel: 4, cost: 1,
  },
  {
    id: 'armor_plate', name: 'Placa blindada',
    description: 'Obtienes +40 de armadura durante 15 segundos. La armadura absorbe daño antes que la salud.',
    durationMs: 15000, cooldownMs: 45000,
    params: { armor: 40 },
    counters: 'Los disparos a la cabeza ignoran parte de la armadura (50%). Focaliza al portador antes de que la use.',
    unlockLevel: 8, cost: 2,
  },
  {
    id: 'supply_box', name: 'Caja de suministros',
    description: 'Coloca una caja durante 30 segundos que recarga munición y equipamiento de quien la use.',
    durationMs: 30000, cooldownMs: 60000,
    params: { hp: 100, refillAmmo: 1, refillEquipment: 1, useCooldownMs: 8000 },
    counters: 'Destrúyela para negar el reabastecimiento enemigo. La ventaja Ingeniero la detecta tras muros.',
    unlockLevel: 14, cost: 1,
  },
  {
    id: 'holo_decoy', name: 'Señuelo holográfico',
    description: 'Lanza un holograma que camina y dispara en falso durante 8 segundos para distraer al enemigo.',
    durationMs: 8000, cooldownMs: 35000,
    params: { hp: 40, moveSpeed: 3.5, fakeFireRpm: 300, showOnRadar: 1 },
    counters: 'No inflige daño real y desaparece con un solo impacto fuerte. Se mueve en línea recta.',
    unlockLevel: 20, cost: 1,
  },
  {
    id: 'jammer', name: 'Inhibidor',
    description: 'Desactiva equipamiento y radar enemigos en un radio de 15 m durante 6 segundos.',
    durationMs: 6000, cooldownMs: 45000,
    params: { radius: 15, hp: 80 },
    counters: 'La ventaja Interferencia reduce el efecto. Es destructible mientras está activo.',
    unlockLevel: 28, cost: 2,
  },
];

export const ABILITY_BY_ID: Record<AbilityId, AbilityDef> = Object.fromEntries(
  ABILITIES.map((a) => [a.id, a]),
) as Record<AbilityId, AbilityDef>;
