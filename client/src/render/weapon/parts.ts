/**
 * Reusable weapon part builders: stocks, pistol grips, magazines, muzzle devices, optics,
 * foregrips, tactical modules and iron sights. All functions write into a {@link WeaponGeo}
 * using weapon space (+Z muzzle, +Y up, origin = trigger at bore height).
 */
import type { WeaponGeo } from './wgeo';
import type { WeaponLayer, ReticleKind } from './wmat';

// ============================================================ stocks

export type StockStyle = 'fixed' | 'folding' | 'skeletal' | 'none' | 'heavy' | 'light' | 'tactical' | 'stabilized';

/**
 * Builds a stock from the receiver rear (z0, height y0 = bore-relative top line) back to zEnd.
 * Returns the butt centre z (for slot anchors).
 */
export function buildStock(wg: WeaponGeo, style: StockStyle, z0: number, zEnd: number, topY: number, hw: number): number {
  const len = z0 - zEnd;
  const botFront = topY - 0.05;
  const buttTop = topY + 0.006;
  const buttBot = topY - 0.118;
  switch (style) {
    case 'none': {
      // rear end cap + sling loop
      wg.box('body', 0, topY - 0.02, z0 - 0.008, hw * 2 + 0.004, 0.05, 0.016);
      wg.box('dark', 0, topY - 0.02, z0 - 0.018, hw * 2 - 0.002, 0.044, 0.006);
      if (wg.detail) wg.torusZ('metal', 0, topY - 0.05, z0 - 0.01, 0.018, 0.004, 10);
      return z0 - 0.01;
    }
    case 'fixed': {
      // A2-style solid stock: main body tapers down towards the butt
      wg.prism('body', 0, [topY - 0.002, z0, buttTop, zEnd + 0.012, buttBot, zEnd + 0.012, botFront, z0], 0.034);
      // cheek line accent + sling slot
      wg.prism('sec', 0, [topY + 0.001, z0 - 0.03, buttTop + 0.002, zEnd + 0.03, buttTop - 0.012, zEnd + 0.03, topY - 0.012, z0 - 0.03], 0.036);
      if (wg.detail) {
        wg.box('dark', 0, (buttBot + topY) / 2 - 0.035, zEnd + 0.07, 0.037, 0.012, 0.03);
        wg.pins2('metal', 0.018, topY - 0.03, z0 - 0.02);
      }
      // rubber butt pad
      wg.box('dark', 0, (buttTop + buttBot) / 2, zEnd + 0.006, 0.038, buttTop - buttBot + 0.004, 0.012);
      return zEnd + len * 0.4;
    }
    case 'heavy':
    case 'stabilized': {
      const L: WeaponLayer = style === 'stabilized' ? 'sec' : 'body';
      // thick precision stock with grip-less body
      wg.prism(L, 0, [topY - 0.004, z0, topY - 0.004, zEnd + 0.02, buttBot - 0.01, zEnd + 0.02, botFront - 0.012, z0 - 0.04, botFront, z0], 0.042);
      // adjustable cheek riser on posts
      wg.prism(style === 'stabilized' ? 'body' : 'sec', 0, [topY + 0.022, z0 - 0.05, topY + 0.026, zEnd + 0.06, topY + 0.004, zEnd + 0.06, topY + 0.004, z0 - 0.05], 0.034);
      if (wg.detail) {
        wg.cylY('metal', 0, topY + 0.004, z0 - 0.07, 0.008, 0.008, 0.02);
        wg.cylY('metal', 0, topY + 0.004, zEnd + 0.08, 0.008, 0.008, 0.02);
        // adjustment knobs
        wg.cylX('metal', 0.024, topY - 0.02, zEnd + 0.05, 0.014, 0.008, 12);
      }
      // adjustable butt plate with spacers
      wg.box('metal', 0, (buttTop + buttBot) / 2 - 0.005, zEnd + 0.02, 0.044, 0.13, 0.008);
      wg.box('dark', 0, (buttTop + buttBot) / 2 - 0.005, zEnd + 0.008, 0.044, 0.14, 0.016);
      // monopod stub
      wg.cylY('metal', 0, buttBot - 0.03, zEnd + 0.07, 0.012, 0.012, 0.05);
      wg.cylY('dark', 0, buttBot - 0.058, zEnd + 0.07, 0.02, 0.02, 0.008);
      return zEnd + len * 0.45;
    }
    case 'skeletal': {
      // open frame: top bar, slanted bottom bar, rear plate, front block
      wg.box('body', 0, topY - 0.004, (z0 + zEnd) / 2, 0.028, 0.014, len);
      const bz0 = z0 - 0.01;
      const bz1 = zEnd + 0.02;
      const by0 = botFront;
      const by1 = buttBot + 0.01;
      const blen = Math.hypot(bz0 - bz1, by0 - by1);
      const ang = Math.atan2(by0 - by1, bz0 - bz1);
      wg.box('body', 0, (by0 + by1) / 2, (bz0 + bz1) / 2, 0.026, 0.012, blen, ang, 0, 0);
      wg.box('body', 0, (buttTop + buttBot) / 2, zEnd + 0.018, 0.03, buttTop - buttBot, 0.016);
      wg.box('body', 0, topY - 0.024, z0 - 0.012, 0.03, 0.05, 0.024);
      wg.box('dark', 0, (buttTop + buttBot) / 2, zEnd + 0.006, 0.034, buttTop - buttBot + 0.006, 0.01);
      if (wg.detail) wg.box('sec', 0, topY + 0.006, (z0 + zEnd) / 2 - 0.02, 0.03, 0.008, len * 0.5);
      return zEnd + len * 0.45;
    }
    case 'folding': {
      // tubular side-folding frame (deployed)
      wg.tubeZ('metal', 0, topY - 0.006, zEnd + 0.02, z0, 0.014, 0.014, 10);
      const bz0 = z0;
      const bz1 = zEnd + 0.02;
      const by0 = topY - 0.04;
      const by1 = buttBot + 0.014;
      const blen = Math.hypot(bz0 - bz1, by0 - by1);
      const ang = Math.atan2(by0 - by1, bz0 - bz1);
      wg.batch('metal').cyl(wg.m(0, (by0 + by1) / 2, (bz0 + bz1) / 2, Math.PI / 2 + ang, 0, 0), 0.012, 0.012, blen, wg.t(10));
      // hinge block
      wg.box('body', 0, topY - 0.022, z0 - 0.006, hw * 2 + 0.006, 0.046, 0.02);
      if (wg.detail) wg.cylY('metal', hw + 0.004, topY - 0.022, z0 - 0.006, 0.01, 0.01, 0.04);
      // butt plate
      wg.box('sec', 0, (buttTop + buttBot) / 2, zEnd + 0.012, 0.032, buttTop - buttBot, 0.014);
      wg.box('dark', 0, (buttTop + buttBot) / 2, zEnd + 0.003, 0.034, buttTop - buttBot + 0.004, 0.006);
      return zEnd + len * 0.4;
    }
    case 'light': {
      // single slim tube + minimal skeleton butt
      wg.tubeZ('metal', 0, topY - 0.014, zEnd + 0.015, z0, 0.018, 0.018, 12);
      wg.box('sec', 0, topY - 0.05, zEnd + 0.012, 0.022, 0.1, 0.016);
      wg.box('sec', 0, topY - 0.09, zEnd + 0.03, 0.02, 0.012, 0.04, 0.4, 0, 0);
      wg.box('dark', 0, topY - 0.05, zEnd + 0.003, 0.026, 0.104, 0.006);
      return zEnd + len * 0.4;
    }
    case 'tactical': {
      // buffer tube + collapsible CTR stock
      wg.tubeZ('metal', 0, topY - 0.012, zEnd + 0.06, z0, 0.03, 0.03, 14);
      if (wg.detail) for (let i = 0; i < 5; i++) wg.box('metal', 0, topY - 0.028, zEnd + 0.07 + i * 0.016, 0.008, 0.006, 0.008);
      const sz0 = zEnd + 0.16;
      wg.prism('body', 0, [topY + 0.008, sz0, topY + 0.01, zEnd + 0.01, buttBot + 0.005, zEnd + 0.01, buttBot + 0.03, zEnd + 0.06, topY - 0.04, sz0], 0.036);
      wg.box('sec', 0, topY + 0.012, (sz0 + zEnd) / 2, 0.03, 0.008, (sz0 - zEnd) * 0.7);
      if (wg.detail) {
        wg.box('dark', 0.019, topY - 0.03, zEnd + 0.08, 0.004, 0.03, 0.05);
        wg.cylX('metal', 0.02, topY - 0.07, zEnd + 0.04, 0.012, 0.006, 10);
      }
      wg.box('dark', 0, (topY + 0.01 + buttBot) / 2, zEnd + 0.004, 0.038, topY + 0.01 - buttBot + 0.004, 0.012);
      return zEnd + len * 0.35;
    }
  }
}

