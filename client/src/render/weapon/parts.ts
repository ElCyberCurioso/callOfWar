/**
 * Reusable weapon part builders: stocks, pistol grips, magazines, muzzle devices, optics,
 * foregrips, tactical modules and iron sights. All functions write into a {@link WeaponGeo}
 * using weapon space (+Z muzzle, +Y up, origin = trigger at bore height).
 */
import type { WeaponGeo } from './wgeo';
import type { WeaponLayer, ReticleKind } from './wmat';
import { FIN } from './wsurf';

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
  const buttY = (buttTop + buttBot) / 2;
  const buttH = buttTop - buttBot;
  switch (style) {
    case 'none': {
      // rear end cap + sling loop
      wg.box('body', 0, topY - 0.02, z0 - 0.008, hw * 2 + 0.004, 0.05, 0.016);
      wg.as(FIN.rubber, () => wg.box('dark', 0, topY - 0.02, z0 - 0.018, hw * 2 - 0.002, 0.044, 0.006));
      if (wg.detail) wg.torusZ('metal', 0, topY - 0.05, z0 - 0.01, 0.018, 0.004, 10);
      return z0 - 0.01;
    }
    case 'fixed': {
      // moulded solid stock: rounded comb, belly rising towards the receiver
      wg.as(FIN.polymer, () =>
        wg.rrLoft('body', [
          { z: z0, w: 0.032, h: 0.046, y: topY - 0.025, r: 0.012 },
          { z: z0 - len * 0.16, w: 0.033, h: 0.05, y: topY - 0.026, r: 0.013 },
          { z: z0 - len * 0.6, w: 0.035, h: 0.09, y: topY - 0.043, r: 0.014 },
          { z: zEnd + 0.013, w: 0.038, h: buttH, y: buttY, r: 0.014 },
        ], 3, 0.002),
      );
      // low cheek pad following the comb
      wg.rrLoft('sec', [
        { z: z0 - 0.035, w: 0.022, h: 0.01, y: topY - 0.001, r: 0.0045 },
        { z: zEnd + 0.045, w: 0.026, h: 0.011, y: topY + 0.0035, r: 0.005 },
      ], 2, 0.0025);
      if (wg.detail) {
        for (const s of [-1, 1]) wg.slot('metal', s * 0.0189, buttBot + 0.034, zEnd + 0.05, 0.034, 0.01, s * (-Math.PI / 2));
        wg.pins2('metal', 0.0165, topY - 0.024, z0 - 0.016, 0.007);
      }
      wg.as(FIN.rubber, () => {
        wg.rrLoft('dark', [{ z: zEnd, w: 0.037, h: buttH + 0.003, y: buttY, r: 0.013 }, { z: zEnd + 0.014, w: 0.039, h: buttH + 0.004, y: buttY, r: 0.014 }], 3, 0.0025);
      }, { grime: 0.4 });
      return zEnd + len * 0.4;
    }
    case 'heavy':
    case 'stabilized': {
      const L: WeaponLayer = style === 'stabilized' ? 'sec' : 'body';
      // thick precision stock with an adjustable cheek riser on posts
      wg.as(L === 'body' ? FIN.polymer : FIN.base, () =>
        wg.shell(L, 0, [topY - 0.004, z0, topY - 0.004, zEnd + 0.02, buttBot - 0.01, zEnd + 0.02, botFront - 0.012, z0 - 0.04, botFront, z0], 0.04, 0.007, 0.006),
      );
      wg.as(style === 'stabilized' ? FIN.polymer : FIN.base, () =>
        wg.rrLoft(style === 'stabilized' ? 'body' : 'sec', [{ z: z0 - 0.05, w: 0.026, h: 0.018, y: topY + 0.013, r: 0.007 }, { z: zEnd + 0.06, w: 0.031, h: 0.02, y: topY + 0.015, r: 0.008 }], 2, 0.003),
      );
      if (wg.detail) {
        wg.as(FIN.bare, () => {
          wg.cylY('metal', 0, topY + 0.004, z0 - 0.07, 0.008, 0.008, 0.02, 8);
          wg.cylY('metal', 0, topY + 0.004, zEnd + 0.08, 0.008, 0.008, 0.02, 8);
        });
        // adjustment knob, lightening slot
        wg.cylX('metal', 0.022, topY - 0.02, zEnd + 0.05, 0.014, 0.008, 12);
        for (const s of [-1, 1]) wg.slot('metal', s * 0.0203, topY - 0.05, zEnd + 0.075, 0.05, 0.016, s * (-Math.PI / 2));
        wg.pins2('metal', 0.02, topY - 0.03, z0 - 0.02, 0.008);
      }
      // adjustable butt plate with spacers
      wg.box('metal', 0, buttY - 0.005, zEnd + 0.02, 0.036, 0.124, 0.007);
      wg.as(FIN.rubber, () => wg.rrLoft('dark', [{ z: zEnd, w: 0.038, h: 0.136, y: buttY - 0.005, r: 0.012 }, { z: zEnd + 0.016, w: 0.042, h: 0.139, y: buttY - 0.005, r: 0.013 }], 2, 0.0025), { grime: 0.4 });
      // monopod stub
      wg.cylY('metal', 0, buttBot - 0.008, zEnd + 0.07, 0.012, 0.012, 0.094);
      wg.as(FIN.rubber, () => wg.cylY('dark', 0, buttBot - 0.058, zEnd + 0.07, 0.02, 0.02, 0.008));
      return zEnd + len * 0.45;
    }
    case 'skeletal': {
      // open frame: top bar, slanted bottom bar, rear plate, front block
      wg.rrLoft('body', [{ z: z0, w: 0.026, h: 0.016, y: topY - 0.004, r: 0.005 }, { z: zEnd + 0.012, w: 0.028, h: 0.014, y: topY - 0.003, r: 0.005 }], 2, 0.0015);
      const bz0 = z0 - 0.01;
      const bz1 = zEnd + 0.02;
      const by0 = botFront;
      const by1 = buttBot + 0.01;
      const blen = Math.hypot(bz0 - bz1, by0 - by1);
      const ang = Math.atan2(by0 - by1, bz0 - bz1);
      wg.box('body', 0, (by0 + by1) / 2, (bz0 + bz1) / 2, 0.024, 0.012, blen, -ang, 0, 0);
      wg.rrLoft('body', [{ z: zEnd + 0.01, w: 0.03, h: buttH, y: buttY, r: 0.01 }, { z: zEnd + 0.026, w: 0.026, h: buttH - 0.006, y: buttY, r: 0.009 }], 2, 0.0015);
      wg.box('body', 0, topY - 0.024, z0 - 0.012, 0.03, 0.05, 0.024);
      wg.as(FIN.rubber, () => wg.rrLoft('dark', [{ z: zEnd, w: 0.034, h: buttH + 0.004, y: buttY, r: 0.012 }, { z: zEnd + 0.011, w: 0.035, h: buttH + 0.005, y: buttY, r: 0.012 }], 2, 0.002), { grime: 0.4 });
      if (wg.detail) {
        wg.rrLoft('sec', [{ z: z0 - len * 0.18, w: 0.03, h: 0.012, y: topY + 0.005, r: 0.005 }, { z: zEnd + len * 0.2, w: 0.032, h: 0.013, y: topY + 0.006, r: 0.005 }], 2, 0.0025);
        wg.pins2('metal', 0.0152, topY - 0.016, z0 - 0.012, 0.007);
        wg.pins2('metal', 0.0152, topY - 0.036, z0 - 0.012, 0.007);
      }
      return zEnd + len * 0.45;
    }
    case 'folding': {
      // tubular side-folding frame (deployed)
      wg.tubeZ('metal', 0, topY - 0.006, zEnd + 0.012, z0, 0.014, 0.014, 12);
      const bz0 = z0;
      const bz1 = zEnd + 0.02;
      const by0 = topY - 0.04;
      const by1 = buttBot + 0.014;
      const blen = Math.hypot(bz0 - bz1, by0 - by1);
      const ang = Math.atan2(by0 - by1, bz0 - bz1);
      wg.cylZ('metal', 0, (by0 + by1) / 2, (bz0 + bz1) / 2, 0.012, 0.012, blen, 12, -ang);
      // hinge block with its pin and release button
      wg.box('body', 0, topY - 0.022, z0 - 0.006, hw * 2 + 0.006, 0.046, 0.02);
      if (wg.detail) {
        wg.cylY('metal', hw + 0.004, topY - 0.022, z0 - 0.006, 0.009, 0.009, 0.05, 10);
        wg.cylX('metal', -hw - 0.004, topY - 0.022, z0 - 0.006, 0.01, 0.004, 10);
        // cheek sleeve on the upper tube
        wg.rrLoft('sec', [{ z: z0 - len * 0.3, w: 0.021, h: 0.021, y: topY - 0.005, r: 0.0085 }, { z: zEnd + 0.04, w: 0.023, h: 0.022, y: topY - 0.005, r: 0.009 }], 2, 0.0025);
      }
      wg.rrLoft('sec', [{ z: zEnd + 0.004, w: 0.032, h: buttH, y: buttY, r: 0.011 }, { z: zEnd + 0.02, w: 0.026, h: buttH - 0.012, y: buttY, r: 0.009 }], 2, 0.002);
      wg.as(FIN.rubber, () => wg.rrLoft('dark', [{ z: zEnd, w: 0.032, h: buttH, y: buttY, r: 0.011 }, { z: zEnd + 0.007, w: 0.034, h: buttH + 0.004, y: buttY, r: 0.012 }], 2, 0.0018), { grime: 0.4 });
      return zEnd + len * 0.4;
    }
    case 'light': {
      // single slim tube + minimal skeleton butt
      wg.tubeZ('metal', 0, topY - 0.014, zEnd + 0.015, z0, 0.018, 0.018, 14);
      wg.rrLoft('sec', [{ z: zEnd + 0.004, w: 0.024, h: 0.1, y: topY - 0.05, r: 0.008 }, { z: zEnd + 0.021, w: 0.019, h: 0.09, y: topY - 0.05, r: 0.007 }], 2, 0.002);
      wg.box('sec', 0, topY - 0.074, zEnd + 0.045, 0.014, 0.01, 0.075, -0.75, 0, 0);
      wg.as(FIN.rubber, () => wg.rrLoft('dark', [{ z: zEnd, w: 0.026, h: 0.104, y: topY - 0.05, r: 0.009 }, { z: zEnd + 0.006, w: 0.026, h: 0.104, y: topY - 0.05, r: 0.009 }], 2, 0.0015), { grime: 0.4 });
      return zEnd + len * 0.4;
    }
    case 'tactical': {
      // buffer tube + collapsible stock
      wg.as(FIN.anod, () => wg.tubeZ('metal', 0, topY - 0.012, zEnd + 0.06, z0, 0.03, 0.03, 18));
      if (wg.detail) wg.as(FIN.void, () => { for (let i = 0; i < 5; i++) wg.cylY('metal', 0, topY - 0.0272, z0 - 0.03 - i * 0.016, 0.006, 0.006, 0.001, 8); });
      const sz0 = Math.min(z0 - 0.02, zEnd + 0.16);
      wg.as(FIN.polymer, () => {
        wg.rrLoft('body', [{ z: sz0, w: 0.036, h: 0.04, y: topY - 0.012, r: 0.015 }, { z: zEnd + 0.012, w: 0.037, h: 0.044, y: topY - 0.012, r: 0.015 }], 3, 0.002);
        wg.shell('body', 0, [topY - 0.024, sz0 - 0.01, topY - 0.024, zEnd + 0.012, buttBot + 0.005, zEnd + 0.012, buttBot + 0.03, zEnd + 0.055, topY - 0.042, sz0 - 0.01], 0.024, 0.006, 0.004);
      });
      wg.rrLoft('sec', [{ z: sz0 - 0.012, w: 0.024, h: 0.009, y: topY + 0.0085, r: 0.004 }, { z: zEnd + 0.03, w: 0.027, h: 0.01, y: topY + 0.0095, r: 0.0045 }], 2, 0.002);
      if (wg.detail) {
        for (const s of [-1, 1]) wg.slot('metal', s * 0.0122, topY - 0.066, zEnd + 0.045, 0.036, 0.011, s * (-Math.PI / 2));
        wg.box('metal', 0, topY - 0.04, sz0 - 0.03, 0.012, 0.012, 0.03);
      }
      wg.as(FIN.rubber, () => wg.rrLoft('dark', [{ z: zEnd, w: 0.036, h: topY + 0.01 - buttBot + 0.002, y: (topY + 0.01 + buttBot) / 2, r: 0.013 }, { z: zEnd + 0.014, w: 0.038, h: topY + 0.01 - buttBot + 0.004, y: (topY + 0.01 + buttBot) / 2, r: 0.014 }], 3, 0.0025), { grime: 0.4 });
      return zEnd + len * 0.35;
    }
  }
}

