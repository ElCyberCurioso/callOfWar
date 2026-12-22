/** Habilidades tácticas y rachas: activación, bucles y disparos asociados. */
import type { AbilityId, StreakId } from '@zf/shared/types/content';
import {
  type F32,
  TAU,
  addClick,
  addEchoes,
  addNoise,
  addPartials,
  addTone,
  alloc,
  fadeEdges,
  filterInPlace,
  hashSeed,
  makeLoop,
  makeRng,
  normalize,
  oscSample,
  reverb,
  smoothNoiseTrack,
  softClip,
} from './dsp';

export function synthAbility(sr: number, id: AbilityId, seed = 0): F32 {
  const rng = makeRng(hashSeed('ability', id, seed));
  let buf: F32;
  switch (id) {
    case 'kinetic_boost':
      buf = alloc(sr, 0.7);
      addNoise(buf, sr, rng, { start: 0, dur: 0.6, decay: 0.2, bp: 500, bpQ: 0.7, sweepTo: 4500, gain: 0.8, attack: 0.1 });
      addTone(buf, sr, { start: 0, dur: 0.5, f0: 180, f1: 900, gain: 0.3, decay: 0.3, wave: 'saw', attack: 0.05 });
      addTone(buf, sr, { start: 0.0, dur: 0.2, f0: 100, f1: 50, gain: 0.7, decay: 0.07 });
      filterInPlace(buf, 'lp', 6500, 0.7071, sr);
      break;
    case 'recon_pulse':
      buf = alloc(sr, 1.6);
      addTone(buf, sr, { start: 0, dur: 0.4, f0: 1250, gain: 0.7, decay: 0.12, attack: 0.002 });
      addTone(buf, sr, { start: 0, dur: 1.0, f0: 300, f1: 120, gain: 0.5, decay: 0.3 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.6, decay: 0.2, bp: 600, bpQ: 1.5, sweepTo: 2800, gain: 0.3 });
      addEchoes(buf, sr, [[0.25, 0.4], [0.5, 0.18]]);
      break;
    case 'med_station':
      buf = alloc(sr, 1.0);
      addTone(buf, sr, { start: 0, dur: 0.15, f0: 120, f1: 70, gain: 0.8, decay: 0.05 });
      addClick(buf, sr, rng, 0.04, 0.6, 1200, 3);
      addPartials(buf, sr, 0.15, 880, [1, 2, 3.01], 0.2, 0.3, 0.7);
      addPartials(buf, sr, 0.3, 1320, [1, 2], 0.25, 0.28, 0.7);
      break;
    case 'barrier':
      buf = alloc(sr, 1.0);
      addTone(buf, sr, { start: 0, dur: 0.7, f0: 80, f1: 220, gain: 0.5, decay: 0.4, wave: 'saw', attack: 0.05 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.5, decay: 0.2, bp: 1500, bpQ: 1.2, sweepTo: 5000, gain: 0.4 });
      addTone(buf, sr, { start: 0.0, dur: 0.15, f0: 100, f1: 50, gain: 0.8, decay: 0.05 });
      addTone(buf, sr, { start: 0.1, dur: 0.9, f0: 440, gain: 0.15, decay: 0.4, vib: [30, 0.03] });
      filterInPlace(buf, 'lp', 5000, 0.8, sr);
      break;
    case 'supply_box':
      buf = alloc(sr, 0.7);
      addTone(buf, sr, { start: 0, dur: 0.25, f0: 90, f1: 45, gain: 1.0, decay: 0.08 });
      addNoise(buf, sr, rng, { start: 0, dur: 0.12, decay: 0.03, lp: 1500, gain: 0.7 });
      addClick(buf, sr, rng, 0.2, 0.8, 1200, 3);
      addPartials(buf, sr, 0.2, 1100, [1, 2.4], 0.04, 0.3, 0.2);
      addClick(buf, sr, rng, 0.3, 0.8, 1500, 3);
      addPartials(buf, sr, 0.3, 1500, [1, 2.4], 0.04, 0.3, 0.2);
      break;
    case 'jammer':
      buf = alloc(sr, 1.1);
      addNoise(buf, sr, rng, { start: 0, dur: 0.9, decay: 0.4, hp: 1500, gain: 0.7 });
      addTone(buf, sr, { start: 0, dur: 0.9, f0: 900, f1: 300, gain: 0.3, decay: 0.5, wave: 'square', vib: [18, 0.2] });
      for (let i = 0; i < 12; i++) addClick(buf, sr, rng, rng() * 0.8, 0.4, 3500, 2);
      filterInPlace(buf, 'lp', 6000, 0.7071, sr);
      break;
    case 'holo_decoy':
      buf = alloc(sr, 0.8);
      addNoise(buf, sr, rng, { start: 0, dur: 0.5, decay: 0.15, bp: 3000, bpQ: 1.0, sweepTo: 800, gain: 0.4 });
      for (let i = 0; i < 6; i++) addTone(buf, sr, { start: i * 0.045, dur: 0.06, f0: 600 + rng() * 2400, gain: 0.25, decay: 0.02, wave: 'square' });
      addTone(buf, sr, { start: 0.2, dur: 0.5, f0: 520, f1: 1040, gain: 0.25, decay: 0.2, vib: [14, 0.05] });
      filterInPlace(buf, 'lp', 7000, 0.7071, sr);
      break;
    case 'armor_plate':
      buf = alloc(sr, 0.6);
      addNoise(buf, sr, rng, { start: 0, dur: 0.15, decay: 0.05, hp: 2000, gain: 0.6 }); // velcro
      addClick(buf, sr, rng, 0.14, 1.0, 1000, 4);
      addPartials(buf, sr, 0.14, 800, [1, 1.59, 2.14, 3.0], 0.12, 0.5, 0.4);
      addTone(buf, sr, { start: 0.14, dur: 0.15, f0: 130, f1: 70, gain: 0.7, decay: 0.05 });
      break;
  }
  fadeEdges(buf, sr, 0.5, 40);
  normalize(buf, 0.85);
  return buf;
}

