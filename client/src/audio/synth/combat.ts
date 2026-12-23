/** Impactos de bala, golpe al cuerpo y retroalimentación de impacto (hitmarker, headshot...). */
import type { SurfaceType } from '@zf/shared/types/map';
import { type F32, addClick, addNoise, addPartials, addTone, alloc, fadeEdges, hashSeed, makeRng, normalize, softClip } from './dsp';
import { surfaceHit } from './surfaces';

export function synthImpact(sr: number, surface: SurfaceType, variant: number, seed = 0): F32 {
  const rng = makeRng(hashSeed('impact', surface, variant, seed));
  const dur = surface === 'glass' ? 0.6 : surface === 'metal' ? 0.62 : surface === 'water' ? 0.4 : surface === 'concrete' || surface === 'tile' ? 0.55 : 0.4;
  const buf = alloc(sr, dur);
  // Impacto seco más agudo que un paso.
  addClick(buf, sr, rng, 0, 0.8, 2500, 2);
  surfaceHit(buf, sr, rng, surface, 0, 1.0, 1.4);
  switch (surface) {
    case 'metal': {
      if (variant % 2 === 1) {
        // Rebote: la bala deformada sale girando y silba, con el tono cayendo al alejarse.
        const f = 2900 + rng() * 1500;
        const spin = 38 + rng() * 30;
        addTone(buf, sr, { start: 0.004, dur: 0.55, f0: f, f1: f * 0.42, gain: 0.34, decay: 0.2, attack: 0.012, vib: [spin, 0.03] });
        addTone(buf, sr, { start: 0.004, dur: 0.45, f0: f * 1.51, f1: f * 0.66, gain: 0.14, decay: 0.13, attack: 0.012, vib: [spin, 0.045] });
        addNoise(buf, sr, rng, { start: 0.004, dur: 0.4, decay: 0.12, bp: f, bpQ: 6, sweepTo: f * 0.45, gain: 0.3, attack: 0.01 });
      } else {
        // Se queda en la chapa: golpe sordo y plancha vibrando.
        addPartials(buf, sr, 0, 310 + rng() * 140, [1, 1.59, 2.14, 2.92, 4.3], 0.13, 0.4, 0.55);
        addNoise(buf, sr, rng, { start: 0, dur: 0.05, decay: 0.01, lp: 2600, hp: 200, gain: 0.7 });
      }
      break;
    }
    case 'glass': {
      // Cristales: lluvia de fragmentos.
      for (let i = 0; i < 18; i++) {
        const t = 0.005 + rng() * 0.35 * rng();
        const f = 2500 + rng() * 6500;
        addPartials(buf, sr, t, f, [1, 1.5], 0.03 + rng() * 0.05, 0.12 + rng() * 0.12, 0.2);
      }
      addNoise(buf, sr, rng, { start: 0, dur: 0.15, decay: 0.04, hp: 3500, gain: 0.5 });
      break;
    }
    case 'concrete':
    case 'tile':
      // Chasquido de piedra, polvo que sale a presión y esquirlas que caen después.
      addNoise(buf, sr, rng, { start: 0, dur: 0.05, decay: 0.009, bp: 2600, bpQ: 0.8, gain: 0.9 });
      addNoise(buf, sr, rng, { start: 0.004, dur: 0.3, decay: 0.08, hp: 1600, lp: 6500, gain: 0.3, sweepTo: 2500 });
      for (let i = 0; i < 9; i++) {
        const t = 0.05 + rng() * 0.42;
        addNoise(buf, sr, rng, { start: t, dur: 0.02, decay: 0.004, bp: 1700 + rng() * 3800, bpQ: 2.2, gain: (0.12 + rng() * 0.26) * (1 - t) });
      }
      break;
    case 'wood':
      addNoise(buf, sr, rng, { start: 0, dur: 0.12, decay: 0.03, bp: 1300, bpQ: 1.5, gain: 0.6 });
      // Astillas: fibras que parten una detrás de otra.
      for (let i = 0; i < 8; i++) {
        const t = 0.006 + rng() * rng() * 0.2;
        addNoise(buf, sr, rng, { start: t, dur: 0.016, decay: 0.003 + rng() * 0.003, bp: 1800 + rng() * 2600, bpQ: 1.8, gain: 0.3 + rng() * 0.45 });
      }
      addTone(buf, sr, { start: 0, dur: 0.12, f0: 220, f1: 140, gain: 0.5, decay: 0.04 });
      break;
    case 'gravel':
      for (let i = 0; i < 12; i++) {
        addNoise(buf, sr, rng, { start: 0.01 + rng() * 0.3, dur: 0.02, decay: 0.004, bp: 1500 + rng() * 3000, bpQ: 1.8, gain: 0.15 + rng() * 0.3 });
      }
      break;
    case 'dirt':
    case 'sand':
    case 'snow':
      addNoise(buf, sr, rng, { start: 0.005, dur: 0.25, decay: 0.09, lp: 2200, hp: 150, gain: 0.5, attack: 0.01 });
      break;
    case 'water':
      addTone(buf, sr, { start: 0.02, dur: 0.12, f0: 700, f1: 1500, gain: 0.25, decay: 0.04 });
      break;
  }
  fadeEdges(buf, sr, 0.3, 20);
  softClip(buf, 1.3);
  normalize(buf, 0.9);
  return buf;
}

