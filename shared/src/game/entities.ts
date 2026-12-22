/**
 * Generic entity lifecycle (spawn, destroy, per-substep dispatch, expiry) and shared queries
 * (smoke spheres, jammer fields, disabled state).
 */
import type { Vec3 } from '../types/math';
import type { EntityKind, EntityState } from '../types/game';
import { SCORE_VALUES } from '../content/scoring';
import { EQUIPMENT_BY_ID } from '../content/equipment';
import { ABILITY_BY_ID } from '../content/abilities';
import type { Game, SimEntity, SimPlayer } from './state';
import { ES, emit, entityGroupFor, groupOf } from './state';
import { ENTITY_RADIUS, GAME_TUNING } from './tuning';
import { awardScore } from './scoring';
import { updateEquipment } from './equipment';
import { updateAbilityEntity } from './abilities';
import { updateStreakEntity } from './streaks';
import { cloneV, distSq3, roundV } from './util';

const STREAK_KINDS = new Set<EntityKind>([
  'scout_drone',
  'combat_drone',
  'auto_turret',
  'gunship',
  'strike_marker',
  'strike_missile',
  'supply_drop',
]);
const ABILITY_KINDS = new Set<EntityKind>(['barrier', 'med_station', 'supply_box', 'jammer_field', 'holo_decoy']);

export function isStreakKind(k: EntityKind): boolean {
  return STREAK_KINDS.has(k);
}
export function isAbilityKind(k: EntityKind): boolean {
  return ABILITY_KINDS.has(k);
}
export function isEquipmentKind(k: EntityKind): boolean {
  return (EQUIPMENT_BY_ID as Record<string, unknown>)[k] !== undefined;
}

export function spawnEntity(
  g: Game,
  kind: EntityKind,
  owner: SimPlayer | null,
  pos: Vec3,
  init: Partial<SimEntity> = {},
): SimEntity {
  const team = owner ? owner.team : -1;
  const e: SimEntity = {
    id: g.nextEntityId++,
    kind,
    owner: owner ? owner.id : -1,
    team,
    group: owner ? entityGroupFor(g, team, owner.id) : -1,
    pos: cloneV(pos),
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    hp: 0,
    maxHp: 0,
    radius: ENTITY_RADIUS[kind] ?? GAME_TUNING.defaultEntityRadius,
    state: ES.IDLE,
    bornAt: g.time,
    expiresAt: Infinity,
    proj: null,
    stuckTo: null,
    stuckOffset: null,
    fuseAt: Infinity,
    armedAt: Infinity,
    triggerAt: Infinity,
    nextAt: Infinity,
    boxId: -1,
    target: null,
    dead: false,
    disabledUntil: 0,
    used: [],
    shootable: false,
    equip: null,
    ability: null,
    streak: null,
    n0: 0,
    n1: 0,
    tgt: -1,
    global: false,
    stealth: false,
    ...init,
  };
  g.entities.set(e.id, e);
  return e;
}

/**
 * Remove an entity. `scored`: destroyed by `attacker` (enemy) → destroyEquipment / destroyStreak score.
 */
export function destroyEntity(g: Game, e: SimEntity, attacker: SimPlayer | null, scored: boolean): void {
  if (e.dead) return;
  e.dead = true;
  if (e.boxId >= 0) {
    g.world.removeDynamicBox(e.boxId);
    e.boxId = -1;
  }
  if (scored && attacker && groupOf(g, attacker) !== e.group && e.owner !== attacker.id) {
    const pts = isStreakKind(e.kind) ? SCORE_VALUES.destroyStreak : SCORE_VALUES.destroyEquipment;
    awardScore(g, attacker, pts, isStreakKind(e.kind) ? 'destroy_streak' : 'destroy_equipment');
    if (isStreakKind(e.kind) || e.kind === 'barrier') {
      emit(g, { near: roundV(e.pos), radius: GAME_TUNING.explosionEventRadius }, { e: 'explosion', pos: roundV(e.pos), kind: `${e.kind}_destroyed`, radius: 1 });
    }
  }
  g.entities.delete(e.id);
}

/** Is the entity disabled (EMP or inside an enemy jammer field)? */
export function entityDisabled(g: Game, e: SimEntity): boolean {
  if (g.time < e.disabledUntil) return true;
  return inEnemyJammer(g, e.pos, e.group);
}

/** Inside an active jammer field not owned by `group`? */
export function inEnemyJammer(g: Game, pos: Vec3, group: number): boolean {
  for (const j of g.entities.values()) {
    if (j.kind !== 'jammer_field' || j.dead || j.state !== ES.ACTIVE || j.group === group) continue;
    const r = ABILITY_BY_ID.jammer.params.radius ?? 15;
    if (distSq3(j.pos, pos) <= r * r) return true;
  }
  return false;
}

/** Refresh the smoke sphere list (used by sight tests). */
export function refreshSmokes(g: Game): void {
  g.smokes.length = 0;
  const def = EQUIPMENT_BY_ID.smoke;
  const grow = def.params.growMs ?? 1500;
  for (const e of g.entities.values()) {
    if (e.kind !== 'smoke' || e.dead || e.state !== ES.ACTIVE) continue;
    const age = g.time - e.n0;
    const left = e.expiresAt - g.time;
    let r = def.radius * Math.min(1, age / grow);
    if (left < 1500) r *= Math.max(0.2, left / 1500);
    g.smokes.push({ c: { x: e.pos.x, y: e.pos.y + 1.2, z: e.pos.z }, r });
  }
}

/** Advance every entity one substep. */
export function tickEntities(g: Game, dtMs: number): void {
  refreshSmokes(g);
  for (const e of [...g.entities.values()]) {
    if (e.dead) continue;
    if (isEquipmentKind(e.kind)) updateEquipment(g, e, dtMs);
    else if (ABILITY_KINDS.has(e.kind)) updateAbilityEntity(g, e, dtMs);
    else if (STREAK_KINDS.has(e.kind)) updateStreakEntity(g, e, dtMs);
    if (!e.dead && g.time >= e.expiresAt) destroyEntity(g, e, null, false);
  }
}

/** Public state of an entity. */
export function entityPublic(g: Game, e: SimEntity): EntityState {
  const s: EntityState = { id: e.id, kind: e.kind, owner: e.owner, team: e.team, pos: roundV(e.pos) };
  if (e.yaw !== 0) s.yaw = Math.round(e.yaw * 1000) / 1000;
  if (e.pitch !== 0) s.pitch = Math.round(e.pitch * 1000) / 1000;
  if (e.maxHp > 0) {
    s.hp = Math.max(0, Math.round(e.hp));
    s.maxHp = e.maxHp;
  }
  let st = e.state;
  if (st !== ES.FALLING && st !== ES.IDLE && entityDisabled(g, e)) st = ES.DISABLED;
  s.state = st;
  if (Number.isFinite(e.expiresAt)) s.timeLeftMs = Math.max(0, Math.round(e.expiresAt - g.time));
  else if (Number.isFinite(e.fuseAt) && e.fuseAt > g.time) s.timeLeftMs = Math.round(e.fuseAt - g.time);
  return s;
}
