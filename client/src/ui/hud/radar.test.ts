import { describe, expect, it } from 'vitest';
import { contactGlow } from './radarSweep';

describe('puntos del radar en el minimapa', () => {
  it('se encienden con la onda, se apagan poco a poco y no queda nada al llegar el pulso siguiente', () => {
    const ms = 2600;
    expect(contactGlow(0, ms, 0)).toBe(1);
    expect(contactGlow(100, ms, 1)).toBe(0); // la onda aún no ha llegado al borde
    expect(contactGlow(640, ms, 1)).toBeGreaterThan(0.95);
    let last = 2;
    for (let t = 700; t < ms; t += 100) {
      const k = contactGlow(t, ms, 0.5);
      expect(k).toBeLessThan(last);
      last = k;
    }
    expect(last).toBeLessThan(0.05);
    expect(contactGlow(ms, ms, 0.5)).toBe(0);
  });
});
