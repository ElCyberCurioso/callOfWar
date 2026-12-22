/**
 * Tipos de los datos de configuración (armas, accesorios, ventajas, habilidades,
 * rachas, equipamiento, modos, cosméticos, clases). Los VALORES viven en
 * shared/src/content/*. El motor nunca debe codificar valores de balance.
 */

// ============================================================
// ARMAS
// ============================================================
export type FireMode = 'auto' | 'semi' | 'burst' | 'bolt';
export type WeaponClass = 'ar' | 'smg' | 'sniper' | 'shotgun' | 'lmg' | 'tactical' | 'pistol';
export type WeaponSlotKind = 'primary' | 'secondary';
export type HitZone = 'head' | 'chest' | 'stomach' | 'limb';

/** Estadísticas numéricas modificables por accesorios (multiplicadores). */
export interface WeaponStats {
  /** Daño máximo por bala (o por perdigón). */
  damage: number;
  /** Daño mínimo tras la caída por distancia. */
  minDamage: number;
  /** Distancia (m) donde empieza la caída de daño. */
  rangeStart: number;
  /** Distancia (m) donde se alcanza minDamage. */
  rangeEnd: number;
  /** Alcance máximo del hitscan (m). */
  maxRange: number;
  /** Disparos por minuto. */
  rpm: number;
  magSize: number;
  reserveAmmo: number;
  reloadMs: number;
  reloadEmptyMs: number;
  /** Tiempo de entrar en apuntado. */
  adsMs: number;
  /** Multiplicador de velocidad de movimiento con el arma en mano. */
  moveSpeedMult: number;
  /** Multiplicador adicional de velocidad al apuntar. */
  adsMoveMult: number;
  /** Tiempo de sacar/guardar arma. */
  switchMs: number;
  /** Tiempo desde sprint hasta poder disparar. */
  sprintToFireMs: number;
  /** Retroceso vertical (grados por disparo). */
  recoilVert: number;
  /** Retroceso horizontal máximo (grados por disparo, signo aleatorio sesgado). */
  recoilHoriz: number;
  /** Recuperación del retroceso (grados/segundo). */
  recoilRecovery: number;
  /** Dispersión desde la cadera (grados, semiángulo del cono). */
  hipSpread: number;
  /** Dispersión apuntando (grados). */
  adsSpread: number;
  /** Multiplicador de FOV al apuntar (0.85 = zoom ligero). */
  adsZoom: number;
  /** Rango (m) del sonido de disparo audible/visible en radar. */
  soundRange: number;
}

export interface WeaponZoneMultipliers {
  head: number;
  chest: number;
  stomach: number;
  limb: number;
}

export type WeaponBody =
  | 'rifle'
  | 'bullpup'
  | 'carbine'
  | 'smg'
  | 'pdw'
  | 'sniper'
  | 'dmr'
  | 'shotgun_pump'
  | 'shotgun_auto'
  | 'lmg'
  | 'pistol'
  | 'revolver'
  | 'machine_pistol';

/** Descripción paramétrica para el generador procedural de modelos del cliente. */
export interface WeaponModelSpec {
  body: WeaponBody;
  /** Longitud total aproximada en metros. */
  length: number;
  barrelLength: number;
  magType: 'box' | 'curved' | 'drum' | 'tube' | 'pistol' | 'belt';
  stock: 'fixed' | 'folding' | 'skeletal' | 'none' | 'heavy';
  handguard: 'slim' | 'quad' | 'heavy' | 'shroud';
  /** Color base (hex). */
  primaryColor: string;
  /** Color de detalles (hex). */
  secondaryColor: string;
  /** Detalles extra opcionales interpretados por el generador. */
  details?: string[];
}

export interface WeaponSoundSpec {
  kind: 'rifle' | 'smg' | 'sniper' | 'shotgun' | 'lmg' | 'pistol' | 'magnum';
  /** Multiplicador de tono (1 = neutro). */
  pitch: number;
  /** Pegada de graves 0..1. */
  punch: number;
  /** Cola/reverberación 0..1. */
  tail: number;
}

