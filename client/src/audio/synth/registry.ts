/** Registro de sonidos sintetizados: clave -> definición (generador puro + metadatos para el motor). */
import {
  ABILITY_IDS,
  AMBIENT_IDS,
  IMPACT_VARIANTS,
  SLIDE_FAMILIES,
  STEP_VARIANTS,
  STREAK_IDS,
  SURFACES,
  type AmbientId,
  type SoundCategory,
  type SoundKey,
  type SurfaceType,
} from '../soundKeys';
import { synthAbility, synthAbilityLoop, synthStreak, synthStreakExtra } from './abilities';
import { synthAmbient, synthAmbientDetail, synthHum } from './ambient';
import { synthArmorHit, synthBodyHit, synthHeadshotDing, synthHitmarker, synthImpact, synthKillConfirm } from './combat';
import type { F32 } from './dsp';
import {
  synthExplosion,
  synthFlashRing,
  synthGrenadeBounce,
  synthMineBeep,
  synthPinPull,
  synthStickyStick,
  synthThunder,
} from './explosions';
import { synthFoley, type FoleyPart } from './foley';
import { synthAds, synthCasing, synthGear } from './gear';
import { synthMenuMusic } from './music';
import { synthFootstep, synthJump, synthLand, synthMantle, synthSlide } from './movement';
import { synthMatchEndStinger, synthUi, type UiSound } from './ui';

export type SoundGroup = 'ui' | 'sfx' | 'ambient' | 'music';
export type SynthOutput = F32 | F32[];

export interface SynthDef {
  key: SoundKey;
  group: SoundGroup;
  category: SoundCategory;
  /** Frecuencia de muestreo con la que se genera (el motor la reproduce a su ritmo real). */
  rate: number;
  /** Ganancia base del motor (el buffer está normalizado a ~0.8-0.95). */
  gain: number;
  loop: boolean;
  /** Grabaciones distintas del mismo sonido; el motor alterna sin repetir la última. */
  variants: number;
  /** Variación aleatoria de tono en cada reproducción (0.05 = ±5 %). El volumen varía el doble. */
  vary: number;
  /** 'common' = pre-generar al iniciar; 'lazy' = bajo demanda. */
  tier: 'common' | 'lazy';
  generate(sampleRate: number, seed: number): SynthOutput;
}

export const SFX_RATE = 44100;
export const AMBIENT_RATE = 22050;
export const MUSIC_RATE = 22050;

function def(partial: Partial<SynthDef> & Pick<SynthDef, 'key' | 'generate'>): SynthDef {
  return { group: 'sfx', category: 'misc', rate: SFX_RATE, gain: 1, loop: false, tier: 'common', variants: 1, vary: partial.loop || (partial.group && partial.group !== 'sfx') ? 0 : 0.05, ...partial };
}

/**
 * Los sonidos están normalizados por pico, pero el oído pesa otra cosa: estas ganancias igualan el nivel percibido (dB ponderados A).
 * El ambiente queda ~17 dB por debajo de un disparo propio; en nieve y lluvia, algo menos.
 */
const AMBIENT_GAIN: Record<AmbientId, number> = { foundry: 0.57, skyline: 0.23, whiteout: 0.21, terminal: 0.36, mirage: 0.22, blackcurrent: 0.3 };
/** Suelos que suenan mucho más agudos que el resto (metal y vidrio corriendo tapaban al arma). */
const STEP_GAIN: Partial<Record<SurfaceType, readonly [number, number]>> = { metal: [0.4, 0.43], glass: [0.4, 0.43], tile: [0.5, 0.53], wood: [0.55, 0.66] };

