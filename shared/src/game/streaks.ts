/**
 * Scorestreak activation (`{a:'streak', slot, target?}`) and streak entities / team radars.
 */
import type { Vec3 } from '../types/math';
import type { StreakDef, StreakId } from '../types/content';
import type { RadarContact } from '../types/game';
import { STREAK_BY_ID } from '../content/streaks';
import { traceShot } from '../sim/ballistics';
import type { ShotTarget } from '../sim/ballistics';
import { spreadDirection } from '../sim/weapon';
import { streakHandsMs } from '../sim/hands';
import { rngNext } from '../sim/rng';
import { PLAYER_RADIUS } from '../constants/index';
import type { Game, SimEntity, SimPlayer } from './state';
import { ES, emit, groupOf } from './state';
import { GAME_TUNING } from './tuning';
import { applyDamage, explode, markRecon, setReveal } from './combat';
import { destroyEntity, entityDisabled, spawnEntity, isStreakKind, isEquipmentKind, isAbilityKind } from './entities';
import { refillPlayer } from './players';
import { canSeePlayer, playerEye, roundV, sightClear, yawTo, pitchTo } from './util';

function clampToBounds(g: Game, p: Vec3, margin = 1): Vec3 {
  const b = g.cfg.map.bounds;
  return {
    x: Math.max(b.min.x + margin, Math.min(b.max.x - margin, p.x)),
    y: p.y,
    z: Math.max(b.min.z + margin, Math.min(b.max.z - margin, p.z)),
  };
}

/** Aim point of a player (raycast along the view, max 80 m). */
export function aimPoint(g: Game, p: SimPlayer): Vec3 {
  const eye = playerEye(p);
  const cp = Math.cos(p.move.pitch);
  const dir = { x: Math.sin(p.move.yaw) * cp, y: Math.sin(p.move.pitch), z: Math.cos(p.move.yaw) * cp };
  const hit = g.world.raycast(eye, dir, 80, 'bullet');
  const d = hit ? hit.dist : 80;
  return { x: eye.x + dir.x * d, y: eye.y + dir.y * d, z: eye.z + dir.z * d };
}

/** Highest surface hit by a vertical ray from the sky at (x, z). */
function skyImpact(g: Game, x: number, z: number): number {
  const top = g.cfg.map.bounds.max.y + 30;
  const hit = g.world.raycast({ x, y: top, z }, { x: 0, y: -1, z: 0 }, top - g.cfg.map.bounds.min.y + 5, 'bullet');
  return hit ? hit.point.y : g.cfg.map.bounds.min.y;
}

/** The streak in `slot` if `p` may use it now (says why not when it is the EMP). */
function readyStreak(g: Game, p: SimPlayer, slot: number): StreakDef | null {
  if (!g.rules.streaks || !p.alive || g.ended) return null;
  if (slot < 0 || slot > 2 || !Number.isInteger(slot)) return null;
  const id = p.lo.streaks[slot];
  if (!id || !p.streakReady[slot]) return null;
  const def = STREAK_BY_ID[id];
  if (!def) return null;
  if (p.fx.empMs > 0) {
    emit(g, { player: p.id }, { e: 'msg', key: 'streak_emp' });
    return null;
  }
  return def;
}

/** How long a request waits for the hands to finish what they are doing. */
const CAST_WAIT_MS = 2500;

/**
 * Asks for a streak: the player takes the device out as soon as the hands are free, and the streak is activated
 * when they press the button (`releaseCast`). Dying before that cancels it, and the streak is kept.
 */
export function requestStreak(g: Game, p: SimPlayer, slot: number, target?: Vec3): boolean {
  if (p.cast) return false;
  const def = readyStreak(g, p, slot);
  if (!def) return false;
  if (def.id === 'auto_turret' && !placeInFront(g, p, TURRET_DIST)) {
    emit(g, { player: p.id }, { e: 'msg', key: 'streak_blocked' });
    return false;
  }
  const aim = target && Number.isFinite(target.x) && Number.isFinite(target.z) ? { x: target.x, y: Number.isFinite(target.y) ? target.y : 0, z: target.z } : undefined;
  p.cast = { slot, streak: def.id, target: aim ?? (def.activation === 'target' ? aimPoint(g, p) : undefined), until: g.time + CAST_WAIT_MS };
  return true;
}

