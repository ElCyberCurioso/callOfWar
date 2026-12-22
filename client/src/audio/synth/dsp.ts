/**
 * Primitivas DSP puras (sin Web Audio). Todo trabaja sobre Float32Array mono.
 * Determinista: el ruido sale de un PRNG con semilla.
 */

export type F32 = Float32Array<ArrayBuffer>;
export type Rng = () => number;

const TAU = Math.PI * 2;

/** mulberry32: PRNG rápido y determinista. Devuelve [0,1). */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash FNV-1a de partes mixtas -> semilla uint32. */
export function hashSeed(...parts: (string | number)[]): number {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = typeof p === 'number' ? p.toString(36) : p;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    h ^= 0x7f;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const noise = (rng: Rng): number => rng() * 2 - 1;

export function alloc(sr: number, seconds: number): F32 {
  return new Float32Array(Math.max(1, Math.round(sr * seconds)));
}

// ---------------------------------------------------------------- filtros

export type BiquadType = 'lp' | 'hp' | 'bp' | 'notch';

/** Biquad RBJ. `set` permite barridos baratos (recalcular cada N muestras). */
export class Biquad {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(
    private readonly type: BiquadType,
    freq: number,
    q: number,
    private readonly sr: number,
  ) {
    this.set(freq, q);
  }

  set(freq: number, q = 0.7071): void {
    const f = clamp(freq, 10, this.sr * 0.45);
    const w = (TAU * f) / this.sr;
    const cw = Math.cos(w);
    const alpha = Math.sin(w) / (2 * Math.max(0.05, q));
    let b0: number, b1: number, b2: number;
    switch (this.type) {
      case 'lp':
        b0 = (1 - cw) / 2;
        b1 = 1 - cw;
        b2 = b0;
        break;
      case 'hp':
        b0 = (1 + cw) / 2;
        b1 = -(1 + cw);
        b2 = b0;
        break;
      case 'bp':
        b0 = alpha;
        b1 = 0;
        b2 = -alpha;
        break;
      default:
        b0 = 1;
        b1 = -2 * cw;
        b2 = 1;
        break;
    }
    const a0 = 1 + alpha;
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Filtra un buffer entero in-place. */
export function filterInPlace(buf: Float32Array, type: BiquadType, freq: number, q: number, sr: number): void {
  const f = new Biquad(type, freq, q, sr);
  for (let i = 0; i < buf.length; i++) buf[i] = f.process(buf[i] ?? 0);
}

// ---------------------------------------------------------------- mezcla / utilidades

/** Suma src en dst con offset (en segundos) y ganancia. Recorta si se pasa. */
export function mixInto(dst: Float32Array, src: Float32Array, sr: number, offsetSec: number, gain = 1): void {
  const off = Math.round(offsetSec * sr);
  for (let i = 0; i < src.length; i++) {
    const j = i + off;
    if (j < 0) continue;
    if (j >= dst.length) break;
    dst[j] = (dst[j] ?? 0) + (src[i] ?? 0) * gain;
  }
}

/** Suma con envoltura circular (para loops perfectos). */
export function mixWrap(dst: Float32Array, src: Float32Array, sr: number, offsetSec: number, gain = 1): void {
  const n = dst.length;
  const off = Math.round(offsetSec * sr);
  for (let i = 0; i < src.length; i++) {
    const j = (((i + off) % n) + n) % n;
    dst[j] = (dst[j] ?? 0) + (src[i] ?? 0) * gain;
  }
}

export function peakOf(buf: Float32Array): number {
  let p = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i] ?? 0);
    if (a > p) p = a;
  }
  return p;
}

/** Elimina NaN/Infinity y normaliza el pico a `peak`. */
export function normalize(buf: Float32Array, peak = 0.9): void {
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i] ?? 0;
    if (!Number.isFinite(v)) buf[i] = 0;
  }
  const p = peakOf(buf);
  if (p < 1e-9) return;
  const g = peak / p;
  for (let i = 0; i < buf.length; i++) buf[i] = (buf[i] ?? 0) * g;
}

/** Saturación suave tanh (peso/punch). */
export function softClip(buf: Float32Array, drive = 1.5): void {
  const norm = 1 / Math.tanh(drive);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh((buf[i] ?? 0) * drive) * norm;
}

