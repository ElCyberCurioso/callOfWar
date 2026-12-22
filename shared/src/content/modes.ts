import type { ModeDef, ModeId, MutatorDef, RulesConfig } from '../types/content';

/** Reglas base: partida por equipos de 10 min con regeneración tras 5 s. */
export const DEFAULT_RULES: RulesConfig = {
  timeLimitSec: 600,
  scoreLimit: 75,
  maxHealth: 100,
  regen: true,
  regenDelayMs: 5000,
  regenPerSec: 30,
  respawnDelayMs: 3000,
  spawnProtectionMs: 2000,
  friendlyFire: false,
  radar: true,
  streaks: true,
  abilities: true,
  allowedWeaponClasses: null,
  allowedWeapons: null,
  infiniteAmmo: false,
  headshotsOnly: false,
  oneShotKill: false,
  roundsToWin: 0,
  roundTimeSec: 0,
  botCount: 0,
  botDifficulty: 'normal',
  gravityMult: 1,
  speedMult: 1,
  hardcore: false,
  limitedHud: false,
  allowJoinInProgress: true,
  unlockAll: false,
  killcam: true,
  equalLoadouts: false,
};

function rules(patch: Partial<RulesConfig>): RulesConfig {
  return { ...DEFAULT_RULES, ...patch };
}

export const MODES: ModeDef[] = [
  {
    id: 'tdm', name: 'Duelo por equipos',
    description: 'Dos equipos se enfrentan. Gana el primero en llegar a 75 bajas o el que más tenga a los 10 minutos.',
    teams: true, rounds: false, requires: [],
    defaultRules: rules({ scoreLimit: 75, timeLimitSec: 600 }),
    minPlayers: 2, maxPlayers: 12, ranked: true,
  },
  {
    id: 'ffa', name: 'Todos contra todos',
    description: 'Cada uno por su cuenta. Gana quien llegue primero a 30 bajas.',
    teams: false, rounds: false, requires: [],
    defaultRules: rules({ scoreLimit: 30, timeLimitSec: 600 }),
    minPlayers: 2, maxPlayers: 12, ranked: true,
  },
  {
    id: 'dom', name: 'Dominio',
    description: 'Captura y mantén tres zonas. Cada zona controlada suma puntos periódicamente hasta 200.',
    teams: true, rounds: false, requires: ['domination'],
    defaultRules: rules({ scoreLimit: 200, timeLimitSec: 600 }),
    minPlayers: 2, maxPlayers: 12, ranked: true,
  },
  {
    id: 'hardpoint', name: 'Punto móvil',
    description: 'Una sola zona activa que rota cada 60 segundos. Mantenla para sumar hasta 250 puntos.',
    teams: true, rounds: false, requires: ['hardpoints'],
    defaultRules: rules({ scoreLimit: 250, timeLimitSec: 600 }),
    minPlayers: 2, maxPlayers: 12, ranked: true,
  },
  {
    id: 'sd', name: 'Eliminación táctica',
    description: 'Sin reaparición dentro de la ronda. Planta o desactiva el dispositivo. Gana el primero en 6 rondas; los bandos se intercambian.',
    teams: true, rounds: true, requires: ['bombSites'],
    defaultRules: rules({
      scoreLimit: 6, timeLimitSec: 0, roundsToWin: 6, roundTimeSec: 120, respawnDelayMs: 0,
      spawnProtectionMs: 0, radar: false, streaks: false, killcam: false, allowJoinInProgress: false,
    }),
    minPlayers: 2, maxPlayers: 12, ranked: true,
  },
  {
    id: 'kc', name: 'Baja confirmada',
    description: 'Los caídos sueltan chapas. Recoge las de los enemigos para confirmar y las de tus aliados para negarlas. Gana con 65 confirmaciones.',
    teams: true, rounds: false, requires: [],
    defaultRules: rules({ scoreLimit: 65, timeLimitSec: 600 }),
    minPlayers: 2, maxPlayers: 12, ranked: true,
  },
  {
    id: 'gun', name: 'Juego de armas',
    description: 'Cada baja te da el arma siguiente. Completa toda la escalera de armas para ganar.',
    teams: false, rounds: false, requires: [],
    defaultRules: rules({
      scoreLimit: 14, timeLimitSec: 600, streaks: false, abilities: false, regen: true, equalLoadouts: true,
    }),
    minPlayers: 2, maxPlayers: 12, ranked: true,
  },
  {
    id: 'snipers', name: 'Francotiradores',
    description: 'Solo francotiradores (y pistola de respaldo). Alcance, paciencia y buen pulso.',
    teams: true, rounds: false, requires: [],
    defaultRules: rules({
      scoreLimit: 40, timeLimitSec: 600, allowedWeaponClasses: ['sniper', 'pistol'], streaks: false,
    }),
    minPlayers: 2, maxPlayers: 12, ranked: true,
  },
  {
    id: 'duel', name: 'Duelo 1v1',
    description: 'Uno contra uno en una zona reducida. Al mejor de 9 rondas; equipamiento igualado opcional.',
    teams: true, rounds: true, requires: [],
    defaultRules: rules({
      scoreLimit: 5, timeLimitSec: 0, roundsToWin: 5, roundTimeSec: 90, respawnDelayMs: 0, spawnProtectionMs: 0,
      streaks: false, abilities: false, radar: false, allowJoinInProgress: false,
    }),
    minPlayers: 2, maxPlayers: 2, ranked: true,
  },
  {
    id: 'training', name: 'Entrenamiento',
    description: 'Practica contra bots. No cuenta para estadísticas competitivas.',
    teams: true, rounds: false, requires: [],
    defaultRules: rules({
      scoreLimit: 50, timeLimitSec: 900, botCount: 6, botDifficulty: 'normal', killcam: false,
    }),
    minPlayers: 1, maxPlayers: 12, ranked: false,
  },
];

