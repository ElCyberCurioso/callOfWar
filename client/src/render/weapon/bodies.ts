/**
 * Body builders: turn a WeaponModelSpec (+ attachments) into geometry and a {@link WeaponLayout}
 * (anchor points used by the viewmodel, avatars, effects and the armory camera).
 */
import type { AttachmentDef, AttachmentSlot, WeaponDef, WeaponModelSpec } from '@zf/shared/types/content';
import { tr, under } from '../geo';
import { gripHeight, magShapeOf, type Solid } from './magGrip';
import type { WeaponGeo } from './wgeo';
import type { WeaponLayer, ReticleKind } from './wmat';
import { FIN } from './wsurf';
import type { PartPlace, PartSource, PlacedPart } from './baked';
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
  FACTORY_SCOPE,
  gripLoft,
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
  /** Rear lens of a magnified optic: seen through it, the world covers the inside of the tube. */
  eyepiece: { z: number; r: number } | null;
  /** Viewmodel FOV factor at full ADS (magnified optics < 0.88). */
  adsVmZoom: number;
  reticle: ReticleKind | 'iron';
  /** Right (trigger) hand wrist anchor. */
  /** Pin the trigger turns on. */
  trigger: { x: number; y: number; z: number };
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

type V3 = readonly [number, number, number];
/** Wrist anchor that puts the left palm on the point `at`, facing `palm`, with the fingers towards `fingers`. */
export function palmAt(at: V3, palm: V3, fingers: V3): Anchor {
  const l = Math.hypot(...palm);
  const p = palm.map((v) => v / l) as [number, number, number];
  const d = fingers[0] * p[0] + fingers[1] * p[1] + fingers[2] * p[2];
  let f = fingers.map((v, i) => v - p[i]! * d) as [number, number, number];
  const k = Math.hypot(...f);
  f = f.map((v) => v / k) as [number, number, number];
  // axes of the hand: +x palm, -y fingers
  const z = [-(p[1] * f[2] - p[2] * f[1]), -(p[2] * f[0] - p[0] * f[2]), -(p[0] * f[1] - p[1] * f[0])] as const;
  const w = (i: 0 | 1 | 2): number => at[i] - p[i] * 0.03 - f[i] * 0.062;
  return A(w(0), w(1), w(2), Math.asin(Math.max(-1, Math.min(1, -z[1]))), Math.atan2(z[0], z[2]), Math.atan2(p[1], -f[1]));
}

/** Left hand on the mounted magazine: around its lower half from the left, or under the floor plate of a pistol's. */
function magHold(wg: WeaponGeo, baked: BakedParts | null, below: number, handgun: boolean): Anchor | null {
  const at = wg.pivots.mag;
  const solids = baked ? baked.magazine(['cargador', 'base_plus'].filter((g) => baked.used.has(g))) : [];
  for (const b of wg.batches.values()) if (b.group === 'mag' && !b.geo.isEmpty()) solids.push({ positions: b.geo.pos, indices: b.geo.idx, at });
  const mag = magShapeOf(solids);
  if (!mag) return null;
  if (handgun) return palmAt([0, mag.base, mag.baseZ], [0.12, 1, 0.22], [0.42, 0, 0.9]);
  const y = mag.base + gripHeight(below - mag.base);
  const cut = mag.cut(y);
  return cut && palmAt([cut.left, y, (cut.back + cut.front) / 2 - 0.006], [1, 0.1, 0.12], [0, 0.3, 1]);
}

const RIGHT = -Math.PI / 2;
const LEFT = Math.PI / 2;

/**
 * Ejection port on the right side: raised rim, dark cavity and the bare steel bolt carrier behind it (left out when the
 * carrier belongs to the moving action). (y, z) = centre.
 */
function ejectionPort(wg: WeaponGeo, x: number, y: number, z: number, len: number, h: number, carrier = true): void {
  if (!wg.detail) {
    wg.as(FIN.void, () => wg.plainBox('dark', x + 0.0005, y, z, 0.002, h, len));
    return;
  }
  const t = 0.0018;
  wg.as(FIN.void, () => wg.plainBox('dark', x + 0.0001, y, z, 0.0006, h, len));
  if (carrier) boltCarrier(wg, x, y, z - len * 0.13, len * 0.72, h * 0.66);
  // rim: the receiver wall seen around the opening
  wg.plainBox('body', x + 0.0005, y + h / 2 + t / 2, z, 0.0022, t, len + t * 2);
  wg.plainBox('body', x + 0.0005, y - h / 2 - t / 2, z, 0.0022, t, len + t * 2);
  wg.plainBox('body', x + 0.0005, y, z - len / 2 - t / 2, 0.0022, h, t);
  wg.plainBox('body', x + 0.0005, y, z + len / 2 + t / 2, 0.0022, h, t);
}

/** Visible side of the bolt carrier: polished, oily steel with a gas relief and an extractor pin. */
function boltCarrier(wg: WeaponGeo, x: number, y: number, z: number, len: number, h: number): void {
  wg.as(FIN.bare, () => {
    wg.barZ('metal', [x - 0.004, y - h / 2, x + 0.0004, y - h / 2, x + 0.0012, y - h * 0.2, x + 0.0012, y + h * 0.2, x + 0.0004, y + h / 2, x - 0.004, y + h / 2], z - len / 2, z + len / 2, 0.0006);
    if (wg.detail) wg.pin('metal', x + 0.0012, y, z + len * 0.3, 0.004, 0.0006);
  }, { grime: -0.8, tone: 0.8 });
  if (wg.detail) wg.slot('metal', x + 0.0013, y + h * 0.05, z - len * 0.12, len * 0.24, h * 0.24, RIGHT);
}

/** Dark ring at the front of a hollow handguard, around the barrel. */
function mouth(wg: WeaponGeo, y: number, z: number, r: number): void {
  if (wg.detail) wg.as(FIN.void, () => wg.latheZ('dark', 0, y, [z + 0.0003, r], 14, { cap1: true }));
}

/** Clip-on polymer rail cover with grip ribs; `roll` as in WeaponGeo.rail. */
function railCover(wg: WeaponGeo, x: number, y: number, z0: number, z1: number, roll: number): void {
  const n = wg.detail ? Math.max(3, Math.round((z1 - z0) / 0.032)) : 1;
  const p = (z1 - z0) / n;
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  // section in the frame of the rail face: a flat arch 25 mm wide
  const at = (z: number, up: number): [number, number, number][] =>
    ([[0.0125, 0.003], [0.0125, 0.0075 + up * 0.4], [0.008, 0.0112 + up], [-0.008, 0.0112 + up], [-0.0125, 0.0075 + up * 0.4], [-0.0125, 0.003]] as const).map(([a, b]): [number, number, number] => [x + a * c - b * s, y + a * s + b * c, z]);
  const rings: [number, number, number][][] = [at(z0, -0.0015)];
  const rows: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const a = z0 + p * i;
    rings.push(at(a + 0.002, 0.0012), at(a + p * 0.78, 0.0012));
    rows.push(true, false);
    if (i < n - 1) {
      rings.push(at(a + p * 0.92, -0.0008));
      rows.push(true);
    }
  }
  rings.push(at(z1, -0.0015));
  rows.push(true);
  wg.as(FIN.base, () => wg.loft('sec', rings, { cap0: true, cap1: true, rows, crease: 0.6 }), { stipple: 0.8 });
}

/** What a weapon made in Blender brings (see baked.ts). The builder writes down which groups it wants. */
export interface BakedParts {
  has(group: string, src?: PartSource): boolean;
  /** Groups of the weapon that stay where they were modelled. */
  readonly used: Set<string>;
  /** Accessories, and groups of the weapon that an accessory moves or lengthens. */
  readonly placed: PlacedPart[];
  /** Magazine as it is mounted: `own` groups of the weapon and what the accessories put on it, in weapon space. */
  magazine(own: readonly string[]): Solid[];
}

/** Place of the shared groups on the rifle they were modelled on. */
const RED_DOT_AT = { y: 0.0405, z: -0.015 };
const FOREGRIP_AT = { y: -0.03092, z: 0.30015 };
const OPTIC_PARTS: Readonly<Record<string, string>> = { optic_holo: 'holo', optic_mid: 'prisma', optic_precision: 'mira_p6', [FACTORY_SCOPE]: 'mira_serie' };
const MINI_OPTICS: Readonly<Record<string, string>> = { optic_red_dot: 'punto_mini', optic_holo: 'holo_mini' };
/** Accessory barrels: 18 mm across, 300 mm long, plain in their first 70 mm. */
const BARREL_PARTS: Readonly<Record<string, string>> = { barrel_short: 'canon_corto', barrel_standard_plus: 'canon_reforzado', barrel_long: 'canon_largo', barrel_heavy: 'canon_pesado' };
const MUZZLE_PARTS: Readonly<Record<string, string>> = { muzzle_suppressor: 'supresor', muzzle_compensator: 'compensador', muzzle_brake: 'freno' };
const GRIP_PARTS: Readonly<Record<string, string>> = { grip_angled: 'asidero_angular', grip_ergo: 'asidero_ergo' };
/** Accessory stocks, 260 mm from the butt to the receiver, and the stretch of plain tube of each one. */
const STOCK_PARTS: Readonly<Record<string, readonly [string, number, number]>> = {
  stock_light: ['culata_ligera', 0.152, 0.236],
  stock_tactical: ['culata_tactica', 0.174, 0.236],
  stock_stabilized: ['culata_estabilizada', 0.206, 0.258],
};

interface Parts {
  part: <T>(group: string, when: boolean, fn: () => T) => T;
  use: (group: string, when?: boolean) => boolean;
  put: (src: PartSource, group: string | undefined, at: PartPlace, when?: boolean) => boolean;
}

/** Cartridge in the fingers while a tube is loaded: out of sight the rest of the time (see `setMagOffset`). */
function putShell(wg: WeaponGeo, at: { x: number; y: number; z: number }): void {
  wg.inGroup('mag', () => {
    const y = at.y + 0.004;
    const z = at.z - 0.034;
    const n = wg.detail ? 14 : 7;
    wg.as(FIN.brass, () => wg.latheZ('metal', at.x, y, [z, 0.0112, z + 0.002, 0.0112, z + 0.003, 0.0101, z + 0.016, 0.0101], n, { cap0: true }));
    wg.as(FIN.hull, () => wg.latheZ('metal', at.x, y, [z + 0.016, 0.0099, z + 0.06, 0.0099, z + 0.064, 0.0085, z + 0.0645, 0.002], n));
  });
}

function partsOf(wg: WeaponGeo, baked: BakedParts | null): Parts {
  const use = (group: string, when = true): boolean => {
    if (!baked || !when || !baked.has(group)) return false;
    baked.used.add(group);
    return true;
  };
  return {
    use,
    /** Geometry of `fn` comes from `group` of the baked model when `when` holds ('' = some other group already has it). */
    part: (group, when, fn) => wg.without(group ? use(group, when) : !!baked && when, fn),
    /** Mounts a group of another file (or of the weapon itself, elsewhere). False when it is not there to be mounted. */
    put: (src, group, at, when = true) => {
      if (!baked || !when || !group || !baked.has(group, src)) return false;
      baked.placed.push({ src, group, at });
      return true;
    },
  };
}

