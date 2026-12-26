/**
 * Damage pipeline: hitscan shots with lag compensation, melee, explosions, damage application
 * (protection, friendly fire, armour), kills (credit, assists, medals, killcam) and entity damage.
 */
import type { Vec3 } from '../types/math';
import type { SurfaceType } from '../types/map';
import type { HitPose } from '../sim/hitbox';
import { traceShot } from '../sim/ballistics';
import { computeHitDamage, damageAtDistance } from '../sim/ballistics';
import type { ShotTarget } from '../sim/ballistics';
import type { WeaponEvents } from '../sim/weapon';
import { createHistoryPose } from '../sim/lagcomp';
import type { HistoryPose } from '../sim/lagcomp';
import { explosionFalloff } from '../sim/projectile';
import { SCORE_VALUES } from '../content/scoring';
import { GAME_TUNING } from './tuning';
import type { Game, SimEntity, SimPlayer } from './state';
import { emit, groupOf, isEnemy, weaponStats } from './state';
import { awardMedal, awardScore, resetLifeStreak } from './scoring';
import { multiKillMedalId, streakMedalId } from './medals';
import { buildKillcam } from './killcam';
import { isReplayable } from './replayable';
import { dist3, playerEye, raySphere, roundV, v } from './util';
import { destroyEntity } from './entities';
import type { KillInfo } from './modes/types';

export interface DamageSource {
  /** Player credited with the damage (null = world). */
  attacker: SimPlayer | null;
  cause: string;
  fromPos: Vec3 | null;
  headshot?: boolean;
  melee?: boolean;
  explosive?: boolean;
  /** Damage by a scorestreak entity. */
  streak?: boolean;
  /** Ignore spawn protection (bounds, fall). */
  ignoreProtection?: boolean;
  lastBullet?: boolean;
  /** Number of hits (killcam). */
  hits?: number;
  /** Don't emit the 'hit' event (aggregated elsewhere). */
  silentHit?: boolean;
}

export interface DamageResult {
  dealt: number;
  killed: boolean;
  absorbed: number;
}

const NO_DAMAGE: DamageResult = { dealt: 0, killed: false, absorbed: 0 };

/** Can `attacker` damage `victim` under the rules? */
export function canDamage(g: Game, attacker: SimPlayer | null, victim: SimPlayer): boolean {
  if (!attacker || attacker === victim) return true;
  if (isEnemy(g, attacker, victim)) return true;
  return g.rules.friendlyFire;
}

export function applyDamage(g: Game, victim: SimPlayer, amount: number, src: DamageSource): DamageResult {
  if (!victim.alive || g.ended || !(amount > 0)) return NO_DAMAGE;
  const att = src.attacker;
  if (!canDamage(g, att, victim)) return NO_DAMAGE;
  if (!src.ignoreProtection && att !== victim && g.time < victim.protectedUntil) return NO_DAMAGE;
  // Armour
  let absorbed = 0;
  if (victim.armor > 0) {
    const absorbable = src.headshot ? amount * (1 - GAME_TUNING.headshotArmorBypass) : amount;
    absorbed = Math.min(victim.armor, absorbable);
    victim.armor -= absorbed;
    if (victim.armor <= 0.001) {
      victim.armor = 0;
      victim.fx.armorMs = 0;
    }
  }
  const hpDmg = amount - absorbed;
  const prevHp = victim.hp;
  victim.hp = Math.max(0, victim.hp - hpDmg);
  const dealt = Math.round(Math.min(prevHp, hpDmg) + absorbed);
  victim.lastDamageAt = g.time;
  if (att && att !== victim) {
    victim.damageLog.push({ from: att.id, amount: dealt, t: g.time });
    if (victim.damageLog.length > 32) victim.damageLog.shift();
    att.dealtLog.push({ from: victim.id, amount: dealt, t: g.time });
    if (att.dealtLog.length > 32) att.dealtLog.shift();
    if (isEnemy(g, att, victim)) att.stats.damage += dealt;
  }
  const eye = playerEye(victim);
  let fromDir: Vec3 = v();
  if (src.fromPos) {
    const dx = src.fromPos.x - eye.x;
    const dy = src.fromPos.y - eye.y;
    const dz = src.fromPos.z - eye.z;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l > 1e-6) fromDir = { x: Math.round((dx / l) * 1000) / 1000, y: Math.round((dy / l) * 1000) / 1000, z: Math.round((dz / l) * 1000) / 1000 };
  }
  const killed = victim.hp <= 0;
  emit(g, { player: victim.id }, { e: 'damaged', amount: dealt, fromDir, source: att ? att.id : null, cause: src.cause });
  if (att && att !== victim && !src.silentHit) {
    emit(g, { player: att.id }, { e: 'hit', target: victim.id, dmg: dealt, headshot: src.headshot === true, killed, armor: absorbed > 0 });
  }
  if (victim.brain) victim.brain.onDamaged(g, victim, src.fromPos, att);
  if (killed) killPlayer(g, victim, src);
  return { dealt, killed, absorbed };
}

