/**
 * Interior prop generators: console, desk, monitor, server_rack, plus the generic fallback.
 */
import { tr, under } from '../geo';
import { PROP_COLORS as C, type PropGenerator, mixHex } from './common';
import { boxOn, legs } from './shapes';

/** Control console (1.2 × 1.1 × 0.7): cabinet, slanted desk with screens and buttons. Operator side = +Z. */
export const consoleProp: PropGenerator = (ctx, p, m, s) => {
  const sm = under(m, tr(0, 0, 0, 0, 0, 0, s.x, s.y, s.z));
  const body = p.color ?? '#3b4247';
  const g = ctx.b('paint');
  g.prism(sm, [0, -0.35, 0, 0.3, 0.78, 0.35, 0.9, 0.1, 1.1, -0.2, 1.1, -0.35], 1.2, ctx.c(body));
  ctx.b('dark').box(under(sm, tr(0, 0.05, 0.36)), 1.16, 0.1, 0.02, ctx.c(C.charcoal));
  // slanted control surface (normal tilted towards +Z/up)
  const top = under(sm, tr(0, 0.86, 0.22, -1.05, 0, 0));
  ctx.b('dark').box(top, 1.12, 0.32, 0.02, ctx.c(C.charcoal));
  const screen = p.color === undefined ? '#58c8ff' : '#58c8ff';
  ctx.glow(screen, 1.4).box(under(top, tr(-0.28, 0, 0.012)), 0.42, 0.22, 0.005);
  ctx.glow('#ffb020', 1.2).box(under(top, tr(0.28, 0.04, 0.012)), 0.3, 0.12, 0.005);
  const btn = ['#46ff8a', '#ff3b2e', '#ffb020', '#cfe6ff'];
  for (let i = 0; i < 4; i++) ctx.glow(btn[i] as string, 2).box(under(top, tr(0.16 + i * 0.08, -0.09, 0.015)), 0.04, 0.04, 0.01);
  // upper screen bank
  boxOn(ctx.b('dark'), sm, 0, 1.1, -0.25, 1.1, 0.06, 0.12, ctx.c(C.charcoal));
  ctx.b('dark').box(under(sm, tr(0, 1.36, -0.24, 0.15, 0, 0)), 0.9, 0.46, 0.06, ctx.c(C.charcoal));
  ctx.glow('#3c9cff', 1.1).box(under(sm, tr(0, 1.36, -0.205, 0.15, 0, 0)), 0.82, 0.38, 0.005);
};

/** Office desk (1.6 × 0.75 × 0.8) with drawer unit. */
export const desk: PropGenerator = (ctx, p, m, s) => {
  const sm = under(m, tr(0, 0, 0, 0, 0, 0, s.x, s.y, s.z));
  const top = ctx.c(p.color ?? '#6b6862');
  const metal = ctx.c(C.steelDark);
  ctx.b('plastic').box(under(sm, tr(0, 0.73, 0)), 1.6, 0.04, 0.8, top);
  legs(ctx.b('metal'), sm, 0.74, 0.34, 0, 0.71, 0.05, metal);
  boxOn(ctx.b('paint'), sm, 0.5, 0, 0, 0.42, 0.68, 0.7, ctx.c('#4a4e52'));
  for (const y of [0.15, 0.38, 0.6]) ctx.b('dark').box(under(sm, tr(0.5, y, 0.355)), 0.2, 0.03, 0.02, metal);
  ctx.b('paint').box(under(sm, tr(-0.2, 0.4, -0.37)), 1.1, 0.5, 0.02, ctx.c('#4a4e52'));
  // keyboard + papers
  ctx.b('dark').box(under(sm, tr(-0.15, 0.76, 0.18)), 0.45, 0.02, 0.15, ctx.c(C.charcoal));
  ctx.b('plastic').box(under(sm, tr(0.35, 0.755, 0.1, 0, 0.3, 0)), 0.22, 0.005, 0.3, ctx.c(C.offWhite));
};

/** Monitor on a stand (0.55 × 0.35 screen). Screen faces +Z. */
export const monitor: PropGenerator = (ctx, p, m, s) => {
  const sm = under(m, tr(0, 0, 0, 0, 0, 0, s.x, s.y, s.z));
  const dark = ctx.c(C.charcoal);
  ctx.b('dark').box(under(sm, tr(0, 0.01, 0)), 0.24, 0.02, 0.18, dark);
  ctx.b('dark').box(under(sm, tr(0, 0.16, -0.03)), 0.05, 0.3, 0.04, dark);
  ctx.b('dark').box(under(sm, tr(0, 0.34, 0, -0.05, 0, 0)), 0.58, 0.37, 0.04, dark);
  ctx.glow(p.color ?? '#58c8ff', 1.2).box(under(sm, tr(0, 0.345, 0.022, -0.05, 0, 0)), 0.53, 0.31, 0.004);
};

/** Server rack (0.6 × 2 × 1): cabinet, grated door, LED rows. Front = +Z. */
export const serverRack: PropGenerator = (ctx, p, m, s) => {
  const sm = under(m, tr(0, 0, 0, 0, 0, 0, s.x, s.y, s.z));
  const body = ctx.c(p.color ?? '#202326');
  boxOn(ctx.b('paint'), sm, 0, 0, 0, 0.6, 2.0, 1.0, body);
  // units behind the door
  for (let i = 0; i < 10; i++) {
    const y = 0.2 + i * 0.17;
    ctx.b('dark').box(under(sm, tr(0, y, 0.47)), 0.5, 0.13, 0.04, ctx.c('#2e3236'));
    ctx.glow(i % 3 === 0 ? '#ffb020' : '#46ff8a', 2.2).box(under(sm, tr(-0.18, y + 0.03, 0.495)), 0.05, 0.015, 0.01);
    ctx.glow('#3c9cff', 1.8).box(under(sm, tr(-0.1, y + 0.03, 0.495)), 0.02, 0.015, 0.01);
  }
  ctx.b('grate').box(under(sm, tr(0, 1.0, 0.515)), 0.56, 1.9, 0.01, ctx.c('#3a3e42'));
  ctx.b('metal').box(under(sm, tr(0.24, 1.0, 0.53)), 0.02, 0.3, 0.03, ctx.c(C.steel));
  ctx.b('dark').box(under(sm, tr(0, 2.02, 0)), 0.62, 0.04, 1.02, ctx.c(C.charcoal));
};

/** Generic fallback for unknown prop kinds: a neutral equipment case sized by the scale. */
export const generic: PropGenerator = (ctx, p, m, s) => {
  const w = 1 * s.x;
  const h = 1 * s.y;
  const d = 1 * s.z;
  const col = p.color ?? '#5b6166';
  const g = ctx.b('paint');
  boxOn(g, m, 0, 0.06, 0, w, h * 0.8 - 0.06, d, ctx.c(col));
  boxOn(g, m, 0, h * 0.8, 0, w + 0.03, h * 0.2, d + 0.03, ctx.c(mixHex(col, '#000000', 0.25)));
  legs(ctx.b('dark'), m, w / 2 - 0.06, d / 2 - 0.06, 0, 0.06, 0.1, ctx.c(C.charcoal));
  ctx.b('plastic').box(under(m, tr(0, h * 0.45, d / 2 + 0.006)), w * 0.5, h * 0.12, 0.01, ctx.c(C.amber));
};