/** The device comes out: the others nearby notice. Returns the length of the gesture (ms). */
export function beginCast(g: Game, p: SimPlayer, streak: StreakId): number {
  if (p.cast) p.cast.until = Infinity;
  emit(g, { near: roundV(p.move.pos), radius: GAME_TUNING.actionSoundRadius }, { e: 'streak_cast', id: p.id, streak });
  return streakHandsMs(streak);
}

/** The button is pressed. */
export function releaseCast(g: Game, p: SimPlayer): boolean {
  const c = p.cast;
  p.cast = null;
  if (!c || p.lo.streaks[c.slot] !== c.streak) return false;
  return activateStreak(g, p, c.slot, c.target);
}

const TURRET_DIST = 1.6;

/** Effect of a streak, at once. */
export function activateStreak(g: Game, p: SimPlayer, slot: number, target?: Vec3): boolean {
  const def = readyStreak(g, p, slot);
  if (!def) return false;
  const id = def.id;
  const T = g.time;
  const grp = groupOf(g, p);
  let tgt: Vec3 | undefined;
  if (def.activation === 'target') {
    const raw = target && Number.isFinite(target.x) && Number.isFinite(target.z) ? target : aimPoint(g, p);
    const c = clampToBounds(g, raw);
    tgt = { x: c.x, y: skyImpact(g, c.x, c.z), z: c.z };
  }
  switch (id) {
    case 'recon_radar': {
      const r = radarOf(g, grp, p.id);
      r.reconUntil = T + def.durationMs;
      r.nextSweep = T;
      break;
    }
    case 'advanced_radar': {
      const r = radarOf(g, grp, p.id);
      r.advUntil = T + def.durationMs;
      r.nextAdv = T;
      break;
    }
    case 'radar_jammer': {
      for (const q of g.list) {
        const qg = groupOf(g, q);
        if (qg === grp) continue;
        g.jammedUntil.set(qg, Math.max(g.jammedUntil.get(qg) ?? 0, T + def.durationMs));
      }
      break;
    }
    case 'supply_drop': {
      const fx = Math.sin(p.move.yaw);
      const fz = Math.cos(p.move.yaw);
      let x = p.move.pos.x + fx * 3;
      let z = p.move.pos.z + fz * 3;
      if (!g.world.segmentClear({ x: p.move.pos.x, y: p.move.pos.y + 0.5, z: p.move.pos.z }, { x, y: p.move.pos.y + 0.5, z }, 'move')) {
        x = p.move.pos.x;
        z = p.move.pos.z;
      }
      let land = skyImpact(g, x, z);
      if (land > p.move.pos.y + 2.5) {
        // Indoors: drop at the player's feet instead (roof would catch it).
        x = p.move.pos.x;
        z = p.move.pos.z;
        land = p.move.pos.y;
      }
      const startY = Math.max(land + 25, p.move.pos.y + 25);
      spawnEntity(g, 'supply_drop', p, { x, y: startY, z }, {
        streak: id,
        state: ES.FALLING,
        hp: def.params.hp ?? 60,
        maxHp: def.params.hp ?? 60,
        shootable: true,
        target: { x, y: land, z },
        fuseAt: T + (def.params.dropDelayMs ?? 3000),
        n0: startY,
        expiresAt: T + (def.params.dropDelayMs ?? 3000) + def.durationMs,
        global: true,
      });
      break;
    }
    case 'scout_drone': {
      const alt = def.params.altitude ?? 12;
      spawnEntity(g, 'scout_drone', p, { x: p.move.pos.x, y: droneAltitude(g, p.move.pos, alt), z: p.move.pos.z }, {
        streak: id,
        state: ES.ACTIVE,
        hp: def.params.hp ?? 100,
        maxHp: def.params.hp ?? 100,
        shootable: true,
        expiresAt: T + def.durationMs,
        nextAt: T,
        global: true,
      });
      break;
    }
    case 'combat_drone': {
      const alt = def.params.altitude ?? 8;
      spawnEntity(g, 'combat_drone', p, { x: p.move.pos.x, y: droneAltitude(g, p.move.pos, alt), z: p.move.pos.z }, {
        streak: id,
        state: ES.ACTIVE,
        hp: def.params.hp ?? 200,
        maxHp: def.params.hp ?? 200,
        shootable: true,
        expiresAt: T + def.durationMs,
        nextAt: T,
        global: true,
      });
      break;
    }
    case 'auto_turret': {
      const pos = placeInFront(g, p, TURRET_DIST);
      if (!pos) {
        emit(g, { player: p.id }, { e: 'msg', key: 'streak_blocked' });
        return false;
      }
      spawnEntity(g, 'auto_turret', p, pos, {
        streak: id,
        state: ES.ACTIVE,
        hp: def.params.hp ?? 150,
        maxHp: def.params.hp ?? 150,
        shootable: true,
        yaw: p.move.yaw,
        n1: p.move.yaw,
        expiresAt: T + def.durationMs,
      });
      break;
    }
    case 'precision_strike': {
      const t = tgt as Vec3;
      const strikes = def.params.strikes ?? 3;
      const delay = def.params.delayMs ?? 3500;
      const interval = def.params.strikeIntervalMs ?? 800;
      spawnEntity(g, 'strike_marker', p, t, {
        streak: id,
        state: ES.ACTIVE,
        target: t,
        nextAt: T + delay - 600,
        n0: strikes,
        n1: interval,
        expiresAt: T + delay + strikes * interval + 1500,
        global: true,
      });
      break;
    }
    case 'gunship': {
      const t = tgt as Vec3;
      const alt = Math.min((def.params.altitude ?? 45), g.cfg.map.bounds.max.y + 25);
      spawnEntity(g, 'gunship', p, { x: t.x + (def.params.orbitRadius ?? 30), y: alt, z: t.z }, {
        streak: id,
        state: ES.ACTIVE,
        hp: def.params.hp ?? 600,
        maxHp: def.params.hp ?? 600,
        shootable: true,
        target: { x: t.x, y: t.y, z: t.z },
        expiresAt: T + def.durationMs,
        nextAt: T + 1500,
        global: true,
        radius: 3.5,
      });
      break;
    }
    case 'emp_storm': {
      for (const q of g.list) {
        if (!q.alive || groupOf(g, q) === grp) continue;
        const ms = Math.round(def.durationMs * (1 - q.lo.perks.empResist));
        if (ms <= 0) continue;
        q.fx.empMs = Math.max(q.fx.empMs, ms);
        emit(g, { player: q.id }, { e: 'effect', kind: 'emp', ms });
      }
      for (const e of [...g.entities.values()]) {
        if (e.dead || e.group === grp || e.group < 0) continue;
        if (isStreakKind(e.kind) || isEquipmentKind(e.kind) || isAbilityKind(e.kind)) destroyEntity(g, e, null, false);
      }
      // Enemy radars stop working for the duration.
      for (const q of g.list) {
        const qg = groupOf(g, q);
        if (qg !== grp) g.jammedUntil.set(qg, Math.max(g.jammedUntil.get(qg) ?? 0, T + def.durationMs));
      }
      break;
    }
  }
  p.streakReady[slot] = false;
  p.stats.streaksUsed++;
  const ev: { e: 'streak_used'; id: number; streak: StreakId; target?: Vec3 } = { e: 'streak_used', id: p.id, streak: id };
  if (tgt) ev.target = roundV(tgt);
  emit(g, 'all', ev);
  return true;
}

