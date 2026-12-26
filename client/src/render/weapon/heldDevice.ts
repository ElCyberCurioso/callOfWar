/**
 * What the left hand holds in first person while a killstreak or an ability is being used: the models come from
 * tools/blender/manos.py. Sister of heldGrenade.ts, with two halves:
 *
 *   deviceHand(kind, g)          where the left hand goes, and the weapon meanwhile. Pure: only depends on its arguments.
 *   HeldDevice.create(…).pose()  the object in that hand: its buttons, covers, lights and screen, and the fingers around it.
 *
 * `g` runs from 0 to 1 over the whole gesture and the simulation applies the effect at DEVICE_ACT: that is when the
 * button is down, or when the hand lets go of what it leaves behind.
 */
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import type { AbilityId, StreakId } from '@zf/shared/types/content';
import type { AssetManager } from '../../engine/assets';
import type { GlbDoc } from '../../engine/glb';
import { Track } from '../../animation/track';
import { bump, clamp01, easeOutQuad, lerp, smoothstep } from '../../animation/easing';
import { GRIP, HandJoints, thumbTo, type HandShape } from '../avatar/fpHand';
import { EntityModels, entityMaps, mergeGroups } from '../entities/baked';
import { DeviceScreen, SCREENS, type ScreenRect } from './deviceScreen';

const PI = Math.PI;

export type DeviceKind = 'tableta' | 'radio' | 'baliza' | 'torreta' | 'detonador' | 'inyector' | 'placa' | 'pulsador' | 'maletin';

/** The button goes down, or the object leaves the hand. */
export const DEVICE_ACT = 0.62;
/** Kinds that stay in the world: at DEVICE_ACT they vanish from the hand and the simulation puts the real one. */
export const DEVICE_DROPS: Readonly<Record<DeviceKind, boolean>> = {
  tableta: false, radio: false, baliza: true, torreta: true, detonador: false, inyector: false, placa: true, pulsador: false, maletin: true,
};

const STREAK_KIND: Readonly<Record<StreakId, DeviceKind>> = {
  recon_radar: 'tableta', advanced_radar: 'tableta', radar_jammer: 'tableta', scout_drone: 'tableta', combat_drone: 'tableta', emp_storm: 'tableta',
  precision_strike: 'radio', gunship: 'radio', supply_drop: 'baliza', auto_turret: 'torreta',
};
const ABILITY_KIND: Readonly<Record<AbilityId, DeviceKind>> = {
  kinetic_boost: 'inyector', recon_pulse: 'pulsador', armor_plate: 'placa', med_station: 'maletin', supply_box: 'maletin', jammer: 'maletin', holo_decoy: 'maletin', barrier: 'maletin',
};
/** Plate on the lid of the case. */
const SEAL: Readonly<Record<string, string>> = { med_station: 'sello_botiquin', supply_box: 'sello_municion', jammer: 'sello_inhibidor', holo_decoy: 'sello_senuelo', barrier: 'sello_barrera' };

type V3 = readonly [number, number, number];

// ------------------------------------------------------------------ how each one sits in the hand (hand frame of fpHand.ts)

/** Model axes seen from the hand, and where the origin of the model falls. */
interface Fit {
  at: V3;
  x: V3;
  y: V3;
  z: V3;
}
/**
 * Closed fist, thumb up. `turn` = where the front of the object looks: 0, back towards the wrist; PI/2, out of the palm.
 * The more it turns, the more the hand comes from the side and the straighter the wrist.
 */
const fist = (x: number, y: number, z: number, turn = 0): Fit => {
  const s = Math.sin(turn);
  const c = Math.cos(turn);
  return { at: [x, y, z], x: [-c, s, 0], y: [0, 0, 1], z: [s, c, 0] };
};
/** Flat thing pinched by its left edge: fingers behind, thumb in front; `a` = lean of the hand in the plane of the object. */
const pinch = (edge: V3, grip: readonly [number, number, number], a: number): Fit => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const [mx, my, mz] = grip;
  return { at: [edge[0] - mz, edge[1] - mx * c + my * s, edge[2] - mx * s - my * c], x: [0, c, s], y: [0, -s, c], z: [1, 0, 0] };
};
/** Hanging from its handle, palm down and fingers forward; `up` = how much they point up, so that the wrist stays straight. */
const hang = (handle: number, up: number): Fit => {
  const s = Math.sin(up);
  const c = Math.cos(up);
  return { at: [0.0315 + handle * c, -0.1035 + handle * s, 0], x: [0, 0, -1], y: [-c, -s, 0], z: [-s, c, 0] };
};

