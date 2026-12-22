/** Impactos de bala, golpe al cuerpo y retroalimentación de impacto (hitmarker, headshot...). */
import type { SurfaceType } from '@zf/shared/types/map';
import { type F32, addClick, addNoise, addPartials, addTone, alloc, fadeEdges, hashSeed, makeRng, normalize, softClip } from './dsp';
import { surfaceHit } from './surfaces';

export function synthImpact(sr: number, surface: SurfaceType, variant: number, seed = 0): F32 {
  const rng = makeRng(hashSeed('impact', surface, variant, seed));
  const dur = surface === 'glass' ? 0.6 : surface === 'metal' ? 0.5 : surface === 'water' ? 0.4 : 0.3;
  const buf = alloc(sr, dur);
  // Impacto seco más agudo que un paso.
  addClick(buf, sr, rng, 0, 0.8, 2500, 2);
  surfaceHit(buf, sr, rng, surface, 0, 1.0, 1.4);
  switch (surface) {
    case 'metal': {
      // Rebote: "zing" descendente.
      const f = 3600 + rng() * 1200;
      addTone(buf, sr, { start: 0.002, dur: 0.35, f0: f, f1: f * 0.45, gain: 0.35, decay: 0.12, attack: 0.001 });
      addTone(buf, sr, { start: 0.004, dur: 0.25, f0: f * 1.5, f1: f * 0.7, gain: 0.15, decay: 0.07 });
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
      for (let i = 0; i < 3; i++) {
        addClick(buf, sr, rng, 0.01 + rng() * 0.12, 0.2 + rng() * 0.2, 3000 + rng() * 3000, 2);
      }
      addNoise(buf, sr, rng, { start: 0.005, dur: 0.2, decay: 0.07, hp: 1800, lp: 6000, gain: 0.3 });
      break;
    case 'wood':
      addNoise(buf, sr, rng, { start: 0, dur: 0.12, decay: 0.03, bp: 1300, bpQ: 1.5, gain: 0.6 });
      addTone(buf, sr, { start: 0, dur: 0.12, f0: 220, f1: 140, gain: 0.5, decay: 0.04 });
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

/** Golpe de bala en carne: thud húmedo. */
export function synthBodyHit(sr: number, seed = 0): F32 {
  const rng = makeRng(hashSeed('body', seed));
  const buf = alloc(sr, 0.28);
  addTone(buf, sr, { start: 0, dur: 0.2, f0: 150, f1: 58, gain: 1.0, decay: 0.06, attack: 0.001 });
  addNoise(buf, sr, rng, { start: 0, dur: 0.12, decay: 0.03, lp: 900, hp: 80, gain: 0.8 });
  addNoise(buf, sr, rng, { start: 0.0, dur: 0.1, decay: 0.02, bp: 2200, bpQ: 0.8, gain: 0.3 });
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
