/**
 * Soldier body: bone layout (matches shared/src/sim/hitbox.ts: 1.8 m standing, eyes 1.62) and the
 * procedural geometry of every cosmetic variant, merged per material into skinned buffers.
 *
 * Clothes are lofted tubes with folds; plates, pads and pouches are shells and soft boxes. The knees and
 * elbows have a helper bone that takes half of the joint angle, so cloth and pads bend without collapsing.
 * Ambient occlusion and dirt are baked into the vertex colours (bake.ts). LOD 1 merges everything except the
 * team strips into one draw call.
 */
import { tr, under } from '../geo';
import { useCheapMaterials } from '../../engine/graphicsSettings';
import type { AssetManager } from '../../engine/assets';
import { TILE, linearPaint, paintVertex, skinPaint, type AvatarMatKey, type ResolvedLook } from './amat';
import { bakeShading, type BakeSpec } from './bake';
import { bakedSoldier, type BakedSoldier } from './baked';
import { bunch, crease, dAng, foldTone, gauss, slack } from './cloth';
import { addHand } from './hands';
import { buildHead } from './head';
import { ID, PAINT, blendY, jointY, makeKit, type Kit } from './kit';
import { RestPose, SkinBatches, freeze, type BoneSpec, type SkinData } from './rig';
import { around, ringPoint, smooth, type BoneMix, type P3, type RGB, type Ring, type TubeOpts } from './skinGeo';

/** Joint layout (model space, feet at 0, +Z forward). */
export const SOLDIER_BONES: readonly BoneSpec[] = [
  { name: 'pelvis', parent: null, x: 0, y: 0.95, z: 0 },
  { name: 'spine', parent: 'pelvis', x: 0, y: 0.12, z: 0 },
  { name: 'chest', parent: 'spine', x: 0, y: 0.16, z: 0 },
  { name: 'neck', parent: 'chest', x: 0, y: 0.228, z: 0.0 },
  { name: 'head', parent: 'neck', x: 0, y: 0.075, z: 0.012 },
  { name: 'upperArmL', parent: 'chest', x: -0.205, y: 0.2, z: 0 },
  { name: 'foreArmL', parent: 'upperArmL', x: 0, y: -0.29, z: 0 },
  { name: 'handL', parent: 'foreArmL', x: 0, y: -0.26, z: 0 },
  { name: 'upperArmR', parent: 'chest', x: 0.205, y: 0.2, z: 0 },
  { name: 'foreArmR', parent: 'upperArmR', x: 0, y: -0.29, z: 0 },
  { name: 'handR', parent: 'foreArmR', x: 0, y: -0.26, z: 0 },
  { name: 'thighL', parent: 'pelvis', x: -0.1, y: -0.05, z: 0 },
  { name: 'shinL', parent: 'thighL', x: 0, y: -0.42, z: 0 },
  { name: 'footL', parent: 'shinL', x: 0, y: -0.4, z: 0 },
  { name: 'thighR', parent: 'pelvis', x: 0.1, y: -0.05, z: 0 },
  { name: 'shinR', parent: 'thighR', x: 0, y: -0.42, z: 0 },
  { name: 'footR', parent: 'shinR', x: 0, y: -0.4, z: 0 },
  // deformation helpers: half of the joint angle (see updateHelpers)
  { name: 'elbowL', parent: 'upperArmL', x: 0, y: -0.29, z: 0 },
  { name: 'elbowR', parent: 'upperArmR', x: 0, y: -0.29, z: 0 },
  { name: 'kneeL', parent: 'thighL', x: 0, y: -0.42, z: 0 },
  { name: 'kneeR', parent: 'thighR', x: 0, y: -0.42, z: 0 },
  // only the baked body (baked.ts) uses these: half turns of shoulder and hip, and gear that lags behind
  { name: 'shoulderL', parent: 'chest', x: -0.205, y: 0.2, z: 0 },
  { name: 'shoulderR', parent: 'chest', x: 0.205, y: 0.2, z: 0 },
  { name: 'hipL', parent: 'pelvis', x: -0.1, y: -0.05, z: 0 },
  { name: 'hipR', parent: 'pelvis', x: 0.1, y: -0.05, z: 0 },
  { name: 'pack', parent: 'chest', x: 0, y: 0.13, z: -0.13 },
  { name: 'pouch', parent: 'pelvis', x: 0, y: 0.08, z: -0.13 },
];

const BONE_NAMES = SOLDIER_BONES.map((b) => b.name);
/** Skeleton binding and clips of the soldier made in Blender, once its model is loaded. */
export const soldierModel = (assets: AssetManager): BakedSoldier | null => bakedSoldier(assets, BONE_NAMES);

export const UPPER_ARM_LEN = 0.29;
export const FORE_ARM_LEN = 0.26;
export const THIGH_LEN = 0.42;
export const SHIN_LEN = 0.4;

const FRONT = Math.PI / 2;
const BACK = -Math.PI / 2;

// ====================================================================== torso

const PELVIS: readonly Ring[] = [
  { y: 0.815, a: 0.06, b: 0.05, bb: 0.055 },
  { y: 0.832, a: 0.11, b: 0.082, bb: 0.09 },
  { y: 0.865, a: 0.158, b: 0.104, bb: 0.12, div: 2 },
  { y: 0.92, a: 0.172, b: 0.112, bb: 0.128, n: 2.2, div: 2 },
  { y: 0.98, a: 0.17, b: 0.11, bb: 0.12, n: 2.3 },
  { y: 1.03, a: 0.162, b: 0.105, bb: 0.108, n: 2.3 },
];

const JACKET: readonly Ring[] = [
  { y: 1.0, a: 0.158, b: 0.102, bb: 0.104, n: 2.2, div: 3 },
  { y: 1.06, a: 0.17, b: 0.114, bb: 0.112, n: 2.2, div: 3 },
  { y: 1.13, a: 0.168, b: 0.11, bb: 0.108, n: 2.3 },
  { y: 1.22, a: 0.18, b: 0.112, bb: 0.11, n: 2.4 },
  { y: 1.32, a: 0.19, b: 0.112, bb: 0.112, n: 2.5 },
  { y: 1.39, a: 0.186, b: 0.104, bb: 0.11, n: 2.4, div: 2 },
  { y: 1.432, a: 0.158, b: 0.09, bb: 0.1, n: 2.2, div: 2 },
  { y: 1.462, a: 0.108, b: 0.078, bb: 0.086, div: 1 },
  { y: 1.478, a: 0.076, b: 0.068, bb: 0.072 },
];

/** Curvature radius of the plates. */
const PLATE_R = 0.27;
const PLATE_T = 0.034;
const PLATE_Y = 1.285;
const PLATE_Z = 0.1;

/** Point on the outer face of the front (side 1) / back (side -1) plate at local x, height y. */
function plate(side: 1 | -1, x: number, y: number, off = 0): [number, number, number, number, number, number] {
  const a = x / PLATE_R;
  const r = PLATE_R + PLATE_T + 0.005 + off;
  return [Math.sin(a) * r, y, side * (PLATE_Z + Math.cos(a) * r - PLATE_R), Math.sin(a), 0, side * Math.cos(a)];
}

