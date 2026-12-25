/**
 * Entity templates: Blender models with a procedural fallback. Units: metres. Forward = local +Z, up = +Y.
 * Origins: throwables / drones / gunship / tags = object centre; deployables, turret, crate,
 * bomb, markers = ground contact point. Animated sub-parts are separate templates.
 */
import { tr } from '../geo';
import { PROP_COLORS as C } from '../props/common';
import type { TemplateBuilder, TplCtx } from './parts';
import { STREAK_TEMPLATES } from './streakModels';

const PI = Math.PI;
const I = tr();

// Solid parts come from tools/blender/equipo.py when that model is loaded; the shapes here are the fallback. What glows or
// carries the colour of the team is always added here, over the seats the model leaves for it. The parts that move have
// their origin at the hinge: gearVisuals.ts places them.

// ------------------------------------------------------------------ throwables (centred)

const FILE = 'equipo';

const frag: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'frag')) {
    t.b('paint').ellipsoid(tr(0, 0, 0), 0.085, 0.1, 0.085, 10, t.c('#4d5636'));
    t.b('dark').cyl(tr(0, 0.058, 0), 0.034, 0.04, 0.03, 8, t.c(C.charcoal));
  }
  t.g().torus(I, 0.0845, 0.005, 20);
};

/** Safety lever of a grenade; origin at the base of the fuze. Flies off when the grenade leaves the hand. */
const lever =
  (group: string, x: number, len: number): TemplateBuilder =>
  (t) => {
    if (t.m(FILE, group)) return;
    const o = t.c(C.steel);
    t.b('metal').box(tr(x / 2 - 0.004, 0.028, 0, 0, 0, -0.2), x, 0.003, 0.015, o);
    t.b('metal').box(tr(x, 0.02 - len / 2, 0), 0.003, len, 0.015, o);
  };

const sticky: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'sticky')) {
    t.b('plastic').sphere(I, 0.09, 10, t.c('#2c3036'));
    t.b('metal').cyl(tr(0, 0.045, 0), 0.03, 0.035, 0.02, 8, t.c(C.steel));
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2;
    t.t('rubber').sphere(tr(Math.sin(a) * 0.036, -0.0225, Math.cos(a) * 0.036), 0.028, 6, t.w);
  }
  t.g().sphere(tr(0, 0.051, 0), 0.022, 6);
};

const proxMine: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'prox_mine')) {
    t.b('dark').cyl(tr(0, -0.012, 0), 0.24, 0.27, 0.05, 20, t.c('#33372f'));
    t.b('paint').cyl(tr(0, 0.022, 0), 0.12, 0.22, 0.03, 20, t.c('#4a5038'));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + PI / 4;
    t.t('plastic').box(tr(Math.sin(a) * 0.118, 0.022, Math.cos(a) * 0.118, 0, a, 0), 0.035, 0.005, 0.012, t.w);
  }
};
const mineLeg: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'mina_pata')) t.b('metal').box(tr(0, 0, 0.025), 0.016, 0.009, 0.06, t.c(C.steel));
};
const mineHead: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'mina_cabeza')) t.b('metal').cyl(tr(0, 0.04, 0), 0.06, 0.07, 0.03, 12, t.c(C.steel));
  t.g().sphere(tr(0, 0.056, 0), 0.03, 8);
};

/** Aerial on a pivot at its base. */
const aerial =
  (group: string, len: number, light = 0): TemplateBuilder =>
  (t) => {
    if (!t.m(FILE, group)) t.b('metal').cyl(tr(0, len / 2, 0), 0.006, 0.008, len, 5, t.c(C.steelDark));
    if (light) t.g().sphere(tr(0, len, 0), light, 6);
  };

const remoteCharge: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'remote_charge')) {
    t.b('plastic').box(I, 0.22, 0.06, 0.13, t.c('#8b7b58'));
    for (const z of [-0.04, 0.04]) t.b('dark').box(tr(0, 0, z), 0.226, 0.064, 0.014, t.c(C.charcoal));
    t.b('dark').box(tr(0.05, 0.042, 0), 0.07, 0.026, 0.06, t.c('#25282b'));
  }
  t.t('plastic').box(tr(-0.06, 0.0315, 0), 0.056, 0.003, 0.096, t.w);
  t.g().sphere(tr(0.032, 0.057, 0), 0.02, 6);
};

