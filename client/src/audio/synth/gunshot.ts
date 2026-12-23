/**
 * Síntesis de disparos por capas. De cerca, cada disparo son cuatro sonidos independientes que el motor mezcla y varía por separado:
 * golpe (gas y graves), chasquido (bala supersónica y boca), mecanismo (cierre) y cola (distinta en interior y a campo abierto).
 * Con silenciador o de lejos las capas no se distinguen: van en un solo buffer.
 */
import type { WeaponSoundSpec } from '@zf/shared/types/content';
import {
  type F32,
  addClick,
  addEchoes,
  addNoise,
  addPartials,
  addTone,
  alloc,
  clamp,
  fadeEdges,
  filterInPlace,
  hashSeed,
  makeRng,
  normalize,
  reverb,
  softClip,
} from './dsp';

type Kind = WeaponSoundSpec['kind'];

interface KindProfile {
  /** Frecuencia del chasquido (hp del clic) y ganancia. */
  crackHp: number;
  crackGain: number;
  /** Cuerpo: ruido filtrado. */
  bodyLp: number;
  bodyDecay: number;
  bodyGain: number;
  /** Golpe de graves: sine con caída de tono. */
  thumpF0: number;
  thumpF1: number;
  thumpDecay: number;
  thumpGain: number;
  /** Cola. */
  tailBase: number;
  tailLp: number;
  tailGain: number;
  /** Clac mecánico (ms tras el disparo) y tono. */
  clackAt: number;
  clackF: number;
  clackGain: number;
  /** Saturación. */
  drive: number;
  /** Extras de carácter. */
  ring?: number;
  slapEcho?: number;
}

const PROFILES: Record<Kind, KindProfile> = {
  rifle: {
    crackHp: 2200, crackGain: 0.9, bodyLp: 3600, bodyDecay: 0.05, bodyGain: 1.0,
    thumpF0: 160, thumpF1: 55, thumpDecay: 0.085, thumpGain: 0.9,
    tailBase: 0.32, tailLp: 1800, tailGain: 0.35, clackAt: 0.035, clackF: 1500, clackGain: 0.22, drive: 1.7,
  },
  smg: {
    crackHp: 3200, crackGain: 0.85, bodyLp: 5200, bodyDecay: 0.03, bodyGain: 0.9,
    thumpF0: 230, thumpF1: 95, thumpDecay: 0.04, thumpGain: 0.55,
    tailBase: 0.14, tailLp: 2600, tailGain: 0.25, clackAt: 0.02, clackF: 2300, clackGain: 0.3, drive: 1.5,
  },
  sniper: {
    crackHp: 1800, crackGain: 1.1, bodyLp: 2600, bodyDecay: 0.12, bodyGain: 1.15,
    thumpF0: 105, thumpF1: 32, thumpDecay: 0.3, thumpGain: 1.2,
    tailBase: 1.15, tailLp: 1100, tailGain: 0.55, clackAt: 0.06, clackF: 900, clackGain: 0.2, drive: 2.1, ring: 2400,
  },
  shotgun: {
    crackHp: 900, crackGain: 0.8, bodyLp: 2800, bodyDecay: 0.11, bodyGain: 1.3,
    thumpF0: 125, thumpF1: 42, thumpDecay: 0.2, thumpGain: 1.15,
    tailBase: 0.6, tailLp: 1300, tailGain: 0.45, clackAt: 0.01, clackF: 700, clackGain: 0.12, drive: 2.0,
  },
  lmg: {
    crackHp: 2000, crackGain: 0.8, bodyLp: 3200, bodyDecay: 0.065, bodyGain: 1.1,
    thumpF0: 140, thumpF1: 62, thumpDecay: 0.075, thumpGain: 1.0,
    tailBase: 0.3, tailLp: 1500, tailGain: 0.3, clackAt: 0.03, clackF: 1100, clackGain: 0.32, drive: 1.9, ring: 1700,
  },
  pistol: {
    crackHp: 2800, crackGain: 0.85, bodyLp: 4400, bodyDecay: 0.04, bodyGain: 0.85,
    thumpF0: 210, thumpF1: 90, thumpDecay: 0.05, thumpGain: 0.5,
    tailBase: 0.2, tailLp: 2200, tailGain: 0.3, clackAt: 0.045, clackF: 2600, clackGain: 0.28, drive: 1.4, slapEcho: 0.045,
  },
  magnum: {
    crackHp: 1600, crackGain: 1.0, bodyLp: 3000, bodyDecay: 0.09, bodyGain: 1.15,
    thumpF0: 120, thumpF1: 44, thumpDecay: 0.18, thumpGain: 1.1,
    tailBase: 0.55, tailLp: 1400, tailGain: 0.5, clackAt: 0.05, clackF: 1000, clackGain: 0.15, drive: 2.0, ring: 2000, slapEcho: 0.07,
  },
};