const FIT: Readonly<Record<DeviceKind, Fit>> = {
  tableta: pinch([0.0315, -0.048, 0.036], [0.102, -0.026, 0], 0.24),
  placa: pinch([0.0345, -0.046, 0.034], [0.074, -0.045, 0], 0.5),
  radio: fist(0.0372, -0.0935, 0.037, PI / 2),
  baliza: fist(0.0385, -0.1015, -0.006, 0.95),
  detonador: fist(0.0365, -0.102, -0.005, 0.8),
  inyector: fist(0.037, -0.102, -0.007, 0.5),
  pulsador: fist(0.0365, -0.102, -0.002, 0.8),
  torreta: hang(0.084, 0.5),
  maletin: hang(0.097, 0.5),
};

/** A point of the model, in the hand frame. */
const inHand = (k: DeviceKind, x: number, y: number, z: number): V3 => {
  const f = FIT[k];
  return [0, 1, 2].map((i) => f.at[i]! + f.x[i]! * x + f.y[i]! * y + f.z[i]! * z) as unknown as V3;
};

// ------------------------------------------------------------------ shapes of the hand

/** Seat of the buttons (model space). */
const KEY: V3 = [0.08, 0.012, 0.0094];
const PTT: V3 = [0.0285, 0.034, 0];
const ARM: V3 = [0, 0.0605, 0.001];
const LID: V3 = [0, 0.064, -0.019];
const PUSH: V3 = [0, 0.05, 0.018];
const CAP: V3 = [0, 0.0545, 0];
const PLUNGE: V3 = [0, 0.06, 0];

const FLAT: V3 = [0.02, 0.14, 0.24];
const HOOK: V3 = [0.5, 1.72, 2.85];
const ROUND = GRIP.curl;
/** Radius of the ball of the thumb. */
const R = 0.0105;
const over = (k: DeviceKind, p: V3, lift: number, axis: 0 | 1 | 2): V3 => {
  const q = inHand(k, p[0] + (axis === 0 ? lift : 0), p[1] + (axis === 1 ? lift : 0), p[2] + (axis === 2 ? lift : 0));
  return q;
};
const shape = (curl: V3, tip: V3, bulge: V3): HandShape => ({ curl, thumb: thumbTo(tip, bulge) });

const OPEN: HandShape = { curl: [0.12, 0.5, 0.85], thumb: thumbTo([0.03, -0.062, 0.093], [0, 0.2, 1]) };
const PALM: HandShape = { curl: [0.02, 0.1, 0.2], thumb: thumbTo([0.02, -0.075, 0.082], [0, 0.2, 1]) };
const HANG: HandShape = { curl: HOOK, thumb: thumbTo([0.057, -0.082, 0.047], [0.6, 0.3, 0.6]) };

const S = {
  tabRest: shape(FLAT, over('tableta', [0.082, 0.036, 0.0094], R + 0.004, 2), [0.5, 0.2, 0.8]),
  tabHover: shape(FLAT, over('tableta', KEY, R + 0.016, 2), [0.7, 0.3, 0.7]),
  tabPush: shape(FLAT, over('tableta', KEY, R + 0.0008, 2), [0.7, 0.3, 0.7]),
  radRest: shape([0.45, 1.5, 2.5], over('radio', [PTT[0], PTT[1] + 0.009, PTT[2]], R + 0.007, 0), [0, 0.8, 0.6]),
  radPush: shape([0.45, 1.5, 2.5], over('radio', [PTT[0], PTT[1] + 0.007, PTT[2]], R + 0.0012, 0), [0, 0.8, 0.6]),
  balRest: shape(ROUND, over('baliza', [0, 0.0685, 0.007], R, 1), [0.2, 0.7, 0.7]),
  balFlick: shape(ROUND, over('baliza', [-0.022, 0.082, -0.012], R, 1), [0.2, 0.5, 1]),
  detLid: shape(ROUND, over('detonador', [0, 0.0752, 0.012], R, 1), [0.2, 0.7, 0.7]),
  detFlip: shape(ROUND, over('detonador', [0, 0.092, 0.004], R, 1), [0.2, 0.5, 1]),
  detHover: shape(ROUND, over('detonador', ARM, R + 0.017, 1), [0.2, 0.7, 0.7]),
  detPush: shape(ROUND, over('detonador', ARM, R + 0.0022, 1), [0.2, 0.7, 0.7]),
  injRest: shape(ROUND, over('inyector', PLUNGE, R + 0.0098, 1), [0.2, 0.7, 0.7]),
  injPush: shape(ROUND, over('inyector', PLUNGE, R + 0.004, 1), [0.2, 0.7, 0.7]),
  pulRest: shape(ROUND, over('pulsador', PUSH, R + 0.009, 2), [0.1, 0.8, 0.6]),
  pulPush: shape(ROUND, over('pulsador', PUSH, R + 0.0015, 2), [0.1, 0.8, 0.6]),
  plaHold: shape(FLAT, over('placa', [0.062, -0.014, 0.0072], R + 0.001, 2), [0.5, 0.2, 0.8]),
} as const;