/** Zumbido de media estación: hum + pitidos suaves (bucle 2 s). */
export function synthAbilityLoop(sr: number, which: 'med_station' | 'barrier' | 'jammer', seed = 0): F32 {
  const rng = makeRng(hashSeed('abloop', which, seed));
  const fade = Math.round(sr * 0.15);
  const raw = alloc(sr, 2.0 + 0.15);
  if (which === 'med_station') {
    addTone(raw, sr, { start: 0, dur: 2.15, f0: 110, gain: 0.5, decay: 0 });
    addTone(raw, sr, { start: 0, dur: 2.15, f0: 220, gain: 0.2, decay: 0 });
    addTone(raw, sr, { start: 0.5, dur: 0.12, f0: 1320, gain: 0.15, decay: 0.05 });
    addTone(raw, sr, { start: 1.5, dur: 0.12, f0: 1320, gain: 0.15, decay: 0.05 });
  } else if (which === 'barrier') {
    addTone(raw, sr, { start: 0, dur: 2.15, f0: 90, gain: 0.5, decay: 0, vib: [2, 0.01] });
    addTone(raw, sr, { start: 0, dur: 2.15, f0: 180, gain: 0.3, wave: 'saw', decay: 0, vib: [30, 0.004] });
    filterInPlace(raw, 'lp', 900, 0.8, sr);
  } else {
    addNoise(raw, sr, rng, { start: 0, dur: 2.15, decay: 100, hp: 2000, gain: 0.3 });
    addTone(raw, sr, { start: 0, dur: 2.15, f0: 400, gain: 0.2, wave: 'square', decay: 0, vib: [7, 0.4] });
    filterInPlace(raw, 'lp', 5000, 0.7071, sr);
  }
  const out = makeLoop(raw, fade);
  normalize(out, 0.5);
  return out;
}

