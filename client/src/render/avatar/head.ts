/**
 * Head of the soldier: modelled face and neck, headgear (cap, high-cut and full helmets, hood) and masks
 * (balaclava, respirator, visor, goggles), with their rails, straps, ear protection and microphone.
 *
 * Head space: origin = head joint, eyes at y ≈ 0.104, chin ≈ -0.01, crown ≈ 0.215, nose towards +Z.
 */
import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import { tr, under } from '../geo';
import { EYE_UV, skinV } from './atex';
import { hexColor } from '../../engine/assets';
import { dAng, gauss, slack } from './cloth';
import { PAINT, blendY, type Kit } from './kit';
import { smooth, type P3, type RGB, type Ring } from './skinGeo';

const FRONT = Math.PI / 2;
type PN = [number, number, number, number, number, number];

const SKULL: readonly Ring[] = [
  { y: -0.02, a: 0.018, b: 0.05, bb: 0.012, z: 0.012 },
  { y: -0.016, a: 0.033, b: 0.066, bb: 0.03 },
  { y: -0.006, a: 0.043, b: 0.078, bb: 0.046, div: 2 },
  { y: 0.014, a: 0.053, b: 0.082, bb: 0.06, div: 3 },
  { y: 0.036, a: 0.06, b: 0.085, bb: 0.072, div: 4 },
  { y: 0.062, a: 0.0665, b: 0.087, bb: 0.084, div: 3 },
  { y: 0.085, a: 0.0715, b: 0.086, bb: 0.093, div: 4 },
  { y: 0.108, a: 0.0735, b: 0.085, bb: 0.098, div: 3 },
  { y: 0.128, a: 0.0745, b: 0.0895, bb: 0.101, div: 2 },
  { y: 0.158, a: 0.0745, b: 0.088, bb: 0.1, div: 2 },
  { y: 0.188, a: 0.063, b: 0.072, bb: 0.086, div: 1 },
  { y: 0.205, a: 0.045, b: 0.051, bb: 0.063, div: 1 },
  { y: 0.215, a: 0.024, b: 0.027, bb: 0.034, div: 1 },
  { y: 0.2185, a: 0.003, b: 0.003, bb: 0.004 },
];

/** Radial relief of the face (m). */
function face(phi: number, y: number, amp: number): number {
  const psi = dAng(phi, FRONT);
  if (Math.abs(psi) > 1.4) return 0;
  const x = Math.sin(psi) * 0.085;
  const ax = Math.abs(x);
  let d = 0;
  d -= 0.0125 * gauss((ax - 0.032) / 0.0165) * gauss((y - 0.103) / 0.0125);
  d += 0.006 * gauss((ax - 0.03) / 0.026) * gauss((y - 0.1255) / 0.008);
  // nose: bridge to tip, wings
  const t = Math.max(0, Math.min(1, (0.12 - y) / 0.053));
  const below = smooth(0.0555, 0.064, y);
  d += (0.004 + 0.02 * Math.pow(t, 1.25)) * gauss(x / (0.0068 + 0.0042 * t)) * below * smooth(0.132, 0.112, y);
  d += 0.0085 * gauss((ax - 0.0125) / 0.006) * gauss((y - 0.0665) / 0.0075);
  // cheekbones, hollow cheeks, jaw line
  d += 0.0055 * gauss((ax - 0.05) / 0.018) * gauss((y - 0.08) / 0.014);
  d -= 0.0045 * gauss((ax - 0.047) / 0.015) * gauss((y - 0.044) / 0.016);
  // mouth and chin
  d += 0.0052 * gauss(x / 0.021) * gauss((y - 0.0298) / 0.0052);
  d += 0.005 * gauss(x / 0.02) * gauss((y - 0.0425) / 0.0045);
  d -= 0.0035 * gauss(x / 0.023) * gauss((y - 0.0365) / 0.002);
  d -= 0.0045 * gauss(x / 0.018) * gauss((y - 0.0195) / 0.005);
  d += 0.0065 * gauss(x / 0.016) * gauss((y - 0.003) / 0.011);
  return d * amp;
}

/** Column angles in turns from the back seam, denser around the nose. */
function columns(n: number, from = 0, to = 1): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 2 - 1;
    const u = 0.5 + 0.5 * Math.sign(t) * Math.pow(Math.abs(t), 1.55);
    if (u >= from - 1e-6 && u <= to + 1e-6) out.push(u);
  }
  return out;
}

