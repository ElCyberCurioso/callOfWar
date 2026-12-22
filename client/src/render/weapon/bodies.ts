/**
 * Body builders: turn a WeaponModelSpec (+ attachments) into geometry and a {@link WeaponLayout}
 * (anchor points used by the viewmodel, avatars, effects and the armory camera).
 */
import type { AttachmentDef, AttachmentSlot, WeaponDef, WeaponModelSpec } from '@zf/shared/types/content';
import type { WeaponGeo } from './wgeo';
import type { WeaponLayer, ReticleKind } from './wmat';
import {
  buildBipod,
  buildFlashlight,
  buildForegrip,
  buildFrontIron,
  buildLaser,
  buildMagazine,
  buildMuzzle,
  buildOptic,
  buildPistolGrip,
  buildRearIron,
  buildStock,
  buildTriggerGroup,
  type MagDims,
  type MagMod,
  type MuzzleKind,
  type OpticResult,
  type StockStyle,
} from './parts';

export type AttachSet = Partial<Record<AttachmentSlot, AttachmentDef>>;

export type ActionKind = 'charging' | 'side' | 'bolt' | 'pump' | 'cover' | 'slide' | 'cylinder';

export interface Anchor {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface WeaponLayout {
  isHandgun: boolean;
  muzzle: { x: number; y: number; z: number };
  eject: { x: number; y: number; z: number };
  /** ADS eye position (sight line, behind the sight by the eye relief). */
  sightEye: { x: number; y: number; z: number };
  sightAxisY: number;
  /** Point that must stay on the screen centre at full ADS: front post tip, or the reticle in the lens. */
  aimPoint: { x: number; y: number; z: number };
  /** Z of the iron front post (undefined with an optic). */
  frontSightZ?: number;
  /** Half size of the optic window (the collimated reticle stays inside), null for irons. */
  lens: { x: number; y: number } | null;
  /** Viewmodel FOV factor at full ADS (magnified optics < 0.88). */
  adsVmZoom: number;
  reticle: ReticleKind | 'iron';
  /** Right (trigger) hand wrist anchor. */
  gripR: Anchor;
  /** Left (support) hand wrist anchor. */
  gripL: Anchor;
  /** Magazine group pivot (magwell bottom) + hand anchor relative to it. */
  magPivot: { x: number; y: number; z: number };
  magHand: Anchor;
  magKind: WeaponModelSpec['magType'];
  action: { kind: ActionKind; pivot: { x: number; y: number; z: number }; travel: number };
  /** Where the support hand grabs the action (charging handle / bolt / pump / slide). */
  actionHand: Anchor;
  /** Stock butt centre (shoulder contact). */
  butt: { x: number; y: number; z: number };
  laser: { x: number; y: number; z: number } | null;
  flashlight: { x: number; y: number; z: number } | null;
  slotAnchors: Record<AttachmentSlot, { x: number; y: number; z: number }>;
  /** Bounding extent along Z (for camera framing). */
  zMin: number;
  zMax: number;
  yMin: number;
  yMax: number;
}

interface LongParams {
  style: 'ar' | 'ak' | 'smg' | 'pdw' | 'bolt' | 'pump' | 'lmg' | 'bullpup';
  buttDist: number;
  recvZ0: number;
  recvZ1: number;
  upTop: number;
  lowBot: number;
  hw: number;
  magZ: number;
  gripZ: number;
  barrelD: number;
  hgFrac: number;
  hgSize: number;
  mag: MagDims;
  defaultMuzzle: MuzzleKind;
}

function longParams(spec: WeaponModelSpec, def: WeaponDef): LongParams {
  const magN = def.stats.magSize;
  switch (spec.body) {
    case 'rifle':
      return {
        style: 'ar', buttDist: 0.34, recvZ0: -0.115, recvZ1: 0.15, upTop: 0.03, lowBot: -0.042, hw: 0.012, magZ: 0.074,
        gripZ: -0.035, barrelD: spec.handguard === 'heavy' ? 0.019 : 0.016, hgFrac: 0.7, hgSize: spec.handguard === 'heavy' ? 0.052 : 0.044,
        mag: { len: 0.07 + magN * 0.0028, w: spec.magType === 'curved' ? 0.022 : 0.026, d: spec.magType === 'curved' ? 0.06 : 0.068, tilt: 0.06 },
        defaultMuzzle: spec.details?.includes('flash_hider') ? 'flash_hider' : 'birdcage',
      };
    case 'dmr':
      return {
        style: 'ar', buttDist: 0.36, recvZ0: -0.125, recvZ1: 0.165, upTop: 0.033, lowBot: -0.046, hw: 0.0135, magZ: 0.08,
        gripZ: -0.035, barrelD: 0.019, hgFrac: 0.8, hgSize: 0.048,
        mag: { len: 0.05 + magN * 0.004, w: 0.026, d: 0.072, tilt: 0.04 }, defaultMuzzle: 'brake_default',
      };
    case 'carbine':
      return {
        style: 'ak', buttDist: 0.31, recvZ0: -0.11, recvZ1: 0.16, upTop: 0.034, lowBot: -0.04, hw: 0.0145, magZ: 0.078,
        gripZ: -0.03, barrelD: 0.017, hgFrac: 0.66, hgSize: 0.048,
        mag: { len: 0.06 + magN * 0.003, w: 0.026, d: 0.066, tilt: 0.14 }, defaultMuzzle: 'cone',
      };
    case 'smg':
      return {
        style: 'smg', buttDist: 0.29, recvZ0: -0.075, recvZ1: 0.13, upTop: 0.027, lowBot: -0.032, hw: 0.0135, magZ: 0.055,
        gripZ: -0.035, barrelD: 0.014, hgFrac: 0.86, hgSize: 0.04,
        mag: { len: 0.06 + magN * 0.0032, w: 0.021, d: 0.036, tilt: 0.05 }, defaultMuzzle: spec.magType === 'curved' ? 'flash_hider' : 'crown',
      };
    case 'pdw':
      return {
        style: 'pdw', buttDist: 0.2, recvZ0: -0.2, recvZ1: 0.11, upTop: 0.04, lowBot: -0.052, hw: 0.021, magZ: 0.058,
        gripZ: -0.02, barrelD: 0.014, hgFrac: 1, hgSize: 0.046,
        mag: { len: 0.07 + magN * 0.003, w: 0.022, d: 0.038, tilt: 0.0 }, defaultMuzzle: 'none',
      };
    case 'sniper':
      return {
        style: def.fireMode === 'bolt' ? 'bolt' : 'ar', buttDist: 0.42, recvZ0: -0.13, recvZ1: 0.13, upTop: 0.024, lowBot: -0.046, hw: 0.017,
        magZ: 0.04, gripZ: -0.06, barrelD: 0.022, hgFrac: 0.55, hgSize: 0.05,
        mag: { len: 0.045 + magN * 0.004, w: 0.03, d: 0.085, tilt: 0.0 }, defaultMuzzle: 'brake_default',
      };
    case 'shotgun_pump':
      return {
        style: 'pump', buttDist: 0.36, recvZ0: -0.1, recvZ1: 0.13, upTop: 0.028, lowBot: -0.046, hw: 0.016, magZ: 0.05,
        gripZ: -0.045, barrelD: 0.026, hgFrac: 0, hgSize: 0.05,
        mag: { len: 0, w: 0.024, d: 0.024, tilt: 0 }, defaultMuzzle: 'crown',
      };
    case 'shotgun_auto':
      return {
        style: 'ak', buttDist: 0.33, recvZ0: -0.12, recvZ1: 0.17, upTop: 0.036, lowBot: -0.046, hw: 0.018, magZ: 0.085,
        gripZ: -0.035, barrelD: 0.024, hgFrac: 0.62, hgSize: 0.056,
        mag: { len: 0.05 + magN * 0.008, w: 0.036, d: 0.075, tilt: 0.1 }, defaultMuzzle: 'brake_default',
      };
    case 'lmg':
      return {
        style: 'lmg', buttDist: 0.38, recvZ0: -0.15, recvZ1: 0.19, upTop: 0.046, lowBot: -0.055, hw: 0.024, magZ: 0.075,
        gripZ: -0.045, barrelD: 0.021, hgFrac: 0.58, hgSize: 0.058,
        mag: { len: 0.1, w: 0.03, d: 0.07, tilt: 0 }, defaultMuzzle: 'cone',
      };
    case 'bullpup':
    default:
      return {
        style: 'bullpup', buttDist: 0.4, recvZ0: -0.4, recvZ1: 0.13, upTop: 0.038, lowBot: -0.056, hw: 0.021, magZ: -0.16,
        gripZ: 0.0, barrelD: 0.016, hgFrac: 0.62, hgSize: 0.044,
        mag: { len: 0.07 + magN * 0.0028, w: 0.024, d: 0.066, tilt: 0.08 }, defaultMuzzle: 'flash_hider',
      };
  }
}

function magModOf(a: AttachmentDef | undefined): MagMod {
  if (!a) return 'none';
  if (a.id === 'mag_extended') return 'extended';
  if (a.id === 'mag_fast') return 'fast';
  return 'plus';
}

function muzzleOf(a: AttachmentDef | undefined, def: MuzzleKind): MuzzleKind {
  if (!a) return def;
  if (a.id === 'muzzle_suppressor') return 'suppressor';
  if (a.id === 'muzzle_compensator') return 'compensator';
  if (a.id === 'muzzle_brake') return 'brake';
  return def;
}

function stockOf(a: AttachmentDef | undefined, def: WeaponModelSpec['stock']): StockStyle {
  if (!a) return def;
  if (a.id === 'stock_light') return 'light';
  if (a.id === 'stock_tactical') return 'tactical';
  if (a.id === 'stock_stabilized') return 'stabilized';
  return def;
}

function barrelMods(a: AttachmentDef | undefined): { len: number; d: number; fluted: boolean } {
  if (!a) return { len: 1, d: 1, fluted: false };
  switch (a.id) {
    case 'barrel_short':
      return { len: 0.74, d: 1, fluted: false };
    case 'barrel_standard_plus':
      return { len: 1.08, d: 1.08, fluted: true };
    case 'barrel_long':
      return { len: 1.3, d: 1.04, fluted: false };
    case 'barrel_heavy':
      return { len: 1.02, d: 1.45, fluted: true };
    default:
      return { len: 1, d: 1, fluted: false };
  }
}

const A = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Anchor => ({ x, y, z, rx, ry, rz });

// Default hand poses (wrist anchors; see README.models.md for the hand frame convention).
const RIGHT_GRIP_RX = -1.2;

/** Builds a long gun. */
export function buildLongGun(wg: WeaponGeo, def: WeaponDef, att: AttachSet): WeaponLayout {
  const spec = def.model;
  const P = longParams(spec, def);
  const details = spec.details ?? [];
  const bm = barrelMods(att.barrel);
  const hw = P.hw;
  const style = P.style;

  // --- barrel extents
  const muzzleBase = spec.length - P.buttDist;
  const barrelLen = spec.barrelLength * bm.len;
  const barrelZ1 = muzzleBase + spec.barrelLength * (bm.len - 1);
  const barrelZ0 = Math.min(P.recvZ1 - 0.02, barrelZ1 - barrelLen);
  const bd = P.barrelD * bm.d;
  const exposed = muzzleBase - P.recvZ1;
  let hgZ1 = P.recvZ1 + exposed * P.hgFrac;
  if (bm.len < 1) hgZ1 = Math.min(hgZ1, barrelZ1 - 0.05);
  if (style === 'pdw') hgZ1 = barrelZ1;
  const hgZ0 = P.recvZ1;
  const hs = P.hgSize;
  const railTop = P.upTop + 0.0105;
  let topRailZ0 = P.recvZ0 + 0.01;
  let topRailZ1 = P.recvZ1;

  // ============================================================ receiver
  const gripY = P.lowBot + 0.008;
  let magPivotY = P.lowBot;
  let ejectZ = 0.03;
  let ejectY = 0.012;
  let actionKind: ActionKind = 'charging';
  let actionPivot = { x: 0, y: P.upTop - 0.006, z: P.recvZ0 + 0.012 };
  let actionTravel = 0.06;
  let actionHand = A(-0.03, P.upTop + 0.02, P.recvZ0 - 0.06, -1.0, 0.3, 1.2);
  let stockTopY = 0.012;
  let stockZ0 = P.recvZ0;
  let buttZ = muzzleBase - spec.length;

  switch (style) {
    case 'ar': {
      // upper receiver
      wg.prism('body', 0, [-0.01, P.recvZ0, P.upTop, P.recvZ0 + 0.004, P.upTop, P.recvZ1, -0.01, P.recvZ1], hw * 2);
      // forward assist + brass deflector (right side)
      wg.box('body', hw + 0.006, 0.012, -0.03, 0.012, 0.018, 0.03);
      if (wg.detail) wg.cylZ('metal', hw + 0.012, 0.018, -0.045, 0.012, 0.012, 0.02, 10);
      // lower receiver with flared magwell
      wg.prism('body', 0, [-0.01, P.recvZ0 + 0.01, -0.01, P.recvZ1 - 0.01, P.lowBot, P.recvZ1 - 0.025, P.lowBot, P.recvZ0 + 0.03], hw * 2 + 0.002);
      wg.prism('body', 0, [P.lowBot + 0.002, P.magZ - P.mag.d / 2 - 0.008, P.lowBot + 0.002, P.magZ + P.mag.d / 2 + 0.008, P.lowBot - 0.016, P.magZ + P.mag.d / 2 + 0.012, P.lowBot - 0.016, P.magZ - P.mag.d / 2 - 0.006], P.mag.w + 0.008);
      magPivotY = P.lowBot - 0.016;
      // buffer tube housing at rear
      wg.prism('body', 0, [P.upTop - 0.004, P.recvZ0, P.upTop - 0.004, P.recvZ0 - 0.012, P.lowBot + 0.012, P.recvZ0 - 0.012, P.lowBot + 0.012, P.recvZ0 + 0.02], hw * 2);
      wg.pins2('metal', hw + 0.001, -0.02, P.recvZ0 + 0.02);
      wg.pins2('metal', hw + 0.001, -0.02, P.recvZ1 - 0.02);
      // ejection port with dust cover
      wg.box('dark', hw + 0.0005, 0.011, 0.035, 0.002, 0.014, 0.05);
      if (wg.detail) wg.box('body', hw + 0.0015, 0.004, 0.035, 0.002, 0.004, 0.05);
      // bolt release (left)
      if (wg.detail) wg.box('metal', -hw - 0.003, -0.02, 0.03, 0.004, 0.02, 0.008);
      ejectZ = 0.035;
      ejectY = 0.011;
      stockTopY = P.upTop - 0.012;
      // charging handle (action)
      actionKind = 'charging';
      actionPivot = { x: 0, y: P.upTop - 0.006, z: P.recvZ0 + 0.008 };
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.box('metal', 0, P.upTop - 0.006, P.recvZ0 + 0.03, 0.01, 0.008, 0.05);
        wg.box('metal', 0, P.upTop - 0.004, P.recvZ0 - 0.002, 0.042, 0.008, 0.012);
        wg.box('metal', -0.022, P.upTop - 0.004, P.recvZ0 - 0.0, 0.008, 0.01, 0.018);
      });
      actionHand = A(-0.04, P.upTop + 0.01, P.recvZ0 - 0.07, -0.9, 0.35, 1.3);
      // rear part of top rail starts at receiver rear
      topRailZ0 = P.recvZ0 + 0.004;
      break;
    }
    case 'ak': {
      // stamped receiver box with top cover
      wg.prism('body', 0, [P.upTop - 0.01, P.recvZ0, P.upTop - 0.004, P.recvZ0 + 0.03, P.upTop - 0.004, P.recvZ1, P.lowBot + 0.006, P.recvZ1, P.lowBot, P.recvZ1 - 0.02, P.lowBot, P.recvZ0 + 0.02, P.lowBot + 0.01, P.recvZ0], hw * 2);
      // rounded top cover
      wg.batch('body').cyl(wg.m(0, P.upTop - 0.012, (P.recvZ0 + P.recvZ1) / 2 - 0.01, Math.PI / 2, 0, 0), hw * 2 + 0.002, hw * 2 + 0.002, P.recvZ1 - P.recvZ0 - 0.03, wg.t(14), { uvMode: 'world' });
      // magwell lip
      wg.box('body', 0, P.lowBot - 0.006, P.magZ, P.mag.w + 0.008, 0.012, P.mag.d + 0.012);
      magPivotY = P.lowBot - 0.008;
      // side rails / stamping ribs
      if (wg.detail) {
        wg.box('body', hw + 0.0015, -0.005, (P.recvZ0 + P.recvZ1) / 2, 0.003, 0.006, P.recvZ1 - P.recvZ0 - 0.02);
        wg.box('body', -hw - 0.0015, -0.005, (P.recvZ0 + P.recvZ1) / 2, 0.003, 0.006, P.recvZ1 - P.recvZ0 - 0.02);
        for (const z of [P.recvZ0 + 0.03, P.recvZ1 - 0.03, 0.02]) wg.pins2('metal', hw + 0.001, -0.022, z);
        // selector lever (long, right side)
        wg.box('metal', hw + 0.003, 0.01, 0.0, 0.003, 0.008, 0.09, 0.06, 0, 0);
      }
      // ejection port (right)
      wg.box('dark', hw + 0.0005, 0.016, 0.05, 0.002, 0.016, 0.06);
      ejectZ = 0.05;
      ejectY = 0.016;
      stockTopY = P.upTop - 0.01;
      // side charging handle + visible bolt carrier
      actionKind = 'side';
      actionPivot = { x: hw, y: 0.016, z: 0.09 };
      actionTravel = 0.075;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.box('metal', hw + 0.001, 0.016, 0.05, 0.004, 0.012, 0.06);
        wg.box('metal', hw + 0.012, 0.016, 0.085, 0.022, 0.006, 0.008);
        wg.sphere('metal', hw + 0.024, 0.016, 0.085, 0.012, 8);
      });
      actionHand = A(hw + 0.07, 0.02, 0.03, -0.3, -1.4, 0.2);
      topRailZ0 = P.recvZ0 + 0.04;
      break;
    }
    case 'smg': {
      // tubular upper + polymer lower frame
      const upY = 0.006;
      wg.tubeZ('body', 0, upY, P.recvZ0, P.recvZ1, hw * 2 + 0.012, hw * 2 + 0.012, 18);
      wg.tubeZ('body', 0, upY, P.recvZ0 - 0.006, P.recvZ0, hw * 2 + 0.004, hw * 2 + 0.012, 18);
      wg.prism('sec', 0, [-0.008, P.recvZ0 + 0.01, -0.008, P.recvZ1 - 0.02, P.lowBot, P.recvZ1 - 0.035, P.lowBot, P.recvZ0 + 0.025], hw * 2);
      // magwell sleeve
      wg.box('sec', 0, P.lowBot - 0.014, P.magZ, P.mag.w + 0.008, 0.03, P.mag.d + 0.01);
      magPivotY = P.lowBot - 0.022;
      wg.box('dark', hw + 0.0055, 0.014, 0.03, 0.002, 0.012, 0.035);
      ejectZ = 0.03;
      ejectY = 0.014;
      stockTopY = upY;
      // cocking tube + handle (top-left, HK style)
      wg.tubeZ('body', 0, upY + 0.02, P.recvZ1 - 0.02, P.recvZ1 + 0.06, 0.012, 0.012, 10);
      actionKind = 'side';
      actionPivot = { x: -hw - 0.006, y: upY + 0.018, z: P.recvZ1 + 0.03 };
      actionTravel = 0.06;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.box('metal', -hw - 0.006, upY + 0.018, P.recvZ1 + 0.03, 0.006, 0.006, 0.012);
        wg.box('metal', -hw - 0.018, upY + 0.02, P.recvZ1 + 0.034, 0.02, 0.008, 0.01, 0, 0.3, 0);
      });
      actionHand = A(-hw - 0.07, upY + 0.01, P.recvZ1 - 0.02, -0.4, 1.2, -0.3);
      topRailZ0 = P.recvZ0 + 0.01;
      break;
    }
    case 'pdw': {
      // angular one-piece shell (Vector-like): tall rear, sloped front, integrated grip frame
      wg.prism('body', 0, [P.upTop, P.recvZ0 + 0.02, P.upTop, P.recvZ1 - 0.01, P.upTop - 0.02, P.recvZ1, -0.035, P.recvZ1, -0.05, P.recvZ1 - 0.02, -0.06, P.recvZ0 + 0.05, -0.04, P.recvZ0, P.upTop - 0.02, P.recvZ0], hw * 2);
      // lower forward block housing the mag well (vertical)
      wg.prism('sec', 0, [-0.04, P.magZ - 0.035, -0.04, P.magZ + 0.03, P.lowBot - 0.03, P.magZ + 0.025, P.lowBot - 0.03, P.magZ - 0.03], P.mag.w + 0.012);
      magPivotY = P.lowBot - 0.03;
      // side panels + vents
      wg.prism('sec', 0, [P.upTop - 0.008, P.recvZ0 + 0.03, P.upTop - 0.008, P.recvZ0 + 0.13, -0.02, P.recvZ0 + 0.13, -0.035, P.recvZ0 + 0.03], hw * 2 + 0.004);
      wg.ventsZ('dark', hw + 0.0015, 0.012, P.recvZ0 + 0.15, P.recvZ1 - 0.02, 5, 0.01, 0.014);
      // rear butt pad
      wg.box('dark', 0, -0.015, P.recvZ0 - 0.004, hw * 2 - 0.004, 0.06, 0.01);
      wg.box('dark', hw + 0.0005, 0.02, 0.0, 0.002, 0.012, 0.03);
      ejectZ = 0.0;
      ejectY = 0.02;
      stockTopY = 0.02;
      stockZ0 = P.recvZ0;
      buttZ = P.recvZ0 - 0.004;
      actionKind = 'side';
      actionPivot = { x: -hw, y: P.upTop - 0.012, z: 0.02 };
      actionTravel = 0.05;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.box('metal', -hw - 0.008, P.upTop - 0.012, 0.02, 0.016, 0.008, 0.014);
      });
      actionHand = A(-hw - 0.06, P.upTop - 0.02, -0.04, -0.4, 1.2, -0.3);
      topRailZ0 = P.recvZ0 + 0.03;
      topRailZ1 = P.recvZ1 - 0.01;
      break;
    }
    case 'bolt': {
      // round action on a chassis
      wg.tubeZ('metal', 0, 0.004, P.recvZ0 + 0.02, P.recvZ1, 0.036, 0.036, 20);
      wg.prism('body', 0, [-0.004, P.recvZ0 - 0.01, -0.004, P.recvZ1 + 0.02, P.lowBot, P.recvZ1 + 0.01, P.lowBot, P.recvZ0 + 0.03], 0.038);
      wg.box('body', 0, P.lowBot - 0.008, P.magZ, P.mag.w + 0.01, 0.016, P.mag.d + 0.01);
      magPivotY = P.lowBot - 0.016;
      if (wg.detail) {
        for (const z of [P.recvZ0 + 0.04, P.recvZ1 - 0.02]) wg.pins2('metal', 0.0195, -0.02, z, 0.008);
        wg.box('dark', 0.0185, 0.0, 0.03, 0.002, 0.014, 0.06);
      }
      ejectZ = 0.03;
      ejectY = 0.014;
      stockTopY = 0.008;
      // bolt with handle (right side, rear)
      actionKind = 'bolt';
      actionPivot = { x: 0, y: 0.004, z: P.recvZ0 + 0.03 };
      actionTravel = 0.09;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.tubeZ('metal', 0, 0.004, P.recvZ0 - 0.012, P.recvZ0 + 0.03, 0.03, 0.03, 16);
        wg.tubeZ('dark', 0, 0.004, P.recvZ0 - 0.03, P.recvZ0 - 0.012, 0.026, 0.03, 14);
        wg.box('metal', 0.03, 0.0, P.recvZ0 + 0.015, 0.05, 0.007, 0.007, 0, 0, -0.35);
        wg.sphere('dark', 0.055, -0.01, P.recvZ0 + 0.015, 0.02, 10);
      });
      actionHand = A(0.07, -0.01, P.recvZ0 - 0.05, -1.1, -0.5, -0.4);
      topRailZ0 = P.recvZ0 + 0.0;
      break;
    }
    case 'pump': {
      // rounded shotgun receiver
      wg.prism('body', 0, [P.upTop - 0.01, P.recvZ0, P.upTop, P.recvZ0 + 0.03, P.upTop, P.recvZ1, P.lowBot + 0.005, P.recvZ1, P.lowBot, P.recvZ1 - 0.02, P.lowBot, P.recvZ0 + 0.02, P.lowBot + 0.015, P.recvZ0], hw * 2);
      wg.batch('body').cyl(wg.m(0, P.upTop - 0.008, (P.recvZ0 + P.recvZ1) / 2 + 0.012, Math.PI / 2, 0, 0), hw * 2, hw * 2, P.recvZ1 - P.recvZ0 - 0.025, wg.t(16), { uvMode: 'world' });
      // ejection port + loading port
      wg.box('dark', hw + 0.0005, 0.008, 0.04, 0.002, 0.018, 0.055);
      wg.box('dark', 0, P.lowBot + 0.0005, 0.05, 0.018, 0.002, 0.06);
      if (wg.detail) for (const z of [P.recvZ0 + 0.03, P.recvZ1 - 0.02]) wg.pins2('metal', hw + 0.001, -0.025, z, 0.007);
      magPivotY = P.lowBot;
      ejectZ = 0.04;
      ejectY = 0.008;
      stockTopY = P.upTop - 0.008;
      actionKind = 'pump';
      actionTravel = 0.085;
      break;
    }
    case 'lmg': {
      // large receiver with feed tray; hinged top cover is the action
      wg.prism('body', 0, [P.upTop - 0.018, P.recvZ0, P.upTop - 0.018, P.recvZ1, P.lowBot + 0.01, P.recvZ1, P.lowBot, P.recvZ1 - 0.03, P.lowBot, P.recvZ0 + 0.04, P.lowBot + 0.02, P.recvZ0], hw * 2);
      wg.box('metal', 0, -0.004, (P.recvZ0 + P.recvZ1) / 2 + 0.02, hw * 2 + 0.004, 0.006, P.recvZ1 - P.recvZ0 - 0.06);
      if (wg.detail) {
        wg.ventsZ('dark', hw + 0.0015, -0.03, P.recvZ0 + 0.05, P.recvZ1 - 0.04, 6, 0.012, 0.02);
        for (const z of [P.recvZ0 + 0.03, 0.03, P.recvZ1 - 0.03]) wg.pins2('metal', hw + 0.001, -0.015, z, 0.008);
        // feed tray (left side) entry
        wg.box('metal', -hw - 0.008, 0.008, 0.04, 0.016, 0.02, 0.05);
      }
      // ejection port bottom-right
      wg.box('dark', hw + 0.0005, -0.02, 0.06, 0.002, 0.014, 0.05);
      ejectZ = 0.06;
      ejectY = -0.02;
      magPivotY = P.lowBot;
      stockTopY = P.upTop - 0.02;
      actionKind = 'cover';
      actionPivot = { x: 0, y: P.upTop - 0.018, z: P.recvZ0 + 0.04 };
      actionTravel = 1.1;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.prism('body', 0, [P.upTop - 0.018, P.recvZ0 + 0.035, P.upTop, P.recvZ0 + 0.045, P.upTop, P.recvZ1 - 0.04, P.upTop - 0.018, P.recvZ1 - 0.03], hw * 2 + 0.004);
        wg.cylX('metal', 0, P.upTop - 0.018, P.recvZ0 + 0.04, 0.01, hw * 2 + 0.01, 10);
        wg.railZ('dark', 0, P.upTop, P.recvZ0 + 0.06, P.recvZ1 - 0.05);
        wg.box('metal', hw + 0.004, P.upTop - 0.006, P.recvZ1 - 0.045, 0.008, 0.01, 0.02);
      });
      actionHand = A(-0.05, P.upTop + 0.02, P.recvZ1 - 0.08, -0.6, 0.3, 1.6);
      break;
    }
    case 'bullpup': {
      // streamlined shell: rear butt housing + forward upper
      const r0 = P.recvZ0;
      const r1 = P.recvZ1;
      wg.prism('body', 0, [P.upTop - 0.006, r0 + 0.01, P.upTop, r0 + 0.08, P.upTop, r1, -0.02, r1, -0.03, r1 - 0.03, -0.03, -0.05, P.lowBot, -0.1, P.lowBot - 0.03, r0 + 0.03, P.lowBot - 0.03, r0], hw * 2);
      // cheek rest + side panels
      wg.prism('sec', 0, [P.upTop + 0.004, r0 + 0.04, P.upTop + 0.004, -0.18, P.upTop - 0.02, -0.16, P.upTop - 0.02, r0 + 0.04], hw * 2 + 0.004);
      wg.prism('sec', 0, [-0.005, -0.3, -0.005, -0.06, P.lowBot + 0.004, -0.1, P.lowBot - 0.02, -0.3], hw * 2 + 0.003);
      // butt pad
      wg.box('dark', 0, (P.upTop + P.lowBot - 0.03) / 2, r0 - 0.004, hw * 2 + 0.002, P.upTop - P.lowBot + 0.03, 0.012);
      // magwell behind the trigger
      wg.box('body', 0, P.lowBot - 0.004, P.magZ, P.mag.w + 0.01, 0.016, P.mag.d + 0.012);
      magPivotY = P.lowBot - 0.012;
      // ejection port (right, behind mag)
      wg.box('dark', hw + 0.0005, 0.01, -0.13, 0.002, 0.016, 0.05);
      ejectZ = -0.13;
      ejectY = 0.01;
      // forward charging handle (left side)
      actionKind = 'side';
      actionPivot = { x: -hw, y: 0.022, z: 0.06 };
      actionTravel = 0.08;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.box('metal', -hw - 0.01, 0.022, 0.06, 0.02, 0.008, 0.012);
        wg.sphere('metal', -hw - 0.02, 0.022, 0.06, 0.012, 8);
      });
      actionHand = A(-hw - 0.07, 0.02, 0.0, -0.4, 1.2, -0.3);
      stockZ0 = r0;
      buttZ = r0 - 0.008;
      topRailZ0 = -0.2;
      topRailZ1 = r1 - 0.005;
      break;
    }
  }

  // ============================================================ handguard
  const hgLen = hgZ1 - hgZ0;
  const hgY = style === 'smg' ? 0.006 : 0.0;
  let hgBottom = hgY - hs / 2;
  let hgTop = hgY + hs / 2;
  let sideX = hs / 2;
  if (style === 'pump') {
    // magazine tube under the barrel + pump fore-end (action group)
    const tubeD = 0.024 * (att.magazine?.id === 'mag_extended' ? 1 : 1);
    const tubeY = -0.03;
    const tubeEnd = att.magazine?.id === 'mag_extended' ? barrelZ1 - 0.01 : att.magazine?.id === 'mag_standard_plus' ? barrelZ1 - 0.06 : barrelZ1 - 0.1;
    wg.tubeZ('metal', 0, tubeY, P.recvZ1 - 0.01, tubeEnd, tubeD, tubeD, 16);
    wg.tubeZ('metal', 0, tubeY, tubeEnd, tubeEnd + 0.012, tubeD + 0.004, tubeD * 0.8, 16);
    // barrel clamp
    wg.box('metal', 0, (tubeY + 0.0) / 2, tubeEnd - 0.02, 0.016, 0.05, 0.014);
    const pumpZ = P.recvZ1 + 0.13;
    actionPivot = { x: 0, y: tubeY, z: pumpZ };
    wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
    wg.inGroup('action', () => {
      wg.tubeZ('sec', 0, tubeY, pumpZ - 0.08, pumpZ + 0.08, 0.044, 0.044, 18);
      if (wg.detail) for (let i = 0; i < 6; i++) wg.tubeZ('dark', 0, tubeY, pumpZ - 0.06 + i * 0.024, pumpZ - 0.052 + i * 0.024, 0.046, 0.046, 18);
      wg.tubeZ('sec', 0, tubeY, pumpZ + 0.08, pumpZ + 0.092, 0.044, 0.05, 18);
    });
    hgBottom = tubeY - 0.022;
    hgTop = 0.016;
    sideX = 0.022;
    actionHand = A(-0.045, tubeY - 0.025, pumpZ - 0.04, -0.2, -0.55, 1.3);
    if (att.magazine?.id === 'mag_fast') {
      // side saddle shell carrier with shells
      wg.box('dark', -hw - 0.004, 0.0, 0.0, 0.006, 0.03, 0.09);
      for (let i = 0; i < 4; i++) {
        wg.cylY('sec', -hw - 0.014, 0.0, -0.03 + i * 0.02, 0.018, 0.018, 0.03, 10);
        wg.cylY('metal', -hw - 0.014, -0.017, -0.03 + i * 0.02, 0.019, 0.019, 0.006, 10);
      }
    }
  } else if (style !== 'pdw') {
    switch (spec.handguard) {
      case 'slim': {
        wg.tubeZ('body', 0, hgY, hgZ0, hgZ1, hs * 0.92, hs * 0.88, 18);
        if (wg.detail) {
          // M-LOK slots on sides + bottom
          const n = Math.max(2, Math.floor(hgLen / 0.045));
          for (let i = 0; i < n; i++) {
            const z = hgZ0 + 0.025 + (i * (hgLen - 0.05)) / Math.max(1, n - 1);
            wg.box('dark', hs * 0.45, hgY, z, 0.004, 0.007, 0.022);
            wg.box('dark', -hs * 0.45, hgY, z, 0.004, 0.007, 0.022);
            wg.box('dark', 0, hgY - hs * 0.45, z, 0.007, 0.004, 0.022);
          }
        }
        wg.tubeZ('metal', 0, hgY, hgZ0 - 0.004, hgZ0 + 0.008, hs * 0.98, hs * 0.98, 18);
        sideX = hs * 0.45;
        hgBottom = hgY - hs * 0.45;
        hgTop = hgY + hs * 0.44;
        break;
      }
      case 'quad': {
        wg.boxZ('body', 0, hgY, hgZ0, hgZ1, hs * 0.86, hs * 0.86);
        // chamfer corners
        if (wg.detail) {
          for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const)
            wg.box('body', sx * hs * 0.41, hgY + sy * hs * 0.41, (hgZ0 + hgZ1) / 2, 0.008, 0.008, hgLen - 0.004, 0, 0, Math.PI / 4);
        }
        wg.sideRailZ('dark', 1, hs * 0.43, hgY, hgZ0 + 0.03, hgZ1 - 0.01);
        wg.sideRailZ('dark', -1, -hs * 0.43, hgY, hgZ0 + 0.03, hgZ1 - 0.01);
        wg.bottomRailZ('dark', 0, hgY - hs * 0.43, hgZ0 + 0.02, hgZ1 - 0.01);
        sideX = hs * 0.43 + 0.008;
        hgBottom = hgY - hs * 0.43 - 0.012;
        hgTop = hgY + hs * 0.43;
        break;
      }
      case 'heavy': {
        wg.boxZ('body', 0, hgY - 0.004, hgZ0, hgZ1, hs, hs * 1.05);
        wg.boxZ('sec', 0, hgY - hs * 0.5 - 0.004, hgZ0 + 0.01, hgZ1 - 0.01, hs * 0.8, 0.012);
        if (wg.detail) {
          const n = Math.max(3, Math.floor(hgLen / 0.03));
          for (let i = 0; i < n; i++) {
            const z = hgZ0 + 0.02 + (i * (hgLen - 0.04)) / Math.max(1, n - 1);
            wg.cylX('dark', 0, hgY, z, 0.014, hs + 0.002, 10);
          }
        }
        sideX = hs / 2;
        hgBottom = hgY - hs * 0.5 - 0.012;
        hgTop = hgY + hs * 0.5;
        break;
      }
      case 'shroud': {
        wg.tubeZ('body', 0, hgY, hgZ0, hgZ1, hs, hs, 22);
        wg.tubeZ('body', 0, hgY, hgZ1, hgZ1 + 0.012, hs, hs * 0.7, 22);
        wg.holesAroundZ('dark', hgY, hgZ0 + 0.02, hgZ1 - 0.02, hs / 2, Math.max(2, Math.floor(hgLen / 0.035)), 8, 0.009);
        sideX = hs / 2;
        hgBottom = hgY - hs / 2;
        hgTop = hgY + hs / 2;
        break;
      }
    }
    // top rail on the handguard (continuous with receiver rail)
    if (spec.handguard !== 'slim' || style === 'ar') wg.railZ('dark', 0, hgTop, hgZ0, hgZ1 - 0.01);
    else wg.box('body', 0, hgTop + 0.003, (hgZ0 + hgZ1) / 2, 0.012, 0.006, hgLen);
  } else {
    // pdw: integrated suppressor shroud (or plain shroud)
    const sd = 0.044;
    wg.tubeZ('body', 0, 0.0, P.recvZ1, hgZ1, sd, sd, 22);
    wg.tubeZ('dark', 0, 0.0, hgZ1 - 0.002, hgZ1 + 0.002, sd * 0.4, sd * 0.4, 12);
    if (wg.detail) for (let i = 0; i < 4; i++) wg.tubeZ('dark', 0, 0, P.recvZ1 + 0.03 + i * 0.035, P.recvZ1 + 0.034 + i * 0.035, sd + 0.002, sd + 0.002, 22);
    hgBottom = -sd / 2;
    hgTop = sd / 2;
    sideX = sd / 2;
  }

  // ============================================================ top rail on receiver
  const carryHandle = details.includes('carry_handle_rail') || (details.includes('carry_handle') && style === 'lmg');
  let mountTop = railTop;
  let mountZ0 = topRailZ0;
  let mountZ1 = topRailZ1;
  if (style !== 'lmg') wg.railZ('dark', 0, P.upTop, topRailZ0, topRailZ1);
  if (details.includes('carry_handle_rail')) {
    // raised carry handle with its own rail (optics sit on it)
    const hz0 = P.recvZ0 + 0.03;
    const hz1 = P.recvZ1 - 0.02;
    const hy = P.upTop + 0.045;
    wg.box('body', 0, P.upTop + 0.022, hz0 + 0.012, 0.016, 0.045, 0.024);
    wg.box('body', 0, P.upTop + 0.022, hz1 - 0.012, 0.016, 0.045, 0.024);
    wg.box('body', 0, hy - 0.006, (hz0 + hz1) / 2, 0.02, 0.012, hz1 - hz0);
    wg.railZ('dark', 0, hy, hz0, hz1);
    mountTop = hy + 0.0105;
    mountZ0 = hz0;
    mountZ1 = hz1;
  } else if (style === 'lmg') {
    mountTop = P.upTop + 0.0105;
    mountZ0 = P.recvZ0 + 0.06;
    mountZ1 = P.recvZ1 - 0.05;
  }
  if (carryHandle && style === 'lmg' && wg.detail) {
    // folding carry handle on the barrel
    wg.box('metal', 0, hgTop + 0.01, hgZ0 + 0.03, 0.02, 0.02, 0.02);
    wg.box('sec', 0.03, hgTop + 0.03, hgZ0 + 0.03, 0.016, 0.016, 0.09, 0, 0, 0.7);
  }

  // ============================================================ barrel + gas block
  const barrelStart = Math.max(barrelZ0, style === 'bullpup' ? 0.0 : P.recvZ1 - 0.01);
  wg.tubeZ('metal', 0, 0, barrelStart, barrelZ1, bd * 1.08, bd, 16);
  if (bm.fluted && wg.detail) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      wg.box('dark', Math.cos(a) * bd * 0.5, Math.sin(a) * bd * 0.5, (hgZ1 + barrelZ1) / 2, 0.003, 0.003, Math.max(0.02, barrelZ1 - hgZ1 - 0.04), 0, 0, a);
    }
  }
  if (style === 'ar' || style === 'ak') {
    // gas block + front sight base just ahead of the handguard
    wg.box('metal', 0, 0.006, hgZ1 + 0.012, bd + 0.01, bd + 0.016, 0.022);
  }
  if (style === 'pump') {
    // vent rib on the barrel + bead
    wg.box('metal', 0, bd / 2 + 0.003, (P.recvZ1 + barrelZ1) / 2, 0.008, 0.004, barrelZ1 - P.recvZ1);
  }

  // ============================================================ muzzle device
  const muzzleKind = style === 'pdw' && !att.muzzle ? 'none' : muzzleOf(att.muzzle, P.defaultMuzzle);
  const muzzleStart = style === 'pdw' ? hgZ1 : barrelZ1;
  const muzzleZ = buildMuzzle(wg, muzzleKind, muzzleStart, 0, style === 'pdw' ? 0.02 : bd, style === 'lmg' ? 1.2 : 1);

  // ============================================================ stock
  const stockStyle = style === 'pdw' || style === 'bullpup' ? 'none' : stockOf(att.stock, spec.stock);
  let buttCenter = { x: 0, y: stockTopY - 0.04, z: buttZ };
  if (style === 'bullpup') {
    buttCenter = { x: 0, y: (P.upTop + P.lowBot) / 2, z: P.recvZ0 };
    if (att.stock) {
      // bullpups: stock attachment = butt extension spacer / cheek riser
      const ext = att.stock.id === 'stock_stabilized' ? 0.03 : att.stock.id === 'stock_tactical' ? 0.02 : 0.012;
      wg.box(att.stock.id === 'stock_light' ? 'sec' : 'dark', 0, (P.upTop + P.lowBot - 0.03) / 2, P.recvZ0 - 0.01 - ext / 2, hw * 2, P.upTop - P.lowBot + 0.028, ext);
      if (att.stock.id === 'stock_stabilized') wg.box('sec', 0, P.upTop + 0.014, P.recvZ0 + 0.1, hw * 2 - 0.004, 0.012, 0.12);
    }
  } else if (style !== 'pdw') {
    if (stockStyle === 'none') {
      buildStock(wg, 'none', stockZ0, buttZ, stockTopY, hw);
      buttCenter = { x: 0, y: stockTopY - 0.02, z: stockZ0 - 0.01 };
    } else {
      // buffer tube between receiver and stock for AR-pattern + tactical/light stocks
      if (style === 'ar' && stockStyle !== 'tactical' && stockStyle !== 'light') wg.tubeZ('metal', 0, stockTopY - 0.012, stockZ0 - 0.04, stockZ0, 0.03, 0.03, 14);
      const z = buildStock(wg, stockStyle, stockZ0 - (style === 'ar' && stockStyle !== 'tactical' && stockStyle !== 'light' ? 0.035 : 0), buttZ, stockTopY, hw);
      buttCenter = { x: 0, y: stockTopY - 0.05, z: buttZ + 0.01 };
      void z;
    }
  }

  // ============================================================ grip + trigger group
  const rearGrip = att.extra?.id === 'extra_rear_grip';
  if (style !== 'pdw') buildPistolGrip(wg, P.gripZ, gripY, rearGrip, style === 'smg' || style === 'bolt' ? 'sec' : 'sec');
  else buildPistolGrip(wg, P.gripZ, -0.045, rearGrip, 'sec');
  const tgBottom = style === 'pdw' ? -0.045 : P.lowBot;
  buildTriggerGroup(wg, P.gripZ + 0.016, tgBottom, hw, style === 'bullpup' ? 0.045 : Math.min(P.magZ - P.mag.d / 2 - 0.004, 0.045));
  if (style === 'bullpup') {
    // long trigger linkage housing to the rear sear
    wg.box('body', 0, P.lowBot + 0.004, -0.06, hw * 2 - 0.004, 0.012, 0.1);
  }

  // ============================================================ magazine
  const magMod = magModOf(att.magazine);
  const magPivot = { x: 0, y: magPivotY, z: P.magZ };
  wg.setPivot('mag', magPivot.x, magPivot.y, magPivot.z);
  let magShape = spec.magType;
  if (style === 'pump') magShape = 'tube';
  let magHandY = 0;
  if (magShape === 'belt') {
    // static belt links from the box into the feed tray (left side)
    if (wg.detail) {
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const bx = -0.035 - Math.sin(t * Math.PI) * 0.012;
        const by = magPivotY - 0.005 + t * (0.008 - magPivotY + 0.005);
        wg.cylX('metal', bx + 0.012 * t, by, P.magZ + 0.0, 0.008, 0.03, 8);
      }
    }
    magHandY = buildMagazine(wg, 'belt', P.mag, magMod, magPivot.z, magPivot.y);
  } else if (magShape !== 'tube') {
    magHandY = buildMagazine(wg, magShape, P.mag, magMod, magPivot.z, magPivot.y);
  }
  const magHand =
    magShape === 'drum'
      ? A(-0.07, -0.07, 0.0, 0.2, -0.3, 1.4)
      : magShape === 'belt'
        ? A(-0.1, -0.05, -0.02, 0.1, -0.2, 1.5)
        : magShape === 'tube'
          ? A(-0.03, -0.05, -0.08, -0.6, -0.2, 1.5)
          : A(-0.055, magHandY - 0.01, -0.035, -0.5, -0.3, 1.45);

  // ============================================================ sights / optic
  const opticDef = att.optic;
  let sightAxisY: number;
  let sightRearZ: number;
  let eyeRelief: number;
  let reticle: ReticleKind | 'iron' = 'iron';
  let lens: WeaponLayout['lens'] = null;
  let adsVmZoom = 0.88;
  let aimZ = 0;
  let frontSightZ: number | undefined;
  const ironRearZ = Math.max(mountZ0 + 0.015, Math.min(mountZ1 - 0.02, style === 'bullpup' ? -0.15 : P.recvZ0 + 0.03));
  const scopeMount = details.includes('scope_mount');
  if (opticDef) {
    const len = opticDef.id === 'optic_precision' ? 0.3 : opticDef.id === 'optic_mid' ? 0.13 : 0.06;
    let cz = (mountZ0 + mountZ1) / 2;
    if (opticDef.id === 'optic_red_dot' || opticDef.id === 'optic_holo') cz = Math.min(mountZ1 - 0.04, Math.max(mountZ0 + 0.03, style === 'bullpup' ? -0.02 : P.recvZ0 + 0.1));
    if (opticDef.id === 'optic_precision') cz = Math.max(mountZ0 + 0.05, (mountZ0 + mountZ1) / 2 + 0.02);
    if (style === 'bullpup' && opticDef.id !== 'optic_precision') cz = Math.max(cz, -0.05);
    void len;
    const r = buildOptic(wg, opticDef.id, cz, mountTop, false);
    sightAxisY = r.axisY;
    sightRearZ = r.rearZ;
    eyeRelief = r.eyeRelief;
    reticle = r.reticle;
    lens = r.lens;
    aimZ = r.reticleZ;
    adsVmZoom = r.adsVmZoom ?? adsVmZoom;
    // folded irons
    if (style !== 'pump' && style !== 'lmg' && !scopeMount) buildRearIron(wg, Math.min(cz - 0.06, ironRearZ), mountTop - 0.0105, true);
    if (style === 'ar' || style === 'ak' || style === 'smg') buildFrontIron(wg, hgZ1 - 0.03, hgTop + (style === 'smg' ? 0 : 0.0105), hgTop + 0.03, true);
  } else if (style === 'pump') {
    // rifle-style shotgun sights: ghost ring on the receiver, ramped post at the muzzle
    sightRearZ = P.recvZ0 + 0.03;
    sightAxisY = P.upTop + 0.026;
    eyeRelief = 0.26;
    wg.box('metal', 0, P.upTop + 0.004, sightRearZ, 0.016, 0.01, 0.02);
    wg.box('metal', 0, P.upTop + 0.013, sightRearZ, 0.0042, 0.011, 0.004);
    wg.ringZ('metal', 0, sightAxisY, sightRearZ - 0.0018, sightRearZ + 0.0018, 0.0088, 0.0072, 0.0088, 0.0072, 24);
    frontSightZ = barrelZ1 - 0.02;
    const rib = bd / 2 + 0.004;
    wg.prism('metal', 0, [rib, frontSightZ - 0.05, sightAxisY - 0.012, frontSightZ - 0.005, sightAxisY - 0.012, frontSightZ + 0.005, rib, frontSightZ + 0.012], 0.006);
    wg.box('metal', 0, sightAxisY - 0.0065, frontSightZ, 0.0026, 0.013, 0.004);
    if (wg.detail) wg.box('emit', 0, sightAxisY - 0.0016, frontSightZ - 0.0022, 0.0022, 0.0022, 0.0006);
  } else {
    sightAxisY = buildRearIron(wg, ironRearZ, mountTop - 0.0105, false);
    sightRearZ = ironRearZ;
    eyeRelief = 0.25;
    if (scopeMount || details.includes('carry_handle_rail')) {
      // both sights on the same raised rail (scope rail / carry handle)
      frontSightZ = mountZ1 - 0.01;
      buildFrontIron(wg, frontSightZ, mountTop - 0.0105, sightAxisY, false);
    } else if (style === 'ar' || style === 'ak' || style === 'smg' || style === 'lmg') {
      frontSightZ = hgZ1 - 0.03;
      buildFrontIron(wg, frontSightZ, hgTop + (spec.handguard === 'slim' && style !== 'ar' ? 0.003 : 0.0105), sightAxisY, false);
    } else {
      frontSightZ = Math.min(mountZ1 + 0.06, hgZ1 - 0.02);
      buildFrontIron(wg, frontSightZ, hgTop + 0.0105, sightAxisY, false);
    }
  }
  if (frontSightZ !== undefined) aimZ = frontSightZ;

  // ============================================================ underbarrel / extras / details
  const gripLDefault = (z: number): Anchor => A(-0.05, hgBottom - 0.018, z - 0.03, 0.15, -0.55, 1.35);
  let gripL = style === 'pump' ? actionHand : style === 'pdw' ? A(-0.045, -0.05, 0.02, 0.1, -0.5, 1.35) : gripLDefault(Math.min(hgZ1 - 0.06, hgZ0 + hgLen * 0.45 + 0.04));
  let gripSlotZ = hgZ0 + hgLen * 0.55;
  if (att.grip && style !== 'pump') {
    const gz = Math.min(hgZ1 - 0.04, hgZ0 + hgLen * 0.55);
    gripSlotZ = gz;
    const r = buildForegrip(wg, att.grip.id, gz, style === 'pdw' ? -0.06 : hgBottom);
    gripL = r.hand;
  }
  const bipodStub = details.includes('bipod_stub');
  if (details.includes('bipod') || bipodStub) buildBipod(wg, hgZ1 - (bipodStub ? 0.03 : 0.12), hgBottom, bipodStub || !!att.grip);

  let laser: WeaponLayout['laser'] = null;
  let flashlight: WeaponLayout['flashlight'] = null;
  const extraZ = Math.max(hgZ0 + 0.04, hgZ1 - 0.055);
  if (att.extra?.id === 'extra_laser') laser = buildLaser(wg, sideX, style === 'pump' ? -0.002 : (hgY + hgTop) / 2 - 0.004, extraZ, 1);
  if (att.extra?.id === 'extra_flashlight') flashlight = buildFlashlight(wg, sideX, style === 'pump' ? -0.002 : (hgY + hgTop) / 2 - 0.004, extraZ, 1);

  // sling QD points
  if (wg.detail && style !== 'pdw') {
    wg.cylX('metal', -hw - 0.003, P.upTop - 0.02, P.recvZ0 + 0.01, 0.01, 0.004, 10);
    wg.cylX('metal', -sideX - 0.004, hgY, hgZ1 - 0.02, 0.01, 0.004, 10);
  }

  // ============================================================ anchors
  const gripR = A(0.026, gripY - 0.02, P.gripZ - 0.078, RIGHT_GRIP_RX, 0.04, 0.05);
  const sightEye = { x: 0, y: sightAxisY, z: sightRearZ - eyeRelief };

  const zMin = Math.min(buttZ, P.recvZ0) - 0.01;
  return {
    isHandgun: false,
    muzzle: { x: 0, y: 0, z: muzzleZ },
    eject: { x: style === 'bullpup' || style === 'ak' ? hw + 0.004 : hw + 0.004, y: ejectY, z: ejectZ },
    sightEye,
    sightAxisY,
    aimPoint: { x: 0, y: sightAxisY, z: aimZ },
    frontSightZ,
    lens,
    adsVmZoom,
    reticle,
    gripR,
    gripL,
    magPivot,
    magHand,
    magKind: spec.magType,
    action: { kind: actionKind, pivot: actionPivot, travel: actionTravel },
    actionHand,
    butt: buttCenter,
    laser,
    flashlight,
    slotAnchors: {
      optic: { x: 0, y: sightAxisY, z: opticDef ? (mountZ0 + mountZ1) / 2 : ironRearZ },
      muzzle: { x: 0, y: 0, z: muzzleZ - 0.03 },
      barrel: { x: 0, y: 0, z: (hgZ1 + barrelZ1) / 2 },
      grip: { x: 0, y: hgBottom - 0.04, z: gripSlotZ },
      magazine: { x: 0, y: magPivotY - P.mag.len * 0.5, z: P.magZ },
      stock: { x: 0, y: stockTopY - 0.04, z: (stockZ0 + buttZ) / 2 },
      extra: { x: sideX + 0.02, y: hgY, z: extraZ },
    },
    zMin,
    zMax: muzzleZ,
    yMin: Math.min(magPivotY - P.mag.len * (magMod === 'extended' ? 1.6 : 1.1), gripY - 0.12),
    yMax: Math.max(sightAxisY + 0.03, mountTop + 0.02),
  };
}

