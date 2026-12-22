import type { Vec3 } from '../types/math';
import type { SurfaceType } from '../types/map';
import { PLAYER_HEIGHT_STAND } from '../constants/index';
import type { CollisionWorld } from './collision';
import { MAX_PITCH_RAD } from './input';

/**
 * Física de objetos lanzados (granadas, minas, cargas). El proyectil es un cubo de semilado `radius`
 * centrado en `pos`; colisiona con cajas 'move' mediante barridos por eje (sin efecto túnel).
 * Estado plano serializable. Determinista.
 */

export interface ProjectileState {
  /** Centro (m). */
  pos: Vec3;
  vel: Vec3;
  /** Segundos desde el lanzamiento. */
  age: number;
  /** Pegado (adhesivas). */
  stuck: boolean;
  /** Id del jugador al que se pegó (lo asigna la capa de juego); ausente = mundo. */
  stuckTo?: number;
  /** Caja del mundo a la que se pegó (-1 = ninguna). */
  stuckBox: number;
  /** Tiempo continuado en reposo (para detectar asentado). */
  restTime: number;
  /** En reposo definitivo (ya no se simula). */
  settled: boolean;
  bounces: number;
}

export interface ProjectileParams {
  /** Gravedad (m/s², positiva hacia abajo). */
  gravity: number;
  /** Coeficiente de rebote 0..1 (EquipmentDef.bounce). */
  bounce: number;
  /** Se pega al primer contacto. */
  sticky: boolean;
  /** Semilado del cubo de colisión (m). */
  radius: number;
  /** Fricción de rodadura en suelo (1/s). Por defecto 4. */
  friction?: number;
  /** Rozamiento del aire (1/s). Por defecto 0.05. */
  airDrag?: number;
}

export interface ProjectileStepResult {
  /** Hubo un rebote audible este paso (impacto > 1.5 m/s). */
  bounced: boolean;
  surface?: SurfaceType;
  /** Se acaba de pegar este paso. */
  stuck: boolean;
  /** Está en reposo definitivo. */
  settled: boolean;
  /** Mayor velocidad de impacto del paso (m/s). */
  impactSpeed: number;
}

/** Elevación extra del lanzamiento (rad). */
export const THROW_LOFT_RAD = 0.12;
/** Fracción de la velocidad del lanzador que hereda el proyectil. */
export const THROW_INHERIT = 0.5;

const BOUNCE_MIN_SPEED = 1.5;
const SETTLE_SPEED = 0.25;
const SETTLE_TIME = 0.25;
const MAX_SUBSTEPS = 32;

export function createProjectile(pos: Vec3, vel: Vec3): ProjectileState {
  return {
    pos: { x: pos.x, y: pos.y, z: pos.z },
    vel: { x: vel.x, y: vel.y, z: vel.z },
    age: 0,
    stuck: false,
    stuckBox: -1,
    restTime: 0,
    settled: false,
    bounces: 0,
  };
}

/** Velocidad inicial de lanzamiento: dir(yaw, pitch + loft)·speed + inheritVel·THROW_INHERIT. */
export function throwVelocity(
  yaw: number,
  pitch: number,
  speed: number,
  inheritVel?: Vec3 | null,
  out: Vec3 = { x: 0, y: 0, z: 0 },
): Vec3 {
  let p = pitch + THROW_LOFT_RAD;
  if (p > MAX_PITCH_RAD) p = MAX_PITCH_RAD;
  const cp = Math.cos(p);
  out.x = Math.sin(yaw) * cp * speed;
  out.y = Math.sin(p) * speed;
  out.z = Math.cos(yaw) * cp * speed;
  if (inheritVel) {
    out.x += inheritVel.x * THROW_INHERIT;
    out.y += inheritVel.y * THROW_INHERIT;
    out.z += inheritVel.z * THROW_INHERIT;
  }
  return out;
}

const _min: Vec3 = { x: 0, y: 0, z: 0 };
const _max: Vec3 = { x: 0, y: 0, z: 0 };

function setCube(p: Vec3, r: number): void {
  _min.x = p.x - r;
  _min.y = p.y - r;
  _min.z = p.z - r;
  _max.x = p.x + r;
  _max.y = p.y + r;
  _max.z = p.z + r;
}

export function createProjectileStepResult(): ProjectileStepResult {
  return { bounced: false, stuck: false, settled: false, impactSpeed: 0 };
}

