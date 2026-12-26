import type { Vec3 } from '../types/math';
import type { AttachmentDef, StatModKey, WeaponDef, WeaponStats } from '../types/content';
import { Btn } from '../constants/index';
import { DETONATE_MS, HANDS, releaseFrac, type HandsReady, type HandsUse } from './hands';
import type { InputCmd } from './input';
import type { Stance } from './movement';
import { hash4, hashToUnit } from './rng';
import { DEG2RAD, TAU } from './vec';

/**
 * Máquina de estados de armas (cadencia, ráfaga, cerrojo, recarga táctica/vacía, cambio de arma, ADS,
 * cuerpo a cuerpo, inspección) y dispersión determinista. El retroceso visual lo aplica el cliente.
 * Tiempos en milisegundos. Todos los contadores "…LeftMs" avanzan al FINAL del paso (las acciones
 * ocurren al inicio del intervalo [t, t+dt]).
 */

export const WEAPON_TUNING = {
  /** Bloqueo de disparo tras golpe cuerpo a cuerpo. */
  meleeMs: 350,
  meleeCooldownMs: 700,
  inspectMs: 4400,
  /** Fracción de la recarga en la que la munición entra en el cargador (cancelar después conserva la munición). */
  reloadCommitFrac: 0.8,
  /** Ventana para recordar un clic semi/cerrojo/ráfaga hecho justo antes de que termine el enfriamiento. */
  fireBufferMs: 120,
  /** Fracción del cargador por debajo de la cual se emite lowAmmo. */
  lowAmmoFrac: 0.25,
  /** Salir de ADS es más rápido que entrar. */
  adsOutSpeedMult: 1.33,
  /** Aumento máximo de la dispersión de cadera al moverse (0.6 = +60% a velocidad completa). */
  spreadMoveHipMult: 0.6,
  spreadCrouchMult: 0.8,
  spreadProneMult: 0.6,
  spreadAirMult: 1.8,
  maxSpreadDeg: 30,
  /** Cambiar de arma: guardar la que se lleva (fracción de su `switchMs`) y sacar la otra (fracción del suyo). */
  holsterFrac: 0.5,
  drawFrac: 1.25,
  /** Arma recién recibida (reaparecer, subir de nivel en Juego de armas): además se monta. */
  chamberMs: 320,
  /** Pausa tras la baja antes de soltar el arma, al subir de nivel en Juego de armas. */
  swapBeatMs: 240,
  /** Tecla pulsada con las manos ocupadas: se recuerda este tiempo. */
  handsBufferMs: 450,
} as const;

const EPS_MS = 1e-6;

// ============================================================ estadísticas

/**
 * Aplica los multiplicadores de los accesorios (en orden) sobre def.stats y acota a rangos sanos.
 * Un accesorio con opticZoom sustituye adsZoom (gana el último).
 */
export function resolveWeaponStats(def: Pick<WeaponDef, 'stats'>, attachments: readonly AttachmentDef[]): WeaponStats {
  const s: WeaponStats = { ...def.stats };
  let opticZoom: number | undefined;
  for (const a of attachments) {
    const mods = a.mods;
    for (const key in mods) {
      const k = key as StatModKey;
      const m = mods[k];
      if (typeof m === 'number' && Number.isFinite(m) && m > 0 && k in s) s[k] *= m;
    }
    if (typeof a.opticZoom === 'number' && Number.isFinite(a.opticZoom)) opticZoom = a.opticZoom;
  }
  if (opticZoom !== undefined) s.adsZoom = opticZoom;

  const c = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? (v < lo ? lo : v > hi ? hi : v) : lo);
  s.damage = c(s.damage, 1, 10000);
  s.minDamage = c(s.minDamage, 0, s.damage);
  s.rangeStart = c(s.rangeStart, 0, 1000);
  s.rangeEnd = c(s.rangeEnd, s.rangeStart, 2000);
  s.maxRange = c(s.maxRange, 1, 2000);
  s.rpm = c(s.rpm, 20, 2400);
  s.magSize = Math.round(c(s.magSize, 1, 1000));
  s.reserveAmmo = Math.round(c(s.reserveAmmo, 0, 10000));
  s.reloadMs = c(s.reloadMs, 100, 20000);
  s.reloadEmptyMs = c(s.reloadEmptyMs, 100, 20000);
  s.adsMs = c(s.adsMs, 30, 5000);
  s.moveSpeedMult = c(s.moveSpeedMult, 0.5, 1.3);
  s.adsMoveMult = c(s.adsMoveMult, 0.2, 1);
  s.switchMs = c(s.switchMs, 50, 5000);
  s.sprintToFireMs = c(s.sprintToFireMs, 0, 3000);
  s.recoilVert = c(s.recoilVert, 0, 90);
  s.recoilHoriz = c(s.recoilHoriz, 0, 90);
  s.recoilRecovery = c(s.recoilRecovery, 0, 10000);
  s.hipSpread = c(s.hipSpread, 0, WEAPON_TUNING.maxSpreadDeg);
  s.adsSpread = c(s.adsSpread, 0, WEAPON_TUNING.maxSpreadDeg);
  s.adsZoom = c(s.adsZoom, 0.1, 1);
  s.soundRange = c(s.soundRange, 0, 1000);
  return s;
}

