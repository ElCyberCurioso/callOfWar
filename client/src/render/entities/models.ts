/**
 * Procedural entity templates (geometry only). Units: metres. Forward = local +Z, up = +Y.
 * Origins: throwables / drones / gunship / tags = object centre; deployables, turret, crate,
 * bomb, markers = ground contact point. Animated sub-parts are separate templates.
 */
import { tr } from '../geo';
import { PROP_COLORS as C } from '../props/common';
import { rod, strut } from '../props/shapes';
import type { TplCtx } from './parts';

const PI = Math.PI;
const I = tr();

export type TemplateBuilder = (t: TplCtx) => void;

// ------------------------------------------------------------------ throwables (centred)

const frag: TemplateBuilder = (t) => {
  t.b('paint').ellipsoid(tr(0, 0, 0), 0.085, 0.1, 0.085, 10, t.c('#4d5636'));
  t.b('dark').cyl(tr(0, 0.058, 0), 0.034, 0.04, 0.03, 8, t.c(C.charcoal));
  t.b('metal').box(tr(0.032, 0.02, 0, 0, 0, -0.25), 0.012, 0.09, 0.022, t.c(C.steel));
  t.b('metal').torus(tr(-0.03, 0.072, 0, PI / 2, 0, 0), 0.03, 0.005, 10, t.c(C.steel));
  t.g().torus(I, 0.088, 0.007, 16);
};

const sticky: TemplateBuilder = (t) => {
  t.b('plastic').sphere(I, 0.09, 10, t.c('#2c3036'));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2;
    t.t('rubber').sphere(tr(Math.sin(a) * 0.04, -0.025, Math.cos(a) * 0.04), 0.035, 6, t.w);
  }
  t.b('metal').cyl(tr(0, 0.045, 0), 0.03, 0.035, 0.02, 8, t.c(C.steel));
  t.g().sphere(tr(0, 0.058, 0), 0.026, 6);
};

const proxMine: TemplateBuilder = (t) => {
  t.b('dark').cyl(tr(0, -0.012, 0), 0.24, 0.27, 0.05, 20, t.c('#33372f'));
  t.b('paint').cyl(tr(0, 0.025, 0), 0.16, 0.22, 0.03, 20, t.c('#4a5038'));
  t.b('metal').cyl(tr(0, 0.047, 0), 0.06, 0.07, 0.02, 12, t.c(C.steel));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    t.t('plastic').box(tr(Math.sin(a) * 0.118, 0.022, Math.cos(a) * 0.118, 0, a, 0), 0.035, 0.014, 0.012, t.w);
  }
  t.g().sphere(tr(0, 0.062, 0), 0.03, 6);
};

const remoteCharge: TemplateBuilder = (t) => {
  t.b('plastic').box(I, 0.22, 0.06, 0.13, t.c('#8b7b58'));
  for (const z of [-0.04, 0.04]) t.b('dark').box(tr(0, 0, z), 0.226, 0.064, 0.014, t.c(C.charcoal));
  t.b('dark').box(tr(0.05, 0.042, 0), 0.07, 0.026, 0.06, t.c('#25282b'));
  t.b('metal').cyl(tr(0.075, 0.11, 0.02), 0.006, 0.006, 0.13, 4, t.c(C.steel));
  t.t('plastic').box(tr(-0.06, 0.031, 0), 0.06, 0.004, 0.1, t.w);
  t.g().sphere(tr(0.032, 0.058, 0), 0.02, 6);
};

const canister =
  (body: string, band: string, mat: 'paint' | 'metal' | 'dark' = 'paint', d = 0.075, h = 0.17): TemplateBuilder =>
  (t) => {
    t.b(mat).cyl(I, d, d, h, 12, t.c(body));
    t.b('metal').cyl(tr(0, h / 2 + 0.012, 0), d * 0.65, d * 0.9, 0.025, 10, t.c(C.steel));
    t.b('paint').cyl(tr(0, -h * 0.2, 0), d + 0.003, d + 0.003, h * 0.14, 12, t.c(band));
    t.b('metal').box(tr(d / 2 + 0.006, 0.02, 0, 0, 0, -0.12), 0.01, h * 0.7, 0.02, t.c(C.steel));
    t.g().torus(tr(0, h * 0.25, 0), d + 0.006, 0.005, 14);
  };

