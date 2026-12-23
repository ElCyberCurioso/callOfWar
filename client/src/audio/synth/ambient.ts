/** Bucles ambientales por mapa/clima. Mono, sin costuras (crossfade de cola con cabeza). */
import type { AmbientDetail, AmbientId } from '../soundKeys';
import {
  type F32,
  Biquad,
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
  noise,
  normalize,
  smoothNoiseTrack,
} from './dsp';

/** Duración final del loop (s) por ambiente. */
export const AMBIENT_SECONDS = 16;
const XFADE = 1.5;

/** Ruido filtrado continuo con modulación de amplitud (valores 0..1 por muestra). */
function modNoise(
  out: Float32Array,
  rng: () => number,
  sr: number,
  filters: Biquad[],
  amp: number,
  mod?: Float32Array,
  floor = 0,
): void {
  for (let i = 0; i < out.length; i++) {
    let x = noise(rng);
    for (const f of filters) x = f.process(x);
    const m = mod ? floor + (1 - floor) * (mod[i] ?? 0) : 1;
    out[i] = (out[i] ?? 0) + x * amp * m;
  }
  void sr;
}

function lfo(n: number, sr: number, hz: number, phase = 0): F32 {
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = 0.5 + 0.5 * Math.sin(TAU * hz * (i / sr) + phase);
  return o;
}