export function buildRegistry(): Map<SoundKey, SynthDef> {
  const m = new Map<SoundKey, SynthDef>();
  const add = (d: SynthDef): void => {
    m.set(d.key, d);
  };

  // UI
  const uiMap: [SoundKey, UiSound, number][] = [
    ['ui_hover', 'hover', 0.45], ['ui_click', 'click', 0.6], ['ui_confirm', 'confirm', 0.6], ['ui_back', 'back', 0.55],
    ['ui_error', 'error', 0.55], ['ui_toggle', 'toggle', 0.55], ['ui_countdown', 'countdown', 0.65],
    ['ui_countdown_final', 'countdown_final', 0.75], ['ui_match_start', 'match_start', 0.8], ['ui_notification', 'notification', 0.6],
    ['ui_medal', 'medal', 0.7], ['ui_streak_ready', 'streak_ready', 0.7], ['ui_streak_activate', 'streak_activate', 0.75],
    ['ui_obj_captured', 'obj_captured', 0.7], ['ui_obj_lost', 'obj_lost', 0.7], ['ui_obj_contested', 'obj_contested', 0.6],
    ['ui_round_win', 'round_win', 0.8], ['ui_round_lose', 'round_lose', 0.8], ['ui_level_up', 'level_up', 0.8],
    ['ui_low_ammo', 'low_ammo', 0.7], ['ui_heartbeat', 'heartbeat', 0.9], ['ui_damage_taken', 'damage_taken', 0.85],
    ['ui_spawn', 'spawn', 0.6], ['ui_radar_ping', 'radar_ping', 0.6],
  ];
  for (const [key, id, gain] of uiMap) {
    add(def({ key, group: 'ui', gain, generate: (sr, seed) => synthUi(sr, id, seed) }));
  }
  add(def({ key: 'ui_hitmarker', group: 'ui', gain: 0.6, generate: (sr) => synthHitmarker(sr) }));
  add(def({ key: 'ui_headshot_ding', group: 'ui', gain: 0.75, generate: (sr) => synthHeadshotDing(sr) }));
  add(def({ key: 'ui_kill_confirm', group: 'ui', gain: 0.8, generate: (sr) => synthKillConfirm(sr) }));
  add(def({ key: 'ui_armor_hit', group: 'ui', gain: 0.75, generate: (sr) => synthArmorHit(sr) }));
  add(def({ key: 'music_stinger_end', group: 'music', gain: 0.9, tier: 'lazy', generate: (sr) => synthMatchEndStinger(sr) }));

  // Foley
  const foley: [SoundKey, FoleyPart, number, SoundCategory][] = [
    ['reload_mag_out', 'mag_out', 0.7, 'misc'], ['reload_mag_in', 'mag_in', 0.8, 'misc'],
    ['reload_bolt_pull', 'bolt_pull', 0.75, 'misc'], ['reload_bolt_release', 'bolt_release', 0.8, 'misc'],
    ['reload_shell_insert', 'shell_insert', 0.7, 'misc'], ['reload_chamber', 'chamber', 0.8, 'misc'],
    ['dry_fire', 'dry_fire', 0.7, 'misc'], ['weapon_switch', 'weapon_switch', 0.65, 'misc'],
    ['inspect_cloth', 'inspect_cloth', 0.5, 'misc'], ['inspect_metal', 'inspect_metal', 0.55, 'misc'],
    ['melee_swoosh', 'melee_swoosh', 0.7, 'misc'], ['melee_hit', 'melee_hit', 0.9, 'impact'],
  ];
  for (const [key, part, gain, category] of foley) {
    add(def({ key, gain, category, variants: 3, vary: 0.03, generate: (sr, seed) => synthFoley(sr, part, seed) }));
  }
  add(def({ key: 'ads_in', gain: 0.45, variants: 4, generate: (sr, seed) => synthAds(sr, true, seed) }));
  add(def({ key: 'ads_out', gain: 0.24, variants: 3, generate: (sr, seed) => synthAds(sr, false, seed) }));
  for (const [gait, gain] of [['stealth', 0.13], ['walk', 0.2], ['sprint', 0.55]] as const) {
    add(def({ key: `gear_${gait}`, category: 'footstep', gain, variants: 5, generate: (sr, seed) => synthGear(sr, gait, seed) }));
  }
  for (const floor of ['hard', 'metal', 'wood', 'soft', 'water'] as const) {
    add(def({ key: `casing_${floor}`, category: 'misc', gain: 0.3, variants: 4, generate: (sr, seed) => synthCasing(sr, floor, false, seed) }));
  }
  add(def({ key: 'casing_hull', category: 'misc', gain: 0.34, variants: 3, generate: (sr, seed) => synthCasing(sr, 'hard', true, seed) }));

  // Movimiento
  for (const s of SURFACES) {
    const [walk, sprint] = STEP_GAIN[s] ?? [0.55, 0.8];
    for (const v of STEP_VARIANTS) {
      add(def({ key: `step_${s}_${v}`, category: 'footstep', gain: walk, generate: (sr, seed) => synthFootstep(sr, s, v, false, seed) }));
      add(def({ key: `sprint_${s}_${v}`, category: 'footstep', gain: sprint, generate: (sr, seed) => synthFootstep(sr, s, v, true, seed) }));
    }
    for (const v of IMPACT_VARIANTS) {
      add(def({ key: `impact_${s}_${v}`, category: 'impact', gain: 0.8, generate: (sr, seed) => synthImpact(sr, s, v, seed) }));
    }
    add(def({ key: `grenade_bounce_${s}`, category: 'misc', gain: 0.7, generate: (sr, seed) => synthGrenadeBounce(sr, s, seed) }));
  }
  add(def({ key: 'jump', category: 'footstep', gain: 0.45, generate: (sr, seed) => synthJump(sr, seed) }));
  add(def({ key: 'land_soft', category: 'footstep', gain: 0.8, generate: (sr, seed) => synthLand(sr, false, seed) }));
  add(def({ key: 'land_hard', category: 'footstep', gain: 0.85, generate: (sr, seed) => synthLand(sr, true, seed) }));
  add(def({ key: 'mantle_cloth', category: 'footstep', gain: 0.5, generate: (sr, seed) => synthMantle(sr, false, seed) }));
  add(def({ key: 'mantle_metal', category: 'footstep', gain: 0.6, generate: (sr, seed) => synthMantle(sr, true, seed) }));
  for (const f of SLIDE_FAMILIES) {
    add(def({ key: `slide_${f}`, category: 'footstep', gain: 0.55, generate: (sr, seed) => synthSlide(sr, f, seed) }));
  }

  // Combate
  add(def({ key: 'body_hit', category: 'impact', gain: 0.85, variants: 4, generate: (sr, seed) => synthBodyHit(sr, seed) }));

  // Explosiones y equipo
  const boom: [SoundKey, Parameters<typeof synthExplosion>[1], number][] = [
    ['explosion_frag', 'frag', 1.0], ['explosion_incendiary', 'incendiary', 0.9], ['explosion_emp', 'emp', 0.85],
    ['explosion_flash', 'flash', 0.95], ['explosion_stun', 'stun', 0.9], ['explosion_smoke', 'smoke', 0.6],
  ];
  for (const [key, kind, gain] of boom) {
    add(def({ key, category: 'explosion', gain, generate: (sr, seed) => synthExplosion(sr, kind, seed) }));
  }
  add(def({ key: 'flashbang_ring', group: 'sfx', gain: 0.5, generate: (sr) => synthFlashRing(sr) }));
  add(def({ key: 'grenade_pin', gain: 0.6, generate: (sr) => synthPinPull(sr) }));
  add(def({ key: 'mine_beep', gain: 0.45, generate: (sr) => synthMineBeep(sr) }));
  add(def({ key: 'sticky_stick', category: 'impact', gain: 0.7, generate: (sr) => synthStickyStick(sr) }));
  add(def({ key: 'thunder_1', group: 'ambient', category: 'explosion', gain: 0.9, rate: AMBIENT_RATE, tier: 'lazy', generate: (sr) => synthThunder(sr, 0) }));
  add(def({ key: 'thunder_2', group: 'ambient', category: 'explosion', gain: 0.9, rate: AMBIENT_RATE, tier: 'lazy', generate: (sr) => synthThunder(sr, 1) }));

  // Habilidades
  for (const id of ABILITY_IDS) {
    add(def({ key: `ability_${id}`, category: 'ability', gain: 0.75, generate: (sr, seed) => synthAbility(sr, id, seed) }));
  }
  for (const w of ['med_station', 'barrier', 'jammer'] as const) {
    add(def({ key: `ability_${w}_loop`, category: 'ability', gain: 0.5, loop: true, tier: 'lazy', generate: (sr, seed) => synthAbilityLoop(sr, w, seed) }));
  }

  // Rachas
  for (const id of STREAK_IDS) {
    add(def({ key: `streak_${id}`, category: 'ability', gain: 0.8, tier: 'lazy', generate: (sr, seed) => synthStreak(sr, id, seed) }));
  }
  const extras: [SoundKey, Parameters<typeof synthStreakExtra>[1], boolean][] = [
    ['streak_scout_drone_loop', 'scout_drone_loop', true], ['streak_combat_drone_loop', 'combat_drone_loop', true],
    ['streak_gunship_loop', 'gunship_loop', true], ['streak_emp_storm_loop', 'emp_storm_loop', true],
    ['streak_auto_turret_shot', 'auto_turret_shot', false], ['streak_auto_turret_servo', 'auto_turret_servo', false],
    ['streak_precision_strike_whistle', 'precision_strike_whistle', false],
  ];
  for (const [key, which, loop] of extras) {
    const isShot = which === 'auto_turret_shot';
    add(def({
      key, category: isShot ? 'gunshot' : 'ability', gain: loop ? 0.6 : 0.8, loop,
      tier: isShot ? 'common' : 'lazy', generate: (sr, seed) => synthStreakExtra(sr, which, seed),
    }));
  }

  // Ambiente y música
  for (const id of AMBIENT_IDS) {
    add(def({ key: `ambient_${id}`, group: 'ambient', category: 'misc', gain: AMBIENT_GAIN[id], rate: AMBIENT_RATE, loop: true, tier: 'lazy', generate: (sr, seed) => synthAmbient(sr, id, seed) }));
  }
  add(def({ key: 'amb_hum_loop', group: 'ambient', gain: 0.2, rate: AMBIENT_RATE, loop: true, tier: 'lazy', generate: (sr, seed) => synthHum(sr, seed) }));
  for (const [key, gain, variants] of [['amb_bird', 0.15, 4], ['amb_gust', 0.18, 2], ['amb_city', 0.18, 3], ['amb_creak', 0.35, 3], ['amb_drip', 0.2, 3]] as const) {
    add(def({ key, group: 'ambient', gain, variants, vary: 0.08, rate: AMBIENT_RATE, tier: 'lazy', generate: (sr, seed) => synthAmbientDetail(sr, key, seed) }));
  }
  add(def({ key: 'music_menu', group: 'music', gain: 0.7, rate: MUSIC_RATE, loop: true, tier: 'lazy', generate: (sr, seed) => [...synthMenuMusic(sr, seed)] }));

  return m;
}

let cached: Map<SoundKey, SynthDef> | null = null;
export function getRegistry(): Map<SoundKey, SynthDef> {
  if (!cached) cached = buildRegistry();
  return cached;
}

export function asChannels(out: SynthOutput): F32[] {
  return Array.isArray(out) ? out : [out];
}
