/**
 * Player lifecycle: creation, spawning, refills, per-substep timers (regen, effects, cooldowns, burn,
 * ammo regen), respawn scheduling and public flags.
 */
import type { SimPlayerInit } from '../types/game';
import { PF } from '../types/game';
import { createMoveState, eyeHeightForHull } from '../sim/movement';
import { createInputCmd } from '../sim/input';
import { HANDS } from '../sim/hands';
import { createWeaponRuntime, drawFresh } from '../sim/weapon';
import { PoseHistory } from '../sim/lagcomp';
import { EQUIPMENT_BY_ID } from '../content/equipment';
import { ABILITY_BY_ID } from '../content/abilities';
import { BOT_PROFILE_IDS } from '../content/bots';
import type { Game, SimPlayer } from './state';
import { ES, emit, emptyStats, groupOf } from './state';
import { GAME_TUNING } from './tuning';
import { resolveLoadout } from './loadout';
import { createPlayerStepScratch, weaponSeedFor } from './playerStep';
import { applyDamage } from './combat';
import { selectSpawn } from './spawns';
import { inEnemyJammer } from './entities';
import { resetLifeStreak } from './scoring';
import { roundV } from './util';

export function createSimPlayer(g: Game, init: SimPlayerInit): SimPlayer {
  const lo = resolveLoadout(init.loadout, g.rules, g.cfg.modeId, init.level, 0);
  const team = g.teams ? (init.team === 1 ? 1 : 0) : -1;
  const pos = { x: 0, y: 0, z: 0 };
  const p: SimPlayer = {
    id: init.id,
    name: init.name,
    team,
    bot: init.bot,
    difficulty: init.botDifficulty ?? g.rules.botDifficulty ?? 'normal',
    profile: init.botProfile ?? BOT_PROFILE_IDS[Math.abs(init.id) % BOT_PROFILE_IDS.length] ?? 'aggressive',
    level: init.level,
    cosmetics: init.cosmetics,
    rawLoadout: init.loadout,
    pendingLoadout: null,
    lo,
    loadoutVersion: 1,
    classesUsed: [lo.loadout.id],
    connected: true,
    alive: false,
    hp: 0,
    maxHp: g.rules.maxHealth,
    armor: 0,
    move: createMoveState(pos, 0),
    weapon: createWeaponRuntime(lo.stats[0], lo.stats[1]),
    history: new PoseHistory(GAME_TUNING.poseHistoryCapacity),
    seed: weaponSeedFor(g.cfg.seed, init.id),
    scratch: createPlayerStepScratch(),
    inputs: {
      stats: lo.stats,
      defs: lo.defs,
      perks: lo.perks,
      rules: g.rules,
      stunned: false,
      boosted: false,
      alive: false,
      frozen: false,
      seed: weaponSeedFor(g.cfg.seed, init.id),
    },
    queue: [],
    lastSeq: 0,
    lastCmd: createInputCmd(),
    lastInputAt: g.time,
    credit: 0,
    prevBtn: 0,
    lethalCount: 0,
    tacticalCount: 0,
    abilityCooldownMs: 0,
    abilityActiveMs: 0,
    fx: { blindMs: 0, stunMs: 0, empMs: 0, boostMs: 0, armorMs: 0, burnMs: 0, burnOwner: null, jammed: false, inSmoke: false },
    protectedUntil: 0,
    spawnAt: 0,
    spawnCount: 0,
    lastDamageAt: -Infinity,
    deathAt: g.time,
    respawnAllowedAt: g.time,
    autoRespawnAt: g.time,
    wantRespawn: true,
    damageLog: [],
    dealtLog: [],
    streakPoints: 0,
    streakFromStreaks: 0,
    healPoints: 0,
    streakReady: [false, false, false],
    streakEarned: [false, false, false],
    killsThisLife: 0,
    killChain: 0,
    lastKillAt: -Infinity,
    lastKilledBy: null,
    stats: emptyStats(),
    gunLevel: 0,
    spectating: null,
    reveal: new Map(),
    revealBy: new Map(),
    lastFireAt: -Infinity,
    lastFireTick: -1,
    lastFireSuppressed: false,
    interactMs: 0,
    interacting: false,
    carrier: false,
    noisePos: { x: 0, y: 0, z: 0 },
    noiseAt: -Infinity,
    noiseLoud: 0,
    visibleTo: new Map(),
    brain: null,
    joinedAt: g.time,
    rewindT: g.time,
    lastMeleeAt: -Infinity,
    cast: null,
    ammoRegenAcc: 0,
  };
  p.stats.classesUsed = [...p.classesUsed];
  return p;
}