/** Shapes the hand goes through; between two of them it eases from one to the other. */
type Beat = readonly [g: number, s: HandShape];
const FINGERS: Readonly<Record<DeviceKind, readonly Beat[]>> = {
  tableta: [[0, GRIP], [0.1, S.tabRest], [0.4, S.tabRest], [0.52, S.tabHover], [0.575, S.tabHover], [DEVICE_ACT, S.tabPush], [0.665, S.tabPush], [0.73, S.tabRest], [0.9, S.tabRest], [1, GRIP]],
  radio: [[0, GRIP], [0.1, S.radRest], [0.57, S.radRest], [DEVICE_ACT, S.radPush], [0.78, S.radPush], [0.82, S.radRest], [0.9, S.radRest], [1, GRIP]],
  baliza: [[0, GRIP], [0.1, S.balRest], [0.28, S.balRest], [0.335, S.balFlick], [0.42, S.balFlick], [0.5, GRIP], [0.585, GRIP], [0.645, OPEN], [0.8, OPEN], [1, GRIP]],
  detonador: [[0, GRIP], [0.1, S.detLid], [0.3, S.detLid], [0.37, S.detFlip], [0.45, S.detHover], [0.57, S.detHover], [DEVICE_ACT, S.detPush], [0.74, S.detPush], [0.8, S.detHover], [0.9, GRIP], [1, GRIP]],
  inyector: [[0, GRIP], [0.1, S.injRest], [0.59, S.injRest], [DEVICE_ACT, S.injPush], [0.76, S.injPush], [0.86, GRIP], [1, GRIP]],
  pulsador: [[0, GRIP], [0.1, S.pulRest], [0.57, S.pulRest], [DEVICE_ACT, S.pulPush], [0.72, S.pulPush], [0.78, S.pulRest], [0.9, GRIP], [1, GRIP]],
  placa: [[0, GRIP], [0.1, S.plaHold], [0.59, S.plaHold], [0.66, PALM], [0.84, PALM], [1, GRIP]],
  torreta: [[0, GRIP], [0.1, HANG], [0.6, HANG], [0.67, OPEN], [0.84, OPEN], [1, GRIP]],
  maletin: [[0, GRIP], [0.1, HANG], [0.6, HANG], [0.67, OPEN], [0.84, OPEN], [1, GRIP]],
};

// ------------------------------------------------------------------ paths

/** Out of sight, by the pouches of the vest. */
const POUCH: V3 = [-0.24, -0.4, 0.25];
const from = (g: number, rx: number, ry: number, rz: number): readonly number[] => [g, ...POUCH, rx, ry, rz];

/**
 * Centre of the object in the space of the viewmodel camera, and its turn from facing the player squarely: x = the top
 * leans away, y = turns to its left, z = leans to the left.
 */
