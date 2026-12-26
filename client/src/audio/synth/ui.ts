/** Sonidos de interfaz: discretos, tonales, limpios. */
import {
  addEchoes,
  type F32,
  addClick,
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
} from './dsp';

export type UiSound =
  | 'hover'
  | 'click'
  | 'confirm'
  | 'back'
  | 'error'
  | 'toggle'
  | 'countdown'
  | 'countdown_final'
  | 'match_start'
  | 'notification'
  | 'medal'
  | 'streak_ready'
  | 'streak_activate'
  | 'obj_captured'
  | 'obj_lost'
  | 'obj_contested'
  | 'round_win'
  | 'round_lose'
  | 'level_up'
  | 'low_ammo'
  | 'heartbeat'
  | 'damage_taken'
  | 'spawn'
  | 'radar_ping';

const N = {
  A3: 220, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33,
  E5: 659.25, G5: 783.99, A5: 880, B5: 987.77, C6: 1046.5, E6: 1318.5, G6: 1568, C7: 2093,
} as const;

/** Nota de campana (parcial armónico suave). */
function bell(buf: Float32Array, sr: number, t: number, f: number, gain: number, decay = 0.25): void {
  addPartials(buf, sr, t, f, [1, 2.0, 3.01], decay, gain, decay * 5);
}

