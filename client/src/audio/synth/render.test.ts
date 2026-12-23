import { describe, expect, it } from 'vitest';
import { differs } from './testUtil';
import { jobId, renderJob, type SynthJob } from './render';

const spec = { kind: 'rifle', pitch: 1, punch: 0.6, tail: 0.5 } as const;
const shot = (what: 'punch' | 'mech' | 's' | 'd', variant = 0, bolt = false): SynthJob => ({ kind: 'shot', weaponId: 'x', spec, what, variant, seed: 0, bolt });

describe('encargos de síntesis', () => {
  it('cada variante tiene su nombre y su propio sonido', () => {
    const a: SynthJob = { kind: 'key', key: 'gear_walk', variant: 0, seed: 0 };
    const b: SynthJob = { ...a, variant: 1 };
    expect(jobId(a)).not.toBe(jobId(b));
    const x = renderJob(a)?.chs[0];
    const y = renderJob(b)?.chs[0];
    if (!x || !y) throw new Error('sin sonido');
    expect(differs(x, y)).toBe(true);
  });
  it('un encargo sobrevive al paso a otro hilo y da lo mismo', () => {
    for (const job of [shot('punch', 2), shot('mech', 1, true), shot('s'), shot('d')]) {
      const here = renderJob(job);
      const there = renderJob(structuredClone(job));
      if (!here || !there) throw new Error('sin sonido');
      expect(there.rate).toBe(here.rate);
      expect(differs(here.chs[0] as Float32Array, there.chs[0] as Float32Array)).toBe(false);
    }
    expect(jobId(shot('mech', 1, true))).not.toBe(jobId(shot('mech', 1)));
  });
  it('una clave desconocida no genera nada', () => {
    expect(renderJob({ kind: 'key', key: 'no_existe', variant: 0, seed: 0 })).toBeNull();
  });
});
