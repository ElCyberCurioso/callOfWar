/** Música procedural original: pistas de menú en bucle (estéreo) con pads oscuros y pulso sutil. */
import {
  type F32,
  Biquad,
  TAU,
  clamp,
  hashSeed,
  makeRng,
  mixWrap,
  noise,
  oscSample,
  softClip,
} from './dsp';

export const MENU_BPM = 60;
export const MENU_BARS = 8;
export const MENU_SECONDS = (MENU_BARS * 4 * 60) / MENU_BPM; // 32 s

const midiToHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

interface Chord {
  bass: number;
  notes: number[];
}

// Am - Fmaj7 - Dm - E(sus/add) : oscuro, ligeramente suspendido.
const PROGRESSION: Chord[] = [
  { bass: 33, notes: [57, 60, 64, 67] },
  { bass: 29, notes: [53, 57, 60, 64] },
  { bass: 38, notes: [53, 57, 62, 65] },
  { bass: 40, notes: [56, 59, 62, 64] },
];

function renderPad(sr: number, hz: number, dur: number, pan: number, rng: () => number): [Float32Array, Float32Array] {
  const n = Math.round(dur * sr);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const detunes = [0.997, 1.004];
  const lp = new Biquad('lp', 700, 0.9, sr);
  const lp2 = new Biquad('lp', 900, 0.7, sr);
  const phases = detunes.map(() => rng());
  const attack = dur * 0.35;
  const release = dur * 0.3;
  const gl = Math.cos(((pan + 1) * Math.PI) / 4);
  const gr = Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let env = Math.min(1, t / attack);
    const left = dur - t;
    if (left < release) env *= left / release;
    env *= env;
    let s = 0;
    for (let k = 0; k < detunes.length; k++) {
      phases[k] = (phases[k] ?? 0) + (hz * (detunes[k] ?? 1)) / sr;
      s += oscSample('saw', phases[k] ?? 0) * 0.5 + oscSample('tri', phases[k] ?? 0) * 0.5;
    }
    if ((i & 255) === 0) {
      const cut = 450 + 400 * (0.5 + 0.5 * Math.sin(TAU * 0.06 * t + hz));
      lp.set(cut, 0.9);
      lp2.set(cut * 1.2, 0.7);
    }
    s = lp2.process(lp.process(s)) * env * 0.33;
    l[i] = s * gl;
    r[i] = s * gr;
  }
  return [l, r];
}

/** Pista de menú: bucle estéreo de 32 s. */
export function synthMenuMusic(sr: number, seed = 0): [F32, F32] {
  const rng = makeRng(hashSeed('menu-music', seed));
  const n = Math.round(MENU_SECONDS * sr);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const barSec = 4;
  const chordSec = 2 * barSec; // 2 compases por acorde
  PROGRESSION.forEach((chord, ci) => {
    const t0 = ci * chordSec;
    chord.notes.forEach((m, k) => {
      const pan = (k / (chord.notes.length - 1)) * 1.4 - 0.7;
      const [pl, pr] = renderPad(sr, midiToHz(m), chordSec + 2.5, pan, rng); // cola que envuelve
      mixWrap(L, pl, sr, t0 - 1.2, 0.55);
      mixWrap(R, pr, sr, t0 - 1.2, 0.55);
    });
    // Bajo: pulso sub cada 1 s (corcheas lentas), con caída.
    for (let b = 0; b < chordSec; b++) {
      const hz = midiToHz(chord.bass);
      const len = Math.round(0.9 * sr);
      const bass = new Float32Array(len);
      let ph = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        ph += (hz * (1 + 0.5 * Math.exp(-t * 40) * 0.02)) / sr;
        const env = Math.min(1, t / 0.01) * Math.exp(-t * 2.8);
        bass[i] = (Math.sin(ph * TAU) + 0.25 * Math.sin(ph * TAU * 2)) * env * (b % 4 === 0 ? 0.55 : 0.38);
      }
      mixWrap(L, bass, sr, t0 + b, 1);
      mixWrap(R, bass, sr, t0 + b, 1);
    }
  });
  // Pulso rítmico sutil: tic de hi-hat suave a contratiempo + golpe sordo cada compás.
  for (let beat = 0; beat < MENU_BARS * 4; beat++) {
    const t = beat + 0.5;
    const len = Math.round(0.09 * sr);
    const hat = new Float32Array(len);
    const f = new Biquad('hp', 7000, 0.7, sr);
    for (let i = 0; i < len; i++) hat[i] = f.process(noise(rng)) * Math.exp(-i / sr / 0.015) * 0.07;
    const side = beat % 2 === 0 ? 1 : 0.6;
    mixWrap(L, hat, sr, t, side);
    mixWrap(R, hat, sr, t, 1.2 - side * 0.4);
    if (beat % 4 === 0) {
      const klen = Math.round(0.5 * sr);
      const kick = new Float32Array(klen);
      let ph = 0;
      for (let i = 0; i < klen; i++) {
        const tt = i / sr;
        ph += (48 + 40 * Math.exp(-tt * 25)) / sr;
        kick[i] = Math.sin(ph * TAU) * Math.exp(-tt * 8) * 0.5;
      }
      mixWrap(L, kick, sr, beat, 1);
      mixWrap(R, kick, sr, beat, 1);
    }
  }
  // Textura lenta: arpegio de campana distante cada 4 s.
  const arp = [76, 79, 83, 79, 74, 77, 81, 77];
  for (let i = 0; i < arp.length; i++) {
    const hz = midiToHz(arp[i] ?? 76);
    const len = Math.round(2.5 * sr);
    const b = new Float32Array(len);
    for (let j = 0; j < len; j++) {
      const t = j / sr;
      b[j] = (Math.sin(TAU * hz * t) + 0.3 * Math.sin(TAU * hz * 2.01 * t)) * Math.exp(-t * 2.2) * 0.05;
    }
    const pan = i % 2 === 0 ? 0.7 : 0.3;
    mixWrap(L, b, sr, i * 4 + 1.5, pan);
    mixWrap(R, b, sr, i * 4 + 1.5, 1 - pan * 0.5);
    // eco ping-pong
    mixWrap(L, b, sr, i * 4 + 2.25, 0.3 * (1 - pan));
    mixWrap(R, b, sr, i * 4 + 2.0, 0.3 * pan);
  }
  softClip(L, 1.2);
  softClip(R, 1.2);
  // Normalización conjunta (mantiene imagen estéreo).
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i] ?? 0), Math.abs(R[i] ?? 0));
  const g = peak > 1e-9 ? 0.8 / peak : 1;
  for (let i = 0; i < n; i++) {
    L[i] = clamp((L[i] ?? 0) * g, -1, 1);
    R[i] = clamp((R[i] ?? 0) * g, -1, 1);
  }
  return [L, R];
}
