/**
 * What a soldier does with trunk and arms besides walking and aiming, as others see it: changing weapon, throwing,
 * calling a streak, striking with the butt, working on a bomb, climbing, covering the eyes…
 *
 * Each gesture starts when its flag of the simulation goes up and runs on its own clock; if the flag goes down before
 * the end, it fades out from wherever it was. The result is a set of offsets for the pose (added to the gait and the
 * aim) and, for each hand, where it goes and how much it has left the weapon. Nothing here allocates once built.
 */
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PF } from '@zf/shared/types/game';
import { bump, clamp01, damp, lerp, sinNoise, smoothstep, window01 } from '../../animation/easing';
import { Track } from '../../animation/track';

export type GestureKind = 'switch' | 'melee' | 'throw' | 'device' | 'call' | 'work' | 'mantle' | 'inspect' | 'stun' | 'blind';
export type PropKind = 'granada' | 'detonador' | 'tableta' | 'radio';

type V3 = readonly [number, number, number];

/** Share of a change of weapon at which the old one is out of the way and the new one takes its place. */
export const SWAP_AT = 0.47;

/** Offsets for the pose of the trunk (rad; `crouch` 0..1, `knee` lifts the left one). */
export const enum B {
  pelRy, spRx, spRz, chRx, chRy, hdRx, hdRy, hdRz,
  crouch, knee, N,
}
const TRUNK = 8;

interface Spec {
  /** Length when nothing says otherwise (s): about what the simulation takes. */
  sec: number;
  flag: number;
  /** Goes on for as long as the flag is up. */
  loop?: boolean;
  /** How fast it gets hold of the body (1/s); those that start from rest need no softening. */
  rate?: number;
}
/** In the order in which they are laid on top of each other. */
const SPECS: Readonly<Record<GestureKind, Spec>> = {
  inspect: { sec: 4.2, flag: PF.INSPECT },
  switch: { sec: 0.78, flag: PF.SWITCHING },
  stun: { sec: 1.6, flag: PF.STUNNED, loop: true, rate: 11 },
  blind: { sec: 1.4, flag: PF.BLINDED, loop: true },
  mantle: { sec: 0.6, flag: PF.MANTLE },
  work: { sec: 2.4, flag: PF.INTERACTING, loop: true, rate: 6.5 },
  device: { sec: 0.82, flag: PF.DEVICE },
  call: { sec: 1.55, flag: PF.CALLING },
  throw: { sec: 0.68, flag: PF.THROWING },
  melee: { sec: 0.46, flag: PF.MELEE },
};
const KINDS = Object.keys(SPECS) as GestureKind[];

// ------------------------------------------------------------------ trunk and weapon: [g, …]