// ============================================================ pistol grips

/** Outline of a hand grip at a relative height t (0 = top, 1 = heel). */
export interface GripShape {
  topY: number;
  botY: number;
  /** Front and back edge (z) at the top and at the heel. */
  front0: number;
  back0: number;
  front1: number;
  back1: number;
  w: number;
  /** Finger swells on the front strap (m). */
  fingers?: number;
}

/** Moulded grip: rounded oval sections, palm swell, optional finger swells. */
export function gripLoft(wg: WeaponGeo, l: WeaponLayer, g: GripShape): void {
  const ts = wg.detail ? (g.fingers ? [0, 0.14, 0.26, 0.38, 0.5, 0.63, 0.86, 1] : [0, 0.16, 0.38, 0.62, 0.84, 1]) : [0, 0.5, 1];
  wg.column(
    l,
    ts.map((t) => {
      const swell = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      const front = g.front0 + (g.front1 - g.front0) * t - (t > 0.05 && t < 0.95 ? 0.0025 * Math.sin(t * Math.PI) : 0) + (g.fingers && t > 0.1 ? g.fingers * Math.cos((t - 0.26) * Math.PI * 8.3) : 0);
      const back = g.back0 + (g.back1 - g.back0) * t - 0.003 * swell;
      const w = g.w * (0.9 + 0.1 * swell + (t > 0.97 ? 0.06 : 0));
      return { y: g.topY + (g.botY - g.topY) * t, z: (front + back) / 2, w, d: front - back, r: Math.min(w, front - back) * 0.42 };
    }),
    2,
    0.0015,
  );
}