const PATH: Readonly<Record<DeviceKind, Track>> = {
  tableta: new Track([
    from(0, 1.1, -0.5, 0.7), from(0.05, 1.1, -0.5, 0.7),
    [0.2, -0.075, -0.052, 0.39, 0.36, -0.12, 0.05], [0.3, -0.072, -0.062, 0.385, 0.42, -0.14, 0.02], [0.5, -0.066, -0.056, 0.375, 0.36, -0.12, 0.03],
    [0.6, -0.064, -0.053, 0.37, 0.33, -0.11, 0.035], [0.64, -0.067, -0.062, 0.383, 0.41, -0.14, 0.01], [0.74, -0.07, -0.057, 0.385, 0.38, -0.13, 0.03],
    [0.8, -0.075, -0.05, 0.38, 0.34, -0.14, 0.05], from(0.95, 1.0, -0.4, 0.6), from(1, 1.0, -0.4, 0.6),
  ]),
  radio: new Track([
    from(0, 0.7, -0.6, 0.9), from(0.05, 0.7, -0.6, 0.9),
    [0.2, -0.09, -0.055, 0.4, -0.02, -0.3, 0.1], [0.33, -0.088, -0.062, 0.39, 0.05, -0.34, 0.05], [0.41, -0.09, -0.07, 0.38, 0.06, -0.36, 0.07],
    [0.54, -0.098, -0.098, 0.285, 0.3, -0.2, -0.16], [0.62, -0.094, -0.094, 0.278, 0.33, -0.16, -0.2], [0.76, -0.096, -0.097, 0.283, 0.31, -0.18, -0.17],
    [0.82, -0.11, -0.1, 0.32, 0.2, -0.26, 0.0], from(0.95, 0.7, -0.5, 0.8), from(1, 0.7, -0.5, 0.8),
  ]),
  baliza: new Track([
    from(0, 0.5, -0.5, 0.9), from(0.05, 0.5, -0.5, 0.9),
    [0.18, -0.082, -0.066, 0.4, -0.04, -0.32, 0.2], [0.29, -0.08, -0.074, 0.39, 0.02, -0.34, 0.14], [0.35, -0.084, -0.066, 0.385, -0.08, -0.3, 0.2],
    // back past the shoulder, over the top and away
    [0.49, -0.215, 0.0, 0.26, -0.55, -0.3, 0.35], [0.55, -0.2, 0.035, 0.27, -0.65, -0.2, 0.28], [DEVICE_ACT, -0.055, 0.03, 0.58, -0.25, 0.05, 0.05],
    [0.69, 0.0, -0.09, 0.6, 0.35, 0.25, -0.2], [0.8, -0.05, -0.25, 0.48, 0.45, 0.15, 0], from(0.97, 0.4, 0, 0.2), from(1, 0.6, 0, 0.2),
  ]),
  detonador: new Track([
    from(0, 0.6, -0.5, 0.9), from(0.05, 0.6, -0.5, 0.9),
    [0.2, -0.078, -0.06, 0.375, 0.02, -0.3, 0.16], [0.3, -0.076, -0.068, 0.37, 0.1, -0.32, 0.1], [0.36, -0.08, -0.064, 0.365, 0.02, -0.28, 0.16],
    [0.56, -0.074, -0.056, 0.37, 0.04, -0.3, 0.12], [DEVICE_ACT, -0.076, -0.063, 0.376, 0.13, -0.32, 0.1], [0.66, -0.077, -0.066, 0.378, 0.15, -0.32, 0.1], [0.76, -0.076, -0.062, 0.374, 0.09, -0.31, 0.12],
    [0.82, -0.085, -0.07, 0.37, 0.08, -0.32, 0.18], from(0.95, 0.6, -0.4, 0.8), from(1, 0.6, -0.4, 0.8),
  ]),
  inyector: new Track([
    from(0, 0.5, -0.5, 1.0), from(0.05, 0.5, -0.5, 1.0),
    [0.18, -0.078, -0.058, 0.4, -0.02, -0.34, 0.3], [0.32, -0.076, -0.066, 0.39, 0.03, -0.36, 0.24], [0.4, -0.078, -0.06, 0.39, -0.02, -0.34, 0.28],
    // up for the blow, down into the thigh and there it stays
    [0.52, -0.085, -0.012, 0.38, 0.22, -0.25, 0.1], [0.55, -0.086, -0.01, 0.38, 0.24, -0.24, 0.08], [DEVICE_ACT, -0.09, -0.165, 0.38, 0.42, -0.2, 0.02], [0.66, -0.09, -0.161, 0.38, 0.4, -0.2, 0.03],
    [0.77, -0.091, -0.167, 0.38, 0.43, -0.2, 0.02], [0.83, -0.12, -0.17, 0.35, 0.3, -0.26, 0.2], from(0.97, 0.5, -0.4, 0.8), from(1, 0.5, -0.4, 0.8),
  ]),
  pulsador: new Track([
    from(0, 0.6, -0.5, 0.9), from(0.05, 0.6, -0.5, 0.9),
    [0.2, -0.088, -0.082, 0.4, 0.02, -0.3, 0.14], [0.32, -0.086, -0.09, 0.39, 0.08, -0.32, 0.1], [0.52, -0.082, -0.096, 0.37, 0.14, -0.3, 0.08],
    [DEVICE_ACT, -0.074, -0.074, 0.43, -0.04, -0.24, 0.08], [0.66, -0.074, -0.072, 0.435, -0.06, -0.24, 0.08], [0.76, -0.078, -0.078, 0.42, 0.02, -0.27, 0.1],
    [0.83, -0.09, -0.09, 0.39, 0.06, -0.3, 0.16], from(0.97, 0.6, -0.4, 0.8), from(1, 0.6, -0.4, 0.8),
  ]),
  placa: new Track([
    from(0, 0.9, -0.5, 0.6), from(0.05, 0.9, -0.5, 0.6),
    [0.2, -0.062, -0.062, 0.44, 0.22, -0.16, 0.08], [0.32, -0.058, -0.072, 0.43, 0.28, -0.18, 0.04], [0.42, -0.056, -0.06, 0.42, 0.2, -0.16, 0.05],
    // lifted over the collar and driven down behind the vest; then the palm beats on it
    [0.52, -0.03, -0.012, 0.33, -0.1, -0.06, 0.02], [0.56, -0.028, -0.02, 0.32, -0.12, -0.05, 0.02], [DEVICE_ACT, -0.02, -0.25, 0.23, -0.2, 0, 0], [0.655, -0.02, -0.2, 0.25, -0.18, 0, 0],
    [0.7, -0.01, -0.03, 0.32, -0.02, 0, 0], [0.735, 0.0, -0.075, 0.262, -0.16, 0, 0], [0.77, -0.01, -0.035, 0.31, -0.05, 0, 0], [0.8, 0.0, -0.08, 0.262, -0.16, 0, 0], from(0.97, 0.2, -0.2, 0.2), from(1, 0.2, -0.2, 0.2),
  ]),
  torreta: new Track([
    [0, -0.2, -0.46, 0.34, -0.2, -0.3, 0.3], [0.04, -0.2, -0.46, 0.34, -0.2, -0.3, 0.3],
    [0.22, -0.045, -0.122, 0.54, 0.02, 0.5, 0.04], [0.34, -0.04, -0.138, 0.53, 0.08, 0.46, 0.02], [0.43, -0.035, -0.126, 0.53, -0.02, 0.48, 0.03],
    // a short lift, and the whole weight goes to the ground ahead
    [0.5, -0.03, -0.128, 0.58, 0.05, 0.4, 0.0], [0.585, -0.02, -0.29, 0.75, 0.12, 0.2, 0.0], [DEVICE_ACT, -0.018, -0.335, 0.78, 0.1, 0.18, 0], [0.68, -0.022, -0.315, 0.75, 0.06, 0.18, 0],
    [0.77, -0.07, -0.31, 0.58, -0.1, 0.05, 0.1], [0.96, -0.2, -0.42, 0.3, -0.2, -0.2, 0.2], [1, -0.2, -0.42, 0.3, -0.2, -0.2, 0.2],
  ]),
  maletin: new Track([
    [0, -0.22, -0.46, 0.32, -0.2, -0.3, 0.3], [0.04, -0.22, -0.46, 0.32, -0.2, -0.3, 0.3],
    [0.21, -0.05, -0.116, 0.48, 0.0, 0.5, 0.05], [0.32, -0.045, -0.13, 0.47, 0.08, 0.46, 0.02], [0.42, -0.04, -0.118, 0.48, -0.02, 0.48, 0.03],
    [0.49, -0.035, -0.12, 0.52, 0.04, 0.4, 0.0], [0.585, -0.02, -0.28, 0.71, 0.12, 0.2, 0.0], [DEVICE_ACT, -0.018, -0.325, 0.74, 0.1, 0.18, 0], [0.68, -0.022, -0.305, 0.71, 0.06, 0.18, 0],
    [0.77, -0.07, -0.3, 0.55, -0.1, 0.05, 0.1], [0.96, -0.22, -0.42, 0.3, -0.2, -0.2, 0.2], [1, -0.22, -0.42, 0.3, -0.2, -0.2, 0.2],
  ]),
};