export function synthUi(sr: number, id: UiSound, seed = 0): F32 {
  const rng = makeRng(hashSeed('ui', id, seed));
  let buf: F32;
  switch (id) {
    case 'hover':
      buf = alloc(sr, 0.06);
      addTone(buf, sr, { start: 0, dur: 0.05, f0: 1500, gain: 0.5, decay: 0.014, attack: 0.002 });
      break;
    case 'click':
      buf = alloc(sr, 0.09);
      addTone(buf, sr, { start: 0, dur: 0.07, f0: 1000, f1: 760, gain: 0.7, decay: 0.02, wave: 'tri', attack: 0.001 });
      addClick(buf, sr, rng, 0, 0.3, 3000, 1.5);
      break;
    case 'confirm':
      buf = alloc(sr, 0.25);
      addTone(buf, sr, { start: 0, dur: 0.1, f0: N.E5, gain: 0.5, decay: 0.04, wave: 'tri' });
      addTone(buf, sr, { start: 0.07, dur: 0.18, f0: N.B5, gain: 0.55, decay: 0.07, wave: 'tri' });
      break;
    case 'back':
      buf = alloc(sr, 0.2);
      addTone(buf, sr, { start: 0, dur: 0.08, f0: N.B4, gain: 0.45, decay: 0.03, wave: 'tri' });
      addTone(buf, sr, { start: 0.06, dur: 0.12, f0: N.E4, gain: 0.5, decay: 0.05, wave: 'tri' });
      break;
    case 'error':
      buf = alloc(sr, 0.3);
      addTone(buf, sr, { start: 0, dur: 0.12, f0: 170, gain: 0.55, decay: 0.08, wave: 'square' });
      addTone(buf, sr, { start: 0.14, dur: 0.14, f0: 140, gain: 0.55, decay: 0.09, wave: 'square' });
      filterInPlace(buf, 'lp', 1300, 0.9, sr);
      break;
    case 'toggle':
      buf = alloc(sr, 0.1);
      addTone(buf, sr, { start: 0, dur: 0.05, f0: 1250, gain: 0.5, decay: 0.012 });
      addClick(buf, sr, rng, 0, 0.4, 2500, 1.5);
      addTone(buf, sr, { start: 0.035, dur: 0.05, f0: 1700, gain: 0.35, decay: 0.012 });
      break;
    case 'countdown':
      buf = alloc(sr, 0.22);
      addTone(buf, sr, { start: 0, dur: 0.18, f0: 880, gain: 0.6, decay: 0.08, wave: 'sine' });
      addTone(buf, sr, { start: 0, dur: 0.18, f0: 1760, gain: 0.15, decay: 0.05 });
      break;
    case 'countdown_final':
      buf = alloc(sr, 0.6);
      addTone(buf, sr, { start: 0, dur: 0.5, f0: 1320, gain: 0.55, decay: 0.25, wave: 'tri' });
      addTone(buf, sr, { start: 0, dur: 0.5, f0: 660, gain: 0.35, decay: 0.2 });
      addTone(buf, sr, { start: 0, dur: 0.5, f0: 2640, gain: 0.12, decay: 0.15 });
      break;
    case 'match_start': {
      // Cuerno original: acordes de sierra desafinados con filtro que se abre.
      buf = alloc(sr, 1.8);
      const notes = [110, 165, 220, 277.2];
      for (const f of notes) {
        for (const d of [0.994, 1.006]) {
          addTone(buf, sr, { start: 0, dur: 1.5, f0: f * d, gain: 0.25, attack: 0.07, decay: 0.9, wave: 'saw' });
        }
      }
      addTone(buf, sr, { start: 0.55, dur: 1.1, f0: 220 * 1.5, gain: 0.22, attack: 0.04, decay: 0.7, wave: 'saw' });
      addTone(buf, sr, { start: 0, dur: 1.0, f0: 55, gain: 0.4, decay: 0.5 });
      filterInPlace(buf, 'lp', 1800, 1.1, sr);
      reverb(buf, sr, 0.5, 0.25);
      break;
    }
    case 'notification':
      buf = alloc(sr, 0.5);
      bell(buf, sr, 0, N.E6, 0.35, 0.09);
      bell(buf, sr, 0.09, N.A5, 0.35, 0.12);
      break;
    case 'medal':
      buf = alloc(sr, 1.0);
      bell(buf, sr, 0, N.C6, 0.4, 0.16);
      bell(buf, sr, 0.08, N.E6, 0.4, 0.16);
      bell(buf, sr, 0.16, N.G6, 0.45, 0.25);
      addNoise(buf, sr, rng, { start: 0, dur: 0.5, decay: 0.15, hp: 6000, gain: 0.08 });
      break;
    case 'streak_ready': {
      buf = alloc(sr, 0.7);
      const steps = [520, 650, 780, 980, 1300];
      steps.forEach((f, i) => addTone(buf, sr, { start: i * 0.07, dur: 0.14, f0: f, gain: 0.4, decay: 0.07, wave: 'tri' }));
      bell(buf, sr, 0.36, 1950, 0.3, 0.2);
      break;
    }
    case 'streak_activate':
      buf = alloc(sr, 0.7);
      addTone(buf, sr, { start: 0, dur: 0.4, f0: 300, f1: 1800, gain: 0.35, decay: 0.5, wave: 'saw', attack: 0.01 });
      addTone(buf, sr, { start: 0.0, dur: 0.3, f0: 90, f1: 50, gain: 0.7, decay: 0.1 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.4, decay: 0.15, bp: 800, sweepTo: 4000, bpQ: 0.8, gain: 0.5 });
      bell(buf, sr, 0.3, N.C7, 0.2, 0.15);
      filterInPlace(buf, 'lp', 7000, 0.7071, sr);
      break;
    case 'obj_captured':
      buf = alloc(sr, 0.7);
      addTone(buf, sr, { start: 0, dur: 0.2, f0: N.G4, gain: 0.5, decay: 0.1, wave: 'tri' });
      addTone(buf, sr, { start: 0.14, dur: 0.5, f0: N.D5, gain: 0.55, decay: 0.2, wave: 'tri' });
      bell(buf, sr, 0.14, N.D5 * 2, 0.15, 0.2);
      break;
    case 'obj_lost':
      buf = alloc(sr, 0.7);
      addTone(buf, sr, { start: 0, dur: 0.2, f0: N.D5, gain: 0.5, decay: 0.1, wave: 'tri' });
      addTone(buf, sr, { start: 0.14, dur: 0.5, f0: N.G4 * 0.85, gain: 0.55, decay: 0.22, wave: 'tri' });
      filterInPlace(buf, 'lp', 3000, 0.7071, sr);
      break;
    case 'obj_contested':
      buf = alloc(sr, 0.6);
      for (let i = 0; i < 4; i++) {
        addTone(buf, sr, { start: i * 0.13, dur: 0.1, f0: i % 2 === 0 ? N.A4 : N.E5, gain: 0.45, decay: 0.05, wave: 'square' });
      }
      filterInPlace(buf, 'lp', 2500, 0.7071, sr);
      break;
    case 'round_win': {
      buf = alloc(sr, 2.2);
      const arp = [N.C4, N.E4, N.G4, N.C5, N.E5, N.G5];
      arp.forEach((f, i) => addTone(buf, sr, { start: i * 0.09, dur: 0.5, f0: f, gain: 0.3, decay: 0.2, wave: 'tri', attack: 0.005 }));
      for (const f of [N.C4, N.E4, N.G4, N.C5]) addTone(buf, sr, { start: 0.5, dur: 1.5, f0: f, gain: 0.2, decay: 0.8, wave: 'saw', attack: 0.04 });
      bell(buf, sr, 0.55, N.C6, 0.3, 0.5);
      filterInPlace(buf, 'lp', 5500, 0.7071, sr);
      reverb(buf, sr, 0.5, 0.25);
      break;
    }
    case 'round_lose': {
      buf = alloc(sr, 2.4);
      const seq = [N.A4, N.G4, N.E4, N.D4];
      seq.forEach((f, i) => addTone(buf, sr, { start: i * 0.2, dur: 0.6, f0: f, gain: 0.3, decay: 0.3, wave: 'tri', attack: 0.01 }));
      for (const f of [N.A3, N.C4, N.E4]) addTone(buf, sr, { start: 0.7, dur: 1.5, f0: f * 0.9, gain: 0.2, decay: 0.8, wave: 'saw', attack: 0.06 });
      filterInPlace(buf, 'lp', 2200, 0.8, sr);
      reverb(buf, sr, 0.6, 0.3);
      break;
    }
    case 'level_up': {
      buf = alloc(sr, 1.3);
      [N.C5, N.E5, N.G5, N.C6, N.E6].forEach((f, i) => bell(buf, sr, i * 0.08, f, 0.3, 0.25));
      addNoise(buf, sr, rng, { start: 0.2, dur: 0.8, decay: 0.3, hp: 7000, gain: 0.07 });
      reverb(buf, sr, 0.4, 0.2);
      break;
    }
    case 'low_ammo':
      buf = alloc(sr, 0.2);
      addClick(buf, sr, rng, 0, 0.8, 2000, 2);
      addTone(buf, sr, { start: 0, dur: 0.03, f0: 1700, gain: 0.4, decay: 0.008 });
      addClick(buf, sr, rng, 0.08, 0.6, 2000, 2);
      addTone(buf, sr, { start: 0.08, dur: 0.03, f0: 1500, gain: 0.3, decay: 0.008 });
      break;
    case 'radar_ping':
      // pulso limpio y corto, con su cola
      buf = alloc(sr, 0.9);
      addTone(buf, sr, { start: 0, dur: 0.12, f0: 1480, f1: 1420, gain: 0.45, decay: 0.05, attack: 0.004 });
      addPartials(buf, sr, 0.01, 1450, [1, 2.0], 0.16, 0.22, 0.7);
      addEchoes(buf, sr, [[0.22, 0.25], [0.44, 0.1]]);
      break;
    case 'heartbeat':
      buf = alloc(sr, 0.9);
      addTone(buf, sr, { start: 0, dur: 0.2, f0: 70, f1: 45, gain: 1.0, decay: 0.06, attack: 0.008 });
      addTone(buf, sr, { start: 0.2, dur: 0.2, f0: 62, f1: 40, gain: 0.7, decay: 0.06, attack: 0.008 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.1, decay: 0.03, lp: 250, gain: 0.3, attack: 0.01 });
      break;
    case 'damage_taken':
      buf = alloc(sr, 0.3);
      addTone(buf, sr, { start: 0, dur: 0.2, f0: 110, f1: 50, gain: 1.0, decay: 0.07, attack: 0.002 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.1, decay: 0.03, lp: 1000, hp: 70, gain: 0.7 });
      addClick(buf, sr, rng, 0, 0.2, 1500, 2);
      break;
    case 'spawn':
      buf = alloc(sr, 0.7);
      addNoise(buf, sr, rng, { start: 0, dur: 0.5, decay: 0.2, bp: 400, bpQ: 0.7, sweepTo: 2500, gain: 0.5, attack: 0.15 });
      addTone(buf, sr, { start: 0.2, dur: 0.4, f0: 440, f1: 880, gain: 0.2, decay: 0.2, wave: 'tri', attack: 0.05 });
      bell(buf, sr, 0.38, N.A5, 0.2, 0.2);
      break;
  }
  fadeEdges(buf, sr, 0.3, 12);
  normalize(buf, 0.8);
  return buf;
}