/** Capas de un disparo cercano. */
export const SHOT_LAYERS = ['punch', 'crack', 'mech', 'tail_in', 'tail_out'] as const;
export type ShotLayer = (typeof SHOT_LAYERS)[number];

export interface LayerOpts {
  variant?: number;
  seed?: number;
  /** Cerrojo manual: el ciclo se oye aparte, después del disparo. */
  bolt?: boolean;
}

export interface GunshotOpts {
  variant?: number;
  suppressed?: boolean;
  seed?: number;
}

const tailSeconds = (spec: WeaponSoundSpec): number => PROFILES[spec.kind].tailBase * (0.6 + clamp(spec.tail, 0, 1) * 1.4);

/** Longitud (s) de una capa. */
export function layerDuration(spec: WeaponSoundSpec, layer: ShotLayer, bolt = false): number {
  const p = PROFILES[spec.kind];
  const tail = tailSeconds(spec);
  switch (layer) {
    case 'punch': return clamp(Math.max(p.bodyDecay, p.thumpDecay) * 5, 0.2, 0.7);
    case 'crack': return 0.09;
    case 'mech': return bolt ? 0.95 : 0.2;
    case 'tail_in': return clamp(0.32 + tail * 0.45, 0.35, 0.9);
    case 'tail_out': return clamp(0.9 + tail * 1.3, 1, 2.6);
  }
}

/** Golpe metálico del cierre: chasquido, cuerpo corto y armónicos de acero. */
function clack(buf: F32, sr: number, rng: () => number, t: number, f: number, gain: number): void {
  addClick(buf, sr, rng, t, gain, 1600, 3);
  addNoise(buf, sr, rng, { start: t, dur: 0.03, decay: 0.006, bp: f * 1.9, bpQ: 1.4, gain: gain * 0.7 });
  addTone(buf, sr, { start: t, dur: 0.05, f0: f * 0.32, f1: f * 0.2, gain: gain * 0.45, decay: 0.012 });
  addPartials(buf, sr, t, f, [1, 2.32, 3.87], 0.016, gain * 0.35, 0.09);
}

