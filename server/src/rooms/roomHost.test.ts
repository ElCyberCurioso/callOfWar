import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preciseInterval } from './roomHost';
import { preciseInterval as offlineInterval } from '../../../client/src/offline/localRoom';

/** Temporizador del servidor y del entrenamiento sin conexión: mismo comportamiento. */
describe.each([
  ['servidor', (fn: () => void, ms: number) => preciseInterval(fn, ms)],
  ['sin conexión', (fn: () => void, ms: number) => offlineInterval(fn, ms, () => performance.now())],
])('preciseInterval (%s)', (_name, start) => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => vi.useRealTimers());

  it('mantiene la frecuencia media sin deriva', () => {
    const at: number[] = [];
    const h = start(() => at.push(performance.now()), 1000 / 30);
    vi.advanceTimersByTime(10_000);
    h.stopped = true;
    expect(at.length).toBeGreaterThanOrEqual(299);
    expect(at.length).toBeLessThanOrEqual(301);
  });

  it('tras un parón no encadena ticks: la simulación ya avanza por reloj y repetiría el mismo tick', () => {
    const at: number[] = [];
    let calls = 0;
    const h = start(() => {
      at.push(performance.now());
      if (++calls === 5) vi.advanceTimersByTime(120); // el propio tick tarda 120 ms
    }, 1000 / 30);
    vi.advanceTimersByTime(1000);
    h.stopped = true;
    const gaps = at.slice(1).map((t, i) => t - at[i]!);
    expect(Math.min(...gaps)).toBeGreaterThan(1000 / 60);
    expect(Math.max(...gaps)).toBeGreaterThan(100);
  });
});
