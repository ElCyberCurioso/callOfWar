import type { AABB, Vec3 } from '../types/math';
import type { SurfaceType } from '../types/map';
import {
  Btn,
  EYE_HEIGHT_CROUCH,
  EYE_HEIGHT_PRONE,
  EYE_HEIGHT_STAND,
  MANTLE_MAX_HEIGHT,
  PLAYER_HEIGHT_CROUCH,
  PLAYER_HEIGHT_PRONE,
  PLAYER_HEIGHT_STAND,
  PLAYER_RADIUS,
  STEP_HEIGHT,
} from '../constants/index';
import { createRayHit } from './collision';
import type { CollisionWorld } from './collision';
import type { InputCmd } from './input';
import { angleDiff, approach, smoothstep01 } from './vec';

/**
 * Controlador de personaje FPS determinista (casco AABB, colisión por ejes con barrido, escalones,
 * agacharse/tumbarse, sprint con resistencia, deslizamiento, encaramarse).
 * Solo depende de: estado + InputCmd + MoveParams + CollisionWorld + dt. Sin aleatoriedad.
 */

/** 0 = de pie, 1 = agachado, 2 = tumbado. */
export type Stance = 0 | 1 | 2;
export const STANCE_STAND: Stance = 0;
export const STANCE_CROUCH: Stance = 1;
export const STANCE_PRONE: Stance = 2;

/** Altura nominal del casco por postura. */
export function stanceHeight(stance: Stance): number {
  return stance === 0 ? PLAYER_HEIGHT_STAND : stance === 1 ? PLAYER_HEIGHT_CROUCH : PLAYER_HEIGHT_PRONE;
}

/** Altura de ojos sobre los pies para una altura de casco dada (interpolación lineal por tramos). */
export function eyeHeightForHull(h: number): number {
  if (h >= PLAYER_HEIGHT_CROUCH) {
    let t = (h - PLAYER_HEIGHT_CROUCH) / (PLAYER_HEIGHT_STAND - PLAYER_HEIGHT_CROUCH);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return EYE_HEIGHT_CROUCH + (EYE_HEIGHT_STAND - EYE_HEIGHT_CROUCH) * t;
  }
  let t = (h - PLAYER_HEIGHT_PRONE) / (PLAYER_HEIGHT_CROUCH - PLAYER_HEIGHT_PRONE);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return EYE_HEIGHT_PRONE + (EYE_HEIGHT_CROUCH - EYE_HEIGHT_PRONE) * t;
}

/** Altura de ojos (relativa a los pies) del estado actual. */
export function eyeHeight(state: { height: number }): number {
  return eyeHeightForHull(state.height);
}

/** Posición mundial de los ojos. */
export function eyePos(state: { pos: Vec3; height: number }, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
  out.x = state.pos.x;
  out.y = state.pos.y + eyeHeightForHull(state.height);
  out.z = state.pos.z;
  return out;
}

/** Fuera de los límites jugables: fuera en X/Z o por debajo de bounds.min.y. */
export function isOutOfBounds(pos: Vec3, bounds: AABB): boolean {
  return (
    pos.x < bounds.min.x || pos.x > bounds.max.x || pos.z < bounds.min.z || pos.z > bounds.max.z || pos.y < bounds.min.y
  );
}

export interface MoveState {
  /** Posición de los PIES (centro XZ del casco). */
  pos: Vec3;
  /** Velocidad (m/s). */
  vel: Vec3;
  yaw: number;
  pitch: number;
  /** Postura lógica actual (la altura `height` transiciona hacia ella). */
  stance: Stance;
  /** Altura actual del casco (m). */
  height: number;
  onGround: boolean;
  sprinting: boolean;
  /** 0..1 */
  stamina: number;
  /** Segundos hasta que empiece a regenerar resistencia. */
  staminaDelay: number;
  /** Segundos restantes de deslizamiento (>0 = deslizando). */
  slideTime: number;
  /** Velocidad horizontal al inicio del deslizamiento (ya con el impulso). */
  slideSpeed0: number;
  slideCooldown: number;
  /** Segundos restantes de encaramado (>0 = encaramándose; sin colisión). */
  mantleTime: number;
  mantleDuration: number;
  mantleFrom: Vec3;
  mantleTo: Vec3;
  jumpCooldown: number;
  /** Botones del paso anterior (para flancos). */
  prevBtn: number;
  /** Distancia acumulada para la siguiente pisada. */
  stepAccum: number;
  /** Tiempo en el aire (s). */
  airTime: number;
  lastSurface: SurfaceType;
  /** Altura de los pies la última vez que estuvo en el suelo (límite de encaramado en el aire). */
  groundY: number;
  /** Tope de postura forzado (-1 = ninguno; 0 = de pie; 1 = agachado) por sprint/salto hasta que los botones coincidan. */
  stanceOverride: number;
}

