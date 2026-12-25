/**
 * First-person clips authored in Blender (tools/blender/fp_anims.py → models/fpanim.glb).
 *
 * Four controls are animated instead of the bones: the weapon and the magazine (offset + turn), the weights of the
 * left hand between its anchors, and the moving parts. The viewmodel adds them to its own sway, recoil and aiming and
 * solves the arms with IK, so one clip fits every weapon that shares the mechanism.
 */
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { GlbDoc } from '../engine/glb';
import { trackSampler } from './avatar/baked';

/** Channels of a sample (game units: metres, radians; order YXZ as RotationYawPitchRoll). */
export const FP = {
  /** Weapon: x y z rx ry rz. */
  gun: 0,
  /** Magazine: x y z rx rz. */
  mag: 6,
  /** Left hand weights: magazine, pouch, bolt release. */
  hand: 11,
  /** Bolt, charging handle, trigger. */
  parts: 14,
  N: 17,
} as const;

export type FpCue = 'magOut' | 'magIn' | 'bolt';
export type FpClipName = 'respirar' | 'disparo' | 'recarga' | 'recarga_vacia';

export interface FpClip {
  seconds: number;
  frames: number;
  data: Float32Array;
  /** Sound marks, as a fraction of the clip. */
  cues: readonly { cue: FpCue; at: number }[];
}
export type FpClips = Record<FpClipName, FpClip>;

const RATE = 60;
const done = new WeakMap<GlbDoc, FpClips>();

export function fpClips(doc: GlbDoc | null): FpClips | null {
  if (!doc) return null;
  let c = done.get(doc);
  if (!c) {
    const clip = (n: FpClipName): FpClip => convert(doc, n);
    done.set(doc, (c = { respirar: clip('respirar'), disparo: clip('disparo'), recarga: clip('recarga'), recarga_vacia: clip('recarga_vacia') }));
  }
  return c;
}

function convert(doc: GlbDoc, name: FpClipName): FpClip {
  const tracks = doc.clips.get(name);
  const meta = (doc.extras.clips as Record<string, { dur: number; cues: Partial<Record<FpCue, number>> }> | undefined)?.[name];
  if (!tracks || !meta) throw new Error(`fpanim.glb: clip ${name} missing`);
  const frames = Math.round(meta.dur * RATE);
  const data = new Float32Array((frames + 1) * FP.N);
  const pos = (n: string): ((t: number, out: number[]) => void) => trackSampler(tracks, n, 'translation', [0, 0, 0]);
  const rot = (n: string): ((t: number, out: number[]) => void) => trackSampler(tracks, n, 'rotation', [0, 0, 0, 1]);
  const gunP = pos('ctl_arma');
  const gunR = rot('ctl_arma');
  const magP = pos('ctl_cargador');
  const magR = rot('ctl_cargador');
  const hand = pos('ctl_mano');
  const parts = pos('ctl_piezas');
  const v = [0, 0, 0, 1];
  for (let f = 0; f <= frames; f++) {
    const t = f / RATE;
    const o = f * FP.N;
    const put = (at: number, n = 3): void => {
      for (let i = 0; i < n; i++) data[o + at + i] = v[i] as number;
    };
    const turn = (): { x: number; y: number; z: number } => new Quaternion(v[0], v[1], v[2], v[3]).toEulerAngles();
    gunP(t, v);
    put(FP.gun);
    gunR(t, v);
    let e = turn();
    data[o + FP.gun + 3] = e.x;
    data[o + FP.gun + 4] = e.y;
    data[o + FP.gun + 5] = e.z;
    magP(t, v);
    put(FP.mag);
    magR(t, v);
    e = turn();
    data[o + FP.mag + 3] = e.x;
    data[o + FP.mag + 4] = e.z;
    hand(t, v);
    put(FP.hand);
    parts(t, v);
    put(FP.parts);
  }
  const cues = (Object.entries(meta.cues) as [FpCue, number][]).map(([cue, at]) => ({ cue, at: at / meta.dur })).sort((a, b) => a.at - b.at);
  return { seconds: meta.dur, frames, data, cues };
}

/** Writes the sample at `t` (0..1 of the clip) into `out`. A jump of the magazine (it is swapped out of view) is not blended. */
export function sampleFp(clip: FpClip, t: number, out: Float32Array): Float32Array {
  const u = Math.max(0, Math.min(1, t)) * clip.frames;
  const i = Math.min(clip.frames, Math.floor(u));
  const j = Math.min(clip.frames, i + 1);
  const a = i * FP.N;
  const b = j * FP.N;
  const d = clip.data;
  const k = u - i;
  const jump = Math.abs(d[a + FP.mag + 1]! - d[b + FP.mag + 1]!) > 0.12 || Math.abs(d[a + FP.mag]! - d[b + FP.mag]!) > 0.05;
  for (let c = 0; c < FP.N; c++) {
    const q = jump && c >= FP.mag && c < FP.hand ? 0 : k;
    out[c] = d[a + c]! * (1 - q) + d[b + c]! * q;
  }
  return out;
}
