/**
 * Bot AI. A BotBrain is an InputCmd generator: it produces exactly the same commands a human client would
 * send (movement axes, view angles, held buttons) and goes through the same pipeline (stepPlayerInput),
 * so bots cannot do anything a player cannot. Perception only uses legitimate information:
 * vision (cone + range + LOS with smoke), hearing (unsuppressed shots, footsteps scaled by perks/stance),
 * the team's radar reveals (like a human's minimap), damage direction, public objective/tag state.
 */
import type { Vec3 } from '../../types/math';
import type { BotDifficultyParams, BotProfileParams } from '../../content/types';
import type { BotDifficulty } from '../../types/content';
import type { InputCmd } from '../../sim/input';
import { Btn } from '../../constants/index';
import { BOT_DIFFICULTY_PARAMS, BOT_PROFILES } from '../../content/bots';
import { EQUIPMENT_BY_ID } from '../../content/equipment';
import { STREAK_BY_ID } from '../../content/streaks';
import { createRng, rngNext } from '../../sim/rng';
import type { RngState } from '../../sim/rng';
import { hitboxCenterWorld } from '../../sim/hitbox';
import { computeSpreadDeg } from '../../sim/weapon';
import { THROW_LOFT_RAD } from '../../sim/projectile';
import type { Game, SimPlayer } from '../state';
import { ES, groupOf, isEnemy } from '../state';
import { losCached } from '../interest';
import { requestStreak } from '../streaks';
import { playerEye, sightClear, yawTo, pitchTo, distXZ } from '../util';
import type { BotObjective } from '../modes/types';
import type { NavGraph } from './nav';
import { EDGE_MANTLE, edgeKindBetween, findPath, nearestNode, nodeAt, smoothPath } from './nav';
import type { AvoidArea } from './nav';

const DEG = Math.PI / 180;

interface Mem {
  id: number;
  pos: Vec3;
  vel: Vec3;
  visible: boolean;
  visibleSince: number;
  lastSeen: number;
  lastHeard: number;
  lastRevealed: number;
  entity: boolean;
}

type BotState = 'roam' | 'objective' | 'engage' | 'cover' | 'investigate';

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function approachAngle(cur: number, target: number, maxStep: number): number {
  const d = wrap(target - cur);
  if (Math.abs(d) <= maxStep) return wrap(target);
  return wrap(cur + Math.sign(d) * maxStep);
}

export class BotBrain {
  diff: BotDifficultyParams;
  readonly prof: BotProfileParams;
  readonly rng: RngState;
  seq = 0;
  state: BotState = 'roam';
  mem = new Map<number, Mem>();
  targetId: number | null = null;
  reactAt = 0;
  // aim
  errYaw = 0;
  errPitch = 0;
  errSetAt = 0;
  jitYaw = 0;
  jitPitch = 0;
  nextJitterAt = 0;
  headAim = false;
  // movement
  path: number[] = [];
  pathIdx = 0;
  goal: Vec3 | null = null;
  goalKind = 'roam';
  goalId = '';
  goalObj: BotObjective | null = null;
  goalSetAt = 0;
  repathAt = 0;
  arrived = false;
  holdPoint: Vec3 | null = null;
  holdUntil = 0;
  lastPos: Vec3 = { x: 0, y: 0, z: 0 };
  lastProgressCheck = 0;
  stuck = 0;
  unstickUntil = 0;
  strafeDir = 1;
  strafeUntil = 0;
  crouchUntil = 0;
  // firing
  burstLeft = 0;
  burstPauseUntil = 0;
  lastTriggerAt = -Infinity;
  firePulse = false;
  // timers
  nextThink = 0;
  nextPerceive = 0;
  nextGrenadeAt = 0;
  nextAbilityAt = 0;
  nextStreakTry = 0;
  /** Last radar sweep taken into account. */
  private sweepSeen = 0;
  alertYaw = 0;
  alertUntil = 0;
  switchBack = false;
  pendingThrow: { slot: 'lethal' | 'tactical'; yaw: number; pitch: number; until: number } | null = null;
  lookScanAt = 0;
  lookYaw = 0;
  lastEngagedAt = -Infinity;
  coverUntil = 0;
  btnPrev = 0;
  wantReload = false;
  wantSwitch = false;
  wantMelee = false;
  wantAbility = false;
  detonateCharge = false;

  constructor(p: SimPlayer, seed: number) {
    this.diff = BOT_DIFFICULTY_PARAMS[p.difficulty] ?? BOT_DIFFICULTY_PARAMS.normal;
    this.prof = BOT_PROFILES[p.profile] ?? BOT_PROFILES.aggressive;
    this.rng = createRng((seed ^ Math.imul(p.id + 1, 0x9e3779b1)) >>> 0);
    const stagger = (p.id % 6) * 17;
    this.nextPerceive = stagger;
    this.nextThink = stagger;
  }

  /** El perfil y el estado se conservan; solo cambian puntería, reacción y percepción. */
  setDifficulty(d: BotDifficulty): void {
    this.diff = BOT_DIFFICULTY_PARAMS[d] ?? BOT_DIFFICULTY_PARAMS.normal;
  }

  // ------------------------------------------------------------ hooks
  onSpawn(g: Game, p: SimPlayer): void {
    this.mem.clear();
    this.targetId = null;
    this.path = [];
    this.goal = null;
    this.goalObj = null;
    this.state = 'roam';
    this.arrived = false;
    this.stuck = 0;
    this.lastPos = { ...p.move.pos };
    this.lastProgressCheck = g.time;
    this.nextThink = Math.max(this.nextThink, g.time + 50);
    this.nextPerceive = Math.min(this.nextPerceive, g.time);
    this.switchBack = false;
    this.pendingThrow = null;
    this.lookYaw = p.move.yaw;
  }

  onDeath(_g: Game, _p: SimPlayer): void {
    this.path = [];
    this.targetId = null;
  }

