import type { ChallengeDef } from './types';
import { WEAPONS } from './weapons';

/** Métricas que el servidor/cliente deben acumular para evaluar desafíos. */
export const CHALLENGE_METRICS: Record<string, string> = {
  kills: 'Bajas totales',
  headshots: 'Bajas con disparo a la cabeza',
  wins: 'Partidas ganadas',
  matches: 'Partidas completadas',
  captures: 'Objetivos capturados',
  defends: 'Defensas de objetivo',
  plants: 'Dispositivos plantados',
  defuses: 'Dispositivos desactivados',
  killstreak_max: 'Mayor racha de bajas sin morir en una vida (máximo, no acumulativa)',
  classes_used: 'Clases distintas con las que se completó una partida',
  assists: 'Asistencias',
  streaks_used: 'Rachas activadas',
  abilities_used: 'Habilidades activadas',
  damage: 'Daño infligido',
  longshots: 'Bajas a más de 40 m',
  medals: 'Medallas obtenidas',
  weapon_kills: 'Bajas con un arma concreta (weaponId)',
  weapon_headshots: 'Bajas a la cabeza con un arma concreta (weaponId)',
};

/** Métricas que se evalúan como máximo en lugar de acumulativas. */
export const MAX_METRICS: readonly string[] = ['killstreak_max', 'classes_used'];

function perm(
  id: string, name: string, description: string, metric: string, target: number, rewardXp: number, weaponId?: string,
): ChallengeDef {
  const c: ChallengeDef = { id: `perm_${id}`, name, description, metric, target, scope: 'permanent', rewardXp };
  if (weaponId) c.weaponId = weaponId;
  return c;
}

function buildPermanent(): ChallengeDef[] {
  const out: ChallengeDef[] = [
    perm('headshots_25', 'Puntería fina', 'Consigue 25 bajas con disparo a la cabeza.', 'headshots', 25, 500),
    perm('headshots_250', 'Cazacabezas', 'Consigue 250 bajas con disparo a la cabeza.', 'headshots', 250, 3000),
    perm('wins_5', 'Primeras victorias', 'Gana 5 partidas.', 'wins', 5, 750),
    perm('wins_25', 'Veterano de guerra', 'Gana 25 partidas.', 'wins', 25, 3000),
    perm('captures_20', 'Conquistador', 'Captura 20 objetivos.', 'captures', 20, 1000),
    perm('captures_100', 'Señor de la zona', 'Captura 100 objetivos.', 'captures', 100, 4000),
    perm('streak_10', 'Imparable', 'Consigue 10 bajas sin morir.', 'killstreak_max', 10, 1000),
    perm('streak_15', 'Intocable', 'Consigue 15 bajas sin morir.', 'killstreak_max', 15, 2000),
    perm('classes_5', 'Versátil', 'Completa partidas con 5 clases distintas.', 'classes_used', 5, 750),
    perm('kills_1000', 'Mil bajas', 'Consigue 1000 bajas.', 'kills', 1000, 5000),
    perm('assists_100', 'Jugador de equipo', 'Consigue 100 asistencias.', 'assists', 100, 1500),
    perm('streaks_25', 'Apoyo aéreo', 'Activa 25 rachas.', 'streaks_used', 25, 1500),
    perm('abilities_50', 'Maestro de habilidades', 'Activa 50 habilidades.', 'abilities_used', 50, 1500),
    perm('damage_100k', 'Daño acumulado', 'Inflige 100 000 de daño.', 'damage', 100000, 3000),
    perm('longshots_50', 'Ojo de águila', 'Consigue 50 bajas a más de 40 m.', 'longshots', 50, 2000),
    perm('medals_100', 'Coleccionista de medallas', 'Obtén 100 medallas.', 'medals', 100, 2000),
    perm('matches_50', 'Constancia', 'Completa 50 partidas.', 'matches', 50, 2500),
    perm('defends_50', 'Muro de contención', 'Defiende objetivos 50 veces.', 'defends', 50, 1500),
    perm('plants_20', 'Artificiero', 'Planta el dispositivo 20 veces.', 'plants', 20, 1500),
    perm('defuses_20', 'Desactivador', 'Desactiva el dispositivo 20 veces.', 'defuses', 20, 1500),
  ];
  for (const w of WEAPONS) {
    out.push(perm(`kills_${w.id}`, `Maestro: ${w.name}`, `Consigue 100 bajas con ${w.name}.`, 'weapon_kills', 100, 600, w.id));
    out.push(perm(`hs_${w.id}`, `Precisión: ${w.name}`, `Consigue 25 bajas a la cabeza con ${w.name}.`, 'weapon_headshots', 25, 500, w.id));
  }
  return out;
}

export const CHALLENGES: ChallengeDef[] = buildPermanent();
export const CHALLENGE_BY_ID: Record<string, ChallengeDef> = Object.fromEntries(CHALLENGES.map((c) => [c.id, c]));

// ---------------- Generación determinista ----------------
/** PRNG mulberry32 local. */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Template {
  metric: string;
  name: string;
  /** `{n}` = objetivo; `{w}` = arma. */
  desc: string;
  targets: number[];
  xpPerUnit: number;
  weapon?: boolean;
}