const flashBang: TemplateBuilder = (t) => {
  canister('#8d9298', C.hazard, 'metal', 0.07, 0.15)(t);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    t.b('dark').box(tr(Math.sin(a) * 0.035, 0.03, Math.cos(a) * 0.035, 0, a, 0), 0.016, 0.03, 0.004, t.c(C.charcoal));
  }
};

const stun: TemplateBuilder = (t) => {
  t.b('paint').ellipsoid(I, 0.09, 0.11, 0.09, 10, t.c('#3d4b5c'));
  t.b('metal').cyl(tr(0, 0.062, 0), 0.03, 0.04, 0.025, 8, t.c(C.steel));
  t.g().torus(tr(0, 0.02, 0), 0.088, 0.006, 16);
  t.g().torus(tr(0, -0.02, 0), 0.088, 0.006, 16);
};

const emp: TemplateBuilder = (t) => {
  t.b('dark').cyl(I, 0.07, 0.07, 0.16, 12, t.c('#2a2e33'));
  for (const y of [-0.05, 0.05]) t.b('metal').cyl(tr(0, y, 0), 0.085, 0.085, 0.022, 12, t.c(C.copper));
  for (const y of [-0.025, 0, 0.025]) t.g().torus(tr(0, y, 0), 0.078, 0.006, 14);
  t.b('metal').cyl(tr(0, 0.092, 0), 0.04, 0.05, 0.025, 8, t.c(C.steel));
};

const motionSensor: TemplateBuilder = (t) => {
  t.b('dark').cyl(tr(0, 0.03, 0), 0.03, 0.1, 0.06, 10, t.c('#2b2f33'));
  t.b('metal').cyl(tr(0, 0.16, 0), 0.016, 0.02, 0.22, 6, t.c(C.steel));
  t.b('dark').sphere(tr(0, 0.28, 0), 0.06, 8, t.c(C.graphite));
  t.t('plastic').cyl(tr(0, 0.065, 0), 0.07, 0.08, 0.012, 10, t.w);
  t.g().sphere(tr(0, 0.3, 0.02), 0.025, 6);
};

const sensorRing: TemplateBuilder = (t) => {
  t.g().torus(I, 0.12, 0.007, 18);
  for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.06, 0, 0), 0.03, 0.01, 0.012, t.c(C.charcoal));
};

const decoy: TemplateBuilder = (t) => {
  t.b('paint').cyl(I, 0.07, 0.07, 0.15, 12, t.c('#55606b'));
  t.b('dark').cyl(tr(0, 0.085, 0), 0.05, 0.06, 0.03, 8, t.c(C.charcoal));
  t.b('metal').cyl(tr(0.018, 0.16, 0), 0.005, 0.005, 0.14, 4, t.c(C.steel));
  t.t('paint').cyl(tr(0, -0.03, 0), 0.073, 0.073, 0.025, 12, t.w);
  t.g().sphere(tr(0, 0.105, 0), 0.025, 6);
};

// ------------------------------------------------------------------ deployables (ground origin)

/** 2.4 × 1.6 × 0.25, spans local X, faces ±Z (snapped like the server collision box). */
const barrier: TemplateBuilder = (t) => {
  const W = 2.4,
    H = 1.6,
    T = 0.25;
  t.b('paint').box(tr(0, H / 2, 0), W - 0.18, H - 0.06, T * 0.62, t.c('#4a5056'));
  for (const y of [0.3, 0.8, 1.3]) t.b('dark').box(tr(0, y, 0), W - 0.22, 0.07, T * 0.82, t.c(C.charcoal));
  for (const sx of [-1, 1]) {
    t.b('dark').box(tr(sx * (W / 2 - 0.06), H / 2, 0), 0.12, H, T, t.c(C.graphite));
    t.b('dark').box(tr(sx * (W / 2 - 0.06), 0.03, 0), 0.16, 0.06, 0.62, t.c(C.charcoal));
    t.b('metal').box(tr(sx * 0.6, H / 2, 0), 0.05, H - 0.1, T * 0.7, t.c(C.steel));
  }
  for (const sz of [-1, 1]) {
    t.t('paint').box(tr(0, H - 0.17, sz * (T * 0.31 + 0.003)), W - 0.5, 0.06, 0.008, t.w);
    // hazard chevrons near the base
    for (let i = -3; i <= 3; i++) t.b('paint').box(tr(i * 0.3, 0.13, sz * (T * 0.31 + 0.003), 0, 0, 0.6), 0.07, 0.16, 0.008, t.c(i % 2 ? C.hazard : C.charcoal));
  }
  t.g().box(tr(0, H - 0.015, 0), W - 0.32, 0.035, T * 0.5);
};