/** Row of MOLLE webbing: tacked down every 38 mm, bulging in between. */
function molle(k: Kit, at: (x: number, off: number) => [number, number, number, number, number, number], x0: number, x1: number, weight: (x: number, y: number, z: number) => BoneMix): void {
  const loops = Math.max(1, Math.round(Math.abs(x1 - x0) / 0.038));
  const n = loops * 2;
  k.g('vest').strap(ID, Array.from({ length: n + 1 }, (_, i) => at(x0 + ((x1 - x0) * i) / n, i % 2 ? 0.0038 : 0.0004)), 0.023, 0.0016, { weight, color: (u) => k.tone(Math.round(u * n) % 2 ? 1.12 : 0.62), ends: false });
}

/** Uniform tube whose folds also shade it. */
function cloth(k: Kit, m: ReturnType<typeof tr>, rings: readonly Ring[], o: TubeOpts, disp: (phi: number, y: number) => number): void {
  k.g('uniform').tube(m, rings, k.hi ? { ...o, disp, tint: (p, y) => k.tone(foldTone(disp(p, y))) } : o);
}

function buildTorso(k: Kit): void {
  const { hi, rest } = k;
  const U = k.g('uniform');
  const V = k.g('vest');
  const G = k.g('gear');
  const M = k.g(hi ? 'metal' : 'gear');
  const R = k.g('rel');
  const pel = rest.idx('pelvis');
  const spi = rest.idx('spine');
  const che = rest.idx('chest');
  const nek = rest.idx('neck');
  const torsoW = (_x: number, y: number): BoneMix =>
    y < 1.14 ? [pel, spi, smooth(0.99, 1.13, y)] : y < 1.4 ? [spi, che, smooth(1.15, 1.31, y)] : [che, nek, smooth(1.45, 1.5, y) * 0.6];
  const web = k.tone(0.7);
  const dark = k.paint(PAINT.poly);
  const metal: RGB = hi ? [1, 1, 1] : k.paint([0.2, 0.2, 0.19]);

  // ---------------------------------------------------------------- trousers seat + jacket
  cloth(k, ID, PELVIS, { nu: hi ? 18 : 10, rows: hi ? 0.65 : 0.5, cap0: true, bone: pel }, (p, y) => 0.004 * slack(p, y, 1) + 0.008 * crease(p, y, 0.9, FRONT, 0.9, 0.013, 0.02) + 0.006 * crease(p, y, 0.945, BACK, 1.2, 0.012, 0.012) - 0.009 * gauss(dAng(p, BACK) / 0.16) * smooth(0.96, 0.88, y));
  cloth(k, ID, JACKET, { nu: hi ? 20 : 10, rows: hi ? 0.7 : 0.4, weight: torsoW }, (p, y) => 0.003 * slack(p, y, 4) + 0.014 * bunch(p, y, 0.995, 1.135, 0.044, 2.1) * (0.6 + 0.4 * Math.abs(Math.cos(p))) + 0.008 * crease(p, y, 1.41, FRONT, 1.2, 0.014, 0.012));
  // shoulder yokes: from the neck over the joint, turning with the arm at their outer end
  for (const s of [1, -1] as const)
    cloth(
      k,
      tr(0, 1.4, 0, 0, 0, (-Math.PI / 2) * s),
      [{ y: 0.05, a: 0.05, b: 0.066, x: -0.004 }, { y: 0.1, a: 0.056, b: 0.076, x: -0.005 * s }, { y: 0.155, a: 0.068, b: 0.082, x: -0.004 * s, div: 2 }, { y: 0.21, a: 0.068, b: 0.08, x: -0.002 * s }, { y: 0.245, a: 0.054, b: 0.066, x: 0.002 * s }, { y: 0.268, a: 0.022, b: 0.028, x: 0.004 * s }],
      { nu: hi ? 14 : 7, cap1: true, weight: (x) => [che, rest.idx(s > 0 ? 'upperArmR' : 'upperArmL'), 0.9 * smooth(0.14, 0.225, Math.abs(x))] },
      (p, y) => 0.003 * slack(p, y * 2, s),
    );
  // collar
  if (hi)
    U.tube(ID, [{ y: 1.452, a: 0.098, b: 0.084, z: -0.002, div: 1 }, { y: 1.476, a: 0.078, b: 0.077, z: 0, div: 1 }, { y: 1.5, a: 0.072, b: 0.074, bb: 0.07, z: 0.002, div: 1 }, { y: 1.506, a: 0.068, b: 0.07, bb: 0.066, z: 0.002, div: 1 }, { y: 1.488, a: 0.06, b: 0.062, bb: 0.058, z: 0.002 }], {
      nu: 18,
      weight: (_x, y) => [che, nek, smooth(1.45, 1.51, y) * 0.65],
      disp: (p, y) => 0.0025 * Math.sin(p * 5 + y * 60) - 0.012 * gauss(dAng(p, FRONT) / 0.18) * smooth(1.47, 1.5, y),
      tint: (_p, y) => (y < 1.495 && y > 1.487 ? k.tone(0.5) : [1, 1, 1]),
    });

  // ---------------------------------------------------------------- plate carrier
  for (const s of [1, -1] as const)
    V.shell(tr(0, PLATE_Y, s * PLATE_Z, 0, s > 0 ? 0 : Math.PI, 0), { R: PLATE_R, hw: 0.143, hh: s > 0 ? 0.152 : 0.158, t: PLATE_T, dome: 0.005, n: 5, top: 0.8 }, hi ? 24 : 12, hi ? [0.92] : [], { bone: che });
  // cummerbund: two overlapping bands per flank
  for (const s of [1, -1] as const) {
    const c = s > 0 ? 0 : Math.PI;
    const prof: readonly (readonly [number, number])[] = hi ? [[1.115, 0.004], [1.118, 0.017], [1.186, 0.019], [1.19, 0.013], [1.194, 0.019], [1.255, 0.016], [1.258, 0.003]] : [[1.115, 0.004], [1.12, 0.017], [1.252, 0.016], [1.258, 0.003]];
    const n = hi ? 10 : 4;
    V.grid(
      ID,
      Array.from({ length: n + 1 }, (_, i) => i / n),
      prof.map((_, i) => i),
      (u, v) => {
        const p = prof[v] as readonly [number, number];
        const q = ringPoint(JACKET, c + (u - 0.5) * 2.1, p[0], p[1]);
        return [q[0], q[1], q[2]];
      },
      { out: [s, 0, 0], weight: torsoW, color: (_u, v) => k.tone(hi && v === 3 ? 0.45 : 0.92) },
    );
    if (hi) for (const y of [1.14, 1.17, 1.215, 1.24]) molle(k, (x, off) => ringPoint(JACKET, c + x / 0.18, y, 0.0185 + off), -0.13, 0.13, torsoW);
    // shoulder strap: over the trapezius from plate to plate, padded on top
    const path = ([[0.112, 1.385, 0.121, 0, 0.1, 1], [0.112, 1.428, 0.114, 0, 0.45, 0.9], [0.113, 1.462, 0.085, 0, 0.8, 0.6], [0.115, 1.48, 0.042, 0, 1, 0.2], [0.116, 1.483, -0.004, 0, 1, 0], [0.115, 1.477, -0.05, 0, 1, -0.25], [0.113, 1.456, -0.092, 0, 0.8, -0.6], [0.112, 1.42, -0.118, 0, 0.4, -0.9], [0.112, 1.38, -0.126, 0, 0.1, -1]] as const).map((p) => [p[0] * s, ...p.slice(1)] as [number, number, number, number, number, number]);
    const sp = hi ? path : [path[0]!, path[2]!, path[4]!, path[6]!, path[8]!];
    V.strap(ID, sp, 0.058, 0.009, { bone: che, color: k.tone(0.95) });
    if (hi) {
      V.strap(ID, path.slice(2, 7).map((p) => [p[0], p[1] + p[4] * 0.008, p[2] + p[5] * 0.008, p[3], p[4], p[5]] as const), 0.068, 0.008, { bone: che, color: k.tone(0.8) });
      // adjusters: webbing, side-release buckle and ladder lock
      V.strap(ID, [[0.112 * s, 1.345, 0.129, 0, 0, 1], [0.112 * s, 1.385, 0.131, 0, 0, 1], [0.112 * s, 1.425, 0.124, 0, 0.45, 0.9]], 0.025, 0.002, { bone: che, color: web });
      G.softBox(tr(0.112 * s, 1.405, 0.134, -0.2, 0, 0), 0.042, 0.03, 0.011, 0.004, { bone: che, color: dark });
      G.bit(tr(0.112 * s, 1.379, 0.134, 0, 0, 0), 0.034, 0.02, 0.009, { bone: che, color: dark });
      M.bit(tr(0.112 * s, 1.352, 0.133, 0, 0, 0), 0.036, 0.006, 0.007, { bone: che });
      M.bit(tr(0.112 * s, 1.338, 0.1325, 0, 0, 0), 0.036, 0.005, 0.006, { bone: che });
      M.bit(tr(0.112 * s, 1.41, -0.128, 0.25, 0, 0), 0.036, 0.02, 0.006, { bone: che });
    }
    // team strip on the strap
    R.softBox(tr(0.116 * s, 1.501, -0.022, -0.12, 0, 0), 0.056, 0.006, 0.075, 0.002, { bone: che, puff: 0 });
  }
  const cw = (): BoneMix => [che, che, 0];
  if (hi) {
    for (const [y, w] of [[1.31, 0.13], [1.345, 0.12], [1.38, 0.112]] as const) molle(k, (x, off) => plate(1, x, y, off), -w * 0.86, w * 0.86, cw);
    for (const [y, w] of [[1.16, 0.13], [1.375, 0.112], [1.345, 0.12]] as const) molle(k, (x, off) => plate(-1, x, y, off), -w * 0.86, w * 0.86, cw);
  }

  // ---------------------------------------------------------------- chest: triple magazine pouch
  for (const [i, x] of [-0.088, 0, 0.088].entries()) {
    const [px, , pz, nx] = plate(1, x, 1.19);
    const ry = Math.asin(nx);
    const f = under(tr(px, 1.188, pz, 0, ry, 0), ID);
    V.softBox(under(f, tr(0, 0, 0.012)), 0.08, 0.12, 0.036, 0.008, { bone: che, sink: 0.01, puff: 0.3, tx: 1.02, color: k.tone(0.95) });
    if (!hi) {
      G.box(under(f, tr(0, 0.08, 0.01)), 0.062, 0.05, 0.026, { bone: che, color: toColor(dark) });
      continue;
    }
    molle(k, (lx, off) => localPt(f, lx, -0.02, 0.0305 + off), -0.036, 0.036, cw);
    if (i === 1) {
      // closed flap with a pull tab
      V.softBox(under(f, tr(0, 0.064, 0.0125, 0.06)), 0.086, 0.05, 0.043, 0.01, { bone: che, sink: 0.01, puff: 0.35 });
      V.strap(under(f, tr(0, 0, 0)), [[0, 0.062, 0.0355, 0, 0.1, 1], [0, 0.032, 0.036, 0, 0, 1], [0, 0.012, 0.0375, 0, 0, 1]], 0.026, 0.002, { bone: che, color: web });
      G.bit(under(f, tr(0, 0.044, 0.038)), 0.022, 0.014, 0.004, { bone: che, color: dark });
      continue;
    }
    // open top: magazine with base plate held by a bungee and its pull tab
    G.softBox(under(f, tr(0, 0.072, 0.012, 0.05)), 0.063, 0.08, 0.024, 0.004, { bone: che, color: k.paint(PAINT.polyGrey, 0.75) });
    G.softBox(under(f, tr(0, 0.111, 0.014, 0.05)), 0.067, 0.012, 0.031, 0.003, { bone: che, color: dark });
    V.strap(f, [[0.012 * (i - 1), 0.02, 0.031, 0, 0, 1], [0.012 * (i - 1), 0.062, 0.032, 0, 0.1, 1], [0.01 * (i - 1), 0.112, 0.032, 0, 0.6, 0.8], [0, 0.121, 0.012, 0, 1, 0], [0, 0.105, -0.006, 0, 0.6, -0.8]], 0.016, 0.002, { bone: che, color: web });
    G.bit(under(f, tr(0.012 * (i - 1), 0.124, 0.022, 0.4)), 0.018, 0.004, 0.026, { bone: che, color: k.paint([0.16, 0.13, 0.08]) });
  }

  if (hi) {
    // admin pouch, accent panel, push-to-talk
    const [ax, , az, anx] = plate(1, 0.052, 1.35);
    const f = tr(ax, 1.352, az, 0, Math.asin(anx), 0);
    V.softBox(under(f, tr(0, 0, 0.009)), 0.084, 0.064, 0.02, 0.005, { bone: che, sink: 0.01, puff: 0.3 });
    V.softBox(under(f, tr(0, 0.022, 0.013)), 0.088, 0.026, 0.022, 0.005, { bone: che, sink: 0.01, color: k.tone(0.85) });
    M.bit(under(f, tr(0.03, 0.006, 0.0225)), 0.005, 0.012, 0.004, { bone: che });
    const [vx, , vz, vnx] = plate(1, -0.062, 1.36);
    k.g('accent').softBox(tr(vx, 1.36, vz + 0.004, 0, Math.asin(vnx), 0), 0.072, 0.042, 0.007, 0.002, { bone: che, sink: 0.01, puff: 0.05 });
    G.softBox(tr(-0.117, 1.452, 0.1, -0.75, 0, 0), 0.034, 0.044, 0.018, 0.005, { bone: che, color: dark });
    G.cord(ID, [[-0.115, 1.47, 0.085], [-0.128, 1.492, 0.04], [-0.128, 1.492, -0.03], [-0.122, 1.46, -0.1], [-0.105, 1.4, -0.15]], 0.0035, 5, { bone: che, color: dark });

    // ------------------------------------------------------------ back: assault panel, radio, antenna, drag handle
    V.softBox(tr(0.028, 1.258, -0.157), 0.19, 0.176, 0.044, 0.014, { bone: che, puff: 0.35, tx: 0.94 });
    V.softBox(tr(0.028, 1.222, -0.181), 0.15, 0.085, 0.014, 0.006, { bone: che, puff: 0.35, color: k.tone(0.9) });
    V.strap(ID, [[-0.06, 1.324, -0.176, 0, 0.3, -1], [0.028, 1.334, -0.1785, 0, 0.3, -1], [0.116, 1.324, -0.176, 0, 0.3, -1]], 0.009, 0.002, { bone: che, color: k.tone(0.4) });
    M.bit(tr(0.106, 1.316, -0.18, 0.2, 0, 0.3), 0.005, 0.02, 0.003, { bone: che });
    for (const x of [-0.034, 0.09]) {
      V.strap(ID, [[x, 1.344, -0.158, 0, 1, -0.4], [x, 1.325, -0.18, 0, 0.3, -1], [x, 1.262, -0.183, 0, 0, -1], [x, 1.18, -0.182, 0, 0, -1], [x, 1.166, -0.16, 0, -1, -0.4]], 0.02, 0.002, { bone: che, color: web });
      G.bit(tr(x, 1.29, -0.186), 0.027, 0.024, 0.007, { bone: che, color: dark });
    }
    V.softBox(tr(-0.108, 1.25, -0.156), 0.062, 0.12, 0.044, 0.008, { bone: che, puff: 0.3, color: k.tone(0.9) });
    G.softBox(tr(-0.108, 1.325, -0.156), 0.052, 0.075, 0.034, 0.005, { bone: che, color: dark });
    G.cyl(tr(-0.092, 1.369, -0.156), 0.012, 0.014, 0.016, 8, { bone: che, color: toColor(dark) });
    G.cord(ID, [[-0.123, 1.36, -0.156], [-0.124, 1.41, -0.157], [-0.127, 1.5, -0.163], [-0.133, 1.6, -0.174]], 0.0034, 5, { bone: che, color: dark });
    G.cyl(tr(-0.1235, 1.378, -0.156), 0.011, 0.013, 0.034, 8, { bone: che, color: toColor(k.paint(PAINT.rubber)) });
    V.strap(ID, [[-0.035, 1.425, -0.13, 0, 0.4, -1], [-0.026, 1.446, -0.146, 0, 0.7, -1], [0.026, 1.446, -0.146, 0, 0.7, -1], [0.035, 1.425, -0.13, 0, 0.4, -1]], 0.024, 0.006, { bone: che, color: k.tone(0.8) });
    // utility pouch on the left flank, tourniquet on the right
    const q = ringPoint(JACKET, Math.PI, 1.18, 0.034);
    V.softBox(tr(q[0], 1.17, 0.02, 0, 0.05, 0), 0.034, 0.1, 0.1, 0.008, { bone: spi, puff: 0.3 });
    V.softBox(tr(q[0] - 0.002, 1.205, 0.02), 0.038, 0.038, 0.105, 0.008, { bone: spi, puff: 0.3, color: k.tone(0.88) });
    const t = ringPoint(JACKET, 0.25, 1.2, 0.027);
    G.softBox(tr(t[0], 1.2, t[2], 0, -0.25, 0.08), 0.014, 0.1, 0.03, 0.004, { bone: spi, color: k.paint(PAINT.rubber, 1.4) });
    k.g('accent').softBox(tr(t[0] + 0.002, 1.2, t[2], 0, -0.25, 0.08), 0.0165, 0.02, 0.032, 0.002, { bone: spi });
  } else {
    V.box(tr(0.0, 1.258, -0.157), 0.24, 0.17, 0.04, { bone: che });
    V.box(tr(-0.21, 1.17, 0.02), 0.03, 0.1, 0.1, { bone: spi });
  }
  // team strip on the back plate
  R.strap(ID, (hi ? [-0.1, -0.05, 0, 0.05, 0.1] : [-0.1, 0, 0.1]).map((x) => plate(-1, x, 1.401, 0.003)), 0.026, 0.003, { bone: che });

  // ---------------------------------------------------------------- belt line
  const beltRows: readonly (readonly [number, number])[] = [[0.962, 0.004], [0.965, 0.013], [1.007, 0.013], [1.01, 0.004]];
  const bn = hi ? 22 : 10;
  V.grid(
    ID,
    Array.from({ length: bn + 1 }, (_, i) => i / bn),
    beltRows.map((_, i) => i),
    (u, v) => {
      const p = beltRows[v] as readonly [number, number];
      const q = ringPoint(PELVIS, BACK + u * Math.PI * 2, p[0], p[1]);
      return [q[0], q[1], q[2]];
    },
    { closed: true, bone: pel, color: k.tone(0.72) },
  );
  if (hi) {
    M.softBox(tr(0, 0.986, 0.127), 0.052, 0.036, 0.009, 0.003, { bone: pel, sink: 0.008 });
    G.softBox(tr(0, 0.986, 0.129), 0.03, 0.02, 0.01, 0.003, { bone: pel, color: dark });
    const on = (phi: number, y: number, off: number): ReturnType<typeof tr> => {
      const q = ringPoint(PELVIS, phi, 0.985, off);
      return tr(q[0], y, q[2], 0, Math.atan2(q[3], q[5]), 0);
    };
    // pistol magazines (left front), dump pouch (left back), aid kit (back), multitool (right front)
    for (const phi of [2.18, 2.48]) {
      const f = on(phi, 0.975, 0.027);
      V.softBox(f, 0.036, 0.082, 0.026, 0.006, { bone: pel, sink: 0.008, puff: 0.25 });
      V.strap(f, [[0, 0.01, 0.014, 0, 0, 1], [0, 0.043, 0.014, 0, 0.6, 1], [0, 0.05, 0, 0, 1, 0], [0, 0.04, -0.013, 0, 0.6, -1]], 0.022, 0.002, { bone: pel, color: web });
      G.bit(under(f, tr(0, 0.02, 0.016)), 0.014, 0.012, 0.004, { bone: pel, color: dark });
    }
    V.softBox(on(-2.65, 0.955, 0.036), 0.092, 0.11, 0.046, 0.013, { bone: pel, sink: 0.03, puff: 0.4, color: k.tone(0.9) });
    V.softBox(on(-2.65, 0.996, 0.038), 0.096, 0.03, 0.05, 0.01, { bone: pel, sink: 0.028, puff: 0.3 });
    V.softBox(on(BACK, 0.972, 0.034), 0.15, 0.09, 0.05, 0.012, { bone: pel, sink: 0.02, puff: 0.35 });
    molle(k, (x, off) => localPt(on(BACK, 0.972, 0.034), x, 0.01, 0.0255 + off), -0.06, 0.06, () => [pel, pel, 0]);
    molle(k, (x, off) => localPt(on(BACK, 0.972, 0.034), x, -0.022, 0.0255 + off), -0.06, 0.06, () => [pel, pel, 0]);
    k.g('accent').bit(under(on(BACK, 0.972, 0.034), tr(0.055, 0.036, 0.026)), 0.022, 0.014, 0.005, { bone: pel });
    G.softBox(on(0.95, 0.972, 0.025), 0.034, 0.07, 0.022, 0.005, { bone: pel, sink: 0.008, color: k.paint(PAINT.rubber, 1.3) });
  } else {
    V.box(tr(0, 0.972, -0.155), 0.15, 0.09, 0.045, { bone: pel });
    V.box(tr(-0.13, 0.97, 0.1, 0, -0.6, 0), 0.08, 0.08, 0.028, { bone: pel });
  }
}