/** Avanza el proyectil `dt` segundos. Muta `p`. */
export function stepProjectile(
  p: ProjectileState,
  world: CollisionWorld,
  dt: number,
  params: ProjectileParams,
  out: ProjectileStepResult = createProjectileStepResult(),
): ProjectileStepResult {
  out.bounced = false;
  out.stuck = false;
  out.surface = undefined;
  out.impactSpeed = 0;
  out.settled = p.settled;
  if (!(dt > 0)) return out;
  p.age += dt;
  if (p.stuck || p.settled) return out;

  const r = Math.max(0.005, params.radius);
  const bounce = params.bounce < 0 ? 0 : params.bounce > 1 ? 1 : params.bounce;
  const friction = params.friction ?? 4;
  const drag = params.airDrag ?? 0.05;
  const g = params.gravity;
  const v = p.vel;
  const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) + g * dt;
  const n = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil((speed * dt) / Math.max(0.05, r))));
  const h = dt / n;
  let grounded = false;

  for (let i = 0; i < n; i++) {
    v.y -= g * h;
    const damp = 1 - drag * h;
    v.x *= damp;
    v.y *= damp;
    v.z *= damp;
    let groundedStep = false;
    for (let axis = 0; axis < 3; axis++) {
      const a = axis === 0 ? 1 : axis === 1 ? 0 : 2; // orden Y, X, Z
      const va = a === 0 ? v.x : a === 1 ? v.y : v.z;
      const d = va * h;
      if (d === 0) continue;
      setCube(p.pos, r);
      const allowed = world.sweepAxis(_min, _max, a as 0 | 1 | 2, d, 'move');
      if (a === 0) p.pos.x += allowed;
      else if (a === 1) p.pos.y += allowed;
      else p.pos.z += allowed;
      if (allowed === d) continue;

      // Contacto en el eje a.
      const impact = Math.abs(va);
      const box = world.sweepHit;
      if (impact > out.impactSpeed) out.impactSpeed = impact;
      if (params.sticky) {
        p.stuck = true;
        p.stuckBox = box;
        v.x = 0;
        v.y = 0;
        v.z = 0;
        out.stuck = true;
        if (box >= 0) out.surface = world.boxSurface(box);
        return out;
      }
      if (a === 1 && d < 0) groundedStep = true;
      if (impact > BOUNCE_MIN_SPEED) {
        const nv = -va * bounce;
        if (a === 0) v.x = nv;
        else if (a === 1) v.y = nv;
        else v.z = nv;
        // Pérdida tangencial en el impacto.
        const keep = 0.6 + 0.3 * bounce;
        if (a !== 0) v.x *= keep;
        if (a !== 1) v.y *= keep;
        if (a !== 2) v.z *= keep;
        p.bounces++;
        out.bounced = true;
        if (box >= 0) out.surface = world.boxSurface(box);
      } else if (a === 0) v.x = 0;
      else if (a === 1) v.y = 0;
      else v.z = 0;
    }
    if (groundedStep) {
      grounded = true;
      // Fricción de rodadura.
      const k = Math.max(0, 1 - friction * h);
      v.x *= k;
      v.z *= k;
    }
  }

  const sp = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (grounded && sp < SETTLE_SPEED) {
    p.restTime += dt;
    if (p.restTime >= SETTLE_TIME) {
      p.settled = true;
      v.x = 0;
      v.y = 0;
      v.z = 0;
    }
  } else {
    p.restTime = 0;
  }
  out.settled = p.settled;
  return out;
}

const _c: Vec3 = { x: 0, y: 0, z: 0 };
const _t: Vec3 = { x: 0, y: 0, z: 0 };

/**
 * Factor 0..1 de una explosión sobre un objetivo.
 *  - Distancia: del centro al punto más cercano del eje vertical del objetivo [pies+0.1, pies+altura];
 *    caída lineal 1 → 0 en `radius`.
 *  - Cobertura: se trazan segmentos (máscara 'bullet') del centro al pecho (60% de la altura) y a la
 *    cabeza (90%); si ambos están bloqueados el factor se multiplica por 0.25.
 * `targetPoint` = posición de los PIES del objetivo.
 */
export function explosionFalloff(
  center: Vec3,
  radius: number,
  targetPoint: Vec3,
  world: CollisionWorld,
  targetHeight: number = PLAYER_HEIGHT_STAND,
): number {
  if (!(radius > 0)) return 0;
  const y0 = targetPoint.y + 0.1;
  const y1 = targetPoint.y + Math.max(0.1, targetHeight);
  const cy = center.y < y0 ? y0 : center.y > y1 ? y1 : center.y;
  const dx = targetPoint.x - center.x;
  const dy = cy - center.y;
  const dz = targetPoint.z - center.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d >= radius) return 0;
  let f = 1 - d / radius;
  _c.x = center.x;
  _c.y = center.y + 0.05;
  _c.z = center.z;
  _t.x = targetPoint.x;
  _t.y = targetPoint.y + targetHeight * 0.6;
  _t.z = targetPoint.z;
  const chestClear = world.segmentClear(_c, _t, 'bullet');
  if (!chestClear) {
    _t.y = targetPoint.y + targetHeight * 0.9;
    if (!world.segmentClear(_c, _t, 'bullet')) f *= 0.25;
  }
  return f;
}
