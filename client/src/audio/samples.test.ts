import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '@zf/shared/content/weapons';
import { SampleBank } from './sampleBank';
import { SAMPLES } from './samples.generated';
import { SHOT_CUT_SEC, SHOT_SAMPLES, sampleGain, sampleOfKey, samplePitch, shotSample, splitShot } from './samples';
import { allSoundKeys } from './soundKeys';

const buf = (tag: string): AudioBuffer => ({ tag }) as unknown as AudioBuffer;
const ok = (body: string): Response => new Response(body);
const decode = (b: ArrayBuffer): Promise<AudioBuffer> => {
  const s = new TextDecoder().decode(b);
  return s === 'roto' ? Promise.reject(new Error('formato')) : Promise.resolve(buf(s));
};

describe('nombres de las grabaciones', () => {
  it('las variantes numeradas y las claves emparentadas comparten grabación', () => {
    expect(sampleOfKey('step_concrete_3')).toBe('step_concrete');
    expect(sampleOfKey('sprint_water_1')).toBe('sprint_water');
    expect(sampleOfKey('impact_metal_4')).toBe('impact_metal');
    expect(sampleOfKey('grenade_bounce_tile')).toBe('grenade_bounce_hard');
    expect(sampleOfKey('grenade_bounce_sand')).toBe('grenade_bounce_soft');
    expect(sampleOfKey('thunder_2')).toBe('thunder');
    expect(sampleOfKey('ads_out')).toBe('ads_move');
    expect(sampleOfKey('explosion_stun')).toBe('explosion_flash');
    expect(sampleOfKey('ui_armor_hit')).toBe('armor_hit');
    expect(sampleOfKey('reload_mag_in')).toBe('reload_mag_in');
  });

  it('cada fichero del manifiesto existe y algo del juego lo usa', () => {
    const used = new Set([...allSoundKeys().map(sampleOfKey), ...SHOT_SAMPLES]);
    for (const [name, takes] of Object.entries(SAMPLES)) {
      expect(used.has(name), name).toBe(true);
      for (let i = 1; i <= takes; i++) expect(existsSync(join(import.meta.dirname, `../../public/audio/${name}_${i}.ogg`)), `${name}_${i}`).toBe(true);
    }
  });

  it('cada familia de armas tiene varias tomas de disparo, para que no se repita la misma', () => {
    for (const kind of new Set(WEAPONS.map((w) => w.sound.kind))) expect(SAMPLES[shotSample(kind, 'out')], kind).toBeGreaterThanOrEqual(3);
  });

  it('solo corrigen volumen los sonidos que lo necesitan', () => {
    expect(sampleGain('impact_metal')).toBeGreaterThan(1);
    expect(sampleGain('grenade_bounce_soft')).toBeLessThan(1);
    expect(sampleGain('step_concrete')).toBe(1);
  });

  it('las armas de una familia se reparten alrededor del tono original de la grabación', () => {
    for (const w of WEAPONS) {
      const p = samplePitch(w.sound);
      expect(p, w.id).toBeGreaterThan(0.8);
      expect(p, w.id).toBeLessThan(1.2);
    }
  });
});

describe('corte del disparo', () => {
  it('golpe y cola, uno detrás de otro, reconstruyen la toma', () => {
    const rate = 1000;
    const src = Float32Array.from({ length: 900 }, (_, i) => Math.sin(i * 0.7) * Math.exp(-i / 300));
    const { body, tail } = splitShot(src, rate);
    const at = Math.round(SHOT_CUT_SEC * rate);
    const sum = new Float32Array(src.length);
    body.forEach((v, i) => { sum[i] = (sum[i] ?? 0) + v; });
    tail?.forEach((v, i) => { sum[at + i] = (sum[at + i] ?? 0) + v; });
    let worst = 0;
    src.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - (sum[i] ?? 0))); });
    expect(worst).toBeLessThan(1e-6);
    expect(body.length).toBeLessThan(src.length / 2);
  });
  it('una toma más corta que el corte va entera en el golpe', () => {
    const src = new Float32Array(100).fill(0.5);
    const { body, tail } = splitShot(src, 1000);
    expect(tail).toBeNull();
    expect([...body]).toEqual([...src]);
  });
});

describe('banco de grabaciones', () => {
  it('carga todas las tomas una sola vez, aunque se pidan a la vez', async () => {
    const asked: string[] = [];
    const bank = new SampleBank({ paso: 3 }, (f) => { asked.push(f); return Promise.resolve(ok(f)); }, decode);
    expect(bank.get('paso')).toEqual([]);
    expect(await Promise.all([bank.load('paso'), bank.load('paso')])).toEqual([true, true]);
    expect(await bank.load('paso')).toBe(true);
    expect(asked).toEqual(['paso_1.ogg', 'paso_2.ogg', 'paso_3.ogg']);
    expect(bank.get('paso')).toHaveLength(3);
  });
  it('si falta o no se entiende una toma, quedan las demás', async () => {
    const bank = new SampleBank({ x: 3 }, (f) => Promise.resolve(f === 'x_1.ogg' ? new Response('', { status: 404 }) : ok(f === 'x_2.ogg' ? 'roto' : f)), decode);
    expect(await bank.load('x')).toBe(true);
    expect(bank.get('x')).toEqual([buf('x_3.ogg')]);
  });
  it('sin fichero, sin red o sin grabación declarada responde que no, para que suene la síntesis', async () => {
    const bank = new SampleBank({ a: 2 }, () => Promise.reject(new Error('sin red')), decode);
    expect(await bank.load('a')).toBe(false);
    expect(await bank.load('desconocida')).toBe(false);
    expect(bank.has('desconocida')).toBe(false);
    expect(bank.get('a')).toEqual([]);
  });
});
