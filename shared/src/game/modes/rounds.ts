/**
 * Round modes without respawn: Search & Destroy ('sd', bomb plant/defuse) and 1v1 Duel ('duel').
 */
import type { Vec3 } from '../../types/math';
import type { SpawnPoint } from '../../types/map';
import type { ObjectiveState } from '../../types/game';
import { MODE_PARAMS } from '../../content/modes';
import { SCORE_VALUES } from '../../content/scoring';
import { rngInt } from '../../sim/rng';
import type { Game, SimEntity, SimPlayer } from '../state';
import { ES, emit } from '../state';
import { awardMedal, awardScore } from '../scoring';
import { spawnPlayer } from '../players';
import { destroyEntity, spawnEntity } from '../entities';
import { explode } from '../combat';
import { BaseMode, endMatch, inZone } from './common';
import type { BotObjective, KillInfo } from './types';
import { GAME_TUNING } from '../tuning';
import { roundV } from '../util';

type Phase = 'prematch' | 'live' | 'post';

const BOMB_RADIUS = 10;
const BOMB_DAMAGE = 300;

export class RoundsMode extends BaseMode {
  readonly bomb: boolean;
  phase: Phase = 'prematch';
  round = 0;
  wins: [number, number] = [0, 0];
  attackers: 0 | 1 = 0;
  phaseEndsAt = 0;
  // bomb state
  carrier: number | null = null;
  bombEnt: SimEntity | null = null;
  planted = false;
  plantedSite: string | null = null;
  bombTimerEndsAt = 0;
  plantProgress = 0;
  defuseProgress = 0;
  roundEnding = false;
  roundSec = 0;

  constructor(bomb: boolean) {
    super();
    this.bomb = bomb;
  }

  private get freezeMs(): number {
    return this.bomb ? MODE_PARAMS.sd.freezeTimeMs : MODE_PARAMS.duel.prepMs;
  }
  private get roundMs(): number {
    if (this.roundSec > 0) return this.roundSec * 1000;
    return (this.bomb ? MODE_PARAMS.sd.roundTimeSec : MODE_PARAMS.duel.roundTimeSec) * 1000;
  }
  private roundsToWin(g: Game): number {
    return Math.max(1, g.rules.roundsToWin || g.rules.scoreLimit || (this.bomb ? MODE_PARAMS.sd.roundsToWin : MODE_PARAMS.duel.roundsToWin));
  }

  override init(g: Game): void {
    this.roundSec = g.rules.roundTimeSec > 0 ? g.rules.roundTimeSec : 0;
    this.startRound(g, false);
  }

  private startRound(g: Game, respawnAll: boolean): void {
    this.round++;
    this.phase = 'prematch';
    this.phaseEndsAt = g.time + this.freezeMs;
    this.planted = false;
    this.plantedSite = null;
    this.plantProgress = 0;
    this.defuseProgress = 0;
    this.roundEnding = false;
    this.carrier = null;
    if (this.bombEnt) destroyEntity(g, this.bombEnt, null, false);
    this.bombEnt = null;
    // Clear the battlefield.
    for (const e of [...g.entities.values()]) destroyEntity(g, e, null, false);
    if (respawnAll) {
      for (const p of g.list) spawnPlayer(g, p);
    }
    this.assignBomb(g);
    emit(g, 'all', { e: 'round', kind: 'start', round: this.round, winnerTeam: null, reason: '' });
  }

  private assignBomb(g: Game): void {
    if (!this.bomb) return;
    const att = g.list.filter((p) => p.alive && p.team === this.attackers);
    for (const p of g.list) p.carrier = false;
    if (att.length === 0) return;
    const c = att[rngInt(g.rng, 0, att.length - 1)] as SimPlayer;
    c.carrier = true;
    this.carrier = c.id;
  }

  override frozen(_g: Game): boolean {
    return this.phase === 'prematch';
  }

