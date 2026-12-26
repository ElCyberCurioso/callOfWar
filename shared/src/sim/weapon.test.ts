import { describe, expect, it } from 'vitest';
import { Btn, SIM_DT } from '../constants/index';
import type { AttachmentDef, WeaponStats } from '../types/content';
import { HANDS, THROW_RELEASE } from './hands';
import { createInputCmd } from './input';
import {
  computeSpreadDeg,
  createWeaponEvents,
  createWeaponRuntime,
  drawFresh,
  heldSlot,
  resolveWeaponStats,
  spreadDirection,
  stepWeapon,
  WEAPON_TUNING,
} from './weapon';
import type { WeaponCtx, WeaponEvents, WeaponFireDef, WeaponRuntime } from './weapon';

const DT_MS = SIM_DT * 1000;

function stats(o: Partial<WeaponStats> = {}): WeaponStats {
  return {
    damage: 30,
    minDamage: 20,
    rangeStart: 20,
    rangeEnd: 40,
    maxRange: 200,
    rpm: 600,
    magSize: 30,
    reserveAmmo: 90,
    reloadMs: 2000,
    reloadEmptyMs: 2500,
    adsMs: 200,
    moveSpeedMult: 0.95,
    adsMoveMult: 0.6,
    switchMs: 500,
    sprintToFireMs: 200,
    recoilVert: 1,
    recoilHoriz: 0.5,
    recoilRecovery: 10,
    hipSpread: 4,
    adsSpread: 0.5,
    adsZoom: 0.85,
    soundRange: 60,
    ...o,
  };
}

function ctxFor(s0: WeaponStats, d0: WeaponFireDef, s1: WeaponStats = stats({ rpm: 400, magSize: 12 }), d1: WeaponFireDef = { fireMode: 'semi' }): WeaponCtx {
  return {
    stats: [s0, s1],
    defs: [d0, d1],
    sprinting: false,
    sliding: false,
    airborne: false,
    stance: 0,
    moving: 0,
    canAct: true,
    infiniteAmmo: false,
    switchSpeedMult: 1,
    adsAllowed: true,
    seed: 42,
  };
}

interface Tally {
  shots: number;
  events: WeaponEvents[];
}

function run(rt: WeaponRuntime, ctx: WeaponCtx, ticks: number, btn: number | ((i: number) => number)): Tally {
  const ev = createWeaponEvents();
  const events: WeaponEvents[] = [];
  let shots = 0;
  for (let i = 0; i < ticks; i++) {
    const b = typeof btn === 'function' ? btn(i) : btn;
    stepWeapon(rt, createInputCmd({ btn: b }), ctx, DT_MS, ev);
    shots += ev.shots.length;
    events.push({ ...ev, shots: ev.shots.slice() });
  }
  return { shots, events };
}

describe('resolveWeaponStats', () => {
  it('multiplies mods, clamps and applies optic zoom', () => {
    const base = stats();
    const att: AttachmentDef[] = [
      { id: 'a', name: 'A', slot: 'barrel', description: '', mods: { rangeEnd: 1.25, adsMs: 1.1, magSize: 1.34 }, unlockWeaponLevel: 0, cost: 1 },
      { id: 'b', name: 'B', slot: 'optic', description: '', mods: { adsMs: 1.05, minDamage: 10 }, opticZoom: 0.5, unlockWeaponLevel: 0, cost: 1 },
    ];
    const r = resolveWeaponStats({ stats: base }, att);
    expect(r.rangeEnd).toBeCloseTo(50, 9);
    expect(r.adsMs).toBeCloseTo(200 * 1.1 * 1.05, 9);
    expect(r.magSize).toBe(40);
    expect(r.minDamage).toBe(30); // acotado a damage
    expect(r.adsZoom).toBe(0.5);
    expect(base.rangeEnd).toBe(40); // no muta el original
  });
});

