/**
 * Templates of the bomb and the streaks (drones, turret, gunship, airstrike, supply drop). Same conventions as models.ts.
 * Solid parts come from the Blender model 'rachas' (tools/blender/rachas.py) with these procedural shapes as a fallback;
 * parts that move on their own are separate templates with their origin on the hinge.
 */
import { tr } from '../geo';
import { PROP_COLORS as C } from '../props/common';
import { rod, strut } from '../props/shapes';
import type { TemplateBuilder, TplCtx } from './parts';

const PI = Math.PI;
const TAU = PI * 2;
const I = tr();

/** A part that only exists in the Blender model: the fallback shape already includes it. */
const bakedOnly =
  (group: string): TemplateBuilder =>
  (t) => {
    t.m('rachas', group);
  };

// ------------------------------------------------------------------ bomb

/** Groups that tell whether the opened case (with a live screen) is available. */
export const BOMB_KIT: readonly string[] = ['bomb', 'bomb_lid'];
/** Screen of the opened case: centre and size of the digits. The reader stands at +Z, so their right is -X. */
export const BOMB_SCREEN = { x: 0.094, y: 0.1226, z: -0.074, w: 0.016, h: 0.028 } as const;

const bomb: TemplateBuilder = (t) => {
  if (t.m('rachas', 'bomb')) {
    t.t('paint').box(tr(0, 0.03, 0.1505), 0.34, 0.016, 0.003, t.w);
    return;
  }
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

/** Lid, hinged at (0, 0.105, -0.15); closed it lies over the case. */
const bombLid: TemplateBuilder = (t) => {
  if (t.m('rachas', 'bomb_lid')) t.t('paint').box(tr(0, 0.0555, 0.15), 0.22, 0.002, 0.03, t.w);
};

const bombLed: TemplateBuilder = (t) => {
  t.gf('#ff2a20').sphere(I, 0.035, 6);
};

/** One bar of a seven-segment digit, 1 long along X. */
const bombSeg: TemplateBuilder = (t) => {
  t.gf('#ffb020').box(I, 1, 0.0006, 0.0034);
};

// ------------------------------------------------------------------ drones

const scoutDrone: TemplateBuilder = (t) => {
  if (t.m('rachas', 'scout_drone')) {
    t.t('paint').box(tr(0, 0.0585, 0.018), 0.05, 0.004, 0.11, t.w);
    t.g().box(tr(0, 0.018, -0.199), 0.045, 0.012, 0.006);
    return;
  }
  t.b('paint').ellipsoid(I, 0.34, 0.12, 0.42, 12, t.c(C.graphite));
  t.t('paint').box(tr(0, 0.062, 0), 0.06, 0.006, 0.3, t.w);
  const d = t.b('dark');
  const dc = t.c(C.charcoal);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      strut(d, I, [0, 0, 0], [sx * 0.26, 0.02, sz * 0.26], 0.035, dc);
      d.cyl(tr(sx * 0.26, 0.03, sz * 0.26), 0.07, 0.07, 0.06, 10, dc);
    }
  for (const sx of [-1, 1]) t.b('metal').box(tr(sx * 0.1, -0.1, 0), 0.012, 0.06, 0.26, t.c(C.steel));
};

/** Stabilised camera, pivot at its centre (drone + (0, -0.07, 0.15)). */
const scoutCam: TemplateBuilder = (t) => {
  if (t.m('rachas', 'scout_cam')) {
    t.g().sphere(tr(0, 0.003, 0.0305), 0.024, 8);
    return;
  }
  t.b('dark').sphere(I, 0.09, 8, t.c(C.charcoal));
  t.g().sphere(tr(0, -0.005, 0.04), 0.04, 6);
};

const rotor =
  (group: string, r: number, blades: number): TemplateBuilder =>
  (t) => {
    if (!t.m('rachas', group)) for (let i = 0; i < blades; i++) t.b('dark').box(tr(0, 0, 0, 0, (i / blades) * PI, 0), r * 2, 0.008, r * 0.16, t.c('#1b1d20'));
    t.f('rotor').disc(tr(0, 0.006, 0, PI / 2, 0, 0), r, 18, t.k);
  };