// ============================================================ pistol grips

/** Standard long-gun pistol grip under the receiver; top centre at (gz, gy). */
export function buildPistolGrip(wg: WeaponGeo, gz: number, gy: number, rear: boolean, layer: WeaponLayer = 'sec'): void {
  const L: WeaponLayer = rear ? 'dark' : layer;
  if (rear) {
    // rubberised, more vertical grip with palm swell and finger grooves
    wg.prism(L, 0, [gy, gz + 0.018, gy, gz - 0.026, gy - 0.108, gz - 0.038, gy - 0.112, gz - 0.006], 0.03);
    wg.batch(L).ellipsoid(wg.m(0, gy - 0.05, gz - 0.026), 0.032, 0.06, 0.026, wg.t(10));
    wg.box(L, 0, gy - 0.115, gz - 0.02, 0.036, 0.01, 0.05);
    if (wg.detail) for (let i = 0; i < 3; i++) wg.cylX(L, 0, gy - 0.03 - i * 0.026, gz + 0.012 - i * 0.004, 0.012, 0.03, 8);
    // beaver tail
    wg.box(L, 0, gy + 0.002, gz - 0.035, 0.026, 0.01, 0.03, -0.25, 0, 0);
    return;
  }
  wg.prism(L, 0, [gy, gz + 0.016, gy, gz - 0.022, gy - 0.108, gz - 0.052, gy - 0.108, gz - 0.016], 0.026);
  wg.box(L, 0, gy - 0.11, gz - 0.034, 0.03, 0.008, 0.046, -0.06, 0, 0);
  if (wg.detail) {
    // grip texture panels + finger ridge
    wg.prism('dark', 0, [gy - 0.02, gz + 0.008, gy - 0.02, gz - 0.016, gy - 0.095, gz - 0.044, gy - 0.095, gz - 0.02], 0.0275);
    wg.cylX(L, 0, gy - 0.04, gz + 0.006, 0.01, 0.024, 8);
  }
}