/** Intervalo entre disparos (ms). */
export function fireIntervalMs(stats: Pick<WeaponStats, 'rpm'>): number {
  return 60000 / Math.max(1, stats.rpm);
}

/** Multiplicador de velocidad de movimiento por ADS: lerp(1, adsMoveMult, adsT). Para MoveParams.adsMult. */
export function adsMoveMultiplier(stats: Pick<WeaponStats, 'adsMoveMult'>, adsT: number): number {
  return 1 + (stats.adsMoveMult - 1) * (adsT < 0 ? 0 : adsT > 1 ? 1 : adsT);
}

/**
 * Dispersión (grados, semiángulo del cono): lerp(hip×(1+0.6·moving), ads, adsT) × postura
 * (agachado 0.8, tumbado 0.6) × 1.8 si en el aire o deslizando.
 */
export function computeSpreadDeg(
  stats: Pick<WeaponStats, 'hipSpread' | 'adsSpread'>,
  adsT: number,
  moving: number,
  stance: Stance,
  airborne: boolean,
  sliding: boolean,
): number {
  const T = WEAPON_TUNING;
  const mv = moving < 0 ? 0 : moving > 1 ? 1 : moving;
  const a = adsT < 0 ? 0 : adsT > 1 ? 1 : adsT;
  const hip = stats.hipSpread * (1 + T.spreadMoveHipMult * mv);
  let s = hip + (stats.adsSpread - hip) * a;
  if (stance === 1) s *= T.spreadCrouchMult;
  else if (stance === 2) s *= T.spreadProneMult;
  if (airborne || sliding) s *= T.spreadAirMult;
  return s < 0 ? 0 : s > T.maxSpreadDeg ? T.maxSpreadDeg : s;
}

/**
 * Dirección unitaria de una bala/perdigón con dispersión determinista: uniforme dentro del cono de
 * semiángulo `spreadDeg` alrededor de dirFromYawPitch(yaw, pitch). Mismo (seed, shotIndex, pelletIndex)
 * → mismo resultado en cliente y servidor.
 */
export function spreadDirection(
  yaw: number,
  pitch: number,
  spreadDeg: number,
  seed: number,
  shotIndex: number,
  pelletIndex: number,
  out: Vec3 = { x: 0, y: 0, z: 0 },
): Vec3 {
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  let fx = sy * cp;
  let fy = sp;
  let fz = cy * cp;
  const sd = spreadDeg > 0 ? (spreadDeg > 89 ? 89 : spreadDeg) : 0;
  if (sd > 0) {
    const u1 = hashToUnit(hash4(seed, shotIndex, pelletIndex, 0x51ed27));
    const u2 = hashToUnit(hash4(seed, shotIndex, pelletIndex, 0x2a7f13));
    const ang = sd * DEG2RAD * Math.sqrt(u2);
    const theta = TAU * u1;
    const off = Math.tan(ang);
    const ox = Math.cos(theta) * off;
    const oy = Math.sin(theta) * off;
    // right = (cos yaw, 0, -sin yaw); up = (-sin yaw·sin pitch, cos pitch, -cos yaw·sin pitch)
    fx += cy * ox - sy * sp * oy;
    fy += cp * oy;
    fz += -sy * ox - cy * sp * oy;
    const inv = 1 / Math.sqrt(fx * fx + fy * fy + fz * fz);
    fx *= inv;
    fy *= inv;
    fz *= inv;
  }
  out.x = fx;
  out.y = fy;
  out.z = fz;
  return out;
}