const combatDrone: TemplateBuilder = (t) => {
  t.t('paint').box(tr(0, 0.102, 0), 0.08, 0.006, 0.6, t.w);
  t.g().sphere(tr(0, 0.0, 0.52), 0.07, 8);
  t.g().box(tr(0, -0.05, -0.351), 0.3, 0.03, 0.006);
  if (t.m('rachas', 'combat_drone')) return;
  const p = t.b('paint');
  const body = t.c('#3b4046');
  p.box(tr(0, 0, 0), 0.42, 0.2, 0.7, body);
  p.prism(tr(0, 0, 0), [-0.1, 0.35, -0.06, 0.5, 0.06, 0.5, 0.1, 0.35], 0.36, body);
  const d = t.b('dark');
  const dc = t.c(C.charcoal);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      d.box(tr(sx * 0.3, 0, sz * 0.3, 0, (sx * sz * PI) / 4, 0), 0.3, 0.05, 0.06, dc);
      d.torus(tr(sx * 0.5, 0.02, sz * 0.5), 0.52, 0.05, 20, dc);
      d.cyl(tr(sx * 0.5, 0, sz * 0.5), 0.09, 0.09, 0.1, 8, dc);
    }
};

/** Gun pod, pivot at drone + (0, -0.16, 0.12); muzzle at z = 0.57. */
const droneGun: TemplateBuilder = (t) => {
  if (t.m('rachas', 'drone_gun')) return;
  t.b('dark').box(I, 0.16, 0.12, 0.34, t.c(C.charcoal));
  t.b('metal').cylZ(tr(0, -0.01, 0.33), 0.04, 0.04, 0.42, 8, t.c(C.steelDark));
  t.b('metal').cylZ(tr(0, -0.01, 0.54), 0.06, 0.06, 0.06, 8, t.c(C.steelDark));
};

// ------------------------------------------------------------------ turret

const turretBase: TemplateBuilder = (t) => {
  t.t('paint').box(tr(0.321, 0.42, -0.05), 0.006, 0.04, 0.22, t.w);
  if (t.m('rachas', 'turret_base')) return;
  t.b('metal').cyl(tr(0, 0.6, 0), 0.12, 0.14, 0.4, 10, t.c(C.steelDark));
  t.b('paint').box(tr(0.22, 0.42, -0.05), 0.2, 0.16, 0.28, t.c(C.olive));
};

/** One leg, pivot at base + 0.45; it stands on (0, -0.45, 0.6). */
const turretLeg: TemplateBuilder = (t) => {
  if (t.m('rachas', 'turret_leg')) return;
  const d = t.b('dark');
  const dc = t.c(C.charcoal);
  strut(d, I, [0, 0, 0], [0, -0.45, 0.6], 0.06, dc);
  d.box(tr(0, -0.435, 0.6), 0.14, 0.03, 0.14, dc);
};

/** Yaw head, pivot at origin (placed at base + 0.8). */
const turretHead: TemplateBuilder = (t) => {
  for (const sx of [-1, 1]) t.t('paint').box(tr(sx * 0.182, 0.17, -0.04), 0.006, 0.05, 0.3, t.w);
  if (t.m('rachas', 'turret_head')) {
    t.t('paint').box(tr(0.246, 0.2565, -0.095), 0.08, 0.003, 0.17, t.w);
    t.g().sphere(tr(-0.034, 0.306, 0.0145), 0.036, 8);
    return;
  }
  t.b('dark').cyl(tr(0, 0.02, 0), 0.26, 0.26, 0.06, 14, t.c(C.charcoal));
  t.b('paint').box(tr(0, 0.15, -0.04), 0.36, 0.22, 0.4, t.c('#4a5157'));
  t.b('paint').prism(tr(0, 0, 0), [0.05, 0.16, 0.05, 0.24, 0.22, 0.24, 0.26, 0.16], 0.34, t.c('#4a5157'));
  t.b('dark').box(tr(0, 0.3, -0.06), 0.14, 0.08, 0.16, t.c(C.graphite));
  t.g().sphere(tr(0, 0.31, 0.03), 0.05, 6);
};

/** Pitch gun, pivot at origin (head + (0, 0.14, 0.06)). */
const turretGun: TemplateBuilder = (t) => {
  if (t.m('rachas', 'turret_gun')) return;
  t.b('dark').cylZ(tr(0, 0, 0.22), 0.11, 0.11, 0.3, 10, t.c(C.graphite));
  t.b('dark').box(tr(0, -0.09, 0.15), 0.08, 0.08, 0.16, t.c(C.charcoal));
};

/** Barrel of the gun, same origin: it recoils along Z. Muzzle at z = 0.895. */
const turretBarrel: TemplateBuilder = (t) => {
  if (t.m('rachas', 'turret_barrel')) return;
  t.b('metal').cylZ(tr(0, 0, 0.6), 0.045, 0.045, 0.5, 8, t.c(C.steelDark));
  t.b('metal').cylZ(tr(0, 0, 0.86), 0.07, 0.07, 0.07, 8, t.c(C.steelDark));
};