export function synthAmbient(sr: number, id: AmbientId, seed = 0): F32 {
  const rng = makeRng(hashSeed('ambient', id, seed));
  const total = AMBIENT_SECONDS + XFADE;
  const raw = alloc(sr, total);
  const n = raw.length;
  switch (id) {
    case 'foundry': {
      // Zumbido de red 50 Hz + armónicos, rumor de maquinaria y golpes metálicos lejanos.
      for (const [f, g] of [[50, 0.06], [100, 0.09], [150, 0.06], [200, 0.05], [300, 0.03]] as const) {
        addTone(raw, sr, { start: 0, dur: total, f0: f, gain: g, decay: 0, attack: 0.001 });
      }
      modNoise(raw, rng, sr, [new Biquad('lp', 260, 0.7, sr), new Biquad('hp', 30, 0.7, sr)], 0.9, smoothNoiseTrack(n, sr, rng, 0.4), 0.5);
      // Viento entre las naves.
      modNoise(raw, rng, sr, [new Biquad('bp', 520, 0.6, sr)], 0.3, smoothNoiseTrack(n, sr, rng, 0.25), 0.25);
      modNoise(raw, rng, sr, [new Biquad('bp', 1800, 1.0, sr)], 0.06, smoothNoiseTrack(n, sr, rng, 0.8));
      // Prensa/martillo periódico (cada 4 s exacto: loop seamless por construcción de periodo)
      for (let k = 0; k < Math.ceil(total / 4); k++) {
        const t = 0.7 + k * 4 + (k % 2) * 0.0;
        addTone(raw, sr, { start: t, dur: 0.6, f0: 70, f1: 38, gain: 0.7, decay: 0.15 });
        addNoise(raw, sr, rng, { start: t, dur: 0.3, decay: 0.07, lp: 900, hp: 50, gain: 0.6 });
        addPartials(raw, sr, t + 0.02, 420, [1, 2.76, 5.4], 0.25, 0.12, 0.8);
      }
      // Clanks lejanos aleatorios
      for (let k = 0; k < 6; k++) {
        const t = rng() * total;
        addPartials(raw, sr, t, 500 + rng() * 700, [1, 2.76, 5.4], 0.15, 0.06, 0.5);
      }
      filterInPlace(raw, 'lp', 3500, 0.7, sr);
      break;
    }
    case 'skyline': {
      // Viento urbano en altura + tráfico lejano + bocina distante.
      const gust = smoothNoiseTrack(n, sr, rng, 0.25);
      modNoise(raw, rng, sr, [new Biquad('bp', 500, 0.6, sr), new Biquad('lp', 1400, 0.7, sr)], 1.0, gust, 0.25);
      modNoise(raw, rng, sr, [new Biquad('bp', 1800, 2.0, sr)], 0.12, smoothNoiseTrack(n, sr, rng, 0.35), 0.1);
      const traffic = smoothNoiseTrack(n, sr, rng, 0.15);
      modNoise(raw, rng, sr, [new Biquad('lp', 180, 0.8, sr), new Biquad('lp', 240, 0.8, sr)], 1.4, traffic, 0.5);
      modNoise(raw, rng, sr, [new Biquad('bp', 700, 0.8, sr)], 0.16, traffic, 0.2);
      for (let k = 0; k < 2; k++) {
        const t = 3 + k * 8 + rng() * 2;
        addTone(raw, sr, { start: t, dur: 0.5, f0: 420, gain: 0.04, attack: 0.03, decay: 0.3, wave: 'saw' });
        addTone(raw, sr, { start: t, dur: 0.5, f0: 530, gain: 0.03, attack: 0.03, decay: 0.3, wave: 'saw' });
      }
      filterInPlace(raw, 'lp', 3000, 0.7, sr);
      break;
    }
    case 'whiteout': {
      // Viento nevado cortante con silbido y siseo de nieve.
      const gust = smoothNoiseTrack(n, sr, rng, 0.2);
      const w = new Float32Array(n);
      const fBp = new Biquad('bp', 600, 1.0, sr);
      for (let i = 0; i < n; i++) {
        const g = gust[i] ?? 0;
        if ((i & 63) === 0) fBp.set(350 + g * 650, 1.1);
        w[i] = fBp.process(noise(rng)) * (0.35 + 0.65 * g) * 1.5;
      }
      for (let i = 0; i < n; i++) raw[i] = (raw[i] ?? 0) + (w[i] ?? 0);
      // Silbido
      const whistle = new Biquad('bp', 1400, 14, sr);
      const hiss = new Biquad('hp', 4500, 0.7, sr);
      for (let i = 0; i < n; i++) {
        const g = gust[i] ?? 0;
        if ((i & 63) === 0) whistle.set(1100 + g * 900, 14);
        raw[i] = (raw[i] ?? 0) + whistle.process(noise(rng)) * 0.9 * g * g + hiss.process(noise(rng)) * 0.05 * (0.4 + g);
      }
      modNoise(raw, rng, sr, [new Biquad('lp', 150, 0.7, sr)], 0.5, gust, 0.4);
      break;
    }
    case 'terminal': {
      // Zumbido de estación con eco, rumor lejano de trenes y goteos.
      for (const [f, g] of [[60, 0.06], [120, 0.08], [180, 0.05], [240, 0.04]] as const) {
        addTone(raw, sr, { start: 0, dur: total, f0: f, gain: g, decay: 0, vib: [0.2, 0.002] });
      }
      addTone(raw, sr, { start: 0, dur: total, f0: 8000, gain: 0.004, decay: 0 }); // fluorescente
      const rumble = new Float32Array(n);
      for (let k = 0; k < 2; k++) {
        const t = 2 + k * 8.5;
        const len = 5;
        const s0 = Math.round(t * sr);
        const f = new Biquad('lp', 120, 0.8, sr);
        for (let i = 0; i < len * sr && s0 + i < n; i++) {
          const u = i / (len * sr);
          rumble[s0 + i] = f.process(noise(rng)) * Math.pow(Math.sin(Math.PI * u), 2) * 1.3;
        }
      }
      for (let i = 0; i < n; i++) raw[i] = (raw[i] ?? 0) + (rumble[i] ?? 0);
      modNoise(raw, rng, sr, [new Biquad('bp', 380, 0.6, sr)], 0.45, smoothNoiseTrack(n, sr, rng, 0.3), 0.3);
      for (let k = 0; k < 5; k++) {
        const t = rng() * total;
        addPartials(raw, sr, t, 1500 + rng() * 800, [1, 1.5], 0.04, 0.05, 0.2);
        addPartials(raw, sr, t + 0.17, 1500, [1], 0.06, 0.02, 0.3);
      }
      filterInPlace(raw, 'lp', 4000, 0.7, sr);
      break;
    }
    case 'mirage': {
      // Viento seco de desierto, polvo siseando, algún aleteo de lona.
      const gust = smoothNoiseTrack(n, sr, rng, 0.18);
      modNoise(raw, rng, sr, [new Biquad('bp', 450, 0.5, sr), new Biquad('lp', 1200, 0.7, sr)], 1.1, gust, 0.2);
      modNoise(raw, rng, sr, [new Biquad('hp', 3500, 0.7, sr), new Biquad('lp', 9000, 0.7, sr)], 0.12, gust, 0.1);
      modNoise(raw, rng, sr, [new Biquad('lp', 120, 0.7, sr)], 0.5, gust, 0.3);
      for (let k = 0; k < 3; k++) {
        const t = 1 + rng() * (total - 3);
        const flap = smoothNoiseTrack(Math.round(sr * 1.2), sr, rng, 18);
        const fl = new Float32Array(Math.round(sr * 1.2));
        const f = new Biquad('bp', 900, 0.8, sr);
        for (let i = 0; i < fl.length; i++) fl[i] = f.process(noise(rng)) * (flap[i] ?? 0) * Math.sin((Math.PI * i) / fl.length) * 0.12;
        const s0 = Math.round(t * sr);
        for (let i = 0; i < fl.length && s0 + i < n; i++) raw[s0 + i] = (raw[s0 + i] ?? 0) + (fl[i] ?? 0);
      }
      break;
    }
    case 'blackcurrent': {
      // Lluvia densa + oleaje periódico + gotas + viento bajo.
      const rainEnv = smoothNoiseTrack(n, sr, rng, 0.3);
      modNoise(raw, rng, sr, [new Biquad('hp', 1800, 0.7, sr), new Biquad('lp', 9000, 0.7, sr)], 0.35, rainEnv, 0.65);
      modNoise(raw, rng, sr, [new Biquad('bp', 700, 0.6, sr)], 0.35, rainEnv, 0.7);
      const wave = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const u = (i / sr / 7) % 1; // oleaje ~7 s
        wave[i] = Math.pow(Math.sin(Math.PI * u), 2);
      }
      modNoise(raw, rng, sr, [new Biquad('lp', 500, 0.7, sr), new Biquad('lp', 700, 0.7, sr)], 1.1, wave, 0.2);
      modNoise(raw, rng, sr, [new Biquad('bp', 2200, 0.6, sr)], 0.12, wave, 0);
      for (let k = 0; k < 40; k++) {
        const t = rng() * total;
        addClick(raw, sr, rng, t, 0.06 + rng() * 0.08, 1500 + rng() * 3000, 2);
      }
      modNoise(raw, rng, sr, [new Biquad('lp', 130, 0.7, sr)], 0.6, lfo(n, sr, 0.09), 0.3);
      break;
    }
  }
  const out = makeLoop(raw, Math.round(XFADE * sr));
  normalize(out, 0.7);
  return out;
}