describe('stepWeapon: fire modes', () => {
  it('600 rpm auto fires 10±1 shots per second at 60 Hz', () => {
    const rt = createWeaponRuntime(stats({ magSize: 100 }), stats());
    const ctx = ctxFor(stats({ magSize: 100 }), { fireMode: 'auto' });
    const t = run(rt, ctx, 60, Btn.FIRE);
    expect(t.shots).toBeGreaterThanOrEqual(9);
    expect(t.shots).toBeLessThanOrEqual(11);
    expect(t.shots).toBe(10);
    // Cadencia media exacta en fuego sostenido con rpm no múltiplo del tick (750 → 12.5/s).
    const rt2 = createWeaponRuntime(stats({ magSize: 1000, rpm: 750 }), stats());
    const t2 = run(rt2, ctxFor(stats({ magSize: 1000, rpm: 750 }), { fireMode: 'auto' }), 600, Btn.FIRE);
    expect(t2.shots).toBeGreaterThanOrEqual(124);
    expect(t2.shots).toBeLessThanOrEqual(126);
  });

  it('semi requires trigger release', () => {
    const st = stats({ rpm: 400 });
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'semi' });
    expect(run(rt, ctx, 60, Btn.FIRE).shots).toBe(1);
    run(rt, ctx, 1, 0);
    // Pulsar/soltar cada 10 ticks (166 ms > 150 ms de cadencia): un disparo por pulsación.
    const t = run(rt, ctx, 60, (i) => (i % 10 < 5 ? Btn.FIRE : 0));
    expect(t.shots).toBe(6);
  });

  it('burst fires exactly burstCount per trigger pull', () => {
    const st = stats({ rpm: 900 });
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'burst', burstCount: 3, burstDelayMs: 250 });
    const t = run(rt, ctx, 60, Btn.FIRE);
    expect(t.shots).toBe(3);
    // Soltar el gatillo a mitad de ráfaga no la corta.
    const rt2 = createWeaponRuntime(st, stats());
    const t2 = run(rt2, ctx, 60, (i) => (i < 1 ? Btn.FIRE : 0));
    expect(t2.shots).toBe(3);
    expect(rt2.ammo[0]).toBe(27);
    // Segunda ráfaga tras soltar y volver a apretar.
    const t3 = run(rt2, ctx, 60, Btn.FIRE);
    expect(t3.shots).toBe(3);
  });

  it('bolt action respects rpm and needs re-press', () => {
    const st = stats({ rpm: 50, magSize: 5 }); // 1200 ms
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'bolt' });
    const t1 = run(rt, ctx, 1, Btn.FIRE);
    expect(t1.shots).toBe(1);
    expect(rt.boltLeftMs).toBeGreaterThan(1000);
    // Repulsar a los 500 ms: no dispara (fuera de la ventana de búfer).
    run(rt, ctx, 29, 0);
    expect(run(rt, ctx, 5, Btn.FIRE).shots).toBe(0);
    run(rt, ctx, 1, 0);
    // A los ~1.2 s vuelve a disparar.
    const t2 = run(rt, ctx, 60, (i) => (i % 2 === 0 ? Btn.FIRE : 0));
    expect(t2.shots).toBe(1);
    const firstShotTick = t2.events.findIndex((e) => e.shots.length > 0);
    expect((36 + firstShotTick) * DT_MS).toBeGreaterThanOrEqual(1200 - DT_MS);
  });

  it('cannot fire while sprinting; sprint-to-fire delay after', () => {
    const st = stats({ sprintToFireMs: 200 });
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    ctx.sprinting = true;
    expect(run(rt, ctx, 30, Btn.FIRE).shots).toBe(0);
    ctx.sprinting = false;
    const t = run(rt, ctx, 30, Btn.FIRE);
    const first = t.events.findIndex((e) => e.shots.length > 0);
    expect(first * DT_MS).toBeGreaterThanOrEqual(200 - 1e-6);
    expect(first * DT_MS).toBeLessThan(200 + DT_MS + 1e-6);
  });
});