/** Local point (x, y, z with outward +z) of a frame, with its normal. */
function localPt(m: ReturnType<typeof tr>, x: number, y: number, z: number): [number, number, number, number, number, number] {
  const e = m.m;
  return [
    x * e[0]! + y * e[4]! + z * e[8]! + e[12]!,
    x * e[1]! + y * e[5]! + z * e[9]! + e[13]!,
    x * e[2]! + y * e[6]! + z * e[10]! + e[14]!,
    e[8]!,
    e[9]!,
    e[10]!,
  ];
}

const toColor = (c: RGB): { r: number; g: number; b: number } & import('@babylonjs/core/Maths/math.color').Color3 => ({ r: c[0], g: c[1], b: c[2] }) as import('@babylonjs/core/Maths/math.color').Color3;

// ====================================================================== arms

/** Sleeve cross-sections below the shoulder joint (arm hanging along -Y). */
const SLEEVE: readonly Ring[] = [
  { y: 0.05, a: 0.014, b: 0.016 },
  { y: 0.04, a: 0.036, b: 0.038 },
  { y: 0.016, a: 0.056, b: 0.059, x: 0.002 },
  { y: -0.015, a: 0.066, b: 0.069, x: 0.004, div: 2 },
  { y: -0.07, a: 0.063, b: 0.067, x: 0.004, div: 2 },
  { y: -0.14, a: 0.054, b: 0.061, x: 0.002, div: 2 },
  { y: -0.205, a: 0.05, b: 0.058, bb: 0.056, div: 4 },
  { y: -0.27, a: 0.049, b: 0.052, bb: 0.055, div: 3 },
  { y: -0.32, a: 0.051, b: 0.052, bb: 0.052, div: 3 },
  { y: -0.38, a: 0.048, b: 0.048, div: 2 },
  { y: -0.45, a: 0.041, b: 0.041, div: 4 },
  { y: -0.515, a: 0.037, b: 0.036, div: 1 },
  { y: -0.535, a: 0.037, b: 0.036, div: 1 },
  { y: -0.54, a: 0.034, b: 0.033 },
  { y: -0.532, a: 0.027, b: 0.027 },
];

