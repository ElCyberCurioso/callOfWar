/** Equipo del soldado: correajes y cargadores al andar, tela al apuntar y casquillos al caer. */
import { type F32, type Rng, addClick, addNoise, addPartials, addTone, alloc, fadeEdges, hashSeed, makeRng, normalize } from './dsp';

export type Gait = 'stealth' | 'walk' | 'sprint';

/** Roce de tela: ruido de banda ancha con «granos» irregulares, no un soplido liso. */
function rustle(buf: F32, sr: number, rng: Rng, start: number, dur: number, gain: number, bright = 1): void {
  const grains = Math.max(3, Math.round(dur * 60));
  for (let i = 0; i < grains; i++) {
    const u = (i + rng()) / grains;
    addNoise(buf, sr, rng, {
      start: start + u * dur, dur: 0.05, decay: 0.008 + rng() * 0.014, attack: 0.004,
      bp: (1300 + rng() * 2600) * bright, bpQ: 0.7, gain: gain * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)) * (0.3 + rng() * 0.7),
    });
  }
}

/** Polímero contra polímero (cargadores en el chaleco): seco y sin timbre. */
function polymer(buf: F32, sr: number, rng: Rng, t: number, gain: number): void {
  addNoise(buf, sr, rng, { start: t, dur: 0.03, decay: 0.006, bp: 1100 + rng() * 700, bpQ: 1.6, gain });
  addTone(buf, sr, { start: t, dur: 0.03, f0: 420 + rng() * 160, f1: 300, gain: gain * 0.35, decay: 0.007 });
}

/** Hebilla o mosquetón. */
function buckle(buf: F32, sr: number, rng: Rng, t: number, gain: number): void {
  addClick(buf, sr, rng, t, gain * 0.8, 3000, 2);
  addPartials(buf, sr, t, 2900 + rng() * 1500, [1, 1.71, 2.6], 0.012 + rng() * 0.014, gain * 0.35, 0.08);
}

/** Movimiento del equipo con cada paso: agachado casi solo tela; corriendo golpean cargadores y hebillas. */
export function synthGear(sr: number, gait: Gait, seed = 0): F32 {
  const rng = makeRng(hashSeed('gear', gait, seed));
  const buf = alloc(sr, gait === 'sprint' ? 0.34 : 0.3);
  if (gait === 'stealth') rustle(buf, sr, rng, 0, 0.24, 0.5, 0.75);
  else if (gait === 'walk') {
    rustle(buf, sr, rng, 0, 0.22, 0.5, 0.9);
    polymer(buf, sr, rng, 0.02 + rng() * 0.05, 0.45);
    if (rng() < 0.6) buckle(buf, sr, rng, 0.05 + rng() * 0.1, 0.22);
  } else {
    rustle(buf, sr, rng, 0, 0.26, 0.7, 1.05);
    for (let i = 0; i < 3; i++) polymer(buf, sr, rng, 0.01 + i * 0.045 + rng() * 0.03, 0.7 - i * 0.12);
    for (let i = 0; i < 2; i++) buckle(buf, sr, rng, 0.03 + rng() * 0.18, 0.35);
    addTone(buf, sr, { start: 0.01, dur: 0.09, f0: 120, f1: 75, gain: 0.5, decay: 0.025 });
  }
  fadeEdges(buf, sr, 1, 25);
  normalize(buf, 0.8);
  return buf;
}

/** Subir o bajar el arma al apuntar: manga, correa y la culata contra el hombro. */
export function synthAds(sr: number, up: boolean, seed = 0): F32 {
  const rng = makeRng(hashSeed('ads', up ? 1 : 0, seed));
  const buf = alloc(sr, up ? 0.26 : 0.2);
  rustle(buf, sr, rng, 0, up ? 0.17 : 0.14, 0.6, up ? 1 : 0.8);
  if (up) {
    const t = 0.13 + rng() * 0.02;
    addTone(buf, sr, { start: t, dur: 0.08, f0: 150, f1: 95, gain: 0.55, decay: 0.022 });
    addNoise(buf, sr, rng, { start: t, dur: 0.06, decay: 0.014, lp: 1200, hp: 150, gain: 0.5 });
    polymer(buf, sr, rng, t + 0.012, 0.3);
  }
  fadeEdges(buf, sr, 2, 25);
  normalize(buf, 0.8);
  return buf;
}

export type CasingFloor = 'hard' | 'metal' | 'wood' | 'soft' | 'water';

/** Vaina de latón (o cartucho de plástico) rebotando: cada bote llega antes y más flojo que el anterior. */
export function synthCasing(sr: number, floor: CasingFloor, hull: boolean, seed = 0): F32 {
  const rng = makeRng(hashSeed('casing', floor, hull ? 1 : 0, seed));
  const buf = alloc(sr, floor === 'soft' || floor === 'water' ? 0.22 : 0.62);
  const pitch = 0.9 + rng() * 0.2;
  const hit = (t: number, g: number): void => {
    if (hull) {
      addNoise(buf, sr, rng, { start: t, dur: 0.04, decay: 0.008, bp: 1500 * pitch, bpQ: 1.8, gain: g });
      addTone(buf, sr, { start: t, dur: 0.05, f0: 760 * pitch, f1: 620 * pitch, gain: g * 0.6, decay: 0.012 });
      return;
    }
    // Un tubo pequeño de latón canta entre 4 y 12 kHz; el suelo decide cuánto lo deja sonar.
    const ring = floor === 'wood' ? 0.022 : floor === 'soft' ? 0.006 : 0.045;
    addClick(buf, sr, rng, t, g * 0.5, 4000, 1.5);
    addPartials(buf, sr, t, (4300 + rng() * 700) * pitch, [1, 1.52, 2.31], ring, g * 0.6, ring * 5);
    if (floor === 'metal') addPartials(buf, sr, t, 900 + rng() * 300, [1, 2.76, 5.4], 0.05, g * 0.35, 0.22);
    if (floor === 'wood') addTone(buf, sr, { start: t, dur: 0.05, f0: 520, f1: 380, gain: g * 0.6, decay: 0.012 });
  };
  if (floor === 'soft') {
    addNoise(buf, sr, rng, { start: 0, dur: 0.12, decay: 0.022, lp: 1500, hp: 200, gain: 0.8, attack: 0.002 });
    hit(0.001, 0.3);
  } else if (floor === 'water') {
    addTone(buf, sr, { start: 0.005, dur: 0.07, f0: 900 * pitch, f1: 1900 * pitch, gain: 0.7, decay: 0.022 });
    addNoise(buf, sr, rng, { start: 0, dur: 0.06, decay: 0.012, hp: 2000, gain: 0.35 });
  } else {
    let gap = (floor === 'wood' ? 0.085 : 0.11) + rng() * 0.05;
    let g = 1;
    for (let t = 0; t < 0.45 && g > 0.06; t += gap, gap *= 0.55 + rng() * 0.12, g *= 0.5 + rng() * 0.12) {
      hit(t, g);
      if (gap < 0.012) break;
    }
  }
  fadeEdges(buf, sr, 0, 25);
  normalize(buf, 0.8);
  return buf;
}
