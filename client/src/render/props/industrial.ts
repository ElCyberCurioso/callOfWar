/**
 * Industrial / vehicle prop generators: pipe, tank, vent, cable, crane, furnace, container_detail,
 * generator, forklift, train_car, vehicle.
 *
 * Local frame: origin = centre of the base, +Y up, front = local +Z. `m` = world transform without
 * scale; `s` = prop scale (each generator decides how to apply it, so UVs are not stretched).
 */
import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import { tr, under } from '../geo';
import { PROP_COLORS as C, type PropGenerator, mixHex } from './common';
import { boom, boxOn, cable as cableShape, lattice, legs, rod, strut } from './shapes';

const PI = Math.PI;

/** Horizontal pipe run along local Z with flanges and support brackets. Base length 2 m × s.z. */
export const pipe: PropGenerator = (ctx, p, m, s) => {
  const len = 2 * s.z;
  const d = 0.36 * s.x;
  const col = ctx.c(p.color ?? '#6f6a62');
  const g = ctx.b('paint');
  g.cylZ(m, d, d, len, 14, col);
  const flange = ctx.c(mixHex(p.color ?? '#6f6a62', '#202020', 0.35));
  const nF = Math.max(2, Math.round(len / 1.6) + 1);
  for (let i = 0; i < nF; i++) {
    const z = -len / 2 + (i / (nF - 1)) * len;
    g.cylZ(under(m, tr(0, 0, z)), d * 1.35, d * 1.35, 0.07, 14, flange);
  }
  // brackets every ~3 m hanging from above (clamp + rod)
  const nB = Math.max(1, Math.round(len / 3));
  const dm = ctx.b('dark');
  const bc = ctx.c(C.steelDark);
  for (let i = 0; i < nB; i++) {
    const z = -len / 2 + ((i + 0.5) / nB) * len;
    dm.torus(under(m, tr(0, 0, z, PI / 2, 0, 0)), d * 1.15, 0.04, 12, bc);
    dm.box(under(m, tr(0, d * 0.5 + 0.35, z)), 0.06, 0.7, 0.06, bc);
    dm.box(under(m, tr(0, d * 0.5 + 0.72, z)), 0.3, 0.05, 0.2, bc);
  }
  // valve wheel
  g.cyl(under(m, tr(0, d * 0.6, len * 0.18)), 0.08, 0.08, 0.25, 8, flange);
  ctx.b('metal').torus(under(m, tr(0, d * 0.6 + 0.14, len * 0.18)), 0.3, 0.03, 12, ctx.c('#a32d22'));
};

/** Vertical storage tank (3 × 3.2 × 3 at scale 1) with dome, legs, ladder and bands. */
export const tank: PropGenerator = (ctx, p, m, s) => {
  const r = 1.4 * Math.min(s.x, s.z);
  const h = 2.3 * s.y;
  const base = 0.45 * s.y;
  const hx = 1.44 * s.x;
  const hz = 1.44 * s.z;
  const col = ctx.c(p.color ?? '#8a8f93');
  const g = ctx.b('paint');
  const dark = ctx.c(C.steelDark);
  const dm = ctx.b('dark');
  // legs + ring beam
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    dm.box(under(m, tr(Math.sin(a) * r * 0.85, base / 2, Math.cos(a) * r * 0.85)), 0.18, base, 0.18, dark);
  }
  g.cyl(under(m, tr(0, base + h / 2, 0)), r * 2, r * 2, h, 24, col);
  g.ellipsoid(under(m, tr(0, base + h, 0)), r * 2, r * 0.7, r * 2, 16, col, 0.5);
  // square support frame at the footprint corners (matches the solid collision box)
  const fy = base + h * 0.62;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) dm.box(under(m, tr(sx * hx, fy / 2, sz * hz)), 0.12, fy, 0.12, dark);
  for (const y of [base * 0.6, fy - 0.06]) {
    for (const sz of [-1, 1]) dm.box(under(m, tr(0, y, sz * hz)), hx * 2, 0.1, 0.08, dark);
    for (const sx of [-1, 1]) dm.box(under(m, tr(sx * hx, y, 0)), 0.08, 0.1, hz * 2, dark);
  }
  // bands
  for (const f of [0.18, 0.5, 0.82]) dm.torus(under(m, tr(0, base + h * f, 0)), r * 2.02, 0.05, 28, dark);
  // ladder on +X side
  const lx = Math.min(r + 0.12, hx - 0.04);
  for (const z of [-0.22, 0.22]) dm.box(under(m, tr(lx, base + h / 2 + 0.2, z)), 0.05, h + 0.4, 0.05, dark);
  for (let y = base + 0.2; y < base + h + 0.4; y += 0.32) dm.box(under(m, tr(lx, y, 0)), 0.04, 0.04, 0.44, dark);
  // top hatch + vent
  g.cyl(under(m, tr(0, base + h + r * 0.32, 0)), 0.5, 0.55, 0.18, 12, col);
  ctx.b('metal').cyl(under(m, tr(r * 0.45, base + h + r * 0.25, 0)), 0.12, 0.12, 0.5, 8, ctx.c(C.steel));
  // outlet pipe
  g.cylX(under(m, tr(-r - 0.02, base + 0.35, 0)), 0.22, 0.12, 10, col);
  g.cylX(under(m, tr(-hx + 0.02, base + 0.35, 0)), 0.32, 0.06, 10, dark);
};

