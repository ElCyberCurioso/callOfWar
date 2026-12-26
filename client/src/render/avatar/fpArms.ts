/**
 * First-person arms: combat-shirt sleeves with real folds, seams and a hook-and-loop cuff, wrist computer,
 * forearm patch, and the detailed gloves of hands.ts. One skinned part per material (5 draw calls).
 */
import { tr, under } from '../geo';
import { useCheapMaterials } from '../../engine/graphicsSettings';
import type { AssetManager } from '../../engine/assets';
import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import { SLEEVE_TILE, TILE, linearPaint, type AvatarMatKey, type ResolvedLook } from './amat';
import { bunch, crease, foldTone, gauss, slack } from './cloth';
import { addHand } from './hands';
import { FP_HAND_BONES, handWeight, type FpHandBone, type HandWeight } from './fpHand';
import { PAINT, makeKit } from './kit';
import { SkinBatches, freeze, type Rig, type SkinData } from './rig';
import { around, smooth, type RGB, type Ring } from './skinGeo';

const FRONT = Math.PI / 2;

/** Cross-sections in fractions: upper arm (elbow at -ua), forearm down to the wrist (at -ua - fa). */
function sleeve(ua: number, fa: number): Ring[] {
  const e = -ua;
  const w = -ua - fa;
  return [
    { y: 0.05, a: 0.02, b: 0.02 },
    { y: 0.035, a: 0.045, b: 0.046 },
    { y: 0, a: 0.058, b: 0.06, div: 3 },
    { y: e * 0.5, a: 0.057, b: 0.06, div: 5 },
    { y: e + 0.07, a: 0.054, b: 0.057, div: 9 },
    { y: e, a: 0.054, b: 0.057, div: 9 },
    { y: e - 0.07, a: 0.055, b: 0.054, div: 8 },
    { y: e - 0.16, a: 0.051, b: 0.05, div: 8 },
    { y: e - 0.25, a: 0.0455, b: 0.0465, div: 14 },
    { y: w + 0.058, a: 0.0405, b: 0.0435, div: 2 },
    { y: w + 0.05, a: 0.0385, b: 0.042, div: 1 },
    { y: w + 0.047, a: 0.0405, b: 0.044, div: 3 },
    { y: w + 0.02, a: 0.0395, b: 0.043, div: 1 },
    { y: w + 0.0165, a: 0.0375, b: 0.041, div: 1 },
    { y: w + 0.022, a: 0.031, b: 0.034 },
  ];
}

/** Undersleeve: a ball at the wrist joint, so a bent wrist never shows the inside of the glove or the cuff. */
const BALL = { r: 0.0288, nu: 14, nv: 9 };
const BALL_VERTS = (BALL.nu + 1) * (BALL.nv + 1);

/**
 * Arms made in Blender (tools/blender/arms.py). They hang straight in the bind pose, so the weights follow from the
 * height: upper arm, forearm and, for the glove, hand. The left one also gets its fingers, if the skeleton has them.
 */