/** Trigger guard + trigger + selector + mag release. */
export function buildTriggerGroup(wg: WeaponGeo, gz: number, bottomY: number, hw: number, guardFrontZ: number): void {
  const gy = bottomY - 0.022;
  wg.box('body', 0, gy, (gz + guardFrontZ) / 2, 0.012, 0.005, guardFrontZ - gz);
  wg.box('body', 0, (gy + bottomY) / 2, guardFrontZ - 0.003, 0.012, bottomY - gy, 0.006);
  // trigger blade (curved: two segments)
  wg.box('metal', 0, bottomY - 0.008, 0.003, 0.005, 0.014, 0.004, -0.2, 0, 0);
  wg.box('metal', 0, bottomY - 0.017, 0.0, 0.005, 0.008, 0.004, 0.3, 0, 0);
  if (wg.detail) {
    // selector lever (left/right) and mag release button (right)
    wg.box('metal', -hw - 0.002, bottomY + 0.016, gz - 0.005, 0.003, 0.006, 0.02, 0.3, 0, 0);
    wg.box('metal', hw + 0.002, bottomY + 0.016, gz - 0.005, 0.003, 0.006, 0.016, 0.3, 0, 0);
    wg.cylX('metal', hw + 0.002, bottomY + 0.008, guardFrontZ + 0.012, 0.008, 0.004, 8);
  }
}

// ============================================================ magazines

export type MagShape = 'box' | 'curved' | 'drum' | 'tube' | 'pistol' | 'belt';
export type MagMod = 'none' | 'plus' | 'extended' | 'fast';

export interface MagDims {
  /** Length below the well (m). */
  len: number;
  /** Width (X). */
  w: number;
  /** Depth (Z). */
  d: number;
  /** Forward rake (rad). */
  tilt: number;
}

/**
 * Builds the magazine in the 'mag' group (pivot = magwell bottom centre). Geometry extends from
 * slightly inside the well (y +0.02) down. Returns the approximate centre (pivot-relative y) for
 * hand placement.
 */