/** Weight of the lowered weapon: it drops, gives a little under its own weight, and comes back past its place. */
const LOWER = new Track([[0, 0], [0.12, 0.96], [0.2, 1.06], [0.32, 0.99], [0.56, 1], [0.7, 1.02], [0.79, 1], [0.93, 0.02], [0.965, -0.035], [1, 0]]);

export interface DeviceHand {
  /** Left wrist in the space of the viewmodel camera, and its turn (RotationYawPitchRoll(ry, rx, rz)). */
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  /** Turn about the hand's own X, applied before the other three (as `throwTurn` of the grenade). */
  turn: number;
  /** How much the left hand has left the weapon, 0..1. */
  free: number;
  /** Offset of the weapon, lowered in the right hand. */
  gun: { x: number; y: number; z: number; rx: number; ry: number; rz: number };
  /** How far the player looks down at it (rad, to add to the pitch of the camera; 0 at both ends). */
  look: number;
}

const res: DeviceHand = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, turn: -PI / 2, free: 0, gun: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, look: 0 };
const buf = new Float64Array(6);
const one = new Float64Array(1);
const vA = new Vector3();
const qA = new Quaternion();
const qB = new Quaternion();
const FACING = Quaternion.RotationYawPitchRoll(PI, 0, 0);
const UNTURN = Quaternion.RotationYawPitchRoll(0, PI / 2, 0);
const vec = (v: V3): Vector3 => new Vector3(v[0], v[1], v[2]);
/** Turn of each model in the hand frame. */
const FIT_Q = Object.fromEntries(Object.entries(FIT).map(([k, f]) => [k, Quaternion.RotationQuaternionFromAxis(vec(f.x), vec(f.y), vec(f.z))])) as Record<DeviceKind, Quaternion>;
/** From the hand to the object as it faces the player. */
const TO_HAND = Object.fromEntries(Object.entries(FIT_Q).map(([k, q]) => [k, FACING.multiply(Quaternion.Inverse(q))])) as Record<DeviceKind, Quaternion>;

/** How much the weapon is moved aside: what is left on the ground needs a lower stoop. */
const STOOP: Readonly<Record<DeviceKind, number>> = { tableta: 0, radio: 0, baliza: 0.1, torreta: 1, detonador: 0, inyector: 0.3, placa: 0.3, pulsador: 0, maletin: 0.85 };
const GAZE: Readonly<Record<DeviceKind, number>> = { tableta: 0.05, radio: 0.02, baliza: 0.015, torreta: 0.045, detonador: 0.03, inyector: 0.04, placa: 0.05, pulsador: 0.01, maletin: 0.04 };