/** pelRy, spRx, spRz, chRx, chRy, hdRx, hdRy, hdRz. The hips lead, the chest follows and the head keeps looking ahead. */
const BODY: Readonly<Record<Exclude<GestureKind, 'work' | 'stun' | 'blind'>, Track>> = {
  switch: new Track([
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0.24, 0.07, 0.05, -0.03, 0.03, 0.1, 0.12, 0.06, 0], [0.47, 0.1, 0.09, -0.07, 0.05, 0.24, 0.2, 0.05, 0],
    [0.68, 0.0, 0.04, -0.02, 0.02, 0.04, 0.06, -0.02, 0], [0.84, -0.02, 0.0, 0, 0, -0.04, -0.02, 0, 0], [1, 0, 0, 0, 0, 0, 0, 0, 0],
  ]),
  // the shoulder of the butt goes back, and then the whole trunk goes with the blow
  melee: new Track([
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0.2, 0.14, -0.03, 0, -0.04, 0.26, 0, -0.26, 0], [0.45, -0.26, 0.17, 0.05, 0.1, -0.46, -0.12, 0.5, 0],
    [0.62, -0.22, 0.15, 0.05, 0.08, -0.4, -0.1, 0.44, 0], [1, 0, 0, 0, 0, 0, 0, 0, 0],
  ]),
  throw: new Track([
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0.13, -0.08, 0.04, 0.03, 0.03, -0.08, 0.14, 0.1, 0], [0.3, -0.24, -0.09, 0.07, -0.06, -0.42, 0.03, 0.46, 0],
    [0.42, 0.14, 0.09, -0.02, 0.07, 0.08, -0.06, -0.12, 0], [0.54, 0.2, 0.2, -0.07, 0.12, 0.42, -0.16, -0.42, 0], [0.74, 0.08, 0.09, -0.03, 0.05, 0.16, -0.05, -0.17, 0], [1, 0, 0, 0, 0, 0, 0, 0, 0],
  ]),
  device: new Track([
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0.2, 0.03, 0.05, 0.02, 0.04, 0.05, 0.2, -0.08, 0], [0.38, 0.05, 0.05, 0, 0.05, 0.1, 0.36, -0.12, 0.03], [0.58, 0.05, 0.05, 0, 0.05, 0.1, 0.35, -0.12, 0.03],
    [0.64, 0.05, 0.07, 0, 0.06, 0.1, 0.4, -0.12, 0.03], [0.78, 0.03, 0.03, 0, 0.02, 0.05, 0.16, -0.05, 0], [1, 0, 0, 0, 0, 0, 0, 0, 0],
  ]),
  call: new Track([
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0.12, 0.03, 0.05, 0.02, 0.03, 0.04, 0.16, -0.1, 0], [0.26, 0.05, 0.05, 0, 0.06, 0.1, 0.4, -0.08, 0.02], [0.45, 0.04, 0.045, 0.01, 0.055, 0.09, 0.37, -0.03, 0.03],
    [0.58, 0.04, 0.05, 0, 0.06, 0.1, 0.39, -0.06, 0.02], [0.63, 0.04, 0.065, 0, 0.07, 0.1, 0.44, -0.06, 0.02], [0.76, 0.03, 0.04, 0, 0.04, 0.07, 0.24, -0.04, 0.01], [0.9, 0, -0.01, 0, -0.01, 0, -0.04, 0, 0], [1, 0, 0, 0, 0, 0, 0, 0, 0],
  ]),
  mantle: new Track([
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0.25, 0.06, 0.12, 0.05, 0.05, 0.1, -0.22, -0.08, 0], [0.6, 0.12, 0.34, 0.08, 0.14, 0.2, -0.2, -0.2, 0], [1, 0, 0.05, 0, 0, 0, 0, 0, 0],
  ]),
  inspect: new Track([[0, 0, 0, 0, 0, 0, 0, 0, 0], [0.16, 0, 0.02, 0, 0.04, -0.06, 0.26, -0.14, 0], [0.45, 0, 0.02, 0, 0.04, -0.06, 0.26, -0.12, 0.05], [0.75, 0, 0.02, 0, 0.03, -0.05, 0.24, -0.1, -0.02], [1, 0, 0, 0, 0, 0, 0, 0, 0]]),
};
/** The radio goes by the mouth: the head leans to it instead of looking down. */
const BODY_RADIO = new Track([
  [0, 0, 0, 0, 0, 0, 0, 0, 0], [0.14, 0.02, 0.04, 0.02, 0.02, 0.03, 0.14, -0.12, 0], [0.32, 0.03, 0.03, 0.03, 0.02, 0.08, 0.12, -0.16, 0.13], [0.58, 0.03, 0.03, 0.03, 0.02, 0.08, 0.1, -0.05, 0.14],
  [0.64, 0.03, 0.035, 0.03, 0.03, 0.08, 0.15, -0.06, 0.14], [0.8, 0.02, 0.02, 0.01, 0.01, 0.04, 0.05, 0.05, 0.05], [1, 0, 0, 0, 0, 0, 0, 0, 0],
]);

