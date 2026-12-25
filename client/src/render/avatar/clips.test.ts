/** The soldier's clips exported by tools/blender (locomotion.py), as the avatar samples them. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseGlb } from '../../engine/glb';
import { CH, CLIP_NAMES, resample, sampleClip, type ClipName, type GaitClip } from './baked';

const file = readFileSync(fileURLToPath(new URL('../../../public/models/soldier.glb', import.meta.url)));
const doc = parseGlb(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const meta = doc.extras.clips as Record<string, { stride: number; speed: number; duty: number } | undefined>;
const clips = Object.fromEntries(CLIP_NAMES.map((n) => [n, resample(doc, n, meta[n] ?? { stride: 0, speed: 0 })])) as Record<ClipName, GaitClip>;

const GAITS = ['Soldier_Walk', 'Soldier_Run', 'Soldier_Sprint', 'Soldier_Crouch_Walk'] as const;
const IDLES = ['Soldier_Idle', 'Soldier_Crouch_Idle'] as const;

const column = (c: GaitClip, ch: number): number[] => Array.from({ length: c.frames }, (_, f) => c.data[f * CH.N + ch]!);
const sum = (...cols: number[][]): number[] => cols[0]!.map((_, i) => cols.reduce((s, k) => s + k[i]!, 0));
const mean = (v: number[]): number => v.reduce((s, x) => s + x, 0) / v.length;
const range = (v: number[]): number => Math.max(...v) - Math.min(...v);
/** Turn of the chest in the body (`axis`: 0 pitch, 1 yaw, 2 roll). */
const chest = (c: GaitClip, axis: number): number[] => sum(column(c, CH.pel + axis), column(c, CH.spine + axis), column(c, CH.chest + axis));

/** Correlation of `a` with `b` delayed by `lag` samples, both around their mean. */
function correlation(a: number[], b: number[], lag = 0): number {
  const n = a.length;
  const ma = mean(a);
  const mb = mean(b);
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i]! - ma;
    const y = b[(i + lag + n) % n]! - mb;
    ab += x * y;
    aa += x * x;
    bb += y * y;
  }
  return ab / Math.sqrt(aa * bb);
}

/** Frames (at 60 per second) by which `b` follows `a`. */
function delay(c: GaitClip, a: number[], b: number[]): number {
  let best = 0;
  const most = Math.floor(c.frames / 4);
  for (let l = -most; l <= most; l++) if (correlation(a, b, l) > correlation(a, b, best)) best = l;
  return (best / c.frames) * c.seconds * 60;
}

