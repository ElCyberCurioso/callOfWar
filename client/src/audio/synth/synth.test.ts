import { describe, expect, it } from 'vitest';
import type { WeaponSoundSpec } from '@zf/shared/types/content';
import { allSoundKeys, SURFACES } from '../soundKeys';
import { hashSeed, makeLoop, makeRng, peakOf } from './dsp';
import { synthAds, synthCasing, synthGear } from './gear';
import { SHOT_LAYERS, gunshotDuration, layerDuration, layerGain, synthGunshot, synthShotLayer, type ShotLayer } from './gunshot';
import { SPACES, synthImpulse } from './impulse';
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
/** Brillo (energía de primera diferencia / energía) en los primeros `ms` ms. */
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

const layer = (kind: WeaponSoundSpec['kind'], l: ShotLayer, variant = 0): Float32Array => synthShotLayer(SR, spec(kind), l, { variant });

describe('disparo', () => {
  for (const kind of KINDS) {
    it(`${kind}: cada capa mide lo previsto, es finita, no satura, varía y es determinista`, () => {
      for (const l of SHOT_LAYERS) {
        const a = layer(kind, l, 1);
        expect(a.length, l).toBe(Math.max(1, Math.round(SR * layerDuration(spec(kind), l))));
        expect(finite(a), l).toBe(true);
        expect(peakOf(a), l).toBeLessThanOrEqual(1);
        expect(peakOf(a), l).toBeGreaterThan(0.5);
        expect(differs(a, layer(kind, l, 1)), l).toBe(false);
        expect(differs(a, layer(kind, l, 2)), l).toBe(true);
        expect(layerGain(spec(kind), l), l).toBeGreaterThan(0.05);
      }
    });
    it(`${kind}: con silenciador y lejano`, () => {
      for (const suppressed of [true, false]) {
        const a = synthGunshot(SR, spec(kind), { variant: 1, suppressed });
        expect(a.length).toBe(Math.max(1, Math.round(SR * gunshotDuration(spec(kind), suppressed))));
        expect(finite(a)).toBe(true);
        expect(peakOf(a)).toBeLessThanOrEqual(1);
        expect(peakOf(a)).toBeGreaterThan(0.5);
        expect(differs(a, synthGunshot(SR, spec(kind), { variant: 1, suppressed }))).toBe(false);
        expect(differs(a, synthGunshot(SR, spec(kind), { variant: 2, suppressed }))).toBe(true);
      }
    });
  }

  it('cada capa ocupa su sitio: golpe grave, chasquido agudo e instantáneo, mecanismo después', () => {
    for (const kind of KINDS) {
      expect(zcr(layer(kind, 'punch')), kind).toBeLessThan(zcr(layer(kind, 'crack')) * 0.5);
      const crack = layer(kind, 'crack');
      expect(rms(crack, 0, Math.round(SR * 0.004)), kind).toBeGreaterThan(rms(crack, Math.round(SR * 0.03), crack.length) * 5);
      const mech = layer(kind, 'mech');
      expect(rms(mech, 0, Math.round(SR * 0.002)), kind).toBeLessThan(peakOf(mech) * 0.3);
    }
  });

  it('las colas: seca y corta en interior, larga y apagada a campo abierto', () => {
    for (const kind of KINDS) {
      const inside = layer(kind, 'tail_in');
      const outside = layer(kind, 'tail_out');
      expect(outside.length, kind).toBeGreaterThan(inside.length * 1.5);
      expect(zcr(outside), kind).toBeLessThan(zcr(inside));
    }
  });

  it('el cerrojo manual se oye entero después del disparo', () => {
    const mech = synthShotLayer(SR, spec('sniper'), 'mech', { bolt: true });
    expect(mech.length).toBeGreaterThan(layer('sniper', 'mech').length * 3);
    expect(rms(mech, Math.round(SR * 0.44), Math.round(SR * 0.5))).toBeGreaterThan(rms(mech, 0, Math.round(SR * 0.25)) * 3);
  });

  it('las categorías suenan distintas', () => {
    expect(layerDuration(spec('sniper'), 'tail_out')).toBeGreaterThan(layerDuration(spec('smg'), 'tail_out') * 1.5);
    expect(zcr(layer('smg', 'punch'))).toBeGreaterThan(zcr(layer('sniper', 'punch')));
  });

  it('suprimido: más sordo que las capas normales; lejano: grave y sin ataque', () => {
    const s = spec('rifle');
    const sup = synthGunshot(SR, s, { suppressed: true });
    const far = synthGunshot(SR, s);
    expect(sup.length).toBeLessThan(far.length);
    expect(brightness(sup, 30)).toBeLessThan(brightness(layer('rifle', 'crack'), 30));
    expect(brightness(far, 100)).toBeLessThan(brightness(layer('rifle', 'punch'), 100));
    expect(rms(far, 0, Math.round(SR * 0.0003) + 1)).toBeLessThan(peakOf(far) * 0.5);
  });

  it('punch y tail escalan', () => {
    const lo: WeaponSoundSpec = { kind: 'rifle', pitch: 1, punch: 0.1, tail: 0.1 };
    const hi: WeaponSoundSpec = { kind: 'rifle', pitch: 1, punch: 1, tail: 1 };
    expect(layerDuration(hi, 'tail_out')).toBeGreaterThan(layerDuration(lo, 'tail_out'));
    expect(zcr(synthShotLayer(SR, hi, 'punch'))).toBeLessThan(zcr(synthShotLayer(SR, lo, 'punch')));
  });
});

describe('equipo, vainas y reverberación', () => {
  it('el roce crece con el ritmo y las vainas dependen del suelo', () => {
    expect(synthGear(SR, 'sprint').length).toBeGreaterThan(0);
    expect(differs(synthGear(SR, 'stealth'), synthGear(SR, 'sprint'))).toBe(true);
    expect(differs(synthAds(SR, true), synthAds(SR, false))).toBe(true);
    expect(zcr(synthCasing(SR, 'hard', false))).toBeGreaterThan(zcr(synthCasing(SR, 'soft', false)));
    expect(zcr(synthCasing(SR, 'hard', true))).toBeLessThan(zcr(synthCasing(SR, 'hard', false)));
  });
  it('sala corta, nave más larga, campo abierto con el eco separado; estéreo sin repetir canal', () => {
    const [room, hall, open] = SPACES.map((s) => synthImpulse(SR, s));
    if (!room || !hall || !open) throw new Error('faltan espacios');
    expect(room[0].length).toBeLessThan(hall[0].length);
    expect(hall[0].length).toBeLessThan(open[0].length);
    for (const ir of [room, hall, open]) {
      expect(finite(ir[0]) && finite(ir[1])).toBe(true);
      expect(differs(ir[0], ir[1])).toBe(true);
    }
    expect(rms(open[0], 0, Math.round(SR * 0.05))).toBeLessThan(peakOf(open[0]) * 0.02);
    expect(zcr(open[0])).toBeLessThan(zcr(room[0]));
  });
});

describe('pasos', () => {
  it('10 superficies x 4 variantes x (andar, correr) distinguibles', () => {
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
      if (d.group === 'ambient' && d.loop) {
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
