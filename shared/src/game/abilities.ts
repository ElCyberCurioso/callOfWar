/**
 * Abilities (ABILITY edge; rules.abilities; server-validated cooldowns).
 */
import type { Vec3 } from '../types/math';
import { ABILITY_BY_ID } from '../content/abilities';
import { EQUIPMENT_BY_ID } from '../content/equipment';
import { PLAYER_RADIUS } from '../constants/index';
import type { Game, SimEntity, SimPlayer } from './state';
import { ES, emit, groupOf } from './state';
import { setReveal } from './combat';
import { inEnemyJammer, spawnEntity } from './entities';
import { awardHealing } from './scoring';
import { fakeShot } from './equipment';
import { groundBelow, roundV } from './util';
import { refillPlayer } from './players';

/** Try to activate the player's ability. Returns false (and emits a msg) when rejected. */
export function activateAbility(g: Game, p: SimPlayer): boolean {
  const id = p.lo.ability;
  if (!g.rules.abilities || !id || !p.alive) return false;
  const def = ABILITY_BY_ID[id];
  if (!def) return false;
  if (p.abilityCooldownMs > 0) {
    emit(g, { player: p.id }, { e: 'msg', key: 'ability_cooldown', params: { ms: Math.ceil(p.abilityCooldownMs) } });
    return false;
  }
  const T = g.time;
  const pos = p.move.pos;
  const fx = Math.sin(p.move.yaw);
  const fz = Math.cos(p.move.yaw);
  switch (id) {
    case 'kinetic_boost':
      p.fx.boostMs = def.durationMs;
      break;
    case 'armor_plate':
      p.armor = def.params.armor ?? 40;
      p.fx.armorMs = def.durationMs;
      break;
    case 'recon_pulse': {
      const r = def.params.radius ?? 25;
      const grp = groupOf(g, p);
      for (const q of g.list) {
        if (!q.alive || groupOf(g, q) === grp || q.lo.perks.radarImmune) continue;
        const dx = q.move.pos.x - pos.x;
        const dy = q.move.pos.y - pos.y;
        const dz = q.move.pos.z - pos.z;
        if (dx * dx + dy * dy + dz * dz > r * r) continue;
        if (inEnemyJammer(g, q.move.pos, grp)) continue;
        setReveal(q, grp, T + def.durationMs, p.id);
      }
      break;
    }
    case 'med_station': {
      const gp = { x: pos.x, y: groundBelow(g, pos.x, pos.z, pos.y + 0.5, pos.y), z: pos.z };
      spawnEntity(g, 'med_station', p, gp, {
        ability: id,
        state: ES.ACTIVE,
        hp: def.params.hp ?? 120,
        maxHp: def.params.hp ?? 120,
        shootable: true,
        expiresAt: T + def.durationMs,
      });
      break;
    }
    case 'barrier': {
      const placed = placeBarrier(g, p, def.params.width ?? 2.4, def.params.height ?? 1.6, def.params.thickness ?? 0.25);
      if (!placed) {
        emit(g, { player: p.id }, { e: 'msg', key: 'ability_blocked' });
        return false;
      }
      const e = spawnEntity(g, 'barrier', p, placed.center, {
        ability: id,
        state: ES.ACTIVE,
        hp: def.params.hp ?? 300,
        maxHp: def.params.hp ?? 300,
        shootable: true,
        global: true,
        expiresAt: T + def.durationMs,
        yaw: placed.yaw,
        radius: 1.2,
      });
      e.boxId = placed.boxId;
      break;
    }
    case 'supply_box': {
      const x = pos.x + fx * 1.0;
      const z = pos.z + fz * 1.0;
      const ok = g.world.segmentClear({ x: pos.x, y: pos.y + 0.5, z: pos.z }, { x, y: pos.y + 0.5, z }, 'move');
      const px = ok ? x : pos.x;
      const pz = ok ? z : pos.z;
      spawnEntity(g, 'supply_box', p, { x: px, y: groundBelow(g, px, pz, pos.y + 0.5, pos.y), z: pz }, {
        ability: id,
        state: ES.ACTIVE,
        hp: def.params.hp ?? 100,
        maxHp: def.params.hp ?? 100,
        shootable: true,
        expiresAt: T + def.durationMs,
      });
      break;
    }
    case 'jammer':
      spawnEntity(g, 'jammer_field', p, { x: pos.x, y: pos.y, z: pos.z }, {
        ability: id,
        state: ES.ACTIVE,
        hp: def.params.hp ?? 80,
        maxHp: def.params.hp ?? 80,
        shootable: true,
        expiresAt: T + def.durationMs,
      });
      break;
    case 'holo_decoy': {
      const x = pos.x + fx * 0.8;
      const z = pos.z + fz * 0.8;
      const ok = g.world.segmentClear({ x: pos.x, y: pos.y + 0.5, z: pos.z }, { x, y: pos.y + 0.5, z }, 'move');
      spawnEntity(g, 'holo_decoy', p, ok ? { x, y: pos.y, z } : { x: pos.x, y: pos.y, z: pos.z }, {
        ability: id,
        state: ES.ACTIVE,
        hp: def.params.hp ?? 40,
        maxHp: def.params.hp ?? 40,
        shootable: true,
        yaw: p.move.yaw,
        expiresAt: T + def.durationMs,
        nextAt: T + 300,
      });
      break;
    }
  }
  p.abilityCooldownMs = def.cooldownMs;
  p.abilityActiveMs = def.durationMs;
  p.stats.abilitiesUsed++;
  emit(g, { near: roundV(pos), radius: 40 }, { e: 'ability', id: p.id, ability: id, pos: roundV(pos) });
  return true;
}

