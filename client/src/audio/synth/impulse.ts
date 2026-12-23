/** Respuestas al impulso para la reverberación por convolución: sala metálica, nave y campo abierto. */
import { type F32, addPartials, alloc, filterInPlace, hashSeed, makeRng, noise, normalize } from './dsp';

export const SPACES = ['room', 'hall', 'open'] as const;
export type Space = (typeof SPACES)[number];

interface SpaceModel {
  /** Tiempo (s) hasta caer 60 dB y retardo del primer rebote. */
  rt60: number;
  predelay: number;
  /** Paso bajo al principio y al final de la cola: el aire y las paredes se comen los agudos. */
  lp0: number;
  lp1: number;
  /** Rebotes sueltos [desde, hasta] s y su nivel frente a la cola difusa. */
  taps: readonly [number, number, number];
  tapGain: number;
  diffuse: number;
}

export const SPACE_MODELS: Record<Space, SpaceModel> = {
  room: { rt60: 0.45, predelay: 0.002, lp0: 9000, lp1: 3500, taps: [9, 0.003, 0.04], tapGain: 0.9, diffuse: 0.6 },
  hall: { rt60: 1.5, predelay: 0.014, lp0: 6000, lp1: 1500, taps: [10, 0.015, 0.14], tapGain: 0.7, diffuse: 0.45 },
  open: { rt60: 2.2, predelay: 0.06, lp0: 2600, lp1: 500, taps: [9, 0.08, 0.95], tapGain: 1, diffuse: 0.07 },
};

/** Estéreo con canales incorrelados (la sala envuelve en vez de sonar en el centro). */
export function synthImpulse(sr: number, space: Space, seed = 0): [F32, F32] {
  const m = SPACE_MODELS[space];
  const channel = (ch: number): F32 => {
    const rng = makeRng(hashSeed('impulse', space, ch, seed));
    const buf = alloc(sr, m.rt60 * 1.1);
    const k = 6.91 / m.rt60;
    const s0 = Math.round(m.predelay * sr);
    // Cola difusa; un polo que se va cerrando hace de absorción.
    let y = 0;
    for (let i = s0; i < buf.length; i++) {
      const t = (i - s0) / sr;
      const u = i / buf.length;
      const a = 1 - Math.exp((-2 * Math.PI * (m.lp0 + (m.lp1 - m.lp0) * Math.sqrt(u))) / sr);
      y += a * (noise(rng) - y);
      buf[i] = y * Math.exp(-k * t) * m.diffuse * Math.min(1, t / 0.004);
    }
    const [n, from, to] = m.taps;
    for (let i = 0; i < n; i++) {
      const u = (i + rng() * 0.8) / n;
      const t = from + (to - from) * u ** 1.3;
      const g = m.tapGain * Math.exp(-k * t * 0.8) * (0.6 + rng() * 0.4) * (rng() < 0.5 ? -1 : 1);
      // A campo abierto cada eco llega ya difuminado por la fachada que lo devuelve.
      const smear = Math.max(1, Math.round((space === 'open' ? 0.006 + u * 0.03 : 0.0006) * sr));
      const at = Math.round(t * sr);
      let z = 0;
      const a = 1 - Math.exp((-2 * Math.PI * (m.lp0 + (m.lp1 - m.lp0) * u)) / sr);
      for (let j = 0; j < smear * 4 && at + j < buf.length; j++) {
        z += a * ((smear > 60 ? noise(rng) : j === 0 ? 1 : 0) - z);
        buf[at + j] = (buf[at + j] ?? 0) + z * g * Math.exp(-j / smear);
      }
    }
    // Las salas de chapa cantan en unas pocas frecuencias.
    if (space === 'room') addPartials(buf, sr, 0.004, 410 + ch * 23, [1, 1.83, 2.9], 0.07, 0.05, 0.4);
    filterInPlace(buf, 'hp', space === 'open' ? 110 : 160, 0.7071, sr);
    normalize(buf, 0.9);
    return buf;
  };
  return [channel(0), channel(1)];
}