function buildArm(k: Kit, side: 1 | -1): void {
  const { hi, rest } = k;
  const s = side > 0 ? 'R' : 'L';
  const U = k.g('uniform');
  const V = k.g('vest');
  const G = k.g('gear');
  const ua = rest.idx(`upperArm${s}`);
  const fa = rest.idx(`foreArm${s}`);
  const el = rest.idx(`elbow${s}`);
  const hn = rest.idx(`hand${s}`);
  const m = rest.at(`upperArm${s}`, 0, 0, 0, 0, 0, 0, side, 1, 1);
  const J = 1.43 - UPPER_ARM_LEN;
  const w = jointY(ua, el, fa, J, 0.06);
  const seed = side * 1.9;
  cloth(k, m, SLEEVE, { seam: Math.PI, nu: hi ? 13 : 7, rows: hi ? 0.8 : 0.28, cap0: true, weight: w }, (p, y) => {
          const c = (1 - gauss((y + 0.245) / 0.02)) * (1 - gauss((y + 0.342) / 0.02));
          return -0.003 * (1 - c) + c * (
          0.003 * slack(p, y, seed) +
          0.0115 * bunch(p, y, -0.36, -0.215, 0.042, seed) * (0.45 + 0.55 * smooth(-0.6, 0.9, Math.sin(p))) +
          0.0085 * bunch(p, y, -0.522, -0.44, 0.03, seed + 2) +
          0.009 * crease(p, y, -0.075, Math.PI * 0.8, 1.3, 0.016, 0.03) +
          0.007 * crease(p, y, -0.17, 0.4, 1.2, 0.014, -0.03) +
          0.006 * crease(p, y, -0.4, 2.6, 1.2, 0.014, 0.03));
  });
  // team band
  k.g('rel').tube(m, [{ y: -0.112, a: 0.0595, b: 0.066, x: 0.003 }, { y: -0.1125, a: 0.0635, b: 0.0695, x: 0.003 }, { y: -0.1355, a: 0.0605, b: 0.0675, x: 0.002 }, { y: -0.136, a: 0.055, b: 0.062, x: 0.002 }], { nu: hi ? 12 : 7, bone: ua });
  if (hi) {
    // sleeve pocket with the accent patch
    U.shell(under(m, tr(0.046, -0.058, 0.002, 0, FRONT, 0)), { R: 0.066, hw: 0.044, hh: 0.043, t: 0.026, n: 5 }, 12, [], { bone: ua, cap0: true, color: k.tone(0.95) });
    k.g('accent').shell(under(m, tr(0.0725, -0.052, 0.002, 0, FRONT, 0)), { R: 0.07, hw: 0.028, hh: 0.026, t: 0.0035, n: 6 }, 12, [], { bone: ua, cap0: true });
  }
  // elbow pad: soft base, moulded shell, two straps
  const e = rest.at(`elbow${s}`, 0, 0, -0.046, 0, Math.PI, 0);
  if (hi) V.shell(e, { R: 0.055, hw: 0.05, hh: 0.066, t: 0.013, n: 2.6 }, 12, [], { bone: el, cap0: true, color: k.tone(0.6) });
  G.shell(under(e, tr(0, -0.002, hi ? 0.008 : 0.004)), { R: 0.058, hw: 0.036, hh: 0.05, t: 0.011, dome: 0.009, n: 2.8 }, hi ? 12 : 8, hi ? [0, 0.75] : [0], { bone: el, color: k.paint(PAINT.poly, 1.15) });
  if (hi) {
    const at = (y: number): [number, number, number, number, number, number][] => around(SLEEVE, -0.75, Math.PI + 0.75, 9, y, 0.002);
    V.strap(m, at(-0.245), 0.018, 0.002, { bone: ua, color: k.tone(0.55), ends: false });
    V.strap(m, at(-0.342), 0.018, 0.002, { bone: fa, color: k.tone(0.55), ends: false });
    // cuff tab
    V.strap(m, around(SLEEVE, 0.2, 2.0, 5, -0.522, 0.002), 0.02, 0.003, { bone: fa, color: k.tone(0.7) });
    if (side < 0) {
      // wrist computer / watch
      G.softBox(under(m, tr(0.041, -0.49, 0, 0, 0, 0.03)), 0.013, 0.036, 0.038, 0.004, { bone: fa, color: k.paint(PAINT.poly) });
      k.g('metal').bit(under(m, tr(0.0475, -0.49, 0, 0, 0, 0.03)), 0.003, 0.026, 0.028, { bone: fa, color: k.tone(0.12) });
      G.strap(m, around(SLEEVE, 0.35, Math.PI * 2 - 0.35, 10, -0.49, 0.003), 0.022, 0.0025, { bone: fa, color: k.paint(PAINT.rubber), ends: false });
    }
  }
  addHand(k, rest.frame(`hand${s}`), side, { curl: side > 0 ? 1.0 : 0.75, detail: hi ? 1 : 0, bone: hn, wrist: { bone: fa, y: J - FORE_ARM_LEN } });
}

