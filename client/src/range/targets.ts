/**
 * Dianas del campo de tiro (lógica pura, sin Babylon ni DOM).
 *
 * Una diana es una silueta con la MISMA disposición de hitboxes que un jugador de pie mirando al tirador, así
 * que cada bala se resuelve con las funciones de la simulación compartida (`traceShot` + `computeHitDamage`):
 * zona, alcance y daño son idénticos a los de una partida. Solo existen en el cliente: el campo de tiro es una
 * sesión local sin rivales.
 *
 * Comportamientos: fijas, móviles (recorrido y velocidad de `RANGE_TARGETS`) y abatibles (suben y bajan).
 */
import type { RangeTarget } from '@zf/shared/maps/range';
import { computeHitDamage, traceShot } from '@zf/shared/sim/ballistics';
import type { CollisionWorld } from '@zf/shared/sim/collision';
import { raycastPlayer, type HitPose, type PlayerHit } from '@zf/shared/sim/hitbox';
import { explosionFalloff } from '@zf/shared/sim/projectile';
import type { HitZone, WeaponDef, WeaponStats } from '@zf/shared/types/content';
import type { Vec3 } from '@zf/shared/types/math';

export const TARGET_HP = 100;
export const TARGET_HEIGHT = 1.8;
/** Duración de subir/bajar una diana. */
export const FLIP_MS = 140;
/** Pausa sin impactos (ms) tras la que una diana dañada vuelve a vida completa en práctica libre. */
export const HEAL_MS = 2000;
/** Fracción levantada a partir de la cual cuenta como diana (por debajo está tumbada). */
export const UP_THRESHOLD = 0.6;
const REARM_MS = 1500;
const POPUP_UP_MS = 2600;
const POPUP_DOWN_MS = 1800;
const FLASH_MS = 160;
/** Dianas fijas que en modo libre suben y bajan solas. */
export const FREE_POPUP_IDS: ReadonlySet<string> = new Set(['T03', 'T06', 'T07']);

export type TargetBehaviour = 'static' | 'moving' | 'popup';

export interface TargetState {
  /** Índice 1-based (id para `traceShot`). */
  readonly id: number;
  /** Identificador del mapa ('T01'…). */
  readonly name: string;
  readonly def: RangeTarget;
  behaviour: TargetBehaviour;
  /** Pose de jugador equivalente (pies en el suelo, de pie, mirando a la línea de fuego). */
  readonly pose: HitPose;
  hp: number;
  /** 0 tumbada … 1 levantada. */
  up: number;
  wantUp: boolean;
  /** Tiempo hasta el próximo cambio automático (modo libre). */
  timer: number;
  /** ms restantes de destello por impacto. */
  flashMs: number;
  flashHead: boolean;
  /** Objetivo actual de una prueba (se resalta). */
  lit: boolean;
  /** Avance del recorrido (m) de las móviles. */
  travel: number;
  /** Instante (reloj del campo) del primer impacto desde vida completa; -1 si intacta. */
  firstHitAt: number;
  lastHitAt: number;
}

export interface TargetHit {
  target: TargetState;
  damage: number;
  /** Zona más valiosa alcanzada (cabeza > pecho > estómago > extremidad). */
  zone: HitZone;
  headshot: boolean;
  dist: number;
  pellets: number;
  killed: boolean;
  /** ms desde el primer impacto (solo si `killed`). */
  ttkMs: number;
  point: Vec3;
}

/** Un perdigón o una onda expansiva que alcanza una diana (solo para dibujarlo). */
export type ImpactListener = (target: TargetState, point: Vec3, dir: Vec3, damage: number, bullet: boolean) => void;

export interface ShotOutcome {
  hits: TargetHit[];
  /** Distancia de cada perdigón a su diana (Infinity si no dio a ninguna). */
  pelletDist: number[];
}

const ZONE_RANK: Record<HitZone, number> = { head: 3, chest: 2, stomach: 1, limb: 0 };

/** Posición de una lanzadera que recorre `span` a velocidad constante e invierte el sentido: −span/2 … +span/2. */
export function shuttle(travel: number, span: number): number {
  if (span <= 0) return 0;
  const m = (((travel + span / 2) % (2 * span)) + 2 * span) % (2 * span);
  return (m <= span ? m : 2 * span - m) - span / 2;
}