function radarOf(g: Game, grp: number, owner: number) {
  let r = g.radar.get(grp);
  if (!r) {
    r = { reconUntil: 0, nextSweep: 0, advUntil: 0, nextAdv: 0, owner, sweep: 0, contacts: [] };
    g.radar.set(grp, r);
  }
  r.owner = owner;
  return r;
}

function droneAltitude(g: Game, at: Vec3, alt: number): number {
  const up = g.world.raycast({ x: at.x, y: at.y + 1.7, z: at.z }, { x: 0, y: 1, z: 0 }, alt + 2, 'move');
  const y = up ? at.y + 1.7 + Math.max(0.5, up.dist - 1.2) : at.y + alt;
  return Math.min(y, g.cfg.map.bounds.max.y - 1);
}

function placeInFront(g: Game, p: SimPlayer, d: number): Vec3 | null {
  const fx = Math.sin(p.move.yaw);
  const fz = Math.cos(p.move.yaw);
  for (const dd of [d, d * 0.6]) {
    const x = p.move.pos.x + fx * dd;
    const z = p.move.pos.z + fz * dd;
    const gy = g.world.groundHeight(x, z, p.move.pos.y + 0.6, 0.2);
    if (!Number.isFinite(gy) || Math.abs(gy - p.move.pos.y) > 0.7) continue;
    if (!g.world.segmentClear({ x: p.move.pos.x, y: p.move.pos.y + 0.6, z: p.move.pos.z }, { x, y: gy + 0.6, z }, 'move')) continue;
    if (g.world.overlapsAABB({ x: x - 0.35, y: gy + 0.05, z: z - 0.35 }, { x: x + 0.35, y: gy + 1.0, z: z + 0.35 }, 'move')) continue;
    return { x, y: gy, z };
  }
  return null;
}