/** Damage overlay (scorch plates, buckled ribs) for the barrier, stage 1 / 2. */
const barrierDamage =
  (stage: 1 | 2): TemplateBuilder =>
  (t) => {
    const T = 0.25;
    const spots: Array<[number, number, number, number, number]> =
      stage === 1
        ? [
            [-0.55, 1.05, 0.34, 0.22, 0.4],
            [0.35, 0.55, 0.28, 0.2, -0.3],
            [0.85, 1.2, 0.2, 0.16, 0.9],
          ]
        : [
            [-0.8, 0.6, 0.42, 0.3, 0.2],
            [0.05, 1.15, 0.5, 0.26, -0.5],
            [0.7, 0.45, 0.36, 0.3, 0.7],
            [-0.25, 0.3, 0.3, 0.2, 1.2],
            [0.95, 1.0, 0.26, 0.2, -1.0],
          ];
    const scorch = t.c('#17130f');
    const soot = t.c('#2a2520');
    const bare = t.c('#9a958c');
    for (const [x, y, w, h, r] of spots)
      for (const sz of [-1, 1]) {
        const z = sz * (T * 0.31 + 0.006);
        // irregular blotch: overlapping rotated plates + bright scratches (bare metal)
        t.b('dark').box(tr(x, y, z, 0, 0, r), w * 0.7, h * 0.7, 0.01, scorch);
        t.b('dark').box(tr(x + w * 0.18, y + h * 0.12, z + sz * 0.002, 0, 0, r + 0.9), w * 0.55, h * 0.4, 0.01, soot);
        t.b('dark').box(tr(x - w * 0.2, y - h * 0.1, z + sz * 0.002, 0, 0, r - 0.6), w * 0.45, h * 0.5, 0.01, soot);
        for (let i = 0; i < 3; i++)
          t.b('metal').box(tr(x + (i - 1) * w * 0.15, y + (i - 1) * h * 0.12, z + sz * 0.006, 0, 0, r + 0.5 + i * 0.7), w * (0.5 - i * 0.1), 0.014, 0.01, bare);
      }
  };

const medStation: TemplateBuilder = (t) => {
  t.b('dark').box(tr(0, 0.02, 0), 0.66, 0.04, 0.48, t.c(C.charcoal));
  t.b('paint').box(tr(0, 0.21, 0), 0.6, 0.34, 0.42, t.c(C.offWhite));
  t.t('paint').box(tr(0, 0.1, 0), 0.606, 0.045, 0.426, t.w);
  t.b('dark').box(tr(0, 0.4, 0), 0.5, 0.04, 0.34, t.c(C.graphite));
  t.b('metal').cyl(tr(0, 0.46, 0), 0.16, 0.2, 0.08, 12, t.c(C.steel));
  t.gf('#46ff8a').sphere(tr(0, 0.52, 0), 0.12, 8);
  for (const sz of [-1, 1]) {
    t.gf('#46ff8a').box(tr(0, 0.25, sz * 0.212), 0.16, 0.05, 0.006);
    t.gf('#46ff8a').box(tr(0, 0.25, sz * 0.212), 0.05, 0.16, 0.006);
  }
  t.b('metal').cyl(tr(0.22, 0.62, -0.12), 0.008, 0.008, 0.4, 4, t.c(C.steel));
  t.g().sphere(tr(0.22, 0.83, -0.12), 0.03, 6);
  for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.31, 0.3, 0), 0.03, 0.05, 0.2, t.c(C.charcoal));
};