  onDamaged(g: Game, p: SimPlayer, fromPos: Vec3 | null, attacker: SimPlayer | null): void {
    if (!fromPos) return;
    const T = g.time;
    this.alertYaw = yawTo(p.move.pos, fromPos);
    this.alertUntil = T + 1500;
    // Flinch disturbs the aim (Focus perk reduces it).
    const kick = 2.5 * p.lo.perks.flinchMult;
    const a = rngNext(this.rng) * Math.PI * 2;
    this.errYaw += Math.cos(a) * kick;
    this.errPitch += Math.abs(Math.sin(a)) * kick;
    this.errSetAt = T;
    // The damage indicator gives a direction; estimate the distance roughly.
    if (attacker && attacker.alive) {
      const d = Math.hypot(fromPos.x - p.move.pos.x, fromPos.z - p.move.pos.z);
      const est = d * (0.75 + rngNext(this.rng) * 0.5);
      const m = this.memFor(attacker.id, false);
      if (!m.visible) {
        const yaw = this.alertYaw;
        m.pos = { x: p.move.pos.x + Math.sin(yaw) * est, y: fromPos.y - 1.5, z: p.move.pos.z + Math.cos(yaw) * est };
        m.lastHeard = T;
      }
    }
  }

  onKilledEnemy(_g: Game, _p: SimPlayer, victim: SimPlayer): void {
    this.mem.delete(victim.id);
    if (this.targetId === victim.id) this.targetId = null;
  }

  onFired(_g: Game, _p: SimPlayer): void {
    if (this.burstLeft > 0) this.burstLeft--;
  }

  onBlinded(_g: Game, _p: SimPlayer, _ms: number): void {
    this.targetId = null;
  }

  private memFor(id: number, entity: boolean): Mem {
    let m = this.mem.get(id);
    if (!m) {
      m = {
        id,
        pos: { x: 0, y: 0, z: 0 },
        vel: { x: 0, y: 0, z: 0 },
        visible: false,
        visibleSince: 0,
        lastSeen: -Infinity,
        lastHeard: -Infinity,
        lastRevealed: -Infinity,
        entity,
      };
      this.mem.set(id, m);
    }
    return m;
  }

  // ------------------------------------------------------------ main
  /** Produce this substep's command. */
  update(g: Game, p: SimPlayer): InputCmd {
    const T = g.time;
    const cmd: InputCmd = { seq: ++this.seq, fwd: 0, str: 0, yaw: p.move.yaw, pitch: p.move.pitch, btn: 0, rt: T };
    if (!p.alive) {
      this.btnPrev = 0;
      return cmd;
    }
    const nav = g.nav;
    if (T >= this.nextPerceive) {
      this.perceive(g, p);
      this.nextPerceive = T + 100;
    }
    if (T >= this.nextThink) {
      this.think(g, p, nav);
      this.nextThink = T + 120 + (1 - this.diff.burstControl) * 80;
    }
    let btn = 0;
    // --------------------------------- view & aim
    const dt = 1 / 60;
    const turn = this.diff.turnSpeedDegPerSec * DEG * dt * (p.fx.stunMs > 0 ? 0.35 : 1);
    const target = this.currentTarget(g);
    let yaw = p.move.yaw;
    let pitch = p.move.pitch;
    let aimOk = false;
    let dist = 0;
    if (this.pendingThrow) {
      yaw = approachAngle(yaw, this.pendingThrow.yaw, turn * 1.5);
      pitch = approachAngle(pitch, this.pendingThrow.pitch, turn * 1.5);
      if (Math.abs(wrap(yaw - this.pendingThrow.yaw)) < 4 * DEG && Math.abs(pitch - this.pendingThrow.pitch) < 5 * DEG) {
        btn |= this.pendingThrow.slot === 'lethal' ? Btn.LETHAL : Btn.TACTICAL;
        this.pendingThrow = null;
        this.nextGrenadeAt = T + 6000;
      } else if (T > this.pendingThrow.until) {
        this.pendingThrow = null;
      }
    } else if (target) {
      const eye = playerEye(p);
      dist = Math.sqrt((target.x - eye.x) ** 2 + (target.y - eye.y) ** 2 + (target.z - eye.z) ** 2);
      const settle = Math.exp(-(T - this.errSetAt) / Math.max(50, this.diff.aimSettleMs));
      if (T >= this.nextJitterAt) {
        const resid = this.diff.aimErrorDeg * 0.35 * (1 + (this.diff.accuracyFalloff * dist) / 30);
        const a = rngNext(this.rng) * Math.PI * 2;
        const r = Math.sqrt(rngNext(this.rng)) * resid;
        this.jitYaw = Math.cos(a) * r;
        this.jitPitch = Math.sin(a) * r * 0.7;
        this.nextJitterAt = T + 250 + rngNext(this.rng) * 250;
      }
      const ty = yawTo(eye, target) + (this.errYaw * settle + this.jitYaw) * DEG;
      const tp = pitchTo(eye, target) + (this.errPitch * settle + this.jitPitch) * DEG;
      if (T >= this.reactAt - this.diff.reactionMs * 0.5) {
        const k = Math.min(1, Math.abs(wrap(ty - yaw)) / (12 * DEG));
        yaw = approachAngle(yaw, ty, turn * Math.max(0.25, k));
        pitch = approachAngle(pitch, tp, turn * 0.7 * Math.max(0.25, k));
      }
      const trueYaw = yawTo(eye, target);
      const truePitch = pitchTo(eye, target);
      const err = Math.hypot(wrap(trueYaw - yaw), truePitch - pitch);
      const st = p.lo.stats[p.weapon.active];
      const spread = computeSpreadDeg(st, p.weapon.adsT, 0, p.move.stance, !p.move.onGround, false) * DEG;
      const tol = Math.atan2(0.32, Math.max(0.5, dist)) * 2.2 + spread * 0.5;
      aimOk = err < tol && T >= this.reactAt;
    } else {
      let want = this.lookYaw;
      if (T < this.alertUntil) want = this.alertYaw;
      yaw = approachAngle(yaw, want, turn * 0.75);
      pitch = approachAngle(pitch, 0, turn * 0.4);
    }
    cmd.yaw = yaw;
    cmd.pitch = Math.max(-1.5, Math.min(1.5, pitch));

    // --------------------------------- movement
    const mv = this.steer(g, p, nav, target, dist);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    cmd.fwd = mv.x * fx + mv.z * fz;
    cmd.str = mv.x * fz - mv.z * fx;
    const l = Math.hypot(cmd.fwd, cmd.str);
    if (l > 1) {
      cmd.fwd /= l;
      cmd.str /= l;
    }
    if (mv.jump) btn |= Btn.JUMP;
    if (mv.sprint && cmd.fwd > 0.8 && Math.abs(cmd.str) < cmd.fwd) btn |= Btn.SPRINT;
    if (mv.crouch) btn |= Btn.CROUCH;
    if (mv.interact) btn |= Btn.INTERACT;

    // --------------------------------- weapon
    const w = p.weapon;
    const slot = w.active;
    const def = p.lo.defs[slot];
    const engaged = target !== null && this.targetId !== null;
    if (engaged) {
      const sniper = def.class === 'sniper';
      if (dist > 7 || sniper) btn |= Btn.ADS;
      const adsReady = !sniper || w.adsT > 0.85;
      if (w.ammo[slot] <= 0) {
        const other = slot === 0 ? 1 : 0;
        if (w.ammo[other] > 0 && w.switchLeftMs <= 0 && w.reloadLeftMs <= 0 && p.lo.weaponIds[0] !== p.lo.weaponIds[1]) {
          if (!(this.btnPrev & Btn.SWITCH)) btn |= Btn.SWITCH;
          if (slot === 0) this.switchBack = true;
        } else if (w.reloadLeftMs <= 0 && !(this.btnPrev & Btn.RELOAD)) {
          btn |= Btn.RELOAD;
        }
      } else if (dist < 1.7 && w.meleeCooldownMs <= 0 && aimOk) {
        if (!(this.btnPrev & Btn.MELEE)) btn |= Btn.MELEE;
      } else if (aimOk && adsReady) {
        btn |= this.trigger(g, def.fireMode, dist);
      } else {
        this.firePulse = false;
      }
    } else {
      this.firePulse = false;
      if (this.wantReload && w.reloadLeftMs <= 0 && !(this.btnPrev & Btn.RELOAD)) {
        btn |= Btn.RELOAD;
        this.wantReload = false;
      }
      if (this.wantSwitch && w.switchLeftMs <= 0 && !(this.btnPrev & Btn.SWITCH)) {
        btn |= Btn.SWITCH;
        this.wantSwitch = false;
      }
    }
    if (this.wantAbility) {
      if (!(this.btnPrev & Btn.ABILITY)) btn |= Btn.ABILITY;
      this.wantAbility = false;
    }
    if (this.detonateCharge) {
      if (!(this.btnPrev & Btn.LETHAL)) btn |= Btn.LETHAL;
      this.detonateCharge = false;
    }
    // Throw buttons are edges: release if held previously.
    if (this.btnPrev & (Btn.LETHAL | Btn.TACTICAL)) btn &= ~((this.btnPrev & (Btn.LETHAL | Btn.TACTICAL)) as number);
    cmd.btn = btn;
    this.btnPrev = btn;
    return cmd;
  }

