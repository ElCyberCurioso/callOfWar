/** The files exported by tools/blender against what the game expects from them. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { MapDef } from '@zf/shared/types/map';
import { MAP as blackcurrent } from '@zf/shared/maps/blackcurrent';
import { MAP as foundry } from '@zf/shared/maps/foundry';
import { MAP as mirage } from '@zf/shared/maps/mirage';
import { MAP as range } from '@zf/shared/maps/range';
import { MAP as skyline } from '@zf/shared/maps/skyline';
import { MAP as terminal09 } from '@zf/shared/maps/terminal09';
import { MAP as whiteout } from '@zf/shared/maps/whiteout';
import { parseGlb, type GlbDoc } from '../engine/glb';
import { FP, fpClips, sampleFp, type FpClip } from './fpClips';
import { bakedGeometry } from './weapon/baked';
import { MODULE_SIZE, copies, fillBox, mapModules, moduleOf, type ModuleId } from './props/modules';

const load = (name: string): GlbDoc => {
  const b = readFileSync(fileURLToPath(new URL(`../../public/models/${name}.glb`, import.meta.url)));
  return parseGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};
const soldier = load('soldier');
const rifle = load('rifle');
const arms = load('arms');
const anim = load('fpanim');
const props = load('props');
const MAPS: MapDef[] = [foundry, mirage, whiteout, terminal09, blackcurrent, skyline, range];

describe('exported meshes', () => {
  it.each([['soldier', soldier], ['rifle', rifle], ['arms', arms], ['props', props]] as const)('%s: valid indices, unit normals, triangles facing outwards', (_n, doc) => {
    expect(doc.meshes.size).toBeGreaterThan(1);
    let agree = 0;
    let total = 0;
    for (const m of doc.meshes.values())
      for (const p of m.prims) {
        const nv = p.positions.length / 3;
        expect(p.indices.length % 3).toBe(0);
        expect(p.indices.reduce((a, i) => Math.max(a, i), 0)).toBeLessThan(nv);
        expect(p.uvs.length).toBe(nv * 2);
        expect(p.positions.every(Number.isFinite)).toBe(true);
        for (let i = 0; i < nv; i += 97) expect(Math.hypot(p.normals[i * 3]!, p.normals[i * 3 + 1]!, p.normals[i * 3 + 2]!)).toBeCloseTo(1, 1);
        for (let t = 0; t < p.indices.length; t += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => p.indices[t + k]! * 3) as [number, number, number];
          const P = p.positions;
          const u = [0, 1, 2].map((k) => P[b + k]! - P[a + k]!);
          const v = [0, 1, 2].map((k) => P[c + k]! - P[a + k]!);
          const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
          if (Math.hypot(n[0]!, n[1]!, n[2]!) < 1e-12) continue;
          const d = n[0]! * p.normals[a]! + n[1]! * p.normals[a + 1]! + n[2]! * p.normals[a + 2]!;
          total++;
          if (d < 0) agree++; // clockwise seen from outside
        }
      }
    expect(agree / total).toBeGreaterThan(0.97);
  });

  it('the rifle brings its moving parts separately, and a simplified version of each', () => {
    for (const g of ['cargador', 'cerrojo', 'gatillo', 'palanca', 'punto_rojo', 'fijo', 'culata']) expect(rifle.meshes.has(g), g).toBe(true);
    const full = bakedGeometry(rifle, ['fijo', 'culata'], 0, { x: 0, y: 0, z: 0 });
    const far = bakedGeometry(rifle, ['fijo', 'culata'], 1, { x: 0, y: 0, z: 0 });
    const count = (m: ReturnType<typeof bakedGeometry>): number => [...m.values()].reduce((n, d) => n + d.indices!.length / 3, 0);
    expect(count(far)).toBeGreaterThan(100);
    expect(count(far)).toBeLessThan(count(full) * 0.5);
  });
});

describe('first-person clips', () => {
  const clips = fpClips(anim)!;
  const out = new Float32Array(FP.N);
  const at = (c: FpClip, s: number): number[] => [...sampleFp(c, s / c.seconds, out)];
  const rest = (v: number[], from: number, n: number): void => v.slice(from, from + n).forEach((x) => expect(Math.abs(x)).toBeLessThan(1e-3));

  it('last as long as the reloads of the rifle, with their marks in order', () => {
    expect(clips.recarga.seconds).toBeCloseTo(2.2);
    expect(clips.recarga_vacia.seconds).toBeCloseTo(2.8);
    expect(clips.recarga.cues.map((c) => c.cue)).toEqual(['magOut', 'magIn']);
    expect(clips.recarga_vacia.cues.map((c) => c.cue)).toEqual(['magOut', 'magIn', 'bolt']);
  });

  it.each(['disparo', 'recarga', 'recarga_vacia'] as const)('%s starts and ends at rest', (n) => {
    const c = clips[n];
    for (const t of [0, c.seconds]) {
      const v = at(c, t);
      rest(v, FP.gun, 6);
      rest(v, FP.mag, 5);
      rest(v, FP.hand, 3);
    }
  });

  it('breathing closes its loop and stays small', () => {
    const c = clips.respirar;
    const a = at(c, 0);
    at(c, c.seconds).forEach((v, i) => expect(v).toBeCloseTo(a[i]!, 3));
    for (let s = 0; s <= c.seconds; s += 0.1) at(c, s).slice(0, 3).forEach((v) => expect(Math.abs(v)).toBeLessThan(0.006));
  });

  it('the empty magazine drops faster and faster', () => {
    const y = [0.44, 0.52, 0.6, 0.68].map((s) => at(clips.recarga_vacia, s)[FP.mag + 1]!);
    const step = [y[0]! - y[1]!, y[1]! - y[2]!, y[2]! - y[3]!];
    expect(step[0]).toBeGreaterThan(0);
    expect(step[1]).toBeGreaterThan(step[0]!);
    expect(step[2]).toBeGreaterThan(step[1]!);
  });

  it('the bolt stays back until the thumb hits the release, and the magazine is home by then', () => {
    const c = clips.recarga_vacia;
    const bolt = c.cues.find((q) => q.cue === 'bolt')!.at * c.seconds;
    const before = at(c, bolt - 0.02);
    expect(before[FP.parts]).toBeCloseTo(1, 2);
    expect(before[FP.hand + 2]).toBeGreaterThan(0.95);
    rest(before, FP.mag, 5);
    expect(at(c, bolt + 0.06)[FP.parts]).toBeCloseTo(0, 2);
  });

  it('does not blend the magazine across its swap out of view', () => {
    for (const c of [clips.recarga, clips.recarga_vacia])
      for (let i = 0; i < c.frames; i++) {
        const y0 = c.data[i * FP.N + FP.mag + 1]!;
        const y1 = c.data[(i + 1) * FP.N + FP.mag + 1]!;
        if (Math.abs(y0 - y1) > 0.12) expect(sampleFp(c, (i + 0.5) / c.frames, out)[FP.mag + 1]).toBeCloseTo(y0, 5);
      }
  });
});

describe('modules of the map', () => {
  it('there is a mesh for each, and none leaves its box by more than a few millimetres', () => {
    for (const [id, [l, h, w]] of Object.entries(MODULE_SIZE)) {
      const p = props.meshes.get(id)!.prims[0]!.positions;
      const max = [0, 0, 0];
      let min = 1;
      for (let i = 0; i < p.length; i += 3) {
        max[0] = Math.max(max[0]!, Math.abs(p[i]!));
        max[1] = Math.max(max[1]!, p[i + 1]!);
        max[2] = Math.max(max[2]!, Math.abs(p[i + 2]!));
        min = Math.min(min, p[i + 1]!);
      }
      const slack = id === 'sacos' ? 0.03 : 0.02;
      [l / 2, h, w / 2].forEach((v, k) => {
        expect(max[k], `${id} ${k}`).toBeLessThan(v + slack);
        expect(max[k], `${id} ${k}`).toBeGreaterThan(v - 0.05);
      });
      expect(min).toBeGreaterThan(-0.03);
    }
  });

  it('chooses copies that stretch little', () => {
    for (let s = 0.8; s < 6; s += 0.1) {
      const k = s / (copies(s, 1.2) * 1.2);
      expect(k).toBeGreaterThan(0.6);
      expect(k).toBeLessThanOrEqual(1.4 + 1e-9);
    }
  });

  it.each(MAPS.map((m) => [m.id, m] as const))('%s: every copy stays inside its collision box', (_id, map) => {
    let n = 0;
    for (const b of map.boxes) {
      const id: ModuleId | null = moduleOf(map, b);
      if (!id) continue;
      expect(b.collide).not.toBe(false);
      const [l, h, w] = MODULE_SIZE[id];
      const list = fillBox(b, id);
      expect(list.length).toBeGreaterThan(0);
      n += list.length;
      for (const m of list)
        for (const [x, y, z] of [[-l / 2, 0, -w / 2], [l / 2, h, w / 2]] as const) {
          const M = m.m;
          const q = [0, 1, 2].map((c) => x * M[c]! + y * M[4 + c]! + z * M[8 + c]! + M[12 + c]!);
          (['x', 'y', 'z'] as const).forEach((a, c) => {
            expect(q[c]).toBeGreaterThan(b.min[a] - 1e-4);
            expect(q[c]).toBeLessThan(b.max[a] + 1e-4);
          });
        }
    }
    expect(n).toBeLessThan(140);
  });

  it('keeps the triangles of a whole map within budget', () => {
    for (const map of MAPS) {
      const m = mapModules(map, props);
      map.boxes.forEach((b) => m.add(b));
      expect(m.geo.idx.length / 3, map.id).toBeLessThan(110_000);
      if (!m.geo.isEmpty()) console.info(`${map.id}: ${m.geo.idx.length / 3} triangles in modules`);
    }
  });
});