/** x, y, z, rx, ry, rz of the weapon, over how it is held: [long, handgun]. */
type GunPair = readonly [Track, Track];
const LOW_ONE_HAND: V3 = [0.02, -0.1, -0.02];
const GUN: Readonly<Record<Exclude<GestureKind, 'stun' | 'blind'>, GunPair>> = {
  switch: [
    // down beside the hip, on its sling; the new one comes up from there, past the shoulder and into it
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.16, -0.02, 0.025, 0.03, -0.12, -0.12, 0.14], [0.47, 0.1, -0.2, -0.1, 1.32, 0.3, 0.3], [0.56, 0.08, -0.17, -0.08, 1.12, 0.26, 0.26], [0.78, -0.01, 0.022, 0.02, -0.1, -0.05, 0.05], [0.9, 0, -0.006, -0.012, 0.025, 0.01, -0.01], [1, 0, 0, 0, 0, 0, 0]]),
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.14, 0.03, 0.02, -0.05, -0.18, 0.05, 0], [0.47, 0.24, -0.42, -0.34, 1.25, 0.12, 0.12], [0.56, 0.2, -0.36, -0.3, 1.05, 0.1, 0.1], [0.8, -0.01, 0.02, 0.02, -0.1, 0, 0], [0.91, 0, -0.006, -0.008, 0.02, 0, 0], [1, 0, 0, 0, 0, 0, 0]]),
  ],
  melee: [
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.2, 0.06, -0.12, -0.12, -0.75, 0.3, -0.1], [0.45, -0.13, -0.17, 0.27, -1.75, -0.4, 0.3], [0.6, -0.12, -0.17, 0.23, -1.6, -0.36, 0.26], [1, 0, 0, 0, 0, 0, 0]]),
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.2, 0.12, 0.1, -0.2, -0.8, 0.3, -0.2], [0.45, -0.08, 0.08, 0.06, -0.55, -0.75, 0.6], [0.6, -0.09, 0.02, 0.04, -0.3, -0.7, 0.55], [1, 0, 0, 0, 0, 0, 0]]),
  ],
  throw: [
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.16, 0.01, -0.05, -0.02, 0.24, 0.1, 0.1], [0.32, 0.03, -0.09, -0.06, 0.42, 0.24, 0.18], [0.48, 0.0, -0.11, 0.0, 0.52, 0.1, 0.24], [0.74, 0, -0.05, 0, 0.24, 0.02, 0.12], [0.92, 0, 0.004, 0, -0.02, 0, 0], [1, 0, 0, 0, 0, 0, 0]]),
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.16, 0.03, -0.05, -0.05, 0.15, 0.05, 0], [0.32, 0.08, -0.12, -0.12, 0.35, 0.2, 0.05], [0.48, 0.08, -0.16, -0.08, 0.45, 0.05, 0.05], [0.8, 0.01, -0.02, -0.01, 0.06, 0, 0], [1, 0, 0, 0, 0, 0, 0]]),
  ],
  device: [
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.2, ...LOW_ONE_HAND, 0.56, 0.22, 0.12], [0.3, 0.02, -0.108, -0.02, 0.62, 0.24, 0.14], [0.74, ...LOW_ONE_HAND, 0.58, 0.22, 0.12], [0.94, 0, 0.005, 0, -0.03, 0, 0], [1, 0, 0, 0, 0, 0, 0]]),
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.22, 0.09, -0.2, -0.14, 0.62, 0.1, 0], [0.74, 0.09, -0.19, -0.14, 0.6, 0.1, 0], [0.94, 0, 0.006, 0, -0.03, 0, 0], [1, 0, 0, 0, 0, 0, 0]]),
  ],
  call: [
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.13, ...LOW_ONE_HAND, 0.58, 0.22, 0.12], [0.2, 0.02, -0.112, -0.02, 0.66, 0.24, 0.14], [0.5, 0.02, -0.105, -0.02, 0.6, 0.23, 0.13], [0.82, ...LOW_ONE_HAND, 0.58, 0.22, 0.12], [0.95, 0, 0.006, 0, -0.035, 0, 0], [1, 0, 0, 0, 0, 0, 0]]),
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.15, 0.09, -0.21, -0.15, 0.66, 0.1, 0], [0.5, 0.09, -0.2, -0.15, 0.62, 0.1, 0], [0.82, 0.09, -0.2, -0.14, 0.62, 0.1, 0], [0.95, 0, 0.006, 0, -0.03, 0, 0], [1, 0, 0, 0, 0, 0, 0]]),
  ],
  // hanging at the side while both hands work
  work: [new Track([[0, 0.13, -0.24, -0.1, 1.3, 0.35, 0.3], [1, 0.13, -0.24, -0.1, 1.3, 0.35, 0.3]]), new Track([[0, 0.24, -0.42, -0.36, 1.3, 0.1, 0.1], [1, 0.24, -0.42, -0.36, 1.3, 0.1, 0.1]])],
  mantle: [
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.25, 0.05, 0.0, -0.06, -0.55, 0.3, -0.15], [0.65, 0.05, -0.02, -0.05, -0.5, 0.34, -0.15], [1, 0, -0.02, 0, 0.08, 0, 0]]),
    new Track([[0, 0, 0, 0, 0, 0, 0], [0.25, 0.14, 0.02, -0.14, -0.7, 0.2, 0], [0.65, 0.14, -0.02, -0.13, -0.55, 0.2, 0], [1, 0, -0.02, 0, 0.08, 0, 0]]),
  ],
  inspect: (() => {
    const t = new Track([[0, 0, 0, 0, 0, 0, 0], [0.18, -0.11, 0.05, 0.07, -0.14, -0.85, 0.46], [0.36, -0.12, 0.06, 0.08, -0.15, -0.9, 0.5], [0.58, -0.12, 0.05, 0.08, -0.1, -0.82, -1.1], [0.7, -0.12, 0.05, 0.08, -0.1, -0.82, -1.05], [0.84, -0.06, 0.02, 0.04, -0.06, -0.4, 0.1], [0.94, 0.005, -0.006, 0, 0.03, 0.03, -0.02], [1, 0, 0, 0, 0, 0, 0]]);
    return [t, t];
  })(),
};