export interface MoveParams {
  /** Velocidad de carrera base (m/s). */
  baseSpeed: number;
  sprintMult: number;
  crouchMult: number;
  proneMult: number;
  /** Multiplicador por apuntado (lo calcula el llamador cada paso, p.ej. lerp(1, adsMoveMult, adsT)). */
  adsMult: number;
  /** WeaponStats.moveSpeedMult del arma activa. */
  weaponMult: number;
  /** Ventajas (PerkEffects). */
  perkMoveMult: number;
  perkSprintDurationMult: number;
  perkMantleSpeedMult: number;
  perkStanceSpeedMult: number;
  /** Reglas (RulesConfig.speedMult / gravityMult). */
  speedMult: number;
  gravityMult: number;
  /** Aceleración en suelo: alcanza la velocidad deseada en 1/groundAccel s. */
  groundAccel: number;
  /** Frenada en suelo: para desde baseSpeed en 1/groundFriction s. */
  groundFriction: number;
  /** Control aéreo (aceleración = airAccel × velocidad deseada, solo añade hasta la deseada). */
  airAccel: number;
  /** Gravedad base (m/s²), se multiplica por gravityMult. */
  gravity: number;
  /** Altura del salto con gravedad base (m). */
  jumpHeight: number;
  jumpCooldown: number;
  maxFallSpeed: number;
  /** Duración del sprint con resistencia completa (s). */
  sprintDuration: number;
  staminaRegenPerSec: number;
  staminaRegenDelay: number;
  /** Resistencia mínima para EMPEZAR a esprintar. */
  sprintMinStamina: number;
  /** Impulso de deslizamiento sobre la velocidad de entrada. */
  slideBoost: number;
  slideDuration: number;
  slideCooldown: number;
  /** Fracción de la velocidad de carrera necesaria para iniciar deslizamiento. */
  slideMinSpeedFrac: number;
  /** Giro máximo durante el deslizamiento (rad/s). */
  slideSteerRate: number;
  /** Velocidad de cambio de altura del casco (m/s). */
  stanceSpeed: number;
  mantleDuration: number;
  /** Distancia máxima delante del casco para detectar un obstáculo encaramable (m). */
  mantleReach: number;
  /** Metros recorridos entre pisadas (de pie, corriendo). */
  footstepStride: number;
  /** false = congelado (pre-partida): sin input de movimiento. */
  canMove: boolean;
  canSprint: boolean;
  canJump: boolean;
  /** Mantener FIRE corta el sprint. */
  fireStopsSprint: boolean;
}

export function defaultMoveParams(): MoveParams {
  return {
    baseSpeed: 5.2,
    sprintMult: 1.45,
    crouchMult: 0.55,
    proneMult: 0.22,
    adsMult: 1,
    weaponMult: 1,
    perkMoveMult: 1,
    perkSprintDurationMult: 1,
    perkMantleSpeedMult: 1,
    perkStanceSpeedMult: 1,
    speedMult: 1,
    gravityMult: 1,
    groundAccel: 1 / 0.12,
    groundFriction: 1 / 0.1,
    airAccel: 2,
    gravity: 20,
    jumpHeight: 1.0,
    jumpCooldown: 0.3,
    maxFallSpeed: 40,
    sprintDuration: 5,
    staminaRegenPerSec: 0.4,
    staminaRegenDelay: 0.6,
    sprintMinStamina: 0.15,
    slideBoost: 1.35,
    slideDuration: 0.7,
    slideCooldown: 1.0,
    slideMinSpeedFrac: 0.8,
    slideSteerRate: 1.2,
    stanceSpeed: 3.0,
    mantleDuration: 0.45,
    mantleReach: 0.7,
    footstepStride: 2.2,
    canMove: true,
    canSprint: true,
    canJump: true,
    fireStopsSprint: true,
  };
}

export interface MoveEvents {
  jumped: boolean;
  landed: boolean;
  /** Velocidad de caída (m/s, positiva) en el aterrizaje; 0 si no aterrizó. */
  fallSpeed: number;
  slideStart: boolean;
  slideEnd: boolean;
  mantleStart: boolean;
  mantleEnd: boolean;
  stanceChanged: boolean;
  /** Superficie de la pisada emitida este paso, o null. */
  footstep: SurfaceType | null;
  /** 0..1 (sprint 1, carrera 0.7, agachado 0.3, tumbado 0.12). */
  footstepLoudness: number;
}

