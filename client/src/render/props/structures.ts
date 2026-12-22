/**
 * Structure / street prop generators: lamp, antenna, satellite_dish, railing, fence, light_strip,
 * tree_dead, helipad_marking, crate, barrel, sign (frame + atlas request), water_surface (request).
 */
import { tr, under } from '../geo';
import { PROP_COLORS as C, type PropGenerator, mixHex } from './common';
import { alignY, boxOn, flatRing, lattice, rod, strut } from './shapes';

const PI = Math.PI;

/** Yard / street lamp standing on the ground: pole, arm towards +Z, head with emissive lens. */
export const lamp: PropGenerator = (ctx, p, m, s) => {
  const H = 6 * s.y;
  const dark = ctx.c(C.graphite);
  const g = ctx.b('paint');
  boxOn(ctx.b('concrete'), m, 0, 0, 0, 0.5, 0.25, 0.5, ctx.c('#6d6a64'));
  g.cyl(under(m, tr(0, 0.25 + H / 2, 0)), 0.11, 0.17, H, 10, dark);
  g.cyl(under(m, tr(0, 0.6, 0)), 0.22, 0.22, 0.5, 10, dark);
  // arm and head
  const armL = 1.3;
  strut(g, m, [0, H + 0.1, 0], [0, H + 0.35, armL], 0.08, dark);
  strut(g, m, [0, H - 0.5, 0], [0, H + 0.3, armL * 0.6], 0.05, dark);
  g.box(under(m, tr(0, H + 0.33, armL + 0.15)), 0.36, 0.14, 0.62, dark);
  const lens = p.color ?? '#ffd9a8';
  ctx.glow(lens, 3.2).box(under(m, tr(0, H + 0.25, armL + 0.15)), 0.28, 0.02, 0.5);
  // service box
  g.box(under(m, tr(0, 1.4, 0.1)), 0.2, 0.35, 0.12, ctx.c(C.steelDark));
};

/** Lattice antenna mast (≈ 9 m × s.y) with dishes and a red beacon. */
export const antenna: PropGenerator = (ctx, p, m, s) => {
  const H = 9 * s.y;
  const col = ctx.c(p.color ?? '#9a9ea2');
  const g = ctx.b('metal');
  boxOn(ctx.b('concrete'), m, 0, 0, 0, 1.4, 0.3, 1.4, ctx.c('#6d6a64'));
  lattice(g, m, 0.35, 0.3, H, 1.0, 0.05, col);
  g.cyl(under(m, tr(0, H + 1.2, 0)), 0.05, 0.08, 2.4, 6, col);
  // panel antennas
  const pl = ctx.b('plastic');
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2;
    pl.box(under(m, tr(Math.sin(a) * 0.48, H - 0.6, Math.cos(a) * 0.48, 0, a, 0)), 0.25, 1.1, 0.1, ctx.c(C.offWhite));
  }
  // small dish facing +Z
  g.cyl(under(m, tr(0, H * 0.7, 0.55, PI / 2 - 0.15, 0, 0)), 0.7, 0.15, 0.18, 14, ctx.c(C.offWhite));
  // guy cables
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2 + 0.5;
    rod(ctx.b('rubber'), m, [0, H * 0.8, 0], [Math.sin(a) * H * 0.45, 0.05, Math.cos(a) * H * 0.45], 0.02, 3, ctx.c('#222'));
  }
  ctx.glow('#ff3b2e', 3).sphere(under(m, tr(0, H + 2.45, 0)), 0.16, 6);
};