/** Kill a player (credit, assists, medals, killcam, mode hooks). */
export function killPlayer(g: Game, victim: SimPlayer, src: DamageSource): void {
  if (!victim.alive) return;
  const T = g.time;
  const deathPos = { x: victim.move.pos.x, y: victim.move.pos.y, z: victim.move.pos.z };
  victim.alive = false;
  victim.hp = 0;
  victim.armor = 0;
  victim.stats.deaths++;
  victim.deathAt = T;
  victim.respawnAllowedAt = T + g.rules.respawnDelayMs;
  victim.autoRespawnAt =
    victim.respawnAllowedAt +
    (victim.bot ? GAME_TUNING.botRespawnExtraMs + ((victim.id * 97 + victim.stats.deaths * 31) % 500) : GAME_TUNING.autoRespawnExtraMs);
  victim.wantRespawn = false;
  victim.interacting = false;
  victim.interactMs = 0;
  victim.fx.blindMs = 0;
  victim.fx.stunMs = 0;
  victim.fx.boostMs = 0;
  victim.fx.burnMs = 0;
  victim.fx.armorMs = 0;
  victim.abilityActiveMs = 0;
  g.deaths.push({ pos: deathPos, t: T });
  if (g.deaths.length > 64) g.deaths.shift();

  const att = src.attacker;
  const killer = att && att !== victim ? att : null;
  const enemyKill = killer !== null && isEnemy(g, killer, victim);
  const suicide = att === victim;
  const dist = killer ? dist3(killer.move.pos, deathPos) : 0;
  const info: KillInfo = {
    cause: src.cause,
    headshot: src.headshot === true,
    melee: src.melee === true,
    streak: src.streak === true,
    explosive: src.explosive === true,
  };

  // Assists (enemies of the victim other than the killer, ≥ minDamage within the window).
  const assistTotals = new Map<number, number>();
  for (const d of victim.damageLog) {
    if (T - d.t > GAME_TUNING.assistWindowMs) continue;
    if (killer && d.from === killer.id) continue;
    assistTotals.set(d.from, (assistTotals.get(d.from) ?? 0) + d.amount);
  }
  let assister: SimPlayer | null = null;
  let assistBest = 0;
  const assisters: SimPlayer[] = [];
  for (const [id, total] of assistTotals) {
    const a = g.players.get(id);
    if (!a || total < GAME_TUNING.assistMinDamage || !isEnemy(g, a, victim)) continue;
    assisters.push(a);
    if (total > assistBest) {
      assistBest = total;
      assister = a;
    }
  }

  emit(g, 'all', {
    e: 'kill',
    killer: killer ? killer.id : suicide ? victim.id : null,
    victim: victim.id,
    cause: src.cause,
    headshot: info.headshot,
    assister: enemyKill && assister ? assister.id : null,
    dist: Math.round(dist * 10) / 10,
    lastBullet: src.lastBullet === true,
  });

  if (killer && enemyKill) {
    creditKill(g, killer, victim, src, info, dist, deathPos);
    for (const a of assisters) {
      a.stats.assists++;
      awardScore(g, a, SCORE_VALUES.assist, 'assist');
    }
    const recon = reconAssister(g, killer, victim, assisters);
    if (recon) awardScore(g, recon, SCORE_VALUES.reconAssist, 'recon_assist');
  } else if (killer && !enemyKill) {
    // Team kill: no credit, small penalty.
    awardScore(g, killer, -SCORE_VALUES.kill, 'teamkill', { noStreak: true });
  }

  // Victim per-life state.
  resetLifeStreak(victim);
  victim.killChain = 0;
  victim.lastKilledBy = killer && enemyKill ? killer.id : null;
  victim.carrier = false;
  victim.damageLog.length = 0;
  victim.revealBy.clear();
  // Owned equipment destroyed on owner death (remote charges).
  for (const e of g.entities.values()) {
    if (e.owner === victim.id && e.kind === 'remote_charge' && !e.dead) destroyEntity(g, e, null, false);
  }
  g.modeCtl.onKill(g, victim, killer ?? (suicide ? victim : null), info);
  if (killer?.brain) killer.brain.onKilledEnemy(g, killer, victim);
  if (victim.brain) victim.brain.onDeath(g, victim);
}

