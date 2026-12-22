/** Explosiones, equipamiento táctico y letal. */
import type { SurfaceType } from '@zf/shared/types/map';
import {
  type F32,
  addClick,
  addEchoes,
  addNoise,
  addPartials,
  addTone,
  alloc,
  fadeEdges,
  filterInPlace,
  hashSeed,
  makeRng,
  normalize,
  reverb,
  softClip,
} from './dsp';
import { surfaceHit } from './surfaces';

export type ExplosionKind = 'frag' | 'incendiary' | 'emp' | 'flash' | 'stun' | 'smoke';

export function synthExplosion(sr: number, kind: ExplosionKind, seed = 0): F32 {
  const rng = makeRng(hashSeed('boom', kind, seed));
  let buf: F32;
  switch (kind) {
    case 'frag': {
      buf = alloc(sr, 2.6);
      addClick(buf, sr, rng, 0, 1.4, 1200, 4);
      addNoise(buf, sr, rng, { start: 0, dur: 0.5, decay: 0.12, lp: 4500, hp: 60, gain: 1.2, attack: 0.001, sweepTo: 900 });
      addTone(buf, sr, { start: 0, dur: 1.2, f0: 95, f1: 24, gain: 1.4, decay: 0.38, attack: 0.002 });
      addTone(buf, sr, { start: 0.0, dur: 0.6, f0: 200, f1: 60, gain: 0.5, decay: 0.12 });
      addNoise(buf, sr, rng, { start: 0.05, dur: 2.2, decay: 0.55, lp: 700, hp: 40, gain: 0.8, attack: 0.03, sweepTo: 250 });
      // Metralla y escombros que caen.
      for (let i = 0; i < 14; i++) {
        addClick(buf, sr, rng, 0.08 + rng() * 0.9, 0.12 + rng() * 0.25, 1500 + rng() * 3000, 3);
        addNoise(buf, sr, rng, { start: 0.15 + rng() * 1.2, dur: 0.1, decay: 0.02, hp: 1000, lp: 5000, gain: 0.1 + rng() * 0.12 });
      }
      reverb(buf, sr, 0.8, 0.28, 0.5);
      softClip(buf, 2.0);
      filterInPlace(buf, 'lp', 8000, 0.7071, sr);
      break;
    }
    case 'incendiary': {
      buf = alloc(sr, 2.6);
      addNoise(buf, sr, rng, { start: 0, dur: 0.8, decay: 0.25, bp: 400, bpQ: 0.6, sweepTo: 1800, gain: 1.0, attack: 0.04 });
      addNoise(buf, sr, rng, { start: 0.05, dur: 1.2, decay: 0.4, lp: 1500, hp: 80, gain: 0.6, attack: 0.05 });
      addTone(buf, sr, { start: 0, dur: 0.6, f0: 120, f1: 45, gain: 0.8, decay: 0.2 });
      // Crepitar
      for (let i = 0; i < 70; i++) {
        const t = 0.1 + Math.pow(rng(), 0.8) * 2.3;
        const fall = Math.max(0.1, 1 - t / 2.6);
        addClick(buf, sr, rng, t, (0.1 + rng() * 0.3) * fall, 1500 + rng() * 4500, 2);
      }
      addNoise(buf, sr, rng, { start: 0.2, dur: 2.3, decay: 0.9, bp: 2800, bpQ: 0.5, gain: 0.12, attack: 0.1 });
      softClip(buf, 1.5);
      break;
    }
    case 'emp': {
      buf = alloc(sr, 1.8);
      addNoise(buf, sr, rng, { start: 0, dur: 0.15, decay: 0.03, hp: 1500, gain: 1.0 });
      addTone(buf, sr, { start: 0, dur: 0.3, f0: 4200, f1: 90, gain: 0.7, decay: 0.12, wave: 'saw' });
      addTone(buf, sr, { start: 0, dur: 0.18, f0: 1800, f1: 200, gain: 0.5, decay: 0.07, wave: 'square' });
      addTone(buf, sr, { start: 0.02, dur: 1.5, f0: 120, gain: 0.55, decay: 0.5, vib: [11, 0.04] });
      addTone(buf, sr, { start: 0.02, dur: 1.5, f0: 60, gain: 0.6, decay: 0.6 });
      for (let i = 0; i < 18; i++) addClick(buf, sr, rng, 0.05 + rng() * 0.8, 0.2 + rng() * 0.3, 4000, 2);
      addNoise(buf, sr, rng, { start: 0.0, dur: 0.6, decay: 0.2, bp: 3200, bpQ: 2.0, sweepTo: 800, gain: 0.4 });
      softClip(buf, 1.6);
      break;
    }
    case 'flash': {
      buf = alloc(sr, 0.9);
      addClick(buf, sr, rng, 0, 1.6, 1500, 3);
      addNoise(buf, sr, rng, { start: 0, dur: 0.35, decay: 0.07, hp: 600, lp: 9000, gain: 1.2, attack: 0.0005 });
      addTone(buf, sr, { start: 0, dur: 0.3, f0: 180, f1: 70, gain: 0.7, decay: 0.08 });
      addPartials(buf, sr, 0, 5200, [1, 1.37], 0.15, 0.2, 0.5);
      addEchoes(buf, sr, [[0.09, 0.25], [0.2, 0.12]]);
      softClip(buf, 2.2);
      break;
    }
    case 'stun': {
      buf = alloc(sr, 1.2);
      addTone(buf, sr, { start: 0, dur: 0.6, f0: 110, f1: 32, gain: 1.2, decay: 0.2 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.4, decay: 0.1, lp: 1800, hp: 50, gain: 1.0 });
      addNoise(buf, sr, rng, { start: 0.0, dur: 0.5, decay: 0.15, bp: 3000, bpQ: 3.0, gain: 0.3 });
      addTone(buf, sr, { start: 0.0, dur: 0.9, f0: 60, gain: 0.5, decay: 0.3, vib: [30, 0.1] });
      reverb(buf, sr, 0.4, 0.2);
      softClip(buf, 1.8);
      break;
    }
    case 'smoke': {
      buf = alloc(sr, 1.6);
      addClick(buf, sr, rng, 0, 0.5, 800, 3);
      addTone(buf, sr, { start: 0, dur: 0.15, f0: 150, f1: 90, gain: 0.5, decay: 0.05 });
      addNoise(buf, sr, rng, { start: 0.02, dur: 1.5, decay: 0.5, hp: 1500, lp: 8000, gain: 0.55, attack: 0.04 });
      addNoise(buf, sr, rng, { start: 0.02, dur: 1.0, decay: 0.3, lp: 600, gain: 0.4, attack: 0.03 });
      break;
    }
  }
  fadeEdges(buf, sr, 0.3, 40);
  normalize(buf, 0.95);
  return buf;
}