/** Bala en un cuerpo con chaleco: palmada del tejido balístico, golpe sordo y fondo húmedo. */
export function synthBodyHit(sr: number, seed = 0): F32 {
  const rng = makeRng(hashSeed('body', seed));
  const buf = alloc(sr, 0.28);
  const j = 0.9 + rng() * 0.2;
  addTone(buf, sr, { start: 0, dur: 0.2, f0: 150 * j, f1: 58 * j, gain: 1.0, decay: 0.055, attack: 0.001 });
  addNoise(buf, sr, rng, { start: 0, dur: 0.12, decay: 0.03, lp: 900, hp: 80, gain: 0.8 });
  addNoise(buf, sr, rng, { start: 0, dur: 0.05, decay: 0.009, bp: 1500 * j, bpQ: 0.7, gain: 0.75 });
  addNoise(buf, sr, rng, { start: 0.012 + rng() * 0.01, dur: 0.12, decay: 0.03, bp: 520 * j, bpQ: 1.6, sweepTo: 260, gain: 0.45, attack: 0.006 });
  addClick(buf, sr, rng, 0, 0.3, 1800, 2);
  fadeEdges(buf, sr, 0.3, 15);
  softClip(buf, 1.4);
  normalize(buf, 0.9);
  return buf;
}

export function synthHitmarker(sr: number): F32 {
  const buf = alloc(sr, 0.07);
  addTone(buf, sr, { start: 0, dur: 0.035, f0: 1900, gain: 0.6, decay: 0.01, attack: 0.0005, wave: 'tri' });
  addTone(buf, sr, { start: 0.012, dur: 0.05, f0: 2700, gain: 0.45, decay: 0.012, attack: 0.0005 });
  fadeEdges(buf, sr, 0.2, 6);
  normalize(buf, 0.8);
  return buf;
}

/** Ding de headshot: campana brillante, claramente distinta del tick. */
export function synthHeadshotDing(sr: number): F32 {
  const rng = makeRng(hashSeed('ding'));
  const buf = alloc(sr, 0.55);
  addPartials(buf, sr, 0, 2093, [1, 2.0, 2.76, 4.07], 0.18, 0.7, 0.55);
  addPartials(buf, sr, 0.012, 3136, [1, 2.0], 0.1, 0.35, 0.3);
  addClick(buf, sr, rng, 0, 0.3, 4000, 1.5);
  addTone(buf, sr, { start: 0, dur: 0.05, f0: 180, f1: 90, gain: 0.3, decay: 0.02 });
  fadeEdges(buf, sr, 0.2, 25);
  normalize(buf, 0.85);
  return buf;
}

/** Confirmación de baja: golpe grave + dos notas ascendentes. */
export function synthKillConfirm(sr: number): F32 {
  const rng = makeRng(hashSeed('kill'));
  const buf = alloc(sr, 0.5);
  addTone(buf, sr, { start: 0, dur: 0.25, f0: 140, f1: 55, gain: 0.8, decay: 0.08 });
  addNoise(buf, sr, rng, { start: 0, dur: 0.06, decay: 0.015, lp: 3000, gain: 0.4 });
  addTone(buf, sr, { start: 0.05, dur: 0.18, f0: 880, gain: 0.35, decay: 0.07, wave: 'tri' });
  addTone(buf, sr, { start: 0.11, dur: 0.3, f0: 1320, gain: 0.4, decay: 0.12, wave: 'tri' });
  addTone(buf, sr, { start: 0.11, dur: 0.3, f0: 1976, gain: 0.12, decay: 0.1 });
  fadeEdges(buf, sr, 0.3, 30);
  softClip(buf, 1.2);
  normalize(buf, 0.85);
  return buf;
}

/** Impacto sobre blindaje: plancha metálica sorda. */
export function synthArmorHit(sr: number): F32 {
  const rng = makeRng(hashSeed('armor'));
  const buf = alloc(sr, 0.32);
  addClick(buf, sr, rng, 0, 0.6, 2200, 2);
  addNoise(buf, sr, rng, { start: 0, dur: 0.08, decay: 0.02, bp: 2500, bpQ: 1.0, gain: 0.7 });
  addPartials(buf, sr, 0, 1050, [1, 1.59, 2.14, 3.01], 0.07, 0.45, 0.3);
  addTone(buf, sr, { start: 0, dur: 0.12, f0: 130, f1: 80, gain: 0.5, decay: 0.04 });
  fadeEdges(buf, sr, 0.3, 20);
  normalize(buf, 0.88);
  return buf;
}
