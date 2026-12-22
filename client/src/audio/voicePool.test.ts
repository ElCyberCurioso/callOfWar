import { describe, expect, it } from 'vitest';
import { VoicePool, voiceScore } from './voicePool';
import {
  SPATIAL_PROFILES,
  attenuation,
  forwardFromYawPitch,
  isAudible,
  loudnessAt,
  lowpassCutoff,
  toAudioSpace,
} from './spatial';
import { allSoundKeys, resolveAmbient, slideFamilyOf, stepKey } from './soundKeys';

describe('voiceScore', () => {
  it('prioriza categoría, propio y cercanía', () => {
    expect(voiceScore({ category: 'gunshot', distance: 10 })).toBeGreaterThan(voiceScore({ category: 'footstep', distance: 10 }));
    expect(voiceScore({ category: 'footstep', distance: 5 })).toBeGreaterThan(voiceScore({ category: 'footstep', distance: 30 }));
    expect(voiceScore({ category: 'misc', distance: 0, self: true })).toBeGreaterThan(voiceScore({ category: 'gunshot', distance: 5 }));
  });
});

describe('VoicePool', () => {
  it('admite hasta el máximo', () => {
    const p = new VoicePool<number>(3);
    for (let i = 0; i < 3; i++) {
      expect(p.evaluate({ category: 'footstep', distance: 10 })).toEqual({ admit: true });
      p.add({ category: 'footstep', distance: 10 }, i);
    }
    expect(p.size).toBe(3);
  });

  it('lleno: roba la de menor prioridad si la nueva es mejor', () => {
    const p = new VoicePool<string>(2);
    p.add({ category: 'footstep', distance: 30 }, 'far-step');
    p.add({ category: 'gunshot', distance: 20 }, 'shot');
    const v = p.evaluate({ category: 'gunshot', distance: 5 });
    expect(v.admit).toBe(true);
    expect(v.admit && v.steal?.handle).toBe('far-step');
  });

  it('lleno: rechaza una voz peor que todas', () => {
    const p = new VoicePool<string>(2);
    p.add({ category: 'gunshot', distance: 5 }, 'a');
    p.add({ category: 'explosion', distance: 5 }, 'b');
    expect(p.evaluate({ category: 'footstep', distance: 40 })).toEqual({ admit: false });
  });

  it('remove libera hueco', () => {
    const p = new VoicePool<string>(1);
    const e = p.add({ category: 'gunshot', distance: 1 }, 'a');
    expect(p.evaluate({ category: 'misc', distance: 50 }).admit).toBe(false);
    p.remove(e.id);
    expect(p.evaluate({ category: 'misc', distance: 50 }).admit).toBe(true);
  });

  it('a igual puntuación no roba (evita thrashing)', () => {
    const p = new VoicePool<string>(1);
    p.add({ category: 'footstep', distance: 10 }, 'a');
    expect(p.evaluate({ category: 'footstep', distance: 10 }).admit).toBe(false);
  });
});

describe('spatial', () => {
  it('atenuación decrece con la distancia y los pasos se oyen menos lejos que los disparos', () => {
    expect(attenuation('gunshot', 10)).toBeGreaterThan(attenuation('gunshot', 100));
    expect(attenuation('footstep', 20)).toBeLessThan(attenuation('gunshot', 20));
    expect(isAudible('footstep', 10)).toBe(true);
    expect(isAudible('footstep', SPATIAL_PROFILES.footstep.maxDistance + 1)).toBe(false);
  });
  it('loudness acotada 0..1 y menor con oclusión', () => {
    const a = loudnessAt('gunshot', 1);
    expect(a).toBeLessThanOrEqual(1);
    expect(loudnessAt('footstep', 5, 1, 1)).toBeLessThan(loudnessAt('footstep', 5, 1, 0));
    expect(loudnessAt('footstep', 5, 0.5)).toBeLessThan(loudnessAt('footstep', 5, 1));
  });
  it('orientación: yaw 0 mira a +Z; tras reflejar Z el oyente mira a -Z (derecha = +X)', () => {
    const f = forwardFromYawPitch(0, 0);
    expect(f.z).toBeCloseTo(1);
    expect(toAudioSpace(f).z).toBeCloseTo(-1);
    const east = forwardFromYawPitch(Math.PI / 2, 0);
    expect(east.x).toBeCloseTo(1);
  });
  it('lowpass baja con oclusión y distancia', () => {
    expect(lowpassCutoff(1, 5)).toBeLessThan(lowpassCutoff(0, 5));
    expect(lowpassCutoff(0, 100)).toBeLessThan(lowpassCutoff(0, 2));
  });
});

describe('soundKeys', () => {
  it('claves únicas y helpers', () => {
    const keys = allSoundKeys();
    expect(new Set(keys).size).toBe(keys.length);
    expect(stepKey('metal', 5, true)).toBe('sprint_metal_2');
    expect(stepKey('tile', 0)).toBe('step_tile_1');
    expect(slideFamilyOf('snow')).toBe('soft');
    expect(slideFamilyOf('glass')).toBe('hard');
  });
  it('resuelve ambientes por mapa o clima', () => {
    expect(resolveAmbient('Foundry')).toBe('foundry');
    expect(resolveAmbient('black_current')).toBe('blackcurrent');
    expect(resolveAmbient('snow')).toBe('whiteout');
    expect(resolveAmbient('none')).toBeNull();
    expect(resolveAmbient(null)).toBeNull();
  });
});
