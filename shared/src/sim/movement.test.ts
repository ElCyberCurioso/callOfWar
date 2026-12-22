import { describe, expect, it } from 'vitest';
import { Btn, PLAYER_HEIGHT_CROUCH, PLAYER_HEIGHT_PRONE, PLAYER_HEIGHT_STAND, PLAYER_RADIUS, SIM_DT } from '../constants/index';
import type { MapBox } from '../types/map';
import { CollisionWorld } from './collision';
import { createInputCmd } from './input';
import type { InputCmd } from './input';
import {
  createMoveEvents,
  createMoveState,
  defaultMoveParams,
  eyeHeight,
  isOutOfBounds,
  stepMove,
} from './movement';
import type { MoveEvents, MoveParams, MoveState } from './movement';
import { createRng, rngInt, rngNext } from './rng';

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<MapBox> = {}): MapBox {
  return { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, material: 'm', surface: 'concrete', ...extra };
}

const FLOOR = box(-60, -1, -60, 60, 0, 60);

function hspeed(s: MoveState): number {
  return Math.hypot(s.vel.x, s.vel.z);
}

interface RunResult {
  events: MoveEvents[];
}

/** Ejecuta `ticks` pasos con un comando (o función de comando por tick). Devuelve los eventos (copias). */
function run(
  s: MoveState,
  world: CollisionWorld,
  ticks: number,
  cmd: Partial<InputCmd> | ((i: number) => Partial<InputCmd>),
  params: MoveParams = defaultMoveParams(),
): RunResult {
  const events: MoveEvents[] = [];
  const ev = createMoveEvents();
  for (let i = 0; i < ticks; i++) {
    const c = createInputCmd({ yaw: s.yaw, ...(typeof cmd === 'function' ? cmd(i) : cmd) });
    stepMove(s, c, params, world, SIM_DT, ev);
    events.push({ ...ev });
  }
  return { events };
}

describe('movement: speeds', () => {
  const world = new CollisionWorld([FLOOR]);

  it('reaches run speed quickly and stops quickly', () => {
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 8, { fwd: 1 }); // ~0.133 s
    expect(hspeed(s)).toBeCloseTo(5.2, 3);
    run(s, world, 52, { fwd: 1 });
    expect(hspeed(s)).toBeCloseTo(5.2, 6);
    expect(s.vel.z).toBeCloseTo(5.2, 6);
    expect(s.onGround).toBe(true);
    expect(s.pos.y).toBe(0);
    run(s, world, 7, {}); // ~0.117 s
    expect(hspeed(s)).toBe(0);
  });

  it('reaches sprint speed; strafe and backwards do not sprint', () => {
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 60, { fwd: 1, btn: Btn.SPRINT });
    expect(s.sprinting).toBe(true);
    expect(hspeed(s)).toBeCloseTo(5.2 * 1.45, 6);
    const s2 = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s2, world, 30, { str: 1, btn: Btn.SPRINT });
    expect(s2.sprinting).toBe(false);
    expect(hspeed(s2)).toBeCloseTo(5.2, 6);
    expect(s2.vel.x).toBeGreaterThan(0); // derecha = +X con yaw 0
  });

  it('ADS blocks sprint and adsMult/weaponMult scale speed', () => {
    const p = defaultMoveParams();
    p.adsMult = 0.5;
    p.weaponMult = 0.9;
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 60, { fwd: 1, btn: Btn.SPRINT | Btn.ADS }, p);
    expect(s.sprinting).toBe(false);
    expect(hspeed(s)).toBeCloseTo(5.2 * 0.5 * 0.9, 6);
  });

  it('stamina depletes after ~5 s of sprint and regenerates', () => {
    const s = createMoveState({ x: -50, y: 0, z: -50 }, Math.PI / 4);
    let stopTick = -1;
    for (let i = 0; i < 400; i++) {
      run(s, world, 1, { fwd: 1, btn: Btn.SPRINT });
      if (!s.sprinting && stopTick < 0 && i > 10) {
        stopTick = i;
        break;
      }
    }
    expect(stopTick * SIM_DT).toBeGreaterThan(4.8);
    expect(stopTick * SIM_DT).toBeLessThan(5.2);
    expect(s.stamina).toBe(0);
    // No vuelve a esprintar hasta recuperar un mínimo.
    run(s, world, 10, { fwd: 1, btn: Btn.SPRINT });
    expect(s.sprinting).toBe(false);
    run(s, world, 240, {});
    expect(s.stamina).toBeGreaterThan(0.9);
    run(s, world, 2, { fwd: 1, btn: Btn.SPRINT });
    expect(s.sprinting).toBe(true);
  });

  it('jump apex is ~1.0 m and lands with events', () => {
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    let maxY = 0;
    let jumped = 0;
    let landed: MoveEvents | null = null;
    for (let i = 0; i < 90; i++) {
      const { events } = run(s, world, 1, { btn: i < 2 ? Btn.JUMP : 0 });
      const e = events[0]!;
      if (e.jumped) jumped++;
      if (e.landed) landed = e;
      maxY = Math.max(maxY, s.pos.y);
    }
    expect(jumped).toBe(1);
    expect(maxY).toBeGreaterThan(0.97);
    expect(maxY).toBeLessThan(1.02);
    expect(landed).not.toBeNull();
    expect(landed!.fallSpeed).toBeGreaterThan(5);
    expect(s.onGround).toBe(true);
    expect(s.pos.y).toBeCloseTo(0, 9);
  });

  it('emits footsteps every ~2.2 m', () => {
    const s = createMoveState({ x: 0, y: 0, z: -40 }, 0);
    const { events } = run(s, world, 120, { fwd: 1 });
    const steps = events.filter((e) => e.footstep !== null).length;
    const dist = s.pos.z + 40;
    expect(steps).toBe(Math.floor(dist / 2.2));
    expect(events.find((e) => e.footstep)!.footstep).toBe('concrete');
  });
});