/** Axis-aligned barrier box in front of the player (yaw snapped to 90°). */
export function barrierBox(center: Vec3, yaw: number, width: number, height: number, thickness: number): { min: Vec3; max: Vec3 } {
  const alongX = Math.abs(Math.cos(yaw)) > 0.5; // facing ±Z → wall spans X
  const hx = (alongX ? width : thickness) / 2;
  const hz = (alongX ? thickness : width) / 2;
  return {
    min: { x: center.x - hx, y: center.y, z: center.z - hz },
    max: { x: center.x + hx, y: center.y + height, z: center.z + hz },
  };
}

function placeBarrier(
  g: Game,
  p: SimPlayer,
  width: number,
  height: number,
  thickness: number,
): { center: Vec3; yaw: number; boxId: number } | null {
  const yaw = Math.round(p.move.yaw / (Math.PI / 2)) * (Math.PI / 2);
  const fx = Math.round(Math.sin(yaw));
  const fz = Math.round(Math.cos(yaw));
  for (const d of [1.3, 0.95]) {
    const cx = p.move.pos.x + fx * d;
    const cz = p.move.pos.z + fz * d;
    const gy = g.world.groundHeight(cx, cz, p.move.pos.y + 0.5, 0.1);
    if (!Number.isFinite(gy) || Math.abs(gy - p.move.pos.y) > 0.6) continue;
    const center = { x: cx, y: gy, z: cz };
    const box = barrierBox(center, yaw, width, height, thickness);
    const probeMin = { x: box.min.x, y: box.min.y + 0.05, z: box.min.z };
    if (g.world.overlapsAABB(probeMin, box.max, 'move')) continue;
    let blocked = false;
    for (const q of g.list) {
      if (!q.alive) continue;
      const m = q.move;
      if (
        m.pos.x + PLAYER_RADIUS > box.min.x &&
        m.pos.x - PLAYER_RADIUS < box.max.x &&
        m.pos.z + PLAYER_RADIUS > box.min.z &&
        m.pos.z - PLAYER_RADIUS < box.max.z &&
        m.pos.y < box.max.y &&
        m.pos.y + m.height > box.min.y
      ) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    const boxId = g.world.addDynamicBox({ min: box.min, max: box.max, surface: 'metal' });
    return { center, yaw, boxId };
  }
  return null;
}

export function updateAbilityEntity(g: Game, e: SimEntity, dtMs: number): void {
  const dt = dtMs / 1000;
  switch (e.kind) {
    case 'med_station': {
      const def = ABILITY_BY_ID.med_station;
      const r = def.params.radius ?? 5;
      const heal = (def.params.healPerSec ?? 20) * dt;
      const owner = g.players.get(e.owner);
      for (const q of g.list) {
        if (!q.alive || groupOf(g, q) !== e.group || q.hp >= q.maxHp) continue;
        const dx = q.move.pos.x - e.pos.x;
        const dy = q.move.pos.y - e.pos.y;
        const dz = q.move.pos.z - e.pos.z;
        if (dx * dx + dy * dy + dz * dz > r * r) continue;
        const before = q.hp;
        q.hp = Math.min(q.maxHp, q.hp + heal);
        if (owner && q !== owner) {
          const acc = { v: e.n1 };
          awardHealing(g, owner, q.hp - before, acc);
          e.n1 = acc.v;
        }
      }
      break;
    }
    case 'supply_box': {
      for (const q of g.list) {
        if (!q.alive || groupOf(g, q) !== e.group || e.used.includes(q.id)) continue;
        const dx = q.move.pos.x - e.pos.x;
        const dz = q.move.pos.z - e.pos.z;
        if (dx * dx + dz * dz > 1.8 * 1.8 || Math.abs(q.move.pos.y - e.pos.y) > 1.5) continue;
        e.used.push(q.id);
        refillPlayer(g, q, false);
        emit(g, { player: q.id }, { e: 'effect', kind: 'resupply', ms: 0 });
      }
      break;
    }
    case 'holo_decoy': {
      const def = ABILITY_BY_ID.holo_decoy;
      if (e.state === ES.ACTIVE) {
        const sp = (def.params.moveSpeed ?? 3.5) * dt;
        const nx = e.pos.x + Math.sin(e.yaw) * sp;
        const nz = e.pos.z + Math.cos(e.yaw) * sp;
        const gy = g.world.groundHeight(nx, nz, e.pos.y + 0.5, 0.25);
        const okGround = Number.isFinite(gy) && Math.abs(gy - e.pos.y) <= 0.5;
        const hullMin = { x: nx - 0.3, y: (okGround ? gy : e.pos.y) + 0.05, z: nz - 0.3 };
        const hullMax = { x: nx + 0.3, y: (okGround ? gy : e.pos.y) + 1.75, z: nz + 0.3 };
        if (okGround && !g.world.overlapsAABB(hullMin, hullMax, 'move')) {
          e.pos.x = nx;
          e.pos.z = nz;
          e.pos.y = gy;
          e.vel = { x: Math.sin(e.yaw) * (def.params.moveSpeed ?? 3.5), y: 0, z: Math.cos(e.yaw) * (def.params.moveSpeed ?? 3.5) };
        } else {
          e.vel = { x: 0, y: 0, z: 0 };
        }
        if (g.time >= e.nextAt) {
          e.nextAt = g.time + 60000 / Math.max(30, def.params.fakeFireRpm ?? 300);
          e.n0++;
          fakeShot(g, e, e.n0);
        }
      }
      break;
    }
    default:
      break;
  }
}

/** Equipment counts refill helper used by supply box / supply drop. */
export function equipmentMax(id: string | null): number {
  if (!id) return 0;
  return (EQUIPMENT_BY_ID as Record<string, { maxCarry: number } | undefined>)[id]?.maxCarry ?? 0;
}
