/** The files exported by tools/blender against what the game expects from them. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ATTACHMENTS } from '@zf/shared/content/attachments';
import { WEAPONS } from '@zf/shared/content/weapons';
import type { WeaponDef } from '@zf/shared/types/content';
import type { MapDef } from '@zf/shared/types/map';
import { MAP as blackcurrent } from '@zf/shared/maps/blackcurrent';
import { MAP as foundry } from '@zf/shared/maps/foundry';
import { MAP as mirage } from '@zf/shared/maps/mirage';
import { MAP as range } from '@zf/shared/maps/range';
import { MAP as skyline } from '@zf/shared/maps/skyline';
import { MAP as terminal09 } from '@zf/shared/maps/terminal09';
import { MAP as whiteout } from '@zf/shared/maps/whiteout';
import { WEAPON_TUNING } from '@zf/shared/sim/weapon';
import { parseGlb, type GlbDoc } from '../engine/glb';
import { FP, fpClips, sampleFp, type FpClip } from './fpClips';
import { bakedGeometry, bakedParts, weaponModelIds } from './weapon/baked';
import { buildHandgun, buildLongGun, type AttachSet } from './weapon/bodies';
import { magShapeOf } from './weapon/magGrip';
import { WeaponGeo } from './weapon/wgeo';
import { MODULE_SIZE, copies, fillBox, mapModules, moduleOf, type ModuleId } from './props/modules';

const load = (name: string): GlbDoc => {
  const b = readFileSync(fileURLToPath(new URL(`../../public/models/${name}.glb`, import.meta.url)));
  return parseGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};
const soldier = load('soldier');
const rifle = load('rifle');
const arms = load('arms');
const anim = load('fpanim');
const GUNS = WEAPONS.map((def) => [def.id, def, load(weaponModelIds(def.id)[0]!)] as const);
const props = load('props');
const acc = load('accesorios');
const mags = load('cargadores');
const gear = (['equipo', 'rachas', 'dianas', 'manos'] as const).map((id) => [id, load(id)] as const);
const MAPS: MapDef[] = [foundry, mirage, whiteout, terminal09, blackcurrent, skyline, range];

describe('exported meshes', () => {
  it.each([['soldier', soldier], ['rifle', rifle], ['arms', arms], ['props', props], ['accesorios', acc], ['cargadores', mags], ...gear, ...GUNS.slice(1).map(([id, , doc]) => [id, doc] as const)] as const)('%s: valid indices, unit normals, triangles facing outwards', (_n, doc) => {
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

describe('weapons made in Blender', () => {
  /** They come with a scope in place of their iron sights. */
  const SCOPED = ['atlas_r', 'longinus_sa50'];
  const att = (id: string) => ATTACHMENTS.find((a) => a.id === id)!;
  const build = (def: WeaponDef, doc: GlbDoc, att: AttachSet = {}) => {
    const model = (d: GlbDoc) => ({ id: 'rifle', doc: d, maps: 'hi' }) as const;
    const docs = { gun: doc, rifle, acc, mag: mags };
    const parts = bakedParts({ gun: model(doc), rifle: model(rifle), acc: model(acc), mag: model(mags) });
    const wg = new WeaponGeo(0, () => 1);
    const layout = /pistol|revolver/.test(def.model.body) ? buildHandgun(wg, def, att, parts) : buildLongGun(wg, def, att, parts);
    /** Largest z of everything that was put on, where it was put. */
    const front = (skip: (g: string) => boolean = () => false): number => {
      let z = -Infinity;
      for (const r of parts.placed) {
        if (skip(r.group)) continue;
        for (const d of bakedGeometry(docs[r.src], [r], 0, { x: 0, y: 0, z: 0 }).values()) for (let i = 2; i < d.positions!.length; i += 3) z = Math.max(z, d.positions![i]!);
      }
      return z;
    };
    // lenses, reticles and lights are drawn by the game on top of the model, and the crown of the barrel of the revolver;
    // the shell in the fingers while a tube is loaded, too
    const left = [...wg.batches.values()].filter((b) => !b.geo.isEmpty() && !['glass', 'ret', 'emit'].includes(b.layer)).map((b) => `${b.group}:${b.layer}`).filter((k) => def.model.body !== 'revolver' || k !== 'static:metal').filter((k) => def.id !== 'striker_m3' || k !== 'mag:metal');
    return { layout, parts, front, left };
  };
  const extent = (doc: GlbDoc, groups: string[], axis: 0 | 1 | 2): [number, number] => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const g of groups) for (const p of doc.meshes.get(g)?.prims ?? []) for (let i = axis; i < p.positions.length; i += 3) { lo = Math.min(lo, p.positions[i]!); hi = Math.max(hi, p.positions[i]!); }
    return [lo, hi];
  };

  it.each(GUNS)('%s: every group is used and nothing procedural is left on the bare weapon', (id, def, doc) => {
    const { parts, left } = build(def, doc);
    const conditional = ['base_plus', 'miras_plegadas', 'punto_rojo', 'asidero', ...(SCOPED.includes(id) ? ['miras'] : [])];
    for (const g of doc.meshes.keys()) if (!g.endsWith('@1') && !conditional.includes(g)) expect(parts.used.has(g), g).toBe(true);
    for (const g of ['fijo', 'cargador', 'palanca']) if (doc.meshes.has(g)) expect(doc.meshes.has(`${g}@1`), `${g}@1`).toBe(true);
    expect(left).toEqual([]);
  });

  it.each(GUNS)('%s: muzzle, magazine and sights are where the game expects them', (id, def, doc) => {
    const { layout, parts } = build(def, doc);
    const all = [...parts.used];
    expect(extent(doc, all, 2)[1]).toBeGreaterThan(layout.muzzle.z - 0.012);
    expect(extent(doc, all, 2)[1]).toBeLessThan(layout.muzzle.z + 0.012);
    if (SCOPED.includes(id)) {
      const scope = parts.placed.find((p) => p.group === 'mira_serie')!;
      const y = extent(acc, ['mira_serie'], 1);
      expect(layout.sightAxisY).toBeGreaterThan(y[0] + scope.at.y!);
      expect(layout.sightAxisY).toBeLessThan(y[1] + scope.at.y!);
      expect(layout.eyepiece).not.toBeNull();
      return;
    }
    const sights = extent(doc, all.filter((g) => g.startsWith('miras') || (def.model.body === 'revolver' && g === 'fijo')), 1);
    expect(sights[1]).toBeGreaterThan(layout.sightAxisY - 0.003);
    expect(sights[1]).toBeLessThan(layout.sightAxisY + 0.014);
    if (!doc.meshes.has('cargador')) return;
    const y = extent(doc, ['cargador'], 1);
    expect(y[0]).toBeLessThan(layout.magPivot.y);
    expect(y[1]).toBeGreaterThan(layout.magPivot.y - 0.005);
  });

  it.each(GUNS)('%s: the left hand closes on the magazine, whichever one is mounted', (id, def, doc) => {
    if (id === 'striker_m3') return; // a tube is loaded shell by shell
    for (const a of [null, ...ATTACHMENTS.filter((x) => x.slot === 'magazine' && def.allowedAttachments.includes(x.id))]) {
      const { layout, parts } = build(def, doc, a ? { magazine: a } : {});
      const mag = magShapeOf(parts.magazine(['cargador', 'base_plus'].filter((g) => parts.used.has(g))))!;
      const h = layout.magHand;
      const m = Matrix.Compose(Vector3.One(), Quaternion.RotationYawPitchRoll(h.ry, h.rx, h.rz), new Vector3(h.x, h.y, h.z));
      const palm = Vector3.TransformCoordinates(new Vector3(0.03, -0.062, 0), m);
      const name = `${a?.id ?? 'own'}: palm at ${palm.x.toFixed(3)} ${palm.y.toFixed(3)} ${palm.z.toFixed(3)}`;
      if (def.model.body === 'revolver') {
        expect(Math.abs(palm.y - (mag.base + mag.top) / 2), name).toBeLessThan(0.015);
        continue;
      }
      expect(palm.y, name).toBeGreaterThan(mag.base - 0.005);
      expect(palm.y, name).toBeLessThan(layout.magPivot.y - 0.005);
      const cut = mag.cut(Math.max(palm.y, mag.base + 0.004))!;
      expect(palm.z, name).toBeGreaterThan(cut.back - 0.004);
      expect(palm.z, name).toBeLessThan(cut.front + 0.004);
      if (!layout.isHandgun) expect(Math.abs(palm.x - cut.left), name).toBeLessThan(0.006);
    }
  });

  it('the reload clips were animated with the hand where the AX-14 has it', () => {
    const [, def, doc] = GUNS.find(([id]) => id === 'ax14')!;
    const { magHand: h, magPivot } = build(def, doc).layout;
    const py = readFileSync(fileURLToPath(new URL('../../../tools/blender/fp_anims.py', import.meta.url)), 'utf8');
    const nums = (name: string): number[] => (new RegExp(`^${name} = (\\(.*?\\))\\s*(#|$)`, 'm').exec(py)![1]!.match(/-?[\d.]+/g) ?? []).map(Number);
    const mine = [h.x, h.y, h.z, h.rx, h.ry, h.rz];
    nums('MAG_HAND').forEach((v, i) => expect(v).toBeCloseTo(mine[i]!, 2));
    expect(nums('MAG_PIVOT')[2]).toBeCloseTo(magPivot.z, 3);
  });

  it('attachments replace the part they sit on', () => {
    const [, def, doc] = GUNS.find(([id]) => id === 'halcyon_g3')!;
    const used = (a: AttachSet): Set<string> => build(def, doc, a).parts.used;
    const placed = (a: AttachSet): string[] => build(def, doc, a).parts.placed.map((p) => `${p.src}:${p.group}`);
    expect(placed({ optic: att('optic_red_dot') })).toContain('rifle:punto_rojo');
    expect(used({ optic: att('optic_red_dot') }).has('miras')).toBe(false);
    expect(used({ magazine: att('mag_extended') }).has('cargador')).toBe(false);
    expect(placed({ magazine: att('mag_extended') })).toContain('mag:ampliado_halcyon_g3');
    expect(used({ muzzle: att('muzzle_suppressor') }).has('apagallamas')).toBe(false);
    expect(placed({ muzzle: att('muzzle_suppressor') })).toContain('acc:supresor');
  });

  it.each(GUNS)('%s: every attachment it takes comes from a model, and the muzzle stays at the end of the barrel', (_id, def, doc) => {
    for (const a of ATTACHMENTS.filter((x) => def.allowedAttachments.includes(x.id))) {
      const { left, layout, front, parts } = build(def, doc, { [a.slot]: a });
      expect(left, a.id).toEqual([]);
      for (const r of parts.placed) expect(({ gun: doc, rifle, acc, mag: mags })[r.src].meshes.has(`${r.group}@1`), `${r.group}@1`).toBe(true);
      if (a.slot !== 'muzzle' && a.slot !== 'barrel') continue;
      const z = Math.max(front(), extent(doc, [...parts.used].filter((g) => !parts.placed.some((p) => p.group === g)), 2)[1]);
      expect(z, a.id).toBeGreaterThan(layout.muzzle.z - 0.014);
      expect(z, a.id).toBeLessThan(layout.muzzle.z + 0.014);
    }
  });
});

