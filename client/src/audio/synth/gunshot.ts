/** Síntesis de disparos: transitorio + cuerpo + golpe de graves + cola + clac mecánico. */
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

export interface GunshotOpts {
  variant?: number;
  suppressed?: boolean;
  distant?: boolean;
  seed?: number;
}

/** Longitud (s) de un disparo para el spec dado. */
export function gunshotDuration(spec: WeaponSoundSpec, suppressed: boolean, distant: boolean): number {
  const p = PROFILES[spec.kind];
  const tail = p.tailBase * (0.6 + clamp(spec.tail, 0, 1) * 1.4);
  if (suppressed) return 0.28 + tail * 0.2;
  if (distant) return 0.45 + tail * 2.4;
  return 0.12 + tail * 1.3;
}

export function synthGunshot(sr: number, spec: WeaponSoundSpec, opts: GunshotOpts = {}): F32 {
  const variant = opts.variant ?? 0;
  const suppressed = opts.suppressed ?? false;
  const distant = opts.distant ?? false;
  const p = PROFILES[spec.kind];
  const rng = makeRng(hashSeed('gun', spec.kind, variant, suppressed ? 1 : 0, distant ? 1 : 0, opts.seed ?? 0));
  const jitter = (a: number): number => 1 + (rng() * 2 - 1) * a;
  const pitch = clamp(spec.pitch, 0.4, 2.5) * jitter(0.035);
  const punch = clamp(spec.punch, 0, 1);
  const tailK = clamp(spec.tail, 0, 1);
  const dur = gunshotDuration(spec, suppressed, distant);
  const buf = alloc(sr, dur);
  const tailLen = p.tailBase * (0.6 + tailK * 1.4);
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
  } else if (distant) {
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
  } else {
    // 1) Transitorio: chasquido de alta frecuencia.
    addClick(buf, sr, rng, 0, p.crackGain * 1.5, p.crackHp * pitch, 2.5);
    addNoise(buf, sr, rng, { start: 0, dur: 0.02, decay: 0.004, hp: p.crackHp * pitch, gain: p.crackGain * 0.8 });
    // 2) Cuerpo: ruido filtrado explosivo.
    addNoise(buf, sr, rng, {
      start: 0, dur: p.bodyDecay * 6, decay: p.bodyDecay, lp: p.bodyLp * pitch, hp: 90, gain: p.bodyGain, attack: 0.0008,
    });
    // 3) Golpe: sine con caída de tono escalado por punch.
    addTone(buf, sr, {
      start: 0, dur: p.thumpDecay * 6, f0: p.thumpF0 * pitch, f1: p.thumpF1 * pitch,
      gain: p.thumpGain * punchGain, decay: p.thumpDecay, attack: 0.0015,
    });
    // Sub extra con punch alto.
    if (punch > 0.6) {
      addTone(buf, sr, {
        start: 0.002, dur: 0.25, f0: 70 * pitch, f1: 38 * pitch, gain: (punch - 0.5) * 1.1, decay: 0.07,
      });
    }
    // 4) Cola: ruido filtrado decreciente.
    addNoise(buf, sr, rng, {
      start: 0.012, dur: dur - 0.012, decay: tailLen * 0.35, lp: p.tailLp * pitch, hp: 120, gain: p.tailGain * (0.5 + tailK),
      attack: 0.01, sweepTo: p.tailLp * 0.35,
    });
    if (spec.kind === 'shotgun') {
      // Dispersión ancha: segundo estallido ligeramente desfasado.
      addNoise(buf, sr, rng, { start: 0.008, dur: 0.15, decay: 0.05, lp: 2000, hp: 200, gain: 0.7 });
    }
    if (p.ring) {
      addPartials(buf, sr, 0.004, p.ring * pitch, [1, 1.48, 2.1], 0.08 + tailK * 0.12, 0.12, 0.5);
    }
    if (p.slapEcho) addEchoes(buf, sr, [[p.slapEcho, 0.3], [p.slapEcho * 2.2, 0.15]]);
    if (tailK > 0.25) reverb(buf, sr, 0.35 + tailK * 0.5, 0.3 * tailK);
    // 5) Clac mecánico.
    addClick(buf, sr, rng, p.clackAt, p.clackGain * 1.3, 1400, 3);
    addTone(buf, sr, { start: p.clackAt, dur: 0.05, f0: p.clackF * jitter(0.05), gain: p.clackGain, decay: 0.01, wave: 'tri' });
    softClip(buf, p.drive);
  }

  fadeEdges(buf, sr, 0.3, 14);
  normalize(buf, 0.95);
  return buf;
}