/** Cierre de partida (stinger musical corto). */
export function synthMatchEndStinger(sr: number): F32 {
  const rng = makeRng(hashSeed('endstinger'));
  const buf = alloc(sr, 5.0);
  const chord = [55, 82.4, 110, 130.8, 164.8];
  for (const f of chord) {
    for (const d of [0.996, 1.004]) addTone(buf, sr, { start: 0, dur: 4.2, f0: f * d, gain: 0.2, attack: 0.25, decay: 1.6, wave: 'saw' });
  }
  addTone(buf, sr, { start: 0.0, dur: 2.0, f0: 55, f1: 30, gain: 1.0, decay: 0.7, attack: 0.002 });
  addNoise(buf, sr, rng, { start: 0, dur: 0.6, decay: 0.15, lp: 3000, hp: 60, gain: 0.6 });
  addNoise(buf, sr, rng, { start: 0, dur: 1.5, decay: 0.5, bp: 300, sweepTo: 2000, bpQ: 0.6, gain: 0.35, attack: 0.5 });
  bell(buf, sr, 0.9, 659.25, 0.3, 0.7);
  bell(buf, sr, 1.5, 493.88, 0.25, 0.9);
  filterInPlace(buf, 'lp', 2600, 0.8, sr);
  reverb(buf, sr, 0.9, 0.35, 0.55);
  fadeEdges(buf, sr, 1, 400);
  normalize(buf, 0.85);
  return buf;
}