export const MODE_BY_ID: Record<ModeId, ModeDef> = Object.fromEntries(MODES.map((m) => [m.id, m])) as Record<
  ModeId,
  ModeDef
>;

/** Parámetros específicos de cada modo (el motor no debe codificar estos valores). */
export const MODE_PARAMS = {
  dom: {
    zones: 3,
    /** Cada zona controlada otorga `pointsPerTick` al equipo cada `tickIntervalMs`. */
    tickIntervalMs: 4000,
    pointsPerTick: 1,
    captureTimeMs: 8000,
    /** Velocidad a la que se pierde el progreso sin ocupantes (fracción/seg). */
    decayPerSec: 0.1,
    /** Bonus de puntuación al capturar. */
    contestedMultiplier: 0,
  },
  hardpoint: {
    zones: 1,
    rotateMs: 60000,
    /** Aviso antes de rotar. */
    warnBeforeRotateMs: 5000,
    firstHillDelayMs: 10000,
    tickIntervalMs: 1000,
    pointsPerTick: 1,
    captureTimeMs: 3000,
  },
  sd: {
    plantTimeMs: 4000,
    defuseTimeMs: 6000,
    bombTimerMs: 40000,
    roundTimeSec: 120,
    roundsToWin: 6,
    /** Los bandos se intercambian tras este número de rondas totales. */
    swapAfterRounds: 5,
    freezeTimeMs: 5000,
    endRoundDelayMs: 4000,
    noRespawn: true,
    /** Segundos extra al plantar si el reloj ya expiró. */
    plantExtendsRound: true,
  },
  kc: {
    confirmPoints: 1,
    denyPoints: 0,
    tagLifetimeMs: 20000,
    pickupRadius: 1.6,
    /** Puntos de racha que da confirmar/negar. */
    confirmStreakPoints: 50,
  },
  gun: {
    killsPerStep: 1,
    /** Una baja cuerpo a cuerpo hace bajar un paso al rival. */
    meleeDemotes: true,
    suicideDemotes: true,
    /** Ventana de protección al subir de arma (ms). */
    stepGraceMs: 0,
  },
  snipers: {
    allowedClassNote: 'sniper + pistola de respaldo',
  },
  duel: {
    roundsToWin: 5,
    roundTimeSec: 90,
    prepMs: 3000,
    equalLoadoutsOption: true,
    smallAreaRadiusM: 40,
  },
  training: {
    botCountDefault: 6,
    botCountMax: 11,
    grantsXp: false,
    countsStats: false,
  },
  tdm: { scoreLimit: 75 },
  ffa: { scoreLimit: 30 },
} as const;