/** Rooftop ventilation unit with fan grille and louvres. */
export const vent: PropGenerator = (ctx, p, m, s) => {
  const w = 1.2 * s.x;
  const h = 0.75 * s.y;
  const d = 1.2 * s.z;
  const col = ctx.c(p.color ?? '#7b8085');
  const g = ctx.b('paint');
  boxOn(g, m, 0, 0, 0, w, h, d, col);
  // fan shroud + grille + hub
  g.cyl(under(m, tr(0, h + 0.08, 0)), w * 0.78, w * 0.8, 0.16, 20, col);
  ctx.b('grate').cyl(under(m, tr(0, h + 0.17, 0)), w * 0.72, w * 0.72, 0.02, 20, ctx.c('#3a3d40'));
  ctx.b('dark').cyl(under(m, tr(0, h + 0.1, 0)), 0.16, 0.16, 0.1, 10, ctx.c(C.charcoal));
  // louvres on +Z / -Z faces
  const lc = ctx.c(mixHex(p.color ?? '#7b8085', '#000000', 0.3));
  for (const sz of [-1, 1])
    for (let y = 0.15; y < h - 0.08; y += 0.11) g.box(under(m, tr(0, y, sz * (d / 2 + 0.015), sz * 0.6, 0, 0)), w * 0.85, 0.02, 0.08, lc);
  // feet
  ctx.b('dark').box(under(m, tr(0, 0.03, 0)), w + 0.1, 0.06, d + 0.1, ctx.c(C.charcoal));
};

/** Sagging cable(s) along local X, 6 m × s.x, sag 0.8 m × s.y. */
export const cable: PropGenerator = (ctx, _p, m, s) => {
  const L = 6 * s.x;
  const sag = 0.8 * s.y;
  const g = ctx.b('rubber');
  const col = ctx.c('#151617');
  cableShape(g, m, [-L / 2, 0, 0], [L / 2, 0, 0], sag, 0.05, 12, col);
  cableShape(g, m, [-L / 2, 0, 0.18], [L / 2, 0, 0.22], sag * 1.15, 0.035, 12, col);
  const dm = ctx.b('dark');
  for (const x of [-L / 2, L / 2]) dm.box(under(m, tr(x, 0, 0.1)), 0.14, 0.18, 0.4, ctx.c(C.steelDark));
};