export function synthStreak(sr: number, id: StreakId, seed = 0): F32 {
  const rng = makeRng(hashSeed('streak', id, seed));
  let buf: F32;
  switch (id) {
    case 'recon_radar':
    case 'advanced_radar': {
      const adv = id === 'advanced_radar';
      buf = alloc(sr, adv ? 2.6 : 2.0);
      // Barrido de radar: tono ascendente + ping al final.
      addTone(buf, sr, { start: 0, dur: 1.1, f0: 200, f1: 1400, gain: 0.3, decay: 1.2, attack: 0.05, vib: [6, 0.01] });
      addNoise(buf, sr, rng, { start: 0, dur: 1.1, decay: 0.8, bp: 500, bpQ: 1.5, sweepTo: 3000, gain: 0.25, attack: 0.1 });
      addPartials(buf, sr, 1.15, 1760, [1, 2.0], 0.25, 0.6, 0.9);
      if (adv) addPartials(buf, sr, 1.65, 2217, [1, 2.0], 0.3, 0.5, 0.9);
      addEchoes(buf, sr, [[0.3, 0.3], [0.6, 0.15]]);
      break;
    }
    case 'supply_drop':
      buf = alloc(sr, 2.2);
      // Radio + avión de hélice lejano.
      addTone(buf, sr, { start: 0, dur: 0.08, f0: 1500, gain: 0.35, decay: 0.03 });
      addNoise(buf, sr, rng, { start: 0.08, dur: 0.25, decay: 0.1, bp: 1800, bpQ: 2, gain: 0.25 });
      for (let i = 0; i < 80; i++) {
        const t = 0.4 + (i / 80) * 1.6;
        const env = Math.sin(((i / 80) * Math.PI)) * 0.2;
        addTone(buf, sr, { start: t, dur: 0.03, f0: 85 + 25 * Math.sin(i * 0.4), gain: env, decay: 0.01, wave: 'saw' });
      }
      filterInPlace(buf, 'lp', 1500, 0.7071, sr);
      addNoise(buf, sr, rng, { start: 0.4, dur: 1.6, decay: 1.0, bp: 400, bpQ: 0.6, gain: 0.12, attack: 0.6 });
      break;
    case 'radar_jammer':
      buf = alloc(sr, 1.4);
      addNoise(buf, sr, rng, { start: 0, dur: 1.2, decay: 0.5, hp: 1000, gain: 0.6 });
      for (let i = 0; i < 8; i++) addTone(buf, sr, { start: i * 0.1, dur: 0.07, f0: 500 + (i % 3) * 400, gain: 0.3, wave: 'square', decay: 0.04 });
      addTone(buf, sr, { start: 0.0, dur: 1.2, f0: 70, gain: 0.5, decay: 0.6 });
      filterInPlace(buf, 'lp', 5500, 0.7071, sr);
      break;
    case 'scout_drone':
      buf = alloc(sr, 1.2);
      addTone(buf, sr, { start: 0, dur: 1.0, f0: 120, f1: 380, gain: 0.35, decay: 0.8, wave: 'saw', attack: 0.05, vib: [40, 0.03] });
      addNoise(buf, sr, rng, { start: 0, dur: 0.9, decay: 0.4, bp: 2500, bpQ: 1.0, sweepTo: 5000, gain: 0.25, attack: 0.1 });
      addClick(buf, sr, rng, 0.0, 0.5, 1500, 3);
      filterInPlace(buf, 'lp', 4500, 0.7071, sr);
      break;
    case 'auto_turret':
      buf = alloc(sr, 1.4);
      addTone(buf, sr, { start: 0, dur: 0.15, f0: 100, f1: 50, gain: 0.8, decay: 0.05 });
      addClick(buf, sr, rng, 0.02, 0.7, 1200, 3);
      addTone(buf, sr, { start: 0.2, dur: 0.5, f0: 300, f1: 700, gain: 0.25, wave: 'saw', decay: 0.3, attack: 0.02 });
      addTone(buf, sr, { start: 0.75, dur: 0.12, f0: 900, gain: 0.3, decay: 0.05, wave: 'tri' });
      addClick(buf, sr, rng, 0.9, 0.9, 900, 4);
      addPartials(buf, sr, 0.9, 1300, [1, 2.5], 0.05, 0.4, 0.25);
      filterInPlace(buf, 'lp', 5000, 0.7071, sr);
      break;
    case 'precision_strike': {
      // Jet que pasa: ruido rugiente con efecto Doppler (barrido de filtro).
      buf = alloc(sr, 4.0);
      const n = buf.length;
      const swell = smoothNoiseTrack(n, sr, rng, 8);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const u = t / 4.0;
        const amp = Math.pow(Math.sin(Math.PI * u), 2.2);
        const fd = u < 0.45 ? 1 : 1 - (u - 0.45) * 0.6; // Doppler: cae tras el paso
        ph += (70 * fd) / sr;
        const body = oscSample('saw', ph) * 0.25 + oscSample('saw', ph * 1.51) * 0.12;
        buf[i] = (buf[i] ?? 0) + body * amp * (0.8 + 0.2 * (swell[i] ?? 0));
      }
      addNoise(buf, sr, rng, { start: 0.3, dur: 3.2, decay: 1.4, hp: 800, lp: 5000, gain: 0.5, attack: 0.9, sweepTo: 1200 });
      // Modulación de amplitud tipo flyby sobre el ruido añadido
      for (let i = 0; i < n; i++) {
        const u = i / n;
        buf[i] = (buf[i] ?? 0) * (0.25 + 0.75 * Math.pow(Math.sin(Math.PI * u), 1.5));
      }
      addTone(buf, sr, { start: 0, dur: 0.2, f0: 1700, gain: 0.15, decay: 0.05 }); // radio
      filterInPlace(buf, 'lp', 4800, 0.7071, sr);
      break;
    }
    case 'combat_drone':
      buf = alloc(sr, 1.4);
      addTone(buf, sr, { start: 0, dur: 1.2, f0: 90, f1: 230, gain: 0.45, decay: 0.8, wave: 'saw', attack: 0.06, vib: [24, 0.04] });
      addTone(buf, sr, { start: 0.2, dur: 1.0, f0: 45, f1: 120, gain: 0.5, decay: 0.7 });
      addNoise(buf, sr, rng, { start: 0, dur: 1.1, decay: 0.5, bp: 1200, bpQ: 0.8, sweepTo: 3500, gain: 0.3, attack: 0.1 });
      addClick(buf, sr, rng, 0.0, 0.6, 1000, 3);
      filterInPlace(buf, 'lp', 4000, 0.7071, sr);
      break;
    case 'gunship':
      buf = alloc(sr, 2.6);
      addTone(buf, sr, { start: 0, dur: 2.4, f0: 38, f1: 52, gain: 0.8, decay: 1.5, attack: 0.5 });
      addTone(buf, sr, { start: 0, dur: 2.4, f0: 76, f1: 104, gain: 0.35, wave: 'saw', decay: 1.5, attack: 0.6, vib: [13, 0.03] });
      addNoise(buf, sr, rng, { start: 0, dur: 2.4, decay: 1.2, lp: 700, hp: 30, gain: 0.5, attack: 0.5 });
      addTone(buf, sr, { start: 0, dur: 0.1, f0: 1800, gain: 0.2, decay: 0.03 });
      addPartials(buf, sr, 1.5, 700, [1, 1.5], 0.1, 0.2, 0.4);
      filterInPlace(buf, 'lp', 2500, 0.7071, sr);
      break;
    case 'emp_storm':
      buf = alloc(sr, 3.2);
      addTone(buf, sr, { start: 0, dur: 1.8, f0: 90, f1: 1400, gain: 0.4, wave: 'saw', decay: 1.5, attack: 0.1, vib: [9, 0.03] });
      addNoise(buf, sr, rng, { start: 0, dur: 2.0, decay: 1.0, hp: 1200, gain: 0.4, attack: 0.4 });
      for (let i = 0; i < 40; i++) {
        const t = 1.2 + rng() * 0.6;
        addClick(buf, sr, rng, t, 0.2 + rng() * 0.3, 2500 + rng() * 3000, 2);
      }
      addNoise(buf, sr, rng, { start: 1.8, dur: 0.2, decay: 0.04, hp: 800, gain: 1.0 });
      addTone(buf, sr, { start: 1.8, dur: 1.2, f0: 60, f1: 30, gain: 1.0, decay: 0.4 });
      addTone(buf, sr, { start: 1.8, dur: 1.2, f0: 3500, f1: 100, gain: 0.5, wave: 'saw', decay: 0.2 });
      reverb(buf, sr, 0.7, 0.25);
      softClip(buf, 1.6);
      break;
  }
  fadeEdges(buf, sr, 0.5, 60);
  normalize(buf, 0.9);
  return buf;
}