// ------------------------------------------------------------------ hands (space of the chest)

/** Turn of a hand (frame of hands.ts) from where the fingers point and where the palm faces. */
function aim(side: -1 | 1, fingers: V3, palm: V3): Quaternion {
  const y = new Vector3(-fingers[0], -fingers[1], -fingers[2]).normalize();
  const x = new Vector3(palm[0], palm[1], palm[2]).scaleInPlace(-side);
  x.subtractInPlace(y.scale(Vector3.Dot(x, y))).normalize();
  return Quaternion.RotationQuaternionFromAxis(x, y, Vector3.Cross(x, y));
}

/** Path of a wrist: keys `[g, x, y, z, fingers, palm]`. */
class HandPath {
  private readonly pos: Track;
  private readonly rot: readonly Quaternion[];
  private readonly t: readonly number[];
  constructor(side: -1 | 1, keys: readonly (readonly [number, number, number, number, V3, V3])[], /** Which way the elbow goes. */ readonly pole: Vector3) {
    this.pos = new Track(keys.map((k) => [k[0], k[1], k[2], k[3]]));
    this.t = keys.map((k) => k[0]);
    const q = keys.map((k) => aim(side, k[4], k[5]));
    for (let i = 1; i < q.length; i++) if (Quaternion.Dot(q[i - 1]!, q[i]!) < 0) q[i]!.scaleInPlace(-1);
    this.rot = q;
  }
  at(g: number, pos: Vector3, rot: Quaternion): void {
    this.pos.at(g, buf);
    pos.set(buf[0]!, buf[1]!, buf[2]!);
    let i = 0;
    while (i < this.t.length - 2 && g > this.t[i + 1]!) i++;
    Quaternion.SlerpToRef(this.rot[i]!, this.rot[i + 1]!, smoothstep(this.t[i]!, this.t[i + 1]!, g), rot);
  }
}

const buf = new Float64Array(TRUNK);
const DOWN = new Vector3(-0.5, -1, 0.05);
const OUT = new Vector3(-1, -0.35, 0.1);
const RIGHT = new Vector3(0.7, -1, -0.1);