  private trigger(g: Game, mode: string, dist: number): number {
    const T = g.time;
    if (mode === 'auto') {
      if (this.burstLeft <= 0) {
        if (T < this.burstPauseUntil) return 0;
        const far = Math.min(1, dist / 30);
        const n = Math.round(14 - 10 * this.diff.burstControl * far - 2 * far);
        this.burstLeft = Math.max(2, n);
        return Btn.FIRE;
      }
      if (this.burstLeft <= 1) {
        this.burstPauseUntil = T + 90 + (1 - this.diff.burstControl) * 60 + Math.min(1, dist / 30) * 220;
      }
      return Btn.FIRE;
    }
    // semi / burst / bolt: pulse the trigger with a human cadence.
    const minGap = 380 - this.diff.burstControl * 250;
    if (this.firePulse) {
      this.firePulse = false;
      return 0;
    }
    if (T - this.lastTriggerAt < minGap) return 0;
    this.lastTriggerAt = T;
    this.firePulse = true;
    return Btn.FIRE;
  }

  /** World position the bot aims at (target hitbox), or null. */
  private currentTarget(g: Game): Vec3 | null {
    if (this.targetId === null) return null;
    const m = this.mem.get(this.targetId);
    if (!m || !m.visible) return null;
    if (m.entity) {
      const e = g.entities.get(-this.targetId);
      if (!e || e.dead) return null;
      return { x: e.pos.x, y: e.pos.y + 1.2, z: e.pos.z };
    }
    const q = g.players.get(this.targetId);
    if (!q || !q.alive) return null;
    return hitboxCenterWorld(q.move, this.headAim ? 'head' : 'chest');
  }

