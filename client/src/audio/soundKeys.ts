/**
 * Registro tipado de claves de sonido. Úsalo como `audio.play2D('ui_click')`.
 * Las listas son `as const` para que TypeScript derive las uniones y haya autocompletado.
 */
import type { AbilityId, StreakId } from '@zf/shared/types/content';
import type { SurfaceType } from '@zf/shared/types/map';

export type { AbilityId, StreakId, SurfaceType };

export type SoundCategory = 'gunshot' | 'footstep' | 'explosion' | 'impact' | 'voice' | 'ability' | 'misc';

export const SURFACES = ['metal', 'concrete', 'dirt', 'gravel', 'wood', 'water', 'snow', 'glass', 'sand', 'tile'] as const satisfies readonly SurfaceType[];

export const ABILITY_IDS = [
  'kinetic_boost',
  'recon_pulse',
  'med_station',
  'barrier',
  'supply_box',
  'jammer',
  'holo_decoy',
  'armor_plate',
] as const satisfies readonly AbilityId[];

export const STREAK_IDS = [
  'recon_radar',
  'supply_drop',
  'radar_jammer',
  'scout_drone',
  'auto_turret',
  'precision_strike',
  'combat_drone',
  'advanced_radar',
  'gunship',
  'emp_storm',
] as const satisfies readonly StreakId[];

export const STEP_VARIANTS = [1, 2, 3, 4] as const;
export const IMPACT_VARIANTS = [1, 2, 3, 4] as const;
export type StepVariant = (typeof STEP_VARIANTS)[number];
export type ImpactVariant = (typeof IMPACT_VARIANTS)[number];

export const UI_KEYS = [
  'ui_hover',
  'ui_click',
  'ui_confirm',
  'ui_back',
  'ui_error',
  'ui_toggle',
  'ui_countdown',
  'ui_countdown_final',
  'ui_match_start',
  'ui_notification',
  'ui_medal',
  'ui_streak_ready',
  'ui_streak_activate',
  'ui_obj_captured',
  'ui_obj_lost',
  'ui_obj_contested',
  'ui_round_win',
  'ui_round_lose',
  'ui_level_up',
  'ui_low_ammo',
  'ui_radar_ping',
  'ui_heartbeat',
  'ui_damage_taken',
  'ui_spawn',
  'ui_hitmarker',
  'ui_headshot_ding',
  'ui_kill_confirm',
  'ui_armor_hit',
] as const;

export const WEAPON_FOLEY_KEYS = [
  'reload_mag_out',
  'reload_mag_in',
  'reload_bolt_pull',
  'reload_bolt_release',
  'reload_shell_insert',
  'reload_chamber',
  'dry_fire',
  'weapon_switch',
  'inspect_cloth',
  'inspect_metal',
  'melee_swoosh',
  'melee_hit',
  'ads_in',
  'ads_out',
] as const;

/** Roce del equipo que acompaña a cada paso, según el ritmo. */
export const GEAR_KEYS = ['gear_stealth', 'gear_walk', 'gear_sprint'] as const;

/** Casquillos al caer: vaina de latón por tipo de suelo y cartucho de escopeta. */
export const CASING_KEYS = ['casing_hard', 'casing_metal', 'casing_wood', 'casing_soft', 'casing_water', 'casing_hull'] as const;

export const MOVEMENT_KEYS = ['jump', 'land_soft', 'land_hard', 'mantle_cloth', 'mantle_metal'] as const;

export const SLIDE_FAMILIES = ['hard', 'soft', 'metal', 'wood', 'water'] as const;
export type SlideFamily = (typeof SLIDE_FAMILIES)[number];

export function slideFamilyOf(s: SurfaceType): SlideFamily {
  switch (s) {
    case 'metal':
      return 'metal';
    case 'wood':
      return 'wood';
    case 'water':
      return 'water';
    case 'dirt':
    case 'gravel':
    case 'snow':
    case 'sand':
      return 'soft';
    default:
      return 'hard';
  }
}

export function casingKey(s: SurfaceType, hull = false): (typeof CASING_KEYS)[number] {
  const f = slideFamilyOf(s);
  return hull && f !== 'soft' && f !== 'water' ? 'casing_hull' : `casing_${f}`;
}

export const COMBAT_KEYS = ['body_hit'] as const;

export const EXPLOSION_KEYS = [
  'explosion_frag',
  'explosion_incendiary',
  'explosion_emp',
  'explosion_flash',
  'explosion_stun',
  'explosion_smoke',
  'flashbang_ring',
  'grenade_pin',
  'mine_beep',
  'sticky_stick',
  'thunder_1',
  'thunder_2',
] as const;

export const STREAK_EXTRA_KEYS = [
  'streak_scout_drone_loop',
  'streak_combat_drone_loop',
  'streak_gunship_loop',
  'streak_emp_storm_loop',
  'streak_auto_turret_shot',
  'streak_auto_turret_servo',
  'streak_precision_strike_whistle',
] as const;

export const ABILITY_LOOP_KEYS = ['ability_med_station_loop', 'ability_barrier_loop', 'ability_jammer_loop'] as const;

export const AMBIENT_IDS = ['foundry', 'skyline', 'whiteout', 'terminal', 'mirage', 'blackcurrent'] as const;
export type AmbientId = (typeof AMBIENT_IDS)[number];

/** Zumbido eléctrico que sustituye al exterior al entrar en un edificio, y sucesos sueltos del ambiente. */
export const AMBIENT_DETAIL_KEYS = ['amb_hum_loop', 'amb_bird', 'amb_gust', 'amb_city', 'amb_creak', 'amb_drip'] as const;
export type AmbientDetail = Exclude<(typeof AMBIENT_DETAIL_KEYS)[number], 'amb_hum_loop'>;