// ============================================================ runtime

export type WeaponSlot = 0 | 1;
/** Campos de WeaponDef que necesita la máquina de estados (una WeaponDef completa es válida). */
export type WeaponFireDef = Pick<WeaponDef, 'fireMode' | 'burstCount' | 'burstDelayMs' | 'pellets'>;

export interface WeaponRuntime {
  active: WeaponSlot;
  ammo: [number, number];
  reserve: [number, number];
  /** Tiempo hasta el siguiente disparo permitido (puede ser ligeramente negativo durante fuego sostenido). */
  fireCooldownMs: number;
  reloadLeftMs: number;
  reloadTotalMs: number;
  /** La recarga en curso es la de cargador vacío. */
  reloadEmpty: boolean;
  /** La munición ya entró en el cargador (punto de no retorno de la recarga). */
  reloadCommitted: boolean;
  switchLeftMs: number;
  switchTotalMs: number;
  /** Ranura destino del cambio en curso. */
  switchTo: WeaponSlot;
  /** `switchLeftMs` en el que la vieja ya está guardada y aparece la nueva. */
  switchSwapMs: number;
  /** El arma que sale es nueva en las manos: al sacarla se monta. */
  switchFresh: boolean;
  /** Qué hacen las manos además de sostener el arma (`HANDS`), y cuánto les queda. */
  busy: number;
  busyLeftMs: number;
  busyTotalMs: number;
  /** Última tecla pulsada con las manos ocupadas, y lo que falta para olvidarla. */
  nextBtn: number;
  nextBtnMs: number;
  /** Retardo sprint→disparo restante. */
  sprintRecoverMs: number;
  /** Disparos pendientes de la ráfaga en curso. */
  burstLeft: number;
  burstCooldownMs: number;
  /** Progreso de apuntado 0..1. */
  adsT: number;
  /** Contador monótono de disparos (ambas armas) para la dispersión determinista. */
  shotIndex: number;
  /** Gatillo enclavado: semi/cerrojo/ráfaga requieren soltar FIRE. */
  triggerLatch: boolean;
  meleeLeftMs: number;
  meleeCooldownMs: number;
  inspectLeftMs: number;
  /** Animación de cerrojo restante (cerrojo). */
  boltLeftMs: number;
  fireBufferMs: number;
  /** Botones del paso anterior (flancos). */
  prevBtn: number;
}

export interface WeaponCtx {
  stats: readonly [WeaponStats, WeaponStats];
  defs: readonly [WeaponFireDef, WeaponFireDef];
  sprinting: boolean;
  sliding: boolean;
  airborne: boolean;
  stance: Stance;
  /** Velocidad horizontal como fracción de la de carrera (0..1). */
  moving: number;
  /** false mientras se encarama / aturdido / muerto: pausa recarga y cambio, sin disparo ni ADS. */
  canAct: boolean;
  /** La reserva no se consume (sigue habiendo que recargar). */
  infiniteAmmo: boolean;
  /** PerkEffects.switchSpeedMult (2 = el doble de rápido). */
  switchSpeedMult: number;
  adsAllowed: boolean;
  /** Semilla por jugador para la dispersión. */
  seed: number;
  /** Parado antes de la ronda: `canAct` es false, pero el arma se termina de sacar. */
  frozen?: boolean;
  /** Equipamiento y habilidad que se pueden usar. */
  hands?: HandsReady;
}

export interface ShotEvent {
  shotIndex: number;
  slot: WeaponSlot;
  spreadDeg: number;
  /** Direcciones unitarias (1 por perdigón; 1 para armas normales). */
  pellets: Vec3[];
}

export interface WeaponEvents {
  shots: ShotEvent[];
  reloadStart: boolean;
  /** La munición entró en el cargador este paso. */
  reloadCommit: boolean;
  reloadDone: boolean;
  reloadCancel: boolean;
  switchStart: boolean;
  switchDone: boolean;
  dryFire: boolean;
  meleeSwing: boolean;
  inspectStart: boolean;
  inspectCancel: boolean;
  lowAmmo: boolean;
  /** Empieza un gesto (`HANDS`; 0 = ninguno). */
  handsStart: number;
  /** El gesto llega a su efecto: la mano suelta el objeto o aprieta el botón (`HANDS`; 0 = ninguno). */
  handsRelease: number;
}