/** Tower crane: lattice mast, jib (+Z), counter-jib with weights, cab, hook. */
export const crane: PropGenerator = (ctx, p, m, s) => {
  const H = 18 * s.y;
  const jib = 16 * s.z;
  const cj = 6 * s.z;
  const paint = ctx.c(p.color ?? C.hazard);
  const g = ctx.b('paint');
  const dark = ctx.c(C.steelDark);
  // footing
  boxOn(ctx.b('concrete'), m, 0, 0, 0, 3, 0.6, 3, ctx.c(C.concrete));
  lattice(g, m, 0.8, 0.6, H, 1.6, 0.09, paint);
  // slewing unit + cab
  boxOn(g, m, 0, H, 0, 2.0, 0.5, 2.0, paint);
  boxOn(ctx.b('dark'), m, 1.25, H - 0.6, 0.6, 1.2, 1.4, 1.4, ctx.c(C.offWhite));
  ctx.b('glass').box(under(m, tr(1.25, H + 0.1, 1.32)), 1.1, 0.7, 0.04, ctx.c('#384650'));
  // apex
  lattice(g, m, 0.5, H + 0.5, H + 4.5, 1.3, 0.07, paint);
  // jib & counter-jib
  boom(g, m, H + 0.5, 0, jib, 1.2, 1.1, 1.4, 0.07, paint);
  boom(g, m, H + 0.5, -cj, 0, 1.2, 0.8, 1.4, 0.07, paint);
  boxOn(ctx.b('concrete'), m, 0, H - 0.6, -cj + 0.9, 1.6, 1.4, 1.4, ctx.c('#6a6760'));
  // tie cables to apex
  rod(ctx.b('metal'), m, [0, H + 4.5, 0], [0, H + 1.6, jib * 0.7], 0.04, 4, dark);
  rod(ctx.b('metal'), m, [0, H + 4.5, 0], [0, H + 1.3, -cj + 0.5], 0.04, 4, dark);
  // trolley, hook cable, hook block
  const hz = jib * 0.62;
  boxOn(ctx.b('dark'), m, 0, H + 0.3, hz, 1.0, 0.25, 0.8, dark);
  const hookY = H * 0.45;
  rod(ctx.b('metal'), m, [-0.12, H + 0.3, hz], [-0.12, hookY + 0.5, hz], 0.03, 4, dark);
  rod(ctx.b('metal'), m, [0.12, H + 0.3, hz], [0.12, hookY + 0.5, hz], 0.03, 4, dark);
  boxOn(g, m, 0, hookY, hz, 0.45, 0.55, 0.3, paint);
  ctx.b('metal').torus(under(m, tr(0, hookY - 0.18, hz, 0, 0, PI / 2)), 0.32, 0.07, 10, dark);
  // beacon
  ctx.glow('#ff3b2e', 3).sphere(under(m, tr(0, H + 4.65, 0)), 0.22, 8);
};

/** Industrial furnace (≈4 × 5 × 4) with glowing mouth (+Z), chimney and side pipes. */
export const furnace: PropGenerator = (ctx, p, m, s) => {
  const w = 4 * s.x;
  const h = 4.2 * s.y;
  const d = 4 * s.z;
  const shell = ctx.c(p.color ?? '#2d2926');
  const g = ctx.b('rust');
  boxOn(g, m, 0, 0, 0, w, h, d, shell);
  // armour plates / ribs
  const dm = ctx.b('dark');
  const rib = ctx.c('#1d1b1a');
  for (let x = -w / 2 + 0.4; x <= w / 2 - 0.3; x += 0.8) dm.box(under(m, tr(x, h / 2, d / 2 + 0.05)), 0.14, h, 0.1, rib);
  for (const y of [0.5, h - 0.4]) dm.box(under(m, tr(0, y, 0)), w + 0.16, 0.22, d + 0.16, rib);
  // mouth frame + glowing door
  dm.box(under(m, tr(0, h * 0.35, d / 2 + 0.14)), w * 0.55, h * 0.4, 0.12, rib);
  ctx.glow('#ff6a1a', 3.6).box(under(m, tr(0, h * 0.35, d / 2 + 0.21)), w * 0.4, h * 0.28, 0.03);
  // hood + chimney
  boxOn(ctx.b('paint'), m, 0, h, 0, w * 0.7, 0.6, d * 0.7, ctx.c('#3a3633'));
  ctx.b('paint').cyl(under(m, tr(0, h + 0.6 + 2, 0)), 0.8, 1.0, 4, 14, ctx.c('#3a3633'));
  ctx.b('dark').torus(under(m, tr(0, h + 4.4, 0)), 0.86, 0.08, 14, rib);
  // side pipes
  for (const sx of [-1, 1]) {
    ctx.b('paint').cyl(under(m, tr(sx * (w / 2 + 0.25), h * 0.55, -d * 0.2)), 0.3, 0.3, h * 1.1, 10, ctx.c('#5a4a3c'));
    ctx.b('paint').cylX(under(m, tr(sx * (w / 2 + 0.12), h * 0.95, -d * 0.2)), 0.3, 0.3, 10, ctx.c('#5a4a3c'));
  }
};