export interface WeaponDef {
  id: string;
  name: string;
  class: WeaponClass;
  slot: WeaponSlotKind;
  fireMode: FireMode;
  /** Balas por ráfaga (fireMode 'burst'). */
  burstCount?: number;
  /** Retardo entre ráfagas (ms). */
  burstDelayMs?: number;
  /** Perdigones por disparo (escopetas). */
  pellets?: number;
  stats: WeaponStats;
  zoneMult: WeaponZoneMultipliers;
  /** Ranuras de accesorio disponibles. */
  attachmentSlots: AttachmentSlot[];
  /** IDs de accesorios compatibles. */
  allowedAttachments: string[];
  model: WeaponModelSpec;
  sound: WeaponSoundSpec;
  /** Nivel de jugador necesario. */
  unlockLevel: number;
  /** Coste en el presupuesto de clase. */
  cost: number;
  description: string;
}

export type AttachmentSlot = 'optic' | 'muzzle' | 'barrel' | 'grip' | 'magazine' | 'stock' | 'extra';
export type StatModKey = keyof WeaponStats;

export interface AttachmentDef {
  id: string;
  name: string;
  slot: AttachmentSlot;
  description: string;
  /** Multiplicadores sobre WeaponStats (1.1 = +10%). Debe haber pros y contras. */
  mods: Partial<Record<StatModKey, number>>;
  /** Suprime el arma: no aparece en radar al disparar, sin destello visible a distancia. */
  suppressed?: boolean;
  laser?: boolean;
  flashlight?: boolean;
  /** Zoom de óptica (sustituye adsZoom si existe). */
  opticZoom?: number;
  /** Estilo de retícula de la óptica. */
  reticle?: 'dot' | 'holo' | 'chevron' | 'scope';
  /** Nivel de arma necesario. */
  unlockWeaponLevel: number;
  cost: number;
}

// ============================================================
// VENTAJAS / HABILIDADES / RACHAS / EQUIPAMIENTO
// ============================================================
export interface PerkEffects {
  sprintDurationMult: number;
  moveSpeedMult: number;
  mantleSpeedMult: number;
  stanceSpeedMult: number;
  switchSpeedMult: number;
  recoilMult: number;
  flinchMult: number;
  /** Balas recuperadas por segundo en reserva (fracción del cargador/seg). */
  ammoRegenPerSec: number;
  footstepVolumeMult: number;
  /** Resistencia a efectos electrónicos 0..1. */
  empResist: number;
  detectEquipment: boolean;
  /** No aparece en radares/pulsos de reconocimiento de rachas. */
  radarImmune: boolean;
}

export interface PerkDef {
  id: string;
  name: string;
  category: 1 | 2 | 3;
  description: string;
  effects: Partial<PerkEffects>;
  unlockLevel: number;
  cost: number;
}

export type AbilityId =
  | 'kinetic_boost'
  | 'recon_pulse'
  | 'med_station'
  | 'barrier'
  | 'supply_box'
  | 'jammer'
  | 'holo_decoy'
  | 'armor_plate';

export interface AbilityDef {
  id: AbilityId;
  name: string;
  description: string;
  durationMs: number;
  cooldownMs: number;
  /** Parámetros específicos (radio, curación/seg, vida de barrera…). */
  params: Record<string, number>;
  counters: string;
  unlockLevel: number;
  cost: number;
}

export type StreakId =
  | 'recon_radar'
  | 'supply_drop'
  | 'radar_jammer'
  | 'scout_drone'
  | 'auto_turret'
  | 'precision_strike'
  | 'combat_drone'
  | 'advanced_radar'
  | 'gunship'
  | 'emp_storm';

export interface StreakDef {
  id: StreakId;
  name: string;
  description: string;
  /** Puntos necesarios en una misma vida. */
  cost: number;
  durationMs: number;
  /** instant: se activa al pulsar; target: requiere punto en mapa táctico; placed: se coloca delante. */
  activation: 'instant' | 'target' | 'placed';
  params: Record<string, number>;
  /** Puede ser derribado/contrarrestado. */
  counterable: boolean;
  /** Clave del icono procedural. */
  icon: string;
  unlockLevel: number;
}

export type EquipmentId =
  | 'frag'
  | 'sticky'
  | 'prox_mine'
  | 'remote_charge'
  | 'incendiary'
  | 'smoke'
  | 'flash'
  | 'stun'
  | 'emp'
  | 'motion_sensor'
  | 'decoy';

export interface EquipmentDef {
  id: EquipmentId;
  name: string;
  type: 'lethal' | 'tactical';
  description: string;
  /** Tiempo de mecha (ms). 0 = impacto/proximidad/manual. */
  fuseMs: number;
  throwSpeed: number;
  /** Coeficiente de rebote 0..1 (0 = se pega). */
  bounce: number;
  radius: number;
  /** Daño máximo en el centro (letales). */
  damage: number;
  /** Duración del efecto (humo, ceguera, aturdimiento, sensor…). */
  effectMs: number;
  maxCarry: number;
  params: Record<string, number>;
  unlockLevel: number;
  cost: number;
}