/** Zumbido de oídos tras una flashbang: tono agudo que se apaga lentamente. */
export function synthFlashRing(sr: number): F32 {
  const buf = alloc(sr, 4.0);
  addTone(buf, sr, { start: 0, dur: 4.0, f0: 3150, gain: 0.5, decay: 1.6, attack: 0.05, vib: [5.5, 0.002] });
  addTone(buf, sr, { start: 0, dur: 4.0, f0: 6300, gain: 0.12, decay: 1.3, attack: 0.05 });
  addTone(buf, sr, { start: 0, dur: 4.0, f0: 4720, gain: 0.08, decay: 1.2, attack: 0.05, vib: [3.1, 0.003] });
  fadeEdges(buf, sr, 30, 120);
  normalize(buf, 0.6);
  return buf;
}

/** Rebote de granada: objeto metálico duro sobre la superficie. */
export function synthGrenadeBounce(sr: number, surface: SurfaceType, seed = 0): F32 {
  const rng = makeRng(hashSeed('bounce', surface, seed));
  const buf = alloc(sr, 0.4);
  surfaceHit(buf, sr, rng, surface, 0, 0.8, 1.1);
  addClick(buf, sr, rng, 0, 0.6, 1500, 2);
  // Carcasa metálica
  const hard = surface === 'metal' || surface === 'concrete' || surface === 'tile' || surface === 'glass';
  addPartials(buf, sr, 0, 780, [1, 2.76, 5.4], hard ? 0.09 : 0.04, hard ? 0.5 : 0.3, 0.35);
  fadeEdges(buf, sr, 0.3, 25);
  normalize(buf, 0.85);
  return buf;
}