/** Shipping-container details (corrugation, doors, castings) for a 6.06 × 2.59 × 2.44 box (length along Z). */
export const containerDetail: PropGenerator = (ctx, p, m, s) => {
  const L = 6.06 * s.z;
  const H = 2.59 * s.y;
  const W = 2.44 * s.x;
  const base = p.color ?? '#6d7275';
  const rib = ctx.c(mixHex(base, '#000000', 0.18));
  const g = ctx.b('paint');
  for (let z = -L / 2 + 0.25; z < L / 2 - 0.15; z += 0.3)
    for (const sx of [-1, 1]) g.box(under(m, tr(sx * (W / 2 + 0.02), H / 2, z)), 0.04, H - 0.3, 0.12, rib);
  // door end (+Z): lock rods & handles
  const dark = ctx.c(C.steelDark);
  const dm = ctx.b('dark');
  for (const x of [-W * 0.38, -W * 0.12, W * 0.12, W * 0.38]) {
    dm.cyl(under(m, tr(x, H / 2, L / 2 + 0.05)), 0.04, 0.04, H - 0.2, 6, dark);
    dm.box(under(m, tr(x + 0.06, H * 0.45, L / 2 + 0.08)), 0.14, 0.04, 0.04, dark);
  }
  g.box(under(m, tr(0, H / 2, L / 2 + 0.03)), 0.03, H - 0.2, 0.03, dark);
  // corner castings + top/bottom rails
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      for (const y of [0.09, H - 0.09]) dm.box(under(m, tr(sx * (W / 2 - 0.09), y, sz * (L / 2 - 0.09))), 0.2, 0.18, 0.2, dark);
  for (const sx of [-1, 1]) for (const y of [0.08, H - 0.08]) g.box(under(m, tr(sx * (W / 2), y, 0)), 0.08, 0.16, L, rib);
};

/** Diesel generator on a skid (1.4 × 1.4 × 2.4). */
export const generator: PropGenerator = (ctx, p, m, s) => {
  const w = 1.4 * s.x;
  const h = 1.4 * s.y;
  const d = 2.4 * s.z;
  const col = ctx.c(p.color ?? '#5d6a4a');
  const g = ctx.b('paint');
  const dark = ctx.c(C.charcoal);
  boxOn(ctx.b('dark'), m, 0, 0, 0, w + 0.1, 0.18, d + 0.1, dark);
  boxOn(g, m, 0, 0.18, 0, w, h - 0.3, d, col);
  // roof cap
  boxOn(g, m, 0, h - 0.12, 0, w + 0.06, 0.08, d + 0.06, ctx.c(mixHex(p.color ?? '#5d6a4a', '#000000', 0.2)));
  // louvres both sides
  const lc = ctx.c(mixHex(p.color ?? '#5d6a4a', '#000000', 0.45));
  for (const sx of [-1, 1])
    for (let y = 0.4; y < h - 0.35; y += 0.09) g.box(under(m, tr(sx * (w / 2 + 0.012), y, -d * 0.22, 0, 0, sx * 0.5)), 0.02, 0.05, d * 0.42, lc);
  // exhaust
  const mt = ctx.b('metal');
  mt.cyl(under(m, tr(w * 0.25, h + 0.25, -d * 0.3)), 0.12, 0.12, 0.7, 8, ctx.c('#4a4642'));
  mt.cyl(under(m, tr(w * 0.25, h + 0.62, -d * 0.3)), 0.16, 0.12, 0.08, 8, ctx.c('#2a2826'));
  // control panel (+Z end) with indicator LEDs
  boxOn(ctx.b('dark'), m, 0, 0.55, d / 2 + 0.04, w * 0.55, 0.5, 0.06, dark);
  ctx.glow('#46ff8a', 2).box(under(m, tr(-0.12, 0.92, d / 2 + 0.075)), 0.05, 0.05, 0.01);
  ctx.glow('#ffb020', 2).box(under(m, tr(0.0, 0.92, d / 2 + 0.075)), 0.05, 0.05, 0.01);
  // hazard stripe band
  g.box(under(m, tr(0, 0.28, d / 2 + 0.006)), w, 0.08, 0.01, ctx.c(C.hazard));
  // fuel cap on the roof
  mt.cyl(under(m, tr(-w * 0.25, h + 0.04, d * 0.25)), 0.14, 0.14, 0.08, 8, ctx.c(C.steelDark));
};