describe('soldier clips', () => {
  it('exports one clip per action, with the names of Blender', () => {
    expect([...doc.clips.keys()].sort()).toEqual([...CLIP_NAMES].sort());
    expect(Object.keys(meta).sort()).toEqual([...GAITS].sort());
  });

  it.each(CLIP_NAMES)('%s closes its loop', (n) => {
    for (const t of doc.clips.get(n)!) {
      const k = t.path === 'rotation' ? 4 : 3;
      const last = t.values.length - k;
      const sg = k === 4 && [0, 1, 2, 3].reduce((s, i) => s + t.values[i]! * t.values[last + i]!, 0) < 0 ? -1 : 1;
      for (let i = 0; i < k; i++) expect(Math.abs(t.values[i]! - sg * t.values[last + i]!), `${t.node} ${t.path}`).toBeLessThan(2e-3);
    }
    // nor does the seam jump: its step is like the ones around it
    const c = clips[n];
    for (let ch = 0; ch < CH.N; ch++) {
      const v = column(c, ch);
      const step = v.map((x, i) => Math.abs(v[(i + 1) % v.length]! - x));
      const near = Math.max(...step.slice(0, 4), ...step.slice(-5, -1));
      expect(step[step.length - 1]!, `channel ${ch}`).toBeLessThan(near * 1.6 + 1e-3);
    }
  });

  it.each(GAITS)('%s: a planted boot goes back at the speed of the ground', (n) => {
    const c = clips[n];
    const duty = meta[n]!.duty;
    expect(c.speed * c.seconds).toBeCloseTo(c.stride, 3);
    const steps = Math.round(duty * c.frames);
    for (const [foot, from] of [[CH.footL, 0], [CH.footR, c.frames / 2]] as const) {
      const at = (f: number): number[] => [1, 2, 3].map((k) => c.data[((from + f) % c.frames) * CH.N + foot + k]!);
      for (let f = 0; f < steps; f++) {
        const [y0, z0, p0] = at(f) as [number, number, number];
        const [y1, z1, p1] = at(f + 1) as [number, number, number];
        // the point of the sole that touches: heel on landing, then from the ball of the foot to the toe (locomotion.py, contact)
        const p = (p0 + p1) / 2;
        const roll = Math.min(0.5, Math.max(0, p));
        const o = p < 0 ? -0.062 : 0.105 + 0.13 * Math.sin(roll);
        const h = 0.065 - 0.13 * (1 - Math.cos(roll));
        const point = (y: number, z: number, a: number): [number, number] => [y - h * Math.cos(a) - o * Math.sin(a), z - h * Math.sin(a) + o * Math.cos(a)];
        const [h0, d0] = point(y0, z0, p0);
        const [h1, d1] = point(y1, z1, p1);
        expect(Math.abs((d1 - d0) * 60 + c.speed), `frame ${f}`).toBeLessThan(0.05 * c.speed);
        expect(Math.abs(h0) + Math.abs(h1), `frame ${f}`).toBeLessThan(0.008);
      }
    }
  });

  it('leans further forward the faster it goes, with the head up', () => {
    const lean = (n: ClipName): number => mean(chest(clips[n], 0));
    expect(lean('Soldier_Run')).toBeGreaterThan(lean('Soldier_Walk') + 0.1);
    expect(lean('Soldier_Sprint')).toBeGreaterThan(lean('Soldier_Run') + 0.1);
    for (const n of GAITS) expect(Math.abs(lean(n) + mean(column(clips[n], CH.neck)) + mean(column(clips[n], CH.head)))).toBeLessThan(0.08);
  });

  it.each(GAITS)('%s: the shoulders turn against the hips, and the weapon follows the chest late', (n) => {
    const c = clips[n];
    const hips = column(c, CH.pel + 1);
    const top = chest(c, 1);
    expect(range(hips)).toBeGreaterThan(0.15);
    expect(range(top)).toBeGreaterThan(0.1);
    expect(correlation(hips, top)).toBeLessThan(-0.6);
    const late = delay(c, top, column(c, CH.gunRot + 1));
    expect(late).toBeGreaterThan(1);
    expect(late).toBeLessThan(6);
    // the hips drop on the leg that lands, and the hands feel it afterwards
    expect(delay(c, column(c, CH.pelY), column(c, CH.gunPos + 1))).toBeGreaterThan(0.5);
  });

  it.each(GAITS)('%s: falls onto the leg faster than it pushes off', (n) => {
    const v = column(clips[n], CH.pelY);
    const up = v.filter((x, i) => v[(i + 1) % v.length]! > x).length;
    expect(up / v.length).toBeGreaterThan(0.52);
  });

  it.each(GAITS)('%s: left and right differ, but only by a few per cent', (n) => {
    const c = clips[n];
    const half = c.frames / 2;
    const compare = (a: number[], b: number[]): number => Math.max(...a.map((x, i) => Math.abs(x - b[(i + half) % c.frames]!))) / range(a);
    for (const d of [compare(column(c, CH.footL + 1), column(c, CH.footR + 1)), compare(column(c, CH.pelY), column(c, CH.pelY))]) {
      expect(d).toBeGreaterThan(0.01);
      expect(d).toBeLessThan(0.12);
    }
  });

  it.each(IDLES)('%s: never still, never large, with the boots planted', (n) => {
    const c = clips[n];
    expect(c.seconds).toBeGreaterThan(8);
    for (const f of [CH.footL, CH.footR]) for (let k = 0; k < 4; k++) expect(range(column(c, f + k))).toBeLessThan(1.5e-3);
    const within = (v: number[], lo: number, hi: number): void => {
      expect(range(v)).toBeGreaterThan(lo);
      expect(range(v)).toBeLessThan(hi);
    };
    within(column(c, CH.pelX), 0.01, 0.08);
    within(column(c, CH.pelY), 0.002, 0.02);
    within(chest(c, 0), 0.015, 0.08);
    within(column(c, CH.head + 1), 0.15, 0.7);
    within(column(c, CH.gunPos + 1), 0.006, 0.03);
    within(column(c, CH.gunRot), 0.02, 0.12);
    // no two breaths alike
    const breath = chest(c, 0);
    for (const k of [2, 3, 4]) expect(correlation(breath, breath, Math.round(c.frames / k))).toBeLessThan(0.97);
  });
});