/** At the pouches of the vest. */
const POUCH = [-0.23, -0.2, 0.14, [0.25, -0.95, 0.1], [0.9, 0.1, -0.35]] as const;
/** Holding something up in front, thumb on top. */
const FWD: V3 = [0.42, 0.12, 0.9];
const IN: V3 = [0.9, 0, -0.42];
/** The tablet, tilted up to the eyes. */
const TAB: V3 = [0.1, -0.3, 0.94];
const FLAT: V3 = [1, 0, -0.1];

const LEFT: Readonly<Record<Exclude<GestureKind, 'melee' | 'inspect' | 'stun'>, HandPath>> = {
  switch: new HandPath(-1, [
    [0, -0.12, -0.06, 0.32, [0.4, 0.2, 0.9], [0.8, 0.3, -0.4]], [0.3, -0.13, -0.13, 0.25, [0.6, -0.2, 0.75], [0.7, 0.1, -0.6]], [0.6, -0.12, -0.12, 0.27, [0.6, 0, 0.8], [0.7, 0.3, -0.5]], [1, -0.1, 0.0, 0.36, [0.4, 0.2, 0.9], [0.7, 0.6, -0.3]],
  ], DOWN),
  blind: new HandPath(-1, [
    [0, -0.2, 0.05, 0.34, [0.2, 0.8, 0.5], [0.6, 0.2, -0.8]], [0.2, -0.105, 0.35, 0.215, [0.85, 0.5, -0.12], [0.12, 0.05, -1]], [0.7, -0.1, 0.345, 0.21, [0.85, 0.48, -0.12], [0.12, 0.05, -1]], [1, -0.16, 0.12, 0.3, [0.5, 0.6, 0.5], [0.5, 0.2, -0.8]],
  ], OUT),
  mantle: new HandPath(-1, [
    [0, -0.2, 0.2, 0.4, [0.1, 0.3, 0.95], [0, -0.9, 0.3]], [0.2, -0.21, 0.2, 0.42, [0.2, 0.05, 1], [0, -1, 0.05]], [0.62, -0.22, -0.16, 0.3, [0.35, -0.1, 0.95], [0, -1, -0.1]], [0.85, -0.24, -0.27, 0.14, [0.3, -0.3, 0.9], [0.1, -1, -0.2]], [1, -0.2, -0.1, 0.28, [0.4, 0, 0.9], [0.5, -0.6, -0.3]],
  ], new Vector3(-1, -0.2, -0.5)),
  work: new HandPath(-1, [
    [0, -0.12, -0.18, 0.3, [0.55, -0.55, 0.65], [0.7, -0.2, -0.6]], [0.28, -0.1, -0.2, 0.33, [0.6, -0.5, 0.62], [0.6, -0.4, -0.6]], [0.5, -0.15, -0.16, 0.31, [0.6, -0.4, 0.7], [0.65, -0.5, -0.5]], [0.76, -0.11, -0.21, 0.32, [0.5, -0.65, 0.6], [0.75, -0.1, -0.6]], [1, -0.12, -0.18, 0.3, [0.55, -0.55, 0.65], [0.7, -0.2, -0.6]],
  ], new Vector3(-1, -0.6, 0)),
  device: new HandPath(-1, [
    [0, ...POUCH], [0.16, ...POUCH], [0.36, -0.155, 0.045, 0.27, FWD, IN], [0.44, -0.155, 0.03, 0.265, FWD, IN], [0.57, -0.155, 0.04, 0.27, FWD, IN], [0.63, -0.15, 0.015, 0.285, FWD, IN], [0.74, -0.155, 0.03, 0.27, FWD, IN], [0.92, ...POUCH], [1, ...POUCH],
  ], DOWN),
  // tablet in front of the chest, facing up to the eyes
  call: new HandPath(-1, [
    [0, ...POUCH], [0.09, ...POUCH], [0.23, -0.175, 0.13, 0.25, TAB, FLAT], [0.31, -0.175, 0.105, 0.245, [0.1, -0.36, 0.92], FLAT], [0.57, -0.175, 0.115, 0.247, TAB, FLAT],
    [0.62, -0.175, 0.095, 0.253, [0.1, -0.38, 0.91], FLAT], [0.77, -0.175, 0.115, 0.25, TAB, FLAT], [0.92, ...POUCH], [1, ...POUCH],
  ], new Vector3(-0.6, -1, 0)),
  throw: new HandPath(-1, [
    [0, ...POUCH], [0.13, ...POUCH], [0.3, -0.43, 0.3, -0.02, [-0.05, 0.85, -0.5], [0.4, 0.45, 0.8]], [0.42, -0.26, 0.33, 0.4, [0.05, 0.6, 0.8], [0.15, -0.7, 0.68]], [0.54, -0.06, 0.05, 0.46, [0.35, -0.35, 0.86], [0.2, -0.9, -0.35]],
    [0.7, -0.03, -0.12, 0.36, [0.5, -0.5, 0.7], [0.4, -0.7, -0.5]], [1, -0.12, -0.05, 0.32, [0.4, 0.2, 0.9], [0.7, 0.4, -0.4]],
  ], new Vector3(-0.8, -1, -0.2)),
};
/** Radio by the mouth, the other way to call. */
const LEFT_RADIO = new HandPath(-1, [
  [0, ...POUCH], [0.09, ...POUCH], [0.27, -0.165, 0.265, 0.25, [0.9, 0.16, -0.05], [0.1, 0, -1]], [0.35, -0.16, 0.285, 0.235, [0.9, 0.2, -0.1], [0.12, 0, -1]], [0.6, -0.16, 0.28, 0.235, [0.9, 0.18, -0.1], [0.12, 0, -1]], [0.78, -0.16, 0.285, 0.235, [0.9, 0.2, -0.1], [0.12, 0, -1]], [0.93, ...POUCH], [1, ...POUCH],
], new Vector3(-0.8, -1, 0.35));
const RIGHT_WORK = new HandPath(1, [
  [0, 0.13, -0.19, 0.3, [-0.5, -0.55, 0.68], [-0.7, -0.2, -0.6]], [0.2, 0.1, -0.17, 0.33, [-0.55, -0.5, 0.65], [-0.65, -0.35, -0.6]], [0.45, 0.11, -0.22, 0.32, [-0.5, -0.65, 0.6], [-0.75, -0.1, -0.6]], [0.7, 0.14, -0.17, 0.31, [-0.6, -0.45, 0.65], [-0.6, -0.5, -0.5]], [1, 0.13, -0.19, 0.3, [-0.5, -0.55, 0.68], [-0.7, -0.2, -0.6]],
], new Vector3(1, -0.6, 0));