/** Second magazine clamped to the right of the first, or a pull loop under the boxes and drums. */
function putFastMag(put: Parts['put'], P: LongParams, shape: WeaponModelSpec['magType'] | 'tube', py: number): void {
  if (shape === 'belt' || shape === 'drum') {
    put('acc', 'tirador', { x: shape === 'belt' ? -0.012 : 0, y: py - (shape === 'belt' ? 0.102 : 0.147), z: P.magZ + 0.01, s: 1.5, sz: 1.3, node: 'mag' });
    return;
  }
  const s = P.mag.w / 0.0235;
  // centre and tilt of the magazine half way down
  let y = py;
  let z = P.magZ;
  let a = P.mag.tilt;
  if (shape === 'curved') {
    y += 0.02;
    for (let i = 0; i < 11; i++) {
      a += 0.0275;
      y -= (Math.cos(a) * (P.mag.len + 0.02)) / 20;
      z += (Math.sin(a) * (P.mag.len + 0.02)) / 20;
    }
  } else {
    y -= P.mag.len * 0.55;
    z += Math.tan(a) * P.mag.len * 0.55;
  }
  if (!put('acc', 'acople', { y, z, s, sz: (P.mag.d + 0.002) / 0.066, rx: -a, node: 'mag' })) return;
  put('gun', 'cargador', { x: 0.03 * s, node: 'mag' });
}

/** Muzzle device from the accessories' file, scaled to the barrel it is screwed on. */
function putMuzzle(put: Parts['put'], att: AttachmentDef | undefined, z: number, y: number, d: number): boolean {
  const s = att?.id === 'muzzle_suppressor' ? Math.max(0.018, d * 1.1) / 0.0185 : Math.min(1.6, Math.max(0.9, d / 0.016));
  return put('acc', att && MUZZLE_PARTS[att.id], { y, z: z - 0.002, s });
}

/**
 * Builds a long gun. With `baked` (rifle made in Blender, see baked.ts) the parts that model brings are left out and
 * its group names are added to the set; the layout is the same either way.
 */