export function createMoveEvents(): MoveEvents {
  return {
    jumped: false,
    landed: false,
    fallSpeed: 0,
    slideStart: false,
    slideEnd: false,
    mantleStart: false,
    mantleEnd: false,
    stanceChanged: false,
    footstep: null,
    footstepLoudness: 0,
  };
}

function resetMoveEvents(ev: MoveEvents): void {
  ev.jumped = false;
  ev.landed = false;
  ev.fallSpeed = 0;
  ev.slideStart = false;
  ev.slideEnd = false;
  ev.mantleStart = false;
  ev.mantleEnd = false;
  ev.stanceChanged = false;
  ev.footstep = null;
  ev.footstepLoudness = 0;
}

export function createMoveState(pos: Vec3, yaw = 0): MoveState {
  return {
    pos: { x: pos.x, y: pos.y, z: pos.z },
    vel: { x: 0, y: 0, z: 0 },
    yaw,
    pitch: 0,
    stance: 0,
    height: PLAYER_HEIGHT_STAND,
    onGround: true,
    sprinting: false,
    stamina: 1,
    staminaDelay: 0,
    slideTime: 0,
    slideSpeed0: 0,
    slideCooldown: 0,
    mantleTime: 0,
    mantleDuration: 0,
    mantleFrom: { x: pos.x, y: pos.y, z: pos.z },
    mantleTo: { x: pos.x, y: pos.y, z: pos.z },
    jumpCooldown: 0,
    prevBtn: 0,
    stepAccum: 0,
    airTime: 0,
    lastSurface: 'concrete',
    groundY: pos.y,
    stanceOverride: -1,
  };
}

export function isSliding(s: MoveState): boolean {
  return s.slideTime > 0;
}

export function isMantling(s: MoveState): boolean {
  return s.mantleTime > 0;
}

/** AABB del casco actual. */
export function moveHull(s: MoveState, outMin: Vec3, outMax: Vec3): void {
  outMin.x = s.pos.x - PLAYER_RADIUS;
  outMin.y = s.pos.y;
  outMin.z = s.pos.z - PLAYER_RADIUS;
  outMax.x = s.pos.x + PLAYER_RADIUS;
  outMax.y = s.pos.y + s.height;
  outMax.z = s.pos.z + PLAYER_RADIUS;
}

/** Metros entre dos pisadas según la marcha. */
export function stepLength(base: number, sprinting: boolean, stance: number): number {
  return base * (sprinting ? 1.2 : stance === 0 ? 1 : stance === 1 ? 0.75 : 0.5);
}

/** Velocidad vertical inicial del salto (con gravedad base: gravityMult < 1 → saltos más altos). */
export function jumpVelocity(p: MoveParams): number {
  return Math.sqrt(2 * p.gravity * p.jumpHeight);
}

// ---------------------------------------------------------------- internos

const R = PLAYER_RADIUS;
/** Desplazamiento máximo por subpaso (m). */
const MAX_SUBSTEP = 0.2;
const MAX_SUBSTEPS = 16;
/** Fracción del encaramado dedicada a subir (el resto avanza). */
const MANTLE_RISE_FRAC = 0.55;

const _hit = createRayHit();
const _o: Vec3 = { x: 0, y: 0, z: 0 };
const _d: Vec3 = { x: 0, y: 0, z: 0 };
const _min: Vec3 = { x: 0, y: 0, z: 0 };
const _max: Vec3 = { x: 0, y: 0, z: 0 };

function setBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  _min.x = x0;
  _min.y = y0;
  _min.z = z0;
  _max.x = x1;
  _max.y = y1;
  _max.z = z1;
}

function setHull(x: number, y: number, z: number, h: number): void {
  setBox(x - R, y, z - R, x + R, y + h, z + R);
}

/**
 * Avanza el controlador un paso `dt` (s). Muta `state`. Devuelve los eventos del paso
 * (reutiliza `out` si se pasa).
 */