export function createWeaponEvents(): WeaponEvents {
  return {
    shots: [],
    reloadStart: false,
    reloadCommit: false,
    reloadDone: false,
    reloadCancel: false,
    switchStart: false,
    switchDone: false,
    dryFire: false,
    meleeSwing: false,
    inspectStart: false,
    inspectCancel: false,
    lowAmmo: false,
    handsStart: 0,
    handsRelease: 0,
  };
}

function resetWeaponEvents(ev: WeaponEvents): void {
  ev.shots.length = 0;
  ev.reloadStart = false;
  ev.reloadCommit = false;
  ev.reloadDone = false;
  ev.reloadCancel = false;
  ev.switchStart = false;
  ev.switchDone = false;
  ev.dryFire = false;
  ev.meleeSwing = false;
  ev.inspectStart = false;
  ev.inspectCancel = false;
  ev.lowAmmo = false;
  ev.handsStart = 0;
  ev.handsRelease = 0;
}

export function createWeaponRuntime(primaryStats: WeaponStats, secondaryStats: WeaponStats): WeaponRuntime {
  return {
    active: 0,
    ammo: [primaryStats.magSize, secondaryStats.magSize],
    reserve: [primaryStats.reserveAmmo, secondaryStats.reserveAmmo],
    fireCooldownMs: 0,
    reloadLeftMs: 0,
    reloadTotalMs: 0,
    reloadEmpty: false,
    reloadCommitted: false,
    switchLeftMs: 0,
    switchTotalMs: 0,
    switchTo: 0,
    switchSwapMs: 0,
    switchFresh: false,
    busy: HANDS.NONE,
    busyLeftMs: 0,
    busyTotalMs: 0,
    nextBtn: 0,
    nextBtnMs: 0,
    sprintRecoverMs: 0,
    burstLeft: 0,
    burstCooldownMs: 0,
    adsT: 0,
    shotIndex: 0,
    triggerLatch: false,
    meleeLeftMs: 0,
    meleeCooldownMs: 0,
    inspectLeftMs: 0,
    boltLeftMs: 0,
    fireBufferMs: 0,
    prevBtn: 0,
  };
}

export function isReloading(rt: WeaponRuntime): boolean {
  return rt.reloadLeftMs > 0;
}

export function isSwitching(rt: WeaponRuntime): boolean {
  return rt.switchLeftMs > 0;
}

/** Ranura cuya arma se ve en las manos: la vieja hasta que está guardada, después la nueva. */
export function heldSlot(rt: WeaponRuntime): WeaponSlot {
  return rt.switchLeftMs > 0 && rt.switchLeftMs <= rt.switchSwapMs ? rt.switchTo : rt.active;
}

/**
 * Saca un arma recién recibida: `from` es la que hay que guardar antes (null al reaparecer, con las manos vacías).
 * Hasta que no está montada no dispara.
 */
export function drawFresh(rt: WeaponRuntime, stats: readonly [WeaponStats, WeaponStats], slot: WeaponSlot, from: WeaponStats | null, speedMult = 1): void {
  const T = WEAPON_TUNING;
  const k = 1 / Math.max(0.1, speedMult);
  rt.active = slot;
  rt.switchTo = slot;
  rt.switchSwapMs = (stats[slot].switchMs * T.drawFrac + T.chamberMs) * k;
  rt.switchTotalMs = rt.switchSwapMs + (from ? T.swapBeatMs + from.switchMs * T.holsterFrac * k : 0);
  rt.switchLeftMs = rt.switchTotalMs;
  rt.switchFresh = true;
}

/** ¿Pueden empezar otro gesto? */
export function handsFree(rt: WeaponRuntime): boolean {
  return rt.busyLeftMs <= 0 && rt.switchLeftMs <= 0 && rt.meleeLeftMs <= 0;
}

/** Empieza un gesto de `ms`; deja lo que se estuviera haciendo con el arma. */
export function startHands(rt: WeaponRuntime, use: HandsUse, ms: number, ev: WeaponEvents | null = null): void {
  if (rt.reloadLeftMs > 0) {
    rt.reloadLeftMs = 0;
    rt.reloadCommitted = false;
    if (ev) ev.reloadCancel = true;
  }
  rt.inspectLeftMs = 0;
  rt.burstLeft = 0;
  rt.fireBufferMs = 0;
  rt.busy = use;
  rt.busyTotalMs = ms;
  rt.busyLeftMs = ms;
  if (ev) ev.handsStart = use;
}

