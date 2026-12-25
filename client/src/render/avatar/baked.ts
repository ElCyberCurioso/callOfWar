/**
 * Soldier made in Blender (tools/blender, `client/public/models/soldier.glb`): high-poly cloth and gear baked onto a
 * game mesh, skinned in A-pose, and its locomotion clips.
 *
 * The clips are not played bone by bone. They are resampled by gait phase into what the avatar needs to stay
 * responsive: the motion of pelvis, trunk, head, weapon and loose gear, and the path of each foot over the ground. The avatar
 * then solves the legs with IK, so the same run works forwards, sideways and backwards without the feet sliding.
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AssetManager } from '../../engine/assets';
import type { GlbDoc, GlbPrimitive, GlbTrack } from '../../engine/glb';
import { linearPaint, skinPaint, type AvatarMatKey, type ResolvedLook } from './amat';
import type { SkinData } from './rig';
import type { RGB } from './skinGeo';

export interface BindBone {
  name: string;
  /** Model-space bind matrix, in the convention of the game skeleton (limbs along -Y, knees and elbows along +Z). */
  bind: Matrix;
}

/** Channels of a clip sample, in game units (radians, metres; pelvis relative to its rest position). */
export const CH = {
  pelX: 0, pelY: 1, pelZ: 2,
  pel: 3, spine: 6, chest: 9, neck: 12, head: 15, pack: 18, pouch: 21,
  /** Ankle position and pitch (+ = heel up) of each foot: L then R. */
  footL: 24, footR: 28,
  /** Weapon against its hold pose, in body axes: offset from the shoulder pocket and turn about it. */
  gunPos: 32, gunRot: 35,
  /** Mean yaw of chest, neck and head (constant in a clip): the bladed stance, which is not part of the sway. */
  mid: 38,
  N: 41,
} as const;

export interface GaitClip {
  /** Metres per cycle (two steps); 0 for clips that follow the clock. */
  stride: number;
  /** Speed it was animated for (m/s). */
  speed: number;
  /** Length in seconds. */
  seconds: number;
  frames: number;
  /** frames × CH.N */
  data: Float32Array;
}

export const CLIP_NAMES = ['Soldier_Idle', 'Soldier_Crouch_Idle', 'Soldier_Walk', 'Soldier_Run', 'Soldier_Sprint', 'Soldier_Crouch_Walk'] as const;
export type ClipName = (typeof CLIP_NAMES)[number];
export type GaitClips = Record<ClipName, GaitClip>;

export interface BakedSoldier {
  parts(look: ResolvedLook, lod: 0 | 1): { key: AvatarMatKey; data: SkinData }[];
  bones: ReadonlyMap<string, Matrix>;
  clips: GaitClips;
}