  override canRespawn(g: Game, p: SimPlayer): boolean {
    // Only the initial spawn of the first round (players added before it goes live).
    return this.round === 1 && this.phase === 'prematch' && p.spawnCount === 0 && g.time - g.t0 < 1000;
  }

  override spawnPool(g: Game, p: SimPlayer): SpawnPoint[] | null {
    const spawns = g.cfg.map.spawns;
    if (!this.bomb) {
      const area = g.cfg.map.objectives.duelArea;
      let pool = area
        ? spawns.filter((s) => s.pos.x >= area.min.x && s.pos.x <= area.max.x && s.pos.z >= area.min.z && s.pos.z <= area.max.z)
        : spawns;
      if (pool.length < 2) pool = spawns;
      // Two far-apart points: team 0 takes the first, team 1 the farthest from it.
      const sorted = [...pool].sort((a, b) => a.pos.x - b.pos.x || a.pos.z - b.pos.z);
      const a = sorted[0] as SpawnPoint;
      let far = sorted[sorted.length - 1] as SpawnPoint;
      let fd = -1;
      for (const s of sorted) {
        const d = (s.pos.x - a.pos.x) ** 2 + (s.pos.z - a.pos.z) ** 2;
        if (d > fd) {
          fd = d;
          far = s;
        }
      }
      const mine = (p.team === 1) !== (this.round % 2 === 0) ? far : a;
      return [mine];
    }
    // S&D: attackers on side 0 spawns, defenders on side 1 spawns.
    const side = p.team === this.attackers ? 0 : 1;
    const own = spawns.filter((s) => s.team === side);
    return own.length > 0 ? own : null;
  }

  override tick(g: Game, dtMs: number): void {
    if (g.ended) return;
    const T = g.time;
    if (this.phase === 'prematch') {
      if (this.bomb && this.carrier === null && !this.bombEnt && !this.planted) this.assignBomb(g);
      if (T >= this.phaseEndsAt) {
        this.phase = 'live';
        this.phaseEndsAt = T + this.roundMs;
      }
      return;
    }
    if (this.phase === 'post') {
      if (T >= this.phaseEndsAt) {
        if (this.round === this.swapAfter(g)) this.attackers = this.attackers === 0 ? 1 : 0;
        this.startRound(g, true);
      }
      return;
    }
    // live
    const alive: [number, number] = [0, 0];
    for (const p of g.list) if (p.alive && (p.team === 0 || p.team === 1)) alive[p.team]++;
    const present: [number, number] = [0, 0];
    for (const p of g.list) if (p.team === 0 || p.team === 1) present[p.team]++;
    if (this.bomb) this.tickBomb(g, dtMs);
    if (this.roundEnding || g.ended) return;
    const def = (1 - this.attackers) as 0 | 1;
    if (this.bomb) {
      if (present[this.attackers] > 0 && alive[this.attackers] === 0 && !this.planted) return this.endRound(g, def, 'elimination');
      if (present[def] > 0 && alive[def] === 0) return this.endRound(g, this.attackers, 'elimination');
      if (!this.planted && T >= this.phaseEndsAt) return this.endRound(g, def, 'time');
    } else {
      if (present[0] > 0 && present[1] > 0) {
        if (alive[0] === 0 && alive[1] === 0) return this.endRound(g, null, 'draw');
        if (alive[0] === 0) return this.endRound(g, 1, 'elimination');
        if (alive[1] === 0) return this.endRound(g, 0, 'elimination');
      }
      if (T >= this.phaseEndsAt) {
        // Time: the healthier survivor wins.
        let hp: [number, number] = [0, 0];
        for (const p of g.list) if (p.alive && (p.team === 0 || p.team === 1)) hp[p.team] += p.hp;
        hp = [Math.round(hp[0]), Math.round(hp[1])];
        return this.endRound(g, hp[0] > hp[1] ? 0 : hp[1] > hp[0] ? 1 : null, 'time');
      }
    }
  }