/** Re-resolve the loadout (pending class change, gun game level change). */
export function applyLoadout(g: Game, p: SimPlayer): void {
  if (p.pendingLoadout) {
    p.rawLoadout = p.pendingLoadout;
    p.pendingLoadout = null;
  }
  p.lo = resolveLoadout(p.rawLoadout, g.rules, g.cfg.modeId, p.level, p.gunLevel);
  p.loadoutVersion++;
  if (!p.classesUsed.includes(p.lo.loadout.id)) {
    p.classesUsed.push(p.lo.loadout.id);
    p.stats.classesUsed = [...p.classesUsed];
  }
  p.inputs.stats = p.lo.stats;
  p.inputs.defs = p.lo.defs;
  p.inputs.perks = p.lo.perks;
}

/** Full ammo + equipment (+ optional armour) refill. */
export function refillPlayer(g: Game, p: SimPlayer, armor: boolean): void {
  const w = p.weapon;
  for (const i of [0, 1] as const) {
    w.ammo[i] = p.lo.stats[i].magSize;
    w.reserve[i] = p.lo.stats[i].reserveAmmo;
  }
  p.lethalCount = p.lo.lethalMax;
  p.tacticalCount = p.lo.tacticalMax;
  if (armor) {
    const def = ABILITY_BY_ID.armor_plate;
    p.armor = Math.max(p.armor, def.params.armor ?? 40);
    p.fx.armorMs = Math.max(p.fx.armorMs, def.durationMs);
  }
}

/** Spawn (or respawn) a player at a selected spawn point. */
export function spawnPlayer(g: Game, p: SimPlayer, at?: { pos: { x: number; y: number; z: number }; yaw: number }): void {
  applyLoadout(g, p);
  const choice = at ?? selectSpawn(g, p, g.modeCtl.spawnPool(g, p));
  p.move = createMoveState(choice.pos, choice.yaw);
  p.move.prevBtn = p.lastCmd.btn;
  p.weapon = createWeaponRuntime(p.lo.stats[0], p.lo.stats[1]);
  drawFresh(p.weapon, p.lo.stats, 0, null, p.lo.perks.switchSpeedMult);
  p.cast = null;
  p.weapon.prevBtn = p.lastCmd.btn;
  p.prevBtn = p.lastCmd.btn;
  p.alive = true;
  p.maxHp = g.rules.maxHealth;
  p.hp = p.maxHp;
  p.armor = 0;
  p.lethalCount = p.lo.lethalMax;
  p.tacticalCount = p.lo.tacticalMax;
  p.fx.blindMs = 0;
  p.fx.stunMs = 0;
  p.fx.empMs = 0;
  p.fx.boostMs = 0;
  p.fx.armorMs = 0;
  p.fx.burnMs = 0;
  p.abilityActiveMs = 0;
  p.spawnAt = g.time;
  p.spawnCount++;
  p.protectedUntil = g.time + g.rules.spawnProtectionMs;
  p.lastDamageAt = -Infinity;
  p.damageLog.length = 0;
  p.interacting = false;
  p.interactMs = 0;
  p.wantRespawn = false;
  p.spectating = null;
  p.history.clear();
  p.history.push(g.time, p.move);
  resetLifeStreak(p);
  p.visibleTo.clear();
  emit(g, { player: p.id }, {
    e: 'spawn',
    id: p.id,
    pos: roundV(p.move.pos),
    yaw: p.move.yaw,
    primary: p.lo.weaponLoadouts[0],
    secondary: p.lo.weaponLoadouts[1],
    protectedMs: g.rules.spawnProtectionMs,
  });
  if (p.brain) p.brain.onSpawn(g, p);
}

