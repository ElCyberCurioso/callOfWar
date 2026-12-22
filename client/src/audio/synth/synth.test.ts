import { describe, expect, it } from 'vitest';
import type { WeaponSoundSpec } from '@zf/shared/types/content';
import { allSoundKeys, SURFACES } from '../soundKeys';
import { hashSeed, makeLoop, makeRng, peakOf } from './dsp';
import { gunshotDuration, synthGunshot } from './gunshot';
import { synthFootstep } from './movement';
import { asChannels, buildRegistry } from './registry';

const SR = 22050; // más rápido en tests; la lógica es independiente del sample rate

const KINDS: WeaponSoundSpec['kind'][] = ['rifle', 'smg', 'sniper', 'shotgun', 'lmg', 'pistol', 'magnum'];
const spec = (kind: WeaponSoundSpec['kind']): WeaponSoundSpec => ({ kind, pitch: 1, punch: 0.6, tail: 0.5 });

function finite(a: Float32Array): boolean {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
}
function differs(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true;
  return false;
}
/** Brillo (energ�a de primera diferencia / energ�a) en los primeros `ms` ms. */
function brightness(a: Float32Array, ms: number): number {
  const n = Math.min(a.length, Math.round((SR * ms) / 1000));
  let d = 0;
  let e = 1e-12;
  for (let i = 1; i < n; i++) {
    d += ((a[i] ?? 0) - (a[i - 1] ?? 0)) ** 2;
    e += (a[i] ?? 0) ** 2;
  }
  return d / e;
}
/** Tasa de cruces por cero: proxy de brillo. */
function zcr(a: Float32Array): number {
  let c = 0;
  for (let i = 1; i < a.length; i++) if ((a[i - 1] ?? 0) * (a[i] ?? 0) < 0) c++;
  return c / a.length;
}
function rms(a: Float32Array, from: number, to: number): number {
  let s = 0;
  const n = Math.max(1, to - from);
  for (let i = from; i < Math.min(to, a.length); i++) s += (a[i] ?? 0) ** 2;
  return Math.sqrt(s / n);
}

describe('dsp', () => {
  it('rng determinista', () => {
    const a = makeRng(5);
    const b = makeRng(5);
    for (let i = 0; i < 10; i++) expect(a()).toBe(b());
    expect(hashSeed('a', 1)).toBe(hashSeed('a', 1));
    expect(hashSeed('a', 1)).not.toBe(hashSeed('a', 2));
  });
  it('makeLoop acorta y mezcla la costura', () => {
    const x = new Float32Array(1000).map((_, i) => Math.sin(i * 0.05));
    const y = makeLoop(x, 100);
    expect(y.length).toBe(900);
    expect(peakOf(y)).toBeLessThanOrEqual(1.5);
  });
});

describe('gunshot', () => {
  for (const kind of KINDS) {
    it(`${kind}: longitud, finito, pico<=1, determinista`, () => {
      for (const [suppressed, distant] of [[false, false], [true, false], [false, true]] as const) {
        const a = synthGunshot(SR, spec(kind), { variant: 1, suppressed, distant });
        const b = synthGunshot(SR, spec(kind), { variant: 1, suppressed, distant });
        expect(a.length).toBe(Math.max(1, Math.round(SR * gunshotDuration(spec(kind), suppressed, distant))));
        expect(finite(a)).toBe(true);
        expect(peakOf(a)).toBeLessThanOrEqual(1);
        expect(peakOf(a)).toBeGreaterThan(0.5);
        expect(differs(a, b)).toBe(false);
      }
    });
    it(`${kind}: variantes distintas`, () => {
      const a = synthGunshot(SR, spec(kind), { variant: 0 });
      const b = synthGunshot(SR, spec(kind), { variant: 1 });
      expect(differs(a, b)).toBe(true);
    });
  }

  it('las categorías suenan claramente distintas', () => {
    const shots = new Map(KINDS.map((k) => [k, synthGunshot(SR, spec(k), { variant: 0 })]));
    for (let i = 0; i < KINDS.length; i++) {
      for (let j = i + 1; j < KINDS.length; j++) {
        const a = shots.get(KINDS[i] as WeaponSoundSpec['kind']) as Float32Array;
        const b = shots.get(KINDS[j] as WeaponSoundSpec['kind']) as Float32Array;
        expect(differs(a, b)).toBe(true);
      }
    }
    const len = (k: WeaponSoundSpec['kind']): number => (shots.get(k) as Float32Array).length;
    expect(len('sniper')).toBeGreaterThan(len('smg') * 2);
    expect(len('magnum')).toBeGreaterThan(len('pistol'));
    expect(zcr(shots.get('smg') as Float32Array)).toBeGreaterThan(zcr(shots.get('sniper') as Float32Array));
  });

  it('suprimido: más sordo y corto; lejano: sin clic, más grave y largo', () => {
    const s = spec('rifle');
    const normal = synthGunshot(SR, s, { variant: 0 });
    const sup = synthGunshot(SR, s, { variant: 0, suppressed: true });
    const far = synthGunshot(SR, s, { variant: 0, distant: true });
    expect(sup.length).toBeLessThan(normal.length);
    expect(far.length).toBeGreaterThan(normal.length);
    expect(brightness(sup, 30)).toBeLessThan(brightness(normal, 30));
    expect(brightness(far, 100)).toBeLessThan(brightness(normal, 100));
    // El lejano no tiene ataque abrupto: el pico no está en los primeros 0.3 ms.
    const first = Math.round(SR * 0.0003);
    expect(rms(far, 0, first + 1)).toBeLessThan(peakOf(far) * 0.5);
  });

  it('punch y tail escalan', () => {
    const lo = synthGunshot(SR, { kind: 'rifle', pitch: 1, punch: 0.1, tail: 0.1 });
    const hi = synthGunshot(SR, { kind: 'rifle', pitch: 1, punch: 1, tail: 1 });
    expect(hi.length).toBeGreaterThan(lo.length);
    // Más energía de graves relativa -> menor ZCR global.
    expect(zcr(hi)).toBeLessThan(zcr(lo));
  });
});