export function stepMove(
  s: MoveState,
  cmd: InputCmd,
  p: MoveParams,
  world: CollisionWorld,
  dt: number,
  out: MoveEvents = createMoveEvents(),
): MoveEvents {
  const ev = out;
  resetMoveEvents(ev);
  const btn = cmd.btn | 0;
  const pressedBtn = btn & ~(s.prevBtn | 0);
  s.prevBtn = btn;
  s.yaw = cmd.yaw;
  s.pitch = cmd.pitch;
  if (!(dt > 0)) return ev;

  if (s.jumpCooldown > 0) s.jumpCooldown = Math.max(0, s.jumpCooldown - dt);
  if (s.slideCooldown > 0) s.slideCooldown = Math.max(0, s.slideCooldown - dt);

  if (s.mantleTime > 0) {
    s.sprinting = false;
    stepMantle(s, p, dt, ev);
    updateStamina(s, p, dt);
    return ev;
  }

  const canMove = p.canMove;
  const fwdIn = canMove ? cmd.fwd : 0;
  const strIn = canMove ? cmd.str : 0;
  const sinY = Math.sin(s.yaw);
  const cosY = Math.cos(s.yaw);
  // wish = fwd*forward + str*right; forward=(sin,0,cos), right=(cos,0,-sin)
  const wishX = sinY * fwdIn + cosY * strIn;
  const wishZ = cosY * fwdIn - sinY * strIn;
  const wishLen = Math.sqrt(wishX * wishX + wishZ * wishZ);
  const wishMag = wishLen > 1 ? 1 : wishLen;
  const hSpeed = Math.sqrt(s.vel.x * s.vel.x + s.vel.z * s.vel.z);
  const runSpeed = p.baseSpeed * p.speedMult * p.weaponMult * p.perkMoveMult;

  // 1) Inicio de deslizamiento: flanco de CROUCH mientras se esprinta en el suelo.
  if (
    (pressedBtn & Btn.CROUCH) !== 0 &&
    (btn & Btn.PRONE) === 0 &&
    canMove &&
    s.sprinting &&
    s.onGround &&
    s.slideTime <= 0 &&
    s.slideCooldown <= 0 &&
    hSpeed >= p.slideMinSpeedFrac * runSpeed
  ) {
    startSlide(s, p, hSpeed, ev);
  }

  // 2) Topes de postura por flancos.
  if ((pressedBtn & (Btn.CROUCH | Btn.PRONE)) !== 0) s.stanceOverride = -1;
  if ((pressedBtn & Btn.SPRINT) !== 0 && s.stance !== 0 && s.slideTime <= 0) s.stanceOverride = 0;

  // 3) Salto / encaramado.
  let doJump = false;
  if ((pressedBtn & Btn.JUMP) !== 0 && canMove) {
    if (s.slideTime > 0) {
      // Salto cancelando el deslizamiento.
      endSlide(s, p, ev);
      s.stanceOverride = 0;
      doJump = p.canJump && s.onGround;
    } else if (s.stance === 2) {
      s.stanceOverride = 1; // tumbado → agachado
    } else if (tryMantle(s, p, world, ev)) {
      return ev;
    } else if (s.stance === 1) {
      s.stanceOverride = 0; // agachado → de pie
    } else if (s.onGround && s.jumpCooldown <= 0 && p.canJump) {
      doJump = true;
    }
  } else if (
    (btn & Btn.JUMP) !== 0 &&
    canMove &&
    !s.onGround &&
    s.stance !== 2 &&
    s.slideTime <= 0 &&
    s.vel.y < 3 &&
    s.airTime > 0.05
  ) {
    // Mantener salto en el aire cerca de un borde → encaramarse.
    if (tryMantle(s, p, world, ev)) return ev;
  }

  // 4) Postura deseada.
  let want: Stance = (btn & Btn.PRONE) !== 0 ? 2 : (btn & Btn.CROUCH) !== 0 ? 1 : 0;
  if (s.stanceOverride >= 0) {
    if (want <= s.stanceOverride) s.stanceOverride = -1;
    else want = s.stanceOverride === 0 ? 0 : 1;
  }
  if (s.slideTime > 0) {
    if (want === 2) endSlide(s, p, ev);
    else want = 1;
  }
  applyStance(s, want, world, ev);
  if (doJump && s.stance !== 0) doJump = false;
  updateHeight(s, p, world, dt, ev);

  // 5) Sprint + resistencia.
  const sprintOk =
    (btn & Btn.SPRINT) !== 0 &&
    p.canSprint &&
    canMove &&
    s.stance === 0 &&
    s.slideTime <= 0 &&
    fwdIn > 0.5 &&
    Math.abs(strIn) <= fwdIn &&
    (btn & Btn.ADS) === 0 &&
    !(p.fireStopsSprint && (btn & Btn.FIRE) !== 0) &&
    s.stamina > 0;
  s.sprinting = sprintOk && (s.sprinting || (s.onGround && s.stamina >= p.sprintMinStamina));
  updateStamina(s, p, dt);

  // 6) Velocidad horizontal.
  if (s.slideTime > 0) {
    stepSlideVelocity(s, p, wishX, wishZ, wishMag, runSpeed, dt, ev);
  } else {
    const stanceMult = s.stance === 0 ? 1 : s.stance === 1 ? p.crouchMult : p.proneMult;
    const fullSpeed = runSpeed * p.adsMult * stanceMult * (s.sprinting ? p.sprintMult : 1);
    const wishSpeed = fullSpeed * wishMag;
    let dirX = 0;
    let dirZ = 0;
    if (wishLen > 1e-9) {
      dirX = wishX / wishLen;
      dirZ = wishZ / wishLen;
    }
    if (s.onGround) groundAccelerate(s, p, dirX, dirZ, wishSpeed, fullSpeed, dt);
    else airAccelerate(s, p, dirX, dirZ, wishSpeed, hSpeed, dt);
  }

  // 7) Vertical (integración exacta para aceleración constante → apex preciso).
  const g = p.gravity * p.gravityMult;
  if (doJump) {
    s.vel.y = jumpVelocity(p);
    s.onGround = false;
    s.jumpCooldown = p.jumpCooldown;
    s.groundY = s.pos.y;
    ev.jumped = true;
  }
  let dy = 0;
  if (s.onGround) {
    s.vel.y = 0;
  } else {
    dy = (s.vel.y - 0.5 * g * dt) * dt;
    s.vel.y -= g * dt;
    if (s.vel.y < -p.maxFallSpeed) s.vel.y = -p.maxFallSpeed;
  }

  // 8) Movimiento con colisión.
  const startX = s.pos.x;
  const startZ = s.pos.z;
  moveWithCollision(s, world, s.vel.x * dt, dy, s.vel.z * dt, ev);

  // 9) Sonda de suelo: pegarse al bajar escalones o pasar a caída.
  if (s.onGround && !ev.jumped) {
    setHull(s.pos.x, s.pos.y, s.pos.z, s.height);
    const down = world.sweepAxis(_min, _max, 1, -(STEP_HEIGHT + 0.02), 'move');
    if (world.sweepHit >= 0) {
      s.pos.y += down;
      s.groundY = s.pos.y;
      s.lastSurface = world.boxSurface(world.sweepHit);
    } else {
      s.onGround = false;
    }
  }
  if (s.onGround) s.airTime = 0;
  else s.airTime += dt;

  // 10) Pisadas.
  if (s.onGround && s.slideTime <= 0) {
    const mx = s.pos.x - startX;
    const mz = s.pos.z - startZ;
    const moved = Math.sqrt(mx * mx + mz * mz);
    if (moved > 0) {
      s.stepAccum += moved;
      const stride = stepLength(p.footstepStride, s.sprinting, s.stance);
      if (s.stepAccum >= stride) {
        s.stepAccum = s.stepAccum >= 2 * stride ? 0 : s.stepAccum - stride;
        ev.footstep = s.lastSurface;
        ev.footstepLoudness = s.sprinting ? 1 : s.stance === 0 ? 0.7 : s.stance === 1 ? 0.3 : 0.12;
      }
    }
  }
  return ev;
}