/** Parche de modo hardcore. */
export const HARDCORE_PATCH: Partial<RulesConfig> = {
  maxHealth: 30,
  regen: false,
  limitedHud: true,
  friendlyFire: true,
  radar: false,
  hardcore: true,
};

export const MUTATORS: MutatorDef[] = [
  { id: 'low_gravity', name: 'Gravedad baja', description: 'La gravedad se reduce a la mitad: saltos largos y flotantes.', patch: { gravityMult: 0.5 } },
  { id: 'speed_boost', name: 'Velocidad aumentada', description: 'Todos se mueven un 25% más rápido.', patch: { speedMult: 1.25 } },
  { id: 'pistols_only', name: 'Solo pistolas', description: 'Únicamente pistolas. Sin arma primaria.', patch: { allowedWeaponClasses: ['pistol'] } },
  { id: 'snipers_only', name: 'Solo francotiradores', description: 'Únicamente francotiradores y pistola de respaldo.', patch: { allowedWeaponClasses: ['sniper', 'pistol'] } },
  { id: 'infinite_ammo', name: 'Munición infinita', description: 'Los cargadores no se agotan.', patch: { infiniteAmmo: true } },
  { id: 'reduced_health', name: 'Salud reducida', description: 'Salud máxima de 50.', patch: { maxHealth: 50 } },
  { id: 'one_shot', name: 'Un disparo, una baja', description: 'Cualquier impacto elimina.', patch: { oneShotKill: true } },
  { id: 'no_radar', name: 'Sin radar', description: 'El minimapa no muestra enemigos.', patch: { radar: false } },
  { id: 'no_abilities', name: 'Sin habilidades', description: 'Las habilidades están desactivadas.', patch: { abilities: false } },
  { id: 'no_streaks', name: 'Sin rachas', description: 'Las rachas de bajas están desactivadas.', patch: { streaks: false } },
];

export const MUTATOR_BY_ID: Record<string, MutatorDef> = Object.fromEntries(MUTATORS.map((m) => [m.id, m]));

/**
 * Resuelve las reglas finales. Orden: reglas del modo -> mutadores (en el orden dado; el último gana
 * si chocan) -> hardcore -> overrides explícitos (los overrides siempre ganan).
 */
export function resolveRules(
  modeId: ModeId,
  overrides?: Partial<RulesConfig>,
  mutatorIds?: string[],
  hardcore?: boolean,
): RulesConfig {
  const mode = MODE_BY_ID[modeId];
  const out: RulesConfig = { ...(mode ? mode.defaultRules : DEFAULT_RULES) };
  for (const id of mutatorIds ?? []) {
    const m = MUTATOR_BY_ID[id];
    if (m) Object.assign(out, m.patch);
  }
  if (hardcore) Object.assign(out, HARDCORE_PATCH);
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      if (v !== undefined) (out as unknown as Record<string, unknown>)[k] = v;
    }
  }
  out.allowedWeaponClasses = out.allowedWeaponClasses ? [...out.allowedWeaponClasses] : null;
  out.allowedWeapons = out.allowedWeapons ? [...out.allowedWeapons] : null;
  return out;
}

/**
 * Escalera del modo Juego de armas (ids de WEAPONS). 14 pasos; el último es una pistola.
 */
export const GUN_GAME_PROGRESSION: string[] = [
  'ax14',
  'kestrel_v',
  'vx9',
  'corvus_c5',
  'nox_s7',
  'striker_m3',
  'bastion_lm5',
  'vectoris',
  'wraith_5',
  'phantom_12',
  'sentinel_sd8',
  'atlas_r',
  'sparrow_p9',
  'hades_44',
];