describe('pasos', () => {
  it('9 superficies x 4 variantes x (andar, correr) distinguibles', () => {
    const seen = new Set<string>();
    for (const s of SURFACES) {
      const vs: Float32Array[] = [];
      for (let v = 1; v <= 4; v++) {
        const w = synthFootstep(SR, s, v, false);
        const r = synthFootstep(SR, s, v, true);
        expect(finite(w) && finite(r)).toBe(true);
        expect(peakOf(w)).toBeLessThanOrEqual(1);
        expect(peakOf(r)).toBeLessThanOrEqual(1);
        expect(r.length).toBeGreaterThan(w.length);
        vs.push(w);
        seen.add(Array.from(w.subarray(0, 64)).join(','));
      }
      expect(differs(vs[0] as Float32Array, vs[1] as Float32Array)).toBe(true);
      expect(differs(vs[2] as Float32Array, vs[3] as Float32Array)).toBe(true);
    }
    expect(seen.size).toBe(SURFACES.length * 4);
  });
  it('metal y nieve más brillantes que tierra', () => {
    expect(zcr(synthFootstep(SR, 'metal', 1, false))).toBeGreaterThan(zcr(synthFootstep(SR, 'dirt', 1, false)));
    expect(zcr(synthFootstep(SR, 'snow', 1, false))).toBeGreaterThan(zcr(synthFootstep(SR, 'wood', 1, false)));
  });
});

describe('registro completo', () => {
  const reg = buildRegistry();

  it('contiene exactamente las claves tipadas', () => {
    const keys = new Set<string>(allSoundKeys());
    expect(new Set(reg.keys())).toEqual(keys);
    expect(keys.size).toBeGreaterThan(200);
  });

  it('cada sonido: longitud>0, finito, pico<=1 y no silencioso, determinista', () => {
    for (const d of reg.values()) {
      const rate = Math.min(d.rate, SR);
      const out = asChannels(d.generate(rate, hashSeed(d.key, 0)));
      expect(out.length, d.key).toBeGreaterThanOrEqual(1);
      for (const ch of out) {
        expect(ch.length, d.key).toBeGreaterThan(0);
        expect(finite(ch), d.key).toBe(true);
        expect(peakOf(ch), d.key).toBeLessThanOrEqual(1);
      }
      expect(Math.max(...out.map(peakOf)), d.key).toBeGreaterThan(0.05);
      // Muestra de determinismo (no todos para mantener el test rápido).
      if (d.tier === 'common' && d.key.endsWith('_1')) {
        const again = asChannels(d.generate(rate, hashSeed(d.key, 0)));
        expect(differs(out[0] as Float32Array, again[0] as Float32Array), d.key).toBe(false);
      }
    }
  }, 60000);

  it('bucles y música: duración razonable', () => {
    const menu = reg.get('music_menu');
    expect(menu?.loop).toBe(true);
    const chs = asChannels(menu?.generate(8000, 1) ?? []);
    expect(chs).toHaveLength(2);
    const seconds = (chs[0]?.length ?? 0) / 8000;
    expect(seconds).toBeGreaterThanOrEqual(30);
    expect(seconds).toBeLessThanOrEqual(64);
    for (const d of reg.values()) {
      if (d.key.startsWith('ambient_')) {
        const out = asChannels(d.generate(4000, 2));
        expect((out[0]?.length ?? 0) / 4000).toBeLessThanOrEqual(20);
      }
    }
  });

  it('variantes y semillas distintas producen resultados distintos', () => {
    const a = asChannels(reg.get('impact_metal_1')?.generate(SR, 1) ?? [])[0] as Float32Array;
    const b = asChannels(reg.get('impact_metal_2')?.generate(SR, 1) ?? [])[0] as Float32Array;
    const c = asChannels(reg.get('impact_metal_1')?.generate(SR, 99) ?? [])[0] as Float32Array;
    expect(differs(a, b)).toBe(true);
    expect(differs(a, c)).toBe(true);
  });

  it('headshot ding distinto del hitmarker', () => {
    const h = asChannels(reg.get('ui_hitmarker')?.generate(SR, 0) ?? [])[0] as Float32Array;
    const d = asChannels(reg.get('ui_headshot_ding')?.generate(SR, 0) ?? [])[0] as Float32Array;
    expect(d.length).toBeGreaterThan(h.length * 3);
  });
});