  // ------------------------------------------------------------ perception (10 Hz)
  private perceive(g: Game, p: SimPlayer): void {
    const T = g.time;
    const eye = playerEye(p);
    const blind = p.fx.blindMs > 0;
    const halfFov = (this.diff.fovDeg * DEG) / 2;
    const myGroup = groupOf(g, p);
    const radarOk = !(p.fx.empMs > 0 || p.fx.jammed);
    for (const q of g.list) {
      if (q === p || !isEnemy(g, p, q)) continue;
      if (!q.alive) {
        this.mem.delete(q.id);
        continue;
      }
      const dx = q.move.pos.x - eye.x;
      const dz = q.move.pos.z - eye.z;
      const d = Math.hypot(dx, dz, q.move.pos.y + 1 - eye.y);
      let seen = false;
      if (!blind) {
        const range = this.diff.visionRangeM * (q.move.stance === 2 ? 0.55 : q.move.stance === 1 ? 0.85 : 1);
        if (d < 3.5) seen = losCached(g, p, q);
        else if (d <= range) {
          const ang = Math.abs(wrap(Math.atan2(dx, dz) - p.move.yaw));
          if (ang <= halfFov) seen = losCached(g, p, q);
        }
      }
      let m = this.mem.get(q.id);
      if (seen) {
        m = m ?? this.memFor(q.id, false);
        if (!m.visible) m.visibleSince = T;
        m.visible = true;
        m.pos = { x: q.move.pos.x, y: q.move.pos.y, z: q.move.pos.z };
        m.vel = { x: q.move.vel.x, y: q.move.vel.y, z: q.move.vel.z };
        m.lastSeen = T;
        continue;
      }
      if (m) m.visible = false;
      // Hearing
      if (q.noiseAt >= T - 150) {
        const loud = q.noiseLoud;
        const range = loud >= 30 ? Math.min(loud, this.diff.hearingRangeM * 3) : Math.min(loud, this.diff.hearingRangeM);
        const hd = Math.hypot(q.noisePos.x - p.move.pos.x, q.noisePos.z - p.move.pos.z);
        if (hd <= range) {
          m = m ?? this.memFor(q.id, false);
          const err = Math.min(4, hd * 0.12);
          m.pos = {
            x: q.noisePos.x + (rngNext(this.rng) - 0.5) * 2 * err,
            y: q.noisePos.y,
            z: q.noisePos.z + (rngNext(this.rng) - 0.5) * 2 * err,
          };
          m.lastHeard = T;
        }
      }
      // Team radar / reveals (what a human would see on the minimap).
      if (radarOk && (q.reveal.get(myGroup) ?? 0) > T) {
        m = m ?? this.memFor(q.id, false);
        m.pos = { x: q.move.pos.x, y: q.move.pos.y, z: q.move.pos.z };
        m.lastRevealed = T;
      }
    }
    // The last sweep of the team radar: where they were, not where they are.
    const radar = radarOk ? g.radar.get(myGroup) : undefined;
    if (radar && radar.sweep > this.sweepSeen && T - radar.sweep < 1000) {
      this.sweepSeen = radar.sweep;
      for (const c of radar.contacts) {
        const known = this.mem.get(c.id);
        if (known?.visible || !g.players.get(c.id)?.alive) continue;
        const m = known ?? this.memFor(c.id, false);
        m.pos = { x: c.pos.x, y: c.pos.y, z: c.pos.z };
        m.lastRevealed = T;
      }
    }
    // Holo decoys look like enemies; decoy grenades sound like them.
    for (const e of g.entities.values()) {
      if (e.dead || e.group === myGroup) continue;
      if (e.kind === 'holo_decoy') {
        const d = Math.hypot(e.pos.x - eye.x, e.pos.z - eye.z);
        let seen = false;
        if (!blind && d <= this.diff.visionRangeM) {
          const ang = Math.abs(wrap(Math.atan2(e.pos.x - eye.x, e.pos.z - eye.z) - p.move.yaw));
          if (ang <= halfFov || d < 3.5) seen = sightClear(g, eye, { x: e.pos.x, y: e.pos.y + 1.2, z: e.pos.z });
        }
        const m = this.memFor(-e.id, true);
        if (seen) {
          if (!m.visible) m.visibleSince = T;
          m.visible = true;
          m.pos = { ...e.pos };
          m.lastSeen = T;
        } else m.visible = false;
      } else if (e.kind === 'decoy' && e.state === ES.ACTIVE && T - e.n1 < 200) {
        const hd = Math.hypot(e.pos.x - p.move.pos.x, e.pos.z - p.move.pos.z);
        if (hd <= this.diff.hearingRangeM * 2) {
          const m = this.memFor(-e.id, true);
          m.pos = { ...e.pos };
          m.lastHeard = T;
        }
      }
    }
    // Forget
    for (const [id, m] of this.mem) {
      const last = Math.max(m.lastSeen, m.lastHeard, m.lastRevealed);
      if (T - last > 12000) this.mem.delete(id);
      else if (m.entity) {
        const e = g.entities.get(-id);
        if (!e || e.dead) this.mem.delete(id);
      }
    }
  }