  private swapAfter(g: Game): number {
    return this.bomb ? Math.max(1, this.roundsToWin(g) - 1) : 1e9;
  }

  private tickBomb(g: Game, dtMs: number): void {
    const P = MODE_PARAMS.sd;
    const T = g.time;
    const sites = g.cfg.map.objectives.bombSites;
    if (!this.planted) {
      // Pickup of a dropped bomb by an attacker.
      if (this.bombEnt && this.carrier === null) {
        for (const p of g.list) {
          if (!p.alive || p.team !== this.attackers) continue;
          const dx = p.move.pos.x - this.bombEnt.pos.x;
          const dz = p.move.pos.z - this.bombEnt.pos.z;
          if (dx * dx + dz * dz <= GAME_TUNING.pickupRadius ** 2 && Math.abs(p.move.pos.y - this.bombEnt.pos.y) < 1.8) {
            destroyEntity(g, this.bombEnt, null, false);
            this.bombEnt = null;
            this.carrier = p.id;
            p.carrier = true;
            emit(g, { team: this.attackers }, { e: 'msg', key: 'bomb_picked', params: { id: p.id } });
            break;
          }
        }
      }
      // Planting
      const c = this.carrier !== null ? g.players.get(this.carrier) : undefined;
      let planting = false;
      if (c && c.alive && c.interacting) {
        const site = sites.find((s) => inZone(c, s.pos, s.radius, 2.5));
        if (site) {
          planting = true;
          c.interactMs += dtMs;
          this.plantProgress = Math.min(1, c.interactMs / P.plantTimeMs);
          if (c.interactMs >= P.plantTimeMs) {
            this.planted = true;
            this.plantedSite = site.id;
            this.bombTimerEndsAt = T + P.bombTimerMs;
            c.carrier = false;
            this.carrier = null;
            c.interactMs = 0;
            this.plantProgress = 1;
            this.bombEnt = spawnEntity(g, 'bomb', null, c.move.pos, { state: ES.ARMED, global: true, expiresAt: Infinity, team: this.attackers });
            this.bombEnt.owner = c.id;
            c.stats.objectives++;
            awardScore(g, c, SCORE_VALUES.plant, 'plant', { objective: true });
            emit(g, 'all', { e: 'objective', kind: 'planted', objId: site.id, team: this.attackers, by: c.id });
          }
        }
      }
      if (!planting) {
        this.plantProgress = 0;
        if (c) c.interactMs = 0;
      }
      return;
    }
    // Planted: defuse / detonation
    const bomb = this.bombEnt;
    if (!bomb) return;
    let defuser: SimPlayer | null = null;
    for (const p of g.list) {
      if (!p.alive || p.team === this.attackers || !p.interacting) continue;
      const dx = p.move.pos.x - bomb.pos.x;
      const dz = p.move.pos.z - bomb.pos.z;
      if (dx * dx + dz * dz <= GAME_TUNING.interactRadius ** 2 && Math.abs(p.move.pos.y - bomb.pos.y) < 1.8) {
        defuser = p;
        break;
      }
    }
    if (defuser) {
      defuser.interactMs += dtMs;
      this.defuseProgress = Math.min(1, defuser.interactMs / P.defuseTimeMs);
      if (defuser.interactMs >= P.defuseTimeMs) {
        defuser.stats.objectives++;
        awardScore(g, defuser, SCORE_VALUES.defuse, 'defuse', { objective: true });
        emit(g, 'all', { e: 'objective', kind: 'defused', objId: this.plantedSite ?? '', team: defuser.team, by: defuser.id });
        awardMedal(g, defuser, 'decisive_capture');
        this.endRound(g, defuser.team as 0 | 1, 'defused');
        return;
      }
    } else {
      this.defuseProgress = 0;
    }
    if (T >= this.bombTimerEndsAt) {
      const pos = { x: bomb.pos.x, y: bomb.pos.y + 0.5, z: bomb.pos.z };
      const planter = g.players.get(bomb.owner) ?? null;
      destroyEntity(g, bomb, null, false);
      this.bombEnt = null;
      emit(g, 'all', { e: 'objective', kind: 'detonated', objId: this.plantedSite ?? '', team: this.attackers, by: planter ? planter.id : null });
      explode(g, pos, BOMB_RADIUS, BOMB_DAMAGE, { attacker: planter, group: -2, cause: 'bomb' });
      if (!g.ended && !this.roundEnding) {
        // The plant only decides the round if the bomb gets to go off.
        if (planter && planter.team === this.attackers) awardMedal(g, planter, 'decisive_capture');
        this.endRound(g, this.attackers, 'detonated');
      }
    }
  }