const supplyBox: TemplateBuilder = (t) => {
  t.b('paint').box(tr(0, 0.23, 0), 0.85, 0.42, 0.5, t.c(C.olive));
  t.b('paint').box(tr(0, 0.465, 0), 0.88, 0.07, 0.53, t.c('#434d31'));
  for (const sz of [-1, 1]) {
    t.b('paint').box(tr(0, 0.12, sz * 0.252), 0.86, 0.06, 0.006, t.c(C.hazard));
    for (const sx of [-1, 1]) t.b('metal').box(tr(sx * 0.3, 0.43, sz * 0.268), 0.06, 0.06, 0.012, t.c(C.steel));
  }
  for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.44, 0.3, 0), 0.03, 0.05, 0.22, t.c(C.charcoal));
  for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.36, 0.01, 0), 0.08, 0.02, 0.5, t.c(C.charcoal));
  t.t('paint').box(tr(0, 0.501, 0), 0.5, 0.004, 0.08, t.w);
  for (let i = 0; i < 4; i++) t.b('metal').cyl(tr(-0.12 + i * 0.08, 0.53, -0.16), 0.025, 0.025, 0.06, 6, t.c(C.brass));
  t.g().box(tr(0, 0.47, 0.268), 0.5, 0.022, 0.006);
};

const jammerDevice: TemplateBuilder = (t) => {
  const d = t.b('dark');
  const dc = t.c(C.charcoal);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2;
    strut(d, I, [0, 0.55, 0], [Math.sin(a) * 0.45, 0, Math.cos(a) * 0.45], 0.035, dc);
  }
  t.b('paint').box(tr(0, 0.62, 0), 0.32, 0.2, 0.26, t.c(C.graphite));
  t.t('paint').box(tr(0, 0.62, 0.131), 0.26, 0.04, 0.006, t.w);
  t.b('metal').cyl(tr(0, 0.86, 0), 0.03, 0.04, 0.3, 6, t.c(C.steel));
  t.g().box(tr(0.1, 0.7, 0.131), 0.04, 0.04, 0.008);
  t.g().box(tr(-0.1, 0.7, 0.131), 0.04, 0.04, 0.008);
};

const jammerDish: TemplateBuilder = (t) => {
  t.b('paint').cyl(tr(0, 0.06, 0.12, PI / 2 - 0.4, 0, 0), 0.34, 0.1, 0.08, 14, t.c(C.offWhite));
  t.b('dark').box(tr(0, 0.02, 0.04), 0.04, 0.06, 0.12, t.c(C.charcoal));
  t.g().sphere(tr(0, 0.12, 0.26), 0.035, 6);
};

const holoBody: TemplateBuilder = (t) => {
  const h = t.f('holo');
  const k = t.k;
  h.sphere(tr(0, 1.66, 0.02), 0.24, 10, k);
  h.cyl(tr(0, 1.5, 0), 0.1, 0.12, 0.1, 8, k);
  h.box(tr(0, 1.25, 0), 0.46, 0.5, 0.26, k);
  h.box(tr(0, 0.94, 0), 0.38, 0.2, 0.24, k);
  for (const sx of [-1, 1]) {
    h.capsule(tr(sx * 0.12, 0.45, 0), 0.075, 0.86, k);
    h.capsule(tr(sx * 0.27, 1.2, 0.12, -1.1, 0, sx * 0.25), 0.06, 0.6, k);
  }
  h.box(tr(0.05, 1.2, 0.42), 0.07, 0.14, 0.75, k);
};

const holoBase: TemplateBuilder = (t) => {
  t.b('dark').cyl(tr(0, 0.03, 0), 0.3, 0.34, 0.06, 16, t.c(C.graphite));
  t.g().torus(tr(0, 0.065, 0), 0.26, 0.012, 20);
  t.b('metal').cyl(tr(0, 0.07, 0), 0.08, 0.1, 0.03, 10, t.c(C.steel));
};

const ping: TemplateBuilder = (t) => {
  t.g().cyl(tr(0, 0.16, 0), 0, 0.26, 0.32, 4);
  t.g().cyl(tr(0, -0.16, 0), 0.26, 0, 0.32, 4);
};