/** When each hand leaves the weapon and comes back. */
const LEAVE: Readonly<Record<keyof typeof LEFT, readonly [number, number, number, number]>> = {
  switch: [0.04, 0.24, 0.66, 0.9], blind: [0, 0.2, 0.75, 1], mantle: [0, 0.2, 0.72, 1], work: [0, 0.1, 0.9, 1], device: [0, 0.15, 0.84, 1], call: [0, 0.085, 0.9, 1], throw: [0, 0.13, 0.7, 1],
};
/** Seconds that the eyes and the ears stay covered however long the effect lasts. */
const COVER = 1.15;

// ------------------------------------------------------------------ mixer

interface Run {
  readonly kind: GestureKind;
  readonly spec: Spec;
  sec: number;
  /** Seconds since it started; -1 = not running. */
  t: number;
  /** How much of it is seen. */
  w: number;
  /** Started by hand: does not wait for a flag. */
  alone: boolean;
  up: boolean;
}

export interface HandGoal {
  /** How much the hand has left the weapon, 0..1. */
  w: number;
  readonly pos: Vector3;
  readonly rot: Quaternion;
  readonly pole: Vector3;
}

export class Gestures {
  /** Offsets of the trunk, by `B`. */
  readonly body = new Float32Array(B.N);
  /** Offset of the weapon: x, y, z, rx, ry, rz. */
  readonly gun = new Float32Array(6);
  readonly left: HandGoal = { w: 0, pos: new Vector3(), rot: new Quaternion(), pole: new Vector3() };
  readonly right: HandGoal = { w: 0, pos: new Vector3(), rot: new Quaternion(), pole: new Vector3() };
  /** What the left hand carries now. */
  prop: PropKind | null = null;
  private readonly runs: readonly Run[] = KINDS.map((kind) => ({ kind, spec: SPECS[kind], sec: SPECS[kind].sec, t: -1, w: 0, alone: false, up: false }));
  private radio = false;
  private time = 0;
  private readonly p = new Vector3();
  private readonly q = new Quaternion();
  private readonly tb = new Float64Array(TRUNK);