function creditKill(
  g: Game,
  killer: SimPlayer,
  victim: SimPlayer,
  src: DamageSource,
  info: KillInfo,
  dist: number,
  deathPos: Vec3,
): void {
  const T = g.time;
  killer.stats.kills++;
  if (killer.alive) killer.killsThisLife++;
  if (killer.killsThisLife > killer.stats.bestStreak) killer.stats.bestStreak = killer.killsThisLife;
  const isWeapon = killer.lo.weaponIds.includes(src.cause);
  if (isWeapon) {
    const ws = weaponStats(killer, src.cause);
    ws.kills++;
    if (info.headshot) ws.headshots++;
  }
  const fromStreak = info.streak;
  awardScore(g, killer, SCORE_VALUES.kill, 'kill', { fromStreak });

  // Medals & bonuses
  if (!g.firstBlood) {
    g.firstBlood = true;
    awardMedal(g, killer, 'first_blood');
  }
  if (info.headshot) {
    killer.stats.headshots++;
    awardMedal(g, killer, 'headshot');
    awardScore(g, killer, SCORE_VALUES.headshotBonus, 'headshot', { fromStreak });
  }
  if (dist > GAME_TUNING.longshotM && !info.streak && !info.explosive) {
    awardMedal(g, killer, 'longshot');
    awardScore(g, killer, SCORE_VALUES.longshotBonus, 'longshot');
  }
  if (killer.lastKilledBy === victim.id) {
    awardMedal(g, killer, 'revenge');
    awardScore(g, killer, SCORE_VALUES.revengeBonus, 'revenge');
    killer.lastKilledBy = null;
  }
  if (info.melee) awardScore(g, killer, SCORE_VALUES.meleeBonus, 'melee');
  // Rescue: the victim recently damaged one of the killer's allies who survived.
  for (const d of victim.dealtLog) {
    if (T - d.t > GAME_TUNING.rescueWindowMs) continue;
    const ally = g.players.get(d.from);
    if (!ally || ally === killer || !ally.alive || isEnemy(g, ally, killer)) continue;
    awardMedal(g, killer, 'rescue');
    awardScore(g, killer, SCORE_VALUES.rescue, 'rescue');
    break;
  }
  const objKind = g.modeCtl.objectiveKillKind(g, victim, killer);
  if (objKind === 'defense') {
    killer.stats.defends++;
    awardMedal(g, killer, 'objective_defense');
    awardScore(g, killer, SCORE_VALUES.defend, 'defend', { objective: true });
  } else if (objKind === 'offense') {
    awardScore(g, killer, SCORE_VALUES.objectiveKillBonus, 'objective_kill', { objective: true });
  }
  if (victim.carrier) awardScore(g, killer, SCORE_VALUES.bombCarrierKill, 'carrier_kill');
  // Multi kills
  if (T - killer.lastKillAt <= GAME_TUNING.multiKillWindowMs) killer.killChain++;
  else killer.killChain = 1;
  killer.lastKillAt = T;
  const mk = multiKillMedalId(killer.killChain);
  if (mk) awardMedal(g, killer, mk);
  const sk = streakMedalId(killer.killsThisLife);
  if (sk) awardMedal(g, killer, sk);
  if (src.lastBullet) awardMedal(g, killer, 'last_bullet');

  // Killcam (victim) + best play candidate.
  {
    const data = buildKillcam(g, killer, victim, {
      cause: src.cause,
      headshot: info.headshot,
      hits: src.hits ?? 1,
      victimPos: deathPos,
    });
    if (g.rules.killcam) emit(g, { player: victim.id }, { e: 'killcam', data });
    const score =
      killer.killChain * 100 +
      Math.min(20, killer.killsThisLife) * 15 +
      (info.headshot ? 30 : 0) +
      (objKind ? 60 : 0) +
      Math.min(60, dist) +
      (info.melee ? 40 : 0);
    // A kill by someone already dead, or on a player who just spawned, has no footage: it can't be the best play.
    if ((!g.bestPlay || score > g.bestPlay.score) && isReplayable(data)) g.bestPlay = { score, data };
  }
}