function updateStamina(s: MoveState, p: MoveParams, dt: number): void {
  if (s.sprinting) {
    s.stamina -= dt / Math.max(0.1, p.sprintDuration * p.perkSprintDurationMult);
    s.staminaDelay = p.staminaRegenDelay;
    if (s.stamina <= 0) {
      s.stamina = 0;
      s.sprinting = false;
      s.staminaDelay = p.staminaRegenDelay * 1.5;
    }
  } else if (s.staminaDelay > 0) {
    s.staminaDelay = Math.max(0, s.staminaDelay - dt);
  } else if (s.stamina < 1) {
    s.stamina = Math.min(1, s.stamina + p.staminaRegenPerSec * dt);
  }
}

function hasHeadroom(s: MoveState, world: CollisionWorld, h: number): boolean {
  if (h <= s.height + 1e-6) return true;
  const y0 = s.pos.y + Math.max(0.02, s.height - 0.05);
  setBox(s.pos.x - R, y0, s.pos.z - R, s.pos.x + R, s.pos.y + h, s.pos.z + R);
  return !world.overlapsAABB(_min, _max, 'move');
}

function applyStance(s: MoveState, want: Stance, world: CollisionWorld, ev: MoveEvents): void {
  if (want === s.stance) return;
  if (want > s.stance) {
    s.stance = want;
    ev.stanceChanged = true;
    return;
  }
  // Subir de postura: comprobar espacio libre; si no cabe, probar la intermedia.
  for (let st: number = want; st < s.stance; st++) {
    const cand: Stance = st === 0 ? 0 : 1;
    if (hasHeadroom(s, world, stanceHeight(cand))) {
      s.stance = cand;
      ev.stanceChanged = true;
      return;
    }
  }
}