/** Standard long-gun pistol grip under the receiver; top centre at (gz, gy). */
export function buildPistolGrip(wg: WeaponGeo, gz: number, gy: number, rear: boolean, layer: WeaponLayer = 'sec'): void {
  if (rear) {
    // rubberised, more vertical grip with palm swell and finger grooves
    wg.as(FIN.rubber, () => {
      gripLoft(wg, 'dark', { topY: gy, botY: gy - 0.114, front0: gz + 0.02, back0: gz - 0.03, front1: gz - 0.002, back1: gz - 0.044, w: 0.034, fingers: 0.0022 });
      // beaver tail
      wg.box('dark', 0, gy + 0.002, gz - 0.035, 0.026, 0.01, 0.03, -0.25, 0, 0);
    }, { stipple: 0.9 });
  } else {
    wg.as(FIN.base, () => gripLoft(wg, layer, { topY: gy + 0.003, botY: gy - 0.112, front0: gz + 0.018, back0: gz - 0.026, front1: gz - 0.014, back1: gz - 0.055, w: 0.029, fingers: wg.detail ? 0.0013 : 0 }), { stipple: 1 });
  }
  if (!wg.detail) return;
  // heel plate and grip screw
  const bz = rear ? gz - 0.023 : gz - 0.0345;
  wg.as(FIN.rubber, () => wg.box('dark', 0, gy - (rear ? 0.1155 : 0.1135), bz, 0.024, 0.005, 0.032));
}