/** Forklift (1.2 × 2.2 × 2.6), forks at the front (+Z). */
export const forklift: PropGenerator = (ctx, p, m, s) => {
  const sm = under(m, tr(0, 0, 0, 0, 0, 0, s.x, s.y, s.z));
  const paint = ctx.c(p.color ?? '#d9a21b');
  const g = ctx.b('paint');
  const dark = ctx.c(C.charcoal);
  const dm = ctx.b('dark');
  // chassis
  g.prism(sm, [0.25, -1.05, 0.25, 0.75, 0.95, 0.6, 1.05, 0.2, 1.05, -0.7, 0.9, -1.05], 1.1, paint);
  // counterweight
  g.prism(sm, [0.3, -1.25, 0.3, -0.75, 1.25, -0.75, 1.25, -1.1, 1.05, -1.25], 1.12, ctx.c(C.graphite));
  // overhead guard
  for (const x of [-0.5, 0.5]) {
    strut(dm, sm, [x, 1.0, 0.55], [x, 2.15, 0.35], 0.07, dark);
    strut(dm, sm, [x, 1.0, -0.65], [x, 2.15, -0.65], 0.07, dark);
  }
  boxOn(dm, sm, 0, 2.12, -0.15, 1.08, 0.06, 1.1, dark);
  for (let z = -0.55; z <= 0.3; z += 0.21) dm.box(under(sm, tr(0, 2.1, z)), 1.0, 0.04, 0.05, dark);
  // seat + steering
  boxOn(ctx.b('rubber'), sm, 0, 1.05, -0.35, 0.5, 0.12, 0.45, ctx.c('#202224'));
  ctx.b('rubber').box(under(sm, tr(0, 1.4, -0.58, -0.25, 0, 0)), 0.5, 0.5, 0.1, ctx.c('#202224'));
  dm.cyl(under(sm, tr(0, 1.25, 0.35, 0.6, 0, 0)), 0.04, 0.04, 0.4, 6, dark);
  dm.torus(under(sm, tr(0, 1.42, 0.45, 0.6 - PI / 2 + PI / 2, 0, 0)), 0.32, 0.03, 12, dark);
  // mast + carriage + forks
  const mx = 0.36;
  for (const x of [-mx, mx]) dm.box(under(sm, tr(x, 1.15, 1.12)), 0.09, 2.2, 0.12, dark);
  dm.box(under(sm, tr(0, 2.2, 1.12)), mx * 2 + 0.09, 0.08, 0.12, dark);
  dm.box(under(sm, tr(0, 0.55, 1.22)), 0.9, 0.35, 0.06, dark);
  for (const x of [-0.25, 0.25]) {
    dm.box(under(sm, tr(x, 0.42, 1.25)), 0.1, 0.5, 0.05, ctx.c(C.steelDark));
    dm.box(under(sm, tr(x, 0.18, 1.75)), 0.1, 0.04, 1.0, ctx.c(C.steelDark));
  }
  // wheels
  const rb = ctx.b('rubber');
  const tire = ctx.c(C.rubber);
  for (const [z, d] of [
    [0.7, 0.62],
    [-0.8, 0.5],
  ] as Array<[number, number]>)
    for (const sx of [-1, 1]) {
      rb.cylX(under(sm, tr(sx * 0.5, d / 2, z)), d, 0.24, 14, tire);
      ctx.b('metal').cylX(under(sm, tr(sx * 0.63, d / 2, z)), d * 0.5, 0.02, 10, ctx.c('#8a8a82'));
    }
  // amber beacon + rear lights
  ctx.glow('#ffb020', 2.4).sphere(under(sm, tr(0.42, 2.22, -0.62)), 0.12, 6);
  ctx.glow('#ff3b2e', 1.6).box(under(sm, tr(-0.4, 0.95, -1.26)), 0.12, 0.06, 0.02);
  ctx.glow('#ff3b2e', 1.6).box(under(sm, tr(0.4, 0.95, -1.26)), 0.12, 0.06, 0.02);
};

