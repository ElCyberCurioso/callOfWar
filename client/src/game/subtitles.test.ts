import { describe, expect, it } from 'vitest';
import { setLanguage } from '../localization';
import { blurShift } from './motionBlur';
import { wheelKey } from './quickKeys';
import { captionRule, directionKey, SubtitleTrack } from './subtitles';

function track() {
  const out: Array<string | null> = [];
  const s = new SubtitleTrack((t) => out.push(t));
  s.enabled = true;
  return { s, out, last: () => out[out.length - 1] };
}

describe('subtitles', () => {
  it('describes a sound with its direction and hides it when it expires', () => {
    setLanguage('es');
    const { s, out } = track();
    s.onSound('explosion_frag', 'explosion', 20, Math.PI / 2, 1000);
    s.update(1500);
    s.update(3000);
    expect(out).toEqual(['[Explosión, a la derecha]', null]);
  });
  it('announcer and sounds share the space without replacing each other', () => {
    const { s, last } = track();
    s.announce('Zona A capturada', 1000);
    s.onSound('grenade_pin', 'misc', 5, Math.PI, 1100);
    expect(last()).toBe('Zona A capturada\n[Alguien prepara una granada, detrás]');
    s.update(3500);
    expect(last()).toBe('Zona A capturada');
  });
  it('a more important sound is not covered by footsteps, and repeats are throttled', () => {
    const { s, out } = track();
    s.onSound('explosion_frag', 'explosion', 20, 0, 1000);
    s.onSound('step_metal_1', 'footstep', 5, 0, 1100);
    expect(out).toEqual(['[Explosión, delante]']);
    s.onSound('step_metal_1', 'footstep', 5, 0, 5000);
    s.update(6100);
    s.onSound('sprint_metal_1', 'footstep', 5, 0, 6200);
    expect(out).toEqual(['[Explosión, delante]', '[Pasos, delante]', null]);
  });
  it('ignores own sounds, far steps, unlisted sounds, and everything when off', () => {
    const { s, out } = track();
    s.onSound('explosion_frag', 'explosion', 0.5, 0, 1000);
    s.onSound('step_metal_1', 'footstep', 30, 0, 1000);
    s.onSound('impact_metal_1', 'impact', 5, 0, 1000);
    s.enabled = false;
    s.announce('x', 1000);
    expect(out).toEqual([]);
    expect(captionRule('ability_barrier', 'ability')).not.toBeNull();
  });
  it('directions wrap around', () => {
    expect([0, 1.6, 3.1, -1.6, 2 * Math.PI, -3.1].map(directionKey)).toEqual(['sub.front', 'sub.right', 'sub.back', 'sub.left', 'sub.front', 'sub.back']);
  });
});

describe('quick message keys', () => {
  it('numbers pick, Escape and the wheel key close, the rest is not ours', () => {
    expect([wheelKey('Digit1', 7, 'KeyB'), wheelKey('Numpad7', 7, 'KeyB'), wheelKey('Digit8', 7, 'KeyB')]).toEqual([0, 6, null]);
    expect([wheelKey('Escape', 7, 'KeyB'), wheelKey('KeyB', 7, 'KeyB'), wheelKey('KeyW', 7, 'KeyB')]).toEqual(['close', 'close', null]);
  });
});

describe('motion blur shift', () => {
  const o = { x: 0, y: 0 };
  it('still camera and camera cuts do not blur; turning does, bounded', () => {
    blurShift(0, 0, 1, 16 / 9, 16.7, o); expect(o).toEqual({ x: 0, y: 0 });
    blurShift(2, 0, 1, 16 / 9, 16.7, o); expect(o).toEqual({ x: 0, y: 0 });
    blurShift(0.02, 0, 1, 16 / 9, 16.7, o); const small = o.x; expect(small).toBeGreaterThan(0);
    blurShift(0.5, 0.5, 1, 16 / 9, 16.7, o); expect(Math.hypot(o.x, o.y)).toBeCloseTo(0.035, 5);
  });
  it('the same turn speed blurs the same at 30 and 60 FPS', () => {
    blurShift(0.02, 0, 1, 16 / 9, 16.7, o); const a = o.x;
    blurShift(0.04, 0, 1, 16 / 9, 33.4, o); expect(o.x).toBeCloseTo(a, 5);
  });
});
