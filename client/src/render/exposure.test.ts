import { describe, expect, it } from 'vitest';
import { EXPOSURE_MAX, EXPOSURE_MIN, adapt, targetExposure } from './exposure';

describe('exposición automática', () => {
  it('abre en lo oscuro y cierra al sol, dentro de sus límites', () => {
    const dark = targetExposure({ light: 0, sky: 0 }, 0);
    const mid = targetExposure({ light: 0.2, sky: 0.3 }, 1);
    const sun = targetExposure({ light: 2, sky: 1 }, 2);
    expect(dark).toBe(EXPOSURE_MAX);
    expect(sun).toBe(EXPOSURE_MIN);
    expect(mid).toBeGreaterThan(sun);
    expect(mid).toBeLessThan(dark);
  });

  it('se adapta antes a la luz que a la oscuridad y no se pasa del objetivo', () => {
    expect(1.5 - adapt(1.5, 1, 100)).toBeGreaterThan(adapt(1, 1.5, 100) - 1);
    expect(adapt(1, 1.5, 1e6)).toBeCloseTo(1.5);
    expect(adapt(1, 1.5, -5)).toBe(1);
  });
});