interface Crown {
  a: number;
  b: number;
  bb: number;
  h: number;
  cy: number;
  cz: number;
}
/** Outer ellipsoid of what sits on the head: straps follow it. */
const CROWNS: Record<string, Crown> = {
  none: { a: 0.0755, b: 0.09, bb: 0.101, h: 0.106, cy: 0.112, cz: 0 },
  cap: { a: 0.086, b: 0.1, bb: 0.112, h: 0.108, cy: 0.118, cz: 0 },
  tactical: { a: 0.122, b: 0.126, bb: 0.14, h: 0.12, cy: 0.112, cz: 0 },
  heavy: { a: 0.128, b: 0.13, bb: 0.144, h: 0.126, cy: 0.11, cz: 0 },
  hood: { a: 0.112, b: 0.118, bb: 0.132, h: 0.126, cy: 0.106, cz: -0.004 },
};

/** Point at angle ψ from the front (+ = right) and height y on a crown, with its normal. */
function onCrown(c: Crown, psi: number, y: number, off = 0): PN {
  const s = Math.sin(psi);
  const k = Math.cos(psi);
  const b = k >= 0 ? c.b : c.bb;
  const v = Math.max(-0.98, Math.min(0.98, (y - c.cy) / c.h));
  const r = Math.sqrt(1 - v * v);
  const x = s * c.a * r;
  const z = k * b * r;
  const n: P3 = [x / (c.a * c.a), v / c.h, z / (b * b)];
  const l = Math.hypot(...n) || 1;
  return [x + (n[0] / l) * off, y + (n[1] / l) * off, z + c.cz + (n[2] / l) * off, n[0] / l, n[1] / l, n[2] / l];
}
const arc = (c: Crown, a0: number, a1: number, n: number, y: (psi: number) => number, off: number): PN[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const psi = a0 + ((a1 - a0) * i) / n;
    return onCrown(c, psi, y(psi), off);
  });

export interface HeadParts {
  /** Neck, face, ears, eyes and balaclava. */
  face: boolean;
  /** High-cut helmet and headset. */
  tactical: boolean;
}