/** Pose of the left hand and of the weapon at `g`. Shared object: copy what you need to keep. */
export function deviceHand(kind: DeviceKind, g: number): DeviceHand {
  const t = clamp01(g);
  const p = PATH[kind].at(t, buf);
  // turn of the hand that leaves the object as the path wants it
  Quaternion.RotationYawPitchRollToRef(p[4]!, p[3]!, p[5]!, qA);
  qA.multiplyToRef(TO_HAND[kind], qB);
  const f = FIT[kind];
  vA.set(f.at[0], f.at[1], f.at[2]).rotateByQuaternionToRef(qB, vA);
  res.x = p[0]! - vA.x;
  res.y = p[1]! - vA.y;
  res.z = p[2]! - vA.z;
  qB.multiplyToRef(UNTURN, qA);
  qA.toEulerAnglesToRef(vA);
  res.rx = vA.x;
  res.ry = vA.y;
  res.rz = vA.z;
  res.turn = -PI / 2;
  res.free = Math.min(smoothstep(0, 0.09, t), 1 - smoothstep(0.86, 1, t));
  // weapon: down and canted in the right hand, with the blow of what the left one does
  const w = LOWER.at(t, one)[0]!;
  const st = STOOP[kind];
  const down = st * bump(t, 0.46, 0.8);
  const kick = Math.exp(-Math.max(0, t - DEVICE_ACT) * 22) * (t >= DEVICE_ACT ? Math.sin((t - DEVICE_ACT) * 62) : 0);
  const G = res.gun;
  G.x = 0.035 * w + 0.02 * down;
  G.y = -0.04 * w - 0.035 * down - 0.012 * kick;
  G.z = -0.045 * w;
  G.rx = 0.1 * w + 0.08 * down + 0.03 * kick;
  G.ry = 0.1 * w + 0.05 * down;
  G.rz = -0.32 * w - 0.12 * down;
  res.look = GAZE[kind] * (smoothstep(0.03, 0.2, t) * (1 - smoothstep(0.7, 0.92, t))) + 0.05 * down;
  return res;
}

/** The turn of a DeviceHand as a quaternion. */
export function deviceHandTurn(h: DeviceHand, out: Quaternion): Quaternion {
  Quaternion.RotationYawPitchRollToRef(h.ry, h.rx, h.rz, out);
  Quaternion.RotationYawPitchRollToRef(0, h.turn, 0, qA);
  return out.multiplyToRef(qA, out);
}

// ------------------------------------------------------------------ the object

/** Extra light painted by the game: a flat quad in the model space, facing +Z. */
interface Lamp {
  at: V3;
  w: number;
  h: number;
  /** A ring of this inner radius instead of a quad; w = outer radius. */
  ring?: number;
  color: string;
  up?: boolean;
}
const LAMPS: Readonly<Partial<Record<DeviceKind, readonly Lamp[]>>> = {
  radio: [{ at: [-0.0195, 0.0492, 0.0168], w: 0.0044, h: 0.0044, color: '#ff4a2e' }],
  detonador: [{ at: [0.005, 0.05, 0.0203], w: 0.0132, h: 0.0046, color: '#ff3a24' }],
  inyector: [{ at: [0, 0.01, 0.01305], w: 0.0098, h: 0.0486, color: '#00d2b8' }],
  pulsador: [{ at: [0, 0.101, 0.0102], w: 0.0366, h: 0, ring: 0.0326, color: '#0fb0ff' }],
  baliza: [{ at: [0, 0.0576, 0], w: 0.0122, h: 0, ring: 0, color: '#ff7a28', up: true }],
  torreta: [{ at: [0.093, 0.026, 0.0694], w: 0.0044, h: 0.0044, color: '#ff4a2e' }],
};
const PARTS: Readonly<Partial<Record<DeviceKind, readonly string[]>>> = {
  tableta: ['tableta_boton'],
  radio: ['radio_ptt'],
  baliza: ['baliza_tapa'],
  detonador: ['detonador_boton', 'detonador_tapa'],
  inyector: ['inyector_boton', 'inyector_tapon'],
  pulsador: ['pulsador_boton'],
};

function lampData(l: Lamp): VertexData {
  const d = new VertexData();
  const pos: number[] = [];
  const idx: number[] = [];
  const put = (x: number, y: number): void => void pos.push(l.at[0] + x, l.up ? l.at[1] : l.at[1] + y, l.up ? l.at[2] - y : l.at[2]);
  if (l.ring === undefined) {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) put((x * l.w) / 2, (y * l.h) / 2);
    idx.push(0, 1, 2, 0, 2, 3);
  } else {
    const n = 40;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2;
      put(Math.cos(a) * l.w, Math.sin(a) * l.w);
      put(Math.cos(a) * l.ring, Math.sin(a) * l.ring);
      const j = (i + 1) % n;
      idx.push(i * 2, j * 2, i * 2 + 1, i * 2 + 1, j * 2, j * 2 + 1);
    }
  }
  d.positions = pos;
  d.normals = pos.map((_, i) => (i % 3 === (l.up ? 1 : 2) ? 1 : 0));
  d.uvs = Array.from({ length: (pos.length / 3) * 2 }, () => 0);
  d.indices = idx;
  return d;
}