/** Layer helper for handguns. */
const HG_FRAME: WeaponLayer = 'sec';
/** Sight line of slide pistols (11 mm above the slide). */
const HG_AXIS = 0.031;

/** Builds pistol / machine pistol / revolver. */
export function buildHandgun(wg: WeaponGeo, def: WeaponDef, att: AttachSet): WeaponLayout {
  const spec = def.model;
  const bm = barrelMods(att.barrel);
  const revolver = spec.body === 'revolver';
  const mp = spec.body === 'machine_pistol';
  const muzzleBase = spec.length - (revolver ? 0.085 : mp ? 0.07 : 0.06);
  const bd = (revolver ? 0.017 : 0.012) * bm.d;
  const backZ = muzzleBase - spec.length;
  const extraBarrel = spec.barrelLength * (bm.len - 1);
  const muzzleBarrelZ = muzzleBase + extraBarrel;
  const gripZ = -0.03;
  const gripTopY = -0.018;
  let actionKind: ActionKind = 'slide';
  let actionPivot = { x: 0, y: 0.008, z: 0 };
  let actionTravel = 0.03;
  let sightAxisY = 0.03;
  let frontSightZ: number | undefined;
  let sightRearZ = backZ + 0.012;
  let slideTop = 0.018;
  let railY = -0.02;
  let ejectZ = 0.0;
  let ejectY = 0.012;

  if (!revolver) {
    // ---------------- polymer frame + dust-cover rail
    const fz1 = muzzleBase - 0.01;
    wg.prism(HG_FRAME, 0, [-0.006, backZ + 0.01, -0.006, fz1, -0.022, fz1 - 0.005, -0.026, 0.02, -0.026, backZ + 0.03], 0.026);
    railY = -0.022;
    wg.bottomRailZ('dark', 0, railY, 0.03, fz1 - 0.008);
    // grip (with texture panel)
    wg.prism(HG_FRAME, 0, [gripTopY, gripZ + 0.02, gripTopY, gripZ - 0.026, gripTopY - 0.094, gripZ - 0.046, gripTopY - 0.094, gripZ + 0.002], 0.03);
    wg.prism('dark', 0, [gripTopY - 0.014, gripZ + 0.012, gripTopY - 0.014, gripZ - 0.02, gripTopY - 0.084, gripZ - 0.036, gripTopY - 0.084, gripZ - 0.004], 0.0315);
    // beaver tail
    wg.box(HG_FRAME, 0, gripTopY + 0.004, gripZ - 0.034, 0.024, 0.008, 0.02, -0.3, 0, 0);
    // trigger guard + trigger
    wg.box(HG_FRAME, 0, -0.042, 0.012, 0.012, 0.005, 0.048);
    wg.box(HG_FRAME, 0, -0.034, 0.035, 0.012, 0.018, 0.006, 0.4, 0, 0);
    wg.box('metal', 0, -0.03, 0.006, 0.006, 0.016, 0.005, -0.15, 0, 0);
    if (wg.detail) {
      wg.box('metal', 0.014, -0.012, -0.004, 0.003, 0.006, 0.014);
      wg.box('metal', -0.014, -0.012, 0.012, 0.003, 0.004, 0.02);
      wg.pins2('metal', 0.013, -0.016, 0.02, 0.004);
    }
    // ---------------- slide (action)
    const sz0 = backZ;
    const sz1 = muzzleBase;
    actionPivot = { x: 0, y: 0.006, z: sz0 };
    wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
    wg.inGroup('action', () => {
      wg.prism('body', 0, [-0.006, sz0, 0.016, sz0, 0.02, sz0 + 0.008, 0.02, sz1 - 0.008, 0.014, sz1, -0.006, sz1], 0.024);
      // serrations rear (+front on MP)
      if (wg.detail) {
        for (let i = 0; i < 6; i++) {
          wg.box('dark', 0.0121, 0.008, sz0 + 0.008 + i * 0.006, 0.002, 0.02, 0.0025);
          wg.box('dark', -0.0121, 0.008, sz0 + 0.008 + i * 0.006, 0.002, 0.02, 0.0025);
        }
        if (mp) for (let i = 0; i < 4; i++) wg.box('dark', 0.0121, 0.008, sz1 - 0.04 + i * 0.006, 0.002, 0.02, 0.0025);
      }
      // ejection port + barrel hood
      wg.box('metal', 0, 0.0195, 0.0, 0.014, 0.002, 0.03);
      // sights (3-dot)
      const ax = att.optic ? 0.0255 : HG_AXIS; // low sights under a slide-mounted optic
      wg.box('dark', 0, 0.0215, sz0 + 0.009, 0.017, 0.005, 0.01);
      for (const s of [-1, 1]) wg.box('dark', s * 0.0056, (0.022 + ax) / 2, sz0 + 0.008, 0.0036, ax - 0.022, 0.006);
      wg.prism('dark', 0, [0.0195, sz1 - 0.022, ax, sz1 - 0.012, ax, sz1 - 0.009, 0.0195, sz1 - 0.006], 0.0032);
      if (wg.detail) {
        wg.box('emit', 0.0056, ax - 0.0026, sz0 + 0.0048, 0.0018, 0.0018, 0.0006);
        wg.box('emit', -0.0056, ax - 0.0026, sz0 + 0.0048, 0.0018, 0.0018, 0.0006);
        wg.box('emit', 0, ax - 0.0018, sz1 - 0.0126, 0.0018, 0.0018, 0.0006);
      }
      if (mp) {
        // integrated compensator cut on the slide front
        wg.box('dark', 0, 0.019, sz1 - 0.02, 0.008, 0.003, 0.016);
      }
    });
    ejectZ = 0.0;
    ejectY = 0.016;
    slideTop = 0.02;
    sightAxisY = HG_AXIS;
    sightRearZ = sz0 + 0.004;
    frontSightZ = sz1 - 0.0105;
    // barrel visible through the slide front + extension
    wg.tubeZ('metal', 0, 0.004, sz1 - 0.01, muzzleBarrelZ + 0.002, bd + 0.004, bd + 0.004, 14);
    if (extraBarrel > 0.005) wg.tubeZ('metal', 0, 0.004, sz1, muzzleBarrelZ, bd + 0.006, bd + 0.006, 14);
    if (mp) {
      // fold-down front grip stub + stock lug
      wg.box(HG_FRAME, 0, -0.03, 0.06, 0.014, 0.02, 0.016);
    }
  } else {
    // ---------------- revolver
    const fz1 = 0.06;
    wg.prism('body', 0, [-0.014, backZ + 0.01, 0.022, backZ + 0.012, 0.022, fz1, -0.01, fz1, -0.022, 0.02, -0.022, backZ + 0.03], 0.024);
    // top strap + rib to the front sight
    const bz1 = muzzleBarrelZ;
    wg.tubeZ('body', 0, 0.006, fz1 - 0.005, bz1, 0.026, 0.024, 16);
    wg.box('body', 0, 0.02, (fz1 + bz1) / 2, 0.012, 0.012, bz1 - fz1);
    wg.box('body', 0, -0.01, (fz1 + bz1) / 2, 0.016, 0.014, bz1 - fz1 - 0.01);
    if (wg.detail) for (let i = 0; i < 3; i++) wg.box('dark', 0, 0.027, fz1 + 0.02 + i * 0.03, 0.006, 0.002, 0.016);
    sightAxisY = 0.038;
    sightRearZ = backZ + 0.018;
    frontSightZ = bz1 - 0.012;
    wg.prism('metal', 0, [0.025, bz1 - 0.034, sightAxisY, bz1 - 0.014, sightAxisY, bz1 - 0.01, 0.025, bz1 - 0.004], 0.0032);
    if (wg.detail) wg.box('emit', 0, sightAxisY - 0.0022, bz1 - 0.0148, 0.0019, 0.0019, 0.0006);
    if (!att.optic) {
      wg.box('metal', 0, 0.0245, backZ + 0.02, 0.016, 0.006, 0.01);
      for (const s of [-1, 1]) wg.box('metal', s * 0.0056, 0.0325, backZ + 0.02, 0.0036, 0.011, 0.005);
    }
    // hammer
    wg.box('metal', 0, 0.022, backZ + 0.004, 0.008, 0.02, 0.01, -0.5, 0, 0);
    // trigger guard + trigger
    wg.box('body', 0, -0.04, 0.012, 0.01, 0.005, 0.04);
    wg.box('body', 0, -0.03, 0.032, 0.01, 0.02, 0.006, 0.4, 0, 0);
    wg.box('metal', 0, -0.03, 0.006, 0.006, 0.016, 0.005, -0.2, 0, 0);
    // wood grip
    const gL: WeaponLayer = spec.details?.includes('wood_grip') ? 'sec' : 'dark';
    wg.prism(gL, 0, [gripTopY, gripZ + 0.022, gripTopY, gripZ - 0.03, gripTopY - 0.09, gripZ - 0.056, gripTopY - 0.096, gripZ - 0.02, gripTopY - 0.07, gripZ + 0.01], 0.032);
    if (wg.detail) wg.pin('metal', 0.0165, gripTopY - 0.045, gripZ - 0.016, 0.008, 0.002);
    // cylinder (action group: swings out to the left)
    actionKind = 'cylinder';
    actionPivot = { x: -0.014, y: -0.022, z: 0.0 };
    actionTravel = 1.6;
    wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
    wg.inGroup('action', () => {
      wg.tubeZ('metal', 0, 0.004, -0.018, 0.026, 0.042, 0.042, 18);
      if (wg.detail) {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          wg.box('dark', Math.cos(a) * 0.021, 0.004 + Math.sin(a) * 0.021, 0.004, 0.004, 0.004, 0.034, 0, 0, a);
          wg.tubeZ('dark', Math.cos(a + 0.52) * 0.012, 0.004 + Math.sin(a + 0.52) * 0.012, -0.0195, -0.0175, 0.008, 0.008, 8);
        }
      }
      // crane arm
      wg.box('metal', -0.008, -0.008, 0.03, 0.006, 0.02, 0.008);
    });
    ejectZ = 0.0;
    ejectY = 0.004;
  }

  // ---------------- magazine
  const magPivot = { x: 0, y: gripTopY - 0.094, z: gripZ - 0.024 };
  wg.setPivot('mag', magPivot.x, magPivot.y, magPivot.z);
  if (!revolver) {
    buildMagazine(
      wg,
      'pistol',
      { len: mp ? 0.14 : 0.11, w: 0.022, d: 0.03, tilt: -0.2 },
      mp && !att.magazine ? 'extended' : magModOf(att.magazine),
      magPivot.z + 0.004,
      magPivot.y + 0.07,
    );
  } else {
    // speed-loader placeholder in the mag group (shown during reload)
    wg.inGroup('mag', () => {
      wg.tubeZ('dark', 0, magPivot.y, magPivot.z - 0.01, magPivot.z + 0.012, 0.036, 0.036, 14);
      wg.cylZ('metal', 0, magPivot.y, magPivot.z - 0.018, 0.016, 0.016, 0.014, 10);
    });
  }

  // ---------------- muzzle / optic / extras
  const muzzleKind = muzzleOf(att.muzzle, revolver ? 'crown' : 'none');
  const muzzleY = revolver ? 0.006 : 0.004;
  const muzzleZ = buildMuzzle(wg, muzzleKind, revolver ? muzzleBarrelZ : Math.max(muzzleBase, muzzleBarrelZ), muzzleY, revolver ? 0.022 : 0.016);
  let reticle: ReticleKind | 'iron' = 'iron';
  let eyeRelief = 0.46;
  let lens: WeaponLayout['lens'] = null;
  let aimZ = frontSightZ ?? 0;
  if (att.optic) {
    // pistol optics sit on the slide (action group) except revolvers (frame mount)
    let r: OpticResult;
    if (revolver) r = buildOptic(wg, att.optic.id, backZ + 0.07, 0.03, true);
    else {
      const prev = wg.group;
      wg.group = 'action';
      r = buildOptic(wg, att.optic.id, backZ + 0.035, slideTop, true);
      wg.group = prev;
    }
    sightAxisY = r.axisY;
    sightRearZ = r.rearZ;
    eyeRelief = r.eyeRelief + 0.13;
    reticle = r.reticle;
    lens = r.lens;
    aimZ = r.reticleZ;
    frontSightZ = undefined;
  }
  let laser: WeaponLayout['laser'] = null;
  let flashlight: WeaponLayout['flashlight'] = null;
  if (att.extra?.id === 'extra_laser') laser = buildLaser(wg, 0, railY - 0.014, 0.06, 1);
  if (att.extra?.id === 'extra_flashlight') flashlight = buildFlashlight(wg, -0.019, railY - 0.014, 0.05, 1);

  const gripR = A(0.024, gripTopY - 0.008, gripZ - 0.072, RIGHT_GRIP_RX + 0.05, 0.04, 0.05);
  // support hand cups the grip from the left/below
  const gripL = A(-0.04, gripTopY - 0.05, gripZ - 0.05, -0.9, 0.15, 0.95);
  const actionHand = revolver ? A(-0.06, -0.01, -0.02, -0.4, 0.4, 1.2) : A(-0.03, 0.03, backZ - 0.03, -1.1, 0.3, 1.3);
  const magHand = A(-0.04, magPivot.y - 0.02, magPivot.z - 0.04, -0.9, 0.1, 1.2);
  return {
    isHandgun: true,
    muzzle: { x: 0, y: muzzleY, z: muzzleZ },
    eject: { x: 0.014, y: ejectY, z: ejectZ },
    sightEye: { x: 0, y: sightAxisY, z: sightRearZ - eyeRelief },
    sightAxisY,
    aimPoint: { x: 0, y: sightAxisY, z: aimZ },
    frontSightZ,
    lens,
    adsVmZoom: 0.94,
    reticle,
    gripR,
    gripL,
    magPivot,
    magHand,
    magKind: 'pistol',
    action: { kind: actionKind, pivot: actionPivot, travel: actionTravel },
    actionHand,
    butt: { x: 0, y: gripTopY - 0.05, z: gripZ - 0.03 },
    laser,
    flashlight,
    slotAnchors: {
      optic: { x: 0, y: sightAxisY, z: backZ + 0.04 },
      muzzle: { x: 0, y: muzzleY, z: muzzleZ - 0.02 },
      barrel: { x: 0, y: 0.004, z: muzzleBase - 0.02 },
      grip: { x: 0, y: gripTopY - 0.05, z: gripZ },
      magazine: { x: 0, y: magPivot.y, z: magPivot.z },
      stock: { x: 0, y: gripTopY - 0.05, z: gripZ - 0.03 },
      extra: { x: 0.0, y: railY - 0.02, z: 0.06 },
    },
    zMin: backZ - 0.01,
    zMax: muzzleZ,
    yMin: gripTopY - 0.12,
    yMax: sightAxisY + 0.02,
  };
}