  private run(kind: GestureKind): Run {
    return this.runs[KINDS.indexOf(kind)]!;
  }

  /** Starts one without its flag; if it is already under way (its flag got here first), it goes on as it was. */
  play(kind: GestureKind, sec: number = SPECS[kind].sec): void {
    const r = this.run(kind);
    if (r.t >= 0 && r.t < r.sec && r.up) return;
    r.t = 0;
    r.sec = sec;
    r.alone = true;
  }

  reset(): void {
    for (const r of this.runs) {
      r.t = -1;
      r.w = 0;
      r.alone = false;
      r.up = false;
    }
    this.clear();
  }

  /** Is a weapon being put away right now (so that the next one has to wait for its turn)? */
  get stowing(): boolean {
    const r = this.run('switch');
    return r.up && r.t >= 0 && r.t < SWAP_AT * r.sec;
  }

  /** Progress 0..1 of a gesture, -1 when it is not running. */
  progress(kind: GestureKind): number {
    const r = this.run(kind);
    return r.t < 0 ? -1 : Math.min(1, r.t / r.sec);
  }

  private clear(): void {
    this.body.fill(0);
    this.gun.fill(0);
    this.left.w = 0;
    this.right.w = 0;
    this.prop = null;
  }

  /** `flags`: PF of the simulation; `speed` (m/s) decides how a streak is called; `busy` = shooting: hands on the weapon. */
  update(dt: number, flags: number, handgun: boolean, speed: number, shooting = false): void {
    this.time += dt;
    this.clear();
    for (const r of this.runs) {
      const { kind, spec } = r;
      // a streak is also a device: one gesture is enough
      const up = (flags & spec.flag) !== 0 && !(kind === 'device' && (flags & PF.CALLING) !== 0);
      if (up && !r.up && !(r.alone && r.t >= 0)) {
        r.t = 0;
        r.sec = spec.sec;
        r.alone = false;
        if (kind === 'call') this.radio = speed > 1.5;
      } else if (r.t >= 0) r.t += dt;
      r.up = up;
      if (r.t < 0) continue;
      const over = !spec.loop && r.t >= r.sec;
      const on = r.alone ? !over : up && !over;
      r.w = over ? 0 : damp(r.w, on ? 1 : 0, on ? (spec.rate ?? 22) : Math.min(10, spec.rate ?? 10), dt);
      if (r.w < 0.004 && !on) {
        r.w = 0;
        r.alone = false;
        r.t = -1;
        continue;
      }
      this.lay(r, handgun, shooting);
    }
  }