/** Seconds since the moment `at` of a gesture that lasts `sec`. */
const since = (g: number, at: number, sec: number): number => Math.max(0, g - at) * sec;

export class HeldDevice {
  private variant: string | undefined;
  private last = -1;
  private disposed = false;

  private constructor(
    readonly kind: DeviceKind,
    private readonly root: TransformNode,
    private readonly body: Mesh,
    private readonly parts: readonly Mesh[],
    private readonly lamps: readonly Mesh[],
    private readonly seals: ReadonlyMap<string, Mesh>,
    private readonly screen: DeviceScreen | null,
    private readonly joints: HandJoints | null,
  ) {
    root.setEnabled(false);
  }

  static kindForStreak(id: StreakId): DeviceKind {
    return STREAK_KIND[id] ?? 'tableta';
  }

  static kindForAbility(id: AbilityId): DeviceKind {
    return ABILITY_KIND[id] ?? 'maletin';
  }

  /** Null when the model is not loaded (or on the presets that do not use it). */
  static create(assets: AssetManager, scene: Scene, hand: TransformNode, layerMask: number, kind: DeviceKind): HeldDevice | null {
    const models = new EntityModels(assets, assets.graphics);
    const extra = PARTS[kind] ?? [];
    const seals = kind === 'maletin' ? [...new Set(Object.values(SEAL))] : [];
    if (!models.has('manos', [kind, ...extra, ...seals])) return null;
    const doc = assets.model('manos', entityMaps(assets.graphics)) as GlbDoc;
    const root = new TransformNode(`viewmodel:device:${kind}`, scene);
    root.parent = hand;
    root.position.set(...FIT[kind].at);
    root.rotationQuaternion = FIT_Q[kind].clone();
    const mesh = (name: string, d: VertexData, mat: Material): Mesh => {
      const m = new Mesh(`viewmodel:device:${kind}:${name}`, scene);
      d.applyToMesh(m);
      m.parent = root;
      m.material = mat;
      m.layerMask = layerMask;
      m.alwaysSelectAsActiveMesh = true;
      m.isPickable = false;
      return m;
    };
    const skin = models.material('manos');
    const lamp = (l: Lamp): Mesh => {
      const m = mesh('lamp', lampData(l), assets.material(`device:lamp:${l.color}`, { color: '#000000', emissive: l.color, emissiveIntensity: 0.75, roughness: 0.6, metallic: 0, backFaceCulling: false, fog: false }));
      m.visibility = 0;
      return m;
    };
    let screen: DeviceScreen | null = null;
    const glass = SCREENS[kind];
    if (glass) {
      screen = new DeviceScreen(scene);
      mesh('screen', screenData(glass), screen.material);
    }
    return new HeldDevice(
      kind,
      root,
      mesh('body', mergeGroups(doc, [kind]), skin),
      extra.map((g) => mesh(g, mergeGroups(doc, [g]), skin)),
      (LAMPS[kind] ?? []).map(lamp),
      new Map(seals.map((g) => [g, mesh(g, mergeGroups(doc, [g]), skin)])),
      screen,
      HandJoints.of(hand),
    );
  }

  get visible(): boolean {
    return this.root.isEnabled();
  }

  get drawCalls(): number {
    return this.visible ? this.root.getChildMeshes().filter((m) => m.isEnabled() && m.visibility > 0).length : 0;
  }

  /** Off, it also gives the fingers back to the weapon. */
  setEnabled(on: boolean): void {
    if (this.visible !== on) this.root.setEnabled(on);
    if (!on) {
      this.joints?.rest();
      this.last = -1;
    }
  }