const dogTag: TemplateBuilder = (t) => {
  const s = 2.6;
  t.b('metal').box(tr(0, 0, 0), 0.05 * s, 0.085 * s, 0.004 * s, t.c('#b9bcbf'));
  t.b('metal').box(tr(0.012 * s, -0.012 * s, -0.005 * s, 0, 0, 0.25), 0.05 * s, 0.085 * s, 0.004 * s, t.c('#9ea2a6'));
  t.b('dark').torus(tr(0, 0.07 * s, 0, PI / 2, 0, 0), 0.03 * s, 0.003 * s, 10, t.c(C.steelDark));
  t.g().box(tr(0, 0, 0.006 * s), 0.03 * s, 0.05 * s, 0.002 * s);
  t.g().box(tr(0, 0, -0.011 * s), 0.056 * s, 0.091 * s, 0.002 * s);
};

const bomb: TemplateBuilder = (t) => {
  t.b('dark').box(tr(0, 0.08, 0), 0.42, 0.16, 0.3, t.c('#2c3034'));
  t.b('plastic').box(tr(0, 0.165, 0), 0.38, 0.012, 0.26, t.c('#3a3f44'));
  t.gf('#ffb020').box(tr(-0.06, 0.173, 0.03), 0.16, 0.004, 0.07);
  for (let i = 0; i < 6; i++) t.b('dark').box(tr(0.06 + (i % 3) * 0.035, 0.173, -0.05 + Math.floor(i / 3) * 0.04), 0.025, 0.006, 0.025, t.c('#16181a'));
  for (const sx of [-1, 1]) t.b('metal').cyl(tr(sx * 0.215, 0.08, 0, 0, 0, PI / 2), 0.05, 0.05, 0.02, 10, t.c(C.steel));
  t.b('metal').box(tr(0, 0.2, -0.11), 0.22, 0.02, 0.02, t.c(C.steel));
  for (const sx of [-1, 1]) t.b('metal').box(tr(sx * 0.1, 0.185, -0.11), 0.02, 0.04, 0.02, t.c(C.steel));
  t.t('paint').box(tr(0, 0.08, 0.151), 0.36, 0.03, 0.004, t.w);
  for (const [x, c] of [
    [-0.12, '#c0392b'],
    [-0.08, '#2a6fb5'],
    [-0.04, '#d8b31c'],
  ] as Array<[number, string]>)
    t.b('rubber').box(tr(x, 0.168, -0.03, 0.3, 0, 0), 0.012, 0.012, 0.18, t.c(c));
};

const bombLed: TemplateBuilder = (t) => {
  t.gf('#ff2a20').sphere(tr(0.16, 0.18, 0.1), 0.035, 6);
};

// ------------------------------------------------------------------ streaks

const scoutDrone: TemplateBuilder = (t) => {
  t.b('paint').ellipsoid(I, 0.34, 0.12, 0.42, 12, t.c(C.graphite));
  t.t('paint').box(tr(0, 0.062, 0), 0.06, 0.006, 0.3, t.w);
  const d = t.b('dark');
  const dc = t.c(C.charcoal);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      strut(d, I, [0, 0, 0], [sx * 0.26, 0.02, sz * 0.26], 0.035, dc);
      d.cyl(tr(sx * 0.26, 0.03, sz * 0.26), 0.07, 0.07, 0.06, 10, dc);
    }
  d.sphere(tr(0, -0.07, 0.15), 0.09, 8, dc);
  t.g().sphere(tr(0, -0.075, 0.19), 0.04, 6);
  for (const sx of [-1, 1]) t.b('metal').box(tr(sx * 0.1, -0.1, 0), 0.012, 0.06, 0.26, t.c(C.steel));
};

const rotor =
  (r: number, blades: number): TemplateBuilder =>
  (t) => {
    for (let i = 0; i < blades; i++) t.b('dark').box(tr(0, 0, 0, 0, (i / blades) * PI, 0), r * 2, 0.008, r * 0.16, t.c('#1b1d20'));
    t.f('rotor').disc(tr(0, 0.006, 0, PI / 2, 0, 0), r, 18, t.k);
  };