  private lay(r: Run, handgun: boolean, shooting: boolean): void {
    const { kind, w } = r;
    const g = r.spec.loop ? (r.t / r.sec) % 1 : Math.min(1, r.t / r.sec);
    const b = this.body;
    if (kind === 'stun' || kind === 'blind') this.reel(r, shooting);
    else {
      if (kind === 'work') {
        const n = Math.sin(g * Math.PI * 4);
        b[B.crouch]! += w;
        b[B.spRx]! += (0.26 + 0.012 * n) * w;
        b[B.chRx]! += 0.16 * w;
        b[B.chRy]! += 0.05 * Math.sin(g * Math.PI * 2) * w;
        b[B.hdRx]! += (0.3 + 0.02 * n) * w;
      } else {
        const t = (kind === 'call' && this.radio ? BODY_RADIO : BODY[kind]).at(g, this.tb);
        for (let i = 0; i < TRUNK; i++) b[i]! += t[i]! * w;
        if (kind === 'mantle') b[B.knee]! += bump(g, 0.1, 0.95) * w;
      }
      const o = GUN[kind][handgun ? 1 : 0].at(g, this.tb);
      for (let i = 0; i < 6; i++) this.gun[i]! += o[i]! * w;
    }
    if (kind === 'melee' || kind === 'inspect' || kind === 'stun') return;
    if (kind === 'blind') {
      // the arm comes down after a moment, or as soon as there is shooting to do
      if (!shooting && r.t < COVER * 1.3) this.reach(this.left, LEFT.blind, r.t / (COVER * 1.3), window01(r.t / (COVER * 1.3), ...LEAVE.blind) * w);
      return;
    }
    const e = r.spec.loop ? w : window01(g, ...LEAVE[kind]) * w;
    this.reach(this.left, kind === 'call' && this.radio ? LEFT_RADIO : LEFT[kind], g, e);
    if (kind === 'work') this.reach(this.right, RIGHT_WORK, g, e);
    if (w < 0.5) return;
    if (kind === 'throw' && g > 0.13 && g < 0.42) this.prop = 'granada';
    else if (kind === 'device' && g > 0.15 && g < 0.92) this.prop = 'detonador';
    else if (kind === 'call' && g > 0.09 && g < 0.92) this.prop = this.radio ? 'radio' : 'tableta';
  }

  /** Dazed or dazzled: the trunk sways, harder at the beginning. */
  private reel(r: Run, shooting: boolean): void {
    const b = this.body;
    const hit = Math.exp(-r.t * 1.5);
    const k = r.w * (0.35 + 0.65 * hit) * (shooting ? 0.5 : 1);
    const T = this.time;
    if (r.kind === 'stun') {
      b[B.pelRy]! += 0.16 * sinNoise(T * 1.1, 11) * k;
      b[B.spRx]! += (0.2 + 0.07 * sinNoise(T * 1.5, 2)) * k;
      b[B.spRz]! += 0.2 * sinNoise(T * 1.3, 5) * k;
      b[B.chRx]! += 0.1 * k;
      b[B.chRy]! += 0.12 * sinNoise(T * 1.2, 8) * k;
      b[B.hdRx]! += (0.3 + 0.1 * sinNoise(T * 1.9, 3)) * k;
      b[B.hdRz]! += 0.24 * sinNoise(T * 1.4, 9) * k;
      b[B.crouch]! += 0.16 * k;
      this.gun[1]! -= 0.07 * k;
      this.gun[3]! += (0.32 + 0.08 * sinNoise(T * 1.7, 4)) * k;
      this.gun[5]! += 0.12 * k;
      return;
    }
    const flinch = smoothstep(0, 0.14, r.t);
    b[B.spRx]! += lerp(0.02, -0.1, hit) * k * flinch;
    b[B.chRy]! += (0.22 * hit + 0.05) * k * flinch;
    b[B.spRz]! += 0.06 * sinNoise(T * 1.2, 6) * k;
    b[B.hdRx]! += 0.3 * k * flinch;
    b[B.hdRy]! += 0.36 * hit * k * flinch;
    b[B.crouch]! += 0.1 * k;
    this.gun[1]! -= 0.07 * k * flinch;
    this.gun[3]! += 0.34 * k * flinch;
    this.gun[4]! += 0.12 * k * flinch;
  }

  /** Lays the goal of a hand over the one it had. */
  private reach(h: HandGoal, path: HandPath, g: number, w: number): void {
    if (w <= 0.001) return;
    path.at(g, this.p, this.q);
    const total = 1 - (1 - h.w) * (1 - clamp01(w));
    const k = h.w <= 0 ? 1 : clamp01(w / total);
    if (k >= 1) {
      h.pos.copyFrom(this.p);
      h.rot.copyFrom(this.q);
      h.pole.copyFrom(path.pole);
    } else {
      Vector3.LerpToRef(h.pos, this.p, k, h.pos);
      Quaternion.SlerpToRef(h.rot, this.q, k, h.rot);
      Vector3.LerpToRef(h.pole, path.pole, k, h.pole);
    }
    h.w = total;
  }
}
