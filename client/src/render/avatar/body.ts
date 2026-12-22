/**
 * Soldier body: bone layout (matches shared/src/sim/hitbox.ts: 1.8 m standing, eyes 1.62) and the
 * procedural geometry of every cosmetic variant, merged per material into skinned batches.
 */
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { BoneSpec, Rig } from './rig';
import { SkinBatches } from './rig';
import { addHand } from './hands';
import { tr, under, type GeoBatch } from '../geo';
import type { AvatarMaterials, ResolvedLook } from './amat';
import type { AssetManager } from '../../engine/assets';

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
];

export const UPPER_ARM_LEN = 0.29;
export const FORE_ARM_LEN = 0.26;
export const THIGH_LEN = 0.42;
export const SHIN_LEN = 0.4;

/**
 * Builds every body part into per-material skinned batches.
 * Draw calls = number of distinct materials used (≤ 8).
 */
export function buildSoldierBatches(rig: Rig, assets: AssetManager, mats: AvatarMaterials, look: ResolvedLook, lod: 0 | 1): SkinBatches {
  const sb = new SkinBatches((m) => assets.uvScaleOf(m.name));
  const U = sb.get('uniform', mats.uniform);
  const V = sb.get('vest', mats.vest);
  const G = sb.get('gear', mats.gear);
  const S = sb.get('skin', mats.skin);
  const H = sb.get('gloves', mats.gloves);
  const A = sb.get('accent', mats.accent);
  const R = sb.get('rel', mats.rel);
  const needsLens = look.mask === 'visor' || look.mask === 'goggles' || look.helmet === 'heavy';
  const L = needsLens ? sb.get('lens', mats.lens) : null;
  const seg = lod ? 6 : 10;
  const tess = lod ? 8 : 14;
  const b = (name: string): { bone: number } => ({ bone: rig.idx(name) });
  const at = (name: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): Matrix => rig.at(name, x, y, z, rx, ry, rz, sx, sy, sz);
  const ell = (g: GeoBatch, bone: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): void => {
    g.ellipsoid(at(bone, x, y, z, rx, ry, rz), sx, sy, sz, seg, b(bone));
  };
  const box = (g: GeoBatch, bone: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): void => {
    g.box(at(bone, x, y, z, rx, ry, rz), sx, sy, sz, b(bone));
  };
  const cyl = (g: GeoBatch, bone: string, x: number, y: number, z: number, d0: number, d1: number, h: number, rx = 0, ry = 0, rz = 0, sz = 1): void => {
    g.cyl(at(bone, x, y, z, rx, ry, rz, 1, 1, sz), d1, d0, h, tess, b(bone));
  };
  const cap = (g: GeoBatch, bone: string, x: number, y: number, z: number, r: number, h: number, sx = 1, sz = 1): void => {
    g.capsule(at(bone, x, y, z, 0, 0, 0, sx, 1, sz), r, h, b(bone), lod ? 6 : 10);
  };

  // ------------------------------------------------------------ pelvis / hips
  ell(U, 'pelvis', 0, -0.02, 0, 0.35, 0.2, 0.235);
  ell(U, 'pelvis', 0, -0.085, 0.012, 0.24, 0.14, 0.19);
  cyl(G, 'pelvis', 0, 0.045, 0, 0.375, 0.375, 0.05, 0, 0, 0, 0.7);
  box(G, 'pelvis', 0, 0.045, 0.13, 0.05, 0.035, 0.012);
  if (!lod) {
    box(V, 'pelvis', -0.15, 0.0, 0.06, 0.05, 0.08, 0.07, 0, 0.5, 0);
    box(V, 'pelvis', 0.0, -0.01, -0.14, 0.14, 0.1, 0.05);
    box(G, 'pelvis', 0.15, 0.01, -0.06, 0.05, 0.07, 0.07, 0, -0.4, 0);
  }

  // ------------------------------------------------------------ spine / abdomen
  ell(U, 'spine', 0, 0.06, 0, 0.33, 0.25, 0.22);
  cyl(V, 'spine', 0, 0.1, 0, 0.36, 0.37, 0.11, 0, 0, 0, 0.72);

  // ------------------------------------------------------------ chest + plate carrier
  ell(U, 'chest', 0, 0.08, -0.005, 0.4, 0.34, 0.245);
  ell(U, 'chest', 0.175, 0.17, 0, 0.14, 0.12, 0.14);
  ell(U, 'chest', -0.175, 0.17, 0, 0.14, 0.12, 0.14);
  box(V, 'chest', 0, 0.05, 0.105, 0.31, 0.3, 0.07, -0.05, 0, 0);
  box(V, 'chest', 0, 0.07, -0.105, 0.31, 0.32, 0.07, 0.04, 0, 0);
  // shoulder straps + collar
  box(V, 'chest', 0.11, 0.205, 0.0, 0.075, 0.035, 0.23);
  box(V, 'chest', -0.11, 0.205, 0.0, 0.075, 0.035, 0.23);
  cyl(U, 'chest', 0, 0.22, 0.0, 0.16, 0.14, 0.05, 0, 0, 0, 0.9);
  // mag pouches + admin pouch
  for (const x of [-0.09, 0, 0.09]) {
    box(V, 'chest', x, -0.04, 0.155, 0.075, 0.1, 0.045);
    if (!lod) box(G, 'chest', x, 0.012, 0.165, 0.077, 0.018, 0.05);
  }
  if (!lod) {
    box(A, 'chest', -0.07, 0.13, 0.145, 0.07, 0.045, 0.012);
    // radio + antenna on the back
    box(G, 'chest', -0.09, 0.02, -0.16, 0.08, 0.14, 0.05);
    cyl(G, 'chest', -0.11, 0.2, -0.165, 0.008, 0.006, 0.22);
    // hydration / back panel details
    box(V, 'chest', 0.06, 0.02, -0.15, 0.12, 0.16, 0.035);
    // side cummerbund pouches
    box(V, 'chest', 0.19, -0.04, 0.0, 0.04, 0.1, 0.12);
    box(V, 'chest', -0.19, -0.04, 0.0, 0.04, 0.1, 0.12);
  }
  // relation strips: back plate + shoulder straps (readable from distance)
  box(R, 'chest', 0, 0.17, -0.142, 0.2, 0.022, 0.006);
  box(R, 'chest', 0.11, 0.225, -0.03, 0.06, 0.006, 0.08);
  box(R, 'chest', -0.11, 0.225, -0.03, 0.06, 0.006, 0.08);

  // ------------------------------------------------------------ neck + head
  const balaclava = look.mask === 'balaclava';
  const hood = look.helmet === 'hood';
  cyl(balaclava || hood ? U : S, 'neck', 0, 0.03, 0.005, 0.11, 0.115, 0.1);
  const faceMat = balaclava ? U : S;
  // skull + jaw + features
  ell(faceMat, 'head', 0, 0.1, 0.0, 0.19, 0.225, 0.215);
  ell(faceMat, 'head', 0, 0.035, 0.035, 0.155, 0.11, 0.16);
  if (!lod) {
    box(S, 'head', 0, 0.095, 0.104, 0.022, 0.045, 0.03, -0.25, 0, 0);
    ell(S, 'head', 0.094, 0.1, -0.005, 0.025, 0.05, 0.04);
    ell(S, 'head', -0.094, 0.1, -0.005, 0.025, 0.05, 0.04);
    // brow + eyes
    box(S, 'head', 0, 0.128, 0.093, 0.13, 0.016, 0.02);
    ell(G, 'head', 0.035, 0.112, 0.094, 0.022, 0.012, 0.01);
    ell(G, 'head', -0.035, 0.112, 0.094, 0.022, 0.012, 0.01);
  }
  if (balaclava) {
    // eye band in skin colour
    box(S, 'head', 0, 0.113, 0.095, 0.12, 0.03, 0.02);
  }

  // helmet / headgear
  switch (look.helmet) {
    case 'none':
      // short hair cap
      U.sphere(under(at('head', 0, 0.12, -0.006), Matrix.Scaling(0.2, 0.19, 0.22)), 1, seg, b('head'), 0.5);
      break;
    case 'cap':
      V.sphere(under(at('head', 0, 0.135, -0.004), Matrix.Scaling(0.21, 0.2, 0.225)), 1, seg, b('head'), 0.5);
      box(V, 'head', 0, 0.14, 0.135, 0.15, 0.008, 0.09, -0.12, 0, 0);
      box(A, 'head', 0, 0.2, 0.08, 0.06, 0.03, 0.01, -0.5, 0, 0);
      break;
    case 'tactical':
    case 'heavy': {
      const heavy = look.helmet === 'heavy';
      V.sphere(under(at('head', 0, 0.115, -0.008), Matrix.Scaling(heavy ? 0.265 : 0.25, heavy ? 0.25 : 0.235, heavy ? 0.28 : 0.265)), 1, seg + 2, b('head'), 0.52);
      // rim + side rails + NVG mount + rear counterweight
      cyl(V, 'head', 0, 0.112, -0.008, heavy ? 0.262 : 0.248, heavy ? 0.266 : 0.252, 0.018, 0, 0, 0, 1.08);
      box(G, 'head', 0.122, 0.13, -0.01, 0.012, 0.022, 0.12);
      box(G, 'head', -0.122, 0.13, -0.01, 0.012, 0.022, 0.12);
      box(G, 'head', 0, 0.16, 0.12, 0.05, 0.04, 0.03, -0.3, 0, 0);
      if (!lod) {
        box(G, 'head', 0, 0.16, -0.125, 0.08, 0.05, 0.03, 0.3, 0, 0);
        box(A, 'head', 0, 0.23, -0.06, 0.07, 0.045, 0.01, 0.9, 0, 0);
      }
      box(R, 'head', 0, 0.237, -0.01, 0.025, 0.006, 0.14);
      if (heavy) {
        // ear protection + mandible guard + face shield hinge
        cyl(G, 'head', 0.118, 0.085, 0.0, 0.075, 0.075, 0.03, 0, 0, Math.PI / 2);
        cyl(G, 'head', -0.118, 0.085, 0.0, 0.075, 0.075, 0.03, 0, 0, Math.PI / 2);
        box(V, 'head', 0, 0.02, 0.1, 0.17, 0.05, 0.05, 0.2, 0, 0);
        if (L) L.sphere(under(at('head', 0, 0.105, 0.03), Matrix.Scaling(0.215, 0.11, 0.2)), 1, seg, b('head'), 0.5);
      }
      break;
    }
    case 'hood': {
      U.sphere(under(at('head', 0, 0.11, -0.03), Matrix.Scaling(0.25, 0.26, 0.27)), 1, seg + 2, b('head'), 1);
      box(U, 'head', 0, 0.0, -0.06, 0.2, 0.12, 0.16);
      box(R, 'head', 0, 0.2, -0.1, 0.03, 0.006, 0.1, 0.7, 0, 0);
      break;
    }
  }
  // masks
  switch (look.mask) {
    case 'respirator':
      ell(G, 'head', 0, 0.055, 0.095, 0.12, 0.09, 0.08);
      cyl(G, 'head', 0.06, 0.04, 0.12, 0.05, 0.05, 0.04, Math.PI / 2, 0.6, 0);
      cyl(G, 'head', -0.06, 0.04, 0.12, 0.05, 0.05, 0.04, Math.PI / 2, -0.6, 0);
      if (!lod) cyl(A, 'head', 0, 0.035, 0.14, 0.035, 0.035, 0.02, Math.PI / 2, 0, 0);
      break;
    case 'visor':
      if (L) L.sphere(under(at('head', 0, 0.095, 0.035), Matrix.Scaling(0.21, 0.15, 0.195)), 1, seg, b('head'), 0.5);
      box(G, 'head', 0, 0.172, 0.085, 0.17, 0.018, 0.04, -0.3, 0, 0);
      break;
    case 'goggles':
      box(G, 'head', 0, 0.115, 0.0, 0.205, 0.03, 0.2);
      if (L) {
        L.ellipsoid(at('head', 0.038, 0.117, 0.1), 0.06, 0.04, 0.03, seg, b('head'));
        L.ellipsoid(at('head', -0.038, 0.117, 0.1), 0.06, 0.04, 0.03, seg, b('head'));
      }
      box(G, 'head', 0, 0.117, 0.095, 0.16, 0.046, 0.022);
      break;
    case 'balaclava':
    case 'none':
      break;
  }

  // ------------------------------------------------------------ arms
  for (const side of [1, -1] as const) {
    const sfx = side > 0 ? 'R' : 'L';
    const ua = `upperArm${sfx}`;
    const fa = `foreArm${sfx}`;
    const hn = `hand${sfx}`;
    cap(U, ua, 0, -0.14, 0, 0.056, 0.32);
    ell(U, ua, side * 0.012, -0.02, 0, 0.13, 0.12, 0.13);
    box(A, ua, side * 0.056, -0.08, 0.0, 0.012, 0.065, 0.055);
    cyl(R, ua, 0, -0.125, 0, 0.12, 0.12, 0.022);
    cap(U, fa, 0, -0.12, 0.0, 0.046, 0.27);
    cyl(U, fa, 0, -0.03, 0, 0.1, 0.1, 0.04);
    ell(G, fa, 0, -0.01, -0.035, 0.075, 0.08, 0.05);
    if (!lod && side < 0) cyl(G, fa, 0, -0.22, 0, 0.096, 0.096, 0.022);
    addHand(H, lod ? null : G, U, rig.frame(hn), side, { curl: side > 0 ? 1.0 : 0.75, lod, bone: rig.idx(hn) });
  }

  // ------------------------------------------------------------ legs
  for (const side of [1, -1] as const) {
    const sfx = side > 0 ? 'R' : 'L';
    const th = `thigh${sfx}`;
    const sh = `shin${sfx}`;
    const ft = `foot${sfx}`;
    cap(U, th, 0, -0.2, 0.005, 0.08, 0.47);
    if (!lod) box(U, th, side * 0.078, -0.24, 0.02, 0.025, 0.12, 0.1);
    if (side > 0) {
      // drop-leg holster / thigh rig
      box(V, th, 0.085, -0.17, -0.005, 0.04, 0.16, 0.11);
      box(G, th, 0.1, -0.13, 0.0, 0.025, 0.07, 0.06);
      box(G, th, 0.0, -0.08, 0.0, 0.17, 0.02, 0.17);
    } else if (!lod) {
      box(V, th, -0.08, -0.22, 0.03, 0.03, 0.1, 0.09);
    }
    cap(U, sh, 0, -0.19, 0.0, 0.059, 0.42);
    ell(G, sh, 0, 0.0, 0.058, 0.1, 0.12, 0.055);
    cyl(G, sh, 0, -0.33, 0, 0.12, 0.13, 0.09);
    // boots
    cyl(G, ft, 0, -0.015, -0.005, 0.105, 0.115, 0.08);
    box(G, ft, 0, -0.045, 0.05, 0.1, 0.06, 0.22);
    ell(G, ft, 0, -0.042, 0.15, 0.1, 0.07, 0.08);
    box(G, ft, 0, -0.072, 0.045, 0.108, 0.016, 0.265);
  }
  return sb;
}

/** Conservative pose bounds in avatar-root space (covers stand, crouch, prone, slide, death). */
export const SOLDIER_BOUNDS = {
  min: { x: -1.2, y: -0.2, z: -2.0 },
  max: { x: 1.2, y: 2.1, z: 1.4 },
};

export { tr };
