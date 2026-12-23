/** Modelo acústico por superficie, compartido por pasos, impactos y rebotes de granada. */
import type { SurfaceType } from '@zf/shared/types/map';
import { type Rng, addNoise, addPartials, addTone, noise } from './dsp';

interface SurfaceModel {
  lp: number;
  hp: number;
  decay: number;
  thumpF: number;
  thumpDecay: number;
  thumpGain: number;
  ring: readonly number[];
  ringBase: number;
  ringDecay: number;
  ringGain: number;
  grit: number;
  gritHp: number;
  gritLp: number;
  gritGain: number;
}

export const SURFACE_MODELS: Record<Exclude<SurfaceType, 'water'>, SurfaceModel> = {
  metal: {
    lp: 5200, hp: 500, decay: 0.016, thumpF: 150, thumpDecay: 0.03, thumpGain: 0.3,
    ring: [1, 2.76, 5.4, 8.9], ringBase: 640, ringDecay: 0.11, ringGain: 0.55, grit: 0, gritHp: 0, gritLp: 0, gritGain: 0,
  },
  concrete: {
    lp: 2800, hp: 180, decay: 0.03, thumpF: 100, thumpDecay: 0.05, thumpGain: 0.65,
    ring: [], ringBase: 0, ringDecay: 0, ringGain: 0, grit: 4, gritHp: 1500, gritLp: 5000, gritGain: 0.25,
  },
  dirt: {
    lp: 1000, hp: 70, decay: 0.065, thumpF: 75, thumpDecay: 0.09, thumpGain: 0.7,
    ring: [], ringBase: 0, ringDecay: 0, ringGain: 0, grit: 7, gritHp: 300, gritLp: 1800, gritGain: 0.22,
  },
  gravel: {
    lp: 4200, hp: 420, decay: 0.05, thumpF: 85, thumpDecay: 0.05, thumpGain: 0.4,
    ring: [], ringBase: 0, ringDecay: 0, ringGain: 0, grit: 18, gritHp: 1100, gritLp: 6500, gritGain: 0.42,
  },
  wood: {
    lp: 1900, hp: 140, decay: 0.032, thumpF: 165, thumpDecay: 0.065, thumpGain: 0.75,
    ring: [1, 1.7], ringBase: 330, ringDecay: 0.09, ringGain: 0.5, grit: 1, gritHp: 800, gritLp: 3000, gritGain: 0.15,
  },
  snow: {
    lp: 6500, hp: 2200, decay: 0.07, thumpF: 60, thumpDecay: 0.06, thumpGain: 0.25,
    ring: [], ringBase: 0, ringDecay: 0, ringGain: 0, grit: 16, gritHp: 3000, gritLp: 8500, gritGain: 0.2,
  },
  glass: {
    lp: 9500, hp: 3000, decay: 0.02, thumpF: 220, thumpDecay: 0.02, thumpGain: 0.12,
    ring: [1, 1.57, 2.38], ringBase: 2600, ringDecay: 0.1, ringGain: 0.4, grit: 6, gritHp: 4000, gritLp: 10000, gritGain: 0.2,
  },
  sand: {
    lp: 3400, hp: 700, decay: 0.12, thumpF: 55, thumpDecay: 0.08, thumpGain: 0.4,
    ring: [], ringBase: 0, ringDecay: 0, ringGain: 0, grit: 11, gritHp: 1200, gritLp: 4500, gritGain: 0.14,
  },
  tile: {
    lp: 5600, hp: 700, decay: 0.014, thumpF: 130, thumpDecay: 0.035, thumpGain: 0.4,
    ring: [1, 1.68], ringBase: 1850, ringDecay: 0.055, ringGain: 0.32, grit: 0, gritHp: 0, gritLp: 0, gritGain: 0,
  },
};

/** Chapoteo: ruido que barre hacia arriba + burbujas ascendentes. */
function splash(buf: Float32Array, sr: number, rng: Rng, t0: number, amp: number, energy: number): void {
  addNoise(buf, sr, rng, {
    start: t0, dur: 0.12 + energy * 0.2, decay: 0.05 + energy * 0.08, bp: 500, bpQ: 0.9, sweepTo: 2200, gain: amp, attack: 0.004,
  });
  addNoise(buf, sr, rng, { start: t0, dur: 0.08, decay: 0.02, hp: 3000, gain: amp * 0.25 });
  const bubbles = 2 + Math.round(energy * 3);
  for (let i = 0; i < bubbles; i++) {
    const bt = t0 + 0.02 + rng() * (0.08 + energy * 0.12);
    const f = 500 + rng() * 900;
    addTone(buf, sr, { start: bt, dur: 0.05, f0: f, f1: f * 1.9, gain: amp * (0.15 + rng() * 0.15), decay: 0.02, attack: 0.002 });
  }
  addTone(buf, sr, { start: t0, dur: 0.1, f0: 140, f1: 80, gain: amp * 0.35, decay: 0.04 });
}

/**
 * Golpe sobre superficie. `energy` ~ 0.5 (paso) .. 1.5 (impacto fuerte). `amp` ganancia global.
 */
export function surfaceHit(buf: Float32Array, sr: number, rng: Rng, surface: SurfaceType, t0: number, amp: number, energy = 1): void {
  if (surface === 'water') {
    splash(buf, sr, rng, t0, amp, energy);
    return;
  }
  const m = SURFACE_MODELS[surface];
  const j = 0.92 + rng() * 0.16;
  addNoise(buf, sr, rng, {
    start: t0, dur: m.decay * 7, decay: m.decay * (0.8 + energy * 0.25), lp: m.lp * j, hp: m.hp, gain: amp * (0.7 + energy * 0.3),
    attack: surface === 'sand' || surface === 'snow' ? 0.012 : 0.0006,
  });
  if (m.thumpGain > 0) {
    addTone(buf, sr, {
      start: t0, dur: m.thumpDecay * 6, f0: m.thumpF * j * 1.3, f1: m.thumpF * j * 0.75,
      gain: amp * m.thumpGain * energy, decay: m.thumpDecay, attack: 0.001,
    });
  }
  if (m.ring.length > 0) {
    addPartials(buf, sr, t0, m.ringBase * j, m.ring, m.ringDecay * (0.8 + energy * 0.3), amp * m.ringGain * energy);
  }
  for (let g = 0; g < m.grit; g++) {
    const gt = t0 + rng() * m.decay * 4 + (surface === 'snow' || surface === 'sand' || surface === 'gravel' ? rng() * 0.07 : 0);
    const gdur = 0.004 + rng() * 0.01;
    addNoise(buf, sr, rng, {
      start: gt, dur: gdur * 4, decay: gdur, hp: m.gritHp * (0.8 + rng() * 0.5), lp: m.gritLp, gain: amp * m.gritGain * (0.4 + rng() * 0.6),
    });
  }
  // Pequeño clic de contacto.
  if (surface !== 'sand' && surface !== 'snow') {
    const k = Math.round(t0 * sr);
    if (k < buf.length) buf[k] = (buf[k] ?? 0) + noise(rng) * amp * 0.3;
  }
}