describe('first-person clips', () => {
  const clips = fpClips(anim)!;
  const out = new Float32Array(FP.N);
  const at = (c: FpClip, s: number): number[] => [...sampleFp(c, s / c.seconds, out)];
  const rest = (v: number[], from: number, n: number): void => v.slice(from, from + n).forEach((x) => expect(Math.abs(x)).toBeLessThan(1e-3));

  const ONCE = ['ADS_In', 'Fire', 'Reload_Tactical', 'Reload_Empty', 'Inspect', 'Inspect_MagCheck'] as const;
  const LOOPS = ['Idle', 'Walk', 'Sprint'] as const;
  /** Largest value of a channel and when it happens (s). */
  const peak = (c: FpClip, ch: number, sign: 1 | -1): { v: number; s: number } => {
    let best = { v: -Infinity, s: 0 };
    for (let f = 0; f <= c.frames; f++) if (c.data[f * FP.N + ch]! * sign > best.v) best = { v: c.data[f * FP.N + ch]! * sign, s: f / 60 };
    return best;
  };

  it('last as long as the actions of the simulation, with their marks in order', () => {
    expect(clips.Reload_Tactical.seconds).toBeCloseTo(2.2);
    expect(clips.Reload_Empty.seconds).toBeCloseTo(2.8);
    for (const n of ['Inspect', 'Inspect_MagCheck'] as const) expect(clips[n].seconds).toBeCloseTo(WEAPON_TUNING.inspectMs / 1000);
    expect(clips.Reload_Tactical.cues.map((c) => c.cue)).toEqual(['magOut', 'magIn', 'slap']);
    expect(clips.Reload_Empty.cues.map((c) => c.cue)).toEqual(['magOut', 'magIn', 'slap', 'bolt']);
    expect(clips.Inspect.cues.map((c) => c.cue)).toEqual(['pull', 'bolt']);
    expect(clips.Inspect_MagCheck.cues.map((c) => c.cue)).toEqual(['magOut', 'magIn', 'slap']);
  });

  it.each(ONCE)('%s starts and ends at rest', (n) => {
    const c = clips[n];
    for (const t of [0, c.seconds]) rest(at(c, t), FP.gun, FP.parts - FP.gun);
  });

  it.each(LOOPS)('%s closes its loop', (n) => {
    const c = clips[n];
    const v = (f: number, ch: number): number => c.data[f * FP.N + ch]!;
    for (let ch = 0; ch < FP.parts; ch++) {
      expect(v(c.frames, ch)).toBeCloseTo(v(0, ch), 3);
      if (n !== 'Idle') continue; // the steps start with the blow of the heel
      let step = 0;
      for (let f = 0; f < c.frames; f++) step = Math.max(step, Math.abs(v(f + 1, ch) - v(f, ch)));
      expect(Math.abs(v(1, ch) - v(0, ch) - (v(c.frames, ch) - v(c.frames - 1, ch)))).toBeLessThanOrEqual(step * 0.9 + 1e-4);
    }
  });

  it('nothing moves in straight lines or stops dead: every channel changes speed gradually, except at the blows', () => {
    for (const n of [...ONCE, ...LOOPS])
      for (let f = 1; f < clips[n].frames; f++) {
        if (n === 'Reload_Empty' && Math.abs(f - 44) < 3) continue; // the magazine is swapped out of view
        for (let ch = 0; ch < FP.parts; ch++) {
          const d = clips[n].data[(f + 1) * FP.N + ch]! - clips[n].data[f * FP.N + ch]!;
          expect(Math.abs(d), `${n} ${ch} ${f}`).toBeLessThan(ch < 3 ? 0.03 : ch < FP.mag ? 0.09 : ch < FP.hand ? 0.09 : ch < FP.palm ? 0.25 : 0.45);
        }
      }
  });

  it('breathing draws a small eight: two breaths up and down for one trip from side to side', () => {
    const c = clips.Idle;
    const turns = (ch: number): number => {
      const m = Array.from({ length: c.frames }, (_, f) => c.data[f * FP.N + ch]!);
      const mid = (Math.max(...m) + Math.min(...m)) / 2;
      return m.filter((v, i) => v > mid && m[(i + 1) % m.length]! <= mid).length;
    };
    expect(turns(FP.gun)).toBe(1);
    expect(turns(FP.gun + 1)).toBe(2);
    for (let s = 0; s <= c.seconds; s += 0.1) at(c, s).slice(0, 3).forEach((v) => expect(Math.abs(v)).toBeLessThan(0.006));
  });

  it('the weapon drops when each boot lands, and harder at a sprint', () => {
    const drop = (c: FpClip, f0: number): number => {
      const y = (f: number): number => c.data[(f % c.frames) * FP.N + FP.gun + 1]!;
      return y(f0) - Math.min(...Array.from({ length: 9 }, (_, i) => y(f0 + i)));
    };
    const w = [0, 27].map((f) => drop(clips.Walk, f));
    const r = [0, 24].map((f) => drop(clips.Sprint, f));
    for (const v of w) expect(v).toBeGreaterThan(0.004);
    for (let i = 0; i < 2; i++) expect(r[i]!).toBeGreaterThan(w[i]! * 1.5);
    expect(clips.Sprint.pose[4]).toBeLessThan(-0.5); // carried across the body
  });

  it('a shot kicks within two frames, the muzzle first, and takes far longer to come back', () => {
    const c = clips.Fire;
    const back = peak(c, FP.gun + 2, -1);
    const rise = peak(c, FP.gun + 3, -1);
    expect(back.s).toBeLessThanOrEqual(2 / 60 + 1e-6);
    expect(rise.s).toBeLessThanOrEqual(back.s + 1e-6);
    let half = 0;
    for (let f = Math.round(back.s * 60); f <= c.frames && half === 0; f++) if (-c.data[f * FP.N + 2]! < back.v / 2) half = f / 60;
    expect(half - back.s).toBeGreaterThan(back.s * 1.5);
  });

  it('aiming ends in a small shake that dies out', () => {
    const c = clips.ADS_In;
    const ready = c.cues[0]!.at * c.seconds;
    const amp = (a: number, b: number): number => {
      let m = 0;
      for (let s = a; s < b; s += 1 / 120) m = Math.max(m, ...at(c, s).slice(FP.gun + 3, FP.gun + 6).map(Math.abs));
      return m;
    };
    expect(amp(ready + 0.02, ready + 0.15)).toBeGreaterThan(0.004);
    expect(amp(ready + 0.02, ready + 0.15)).toBeLessThan(0.03);
    expect(amp(ready + 0.32, c.seconds)).toBeLessThan(0.003);
  });

  it('the empty magazine drops faster and faster', () => {
    const y = [0.44, 0.52, 0.6, 0.68].map((s) => at(clips.Reload_Empty, s)[FP.mag + 1]!);
    const step = [y[0]! - y[1]!, y[1]! - y[2]!, y[2]! - y[3]!];
    expect(step[0]).toBeGreaterThan(0);
    expect(step[1]).toBeGreaterThan(step[0]!);
    expect(step[2]).toBeGreaterThan(step[1]!);
  });

  it('the magazine goes in, stays a few millimetres short and is driven home by the palm', () => {
    for (const n of ['Reload_Tactical', 'Reload_Empty', 'Inspect_MagCheck'] as const) {
      const c = clips[n];
      const when = (q: string): number => c.cues.find((k) => k.cue === q)!.at * c.seconds;
      const y = at(c, (when('magIn') + when('slap')) / 2)[FP.mag + 1]!;
      expect(y).toBeLessThan(-0.003);
      expect(y).toBeGreaterThan(-0.01);
      rest(at(c, when('slap') + 0.02), FP.mag, 5);
      // the blow is felt in the whole weapon
      const before = at(c, when('slap'))[FP.gun + 1]!;
      expect(Math.max(...[0.03, 0.05, 0.07].map((s) => at(c, when('slap') + s)[FP.gun + 1]!)) - before).toBeGreaterThan(0.004);
    }
  });

  it('the bolt stays back until the thumb hits the release, and the magazine is home by then', () => {
    const c = clips.Reload_Empty;
    const bolt = c.cues.find((q) => q.cue === 'bolt')!.at * c.seconds;
    const before = at(c, bolt - 0.02);
    expect(before[FP.parts]).toBeCloseTo(1, 2);
    expect(before[FP.hand + 2]).toBeGreaterThan(0.95);
    rest(before, FP.mag, 5);
    expect(at(c, bolt + 0.035)[FP.parts]).toBeLessThan(0.1);
    expect(at(c, bolt + 0.12)[FP.parts]).toBeCloseTo(0, 2);
  });

  it('does not blend the magazine across its swap out of view', () => {
    let jumps = 0;
    for (const n of ONCE) {
      const c = clips[n];
      for (let i = 0; i < c.frames; i++) {
        const y0 = c.data[i * FP.N + FP.mag + 1]!;
        const y1 = c.data[(i + 1) * FP.N + FP.mag + 1]!;
        if (Math.abs(y0 - y1) <= 0.12) continue;
        jumps++;
        expect(sampleFp(c, (i + 0.5) / c.frames, out)[FP.mag + 1]).toBeCloseTo(y0, 5);
        expect(Math.min(y0, y1)).toBeLessThan(-0.4);
      }
    }
    expect(jumps).toBeLessThanOrEqual(1);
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