function updateHeight(s: MoveState, p: MoveParams, world: CollisionWorld, dt: number, ev: MoveEvents): void {
  const target = stanceHeight(s.stance);
  const rate = p.stanceSpeed * p.perkStanceSpeedMult * (s.slideTime > 0 ? 2 : 1) * dt;
  if (s.height > target) {
    s.height = Math.max(target, s.height - rate);
  } else if (s.height < target) {
    const wantUp = Math.min(target - s.height, rate);
    setHull(s.pos.x, s.pos.y, s.pos.z, s.height);
    const up = world.sweepAxis(_min, _max, 1, wantUp, 'move');
    s.height += up;
    if (up < wantUp - 1e-7 && s.stance < 2) {
      // Se perdió el espacio a mitad de transición: bajar una postura.
      s.stance = s.stance === 0 ? 1 : 2;
      ev.stanceChanged = true;
    }
  }
}

function groundAccelerate(
  s: MoveState,
  p: MoveParams,
  dirX: number,
  dirZ: number,
  wishSpeed: number,
  fullSpeed: number,
  dt: number,
): void {
  const tx = dirX * wishSpeed;
  const tz = dirZ * wishSpeed;
  const ddx = tx - s.vel.x;
  const ddz = tz - s.vel.z;
  const diff = Math.sqrt(ddx * ddx + ddz * ddz);
  if (diff < 1e-9) {
    s.vel.x = tx;
    s.vel.z = tz;
    return;
  }
  const refSpeed = Math.max(1, p.baseSpeed * p.speedMult);
  let rate: number;
  if (wishSpeed > 1e-6) {
    rate = p.groundAccel * Math.max(fullSpeed, 1);
    const cur = Math.sqrt(s.vel.x * s.vel.x + s.vel.z * s.vel.z);
    if (cur > wishSpeed + 1e-3) rate = Math.max(rate, p.groundFriction * refSpeed);
  } else {
    rate = p.groundFriction * refSpeed;
  }
  const step = rate * dt;
  if (step >= diff) {
    s.vel.x = tx;
    s.vel.z = tz;
  } else {
    const k = step / diff;
    s.vel.x += ddx * k;
    s.vel.z += ddz * k;
  }
}

function airAccelerate(
  s: MoveState,
  p: MoveParams,
  dirX: number,
  dirZ: number,
  wishSpeed: number,
  prevSpeed: number,
  dt: number,
): void {
  if (wishSpeed <= 1e-6) return;
  const cur = s.vel.x * dirX + s.vel.z * dirZ;
  const add = wishSpeed - cur;
  if (add <= 0) return;
  const acc = Math.min(add, p.airAccel * Math.max(wishSpeed, 1) * dt);
  s.vel.x += acc * dirX;
  s.vel.z += acc * dirZ;
  // Sin ganancia de velocidad por strafe aéreo.
  const cap = Math.max(prevSpeed, wishSpeed);
  const now = Math.sqrt(s.vel.x * s.vel.x + s.vel.z * s.vel.z);
  if (now > cap && now > 1e-9) {
    const k = cap / now;
    s.vel.x *= k;
    s.vel.z *= k;
  }
}

function startSlide(s: MoveState, p: MoveParams, hSpeed: number, ev: MoveEvents): void {
  s.slideTime = p.slideDuration;
  s.slideSpeed0 = hSpeed * p.slideBoost;
  s.sprinting = false;
  s.stanceOverride = -1;
  if (s.stance !== 1) {
    s.stance = 1;
    ev.stanceChanged = true;
  }
  ev.slideStart = true;
}

/** Termina el deslizamiento en curso (los llamadores solo la invocan mientras se desliza). */
function endSlide(s: MoveState, p: MoveParams, ev: MoveEvents): void {
  s.slideTime = 0;
  s.slideCooldown = p.slideCooldown;
  ev.slideEnd = true;
}

function stepSlideVelocity(
  s: MoveState,
  p: MoveParams,
  wishX: number,
  wishZ: number,
  wishMag: number,
  runSpeed: number,
  dt: number,
  ev: MoveEvents,
): void {
  const hs = Math.sqrt(s.vel.x * s.vel.x + s.vel.z * s.vel.z);
  if (!s.onGround || hs < 0.5) {
    endSlide(s, p, ev);
    return;
  }
  s.slideTime -= dt;
  let frac = 1 - s.slideTime / Math.max(1e-6, p.slideDuration);
  frac = frac < 0 ? 0 : frac > 1 ? 1 : frac;
  const endSpeed = Math.min(runSpeed * p.crouchMult, s.slideSpeed0);
  const speed = s.slideSpeed0 + (endSpeed - s.slideSpeed0) * frac;
  let ang = Math.atan2(s.vel.x, s.vel.z);
  if (wishMag > 0.1) {
    const diff = angleDiff(ang, Math.atan2(wishX, wishZ));
    const maxTurn = p.slideSteerRate * dt;
    ang += diff > maxTurn ? maxTurn : diff < -maxTurn ? -maxTurn : diff;
  }
  s.vel.x = Math.sin(ang) * speed;
  s.vel.z = Math.cos(ang) * speed;
  if (s.slideTime <= 1e-9) endSlide(s, p, ev);
}