/** Freight boxcar on two bogies (≈ 3 × 4.2 × 14), origin on the rail top. */
export const trainCar: PropGenerator = (ctx, p, m, s) => {
  const L = 14 * s.z;
  const W = 2.9 * s.x;
  const y0 = 1.25;
  const H = 2.85 * s.y;
  const body = p.color ?? '#6b3326';
  const bc = ctx.c(body);
  const rib = ctx.c(mixHex(body, '#000000', 0.22));
  const g = ctx.b('paint');
  boxOn(g, m, 0, y0, 0, W, H, L, bc);
  // curved roof (prism along X → rotate to run along Z)
  const rm = under(m, tr(0, 0, 0, 0, PI / 2, 0));
  g.prism(rm, [y0 + H, -W / 2 - 0.05, y0 + H + 0.25, -W / 3, y0 + H + 0.34, 0, y0 + H + 0.25, W / 3, y0 + H, W / 2 + 0.05], L + 0.1, rib);
  // vertical ribs
  for (let z = -L / 2 + 0.4; z <= L / 2 - 0.3; z += 0.75)
    for (const sx of [-1, 1]) g.box(under(m, tr(sx * (W / 2 + 0.03), y0 + H / 2, z)), 0.06, H, 0.1, rib);
  // sliding doors with rails and handles
  const dm = ctx.b('dark');
  const dark = ctx.c(C.charcoal);
  for (const sx of [-1, 1]) {
    g.box(under(m, tr(sx * (W / 2 + 0.08), y0 + H * 0.47, 0.9)), 0.05, H * 0.88, 2.4, ctx.c(mixHex(body, '#000000', 0.1)));
    dm.box(under(m, tr(sx * (W / 2 + 0.12), y0 + H * 0.93, 0)), 0.06, 0.08, 5.2, dark);
    dm.box(under(m, tr(sx * (W / 2 + 0.12), y0 + 0.05, 0)), 0.06, 0.08, 5.2, dark);
    dm.cyl(under(m, tr(sx * (W / 2 + 0.12), y0 + H * 0.45, -0.25)), 0.05, 0.05, 1.2, 6, dark);
  }
  // underframe, couplers, ladders
  boxOn(dm, m, 0, y0 - 0.3, 0, W * 0.8, 0.3, L, dark);
  for (const sz of [-1, 1]) {
    dm.box(under(m, tr(0, y0 - 0.15, sz * (L / 2 + 0.35))), 0.3, 0.25, 0.7, dark);
    for (let y = y0 + 0.2; y < y0 + H; y += 0.4) dm.box(under(m, tr(W * 0.35, y, sz * (L / 2 + 0.06))), 0.5, 0.04, 0.04, dark);
  }
  // bogies
  const rb = ctx.b('metal');
  for (const sz of [-1, 1]) {
    const bz = sz * (L / 2 - 2.2);
    boxOn(dm, m, 0, 0.45, bz, W * 0.75, 0.4, 2.6, dark);
    for (const dz of [-0.85, 0.85])
      for (const sx of [-1, 1]) rb.cylX(under(m, tr(sx * 0.72, 0.45, bz + dz)), 0.9, 0.14, 16, ctx.c('#3d3a36'));
    for (const sx of [-1, 1]) dm.box(under(m, tr(sx * 0.9, 0.55, bz)), 0.12, 0.35, 2.4, dark);
  }
  // stencil plate
  ctx.b('plastic').box(under(m, tr(W / 2 + 0.07, y0 + 0.5, -L * 0.3)), 0.01, 0.4, 1.2, ctx.c(C.offWhite));
};