const combatDrone: TemplateBuilder = (t) => {
  const p = t.b('paint');
  const body = t.c('#3b4046');
  p.box(tr(0, 0, 0), 0.42, 0.2, 0.7, body);
  p.prism(tr(0, 0, 0), [-0.1, 0.35, -0.06, 0.5, 0.06, 0.5, 0.1, 0.35], 0.36, body);
  t.t('paint').box(tr(0, 0.102, 0), 0.08, 0.006, 0.6, t.w);
  const d = t.b('dark');
  const dc = t.c(C.charcoal);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      d.box(tr(sx * 0.3, 0, sz * 0.3, 0, (sx * sz * PI) / 4, 0), 0.3, 0.05, 0.06, dc);
      d.torus(tr(sx * 0.5, 0.02, sz * 0.5), 0.52, 0.05, 20, dc);
      d.cyl(tr(sx * 0.5, 0, sz * 0.5), 0.09, 0.09, 0.1, 8, dc);
    }
  // gun pod
  d.box(tr(0, -0.16, 0.12), 0.16, 0.12, 0.34, dc);
  t.b('metal').cylZ(tr(0, -0.17, 0.45), 0.04, 0.04, 0.42, 8, t.c(C.steelDark));
  t.b('metal').cylZ(tr(0, -0.17, 0.66), 0.06, 0.06, 0.06, 8, t.c(C.steelDark));
  t.g().sphere(tr(0, 0.0, 0.52), 0.07, 8);
  t.g().box(tr(0, -0.05, -0.351), 0.3, 0.03, 0.006);
};

const turretBase: TemplateBuilder = (t) => {
  const d = t.b('dark');
  const dc = t.c(C.charcoal);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2 + PI / 3;
    strut(d, I, [0, 0.45, 0], [Math.sin(a) * 0.6, 0, Math.cos(a) * 0.6], 0.06, dc);
    d.box(tr(Math.sin(a) * 0.6, 0.015, Math.cos(a) * 0.6), 0.14, 0.03, 0.14, dc);
  }
  t.b('metal').cyl(tr(0, 0.6, 0), 0.12, 0.14, 0.4, 10, t.c(C.steelDark));
  t.b('paint').box(tr(0.22, 0.42, -0.05), 0.2, 0.16, 0.28, t.c(C.olive));
  t.t('paint').box(tr(0.321, 0.42, -0.05), 0.006, 0.04, 0.22, t.w);
};

/** Yaw head, pivot at origin (placed at base + 0.8). */
const turretHead: TemplateBuilder = (t) => {
  t.b('dark').cyl(tr(0, 0.02, 0), 0.26, 0.26, 0.06, 14, t.c(C.charcoal));
  t.b('paint').box(tr(0, 0.15, -0.04), 0.36, 0.22, 0.4, t.c('#4a5157'));
  t.b('paint').prism(tr(0, 0, 0), [0.05, 0.16, 0.05, 0.24, 0.22, 0.24, 0.26, 0.16], 0.34, t.c('#4a5157'));
  for (const sx of [-1, 1]) t.t('paint').box(tr(sx * 0.182, 0.17, -0.04), 0.006, 0.05, 0.3, t.w);
  t.b('dark').box(tr(0, 0.3, -0.06), 0.14, 0.08, 0.16, t.c(C.graphite));
  t.g().sphere(tr(0, 0.31, 0.03), 0.05, 6);
};

/** Pitch gun, pivot at origin (head + (0, 0.14, 0.06)). */
const turretGun: TemplateBuilder = (t) => {
  t.b('dark').cylZ(tr(0, 0, 0.22), 0.11, 0.11, 0.3, 10, t.c(C.graphite));
  t.b('metal').cylZ(tr(0, 0, 0.6), 0.045, 0.045, 0.5, 8, t.c(C.steelDark));
  t.b('metal').cylZ(tr(0, 0, 0.86), 0.07, 0.07, 0.07, 8, t.c(C.steelDark));
  t.b('dark').box(tr(0, -0.09, 0.15), 0.08, 0.08, 0.16, t.c(C.charcoal));
};