// ====================================================================== legs

/** Trouser leg below the hip joint, down to the roll over the boot. */
const TROUSER: readonly Ring[] = [
  { y: 0.075, a: 0.035, b: 0.045, x: -0.004 },
  { y: 0.055, a: 0.068, b: 0.082, x: -0.004 },
  { y: 0.01, a: 0.087, b: 0.1, bb: 0.112, x: -0.002, div: 2 },
  { y: -0.06, a: 0.093, b: 0.101, bb: 0.112, div: 3 },
  { y: -0.17, a: 0.089, b: 0.096, bb: 0.1, div: 3 },
  { y: -0.29, a: 0.079, b: 0.087, bb: 0.087, div: 3 },
  { y: -0.36, a: 0.073, b: 0.08, bb: 0.078, z: 0.003, div: 4 },
  { y: -0.425, a: 0.071, b: 0.077, bb: 0.074, z: 0.005, div: 3 },
  { y: -0.48, a: 0.068, b: 0.068, bb: 0.08, z: 0, div: 2 },
  { y: -0.55, a: 0.07, b: 0.064, bb: 0.087, z: -0.004, div: 2 },
  { y: -0.62, a: 0.07, b: 0.066, bb: 0.08, z: -0.004, div: 4 },
  { y: -0.675, a: 0.072, b: 0.072, bb: 0.078, z: -0.002, div: 1 },
  { y: -0.692, a: 0.066, b: 0.067, bb: 0.071, z: -0.002, div: 1 },
  { y: -0.697, a: 0.054, b: 0.055, z: -0.003 },
];