export function synthPinPull(sr: number): F32 {
  const rng = makeRng(hashSeed('pin'));
  const buf = alloc(sr, 0.3);
  addNoise(buf, sr, rng, { start: 0, dur: 0.1, decay: 0.03, bp: 3000, bpQ: 2, sweepTo: 4500, gain: 0.5 });
  addClick(buf, sr, rng, 0.07, 0.9, 1800, 2);
  addPartials(buf, sr, 0.07, 2300, [1, 2.4, 3.9], 0.04, 0.35, 0.2);
  addClick(buf, sr, rng, 0.15, 0.5, 1400, 2);
  addPartials(buf, sr, 0.15, 1700, [1, 2.6], 0.03, 0.2, 0.12);
  fadeEdges(buf, sr, 0.3, 15);
  normalize(buf, 0.8);
  return buf;
}

export function synthMineBeep(sr: number): F32 {
  const buf = alloc(sr, 0.16);
  addTone(buf, sr, { start: 0, dur: 0.1, f0: 2400, gain: 0.7, decay: 0.05, attack: 0.002 });
  addTone(buf, sr, { start: 0, dur: 0.1, f0: 4800, gain: 0.12, decay: 0.03 });
  fadeEdges(buf, sr, 0.5, 8);
  normalize(buf, 0.7);
  return buf;
}

export function synthStickyStick(sr: number): F32 {
  const rng = makeRng(hashSeed('sticky'));
  const buf = alloc(sr, 0.3);
  addNoise(buf, sr, rng, { start: 0, dur: 0.12, decay: 0.03, lp: 1200, hp: 100, gain: 0.8 });
  addTone(buf, sr, { start: 0, dur: 0.1, f0: 190, f1: 90, gain: 0.8, decay: 0.03 });
  // Chasquido pegajoso: dos clics y burbuja
  addClick(buf, sr, rng, 0.03, 0.4, 1500, 2);
  addTone(buf, sr, { start: 0.06, dur: 0.1, f0: 260, f1: 720, gain: 0.3, decay: 0.04 });
  addPartials(buf, sr, 0.0, 800, [1, 2.5], 0.03, 0.2, 0.1);
  fadeEdges(buf, sr, 0.3, 20);
  normalize(buf, 0.85);
  return buf;
}

export function synthThunder(sr: number, variant: number): F32 {
  const rng = makeRng(hashSeed('thunder', variant));
  const dur = 5.5 + variant * 1.2;
  const buf = alloc(sr, dur);
  addNoise(buf, sr, rng, { start: 0, dur: 0.25, decay: 0.05, hp: 800, lp: 7000, gain: 0.7, attack: 0.002 }); // chasquido
  addNoise(buf, sr, rng, { start: 0.1, dur: dur - 0.1, decay: 1.5 + variant * 0.4, lp: 450, hp: 25, gain: 1.0, attack: 0.25, sweepTo: 120 });
  for (let i = 0; i < 5; i++) {
    const t = 0.4 + rng() * (dur * 0.5);
    addNoise(buf, sr, rng, { start: t, dur: 1.4, decay: 0.5, lp: 350, hp: 25, gain: 0.4 + rng() * 0.4, attack: 0.1 });
  }
  addTone(buf, sr, { start: 0.1, dur: 2.5, f0: 48, f1: 28, gain: 0.6, decay: 0.9, attack: 0.1 });
  softClip(buf, 1.3);
  fadeEdges(buf, sr, 1, 200);
  normalize(buf, 0.9);
  return buf;
}