const gunship: TemplateBuilder = (t) => {
  const p = t.b('paint');
  const body = t.c('#555b61');
  const dark = t.c('#2d3136');
  p.cylZ(tr(0, 0, 0), 1.7, 1.9, 9, 16, body);
  p.ellipsoid(tr(0, -0.05, 4.4), 1.72, 1.6, 2.4, 12, body);
  p.cylZ(tr(0, 0.35, -6.4), 0.6, 1.45, 4.2, 12, body);
  p.box(tr(0, 1.45, -8.1, 0.25, 0, 0), 0.16, 2.3, 1.7, body);
  p.box(tr(0, 0.5, -8.2), 5.2, 0.12, 1.1, body);
  p.box(tr(0, 0.78, 0.4), 15, 0.22, 2.3, body);
  for (const sx of [-1, 1]) {
    p.cylZ(tr(sx * 4, 0.6, 0.8), 0.8, 0.8, 3.4, 12, body);
    t.b('dark').cylZ(tr(sx * 4, 0.6, 2.55), 0.4, 0.6, 0.3, 10, dark);
    t.b('dark').box(tr(sx * 0.4, -0.86, -1.5), 0.2, 0.08, 4, dark);
  }
  // cockpit glazing
  t.b('dark').box(tr(0, 0.55, 4.8, -0.6, 0, 0), 1.2, 0.5, 0.9, t.c('#1a2127'));
  for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.66, 0.35, 4.6, 0, sx * 0.35, 0), 0.05, 0.4, 0.9, t.c('#1a2127'));
  // side guns (left side faces the orbit centre)
  const m = t.b('metal');
  m.box(tr(-0.88, -0.2, 1.2), 0.3, 0.5, 0.7, t.c(C.steelDark));
  m.cylX(tr(-1.4, -0.25, 1.2), 0.16, 1.0, 8, t.c(C.steelDark));
  m.cylX(tr(-1.25, -0.25, -0.6), 0.24, 0.8, 8, t.c(C.steelDark));
  // relation strips + team band
  for (const sx of [-1, 1]) t.g().box(tr(sx * 0.9, 0.15, -0.5), 0.02, 0.08, 6);
  t.t('paint').box(tr(0, -0.88, 0.5), 0.9, 0.03, 5, t.w);
  t.gf('#ff3b30').sphere(tr(-7.5, 0.8, 0.4), 0.22, 6);
  t.gf('#46ff8a').sphere(tr(7.5, 0.8, 0.4), 0.22, 6);
  t.gf('#fff4dc').sphere(tr(0, 2.6, -8.6), 0.18, 6);
};

const gunshipProp: TemplateBuilder = (t) => {
  for (let i = 0; i < 4; i++) t.b('dark').box(tr(0, 0, 0, 0, 0, (i / 4) * PI), 0.18, 3.4, 0.04, t.c('#1b1d20'));
  t.f('rotor').disc(tr(0, 0, 0.03), 1.7, 24, t.k);
};

const marker: TemplateBuilder = (t) => {
  const d = t.b('dark');
  const dc = t.c(C.charcoal);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2;
    strut(d, I, [0, 0.3, 0], [Math.sin(a) * 0.25, 0, Math.cos(a) * 0.25], 0.025, dc);
  }
  t.b('paint').cyl(tr(0, 0.38, 0), 0.12, 0.14, 0.16, 10, t.c(C.graphite));
  t.t('paint').cyl(tr(0, 0.33, 0), 0.142, 0.142, 0.03, 10, t.w);
  t.g().sphere(tr(0, 0.5, 0), 0.08, 8);
};

/** Missile along +Y (nose up); the entity rotates it along its flight direction. */
const missile: TemplateBuilder = (t) => {
  const p = t.b('paint');
  const c = t.c('#7d8288');
  p.cyl(I, 0.3, 0.3, 2.4, 12, c);
  p.cyl(tr(0, 1.5, 0), 0.0, 0.3, 0.6, 12, c);
  t.t('paint').cyl(tr(0, 0.8, 0), 0.305, 0.305, 0.12, 12, t.w);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2;
    t.b('dark').box(tr(Math.sin(a) * 0.24, -0.95, Math.cos(a) * 0.24, 0, a, 0), 0.02, 0.45, 0.22, t.c(C.charcoal));
    t.b('dark').box(tr(Math.sin(a) * 0.17, 0.5, Math.cos(a) * 0.17, 0, a, 0), 0.015, 0.25, 0.1, t.c(C.charcoal));
  }
  t.b('dark').cyl(tr(0, -1.27, 0), 0.24, 0.2, 0.15, 10, t.c(C.charcoal));
  t.gf('#ffd08a').cyl(tr(0, -1.75, 0), 0.22, 0.02, 0.85, 10);
};