// ============================================================ radars (per substep)

/**
 * A radar does not follow anybody: every sweep takes the position of all the enemies at that instant and sends it to
 * the group, whose minimap lets the dots fade until the next one. Between sweeps nobody knows where they went.
 */
export function tickRadars(g: Game): void {
  const T = g.time;
  for (const [grp, r] of g.radar) {
    if (r.advUntil > T) {
      if (T >= r.nextAdv) r.nextAdv = T + sweep(g, grp, r, STREAK_BY_ID.advanced_radar);
    } else if (r.reconUntil > T && T >= r.nextSweep) r.nextSweep = T + sweep(g, grp, r, STREAK_BY_ID.recon_radar);
  }
}

function sweep(g: Game, grp: number, r: ReturnType<typeof radarOf>, def: StreakDef): number {
  const refresh = def.params.refreshMs ?? 2500;
  if ((g.jammedUntil.get(grp) ?? 0) > g.time) return refresh;
  const facing = (def.params.showFacing ?? 0) > 0;
  const contacts: RadarContact[] = [];
  r.sweep = g.time;
  r.contacts.length = 0;
  for (const q of g.list) {
    if (!q.alive || groupOf(g, q) === grp || q.lo.perks.radarImmune) continue;
    const c: RadarContact = { x: Math.round(q.move.pos.x * 10) / 10, z: Math.round(q.move.pos.z * 10) / 10 };
    if (facing) c.yaw = Math.round(q.move.yaw * 100) / 100;
    contacts.push(c);
    r.contacts.push({ id: q.id, pos: { x: q.move.pos.x, y: q.move.pos.y, z: q.move.pos.z } });
    markRecon(q, grp, g.time + refresh, r.owner);
  }
  for (const p of g.list) {
    if (p.bot || groupOf(g, p) !== grp || p.fx.empMs > 0 || p.fx.jammed) continue;
    emit(g, { player: p.id }, { e: 'radar_ping', streak: def.id, ms: refresh, contacts });
  }
  return refresh;
}

// ============================================================ streak entities

const _targets: ShotTarget[] = [];

function enemyTargets(g: Game, grp: number): ShotTarget[] {
  _targets.length = 0;
  for (const q of g.list) if (q.alive && groupOf(g, q) !== grp) _targets.push({ id: q.id, pose: q.move });
  return _targets;
}