describe('movement: collision', () => {
  it('walls block at sprint, including diagonal into a corner', () => {
    const world = new CollisionWorld([FLOOR, box(5, 0, -10, 5.3, 3, 10), box(-10, 0, 5, 10, 3, 5.3)]);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, Math.PI / 4);
    for (let i = 0; i < 240; i++) {
      run(s, world, 1, { fwd: 1, btn: Btn.SPRINT });
      expect(s.pos.x).toBeLessThanOrEqual(5 - PLAYER_RADIUS + 1e-6);
      expect(s.pos.z).toBeLessThanOrEqual(5 - PLAYER_RADIUS + 1e-6);
    }
    expect(s.pos.x).toBeCloseTo(5 - PLAYER_RADIUS, 4);
    expect(s.pos.z).toBeCloseTo(5 - PLAYER_RADIUS, 4);
  });

  it('slides along a wall when moving diagonally into it', () => {
    const world = new CollisionWorld([FLOOR, box(-20, 0, 3, 20, 3, 3.2)]);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, Math.PI / 4);
    run(s, world, 120, { fwd: 1 });
    expect(s.pos.z).toBeCloseTo(3 - PLAYER_RADIUS, 4);
    expect(s.pos.x).toBeGreaterThan(5);
  });

  it('does not tunnel through a thin wall at extreme speed or a thin floor when falling fast', () => {
    const world = new CollisionWorld([FLOOR, box(-5, 0, 2, 5, 3, 2.05), box(-5, 5, 10, 5, 5.05, 20)]);
    const p = defaultMoveParams();
    p.speedMult = 20; // ~150 m/s
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 30, { fwd: 1, btn: Btn.SPRINT }, p);
    expect(s.pos.z).toBeLessThanOrEqual(2 - PLAYER_RADIUS + 1e-6);
    const f = createMoveState({ x: 0, y: 30, z: 15 }, 0);
    f.onGround = false;
    f.vel.y = -40;
    run(f, world, 120, {});
    expect(f.pos.y).toBeCloseTo(5.05, 6);
    expect(f.onGround).toBe(true);
  });

  it('climbs stairs of 0.3 m steps and walks back down snapped to the steps', () => {
    const boxes: MapBox[] = [FLOOR];
    for (let k = 0; k < 5; k++) boxes.push(box(-2, 0, 2 + 0.4 * k, 2, 0.3 * (k + 1), 2 + 0.4 * (k + 1)));
    boxes.push(box(-2, 0, 4, 2, 1.5, 20)); // rellano
    const world = new CollisionWorld(boxes);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 120, { fwd: 1 });
    expect(s.pos.y).toBeCloseTo(1.5, 6);
    expect(s.pos.z).toBeGreaterThan(5);
    expect(s.onGround).toBe(true);
    // Bajar: nunca en el aire más que un instante.
    let airborneTicks = 0;
    run(s, world, 1, { fwd: 0 });
    for (let i = 0; i < 120; i++) {
      run(s, world, 1, { yaw: Math.PI, fwd: 1 });
      if (!s.onGround) airborneTicks++;
    }
    expect(s.pos.y).toBeCloseTo(0, 6);
    expect(airborneTicks).toBe(0);
  });

  it('does not step onto a 0.6 m ledge (needs mantle)', () => {
    const world = new CollisionWorld([FLOOR, box(-2, 0, 2, 2, 0.6, 4)]);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 60, { fwd: 1 });
    expect(s.pos.y).toBe(0);
    expect(s.pos.z).toBeCloseTo(2 - PLAYER_RADIUS, 6);
  });
});