// ============================================================ shots

const _poses: HistoryPose[] = [];
const _targets: ShotTarget[] = [];

function buildTargets(g: Game, shooter: SimPlayer): ShotTarget[] {
  _targets.length = 0;
  const live = shooter.rewindT >= g.time - 0.5;
  let i = 0;
  for (const q of g.list) {
    if (!q.alive || q === shooter) continue;
    if (!isEnemy(g, shooter, q) && !g.rules.friendlyFire) continue;
    let pose: HitPose = q.move;
    if (!live) {
      while (_poses.length <= i) _poses.push(createHistoryPose());
      const s = q.history.sample(shooter.rewindT, _poses[i]);
      if (s) pose = s;
    }
    i++;
    _targets.push({ id: q.id, pose });
  }
  return _targets;
}

/** Nearest shootable entity hit by the ray before `maxDist` (not owned by the shooter's group unless FF). */
export function rayEntity(g: Game, shooter: SimPlayer | null, o: Vec3, d: Vec3, maxDist: number): { e: SimEntity; t: number } | null {
  let best: SimEntity | null = null;
  let bestT = maxDist;
  const grp = shooter ? groupOf(g, shooter) : -999;
  for (const e of g.entities.values()) {
    if (e.dead || !e.shootable || e.kind === 'barrier') continue;
    if (e.group === grp) continue;
    const t = raySphere(o, d, e.pos, e.radius, bestT);
    if (t >= 0 && t < bestT) {
      bestT = t;
      best = e;
    }
  }
  return best ? { e: best, t: bestT } : null;
}

function barrierByBox(g: Game, boxIndex: number): SimEntity | null {
  for (const e of g.entities.values()) if (e.kind === 'barrier' && e.boxId === boxIndex && !e.dead) return e;
  return null;
}

