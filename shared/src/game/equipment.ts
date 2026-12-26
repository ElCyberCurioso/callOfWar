/**
 * Lethal / tactical equipment: throwing (LETHAL/TACTICAL edges), projectile physics and per-kind behaviour.
 */
import type { Vec3 } from '../types/math';
import type { EquipmentDef, EquipmentId } from '../types/content';
import { EQUIPMENT_BY_ID } from '../content/equipment';
import { createProjectile, stepProjectile, throwVelocity } from '../sim/projectile';
import { hash3, hashToUnit } from '../sim/rng';
import { PLAYER_RADIUS } from '../constants/index';
import type { Game, SimEntity, SimPlayer } from './state';
import { ES, emit, groupOf, isEnemy } from './state';
import { GAME_TUNING } from './tuning';
import { canDamage, explode, setReveal } from './combat';
import { destroyEntity, entityDisabled, spawnEntity } from './entities';
import { playerEye, roundV, sightClear } from './util';

const STEALTH: ReadonlySet<EquipmentId> = new Set<EquipmentId>(['prox_mine', 'remote_charge', 'motion_sensor']);
const PLACED: ReadonlySet<EquipmentId> = new Set<EquipmentId>(['prox_mine', 'remote_charge', 'motion_sensor']);
const PROJ_RADIUS = 0.08;
const SAFETY_LIFETIME_MS = 30000;
const PLACED_LIFETIME_MS = 180000;

/** Remote charges of `p` ready to be set off. */
export function hasArmedCharge(g: Game, p: SimPlayer): boolean {
  if (p.lo.lethal !== 'remote_charge') return false;
  for (const e of g.entities.values()) if (e.owner === p.id && e.kind === 'remote_charge' && !e.dead && e.state === ES.ARMED) return true;
  return false;
}

/** The hand lets go of the LETHAL / TACTICAL (or presses the detonator). Returns true if something happened. */
export function useEquipment(g: Game, p: SimPlayer, slot: 'lethal' | 'tactical'): boolean {
  const id = slot === 'lethal' ? p.lo.lethal : p.lo.tactical;
  if (!id) return false;
  // Remote charge: a second press detonates the charges already placed.
  if (id === 'remote_charge') {
    let det = false;
    for (const e of [...g.entities.values()]) {
      if (e.owner === p.id && e.kind === 'remote_charge' && !e.dead && e.state === ES.ARMED) {
        if (!entityDisabled(g, e)) {
          detonate(g, e);
          det = true;
        }
      }
    }
    if (det) return true;
  }
  const count = slot === 'lethal' ? p.lethalCount : p.tacticalCount;
  if (count <= 0) return false;
  const def = EQUIPMENT_BY_ID[id];
  if (!def) return false;
  if (slot === 'lethal') p.lethalCount--;
  else p.tacticalCount--;
  const eye = playerEye(p);
  const fx = Math.sin(p.move.yaw);
  const fz = Math.cos(p.move.yaw);
  let start: Vec3 = { x: eye.x + fx * 0.35, y: eye.y - 0.1, z: eye.z + fz * 0.35 };
  if (!g.world.segmentClear(eye, start, 'move')) start = { x: eye.x, y: eye.y - 0.1, z: eye.z };
  const vel = throwVelocity(p.move.yaw, p.move.pitch, def.throwSpeed, p.move.vel);
  const placed = PLACED.has(id);
  const e = spawnEntity(g, id, p, start, {
    equip: id,
    proj: createProjectile(start, vel),
    fuseAt: def.fuseMs > 0 ? g.time + def.fuseMs : Infinity,
    expiresAt: g.time + (placed ? PLACED_LIFETIME_MS : SAFETY_LIFETIME_MS),
    stealth: STEALTH.has(id),
    shootable: placed,
    hp: placed ? (def.params.hp ?? 20) : 0,
    maxHp: placed ? (def.params.hp ?? 20) : 0,
    radius: placed ? 0.3 : 0.15,
  });
  e.vel = e.proj ? e.proj.vel : e.vel;
  if (p.protectedUntil > g.time && def.type === 'lethal') p.protectedUntil = g.time;
  return true;
}