/** Boot shaft (model height, centred on the ankle axis). */
const SHAFT: readonly Ring[] = [
  { y: 0.232, a: 0.05, b: 0.052, bb: 0.054, z: -0.004 },
  { y: 0.226, a: 0.055, b: 0.057, bb: 0.058, z: -0.004 },
  { y: 0.205, a: 0.054, b: 0.056, bb: 0.057, z: -0.004 },
  { y: 0.17, a: 0.047, b: 0.05, bb: 0.052, z: -0.004 },
  { y: 0.12, a: 0.043, b: 0.054, bb: 0.055, z: 0 },
  { y: 0.085, a: 0.042, b: 0.066, bb: 0.058, z: 0.002 },
  { y: 0.05, a: 0.041, b: 0.07, bb: 0.06, z: 0.004 },
];

/** Upper of the boot along Z: [z, half width, top]. */
const UPPER: readonly (readonly [number, number, number])[] = [
  [-0.071, 0.024, 0.05],
  [-0.065, 0.034, 0.078],
  [-0.045, 0.038, 0.095],
  [0.01, 0.041, 0.112],
  [0.05, 0.043, 0.1],
  [0.085, 0.047, 0.081],
  [0.12, 0.049, 0.068],
  [0.15, 0.046, 0.062],
  [0.173, 0.038, 0.054],
  [0.1845, 0.027, 0.043],
  [0.188, 0.012, 0.034],
];