export function buildMagazine(wg: WeaponGeo, shape: MagShape, dims: MagDims, mod: MagMod, pivotZ: number, pivotY: number): number {
  const lenMul = mod === 'plus' ? 1.15 : mod === 'extended' ? 1.6 : 1;
  const L = dims.len * lenMul;
  const out = -L * 0.5;
  wg.inGroup('mag', () => {
    const z = pivotZ;
    const y = pivotY;
    const ml: WeaponLayer = 'mag';
    const single = (xOff: number): void => {
      switch (shape) {
        case 'box': {
          const tz = Math.tan(dims.tilt) * L;
          wg.prism(ml, xOff, [y + 0.02, z - dims.d / 2, y + 0.02, z + dims.d / 2, y - L, z + dims.d / 2 + tz, y - L, z - dims.d / 2 + tz], dims.w);
          // base plate
          wg.prism(ml, xOff, [y - L + 0.004, z - dims.d / 2 + tz - 0.004, y - L + 0.004, z + dims.d / 2 + tz + 0.004, y - L - 0.01, z + dims.d / 2 + tz + 0.006, y - L - 0.01, z - dims.d / 2 + tz - 0.006], dims.w + 0.004);
          if (wg.detail) {
            // side ribs
            for (const r of [0.25, 0.5, 0.75]) {
              const ry = y - L * r;
              const rz = z + tz * r;
              wg.box(ml, xOff + dims.w / 2, ry, rz, 0.002, 0.006, dims.d * 0.8, -dims.tilt, 0, 0);
              wg.box(ml, xOff - dims.w / 2, ry, rz, 0.002, 0.006, dims.d * 0.8, -dims.tilt, 0, 0);
            }
          }
          break;
        }
        case 'curved': {
          const n = wg.detail ? 6 : 3;
          const totalCurve = 0.55 * (mod === 'extended' ? 1.25 : 1);
          let cy = y + 0.02;
          let cz = z;
          let ang = dims.tilt;
          const segLen = (L + 0.02) / n;
          let pb = { y: cy, z: cz - dims.d / 2 };
          let pf = { y: cy, z: cz + dims.d / 2 };
          for (let i = 0; i < n; i++) {
            ang += totalCurve / n;
            cy -= Math.cos(ang) * segLen;
            cz += Math.sin(ang) * segLen;
            // perpendicular to the segment direction for the cross-section
            const nz = Math.cos(ang);
            const ny = Math.sin(ang);
            const depth = dims.d * (1 + i * 0.03);
            const b = { y: cy - ny * (depth / 2), z: cz - nz * (depth / 2) };
            const f = { y: cy + ny * (depth / 2), z: cz + nz * (depth / 2) };
            wg.prism(ml, xOff, [pb.y, pb.z, pf.y, pf.z, f.y, f.z, b.y, b.z], dims.w);
            pb = b;
            pf = f;
          }
          // base plate
          const bc = { y: (pb.y + pf.y) / 2, z: (pb.z + pf.z) / 2 };
          wg.box(ml, xOff, bc.y - 0.004, bc.z, dims.w + 0.004, 0.01, dims.d * 1.25, ang, 0, 0);
          if (wg.detail) wg.box(ml, xOff, (y + bc.y) / 2, (z + bc.z) / 2, dims.w + 0.003, 0.004, dims.d * 0.6, ang * 0.5, 0, 0);
          break;
        }
        case 'drum': {
          const dd = 0.12 * (mod === 'extended' ? 1.22 : mod === 'plus' ? 1.08 : 1);
          // neck into the well
          wg.box(ml, xOff, y - 0.015, z, dims.w, 0.07, dims.d);
          wg.cylX(ml, xOff, y - 0.03 - dd / 2, z + 0.01, dd, 0.07, 28);
          wg.cylX(ml, xOff, y - 0.03 - dd / 2, z + 0.01, dd * 0.86, 0.076, 24);
          if (wg.detail) {
            wg.cylX(ml, xOff + 0.04, y - 0.03 - dd / 2, z + 0.01, 0.03, 0.01, 12);
            wg.box(ml, xOff + 0.046, y - 0.03 - dd / 2, z + 0.01, 0.004, 0.006, 0.04);
          }
          break;
        }
        case 'pistol': {
          // in-grip mag: body hidden in the grip, base plate visible
          wg.box(ml, xOff, y - L / 2 + 0.03, z, dims.w, L, dims.d, dims.tilt, 0, 0);
          const ext = mod === 'extended' ? 0.05 : mod === 'plus' ? 0.014 : 0;
          if (ext > 0) wg.box(ml, xOff, y - L + 0.03 - ext / 2, z + Math.sin(dims.tilt) * L, dims.w + 0.003, ext, dims.d + 0.004, dims.tilt, 0, 0);
          wg.box(ml, xOff, y - L + 0.028 - ext, z + Math.sin(dims.tilt) * L, dims.w + 0.006, 0.008, dims.d + 0.008, dims.tilt, 0, 0);
          if (mod === 'fast') {
            // pull tab / grip sleeve
            wg.box(ml, xOff, y - L + 0.018, z + Math.sin(dims.tilt) * L - 0.01, dims.w + 0.004, 0.014, 0.016, dims.tilt, 0, 0);
          }
          break;
        }
        case 'belt': {
          // ammo box under/left of the receiver
          const bw = 0.07 * (mod === 'extended' ? 1.3 : 1);
          const bh = 0.1 * (mod === 'extended' ? 1.25 : mod === 'plus' ? 1.1 : 1);
          wg.box(ml, xOff - 0.012, y - bh / 2 - 0.005, z, bw, bh, 0.12);
          wg.box(ml, xOff - 0.012, y - 0.006, z, bw + 0.006, 0.008, 0.126);
          if (wg.detail) {
            wg.box(ml, xOff - 0.012 - bw / 2 - 0.002, y - bh / 2, z, 0.004, bh * 0.7, 0.09);
            // carry handle
            wg.box(ml, xOff - 0.012 - bw / 2 - 0.008, y - 0.03, z, 0.006, 0.006, 0.06);
          }
          break;
        }
        case 'tube':
          // tube magazines are static; the node marks the loading port
          break;
      }
    };
    single(0);
    if (mod === 'fast' && shape !== 'pistol' && shape !== 'tube' && shape !== 'belt') {
      // twin-mag coupler: second magazine clamped beside the first
      single(dims.w + 0.006);
      if (shape !== 'drum') {
        wg.box('mag', dims.w / 2 + 0.003, y - L * 0.45, z + Math.tan(dims.tilt) * L * 0.45, dims.w * 2 + 0.012, 0.02, dims.d + 0.006, -dims.tilt, 0, 0);
        wg.box('mag', dims.w / 2 + 0.003, y - L * 0.8, z + Math.tan(dims.tilt) * L * 0.8, dims.w * 2 + 0.012, 0.02, dims.d + 0.006, -dims.tilt, 0, 0);
      }
    }
  });
  return out;
}

// ============================================================ barrels & muzzle devices

export type MuzzleKind = 'none' | 'flash_hider' | 'birdcage' | 'crown' | 'cone' | 'brake_default' | 'suppressor' | 'compensator' | 'brake';