/** Satellite dish on a pedestal (4 × 4.5 × 4), reflector looking towards +Z and up. */
export const satelliteDish: PropGenerator = (ctx, p, m, s) => {
  const sm = under(m, tr(0, 0, 0, 0, 0, 0, s.x, s.y, s.z));
  const white = ctx.c(p.color ?? '#d6d2c8');
  const dark = ctx.c(C.steelDark);
  // 4 x 4 pad + perimeter railing: the whole solid collision footprint reads as an enclosure
  boxOn(ctx.b('concrete'), sm, 0, 0, 0, 4, 0.22, 4, ctx.c('#77736c'));
  boxOn(ctx.b('concrete'), sm, 0, 0.22, 0, 2.6, 0.3, 2.6, ctx.c('#6c6862'));
  {
    const rc = ctx.c(C.hazard);
    const pc = ctx.c(C.steel);
    const rm = ctx.b('paint');
    const e = 1.94;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) rm.box(under(sm, tr(sx * e, 0.22 + 0.5, sz * e)), 0.07, 1.0, 0.07, pc);
    for (const sd of [-1, 1]) {
      rm.box(under(sm, tr(0, 0.22 + 0.5, sd * e)), 0.05, 1.0, 0.05, pc);
      rm.box(under(sm, tr(sd * e, 0.22 + 0.5, 0)), 0.05, 1.0, 0.05, pc);
    }
    for (const y of [0.22 + 0.98, 0.22 + 0.5]) {
      const col = y > 1 ? rc : pc;
      for (const sz of [-1, 1]) rm.box(under(sm, tr(0, y, sz * e)), e * 2, 0.05, 0.05, col);
      for (const sx of [-1, 1]) rm.box(under(sm, tr(sx * e, y, 0)), 0.05, 0.05, e * 2, col);
    }
  }
  const g = ctx.b('paint');
  g.cyl(under(sm, tr(0, 1.3, 0)), 0.6, 0.9, 1.8, 14, white);
  boxOn(ctx.b('dark'), sm, 0, 2.15, 0, 1.0, 0.35, 1.0, dark);
  // yoke arms
  for (const sx of [-1, 1]) ctx.b('dark').box(under(sm, tr(sx * 0.45, 2.75, 0)), 0.14, 1.0, 0.4, dark);
  // reflector: shallow bowl (frustum) tilted 40° up, centred at height 3.1
  const tilt = -0.7;
  const dm = under(sm, tr(0, 3.1, 0.05, PI / 2 + tilt, 0, 0));
  g.cyl(under(dm, tr(0, 0.25, 0)), 3.9, 1.0, 0.5, 28, white);
  ctx.b('dark').cyl(under(dm, tr(0, 0.51, 0)), 3.6, 3.6, 0.02, 28, ctx.c('#9b978e'));
  // feed struts + receiver
  const feed: [number, number, number] = [0, 1.75, 0];
  const strutCol = ctx.c(C.steel);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2;
    rod(ctx.b('metal'), dm, [Math.sin(a) * 1.6, 0.5, Math.cos(a) * 1.6], feed, 0.05, 4, strutCol);
  }
  ctx.b('dark').cyl(under(dm, tr(feed[0], feed[1], feed[2])), 0.22, 0.3, 0.35, 10, dark);
  ctx.glow('#ff3b2e', 2.5).sphere(under(dm, tr(0, 1.98, 0)), 0.08, 6);
};

/** Railing along local X: 2 m × s.x, 1.05 m tall. */
export const railing: PropGenerator = (ctx, p, m, s) => {
  const L = 2 * s.x;
  const H = 1.05 * s.y;
  const col = ctx.c(p.color ?? '#5d646b');
  const g = ctx.b('paint');
  const n = Math.max(1, Math.round(L / 1.2));
  for (let i = 0; i <= n; i++) g.box(under(m, tr(-L / 2 + (i / n) * L, H / 2, 0)), 0.05, H, 0.05, col);
  g.box(under(m, tr(0, H, 0)), L + 0.05, 0.06, 0.06, col);
  g.box(under(m, tr(0, H * 0.5, 0)), L, 0.04, 0.04, col);
  g.box(under(m, tr(0, 0.08, 0)), L, 0.12, 0.02, ctx.c(C.hazard));
};