/** Per-substep timers for every player (alive and dead). */
export function tickPlayers(g: Game, dtMs: number): void {
  const T = g.time;
  const regenOn = g.rules.regen && !g.rules.hardcore;
  for (const p of g.list) {
    if (p.abilityCooldownMs > 0) p.abilityCooldownMs = Math.max(0, p.abilityCooldownMs - dtMs);
    if (p.abilityActiveMs > 0) p.abilityActiveMs = Math.max(0, p.abilityActiveMs - dtMs);
    if (!p.alive) continue;
    p.stats.timePlayedMs += dtMs;
    const fx = p.fx;
    if (fx.blindMs > 0) fx.blindMs = Math.max(0, fx.blindMs - dtMs);
    if (fx.stunMs > 0) fx.stunMs = Math.max(0, fx.stunMs - dtMs);
    if (fx.empMs > 0) fx.empMs = Math.max(0, fx.empMs - dtMs);
    if (fx.boostMs > 0) fx.boostMs = Math.max(0, fx.boostMs - dtMs);
    if (fx.armorMs > 0) {
      fx.armorMs = Math.max(0, fx.armorMs - dtMs);
      if (fx.armorMs <= 0) p.armor = 0;
    }
    const grp = groupOf(g, p);
    fx.jammed = (g.jammedUntil.get(grp) ?? 0) > T || inEnemyJammer(g, p.move.pos, grp);
    fx.inSmoke = false;
    for (const s of g.smokes) {
      const dx = p.move.pos.x - s.c.x;
      const dy = p.move.pos.y + 1.2 - s.c.y;
      const dz = p.move.pos.z - s.c.z;
      if (dx * dx + dy * dy + dz * dz < s.r * s.r) {
        fx.inSmoke = true;
        break;
      }
    }
    // Burn (incendiary)
    if (fx.burnMs > 0) {
      fx.burnMs = Math.max(0, fx.burnMs - dtMs);
      const dps = EQUIPMENT_BY_ID.incendiary.params.dotPerSec ?? 18;
      const owner = fx.burnOwner !== null ? (g.players.get(fx.burnOwner) ?? null) : null;
      applyDamage(g, p, (dps * dtMs) / 1000, { attacker: owner, cause: 'incendiary', fromPos: null, explosive: true, silentHit: true });
      if (!p.alive) continue;
    }
    // Health regen
    if (regenOn && p.hp < p.maxHp && T - p.lastDamageAt >= g.rules.regenDelayMs) {
      p.hp = Math.min(p.maxHp, p.hp + (g.rules.regenPerSec * dtMs) / 1000);
    }
    // Ammo regen perk (fraction of a magazine per second into the reserve).
    const ar = p.lo.perks.ammoRegenPerSec;
    if (ar > 0 && !g.rules.infiniteAmmo) {
      for (const i of [0, 1] as const) {
        const st = p.lo.stats[i];
        if (p.weapon.reserve[i] >= st.reserveAmmo) continue;
        p.ammoRegenAcc += (st.magSize * ar * dtMs) / 1000 / 2;
        if (p.ammoRegenAcc >= 1) {
          const n = Math.floor(p.ammoRegenAcc);
          p.ammoRegenAcc -= n;
          p.weapon.reserve[i] = Math.min(st.reserveAmmo, p.weapon.reserve[i] + n);
        }
      }
    }
  }
}

/** Respawn whoever is due (skip pressed after the delay, or automatic). */
export function processRespawns(g: Game): void {
  const T = g.time;
  for (const p of g.list) {
    if (p.alive) continue;
    if (!g.modeCtl.canRespawn(g, p)) continue;
    const due = (p.wantRespawn && T >= p.respawnAllowedAt) || T >= p.autoRespawnAt || (p.bot && T >= p.respawnAllowedAt + GAME_TUNING.botRespawnExtraMs);
    if (due) spawnPlayer(g, p);
  }
}

/** Public flags of `p` as seen by `viewerGroup` (REVEALED depends on the viewer). */
export function publicFlags(g: Game, p: SimPlayer, viewerGroup: number | null, revealOk = true): number {
  let f = 0;
  const m = p.move;
  const w = p.weapon;
  const T = g.time;
  if (p.alive) f |= PF.ALIVE;
  if (m.sprinting) f |= PF.SPRINT;
  if (w.adsT > 0.5) f |= PF.ADS;
  if (w.reloadLeftMs > 0) f |= PF.RELOAD;
  if (m.slideTime > 0) f |= PF.SLIDE;
  if (m.mantleTime > 0) f |= PF.MANTLE;
  if (!m.onGround) f |= PF.AIR;
  if (p.alive && T < p.protectedUntil) f |= PF.PROTECTED;
  if (p.fx.boostMs > 0) f |= PF.BOOST;
  if (p.armor > 0) f |= PF.ARMOR;
  if (viewerGroup !== null && revealOk && (p.reveal.get(viewerGroup) ?? 0) > T) f |= PF.REVEALED;
  if (p.fx.stunMs > 0) f |= PF.STUNNED;
  if (p.fx.blindMs > 0) f |= PF.BLINDED;
  if (T - p.lastFireAt <= 50) f |= PF.FIRING;
  if (w.switchLeftMs > 0) f |= PF.SWITCHING;
  if (w.inspectLeftMs > 0) f |= PF.INSPECT;
  if (p.interacting && p.interactMs > 0) f |= PF.INTERACTING;
  if (w.meleeLeftMs > 0) f |= PF.MELEE;
  if (w.busy === HANDS.LETHAL || w.busy === HANDS.TACTICAL) f |= PF.THROWING;
  else if (w.busy === HANDS.STREAK) f |= PF.DEVICE | PF.CALLING;
  else if (w.busy !== HANDS.NONE) f |= PF.DEVICE;
  if (p.carrier) f |= PF.CARRIER;
  if (!p.connected && !p.bot) f |= PF.DISCONNECTED;
  return f;
}

/** Eye height helper for external callers. */
export function eyeOf(p: SimPlayer): { x: number; y: number; z: number } {
  return { x: p.move.pos.x, y: p.move.pos.y + eyeHeightForHull(p.move.height), z: p.move.pos.z };
}

export { ES };