/** Builds a muzzle device starting at z0 (barrel end). Returns the new muzzle z (flash point). */
export function buildMuzzle(wg: WeaponGeo, kind: MuzzleKind, z0: number, y: number, barrelD: number, scale = 1): number {
  const d = barrelD;
  switch (kind) {
    case 'none':
      return z0;
    case 'crown':
      wg.tubeZ('metal', 0, y, z0 - 0.004, z0 + 0.006, d * 1.15, d * 1.1, 14);
      return z0 + 0.006;
    case 'flash_hider':
    case 'birdcage': {
      const L = 0.055 * scale;
      wg.tubeZ('metal', 0, y, z0, z0 + L, d * 1.35, d * 1.4, 16);
      if (wg.detail) {
        // prongs/slots: dark slots around the cage
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
          const r = d * 0.7;
          wg.box('dark', Math.cos(a) * r, y + Math.sin(a) * r, z0 + L * 0.62, 0.004, 0.004, L * 0.6, 0, 0, a);
        }
      }
      wg.tubeZ('dark', 0, y, z0 + L - 0.002, z0 + L + 0.001, d * 0.9, d * 0.9, 12);
      return z0 + L;
    }
    case 'cone': {
      const L = 0.07 * scale;
      wg.tubeZ('metal', 0, y, z0, z0 + L, d * 1.3, d * 2.0, 18);
      wg.tubeZ('dark', 0, y, z0 + L - 0.003, z0 + L + 0.001, d * 1.6, d * 1.6, 16);
      return z0 + L;
    }
    case 'brake_default': {
      // large two-chamber sniper brake
      const L = 0.075 * scale;
      wg.box('metal', 0, y, z0 + L / 2, d * 1.9, d * 1.5, L);
      if (wg.detail) {
        for (const f of [0.3, 0.7]) {
          wg.box('dark', d * 0.96, y, z0 + L * f, 0.004, d * 1.1, L * 0.25);
          wg.box('dark', -d * 0.96, y, z0 + L * f, 0.004, d * 1.1, L * 0.25);
        }
      }
      wg.tubeZ('dark', 0, y, z0 + L - 0.002, z0 + L + 0.001, d * 0.9, d * 0.9, 12);
      return z0 + L;
    }
    case 'suppressor': {
      const L = 0.17;
      const sd = Math.max(0.036, d * 2.2);
      wg.tubeZ('dark', 0, y, z0, z0 + 0.02, d * 1.4, sd * 0.92, 18);
      wg.tubeZ('dark', 0, y, z0 + 0.018, z0 + L, sd, sd, 24);
      if (wg.detail) {
        for (const f of [0.18, 0.5, 0.82]) wg.tubeZ('metal', 0, y, z0 + L * f - 0.002, z0 + L * f + 0.002, sd + 0.002, sd + 0.002, 24);
        wg.tubeZ('metal', 0, y, z0 + L - 0.006, z0 + L, sd * 1.02, sd * 0.9, 24);
      }
      wg.tubeZ('dark', 0, y, z0 + L, z0 + L + 0.0015, d * 0.7, d * 0.7, 12);
      return z0 + L;
    }
    case 'compensator': {
      const L = 0.06;
      wg.tubeZ('metal', 0, y, z0, z0 + L, d * 1.5, d * 1.5, 18);
      // top ports
      if (wg.detail) {
        for (let i = 0; i < 3; i++) wg.box('dark', 0, y + d * 0.68, z0 + 0.014 + i * 0.016, d * 0.8, 0.006, 0.008);
        wg.box('dark', d * 0.73, y, z0 + L * 0.7, 0.004, d * 0.6, 0.012);
        wg.box('dark', -d * 0.73, y, z0 + L * 0.7, 0.004, d * 0.6, 0.012);
      }
      wg.box('metal', 0, y + d * 0.55, z0 + L - 0.008, d * 1.3, d * 0.4, 0.016);
      return z0 + L;
    }
    case 'brake': {
      // wide flat brake with big side baffles
      const L = 0.065;
      wg.box('metal', 0, y, z0 + L / 2, d * 2.6, d * 1.25, L);
      for (const f of [0.22, 0.5, 0.78]) {
        wg.box('metal', 0, y, z0 + L * f, d * 3.1, d * 1.4, 0.006);
        if (wg.detail) {
          wg.box('dark', d * 1.31, y, z0 + L * f + 0.01, 0.006, d * 0.9, 0.01);
          wg.box('dark', -d * 1.31, y, z0 + L * f + 0.01, 0.006, d * 0.9, 0.01);
        }
      }
      return z0 + L;
    }
  }
}

// ============================================================ iron sights

/** Height of the iron sight line above the rail base (realistic flip-up sights): keeps the receiver out of the aim. */
export const IRON_AXIS_H = 0.037;

/** Folding rear sight on a rail at (z, railTop). `folded` = optic present. Returns aperture height. */
export function buildRearIron(wg: WeaponGeo, z: number, railTop: number, folded: boolean, axisH = IRON_AXIS_H): number {
  if (folded) {
    wg.box('metal', 0, railTop + 0.003, z, 0.022, 0.006, 0.026);
    return railTop + 0.006;
  }
  const ay = railTop + axisH;
  wg.box('metal', 0, railTop + 0.005, z, 0.022, 0.01, 0.026);
  // slim stem + thin ghost ring: the eye looks THROUGH it, so it must cover as little as possible
  wg.box('metal', 0, (railTop + 0.01 + ay - 0.0085) / 2, z, 0.0042, ay - 0.0085 - railTop - 0.008, 0.004);
  wg.ringZ('metal', 0, ay, z - 0.0018, z + 0.0018, 0.0088, 0.0072, 0.0088, 0.0072, 24);
  if (wg.detail) wg.cylX('metal', 0, railTop + 0.011, z, 0.007, 0.02, 10);
  return ay;
}