  // ------------------------------------------------------------ decisions (~7 Hz)
  private think(g: Game, p: SimPlayer, nav: NavGraph | null): void {
    const T = g.time;
    // ---- target selection among visible contacts
    let best: Mem | null = null;
    let bestScore = -Infinity;
    for (const m of this.mem.values()) {
      if (!m.visible) continue;
      const d = Math.hypot(m.pos.x - p.move.pos.x, m.pos.z - p.move.pos.z);
      let s = -d;
      if (m.id === this.targetId) s += 12;
      if (!m.entity) {
        const q = g.players.get(m.id);
        if (q) {
          const toMe = yawTo(q.move.pos, p.move.pos);
          if (Math.abs(wrap(toMe - q.move.yaw)) < 20 * DEG) s += 8; // aiming at me
        }
      }
      if (s > bestScore) {
        bestScore = s;
        best = m;
      }
    }
    if (best) {
      if (best.id !== this.targetId) {
        this.targetId = best.id;
        const d = Math.hypot(best.pos.x - p.move.pos.x, best.pos.z - p.move.pos.z);
        const react = this.diff.reactionMs * (0.8 + rngNext(this.rng) * 0.4);
        this.reactAt = Math.max(best.visibleSince + react, T + react * 0.35);
        const base = this.diff.aimErrorDeg * (1 + (this.diff.accuracyFalloff * d) / 10) * (0.6 + rngNext(this.rng) * 0.8);
        const a = rngNext(this.rng) * Math.PI * 2;
        this.errYaw = Math.cos(a) * base;
        this.errPitch = Math.sin(a) * base * 0.6;
        this.errSetAt = T;
        this.headAim = rngNext(this.rng) < 0.05 + this.diff.burstControl * 0.3;
        this.burstLeft = 0;
      }
      this.lastEngagedAt = T;
    } else {
      this.targetId = null;
    }
    const w = p.weapon;
    const slot = w.active;
    const st = p.lo.stats[slot];
    // ---- out-of-fight upkeep
    if (!best) {
      if (this.switchBack && slot === 1 && w.ammo[0] + w.reserve[0] > 0) {
        this.wantSwitch = true;
        this.switchBack = false;
      } else if (w.ammo[slot] < st.magSize * 0.5 && (w.reserve[slot] > 0 || g.rules.infiniteAmmo) && w.reloadLeftMs <= 0) {
        this.wantReload = true;
      }
    }
    // ---- state machine
    const hpFrac = p.hp / Math.max(1, p.maxHp);
    if (best) {
      if (hpFrac < 0.35 && this.state !== 'cover' && rngNext(this.rng) < this.prof.coverSeeking * 0.5 && nav) {
        const c = this.findCover(g, p, nav, best.pos);
        if (c >= 0) {
          this.state = 'cover';
          this.coverUntil = T + 3500;
          this.setGoalNode(g, p, nav, c, 'cover', 'cover');
        } else this.state = 'engage';
      } else if (this.state !== 'cover' || T > this.coverUntil) {
        this.state = 'engage';
      }
    } else if (this.state === 'cover' && T < this.coverUntil) {
      // stay
    } else {
      const recent = this.recentContact(T, 7000);
      const objs = g.modeCtl.botObjectives(g, p);
      const objWeight = this.prof.objectiveFocus * (objs.length > 0 ? 1 : 0);
      // Plant / defuse / carrier duties always win over hunting.
      const urgent = objs.some((o) => o.priority >= 4);
      if (urgent) {
        this.state = 'objective';
        this.chooseObjective(g, p, nav, objs);
      } else if (recent && rngNext(this.rng) < 0.35 + this.prof.aggression * 0.6 - objWeight * 0.3) {
        this.state = 'investigate';
        if (nav && (this.goalKind !== 'investigate' || T > this.repathAt)) {
          this.setGoal(g, p, nav, recent.pos, 'investigate', `inv${recent.id}`, this.flankAvoid(p, recent.pos));
          this.repathAt = T + 2500;
        }
      } else if (objs.length > 0 && (this.state === 'objective' || rngNext(this.rng) < 0.25 + objWeight)) {
        this.state = 'objective';
        this.chooseObjective(g, p, nav, objs);
      } else if (this.state !== 'roam' || !this.goal || this.arrived) {
        this.state = 'roam';
        if (nav && (!this.goal || this.arrived || T - this.goalSetAt > 20000)) this.chooseRoam(g, p, nav);
      }
    }
    // ---- look direction when not engaging
    if (!best && T >= this.lookScanAt) {
      this.lookScanAt = T + 900 + rngNext(this.rng) * 1500;
      const recent = this.recentContact(T, 8000);
      if (recent) this.lookYaw = yawTo(p.move.pos, recent.pos);
      else if (this.arrived) this.lookYaw = this.threatYaw(g, p) + (rngNext(this.rng) - 0.5) * 1.6;
    }
    // ---- equipment, abilities, streaks
    this.considerEquipment(g, p, best);
    this.considerAbility(g, p, best, hpFrac);
    this.considerStreaks(g, p);
  }

  private recentContact(T: number, within: number): Mem | null {
    let best: Mem | null = null;
    let bestT = -Infinity;
    for (const m of this.mem.values()) {
      const last = Math.max(m.lastSeen, m.lastHeard, m.lastRevealed);
      if (T - last <= within && last > bestT) {
        bestT = last;
        best = m;
      }
    }
    return best;
  }

  /** Yaw toward the likely enemy side (enemy initial spawns, or map centre). */
  private threatYaw(g: Game, p: SimPlayer): number {
    const spawns = g.cfg.map.spawns;
    let sx = 0;
    let sz = 0;
    let n = 0;
    if (g.teams) {
      for (const s of spawns) {
        if (s.team === (p.team === 0 ? 1 : 0)) {
          sx += s.pos.x;
          sz += s.pos.z;
          n++;
        }
      }
    }
    if (n === 0) {
      const b = g.cfg.map.bounds;
      sx = (b.min.x + b.max.x) / 2;
      sz = (b.min.z + b.max.z) / 2;
      n = 1;
    }
    return Math.atan2(sx / n - p.move.pos.x, sz / n - p.move.pos.z);
  }

  private flankAvoid(p: SimPlayer, to: Vec3): AvoidArea[] | undefined {
    if (rngNext(this.rng) >= this.prof.flankChance) return undefined;
    const mid = { x: (p.move.pos.x + to.x) / 2, y: to.y, z: (p.move.pos.z + to.z) / 2 };
    const d = Math.hypot(to.x - p.move.pos.x, to.z - p.move.pos.z);
    return [{ pos: mid, radius: Math.max(5, d * 0.35), cost: 3 }];
  }

  private chooseObjective(g: Game, p: SimPlayer, nav: NavGraph | null, objs: BotObjective[]): void {
    const T = g.time;
    let best: BotObjective | null = null;
    let bestS = -Infinity;
    for (const o of objs) {
      const d = Math.hypot(o.pos.x - p.move.pos.x, o.pos.z - p.move.pos.z);
      let s = (o.priority * (0.5 + this.prof.objectiveFocus)) / (1 + d / 30);
      if (this.goalObj && o.id === this.goalObj.id) s *= 1.4;
      s += rngNext(this.rng) * 0.15;
      if (s > bestS) {
        bestS = s;
        best = o;
      }
    }
    if (!best || !nav) return;
    const same = this.goalObj !== null && this.goalObj.id === best.id;
    const moved = this.goal !== null && Math.hypot(this.goal.x - best.pos.x, this.goal.z - best.pos.z) > 2;
    this.goalObj = best;
    if (!same || moved || (!this.arrived && T > this.repathAt) || !this.goal) {
      const inside = Math.hypot(best.pos.x - p.move.pos.x, best.pos.z - p.move.pos.z) <= best.radius;
      if (inside && same) return;
      this.setGoal(g, p, nav, best.pos, best.kind, best.id, best.kind === 'capture' ? this.flankAvoid(p, best.pos) : undefined);
      this.repathAt = T + 3000;
    }
  }