const canister =
  (id: string, body: string, band: string, mat: 'paint' | 'metal' | 'dark' = 'paint', d = 0.075, h = 0.17): TemplateBuilder =>
  (t) => {
    if (!t.m(FILE, id)) {
      t.b(mat).cyl(I, d, d, h, 12, t.c(body));
      t.b('metal').cyl(tr(0, h / 2 + 0.012, 0), d * 0.65, d * 0.9, 0.025, 10, t.c(C.steel));
      t.b('paint').cyl(tr(0, -h * 0.2, 0), d + 0.003, d + 0.003, h * 0.14, 12, t.c(band));
    }
    t.g().torus(tr(0, h * 0.25, 0), d + 0.0025, 0.0045, 20);
  };

/** Vents of the incendiary can while it burns. */
const hotVents: TemplateBuilder = (t) => {
  const g = t.gf('#ff7a1c');
  for (let i = 0; i < 20; i++) {
    const a = ((i + (i >= 10 ? 0.5 : 0)) / 10) * PI * 2;
    g.box(tr(Math.sin(a) * 0.0368, i >= 10 ? -0.068 : -0.056, Math.cos(a) * 0.0368, 0, a, 0), 0.0075, 0.0075, 0.002);
  }
};

const stun: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'stun')) {
    t.b('paint').ellipsoid(I, 0.09, 0.11, 0.09, 10, t.c('#3d4b5c'));
    t.b('metal').cyl(tr(0, 0.062, 0), 0.03, 0.04, 0.025, 8, t.c(C.steel));
  }
  for (const y of [-0.02, 0.02]) t.g().torus(tr(0, y, 0), 0.0815, 0.005, 20);
};

const emp: TemplateBuilder = (t) => {
  if (t.m(FILE, 'emp')) return;
  t.b('dark').cyl(I, 0.07, 0.07, 0.16, 12, t.c('#2a2e33'));
  for (const y of [-0.05, 0.05]) t.b('metal').cyl(tr(0, y, 0), 0.085, 0.085, 0.022, 12, t.c(C.copper));
  t.b('metal').cyl(tr(0, 0.092, 0), 0.04, 0.05, 0.025, 8, t.c(C.steel));
};
/** One of the three rings that charge up in turn. */
const empRing: TemplateBuilder = (t) => {
  t.g().torus(I, 0.0745, 0.0052, 20);
};

const motionSensor: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'motion_sensor')) {
    t.b('dark').cyl(tr(0, 0.03, 0), 0.04, 0.084, 0.06, 10, t.c('#2b2f33'));
    t.b('dark').cyl(tr(0, 0.098, 0), 0.027, 0.03, 0.076, 8, t.c('#2b2f33'));
  }
  t.t('plastic').torus(tr(0, 0.0225, 0), 0.0815, 0.005, 20, t.w);
};
const sensorLeg: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'sensor_pata')) t.b('metal').box(tr(0, -0.004, 0.035), 0.012, 0.009, 0.08, t.c(C.steel));
};
const sensorMast: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'sensor_mastil')) t.b('metal').cyl(tr(0, 0.19, 0), 0.016, 0.018, 0.132, 6, t.c(C.steel));
};
const sensorHead: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'sensor_cabeza')) {
    t.b('dark').box(I, 0.056, 0.046, 0.046, t.c(C.graphite));
    t.b('dark').cylZ(tr(0, 0, 0.028), 0.034, 0.038, 0.014, 10, t.c('#101215'));
  }
  t.g().sphere(tr(0, 0.0235, 0.009), 0.02, 6);
};
const sensorRing: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'sensor_aro')) for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.035, 0, 0), 0.05, 0.008, 0.01, t.c(C.charcoal));
  t.g().torus(I, 0.12, 0.007, 24);
};

const decoy: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'decoy')) t.b('paint').cyl(I, 0.07, 0.07, 0.15, 12, t.c('#55606b'));
  t.t('paint').cyl(tr(0, -0.03, 0), 0.0695, 0.0695, 0.03, 20, t.w, false);
  t.g().torus(tr(0, 0.058, 0), 0.0695, 0.004, 20);
};
const decoyLeg: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'decoy_pata')) t.b('dark').box(tr(0, 0.026, 0), 0.01, 0.056, 0.005, t.c(C.graphite));
};
const decoyHorn: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'decoy_cono')) t.b('dark').cyl(tr(0, 0.08, 0), 0.057, 0.03, 0.024, 12, t.c(C.charcoal));
};

// ------------------------------------------------------------------ deployables (ground origin)