function bakedArms(assets: AssetManager, rest: Rig, ua: number, fa: number, look: ResolvedLook): SkinData | null {
  const doc = assets.model('arms');
  if (!doc) return null;
  const sep = Number(doc.extras.sep);
  const paints: Record<string, RGB> = { uniform: linearPaint(look.uniform), gloves: linearPaint(look.gloves, 'gloves'), accent: linearPaint(look.accent) };
  const prims = ['manga', 'mano'].flatMap((g) => (doc.meshes.get(g)?.prims ?? []).map((p) => ({ p, hand: g === 'mano' })));
  const baked = prims.reduce((s, { p }) => s + p.positions.length / 3, 0);
  const n = baked + 2 * BALL_VERTS;
  const d: SkinData = {
    positions: new Float32Array(n * 3),
    normals: new Float32Array(n * 3),
    uvs: new Float32Array(n * 2),
    colors: new Float32Array(n * 4).fill(1),
    indices: new Uint32Array(prims.reduce((s, { p }) => s + p.indices.length, 0) + 2 * BALL.nu * BALL.nv * 6),
    bones: new Float32Array(n * 4),
    weights: new Float32Array(n * 4),
  };
  const arm = (s: 'R' | 'L'): { m: Matrix; up: number; fore: number; hand: number } => ({
    m: rest.at(`upperArm${s}`, 0, 0, 0),
    up: rest.idx(`upperArm${s}`),
    fore: rest.idx(`foreArm${s}`),
    hand: rest.idx(`hand${s}`),
  });
  const R = arm('R');
  const L = arm('L');
  const joints = rest.has('thumbL1') ? new Map<FpHandBone, number>((['handL', ...FP_HAND_BONES.map((b) => b.name)] as FpHandBone[]).map((b) => [b, rest.idx(b)])) : null;
  const hw: HandWeight = { a: 'handL', b: 'handL', w: 0 };
  let v = 0;
  let ix = 0;
  for (const { p, hand } of prims) {
    const c = paints[p.material] ?? [1, 1, 1];
    d.normals.set(p.normals, v * 3);
    d.uvs.set(p.uvs, v * 2);
    for (let i = 0; i < p.indices.length; i++) d.indices[ix + i] = (p.indices[i] as number) + v;
    ix += p.indices.length;
    for (let i = 0; i < p.positions.length / 3; i++, v++) {
      const x = p.positions[i * 3] as number;
      const y = p.positions[i * 3 + 1] as number;
      const a = x > 0 ? R : L;
      d.positions[v * 3] = x - (x > 0 ? sep : -sep) + (a.m.m[12] as number);
      d.positions[v * 3 + 1] = y + (a.m.m[13] as number);
      d.positions[v * 3 + 2] = (p.positions[i * 3 + 2] as number) + (a.m.m[14] as number);
      for (let q = 0; q < 3; q++) d.colors[v * 4 + q] = (c[q] as number) * (p.colors?.[i * 3 + q] ?? 1);
      const far = hand ? smooth(-ua - fa + 0.03, -ua - fa - 0.012, y) : smooth(-ua + 0.065, -ua - 0.065, y);
      d.bones[v * 4] = hand ? a.fore : a.up;
      d.bones[v * 4 + 1] = hand ? a.hand : a.fore;
      d.weights[v * 4] = 1 - far;
      d.weights[v * 4 + 1] = far;
      if (!hand || !joints || x > 0 || far < 1) continue;
      handWeight(x + sep, y + ua + fa, p.positions[i * 3 + 2] as number, hw);
      if (hw.w <= 0 && hw.a === 'handL') continue;
      d.bones[v * 4] = joints.get(hw.a) as number;
      d.bones[v * 4 + 1] = joints.get(hw.b) as number;
      d.weights[v * 4] = 1 - hw.w;
      d.weights[v * 4 + 1] = hw.w;
    }
  }
  // plain cloth: a few texels from the outermost point of the glove (what lies under another layer is baked black)
  const cloth = prims.find(({ p, hand }) => hand && p.material === 'gloves')?.p ?? prims[0]?.p;
  let at = 0;
  let best = -Infinity;
  for (let i = 0; cloth && i < cloth.positions.length / 3; i++) {
    const x = Math.abs(cloth.positions[i * 3] as number) - sep;
    const score = Math.hypot(x, cloth.positions[i * 3 + 2] as number) - 4 * Math.abs((cloth.positions[i * 3 + 1] as number) + ua + fa + 0.05);
    if (score > best) [best, at] = [score, i];
  }
  const gloves = paints.gloves as RGB;
  for (const a of [R, L]) {
    const v0 = v;
    for (let j = 0; j <= BALL.nv; j++) {
      for (let i = 0; i <= BALL.nu; i++, v++) {
        const lat = (j / BALL.nv) * Math.PI;
        const lon = (i / BALL.nu) * Math.PI * 2;
        const q = [Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon)] as const;
        for (let c = 0; c < 3; c++) {
          d.normals[v * 3 + c] = q[c] as number;
          d.positions[v * 3 + c] = (q[c] as number) * BALL.r + (a.m.m[12 + c] as number) - (c === 1 ? ua + fa : 0);
          d.colors[v * 4 + c] = (gloves[c] as number) * 0.7;
        }
        d.uvs[v * 2] = (cloth?.uvs[at * 2] ?? 0) + (i / BALL.nu) * 0.004;
        d.uvs[v * 2 + 1] = (cloth?.uvs[at * 2 + 1] ?? 0) + (j / BALL.nv) * 0.004;
        d.bones[v * 4] = a.fore;
        d.weights[v * 4] = 1;
        if (i === BALL.nu || j === BALL.nv) continue;
        const k = v0 + j * (BALL.nu + 1) + i;
        d.indices.set([k, k + BALL.nu + 1, k + 1, k + 1, k + BALL.nu + 1, k + BALL.nu + 2], ix);
        ix += 6;
      }
    }
  }
  return d;
}