  private endRound(g: Game, winner: 0 | 1 | null, reason: string): void {
    if (this.roundEnding) return;
    this.roundEnding = true;
    this.phase = 'post';
    this.phaseEndsAt = g.time + (this.bomb ? MODE_PARAMS.sd.endRoundDelayMs : 3000);
    if (winner !== null) {
      this.wins[winner]++;
      g.teamScore[winner] = this.wins[winner];
      for (const p of g.list) if (p.team === winner) awardScore(g, p, SCORE_VALUES.roundWin, 'round_win', { noStreak: true });
    }
    emit(g, 'all', { e: 'round', kind: 'end', round: this.round, winnerTeam: winner, reason });
    if (winner !== null && this.wins[winner] >= this.roundsToWin(g)) endMatch(g, 'rounds', winner, null);
  }

  override onKill(g: Game, victim: SimPlayer, _killer: SimPlayer | null, _info: KillInfo): void {
    if (!this.bomb) return;
    if (this.carrier === victim.id) {
      this.carrier = null;
      victim.carrier = false;
      this.bombEnt = spawnEntity(g, 'bomb', null, { x: victim.move.pos.x, y: victim.move.pos.y, z: victim.move.pos.z }, {
        state: ES.IDLE,
        global: false,
        team: this.attackers,
      });
      emit(g, { team: this.attackers }, { e: 'msg', key: 'bomb_dropped', params: { x: Math.round(victim.move.pos.x), z: Math.round(victim.move.pos.z) } });
    }
  }

  override onPlayerRemoved(g: Game, p: SimPlayer): void {
    if (this.bomb && this.carrier === p.id) {
      this.carrier = null;
      p.carrier = false;
      this.bombEnt = spawnEntity(g, 'bomb', null, { x: p.move.pos.x, y: p.move.pos.y, z: p.move.pos.z }, { state: ES.IDLE, team: this.attackers });
    }
  }

  override objectiveKillKind(g: Game, victim: SimPlayer, killer: SimPlayer): 'defense' | 'offense' | null {
    if (!this.bomb) return null;
    if (victim.interacting && victim.interactMs > 0) return 'defense';
    if (victim.carrier) return 'defense';
    if (this.planted && this.bombEnt && killer.team === this.attackers) {
      const d = Math.hypot(victim.move.pos.x - this.bombEnt.pos.x, victim.move.pos.z - this.bombEnt.pos.z);
      if (d < 8) return 'defense';
    }
    void g;
    return null;
  }