/** The barrier is 2.4 × 1.6 × 0.25 m, spans local X and faces ±Z (snapped like the server collision box): three of these modules. */
const MODULE = 0.8;

/** Lower half of a module. `stage` 0 intact, 1 dented, 2 torn. */
const barrierLow =
  (stage: 0 | 1 | 2): TemplateBuilder =>
  (t) => {
    if (t.m(FILE, `barrera_baja${stage || ''}`)) return;
    t.b('paint').box(tr(0, 0.48, 0), MODULE - 0.06, 0.86, 0.15, t.c('#4a5056'));
    for (const y of [0.115, 0.515, 0.88]) t.b('dark').box(tr(0, y, 0), MODULE - 0.1, 0.056, 0.186, t.c(C.charcoal));
    for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.376, 0.46, 0), 0.048, 0.91, 0.21, t.c(C.graphite));
    t.b('dark').box(tr(0, 0.03, 0), MODULE, 0.06, 0.25, t.c(C.charcoal));
    for (const sz of [-1, 1])
      for (let i = -1; i <= 1; i++) t.b('paint').box(tr(i * 0.22, 0.235, sz * 0.076, 0, 0, 0.6), 0.06, 0.15, 0.004, t.c(C.hazard));
    scars(t, stage, 0.34, 0.8, 0.078);
  };

/** Upper half: slides up out of the lower one. The light bar on its edge breaks with it. */
const barrierTop =
  (stage: 0 | 1 | 2): TemplateBuilder =>
  (t) => {
    if (!t.m(FILE, `barrera_alta${stage || ''}`)) {
      t.b('paint').box(tr(0, 1.17, 0), MODULE - 0.11, 0.78, 0.08, t.c('#4a5056'));
      for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.35, 1.16, 0), 0.044, 0.76, 0.1, t.c(C.graphite));
      t.b('dark').box(tr(0, 1.55, 0), MODULE - 0.01, 0.044, 0.13, t.c(C.graphite));
      scars(t, stage, 0.95, 1.38, 0.042);
    }
    const bars: readonly (readonly [number, number])[] = stage === 2 ? [[-0.235, 0.18], [0.24, 0.17]] : [[0, 0.66]];
    for (const [x, w] of bars) {
      t.g().box(tr(x, 1.585, 0), w, 0.026, 0.1);
      for (const sz of [-1, 1]) t.t('paint').box(tr(x, 1.43, sz * 0.0425), w - 0.04, 0.05, 0.005, t.w);
    }
  };

/** Fallback damage: scorched plates and scratches down to the metal. */
function scars(t: TplCtx, stage: number, y0: number, y1: number, z: number): void {
  for (let i = 0; i < stage * 2; i++)
    for (const sz of [-1, 1]) {
      const x = ((i * 0.37 + stage * 0.21) % 0.5) - 0.25;
      const y = y0 + (y1 - y0) * ((i * 0.41 + 0.3) % 1);
      t.b('dark').box(tr(x, y, sz * z, 0, 0, i * 1.3), 0.17, 0.12, 0.006, t.c('#17130f'));
      t.b('dark').box(tr(x + 0.03, y + 0.02, sz * z, 0, 0, i * 1.3 + 0.9), 0.13, 0.08, 0.008, t.c('#2a2520'));
      t.b('metal').box(tr(x, y, sz * z, 0, 0, i * 1.3 + 0.5), 0.1, 0.01, 0.012, t.c('#9a958c'));
    }
}

const barrierLeg: TemplateBuilder = (t) => {
  if (t.m(FILE, 'barrera_pata')) return;
  t.b('dark').box(tr(0, -0.005, 0.1), 0.06, 0.05, 0.2, t.c(C.graphite));
  t.b('dark').box(tr(0, -0.034, 0.18), 0.15, 0.022, 0.06, t.c(C.charcoal));
};

const HEAL = '#46ff8a';