function buildLeg(k: Kit, side: 1 | -1): void {
  const { hi, rest } = k;
  const s = side > 0 ? 'R' : 'L';
  const U = k.g('uniform');
  const V = k.g('vest');
  const G = k.g('gear');
  const th = rest.idx(`thigh${s}`);
  const sh = rest.idx(`shin${s}`);
  const kn = rest.idx(`knee${s}`);
  const ft = rest.idx(`foot${s}`);
  const m = rest.at(`thigh${s}`, 0, 0, 0, 0, 0, 0, side, 1, 1);
  const w = jointY(th, kn, sh, 0.48, 0.075);
  const seed = side * 2.7 + 0.4;
  const web = k.tone(0.6);
  const poly = k.paint(PAINT.poly, 1.15);
  // straps press the cloth flat
  const cinch = side > 0 ? [-0.125, -0.21, -0.362, -0.482] : [-0.362, -0.482];
  cloth(k, m, TROUSER, { seam: Math.PI, nu: hi ? 14 : 8, rows: hi ? 0.76 : 0.3, cap0: true, weight: w }, (p, y) => {
          let c = 1;
          for (const q of cinch) c *= 1 - gauss((y - q) / 0.024);
          const back = smooth(0.2, -0.9, Math.sin(p));
          return -0.004 * (1 - c) + c * (
            0.0045 * slack(p, y, seed) +
            0.015 * bunch(p, y, -0.5, -0.335, 0.044, seed) * (0.25 + 0.75 * back) +
            0.017 * bunch(p, y, -0.688, -0.575, 0.036, seed + 1) +
            // pull lines from the groin, thigh and calf
            0.013 * crease(p, y, -0.03, Math.PI * 0.75, 1.1, 0.018, 0.045) +
            0.012 * crease(p, y, -0.1, Math.PI * 0.8, 1.1, 0.018, 0.05) +
            0.01 * crease(p, y, -0.19, 0.6, 1.1, 0.018, -0.045) +
            0.01 * crease(p, y, -0.28, 2.4, 1.1, 0.016, 0.04) +
            0.009 * crease(p, y, -0.545, -0.4, 1.3, 0.016, 0.04) +
            0.007 * crease(p, y, -0.24, BACK, 1.1, 0.016, 0.03)
          );
  });

  // ---------------------------------------------------------------- knee pad (rides on the half-angle bone)
  const kf = rest.at(`knee${s}`, 0, 0.002, 0.074);
  if (hi) V.shell(kf, { R: 0.077, hw: 0.068, hh: 0.092, t: 0.016, dome: 0.003, n: 2.8 }, 14, [0.86], { bone: kn, color: k.tone(0.62) });
  G.shell(under(kf, tr(0, -0.004, hi ? 0.012 : 0.004)), { R: 0.08, hw: 0.05, hh: 0.067, t: 0.013, dome: 0.011, n: 3 }, hi ? 16 : 8, hi ? [0, 0.5, 0.85] : [0], { bone: kn, color: poly });
  if (hi) {
    for (const y of [-0.028, 0, 0.028]) G.strap(kf, [-0.03, -0.015, 0, 0.015, 0.03].map((x) => [x, y - 0.004, 0.0345 - x * x * 7.5 - y * y * 2.4, x * 10, 0, 1] as const), 0.011, 0.0028, { bone: kn, color: k.paint(PAINT.rubber) });
    V.strap(m, around(TROUSER, -0.55 - Math.PI, 0.55, 12, (p) => -0.362 - 0.006 * Math.sin(p), 0.002), 0.026, 0.0025, { weight: w, color: web, ends: false });
    V.strap(m, around(TROUSER, -0.55 - Math.PI, 0.55, 12, (p) => -0.482 + 0.006 * Math.sin(p), 0.002), 0.026, 0.0025, { weight: w, color: web, ends: false });
    G.bit(under(m, tr(0.082, -0.362, 0.012, 0, 1.35, 0)), 0.024, 0.03, 0.007, { bone: th, color: poly });
  }

  // ---------------------------------------------------------------- thigh: holster (right), cargo pockets
  const out = (y: number, off: number, ry = 0): ReturnType<typeof tr> => under(m, tr(ringPoint(TROUSER, 0, y)[0] + off, y, 0, 0, FRONT + ry, 0));
  if (side > 0) {
    const h = out(-0.165, 0.002);
    G.shell(h, { R: 0.12, hw: 0.056, hh: 0.092, t: 0.008, n: 4 }, hi ? 16 : 8, hi ? [0.9] : [], { bone: th, cap0: true, color: k.paint(PAINT.poly) });
    G.softBox(under(h, tr(-0.004, -0.012, 0.022)), 0.05, 0.15, 0.03, 0.007, { bone: th, sink: 0, tx: 1.25, color: k.paint(k.vest, 0.6) });
    // pistol: slide rear and grip above the holster mouth
    G.softBox(under(h, tr(-0.002, 0.078, 0.022)), 0.034, 0.05, 0.025, 0.004, { bone: th, color: k.paint(PAINT.steel) });
    G.softBox(under(h, tr(0.04, 0.052, 0.022, 0, 0, -0.32)), 0.082, 0.036, 0.026, 0.007, { bone: th, color: k.paint(PAINT.rubber) });
    if (hi) {
      G.bit(under(h, tr(-0.004, 0.032, 0.04)), 0.046, 0.022, 0.006, { bone: th, color: k.paint(PAINT.poly) });
      k.g('metal').bit(under(h, tr(-0.004, 0.032, 0.0435)), 0.009, 0.009, 0.003, { bone: th });
      for (const y of [-0.125, -0.21]) {
        V.strap(m, around(TROUSER, 0.5, Math.PI * 2 - 0.5, 12, y, 0.002), 0.028, 0.0025, { bone: th, color: web, ends: false });
        G.bit(under(m, tr(0.074, y, 0.066, 0, 0.75, 0)), 0.034, 0.034, 0.008, { bone: th, color: poly });
      }
      // hanger to the belt
      V.strap(m, [[0.1, -0.075, 0.0, 1, 0, 0], [0.099, -0.02, 0.0, 1, 0, 0], [0.095, 0.045, 0, 1, 0.1, 0], [0.086, 0.09, 0, 1, 0.1, 0]], 0.034, 0.003, { bone: th, color: web });
    }
  }
  if (hi) {
    // cargo pocket: bellows, flap, button
    const c = side > 0 ? out(-0.31, -0.006) : out(-0.215, -0.006);
    const cut = side > 0 ? 0.62 : 1;
    U.softBox(under(c, tr(0.006, 0, 0.009)), 0.12, 0.155 * cut, 0.026, 0.01, { bone: th, sink: 0.03, puff: 0.4 });
    U.softBox(under(c, tr(0.006, 0.058 * cut, 0.013)), 0.126, 0.045, 0.026, 0.008, { bone: th, sink: 0.03, puff: 0.3, color: k.tone(0.93) });
    if (side < 0) V.strap(under(c, tr()), [[0.006, 0.05, 0.027, 0, 0, 1], [0.006, 0.03, 0.028, 0, 0, 1], [0.006, 0.014, 0.0255, 0, 0, 1]], 0.02, 0.0015, { bone: th, color: web });
    if (side < 0) {
      // chem light and tape on the thigh
      G.cyl(under(m, tr(0.052, -0.1, 0.09, 0.1, 0, 0.12)), 0.013, 0.013, 0.09, 8, { bone: th, color: toColor(k.paint(PAINT.polyGrey)) });
      V.strap(under(m, tr(0.052, -0.1, 0.09, 0.1, 0, 0.12)), [[-0.009, 0.02, 0, -1, 0, 0.2], [0, 0.02, 0.008, 0, 0, 1], [0.009, 0.02, 0, 1, 0, 0.2]], 0.012, 0.0015, { bone: th, color: web });
    }
  } else if (side < 0) U.box(out(-0.215, 0.008), 0.12, 0.15, 0.024, { bone: th });

  // ---------------------------------------------------------------- boots
  const f = rest.at(`foot${s}`, 0, -0.08, 0, 0, 0, 0, side, 1, 1);
  const leather = k.paint(PAINT.boot);
  const soft = k.paint(PAINT.bootDark);
  const ankle = blendY(ft, sh, 0.075, 0.16);
  G.tube(f, hi ? SHAFT : [SHAFT[1]!, SHAFT[3]!, SHAFT[5]!], { nu: hi ? 9 : 7, weight: ankle, tint: (_p, y) => (y > 0.2 ? soft : leather), disp: hi ? (p, y) => 0.0028 * bunch(p, y, 0.09, 0.17, 0.028, seed) : undefined });
  const zs = hi ? UPPER : [UPPER[1]!, UPPER[3]!, UPPER[6]!, UPPER[8]!];
  const nu = hi ? 9 : 7;
  G.grid(
    f,
    Array.from({ length: nu + 1 }, (_, i) => i / nu),
    zs.map((_, i) => i),
    (u, v) => {
      const [z, hw, top] = zs[v] as readonly [number, number, number];
      const phi = BACK + u * Math.PI * 2;
      const c = Math.cos(phi);
      const n = Math.sin(phi);
      const h = (top - 0.016) / 2;
      const r = Math.pow(Math.pow(Math.abs(c), 2.6) + Math.pow(Math.abs(n), 2.6), -1 / 2.6);
      // the instep narrows towards the laces, the big-toe side is fuller
      const y = 0.016 + h + r * n * h;
      const k1 = n > 0 ? 1 - 0.3 * n * smooth(0.13, 0.05, z) : 1;
      return [r * c * hw * k1 - 0.004 * smooth(0.05, 0.15, z), y, z] as P3;
    },
    { closed: true, cap0: true, cap1: true, bone: ft, color: (_u, v) => ((zs[v] as readonly [number, number, number])[0] > 0.115 ? k.paint(PAINT.boot, 0.72) : leather) },
  );
  // sole: outline tube with a heel, an arch and lugs
  const rows: readonly (readonly [number, number])[] = hi ? [[0, 0.96], [0.004, 1], [0.02, 1.01], [0.027, 0.93]] : [[0, 1], [0.024, 0.98]];
  const sn = hi ? 18 : 10;
  G.grid(
    f,
    Array.from({ length: sn + 1 }, (_, i) => i / sn),
    rows.map((_, i) => i),
    (u, v) => {
      const [y, e] = rows[v] as readonly [number, number];
      const a = u * Math.PI * 2;
      const c = Math.cos(a);
      const n = Math.sin(a);
      const r = Math.pow(Math.pow(Math.abs(c), 2.8) + Math.pow(Math.abs(n), 2.8), -1 / 2.8);
      const z = 0.059 + r * n * 0.133 * (0.98 + 0.02 * e);
      const ball = 1 - 0.24 * smooth(0.09, -0.02, z) + 0.06 * gauss((z + 0.045) / 0.03);
      const lug = v < 2 && hi && Math.round(u * sn) % 2 ? 0.965 : 1;
      const arch = v < 2 ? 0.009 * smooth(-0.028, -0.012, z) * smooth(0.055, 0.035, z) : 0;
      return [r * c * 0.054 * ball * e * lug - 0.004 * smooth(0.05, 0.15, z), y + arch, z];
    },
    { closed: true, cap0: true, cap1: true, bone: ft, color: (_u, v) => k.paint(PAINT.rubber, hi && v >= 2 ? 1.5 : 0.95) },
  );
  if (hi) {
    // laces, eyelet row, tongue, toe seam, pull tab
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const y = i < 3 ? 0.098 + i * 0.006 : 0.12 + (i - 3) * 0.028;
      const z = i < 3 ? 0.066 - i * 0.012 : 0.0555 - (i - 3) * 0.002;
      const ny = i < 3 ? 1 : 0.25;
      const d = i % 2 ? 0.005 : -0.005;
      G.strap(f, [[-0.021, y - d - 0.004, z - 0.008, -0.5, ny, 1], [0, y + 0.002, z + 0.001, 0, ny, 1], [0.021, y + d - 0.004, z - 0.008, 0.5, ny, 1]], 0.0055, 0.0032, { weight: ankle, color: k.paint(PAINT.rubber, 1.6 - t * 0.2), ends: false });
      if (i > 2) for (const x of [-0.0225, 0.0225]) k.g('metal').bit(under(f, tr(x, y - 0.003, z - 0.01)), 0.006, 0.007, 0.005, { weight: ankle, color: k.tone(0.7) });
    }
    G.strap(f, [-0.043, -0.03, 0, 0.03, 0.04].map((x) => [x - 0.003, 0.0705 - 14 * x * x, 0.1175 - 5 * x * x, x * 14, 1, 0.3] as const), 0.004, 0.0018, { bone: ft, color: soft, ends: false });
    G.strap(f, [[0, 0.232, -0.06, 0, 0.2, -1], [0, 0.19, -0.0615, 0, 0, -1], [0, 0.12, -0.057, 0, 0, -1], [0, 0.05, -0.0675, 0, 0, -1]], 0.02, 0.0025, { weight: ankle, color: soft });
  }
}