function sticks(def: EquipmentDef): boolean {
  return def.bounce <= 0;
}

export function updateEquipment(g: Game, e: SimEntity, dtMs: number): void {
  const id = e.equip;
  if (!id) return;
  const def = EQUIPMENT_BY_ID[id];
  // ---- physics
  if (e.stuckTo !== null) {
    const host = g.players.get(e.stuckTo);
    if (host && host.alive && e.stuckOffset) {
      e.pos.x = host.move.pos.x + e.stuckOffset.x;
      e.pos.y = host.move.pos.y + e.stuckOffset.y;
      e.pos.z = host.move.pos.z + e.stuckOffset.z;
    } else {
      e.stuckTo = null;
    }
  } else if (e.proj && !e.proj.settled && !e.proj.stuck) {
    stepProjectile(e.proj, g.world, dtMs / 1000, {
      gravity: 20 * g.rules.gravityMult,
      bounce: def.bounce,
      sticky: sticks(def),
      radius: PROJ_RADIUS,
    });
    e.pos.x = e.proj.pos.x;
    e.pos.y = e.proj.pos.y;
    e.pos.z = e.proj.pos.z;
    e.vel = e.proj.vel;
    if (!e.proj.stuck && !e.proj.settled && (id === 'sticky' || sticks(def))) stickToPlayer(g, e, def);
    if (e.pos.y < g.cfg.map.bounds.min.y - 5) {
      destroyEntity(g, e, null, false);
      return;
    }
  }
  const landed = e.stuckTo !== null || (e.proj !== null && (e.proj.stuck || e.proj.settled));
  const T = g.time;
  switch (id) {
    case 'frag':
    case 'sticky':
      if (T >= e.fuseAt) detonate(g, e);
      break;
    case 'incendiary':
      if (e.state === ES.IDLE) {
        if (T >= e.fuseAt) {
          explode(g, e.pos, def.radius, def.damage, { attacker: ownerOf(g, e), group: e.group, cause: id });
          e.state = ES.ACTIVE;
          e.expiresAt = T + def.effectMs;
          e.fuseAt = Infinity;
        }
      } else {
        const linger = def.params.burnLingerMs ?? 1500;
        const owner = ownerOf(g, e);
        for (const q of g.list) {
          if (!q.alive) continue;
          const dx = q.move.pos.x - e.pos.x;
          const dz = q.move.pos.z - e.pos.z;
          if (dx * dx + dz * dz > def.radius * def.radius || Math.abs(q.move.pos.y - e.pos.y) > 2) continue;
          if (owner && !canDamage(g, owner, q)) continue;
          q.fx.burnMs = Math.max(q.fx.burnMs, linger);
          q.fx.burnOwner = e.owner;
        }
      }
      break;
    case 'smoke':
      if (e.state === ES.IDLE && T >= e.fuseAt) {
        e.state = ES.ACTIVE;
        e.n0 = T;
        e.expiresAt = T + def.effectMs;
        e.fuseAt = Infinity;
        emit(g, { near: roundV(e.pos), radius: GAME_TUNING.explosionEventRadius }, { e: 'explosion', pos: roundV(e.pos), kind: 'smoke', radius: def.radius });
      }
      break;
    case 'flash':
      if (T >= e.fuseAt) {
        applyFlash(g, e, def);
        destroyEntity(g, e, null, false);
      }
      break;
    case 'stun':
      if (T >= e.fuseAt) {
        applyStun(g, e, def);
        destroyEntity(g, e, null, false);
      }
      break;
    case 'emp':
      if (T >= e.fuseAt) {
        applyEmp(g, e.pos, def.radius, def.effectMs, e.group, ownerOf(g, e), def.params.destroyDroneDamage ?? 100);
        emit(g, { near: roundV(e.pos), radius: GAME_TUNING.explosionEventRadius }, { e: 'explosion', pos: roundV(e.pos), kind: 'emp', radius: def.radius });
        destroyEntity(g, e, null, false);
      }
      break;
    case 'decoy':
      if (e.state === ES.IDLE && T >= e.fuseAt) {
        e.state = ES.ACTIVE;
        e.expiresAt = T + def.effectMs;
        e.fuseAt = Infinity;
        e.nextAt = T;
      }
      if (e.state === ES.ACTIVE && T >= e.nextAt) {
        e.nextAt = T + (def.params.fakeShotIntervalMs ?? 450) * (0.7 + 0.6 * hashToUnit(hash3(e.id, e.n0, 77)));
        e.n0++;
        fakeShot(g, e, e.n0);
      }
      break;
    case 'prox_mine':
      if (e.state === ES.IDLE && landed) {
        if (!Number.isFinite(e.armedAt)) e.armedAt = T + (def.params.armMs ?? 1200);
        if (T >= e.armedAt) e.state = ES.ARMED;
      } else if (e.state === ES.ARMED) {
        if (entityDisabled(g, e)) break;
        const tr = def.params.triggerRadius ?? 2.5;
        for (const q of g.list) {
          if (!q.alive || groupOf(g, q) === e.group) continue;
          const dx = q.move.pos.x - e.pos.x;
          const dy = q.move.pos.y - e.pos.y;
          const dz = q.move.pos.z - e.pos.z;
          if (dx * dx + dy * dy + dz * dz > tr * tr) continue;
          const chest = { x: q.move.pos.x, y: q.move.pos.y + q.move.height * 0.5, z: q.move.pos.z };
          if (!g.world.segmentClear({ x: e.pos.x, y: e.pos.y + 0.3, z: e.pos.z }, chest, 'bullet')) continue;
          e.state = ES.TRIGGERED;
          e.triggerAt = T + (def.params.detonateDelayMs ?? 250);
          emit(g, { near: roundV(e.pos), radius: 20 }, { e: 'msg', key: 'mine_triggered', params: { id: e.id } });
          break;
        }
      } else if (e.state === ES.TRIGGERED && T >= e.triggerAt) {
        detonate(g, e);
      }
      break;
    case 'remote_charge':
      if (e.state === ES.IDLE && landed) {
        if (!Number.isFinite(e.armedAt)) e.armedAt = T + (def.params.armMs ?? 600);
        if (T >= e.armedAt) e.state = ES.ARMED;
      }
      break;
    case 'motion_sensor':
      if (e.state === ES.IDLE && landed) {
        if (!Number.isFinite(e.armedAt)) e.armedAt = T + (def.params.armMs ?? 800);
        if (T >= e.armedAt) {
          e.state = ES.ARMED;
          e.expiresAt = T + def.effectMs;
          e.nextAt = T;
        }
      } else if (e.state === ES.ARMED && T >= e.nextAt) {
        const interval = def.params.pingIntervalMs ?? 1500;
        e.nextAt = T + interval;
        if (entityDisabled(g, e)) break;
        const minSpeed = def.params.minDetectSpeed ?? 1.2;
        for (const q of g.list) {
          if (!q.alive || groupOf(g, q) === e.group || q.lo.perks.radarImmune) continue;
          const dx = q.move.pos.x - e.pos.x;
          const dz = q.move.pos.z - e.pos.z;
          const dy = q.move.pos.y - e.pos.y;
          if (dx * dx + dy * dy + dz * dz > def.radius * def.radius) continue;
          const hs = Math.sqrt(q.move.vel.x * q.move.vel.x + q.move.vel.z * q.move.vel.z);
          if (hs < minSpeed) continue;
          setReveal(q, e.group, T + interval + 300, e.owner);
        }
      }
      break;
  }
}