/** The baked soldier (baked.ts) brings its own face and tactical helmet; the other headgear goes on top of it. */
export function buildHead(k: Kit, parts: HeadParts = { face: true, tactical: true }): void {
  const { hi, rest, look } = k;
  const U = k.g('uniform');
  const V = k.g('vest');
  const G = k.g('gear');
  const S = k.g('skin');
  const A = k.g('accent');
  const R = k.g('rel');
  const hd = rest.idx('head');
  const nk = rest.idx('neck');
  const ch = rest.idx('chest');
  const H = rest.frame('head');
  const bone = { bone: hd };
  const dark = k.paint(PAINT.poly);
  const rubber = k.paint(PAINT.rubber);
  const web = k.tone(0.6);
  const at = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Matrix => under(H, tr(x, y, z, rx, ry, rz));
  const metal = (): ReturnType<Kit['g']> => k.g(hi ? 'metal' : 'gear');
  const mc: RGB = hi ? [1, 1, 1] : k.paint([0.2, 0.2, 0.19]);

  const { helmet, mask } = look;
  const balaclava = mask === 'balaclava';
  const hood = helmet === 'hood';
  const covered = helmet === 'heavy' || helmet === 'tactical' || helmet === 'cap';
  /** The face is behind a visor. */
  const hidden = mask === 'visor' || helmet === 'heavy';
  const crown = CROWNS[helmet] as Crown;
  const headUv = (u: number, y: number): readonly [number, number] => [u, skinV(y)];

  // ---------------------------------------------------------------- neck
  const neckW = (x: number, y: number): readonly [number, number, number] => (y < 1.49 ? blendY(ch, nk, 1.435, 1.475)(x, y) : blendY(nk, hd, 1.5, 1.545)(x, y));
  const N: readonly Ring[] = [
    { y: -0.105, a: 0.078, b: 0.07, z: -0.012 },
    { y: -0.07, a: 0.06, b: 0.06, z: -0.01, div: 2 },
    { y: -0.03, a: 0.055, b: 0.058, z: -0.005, div: 2 },
    { y: 0.03, a: 0.056, b: 0.058, z: 0 },
  ];
  if (parts.face) (balaclava ? U : S).tube(H, N, { nu: hi ? 14 : 7, weight: neckW, disp: (p, y) => (balaclava ? 0.004 + (hi ? 0.0025 * Math.sin(y * 210 + 2 * Math.sin(p * 2)) : 0) : 0.0035 * gauss((Math.abs(dAng(p, FRONT)) - 0.7) / 0.25)), ...(balaclava ? {} : { uvAt: headUv }) });

  // ---------------------------------------------------------------- face
  if (!parts.face) {
    // already there
  } else if (balaclava) {
    // knitted hood with an eye opening; the skin shows through it
    U.tube(H, SKULL, {
      nu: 0,
      us: hi ? columns(22) : columns(10),
      rows: hi ? 0.75 : 0.4,
      ...bone,
      disp: (p, y) => {
        const x = Math.abs(Math.sin(dAng(p, FRONT)) * 0.085);
        const front = Math.cos(dAng(p, FRONT)) > 0;
        const hole = front ? smooth(0.062, 0.054, x) * smooth(0.0225, 0.0165, Math.abs(y - 0.107)) : 0;
        return face(p, y, 0.6) * (1 - hole) + 0.0045 + (hi ? 0.0008 * slack(p, y, 3) : 0) - 0.022 * hole;
      },
    });
    S.tube(H, SKULL.filter((r) => r.y > 0.03 && r.y < 0.16), { nu: 0, us: hi ? columns(24, 0.29, 0.71) : columns(10, 0.25, 0.75), rows: hi ? 1 : 0.5, ...bone, uvAt: headUv, disp: (p, y) => face(p, y, 1) });
  } else {
    S.tube(H, SKULL, { nu: 0, us: columns(hi ? (hidden ? 14 : 22) : 10), rows: hi ? (hidden ? 0.45 : 0.78) : 0.4, ...bone, uvAt: headUv, disp: (p, y) => face(p, y, 1) - (covered || hood ? 0.009 * smooth(0.135, 0.17, y) : 0) });
  }
  if (parts.face && hi && mask !== 'visor') {
    // eyeballs: the vertex colour cancels the skin tone of the material
    const sk = hexColor(look.skin).toLinearSpace();
    const w: RGB = [Math.min(4, 0.42 / Math.max(0.05, sk.r)), Math.min(5, 0.4 / Math.max(0.05, sk.g)), Math.min(6, 0.38 / Math.max(0.05, sk.b))];
    const lid = (u: number, v: number): [number, number] => {
      const a = u * Math.PI * 2;
      const y = Math.sin(a);
      return [Math.cos(a) * v * 0.0125, y * v * (y > 0 ? 0.0052 : 0.0046)];
    };
    for (const s of [1, -1] as const)
      S.grid(
        // almond patch of the eyeball: the lids crop the iris
        at(0.0315 * s, 0.1035, 0.0615),
        Array.from({ length: 11 }, (_, i) => i / 10),
        [0, 0.55, 1],
        (u, v) => {
          const [x, y] = lid(u, v);
          return [x, y, Math.sqrt(Math.max(0, 0.0135 * 0.0135 - x * x - y * y))];
        },
        { closed: true, out: [0, 0, 1], ...bone, color: (_u, v) => (v > 0.9 ? [w[0] * 0.3, w[1] * 0.3, w[2] * 0.3] : w), uv: (u, v) => [EYE_UV.u + (lid(u, v)[0] / 0.0125) * EYE_UV.r, EYE_UV.v + (lid(u, v)[1] / 0.0125) * EYE_UV.r] },
      );
  }
  if (parts.face && hi && !balaclava && !hood && !covered)
    for (const s of [1, -1] as const)
      S.shell(at(0.069 * s, 0.093, -0.008, 0, s * (FRONT + 0.35), 0), { R: 0.3, hw: 0.018, hh: 0.032, t: 0.012, dome: -0.006, n: 2.2, lift: (x, y) => 0.003 * gauss((Math.hypot(x, y) - 0.55) / 0.18) }, 12, [0, 0.4, 0.7], { ...bone, uv: () => [0.76, skinV(0.08)], color: (_u, v) => (v < 0.5 ? k.tone(0.55) : [1, 1, 1]) });

  // ---------------------------------------------------------------- headgear
  switch (helmet) {
    case 'none':
      break; // cropped hair is painted on the skull
    case 'cap':
      buildCap();
      break;
    case 'tactical':
    case 'heavy':
      if (helmet === 'heavy' || parts.tactical) buildHelmet(helmet === 'heavy');
      break;
    case 'hood':
      buildHood();
      break;
  }
  if (covered && (helmet !== 'tactical' || parts.tactical)) headset();

  // ---------------------------------------------------------------- masks
  const strapY = helmet === 'cap' ? 0.125 : hood ? 0.12 : 0.145;
  switch (mask) {
    case 'respirator':
      respirator();
      break;
    case 'visor':
      visor(0.099, 0.062, 0.108);
      break;
    case 'goggles':
      goggles();
      break;
    case 'balaclava':
    case 'none':
      break;
  }

  // ================================================================ parts

  function dome(g: ReturnType<Kit['g']>, c: Crown, rim: (psi: number) => number, nu: number, nv: number, o: { lip?: number; color?: (v: number) => RGB; disp?: (psi: number, v: number) => number }): void {
    const vs = [...Array.from({ length: nv + 1 }, (_, i) => i / nv), ...(hi ? [1.02, 1.05, 1.1] : [])];
    g.grid(
      H,
      Array.from({ length: nu + 1 }, (_, i) => i / nu),
      vs,
      (u, v) => {
        const psi = Math.PI + u * Math.PI * 2;
        const y1 = rim(psi);
        const th1 = Math.acos(Math.max(-1, Math.min(1, (y1 - c.cy) / c.h)));
        const th = th1 * Math.min(1, v);
        const s = Math.sin(th);
        const kk = Math.cos(psi);
        const e = v > 1.08 ? -(o.lip ?? 0.012) : v > 1.04 ? 0.001 : v > 1.01 ? 0.0035 : (o.disp?.(psi, v) ?? 0);
        const dy = v > 1.08 ? 0.006 : v > 1.04 ? -0.003 : 0;
        return [Math.sin(psi) * s * (c.a + e), c.cy + Math.cos(th) * (c.h + (v <= 1 ? e : 0)) + dy, c.cz + kk * s * ((kk >= 0 ? c.b : c.bb) + e)];
      },
      { closed: true, ...bone, color: o.color ? (_u, v) => o.color!(v) : undefined },
    );
  }

  function buildHelmet(heavy: boolean): void {
    // rim: brow edge, high cut over the ears (tactical) or low flanks (heavy), low nape
    const rim = (psi: number): number => {
      const a = Math.abs(dAng(psi, 0));
      const brow = 0.143;
      const ear = heavy ? 0.092 : 0.128;
      const nape = heavy ? 0.05 : 0.066;
      const t1 = smooth(0.55, 1.1, a);
      const t2 = smooth(heavy ? 1.7 : 2.0, 2.6, a);
      return (brow + (ear - brow) * t1) * (1 - t2) + nape * t2;
    };
    const shell = heavy ? k.paint(k.vest, 0.92) : null;
    const edge = heavy ? dark : k.tone(0.3);
    dome(heavy ? G : V, crown, rim, hi ? 22 : 10, hi ? 7 : 3, {
      color: (v) => (v > 1.01 ? edge : (shell ?? [1, 1, 1])),
      // brow ridge and raised rear band of the shell
      disp: (psi, v) => (hi ? 0.004 * smooth(0.62, 0.7, v) * smooth(1.35, 1.0, Math.abs(dAng(psi, 0))) + 0.0045 * smooth(0.55, 0.62, v) * smooth(1.3, 1.6, Math.abs(dAng(psi, 0))) : 0),
    });
    // side rails
    for (const s of [1, -1] as const) {
      const y = (p: number): number => 0.151 - 0.012 * smooth(0.9, 2.1, Math.abs(p));
      G.strap(H, arc(crown, 0.85 * s, 2.0 * s, hi ? 8 : 2, y, 0.003), 0.026, 0.006, { ...bone, color: dark });
      if (!hi) continue;
      G.strap(H, arc(crown, 0.98 * s, 1.88 * s, 7, y, 0.0085), 0.009, 0.0035, { ...bone, color: rubber });
      for (const p of [0.93, 1.93]) {
        const q = onCrown(crown, p * s, y(p), 0.0095);
        metal().bit(at(q[0], q[1], q[2], 0, Math.atan2(q[3], q[5]), 0), 0.008, 0.008, 0.004, { ...bone });
      }
      // bungee from the shroud to the rail
      G.cord(H, arc(crown, 0.2 * s, 0.86 * s, 4, (p) => 0.176 - 0.028 * Math.abs(p), 0.0045).map((q): P3 => [q[0], q[1], q[2]]), 0.0022, 4, { ...bone, color: rubber });
    }
    // night-vision shroud
    const f = onCrown(crown, 0, 0.176, 0.002);
    const tilt = -Math.asin(f[4]);
    G.softBox(at(f[0], f[1], f[2], tilt), 0.046, 0.05, 0.012, 0.004, { ...bone, color: dark });
    if (hi) {
      G.softBox(at(f[0], f[1] + 0.002, f[2] + 0.004, tilt), 0.026, 0.034, 0.012, 0.003, { ...bone, color: k.paint(PAINT.polyGrey, 0.8) });
      G.softBox(at(f[0], f[1] - 0.006, f[2] + 0.009, tilt), 0.017, 0.013, 0.008, 0.002, { ...bone, color: rubber });
      for (const x of [-0.017, 0.017]) metal().bit(at(x, f[1] + 0.017, f[2] - 0.002, tilt), 0.005, 0.005, 0.005, { ...bone });
      // counterweight pouch, strobe, hook-and-loop panels
      const b = onCrown(crown, Math.PI, 0.152, 0.011);
      V.softBox(at(b[0], b[1], b[2], 0.12), 0.084, 0.05, 0.026, 0.008, { ...bone, puff: 0.3, color: heavy ? k.tone(0.8) : k.tone(0.92) });
      G.softBox(at(b[0], b[1] + 0.004, b[2] - 0.013, 0.12), 0.05, 0.007, 0.003, 0.001, { ...bone, color: rubber });
      const t = onCrown(crown, Math.PI, 0.222, 0.004);
      G.softBox(at(0.034, t[1] - 0.004, t[2] + 0.01, 0.75, 0, -0.2), 0.022, 0.04, 0.013, 0.005, { ...bone, color: dark });
      for (const s of [1, -1] as const) {
        const q = onCrown(crown, 1.25 * s, 0.196, 0.0018);
        A.softBox(at(q[0], q[1], q[2], -Math.asin(q[4]) * 0.92, Math.atan2(q[3], q[5]), 0), 0.05, 0.034, 0.004, 0.0015, { ...bone, puff: 0.05 });
      }
      if (!heavy) V.strap(H, arc(crown, 0.55, Math.PI * 2 - 0.55, 16, (p) => 0.178 - 0.006 * Math.cos(p), 0.0022), 0.012, 0.0016, { ...bone, color: web, ends: false });
    }
    // team strip over the crown
    const top = [-0.62, -0.3, 0, 0.3, 0.62].map((a): PN => {
      const s = Math.sin(a);
      const c = Math.cos(a);
      return [0, crown.cy + c * (crown.h + 0.002), (s >= 0 ? crown.b : crown.bb) * s, 0, c, s];
    });
    R.strap(H, top, 0.027, 0.004, bone);
    chinStrap();
    if (heavy) {
      if (mask !== 'respirator') {
        // jaw guard, open in front of the mouth filters
        const rows: readonly (readonly [number, number, number])[] = [[0.052, 0.112, 0.122], [0.05, 0.118, 0.13], [0.01, 0.112, 0.128], [-0.018, 0.098, 0.112], [-0.02, 0.092, 0.104]];
        const n = hi ? 16 : 6;
        G.grid(
          H,
          Array.from({ length: n + 1 }, (_, i) => i / n),
          rows.map((_, i) => i),
          (u, v) => {
            const r = rows[v] as readonly [number, number, number];
            const psi = (u - 0.5) * 3.5;
            const kf = Math.cos(psi);
            return [Math.sin(psi) * r[1], r[0] + 0.045 * smooth(0.9, 1.75, Math.abs(psi)), kf * (kf > 0 ? r[2] : 0.1) + 0.012 * gauss(psi / 0.35)];
          },
          { out: [0, 0, 1], ...bone, color: k.paint(k.vest, 0.85) },
        );
        if (hi) for (const x of [-0.034, -0.017, 0, 0.017, 0.034]) G.softBox(at(x, 0.022, 0.1385 - x * x * 7, 0, x * 7, 0), 0.007, 0.03, 0.005, 0.002, { ...bone, color: rubber });
      }
      if (mask !== 'visor' && mask !== 'goggles') visor(0.1, 0.046, 0.118);
    }
  }

  function chinStrap(): void {
    if (!hi) return;
    const wide = balaclava ? 0.004 : 0.001;
    for (const s of [1, -1] as const) {
      V.strap(H, [[0.094 * s, 0.124, 0.034, s, 0, 0.4], [0.078 * s, 0.07, 0.036, s, 0, 0.4], [(0.063 + wide) * s, 0.024, 0.042, s, -0.2, 0.5], [(0.042 + wide) * s, -0.006, 0.062, 0.8 * s, -0.6, 0.6], [0.018 * s, -0.0155, 0.078, 0.2 * s, -1, 0.5]], 0.014, 0.002, { ...bone, color: k.tone(0.4), ends: false });
      V.strap(H, [[0.09 * s, 0.118, -0.05, s, 0, -0.3], [0.076 * s, 0.07, -0.022, s, 0, 0], [(0.064 + wide) * s, 0.026, 0.036, s, 0, 0.3]], 0.013, 0.002, { ...bone, color: k.tone(0.4), ends: false });
      G.softBox(at((0.067 + wide) * s, 0.03, 0.041, 0, s * 1.2, 0), 0.02, 0.022, 0.006, 0.002, { ...bone, color: dark });
    }
    G.shell(at(0, -0.0045, 0.0775 + wide, 0.35), { R: 0.045, hw: 0.026, hh: 0.014, t: 0.0045, dome: 0.001, n: 2.6 }, 12, [0], { ...bone, color: rubber });
  }

  function headset(): void {
    const low = helmet === 'heavy' ? 0.072 : 0.09;
    for (const s of [1, -1] as const) {
      const f = at(0.073 * s, low, -0.006, 0, s * FRONT, s * 0.06);
      G.shell(f, { R: 0.4, hw: 0.034, hh: 0.041, t: 0.014, n: 3 }, hi ? 16 : 7, hi ? [0.8] : [], { ...bone, color: rubber, cap0: true });
      G.shell(under(f, tr(0, 0.001, 0.012)), { R: 0.3, hw: 0.031, hh: 0.038, t: 0.019, dome: 0.004, n: 3.4 }, hi ? 16 : 7, hi ? [0, 0.7] : [0], { ...bone, color: k.paint(k.vest, 0.62) });
      if (!hi) continue;
      G.softBox(under(f, tr(0, 0.002, 0.034)), 0.03, 0.022, 0.004, 0.002, { ...bone, color: dark });
      if (s < 0) {
        // boom microphone
        G.cord(H, [[-0.09, 0.075, 0.018], [-0.089, 0.058, 0.045], [-0.072, 0.042, 0.078], [-0.04, 0.034, 0.1]], 0.0028, 5, { ...bone, color: rubber });
        G.softBox(at(-0.032, 0.0335, 0.104, 0, -0.5, 0.1), 0.026, 0.013, 0.012, 0.005, { ...bone, color: rubber });
        G.cord(H, [[-0.09, 0.055, -0.02], [-0.096, 0.01, -0.035], [-0.1, -0.045, -0.02], [-0.118, -0.075, 0.05]], 0.0026, 5, { weight: (x, y) => blendY(ch, hd, 1.47, 1.56)(x, y), color: rubber });
      }
    }
    if (helmet === 'cap' && hi) {
      const band = Array.from({ length: 9 }, (_, i): PN => {
        const a = (i / 8 - 0.5) * 2.5;
        return [Math.sin(a) * 0.09, crown.cy + Math.cos(a) * (crown.h + 0.003), 0.0, Math.sin(a), Math.cos(a), 0];
      });
      G.strap(H, band, 0.02, 0.005, { ...bone, color: rubber });
    }
  }

  function buildCap(): void {
    const rim = (psi: number): number => 0.14 - 0.022 * smooth(1.2, 2.6, Math.abs(dAng(psi, 0)));
    dome(V, crown, rim, hi ? 20 : 9, hi ? 6 : 3, { lip: 0.006, color: (v) => (v > 1.04 ? k.tone(0.5) : [1, 1, 1]), disp: (psi, v) => (hi ? -0.0016 * gauss((((((psi * 3) / Math.PI) % 1) + 1) % 1 - 0.5) / 0.08) * smooth(0.05, 0.3, v) + 0.004 * smooth(0.5, 0.9, v) * smooth(1, 0.2, Math.abs(dAng(psi, 0))) : 0) });
    // curved peak
    const nu = hi ? 12 : 5;
    V.grid(
      H,
      Array.from({ length: nu + 1 }, (_, i) => (i / nu) * 2 - 1),
      hi ? [0, 0.5, 0.94, 1, 1.06, 1.5, 2] : [0, 1, 1.05, 2],
      (u, v) => {
        const under1 = v > 1.03;
        const f = under1 ? 2 - v : v;
        const psi = u * 0.98;
        const len = 0.074 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u), 2.6)));
        const e = 0.004 + f * len;
        return [Math.sin(psi) * (crown.a * 0.985 + e * 0.55), 0.142 - (under1 ? 0.005 : 0) - 0.014 * f - 0.024 * u * u - 0.01 * f * f, Math.cos(psi) * (crown.b * 0.985) + e];
      },
      { out: [0, 1, 0.3], ...bone, color: (_u, v) => (v > 1.03 ? k.tone(0.55) : k.tone(0.95)) },
    );
    if (hi) {
      const f = onCrown(crown, 0, 0.176, 0.004);
      A.softBox(at(f[0], f[1], f[2] + 0.002, -Math.asin(f[4])), 0.058, 0.034, 0.005, 0.002, { ...bone, puff: 0.08 });
      V.softBox(at(0, crown.cy + crown.h, -0.004), 0.013, 0.006, 0.013, 0.003, bone);
    } else A.box(at(0, 0.18, 0.09, -0.6), 0.058, 0.034, 0.006, bone);
    R.strap(H, arc(crown, 2.3, Math.PI * 2 - 2.3, hi ? 6 : 2, () => 0.148, 0.003), 0.018, 0.003, bone);
  }

  function buildHood(): void {
    // rings along the depth: rolled face opening → crown → nape
    const rows: readonly (readonly [number, number, number, number])[] = hi
      ? [[0.052, 0.074, 0.112, 0.092], [0.07, 0.079, 0.118, 0.094], [0.081, 0.087, 0.126, 0.096], [0.078, 0.096, 0.134, 0.098], [0.062, 0.1, 0.137, 0.098], [0.045, 0.102, 0.138, 0.096], [0.012, 0.11, 0.142, 0.094], [-0.03, 0.114, 0.142, 0.094], [-0.07, 0.106, 0.132, 0.096], [-0.105, 0.082, 0.106, 0.1], [-0.128, 0.044, 0.06, 0.106], [-0.135, 0.006, 0.008, 0.108]]
      : [[0.055, 0.076, 0.114, 0.092], [0.08, 0.09, 0.128, 0.096], [0.0, 0.112, 0.142, 0.094], [-0.08, 0.1, 0.126, 0.096], [-0.133, 0.01, 0.012, 0.108]];
    const nu = hi ? 22 : 9;
    U.grid(
      H,
      Array.from({ length: nu + 1 }, (_, i) => i / nu),
      rows.map((_, i) => i),
      (u, v) => {
        const r = rows[v] as readonly [number, number, number, number];
        const a = FRONT + u * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const w = hi ? 0.0045 * Math.sin(a * 7 + r[0] * 50) * smooth(-0.1, 0.02, r[0]) + 0.004 * Math.sin(a * 4 - r[0] * 90) : 0;
        // the lower half hangs open over the chest collar
        const low = s < 0 ? 1 + 0.12 * -s : 1;
        return [c * (r[1] + w), r[3] + s * (r[2] * (s < 0 ? 0.98 : 0.93) + w) * low, r[0] + 0.012 * s * smooth(0.0, 0.08, r[0])];
      },
      { closed: true, ...bone, weight: (x, y) => blendY(nk, hd, 1.46, 1.55)(x, y), color: (u, v) => (v === 0 ? k.tone(0.4) : k.tone(1 + 0.16 * Math.sin(u * 44 + v) * (hi ? 1 : 0))) },
    );
    // mantle around the neck
    U.tube(
      H,
      [{ y: -0.005, a: 0.088, b: 0.086, bb: 0.105, z: -0.012 }, { y: -0.04, a: 0.108, b: 0.098, bb: 0.112, z: -0.012 }, { y: -0.075, a: 0.132, b: 0.104, bb: 0.112, z: -0.012 }, { y: -0.098, a: 0.146, b: 0.106, bb: 0.112, z: -0.012 }, { y: -0.104, a: 0.138, b: 0.098, bb: 0.104, z: -0.012 }],
      { nu: hi ? 20 : 9, rows: hi ? 2 : 1, weight: (x, y) => (y > 1.47 ? blendY(nk, hd, 1.47, 1.55)(x, y) : [ch, nk, smooth(1.43, 1.47, y)]), disp: hi ? (p, y) => 0.006 * Math.sin(p * 5 + y * 70) + 0.004 * Math.sin(p * 3 - y * 120) : undefined },
    );
    if (hi) for (const s of [1, -1] as const) {
      G.cord(H, [[0.035 * s, -0.018, 0.09], [0.04 * s, -0.05, 0.106], [0.036 * s, -0.09, 0.122]], 0.0026, 5, { bone: nk, color: rubber });
      G.softBox(at(0.039 * s, -0.045, 0.107), 0.009, 0.014, 0.009, 0.003, { bone: nk, color: dark });
    }
    R.strap(H, [-0.055, -0.03, 0, 0.03, 0.055].map((x): PN => [x, 0.196 - x * x * 7, -0.088 - (hi ? 0.004 : 0), 0, 0.75, -0.65]), 0.02, 0.004, bone);
  }

  function goggles(): void {
    const f = at(0, 0.106, 0.081);
    G.shell(f, { R: 0.085, hw: 0.077, hh: 0.041, t: 0.017, n: 3.6, lift: (x, y) => -0.004 * gauss(x / 0.2) * smooth(0, -1, y) }, hi ? 20 : 8, hi ? [0.88] : [], { ...bone, cap0: true, color: rubber });
    k.g('lens').shell(under(f, tr(0, 0.001, 0.0145)), { R: 0.092, hw: 0.067, hh: 0.032, t: 0.004, dome: 0.004, n: 3.2 }, hi ? 20 : 8, hi ? [0, 0.7] : [0], bone);
    const y = (p: number): number => 0.108 + (strapY - 0.108) * smooth(0.95, 1.6, Math.abs(dAng(p, 0)));
    const band = { ...crown, a: Math.max(crown.a, 0.08) };
    V.strap(H, arc(band, 1.02, Math.PI * 2 - 1.02, hi ? 18 : 6, y, 0.004), 0.026, 0.003, { ...bone, color: k.tone(0.5) });
    if (hi) for (const s of [1, -1] as const) {
      const q = onCrown(band, 1.25 * s, y(1.25), 0.0075);
      G.softBox(at(q[0], q[1], q[2], 0, Math.atan2(q[3], q[5]), 0), 0.016, 0.034, 0.006, 0.002, { ...bone, color: dark });
      G.softBox(at(0.078 * s, 0.106, 0.052, 0, s * 1.15, 0), 0.03, 0.036, 0.009, 0.003, { ...bone, color: rubber });
    }
  }

  function visor(hw: number, hh: number, z: number): void {
    const y = 0.104;
    k.g('lens').shell(at(0, y, z), { R: 0.108, hw, hh, t: 0.004, dome: 0.003, n: 4 }, hi ? 26 : 9, hi ? [0, 0.5, 0.85] : [0], bone);
    const rail = (yy: number, r: number): PN[] => Array.from({ length: 11 }, (_, i): PN => {
      const a = (i / 10 - 0.5) * 2 * (hw / 0.108) * 1.05;
      return [Math.sin(a) * r, yy, z - 0.108 + Math.cos(a) * r, Math.sin(a), 0, Math.cos(a)];
    });
    G.strap(H, hi ? rail(y + hh, 0.109) : [rail(y + hh, 0.109)[0]!, rail(y + hh, 0.109)[5]!, rail(y + hh, 0.109)[10]!], 0.014, 0.007, { ...bone, color: dark });
    if (!hi) return;
    G.strap(H, rail(y - hh, 0.109), 0.008, 0.006, { ...bone, color: rubber });
    for (const s of [1, -1] as const) {
      const a = (hw / 0.108) * s;
      G.softBox(at(Math.sin(a) * 0.112, y + 0.012, z - 0.108 + Math.cos(a) * 0.112, 0, a, 0), 0.022, hh * 1.5, 0.012, 0.004, { ...bone, color: dark });
      metal().bit(at(Math.sin(a) * 0.119, y + 0.03, z - 0.108 + Math.cos(a) * 0.119, 0, a, 0), 0.009, 0.009, 0.004, { ...bone, color: mc });
    }
  }

  function respirator(): void {
    const f = at(0, 0.042, 0.066);
    G.shell(f, { R: 0.06, hw: 0.053, hh: 0.047, t: 0.026, dome: 0.018, n: 2.5, top: 0.6 }, hi ? 18 : 8, hi ? [0, 0.4, 0.8] : [0], { ...bone, color: k.paint(PAINT.rubber, 1.25) });
    const cz = 0.104;
    for (const s of [1, -1] as const) {
      const c = under(at(0.052 * s, 0.032, cz - 0.004, 0, s * 0.72, 0), tr(0, 0, 0, FRONT, 0, 0));
      const rows: Ring[] = hi
        ? [{ y: -0.018, a: 0.018, b: 0.018 }, { y: -0.008, a: 0.026, b: 0.026 }, { y: -0.002, a: 0.027, b: 0.027 }, { y: 0.0, a: 0.0245, b: 0.0245 }, { y: 0.005, a: 0.0245, b: 0.0245 }, { y: 0.007, a: 0.0275, b: 0.0275 }, { y: 0.02, a: 0.0275, b: 0.0275 }, { y: 0.023, a: 0.025, b: 0.025 }]
        : [{ y: -0.014, a: 0.024, b: 0.024 }, { y: 0.021, a: 0.0265, b: 0.0265 }];
      G.tube(c, rows, { nu: hi ? 10 : 7, cap1: true, ...bone, tint: (_p, y) => (y > -0.001 && y < 0.006 ? rubber : k.paint(PAINT.polyGrey, 0.8)) });
      if (hi) for (const o of [-0.01, 0, 0.01]) G.bit(under(c, tr(o, 0.0236, 0)), 0.004, 0.003, 0.036, { ...bone, color: rubber });
    }
    if (hi) {
      A.tube(under(at(0, 0.028, cz + 0.006), tr(0, 0, 0, FRONT, 0, 0)), [{ y: -0.01, a: 0.019, b: 0.019 }, { y: 0.004, a: 0.019, b: 0.019 }, { y: 0.007, a: 0.016, b: 0.016 }], { nu: 14, cap1: true, ...bone });
      G.bit(at(0, 0.028, cz + 0.0145), 0.02, 0.004, 0.003, { ...bone, color: rubber });
    }
    // head harness
    const skin: Crown = { ...CROWNS['none'] as Crown, h: 0.13, cy: 0.1 };
    for (const y1 of hi ? [0.052, 0.078] : [0.06]) V.strap(H, arc(skin, 0.7, Math.PI * 2 - 0.7, hi ? 14 : 5, (p) => 0.045 + (y1 - 0.045) * smooth(0.7, 1.6, Math.abs(dAng(p, 0))), 0.004), 0.016, 0.0025, { ...bone, color: k.tone(0.45), ends: false });
  }
}