describe('movement: mantle', () => {
  it('mantles onto a 1.0 m crate', () => {
    const world = new CollisionWorld([FLOOR, box(-1, 0, 1.5, 1, 1, 2.5)]);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 30, { fwd: 1 });
    expect(s.pos.z).toBeCloseTo(1.5 - PLAYER_RADIUS, 6);
    const { events } = run(s, world, 1, { fwd: 1, btn: Btn.JUMP });
    expect(events[0]!.mantleStart).toBe(true);
    expect(events[0]!.jumped).toBe(false);
    const r2 = run(s, world, 40, { fwd: 1, btn: Btn.JUMP });
    expect(r2.events.some((e) => e.mantleEnd)).toBe(true);
    expect(s.pos.y).toBeCloseTo(1, 6);
    expect(s.pos.z).toBeGreaterThan(1.5);
    expect(s.onGround).toBe(true);
  });

  it('cannot mantle a 2 m wall (jumps instead and stays in front)', () => {
    const world = new CollisionWorld([FLOOR, box(-1, 0, 1.5, 1, 2, 2.5)]);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 30, { fwd: 1 });
    const { events } = run(s, world, 90, { fwd: 1, btn: Btn.JUMP });
    expect(events.some((e) => e.mantleStart)).toBe(false);
    expect(events[0]!.jumped).toBe(true);
    expect(s.pos.y).toBeCloseTo(0, 6);
    expect(s.pos.z).toBeLessThanOrEqual(1.5 - PLAYER_RADIUS + 1e-6);
  });

  it('cannot mantle when there is no headroom above the crate', () => {
    const world = new CollisionWorld([FLOOR, box(-1, 0, 1.5, 1, 1, 2.5), box(-3, 2, -3, 3, 2.5, 3)]);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 30, { fwd: 1 });
    const { events } = run(s, world, 1, { fwd: 1, btn: Btn.JUMP });
    expect(events[0]!.mantleStart).toBe(false);
  });
});