const dropCrate: TemplateBuilder = (t) => {
  const p = t.b('paint');
  p.box(tr(0, 0.6, 0), 1.46, 1.16, 1.46, t.c(C.olive));
  const d = t.b('dark');
  const dc = t.c('#30372a');
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) d.box(tr(sx * 0.72, 0.6, sz * 0.72), 0.08, 1.2, 0.08, dc);
  for (const y of [0.04, 1.18])
    for (const sd of [-1, 1]) {
      d.box(tr(0, y, sd * 0.72), 1.5, 0.08, 0.08, dc);
      d.box(tr(sd * 0.72, y, 0), 0.08, 0.08, 1.5, dc);
    }
  for (const sd of [-1, 1]) {
    p.box(tr(0, 0.6, sd * 0.733), 1.2, 0.14, 0.004, t.c(C.hazard));
    p.box(tr(sd * 0.733, 0.6, 0), 0.004, 0.14, 1.2, t.c(C.hazard));
  }
  t.t('paint').box(tr(0, 1.205, 0), 0.9, 0.01, 0.2, t.w);
  t.b('metal').cyl(tr(0, 1.25, 0), 0.12, 0.16, 0.1, 8, t.c(C.steel));
  t.g().sphere(tr(0, 1.33, 0), 0.12, 8);
};

const chute: TemplateBuilder = (t) => {
  const top = 6.4;
  t.b('fabric').ellipsoid(tr(0, top, 0), 5.4, 2.6, 5.4, 16, t.c('#cfc8b4'), 0.5);
  t.b('fabric').torus(tr(0, top + 1.18, 0), 1.3, 0.22, 16, t.c(C.amber));
  t.b('fabric').torus(tr(0, top + 0.02, 0), 5.35, 0.1, 24, t.c(C.amber));
  const lines = t.b('dark');
  const lc = t.c('#2a2a2a');
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    const cx = i % 2 ? 0.6 : -0.6;
    const cz = i < 4 ? 0.6 : -0.6;
    rod(lines, I, [cx * 0.4, 2.0, cz * 0.4], [Math.sin(a) * 2.65, top, Math.cos(a) * 2.65], 0.02, 3, lc);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rod(lines, I, [sx * 0.7, 1.2, sz * 0.7], [sx * 0.24, 2.0, sz * 0.24], 0.025, 3, lc);
};

// ------------------------------------------------------------------ generic fx shapes (unit size)

const ringFx: TemplateBuilder = (t) => {
  t.f('ring').plane(tr(0, 0, 0, PI / 2, 0, 0), 2, 2, t.k);
};
const domeFx: TemplateBuilder = (t) => {
  t.f('dome').sphere(I, 2, 28, t.k, 0.5);
};
const beamFx: TemplateBuilder = (t) => {
  t.f('beam').cyl(tr(0, 0.5, 0), 2, 2, 1, 12, t.k, false);
};

export const TEMPLATES: Readonly<Record<string, TemplateBuilder>> = {
  frag,
  sticky,
  prox_mine: proxMine,
  remote_charge: remoteCharge,
  incendiary: canister('#8e3b1c', '#d9d5cb'),
  smoke: canister('#5d6658', '#d9d5cb', 'paint', 0.075, 0.16),
  flash: flashBang,
  stun,
  emp,
  motion_sensor: motionSensor,
  sensor_ring: sensorRing,
  decoy,
  barrier,
  barrier_dmg1: barrierDamage(1),
  barrier_dmg2: barrierDamage(2),
  med_station: medStation,
  supply_box: supplyBox,
  jammer_device: jammerDevice,
  jammer_dish: jammerDish,
  holo_body: holoBody,
  holo_base: holoBase,
  ping,
  dog_tag: dogTag,
  bomb,
  bomb_led: bombLed,
  scout_drone: scoutDrone,
  rotor_small: rotor(0.15, 2),
  combat_drone: combatDrone,
  rotor_duct: rotor(0.22, 3),
  turret_base: turretBase,
  turret_head: turretHead,
  turret_gun: turretGun,
  gunship,
  gunship_prop: gunshipProp,
  marker,
  missile,
  drop_crate: dropCrate,
  chute,
  ring_fx: ringFx,
  dome_fx: domeFx,
  beam_fx: beamFx,
};