/** Recarga máxima (ammo/reserve) p.ej. al recoger munición o reaparecer. */
export function refillAmmo(rt: WeaponRuntime, stats: readonly [WeaponStats, WeaponStats]): void {
  rt.ammo[0] = stats[0].magSize;
  rt.ammo[1] = stats[1].magSize;
  rt.reserve[0] = stats[0].reserveAmmo;
  rt.reserve[1] = stats[1].reserveAmmo;
}

/** Acciones que necesitan las manos libres. */
const HANDS_MASK = Btn.MELEE | Btn.SWITCH | Btn.SLOT1 | Btn.SLOT2 | Btn.LETHAL | Btn.TACTICAL | Btn.ABILITY;

const INSPECT_CANCEL_MASK =
  Btn.FIRE | Btn.ADS | Btn.RELOAD | Btn.MELEE | Btn.SWITCH | Btn.SLOT1 | Btn.SLOT2 | Btn.LETHAL | Btn.TACTICAL | Btn.SPRINT;

function canStartReload(rt: WeaponRuntime, ctx: WeaponCtx, st: WeaponStats): boolean {
  const slot = rt.active;
  return (
    ctx.canAct &&
    rt.switchLeftMs <= 0 &&
    rt.meleeLeftMs <= 0 &&
    rt.busyLeftMs <= 0 &&
    rt.reloadLeftMs <= 0 &&
    rt.ammo[slot] < st.magSize &&
    (ctx.infiniteAmmo || rt.reserve[slot] > 0)
  );
}

function startReload(rt: WeaponRuntime, st: WeaponStats, ev: WeaponEvents): void {
  const empty = rt.ammo[rt.active] <= 0;
  const total = empty ? st.reloadEmptyMs : st.reloadMs;
  rt.reloadEmpty = empty;
  rt.reloadTotalMs = total;
  rt.reloadLeftMs = total;
  rt.reloadCommitted = false;
  rt.burstLeft = 0;
  rt.inspectLeftMs = 0;
  rt.fireBufferMs = 0;
  ev.reloadStart = true;
}

function commitReload(rt: WeaponRuntime, ctx: WeaponCtx, st: WeaponStats, ev: WeaponEvents): void {
  const slot = rt.active;
  const need = Math.max(0, st.magSize - rt.ammo[slot]);
  const take = ctx.infiniteAmmo ? need : Math.min(need, rt.reserve[slot]);
  rt.ammo[slot] += take;
  if (!ctx.infiniteAmmo) rt.reserve[slot] -= take;
  rt.reloadCommitted = true;
  ev.reloadCommit = true;
}

function cancelReload(rt: WeaponRuntime, ev: WeaponEvents): void {
  if (rt.reloadLeftMs <= 0) return;
  rt.reloadLeftMs = 0;
  rt.reloadCommitted = false;
  ev.reloadCancel = true;
}

function shoot(
  rt: WeaponRuntime,
  cmd: InputCmd,
  ctx: WeaponCtx,
  slot: WeaponSlot,
  def: WeaponFireDef,
  spreadDeg: number,
  ev: WeaponEvents,
): void {
  const idx = rt.shotIndex;
  rt.shotIndex = idx + 1;
  const n = Math.max(1, Math.floor(def.pellets ?? 1));
  const pellets: Vec3[] = [];
  for (let k = 0; k < n; k++) pellets.push(spreadDirection(cmd.yaw, cmd.pitch, spreadDeg, ctx.seed, idx, k));
  ev.shots.push({ shotIndex: idx, slot, spreadDeg, pellets });
  rt.ammo[slot] -= 1;
}

/**
 * Avanza el arma `dtMs` milisegundos con el input del paso. Muta `rt`. Devuelve eventos
 * (reutiliza `out` si se pasa; su array `shots` se vacía).
 */