export class TargetField {
  readonly targets: TargetState[];
  /** 'free' = ciclo automático; 'test' = las controla una prueba. */
  mode: 'free' | 'test' = 'free';
  /** Las dianas no pierden vida (prueba de seguimiento). */
  invulnerable = false;
  /** Multiplicador de velocidad de las móviles. */
  speedMult = 1;
  /** Reloj interno (ms). */
  now = 0;
  /** Aviso de cada impacto, antes de restar la vida. */
  onImpact: ImpactListener | null = null;
  private readonly live: TargetState[] = [];
  private readonly tmpHit: PlayerHit = { dist: 0, zone: 'chest', part: 'chest', point: { x: 0, y: 0, z: 0 } };

  constructor(defs: readonly RangeTarget[]) {
    this.targets = defs.map((def, i) => ({
      id: i + 1,
      name: def.id,
      def,
      behaviour: def.kind === 'moving' ? 'moving' : 'static',
      pose: { pos: { x: def.pos.x, y: 0, z: def.pos.z }, yaw: Math.PI, stance: 0, height: TARGET_HEIGHT },
      hp: TARGET_HP, up: 1, wantUp: true, timer: 0, flashMs: 0, flashHead: false, lit: false, travel: 0, firstHitAt: -1, lastHitAt: 0,
    }));
    this.setFree();
  }

  byName(name: string): TargetState | undefined { return this.targets.find((x) => x.name === name); }

  /** Práctica libre: todas arriba, con vida completa; algunas fijas pasan a abatibles. */
  setFree(): void {
    this.mode = 'free';
    this.invulnerable = false;
    this.speedMult = 1;
    this.targets.forEach((x, i) => {
      if (x.def.kind === 'static') x.behaviour = FREE_POPUP_IDS.has(x.name) ? 'popup' : 'static';
      this.reset(x);
      x.wantUp = true;
      x.timer = x.behaviour === 'popup' ? POPUP_UP_MS + i * 230 : 0;
    });
  }

  /** Modo prueba: todas abajo hasta que la prueba las levante. */
  setTest(): void {
    this.mode = 'test';
    this.invulnerable = false;
    this.speedMult = 1;
    for (const x of this.targets) { this.reset(x); x.wantUp = false; }
  }

  private reset(x: TargetState): void { x.hp = TARGET_HP; x.firstHitAt = -1; x.lit = false; }

  raise(x: TargetState, lit = true): void { this.reset(x); x.wantUp = true; x.lit = lit; }
  lower(x: TargetState): void { x.wantUp = false; x.lit = false; }

  isUp(x: TargetState): boolean { return x.up >= UP_THRESHOLD; }

  update(dtMs: number): void {
    this.now += dtMs;
    const step = dtMs / FLIP_MS;
    for (let i = 0; i < this.targets.length; i++) {
      const x = this.targets[i] as TargetState;
      if (this.mode === 'free') this.updateFree(x, dtMs);
      x.up = x.wantUp ? Math.min(1, x.up + step) : Math.max(0, x.up - step);
      if (x.flashMs > 0) x.flashMs = Math.max(0, x.flashMs - dtMs);
      if (x.behaviour === 'moving') {
        x.travel += (x.def.moveSpeed ?? 0) * this.speedMult * (dtMs / 1000);
        const o = shuttle(x.travel, x.def.moveSpan ?? 0);
        if (x.def.moveAxis === 'z') x.pose.pos.z = x.def.pos.z + o;
        else x.pose.pos.x = x.def.pos.x + o;
      }
    }
  }

  private updateFree(x: TargetState, dtMs: number): void {
    // Sin recibir impactos recupera la vida: el tiempo de baja mide un solo enfrentamiento.
    if (x.firstHitAt >= 0 && x.hp > 0 && this.now - x.lastHitAt > HEAL_MS) this.reset(x);
    if (x.timer <= 0) return;
    x.timer -= dtMs;
    if (x.timer > 0) return;
    x.timer = 0;
    if (x.wantUp) {
      // Solo las abatibles bajan solas.
      if (x.behaviour === 'popup') { x.wantUp = false; x.timer = POPUP_DOWN_MS; }
    } else {
      this.reset(x);
      x.wantUp = true;
      if (x.behaviour === 'popup') x.timer = POPUP_UP_MS;
    }
  }