/** Fundidos de entrada/salida (ms) para evitar clics. */
export function fadeEdges(buf: Float32Array, sr: number, inMs = 1, outMs = 8): void {
  const fi = Math.min(buf.length, Math.round((inMs / 1000) * sr));
  const fo = Math.min(buf.length, Math.round((outMs / 1000) * sr));
  for (let i = 0; i < fi; i++) buf[i] = (buf[i] ?? 0) * (i / fi);
  for (let i = 0; i < fo; i++) {
    const j = buf.length - 1 - i;
    buf[j] = (buf[j] ?? 0) * (i / fo);
  }
}

/** Convierte un segmento largo L en un loop de longitud L-F con costura por crossfade (potencia constante). */
export function makeLoop(x: Float32Array, fadeSamples: number): F32 {
  const f = Math.min(fadeSamples, Math.floor(x.length / 3));
  const n = x.length - f;
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = x[i] ?? 0;
  for (let i = 0; i < f; i++) {
    const t = i / f;
    const wIn = Math.sin(t * Math.PI * 0.5);
    const wOut = Math.cos(t * Math.PI * 0.5);
    y[i] = (x[i] ?? 0) * wIn + (x[n + i] ?? 0) * wOut;
  }
  return y;
}

// ---------------------------------------------------------------- generadores de capas

export type Wave = 'sine' | 'square' | 'saw' | 'tri';

export function oscSample(wave: Wave, phase: number): number {
  const p = phase - Math.floor(phase);
  switch (wave) {
    case 'sine':
      return Math.sin(p * TAU);
    case 'square':
      return p < 0.5 ? 1 : -1;
    case 'saw':
      return p * 2 - 1;
    default:
      return 1 - 4 * Math.abs(p - 0.5);
  }
}

export interface ToneOpts {
  start: number;
  dur: number;
  f0: number;
  /** Frecuencia final (barrido exponencial). Por defecto = f0. */
  f1?: number;
  wave?: Wave;
  gain?: number;
  /** Ataque (s). */
  attack?: number;
  /** Constante de caída exponencial (s). 0 = sostenido hasta el final con release corto. */
  decay?: number;
  /** Vibrato: [hz, profundidad relativa]. */
  vib?: [number, number];
}

/** Tono con envolvente (suma sobre buf). */
export function addTone(buf: Float32Array, sr: number, o: ToneOpts): void {
  const s0 = Math.max(0, Math.round(o.start * sr));
  const n = Math.round(o.dur * sr);
  const wave = o.wave ?? 'sine';
  const gain = o.gain ?? 1;
  const atk = Math.max(0.0005, o.attack ?? 0.002);
  const f1 = o.f1 ?? o.f0;
  const rel = Math.min(0.01, o.dur * 0.2);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const idx = s0 + i;
    if (idx >= buf.length) break;
    const t = i / sr;
    const u = n > 1 ? i / (n - 1) : 0;
    let f = o.f1 === undefined ? o.f0 : o.f0 * Math.pow(f1 / o.f0, u);
    if (o.vib) f *= 1 + o.vib[1] * Math.sin(TAU * o.vib[0] * t);
    phase += f / sr;
    let env = t < atk ? t / atk : 1;
    if (o.decay && o.decay > 0) env *= Math.exp(-(t - 0) / o.decay);
    const left = o.dur - t;
    if (left < rel) env *= left / rel;
    buf[idx] = (buf[idx] ?? 0) + oscSample(wave, phase) * env * gain;
  }
}

export interface NoiseOpts {
  start: number;
  dur: number;
  gain?: number;
  attack?: number;
  /** Constante de caída exponencial (s). */
  decay: number;
  lp?: number;
  hp?: number;
  bp?: number;
  bpQ?: number;
  /** Barrido del filtro principal (lp o bp) hacia este valor. */
  sweepTo?: number;
}

/** Ráfaga de ruido filtrado con envolvente exponencial. */
export function addNoise(buf: Float32Array, sr: number, rng: Rng, o: NoiseOpts): void {
  const s0 = Math.max(0, Math.round(o.start * sr));
  const n = Math.round(o.dur * sr);
  const gain = o.gain ?? 1;
  const atk = Math.max(0.0003, o.attack ?? 0.0005);
  const lp = o.lp !== undefined ? new Biquad('lp', o.lp, 0.7071, sr) : null;
  const hp = o.hp !== undefined ? new Biquad('hp', o.hp, 0.7071, sr) : null;
  const bp = o.bp !== undefined ? new Biquad('bp', o.bp, o.bpQ ?? 1.2, sr) : null;
  const main = bp ?? lp;
  const base = o.bp ?? o.lp ?? 0;
  const rel = Math.min(0.01, o.dur * 0.2);
  for (let i = 0; i < n; i++) {
    const idx = s0 + i;
    if (idx >= buf.length) break;
    const t = i / sr;
    if (o.sweepTo !== undefined && main && (i & 15) === 0) {
      const f = base * Math.pow(o.sweepTo / base, i / Math.max(1, n - 1));
      main.set(f, bp ? (o.bpQ ?? 1.2) : 0.7071);
    }
    let x = noise(rng);
    if (hp) x = hp.process(x);
    if (lp) x = lp.process(x);
    if (bp) x = bp.process(x);
    let env = (t < atk ? t / atk : 1) * Math.exp(-t / o.decay);
    const left = o.dur - t;
    if (left < rel) env *= left / rel;
    buf[idx] = (buf[idx] ?? 0) + x * env * gain;
  }
}