/** Hitscan resolution of the shots fired by `p` this input (weapon events). */
export function processShots(g: Game, p: SimPlayer, wev: WeaponEvents): void {
  if (wev.shots.length === 0) return;
  const origin = playerEye(p);
  const targets = buildTargets(g, p);
  for (const shot of wev.shots) {
    const slot = shot.slot;
    const st = p.lo.stats[slot];
    const def = p.lo.defs[slot];
    const wid = p.lo.weaponIds[slot];
    const suppressed = p.lo.suppressed[slot];
    const ends: Vec3[] = [];
    const surfaces: Array<SurfaceType | 'player' | null> = [];
    const perTarget = new Map<number, { dmg: number; head: boolean; hits: number }>();
    const opts = {
      headshotsOnly: g.rules.headshotsOnly,
      oneShotKill: g.rules.oneShotKill,
      hardcoreMult: g.rules.hardcore ? GAME_TUNING.hardcoreDamageMult : 1,
    };
    for (const dir of shot.pellets) {
      const tr = traceShot(g.world, origin, dir, st.maxRange, targets, p.id);
      const hitDist = tr.player ? tr.player.dist : tr.world ? tr.world.dist : st.maxRange;
      const ent = rayEntity(g, p, origin, dir, hitDist);
      if (ent) {
        const pt = { x: origin.x + dir.x * ent.t, y: origin.y + dir.y * ent.t, z: origin.z + dir.z * ent.t };
        ends.push(roundV(pt));
        surfaces.push('metal');
        damageEntity(g, ent.e, damageAtDistance(st, ent.t), p, wid);
        continue;
      }
      ends.push(roundV(tr.end));
      if (tr.player) {
        surfaces.push('player');
        const dmg = computeHitDamage(def, st, tr.player.zone, tr.player.dist, opts);
        let acc = perTarget.get(tr.player.id);
        if (!acc) {
          acc = { dmg: 0, head: false, hits: 0 };
          perTarget.set(tr.player.id, acc);
        }
        acc.dmg += dmg;
        acc.hits++;
        if (tr.player.zone === 'head') acc.head = true;
      } else if (tr.world) {
        surfaces.push(tr.world.surface);
        if (g.world.isDynamic(tr.world.boxIndex)) {
          const b = barrierByBox(g, tr.world.boxIndex);
          if (b && b.group !== groupOf(g, p)) damageEntity(g, b, damageAtDistance(st, tr.world.dist), p, wid);
        }
      } else {
        surfaces.push(null);
      }
    }
    // Stats / records / events
    p.stats.shots++;
    const ws = weaponStats(p, wid);
    ws.shots++;
    if (perTarget.size > 0) {
      p.stats.hits++;
      ws.hits++;
    }
    const first = ends[0] ?? origin;
    g.shots.push({ t: g.time, shooter: p.id, origin: roundV(origin), end: first });
    p.lastFireAt = g.time;
    p.lastFireTick = g.tick;
    p.lastFireSuppressed = suppressed;
    p.noisePos = { x: origin.x, y: origin.y, z: origin.z };
    p.noiseAt = g.time;
    p.noiseLoud = suppressed ? st.soundRange * GAME_TUNING.suppressedSoundMult : st.soundRange;
    if (g.rules.radar && !suppressed) revealToEnemies(g, p, g.time + GAME_TUNING.fireRevealMs, false);
    if (p.protectedUntil > g.time) p.protectedUntil = g.time; // firing cancels spawn protection
    const radius = Math.max(
      GAME_TUNING.shotEventMinRadius * (suppressed ? 0.6 : 1),
      suppressed ? st.soundRange * GAME_TUNING.suppressedSoundMult : st.soundRange,
    );
    emit(g, { near: roundV(origin), radius, except: p.id }, {
      e: 'shot',
      id: p.id,
      weaponId: wid,
      origin: roundV(origin),
      ends,
      surfaces,
      suppressed,
    });
    const lastBullet = p.weapon.ammo[slot] === 0;
    for (const [tid, acc] of perTarget) {
      const victim = g.players.get(tid);
      if (!victim) continue;
      applyDamage(g, victim, acc.dmg, {
        attacker: p,
        cause: wid,
        fromPos: origin,
        headshot: acc.head,
        lastBullet,
        hits: acc.hits,
      });
    }
    if (p.brain) p.brain.onFired(g, p);
  }
}

/** Reveal a player to every enemy group until `until` (respecting radarImmune when `radarSource`). */
export function revealToEnemies(g: Game, p: SimPlayer, until: number, radarSource: boolean): void {
  if (radarSource && p.lo.perks.radarImmune) return;
  const myGroup = groupOf(g, p);
  if (g.teams) {
    const other = p.team === 0 ? 1 : 0;
    if (other !== myGroup) setReveal(p, other, until);
  } else {
    for (const q of g.list) {
      const grp = groupOf(g, q);
      if (grp !== myGroup) setReveal(p, grp, until);
    }
  }
}

/** `by` = player whose recon revealed them (recon assist); firing reveals have no author. */
export function setReveal(p: SimPlayer, group: number, until: number, by: number | null = null): void {
  const cur = p.reveal.get(group) ?? 0;
  if (until > cur) p.reveal.set(group, until);
  if (by !== null) markRecon(p, group, until, by);
}

/** Whose recon helps `group` with `p` until then (recon assist); does not reveal anything by itself. */
export function markRecon(p: SimPlayer, group: number, until: number, by: number): void {
  const r = p.revealBy.get(group);
  if (!r) p.revealBy.set(group, { by, until });
  else if (until >= r.until) { r.by = by; r.until = until; }
}

/** Ally of the killer whose recon was still marking the victim (never the killer nor a damage assister). */
function reconAssister(g: Game, killer: SimPlayer, victim: SimPlayer, assisters: readonly SimPlayer[]): SimPlayer | null {
  const grp = groupOf(g, killer);
  const r = victim.revealBy.get(grp);
  if (!r || r.until <= g.time || r.by === killer.id || (g.jammedUntil.get(grp) ?? 0) > g.time) return null;
  const a = g.players.get(r.by);
  return a && groupOf(g, a) === grp && !assisters.includes(a) ? a : null;
}

