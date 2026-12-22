/** Pasos, saltos, aterrizajes, deslizamientos y trepado. */
import type { SurfaceType } from '@zf/shared/types/map';
import type { SlideFamily } from '../soundKeys';
import { type F32, addClick, addNoise, addPartials, addTone, alloc, fadeEdges, hashSeed, makeRng, normalize, softClip } from './dsp';
import { surfaceHit } from './surfaces';

export function synthFootstep(sr: number, surface: SurfaceType, variant: number, sprint: boolean, seed = 0): F32 {
  const rng = makeRng(hashSeed('step', surface, variant, sprint ? 1 : 0, seed));
  const dur = surface === 'water' ? 0.55 : surface === 'sand' || surface === 'snow' ? 0.34 : 0.28;
  const buf = alloc(sr, dur * (sprint ? 1.15 : 1));
  const energy = sprint ? 1.25 : 0.8;
  const heel = 1 + (rng() - 0.5) * 0.2;
  // Talón
  surfaceHit(buf, sr, rng, surface, 0, 0.9 * heel, energy);
  // Puntera: más suave y un poco después
  const gap = (sprint ? 0.05 : 0.07) + rng() * 0.01;
  surfaceHit(buf, sr, rng, surface, gap, 0.38, energy * 0.6);
  if (sprint) {
    // Más peso: golpe grave y roce de tela/equipo.
    addTone(buf, sr, { start: 0, dur: 0.12, f0: 95, f1: 55, gain: 0.35, decay: 0.05 });
    addNoise(buf, sr, rng, { start: 0.0, dur: 0.1, decay: 0.03, bp: 1500, bpQ: 0.7, gain: 0.12 });
  }
  fadeEdges(buf, sr, 0.3, 10);
  softClip(buf, sprint ? 1.4 : 1.1);
  normalize(buf, 0.9);
  return buf;
}

export function synthJump(sr: number, seed = 0): F32 {
  const rng = makeRng(hashSeed('jump', seed));
  const buf = alloc(sr, 0.3);
  addNoise(buf, sr, rng, { start: 0, dur: 0.22, decay: 0.07, bp: 900, bpQ: 0.6, sweepTo: 1700, gain: 0.5, attack: 0.02 });
  addTone(buf, sr, { start: 0, dur: 0.1, f0: 130, f1: 80, gain: 0.55, decay: 0.04 });
  addClick(buf, sr, rng, 0.0, 0.2, 2500, 2);
  addPartials(buf, sr, 0.02, 3200, [1, 1.9], 0.012, 0.05, 0.05);
  fadeEdges(buf, sr, 1, 20);
  normalize(buf, 0.85);
  return buf;
}

export function synthLand(sr: number, hard: boolean, seed = 0): F32 {
  const rng = makeRng(hashSeed('land', hard ? 1 : 0, seed));
  const buf = alloc(sr, hard ? 0.55 : 0.32);
  if (hard) {
    surfaceHit(buf, sr, rng, 'concrete', 0, 1.0, 1.5);
    addTone(buf, sr, { start: 0, dur: 0.35, f0: 85, f1: 38, gain: 1.0, decay: 0.12 });
    addNoise(buf, sr, rng, { start: 0.0, dur: 0.18, decay: 0.05, bp: 1800, bpQ: 0.6, gain: 0.35 });
    // Equipo que tintinea tras el golpe.
    for (let i = 0; i < 4; i++) {
      addClick(buf, sr, rng, 0.04 + rng() * 0.18, 0.12 + rng() * 0.1, 2500 + rng() * 2500, 2);
    }
    softClip(buf, 1.6);
  } else {
    addTone(buf, sr, { start: 0, dur: 0.14, f0: 100, f1: 60, gain: 0.7, decay: 0.05 });
    addNoise(buf, sr, rng, { start: 0, dur: 0.16, decay: 0.05, lp: 1400, hp: 120, gain: 0.55 });
    addNoise(buf, sr, rng, { start: 0.01, dur: 0.12, decay: 0.04, bp: 1600, bpQ: 0.6, gain: 0.2 });
  }
  fadeEdges(buf, sr, 0.5, 20);
  normalize(buf, 0.9);
  return buf;
}