export function stepWeapon(
  rt: WeaponRuntime,
  cmd: InputCmd,
  ctx: WeaponCtx,
  dtMs: number,
  out: WeaponEvents = createWeaponEvents(),
): WeaponEvents {
  const ev = out;
  resetWeaponEvents(ev);
  const T = WEAPON_TUNING;
  const btn = cmd.btn | 0;
  let pressed = btn & ~(rt.prevBtn | 0);
  rt.prevBtn = btn;
  const dt = dtMs > 0 && Number.isFinite(dtMs) ? dtMs : 0;
  const canAct = ctx.canAct;
  const fireHeld = (btn & Btn.FIRE) !== 0;
  const firePressed = (pressed & Btn.FIRE) !== 0;

  // ---- lo que se pulsa con las manos ocupadas se hace al quedar libres, si no ha pasado mucho
  if ((pressed & HANDS_MASK) !== 0 && !handsFree(rt)) {
    rt.nextBtn = pressed & HANDS_MASK;
    rt.nextBtnMs = T.handsBufferMs;
    pressed &= ~HANDS_MASK;
  } else if (rt.nextBtn !== 0 && canAct && handsFree(rt)) {
    pressed |= rt.nextBtn;
    rt.nextBtn = 0;
    rt.nextBtnMs = 0;
  }

  if (ctx.sprinting) rt.sprintRecoverMs = ctx.stats[rt.active].sprintToFireMs;

  // ---- inspección: cualquier acción la cancela
  if (rt.inspectLeftMs > 0) {
    if (!canAct || ctx.sprinting || (pressed & INSPECT_CANCEL_MASK) !== 0 || (btn & (Btn.FIRE | Btn.ADS)) !== 0) {
      rt.inspectLeftMs = 0;
      ev.inspectCancel = true;
    }
  }

  // ---- cambio de arma
  if (canAct && handsFree(rt)) {
    let target = -1;
    if ((pressed & Btn.SWITCH) !== 0) target = rt.active === 0 ? 1 : 0;
    if ((pressed & Btn.SLOT1) !== 0) target = rt.active !== 0 ? 0 : -1;
    if ((pressed & Btn.SLOT2) !== 0) target = rt.active !== 1 ? 1 : -1;
    if (target >= 0) {
      const to: WeaponSlot = target === 0 ? 0 : 1;
      cancelReload(rt, ev);
      rt.inspectLeftMs = 0;
      rt.burstLeft = 0;
      rt.fireBufferMs = 0;
      rt.switchTo = to;
      const k = 1 / Math.max(0.1, ctx.switchSpeedMult);
      rt.switchSwapMs = ctx.stats[to].switchMs * T.drawFrac * k;
      rt.switchTotalMs = rt.switchSwapMs + ctx.stats[rt.active].switchMs * T.holsterFrac * k;
      rt.switchFresh = false;
      rt.switchLeftMs = rt.switchTotalMs;
      ev.switchStart = true;
    }
  }

  // ---- equipamiento y habilidad
  const hands = ctx.hands;
  if (hands && canAct && (pressed & (Btn.LETHAL | Btn.TACTICAL | Btn.ABILITY)) !== 0 && handsFree(rt)) {
    if ((pressed & Btn.LETHAL) !== 0 && hands.detonate) startHands(rt, HANDS.DETONATE, DETONATE_MS, ev);
    else if ((pressed & Btn.LETHAL) !== 0 && hands.lethal > 0) startHands(rt, HANDS.LETHAL, hands.lethal, ev);
    else if ((pressed & Btn.TACTICAL) !== 0 && hands.tactical > 0) startHands(rt, HANDS.TACTICAL, hands.tactical, ev);
    else if ((pressed & Btn.ABILITY) !== 0 && hands.ability > 0) startHands(rt, HANDS.ABILITY, hands.ability, ev);
  }
  const busy = rt.busyLeftMs > 0;

  const slot = rt.active;
  const st = ctx.stats[slot];
  const def = ctx.defs[slot];
  const switching = rt.switchLeftMs > 0;

  // ---- cuerpo a cuerpo
  if ((pressed & Btn.MELEE) !== 0 && canAct && !switching && !busy && rt.meleeCooldownMs <= 0) {
    cancelReload(rt, ev);
    rt.burstLeft = 0;
    rt.inspectLeftMs = 0;
    rt.meleeLeftMs = T.meleeMs;
    rt.meleeCooldownMs = T.meleeCooldownMs;
    ev.meleeSwing = true;
  }

  // ---- recarga manual
  if ((pressed & Btn.RELOAD) !== 0 && canStartReload(rt, ctx, st)) startReload(rt, st, ev);

  // ---- ADS
  const wantAds =
    (btn & Btn.ADS) !== 0 && ctx.adsAllowed && canAct && !ctx.sprinting && !switching && !busy && rt.meleeLeftMs <= 0;
  if (wantAds) rt.adsT = Math.min(1, rt.adsT + dt / Math.max(1, st.adsMs));
  else rt.adsT = Math.max(0, rt.adsT - (dt * T.adsOutSpeedMult) / Math.max(1, st.adsMs));

  // ---- disparo
  if (!fireHeld) rt.triggerLatch = false;
  const interval = fireIntervalMs(st);
  const blocked = !canAct || switching || busy || rt.meleeLeftMs > 0 || ctx.sprinting || rt.sprintRecoverMs > 0;
  const mode = def.fireMode;
  const ammoBefore = rt.ammo[slot];
  let sustain = false;
  if (blocked) {
    rt.burstLeft = 0;
  } else {
    if (firePressed && mode !== 'auto' && rt.fireCooldownMs > EPS_MS && rt.fireCooldownMs <= T.fireBufferMs) {
      rt.fireBufferMs = T.fireBufferMs;
    }
    const spread = computeSpreadDeg(st, rt.adsT, ctx.moving, ctx.stance, ctx.airborne, ctx.sliding);
    if (rt.burstLeft > 0) {
      // Ráfaga en curso: continúa aunque se suelte el gatillo.
      if (rt.reloadLeftMs <= 0) {
        while (rt.burstLeft > 0 && rt.fireCooldownMs <= EPS_MS && rt.ammo[slot] > 0) {
          shoot(rt, cmd, ctx, slot, def, spread, ev);
          rt.burstLeft--;
          rt.fireCooldownMs += interval;
        }
        if (rt.ammo[slot] <= 0) rt.burstLeft = 0;
        if (rt.burstLeft === 0) rt.burstCooldownMs = def.burstDelayMs ?? 0;
        sustain = rt.burstLeft > 0;
      } else {
        rt.burstLeft = 0;
      }
    } else {
      const trigger = mode === 'auto' ? fireHeld : (fireHeld && !rt.triggerLatch) || rt.fireBufferMs > 0;
      if (trigger) {
        // Cancelación controlada: un nuevo apretón de gatillo con munición cancela la recarga.
        if (rt.reloadLeftMs > 0 && firePressed && rt.ammo[slot] > 0) cancelReload(rt, ev);
        if (rt.reloadLeftMs <= 0) {
          if (rt.ammo[slot] <= 0) {
            if (!rt.triggerLatch || firePressed) ev.dryFire = true;
            rt.triggerLatch = true;
            rt.fireBufferMs = 0;
            if (canStartReload(rt, ctx, st)) startReload(rt, st, ev);
          } else if (rt.fireCooldownMs <= EPS_MS && (mode !== 'burst' || rt.burstCooldownMs <= 0)) {
            rt.inspectLeftMs = 0;
            if (mode === 'auto') {
              while (rt.fireCooldownMs <= EPS_MS && rt.ammo[slot] > 0) {
                shoot(rt, cmd, ctx, slot, def, spread, ev);
                rt.fireCooldownMs += interval;
              }
              sustain = rt.ammo[slot] > 0;
            } else if (mode === 'burst') {
              rt.burstLeft = Math.max(1, Math.floor(def.burstCount ?? 3));
              rt.triggerLatch = true;
              rt.fireBufferMs = 0;
              while (rt.burstLeft > 0 && rt.fireCooldownMs <= EPS_MS && rt.ammo[slot] > 0) {
                shoot(rt, cmd, ctx, slot, def, spread, ev);
                rt.burstLeft--;
                rt.fireCooldownMs += interval;
              }
              if (rt.ammo[slot] <= 0) rt.burstLeft = 0;
              if (rt.burstLeft === 0) rt.burstCooldownMs = def.burstDelayMs ?? 0;
              sustain = rt.burstLeft > 0;
            } else {
              shoot(rt, cmd, ctx, slot, def, spread, ev);
              rt.fireCooldownMs += interval;
              rt.triggerLatch = true;
              rt.fireBufferMs = 0;
              if (mode === 'bolt') rt.boltLeftMs = interval;
            }
          } else if (mode === 'auto') {
            sustain = true; // esperando al siguiente disparo con el gatillo apretado
          }
        }
      }
    }
  }
  if (ev.shots.length > 0) {
    const thr = Math.max(1, Math.floor(st.magSize * T.lowAmmoFrac));
    if (ammoBefore > thr && rt.ammo[slot] <= thr) ev.lowAmmo = true;
  }

  // ---- inspección (solo en reposo)
  if (
    (pressed & Btn.INSPECT) !== 0 &&
    canAct &&
    !switching &&
    !busy &&
    rt.reloadLeftMs <= 0 &&
    rt.meleeLeftMs <= 0 &&
    !ctx.sprinting &&
    rt.adsT <= 0 &&
    !fireHeld &&
    ev.shots.length === 0
  ) {
    rt.inspectLeftMs = T.inspectMs;
    ev.inspectStart = true;
  }

  // ================= avance del tiempo (fin del intervalo) =================
  if (dt > 0) {
    // Enfriamiento de disparo: conserva el sobrante solo durante fuego sostenido (cadencia exacta).
    rt.fireCooldownMs -= dt;
    if (!sustain && rt.fireCooldownMs < 0) rt.fireCooldownMs = 0;
    else if (rt.fireCooldownMs < -2 * dt) rt.fireCooldownMs = -2 * dt;

    if (rt.burstCooldownMs > 0) rt.burstCooldownMs = Math.max(0, rt.burstCooldownMs - dt);
    if (rt.boltLeftMs > 0) rt.boltLeftMs = Math.max(0, rt.boltLeftMs - dt);
    if (rt.fireBufferMs > 0) rt.fireBufferMs = Math.max(0, rt.fireBufferMs - dt);
    if (rt.meleeLeftMs > 0) rt.meleeLeftMs = Math.max(0, rt.meleeLeftMs - dt);
    if (rt.meleeCooldownMs > 0) rt.meleeCooldownMs = Math.max(0, rt.meleeCooldownMs - dt);
    if (rt.inspectLeftMs > 0 && !ev.inspectStart) rt.inspectLeftMs = Math.max(0, rt.inspectLeftMs - dt);
    if (!ctx.sprinting && rt.sprintRecoverMs > 0) rt.sprintRecoverMs = Math.max(0, rt.sprintRecoverMs - dt);

    if (canAct && rt.reloadLeftMs > 0) {
      rt.reloadLeftMs -= dt;
      if (!rt.reloadCommitted && rt.reloadLeftMs <= rt.reloadTotalMs * (1 - T.reloadCommitFrac) + EPS_MS) {
        commitReload(rt, ctx, st, ev);
      }
      if (rt.reloadLeftMs <= EPS_MS) {
        rt.reloadLeftMs = 0;
        if (!rt.reloadCommitted) commitReload(rt, ctx, st, ev);
        rt.reloadCommitted = false;
        ev.reloadDone = true;
      }
    }

    if (rt.nextBtnMs > 0) {
      rt.nextBtnMs = Math.max(0, rt.nextBtnMs - dt);
      if (rt.nextBtnMs <= 0) rt.nextBtn = 0;
    }

    if (canAct && rt.busyLeftMs > 0) {
      const mark = rt.busyTotalMs * (1 - releaseFrac(rt.busy));
      const was = rt.busyLeftMs;
      rt.busyLeftMs = was - dt;
      if (was > mark && rt.busyLeftMs <= mark) ev.handsRelease = rt.busy;
      if (rt.busyLeftMs <= EPS_MS) {
        rt.busyLeftMs = 0;
        rt.busy = HANDS.NONE;
        rt.triggerLatch = fireHeld;
      }
    }

    if ((canAct || ctx.frozen === true) && rt.switchLeftMs > 0) {
      rt.switchLeftMs -= dt;
      if (rt.switchLeftMs <= EPS_MS) {
        rt.switchLeftMs = 0;
        rt.switchFresh = false;
        rt.active = rt.switchTo;
        rt.fireCooldownMs = 0;
        rt.burstLeft = 0;
        rt.burstCooldownMs = 0;
        rt.boltLeftMs = 0;
        rt.triggerLatch = fireHeld;
        ev.switchDone = true;
      }
    }
  }
  return ev;
}