function ownerOf(g: Game, e: SimEntity): SimPlayer | null {
  return g.players.get(e.owner) ?? null;
}

function stickToPlayer(g: Game, e: SimEntity, def: EquipmentDef): void {
  if (e.kind !== 'sticky' || !(def.params.sticksToPlayers ?? 0)) return;
  for (const q of g.list) {
    if (!q.alive || q.id === e.owner) continue;
    const m = q.move;
    const r = PLAYER_RADIUS + 0.12;
    if (
      e.pos.x > m.pos.x - r &&
      e.pos.x < m.pos.x + r &&
      e.pos.z > m.pos.z - r &&
      e.pos.z < m.pos.z + r &&
      e.pos.y > m.pos.y - 0.1 &&
      e.pos.y < m.pos.y + m.height + 0.1
    ) {
      e.stuckTo = q.id;
      e.stuckOffset = { x: e.pos.x - m.pos.x, y: e.pos.y - m.pos.y, z: e.pos.z - m.pos.z };
      if (e.proj) e.proj.stuck = true;
      emit(g, { player: q.id }, { e: 'msg', key: 'stuck', params: { by: e.owner } });
      return;
    }
  }
}

/** Explode a lethal (frag/sticky/mine/charge). */
export function detonate(g: Game, e: SimEntity): void {
  if (e.dead || !e.equip) return;
  const def = EQUIPMENT_BY_ID[e.equip];
  const c = { x: e.pos.x, y: e.pos.y + 0.15, z: e.pos.z };
  destroyEntity(g, e, null, false);
  explode(g, c, def.radius, def.damage, { attacker: ownerOf(g, e), group: e.group, cause: e.equip });
}

