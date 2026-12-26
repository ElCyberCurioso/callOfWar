/**
 * Interest management: per-viewer snapshots never contain hidden enemies. An enemy is sent only when
 * visible from the viewer's eye (sight-mask raycasts to head/chest/feet, smoke blocks), very close,
 * legitimately revealed (radar/pulse/sensor/fire, respecting radarImmune & jamming) or within a short
 * grace period after last visibility. Enemy hp is never sent.
 */
import type { EntityState, PlayerPublic, SelfState, SnapshotData } from '../types/game';
import { PF } from '../types/game';
import type { Vec3 } from '../types/math';
import type { MoveState } from '../sim/movement';
import { heldSlot, type WeaponRuntime } from '../sim/weapon';
import { hasArmedCharge } from './equipment';
import type { Game, SimEntity, SimPlayer } from './state';
import { ES, groupOf } from './state';
import { GAME_TUNING } from './tuning';
import { entityPublic } from './entities';
import { publicFlags } from './players';
import { canSeePlayer, distSq3, playerEye, roundV, sightClear } from './util';
import { RoundsMode } from './modes/rounds';

const _eye = { x: 0, y: 0, z: 0 };

/** Line of sight from a's eye to any of b's points, cached per simulation tick. */
export function losCached(g: Game, a: SimPlayer, b: SimPlayer): boolean {
  if (g.visCacheTick !== g.tick) {
    g.visCache.clear();
    g.visCacheTick = g.tick;
  }
  const key = a.id * 65536 + (b.id & 0xffff);
  const c = g.visCache.get(key);
  if (c !== undefined) return c === 1;
  playerEye(a, _eye);
  const vis = canSeePlayer(g, _eye, b);
  g.visCache.set(key, vis ? 1 : 0);
  return vis;
}

function copyMove(m: MoveState): MoveState {
  return {
    ...m,
    pos: { ...m.pos },
    vel: { ...m.vel },
    mantleFrom: { ...m.mantleFrom },
    mantleTo: { ...m.mantleTo },
  };
}

function copyWeapon(w: WeaponRuntime): WeaponRuntime {
  return { ...w, ammo: [w.ammo[0], w.ammo[1]], reserve: [w.reserve[0], w.reserve[1]] };
}

export function buildSelf(g: Game, p: SimPlayer): SelfState {
  const lo = p.lo;
  const T = g.time;
  const canRespawn = g.modeCtl.canRespawn(g, p);
  return {
    id: p.id,
    alive: p.alive,
    hp: Math.ceil(p.hp),
    maxHp: p.maxHp,
    armor: Math.ceil(p.armor),
    move: copyMove(p.move),
    weapon: copyWeapon(p.weapon),
    weapons: [lo.weaponIds[0], lo.weaponIds[1]],
    loadoutVersion: p.loadoutVersion,
    lethal: { id: lo.lethal ?? lo.loadout.lethal, count: p.lethalCount, armed: hasArmedCharge(g, p) },
    tactical: { id: lo.tactical ?? lo.loadout.tactical, count: p.tacticalCount },
    ability: {
      id: lo.ability,
      cooldownMs: Math.ceil(p.abilityCooldownMs),
      activeMs: Math.ceil(p.abilityActiveMs),
      ready: lo.ability !== null && p.abilityCooldownMs <= 0 && g.rules.abilities,
    },
    streakPoints: p.streakPoints,
    streakSlots: [lo.streaks[0], lo.streaks[1], lo.streaks[2]],
    streakReady: [p.streakReady[0], p.streakReady[1], p.streakReady[2]],
    effects: {
      blindMs: Math.ceil(p.fx.blindMs),
      stunMs: Math.ceil(p.fx.stunMs),
      empMs: Math.ceil(p.fx.empMs),
      boostMs: Math.ceil(p.fx.boostMs),
      armorMs: Math.ceil(p.fx.armorMs),
      inSmoke: p.fx.inSmoke,
      jammed: p.fx.jammed || (g.jammedUntil.get(groupOf(g, p)) ?? 0) > T,
    },
    respawnInMs: p.alive ? 0 : canRespawn ? Math.max(0, Math.ceil(p.respawnAllowedAt - T)) : -1,
    gunLevel: p.gunLevel,
    spectating: p.spectating,
  };
}

/**
 * QUIET tells the listener to play this player's movement softer. It is only set while they are making noise
 * within earshot, i.e. when a normal player would hear how loud they are; never otherwise, so it does not
 * announce who carries the perk.
 */
function quietFlag(from: Vec3, q: SimPlayer): number {
  if (!q.alive || q.lo.perks.footstepVolumeMult >= 1) return 0;
  const m = q.move;
  const noisy = !m.onGround || m.slideTime > 0 || m.vel.x * m.vel.x + m.vel.z * m.vel.z > 1;
  return noisy && distSq3(from, m.pos) <= GAME_TUNING.earshotM ** 2 ? PF.QUIET : 0;
}

function playerPublic(g: Game, q: SimPlayer, flags: number, withHp: boolean): PlayerPublic {
  const m = q.move;
  const pp: PlayerPublic = {
    id: q.id,
    team: q.team,
    pos: roundV(m.pos),
    vel: roundV(m.vel),
    yaw: Math.round(m.yaw * 10000) / 10000,
    pitch: Math.round(m.pitch * 10000) / 10000,
    stance: m.stance,
    flags,
    weaponId: q.lo.weaponIds[heldSlot(q.weapon)],
  };
  if (withHp) pp.hp = Math.ceil(q.hp);
  return pp;
}