const DAILY: Template[] = [
  { metric: 'kills', name: 'Cacería', desc: 'Consigue {n} bajas.', targets: [15, 20, 25], xpPerUnit: 40 },
  { metric: 'headshots', name: 'Cabeza fría', desc: 'Consigue {n} bajas a la cabeza.', targets: [5, 8, 10], xpPerUnit: 100 },
  { metric: 'assists', name: 'Apoyo', desc: 'Consigue {n} asistencias.', targets: [5, 8, 10], xpPerUnit: 80 },
  { metric: 'captures', name: 'Toma de control', desc: 'Captura {n} objetivos.', targets: [2, 3, 4], xpPerUnit: 250 },
  { metric: 'longshots', name: 'Largo alcance', desc: 'Consigue {n} bajas a más de 40 m.', targets: [1, 2, 3], xpPerUnit: 300 },
  { metric: 'streaks_used', name: 'Llamada de apoyo', desc: 'Activa {n} rachas.', targets: [1, 2], xpPerUnit: 400 },
  { metric: 'abilities_used', name: 'Habilidoso', desc: 'Activa {n} habilidades.', targets: [3, 5, 6], xpPerUnit: 120 },
  { metric: 'damage', name: 'Fuego de supresión', desc: 'Inflige {n} de daño.', targets: [2000, 3000, 4000], xpPerUnit: 0.25 },
  { metric: 'wins', name: 'Victoria', desc: 'Gana {n} partidas.', targets: [1, 2], xpPerUnit: 400 },
  { metric: 'matches', name: 'Presente', desc: 'Completa {n} partidas.', targets: [2, 3], xpPerUnit: 250 },
  { metric: 'medals', name: 'Condecorado', desc: 'Obtén {n} medallas.', targets: [5, 8, 10], xpPerUnit: 80 },
  { metric: 'killstreak_max', name: 'Sin descanso', desc: 'Consigue {n} bajas sin morir.', targets: [5, 7, 8], xpPerUnit: 120 },
  { metric: 'weapon_kills', name: 'Entrenamiento de arma', desc: 'Consigue {n} bajas con {w}.', targets: [10, 15, 20], xpPerUnit: 55, weapon: true },
];

const WEEKLY: Template[] = [
  { metric: 'kills', name: 'Semana de caza', desc: 'Consigue {n} bajas.', targets: [100, 150, 200], xpPerUnit: 25 },
  { metric: 'headshots', name: 'Semana de precisión', desc: 'Consigue {n} bajas a la cabeza.', targets: [30, 40, 50], xpPerUnit: 70 },
  { metric: 'wins', name: 'Semana ganadora', desc: 'Gana {n} partidas.', targets: [4, 5, 6], xpPerUnit: 500 },
  { metric: 'captures', name: 'Frente expansivo', desc: 'Captura {n} objetivos.', targets: [12, 15, 20], xpPerUnit: 180 },
  { metric: 'damage', name: 'Daño sostenido', desc: 'Inflige {n} de daño.', targets: [15000, 20000, 25000], xpPerUnit: 0.18 },
  { metric: 'matches', name: 'Servicio activo', desc: 'Completa {n} partidas.', targets: [12, 15, 20], xpPerUnit: 180 },
  { metric: 'medals', name: 'Lluvia de medallas', desc: 'Obtén {n} medallas.', targets: [30, 40, 50], xpPerUnit: 80 },
  { metric: 'classes_used', name: 'Adaptable', desc: 'Completa partidas con {n} clases distintas.', targets: [3, 4, 5], xpPerUnit: 700 },
  { metric: 'killstreak_max', name: 'Racha legendaria', desc: 'Consigue {n} bajas sin morir.', targets: [10, 12, 15], xpPerUnit: 250 },
  { metric: 'weapon_kills', name: 'Especialista semanal', desc: 'Consigue {n} bajas con {w}.', targets: [40, 60, 80], xpPerUnit: 55, weapon: true },
  { metric: 'assists', name: 'Apoyo constante', desc: 'Consigue {n} asistencias.', targets: [30, 40, 50], xpPerUnit: 60 },
  { metric: 'streaks_used', name: 'Dominio aéreo', desc: 'Activa {n} rachas.', targets: [6, 8, 10], xpPerUnit: 300 },
];

/** Plantillas de los desafíos con fecha. El cliente traduce sus textos aquí (ver C/localization/content.ts). */
export const CHALLENGE_TEMPLATES: { daily: readonly Template[]; weekly: readonly Template[] } = { daily: DAILY, weekly: WEEKLY };

function generate(scope: 'daily' | 'weekly', seed: number, count: number, pool: Template[]): ChallengeDef[] {
  const rng = makeRng((Math.floor(seed) * 2654435761) ^ (scope === 'daily' ? 0x1badb002 : 0x7f4a7c15));
  // Fisher-Yates determinista
  const order = pool.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = order[i] as number;
    order[i] = order[j] as number;
    order[j] = tmp;
  }
  const out: ChallengeDef[] = [];
  for (const idx of order.slice(0, count)) {
    const t = pool[idx] as Template;
    const target = t.targets[Math.floor(rng() * t.targets.length)] ?? (t.targets[0] as number);
    const weapon = t.weapon ? WEAPONS[Math.floor(rng() * WEAPONS.length)] : undefined;
    const desc = t.desc.replace('{n}', String(target)).replace('{w}', weapon ? weapon.name : '');
    const rewardXp = Math.max(50, Math.round((target * t.xpPerUnit) / 50) * 50);
    const c: ChallengeDef = {
      id: `${scope}_${Math.floor(seed)}_${out.length}`,
      name: t.name,
      description: desc,
      metric: t.metric,
      target,
      scope,
      rewardXp,
    };
    if (weapon) c.weaponId = weapon.id;
    out.push(c);
  }
  return out;
}

/** 3 desafíos diarios deterministas (daySeed p. ej. días desde la época UTC). */
export function generateDailyChallenges(daySeed: number): ChallengeDef[] {
  return generate('daily', daySeed, 3, DAILY);
}

/** 4 desafíos semanales deterministas (weekSeed p. ej. semanas desde la época UTC). */
export function generateWeeklyChallenges(weekSeed: number): ChallengeDef[] {
  return generate('weekly', weekSeed, 4, WEEKLY);
}