/** Chain-link fence along local X: 3 m × s.x, 2.2 m × s.y, with barbed top. */
export const fence: PropGenerator = (ctx, p, m, s) => {
  const L = 3 * s.x;
  const H = 2.2 * s.y;
  const post = ctx.c(p.color ?? '#6a6f73');
  const g = ctx.b('metal');
  const n = Math.max(1, Math.round(L / 2.5));
  for (let i = 0; i <= n; i++) {
    const x = -L / 2 + (i / n) * L;
    g.cyl(under(m, tr(x, H / 2, 0)), 0.07, 0.07, H, 6, post);
    strut(g, m, [x, H, 0], [x, H + 0.35, -0.25], 0.03, post);
  }
  g.cylX(under(m, tr(0, H - 0.05, 0)), 0.05, L, 6, post);
  g.cylX(under(m, tr(0, 0.1, 0)), 0.04, L, 6, post);
  ctx.b('grate').box(under(m, tr(0, H / 2, 0)), L, H - 0.1, 0.01, ctx.c('#8a8f93'));
  for (const k of [0.12, 0.24, 0.35]) ctx.b('rubber').cylX(under(m, tr(0, H + k, -k * 0.7)), 0.015, L, 3, ctx.c('#555'));
};

/** Emissive light strip along local X (2 m × s.x) in a dark housing. */
export const lightStrip: PropGenerator = (ctx, p, m, s) => {
  const L = 2 * s.x;
  ctx.b('dark').box(under(m, tr(0, 0, 0)), L + 0.06, 0.08, 0.1, ctx.c(C.charcoal));
  ctx.glow(p.color ?? '#cfe6ff', 3).box(under(m, tr(0, -0.045, 0)), L, 0.012, 0.06);
};

/** Dead tree (0.5 × 5 × 0.5): tapered trunk with deterministic crooked branches. */
export const treeDead: PropGenerator = (ctx, p, m, s) => {
  const H = 5 * s.y;
  const bark = ctx.c(p.color ?? '#3d3631');
  const g = ctx.b('wood');
  // trunk in 3 crooked segments
  let x = 0,
    y = 0,
    z = 0;
  let d = 0.42 * s.x;
  const pts: Array<[number, number, number, number]> = [];
  for (let i = 0; i < 4; i++) {
    const nx = x + ctx.r(-0.25, 0.25);
    const nz = z + ctx.r(-0.25, 0.25);
    const ny = y + H / 4;
    const nd = d * 0.72;
    const { m: am, len } = alignY(x, y, z, nx, ny, nz);
    g.cyl(under(m, am), nd, d, len + 0.05, 8, bark);
    pts.push([nx, ny, nz, nd]);
    x = nx;
    y = ny;
    z = nz;
    d = nd;
  }
  // branches
  for (let i = 0; i < 6; i++) {
    const base = pts[Math.min(pts.length - 1, 1 + (i % 3))] as [number, number, number, number];
    const a = ctx.r(0, PI * 2);
    const l = ctx.r(0.8, 1.8) * s.y;
    const by = base[1] - ctx.r(0, H * 0.18);
    const ex = base[0] + Math.sin(a) * l;
    const ez = base[2] + Math.cos(a) * l;
    const ey = by + l * ctx.r(0.4, 0.9);
    rod(g, m, [base[0], by, base[2]], [ex, ey, ez], base[3] * 0.45, 6, bark);
    rod(g, m, [ex, ey, ez], [ex + Math.sin(a + 0.8) * l * 0.4, ey + l * 0.3, ez + Math.cos(a + 0.8) * l * 0.4], base[3] * 0.25, 5, bark);
  }
  // roots
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + 0.4;
    rod(g, m, [0, 0.25, 0], [Math.sin(a) * 0.6, -0.05, Math.cos(a) * 0.6], 0.16, 5, bark);
  }
};

/** Painted helipad: ring + "H" + edge markers, radius 6 m × s.x, lying on the ground. */
export const helipadMarking: PropGenerator = (ctx, p, m, s) => {
  const R = 6 * s.x;
  const paint = ctx.c(p.color ?? '#d9d5cb');
  const g = ctx.b('plastic');
  const y = 0.012;
  flatRing(g, m, y, R * 0.82, 0.35, 0.012, 40, paint);
  const hs = R * 0.38;
  g.box(under(m, tr(-hs * 0.5, y, 0)), hs * 0.18, 0.012, hs * 1.3, paint);
  g.box(under(m, tr(hs * 0.5, y, 0)), hs * 0.18, 0.012, hs * 1.3, paint);
  g.box(under(m, tr(0, y, 0)), hs, 0.012, hs * 0.18, paint);
  const amber = ctx.c(C.hazard);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * PI * 2;
    g.box(under(m, tr(Math.sin(a) * R, y, Math.cos(a) * R, 0, a, 0)), 0.9, 0.012, 0.25, amber);
  }
  // perimeter landing lights
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2 + PI / 8;
    ctx.glow('#46ff8a', 2.2).cyl(under(m, tr(Math.sin(a) * (R + 0.4), 0.05, Math.cos(a) * (R + 0.4))), 0.14, 0.18, 0.1, 8);
  }
};