/** Muzzle flash along +Z from the muzzle, unit size. */
const gunFlash: TemplateBuilder = (t) => {
  const g = t.gf('#ffd9a0');
  g.cylZ(tr(0, 0, 0.5), 0.02, 0.34, 1, 6);
  for (let i = 0; i < 3; i++) g.box(tr(0, 0, 0.12, 0, 0, (i / 3) * PI), 0.62, 0.05, 0.14);
};

// ------------------------------------------------------------------ gunship

const gunship: TemplateBuilder = (t) => {
  t.gf('#ff3b30').sphere(tr(-7.5, 0.86, 0.85), 0.16, 6);
  t.gf('#46ff8a').sphere(tr(7.5, 0.86, 0.85), 0.16, 6);
  t.gf('#fff4dc').sphere(tr(0, 2.62, -8.6), 0.16, 6);
  if (t.m('rachas', 'gunship')) {
    // strips above the gun ports, on the belly and under the wing tips: it is seen from below
    for (const sx of [-1, 1]) {
      t.g().box(tr(sx * 0.868, 0.24, 0.2), 0.03, 0.07, 3.6);
      t.t('paint').box(tr(sx * 6.3, 0.765, 0.55, 0, 0, sx * 0.03), 0.7, 0.05, 0.9, t.w);
    }
    t.g().box(tr(0, -0.922, 0.4), 0.1, 0.02, 4.4);
    t.t('paint').box(tr(0, -0.918, 0.4), 0.7, 0.02, 4.6, t.w);
    return;
  }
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
  // relation strips + team band
  for (const sx of [-1, 1]) t.g().box(tr(sx * 0.9, 0.15, -0.5), 0.02, 0.08, 6);
  t.t('paint').box(tr(0, -0.88, 0.5), 0.9, 0.03, 5, t.w);
};

const gunshipProp: TemplateBuilder = (t) => {
  if (!t.m('rachas', 'gunship_prop')) for (let i = 0; i < 4; i++) t.b('dark').box(tr(0, 0, 0, 0, 0, (i / 4) * PI), 0.18, 3.4, 0.04, t.c('#1b1d20'));
  t.f('rotor').disc(tr(0, 0, 0.03), 1.7, 24, t.k);
};

/** Slow side gun along +Z, pivot on its trunnion in the front port. Muzzle at z = 1.43. */
const gunshipGun: TemplateBuilder = (t) => {
  if (t.m('rachas', 'gunship_gun')) return;
  t.b('metal').box(I, 0.5, 0.3, 0.7, t.c(C.steelDark));
  t.b('metal').cylZ(tr(0, 0, 0.8), 0.16, 0.16, 1.2, 8, t.c(C.steelDark));
};

/** Rotary gun of the rear port; it spins around Z. Muzzle at z = 0.93. */
const gunshipRot: TemplateBuilder = (t) => {
  if (!t.m('rachas', 'gunship_rot')) t.b('metal').cylZ(tr(0, 0, 0.4), 0.24, 0.24, 1.0, 6, t.c(C.steelDark));
};

// ------------------------------------------------------------------ airstrike

const marker: TemplateBuilder = (t) => {
  t.t('paint').cyl(tr(0, 0.33, 0), 0.142, 0.142, 0.03, 16, t.w);
  t.g().sphere(tr(0, 0.5, 0), 0.08, 8);
  if (t.m('rachas', 'marker')) return;
  const d = t.b('dark');
  const dc = t.c(C.charcoal);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    strut(d, I, [0, 0.3, 0], [Math.sin(a) * 0.25, 0, Math.cos(a) * 0.25], 0.025, dc);
  }
  t.b('paint').cyl(tr(0, 0.38, 0), 0.12, 0.14, 0.16, 10, t.c(C.graphite));
};

/** Missile along +Y (nose up); the entity rotates it along its flight direction. */
const missile: TemplateBuilder = (t) => {
  t.t('paint').cyl(tr(0, 0.8, 0), 0.305, 0.305, 0.12, 20, t.w);
  if (t.m('rachas', 'missile')) return;
  const p = t.b('paint');
  const c = t.c('#7d8288');
  p.cyl(I, 0.3, 0.3, 2.4, 12, c);
  p.cyl(tr(0, 1.5, 0), 0.0, 0.3, 0.6, 12, c);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    t.b('dark').box(tr(Math.sin(a) * 0.17, 0.5, Math.cos(a) * 0.17, 0, a, 0), 0.015, 0.25, 0.1, t.c(C.charcoal));
  }
  t.b('dark').cyl(tr(0, -1.27, 0), 0.24, 0.2, 0.15, 10, t.c(C.charcoal));
};