// ====================================================================== assembly

export interface SoldierPart {
  key: AvatarMatKey;
  data: SkinData;
  /** Modelled in the A-pose of the Blender skeleton. */
  bound?: boolean;
}

const REST = new RestPose(SOLDIER_BONES);
const cache = new Map<string, SoldierPart[]>();
/** Two levels of detail of every player in a full match, and some spare. */
const CACHE_MAX = 32;

/** Every body part of a look, per material (≤ 9 parts at LOD 0, 2 at LOD 1). Results are cached on the CPU. */
export function buildSoldierParts(assets: AssetManager, look: ResolvedLook, lod: 0 | 1): SoldierPart[] {
  const cheap = useCheapMaterials(assets.graphics);
  const baked = bakedSoldier(assets, BONE_NAMES);
  const key = `${baked ? 'b' : 'p'}${lod}|${cheap ? 1 : 0}|${look.helmet}|${look.mask}|${look.uniform}|${look.vest}|${lod || baked ? `${look.accent}|${look.skin}|${look.gloves}` : look.gloves}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const sb = new SkinBatches<AvatarMatKey>(TILE);
  const k = makeKit(sb, REST, look, lod === 0, cheap, true);
  if (baked) {
    buildHead(k, { face: false, tactical: false });
  } else {
    buildTorso(k);
    buildHead(k);
    for (const side of [1, -1] as const) {
      buildArm(k, side);
      buildLeg(k, side);
    }
  }
  const paints: Partial<Record<AvatarMatKey, RGB>> = { uniform: linearPaint(look.uniform), vest: linearPaint(look.vest, 'vest'), gloves: linearPaint(look.gloves, 'gloves'), accent: linearPaint(look.accent) };
  const specs: BakeSpec[] = [];
  for (const [id, geo] of sb.map) if (!geo.isEmpty()) specs.push({ geo, occlude: id !== 'rel' && id !== 'lens', paint: paints[id] ?? null, absolute: id === 'gear' });
  const arm = new Set(['upperArm', 'foreArm', 'hand', 'elbow'].flatMap((b) => [REST.idx(`${b}L`), REST.idx(`${b}R`)]));
  if (specs.length) bakeShading(specs, (b) => (arm.has(b) ? 1 : 0), 2, cheap);
  if (lod) mergeFar(sb, paints, look, cheap);
  const out: SoldierPart[] = baked ? baked.parts(look, lod).map((p) => ({ ...p, bound: true })) : [];
  for (const [id, geo] of sb.map) if (!geo.isEmpty()) out.push({ key: id, data: freeze(geo) });
  cache.set(key, out);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  return out;
}

/** LOD 1: cloth, gear, skin and gloves in one batch, their paint baked into the vertices. */
function mergeFar(sb: SkinBatches<AvatarMatKey>, paints: Partial<Record<AvatarMatKey, RGB>>, look: ResolvedLook, cheap: boolean): void {
  const far = sb.get('far');
  for (const id of ['uniform', 'vest', 'gear', 'skin', 'gloves', 'accent', 'lens', 'metal'] as const) {
    const g = sb.map.get(id);
    if (!g) continue;
    const c: RGB = id === 'gear' ? [1, 1, 1] : id === 'lens' ? [0.05, 0.046, 0.04] : id === 'metal' ? PAINT.steel : (paints[id] ?? skinPaint(look.skin));
    const p = id === 'gear' ? c : paintVertex(c, cheap);
    for (let i = 0; i < g.col.length; i += 4) {
      g.col[i] = g.col[i]! * p[0];
      g.col[i + 1] = g.col[i + 1]! * p[1];
      g.col[i + 2] = g.col[i + 2]! * p[2];
    }
    if (id === 'skin') for (let i = 0; i < g.uv.length; i++) g.uv[i] = g.uv[i]! * 3;
    for (const v of g.bone2) far.bone2.push(v);
    for (const v of g.w2) far.w2.push(v);
    far.append(g);
    sb.map.delete(id);
  }
}

/** Conservative pose bounds in avatar-root space (covers stand, crouch, prone, slide, death). */
export const SOLDIER_BOUNDS = {
  min: { x: -1.2, y: -0.2, z: -2.0 },
  max: { x: 1.2, y: 2.1, z: 1.4 },
};
