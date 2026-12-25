/**
 * Qué grabación corresponde a cada sonido del juego. Los nombres son los de docs/AUDIO_ELEVENLABS.md; las que existen, y de dónde
 * salen, están en `samples.generated.ts` y docs/AUDIO_CC0.md. Si una falta o no carga, suena la síntesis.
 */
import type { WeaponSoundSpec } from '@zf/shared/types/content';
import type { SurfaceType } from '@zf/shared/types/map';
import { slideFamilyOf } from './soundKeys';

type Kind = WeaponSoundSpec['kind'];

/** Claves emparentadas que comparten grabación. */
const SHARED: Readonly<Record<string, string>> = {
  ads_in: 'ads_move',
  ads_out: 'ads_move',
  mantle_cloth: 'mantle',
  mantle_metal: 'mantle',
  explosion_stun: 'explosion_flash',
  ui_armor_hit: 'armor_hit',
  thunder_1: 'thunder',
  thunder_2: 'thunder',
};

/** Grabación de una clave de sonido. Las variantes numeradas de pasos e impactos son tomas de la misma. */
export function sampleOfKey(key: string): string {
  const shared = SHARED[key];
  if (shared) return shared;
  if (key.startsWith('grenade_bounce_')) return `grenade_bounce_${slideFamilyOf(key.slice(15) as SurfaceType)}`;
  return key.replace(/^((?:step|sprint|impact)_[a-z]+)_\d$/, '$1');
}

/** Corrección de volumen para que una grabación, normalizada a tope, se oiga como la síntesis a la que sustituye. */
const SAMPLE_GAIN: Readonly<Record<string, number>> = {
  grenade_bounce_hard: 0.85,
  grenade_bounce_metal: 1.2,
  grenade_bounce_wood: 1.75,
  grenade_bounce_soft: 0.6,
  impact_metal: 1.5,
  melee_hit: 1.15,
};
export const sampleGain = (name: string): number => SAMPLE_GAIN[name] ?? 1;

/** Las tomas de interior, con silenciador y lejanas se comparten entre familias de sonido parecido. */
const GROUP: Record<Kind, 'rifle' | 'light' | 'heavy'> = {
  rifle: 'rifle', lmg: 'rifle', smg: 'light', pistol: 'light', sniper: 'heavy', shotgun: 'heavy', magnum: 'heavy',
};
const KINDS = Object.keys(GROUP) as Kind[];

export type ShotTake = 'out' | 'in' | 'suppressed' | 'distant' | 'cycle';

export function shotSample(kind: Kind, take: ShotTake, bolt = false): string {
  switch (take) {
    case 'out': return `${kind}_shot`;
    case 'in': return `${GROUP[kind]}_shot_indoor`;
    case 'cycle': return bolt ? 'bolt_cycle_manual' : 'bolt_cycle_auto';
    default: return `${GROUP[kind]}_${take}`;
  }
}

export const SHOT_SAMPLES: readonly string[] = [
  ...KINDS.flatMap((k) => (['out', 'in', 'suppressed', 'distant'] as const).map((t) => shotSample(k, t))),
  shotSample('rifle', 'cycle'),
  shotSample('rifle', 'cycle', true),
];

const NEAR_GAIN: Record<Kind, number> = { rifle: 0.9, smg: 0.85, sniper: 1, shotgun: 0.95, lmg: 0.95, pistol: 0.8, magnum: 0.95 };
const GROUP_GAIN = { rifle: { suppressed: 0.8, distant: 1 }, light: { suppressed: 0.7, distant: 0.8 }, heavy: { suppressed: 0.85, distant: 1 } } as const;

/**
 * Las tomas exteriores están grabadas en campo abierto: traen el estallido, pero ni eco ni apenas graves. Debajo siguen sonando la
 * cola de la síntesis y su golpe grave, a esta parte de su volumen. Con tomas que ya traigan eco, sobrarían.
 */
export const SHOT_PUNCH_UNDER = 0.75;

/** Volumen de partida de cada toma; hay que ajustarlo de oído con las grabaciones. */
export function shotSampleGain(kind: Kind, take: ShotTake, bolt = false): number {
  switch (take) {
    case 'out': case 'in': return NEAR_GAIN[kind];
    case 'cycle': return bolt ? 0.45 : 0.4;
    default: return GROUP_GAIN[GROUP[kind]][take];
  }
}

/** Tono medio de las armas de cada familia: la que lo tiene suena como se grabó, y las demás, algo más graves o agudas. */
const KIND_PITCH: Record<Kind, number> = { rifle: 0.95, smg: 1.1, sniper: 0.85, shotgun: 0.95, lmg: 0.82, pistol: 1.2, magnum: 0.8 };
export const samplePitch = (spec: WeaponSoundSpec): number => spec.pitch / KIND_PITCH[spec.kind];

/** Dónde se separan el golpe y la cola de un disparo, y lo que dura el fundido entre los dos (s). */
export const SHOT_CUT_SEC = 0.18;
const SHOT_FADE_SEC = 0.02;

/**
 * Parte una toma en golpe y cola para poder apagar la cola en ráfagas. La cola empieza en `SHOT_CUT_SEC` y los fundidos son
 * complementarios: sonando seguidos, el resultado es la toma original.
 */
export function splitShot(src: Float32Array, rate: number): { body: Float32Array; tail: Float32Array | null } {
  const cut = Math.round(SHOT_CUT_SEC * rate);
  const fade = Math.max(1, Math.round(SHOT_FADE_SEC * rate));
  if (src.length <= cut + fade) return { body: src.slice(), tail: null };
  const body = src.slice(0, cut + fade);
  const tail = src.slice(cut);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    body[cut + i] = (body[cut + i] ?? 0) * (1 - k);
    tail[i] = (tail[i] ?? 0) * k;
  }
  return { body, tail };
}