/** Folding tail fin, hinged along Y at missile + (0, -0.95, 0.165); it opens towards +Z. */
const missileFin: TemplateBuilder = (t) => {
  if (!t.m('rachas', 'missile_fin')) t.b('dark').box(tr(0, 0, 0.1), 0.02, 0.45, 0.2, t.c(C.charcoal));
};

/** Exhaust from the nozzle at missile + (0, -1.33, 0), towards -Y. */
const missileFlame: TemplateBuilder = (t) => {
  t.gf('#ffd08a').cyl(tr(0, -0.42, 0), 0.2, 0.02, 0.85, 10);
  t.gf('#ff8a3c').cyl(tr(0, -0.62, 0), 0.24, 0.01, 1.25, 10);
};

// ------------------------------------------------------------------ supply drop

const dropCrate: TemplateBuilder = (t) => {
  t.g().sphere(tr(0, 1.33, 0), 0.12, 8);
  if (t.m('rachas', 'drop_crate')) {
    for (const s of [-1, 1]) {
      t.t('paint').box(tr(s * 0.24, 1.1865, 0), 0.2, 0.004, 0.2, t.w);
      t.t('paint').box(tr(0, 1.02, s * 0.7055), 0.5, 0.06, 0.004, t.w);
      t.t('paint').box(tr(s * 0.7055, 1.02, 0), 0.004, 0.06, 0.5, t.w);
    }
    return;
  }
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
};

/** Edge of the canopy in the relation colour, following the scallops of the model (`canopy` in rachas.py). */
function hem(t: TplCtx, gores: number, d: number): void {
  const n = gores * 4;
  const at = (i: number): [number, number, number] => {
    const g = Math.abs(Math.sin((i / n) * PI * gores)) ** 0.75;
    const r = 2.55 * (1 - 0.07 * (1 - g));
    return [Math.sin((i / n) * TAU) * r, 6.153 + 0.13 * g, Math.cos((i / n) * TAU) * r];
  };
  for (let i = 0; i < n; i++) rod(t.t('fabric'), I, at(i), at(i + 1), d, 5, t.w);
}

/** Canopy and suspension lines, which meet at y = 2. */
const chute: TemplateBuilder = (t) => {
  const top = 6.4;
  if (t.m('rachas', 'chute')) {
    hem(t, 16, 0.07);
    t.t('fabric').torus(tr(0, top + 1.29, 0), 0.54, 0.06, 16, t.w);
    return;
  }
  t.b('fabric').ellipsoid(tr(0, top, 0), 5.4, 2.6, 5.4, 16, t.c('#cfc8b4'), 0.5);
  t.t('fabric').torus(tr(0, top + 1.18, 0), 1.3, 0.22, 16, t.w);
  t.t('fabric').torus(tr(0, top + 0.02, 0), 5.35, 0.1, 24, t.w);
  const lines = t.b('dark');
  const lc = t.c('#2a2a2a');
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const cx = i % 2 ? 0.6 : -0.6;
    const cz = i < 4 ? 0.6 : -0.6;
    rod(lines, I, [cx * 0.4, 2.0, cz * 0.4], [Math.sin(a) * 2.65, top, Math.cos(a) * 2.65], 0.02, 3, lc);
  }
};

/** Webbing from the corners of the crate (y = 1.26) to the lines (y = 2). */
const chuteRisers: TemplateBuilder = (t) => {
  if (t.m('rachas', 'chute_risers')) return;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rod(t.b('dark'), I, [sx * 0.7, 1.2, sz * 0.7], [sx * 0.24, 2.0, sz * 0.24], 0.025, 3, t.c('#2a2a2a'));
};

export const STREAK_TEMPLATES: Readonly<Record<string, TemplateBuilder>> = {
  bomb,
  bomb_lid: bombLid,
  bomb_led: bombLed,
  bomb_seg: bombSeg,
  scout_drone: scoutDrone,
  scout_arm: bakedOnly('scout_arm'),
  scout_cam: scoutCam,
  rotor_small: rotor('rotor_small', 0.15, 2),
  combat_drone: combatDrone,
  drone_duct: bakedOnly('drone_duct'),
  drone_gun: droneGun,
  rotor_duct: rotor('rotor_duct', 0.22, 3),
  turret_base: turretBase,
  turret_leg: turretLeg,
  turret_head: turretHead,
  turret_gun: turretGun,
  turret_barrel: turretBarrel,
  gun_flash: gunFlash,
  gunship,
  gunship_prop: gunshipProp,
  gunship_gun: gunshipGun,
  gunship_rot: gunshipRot,
  marker,
  missile,
  missile_fin: missileFin,
  missile_flame: missileFlame,
  drop_crate: dropCrate,
  chute,
  chute_risers: chuteRisers,
};