/** Interior: zumbido de red y de tubos fluorescentes, ventilación y un hilo de aire. Nunca hay silencio. */
export function synthHum(sr: number, seed = 0): F32 {
  const rng = makeRng(hashSeed('hum', seed));
  const total = 8 + XFADE;
  const raw = alloc(sr, total);
  for (const [f, g] of [[50, 0.04], [100, 0.1], [200, 0.07], [300, 0.06], [400, 0.035], [700, 0.02]] as const) {
    addTone(raw, sr, { start: 0, dur: total, f0: f, gain: g, decay: 0, attack: 0.001, vib: [0.13, 0.0008] });
  }
  modNoise(raw, rng, sr, [new Biquad('bp', 240, 0.8, sr)], 0.55, smoothNoiseTrack(raw.length, sr, rng, 0.5), 0.7);
  modNoise(raw, rng, sr, [new Biquad('bp', 1500, 0.6, sr)], 0.09, smoothNoiseTrack(raw.length, sr, rng, 0.7), 0.5);
  const out = makeLoop(raw, Math.round(XFADE * sr));
  normalize(out, 0.7);
  return out;
}

/** Sucesos sueltos y lejanos sobre el fondo: el motor los lanza al azar en una dirección cualquiera. */
export function synthAmbientDetail(sr: number, id: AmbientDetail, seed = 0): F32 {
  const rng = makeRng(hashSeed('amb', id, seed));
  let buf: F32;
  switch (id) {
    case 'amb_bird': {
      buf = alloc(sr, 1.6);
      const base = 2300 + rng() * 1500;
      const notes = 3 + Math.floor(rng() * 4);
      for (let i = 0, t = 0.05; i < notes && t < 1.3; i++, t += 0.12 + rng() * 0.16) {
        const f = base * (0.85 + rng() * 0.35);
        addTone(buf, sr, { start: t, dur: 0.07 + rng() * 0.07, f0: f, f1: f * (0.75 + rng() * 0.6), gain: 0.5 + rng() * 0.4, attack: 0.012, decay: 0.08, vib: [28 + rng() * 25, 0.03] });
      }
      filterInPlace(buf, 'lp', 5200, 0.7, sr);
      break;
    }
    case 'amb_gust': {
      buf = alloc(sr, 4.5);
      const f = new Biquad('bp', 500, 0.8, sr);
      const w = smoothNoiseTrack(buf.length, sr, rng, 2.2);
      for (let i = 0; i < buf.length; i++) {
        const env = Math.sin((Math.PI * i) / buf.length) ** 2;
        if ((i & 63) === 0) f.set(280 + env * 520 + (w[i] ?? 0) * 180, 0.9);
        buf[i] = f.process(noise(rng)) * env * (0.6 + 0.4 * (w[i] ?? 0));
      }
      break;
    }
    case 'amb_city': {
      // Sirena o claxon a varias manzanas: casi sin agudos y con ecos.
      buf = alloc(sr, 5);
      if (rng() < 0.55) {
        for (let k = 0; k < 4; k++) {
          const t = 0.1 + k * 1.05;
          addTone(buf, sr, { start: t, dur: 0.52, f0: 620, f1: 940, gain: 0.4, decay: 0, attack: 0.05, wave: 'tri' });
          addTone(buf, sr, { start: t + 0.52, dur: 0.52, f0: 940, f1: 620, gain: 0.4, decay: 0, attack: 0.02, wave: 'tri' });
        }
        for (let i = 0; i < buf.length; i++) buf[i] = (buf[i] ?? 0) * Math.sin((Math.PI * i) / buf.length);
      } else {
        const f = 330 + rng() * 110;
        for (const t of [0.1, 0.75]) for (const r of [1, 1.26]) addTone(buf, sr, { start: t, dur: 0.4, f0: f * r, gain: 0.35, decay: 0, attack: 0.03, wave: 'saw' });
      }
      addEchoes(buf, sr, [[0.21, 0.5], [0.47, 0.35], [0.83, 0.2]]);
      filterInPlace(buf, 'lp', 900, 0.7, sr);
      filterInPlace(buf, 'lp', 1300, 0.7, sr);
      break;
    }
    case 'amb_creak': {
      // Estructura metálica dilatándose: fricción a tirones y un golpe final.
      buf = alloc(sr, 1.8);
      const f = 190 + rng() * 160;
      for (let t = 0.05, gap = 0.05; t < 1.1; t += gap, gap = 0.018 + rng() * 0.05) {
        addPartials(buf, sr, t, f * (1 + t * 0.25), [1, 2.3, 3.7], 0.03, 0.25 + rng() * 0.3, 0.16);
      }
      addPartials(buf, sr, 1.2, f * 0.8, [1, 2.76, 5.4], 0.12, 0.6, 0.55);
      filterInPlace(buf, 'lp', 2400, 0.7, sr);
      break;
    }
    case 'amb_drip': {
      buf = alloc(sr, 0.9);
      const f = 900 + rng() * 700;
      addTone(buf, sr, { start: 0.01, dur: 0.06, f0: f, f1: f * 1.9, gain: 0.8, decay: 0.02, attack: 0.002 });
      addEchoes(buf, sr, [[0.09, 0.4], [0.19, 0.25], [0.34, 0.14], [0.52, 0.07]]);
      break;
    }
  }
  fadeEdges(buf, sr, 4, 60);
  normalize(buf, 0.8);
  return buf;
}