  /**
   * Poses it at `g` (0..1) of a gesture that lasts `sec` seconds. `variant` = streak or ability: what the screen shows,
   * or the plate on the case.
   */
  pose(g: number, sec: number, variant?: string): void {
    this.fingers(g);
    const on = g > 0.03 && g < (DEVICE_DROPS[this.kind] ? DEVICE_ACT : 0.965);
    if (on !== this.visible) this.root.setEnabled(on);
    if (!on) return;
    if (variant !== this.variant || this.last < 0) {
      this.variant = variant;
      const seal = SEAL[variant ?? ''] ?? 'sello_municion';
      for (const [k, m] of this.seals) m.setEnabled(k === seal);
    }
    this.last = g;
    const [p0, p1] = this.parts;
    const push = smoothstep(DEVICE_ACT - 0.022, DEVICE_ACT, g) * (1 - smoothstep(0.68, 0.72, g));
    const lamp = (i: number, v: number): void => {
      const m = this.lamps[i];
      if (m) m.visibility = v;
    };
    switch (this.kind) {
      case 'tableta':
        p0!.position.set(KEY[0], KEY[1], KEY[2] - 0.0024 * push);
        this.screen?.draw(variant ?? 'recon_radar', g, sec);
        break;
      case 'radio': {
        const talk = smoothstep(DEVICE_ACT - 0.022, DEVICE_ACT, g) * (1 - smoothstep(0.785, 0.8, g));
        p0!.position.set(PTT[0] + 0.0026 - 0.0026 * talk, PTT[1], PTT[2]);
        lamp(0, talk > 0.9 ? 1 : 0);
        this.screen?.draw('radio', g, sec);
        break;
      }
      case 'baliza': {
        // the thumb sends the cap flying; under it the fuze catches
        const t = since(g, 0.305, sec);
        p0!.setEnabled(t < 0.17);
        p0!.position.set(CAP[0] - 0.45 * t, CAP[1] + 1.1 * t - 4.9 * t * t, CAP[2] - 0.25 * t);
        p0!.rotation.set(-t * 15, t * 6, t * 11);
        const lit = smoothstep(0.31, 0.36, g);
        lamp(0, lit * (0.8 + 0.2 * Math.sin(g * sec * 95) * Math.sin(g * sec * 41)));
        break;
      }
      case 'detonador': {
        p0!.position.set(ARM[0], ARM[1] - 0.0034 * smoothstep(DEVICE_ACT - 0.022, DEVICE_ACT, g) * (1 - smoothstep(0.76, 0.79, g)), ARM[2]);
        p1!.position.set(LID[0], LID[1], LID[2]);
        // opens past the vertical, bounces off its stop
        const k = clamp01((g - 0.315) / 0.055);
        const b = since(g, 0.37, sec);
        p1!.rotation.x = -1.95 * easeOutQuad(k) + 0.2 * Math.exp(-b * 16) * Math.sin(b * 42);
        lamp(0, g > 0.37 ? (g < DEVICE_ACT ? (Math.sin(g * sec * 34) > -0.2 ? 1 : 0.12) : 1) : 0.08);
        break;
      }
      case 'inyector': {
        p0!.position.set(PLUNGE[0], PLUNGE[1] - 0.006 * smoothstep(DEVICE_ACT - 0.012, DEVICE_ACT + 0.012, g), PLUNGE[2]);
        const t = since(g, 0.3, sec);
        p1!.setEnabled(t < 0.3);
        p1!.position.set(0.12 * t, -0.0615 - 0.25 * t - 4.9 * t * t, 0.05 * t);
        p1!.rotation.set(t * 9, 0, t * 5);
        const left = 1 - smoothstep(DEVICE_ACT, 0.76, g);
        const m = this.lamps[0]!;
        m.scaling.y = Math.max(0.02, left);
        m.position.y = -0.0143 * (1 - left); // drains towards the needle
        lamp(0, 0.9);
        break;
      }
      case 'pulsador': {
        p0!.position.set(PUSH[0], PUSH[1], PUSH[2] - 0.003 * push);
        // charges, flashes and goes out in rings
        const charge = smoothstep(0.2, DEVICE_ACT, g);
        const flash = g < DEVICE_ACT ? 0 : Math.exp(-since(g, DEVICE_ACT, sec) * 7);
        lamp(0, Math.max(0.12 + 0.5 * charge * (0.75 + 0.25 * Math.sin(g * sec * lerp(14, 46, charge))), flash));
        break;
      }
      case 'torreta':
        lamp(0, Math.sin(g * sec * 16) > 0 ? 1 : 0.1);
        break;
      default:
        break;
    }
  }

  private fingers(g: number): void {
    if (!this.joints) return;
    const b = FINGERS[this.kind];
    let i = 0;
    while (i < b.length - 2 && g > b[i + 1]![0]) i++;
    this.joints.pose(b[i]![1], b[i + 1]![1], smoothstep(b[i]![0], b[i + 1]![0], g));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.joints?.rest();
    for (const m of this.root.getChildMeshes()) m.dispose(false, false);
    this.body.dispose(false, false);
    this.screen?.dispose();
    this.root.dispose();
  }
}

function screenData({ x, y, z, w, h }: ScreenRect): VertexData {
  const d = new VertexData();
  d.positions = [x - w / 2, y - h / 2, z, x + w / 2, y - h / 2, z, x + w / 2, y + h / 2, z, x - w / 2, y + h / 2, z];
  d.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
  // +X is on the left of who looks at it
  d.uvs = [1, 0, 0, 0, 0, 1, 1, 1];
  d.indices = [0, 1, 2, 0, 2, 3];
  return d;
}