/** Clic corto (impulso filtrado) — transitorio. */
export function addClick(buf: Float32Array, sr: number, rng: Rng, start: number, gain: number, hpHz = 1500, lenMs = 3): void {
  const f = new Biquad('hp', hpHz, 0.7071, sr);
  const s0 = Math.round(start * sr);
  const n = Math.max(2, Math.round((lenMs / 1000) * sr));
  for (let i = 0; i < n; i++) {
    const idx = s0 + i;
    if (idx < 0 || idx >= buf.length) continue;
    const env = Math.exp((-i / n) * 4);
    buf[idx] = (buf[idx] ?? 0) + f.process(noise(rng)) * env * gain;
  }
}

/** Parciales inarmónicos (campana/metal) con decaimiento. */
export function addPartials(
  buf: Float32Array,
  sr: number,
  start: number,
  base: number,
  ratios: readonly number[],
  decay: number,
  gain: number,
  dur = decay * 5,
): void {
  for (let k = 0; k < ratios.length; k++) {
    const r = ratios[k] ?? 1;
    addTone(buf, sr, {
      start,
      dur,
      f0: base * r,
      gain: gain / (1 + k * 0.6),
      decay: decay / (1 + k * 0.35),
      attack: 0.0006,
    });
  }
}

/** Eco multi-tap in-place (sobre copia). taps: [retardo s, ganancia]. */
export function addEchoes(buf: Float32Array, sr: number, taps: readonly (readonly [number, number])[]): void {
  const copy = new Float32Array(buf);
  for (const [d, g] of taps) mixInto(buf, copy, sr, d, g);
}

/** Reverb Schroeder ligera (4 peines + 2 pasa-todo). Opera in-place; el buffer debe incluir espacio para la cola. */
export function reverb(buf: Float32Array, sr: number, room: number, wet: number, damp = 0.4): void {
  const dry = new Float32Array(buf);
  const combMs = [29.7, 37.1, 41.1, 43.7];
  const fb = clamp(0.6 + room * 0.34, 0.5, 0.95);
  const out = new Float32Array(buf.length);
  for (const ms of combMs) {
    const len = Math.max(1, Math.round(((ms * (0.7 + room * 0.6)) / 1000) * sr));
    const line = new Float32Array(len);
    let pos = 0;
    let lpState = 0;
    for (let i = 0; i < dry.length; i++) {
      const y = line[pos] ?? 0;
      lpState = y * (1 - damp) + lpState * damp;
      line[pos] = (dry[i] ?? 0) + lpState * fb;
      pos = (pos + 1) % len;
      out[i] = (out[i] ?? 0) + y * 0.25;
    }
  }
  for (const ms of [5.0, 1.7]) {
    const len = Math.max(1, Math.round((ms / 1000) * sr));
    const line = new Float32Array(len);
    let pos = 0;
    for (let i = 0; i < out.length; i++) {
      const d = line[pos] ?? 0;
      const x = out[i] ?? 0;
      const y = -x * 0.5 + d;
      line[pos] = x + d * 0.5;
      pos = (pos + 1) % len;
      out[i] = y;
    }
  }
  for (let i = 0; i < buf.length; i++) buf[i] = (dry[i] ?? 0) + (out[i] ?? 0) * wet;
}

/** Ruido de baja frecuencia suave (valor 0..1 variable lentamente) — para ráfagas de viento. */
export function smoothNoiseTrack(n: number, sr: number, rng: Rng, rateHz: number): F32 {
  const out = new Float32Array(n);
  const step = Math.max(1, Math.round(sr / rateHz));
  let a = rng();
  let b = rng();
  for (let i = 0; i < n; i++) {
    const k = i % step;
    if (k === 0 && i > 0) {
      a = b;
      b = rng();
    }
    const t = k / step;
    const s = t * t * (3 - 2 * t);
    out[i] = a + (b - a) * s;
  }
  return out;
}

export { TAU };