  override objectiveState(g: Game): ObjectiveState {
    const alive: [number, number] = [0, 0];
    for (const p of g.list) if (p.alive && (p.team === 0 || p.team === 1)) alive[p.team]++;
    const timeLeft =
      this.phase === 'live'
        ? this.planted
          ? Math.max(0, this.bombTimerEndsAt - g.time)
          : Math.max(0, this.phaseEndsAt - g.time)
        : Math.max(0, this.phaseEndsAt - g.time);
    const st: ObjectiveState = {
      mode: g.cfg.modeId,
      zones: this.bomb
        ? g.cfg.map.objectives.bombSites.map((s) => ({
            id: s.id,
            pos: s.pos,
            radius: s.radius,
            owner: 1 - this.attackers,
            capturingTeam: -1,
            progress: 0,
            contested: false,
            active: !this.planted || this.plantedSite === s.id,
          }))
        : [],
      round: {
        number: this.round,
        wins: [this.wins[0], this.wins[1]],
        alive,
        attackers: this.attackers,
        timeLeftMs: Math.round(timeLeft),
        phase: this.phase,
      },
    };
    if (this.bomb) {
      st.bomb = {
        carrier: this.carrier,
        pos: this.bombEnt ? roundV(this.bombEnt.pos) : null,
        planted: this.planted,
        site: this.plantedSite,
        timerMs: this.planted ? Math.max(0, Math.round(this.bombTimerEndsAt - g.time)) : 0,
        plantProgress: Math.round(this.plantProgress * 1000) / 1000,
        defuseProgress: Math.round(this.defuseProgress * 1000) / 1000,
      };
    }
    return st;
  }

  /** Bomb information is team-restricted: defenders don't learn the carrier / dropped bomb position. */
  filterFor(st: ObjectiveState, team: number): ObjectiveState {
    if (!st.bomb || team === this.attackers || st.bomb.planted) return st;
    return { ...st, bomb: { ...st.bomb, carrier: null, pos: null } };
  }

  override hotZones(g: Game): Array<{ pos: Vec3; radius: number }> {
    if (!this.bomb) return [];
    return g.cfg.map.objectives.bombSites.map((s) => ({ pos: s.pos, radius: s.radius }));
  }

  override botObjectives(g: Game, p: SimPlayer): BotObjective[] {
    if (!this.bomb) return [];
    const sites = g.cfg.map.objectives.bombSites;
    const out: BotObjective[] = [];
    if (p.team === this.attackers) {
      if (this.planted && this.bombEnt) {
        out.push({ kind: 'defend', pos: this.bombEnt.pos, radius: 6, priority: 2, interact: false, id: 'bomb' });
      } else if (p.carrier) {
        const site = sites[(p.id + this.round) % Math.max(1, sites.length)];
        if (site) out.push({ kind: 'plant', pos: site.pos, radius: Math.max(0.8, site.radius * 0.5), priority: 4, interact: true, id: site.id });
      } else if (this.bombEnt && this.carrier === null) {
        out.push({ kind: 'pickup', pos: this.bombEnt.pos, radius: 1, priority: 3, interact: false, id: 'bomb' });
      } else {
        const c = this.carrier !== null ? g.players.get(this.carrier) : undefined;
        if (c && c.alive) out.push({ kind: 'escort', pos: c.move.pos, radius: 6, priority: 1.5, interact: false, id: 'carrier' });
        const site = sites[(this.round + p.id) % Math.max(1, sites.length)];
        if (site) out.push({ kind: 'capture', pos: site.pos, radius: site.radius + 2, priority: 1.2, interact: false, id: site.id });
      }
    } else {
      if (this.planted && this.bombEnt) {
        out.push({ kind: 'defuse', pos: this.bombEnt.pos, radius: 1.2, priority: 5, interact: true, id: 'bomb' });
      } else {
        const site = sites[(p.id + 1) % Math.max(1, sites.length)];
        if (site) out.push({ kind: 'defend', pos: site.pos, radius: site.radius + 3, priority: 2, interact: false, id: site.id });
      }
    }
    return out;
  }

  override onTimeUp(g: Game): void {
    const w = this.wins[0] > this.wins[1] ? 0 : this.wins[1] > this.wins[0] ? 1 : null;
    endMatch(g, 'rounds', w, null);
  }

  override timeLeftMs(g: Game): number | null {
    const st = this.objectiveState(g);
    return st.round ? st.round.timeLeftMs : null;
  }
}

