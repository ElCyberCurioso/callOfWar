import { describe, expect, it } from 'vitest';
import { contactAge, contactGlow, edgeClamp, sweepAlive, TRACE_SWEEPS } from './radarSweep';
import { minimapMatrix } from './minimapView';

describe('puntos del radar en el minimapa', () => {
  const ms = 2600;
  it('la onda llega a la última esquina del mapa antes del pulso siguiente', () => {
    expect(contactAge(0, ms, 0)).toBe(0);
    expect(contactAge(100, ms, 1)).toBeLessThan(0);
    expect(contactAge(ms, ms, 1)).toBeGreaterThan(0);
  });
  it('se encienden al detectarlos y quedan como rastro que se apaga en unos pulsos', () => {
    expect(contactGlow(-1, ms)).toBe(0);
    expect(contactGlow(0, ms)).toBe(1);
    let last = 1.01;
    for (let t = 0; t < ms * TRACE_SWEEPS; t += 100) {
      const k = contactGlow(t, ms);
      expect(k).toBeLessThan(last);
      expect(last - k).toBeLessThan(0.05); // sin saltos al pasar de punto a rastro
      last = k;
    }
    expect(contactGlow(ms * TRACE_SWEEPS, ms)).toBe(0);
    expect(sweepAlive(ms * TRACE_SWEEPS, ms)).toBe(true); // el más lejano se detectó más tarde
    expect(sweepAlive(ms * (TRACE_SWEEPS + 1), ms)).toBe(false);
  });
  it('un enemigo lejano sale en el borde y en su dirección, mire uno hacia donde mire', () => {
    const S = 180, sc = 1.1, half = (S / 2 - 11) / sc, me = { u: 200, v: 260 };
    for (let yaw = -3; yaw < 3; yaw += 0.37) for (const [du, dv] of [[300, 40], [-90, -220], [10, 5], [-400, 380]] as const) {
      const k = edgeClamp(du, dv, -yaw, half);
      const [a, b, c, d, e, f] = minimapMatrix(me.u, me.v, yaw, true, sc, S);
      const at = (m: number): [number, number] => [a * (me.u + du * m) + c * (me.v + dv * m) + e, b * (me.u + du * m) + d * (me.v + dv * m) + f];
      const [x, y] = at(k);
      const off = Math.max(Math.abs(x - S / 2), Math.abs(y - S / 2));
      if (k < 1) expect(off).toBeCloseTo(S / 2 - 11, 3); // justo en el borde
      else expect(off).toBeLessThanOrEqual(S / 2 - 11 + 1e-6);
      const [fx, fy] = at(1);
      expect(Math.atan2(y - S / 2, x - S / 2)).toBeCloseTo(Math.atan2(fy - S / 2, fx - S / 2), 5);
    }
  });
});