/** Trigger guard + trigger + selector + mag release. */
export function buildTriggerGroup(wg: WeaponGeo, gz: number, bottomY: number, hw: number, guardFrontZ: number): void {
  const gy = bottomY - 0.022;
  // bow of the guard: flat strap with its front corner cut
  wg.box('body', 0, gy, (gz + guardFrontZ) / 2 - 0.0095, 0.012, 0.0045, guardFrontZ - gz - 0.001);
  wg.box('body', 0, gy + 0.0045, guardFrontZ - 0.0055, 0.012, 0.0045, 0.013, -0.85, 0, 0);
  wg.box('body', 0, (gy + bottomY) / 2 + 0.004, guardFrontZ - 0.002, 0.012, bottomY - gy - 0.006, 0.0045);
  // curved trigger blade, centred in the guard when the magazine leaves little room
  const tz = Math.min(0, guardFrontZ - 0.022);
  wg.as(FIN.bare, () => {
    const ring = (y: number, z: number, d: number): [number, number, number][] => [[0.0028, y, tz + z + d], [-0.0028, y, tz + z + d], [-0.0028, y, tz + z - d], [0.0028, y, tz + z - d]];
    const y = bottomY + 0.002;
    const rings = wg.detail
      ? [ring(y, 0.004, 0.0032), ring(y - 0.007, 0.0012, 0.0026), ring(y - 0.014, 0.0006, 0.0022), ring(y - 0.0205, 0.0036, 0.0016)]
      : [ring(y, 0.004, 0.003), ring(y - 0.02, 0.002, 0.002)];
    wg.loft('metal', rings, { cap1: true, crease: 0.8 });
  }, { tone: 0.55 });
  if (wg.detail) {
    // selector: boss + lever on the left, short stub on the right; mag release with its fence; markings
    const sy = bottomY + 0.02;
    wg.cylX('metal', -hw - 0.0012, sy, gz - 0.002, 0.0095, 0.0036, 8);
    wg.box('metal', -hw - 0.0032, sy + 0.0015, gz + 0.007, 0.0032, 0.0055, 0.02, 0.15, 0, 0);
    wg.cylX('metal', hw + 0.0012, sy, gz - 0.002, 0.0095, 0.0036, 8);
    wg.box('metal', hw + 0.0032, sy + 0.0008, gz + 0.004, 0.003, 0.0055, 0.013, 0.15, 0, 0);
    wg.as(FIN.bare, () => wg.cylX('metal', hw + 0.0022, bottomY + 0.012, guardFrontZ + 0.006, 0.0085, 0.005, 10), { tone: 0.6 });
    wg.box('body', hw + 0.0016, bottomY + 0.0045, guardFrontZ + 0.006, 0.0046, 0.0046, 0.016);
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
    /** Cartridge at the feed lips (seen while reloading). */
    const topRound = (x: number, cz: number): void => {
      if (!wg.detail) return;
      const d = Math.min(0.0105, dims.w * 0.44);
      const l = dims.d * 0.86;
      const zb = cz - l / 2;
      wg.as(FIN.brass, () => wg.latheZ(ml, x, y + 0.021, [zb, d / 2, zb + l * 0.62, d / 2, zb + l * 0.7, d * 0.34], 8, { cap0: true }));
      wg.as(FIN.copper, () => wg.latheZ(ml, x, y + 0.021, [zb + l * 0.7, d * 0.33, zb + l * 0.86, d * 0.24, zb + l, d * 0.06], 8, { cap1: true }));
    };
    const single = (xOff: number): void => {
      switch (shape) {
        case 'box': {
          // moulded magazine: smooth top, horizontal grip ribs below, flared floor plate
          const k = Math.tan(dims.tilt);
          const secs: { y: number; z: number; w: number; d: number; x: number; r: number }[] = [];
          const ribs: number[] = [];
          const at = (dy: number, grow: number): void => {
            secs.push({ y: y - dy, z: z + k * Math.max(0, dy), w: dims.w + grow, d: dims.d + grow, x: xOff, r: 0.004 });
          };
          at(-0.02, 0);
          if (wg.detail) {
            const r0 = Math.max(0.018, L * 0.34);
            const n = Math.max(3, Math.min(5, Math.round((L - r0) / 0.016)));
            const p = (L - r0 - 0.004) / n;
            for (let i = 0; i < n; i++) {
              const a = r0 + p * i;
              at(a, 0);
              ribs.push(secs.length - 1);
              at(a + p * 0.16, 0.0022);
              at(a + p * 0.72, 0.0022);
              ribs.push(secs.length - 1);
            }
          }
          at(L, 0);
          wg.column(ml, secs, 1, 0.001, ribs);
          wg.as(FIN.base, () => wg.column(ml, [{ y: y - L + 0.002, z: z + k * L, w: dims.w + 0.005, d: dims.d + 0.007, x: xOff, r: 0.004 }, { y: y - L - 0.012, z: z + k * L + 0.001, w: dims.w + 0.004, d: dims.d + 0.004, x: xOff, r: 0.004 }], 2, 0.002), { stipple: 0.8 });
          topRound(xOff, z);
          break;
        }
        case 'curved': {
          // stamped steel magazine: one continuous curve with a pressed rib along each side
          const n = wg.detail ? 6 : 3;
          const totalCurve = 0.55 * (mod === 'extended' ? 1.25 : 1);
          let cy = y + 0.02;
          let cz = z;
          let ang = dims.tilt;
          const segLen = (L + 0.02) / n;
          const secs = [{ y: cy, z: cz, w: dims.w, d: dims.d, x: xOff, r: 0.004, a: ang }];
          for (let i = 0; i < n; i++) {
            ang += totalCurve / n;
            cy -= Math.cos(ang) * segLen;
            cz += Math.sin(ang) * segLen;
            secs.push({ y: cy, z: cz, w: dims.w, d: dims.d * (1 + i * 0.02), x: xOff, r: 0.004, a: ang });
          }
          wg.as(FIN.steel, () => {
            wg.column(ml, secs, wg.detail ? 2 : 1, 0.001);
            if (wg.detail) for (const f of [-0.24, 0.24]) wg.column(ml, secs.slice(1).map((q) => ({ ...q, y: q.y + Math.sin(q.a) * q.d * f, z: q.z + Math.cos(q.a) * q.d * f, w: q.w + 0.0026, d: q.d * 0.16, r: 0.0016 })), 1, 0.0008);
          });
          const e = secs[secs.length - 1] as (typeof secs)[number];
          const dy = Math.cos(e.a) * 0.011;
          const dz = Math.sin(e.a) * 0.011;
          wg.column(ml, [{ ...e, w: e.w + 0.005, d: e.d + 0.006, y: e.y + dy * 0.25, z: e.z - dz * 0.25 }, { ...e, w: e.w + 0.004, d: e.d + 0.004, y: e.y - dy, z: e.z + dz }], 2, 0.0018);
          topRound(xOff, z);
          break;
        }
        case 'drum': {
          const dd = 0.12 * (mod === 'extended' ? 1.22 : mod === 'plus' ? 1.08 : 1);
          const cy = y - 0.03 - dd / 2;
          // neck into the well
          wg.box(ml, xOff, y - 0.015, z, dims.w, 0.07, dims.d);
          // body: rolled edges and stepped covers on both faces
          const R = dd / 2;
          const h = 0.036;
          const face = [-h, R * 0.62, -h, R * 0.84, -h + 0.0035, R * 0.88, -h + 0.0035, R * 0.96, -h + 0.007, R];
          const prof = wg.detail ? [...face, h - 0.007, R, h - 0.0035, R * 0.96, h - 0.0035, R * 0.88, h, R * 0.84, h, R * 0.62] : [-h, R, h, R];
          wg.lathe(ml, wg.m(xOff, cy, z + 0.01, 0, Math.PI / 2, 0), prof, 28, { cap0: true, cap1: true, bevel: wg.detail ? [1, 3, 5, 7] : [] });
          if (wg.detail) {
            // winding key and rivets
            wg.as(FIN.steel, () => {
            wg.cylX(ml, xOff + 0.039, cy, z + 0.01, 0.028, 0.006, 12);
            wg.box(ml, xOff + 0.044, cy, z + 0.01, 0.006, 0.006, 0.04, 0.5, 0, 0);
            for (let i = 0; i < 6; i++) {
              const a = (i / 6) * Math.PI * 2 + 0.3;
              wg.pin(ml, xOff + 0.036, cy + Math.sin(a) * R * 0.73, z + 0.01 + Math.cos(a) * R * 0.73, 0.007);
              wg.pin(ml, xOff - 0.036, cy + Math.sin(a) * R * 0.73, z + 0.01 + Math.cos(a) * R * 0.73, 0.007);
            }
            });
          }
          topRound(xOff, z);
          break;
        }
        case 'pistol': {
          // in-grip mag: body hidden in the grip, base plate visible
          // raked with the grip: centred in its heel whatever the length
          const zc = z - 0.002 - Math.sin(dims.tilt) * (0.1 - L / 2);
          wg.as(FIN.steel, () => wg.box(ml, xOff, y - L / 2 + 0.03, zc, dims.w, L, dims.d, -dims.tilt, 0, 0));
          const ext = mod === 'extended' ? 0.05 : mod === 'plus' ? 0.014 : 0;
          const bz = zc + Math.sin(dims.tilt) * L * 0.5;
          if (ext > 0) wg.as(FIN.steel, () => wg.box(ml, xOff, y - L + 0.03 - ext / 2, bz, dims.w + 0.003, ext, dims.d + 0.004, -dims.tilt, 0, 0));
          wg.box(ml, xOff, y - L + 0.028 - ext, bz, dims.w + 0.006, 0.009, dims.d + 0.008, -dims.tilt, 0, 0);
          if (mod === 'fast') {
            // pull tab / grip sleeve
            wg.box(ml, xOff, y - L + 0.018, bz - 0.01, dims.w + 0.004, 0.014, 0.016, -dims.tilt, 0, 0);
          }
          break;
        }
        case 'belt': {
          // ammo box under/left of the receiver
          const bw = 0.07 * (mod === 'extended' ? 1.3 : 1);
          const bh = 0.1 * (mod === 'extended' ? 1.25 : mod === 'plus' ? 1.1 : 1);
          const bx = xOff - 0.012;
          wg.column(ml, [{ y: y - 0.008, z, w: bw, d: 0.12, x: bx, r: 0.008 }, { y: y - bh - 0.005, z, w: bw - 0.003, d: 0.116, x: bx, r: 0.008 }], 2, 0.002);
          wg.column(ml, [{ y: y - 0.001, z, w: bw + 0.006, d: 0.126, x: bx, r: 0.008 }, { y: y - 0.012, z, w: bw + 0.006, d: 0.126, x: bx, r: 0.008 }], 2, 0.0015);
          if (wg.detail) {
            // pressed ribs, latch, carry strap
            for (const dz of [-0.036, -0.012, 0.012, 0.036]) for (const s of [-1, 1]) wg.box(ml, bx + s * (bw / 2 - 0.0006), y - bh * 0.56, z + dz, 0.005, bh * 0.66, 0.009);
            wg.as(FIN.steel, () => wg.box(ml, bx, y - 0.02, z + 0.0615, 0.014, 0.026, 0.005));
            wg.as(FIN.bare, () => wg.cylX(ml, bx, y - 0.01, z + 0.0635, 0.004, 0.018, 8));
            wg.as(FIN.rubber, () => wg.box(ml, bx - bw / 2 - 0.007, y - 0.03, z, 0.005, 0.007, 0.06));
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
  const R = d / 2;
  /** Bore radius: thick walls, the hole must read from the front. */
  const rb = R * 0.56;
  /** Turned body from z0 with an open bore at z1; `mid` = extra [z, r] pairs. */
  const body = (l: WeaponLayer, z1: number, r0: number, r1: number, mid: readonly number[] = [], tess = 18, hole = rb): void => {
    const c = 0.0012;
    if (!wg.detail) {
      wg.latheZ(l, 0, y, [z0 - 0.002, r0, ...mid, z1, r1], tess, { cap0: true, cap1: true });
      return;
    }
    wg.latheZ(l, 0, y, [z0 - 0.002, r0 - c, z0 - 0.002 + c, r0, ...mid, z1 - c, r1, z1, r1 - c, z1, hole], tess, { cap0: true, bevel: [0, 2 + mid.length / 2] });
    wg.bore(l, 0, y, z1, hole, Math.min(0.03, (z1 - z0) * 0.8), tess);
  };
  switch (kind) {
    case 'none':
      return z0;
    case 'crown':
      body('metal', z0 + 0.006, R * 1.16, R * 1.1);
      return z0 + 0.006;
    case 'flash_hider': {
      // four open prongs around the bore
      const L = 0.055 * scale;
      const zb = z0 + L * 0.42;
      body('metal', zb, R * 1.32, R * 1.38);
      const ro = R * 1.4;
      const ri = R * 0.86;
      const n = wg.detail ? 4 : 0;
      for (let i = 0; i < n; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const sec = (z: number, k: number): [number, number, number][] =>
          [[ro, -0.5], [ro * 1.03, 0], [ro, 0.5], [ri, 0.34], [ri, -0.34]].map(([r, da]): [number, number, number] => [Math.cos(a + (da as number)) * (r as number) * k, y + Math.sin(a + (da as number)) * (r as number) * k, z]);
        wg.loft('metal', [sec(zb - 0.001, 1), sec(z0 + L - 0.0015, 1.03), sec(z0 + L, 0.97)], { cap1: true, rows: [false, true], crease: 0.8 });
      }
      if (n === 0) wg.tubeZ('metal', 0, y, zb, z0 + L, d * 1.3, d * 1.35, 12);
      return z0 + L;
    }
    case 'birdcage': {
      const L = 0.055 * scale;
      body('metal', z0 + L, R * 1.34, R * 1.4, [z0 + L * 0.2, R * 1.34, z0 + L * 0.24, R * 1.22, z0 + L * 0.3, R * 1.4], 18);
      if (wg.detail) {
        for (let i = 0; i < 5; i++) {
          const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
          wg.slot('metal', Math.cos(a) * R * 1.4, y + Math.sin(a) * R * 1.4, z0 + L * 0.64, L * 0.5, 0.0042, a - Math.PI / 2);
        }
      }
      return z0 + L;
    }
    case 'cone': {
      const L = 0.07 * scale;
      body('metal', z0 + L, R * 1.3, R * 1.95, [z0 + L * 0.28, R * 1.3, z0 + L * 0.32, R * 1.18], 20, R * 1.45);
      if (wg.detail) wg.pins2('metal', R * 1.24, y, z0 + L * 0.14, 0.005);
      return z0 + L;
    }
    case 'brake_default': {
      // large two-chamber sniper brake
      const L = 0.075 * scale;
      const w = d * 0.95;
      const h = d * 0.75;
      wg.barZ('metal', [-w, y - h, w, y - h, w, y + h, -w, y + h], z0, z0 + L, d * 0.22);
      if (wg.detail) {
        for (const f of [0.3, 0.7]) for (const s of [-1, 1]) wg.slot('metal', s * w, y, z0 + L * f, L * 0.24, d * 0.9, s * (-Math.PI / 2));
        wg.muzzleHole('metal', 0, y, z0 + L, rb * 1.15);
      }
      return z0 + L;
    }
    case 'suppressor': {
      const L = 0.17;
      const sr = Math.max(0.018, d * 1.1);
      const z1 = z0 + L;
      const c = 0.0018;
      if (!wg.detail) {
        wg.latheZ('dark', 0, y, [z0, d * 0.7, z0 + 0.02, sr, z1, sr], 24, { cap0: true, cap1: true });
        return z1;
      }
      // threaded mount, tube with weld grooves, stepped end cap
      wg.latheZ('dark', 0, y, [z0, d * 0.68, z0 + 0.012, d * 0.74, z0 + 0.02, sr - c, z0 + 0.02 + c, sr, z0 + 0.043, sr, z0 + 0.0445, sr - 0.0014, z0 + 0.046, sr, z1 - 0.022, sr, z1 - 0.0205, sr - 0.0014, z1 - 0.019, sr, z1 - c, sr, z1, sr - c, z1, sr * 0.62, z1 - 0.0025, sr * 0.56, z1 - 0.0025, rb], 22, { cap0: true, bevel: [2, 4, 5, 7, 8, 10, 12] });
      wg.bore('dark', 0, y, z1 - 0.0025, rb, 0.05, 14);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        wg.slot('dark', Math.cos(a) * (sr + 0.0002), y + Math.sin(a) * (sr + 0.0002), z0 + 0.032, 0.015, 0.0036, a - Math.PI / 2);
      }
      return z1;
    }
    case 'compensator': {
      const L = 0.06;
      body('metal', z0 + L, R * 1.45, R * 1.5, [z0 + 0.008, R * 1.45, z0 + 0.0095, R * 1.3, z0 + 0.011, R * 1.5], 18);
      if (wg.detail) {
        for (let i = 0; i < 3; i++) for (const a of [Math.PI / 2 - 0.42, Math.PI / 2 + 0.42]) wg.slot('metal', Math.cos(a) * R * 1.5, y + Math.sin(a) * R * 1.5, z0 + 0.02 + i * 0.0135, 0.0095, 0.0045, a - Math.PI / 2);
        for (const s of [-1, 1]) wg.slot('metal', s * R * 1.5, y, z0 + L * 0.7, 0.014, d * 0.45, s * (-Math.PI / 2));
      }
      return z0 + L;
    }
    case 'brake': {
      // wide flat brake: core with three side baffles
      const L = 0.065;
      wg.barZ('metal', [-d * 0.8, y - d * 0.56, d * 0.8, y - d * 0.56, d * 0.8, y + d * 0.56, -d * 0.8, y + d * 0.56], z0, z0 + L, d * 0.2);
      for (const f of [0.26, 0.6, 0.93]) wg.barZ('metal', [-d * 1.5, y - d * 0.5, d * 1.5, y - d * 0.5, d * 1.2, y + d * 0.68, -d * 1.2, y + d * 0.68], z0 + L * f - 0.0045, z0 + L * f + 0.0045, d * 0.14);
      if (wg.detail) wg.muzzleHole('metal', 0, y, z0 + L, rb * 1.15);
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
    wg.pins2('metal', 0.011, railTop + 0.003, z, 0.005);
    return railTop + 0.006;
  }
  const ay = railTop + axisH;
  wg.box('metal', 0, railTop + 0.005, z, 0.022, 0.01, 0.026);
  // slim stem + thin ghost ring: the eye looks THROUGH it, so it must cover as little as possible
  wg.box('metal', 0, (railTop + 0.01 + ay - 0.0085) / 2, z, 0.0042, ay - 0.0085 - railTop - 0.008, 0.004);
  wg.ringZ('metal', 0, ay, z - 0.0018, z + 0.0018, 0.0088, 0.0072, 0.0088, 0.0072, 24);
  if (wg.detail) {
    wg.cylX('metal', 0, railTop + 0.011, z, 0.007, 0.02, 10);
    wg.pins2('metal', 0.011, railTop + 0.005, z, 0.006);
  }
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
  /** Rear lens of the magnified ones: plane that hides the inside of the tube, and its radius. */
  eyepiece?: { z: number; r: number };
  /** Half size of the clear window at reticleZ: the collimated reticle never leaves it. */
  lens: { x: number; y: number };
  /** Viewmodel FOV factor at full ADS (default 0.88). Magnified optics fill more of the view. */
  adsVmZoom?: number;
}

/** Scope the sniper rifles carry when no optic is mounted (not an attachment: it has no id of its own in the content). */
export const FACTORY_SCOPE = 'scope_factory';

/** Mount base on a rail with throw-lever: a low clamp and a NARROW riser (less mass under the window). */
function mountBase(wg: WeaponGeo, z: number, railTop: number, len: number, h: number): void {
  const clampH = Math.min(h, 0.006);
  wg.box('dark', 0, railTop + clampH / 2 - 0.001, z, 0.025, clampH, len);
  if (h > clampH) wg.box('dark', 0, railTop + (clampH + h) / 2 - 0.001, z, 0.013, h - clampH + 0.002, len * 0.8);
  if (wg.detail) {
    wg.box('metal', 0.0145, railTop + clampH * 0.5, z, 0.004, clampH * 0.8, len * 0.5);
    for (const f of [-0.28, 0.28]) wg.pin('metal', -0.0125, railTop + clampH * 0.5 - 0.0005, z + len * f, 0.006, 0.003);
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
      wg.barZ('dark', [-w * 0.36, y0, w * 0.36, y0, w * 0.36, y0 + bodyH * 0.7, w * 0.29, y0 + bodyH, -w * 0.29, y0 + bodyH, -w * 0.36, y0 + bodyH * 0.7], centerZ - 0.018, centerZ + 0.018, 0.001);
      wg.frameZ('dark', 0, axis, lz - 0.004, lz + 0.004, w, h, t, 0.005);
      if (wg.detail) {
        wg.box('metal', 0, y0 + bodyH + 0.0004, centerZ - 0.012, 0.007, 0.0014, 0.006);
        wg.pin('metal', w * 0.36, y0 + bodyH * 0.45, centerZ - 0.004, 0.0048);
        wg.pin('metal', -w * 0.36, y0 + bodyH * 0.45, centerZ + 0.006, 0.0036);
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
      wg.barZ('dark', [-w * 0.31, y0, w * 0.31, y0, w * 0.31, y0 + bodyH * 0.75, w * 0.25, y0 + bodyH, -w * 0.25, y0 + bodyH, -w * 0.31, y0 + bodyH * 0.75], centerZ - 0.026, centerZ + 0.03, 0.0012);
      wg.pins2('metal', w * 0.31, y0 + bodyH * 0.45, centerZ + 0.016, 0.006);
      if (wg.detail) wg.slot('metal', w * 0.31, y0 + bodyH * 0.45, centerZ - 0.006, 0.018, bodyH * 0.4, -Math.PI / 2);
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
        wg.cylX('dark', 0.0225, axis, centerZ - 0.004, 0.0125, 0.008, 12);
        wg.pin('metal', 0.0265, axis, centerZ - 0.004, 0.006);
        wg.pins2('metal', 0.01, railTop + 0.0165, centerZ + 0.018, 0.006);
      }
      wg.disc('glass', 0, axis, z1 - 0.0085, 0.0222, Math.PI);
      wg.disc('glass', 0, axis, z0 + 0.004, 0.017, Math.PI);
      if (wg.detail) wg.quad('ret', 0, axis, z0 + 0.0034, 0.022, 0.022);
      return { axisY: axis, rearZ: z0, eyeRelief: 0.155, reticle: 'chevron', reticleZ: z0 + 0.0034, eyepiece: { z: z0 + 0.0048, r: 0.0171 }, lens: { x: 0.0168, y: 0.0168 }, adsVmZoom: 0.55 };
    }
    case FACTORY_SCOPE: {
      // fixed-power scope of the rifle: slimmer tube, capped turrets
      const axis = railTop + 0.034;
      const zr = centerZ - 0.12;
      const zf = centerZ + 0.135;
      for (const dz of [-0.046, 0.04]) {
        wg.box('dark', 0, railTop + 0.009, centerZ + dz, 0.026, 0.018, 0.022);
        wg.latheZ('dark', 0, axis, [centerZ + dz - 0.0105, 0.013, centerZ + dz - 0.0105, 0.0165, centerZ + dz + 0.0105, 0.0165, centerZ + dz + 0.0105, 0.013], 20, { bevel: [1, 2] });
      }
      wg.latheZ('dark', 0, axis, [zr + 0.006, 0.0165, zr, 0.0165, zr, 0.0195, zr + 0.03, 0.0195, zr + 0.052, 0.0127, zf - 0.066, 0.0127, zf - 0.034, 0.0205, zf, 0.0205, zf, 0.0185, zf - 0.022, 0.0175], wg.detail ? 26 : 14, { bevel: [1, 2, 7, 8] });
      wg.box('dark', 0, axis, centerZ - 0.004, 0.028, 0.028, 0.034);
      wg.cylY('dark', 0, axis + 0.02, centerZ - 0.004, 0.0216, 0.0216, 0.014, 16);
      wg.cylX('dark', 0.02, axis, centerZ - 0.004, 0.0205, 0.013, 16);
      wg.disc('glass', 0, axis, zf - 0.0205, 0.0174, Math.PI);
      wg.disc('glass', 0, axis, zr + 0.0045, 0.0152, Math.PI);
      if (wg.detail) wg.quad('ret', 0, axis, zr + 0.0036, 0.031, 0.031);
      return { axisY: axis, rearZ: zr, eyeRelief: 0.07, reticle: 'scope', reticleZ: zr + 0.0036, eyepiece: { z: zr + 0.0058, r: 0.0154 }, lens: { x: 0.0152, y: 0.0152 }, adsVmZoom: 0.72 };
    }
    case 'optic_precision':
    default: {
      // long variable scope with turrets on a two-ring mount (the HUD draws the picture at full ADS)
      const axis = railTop + 0.04;
      const L = 0.3;
      for (const dz of [-0.055, 0.045]) {
        wg.box('dark', 0, railTop + 0.01, centerZ + dz, 0.028, 0.02, 0.022);
        wg.latheZ('dark', 0, axis, [centerZ + dz - 0.0095, 0.0155, centerZ + dz - 0.0095, 0.0178, centerZ + dz - 0.0083, 0.019, centerZ + dz + 0.0083, 0.019, centerZ + dz + 0.0095, 0.0178, centerZ + dz + 0.0095, 0.0155], 20, { bevel: [1, 3] });
        if (wg.detail) wg.pins2('metal', 0.0145, railTop + 0.012, centerZ + dz, 0.006);
      }
      const zf = centerZ + L / 2 + 0.02;
      const zr = centerZ - 0.14;
      if (wg.detail) {
        // one turned body: rubber-ringed eyepiece, main tube, objective bell with an open sunshade
        wg.latheZ('dark', 0, axis, [zr, 0.0185, zr, 0.0202, zr + 0.0012, 0.0212, zr + 0.021, 0.0212, zr + 0.0225, 0.0198, zr + 0.026, 0.0198, zr + 0.0275, 0.021, zr + 0.036, 0.021, centerZ - 0.082, 0.015, centerZ + 0.068, 0.015, centerZ + 0.106, 0.0245, centerZ + 0.11, 0.025, zf - 0.0014, 0.025, zf, 0.0236, zf, 0.0222, zf - 0.012, 0.0222], 24, { bevel: [1, 3, 5, 12] });
        wg.as(FIN.rubber, () => wg.latheZ('dark', 0, axis, [zr + 0.004, 0.0212, zr + 0.005, 0.0218, zr + 0.016, 0.0218, zr + 0.017, 0.0212], 20));
      } else {
        wg.tubeZ('dark', 0, axis, centerZ - 0.08, centerZ + 0.07, 0.03, 0.03, 22);
        wg.tubeZ('dark', 0, axis, centerZ + 0.07, centerZ + 0.11, 0.03, 0.05, 24);
        wg.tubeZ('dark', 0, axis, centerZ + 0.11, zf, 0.05, 0.05, 24);
        wg.tubeZ('dark', 0, axis, zr, centerZ - 0.08, 0.042, 0.03, 22);
      }
      // turrets: saddle, knurled caps
      wg.box('dark', 0, axis, centerZ - 0.01, 0.033, 0.033, 0.03);
      wg.cylY('dark', 0, axis + 0.024, centerZ - 0.01, 0.026, 0.026, 0.018, 16);
      wg.cylX('dark', 0.024, axis, centerZ - 0.01, 0.026, 0.018, 16);
      if (wg.detail) {
        wg.as(FIN.anod, () => {
          wg.cylY('dark', 0, axis + 0.036, centerZ - 0.01, 0.0235, 0.0225, 0.007, 16);
          wg.cylX('dark', -0.021, axis, centerZ - 0.01, 0.02, 0.012, 14);
        }, { wear: 1.4 });
        wg.pin('metal', 0.0335, axis, centerZ - 0.01, 0.009);
        wg.slot('metal', 0, axis + 0.0397, centerZ - 0.01, 0.012, 0.0024, 0);
        wg.cylZ('metal', 0.0225, axis, centerZ - 0.107, 0.005, 0.005, 0.006, 8);
      }
      wg.disc('glass', 0, axis, zf - 0.0205, 0.0231, Math.PI);
      wg.disc('glass', 0, axis, zr + 0.0045, 0.0172, Math.PI);
      if (wg.detail) wg.quad('ret', 0, axis, zr + 0.0036, 0.035, 0.035);
      return { axisY: axis, rearZ: zr, eyeRelief: 0.07, reticle: 'scope', reticleZ: zr + 0.0036, eyepiece: { z: zr + 0.0058, r: 0.0174 }, lens: { x: 0.0172, y: 0.0172 }, adsVmZoom: 0.74 };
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
      wg.as(FIN.base, () => wg.column('sec', [{ y: bottomY - 0.01, z, w: 0.03, d: 0.032, r: 0.0145 }, { y: bottomY - 0.03, z, w: 0.027, d: 0.029, r: 0.013 }, { y: bottomY - 0.075, z, w: 0.029, d: 0.031, r: 0.014 }, { y: bottomY - 0.1, z, w: 0.031, d: 0.033, r: 0.015 }], 3, 0.0012), { stipple: 1 });
      wg.as(FIN.rubber, () => wg.cylY('dark', 0, bottomY - 0.103, z, 0.03, 0.032, 0.008, 16));
      return { hand: { x: -0.03, y: bottomY - 0.035, z: z - 0.06, rx: -1.35, ry: 0, rz: 0 } };
    }
    case 'grip_angled': {
      // triangular angled grip
      wg.prism('sec', 0, [bottomY, z - 0.05, bottomY, z + 0.035, bottomY - 0.045, z + 0.03], 0.024);
      wg.box('dark', 0, bottomY - 0.004, z - 0.01, 0.024, 0.008, 0.09);
      if (wg.detail) wg.as(FIN.rubber, () => wg.prism('dark', 0, [bottomY - 0.012, z - 0.026, bottomY - 0.01, z + 0.026, bottomY - 0.039, z + 0.024], 0.0255), { stipple: 1 });
      return { hand: { x: -0.045, y: bottomY - 0.03, z: z - 0.065, rx: -0.6, ry: -0.35, rz: 1.1 } };
    }
    case 'grip_ergo':
    default: {
      // ergonomic short grip with hand stop and finger grooves
      wg.box('dark', 0, bottomY - 0.006, z, 0.022, 0.012, 0.05);
      wg.as(FIN.base, () => wg.ellipsoid('sec', 0, bottomY - 0.035, z, 0.03, 0.06, 0.036, 0.2, 12), { stipple: 1 });
      wg.box('sec', 0, bottomY - 0.01, z + 0.03, 0.024, 0.026, 0.01, -0.3, 0, 0);
      if (wg.detail) wg.as(FIN.rubber, () => { for (let i = 0; i < 2; i++) wg.cylX('dark', 0, bottomY - 0.028 - i * 0.02, z + 0.014, 0.008, 0.029, 10); });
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
    wg.as(FIN.rubber, () => wg.sphere('dark', s * 0.014, bottomY - 0.016, z + 0.235, 0.016, 8));
  }
}