/** Nearest enemy visible from `from` within range (optionally inside a yaw cone). */
function acquire(g: Game, e: SimEntity, from: Vec3, range: number, coneYaw?: number, coneHalf?: number): SimPlayer | null {
  let best: SimPlayer | null = null;
  let bestD = range;
  for (const q of g.list) {
    if (!q.alive || groupOf(g, q) === e.group) continue;
    if (g.time < q.protectedUntil) continue;
    const dx = q.move.pos.x - from.x;
    const dy = q.move.pos.y + 1 - from.y;
    const dz = q.move.pos.z - from.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= bestD) continue;
    if (coneYaw !== undefined && coneHalf !== undefined) {
      let a = Math.atan2(dx, dz) - coneYaw;
      while (a > Math.PI) a -= Math.PI * 2;
      while (a < -Math.PI) a += Math.PI * 2;
      if (Math.abs(a) > coneHalf) continue;
    }
    if (!canSeePlayer(g, from, q)) continue;
    best = q;
    bestD = d;
  }
  return best;
}

/** Hitscan burst from an entity (turret/drone/gunship) at `aim` with spread. */
function entityFire(g: Game, e: SimEntity, from: Vec3, aim: Vec3, damage: number, spreadDeg: number, salt: number): void {
  const owner = g.players.get(e.owner) ?? null;
  const yaw = yawTo(from, aim);
  const pitch = pitchTo(from, aim);
  const dir = spreadDirection(yaw, pitch, spreadDeg, e.id * 7919 + 13, salt, 0);
  const tr = traceShot(g.world, from, dir, 120, enemyTargets(g, e.group), -1);
  emit(g, { near: roundV(from), radius: 90 }, {
    e: 'shot',
    id: e.owner,
    weaponId: e.kind,
    origin: roundV(from),
    ends: [roundV(tr.end)],
    surfaces: [tr.player ? 'player' : tr.world ? tr.world.surface : null],
    suppressed: false,
  });
  g.shots.push({ t: g.time, shooter: e.owner, origin: roundV(from), end: roundV(tr.end) });
  if (tr.player) {
    const victim = g.players.get(tr.player.id);
    if (victim) {
      applyDamage(g, victim, damage, {
        attacker: owner,
        cause: e.kind,
        fromPos: from,
        headshot: false,
        streak: true,
      });
    }
  }
}