export function buildFpArms(assets: AssetManager, rest: Rig, ua: number, fa: number, look: ResolvedLook): { key: AvatarMatKey | 'arms'; data: SkinData }[] {
  const baked = bakedArms(assets, rest, ua, fa, look);
  if (baked) return [{ key: 'arms', data: baked }];
  const cheap = useCheapMaterials(assets.graphics);
  const sb = new SkinBatches<AvatarMatKey>({ ...TILE, uniform: SLEEVE_TILE });
  const k = makeKit(sb, rest, look, true, cheap);
  const U = k.g('uniform');
  const G = k.g('gear');
  const A = k.g('accent');
  const M = k.g('metal');
  const rings = sleeve(ua, fa);
  const w = -ua - fa;
  const web = k.paint(PAINT.poly, 1.1);
  for (const side of [1, -1] as const) {
    const s = side > 0 ? 'R' : 'L';
    const bu = rest.idx(`upperArm${s}`);
    const bf = rest.idx(`foreArm${s}`);
    const bh = rest.idx(`hand${s}`);
    const m = rest.at(`upperArm${s}`, 0, 0, 0, 0, 0, 0, side, 1, 1);
    const top = m.m[13] as number;
    const elbow = top - ua;
    const weight = (_x: number, y: number): readonly [number, number, number] => [bf, bu, smooth(elbow - 0.06, elbow + 0.06, y)];
    const seed = side * 2.3;
    const watch = w + 0.092;
    const disp = (p: number, y: number): number => (side < 0 ? 1 - 0.9 * gauss((y - watch) / 0.03) : 1) * folds(p, y);
    const folds = (p: number, y: number): number =>
      0.0024 * slack(p, y, seed) +
      // elbow: deep rolls on the inside of the bend
      0.0125 * bunch(p, y, -ua - 0.13, -ua + 0.13, 0.046, seed) * (0.25 + 0.75 * smooth(-0.5, 0.9, Math.sin(p))) +
      // stacked cloth above the cuff
      0.0085 * bunch(p, y, w + 0.054, w + 0.17, 0.031, seed + 2) +
      // long pull lines along the forearm
      0.0058 * crease(p, y, -ua - 0.13, 2.2, 1.3, 0.011, 0.06) +
      0.0052 * crease(p, y, -ua - 0.17, 0.4, 1.2, 0.0095, -0.055) +
      0.005 * crease(p, y, -ua - 0.2, 3.9, 1.3, 0.01, 0.06) +
      0.0045 * crease(p, y, -ua - 0.235, 1.6, 1.2, 0.008, 0.05) -
      // sewn seam
      0.0016 * gauss((Math.abs(p % (Math.PI * 2)) - 0.12) / 0.03);
    U.tube(m, rings, { nu: 36, cap0: true, seam: -FRONT, weight, disp, tint: (p, y) => k.tone(y < w + 0.0495 && y > w + 0.046 ? 0.5 : y < w + 0.0185 ? 0.6 : Math.max(0.6, foldTone(disp(p, y))) * (1 - 0.12 * smooth(w + 0.25, w + 0.05, y))) });
    // topstitched seam line on the outside of the forearm
    U.strap(m, Array.from({ length: 17 }, (_, i) => around(rings, 0.02, 0.03, 1, -ua - 0.1 - i * 0.0145, 0.0006 + disp(0.02, -ua - 0.1 - i * 0.0145))[0]!), 0.0065, 0.0009, { weight, color: k.tone(0.82), ends: false });
    // cuff: strap, hook-and-loop end, stitched tab
    U.strap(m, around(rings, -0.6, Math.PI + 0.9, 20, w + 0.033, 0.0008), 0.021, 0.0018, { bone: bf, color: k.tone(0.86) });
    G.strap(m, around(rings, 0.55, 1.35, 6, w + 0.033, 0.0028), 0.019, 0.002, { bone: bf, color: web });
    U.strap(m, around(rings, 0.35, 0.62, 3, w + 0.033, 0.0048), 0.017, 0.0016, { bone: bf, color: k.tone(0.7) });

    if (side > 0) {
      // hook-and-loop panel with the accent patch on the forearm
      const f = under(m, tr(0.004, -ua - 0.115, 0.0465, 0.03, 0.08, 0));
      G.shell(f, { R: 0.055, hw: 0.032, hh: 0.041, t: 0.0052, n: 7 }, 20, [0.9], { bone: bf, cap0: true, color: k.paint(k.vest, 0.7) });
      A.shell(f, { R: 0.055, hw: 0.0275, hh: 0.0345, t: 0.0072, n: 7 }, 20, [0.9], { bone: bf, cap0: true });
    } else {
      // wrist computer: polymer case, bezel, dark glass, webbing
      const y = watch;
      const f = under(m, tr(0.043, y, 0.012, 0, FRONT - 0.28, 0));
      G.softBox(under(f, tr(0, 0, 0.007)), 0.05, 0.06, 0.013, 0.005, { bone: bf, color: k.paint(PAINT.poly) });
      G.softBox(under(f, tr(0, 0.002, 0.014)), 0.04, 0.045, 0.004, 0.0015, { bone: bf, color: k.paint(PAINT.rubber) });
      M.softBox(under(f, tr(0, 0.003, 0.0155)), 0.034, 0.036, 0.0022, 0.0008, { bone: bf, puff: 0, color: k.tone(0.06) });
      A.softBox(under(f, tr(0, 0.013, 0.0167)), 0.026, 0.0028, 0.0006, 0.0002, { bone: bf, puff: 0 });
      for (const x of [-0.012, 0, 0.012]) G.softBox(under(f, tr(x, -0.0235, 0.0145)), 0.007, 0.005, 0.004, 0.0012, { bone: bf, color: k.paint(PAINT.polyGrey) });
      for (const q of [[-0.021, 0.026], [0.021, 0.026], [-0.021, -0.026], [0.021, -0.026]] as const) M.softBox(under(f, tr(q[0], q[1], 0.0135)), 0.004, 0.004, 0.002, 0.0008, { bone: bf });
      for (const dy of [-0.015, 0.015]) G.strap(m, around(rings, 0.75, Math.PI * 2 - 0.15, 22, y + dy, 0.0022), 0.016, 0.0022, { bone: bf, color: web, ends: false });
    }
    addHand(k, rest.frame(`hand${s}`), side, { curl: side > 0 ? 1.0 : 0.95, detail: 2, bone: bh, scale: 1.04, wrist: { bone: bf, y: top + w } });
  }
  const out: { key: AvatarMatKey; data: SkinData }[] = [];
  for (const [key, geo] of sb.map) if (!geo.isEmpty()) out.push({ key, data: freeze(geo) });
  return out;
}