  private chooseRoam(g: Game, p: SimPlayer, nav: NavGraph): void {
    const ty = this.threatYaw(g, p);
    let best = -1;
    let bestS = -Infinity;
    for (let i = 0; i < 8; i++) {
      const n = nodeAt(nav, rngNext(this.rng));
      const x = nav.x[n] as number;
      const z = nav.z[n] as number;
      const d = Math.hypot(x - p.move.pos.x, z - p.move.pos.z);
      const toward = Math.cos(wrap(Math.atan2(x - p.move.pos.x, z - p.move.pos.z) - ty));
      const s = -Math.abs(d - 22) * 0.5 + toward * 8 * this.prof.aggression + rngNext(this.rng) * 4;
      if (s > bestS) {
        bestS = s;
        best = n;
      }
    }
    if (best >= 0) this.setGoalNode(g, p, nav, best, 'roam', `roam${best}`);
  }

  private findCover(g: Game, p: SimPlayer, nav: NavGraph, threat: Vec3): number {
    const threatEye = { x: threat.x, y: threat.y + 1.6, z: threat.z };
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < nav.coverNodes.length; k++) {
      const n = nav.coverNodes[k] as number;
      const x = nav.x[n] as number;
      const y = nav.y[n] as number;
      const z = nav.z[n] as number;
      const d = Math.hypot(x - p.move.pos.x, z - p.move.pos.z);
      if (d > 14 || d >= bestD || Math.abs(y - p.move.pos.y) > 3) continue;
      if (sightClear(g, threatEye, { x, y: y + 1.0, z })) continue;
      best = n;
      bestD = d;
    }
    return best;
  }

  private setGoal(g: Game, p: SimPlayer, nav: NavGraph, pos: Vec3, kind: string, id: string, avoid?: AvoidArea[]): void {
    const n = nearestNode(nav, pos, 4);
    if (n < 0) {
      this.goal = { ...pos };
      this.goalKind = kind;
      this.goalId = id;
      this.path = [];
      this.arrived = false;
      this.goalSetAt = g.time;
      return;
    }
    this.setGoalNode(g, p, nav, n, kind, id, avoid, pos);
  }

  private setGoalNode(g: Game, p: SimPlayer, nav: NavGraph, n: number, kind: string, id: string, avoid?: AvoidArea[], exact?: Vec3): void {
    const start = nearestNode(nav, p.move.pos, 3);
    this.goalKind = kind;
    this.goalId = id;
    this.goalSetAt = g.time;
    this.arrived = false;
    this.holdPoint = null;
    this.goal = exact ? { ...exact } : { x: nav.x[n] as number, y: nav.y[n] as number, z: nav.z[n] as number };
    const path = start >= 0 ? findPath(nav, start, n, avoid, 6000) : null;
    if (!path) {
      this.path = [];
      // Unreachable from here: forget the goal soon.
      this.goalSetAt = g.time - 19000;
      return;
    }
    this.path = smoothPath(nav, path);
    this.pathIdx = this.path.length > 1 ? 1 : 0;
  }

  // ------------------------------------------------------------ steering
  private steer(
    g: Game,
    p: SimPlayer,
    nav: NavGraph | null,
    target: Vec3 | null,
    dist: number,
  ): { x: number; z: number; jump: boolean; sprint: boolean; crouch: boolean; interact: boolean } {
    const T = g.time;
    const out = { x: 0, z: 0, jump: false, sprint: false, crouch: false, interact: false };
    const pos = p.move.pos;
    // Stuck detection
    if (T - this.lastProgressCheck >= 800) {
      const moved = Math.hypot(pos.x - this.lastPos.x, pos.z - this.lastPos.z);
      const wanted = this.path.length > 0 && this.pathIdx < this.path.length && !this.arrived;
      if (wanted && moved < 0.35) {
        this.stuck++;
        if (this.stuck === 2) this.unstickUntil = T + 600;
        if (this.stuck === 3 && nav && this.goal) this.setGoal(g, p, nav, this.goal, this.goalKind, this.goalId);
        if (this.stuck >= 5) {
          this.goal = null;
          this.path = [];
          this.stuck = 0;
        }
      } else this.stuck = 0;
      this.lastPos = { x: pos.x, y: pos.y, z: pos.z };
      this.lastProgressCheck = T;
    }
    // Engage: strafe and keep the preferred range.
    if (this.state === 'engage' && target) {
      if (T >= this.strafeUntil) {
        this.strafeDir = rngNext(this.rng) < 0.5 ? -1 : 1;
        this.strafeUntil = T + 400 + rngNext(this.rng) * 800 * (1.2 - this.diff.strafeSkill);
        this.crouchUntil = rngNext(this.rng) < 0.15 * this.prof.coverSeeking ? T + 900 : 0;
      }
      const ty = yawTo(pos, target);
      const fx = Math.sin(ty);
      const fz = Math.cos(ty);
      const st = p.lo.defs[p.weapon.active].class;
      let pref = this.prof.preferredRange;
      if (st === 'shotgun') pref = Math.min(pref, 7);
      else if (st === 'smg' || st === 'pistol') pref = Math.min(pref, 14);
      else if (st === 'sniper') pref = Math.max(pref, 30);
      let fwd = 0;
      if (dist > pref * 1.3) fwd = this.prof.aggression > 0.3 ? 0.8 : 0.3;
      else if (dist < pref * 0.6) fwd = -0.6;
      const strafeAmt = this.diff.strafeSkill * (st === 'sniper' ? 0.3 : 1);
      // right = (cos, -sin)
      out.x = fx * fwd + fz * this.strafeDir * strafeAmt;
      out.z = fz * fwd - fx * this.strafeDir * strafeAmt;
      // Avoid strafing off ledges / into walls: probe.
      const px = pos.x + out.x * 0.8;
      const pz = pos.z + out.z * 0.8;
      const gy = g.world.groundHeight(px, pz, pos.y + 0.5, 0.2);
      if (!Number.isFinite(gy) || gy < pos.y - 1.0) {
        out.x = -out.x;
        out.z = -out.z;
        this.strafeDir = -this.strafeDir;
      }
      if (T < this.crouchUntil || (st === 'sniper' && dist > 25)) out.crouch = true;
      if (fwd > 0.5 && nav && T > this.repathAt) {
        // Approach along the nav path when far.
        this.setGoal(g, p, nav, target, 'chase', 'chase');
        this.repathAt = T + 1200;
      }
      if (fwd > 0.5 && this.path.length > 0 && this.pathIdx < this.path.length && nav) {
        const f = this.follow(g, p, nav);
        out.x = f.x * 0.8 + fz * this.strafeDir * strafeAmt * 0.4;
        out.z = f.z * 0.8 - fx * this.strafeDir * strafeAmt * 0.4;
        out.jump = f.jump;
      }
      return out;
    }
    // Cover: go there, crouch, reload.
    if (this.state === 'cover') {
      if (this.path.length > 0 && this.pathIdx < this.path.length && nav) {
        const f = this.follow(g, p, nav);
        out.x = f.x;
        out.z = f.z;
        out.jump = f.jump;
        out.sprint = true;
      } else {
        out.crouch = true;
        if (p.weapon.ammo[p.weapon.active] < p.lo.stats[p.weapon.active].magSize) this.wantReload = true;
      }
      return out;
    }
    // Path following
    if (nav && this.path.length > 0 && this.pathIdx < this.path.length) {
      const f = this.follow(g, p, nav);
      out.x = f.x;
      out.z = f.z;
      out.jump = f.jump;
      const remaining = this.goal ? Math.hypot(this.goal.x - pos.x, this.goal.z - pos.z) : 0;
      out.sprint = remaining > 7 && p.move.stamina > 0.2 && rngNext(this.rng) < 0.5 + this.prof.aggression * 0.5;
      if (Math.hypot(f.x, f.z) > 0.1) this.lookYaw = Math.atan2(f.x, f.z);
    } else if (this.goal && !this.arrived) {
      const d = Math.hypot(this.goal.x - pos.x, this.goal.z - pos.z);
      const r = this.goalObj && this.goalObj.id === this.goalId ? this.goalObj.radius : 0.8;
      if (d <= Math.max(0.6, r)) this.arrived = true;
      else {
        out.x = (this.goal.x - pos.x) / d;
        out.z = (this.goal.z - pos.z) / d;
        this.lookYaw = Math.atan2(out.x, out.z);
      }
    }
    // Holding an objective area
    if (this.arrived && this.goalObj && this.goalObj.id === this.goalId) {
      const o = this.goalObj;
      if (o.interact) {
        const d = Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z);
        if (d > Math.max(0.6, o.radius)) {
          out.x = (o.pos.x - pos.x) / d;
          out.z = (o.pos.z - pos.z) / d;
        } else {
          out.interact = true;
          out.crouch = rngNext(this.rng) < 0.02 ? !out.crouch : out.crouch;
        }
      } else {
        if (!this.holdPoint || T > this.holdUntil) {
          const a = rngNext(this.rng) * Math.PI * 2;
          const rr = Math.sqrt(rngNext(this.rng)) * Math.max(0.3, o.radius * 0.8);
          this.holdPoint = { x: o.pos.x + Math.sin(a) * rr, y: o.pos.y, z: o.pos.z + Math.cos(a) * rr };
          this.holdUntil = T + 2000 + rngNext(this.rng) * 3000;
        }
        const d = Math.hypot(this.holdPoint.x - pos.x, this.holdPoint.z - pos.z);
        if (d > 0.4 && g.world.segmentClear({ x: pos.x, y: pos.y + 0.5, z: pos.z }, { x: this.holdPoint.x, y: pos.y + 0.5, z: this.holdPoint.z }, 'move')) {
          out.x = ((this.holdPoint.x - pos.x) / d) * 0.6;
          out.z = ((this.holdPoint.z - pos.z) / d) * 0.6;
        }
      }
    }
    if (T < this.unstickUntil) {
      out.jump = rngNext(this.rng) < 0.3;
      const a = rngNext(this.rng) < 0.5 ? 1 : -1;
      const ox = out.x;
      out.x = out.x * 0.4 + out.z * a;
      out.z = out.z * 0.4 - ox * a;
    }
    return out;
  }

  private follow(g: Game, p: SimPlayer, nav: NavGraph): { x: number; z: number; jump: boolean } {
    const pos = p.move.pos;
    let jump = false;
    for (let guard = 0; guard < 4 && this.pathIdx < this.path.length; guard++) {
      const n = this.path[this.pathIdx] as number;
      const nx = nav.x[n] as number;
      const ny = nav.y[n] as number;
      const nz = nav.z[n] as number;
      const d = Math.hypot(nx - pos.x, nz - pos.z);
      const last = this.pathIdx === this.path.length - 1;
      if ((d < (last ? 0.5 : 0.85)) && Math.abs(ny - pos.y) < 1.4) {
        this.pathIdx++;
        if (this.pathIdx >= this.path.length) {
          this.arrived = true;
          this.path = [];
          return { x: 0, z: 0, jump: false };
        }
        continue;
      }
      const prev = this.pathIdx > 0 ? (this.path[this.pathIdx - 1] as number) : -1;
      if (prev >= 0 && edgeKindBetween(nav, prev, n) === EDGE_MANTLE && d < 1.4 && ny > pos.y + 0.3) {
        jump = g.tick % 2 === 0;
      }
      return { x: (nx - pos.x) / Math.max(1e-3, d), z: (nz - pos.z) / Math.max(1e-3, d), jump };
    }
    return { x: 0, z: 0, jump };
  }

  // ------------------------------------------------------------ equipment / abilities / streaks
  private considerEquipment(g: Game, p: SimPlayer, best: Mem | null): void {
    const T = g.time;
    if (this.pendingThrow || T < this.nextGrenadeAt) return;
    const eye = playerEye(p);
    // Remote charge: detonate when an enemy is close to one of ours.
    if (p.lo.lethal === 'remote_charge') {
      for (const e of g.entities.values()) {
        if (e.owner !== p.id || e.kind !== 'remote_charge' || e.state !== ES.ARMED) continue;
        for (const m of this.mem.values()) {
          if (!m.entity && T - m.lastSeen < 500 && Math.hypot(m.pos.x - e.pos.x, m.pos.z - e.pos.z) < 3.5) {
            if (Math.hypot(p.move.pos.x - e.pos.x, p.move.pos.z - e.pos.z) > 5) this.detonateCharge = true;
          }
        }
      }
    }
    const lethal = p.lo.lethal;
    const tactical = p.lo.tactical;
    // Mines / sensors: place at a held objective.
    if (this.arrived && this.state === 'objective' && !best) {
      for (const [slot, id, count] of [
        ['lethal', lethal, p.lethalCount],
        ['tactical', tactical, p.tacticalCount],
      ] as const) {
        if (!id || count <= 0) continue;
        if (id === 'prox_mine' || id === 'motion_sensor' || id === 'remote_charge') {
          if (rngNext(this.rng) < 0.3) {
            this.pendingThrow = { slot, yaw: p.move.yaw, pitch: -1.2, until: T + 1500 };
            return;
          }
        }
      }
    }
    // Grenades at known enemies behind cover, or at clusters.
    const target = best ?? this.recentContact(T, 3500);
    if (!target || target.entity) return;
    const d = Math.hypot(target.pos.x - p.move.pos.x, target.pos.z - p.move.pos.z);
    if (d < 7 || d > 28) return;
    let cluster = 0;
    for (const m of this.mem.values()) if (m !== target && T - m.lastSeen < 2000 && Math.hypot(m.pos.x - target.pos.x, m.pos.z - target.pos.z) < 5) cluster++;
    const hidden = !target.visible;
    const pickSlot = (): 'lethal' | 'tactical' | null => {
      if (lethal && p.lethalCount > 0 && (lethal === 'frag' || lethal === 'sticky' || lethal === 'incendiary') && (hidden || cluster > 0)) return 'lethal';
      if (tactical && p.tacticalCount > 0 && (tactical === 'flash' || tactical === 'stun') && target.visible && d < 20) return 'tactical';
      if (tactical && p.tacticalCount > 0 && tactical === 'emp' && cluster > 0) return 'tactical';
      return null;
    };
    const slot = pickSlot();
    this.nextGrenadeAt = T + 2500;
    if (!slot || rngNext(this.rng) >= this.diff.grenadeChance * 2.5) return;
    const id = slot === 'lethal' ? lethal : tactical;
    if (!id) return;
    const speed = EQUIPMENT_BY_ID[id].throwSpeed;
    const h = target.pos.y + 0.3 - eye.y;
    // Ballistic launch angle for distance d and height h (low arc), minus the throw loft.
    const gv = 20 * g.rules.gravityMult;
    const v2 = speed * speed;
    const disc = v2 * v2 - gv * (gv * d * d + 2 * h * v2);
    let ang = disc >= 0 ? Math.atan((v2 - Math.sqrt(disc)) / (gv * d)) : 0.6;
    ang -= THROW_LOFT_RAD;
    ang += (rngNext(this.rng) - 0.5) * (this.diff.aimErrorDeg * DEG);
    this.pendingThrow = { slot, yaw: yawTo(eye, target.pos), pitch: Math.max(-1.2, Math.min(1.2, ang)), until: T + 1200 };
  }

  private considerAbility(g: Game, p: SimPlayer, best: Mem | null, hpFrac: number): void {
    const T = g.time;
    const id = p.lo.ability;
    if (!id || !g.rules.abilities || p.abilityCooldownMs > 0 || T < this.nextAbilityAt) return;
    this.nextAbilityAt = T + 1500;
    let want = false;
    switch (id) {
      case 'kinetic_boost':
        want = !best && this.path.length > 6;
        break;
      case 'armor_plate':
      case 'holo_decoy':
        want = best !== null;
        break;
      case 'recon_pulse':
        want = !best && this.recentContact(T, 5000) === null && T - this.lastEngagedAt > 4000;
        break;
      case 'med_station':
        want = hpFrac < 0.5 && !best;
        break;
      case 'barrier':
        want = best !== null && distXZ(best.pos, p.move.pos) > 12;
        break;
      case 'supply_box': {
        const w = p.weapon;
        want = !best && w.reserve[0] < p.lo.stats[0].reserveAmmo * 0.3;
        break;
      }
      case 'jammer': {
        let near = 0;
        for (const m of this.mem.values()) if (T - Math.max(m.lastSeen, m.lastHeard) < 3000 && distXZ(m.pos, p.move.pos) < 15) near++;
        want = near > 0;
        break;
      }
    }
    if (want && rngNext(this.rng) < this.diff.useAbilityChance * 1.5 + 0.1) this.wantAbility = true;
  }

  private considerStreaks(g: Game, p: SimPlayer): void {
    const T = g.time;
    if (!g.rules.streaks || T < this.nextStreakTry) return;
    this.nextStreakTry = T + 1500;
    if (this.targetId !== null || p.cast) return; // it takes both hands
    for (let slot = 0; slot < 3; slot++) {
      const id = p.lo.streaks[slot];
      if (!id || !p.streakReady[slot]) continue;
      const def = STREAK_BY_ID[id];
      if (!def) continue;
      if (def.activation === 'target') {
        // Strike the largest recent cluster of known enemies.
        let bestPos: Vec3 | null = null;
        let bestN = 0;
        for (const m of this.mem.values()) {
          if (m.entity || T - Math.max(m.lastSeen, m.lastHeard, m.lastRevealed) > 6000) continue;
          let n = 0;
          for (const o of this.mem.values()) if (!o.entity && distXZ(o.pos, m.pos) < 8) n++;
          if (n > bestN) {
            bestN = n;
            bestPos = m.pos;
          }
        }
        if (!bestPos || distXZ(bestPos, p.move.pos) < (def.params.radius ?? 6) + 3) continue;
        requestStreak(g, p, slot, { ...bestPos });
        return;
      }
      requestStreak(g, p, slot);
      return;
    }
  }
}