export function updateStreakEntity(g: Game, e: SimEntity, dtMs: number): void {
  const T = g.time;
  const dt = dtMs / 1000;
  switch (e.kind) {
    case 'supply_drop': {
      if (e.state === ES.FALLING) {
        const tgt = e.target as Vec3;
        const total = e.fuseAt - e.bornAt;
        const k = total > 0 ? Math.min(1, (T - e.bornAt) / total) : 1;
        e.pos.y = e.n0 + (tgt.y - e.n0) * (k * k);
        if (k >= 1) {
          e.state = ES.ACTIVE;
          e.pos.y = tgt.y;
          // Crush anyone under it.
          for (const q of g.list) {
            if (!q.alive) continue;
            if (Math.abs(q.move.pos.x - e.pos.x) < 0.9 + PLAYER_RADIUS && Math.abs(q.move.pos.z - e.pos.z) < 0.9 + PLAYER_RADIUS && Math.abs(q.move.pos.y - e.pos.y) < 1.5) {
              q.move.pos.x += 1.4;
            }
          }
        }
      } else {
        for (const q of g.list) {
          if (!q.alive || !q.interacting || groupOf(g, q) !== e.group || e.used.includes(q.id)) continue;
          const dx = q.move.pos.x - e.pos.x;
          const dz = q.move.pos.z - e.pos.z;
          if (dx * dx + dz * dz > GAME_TUNING.interactRadius * GAME_TUNING.interactRadius) continue;
          if (Math.abs(q.move.pos.y - e.pos.y) > 1.6) continue;
          e.used.push(q.id);
          refillPlayer(g, q, true);
          emit(g, { player: q.id }, { e: 'effect', kind: 'resupply', ms: 0 });
        }
      }
      break;
    }
    case 'scout_drone': {
      const def = STREAK_BY_ID.scout_drone;
      // Patrol: wander between spawn/objective points (deterministic).
      if (!e.target || Math.hypot(e.target.x - e.pos.x, e.target.z - e.pos.z) < 2) {
        const pts = g.cfg.map.spawns;
        const pick = pts[Math.floor(rngNext(g.rng) * pts.length)];
        e.target = pick ? { x: pick.pos.x, y: e.pos.y, z: pick.pos.z } : { x: 0, y: e.pos.y, z: 0 };
      }
      moveTowards(e, e.target, (def.params.speed ?? 8) * dt);
      if (T >= e.nextAt) {
        e.nextAt = T + 500;
        if (entityDisabled(g, e)) break;
        const r = def.params.scanRadius ?? 35;
        const jammed = (g.jammedUntil.get(e.group) ?? 0) > T;
        if (jammed) break;
        for (const q of g.list) {
          if (!q.alive || groupOf(g, q) === e.group || q.lo.perks.radarImmune) continue;
          const dx = q.move.pos.x - e.pos.x;
          const dz = q.move.pos.z - e.pos.z;
          if (dx * dx + dz * dz > r * r) continue;
          setReveal(q, e.group, T + (def.params.markDurationMs ?? 4000), e.owner);
        }
      }
      break;
    }
    case 'combat_drone': {
      const def = STREAK_BY_ID.combat_drone;
      const owner = g.players.get(e.owner);
      if (owner && owner.alive) {
        const ang = (T / 1000) * 0.8 + e.id;
        const want = {
          x: owner.move.pos.x + Math.sin(ang) * 3,
          y: droneAltitude(g, owner.move.pos, def.params.altitude ?? 8),
          z: owner.move.pos.z + Math.cos(ang) * 3,
        };
        moveTowards(e, want, (def.params.speed ?? 9) * dt);
      }
      if (entityDisabled(g, e)) break;
      if (T >= e.nextAt) {
        const tgt = acquire(g, e, e.pos, def.params.range ?? 40);
        e.tgt = tgt ? tgt.id : -1;
        if (tgt) {
          e.yaw = yawTo(e.pos, tgt.move.pos);
          e.n0++;
          entityFire(g, e, { x: e.pos.x, y: e.pos.y - 0.3, z: e.pos.z }, playerChest(tgt), def.params.damage ?? 12, 2.5, e.n0);
          e.nextAt = T + 60000 / Math.max(60, def.params.rpm ?? 500);
        } else {
          e.nextAt = T + 150;
        }
      }
      break;
    }
    case 'auto_turret': {
      const def = STREAK_BY_ID.auto_turret;
      if (entityDisabled(g, e)) break;
      const muzzle = { x: e.pos.x, y: e.pos.y + 1.0, z: e.pos.z };
      const half = ((def.params.fovDeg ?? 120) * Math.PI) / 360;
      if (T >= e.nextAt || e.tgt < 0) {
        const cur = e.tgt >= 0 ? g.players.get(e.tgt) : undefined;
        if (!cur || !cur.alive || !canSeePlayer(g, muzzle, cur)) {
          const t = acquire(g, e, muzzle, def.params.range ?? 35, e.n1, half);
          if ((t ? t.id : -1) !== e.tgt) {
            e.tgt = t ? t.id : -1;
            e.triggerAt = T + (def.params.acquireMs ?? 450);
          }
        }
        e.nextAt = T + 100;
      }
      const tgt = e.tgt >= 0 ? g.players.get(e.tgt) : undefined;
      if (tgt && tgt.alive) {
        const want = yawTo(muzzle, tgt.move.pos);
        let d = want - e.yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        const maxTurn = (((def.params.turnSpeedDegPerSec ?? 90) * Math.PI) / 180) * dt;
        e.yaw += Math.max(-maxTurn, Math.min(maxTurn, d));
        e.pitch = pitchTo(muzzle, playerChest(tgt));
        if (Math.abs(d) < 0.08 && T >= e.triggerAt && (e.n0 === 0 || T >= e.armedAt)) {
          e.n0++;
          entityFire(g, e, muzzle, playerChest(tgt), def.params.damage ?? 14, 2, e.n0);
          e.armedAt = T + 60000 / Math.max(60, def.params.rpm ?? 600);
        }
      }
      break;
    }
    case 'strike_marker': {
      const def = STREAK_BY_ID.precision_strike;
      if (e.n0 > 0 && T >= e.nextAt) {
        const tgt = e.target as Vec3;
        const r = (def.params.radius ?? 6) * 0.5;
        const ox = (rngNext(g.rng) - 0.5) * 2 * r;
        const oz = (rngNext(g.rng) - 0.5) * 2 * r;
        const x = tgt.x + ox;
        const z = tgt.z + oz;
        const land = skyImpact(g, x, z);
        const top = Math.max(land + 40, g.cfg.map.bounds.max.y + 10);
        const owner = g.players.get(e.owner) ?? null;
        spawnEntity(g, 'strike_missile', owner, { x, y: top, z }, {
          streak: 'precision_strike',
          state: ES.FALLING,
          target: { x, y: land, z },
          vel: { x: 0, y: -70, z: 0 },
          expiresAt: T + 5000,
          global: true,
        });
        e.n0--;
        e.nextAt = T + e.n1;
      }
      break;
    }
    case 'strike_missile': {
      const def = STREAK_BY_ID.precision_strike;
      const tgt = e.target as Vec3;
      e.pos.y += e.vel.y * dt;
      if (e.pos.y <= tgt.y + 0.1) {
        const owner = g.players.get(e.owner) ?? null;
        const c = { x: tgt.x, y: tgt.y + 0.3, z: tgt.z };
        destroyEntity(g, e, null, false);
        explode(g, c, def.params.radius ?? 6, def.params.damage ?? 150, { attacker: owner, group: e.group, cause: 'precision_strike', streak: true });
      }
      break;
    }
    case 'gunship': {
      const def = STREAK_BY_ID.gunship;
      const c = e.target as Vec3;
      const orbit = def.params.orbitRadius ?? 30;
      const ang = ((T - e.bornAt) / 1000) * ((Math.PI * 2) / 24);
      e.pos.x = c.x + Math.cos(ang) * orbit;
      e.pos.z = c.z + Math.sin(ang) * orbit;
      e.yaw = ang + Math.PI;
      if (entityDisabled(g, e)) break;
      if (T >= e.nextAt) {
        const area = (def.params.radius ?? 14) * 2.5;
        let best: SimPlayer | null = null;
        let bestD = Infinity;
        for (const q of g.list) {
          if (!q.alive || groupOf(g, q) === e.group || T < q.protectedUntil) continue;
          const d = Math.hypot(q.move.pos.x - c.x, q.move.pos.z - c.z);
          if (d > area) continue;
          const head = { x: q.move.pos.x, y: q.move.pos.y + q.move.height * 0.8, z: q.move.pos.z };
          if (!sightClear(g, e.pos, head)) continue;
          if (d < bestD) {
            bestD = d;
            best = q;
          }
        }
        if (best) {
          e.n0++;
          e.tgt = best.id;
          entityFire(g, e, e.pos, playerChest(best), def.params.damage ?? 22, 1.2, e.n0);
          e.nextAt = T + 60000 / Math.max(60, def.params.rpm ?? 400);
        } else {
          e.tgt = -1;
          e.nextAt = T + 1000 / Math.max(0.5, def.params.targetsPerSec ?? 2);
        }
      }
      break;
    }
    default:
      break;
  }
}

function playerChest(q: SimPlayer): Vec3 {
  return { x: q.move.pos.x, y: q.move.pos.y + q.move.height * 0.6, z: q.move.pos.z };
}

function moveTowards(e: SimEntity, to: Vec3, step: number): void {
  const dx = to.x - e.pos.x;
  const dy = to.y - e.pos.y;
  const dz = to.z - e.pos.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d < 1e-6) return;
  const k = Math.min(1, step / d);
  e.pos.x += dx * k;
  e.pos.y += dy * k;
  e.pos.z += dz * k;
  e.yaw = Math.atan2(dx, dz);
}