// ============================================================
// MODOS Y REGLAS
// ============================================================
export type ModeId =
  | 'tdm'
  | 'ffa'
  | 'dom'
  | 'hardpoint'
  | 'sd'
  | 'kc'
  | 'gun'
  | 'snipers'
  | 'duel'
  | 'training';

export interface RulesConfig {
  timeLimitSec: number; // 0 = sin límite
  scoreLimit: number;
  maxHealth: number;
  regen: boolean;
  regenDelayMs: number;
  regenPerSec: number;
  respawnDelayMs: number;
  spawnProtectionMs: number;
  friendlyFire: boolean;
  radar: boolean;
  streaks: boolean;
  abilities: boolean;
  /** null = todas las clases de arma permitidas. */
  allowedWeaponClasses: WeaponClass[] | null;
  /** Si no está vacío, solo estos IDs de arma. */
  allowedWeapons: string[] | null;
  infiniteAmmo: boolean;
  headshotsOnly: boolean;
  /** Una bala = una eliminación (mutador). */
  oneShotKill: boolean;
  /** Rondas para ganar (sd/duel). */
  roundsToWin: number;
  roundTimeSec: number;
  botCount: number;
  botDifficulty: BotDifficulty;
  gravityMult: number;
  speedMult: number;
  hardcore: boolean;
  /** HUD reducido forzado. */
  limitedHud: boolean;
  allowJoinInProgress: boolean;
  /** Todo el equipamiento desbloqueado (sala privada libre). No genera progresión competitiva. */
  unlockAll: boolean;
  /** Repeticiones (killcam) activadas. */
  killcam: boolean;
  /** Igualar equipamiento (duelo). */
  equalLoadouts: boolean;
}

export type BotDifficulty = 'recruit' | 'normal' | 'veteran' | 'expert';
export type BotProfile = 'aggressive' | 'defensive' | 'support' | 'scout' | 'sniper';

export interface ModeDef {
  id: ModeId;
  name: string;
  description: string;
  teams: boolean;
  /** Usa rondas sin reaparición. */
  rounds: boolean;
  /** Objetivos requeridos del mapa. */
  requires: Array<'domination' | 'hardpoints' | 'bombSites'>;
  defaultRules: RulesConfig;
  minPlayers: number;
  maxPlayers: number;
  /** Cuenta para progresión competitiva. */
  ranked: boolean;
}

/** Mutador: parche sobre RulesConfig. */
export interface MutatorDef {
  id: string;
  name: string;
  description: string;
  patch: Partial<RulesConfig>;
}

// ============================================================
// CLASES / LOADOUTS
// ============================================================
export interface WeaponLoadout {
  weaponId: string;
  attachments: string[]; // máx 5
  camo: string;
}

export interface ClassLoadout {
  id: string;
  name: string;
  primary: WeaponLoadout;
  secondary: WeaponLoadout;
  lethal: EquipmentId;
  tactical: EquipmentId;
  /** Una ventaja por categoría [mov, combate, tecnología]. Null = vacía. */
  perks: [string | null, string | null, string | null];
  ability: AbilityId | null;
  streaks: [StreakId | null, StreakId | null, StreakId | null];
}

// ============================================================
// COSMÉTICOS
// ============================================================
export interface OperatorDef {
  id: string;
  name: string;
  description: string;
  /** Colores por defecto (hex). */
  uniform: string;
  vest: string;
  accent: string;
  skin: string;
  helmet: 'none' | 'cap' | 'tactical' | 'heavy' | 'hood';
  mask: 'none' | 'balaclava' | 'respirator' | 'visor' | 'goggles';
  unlockLevel: number;
}

export interface CamoDef {
  id: string;
  name: string;
  kind: 'solid' | 'pattern' | 'metal' | 'animated';
  colors: string[];
  pattern?: 'digital' | 'woodland' | 'desert' | 'carbon' | 'splinter' | 'none';
  metallic: number;
  roughness: number;
  unlockWeaponLevel: number;
}

export interface PlayerCosmetics {
  operator: string;
  uniformColor: string | null;
  helmet: OperatorDef['helmet'] | null;
  mask: OperatorDef['mask'] | null;
  gloves: string;
  vestColor: string | null;
  accentColor: string | null;
  emblem: string;
  card: string;
}