describe('stepWeapon: reload / switch / misc', () => {
  it('tactical reload timing and ammo transfer', () => {
    const st = stats();
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    rt.ammo[0] = 10;
    const start = run(rt, ctx, 1, Btn.RELOAD);
    expect(start.events[0]!.reloadStart).toBe(true);
    expect(rt.reloadEmpty).toBe(false);
    expect(rt.reloadTotalMs).toBe(2000);
    const t = run(rt, ctx, 130, 0);
    const doneTick = t.events.findIndex((e) => e.reloadDone);
    expect((doneTick + 2) * DT_MS).toBeCloseTo(2000, 0);
    expect(rt.ammo[0]).toBe(30);
    expect(rt.reserve[0]).toBe(70);
  });

  it('empty reload uses reloadEmptyMs; dry fire triggers auto reload; reserve limits', () => {
    const st = stats();
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'semi' });
    rt.ammo[0] = 0;
    rt.reserve[0] = 12;
    const t = run(rt, ctx, 1, Btn.FIRE);
    expect(t.events[0]!.dryFire).toBe(true);
    expect(t.events[0]!.reloadStart).toBe(true);
    expect(rt.reloadEmpty).toBe(true);
    expect(rt.reloadTotalMs).toBe(2500);
    const t2 = run(rt, ctx, 160, 0);
    expect(t2.events.filter((e) => e.reloadDone).length).toBe(1);
    expect(rt.ammo[0]).toBe(12);
    expect(rt.reserve[0]).toBe(0);
  });

  it('auto weapon emptying while holding fire auto-reloads', () => {
    const st = stats({ magSize: 5 });
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    const t = run(rt, ctx, 60, Btn.FIRE);
    expect(t.shots).toBe(5);
    expect(t.events.some((e) => e.dryFire)).toBe(true);
    expect(t.events.some((e) => e.reloadStart)).toBe(true);
    expect(t.events.some((e) => e.lowAmmo)).toBe(true);
  });

  it('firing (fresh trigger pull) cancels a tactical reload before the ammo is committed', () => {
    const st = stats();
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    rt.ammo[0] = 10;
    run(rt, ctx, 1, Btn.RELOAD);
    run(rt, ctx, 30, 0);
    const t = run(rt, ctx, 1, Btn.FIRE);
    expect(t.events[0]!.reloadCancel).toBe(true);
    expect(t.shots).toBe(1);
    expect(rt.reloadLeftMs).toBe(0);
    expect(rt.ammo[0]).toBe(9);
    expect(rt.reserve[0]).toBe(90);
  });

  it('holding fire does not cancel a reload; empty reload cannot be cancelled by firing', () => {
    const st = stats();
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    rt.ammo[0] = 10;
    expect(run(rt, ctx, 1, Btn.FIRE).shots).toBe(1);
    const r = run(rt, ctx, 1, Btn.RELOAD | Btn.FIRE); // FIRE ya mantenido: sin flanco
    expect(r.events[0]!.reloadStart).toBe(true);
    const t = run(rt, ctx, 30, Btn.FIRE);
    expect(t.shots).toBe(0);
    expect(rt.reloadLeftMs).toBeGreaterThan(0);
    // Recarga vacía: un apretón nuevo no la cancela.
    const rt2 = createWeaponRuntime(st, stats());
    rt2.ammo[0] = 0;
    run(rt2, ctx, 1, Btn.RELOAD);
    const t2 = run(rt2, ctx, 10, (i) => (i % 2 === 0 ? Btn.FIRE : 0));
    expect(t2.shots).toBe(0);
    expect(t2.events.some((e) => e.reloadCancel)).toBe(false);
    expect(rt2.reloadLeftMs).toBeGreaterThan(0);
  });

  it('switch weapons (SWITCH edge, SLOT keys, speed mult) and switching cancels reload', () => {
    const st = stats({ switchMs: 500 });
    const rt = createWeaponRuntime(st, stats({ switchMs: 600, magSize: 12 }));
    const ctx = ctxFor(st, { fireMode: 'auto' }, stats({ switchMs: 600, magSize: 12 }));
    rt.ammo[0] = 3;
    run(rt, ctx, 1, Btn.RELOAD);
    const s = run(rt, ctx, 1, Btn.SWITCH);
    expect(s.events[0]!.switchStart).toBe(true);
    expect(s.events[0]!.reloadCancel).toBe(true);
    expect(rt.switchTo).toBe(1);
    const total = 600 * WEAPON_TUNING.drawFrac + 500 * WEAPON_TUNING.holsterFrac; // guardar una y sacar la otra
    const t = run(rt, ctx, 80, Btn.FIRE);
    const done = t.events.findIndex((e) => e.switchDone);
    expect(Math.abs((done + 2) * DT_MS - total)).toBeLessThanOrEqual(DT_MS);
    expect(rt.active).toBe(1);
    expect(t.events.slice(0, done + 1).every((e) => e.shots.length === 0)).toBe(true);
    // SLOT1 vuelve a la primaria, el doble de rápido con switchSpeedMult 2.
    ctx.switchSpeedMult = 2;
    run(rt, ctx, 1, Btn.SLOT1);
    expect(rt.switchTotalMs).toBe((500 * WEAPON_TUNING.drawFrac + 600 * WEAPON_TUNING.holsterFrac) / 2);
    run(rt, ctx, 40, 0);
    expect(rt.active).toBe(0);
    // SLOT1 estando ya en la primaria no hace nada.
    expect(run(rt, ctx, 1, Btn.SLOT1).events[0]!.switchStart).toBe(false);
  });

  it('un gesto con las manos ocupa el arma, cancela la recarga y suelta en su momento', () => {
    const st = stats();
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    ctx.hands = { lethal: 650, tactical: 0, ability: 0, detonate: false };
    rt.ammo[0] = 3;
    run(rt, ctx, 4, Btn.RELOAD);
    const t = run(rt, ctx, 60, (i) => (i === 0 ? Btn.LETHAL : Btn.FIRE));
    expect(t.events[0]!.handsStart).toBe(HANDS.LETHAL);
    expect(t.events[0]!.reloadCancel).toBe(true);
    const rel = t.events.findIndex((e) => e.handsRelease !== 0);
    expect(Math.abs((rel + 1) * DT_MS - 650 * THROW_RELEASE)).toBeLessThanOrEqual(DT_MS);
    const shot = t.events.findIndex((e) => e.shots.length > 0);
    expect(shot * DT_MS).toBeGreaterThan(650 - DT_MS / 2); // en automático, con el gatillo apretado, en cuanto acaba
    // sin nada que lanzar, la tecla no hace nada
    ctx.hands.lethal = 0;
    expect(run(rt, ctx, 1, Btn.LETHAL).events[0]!.handsStart).toBe(0);
  });

  it('una tecla pulsada con las manos ocupadas se recuerda un momento', () => {
    const st = stats({ switchMs: 200 });
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    ctx.hands = { lethal: 650, tactical: 650, ability: 0, detonate: false };
    run(rt, ctx, 1, Btn.LETHAL);
    run(rt, ctx, 5, Btn.SLOT2); // demasiado pronto: se olvida
    run(rt, ctx, 45, 0);
    expect([rt.busy, rt.switchLeftMs, rt.active]).toEqual([0, 0, 0]);
    run(rt, ctx, 1, Btn.LETHAL);
    run(rt, ctx, 25, 0);
    run(rt, ctx, 1, Btn.SLOT2);
    run(rt, ctx, 20, 0);
    expect(rt.switchTo).toBe(1);
    expect(rt.switchLeftMs).toBeGreaterThan(0);
  });

  it('un arma nueva se saca y se monta; parado antes de la ronda también', () => {
    const st = stats();
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    drawFresh(rt, ctx.stats, 1, st);
    expect(rt.switchTotalMs).toBeGreaterThan(rt.switchSwapMs);
    expect(heldSlot(rt)).toBe(1);
    drawFresh(rt, ctx.stats, 0, null);
    expect(rt.switchTotalMs).toBe(rt.switchSwapMs);
    ctx.canAct = false;
    run(rt, ctx, 10, 0);
    expect(rt.switchLeftMs).toBe(rt.switchTotalMs);
    ctx.frozen = true;
    run(rt, ctx, 90, 0);
    expect([rt.switchLeftMs, rt.switchFresh]).toEqual([0, false]);
  });

  it('ADS progresses by adsMs and is blocked while sprinting', () => {
    const st = stats({ adsMs: 200 });
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    run(rt, ctx, 6, Btn.ADS);
    expect(rt.adsT).toBeCloseTo(0.5, 6);
    run(rt, ctx, 6, Btn.ADS);
    expect(rt.adsT).toBe(1);
    ctx.sprinting = true;
    run(rt, ctx, 20, Btn.ADS);
    expect(rt.adsT).toBe(0);
  });

  it('melee swing with cooldown; inspect starts idle and is cancelled by actions', () => {
    const st = stats();
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    const m = run(rt, ctx, 60, (i) => (i % 6 === 0 ? Btn.MELEE : 0));
    expect(m.events.filter((e) => e.meleeSwing).length).toBe(2); // ticks 0 y 42 (700 ms de cooldown)
    run(rt, ctx, 30, 0);
    const ins = run(rt, ctx, 1, Btn.INSPECT);
    expect(ins.events[0]!.inspectStart).toBe(true);
    expect(rt.inspectLeftMs).toBeGreaterThan(0);
    const c = run(rt, ctx, 1, Btn.ADS);
    expect(c.events[0]!.inspectCancel).toBe(true);
    expect(rt.inspectLeftMs).toBe(0);
  });

  it('infinite ammo does not consume reserve', () => {
    const st = stats();
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'auto' });
    ctx.infiniteAmmo = true;
    rt.ammo[0] = 0;
    rt.reserve[0] = 0;
    run(rt, ctx, 1, Btn.RELOAD);
    run(rt, ctx, 160, 0);
    expect(rt.ammo[0]).toBe(30);
    expect(rt.reserve[0]).toBe(0);
  });
});