const medStation: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'med_station')) {
    t.b('dark').box(tr(0, 0.02, 0), 0.66, 0.04, 0.48, t.c(C.charcoal));
    t.b('paint').box(tr(0, 0.19, 0), 0.6, 0.31, 0.42, t.c(C.offWhite));
    for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.31, 0.3, 0), 0.03, 0.05, 0.2, t.c(C.charcoal));
  }
  for (const sz of [-1, 1]) {
    t.t('paint').box(tr(0, 0.1, sz * 0.2125), 0.49, 0.036, 0.004, t.w);
    t.gf(HEAL).box(tr(0, 0.25, sz * 0.2132), 0.14, 0.045, 0.004);
    t.gf(HEAL).box(tr(0, 0.25, sz * 0.2132), 0.045, 0.14, 0.004);
  }
  for (const sx of [-1, 1]) t.t('paint').box(tr(sx * 0.3025, 0.1, 0), 0.004, 0.036, 0.31, t.w);
};
/** Lid, hinged at the back edge; closed it lies towards +Z. */
const medLid: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'med_tapa')) t.b('paint').box(tr(0, 0.028, 0.21), 0.6, 0.055, 0.42, t.c(C.offWhite));
  t.gf(HEAL).box(tr(0, 0.015, 0.21), 0.17, 0.006, 0.055);
  t.gf(HEAL).box(tr(0, 0.015, 0.21), 0.055, 0.006, 0.17);
};
const medTray: TemplateBuilder = (t) => {
  if (t.m(FILE, 'med_bandeja')) return;
  t.b('dark').box(tr(0, 0.006, 0), 0.55, 0.012, 0.37, t.c(C.graphite));
  t.b('metal').cyl(tr(0, 0.11, 0), 0.13, 0.16, 0.2, 12, t.c(C.steel));
  t.b('paint').box(tr(0.19, 0.04, -0.09), 0.13, 0.064, 0.12, t.c('#a02a20'));
  t.b('paint').box(tr(-0.17, 0.04, 0.05), 0.14, 0.06, 0.18, t.c('#cfcabd'));
};
/** Emitter that heals: pulses with the ring on the ground. */
const medLamp: TemplateBuilder = (t) => {
  t.gf(HEAL).sphere(I, 0.115, 10);
};

const supplyBox: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'supply_box')) {
    t.b('paint').box(tr(0, 0.215, 0), 0.85, 0.39, 0.5, t.c(C.olive));
    for (const sz of [-1, 1]) t.b('paint').box(tr(0, 0.12, sz * 0.252), 0.76, 0.056, 0.006, t.c(C.hazard));
    for (const sx of [-1, 1]) t.b('dark').box(tr(sx * 0.36, 0.01, 0), 0.08, 0.02, 0.5, t.c(C.charcoal));
    for (let i = 0; i < 6; i++) t.b('metal').cyl(tr(-0.2 + i * 0.08, 0.425, -0.08), 0.03, 0.03, 0.05, 6, t.c(C.brass));
    t.b('dark').box(tr(0, 0.411, 0), 0.8, 0.004, 0.45, t.c(C.charcoal));
  }
  for (const sz of [-1, 1]) t.g().box(tr(0, 0.355, sz * 0.2565), 0.5, 0.02, 0.005);
};
const supplyLid: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'supply_tapa')) t.b('paint').box(tr(0, 0.035, 0.265), 0.88, 0.07, 0.53, t.c('#434d31'));
  t.t('paint').box(tr(0, 0.0695, 0.26), 0.5, 0.003, 0.08, t.w);
  t.g().box(tr(0, 0.04, 0.519), 0.49, 0.02, 0.004);
};

/** Electronics box of the jammer, 0.62 m up on its three legs. */
const jammerDevice: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'jammer_device')) t.b('paint').box(tr(0, 0.62, 0), 0.32, 0.2, 0.26, t.c(C.graphite));
  t.t('paint').box(tr(0, 0.62, 0.1285), 0.262, 0.04, 0.004, t.w);
};
/** Status lights of the jammer: they alternate. */
const jammerLed: TemplateBuilder = (t) => {
  t.g().box(I, 0.04, 0.04, 0.008);
};
const jammerLeg: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'jammer_pata')) t.b('dark').box(tr(0, -0.305, 0), 0.03, 0.61, 0.03, t.c(C.charcoal));
};
const jammerMast: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'jammer_mastil')) t.b('metal').cyl(tr(0, -0.135, 0), 0.036, 0.036, 0.27, 8, t.c(C.steel));
};
const jammerDish: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'jammer_dish')) {
    t.b('paint').cyl(tr(0, 0.06, 0.12, PI / 2 - 0.4, 0, 0), 0.34, 0.1, 0.08, 14, t.c(C.offWhite));
    t.b('dark').box(tr(0, 0.02, 0.04), 0.04, 0.06, 0.12, t.c(C.charcoal));
  }
  t.g().sphere(tr(0, 0.12, 0.262), 0.034, 6);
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
  if (!t.m(FILE, 'holo_base')) {
    t.b('dark').cyl(tr(0, 0.03, 0), 0.3, 0.34, 0.06, 16, t.c(C.graphite));
    t.b('metal').cyl(tr(0, 0.07, 0), 0.08, 0.1, 0.03, 10, t.c(C.steel));
  }
  t.g().torus(tr(0, 0.058, 0), 0.26, 0.011, 28);
};
/** Shutter blade over the lens: hinged at the rim, closed towards -Z. */
const holoPetal: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'holo_petalo')) t.b('dark').box(tr(0, 0.003, -0.045), 0.09, 0.005, 0.085, t.c(C.steelDark));
};