/** Qué puede oírse de fondo en cada mapa: al aire libre y bajo techo. */
export const AMBIENT_EVENTS: Record<AmbientId, { out: readonly AmbientDetail[]; in: readonly AmbientDetail[] }> = {
  foundry: { out: ['amb_bird', 'amb_city', 'amb_creak', 'amb_gust'], in: ['amb_creak', 'amb_creak', 'amb_drip'] },
  skyline: { out: ['amb_city', 'amb_city', 'amb_gust', 'amb_bird'], in: ['amb_creak', 'amb_city'] },
  whiteout: { out: ['amb_gust', 'amb_gust', 'amb_creak'], in: ['amb_creak', 'amb_gust'] },
  terminal: { out: ['amb_city', 'amb_bird', 'amb_creak'], in: ['amb_drip', 'amb_creak', 'amb_city'] },
  mirage: { out: ['amb_bird', 'amb_gust', 'amb_bird'], in: ['amb_creak', 'amb_gust'] },
  blackcurrent: { out: ['amb_gust', 'amb_creak'], in: ['amb_creak', 'amb_drip'] },
};

export const MUSIC_KEYS = ['music_menu', 'music_stinger_end'] as const;

type Step = `step_${SurfaceType}_${StepVariant}`;
type SprintStep = `sprint_${SurfaceType}_${StepVariant}`;
type Impact = `impact_${SurfaceType}_${ImpactVariant}`;
type Bounce = `grenade_bounce_${SurfaceType}`;
type Slide = `slide_${SlideFamily}`;
type AbilityKey = `ability_${AbilityId}`;
type StreakKey = `streak_${StreakId}`;
type AmbientKey = `ambient_${AmbientId}`;

export type SoundKey =
  | (typeof UI_KEYS)[number]
  | (typeof WEAPON_FOLEY_KEYS)[number]
  | (typeof MOVEMENT_KEYS)[number]
  | (typeof COMBAT_KEYS)[number]
  | (typeof EXPLOSION_KEYS)[number]
  | (typeof STREAK_EXTRA_KEYS)[number]
  | (typeof ABILITY_LOOP_KEYS)[number]
  | (typeof MUSIC_KEYS)[number]
  | (typeof GEAR_KEYS)[number]
  | (typeof CASING_KEYS)[number]
  | (typeof AMBIENT_DETAIL_KEYS)[number]
  | Step
  | SprintStep
  | Impact
  | Bounce
  | Slide
  | AbilityKey
  | StreakKey
  | AmbientKey;

export const stepKey = (s: SurfaceType, v: number, sprint = false): SoundKey =>
  `${sprint ? 'sprint' : 'step'}_${s}_${((((v | 0) % 4) + 4) % 4) + 1}` as SoundKey;
export const impactKey = (s: SurfaceType, v: number): SoundKey => `impact_${s}_${((((v | 0) % 4) + 4) % 4) + 1}` as SoundKey;
export const bounceKey = (s: SurfaceType): SoundKey => `grenade_bounce_${s}` as SoundKey;
export const abilityKey = (id: AbilityId): SoundKey => `ability_${id}` as SoundKey;
export const streakKey = (id: StreakId): SoundKey => `streak_${id}` as SoundKey;
export const ambientKey = (id: AmbientId): SoundKey => `ambient_${id}` as SoundKey;

/** Todas las claves, generadas a partir de las listas anteriores. */
export function allSoundKeys(): SoundKey[] {
  const out: string[] = [
    ...UI_KEYS,
    ...WEAPON_FOLEY_KEYS,
    ...MOVEMENT_KEYS,
    ...COMBAT_KEYS,
    ...EXPLOSION_KEYS,
    ...STREAK_EXTRA_KEYS,
    ...ABILITY_LOOP_KEYS,
    ...MUSIC_KEYS,
    ...GEAR_KEYS,
    ...CASING_KEYS,
    ...AMBIENT_DETAIL_KEYS,
  ];
  for (const s of SURFACES) {
    for (const v of STEP_VARIANTS) {
      out.push(`step_${s}_${v}`, `sprint_${s}_${v}`);
    }
    for (const v of IMPACT_VARIANTS) out.push(`impact_${s}_${v}`);
    out.push(`grenade_bounce_${s}`);
  }
  for (const f of SLIDE_FAMILIES) out.push(`slide_${f}`);
  for (const a of ABILITY_IDS) out.push(`ability_${a}`);
  for (const a of STREAK_IDS) out.push(`streak_${a}`);
  for (const a of AMBIENT_IDS) out.push(`ambient_${a}`);
  return out as SoundKey[];
}

/** Resuelve un id de mapa / clima a un ambiente. Devuelve null si no hay. */
export function resolveAmbient(theme: string | null | undefined): AmbientId | null {
  if (!theme) return null;
  const t = theme.toLowerCase().replace(/[^a-z]/g, '');
  if ((AMBIENT_IDS as readonly string[]).includes(t)) return t as AmbientId;
  if (t.includes('foundry')) return 'foundry';
  if (t.includes('skyline')) return 'skyline';
  if (t.includes('whiteout')) return 'whiteout';
  if (t.includes('terminal')) return 'terminal';
  if (t.includes('mirage')) return 'mirage';
  if (t.includes('blackcurrent') || t.includes('current')) return 'blackcurrent';
  switch (t) {
    case 'snow':
      return 'whiteout';
    case 'rain':
      return 'blackcurrent';
    case 'range':
    case 'dust':
      return 'mirage';
    case 'embers':
      return 'foundry';
    default:
      return null;
  }
}