export function buildLongGun(wg: WeaponGeo, def: WeaponDef, att: AttachSet, baked: BakedParts | null = null): WeaponLayout {
  const spec = def.model;
  const has = baked !== null;
  const { part, use, put } = partsOf(wg, baked);
  const P = longParams(spec, def);
  // the baked rifle has a full-length rail instead of the raised one
  const details = (spec.details ?? []).filter((d) => !has || d !== 'carry_handle_rail');
  const bm = barrelMods(att.barrel);
  const hw = P.hw;
  const style = P.style;

  // --- barrel extents
  const muzzleBase = spec.length - P.buttDist;
  const barrelLen = spec.barrelLength * bm.len;
  let barrelZ1 = muzzleBase + spec.barrelLength * (bm.len - 1);
  const barrelZ0 = Math.min(P.recvZ1 - 0.02, barrelZ1 - barrelLen);
  const bd = P.barrelD * bm.d;
  const exposed = muzzleBase - P.recvZ1;
  let hgZ1 = P.recvZ1 + exposed * P.hgFrac;
  // the handguard of a baked model keeps its length: a short barrel ends just past it
  if (has && P.hgFrac > 0 && style !== 'pdw') barrelZ1 = Math.max(barrelZ1, hgZ1 + 0.03);
  else if (bm.len < 1) hgZ1 = Math.min(hgZ1, barrelZ1 - 0.05);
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

  part('fijo', true, () => {
  switch (style) {
    case 'ar': {
      // upper receiver: straight walls, shoulders sloping up to the rail
      wg.barZ('body', [-hw, -0.0105, hw, -0.0105, hw, 0.0185, hw * 0.66, P.upTop, -hw * 0.66, P.upTop, -hw, 0.0185], P.recvZ0, P.recvZ1, 0.0015);
      // forward assist housing with its plunger, brass deflector
      wg.box('body', hw + 0.004, 0.0125, -0.034, 0.009, 0.017, 0.036, 0, -0.12, 0);
      if (wg.detail) {
        wg.cylZ('metal', hw + 0.0075, 0.0135, -0.057, 0.0125, 0.0125, 0.013, 12, 0, 0.3);
        wg.prism('body', hw + 0.002, [0.001, 0.0, 0.019, -0.002, 0.019, 0.004, 0.004, 0.009], 0.009);
      }
      // lower receiver: slim trigger housing, magwell flared at its mouth
      wg.shell('body', 0, [-0.0095, P.recvZ0 + 0.008, -0.0095, P.recvZ1 - 0.012, P.lowBot, P.recvZ1 - 0.026, P.lowBot, P.recvZ0 + 0.034], hw * 2 + 0.0015, 0.005, 0.0022);
      wg.column('body', [
        { y: -0.014, z: P.magZ, w: hw * 2 + 0.003, d: P.mag.d + 0.012, r: 0.004 },
        { y: P.lowBot - 0.006, z: P.magZ + 0.001, w: P.mag.w + 0.0065, d: P.mag.d + 0.014, r: 0.004 },
        { y: P.lowBot - 0.016, z: P.magZ + 0.003, w: P.mag.w + 0.0095, d: P.mag.d + 0.019, r: 0.005 },
      ], 2, 0.0014);
      magPivotY = P.lowBot - 0.016;
      // rear plate and castle nut of the stock tube
      wg.shell('body', 0, [P.upTop - 0.003, P.recvZ0 + 0.004, P.upTop - 0.003, P.recvZ0 - 0.011, P.lowBot + 0.014, P.recvZ0 - 0.008, P.lowBot + 0.012, P.recvZ0 + 0.02], hw * 2 - 0.001, 0.004, 0.002);
      wg.pins2('metal', hw + 0.0008, -0.02, P.recvZ0 + 0.022, 0.0075);
      wg.pins2('metal', hw + 0.0008, -0.02, P.recvZ1 - 0.024, 0.0075);
      wg.pins2('metal', hw + 0.0008, -0.028, 0.006, 0.0042);
      wg.pins2('metal', hw + 0.0008, -0.024, -0.02, 0.0042);
      ejectionPort(wg, hw, 0.0095, 0.038, 0.054, 0.0135);
      if (wg.detail) {
        // dust cover hanging open on its hinge rod
        wg.box('body', hw + 0.0042, -0.0045, 0.038, 0.0012, 0.0125, 0.052, 0, 0, 0.35);
        wg.cylZ('metal', hw + 0.0024, 0.0012, 0.038, 0.0026, 0.0026, 0.064, 8);
        // bolt catch (left) with its paddle
        wg.box('metal', -hw - 0.0022, -0.021, 0.03, 0.0032, 0.024, 0.0065);
        wg.box('metal', -hw - 0.0038, -0.0125, 0.03, 0.0032, 0.0085, 0.0125);
      }
      ejectZ = 0.035;
      ejectY = 0.011;
      stockTopY = P.upTop - 0.012;
      // charging handle (action)
      actionKind = 'charging';
      actionPivot = { x: 0, y: P.upTop - 0.006, z: P.recvZ0 + 0.008 };
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.as(FIN.anod, () => {
          wg.box('metal', 0, P.upTop - 0.006, P.recvZ0 + 0.022, 0.0125, 0.0075, 0.052);
          // T handle with swept wings and the serrated latch on the left
          wg.box('metal', 0, P.upTop - 0.0045, P.recvZ0 - 0.0065, 0.024, 0.0078, 0.011);
          for (const s of [-1, 1]) wg.box('metal', s * 0.0155, P.upTop - 0.0045, P.recvZ0 - 0.0045, 0.0125, 0.0072, 0.0095, 0, s * 0.3, 0);
          if (wg.detail) for (const s of [-1, 1]) for (let i = 0; i < 3; i++) wg.plainBox('metal', s * 0.0215, P.upTop - 0.0045, P.recvZ0 - 0.007 + i * 0.0028, 0.0018, 0.006, 0.0013, 0, s * 0.3, 0);
        });
        if (wg.detail) wg.as(FIN.bare, () => wg.box('metal', -0.0135, P.upTop - 0.0045, P.recvZ0 + 0.0015, 0.0095, 0.0045, 0.0045, 0, -0.3, 0), { tone: 0.5 });
      });
      actionHand = A(-0.04, P.upTop + 0.01, P.recvZ0 - 0.07, -0.9, 0.35, 1.3);
      // rear part of top rail starts at receiver rear
      topRailZ0 = P.recvZ0 + 0.004;
      break;
    }
    case 'ak': {
      // stamped receiver box with top cover
      wg.shell('body', 0, [P.upTop - 0.012, P.recvZ0, P.upTop - 0.01, P.recvZ1, P.lowBot + 0.006, P.recvZ1, P.lowBot, P.recvZ1 - 0.02, P.lowBot, P.recvZ0 + 0.02, P.lowBot + 0.01, P.recvZ0], hw * 2, 0.004, 0.002);
      // arched top cover with pressed stiffening ribs
      const cover = { w: hw * 2 + 0.001, h: 0.03, y: P.upTop - 0.0155, r: hw * 0.85 };
      const cz0 = P.recvZ0 + 0.004;
      const cz1 = P.recvZ1 - 0.02;
      wg.rrLoft('body', wg.detail
        ? [{ ...cover, z: cz0 }, ...[0.25, 0.45, 0.65].flatMap((f) => { const z = cz0 + (cz1 - cz0) * f; const big = { ...cover, w: cover.w + 0.0024, h: cover.h + 0.0016 }; return [{ ...cover, z: z - 0.006 }, { ...big, z: z - 0.004 }, { ...big, z: z + 0.004 }, { ...cover, z: z + 0.006 }]; }), { ...cover, z: cz1 }]
        : [{ ...cover, z: cz0 }, { ...cover, z: cz1 }], 3, 0.0015);
      // magwell lip
      wg.column('body', [{ y: P.lowBot + 0.004, z: P.magZ, w: P.mag.w + 0.007, d: P.mag.d + 0.012, r: 0.004 }, { y: P.lowBot - 0.012, z: P.magZ, w: P.mag.w + 0.009, d: P.mag.d + 0.014, r: 0.004 }], 2, 0.0014);
      magPivotY = P.lowBot - 0.008;
      // side rails / stamping ribs
      if (wg.detail) {
        wg.box('body', hw + 0.0015, -0.005, (P.recvZ0 + P.recvZ1) / 2, 0.003, 0.006, P.recvZ1 - P.recvZ0 - 0.02);
        wg.box('body', -hw - 0.0015, -0.005, (P.recvZ0 + P.recvZ1) / 2, 0.003, 0.006, P.recvZ1 - P.recvZ0 - 0.02);
        for (const [z, d] of [[P.recvZ0 + 0.03, 0.007], [P.recvZ1 - 0.02, 0.008], [P.recvZ1 - 0.034, 0.005], [0.02, 0.006], [-0.02, 0.005]] as const) wg.pins2('metal', hw + 0.0005, -0.022, z, d);
        // selector lever (long, right side) with its pivot boss and thumb tab
        wg.cylX('metal', hw + 0.0015, 0.0, -0.05, 0.014, 0.004, 12);
        wg.box('metal', hw + 0.0028, 0.0, -0.012, 0.0022, 0.0075, 0.078);
        wg.box('metal', hw + 0.0055, -0.001, 0.023, 0.006, 0.0045, 0.01);
      }
      ejectionPort(wg, hw, 0.0125, 0.05, 0.064, 0.0145, false);
      ejectZ = 0.05;
      ejectY = 0.016;
      stockTopY = P.upTop - 0.01;
      // side charging handle + visible bolt carrier
      actionKind = 'side';
      actionPivot = { x: hw, y: 0.016, z: 0.09 };
      actionTravel = 0.075;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        boltCarrier(wg, hw, 0.0125, 0.045, 0.052, 0.0095);
        wg.box('metal', hw + 0.0095, 0.0125, 0.0735, 0.019, 0.0062, 0.0085, 0, -0.18, 0);
        wg.as(FIN.bare, () => wg.cylX('metal', hw + 0.0215, 0.0125, 0.0705, 0.0115, 0.0125, 12), { tone: 0.6 });
      });
      // over the receiver, the fingers hook the handle on the far side
      actionHand = palmAt([hw + 0.016, 0.026, 0.082], [-0.35, -0.45, -0.82], [0.5, -0.85, 0.15]);
      topRailZ0 = P.recvZ0 + 0.04;
      break;
    }
    case 'smg': {
      // tubular upper + polymer lower frame
      const upY = 0.006;
      const ur = hw + 0.006;
      wg.latheZ('body', 0, upY, wg.detail
        ? [P.recvZ0 - 0.006, ur * 0.8, P.recvZ0, ur * 0.9, P.recvZ0 + 0.0012, ur, P.recvZ0 + 0.012, ur, P.recvZ0 + 0.0135, ur - 0.0014, P.recvZ0 + 0.015, ur, P.recvZ1, ur]
        : [P.recvZ0 - 0.006, ur * 0.8, P.recvZ0, ur, P.recvZ1, ur], 18, { cap0: true, cap1: true, bevel: wg.detail ? [1, 3, 4] : [] });
      wg.shell('sec', 0, [-0.006, P.recvZ0 + 0.006, -0.006, P.recvZ1 - 0.018, P.lowBot, P.recvZ1 - 0.036, P.lowBot, P.recvZ0 + 0.026], hw * 2 + 0.002, 0.006, 0.0035);
      // magwell sleeve with a flared mouth
      wg.column('sec', [
        { y: -0.014, z: P.magZ, w: P.mag.w + 0.008, d: P.mag.d + 0.012, r: 0.005 },
        { y: P.lowBot - 0.02, z: P.magZ, w: P.mag.w + 0.0085, d: P.mag.d + 0.011, r: 0.005 },
        { y: P.lowBot - 0.029, z: P.magZ, w: P.mag.w + 0.012, d: P.mag.d + 0.016, r: 0.006 },
      ], 2, 0.0014);
      wg.pins2('metal', hw + 0.001, -0.016, P.recvZ0 + 0.026, 0.0065);
      wg.pins2('metal', hw + 0.001, -0.016, P.recvZ1 - 0.034, 0.0065);
      magPivotY = P.lowBot - 0.022;
      ejectionPort(wg, ur - 0.0006, 0.0085, 0.028, 0.038, 0.012);
      ejectZ = 0.03;
      ejectY = 0.014;
      stockTopY = upY;
      // cocking tube + handle (top-left, HK style)
      wg.tubeZ('body', 0, upY + 0.02, P.recvZ1 - 0.02, P.recvZ1 + 0.06, 0.012, 0.012, 12);
      actionKind = 'side';
      actionPivot = { x: -hw - 0.006, y: upY + 0.018, z: P.recvZ1 + 0.03 };
      actionTravel = 0.06;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.box('metal', -hw - 0.006, upY + 0.018, P.recvZ1 + 0.03, 0.006, 0.006, 0.012);
        wg.box('metal', -hw - 0.016, upY + 0.02, P.recvZ1 + 0.034, 0.018, 0.0055, 0.007, 0, 0.3, 0);
        wg.as(FIN.bare, () => wg.cylX('metal', -hw - 0.0245, upY + 0.02, P.recvZ1 + 0.0315, 0.01, 0.011, 12), { tone: 0.6 });
      });
      actionHand = palmAt([-hw - 0.024, upY + 0.012, P.recvZ1 + 0.042], [0.5, 0, -0.86], [0.3, 0.92, 0.2]);
      topRailZ0 = P.recvZ0 + 0.01;
      break;
    }
    case 'pdw': {
      // angular one-piece shell (Vector-like): tall rear, sloped front, integrated grip frame
      wg.shell('body', 0, [P.upTop, P.recvZ0 + 0.02, P.upTop, P.recvZ1 - 0.01, P.upTop - 0.02, P.recvZ1, -0.035, P.recvZ1, -0.05, P.recvZ1 - 0.02, -0.06, P.recvZ0 + 0.05, -0.04, P.recvZ0, P.upTop - 0.02, P.recvZ0], hw * 2, 0.004, 0.005);
      // lower forward block housing the mag well (vertical)
      wg.shell('sec', 0, [-0.04, P.magZ - 0.035, -0.04, P.magZ + 0.03, P.lowBot - 0.03, P.magZ + 0.025, P.lowBot - 0.03, P.magZ - 0.03], P.mag.w + 0.012, 0.004, 0.003);
      magPivotY = P.lowBot - 0.03;
      // side panels + vents
      wg.as(FIN.base, () => wg.shell('sec', 0, [P.upTop - 0.01, P.recvZ0 + 0.03, P.upTop - 0.01, P.recvZ0 + 0.13, -0.02, P.recvZ0 + 0.13, -0.035, P.recvZ0 + 0.03], hw * 2 + 0.003, 0.006, 0.0015), { stipple: 0.9 });
      wg.ventsZ('metal', hw, 0.004, 0.03, P.recvZ1 - 0.012, 2, 0.0075, 0.026);
      // rear butt pad
      wg.as(FIN.rubber, () => wg.rrLoft('dark', [{ z: P.recvZ0 - 0.009, w: hw * 2 - 0.006, h: 0.066, y: -0.013, r: 0.01 }, { z: P.recvZ0 + 0.002, w: hw * 2 - 0.003, h: 0.07, y: -0.013, r: 0.01 }], 2, 0.002), { grime: 0.4 });
      wg.pins2('metal', hw + 0.001, -0.042, P.recvZ0 + 0.06, 0.007);
      wg.pins2('metal', hw + 0.0005, -0.03, P.recvZ1 - 0.014, 0.007);
      ejectionPort(wg, hw, 0.02, 0.0, 0.032, 0.0125);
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
        wg.as(FIN.bare, () => wg.cylX('metal', -hw - 0.007, P.upTop - 0.012, 0.02, 0.011, 0.015, 12), { tone: 0.6 });
      });
      actionHand = palmAt([-hw - 0.012, P.upTop - 0.016, 0.032], [0.5, 0, -0.86], [0.3, 0.92, 0.2]);
      topRailZ0 = P.recvZ0 + 0.03;
      topRailZ1 = P.recvZ1 - 0.01;
      break;
    }
    case 'bolt': {
      // round action on a chassis
      wg.tubeZ('metal', 0, 0.004, P.recvZ0 + 0.02, P.recvZ1, 0.036, 0.036, 24);
      wg.shell('body', 0, [-0.004, P.recvZ0 - 0.01, -0.004, P.recvZ1 + 0.02, P.lowBot, P.recvZ1 + 0.01, P.lowBot, P.recvZ0 + 0.03], 0.038, 0.006, 0.0035);
      wg.column('body', [{ y: P.lowBot + 0.004, z: P.magZ, w: P.mag.w + 0.008, d: P.mag.d + 0.01, r: 0.005 }, { y: P.lowBot - 0.016, z: P.magZ, w: P.mag.w + 0.011, d: P.mag.d + 0.014, r: 0.005 }], 2, 0.0014);
      magPivotY = P.lowBot - 0.016;
      if (wg.detail) {
        for (const z of [P.recvZ0 + 0.04, P.recvZ1 - 0.02]) wg.pins2('metal', 0.0195, -0.02, z, 0.008);
        ejectionPort(wg, 0.0178, 0.006, 0.03, 0.062, 0.013);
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
        // polished, spiral-fluted bolt body, shroud, handle with a turned knob
        wg.as(FIN.bare, () => {
          wg.tubeZ('metal', 0, 0.004, P.recvZ0 - 0.012, P.recvZ0 + 0.03, 0.03, 0.03, 20);
          if (wg.detail) for (let i = 0; i < 5; i++) { const a = i * 0.7 + 0.2; wg.slot('metal', Math.cos(a) * 0.015, 0.004 + Math.sin(a) * 0.015, P.recvZ0 + 0.008, 0.032, 0.0035, a - Math.PI / 2); }
        }, { grime: -0.6, tone: 0.8 });
        wg.latheZ('dark', 0, 0.004, [P.recvZ0 - 0.034, 0.0085, P.recvZ0 - 0.032, 0.0115, P.recvZ0 - 0.022, 0.0135, P.recvZ0 - 0.0135, 0.0155, P.recvZ0 - 0.012, 0.0155], 18, { cap0: true, cap1: true, bevel: [0] });
        wg.box('metal', 0.03, 0.0, P.recvZ0 + 0.015, 0.05, 0.0075, 0.0075, 0, 0, -0.35);
        wg.as(FIN.rubber, () => wg.lathe('dark', under(wg.m(0.0535, -0.0085, P.recvZ0 + 0.015), tr(0, 0, 0, 0, Math.PI / 2, 0).multiply(tr(0, 0, 0, 0, 0, -0.35))), [-0.012, 0.005, -0.006, 0.0085, 0.004, 0.0105, 0.011, 0.0095, 0.0145, 0.005], 14, { cap1: true }), { stipple: 0.8 });
      });
      actionHand = A(0.07, -0.01, P.recvZ0 - 0.05, -1.1, -0.5, -0.4);
      topRailZ0 = P.recvZ0 + 0.0;
      break;
    }
    case 'pump': {
      // rounded shotgun receiver
      const top = P.upTop;
      wg.shell('body', 0, [top - 0.014, P.recvZ0, top - 0.004, P.recvZ0 + 0.03, top - 0.004, P.recvZ1, P.lowBot + 0.005, P.recvZ1, P.lowBot, P.recvZ1 - 0.02, P.lowBot, P.recvZ0 + 0.02, P.lowBot + 0.015, P.recvZ0], hw * 2, 0.006, 0.0035);
      wg.rrLoft('body', [{ z: P.recvZ0 + 0.012, w: hw * 1.7, h: 0.02, y: top - 0.017, r: 0.0095 }, { z: P.recvZ0 + 0.034, w: hw * 2 - 0.002, h: 0.026, y: top - 0.013, r: 0.0125 }, { z: P.recvZ1 + 0.002, w: hw * 2 - 0.002, h: 0.026, y: top - 0.013, r: 0.0125 }], 3, 0.002);
      // ejection port + loading port
      ejectionPort(wg, hw, 0.004, 0.04, 0.06, 0.0165);
      wg.slot('metal', 0, P.lowBot, 0.05, 0.062, 0.018, Math.PI);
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
      wg.shell('body', 0, [P.upTop - 0.018, P.recvZ0, P.upTop - 0.018, P.recvZ1, P.lowBot + 0.01, P.recvZ1, P.lowBot, P.recvZ1 - 0.03, P.lowBot, P.recvZ0 + 0.04, P.lowBot + 0.02, P.recvZ0], hw * 2, 0.005, 0.003);
      wg.box('metal', 0, -0.004, (P.recvZ0 + P.recvZ1) / 2 + 0.02, hw * 2 + 0.004, 0.006, P.recvZ1 - P.recvZ0 - 0.06);
      if (wg.detail) {
        wg.ventsZ('metal', hw, -0.036, P.recvZ0 + 0.05, P.recvZ1 - 0.04, 5, 0.01, 0.026);
        for (const z of [P.recvZ0 + 0.03, 0.03, P.recvZ1 - 0.03]) wg.pins2('metal', hw + 0.001, -0.015, z, 0.008);
        // feed tray (left side) entry
        wg.box('metal', -hw - 0.008, 0.008, 0.04, 0.016, 0.02, 0.05);
      }
      // ejection port bottom-right
      ejectionPort(wg, hw, -0.013, 0.06, 0.05, 0.0125);
      ejectZ = 0.06;
      ejectY = -0.02;
      magPivotY = P.lowBot;
      stockTopY = P.upTop - 0.02;
      actionKind = 'cover';
      actionPivot = { x: 0, y: P.upTop - 0.018, z: P.recvZ0 + 0.04 };
      actionTravel = 1.1;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.barZ('body', [-hw - 0.002, P.upTop - 0.018, hw + 0.002, P.upTop - 0.018, hw + 0.002, P.upTop - 0.007, hw * 0.74, P.upTop, -hw * 0.74, P.upTop, -hw - 0.002, P.upTop - 0.007], P.recvZ0 + 0.035, P.recvZ1 - 0.03, 0.002);
        wg.cylX('metal', 0, P.upTop - 0.018, P.recvZ0 + 0.04, 0.01, hw * 2 + 0.01, 10);
        wg.railZ('dark', 0, P.upTop, P.recvZ0 + 0.06, P.recvZ1 - 0.05);
        wg.box('metal', hw + 0.004, P.upTop - 0.006, P.recvZ1 - 0.045, 0.008, 0.01, 0.02);
      });
      actionHand = palmAt([0, P.upTop + 0.004, P.recvZ1 - 0.075], [0.12, -1, 0], [0.8, 0, 0.6]);
      break;
    }
    case 'bullpup': {
      // streamlined shell: rear butt housing + forward upper
      const r0 = P.recvZ0;
      const r1 = P.recvZ1;
      wg.as(FIN.polymer, () => wg.shell('body', 0, [P.upTop - 0.006, r0 + 0.01, P.upTop, r0 + 0.08, P.upTop, r1, -0.02, r1, -0.03, r1 - 0.03, -0.03, -0.05, P.lowBot, -0.1, P.lowBot - 0.03, r0 + 0.03, P.lowBot - 0.03, r0], hw * 2, 0.007, 0.006));
      // trigger housing under the shell, from the magwell to the front of the guard
      wg.as(FIN.polymer, () => wg.shell('body', 0, [-0.022, -0.115, -0.022, 0.088, -0.034, 0.08, P.lowBot + 0.001, 0.054, P.lowBot + 0.001, -0.115], hw * 2 - 0.001, 0.005, 0.004));
      // cheek rest + side panels
      wg.shell('sec', 0, [P.upTop + 0.004, r0 + 0.04, P.upTop + 0.004, -0.18, P.upTop - 0.02, -0.16, P.upTop - 0.02, r0 + 0.04], hw * 2 + 0.003, 0.006, 0.006);
      wg.as(FIN.base, () => wg.shell('sec', 0, [-0.005, -0.3, -0.005, -0.06, P.lowBot + 0.004, -0.1, P.lowBot - 0.02, -0.3], hw * 2 + 0.002, 0.006, 0.0015), { stipple: 0.9 });
      // butt pad
      wg.as(FIN.rubber, () => wg.rrLoft('dark', [{ z: r0 - 0.01, w: hw * 2 - 0.002, h: P.upTop - P.lowBot + 0.026, y: (P.upTop + P.lowBot - 0.034) / 2, r: 0.012 }, { z: r0 + 0.004, w: hw * 2 + 0.001, h: P.upTop - P.lowBot + 0.028, y: (P.upTop + P.lowBot - 0.034) / 2, r: 0.013 }], 2, 0.0025), { grime: 0.4 });
      // magwell behind the trigger
      wg.box('body', 0, P.lowBot - 0.004, P.magZ, P.mag.w + 0.01, 0.016, P.mag.d + 0.012);
      magPivotY = P.lowBot - 0.012;
      // ejection port (right, behind mag)
      ejectionPort(wg, hw + 0.0012, 0.008, -0.13, 0.052, 0.015);
      wg.pins2('metal', hw, 0.004, 0.09, 0.007);
      wg.pins2('metal', hw, -0.016, -0.02, 0.006);
      ejectZ = -0.13;
      ejectY = 0.01;
      // forward charging handle (left side)
      actionKind = 'side';
      actionPivot = { x: -hw, y: 0.022, z: 0.06 };
      actionTravel = 0.08;
      wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
      wg.inGroup('action', () => {
        wg.box('metal', -hw - 0.008, 0.022, 0.06, 0.018, 0.0065, 0.009);
        wg.as(FIN.bare, () => wg.cylX('metal', -hw - 0.0195, 0.022, 0.06, 0.0115, 0.0125, 12), { tone: 0.6 });
      });
      actionHand = palmAt([-hw - 0.018, 0.016, 0.072], [0.5, 0, -0.86], [0.3, 0.92, 0.2]);
      stockZ0 = r0;
      buttZ = r0 - 0.008;
      topRailZ0 = -0.2;
      topRailZ1 = r1 - 0.005;
      break;
    }
  }
  });
  for (const g of ['cerrojo', 'palanca', 'gatillo']) use(g);

  // ============================================================ handguard
  const hgLen = hgZ1 - hgZ0;
  const hgY = style === 'smg' ? 0.006 : 0.0;
  let hgBottom = hgY - hs / 2;
  let hgTop = hgY + hs / 2;
  let sideX = hs / 2;
  // a longer or shorter barrel on the PDW: its own shroud, stretched
  const shroud = style === 'pdw' && !!att.barrel && put('gun', 'silenciador', { stretch: [P.recvZ1 + 0.004, muzzleBase - 0.02, barrelZ1 - muzzleBase] });
  part(style === 'pdw' && !shroud ? 'silenciador' : '', style !== 'pump' && (style !== 'pdw' || !att.barrel || shroud), () => {
  if (style === 'pump') {
    // magazine tube under the barrel + pump fore-end (action group)
    const tubeD = 0.024 * (att.magazine?.id === 'mag_extended' ? 1 : 1);
    const tubeY = -0.03;
    const tubeEnd = att.magazine?.id === 'mag_extended' ? barrelZ1 - 0.01 : att.magazine?.id === 'mag_standard_plus' ? barrelZ1 - 0.06 : barrelZ1 - 0.1;
    const tubeOwn = muzzleBase - 0.1;
    const tubeMoved = tubeEnd !== tubeOwn && put('gun', 'tubo', { stretch: [P.recvZ1 + 0.02, tubeOwn - 0.06, tubeEnd - tubeOwn] });
    part(tubeMoved ? '' : 'tubo', tubeMoved || tubeEnd === tubeOwn, () => {
      wg.tubeZ('metal', 0, tubeY, P.recvZ1 - 0.01, tubeEnd, tubeD, tubeD, 16);
      wg.tubeZ('metal', 0, tubeY, tubeEnd, tubeEnd + 0.012, tubeD + 0.004, tubeD * 0.8, 16);
      // barrel clamp
      wg.box('metal', 0, (tubeY + 0.0) / 2, tubeEnd - 0.02, 0.016, 0.05, 0.014);
    });
    const pumpZ = P.recvZ1 + 0.13;
    actionPivot = { x: 0, y: tubeY, z: pumpZ };
    wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
    part('', true, () => wg.inGroup('action', () => {
      // turned fore-end: grip grooves, flared front lip
      const g = [pumpZ - 0.08, 0.019, pumpZ - 0.078, 0.0212, pumpZ - 0.062, 0.022];
      if (wg.detail) for (let i = 0; i < 5; i++) { const a = pumpZ - 0.056 + i * 0.027; g.push(a, 0.0222, a + 0.0055, 0.019, a + 0.011, 0.0222); }
      g.push(pumpZ + 0.078, 0.022, pumpZ + 0.09, 0.0248, pumpZ + 0.092, 0.0235, pumpZ + 0.092, 0.013);
      wg.as(FIN.base, () => wg.latheZ('sec', 0, tubeY, g, 16, { cap0: true }), { stipple: 0.9 });
      // twin action bars
      if (wg.detail) wg.as(FIN.bare, () => { for (const s of [-1, 1]) wg.box('metal', s * 0.0125, tubeY + 0.006, pumpZ - 0.11, 0.0022, 0.0065, 0.07); }, { grime: -0.6, tone: 0.8 });
    }));
    hgBottom = tubeY - 0.022;
    hgTop = 0.016;
    sideX = 0.022;
    actionHand = A(-0.045, tubeY - 0.025, pumpZ - 0.04, -0.2, -0.55, 1.3);
    if (att.magazine?.id === 'mag_fast' && !put('acc', 'cartuchera', { x: -hw, z: 0.02 })) {
      // side saddle shell carrier with shells
      wg.box('dark', -hw - 0.004, 0.0, 0.0, 0.006, 0.03, 0.09);
      for (let i = 0; i < 4; i++) {
        wg.cylY('sec', -hw - 0.014, 0.0, -0.03 + i * 0.02, 0.018, 0.018, 0.03, 10);
        wg.as(FIN.brass, () => wg.cylY('metal', -hw - 0.014, -0.017, -0.03 + i * 0.02, 0.019, 0.019, 0.006, 10));
      }
    }
  } else if (style !== 'pdw') {
    switch (spec.handguard) {
      case 'slim': {
        // free-float tube with flats: octagonal section, accessory slots on five sides
        const rO = hs * 0.47;
        const k = rO * Math.tan(Math.PI / 8);
        wg.barZ('body', [k, hgY - rO, rO, hgY - k, rO, hgY + k, k, hgY + rO, -k, hgY + rO, -rO, hgY + k, -rO, hgY - k, -k, hgY - rO], hgZ0, hgZ1, 0.0016);
        if (wg.detail) {
          const n = Math.max(2, Math.floor(hgLen / 0.056));
          const x45 = rO * Math.SQRT1_2;
          for (let i = 0; i < n; i++) {
            const z = hgZ0 + 0.027 + (i * (hgLen - 0.054)) / Math.max(1, n - 1);
            wg.slot('body', rO, hgY, z, 0.032, 0.0072, RIGHT);
            wg.slot('body', -rO, hgY, z, 0.032, 0.0072, LEFT);
            if (i % 2 === 0) wg.slot('body', 0, hgY - rO, z, 0.032, 0.0072, Math.PI);
            if (i % 2 === 0) continue;
            wg.slot('body', -x45, hgY + x45, z, 0.016, 0.0055, Math.PI / 4);
            wg.slot('body', x45, hgY + x45, z, 0.016, 0.0055, -Math.PI / 4);
          }
          wg.pins2('metal', rO, hgY - 0.0085, hgZ0 + 0.006, 0.005);
        }
        mouth(wg, hgY, hgZ1, hs * 0.38);
        // barrel nut
        {
          const r = hs * 0.495;
          wg.latheZ('metal', 0, hgY, [hgZ0 - 0.004, r - 0.0015, hgZ0 - 0.0025, r, hgZ0 + 0.004, r, hgZ0 + 0.004, r * 0.8], 16, { bevel: [0] });
        }
        sideX = hs * 0.45;
        hgBottom = hgY - hs * 0.45;
        hgTop = hgY + hs * 0.44;
        break;
      }
      case 'quad': {
        const q = hs * 0.43;
        const e = q * 0.62;
        wg.barZ('body', [e, hgY - q, q, hgY - e, q, hgY + e, e, hgY + q, -e, hgY + q, -q, hgY + e, -q, hgY - e, -e, hgY - q], hgZ0, hgZ1, 0.0016);
        // rails on three sides, polymer covers where the hand goes
        const c0 = hgZ0 + 0.028;
        const c1 = Math.max(c0 + 0.05, hgZ0 + hgLen * 0.72);
        const plain = !att.grip && hgLen > 0.09;
        for (const [roll, x, y] of [[RIGHT, q, hgY], [LEFT, -q, hgY], [Math.PI, 0, hgY - q]] as const) {
          const cover = plain || roll === LEFT;
          wg.rail('dark', x, y, cover ? c1 + 0.004 : hgZ0 + 0.02, hgZ1 - 0.008, roll);
          if (cover) railCover(wg, x, y, c0, c1, roll);
        }
        if (wg.detail) for (const s of [-1, 1]) for (const f of [0.12, 0.88]) wg.pin('metal', s * q, hgY, hgZ0 + (f < 0.5 ? 0.012 : hgLen - 0.004), 0.0055);
        mouth(wg, hgY, hgZ1, hs * 0.34);
        sideX = hs * 0.43 + 0.008;
        hgBottom = hgY - hs * 0.43 - 0.012;
        hgTop = hgY + hs * 0.43;
        break;
      }
      case 'heavy': {
        const w = hs / 2;
        const h0 = hgY - 0.004 - hs * 0.525;
        const h1 = hgY - 0.004 + hs * 0.525;
        const e = hs * 0.16;
        wg.barZ('body', [w - e, h0, w, h0 + e, w, h1 - e, w - e, h1, -w + e, h1, -w, h1 - e, -w, h0 + e, -w + e, h0], hgZ0, hgZ1, 0.0018);
        // ribbed hand rest below
        railCover(wg, 0, h0 + 0.006, hgZ0 + 0.012, hgZ1 - 0.012, Math.PI);
        if (wg.detail) {
          const n = Math.max(3, Math.floor(hgLen / 0.034));
          for (let i = 0; i < n; i++) {
            const z = hgZ0 + 0.022 + (i * (hgLen - 0.044)) / Math.max(1, n - 1);
            for (const s of [-1, 1]) wg.slot('body', s * w, hgY - 0.003, z, 0.024, 0.0125, s * RIGHT);
          }
          wg.pins2('metal', w, hgY + 0.0125, hgZ0 + 0.01, 0.006);
          wg.pins2('metal', w, hgY + 0.0125, hgZ1 - 0.01, 0.006);
        }
        mouth(wg, hgY, hgZ1, hs * 0.4);
        sideX = hs / 2;
        hgBottom = hgY - hs * 0.5 - 0.012;
        hgTop = hgY + hs * 0.5;
        break;
      }
      case 'shroud': {
        wg.latheZ('body', 0, hgY, wg.detail
          ? [hgZ0, hs / 2 - 0.0012, hgZ0 + 0.0012, hs / 2, hgZ0 + 0.009, hs / 2, hgZ0 + 0.0102, hs / 2 - 0.0014, hgZ0 + 0.0114, hs / 2, hgZ1, hs / 2, hgZ1 + 0.012, hs * 0.36, hgZ1 + 0.0128, hs * 0.33]
          : [hgZ0, hs / 2, hgZ1, hs / 2, hgZ1 + 0.012, hs * 0.35], 24, { cap0: true, cap1: true, bevel: wg.detail ? [0, 2, 3, 6] : [] });
        wg.holesAroundZ('body', hgY, hgZ0 + 0.02, hgZ1 - 0.008, hs / 2, Math.max(2, Math.floor(hgLen / 0.034)), 8, 0.0095);
        mouth(wg, hgY, hgZ1 + 0.0128, hs * 0.27);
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
    const prof = [P.recvZ1 - 0.002, sd / 2];
    if (wg.detail) {
      const n = Math.max(1, Math.floor((hgZ1 - P.recvZ1 - 0.02) / 0.042));
      for (let i = 0; i < n; i++) { const z = P.recvZ1 + 0.018 + i * 0.042; prof.push(z, sd / 2, z + 0.002, sd / 2 - 0.002, z + 0.004, sd / 2); }
      prof.push(hgZ1 - 0.0018, sd / 2, hgZ1, sd / 2 - 0.0018, hgZ1, sd * 0.3, hgZ1 - 0.002, sd * 0.27, hgZ1 - 0.002, sd * 0.16);
    } else prof.push(hgZ1, sd / 2);
    wg.latheZ('body', 0, 0, prof, 20, { cap1: !wg.detail });
    if (wg.detail) wg.bore('dark', 0, 0, hgZ1 - 0.002, sd * 0.16, 0.03, 14);
    hgBottom = -sd / 2;
    hgTop = sd / 2;
    sideX = sd / 2;
  }
  });
  if (has) {
    // full-length rail level with the receiver; the machine guns carry theirs lower, clear of the feed cover
    if (style === 'lmg') hgTop = 0.03;
    else if (style === 'ar' || style === 'ak' || style === 'smg' || style === 'bullpup') hgTop = P.upTop;
    use('cubiertas', !att.grip);
  }

  // ============================================================ top rail on receiver
  const carryHandle = details.includes('carry_handle_rail') || (details.includes('carry_handle') && style === 'lmg');
  let mountTop = railTop;
  let mountZ0 = topRailZ0;
  let mountZ1 = topRailZ1;
  if (style !== 'lmg') part('', true, () => wg.railZ('dark', 0, P.upTop, topRailZ0, topRailZ1));
  if (details.includes('carry_handle_rail')) {
    // raised carry handle with its own rail (optics sit on it)
    const hz0 = P.recvZ0 + 0.03;
    const hz1 = P.recvZ1 - 0.02;
    const hy = P.upTop + 0.045;
    // raked legs with lightening slots, clamped to the receiver rail
    for (const [z, k] of [[hz0, 1], [hz1, -1]] as const) {
      wg.shell('body', 0, [P.upTop + 0.006, z - k * 0.004, P.upTop + 0.006, z + k * 0.03, hy - 0.004, z + k * 0.02, hy - 0.004, z + k * 0.001], 0.0155, 0.003, 0.0022);
      wg.box('body', 0, P.upTop + 0.007, z + k * 0.012, 0.026, 0.008, 0.026);
      wg.pins2('metal', 0.013, P.upTop + 0.007, z + k * 0.012, 0.0065);
      if (wg.detail) for (const s of [-1, 1]) wg.slot('body', s * 0.00775, P.upTop + 0.025, z + k * 0.0125, 0.0085, 0.0055, s * RIGHT);
    }
    wg.barZ('body', [-0.0075, hy - 0.012, 0.0075, hy - 0.012, 0.0102, hy - 0.007, 0.0102, hy, -0.0102, hy, -0.0102, hy - 0.007], hz0, hz1, 0.0013);
    wg.railZ('dark', 0, hy, hz0, hz1);
    mountTop = hy + 0.0105;
    mountZ0 = hz0;
    mountZ1 = hz1;
  } else if (style === 'lmg') {
    mountTop = P.upTop + 0.0105;
    mountZ0 = P.recvZ0 + 0.06;
    mountZ1 = P.recvZ1 - 0.05;
  }
  if (carryHandle && style === 'lmg' && wg.detail && !has) {
    // folding carry handle on the barrel
    wg.box('metal', 0, hgTop + 0.01, hgZ0 + 0.03, 0.02, 0.02, 0.02);
    wg.box('sec', 0.03, hgTop + 0.03, hgZ0 + 0.03, 0.016, 0.016, 0.09, 0, 0, 0.7);
  }

  // ============================================================ barrel + gas block
  const barrelStart = Math.max(barrelZ0, style === 'bullpup' ? 0.0 : P.recvZ1 - 0.01);
  const step = Math.min(hgZ1 + 0.035, barrelZ1 - 0.02);
  // its own barrel stretched under the sights (pump), or one of the accessory barrels with its gas block
  const pumpMove: PartPlace = { stretch: [P.recvZ1 + 0.02, muzzleBase - 0.12, barrelZ1 - muzzleBase] };
  const barrelDz = Math.max(-0.064, barrelZ1 - barrelStart - 0.3);
  const barrelMade = !!att.barrel && (style === 'pump'
    ? put('gun', 'canon', pumpMove)
    : style !== 'pdw' && put('acc', BARREL_PARTS[att.barrel.id], { z: barrelZ1 - 0.3 - barrelDz, s: bd / 0.018, stretch: [0, 0.07, barrelDz] }));
  if (barrelMade && (style === 'ar' || style === 'ak')) put('acc', 'bloque_gas', { z: hgZ1, s: bd / 0.018 });
  part(style === 'pdw' || barrelMade ? '' : 'canon', style === 'pdw' || barrelMade || !att.barrel, () => {
  wg.latheZ('metal', 0, 0, wg.detail && step > barrelStart + 0.02
    ? [barrelStart, bd * 0.54, step, bd * 0.54, step + 0.003, bd * 0.49, barrelZ1 - 0.0015, bd * 0.49, barrelZ1, bd * 0.44]
    : [barrelStart, bd * 0.54, barrelZ1, bd * 0.5], 14, { cap0: true, cap1: true, bevel: wg.detail && step > barrelStart + 0.02 ? [1, 3] : [] });
  if (bm.fluted && wg.detail) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      wg.slot('metal', Math.cos(a) * bd * 0.492, Math.sin(a) * bd * 0.492, (hgZ1 + barrelZ1) / 2 + 0.012, Math.max(0.02, barrelZ1 - hgZ1 - 0.05), 0.0036, a - Math.PI / 2);
    }
  }
  if (style === 'ar' || style === 'ak') {
    // gas block + front sight base just ahead of the handguard
    const g = bd / 2;
    wg.barZ('metal', [-g - 0.004, -g - 0.003, g + 0.004, -g - 0.003, g + 0.005, g * 0.4, 0.0062, g + 0.0125, -0.0062, g + 0.0125, -g - 0.005, g * 0.4], hgZ1 + 0.001, hgZ1 + 0.023, 0.0016);
    wg.pins2('metal', g + 0.0045, -0.001, hgZ1 + 0.007, 0.0045);
    wg.pins2('metal', g + 0.0045, -0.001, hgZ1 + 0.017, 0.0045);
  }
  });
  if (style === 'pump') {
    // vent rib on the barrel + bead
    part('', !att.barrel || barrelMade, () => wg.box('metal', 0, bd / 2 + 0.003, (P.recvZ1 + barrelZ1) / 2, 0.008, 0.004, barrelZ1 - P.recvZ1));
  }

  // ============================================================ muzzle device
  const muzzleKind = style === 'pdw' && !att.muzzle ? 'none' : muzzleOf(att.muzzle, P.defaultMuzzle);
  const muzzleStart = style === 'pdw' ? hgZ1 : barrelZ1;
  const muzzleMade = att.muzzle
    ? putMuzzle(put, att.muzzle, muzzleStart, 0, style === 'pdw' ? 0.02 : bd)
    : !!att.barrel && put('gun', 'apagallamas', { z: barrelZ1 - muzzleBase, s: Math.min(1.25, bm.d) });
  const muzzleZ = part(muzzleMade ? '' : 'apagallamas', muzzleMade || (!att.muzzle && !att.barrel), () => buildMuzzle(wg, muzzleKind, muzzleStart, 0, style === 'pdw' ? 0.02 : bd, style === 'lmg' ? 1.2 : 1));

  // ============================================================ stock
  const stockStyle = style === 'pdw' || style === 'bullpup' ? 'none' : stockOf(att.stock, spec.stock);
  let buttCenter = { x: 0, y: stockTopY - 0.04, z: buttZ };
  if (style === 'bullpup') {
    buttCenter = { x: 0, y: (P.upTop + P.lowBot) / 2, z: P.recvZ0 };
    if (att.stock) {
      // bullpups: stock attachment = butt extension spacer / cheek riser
      const ext = att.stock.id === 'stock_stabilized' ? 0.03 : att.stock.id === 'stock_tactical' ? 0.02 : 0.012;
      const spacer = put('acc', 'suplemento', { y: (P.upTop + P.lowBot - 0.03) / 2, z: P.recvZ0 - 0.008 - ext + 0.02, stretch: [-0.017, 0, ext - 0.02] });
      if (att.stock.id === 'stock_stabilized') put('acc', 'carrillera', { y: P.upTop + 0.002, z: P.recvZ0 + 0.1 });
      wg.without(spacer, () => {
      wg.as(att.stock?.id === 'stock_light' ? FIN.base : FIN.rubber, () => wg.box(att.stock?.id === 'stock_light' ? 'sec' : 'dark', 0, (P.upTop + P.lowBot - 0.03) / 2, P.recvZ0 - 0.01 - ext / 2, hw * 2, P.upTop - P.lowBot + 0.028, ext));
      if (att.stock?.id === 'stock_stabilized') wg.box('sec', 0, P.upTop + 0.014, P.recvZ0 + 0.1, hw * 2 - 0.004, 0.012, 0.12);
      });
    }
  } else if (style !== 'pdw') {
    if (stockStyle === 'none') {
      buildStock(wg, 'none', stockZ0, buttZ, stockTopY, hw);
      buttCenter = { x: 0, y: stockTopY - 0.02, z: stockZ0 - 0.01 };
    } else {
      const made = att.stock ? STOCK_PARTS[att.stock.id] : undefined;
      const stockMade = !!made && put('acc', made[0], { y: stockTopY, z: buttZ, stretch: [made[1], made[2], stockZ0 + 0.004 - buttZ - 0.26] });
      part(stockMade ? '' : 'culata', stockMade || !att.stock, () => {
      // buffer tube between receiver and stock for AR-pattern + tactical/light stocks
      if (style === 'ar' && stockStyle !== 'tactical' && stockStyle !== 'light') {
        wg.as(FIN.anod, () => wg.tubeZ('metal', 0, stockTopY - 0.012, stockZ0 - 0.04, stockZ0, 0.028, 0.028, 14));
        // castle nut with its spanner notches
        wg.tubeZ('metal', 0, stockTopY - 0.012, stockZ0 - 0.021, stockZ0 - 0.012, 0.0325, 0.0325, 14);
        if (wg.detail) wg.as(FIN.void, () => { for (let i = 0; i < 4; i++) { const a = 0.4 + i * 0.75; wg.plainBox('metal', Math.cos(a) * 0.0157, stockTopY - 0.012 + Math.sin(a) * 0.0157, stockZ0 - 0.0195, 0.0016, 0.0045, 0.0035, 0, 0, a); } });
      }
      buildStock(wg, stockStyle, stockZ0 - (style === 'ar' && stockStyle !== 'tactical' && stockStyle !== 'light' ? 0.035 : 0), buttZ, stockTopY, hw);
      buttCenter = { x: 0, y: stockTopY - 0.05, z: buttZ + 0.01 };
      });
    }
  }

  // ============================================================ grip + trigger group
  const rearGrip = att.extra?.id === 'extra_rear_grip';
  const rearMade = rearGrip && put('acc', 'empunadura_goma', { y: style === 'pdw' ? -0.045 : gripY, z: P.gripZ });
  part(rearMade ? '' : 'empunadura', rearMade || !rearGrip, () => buildPistolGrip(wg, P.gripZ, style === 'pdw' ? -0.045 : gripY, rearGrip, 'sec'));
  const tgBottom = style === 'pdw' ? -0.045 : P.lowBot;
  part('', true, () => buildTriggerGroup(wg, P.gripZ + 0.016, tgBottom, hw, style === 'bullpup' ? 0.045 : Math.min(P.magZ - P.mag.d / 2 - 0.004, 0.045)));
  if (style === 'bullpup') {
    // long trigger linkage housing to the rear sear
    part('', true, () => wg.as(FIN.polymer, () => wg.box('body', 0, P.lowBot + 0.004, -0.06, hw * 2 - 0.004, 0.012, 0.1)));
  }

  // ============================================================ magazine
  const magMod = magModOf(att.magazine);
  const magPivot = { x: 0, y: magPivotY, z: P.magZ };
  wg.setPivot('mag', magPivot.x, magPivot.y, magPivot.z);
  let magShape = spec.magType;
  if (style === 'pump') magShape = 'tube';
  const bigFeed = magShape === 'belt' || magShape === 'drum';
  // the extended ones, and the larger boxes and drums, have their own model; two of a kind go clamped side by side
  const magMade = magShape !== 'tube' && (magMod === 'extended' || (magMod === 'plus' && bigFeed))
    && put('mag', `${magMod === 'plus' ? 'mediana' : 'ampliado'}_${def.id}`, { node: 'mag' });
  if (magMod === 'fast' && magShape !== 'tube') putFastMag(put, P, magShape, magPivotY);
  const wholeMag = magMade || magMod === 'none' || magMod === 'fast' || (magMod === 'plus' && !!baked?.has('base_plus'));
  const ownMag = magMade ? '' : 'cargador';
  if (magShape === 'belt') {
    // static belt links from the box into the feed tray (left side)
    if (wg.detail) part('', wholeMag, () => {
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const bx = -0.035 - Math.sin(t * Math.PI) * 0.012;
        const by = magPivotY - 0.005 + t * (0.008 - magPivotY + 0.005);
        const r = 0.0052;
        wg.as(FIN.brass, () => wg.latheZ('metal', bx + 0.012 * t, by, [P.magZ - 0.028, r, P.magZ + 0.012, r, P.magZ + 0.018, r * 0.66], 8, { cap0: true }));
        wg.as(FIN.copper, () => wg.latheZ('metal', bx + 0.012 * t, by, [P.magZ + 0.018, r * 0.64, P.magZ + 0.028, r * 0.4, P.magZ + 0.034, r * 0.1], 8));
        wg.box('metal', bx + 0.012 * t, by, P.magZ - 0.008, 0.0125, 0.0112, 0.012);
      }
    });
    part(ownMag, wholeMag, () => buildMagazine(wg, 'belt', P.mag, magMod, magPivot.z, magPivot.y));
  } else if (magShape !== 'tube') {
    part(ownMag, wholeMag, () => buildMagazine(wg, magShape, P.mag, magMod, magPivot.z, magPivot.y));
    use('base_plus', magMod === 'plus' && !magMade);
  }
  // one shell of a tube is held from below, with the thumb behind it
  if (magShape === 'tube') putShell(wg, magPivot);
  const magHand = (magShape === 'tube' ? null : magHold(wg, baked, magPivotY, false)) ?? palmAt([-0.004, magPivotY - 0.012, magPivot.z - 0.03], [0.3, 1, 0], [0.3, 0, 1]);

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
  // sniper rifles leave the factory with a scope
  const opticId = opticDef?.id ?? (spec.body === 'sniper' ? FACTORY_SCOPE : null);
  let eyepiece: WeaponLayout['eyepiece'] = null;
  if (opticId) {
    let cz = (mountZ0 + mountZ1) / 2;
    if (opticId === 'optic_red_dot' || opticId === 'optic_holo') cz = Math.min(mountZ1 - 0.04, Math.max(mountZ0 + 0.03, style === 'bullpup' ? -0.02 : P.recvZ0 + 0.1));
    if (opticId === 'optic_precision' || opticId === FACTORY_SCOPE) cz = Math.max(mountZ0 + 0.05, (mountZ0 + mountZ1) / 2 + 0.02);
    if (style === 'bullpup' && opticId !== 'optic_precision') cz = Math.max(cz, -0.05);
    // on the machine guns it is screwed to the feed cover
    const prev = wg.group;
    if (style === 'lmg') wg.group = 'action';
    const node = style === 'lmg' ? 'action' : 'root';
    const made = opticId === 'optic_red_dot'
      ? put('rifle', 'punto_rojo', { y: mountTop - RED_DOT_AT.y, z: cz - RED_DOT_AT.z, node })
      : put('acc', OPTIC_PARTS[opticId], { y: mountTop, z: cz, node });
    const r = wg.without(made, () => buildOptic(wg, opticId, cz, mountTop, false));
    wg.group = prev;
    eyepiece = r.eyepiece ?? null;
    sightAxisY = r.axisY;
    sightRearZ = r.rearZ;
    eyeRelief = r.eyeRelief;
    reticle = r.reticle;
    lens = r.lens;
    aimZ = r.reticleZ;
    adsVmZoom = r.adsVmZoom ?? adsVmZoom;
    // folded irons
    part(scopeMount ? '' : 'miras_plegadas', true, () => {
    if (style !== 'pump' && style !== 'lmg' && !scopeMount) buildRearIron(wg, Math.min(cz - 0.06, ironRearZ), mountTop - 0.0105, true);
    if (style === 'ar' || style === 'ak' || style === 'smg') buildFrontIron(wg, hgZ1 - 0.03, hgTop + (style === 'smg' ? 0 : 0.0105), hgTop + 0.03, true);
    });
  } else if (style === 'pump') {
    // rifle-style shotgun sights: ghost ring on the receiver, ramped post at the muzzle
    sightRearZ = P.recvZ0 + 0.03;
    sightAxisY = P.upTop + 0.026;
    eyeRelief = 0.26;
    const axis = sightAxisY;
    const rearZ = sightRearZ;
    const postZ = barrelZ1 - 0.02;
    const sightsMoved = !!att.barrel && put('gun', 'miras', pumpMove);
    part(sightsMoved ? '' : 'miras', sightsMoved || !att.barrel, () => {
    wg.box('metal', 0, P.upTop + 0.004, rearZ, 0.016, 0.01, 0.02);
    wg.box('metal', 0, P.upTop + 0.013, rearZ, 0.0042, 0.011, 0.004);
    wg.ringZ('metal', 0, axis, rearZ - 0.0018, rearZ + 0.0018, 0.0088, 0.0072, 0.0088, 0.0072, 24);
    const rib = bd / 2 + 0.004;
    wg.prism('metal', 0, [rib, postZ - 0.05, axis - 0.012, postZ - 0.005, axis - 0.012, postZ + 0.005, rib, postZ + 0.012], 0.006);
    wg.box('metal', 0, axis - 0.0065, postZ, 0.0026, 0.013, 0.004);
    if (wg.detail) wg.box('emit', 0, axis - 0.0016, postZ - 0.0022, 0.0022, 0.0022, 0.0006);
    });
    frontSightZ = postZ;
  } else {
    // on the machine guns the rear sight lifts with the feed cover
    const irons = use('miras');
    use('miras_corredera');
    sightAxisY = wg.without(irons, () => buildRearIron(wg, ironRearZ, mountTop - 0.0105, false));
    sightRearZ = ironRearZ;
    eyeRelief = 0.25;
    let base = hgTop + 0.0105;
    if (scopeMount || details.includes('carry_handle_rail')) {
      // both sights on the same raised rail (scope rail / carry handle)
      frontSightZ = mountZ1 - 0.01;
      base = mountTop - 0.0105;
    } else if (style === 'ar' || style === 'ak' || style === 'smg' || style === 'lmg') {
      frontSightZ = hgZ1 - 0.03;
      if (spec.handguard === 'slim' && style !== 'ar') base = hgTop + 0.003;
    } else {
      frontSightZ = Math.min(mountZ1 + 0.06, hgZ1 - 0.02);
      if (style === 'pdw') base = 0.0195; // on the round shroud
    }
    const fz = frontSightZ;
    wg.without(irons, () => buildFrontIron(wg, fz, base, sightAxisY, false));
  }
  if (frontSightZ !== undefined) aimZ = frontSightZ;

  // ============================================================ underbarrel / extras / details
  const gripLDefault = (z: number): Anchor => A(-0.05, hgBottom - 0.018, z - 0.03, 0.15, -0.55, 1.35);
  let gripL = style === 'pump' ? actionHand : style === 'pdw' ? A(-0.045, -0.05, 0.02, 0.1, -0.5, 1.35) : gripLDefault(Math.min(hgZ1 - 0.06, hgZ0 + hgLen * 0.45 + 0.04));
  let gripSlotZ = hgZ0 + hgLen * 0.55;
  if (att.grip && style !== 'pump') {
    const gz = Math.min(hgZ1 - 0.04, hgZ0 + hgLen * 0.55);
    gripSlotZ = gz;
    const id = att.grip.id;
    const top = style === 'pdw' ? -0.06 : hgBottom;
    const made = id === 'grip_vertical' ? put('rifle', 'asidero', { y: top - FOREGRIP_AT.y, z: gz - FOREGRIP_AT.z }) : put('acc', GRIP_PARTS[id], { y: top, z: gz });
    const r = wg.without(made, () => buildForegrip(wg, id, gz, top));
    gripL = r.hand;
  }
  const bipodStub = details.includes('bipod_stub');
  if (has) use('bipode', !att.grip);
  // the model has one bipod, and it makes way for the grip
  if ((details.includes('bipod') || bipodStub) && !(has && att.grip)) part('', bipodStub || !att.grip, () => buildBipod(wg, hgZ1 - (bipodStub ? 0.03 : 0.12), hgBottom, bipodStub || !!att.grip));

  let laser: WeaponLayout['laser'] = null;
  let flashlight: WeaponLayout['flashlight'] = null;
  const extraZ = Math.max(hgZ0 + 0.04, hgZ1 - 0.055);
  const extraY = style === 'pump' ? -0.002 : (hgY + hgTop) / 2 - 0.004;
  if (att.extra?.id === 'extra_laser') laser = mountLaser(wg, put, sideX, extraY, extraZ);
  if (att.extra?.id === 'extra_flashlight') flashlight = mountFlashlight(wg, put, sideX, extraY, extraZ);

  // sling QD points
  if (wg.detail && style !== 'pdw' && !has) {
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
    eyepiece,
    adsVmZoom,
    reticle,
    trigger: { x: 0, y: tgBottom + (style === 'pdw' ? 0 : 0.006), z: 0.004 + (style === 'bullpup' ? 0.006 : Math.min(0, P.magZ - P.mag.d / 2 - 0.026)) },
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
      optic: { x: 0, y: sightAxisY, z: opticId ? (mountZ0 + mountZ1) / 2 : ironRearZ },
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

type Mounted = { x: number; y: number; z: number };

/** Laser on a side rail, or under the dust cover of a pistol. */
function mountLaser(wg: WeaponGeo, put: Parts['put'], x: number, y: number, z: number, under = false): Mounted {
  const out = under ? { x: -0.004, y: y - 0.012, z: z + 0.03 } : { x: x + 0.012, y: y - 0.004, z: z + 0.03 };
  if (!put('acc', 'laser', under ? { y, z, rz: -Math.PI / 2 } : { x, y, z })) return under ? buildLaser(wg, 0, y - 0.008, z, 1) : buildLaser(wg, x, y, z, 1);
  wg.disc('emit', out.x, out.y, z + 0.0265, 0.004, Math.PI, 14);
  return out;
}

function mountFlashlight(wg: WeaponGeo, put: Parts['put'], x: number, y: number, z: number, under = false): Mounted {
  const out = under ? { x: 0, y: y - 0.019, z: z + 0.044 } : { x: x + 0.019, y, z: z + 0.044 };
  if (!put('acc', 'linterna', under ? { y, z, rz: -Math.PI / 2 } : { x, y, z })) return under ? buildFlashlight(wg, -0.019, y - 0.008, z, 1) : buildFlashlight(wg, x, y, z, 1);
  wg.disc('emit', out.x, out.y, z + 0.0395, 0.0122, Math.PI, 20);
  return out;
}

/** Layer helper for handguns. */
const HG_FRAME: WeaponLayer = 'sec';
/** Sight line of slide pistols (11 mm above the slide). */
const HG_AXIS = 0.031;

/** Builds pistol / machine pistol / revolver. */
export function buildHandgun(wg: WeaponGeo, def: WeaponDef, att: AttachSet, baked: BakedParts | null = null): WeaponLayout {
  const spec = def.model;
  const { part, use, put } = partsOf(wg, baked);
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
    part('fijo', true, () => {
    wg.shell(HG_FRAME, 0, [-0.006, backZ + 0.008, -0.006, fz1, -0.021, fz1 - 0.004, -0.026, 0.02, -0.026, backZ + 0.03], 0.0255, 0.0035, 0.0025);
    railY = -0.022;
    wg.as(FIN.polymer, () => wg.bottomRailZ('dark', 0, railY + 0.002, 0.034, fz1 - 0.006));
    // grip: stippled, thumb shelf, beaver tail
    wg.as(FIN.base, () => gripLoft(wg, HG_FRAME, { topY: gripTopY + 0.004, botY: gripTopY - 0.095, front0: gripZ + 0.021, back0: gripZ - 0.027, front1: gripZ + 0.003, back1: gripZ - 0.047, w: 0.0315, fingers: 0.001 }), { stipple: 1 });
    wg.box(HG_FRAME, 0, gripTopY + 0.0035, gripZ - 0.033, 0.022, 0.007, 0.022, -0.3, 0, 0);
    // trigger guard + trigger
    wg.box(HG_FRAME, 0, -0.0425, 0.007, 0.0115, 0.0045, 0.054);
    wg.box(HG_FRAME, 0, -0.0335, 0.035, 0.0115, 0.022, 0.005, 0.3, 0, 0);
    wg.as(FIN.anod, () => {
      const ring = (y: number, z: number, d: number): [number, number, number][] => [[0.003, y, z + d], [-0.003, y, z + d], [-0.003, y, z - d], [0.003, y, z - d]];
      wg.loft('metal', [ring(-0.02, 0.0095, 0.003), ring(-0.029, 0.0062, 0.0026), ring(-0.0385, 0.0085, 0.0018)], { cap1: true, crease: 0.8 });
    });
    if (wg.detail) {
      // slide stop, mag release, takedown pins
      wg.box('metal', -0.0138, -0.0095, 0.002, 0.0022, 0.0048, 0.026);
      wg.as(FIN.bare, () => wg.cylX('metal', -0.0135, -0.0215, -0.0105, 0.0072, 0.003, 8), { tone: 0.5 });
      wg.pins2('metal', 0.0125, -0.0145, 0.026, 0.0042);
      wg.pins2('metal', 0.0125, -0.0135, -0.034, 0.0036);
    }
    });
    // ---------------- slide (action)
    const sz0 = backZ;
    const sz1 = muzzleBase;
    actionPivot = { x: 0, y: 0.006, z: sz0 };
    wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
    use('gatillo');
    use('miras_corredera', !att.optic);
    part('palanca', true, () => wg.inGroup('action', () => {
      // machined slide: flat sides, sloped shoulders
      wg.barZ('body', [-0.012, -0.006, 0.012, -0.006, 0.012, 0.0125, 0.0078, 0.02, -0.0078, 0.02, -0.012, 0.0125], sz0, sz1, 0.0012);
      if (wg.detail) {
        // raked cocking serrations, rear plate, extractor, front face around the barrel
        const cuts = (z: number, n: number): void => {
          for (let i = 0; i < n; i++) for (const s of [-1, 1]) wg.plainBox('body', s * 0.0119, 0.0035, z + i * 0.0052, 0.0007, 0.0165, 0.0021, 0.18, 0, 0);
        };
        wg.as(FIN.void, () => cuts(sz0 + 0.009, 6));
        if (mp) wg.as(FIN.void, () => cuts(sz1 - 0.036, 4));
        wg.box('metal', 0, 0.0065, sz0 - 0.0004, 0.0165, 0.0165, 0.0022);
        wg.bore('metal', 0, -0.0005, sz1 + 0.0003, 0.0036, 0.01, 10);
      }
      // ejection port over the top right with the barrel hood in it
      wg.as(FIN.void, () => wg.plainBox('dark', 0.0015, 0.0162, 0.0, 0.0205, 0.0088, 0.034));
      wg.as(FIN.bare, () => wg.barZ('metal', [-0.0068, 0.012, 0.0125, 0.012, 0.0125, 0.0148, 0.0074, 0.0207, -0.0068, 0.0207], -0.0145, 0.0125, 0.0008), { grime: -0.7, tone: 0.75 });
      // sights (3-dot)
      const ax = att.optic ? 0.0255 : HG_AXIS; // low sights under a slide-mounted optic
      wg.as(FIN.steel, () => {
        wg.box('dark', 0, 0.0215, sz0 + 0.009, 0.017, 0.005, 0.01);
        for (const s of [-1, 1]) wg.box('dark', s * 0.0056, (0.022 + ax) / 2, sz0 + 0.008, 0.0036, ax - 0.022, 0.006);
        wg.prism('dark', 0, [0.0195, sz1 - 0.022, ax, sz1 - 0.012, ax, sz1 - 0.009, 0.0195, sz1 - 0.006], 0.0032);
      }, { wear: 0.3 });
      if (wg.detail) {
        wg.box('emit', 0.0056, ax - 0.0026, sz0 + 0.0048, 0.0018, 0.0018, 0.0006);
        wg.box('emit', -0.0056, ax - 0.0026, sz0 + 0.0048, 0.0018, 0.0018, 0.0006);
        wg.box('emit', 0, ax - 0.0018, sz1 - 0.0126, 0.0018, 0.0018, 0.0006);
      }
      if (mp) {
        // integrated compensator cuts on the slide front
        for (const f of [0.014, 0.024]) wg.slot('metal', 0, 0.02, sz1 - f, 0.006, 0.0048, 0);
        if (!wg.detail) wg.as(FIN.void, () => wg.plainBox('dark', 0, 0.019, sz1 - 0.02, 0.008, 0.003, 0.016));
      }
    }));
    ejectZ = 0.0;
    ejectY = 0.016;
    slideTop = 0.02;
    sightAxisY = HG_AXIS;
    sightRearZ = sz0 + 0.004;
    frontSightZ = sz1 - 0.0105;
    // barrel visible through the slide front + extension
    const zb = muzzleBarrelZ + 0.002;
    const br = bd / 2 + 0.002;
    // a longer barrel comes out of the slide, threaded
    const longer = !!att.barrel && (extraBarrel <= 0.002 || put('acc', 'canon_pistola', { y: 0.004, z: zb - 0.0212 }));
    part('canon', !att.barrel || longer, () => {
    wg.as(extraBarrel > 0.005 ? FIN.steel : FIN.bare, () => {
      wg.latheZ('metal', 0, 0.004, wg.detail ? [sz1 - 0.01, br, zb - 0.001, br, zb, br - 0.001, zb, br * 0.6] : [sz1 - 0.01, br, zb, br], 16, { cap0: true, cap1: !wg.detail, bevel: wg.detail ? [1] : [] });
    }, { tone: extraBarrel > 0.005 ? 1 : 0.7 });
    if (wg.detail && !att.muzzle) wg.bore('metal', 0, 0.004, zb, br * 0.6, 0.02, 12);
    });
    if (mp && !baked) {
      // fold-down front grip stub + stock lug
      wg.rrLoft(HG_FRAME, [{ z: 0.052, w: 0.014, h: 0.022, y: -0.031, r: 0.004 }, { z: 0.068, w: 0.013, h: 0.016, y: -0.029, r: 0.004 }], 2, 0.0012);
    }
  } else {
    // ---------------- revolver
    const fz1 = 0.06;
    const bz1 = muzzleBarrelZ;
    const move: PartPlace = { stretch: [0.072, 0.152, extraBarrel] };
    const moved = !!att.barrel && put('gun', 'fijo', move);
    const whole = !att.barrel || moved;
    use('gatillo', whole);
    if (moved) put('gun', 'miras', move, !att.optic);
    else use('miras', whole && !att.optic);
    part(moved ? '' : 'fijo', whole, () => {
    // frame split around the cylinder window: recoil shield, top strap, crane block
    wg.shell('body', 0, [-0.016, backZ + 0.012, 0.024, backZ + 0.014, 0.026, -0.021, -0.022, -0.021, -0.024, backZ + 0.032], 0.024, 0.004, 0.003);
    wg.box('body', 0, 0.0265, 0.018, 0.015, 0.006, 0.09);
    wg.shell('body', 0, [0.026, 0.029, 0.026, fz1, -0.012, fz1, -0.024, 0.034, -0.024, 0.029], 0.0235, 0.004, 0.003);
    wg.box('body', 0, -0.0225, 0.004, 0.018, 0.006, 0.056);
    // top strap + rib to the front sight
    wg.tubeZ('body', 0, 0.006, fz1 - 0.005, bz1, 0.026, 0.024, 20);
    wg.barZ('body', [-0.006, 0.012, 0.006, 0.012, 0.0042, 0.026, -0.0042, 0.026], fz1 - 0.004, bz1 - 0.002, 0.001);
    wg.rrLoft('body', [{ z: fz1 - 0.004, w: 0.017, h: 0.016, y: -0.01, r: 0.006 }, { z: bz1 - 0.006, w: 0.016, h: 0.014, y: -0.009, r: 0.006 }], 2, 0.0014);
    if (wg.detail) {
      const m = Math.max(1, Math.floor((bz1 - fz1 - 0.02) / 0.026));
      for (let i = 0; i < m; i++) for (const s of [-1, 1]) wg.slot('body', s * 0.0053, 0.0185, fz1 + 0.018 + i * 0.026, 0.017, 0.0045, s * RIGHT);
      wg.pins2('metal', 0.0118, -0.013, backZ + 0.04, 0.006);
      wg.pins2('metal', 0.0116, -0.016, 0.044, 0.005);
      wg.box('metal', -0.0128, 0.0015, backZ + 0.026, 0.0035, 0.0075, 0.013);
    }
    const ax = 0.038;
    wg.prism('metal', 0, [0.025, bz1 - 0.034, ax, bz1 - 0.014, ax, bz1 - 0.01, 0.025, bz1 - 0.004], 0.0032);
    if (wg.detail) wg.box('emit', 0, ax - 0.0022, bz1 - 0.0148, 0.0019, 0.0019, 0.0006);
    if (!att.optic) {
      wg.box('metal', 0, 0.0245, backZ + 0.02, 0.016, 0.006, 0.01);
      for (const s of [-1, 1]) wg.box('metal', s * 0.0056, 0.0325, backZ + 0.02, 0.0036, 0.011, 0.005);
    }
    // hammer
    wg.box('metal', 0, 0.02, backZ + 0.008, 0.0075, 0.022, 0.0085, -0.5, 0, 0);
    wg.box('metal', 0, 0.0285, backZ - 0.0005, 0.009, 0.0045, 0.0105, 0.35, 0, 0);
    // trigger guard + trigger
    wg.box('body', 0, -0.0425, 0.007, 0.0095, 0.0042, 0.054);
    wg.box('body', 0, -0.033, 0.0345, 0.0095, 0.024, 0.0045, 0.3, 0, 0);
    wg.box('metal', 0, -0.03, 0.006, 0.006, 0.016, 0.005, -0.2, 0, 0);
    // wood grip
    const gL: WeaponLayer = spec.details?.includes('wood_grip') ? 'sec' : 'dark';
    wg.as(FIN.base, () => gripLoft(wg, gL, { topY: gripTopY + 0.008, botY: gripTopY - 0.096, front0: gripZ + 0.024, back0: gripZ - 0.026, front1: gripZ - 0.012, back1: gripZ - 0.06, w: 0.033, fingers: 0.0018 }));
    if (wg.detail) wg.pin('metal', 0.0165, gripTopY - 0.045, gripZ - 0.016, 0.008, 0.002);
    });
    sightAxisY = 0.038;
    sightRearZ = backZ + 0.018;
    frontSightZ = bz1 - 0.012;
    // cylinder (action group: swings out to the left)
    actionKind = 'cylinder';
    actionPivot = { x: -0.014, y: -0.022, z: 0.0 };
    actionTravel = 1.6;
    wg.setPivot('action', actionPivot.x, actionPivot.y, actionPivot.z);
    part('palanca', whole, () => wg.inGroup('action', () => {
      wg.latheZ('metal', 0, 0.004, wg.detail ? [-0.018, 0.0195, -0.0165, 0.021, 0.0225, 0.021, 0.026, 0.0185] : [-0.018, 0.021, 0.026, 0.021], 24, { cap0: true, cap1: true, bevel: wg.detail ? [0, 2] : [] });
      if (wg.detail) {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          // flutes, and chambers with the case heads in them
          wg.slot('metal', Math.cos(a) * 0.0208, 0.004 + Math.sin(a) * 0.0208, 0.0085, 0.026, 0.0068, a - Math.PI / 2);
          const x = Math.cos(a + 0.52) * 0.0128;
          const y = 0.004 + Math.sin(a + 0.52) * 0.0128;
          wg.as(FIN.brass, () => wg.latheZ('metal', x, y, [-0.0186, 0.0049], 8, { cap0: true }), { tone: 0.85 });
          wg.as(FIN.void, () => wg.latheZ('metal', x, y, [0.0262, 0.0043], 8, { cap1: true }));
        }
      }
      // crane arm
      wg.box('metal', -0.008, -0.008, 0.03, 0.006, 0.02, 0.008);
    }));
    ejectZ = 0.0;
    ejectY = 0.004;
  }

  // ---------------- magazine
  const magPivot = { x: 0, y: gripTopY - 0.094, z: gripZ - 0.024 };
  wg.setPivot('mag', magPivot.x, magPivot.y, magPivot.z);
  if (!revolver) {
    const mod = magModOf(att.magazine);
    // the longer one is the same magazine further down: its top stays inside the grip
    const heel = magPivot.y - 0.0025 - (mp ? 0.072 : 0);
    const heelZ = gripZ - 0.0035 - 0.019 * ((gripTopY + 0.003 - heel) / 0.0975);
    const longer = mod === 'extended' && put('gun', 'cargador', { y: -0.036, z: -0.007, node: 'mag' });
    if (mod === 'fast') put('acc', 'tirador', { y: heel - 0.003, z: heelZ, node: 'mag' });
    part(longer ? '' : 'cargador', longer || mod === 'none' || mod === 'plus' || (mod === 'fast' && !!baked?.has('tirador', 'acc')), () => buildMagazine(
      wg,
      'pistol',
      { len: mp ? 0.14 : 0.11, w: 0.022, d: 0.03, tilt: -0.2 },
      mp && !att.magazine ? 'extended' : mod,
      magPivot.z + 0.004,
      magPivot.y + 0.07,
    ));
    use('base_plus', mod === 'plus');
  } else {
    // speed loader: rests inside the grip until the reload takes it out
    const loader = put('acc', 'cargador_rapido', { y: magPivot.y + 0.03, z: magPivot.z - 0.005, node: 'mag' });
    if (!loader) wg.inGroup('mag', () => {
      const y = magPivot.y + 0.03;
      const z = magPivot.z - 0.005;
      wg.tubeZ('dark', 0, y, z - 0.012, z - 0.002, 0.029, 0.029, 12);
      wg.cylZ('metal', 0, y, z - 0.016, 0.012, 0.012, 0.008, 8);
      if (!wg.detail) return;
      wg.as(FIN.brass, () => {
        for (let i = 0; i < 6; i++) wg.latheZ('metal', Math.cos(i * 1.047) * 0.0102, y + Math.sin(i * 1.047) * 0.0102, [z - 0.002, 0.004, z + 0.012, 0.004, z + 0.018, 0.0015], 6);
      });
    });
  }

  // ---------------- muzzle / optic / extras
  const muzzleKind = muzzleOf(att.muzzle, revolver ? 'crown' : 'none');
  const muzzleY = revolver ? 0.006 : 0.004;
  const muzzleStart = revolver ? muzzleBarrelZ : Math.max(muzzleBase, muzzleBarrelZ);
  const muzzleMade = putMuzzle(put, att.muzzle, muzzleStart, muzzleY, revolver ? 0.022 : 0.016);
  const muzzleZ = wg.without(muzzleMade, () => buildMuzzle(wg, muzzleKind, muzzleStart, muzzleY, revolver ? 0.022 : 0.016));
  let reticle: ReticleKind | 'iron' = 'iron';
  let eyeRelief = 0.46;
  let lens: WeaponLayout['lens'] = null;
  let aimZ = frontSightZ ?? 0;
  if (att.optic) {
    // pistol optics sit on the slide (action group) except revolvers (frame mount)
    let r: OpticResult;
    const id = att.optic.id;
    const at = revolver ? { y: 0.03, z: backZ + 0.07 } : { y: slideTop, z: backZ + 0.035 };
    const made = put('acc', MINI_OPTICS[id], { ...at, node: revolver ? 'root' : 'action' });
    const prev = wg.group;
    if (!revolver) wg.group = 'action';
    r = wg.without(made, () => buildOptic(wg, id, at.z, at.y, true));
    wg.group = prev;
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
  if (att.extra?.id === 'extra_laser') laser = mountLaser(wg, put, 0, railY - 0.006, 0.06, true);
  if (att.extra?.id === 'extra_flashlight') flashlight = mountFlashlight(wg, put, 0, railY - 0.006, 0.05, true);

  const gripR = A(0.024, gripTopY - 0.008, gripZ - 0.072, RIGHT_GRIP_RX + 0.05, 0.04, 0.05);
  // support hand cups the grip from the left/below
  const gripL = A(-0.04, gripTopY - 0.05, gripZ - 0.05, -0.9, 0.15, 0.95);
  const actionHand = revolver ? A(-0.06, -0.01, -0.02, -0.4, 0.4, 1.2) : palmAt([0, slideTop + 0.002, backZ + 0.028], [0.1, -1, 0], [0.92, 0, 0.38]);
  // the speed loader is pushed from behind
  const magHand = (revolver ? null : magHold(wg, baked, magPivot.y, true)) ?? palmAt([0, magPivot.y + 0.03, magPivot.z - 0.03], [0.1, 0.25, 1], [0.75, 0.65, 0]);
  return {
    isHandgun: true,
    muzzle: { x: 0, y: muzzleY, z: muzzleZ },
    eject: { x: 0.014, y: ejectY, z: ejectZ },
    sightEye: { x: 0, y: sightAxisY, z: sightRearZ - eyeRelief },
    sightAxisY,
    aimPoint: { x: 0, y: sightAxisY, z: aimZ },
    frontSightZ,
    lens,
    eyepiece: null,
    adsVmZoom: 0.94,
    reticle,
    trigger: { x: 0, y: revolver ? -0.023 : -0.021, z: 0.007 },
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