const TRUNK = [['pelvis', CH.pel], ['spine', CH.spine], ['chest', CH.chest], ['neck', CH.neck], ['head', CH.head], ['pack', CH.pack], ['pouch', CH.pouch]] as const;
const PARENT: Record<string, string | undefined> = { spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', pack: 'chest', pouch: 'pelvis' };
/** Control bone that carries the weapon: animated, but no vertex follows it. */
const GUN = 'ctrl_arma';

const done = new WeakMap<GlbDoc, BakedSoldier>();

/** `order`: bone names of the game skeleton, whose indices the vertices use. */
export function bakedSoldier(a: AssetManager, order: readonly string[]): BakedSoldier | null {
  const doc = a.model('soldier');
  if (!doc) return null;
  let b = done.get(doc);
  if (!b) done.set(doc, (b = convertSoldier(doc, order)));
  return b;
}

/** Bind frame whose -Y axis points along `dir` and whose +Z axis is `front`. */
function limbFrame(at: Vector3, dir: Vector3, front: Vector3): Matrix {
  const y = dir.scale(-1).normalize();
  const z = front.subtract(y.scale(Vector3.Dot(front, y))).normalize();
  const x = Vector3.Cross(y, z);
  const m = Matrix.Identity();
  Matrix.FromXYZAxesToRef(x, y, z, m);
  m.setTranslation(at);
  return m;
}

/** Joint positions of the bind pose → matrices in the convention of the game skeleton. */
export function bindFrames(doc: GlbDoc): { bones: Map<string, Matrix>; scale: number } {
  const ib = doc.inverseBind;
  if (!ib) throw new Error('soldier.glb: no skin');
  const pos = new Map<string, Vector3>();
  // the vertices are quantised: the scale back to metres is folded into the inverse bind matrices
  const scale = Math.hypot(ib[0]!, ib[1]!, ib[2]!);
  doc.joints.forEach((name, i) => {
    const o = i * 16;
    const t = [ib[o + 12]!, ib[o + 13]!, ib[o + 14]!];
    const p = [0, 1, 2].map((r) => -(ib[o + r * 4]! * t[0]! + ib[o + r * 4 + 1]! * t[1]! + ib[o + r * 4 + 2]! * t[2]!) / scale);
    pos.set(name, new Vector3(p[0], p[1], p[2]));
  });
  const at = (n: string): Vector3 => {
    const p = pos.get(n);
    if (!p) throw new Error(`soldier.glb: bone ${n} missing`);
    return p;
  };
  const bones = new Map<string, Matrix>();
  const back = new Vector3(0, 0, -1);
  const front = new Vector3(0, 0, 1);
  for (const n of ['pelvis', 'spine', 'chest', 'neck', 'head', 'pack', 'pouch', 'footL', 'footR', GUN]) bones.set(n, Matrix.Translation(at(n).x, at(n).y, at(n).z));
  for (const s of ['L', 'R']) {
    const seg = (a: string, b: string): Vector3 => at(b + s).subtract(at(a + s));
    // the elbows of the solver point along +Z of the arm: backwards in the A-pose
    const upper = limbFrame(at(`upperArm${s}`), seg('upperArm', 'foreArm'), back);
    const fore = limbFrame(at(`foreArm${s}`), seg('foreArm', 'hand'), back);
    const thigh = limbFrame(at(`thigh${s}`), seg('thigh', 'shin'), front);
    const shin = limbFrame(at(`shin${s}`), seg('shin', 'foot'), front);
    bones.set(`upperArm${s}`, upper).set(`shoulder${s}`, upper).set(`foreArm${s}`, fore).set(`elbow${s}`, fore);
    bones.set(`thigh${s}`, thigh).set(`hip${s}`, thigh).set(`shin${s}`, shin).set(`knee${s}`, shin);
    bones.set(`hand${s}`, limbFrame(at(`hand${s}`), seg('foreArm', 'hand'), front));
  }
  return { bones, scale };
}

// ====================================================================== clips

const rotated = (v: Vector3, q: Quaternion): Vector3 => v.rotateByQuaternionToRef(q, new Vector3());

export function trackSampler(tracks: readonly GlbTrack[], node: string, path: GlbTrack['path'], rest: readonly number[]): (t: number, out: number[]) => void {
  const tr = tracks.find((k) => k.node === node && k.path === path);
  const n = path === 'rotation' ? 4 : 3;
  return (t, out) => {
    if (!tr) {
      for (let c = 0; c < n; c++) out[c] = rest[c]!;
      return;
    }
    const { times, values } = tr;
    let i = 0;
    while (i < times.length - 1 && times[i + 1]! <= t) i++;
    const j = Math.min(i + 1, times.length - 1);
    const k = j > i ? Math.min(1, Math.max(0, (t - times[i]!) / (times[j]! - times[i]!))) : 0;
    let dot = 0;
    if (n === 4) for (let c = 0; c < 4; c++) dot += values[i * 4 + c]! * values[j * 4 + c]!;
    const sg = dot < 0 ? -1 : 1;
    let len = 0;
    for (let c = 0; c < n; c++) {
      out[c] = values[i * n + c]! * (1 - k) + values[j * n + c]! * k * sg;
      len += out[c]! * out[c]!;
    }
    if (n === 4) for (let c = 0; c < 4; c++) out[c] = out[c]! / Math.sqrt(len);
  };
}

/** Resamples a clip by phase. Turns are taken relative to the bind pose, so the axes of the Blender bones do not matter. */
export function resample(doc: GlbDoc, name: string, meta: { stride: number; speed: number }): GaitClip {
  const tracks = doc.clips.get(name);
  if (!tracks) throw new Error(`soldier.glb: clip ${name} missing`);
  const seconds = Math.max(...tracks.map((t) => t.times[t.times.length - 1] ?? 0));
  const idx = new Map(doc.nodes.map((n, i) => [n.name, i]));
  const want = ['pelvis', 'spine', 'chest', 'neck', 'head', 'pack', 'pouch', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', GUN];
  const chain: number[] = [];
  const add = (i: number): void => {
    if (i < 0 || chain.includes(i)) return;
    add(doc.nodes[i]!.parent);
    chain.push(i);
  };
  for (const w of want) add(idx.get(w) ?? -1);
  const read = chain.map((i) => {
    const n = doc.nodes[i]!;
    return { i, n, r: trackSampler(tracks, n.name, 'rotation', n.r), t: trackSampler(tracks, n.name, 'translation', n.t) };
  });
  const { bones, scale } = bindFrames(doc);
  const gunRest = (bones.get(GUN) as Matrix).getTranslation();
  // bind orientation of each Blender bone, from its inverse bind matrix
  const bind = new Map<string, Quaternion>();
  doc.joints.forEach((jn, i) => {
    const m = Matrix.FromArray(Array.from(doc.inverseBind!.subarray(i * 16, i * 16 + 16), (v, k) => (k % 4 < 3 && k < 12 ? v / scale : v)));
    bind.set(jn, Quaternion.FromRotationMatrix(m.getRotationMatrix().transpose()));
  });

  // the frames of Blender themselves: between two of them the joints turn, and the boot would leave the ground by millimetres
  const frames = Math.round(seconds * (seconds > 2 ? 10 : 60));
  const out = new Float32Array(frames * CH.N);
  const world = new Map<number, Matrix>();
  const q = [0, 0, 0, 1];
  const p = [0, 0, 0];
  const delta = (w: string): Quaternion => {
    // turn of the bone since the bind pose, in model space
    const g = Quaternion.FromRotationMatrix((world.get(idx.get(w)!) as Matrix).getRotationMatrix());
    return g.multiply(Quaternion.Inverse(bind.get(w) as Quaternion));
  };
  const gunQ: Quaternion[] = [];
  for (let f = 0; f < frames; f++) {
    const t = (f / frames) * seconds;
    for (const c of read) {
      c.r(t, q);
      c.t(t, p);
      const local = Matrix.Compose(Vector3.One(), new Quaternion(q[0], q[1], q[2], q[3]), new Vector3(p[0], p[1], p[2]));
      const parent = world.get(c.n.parent);
      world.set(c.i, parent ? local.multiply(parent) : local);
    }
    const o = f * CH.N;
    const at = (w: string): Vector3 => (world.get(idx.get(w)!) as Matrix).getTranslation();
    const pel = at('pelvis').subtract((bones.get('pelvis') as Matrix).getTranslation());
    out[o + CH.pelX] = pel.x;
    out[o + CH.pelY] = pel.y;
    out[o + CH.pelZ] = pel.z;
    const d = new Map<string, Quaternion>();
    for (const [w, ch] of TRUNK) {
      const g = delta(w);
      d.set(w, g);
      const par = PARENT[w];
      const e = (par ? Quaternion.Inverse(d.get(par) as Quaternion).multiply(g) : g).toEulerAngles();
      out[o + ch] = e.x;
      out[o + ch + 1] = e.y;
      out[o + ch + 2] = e.z;
    }
    for (const [w, ch] of [['footL', CH.footL], ['footR', CH.footR]] as const) {
      const a = at(w);
      out[o + ch] = a.x;
      out[o + ch + 1] = a.y;
      out[o + ch + 2] = a.z;
      out[o + ch + 3] = delta(w).toEulerAngles().x;
    }
    // shoulder pocket: the bind position of the weapon control, carried by the chest
    const pocket = at(GUN).subtract(at('chest').add(rotated(gunRest.subtract((bones.get('chest') as Matrix).getTranslation()), d.get('chest') as Quaternion)));
    out.set([pocket.x, pocket.y, pocket.z], o + CH.gunPos);
    const g = delta(GUN);
    if (f && Quaternion.Dot(g, gunQ[0]!) < 0) g.scaleInPlace(-1);
    gunQ.push(g);
  }
  // the hold pose itself is up to the game: only what the weapon departs from its average counts
  const mean = new Quaternion(0, 0, 0, 0);
  for (const g of gunQ) mean.addInPlace(g);
  const hold = Quaternion.Inverse(mean.normalize());
  gunQ.forEach((g, f) => {
    const e = g.multiply(hold).toEulerAngles();
    out.set([e.x, e.y, e.z], f * CH.N + CH.gunRot);
  });
  const average = (ch: number): number => {
    let s = 0;
    for (let f = 0; f < frames; f++) s += out[f * CH.N + ch]!;
    return s / frames;
  };
  const gun = [0, 1, 2].map((k) => average(CH.gunPos + k));
  const mid = [CH.chest, CH.neck, CH.head].map((ch) => average(ch + 1));
  for (let f = 0; f < frames; f++) {
    gun.forEach((v, k) => (out[f * CH.N + CH.gunPos + k]! -= v));
    out.set(mid, f * CH.N + CH.mid);
  }
  return { ...meta, seconds, frames, data: out };
}

/** Adds `w` × the sample of `clip` at `phase` (in cycles) to `out`. */
export function sampleClip(clip: GaitClip, phase: number, w: number, out: Float32Array): void {
  const u = (phase - Math.floor(phase)) * clip.frames;
  const i = Math.floor(u) % clip.frames;
  const j = (i + 1) % clip.frames;
  const k = u - Math.floor(u);
  const a = i * CH.N;
  const b = j * CH.N;
  const d = clip.data;
  for (let c = 0; c < CH.N; c++) out[c]! += w * (d[a + c]! * (1 - k) + d[b + c]! * k);
}

// ====================================================================== geometry

export function convertSoldier(doc: GlbDoc, order: readonly string[]): BakedSoldier {
  const { bones, scale } = bindFrames(doc);
  const remap = doc.joints.map((n) => {
    if (n === GUN) return 0;
    const i = order.indexOf(n);
    if (i < 0) throw new Error(`soldier.glb: unknown bone ${n}`);
    return i;
  });
  const meta = (doc.extras.clips ?? {}) as Record<string, { stride: number; speed: number } | undefined>;
  const clips = Object.fromEntries(CLIP_NAMES.map((n) => [n, resample(doc, n, meta[n] ?? { stride: 0, speed: 0 })])) as GaitClips;

  const parts = (look: ResolvedLook, lod: 0 | 1): { key: AvatarMatKey; data: SkinData }[] => {
    const groups = ['cuerpo', 'cara'];
    if (look.mask === 'balaclava') groups.push('pasamontanas');
    if (look.mask !== 'visor' && look.helmet !== 'heavy') groups.push('ojos');
    if (look.helmet === 'tactical') groups.push('casco', 'auriculares', 'barboquejo');
    const uniform = linearPaint(look.uniform);
    const paints: Record<string, RGB> = {
      uniform,
      cloth2: uniform,
      vest: linearPaint(look.vest, 'vest'),
      gloves: linearPaint(look.gloves, 'gloves'),
      accent: linearPaint(look.accent),
      skin: skinPaint(look.skin),
      metal: [0.5, 0.49, 0.47],
    };
    const batches = new Map<AvatarMatKey, { prims: { p: GlbPrimitive; c: RGB }[]; n: number; ni: number }>();
    for (const g of groups) {
      const mesh = doc.meshes.get(lod ? `${g}@1` : g);
      for (const p of mesh?.prims ?? []) {
        const key: AvatarMatKey = p.material === 'rel' ? 'rel' : p.material === 'skin' && !lod ? 'face' : 'baked';
        let b = batches.get(key);
        if (!b) batches.set(key, (b = { prims: [], n: 0, ni: 0 }));
        b.prims.push({ p, c: paints[p.material] ?? [1, 1, 1] });
        b.n += p.positions.length / 3;
        b.ni += p.indices.length;
      }
    }
    const out: { key: AvatarMatKey; data: SkinData }[] = [];
    for (const [key, b] of batches) {
      const d: SkinData = {
        positions: new Float32Array(b.n * 3),
        normals: new Float32Array(b.n * 3),
        uvs: new Float32Array(b.n * 2),
        colors: new Float32Array(b.n * 4).fill(1),
        indices: b.n > 65535 ? new Uint32Array(b.ni) : new Uint16Array(b.ni),
        bones: new Float32Array(b.n * 4),
        weights: new Float32Array(b.n * 4),
      };
      let v = 0;
      let ix = 0;
      for (const { p, c } of b.prims) {
        const n = p.positions.length / 3;
        for (let i = 0; i < n * 3; i++) d.positions[v * 3 + i] = p.positions[i]! * scale;
        d.normals.set(p.normals, v * 3);
        d.uvs.set(p.uvs, v * 2);
        if (key !== 'rel') for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) d.colors[(v + i) * 4 + q] = c[q]! * (p.colors?.[i * 3 + q] ?? 1);
        for (let i = 0; i < n * 4; i++) d.bones[v * 4 + i] = remap[p.joints?.[i] ?? 0]!;
        if (p.weights) d.weights.set(p.weights, v * 4);
        for (let i = 0; i < p.indices.length; i++) d.indices[ix + i] = p.indices[i]! + v;
        v += n;
        ix += p.indices.length;
      }
      out.push({ key, data: d });
    }
    return out;
  };
  return { parts, bones, clips };
}
