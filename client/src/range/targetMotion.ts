/**
 * Movimiento de los muñecos (puro, sin Babylon ni asignaciones por fotograma). Solo se ve: cuándo cuenta un impacto
 * lo decide `targets.ts`. Por eso el actuador llega arriba antes de que la diana pase `UP_THRESHOLD`, y con el
 * muñeco en pie ninguna sacudida aparta la silueta de sus cajas más de unos centímetros.
 *
 * Ángulos en radianes. `tilt` es la caída sobre la bisagra: 0 de pie, `REST` tumbado hacia atrás.
 */

/** Medidas del modelo (tools/blender/dianas.py), en el espacio del muñeco: pies en el origen, +Z hacia el tirador. */
export const HINGE = { y: 0.13, z: -0.17 } as const;
export const NECK = { y: 1.475, z: -0.03 } as const;
export const SHOULDER = { y: 1.385, z: 0 } as const;
/** Articulación del cilindro en la base y de su vástago en la palanca del muñeco. */
export const CYLINDER = { y: 0.075, z: -0.66 } as const;
export const ROD = { y: 0.29, z: -0.19 } as const;
export const AXLES = { x: 0.3, y: 0.087, z: [-0.3, -0.58] } as const;
export const WHEEL_RADIUS = 0.032;
/** Centro de la vía. */
export const TRACK_Z = -0.44;
export const BEACON = { x: 0.325, y: 0.111, z: -0.175 } as const;

/** Tumbado: la espalda descansa en el tope de goma. */
export const REST = 1.597;
/** Límites con el muñeco en pie. */
export const MAX_SHAKE = 0.035;
export const MAX_TWIST = 0.12;
export const MAX_LEAN = 0.035;

const RAISE_W = 47, RAISE_Z = 0.72;
const FALL_KICK = 2.4, FALL_PULL = 46, BOUNCE = 0.27, SETTLE_V = 0.7;
const STEP = 1 / 240;

/** Muelle amortiguado. */
class Spring {
  x = 0;
  v = 0;
  constructor(private readonly w: number, private readonly z: number, private readonly max: number) {}
  step(dt: number, push = 0): void {
    this.v += (-this.w * this.w * this.x - 2 * this.z * this.w * this.v + push) * dt;
    this.x += this.v * dt;
    if (Math.abs(this.x) <= this.max) return;
    this.x = Math.sign(this.x) * this.max;
    if (this.v * this.x > 0) this.v *= -0.2;
  }
  clear(): void { this.x = this.v = 0; }
}

export class TargetMotion {
  tilt = 0;
  private vel = 0;
  private landed = false;
  /** Cabeceo elástico del cuerpo por un impacto (+ = hacia atrás). */
  readonly shake = new Spring(24, 0.16, MAX_SHAKE);
  /** Torsión alrededor del armazón. */
  readonly twist = new Spring(27, 0.13, MAX_TWIST);
  /** Inclinación de las móviles al invertir el sentido. */
  readonly lean = new Spring(11, 0.22, MAX_LEAN);
  readonly nod = new Spring(30, 0.16, 0.3);
  readonly turn = new Spring(34, 0.16, 0.3);
  readonly arms = new Spring(13, 0.12, 0.55);
  /** Giro de las ruedas. */
  wheel = 0;
  private pos = NaN;
  private speed = NaN;

  /** Coloca el muñeco sin animación. */
  snap(up: boolean): void {
    this.tilt = up ? 0 : REST;
    this.vel = 0;
    this.landed = !up;
    for (const s of [this.shake, this.twist, this.lean, this.nod, this.turn, this.arms]) s.clear();
  }

  /**
   * Impacto en (x, y, z) con dirección `d*`, en el espacio del muñeco. `force` ≈ 1 para una bala de fusil.
   * Alto empuja más la cabeza del armazón; descentrado lo retuerce.
   */
  hit(x: number, y: number, z: number, dx: number, dz: number, force: number, part: 'head' | 'arm' | 'body'): void {
    this.shake.v += -dz * (y / 1.3) * force * 0.62;
    this.twist.v += (-dz * x + dx * (z - HINGE.z)) * force * 13;
    if (part === 'head') {
      this.nod.v += -dz * force * 5.5;
      this.turn.v += (-dz * x + dx * 0.12) * force * 45;
    } else if (part === 'arm') this.arms.v += -dz * (SHOULDER.y - y) * force * 9;
  }

  /** `s` = avance por la vía en metros (NaN si no se mueve). */
  update(dtSec: number, wantUp: boolean, s: number): void {
    if (dtSec <= 0) return;
    if (!Number.isNaN(s)) this.roll(s, dtSec);
    const n = Math.max(1, Math.ceil(dtSec / STEP));
    const dt = dtSec / n;
    for (let i = 0; i < n; i++) {
      const v0 = this.vel;
      if (wantUp) this.raise(dt);
      else this.fall(dt);
      // los brazos y la cabeza van por inercia detrás del cuerpo
      const acc = Math.max(-260, Math.min(260, (this.vel - v0) / dt));
      this.shake.step(dt);
      this.twist.step(dt);
      this.lean.step(dt);
      this.nod.step(dt, -acc * 0.35);
      this.turn.step(dt);
      this.arms.step(dt, acc * 0.5 + this.shake.v * 6);
    }
  }

  /** El actuador empuja como un muelle duro: llega en unos 70 ms, se pasa un poco y se asienta. */
  private raise(dt: number): void {
    this.landed = false;
    this.vel += (-RAISE_W * RAISE_W * this.tilt - 2 * RAISE_Z * RAISE_W * this.vel) * dt;
    this.tilt += this.vel * dt;
  }

  /** Suelta el cierre y cae por su peso, rebota en el tope y se queda. */
  private fall(dt: number): void {
    if (this.landed) return;
    if (this.vel < FALL_KICK && this.tilt < 0.3) this.vel = FALL_KICK;
    this.vel += FALL_PULL * Math.sin(Math.max(0.08, this.tilt)) * dt;
    this.tilt += this.vel * dt;
    if (this.tilt < REST || this.vel <= 0) return;
    this.tilt = REST;
    this.vel *= -BOUNCE;
    if (this.vel > -SETTLE_V) { this.vel = 0; this.landed = true; }
  }

  private roll(s: number, dt: number): void {
    if (Number.isNaN(this.pos)) { this.pos = s; return; }
    const v = (s - this.pos) / dt;
    this.wheel -= (s - this.pos) / WHEEL_RADIUS;
    // la lanzadera invierte la marcha de golpe: el cuerpo sigue un instante en el sentido que llevaba
    if (!Number.isNaN(this.speed) && Math.abs(v - this.speed) > 0.5) this.lean.v += (v - this.speed) * 0.09;
    this.speed = v;
    this.pos = s;
  }

  /** Caída total sobre la bisagra. */
  get pitch(): number { return this.tilt + this.shake.x; }
}

/** Punto del muñeco (y, z) tras girar `a` hacia atrás sobre la bisagra. */
export function hingeY(y: number, z: number, a: number): number {
  return HINGE.y + (y - HINGE.y) * Math.cos(a) + (z - HINGE.z) * Math.sin(a);
}
export function hingeZ(y: number, z: number, a: number): number {
  return HINGE.z - (y - HINGE.y) * Math.sin(a) + (z - HINGE.z) * Math.cos(a);
}