export function synthSlide(sr: number, family: SlideFamily, seed = 0): F32 {
  const rng = makeRng(hashSeed('slide', family, seed));
  const dur = 0.75;
  const buf = alloc(sr, dur);
  switch (family) {
    case 'hard':
      addNoise(buf, sr, rng, { start: 0, dur, decay: 0.5, bp: 2000, bpQ: 0.7, sweepTo: 1100, gain: 0.8, attack: 0.04 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.3, decay: 0.12, lp: 900, gain: 0.5, attack: 0.02 });
      break;
    case 'soft':
      addNoise(buf, sr, rng, { start: 0, dur, decay: 0.45, lp: 1600, hp: 200, sweepTo: 600, gain: 0.9, attack: 0.08 });
      addNoise(buf, sr, rng, { start: 0.05, dur: 0.5, decay: 0.25, bp: 3500, bpQ: 0.5, gain: 0.15, attack: 0.1 });
      break;
    case 'metal': {
      addNoise(buf, sr, rng, { start: 0, dur, decay: 0.5, bp: 2800, bpQ: 2.0, sweepTo: 1700, gain: 0.7, attack: 0.03 });
      addPartials(buf, sr, 0.02, 1150, [1, 1.51, 2.3], 0.25, 0.1, 0.7);
      addNoise(buf, sr, rng, { start: 0, dur: 0.25, decay: 0.1, lp: 800, gain: 0.4 });
      break;
    }
    case 'wood':
      addNoise(buf, sr, rng, { start: 0, dur, decay: 0.45, bp: 700, bpQ: 0.8, sweepTo: 400, gain: 0.9, attack: 0.04 });
      addNoise(buf, sr, rng, { start: 0.08, dur: 0.5, decay: 0.2, bp: 1900, bpQ: 1.5, gain: 0.25 });
      break;
    case 'water':
      addNoise(buf, sr, rng, { start: 0, dur, decay: 0.5, bp: 1100, bpQ: 0.5, sweepTo: 600, gain: 0.8, attack: 0.05 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.4, decay: 0.15, hp: 3000, gain: 0.15, attack: 0.03 });
      for (let i = 0; i < 4; i++) {
        const f = 500 + rng() * 700;
        addTone(buf, sr, { start: 0.05 + rng() * 0.4, dur: 0.05, f0: f, f1: f * 1.8, gain: 0.1, decay: 0.02 });
      }
      break;
  }
  fadeEdges(buf, sr, 2, 40);
  normalize(buf, 0.85);
  return buf;
}

export function synthMantle(sr: number, metal: boolean, seed = 0): F32 {
  const rng = makeRng(hashSeed('mantle', metal ? 1 : 0, seed));
  const buf = alloc(sr, 0.5);
  // Tela rozando (sin voz).
  addNoise(buf, sr, rng, { start: 0, dur: 0.3, decay: 0.12, bp: 1200, bpQ: 0.5, sweepTo: 2200, gain: 0.55, attack: 0.06 });
  addNoise(buf, sr, rng, { start: 0.2, dur: 0.25, decay: 0.08, bp: 900, bpQ: 0.6, gain: 0.4, attack: 0.02 });
  // Agarre y apoyo.
  addTone(buf, sr, { start: 0.04, dur: 0.1, f0: 110, f1: 70, gain: 0.5, decay: 0.04 });
  addTone(buf, sr, { start: 0.26, dur: 0.14, f0: 90, f1: 55, gain: 0.7, decay: 0.05 });
  if (metal) {
    addPartials(buf, sr, 0.03, 700, [1, 2.76, 5.4], 0.09, 0.4, 0.4);
    addPartials(buf, sr, 0.27, 560, [1, 2.76, 5.4], 0.12, 0.45, 0.45);
  }
  fadeEdges(buf, sr, 2, 30);
  normalize(buf, 0.85);
  return buf;
}