describe('movement: stances', () => {
  it('crouches under a 1.4 m ceiling and then cannot stand', () => {
    const world = new CollisionWorld([FLOOR, box(-3, 1.4, 3, 3, 1.6, 6)]);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 60, { fwd: 1 });
    expect(s.pos.z).toBeCloseTo(3 - PLAYER_RADIUS, 6); // de pie no cabe
    run(s, world, 30, { btn: Btn.CROUCH });
    expect(s.stance).toBe(1);
    expect(s.height).toBeCloseTo(PLAYER_HEIGHT_CROUCH, 9);
    expect(eyeHeight(s)).toBeCloseTo(1.05, 9);
    run(s, world, 60, { fwd: 1, btn: Btn.CROUCH });
    expect(s.pos.z).toBeGreaterThan(4);
    expect(s.pos.z).toBeLessThan(6);
    // Suelta agachar: no puede levantarse.
    run(s, world, 30, {});
    expect(s.stance).toBe(1);
    expect(s.height).toBeCloseTo(PLAYER_HEIGHT_CROUCH, 9);
    // Sprint tampoco lo levanta aquí.
    run(s, world, 5, { fwd: 1, btn: Btn.SPRINT });
    expect(s.height).toBeLessThanOrEqual(1.4);
    // Sale de debajo y se levanta solo.
    run(s, world, 120, { fwd: 1 });
    expect(s.pos.z).toBeGreaterThan(6.4);
    expect(s.stance).toBe(0);
    run(s, world, 30, {});
    expect(s.height).toBeCloseTo(PLAYER_HEIGHT_STAND, 9);
  });

  it('prone: lower hull, slow speed, jump goes prone → crouch → stand', () => {
    const world = new CollisionWorld([FLOOR]);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 40, { btn: Btn.PRONE });
    expect(s.stance).toBe(2);
    expect(s.height).toBeCloseTo(PLAYER_HEIGHT_PRONE, 9);
    run(s, world, 60, { fwd: 1, btn: Btn.PRONE });
    expect(hspeed(s)).toBeCloseTo(5.2 * 0.22, 6);
    // Saltar estando tumbado (aunque PRONE siga mantenido): pasa a agachado, no salta.
    const r = run(s, world, 1, { btn: Btn.PRONE | Btn.JUMP });
    expect(r.events[0]!.jumped).toBe(false);
    run(s, world, 30, { btn: Btn.PRONE });
    expect(s.stance).toBe(1);
    run(s, world, 1, { btn: Btn.PRONE });
    const r2 = run(s, world, 1, { btn: Btn.PRONE | Btn.JUMP });
    expect(r2.events[0]!.jumped).toBe(false);
    run(s, world, 30, { btn: Btn.PRONE });
    expect(s.stance).toBe(0);
    expect(s.height).toBeCloseTo(PLAYER_HEIGHT_STAND, 9);
    // Un nuevo flanco de PRONE vuelve a tumbarlo.
    run(s, world, 1, {});
    run(s, world, 40, { btn: Btn.PRONE });
    expect(s.stance).toBe(2);
  });

  it('sprint input stands up from crouch', () => {
    const world = new CollisionWorld([FLOOR]);
    const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
    run(s, world, 30, { btn: Btn.CROUCH });
    expect(s.stance).toBe(1);
    run(s, world, 30, { fwd: 1, btn: Btn.CROUCH | Btn.SPRINT });
    expect(s.stance).toBe(0);
    expect(s.sprinting).toBe(true);
  });

  it('slide: boost on entry, decays, ends crouched', () => {
    const world = new CollisionWorld([FLOOR]);
    const s = createMoveState({ x: 0, y: 0, z: -40 }, 0);
    run(s, world, 60, { fwd: 1, btn: Btn.SPRINT });
    const sprintSpeed = hspeed(s);
    expect(sprintSpeed).toBeCloseTo(7.54, 2);
    const r = run(s, world, 1, { fwd: 1, btn: Btn.SPRINT | Btn.CROUCH });
    expect(r.events[0]!.slideStart).toBe(true);
    expect(s.slideTime).toBeGreaterThan(0);
    expect(hspeed(s)).toBeGreaterThan(sprintSpeed * 1.3);
    const r2 = run(s, world, 50, { fwd: 1, btn: Btn.SPRINT | Btn.CROUCH });
    expect(r2.events.some((e) => e.slideEnd)).toBe(true);
    expect(s.slideTime).toBe(0);
    expect(s.stance).toBe(1);
    expect(s.sprinting).toBe(false);
    run(s, world, 20, { fwd: 1, btn: Btn.SPRINT | Btn.CROUCH });
    expect(hspeed(s)).toBeCloseTo(5.2 * 0.55, 3);
  });
});

describe('movement: misc', () => {
  it('isOutOfBounds', () => {
    const b = { min: { x: -10, y: -5, z: -10 }, max: { x: 10, y: 50, z: 10 } };
    expect(isOutOfBounds({ x: 0, y: 0, z: 0 }, b)).toBe(false);
    expect(isOutOfBounds({ x: 11, y: 0, z: 0 }, b)).toBe(true);
    expect(isOutOfBounds({ x: 0, y: -6, z: 0 }, b)).toBe(true);
  });

  it('is deterministic (same inputs → identical state)', () => {
    const boxes: MapBox[] = [FLOOR, box(3, 0, 3, 4, 1, 4), box(-6, 0, -2, -5.8, 3, 8)];
    for (let k = 0; k < 4; k++) boxes.push(box(-2, 0, -6 - 0.4 * k, 2, 0.3 * (k + 1), -6 - 0.4 * (k + 1)));
    const simulate = (): string => {
      const world = new CollisionWorld(boxes);
      const s = createMoveState({ x: 0, y: 0, z: 0 }, 0);
      const rng = createRng(1234);
      const buttons = [0, Btn.SPRINT, Btn.JUMP, Btn.CROUCH, Btn.PRONE, Btn.ADS, Btn.SPRINT | Btn.CROUCH];
      let cur = 0;
      let yaw = 0;
      const trace: number[] = [];
      for (let i = 0; i < 1500; i++) {
        if (i % 20 === 0) cur = buttons[rngInt(rng, 0, buttons.length - 1)]!;
        yaw += (rngNext(rng) - 0.5) * 0.2;
        const c = createInputCmd({ seq: i, fwd: rngNext(rng) * 2 - 1, str: rngNext(rng) * 2 - 1, yaw, btn: cur });
        stepMove(s, c, defaultMoveParams(), world, SIM_DT);
        trace.push(s.pos.x, s.pos.y, s.pos.z);
      }
      return JSON.stringify({ s, trace });
    };
    const a = simulate();
    const b = simulate();
    expect(a).toBe(b);
    expect(JSON.parse(a).s.pos).toBeDefined();
  });
});