function moveWithCollision(s: MoveState, world: CollisionWorld, dx: number, dy: number, dz: number, ev: MoveEvents): void {
  const m = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  const n = m > MAX_SUBSTEP ? Math.min(MAX_SUBSTEPS, Math.ceil(m / MAX_SUBSTEP)) : 1;
  let sx = dx / n;
  let sy = dy / n;
  let sz = dz / n;
  for (let i = 0; i < n; i++) {
    if (sy !== 0) {
      setHull(s.pos.x, s.pos.y, s.pos.z, s.height);
      const ay = world.sweepAxis(_min, _max, 1, sy, 'move');
      s.pos.y += ay;
      if (ay !== sy) {
        if (sy < 0) {
          if (!s.onGround) {
            ev.landed = true;
            ev.fallSpeed = Math.max(0, -s.vel.y);
          }
          s.onGround = true;
          s.airTime = 0;
          s.groundY = s.pos.y;
          if (world.sweepHit >= 0) s.lastSurface = world.boxSurface(world.sweepHit);
        }
        s.vel.y = 0;
        sy = 0;
      }
    }
    if (sx !== 0 || sz !== 0) {
      const blocked = moveHorizontal(s, world, sx, sz);
      if ((blocked & 1) !== 0) {
        s.vel.x = 0;
        sx = 0;
      }
      if ((blocked & 2) !== 0) {
        s.vel.z = 0;
        sz = 0;
      }
    }
  }
}

/** Mueve en X y luego Z; si choca estando en el suelo intenta subir un escalón. Devuelve bits bloqueados (1=X, 2=Z). */
function moveHorizontal(s: MoveState, world: CollisionWorld, dx: number, dz: number): number {
  const h = s.height;
  const x0 = s.pos.x;
  const y0 = s.pos.y;
  const z0 = s.pos.z;
  let ax = 0;
  let az = 0;
  if (dx !== 0) {
    setHull(x0, y0, z0, h);
    ax = world.sweepAxis(_min, _max, 0, dx, 'move');
  }
  if (dz !== 0) {
    setHull(x0 + ax, y0, z0, h);
    az = world.sweepAxis(_min, _max, 2, dz, 'move');
  }
  let blocked = (ax !== dx ? 1 : 0) | (az !== dz ? 2 : 0);
  let fx = x0 + ax;
  let fy = y0;
  let fz = z0 + az;

  if (blocked !== 0 && s.onGround) {
    setHull(x0, y0, z0, h);
    const up = world.sweepAxis(_min, _max, 1, STEP_HEIGHT, 'move');
    if (up > 0.01) {
      let bx = 0;
      let bz = 0;
      if (dx !== 0) {
        setHull(x0, y0 + up, z0, h);
        bx = world.sweepAxis(_min, _max, 0, dx, 'move');
      }
      if (dz !== 0) {
        setHull(x0 + bx, y0 + up, z0, h);
        bz = world.sweepAxis(_min, _max, 2, dz, 'move');
      }
      if (bx * bx + bz * bz > ax * ax + az * az + 1e-10) {
        setHull(x0 + bx, y0 + up, z0 + bz, h);
        const down = world.sweepAxis(_min, _max, 1, -up, 'move');
        if (world.sweepHit >= 0) s.lastSurface = world.boxSurface(world.sweepHit);
        fx = x0 + bx;
        fy = y0 + up + down;
        fz = z0 + bz;
        blocked = (bx !== dx ? 1 : 0) | (bz !== dz ? 2 : 0);
      }
    }
  }
  s.pos.x = fx;
  s.pos.y = fy;
  s.pos.z = fz;
  return blocked;
}

/**
 * Busca un borde encaramable delante (≤ mantleReach desde el casco) con techo entre STEP_HEIGHT y
 * MANTLE_MAX_HEIGHT sobre los pies (o sobre el último suelo si está en el aire) y espacio libre encima.
 * Si lo hay inicia el encaramado (interpolación determinista sin colisión).
 */