function affectedByTactical(g: Game, owner: SimPlayer | null, q: SimPlayer, affectsOwner: boolean): boolean {
  if (!owner) return true;
  if (q === owner) return affectsOwner;
  if (isEnemy(g, owner, q)) return true;
  return g.rules.friendlyFire;
}

function applyFlash(g: Game, e: SimEntity, def: EquipmentDef): void {
  const owner = ownerOf(g, e);
  const c = { x: e.pos.x, y: e.pos.y + 0.2, z: e.pos.z };
  emit(g, { near: roundV(c), radius: GAME_TUNING.explosionEventRadius }, { e: 'explosion', pos: roundV(c), kind: 'flash', radius: def.radius });
  const minMs = def.params.minBlindMs ?? 500;
  for (const q of g.list) {
    if (!q.alive || !affectedByTactical(g, owner, q, (def.params.affectsOwner ?? 1) > 0)) continue;
    const eye = playerEye(q);
    const dx = c.x - eye.x;
    const dy = c.y - eye.y;
    const dz = c.z - eye.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= def.radius) continue;
    if (!sightClear(g, c, eye)) continue;
    const cp = Math.cos(q.move.pitch);
    const vx = Math.sin(q.move.yaw) * cp;
    const vy = Math.sin(q.move.pitch);
    const vz = Math.cos(q.move.yaw) * cp;
    const dot = d > 1e-6 ? (dx * vx + dy * vy + dz * vz) / d : 1;
    const angle = 0.25 + 0.75 * Math.max(0, Math.min(1, (dot + 0.2) / 1.2));
    const distF = 1 - d / def.radius;
    const ms = Math.round(Math.max(minMs, def.effectMs * Math.sqrt(distF) * angle));
    q.fx.blindMs = Math.max(q.fx.blindMs, ms);
    emit(g, { player: q.id }, { e: 'effect', kind: 'blind', ms });
    if (q.brain) q.brain.onBlinded(g, q, ms);
  }
}