// ============================================================ melee

export function processMelee(g: Game, p: SimPlayer): void {
  emit(g, { near: roundV(p.move.pos), radius: GAME_TUNING.actionSoundRadius, except: p.id }, { e: 'melee', id: p.id });
  p.lastMeleeAt = g.time;
  const eye = playerEye(p);
  const fx = Math.sin(p.move.yaw);
  const fz = Math.cos(p.move.yaw);
  let best: SimPlayer | null = null;
  let bestD = Infinity;
  const live = p.rewindT >= g.time - 0.5;
  const pose = createHistoryPose();
  for (const q of g.list) {
    if (!q.alive || q === p || !canDamage(g, p, q)) continue;
    let qp = q.move.pos;
    let qh = q.move.height;
    if (!live) {
      const s = q.history.sample(p.rewindT, pose);
      if (s) {
        qp = s.pos;
        qh = s.height;
      }
    }
    const dx = qp.x - eye.x;
    const dz = qp.z - eye.z;
    const dh = Math.sqrt(dx * dx + dz * dz);
    if (dh > GAME_TUNING.meleeRange + 0.35) continue;
    const chestY = qp.y + qh * 0.6;
    if (Math.abs(chestY - eye.y) > 1.6) continue;
    if (dh > 0.3) {
      const c = (dx * fx + dz * fz) / dh;
      if (c < GAME_TUNING.meleeConeCos) continue;
    }
    const tgt = { x: qp.x, y: chestY, z: qp.z };
    if (!g.world.segmentClear(eye, tgt, 'bullet')) continue;
    if (dh < bestD) {
      bestD = dh;
      best = q;
    }
  }
  if (best) {
    applyDamage(g, best, GAME_TUNING.meleeDamage, { attacker: p, cause: 'melee', fromPos: eye, melee: true });
    if (p.protectedUntil > g.time) p.protectedUntil = g.time;
  }
}

// ============================================================ explosions

export interface ExplosionSrc {
  attacker: SimPlayer | null;
  /** Group that owns the explosive (entities of that group are not damaged). */
  group: number;
  cause: string;
  streak?: boolean;
}

/** Area damage with falloff & cover. Returns number of players damaged. */
export function explode(g: Game, center: Vec3, radius: number, damage: number, src: ExplosionSrc, kind = src.cause): number {
  emit(g, { near: roundV(center), radius: GAME_TUNING.explosionEventRadius }, { e: 'explosion', pos: roundV(center), kind, radius });
  let n = 0;
  for (const q of g.list) {
    if (!q.alive) continue;
    const f = explosionFalloff(center, radius, q.move.pos, g.world, q.move.height);
    if (f <= 0) continue;
    const dmg = Math.round(damage * f);
    if (dmg <= 0) continue;
    const r = applyDamage(g, q, dmg, {
      attacker: src.attacker,
      cause: src.cause,
      fromPos: center,
      explosive: true,
      streak: src.streak === true,
    });
    if (r.dealt > 0) n++;
  }
  for (const e of [...g.entities.values()]) {
    if (e.dead || !e.shootable || e.group === src.group) continue;
    const d = dist3(center, e.pos);
    if (d >= radius + e.radius) continue;
    const f = 1 - Math.max(0, d - e.radius) / radius;
    damageEntity(g, e, damage * f, src.attacker, src.cause);
  }
  return n;
}

/** Damage a shootable entity; destroys it at 0 hp (score for destroying enemy equipment/streaks). */
export function damageEntity(g: Game, e: SimEntity, amount: number, attacker: SimPlayer | null, _cause: string): void {
  if (e.dead || !e.shootable || !(amount > 0)) return;
  e.hp -= amount;
  if (attacker) emit(g, { player: attacker.id }, { e: 'hit', target: -e.id, dmg: Math.round(amount), headshot: false, killed: e.hp <= 0, armor: false });
  if (e.hp <= 0) destroyEntity(g, e, attacker, true);
}