/** Front sight at (z): post with its tip on the sight line (sightY) between two low, open ears. */
export function buildFrontIron(wg: WeaponGeo, z: number, baseY: number, sightY: number, folded: boolean): void {
  if (folded) {
    wg.box('metal', 0, baseY + 0.003, z, 0.018, 0.006, 0.022);
    return;
  }
  const h = sightY - baseY;
  const neck = sightY - 0.013;
  wg.box('metal', 0, baseY + 0.005, z, 0.02, 0.01, 0.022);
  if (neck > baseY + 0.01) wg.box('metal', 0, (baseY + 0.008 + neck) / 2, z, 0.0062, neck - baseY - 0.008, 0.012);
  // U-shaped guard: cross bar + ears that stay below the tip
  wg.box('metal', 0, neck, z, 0.0225, 0.0026, 0.008);
  for (const s of [-1, 1]) wg.box('metal', s * 0.0113, neck + Math.min(0.0065, h * 0.2), z, 0.0018, 0.012, 0.007, 0, 0, s * -0.12);
  // the post: 2.4 mm wide, tip exactly on the sight line, tritium dot facing the shooter
  wg.box('metal', 0, (neck + sightY) / 2, z, 0.0024, sightY - neck, 0.0024);
  if (wg.detail) wg.box('emit', 0, sightY - 0.0013, z - 0.0014, 0.0018, 0.0018, 0.0006);
}

// ============================================================ optics

export interface OpticResult {
  /** Height of the optical axis. */
  axisY: number;
  /** Z of the rear (eyepiece) of the optic. */
  rearZ: number;
  /** Recommended eye relief behind rearZ for ADS. */
  eyeRelief: number;
  reticle: ReticleKind;
  /** Z where the reticle quad sits (for reference). */
  reticleZ: number;
  /** Half size of the clear window at reticleZ: the collimated reticle never leaves it. */
  lens: { x: number; y: number };
  /** Viewmodel FOV factor at full ADS (default 0.88). Magnified optics fill more of the view. */
  adsVmZoom?: number;
}

/** Mount base on a rail with throw-lever: a low clamp and a NARROW riser (less mass under the window). */
function mountBase(wg: WeaponGeo, z: number, railTop: number, len: number, h: number): void {
  const clampH = Math.min(h, 0.006);
  wg.box('dark', 0, railTop + clampH / 2 - 0.001, z, 0.025, clampH, len);
  if (h > clampH) wg.box('dark', 0, railTop + (clampH + h) / 2 - 0.001, z, 0.013, h - clampH + 0.002, len * 0.8);
  if (wg.detail) {
    wg.box('metal', 0.0145, railTop + clampH * 0.5, z, 0.004, clampH * 0.8, len * 0.5);
    wg.cylX('metal', -0.0145, railTop + clampH * 0.5, z - len * 0.2, 0.007, 0.004, 8);
  }
}

/**
 * Optics are built to be looked through: open frames and hollow tubes, housings low and narrow, the
 * axis well above the rail. `eyeRelief` places the eye so the window covers ~150 px of a 720p view.
 */
