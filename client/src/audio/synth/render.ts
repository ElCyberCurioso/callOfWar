/** Encargos de síntesis: datos planos que se pueden generar aquí mismo o en el hilo aparte (`synthWorker.ts`). */
import type { WeaponSoundSpec } from '@zf/shared/types/content';
import type { SoundKey } from '../soundKeys';
import { type F32, hashSeed } from './dsp';
import { synthGunshot, synthShotLayer, type ShotLayer } from './gunshot';
import { synthImpulse, type Space } from './impulse';
import { SFX_RATE, asChannels, getRegistry } from './registry';

/** 's' con silenciador, 'd' lejano; el resto, capas de un disparo cercano. */
export type ShotPart = ShotLayer | 's' | 'd';
const TAIL_RATE = 22050;

export type SynthJob =
  | { kind: 'key'; key: string; variant: number; seed: number }
  | { kind: 'shot'; weaponId: string; spec: WeaponSoundSpec; what: ShotPart; variant: number; seed: number; bolt: boolean }
  | { kind: 'impulse'; space: Space; rate: number; seed: number };

export interface Rendered {
  rate: number;
  chs: F32[];
}

/** Nombre único del resultado (clave de la caché del motor). */
export function jobId(j: SynthJob): string {
  switch (j.kind) {
    case 'key': return j.variant === 0 ? j.key : `${j.key}#${j.variant}`;
    case 'shot': return `shot:${j.weaponId}:${j.what}${j.bolt ? 'b' : ''}:${j.variant}`;
    case 'impulse': return `impulse:${j.space}`;
  }
}

export function renderJob(j: SynthJob): Rendered | null {
  switch (j.kind) {
    case 'key': {
      const def = getRegistry().get(j.key as SoundKey);
      if (!def) return null;
      return { rate: def.rate, chs: asChannels(def.generate(def.rate, j.variant === 0 ? hashSeed(j.key, j.seed) : hashSeed(j.key, j.seed, j.variant))) };
    }
    case 'shot': {
      const seed = hashSeed(j.weaponId, j.seed);
      if (j.what === 's' || j.what === 'd') {
        const rate = j.what === 'd' ? TAIL_RATE : SFX_RATE;
        return { rate, chs: [synthGunshot(rate, j.spec, { variant: j.variant, suppressed: j.what === 's', seed })] };
      }
      const rate = j.what === 'tail_in' || j.what === 'tail_out' ? TAIL_RATE : SFX_RATE;
      return { rate, chs: [synthShotLayer(rate, j.spec, j.what, { variant: j.variant, seed, bolt: j.bolt })] };
    }
    case 'impulse':
      return { rate: j.rate, chs: synthImpulse(j.rate, j.space, j.seed) };
  }
}
