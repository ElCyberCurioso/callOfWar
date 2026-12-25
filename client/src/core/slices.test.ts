import { describe, expect, it } from 'vitest';
import { runAll, runInSlices, type Steps } from './slices';

const busy = (ms: number): void => { const t = performance.now() + ms; while (performance.now() < t); };

function* work(n: number, log: number[], onEnd?: () => void): Steps<string> {
  try {
    for (let i = 0; i < n; i++) { busy(3); log.push(i); yield; }
    return 'listo';
  } finally { onEnd?.(); }
}

describe('trabajo por trozos', () => {
  it('de una vez y a trozos hacen lo mismo y en el mismo orden', async () => {
    const a: number[] = [], b: number[] = [];
    expect(runAll(work(6, a))).toBe('listo');
    expect(await runInSlices(work(6, b), () => true, 5)).toBe('listo');
    expect(b).toEqual(a);
  });

  it('deja pasar otras tareas entre trozos', async () => {
    const log: number[] = [];
    let seen = -1;
    setTimeout(() => { seen = log.length; }, 0);
    await runInSlices(work(20, log), () => true, 5);
    expect(seen).toBeGreaterThan(0);
    expect(seen).toBeLessThan(20);
  });

  it('se abandona al cerrar la pantalla y ejecuta la limpieza', async () => {
    const log: number[] = [];
    let cleaned = false;
    expect(await runInSlices(work(50, log, () => { cleaned = true; }), () => log.length < 4, 5)).toBeNull();
    expect(log.length).toBeLessThan(50);
    expect(cleaned).toBe(true);
  });

  it('un fallo llega a quien espera', async () => {
    function* bad(): Steps<void> { yield; throw new Error('mapa'); }
    await expect(runInSlices(bad(), () => true)).rejects.toThrow('mapa');
  });
});