/** Una capa del disparo, normalizada; el equilibrio entre capas lo pone `layerGain`. */
export function synthShotLayer(sr: number, spec: WeaponSoundSpec, layer: ShotLayer, opts: LayerOpts = {}): F32 {
  const p = PROFILES[spec.kind];
  const rng = makeRng(hashSeed('gun', spec.kind, layer, opts.variant ?? 0, opts.seed ?? 0));
  const jitter = (a: number): number => 1 + (rng() * 2 - 1) * a;
  const pitch = clamp(spec.pitch, 0.4, 2.5) * jitter(0.03);
  const punch = clamp(spec.punch, 0, 1);
  const dur = layerDuration(spec, layer, opts.bolt);
  const buf = alloc(sr, dur);

  switch (layer) {
    case 'punch': {
      // Presión del gas: ataque instantáneo y caída de graves.
      addNoise(buf, sr, rng, { start: 0, dur: p.bodyDecay * 6, decay: p.bodyDecay * jitter(0.12), lp: p.bodyLp * pitch, hp: 70, gain: p.bodyGain, attack: 0.0006 });
      addTone(buf, sr, { start: 0, dur: p.thumpDecay * 5, f0: p.thumpF0 * pitch * 1.25, f1: p.thumpF1 * pitch, gain: p.thumpGain * (0.6 + punch * 0.95), decay: p.thumpDecay, attack: 0.0012 });
      addTone(buf, sr, { start: 0.002, dur: 0.28, f0: 72 * pitch, f1: 36 * pitch, gain: 0.25 + punch * 0.6, decay: 0.05 + punch * 0.035 });
      if (spec.kind === 'shotgun') addNoise(buf, sr, rng, { start: 0.007, dur: 0.16, decay: 0.05, lp: 2000, hp: 180, gain: 0.7 });
      softClip(buf, p.drive);
      break;
    }
    case 'crack': {
      // Onda en N de la bala supersónica: un ciclo brusco y su estela brillante.
      const n = Math.max(6, Math.round(sr * 0.00055 * jitter(0.15)));
      for (let i = 0; i < n && i < buf.length; i++) buf[i] = (1 - (2 * i) / (n - 1)) * 1.1;
      addClick(buf, sr, rng, 0, p.crackGain * 1.3, p.crackHp * pitch, 2);
      addNoise(buf, sr, rng, { start: 0, dur: 0.03, decay: 0.005 * jitter(0.2), hp: p.crackHp * pitch, gain: p.crackGain });
      addNoise(buf, sr, rng, { start: 0.0015, dur: 0.085, decay: 0.018, hp: p.crackHp * 0.8, lp: 9500, gain: p.crackGain * 0.3, sweepTo: 4000 });
      break;
    }
    case 'mech': {
      const f = p.clackF * jitter(0.05);
      const g = 0.9;
      if (opts.bolt) {
        // Cerrojo manual: levantar, atrás (sale la vaina), adelante, cerrar.
        clack(buf, sr, rng, 0.3, f * 1.5, g * 0.6);
        addNoise(buf, sr, rng, { start: 0.33, dur: 0.12, decay: 0.07, bp: 2300, bpQ: 1.6, sweepTo: 3000, gain: 0.3, attack: 0.015 });
        clack(buf, sr, rng, 0.45, f * 1.1, g);
        addNoise(buf, sr, rng, { start: 0.6, dur: 0.1, decay: 0.06, bp: 2800, bpQ: 1.6, sweepTo: 2000, gain: 0.3, attack: 0.012 });
        clack(buf, sr, rng, 0.7, f, g);
        clack(buf, sr, rng, 0.8, f * 1.7, g * 0.55);
      } else {
        // Retroceso del cierre, muelle y golpe de cierre en batería.
        clack(buf, sr, rng, p.clackAt * 0.35, f * 1.25, g * 0.75);
        addNoise(buf, sr, rng, { start: p.clackAt * 0.5, dur: 0.05, decay: 0.02, bp: 3400, bpQ: 3, gain: 0.16, attack: 0.006 });
        clack(buf, sr, rng, p.clackAt * 0.35 + 0.034 + rng() * 0.006, f, g);
        if (p.ring) addPartials(buf, sr, 0.03, p.ring * pitch, [1, 1.48], 0.03, 0.12, 0.12);
      }
      break;
    }
    case 'tail_in': {
      // Interior: rebotes a pocos milisegundos en paredes duras, denso, corto y metálico.
      addNoise(buf, sr, rng, { start: 0.003, dur: 0.05, decay: 0.014, lp: 4200 * pitch, hp: 160, gain: 0.8 });
      const taps: [number, number][] = [];
      for (let i = 0, t = 0.007; i < 7; i++, t += 0.005 + rng() * 0.011) taps.push([t, 0.72 * 0.8 ** i]);
      addEchoes(buf, sr, taps);
      reverb(buf, sr, 0.42, 1.5, 0.22);
      addPartials(buf, sr, 0.008, (520 + rng() * 160) * pitch, [1, 1.62, 2.71], dur * 0.16, 0.05, dur * 0.8);
      filterInPlace(buf, 'hp', 140, 0.7071, sr);
      break;
    }
    case 'tail_out': {
      // Exterior: trueno que se aleja y se apaga, con ecos sueltos de fachadas y laderas.
      const rumble = dur - 0.01;
      addNoise(buf, sr, rng, { start: 0.01, dur: rumble, decay: dur * 0.2, lp: p.tailLp * 1.3 * pitch, hp: 90, gain: 0.55, attack: 0.02, sweepTo: 320 });
      for (let i = 0, t = 0.09 + rng() * 0.05; i < 6 && t < dur - 0.2; i++, t += 0.1 + rng() * (0.12 + i * 0.05)) {
        const far = t / dur;
        addNoise(buf, sr, rng, { start: t, dur: 0.22, decay: 0.035 + far * 0.06, lp: (p.tailLp * 1.6) * (1 - far * 0.7), hp: 110, gain: 0.5 * (1 - far) ** 1.4, attack: 0.004 + far * 0.02 });
      }
      break;
    }
  }
  fadeEdges(buf, sr, layer === 'crack' || layer === 'punch' ? 0 : 0.3, layer.startsWith('tail') ? 60 : 10);
  normalize(buf, 0.95);
  return buf;
}