const ping: TemplateBuilder = (t) => {
  t.g().cyl(tr(0, 0.16, 0), 0, 0.26, 0.32, 4);
  t.g().cyl(tr(0, -0.16, 0), 0.26, 0, 0.32, 4);
};

const TAG = 2.6;
/** Front tag with the chain; the colour frames it, so the stamping stays readable. */
const dogTag: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'dog_tag', 'dog_cadena')) {
    t.b('metal').box(I, 0.05 * TAG, 0.085 * TAG, 0.004 * TAG, t.c('#b9bcbf'));
    t.b('dark').torus(tr(0, 0.15, 0, PI / 2, 0, 0), 0.08, 0.005, 12, t.c(C.steelDark));
  }
  for (const s of [-1, 1]) {
    t.g().box(tr(s * 0.066, -0.012, 0), 0.0035, 0.15, 0.0125);
    t.g().box(tr(0, s * -0.068 - 0.034, s * 0.0045), 0.09, 0.006, 0.004);
  }
};
/** Second tag, behind the first one. */
const dogTagB: TemplateBuilder = (t) => {
  if (!t.m(FILE, 'dog_tag')) t.b('metal').box(I, 0.05 * TAG, 0.085 * TAG, 0.004 * TAG, t.c('#9ea2a6'));
  for (const s of [-1, 1]) {
    t.g().box(tr(s * 0.066, -0.012, 0), 0.0035, 0.15, 0.0125);
    t.g().box(tr(0, s * 0.112, -0.0045), 0.075, 0.005, 0.004);
  }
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
  lever: lever('palanca', 0.044, 0.084),
  lever_can: lever('palanca_bote', 0.0425, 0.118),
  sticky,
  prox_mine: proxMine,
  mine_leg: mineLeg,
  mine_head: mineHead,
  remote_charge: remoteCharge,
  charge_aerial: aerial('carga_antena', 0.122),
  incendiary: canister('incendiary', '#8e3b1c', '#d9d5cb'),
  hot_vents: hotVents,
  smoke: canister('smoke', '#5d6658', '#d9d5cb', 'paint', 0.075, 0.16),
  flash: canister('flash', '#8d9298', C.hazard, 'metal', 0.067, 0.15),
  stun,
  emp,
  emp_ring: empRing,
  motion_sensor: motionSensor,
  sensor_leg: sensorLeg,
  sensor_mast: sensorMast,
  sensor_head: sensorHead,
  sensor_aerial: aerial('sensor_antena', 0.105),
  sensor_ring: sensorRing,
  decoy,
  decoy_leg: decoyLeg,
  decoy_horn: decoyHorn,
  decoy_aerial: aerial('decoy_antena', 0.15),
  barrier_low0: barrierLow(0),
  barrier_low1: barrierLow(1),
  barrier_low2: barrierLow(2),
  barrier_top0: barrierTop(0),
  barrier_top1: barrierTop(1),
  barrier_top2: barrierTop(2),
  barrier_leg: barrierLeg,
  med_station: medStation,
  med_lid: medLid,
  med_tray: medTray,
  med_lamp: medLamp,
  med_aerial: aerial('med_antena', 0.48, 0.03),
  supply_box: supplyBox,
  supply_lid: supplyLid,
  jammer_device: jammerDevice,
  jammer_led: jammerLed,
  jammer_leg: jammerLeg,
  jammer_mast: jammerMast,
  jammer_dish: jammerDish,
  holo_body: holoBody,
  holo_base: holoBase,
  holo_petal: holoPetal,
  ping,
  dog_tag: dogTag,
  dog_tag_b: dogTagB,
  ...STREAK_TEMPLATES,
  ring_fx: ringFx,
  dome_fx: domeFx,
  beam_fx: beamFx,
};