/** Abandoned car / SUV (1.9 × 1.55 × 4.4). Front = +Z. */
export const vehicle: PropGenerator = (ctx, p, m, s) => {
  const sm = under(m, tr(0, 0, 0, 0, 0, 0, s.x, s.y, s.z));
  const body = p.color ?? '#5a6066';
  const bc = ctx.c(body);
  const g = ctx.b('paint');
  // lower body (side profile y,z) — convex: bumpers slanted
  g.prism(sm, [0.32, -2.2, 0.32, 2.2, 0.62, 2.22, 0.95, 2.1, 1.02, 1.0, 1.02, -1.6, 0.98, -2.1, 0.6, -2.22], 1.86, bc);
  // cabin (convex trapezoid)
  g.prism(sm, [1.0, -1.75, 1.0, 1.2, 1.55, 0.8, 1.55, -1.45, 1.45, -1.75], 1.72, bc);
  // windows: glass side panes slightly outside the cabin
  const gl = ctx.b('glass');
  const tint = ctx.c('#1d2a33');
  for (const sx of [-1, 1]) gl.prism(under(sm, tr(sx * 0.865, 0, 0)), [1.08, -1.6, 1.08, 1.08, 1.49, 0.78, 1.5, -1.35], 0.02, tint);
  gl.box(under(sm, tr(0, 1.29, 1.02, -0.63, 0, 0)), 1.56, 0.6, 0.02, tint);
  gl.box(under(sm, tr(0, 1.27, -1.62, 0.3, 0, 0)), 1.45, 0.42, 0.02, tint);
  // dark trims: bumpers, grille, sills
  const dm = ctx.b('dark');
  const trim = ctx.c(C.charcoal);
  dm.box(under(sm, tr(0, 0.42, 2.2)), 1.9, 0.18, 0.1, trim);
  dm.box(under(sm, tr(0, 0.42, -2.2)), 1.9, 0.18, 0.1, trim);
  dm.box(under(sm, tr(0, 0.75, 2.2)), 1.2, 0.22, 0.04, trim);
  for (const sx of [-1, 1]) dm.box(under(sm, tr(sx * 0.94, 0.4, 0)), 0.06, 0.12, 3.0, trim);
  // lights (dead): lenses
  const pl = ctx.b('plastic');
  for (const sx of [-1, 1]) {
    pl.box(under(sm, tr(sx * 0.68, 0.82, 2.2)), 0.36, 0.14, 0.04, ctx.c('#cfcac0'));
    pl.box(under(sm, tr(sx * 0.7, 0.86, -2.21)), 0.3, 0.14, 0.04, ctx.c('#6a1a16'));
  }
  // wheels with arches
  const rb = ctx.b('rubber');
  const tire = ctx.c(C.rubber);
  const rim = ctx.c('#6c6f72');
  for (const z of [1.38, -1.38])
    for (const sx of [-1, 1]) {
      rb.cylX(under(sm, tr(sx * 0.8, 0.36, z)), 0.72, 0.26, 16, tire);
      ctx.b('metal').cylX(under(sm, tr(sx * 0.935, 0.36, z)), 0.42, 0.02, 10, rim);
      dm.box(under(sm, tr(sx * 0.9, 0.78, z)), 0.12, 0.08, 0.95, trim);
    }
  // mirrors + roof rails
  for (const sx of [-1, 1]) {
    dm.box(under(sm, tr(sx * 0.98, 1.12, 1.05)), 0.14, 0.1, 0.06, trim);
    dm.box(under(sm, tr(sx * 0.62, 1.6, -0.8)), 0.05, 0.05, 1.2, trim);
  }
  // grime: slightly darker hood panel line
  g.box(under(sm, tr(0, 1.025, 1.55)), 1.5, 0.01, 1.0, ctx.c(mixHex(body, '#000000', 0.12)));
};

/** Exported for the generic fallback & reuse. */
export function equipmentBox(ctx: Parameters<PropGenerator>[0], m: Matrix, w: number, h: number, d: number, color: string): void {
  const g = ctx.b('paint');
  boxOn(g, m, 0, 0, 0, w, h * 0.85, d, ctx.c(color));
  boxOn(g, m, 0, h * 0.85, 0, w + 0.04, h * 0.15, d + 0.04, ctx.c(mixHex(color, '#000000', 0.25)));
  const dm = ctx.b('dark');
  for (const sx of [-1, 1]) dm.box(under(m, tr(sx * (w / 2 + 0.03), h * 0.6, 0)), 0.04, 0.06, d * 0.4, ctx.c(C.charcoal));
  legs(dm, m, w / 2 - 0.05, d / 2 - 0.05, 0, 0.05, 0.1, ctx.c(C.charcoal));
}