/** Wooden crate (1.2 m × scale) with frame planks. */
export const crate: PropGenerator = (ctx, p, m, s) => {
  const w = 1.2 * s.x;
  const h = 1.2 * s.y;
  const d = 1.2 * s.z;
  const wood = p.color ?? C.wood;
  const g = ctx.b('wood');
  boxOn(g, m, 0, 0, 0, w * 0.96, h * 0.96, d * 0.96, ctx.c(wood));
  const frame = ctx.c(mixHex(wood, '#000000', 0.25));
  const t = 0.09;
  // edge frame (12 edges)
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) g.box(under(m, tr((sx * (w - t)) / 2, h / 2, (sz * (d - t)) / 2)), t, h, t, frame);
  for (const y of [t / 2, h - t / 2]) {
    for (const sz of [-1, 1]) g.box(under(m, tr(0, y, (sz * (d - t)) / 2)), w, t, t, frame);
    for (const sx of [-1, 1]) g.box(under(m, tr((sx * (w - t)) / 2, y, 0)), t, t, d, frame);
  }
  // diagonal braces on ±Z faces
  for (const sz of [-1, 1]) strut(g, m, [-w / 2 + t, t, (sz * d) / 2], [w / 2 - t, h - t, (sz * d) / 2], t * 0.8, frame);
};

/** Steel drum (0.62 × 0.92). */
export const barrel: PropGenerator = (ctx, p, m, s) => {
  const r = 0.6 * Math.min(s.x, s.z);
  const h = 0.92 * s.y;
  const col = p.color ?? '#3a5f8a';
  const g = ctx.b('paint');
  g.cyl(under(m, tr(0, h / 2, 0)), r, r, h - 0.02, 18, ctx.c(col));
  const rim = ctx.c(mixHex(col, '#000000', 0.3));
  for (const y of [0.02, h * 0.33, h * 0.66, h - 0.02]) g.torus(under(m, tr(0, y, 0)), r + 0.01, 0.025, 18, rim);
  g.cyl(under(m, tr(0.12, h + 0.005, 0.1)), 0.07, 0.07, 0.03, 8, rim);
  // warning label band
  ctx.b('plastic').cyl(under(m, tr(0, h * 0.5, 0)), r + 0.006, r + 0.006, 0.16, 18, ctx.c(C.offWhite, 0.9));
};

/** Sign frame; the text face is rendered from the shared sign atlas (request pushed to ctx.signs). */
export const sign: PropGenerator = (ctx, p, m, s) => {
  const text = (p.text ?? 'ZERO FRONT').slice(0, 48);
  const lines = text.split('\n');
  const longest = Math.max(...lines.map((l) => l.length));
  const w = Math.min(6, Math.max(1.0, 0.24 * longest + 0.5)) * s.x;
  const h = (0.55 + 0.3 * (lines.length - 1)) * s.y;
  const g = ctx.b('dark');
  g.box(under(m, tr(0, 0, -0.03)), w + 0.08, h + 0.08, 0.06, ctx.c(C.charcoal));
  // mounting brackets
  for (const sx of [-1, 1]) g.box(under(m, tr(sx * w * 0.35, 0, -0.09)), 0.06, h * 0.6, 0.08, ctx.c(C.steelDark));
  ctx.signs.push({ text, color: p.color ?? '#e0e0e0', m: under(m, tr(0, 0, 0.002)), w, h });
};

/** Water plane request (rendered by the map renderer with an animated material). */
export const waterSurface: PropGenerator = (ctx, p, _m, s) => {
  ctx.water.push({ x: p.pos.x, y: p.pos.y, z: p.pos.z, sx: 10 * s.x, sz: 10 * s.z, rotY: p.rotY ?? 0, color: p.color ?? '#0f2a33' });
};