export function buildOptic(wg: WeaponGeo, id: string, centerZ: number, railTop: number, compact: boolean): OpticResult {
  switch (id) {
    case 'optic_red_dot': {
      // open reflex sight: one thin window frame on a slim body
      const base = compact ? 0 : 0.02;
      if (!compact) mountBase(wg, centerZ, railTop, 0.03, base);
      const y0 = railTop + base;
      const w = compact ? 0.024 : 0.03;
      const h = compact ? 0.02 : 0.026;
      const t = 0.0016;
      const bodyH = 0.006;
      const axis = y0 + bodyH + t + h / 2;
      const lz = centerZ + 0.01;
      wg.box('dark', 0, y0 + bodyH / 2, centerZ, w * 0.72, bodyH, 0.036);
      wg.frameZ('dark', 0, axis, lz - 0.004, lz + 0.004, w, h, t, 0.005);
      if (wg.detail) {
        wg.box('metal', 0, y0 + bodyH + 0.0004, centerZ - 0.012, 0.007, 0.0014, 0.006);
        wg.cylX('metal', w * 0.36, y0 + bodyH * 0.5, centerZ - 0.004, 0.005, 0.003, 10);
      }
      wg.batch('glass').plane(wg.m(0, axis, lz, -0.06, 0, 0), w, h, { uvMode: 'keep' });
      if (wg.detail) wg.quad('ret', 0, axis, lz - 0.001, 0.017, 0.017);
      return { axisY: axis, rearZ: centerZ - 0.018, eyeRelief: 0.32, reticle: 'dot', reticleZ: lz - 0.001, lens: { x: w / 2, y: h / 2 } };
    }
    case 'optic_holo': {
      // holographic sight: wide window with a short thin hood on a low body
      const base = compact ? 0 : 0.012;
      if (!compact) mountBase(wg, centerZ, railTop, 0.044, base);
      const y0 = railTop + base;
      const w = compact ? 0.032 : 0.044;
      const h = compact ? 0.024 : 0.034;
      const t = 0.0019;
      const bodyH = compact ? 0.007 : 0.01;
      const axis = y0 + bodyH + t + h / 2;
      const z0 = centerZ + 0.004;
      const z1 = centerZ + 0.02;
      wg.box('dark', 0, y0 + bodyH / 2, centerZ + 0.002, w * 0.62, bodyH, 0.056);
      wg.frameZ('dark', 0, axis, z0, z1, w, h, t, 0.004);
      if (wg.detail) {
        // buttons on the rear face, below the top of the body
        wg.box('metal', 0.0055, y0 + bodyH * 0.5, centerZ - 0.0265, 0.005, bodyH * 0.45, 0.002);
        wg.box('metal', -0.0055, y0 + bodyH * 0.5, centerZ - 0.0265, 0.005, bodyH * 0.45, 0.002);
      }
      wg.quad('glass', 0, axis, z1 - 0.002, w, h);
      if (wg.detail) wg.quad('ret', 0, axis, z1 - 0.003, 0.03, 0.03);
      return { axisY: axis, rearZ: centerZ - 0.02, eyeRelief: compact ? 0.3 : 0.32, reticle: 'holo', reticleZ: z1 - 0.003, lens: { x: w / 2, y: h / 2 } };
    }
    case 'optic_mid': {
      // short prism scope: hollow tube, wide objective, tritium fin on top
      const axis = railTop + 0.042;
      const z0 = centerZ - 0.036;
      const z1 = centerZ + 0.04;
      mountBase(wg, centerZ, railTop, 0.05, 0.012);
      wg.box('dark', 0, railTop + 0.0165, centerZ, 0.02, 0.011, 0.056);
      wg.ringZ('dark', 0, axis, z0, z0 + 0.012, 0.0185, 0.0172, 0.0185, 0.0174, 36);
      wg.ringZ('dark', 0, axis, z0 + 0.012, z1 - 0.026, 0.0195, 0.0174, 0.0205, 0.0195, 36);
      wg.ringZ('dark', 0, axis, z1 - 0.026, z1, 0.0205, 0.0195, 0.0246, 0.0232, 36);
      if (wg.detail) {
        wg.box('dark', 0, axis + 0.0225, centerZ - 0.004, 0.006, 0.007, 0.03);
        wg.box('emit', 0, axis + 0.0265, centerZ - 0.004, 0.0025, 0.002, 0.022);
        wg.cylX('metal', 0.0215, axis, centerZ - 0.004, 0.012, 0.006, 12);
      }
      wg.disc('glass', 0, axis, z1 - 0.002, 0.0232, Math.PI);
      if (wg.detail) wg.quad('ret', 0, axis, z0 + 0.014, 0.022, 0.022);
      return { axisY: axis, rearZ: z0, eyeRelief: 0.155, reticle: 'chevron', reticleZ: z0 + 0.014, lens: { x: 0.0172, y: 0.0172 }, adsVmZoom: 0.55 };
    }
    case 'optic_precision':
    default: {
      // long variable scope with turrets on a two-ring mount (the HUD draws the picture at full ADS)
      const axis = railTop + 0.04;
      const L = 0.3;
      for (const dz of [-0.055, 0.045]) {
        wg.box('dark', 0, railTop + 0.01, centerZ + dz, 0.028, 0.02, 0.022);
        wg.torusZ('dark', 0, axis, centerZ + dz, 0.034, 0.008, 18);
      }
      wg.tubeZ('dark', 0, axis, centerZ - 0.08, centerZ + 0.07, 0.03, 0.03, 22);
      // objective bell
      wg.tubeZ('dark', 0, axis, centerZ + 0.07, centerZ + 0.11, 0.03, 0.05, 24);
      wg.tubeZ('dark', 0, axis, centerZ + 0.11, centerZ + L / 2 + 0.02, 0.05, 0.05, 24);
      // eyepiece
      wg.tubeZ('dark', 0, axis, centerZ - 0.12, centerZ - 0.08, 0.042, 0.03, 22);
      wg.tubeZ('dark', 0, axis, centerZ - 0.14, centerZ - 0.12, 0.042, 0.042, 22);
      // turrets
      wg.cylY('dark', 0, axis + 0.024, centerZ - 0.01, 0.026, 0.026, 0.022, 16);
      wg.cylX('dark', 0.024, axis, centerZ - 0.01, 0.026, 0.022, 16);
      if (wg.detail) {
        wg.cylY('metal', 0, axis + 0.036, centerZ - 0.01, 0.024, 0.024, 0.004, 16);
        wg.cylX('dark', -0.02, axis, centerZ - 0.01, 0.02, 0.016, 14);
        wg.tubeZ('metal', 0, axis, centerZ - 0.1, centerZ - 0.094, 0.034, 0.034, 20);
        wg.torusZ('metal', 0, axis, centerZ + L / 2 + 0.02, 0.05, 0.003, 22);
      }
      wg.disc('glass', 0, axis, centerZ + L / 2 + 0.018, 0.022, Math.PI);
      wg.disc('glass', 0, axis, centerZ - 0.138, 0.018, Math.PI);
      if (wg.detail) wg.quad('ret', 0, axis, centerZ - 0.137, 0.034, 0.034);
      return { axisY: axis, rearZ: centerZ - 0.14, eyeRelief: 0.07, reticle: 'scope', reticleZ: centerZ - 0.137, lens: { x: 0.017, y: 0.017 } };
    }
  }
}

// ============================================================ foregrips

export interface ForegripResult {
  /** Wrist anchor for the support hand (weapon space). */
  hand: { x: number; y: number; z: number; rx: number; ry: number; rz: number };
}