  private collectLive(): TargetState[] {
    const l = this.live;
    l.length = 0;
    for (const x of this.targets) if (this.isUp(x)) l.push(x);
    return l;
  }

  /** Resuelve un disparo (todos sus perdigones) contra las dianas con la balística compartida. */
  shoot(world: CollisionWorld, origin: Vec3, pellets: readonly Vec3[], def: Pick<WeaponDef, 'zoneMult'>, stats: WeaponStats): ShotOutcome {
    const live = this.collectLive();
    const pelletDist: number[] = [];
    const acc = new Map<number, TargetHit>();
    for (const dir of pellets) {
      const tr = traceShot(world, origin, dir, stats.maxRange, live, 0);
      const ph = tr.player;
      if (!ph) { pelletDist.push(Infinity); continue; }
      pelletDist.push(ph.dist);
      const dmg = computeHitDamage(def, stats, ph.zone, ph.dist);
      this.onImpact?.(this.targets[ph.id - 1] as TargetState, ph.point, dir, dmg, true);
      let hit = acc.get(ph.id);
      if (!hit) {
        hit = { target: this.targets[ph.id - 1] as TargetState, damage: 0, zone: ph.zone, headshot: false, dist: ph.dist, pellets: 0, killed: false, ttkMs: 0, point: ph.point };
        acc.set(ph.id, hit);
      }
      hit.damage += dmg;
      hit.pellets++;
      if (ph.zone === 'head') hit.headshot = true;
      if (ZONE_RANK[ph.zone] > ZONE_RANK[hit.zone]) { hit.zone = ph.zone; hit.point = ph.point; }
    }
    const hits = [...acc.values()];
    for (const hit of hits) this.applyHit(hit);
    return { hits, pelletDist };
  }

  /** Daño de una explosión (misma atenuación y cobertura que la partida). */
  explode(world: CollisionWorld, center: Vec3, radius: number, damage: number): TargetHit[] {
    const out: TargetHit[] = [];
    if (!(damage > 0) || !(radius > 0)) return out;
    for (const x of this.collectLive()) {
      const f = explosionFalloff(center, radius, x.pose.pos, world, TARGET_HEIGHT);
      const dmg = Math.round(damage * f);
      if (dmg <= 0) continue;
      const p = x.pose.pos;
      const hit: TargetHit = {
        target: x, damage: dmg, zone: 'chest', headshot: false, dist: Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z),
        pellets: 1, killed: false, ttkMs: 0, point: { x: p.x, y: p.y + 1.2, z: p.z },
      };
      if (this.onImpact) {
        const l = Math.hypot(p.x - center.x, p.z - center.z) || 1;
        this.onImpact(x, hit.point, { x: (p.x - center.x) / l, y: 0, z: (p.z - center.z) / l }, dmg, false);
      }
      this.applyHit(hit);
      out.push(hit);
    }
    return out;
  }

  private applyHit(hit: TargetHit): void {
    const x = hit.target;
    if (x.firstHitAt < 0) x.firstHitAt = this.now;
    x.lastHitAt = this.now;
    x.flashMs = FLASH_MS;
    x.flashHead = hit.headshot;
    if (this.invulnerable) return;
    x.hp -= hit.damage;
    if (x.hp > 0) return;
    x.hp = 0;
    hit.killed = true;
    hit.ttkMs = this.now - x.firstHitAt;
    x.wantUp = false;
    x.lit = false;
    if (this.mode === 'free') x.timer = REARM_MS;
  }

  /** ¿A qué apunta el rayo? (sin asignaciones; `null` si a ninguna diana levantada). */
  aimedAt(origin: Vec3, dir: Vec3, maxDist: number): TargetState | null {
    let best: TargetState | null = null;
    let limit = maxDist;
    for (let i = 0; i < this.targets.length; i++) {
      const x = this.targets[i] as TargetState;
      if (!this.isUp(x)) continue;
      const h = raycastPlayer(origin, dir, limit, x.pose, this.tmpHit);
      if (h && h.dist <= limit) { limit = h.dist; best = x; }
    }
    return best;
  }
}