function tryMantle(s: MoveState, p: MoveParams, world: CollisionWorld, ev: MoveEvents): boolean {
  if (s.stance === 2 || s.slideTime > 0) return false;
  const grounded = s.onGround;
  const fx = Math.sin(s.yaw);
  const fz = Math.cos(s.yaw);
  const rx = fz; // right = (cos, 0, -sin)
  const rz = -fx;
  const baseY = grounded ? s.pos.y : Math.min(s.groundY, s.pos.y);
  const rayY = s.pos.y + (grounded ? STEP_HEIGHT + 0.05 : 0.15);
  const reach = p.mantleReach + R * 1.5;
  _d.x = fx;
  _d.y = 0;
  _d.z = fz;
  let best = Infinity;
  for (let k = -1; k <= 1; k++) {
    _o.x = s.pos.x + rx * k * R * 0.85;
    _o.y = rayY;
    _o.z = s.pos.z + rz * k * R * 0.85;
    const hit = world.raycast(_o, _d, reach, 'move', _hit);
    if (hit && hit.dist > 0 && hit.dist < best) best = hit.dist;
  }
  if (best === Infinity) return false;

  const destD = best + R + 0.05;
  const dX = s.pos.x + fx * destD;
  const dZ = s.pos.z + fz * destD;
  const topLimit = baseY + MANTLE_MAX_HEIGHT + 0.01;
  const ledge = world.groundHeight(dX, dZ, topLimit, R * 0.9);
  const rise = ledge - s.pos.y;
  if (!(rise > (grounded ? STEP_HEIGHT : 0.1))) return false;

  // Altura final: la de la postura actual o, si no cabe, agachado.
  let chosen = -1;
  for (let i = 0; i < 2; i++) {
    const h = i === 0 ? stanceHeight(s.stance) : PLAYER_HEIGHT_CROUCH;
    if (i === 1 && s.stance !== 0) break;
    // Columna sobre la posición actual hasta la altura final.
    setBox(s.pos.x - R, s.pos.y + 0.02, s.pos.z - R, s.pos.x + R, ledge + h, s.pos.z + R);
    if (world.overlapsAABB(_min, _max, 'move')) continue;
    // Recorrido horizontal por encima del borde (envolvente conservadora) incluyendo el destino.
    setBox(
      Math.min(s.pos.x, dX) - R,
      ledge + 0.02,
      Math.min(s.pos.z, dZ) - R,
      Math.max(s.pos.x, dX) + R,
      ledge + h,
      Math.max(s.pos.z, dZ) + R,
    );
    if (world.overlapsAABB(_min, _max, 'move')) continue;
    chosen = h;
    break;
  }
  if (chosen < 0) return false;

  if (chosen < stanceHeight(s.stance) - 1e-6) {
    s.stance = 1;
    ev.stanceChanged = true;
  }
  const dur = p.mantleDuration / Math.max(0.1, p.perkMantleSpeedMult);
  s.mantleFrom.x = s.pos.x;
  s.mantleFrom.y = s.pos.y;
  s.mantleFrom.z = s.pos.z;
  s.mantleTo.x = dX;
  s.mantleTo.y = ledge;
  s.mantleTo.z = dZ;
  s.mantleDuration = dur;
  s.mantleTime = dur;
  s.vel.x = 0;
  s.vel.y = 0;
  s.vel.z = 0;
  s.sprinting = false;
  s.onGround = false;
  s.stanceOverride = -1;
  if (world.groundHit >= 0) s.lastSurface = world.boxSurface(world.groundHit);
  ev.mantleStart = true;
  return true;
}

function stepMantle(s: MoveState, p: MoveParams, dt: number, ev: MoveEvents): void {
  s.mantleTime = Math.max(0, s.mantleTime - dt);
  const dur = s.mantleDuration > 0 ? s.mantleDuration : 1e-6;
  const t = 1 - s.mantleTime / dur;
  const f = s.mantleFrom;
  const to = s.mantleTo;
  if (t < MANTLE_RISE_FRAC) {
    const u = smoothstep01(t / MANTLE_RISE_FRAC);
    s.pos.x = f.x;
    s.pos.z = f.z;
    s.pos.y = f.y + (to.y - f.y) * u;
  } else {
    const u = smoothstep01((t - MANTLE_RISE_FRAC) / (1 - MANTLE_RISE_FRAC));
    s.pos.y = to.y;
    s.pos.x = f.x + (to.x - f.x) * u;
    s.pos.z = f.z + (to.z - f.z) * u;
  }
  s.height = approach(s.height, stanceHeight(s.stance), p.stanceSpeed * p.perkStanceSpeedMult * dt);
  s.vel.x = 0;
  s.vel.y = 0;
  s.vel.z = 0;
  if (s.mantleTime <= 0) {
    s.pos.x = to.x;
    s.pos.y = to.y;
    s.pos.z = to.z;
    s.onGround = true;
    s.airTime = 0;
    s.groundY = to.y;
    ev.mantleEnd = true;
  }
}