/** The player whose eyes the viewer currently uses (self if alive, else the spectated teammate). */
function perspective(g: Game, viewer: SimPlayer): SimPlayer | null {
  if (viewer.alive) return viewer;
  if (viewer.spectating !== null) {
    const t = g.players.get(viewer.spectating);
    if (t && t.alive && groupOf(g, t) === groupOf(g, viewer)) return t;
  }
  return null;
}

function entityVisible(g: Game, viewer: SimPlayer, persp: SimPlayer | null, vg: number, e: SimEntity): boolean {
  if (e.global || e.group === vg) return true;
  if (e.kind === 'ping_marker') return false;
  const from = persp ? persp.move.pos : viewer.move.pos;
  const d2 = distSq3(from, e.pos);
  if (e.kind === 'bomb') {
    // Dropped bomb: attackers always know; defenders only when they see it.
    if (viewer.team === e.team) return true;
    return persp !== null && d2 < 30 * 30 && sightClear(g, playerEye(persp, _eye), { x: e.pos.x, y: e.pos.y + 0.3, z: e.pos.z });
  }
  if (e.stealth) {
    if (viewer.lo.perks.detectEquipment && d2 <= GAME_TUNING.detectEquipmentRange ** 2) return true;
    if (!persp || d2 > GAME_TUNING.stealthEquipViewRange ** 2) return false;
    return sightClear(g, playerEye(persp, _eye), { x: e.pos.x, y: e.pos.y + 0.15, z: e.pos.z }, true);
  }
  if (e.kind === 'smoke' && e.state === ES.ACTIVE) return d2 <= GAME_TUNING.entityViewRange ** 2;
  if (e.kind === 'decoy' && e.state === ES.ACTIVE) return d2 <= 50 * 50; // radar blip
  if (e.kind === 'holo_decoy') return d2 <= 50 * 50;
  if (e.equip) return d2 <= GAME_TUNING.projectileViewRange ** 2;
  if (d2 > GAME_TUNING.entityViewRange ** 2) return false;
  if (!persp) return false;
  return sightClear(g, playerEye(persp, _eye), { x: e.pos.x, y: e.pos.y + 0.5, z: e.pos.z });
}

function timeLeft(g: Game): number {
  const m = g.modeCtl.timeLeftMs(g);
  if (m !== null) return m;
  if (g.rules.timeLimitSec <= 0) return 0;
  const end = g.ended ? g.endAt : g.time;
  return Math.max(0, Math.round(g.t0 + g.rules.timeLimitSec * 1000 - end));
}

export function snapshotFor(g: Game, viewerId: number, ack: number): SnapshotData {
  const viewer = g.players.get(viewerId);
  const objective = g.modeCtl.objectiveState(g);
  if (!viewer) {
    return { tick: g.tick, time: g.time, ack, self: null, players: [], entities: [], objective, timeLeftMs: timeLeft(g) };
  }
  const T = g.time;
  const vg = groupOf(g, viewer);
  const persp = perspective(g, viewer);
  const revealOk = !(viewer.fx.empMs > 0 || viewer.fx.jammed || (g.jammedUntil.get(vg) ?? 0) > T);
  const ears = (persp ?? viewer).move.pos;
  const players: PlayerPublic[] = [];
  const close2 = GAME_TUNING.alwaysVisibleM ** 2;
  for (const q of g.list) {
    const friendly = groupOf(g, q) === vg;
    if (friendly) {
      players.push(playerPublic(g, q, publicFlags(g, q, null) | (q === viewer ? 0 : quietFlag(ears, q)), true));
      continue;
    }
    if (!q.alive) continue;
    let visible = false;
    if (persp) {
      if (distSq3(persp.move.pos, q.move.pos) <= close2) visible = true;
      else visible = losCached(g, persp, q);
    }
    if (visible) q.visibleTo.set(viewerId, T);
    const revealed = revealOk && (q.reveal.get(vg) ?? 0) > T;
    const grace = T - (q.visibleTo.get(viewerId) ?? -Infinity) <= GAME_TUNING.visGraceMs;
    if (!visible && !revealed && !grace) continue;
    players.push(playerPublic(g, q, publicFlags(g, q, vg, revealOk) | quietFlag(ears, q), false));
  }
  const entities: EntityState[] = [];
  for (const e of g.entities.values()) {
    if (e.dead) continue;
    if (entityVisible(g, viewer, persp, vg, e)) entities.push(entityPublic(g, e));
  }
  const obj = g.modeCtl instanceof RoundsMode ? g.modeCtl.filterFor(objective, viewer.team) : objective;
  return {
    tick: g.tick,
    time: T,
    ack,
    self: buildSelf(g, viewer),
    players,
    entities,
    objective: obj,
    timeLeftMs: timeLeft(g),
  };
}

export function snapshotSpectator(g: Game): SnapshotData {
  const players: PlayerPublic[] = [];
  for (const q of g.list) players.push(playerPublic(g, q, publicFlags(g, q, null), true));
  const entities: EntityState[] = [];
  for (const e of g.entities.values()) if (!e.dead) entities.push(entityPublic(g, e));
  return {
    tick: g.tick,
    time: g.time,
    ack: 0,
    self: null,
    players,
    entities,
    objective: g.modeCtl.objectiveState(g),
    timeLeftMs: timeLeft(g),
  };
}