export type StreakExtra = 'scout_drone_loop' | 'combat_drone_loop' | 'gunship_loop' | 'emp_storm_loop' | 'auto_turret_shot' | 'auto_turret_servo' | 'precision_strike_whistle';

export function synthStreakExtra(sr: number, which: StreakExtra, seed = 0): F32 {
  const rng = makeRng(hashSeed('streakx', which, seed));
  const fade = Math.round(sr * 0.12);
  let out: F32;
  switch (which) {
    case 'scout_drone_loop': {
      const raw = alloc(sr, 1.12);
      let ph = 0;
      for (let i = 0; i < raw.length; i++) {
        ph += (190 + 12 * Math.sin((TAU * 5 * i) / sr)) / sr;
        raw[i] = oscSample('saw', ph) * 0.4 * (0.75 + 0.25 * Math.sin((TAU * 50 * i) / sr));
      }
      addNoise(raw, sr, rng, { start: 0, dur: 1.12, decay: 100, bp: 3500, bpQ: 1.0, gain: 0.25 });
      filterInPlace(raw, 'lp', 3500, 0.8, sr);
      out = makeLoop(raw, fade);
      normalize(out, 0.45);
      return out;
    }
    case 'combat_drone_loop': {
      const raw = alloc(sr, 1.12);
      let ph = 0;
      for (let i = 0; i < raw.length; i++) {
        ph += (110 + 8 * Math.sin((TAU * 3 * i) / sr)) / sr;
        raw[i] = oscSample('saw', ph) * 0.45 * (0.65 + 0.35 * Math.sin((TAU * 35 * i) / sr));
      }
      addTone(raw, sr, { start: 0, dur: 1.12, f0: 55, gain: 0.5, decay: 0 });
      addNoise(raw, sr, rng, { start: 0, dur: 1.12, decay: 100, bp: 1400, bpQ: 0.7, gain: 0.25 });
      filterInPlace(raw, 'lp', 2600, 0.8, sr);
      out = makeLoop(raw, fade);
      normalize(out, 0.45);
      return out;
    }
    case 'gunship_loop': {
      const raw = alloc(sr, 2.4);
      addTone(raw, sr, { start: 0, dur: 2.4, f0: 42, gain: 0.7, decay: 0 });
      addTone(raw, sr, { start: 0, dur: 2.4, f0: 84, gain: 0.35, wave: 'saw', decay: 0, vib: [13, 0.02] });
      addNoise(raw, sr, rng, { start: 0, dur: 2.4, decay: 100, lp: 500, hp: 30, gain: 0.5 });
      // Pulso de rotor ~ 13 Hz
      for (let i = 0; i < raw.length; i++) raw[i] = (raw[i] ?? 0) * (0.7 + 0.3 * Math.sin((TAU * 13 * i) / sr));
      filterInPlace(raw, 'lp', 1200, 0.8, sr);
      out = makeLoop(raw, fade);
      normalize(out, 0.5);
      return out;
    }
    case 'emp_storm_loop': {
      const raw = alloc(sr, 2.12);
      addTone(raw, sr, { start: 0, dur: 2.12, f0: 100, gain: 0.5, decay: 0, vib: [9, 0.05] });
      addTone(raw, sr, { start: 0, dur: 2.12, f0: 50, gain: 0.5, decay: 0 });
      addNoise(raw, sr, rng, { start: 0, dur: 2.12, decay: 100, hp: 1500, gain: 0.15 });
      for (let i = 0; i < 26; i++) addClick(raw, sr, rng, rng() * 2.0, 0.3 + rng() * 0.4, 2500 + rng() * 3000, 2);
      filterInPlace(raw, 'lp', 7000, 0.7071, sr);
      out = makeLoop(raw, fade);
      normalize(out, 0.5);
      return out;
    }
    case 'auto_turret_shot': {
      const b = alloc(sr, 0.22);
      addClick(b, sr, rng, 0, 1.2, 2500, 2);
      addNoise(b, sr, rng, { start: 0, dur: 0.1, decay: 0.025, lp: 4200, hp: 150, gain: 1.0 });
      addTone(b, sr, { start: 0, dur: 0.1, f0: 210, f1: 90, gain: 0.5, decay: 0.035 });
      addClick(b, sr, rng, 0.03, 0.3, 1500, 2);
      addTone(b, sr, { start: 0.0, dur: 0.15, f0: 1800, f1: 1700, gain: 0.08, decay: 0.05 }); // ligera resonancia electrónica
      fadeEdges(b, sr, 0.3, 10);
      softClip(b, 1.5);
      normalize(b, 0.9);
      return b;
    }
    case 'auto_turret_servo': {
      const b = alloc(sr, 0.4);
      addTone(b, sr, { start: 0, dur: 0.35, f0: 420, f1: 700, gain: 0.3, wave: 'square', decay: 0.4, attack: 0.03, vib: [60, 0.02] });
      addNoise(b, sr, rng, { start: 0, dur: 0.35, decay: 0.2, bp: 1800, bpQ: 2, gain: 0.2, attack: 0.04 });
      filterInPlace(b, 'lp', 2500, 0.7071, sr);
      fadeEdges(b, sr, 5, 30);
      normalize(b, 0.55);
      return b;
    }
    case 'precision_strike_whistle': {
      const b = alloc(sr, 1.8);
      addTone(b, sr, { start: 0, dur: 1.7, f0: 3200, f1: 900, gain: 0.5, decay: 2.0, attack: 0.15, vib: [14, 0.004] });
      addTone(b, sr, { start: 0, dur: 1.7, f0: 4800, f1: 1350, gain: 0.15, decay: 2.0, attack: 0.15 });
      addNoise(b, sr, rng, { start: 0, dur: 1.7, decay: 1.2, bp: 3000, bpQ: 2, sweepTo: 1000, gain: 0.25, attack: 0.3 });
      fadeEdges(b, sr, 20, 40);
      normalize(b, 0.7);
      return b;
    }
  }
}