/** Equilibrio de cada capa en la mezcla de cerca. */
export function layerGain(spec: WeaponSoundSpec, layer: ShotLayer): number {
  const p = PROFILES[spec.kind];
  switch (layer) {
    case 'punch': return 0.8;
    case 'crack': return 0.38 * p.crackGain;
    case 'mech': return 0.3 + p.clackGain * 0.45;
    case 'tail_in': return 0.3 + p.tailGain * 0.35;
    case 'tail_out': return 0.2 + p.tailGain * 0.5;
  }
}

/** Longitud (s) de un disparo con silenciador o lejano. */
export function gunshotDuration(spec: WeaponSoundSpec, suppressed: boolean): number {
  const tail = tailSeconds(spec);
  return suppressed ? 0.28 + tail * 0.2 : 0.45 + tail * 2.4;
}

/** Disparo en un solo buffer: con silenciador, o lejano (solo queda el grave con sus ecos). */
export function synthGunshot(sr: number, spec: WeaponSoundSpec, opts: GunshotOpts = {}): F32 {
  const variant = opts.variant ?? 0;
  const suppressed = opts.suppressed ?? false;
  const p = PROFILES[spec.kind];
  const rng = makeRng(hashSeed('gun', spec.kind, variant, suppressed ? 1 : 0, suppressed ? 0 : 1, opts.seed ?? 0));
  const jitter = (a: number): number => 1 + (rng() * 2 - 1) * a;
  const pitch = clamp(spec.pitch, 0.4, 2.5) * jitter(0.035);
  const punch = clamp(spec.punch, 0, 1);
  const tailK = clamp(spec.tail, 0, 1);
  const dur = gunshotDuration(spec, suppressed);
  const buf = alloc(sr, dur);
  const tailLen = tailSeconds(spec);
  const punchGain = 0.55 + punch * 0.9;

  if (suppressed) {
    // Amortiguado: "thump" sordo + soplido de gas + mecanismo audible.
    addTone(buf, sr, {
      start: 0, dur: 0.14, f0: p.thumpF0 * 0.6 * pitch, f1: p.thumpF1 * 0.8 * pitch,
      gain: p.thumpGain * punchGain * 0.55, decay: p.thumpDecay * 0.7, attack: 0.003,
    });
    addNoise(buf, sr, rng, {
      start: 0, dur: 0.12, decay: 0.03, lp: 1100 * pitch, hp: 120, gain: p.bodyGain * 0.9, attack: 0.002,
    });
    addNoise(buf, sr, rng, {
      start: 0.01, dur: 0.2 + tailLen * 0.1, decay: 0.07 + tailLen * 0.04, bp: 600 * pitch, bpQ: 0.8, gain: 0.25,
    });
    // Mecanismo: la acción es lo más audible.
    addClick(buf, sr, rng, p.clackAt * 0.6, p.clackGain * 1.8, 1800, 3);
    addTone(buf, sr, { start: p.clackAt * 0.6, dur: 0.05, f0: p.clackF * 0.9, gain: p.clackGain * 1.2, decay: 0.012, wave: 'tri' });
    addClick(buf, sr, rng, p.clackAt * 0.6 + 0.045, p.clackGain * 1.1, 1200, 3);
    filterInPlace(buf, 'lp', 3200, 0.7071, sr);
    softClip(buf, 1.2);
  } else {
    // Lejano: sin clic, grave, cola larga con rebotes.
    addTone(buf, sr, {
      start: 0.0, dur: 0.5, f0: p.thumpF0 * 0.7 * pitch, f1: p.thumpF1 * 0.8 * pitch,
      gain: p.thumpGain * punchGain, decay: p.thumpDecay * 1.8, attack: 0.012,
    });
    addNoise(buf, sr, rng, {
      start: 0, dur: 0.4, decay: p.bodyDecay * 2.2, lp: 1000 * pitch, hp: 60, gain: p.bodyGain, attack: 0.008,
    });
    addNoise(buf, sr, rng, {
      start: 0.02, dur: dur - 0.02, decay: 0.2 + tailLen * 0.7, lp: 700, hp: 50, gain: 0.5 * (0.5 + tailK), attack: 0.05,
    });
    addEchoes(buf, sr, [[0.17, 0.4], [0.33, 0.25], [0.55, 0.14]]);
    filterInPlace(buf, 'lp', 1100, 0.7071, sr);
    filterInPlace(buf, 'lp', 1400, 0.7071, sr);
    softClip(buf, 1.3);
  }

  fadeEdges(buf, sr, 0.3, 14);
  normalize(buf, 0.95);
  return buf;
}