describe('spread', () => {
  it('is deterministic and ADS is tighter than hip', () => {
    const a = spreadDirection(0.3, 0.1, 4, 99, 17, 2);
    const b = spreadDirection(0.3, 0.1, 4, 99, 17, 2);
    expect(a).toEqual(b);
    expect(Math.hypot(a.x, a.y, a.z)).toBeCloseTo(1, 12);
    expect(spreadDirection(0.3, 0.1, 4, 99, 18, 2)).not.toEqual(a);
    const center = spreadDirection(0.3, 0.1, 0, 99, 17, 2);
    expect(center.x).toBeCloseTo(Math.sin(0.3) * Math.cos(0.1), 12);

    const st = stats({ hipSpread: 4, adsSpread: 0.5 });
    const hip = computeSpreadDeg(st, 0, 0, 0, false, false);
    const ads = computeSpreadDeg(st, 1, 0, 0, false, false);
    expect(hip).toBe(4);
    expect(ads).toBe(0.5);
    expect(computeSpreadDeg(st, 0, 1, 0, false, false)).toBeGreaterThan(hip);
    expect(computeSpreadDeg(st, 0, 0, 1, false, false)).toBeCloseTo(3.2, 9);
    expect(computeSpreadDeg(st, 0, 0, 2, false, false)).toBeCloseTo(2.4, 9);
    expect(computeSpreadDeg(st, 0, 0, 0, true, false)).toBeCloseTo(7.2, 9);

    const angle = (deg: number): number => {
      let max = 0;
      let sum = 0;
      for (let i = 0; i < 400; i++) {
        const d = spreadDirection(0, 0, deg, 7, i, 0);
        const ang = Math.acos(Math.min(1, d.z)) * (180 / Math.PI);
        max = Math.max(max, ang);
        sum += ang;
      }
      return sum / 400 + max * 0; // media
    };
    const maxAngle = (deg: number): number => {
      let max = 0;
      for (let i = 0; i < 400; i++) max = Math.max(max, Math.acos(Math.min(1, spreadDirection(0, 0, deg, 7, i, 0).z)) * (180 / Math.PI));
      return max;
    };
    expect(angle(ads)).toBeLessThan(angle(hip));
    expect(maxAngle(hip)).toBeLessThanOrEqual(4 + 1e-9);
    expect(maxAngle(hip)).toBeGreaterThan(3.5);
  });

  it('shots carry pellets and monotonic shot indices', () => {
    const st = stats({ rpm: 70, magSize: 6 });
    const rt = createWeaponRuntime(st, stats());
    const ctx = ctxFor(st, { fireMode: 'semi', pellets: 8 });
    const t = run(rt, ctx, 1, Btn.FIRE);
    const shot = t.events[0]!.shots[0]!;
    expect(shot.pellets.length).toBe(8);
    expect(shot.shotIndex).toBe(0);
    expect(rt.shotIndex).toBe(1);
    expect(rt.ammo[0]).toBe(5);
    // Mismo estado + mismo input → mismas direcciones.
    const rt2 = createWeaponRuntime(st, stats());
    const t2 = run(rt2, ctx, 1, Btn.FIRE);
    expect(t2.events[0]!.shots[0]!.pellets).toEqual(shot.pellets);
  });
});