export function buildForegrip(wg: WeaponGeo, id: string, z: number, bottomY: number): ForegripResult {
  switch (id) {
    case 'grip_vertical': {
      wg.box('dark', 0, bottomY - 0.006, z, 0.022, 0.012, 0.034);
      wg.cylY('sec', 0, bottomY - 0.055, z, 0.028, 0.03, 0.09, 16);
      wg.cylY('dark', 0, bottomY - 0.103, z, 0.032, 0.03, 0.008, 16);
      if (wg.detail) for (let i = 0; i < 4; i++) wg.cylY('dark', 0, bottomY - 0.03 - i * 0.018, z, 0.0305, 0.0305, 0.004, 16);
      return { hand: { x: -0.03, y: bottomY - 0.035, z: z - 0.06, rx: -1.35, ry: 0, rz: 0 } };
    }
    case 'grip_angled': {
      // triangular angled grip
      wg.prism('sec', 0, [bottomY, z - 0.05, bottomY, z + 0.035, bottomY - 0.045, z + 0.03], 0.024);
      wg.box('dark', 0, bottomY - 0.004, z - 0.01, 0.024, 0.008, 0.09);
      if (wg.detail) wg.prism('dark', 0, [bottomY - 0.008, z - 0.03, bottomY - 0.008, z + 0.028, bottomY - 0.04, z + 0.026], 0.0255);
      return { hand: { x: -0.045, y: bottomY - 0.03, z: z - 0.065, rx: -0.6, ry: -0.35, rz: 1.1 } };
    }
    case 'grip_ergo':
    default: {
      // ergonomic short grip with hand stop and finger grooves
      wg.box('dark', 0, bottomY - 0.006, z, 0.022, 0.012, 0.05);
      wg.batch('sec').ellipsoid(wg.m(0, bottomY - 0.035, z, 0.2, 0, 0), 0.03, 0.06, 0.036, wg.t(12));
      wg.box('sec', 0, bottomY - 0.01, z + 0.03, 0.024, 0.026, 0.01, -0.3, 0, 0);
      if (wg.detail) for (let i = 0; i < 2; i++) wg.cylX('dark', 0, bottomY - 0.028 - i * 0.02, z + 0.016, 0.01, 0.031, 8);
      return { hand: { x: -0.035, y: bottomY - 0.035, z: z - 0.06, rx: -1.1, ry: -0.2, rz: 0.4 } };
    }
  }
}

// ============================================================ tactical modules

/** Laser module on a side rail; returns emitter position. */
export function buildLaser(wg: WeaponGeo, x: number, y: number, z: number, side: 1 | -1): { x: number; y: number; z: number } {
  wg.box('dark', x + side * 0.012, y, z, 0.022, 0.026, 0.05);
  wg.box('dark', x + side * 0.004, y, z, 0.008, 0.02, 0.03);
  if (wg.detail) {
    wg.box('metal', x + side * 0.024, y + 0.006, z - 0.01, 0.004, 0.006, 0.012);
    wg.cylX('metal', x + side * 0.012, y + 0.014, z - 0.005, 0.006, 0.004, 8);
  }
  wg.tubeZ('metal', x + side * 0.012, y - 0.004, z + 0.02, z + 0.028, 0.012, 0.012, 12);
  wg.disc('emit', x + side * 0.012, y - 0.004, z + 0.0285, 0.0045, Math.PI, 12);
  return { x: x + side * 0.012, y: y - 0.004, z: z + 0.03 };
}

/** Flashlight on a side rail; returns lens position. */
export function buildFlashlight(wg: WeaponGeo, x: number, y: number, z: number, side: 1 | -1): { x: number; y: number; z: number } {
  wg.box('dark', x + side * 0.005, y, z - 0.01, 0.012, 0.02, 0.03);
  const cx = x + side * 0.019;
  wg.tubeZ('dark', cx, y, z - 0.05, z + 0.02, 0.024, 0.024, 16);
  wg.tubeZ('dark', cx, y, z + 0.02, z + 0.042, 0.024, 0.032, 18);
  if (wg.detail) {
    wg.tubeZ('metal', cx, y, z + 0.038, z + 0.043, 0.034, 0.034, 18);
    wg.tubeZ('metal', cx, y, z - 0.056, z - 0.05, 0.02, 0.02, 12);
    for (let i = 0; i < 4; i++) wg.tubeZ('metal', cx, y, z - 0.035 + i * 0.01, z - 0.033 + i * 0.01, 0.0255, 0.0255, 16);
  }
  wg.disc('emit', cx, y, z + 0.0435, 0.0145, Math.PI, 18);
  return { x: cx, y, z: z + 0.044 };
}

/** Bipod (folded under the handguard). */
export function buildBipod(wg: WeaponGeo, z: number, bottomY: number, stubOnly: boolean): void {
  wg.box('metal', 0, bottomY - 0.01, z, 0.03, 0.02, 0.03);
  if (stubOnly) {
    wg.cylY('metal', 0, bottomY - 0.03, z, 0.012, 0.012, 0.02);
    return;
  }
  for (const s of [-1, 1]) {
    // legs folded forward along the handguard
    wg.cylZ('metal', s * 0.014, bottomY - 0.016, z + 0.09, 0.012, 0.01, 0.17, 10);
    wg.cylZ('metal', s * 0.014, bottomY - 0.016, z + 0.2, 0.009, 0.009, 0.06, 8);
    wg.sphere('dark', s * 0.014, bottomY - 0.016, z + 0.235, 0.016, 8);
  }
}