function applyStun(g: Game, e: SimEntity, def: EquipmentDef): void {
  const owner = ownerOf(g, e);
  const c = { x: e.pos.x, y: e.pos.y + 0.2, z: e.pos.z };
  emit(g, { near: roundV(c), radius: GAME_TUNING.explosionEventRadius }, { e: 'explosion', pos: roundV(c), kind: 'stun', radius: def.radius });
  const minMs = def.params.minEffectMs ?? 800;
  for (const q of g.list) {
    if (!q.alive || !affectedByTactical(g, owner, q, true)) continue;
    const chest = { x: q.move.pos.x, y: q.move.pos.y + q.move.height * 0.6, z: q.move.pos.z };
    const dx = chest.x - c.x;
    const dy = chest.y - c.y;
    const dz = chest.z - c.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= def.radius) continue;
    if (!g.world.segmentClear(c, chest, 'bullet')) continue;
    const ms = Math.round(Math.max(minMs, def.effectMs * (1 - d / def.radius)));
    q.fx.stunMs = Math.max(q.fx.stunMs, ms);
    emit(g, { player: q.id }, { e: 'effect', kind: 'stun', ms });
  }
}

/**
 * EMP: enemy players get `empMs` (reduced by empResist), enemy equipment/ability entities are disabled,
 * enemy streak entities take `streakDamage` and are disabled.
 */
export function applyEmp(
  g: Game,
  c: Vec3,
  radius: number,
  ms: number,
  group: number,
  owner: SimPlayer | null,
  streakDamage: number,
): void {
  const r2 = radius * radius;
  for (const q of g.list) {
    if (!q.alive || groupOf(g, q) === group) continue;
    const dx = q.move.pos.x - c.x;
    const dy = q.move.pos.y - c.y;
    const dz = q.move.pos.z - c.z;
    if (dx * dx + dy * dy + dz * dz > r2) continue;
    const eff = Math.round(ms * (1 - q.lo.perks.empResist));
    if (eff <= 0) continue;
    q.fx.empMs = Math.max(q.fx.empMs, eff);
    emit(g, { player: q.id }, { e: 'effect', kind: 'emp', ms: eff });
  }
  for (const e of [...g.entities.values()]) {
    if (e.dead || e.group === group || e.group < 0) continue;
    const dx = e.pos.x - c.x;
    const dy = e.pos.y - c.y;
    const dz = e.pos.z - c.z;
    if (dx * dx + dy * dy + dz * dz > r2) continue;
    if (e.kind === 'dog_tag' || e.kind === 'bomb' || e.kind === 'ping_marker' || e.kind === 'strike_marker' || e.kind === 'strike_missile') continue;
    e.disabledUntil = Math.max(e.disabledUntil, g.time + ms);
    if (e.shootable && (e.kind === 'scout_drone' || e.kind === 'combat_drone' || e.kind === 'auto_turret' || e.kind === 'gunship')) {
      e.hp -= streakDamage;
      if (e.hp <= 0) destroyEntity(g, e, owner, true);
    }
  }
}

/** Fake gunfire from a decoy / holo decoy (shot event + noise for bot hearing). */
export function fakeShot(g: Game, e: SimEntity, salt: number): void {
  const owner = g.players.get(e.owner);
  const wid = owner ? owner.lo.weaponIds[0] : 'ax14';
  const origin = { x: e.pos.x, y: e.pos.y + 1.3, z: e.pos.z };
  const yaw = e.kind === 'holo_decoy' ? e.yaw + (hashToUnit(hash3(e.id, salt, 3)) - 0.5) * 0.6 : hashToUnit(hash3(e.id, salt, 1)) * Math.PI * 2;
  const end = { x: origin.x + Math.sin(yaw) * 30, y: origin.y + (hashToUnit(hash3(e.id, salt, 2)) - 0.4) * 4, z: origin.z + Math.cos(yaw) * 30 };
  emit(g, { near: roundV(origin), radius: 70 }, {
    e: 'shot',
    id: e.owner,
    weaponId: wid,
    origin: roundV(origin),
    ends: [roundV(end)],
    surfaces: [null],
    suppressed: false,
  });
  e.n1 = g.time; // last fake shot (bots hear entities through noise query)
}
