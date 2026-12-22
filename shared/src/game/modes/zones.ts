/**
 * Zone modes: Domination (3 zones, capture by presence) and Hardpoint (one rotating zone).
 */
import type { Vec3 } from '../../types/math';
import type { ObjectiveState, ZoneState } from '../../types/game';
import type { ObjectivePoint } from '../../types/map';
import { MODE_PARAMS } from '../../content/modes';
import { SCORE_VALUES } from '../../content/scoring';
import type { Game, SimPlayer } from '../state';
import { emit } from '../state';
import { awardMedal, awardScore } from '../scoring';
import { BaseMode, endMatch, inZone, zoneCounts } from './common';
import type { BotObjective } from './types';
import { GAME_TUNING } from '../tuning';

interface Zone {
  id: string;
  pos: Vec3;
  radius: number;
  owner: number;
  capturingTeam: number;
  progress: number;
  contested: boolean;
  active: boolean;
}

function makeZone(o: ObjectivePoint, active: boolean): Zone {
  return {
    id: o.id,
    pos: { x: o.pos.x, y: o.pos.y, z: o.pos.z },
    radius: o.radius,
    owner: -1,
    capturingTeam: -1,
    progress: 0,
    contested: false,
    active,
  };
}

function zoneState(z: Zone): ZoneState {
  return {
    id: z.id,
    pos: z.pos,
    radius: z.radius,
    owner: z.owner,
    capturingTeam: z.capturingTeam,
    progress: Math.round(z.progress * 1000) / 1000,
    contested: z.contested,
    active: z.active,
  };
}

function addScore(g: Game, team: number, pts: number): void {
  if (team !== 0 && team !== 1) return;
  g.teamScore[team] += pts;
  if (g.rules.scoreLimit > 0 && g.teamScore[team] >= g.rules.scoreLimit) endMatch(g, 'score', team, null);
}

function ownedCount(zones: Zone[], team: number): number {
  let n = 0;
  for (const z of zones) if (z.owner === team) n++;
  return n;
}

// ============================================================ Domination

export class DomMode extends BaseMode {
  zones: Zone[] = [];
  nextTick = 0;

  override init(g: Game): void {
    const pts = g.cfg.map.objectives.domination;
    this.zones = pts.slice(0, MODE_PARAMS.dom.zones).map((o) => makeZone(o, true));
    this.nextTick = g.time + MODE_PARAMS.dom.tickIntervalMs;
  }

  override tick(g: Game, dtMs: number): void {
    const P = MODE_PARAMS.dom;
    for (const z of this.zones) {
      const [a, b] = zoneCounts(g, z.pos, z.radius);
      const wasContested = z.contested;
      z.contested = a > 0 && b > 0;
      if (z.contested) {
        if (!wasContested) emit(g, 'all', { e: 'objective', kind: 'contested', objId: z.id, team: z.owner, by: null });
        continue;
      }
      const team = a > 0 ? 0 : b > 0 ? 1 : -1;
      const n = team === 0 ? a : team === 1 ? b : 0;
      if (team < 0) {
        // Nobody: partial progress decays.
        if (z.capturingTeam >= 0) {
          z.progress -= (P.decayPerSec * dtMs) / 1000;
          if (z.progress <= 0) {
            z.progress = 0;
            z.capturingTeam = -1;
          }
        }
        continue;
      }
      if (z.owner === team) {
        if (z.capturingTeam >= 0 && z.capturingTeam !== team) {
          z.progress -= (dtMs / P.captureTimeMs) * 2;
          if (z.progress <= 0) {
            z.progress = 0;
            z.capturingTeam = -1;
          }
        }
        continue;
      }
      if (z.capturingTeam !== team) {
        // Undo the other team's partial progress first.
        if (z.capturingTeam >= 0 && z.progress > 0) {
          z.progress -= (dtMs / P.captureTimeMs) * speed(n);
          if (z.progress > 0) continue;
        }
        z.capturingTeam = team;
        z.progress = 0;
      }
      z.progress += (dtMs / P.captureTimeMs) * speed(n);
      if (z.progress >= 1) this.capture(g, z, team);
    }
    if (g.time >= this.nextTick) {
      this.nextTick += P.tickIntervalMs;
      for (const z of this.zones) {
        if (z.owner < 0) continue;
        for (const p of g.list) {
          if (p.alive && p.team === z.owner && inZone(p, z.pos, z.radius)) awardScore(g, p, SCORE_VALUES.objectiveTick, 'zone_hold', { objective: true });
        }
      }
      for (const z of this.zones) if (z.owner >= 0 && !g.ended) addScore(g, z.owner, P.pointsPerTick);
    }
  }

  private capture(g: Game, z: Zone, team: number): void {
    const prevOwner = z.owner;
    const beforeLead = ownedCount(this.zones, team) - ownedCount(this.zones, 1 - team);
    z.owner = team;
    z.capturingTeam = -1;
    z.progress = 1;
    const afterLead = ownedCount(this.zones, team) - ownedCount(this.zones, 1 - team);
    let first: SimPlayer | null = null;
    for (const p of g.list) {
      if (!p.alive || p.team !== team || !inZone(p, z.pos, z.radius)) continue;
      if (!first) first = p;
      p.stats.captures++;
      p.stats.objectives++;
      awardScore(g, p, SCORE_VALUES.capture, 'capture', { objective: true });
      if (beforeLead <= 0 && afterLead > 0) awardMedal(g, p, 'decisive_capture');
    }
    if (prevOwner >= 0) emit(g, 'all', { e: 'objective', kind: 'lost', objId: z.id, team: prevOwner, by: null });
    emit(g, 'all', { e: 'objective', kind: 'captured', objId: z.id, team, by: first ? first.id : null });
  }

  override objectiveKillKind(g: Game, victim: SimPlayer, killer: SimPlayer): 'defense' | 'offense' | null {
    for (const z of this.zones) {
      const pad = z.radius + GAME_TUNING.objectiveDefenseRadiusPad;
      if (z.owner === killer.team && inZone(victim, z.pos, pad, 4)) return 'defense';
    }
    for (const z of this.zones) {
      if (inZone(killer, z.pos, z.radius) && z.owner === victim.team) return 'offense';
      if (z.capturingTeam === victim.team && inZone(victim, z.pos, z.radius)) return 'defense';
    }
    void g;
    return null;
  }

  override objectiveState(g: Game): ObjectiveState {
    return { mode: g.cfg.modeId, zones: this.zones.map(zoneState) };
  }

  override hotZones(_g: Game): Array<{ pos: Vec3; radius: number }> {
    return this.zones.filter((z) => z.contested || z.capturingTeam >= 0).map((z) => ({ pos: z.pos, radius: z.radius }));
  }

  override botObjectives(_g: Game, p: SimPlayer): BotObjective[] {
    const out: BotObjective[] = [];
    for (const z of this.zones) {
      if (z.owner !== p.team) {
        out.push({ kind: 'capture', pos: z.pos, radius: z.radius * 0.7, priority: z.owner < 0 ? 2.5 : 2, interact: false, id: z.id });
      } else if (z.capturingTeam >= 0 && z.capturingTeam !== p.team) {
        out.push({ kind: 'defend', pos: z.pos, radius: z.radius * 0.7, priority: 3, interact: false, id: z.id });
      } else {
        out.push({ kind: 'defend', pos: z.pos, radius: z.radius + 4, priority: 0.6, interact: false, id: z.id });
      }
    }
    return out;
  }
}

function speed(n: number): number {
  return Math.min(2, 1 + 0.5 * (n - 1));
}

// ============================================================ Hardpoint

export class HardpointMode extends BaseMode {
  route: ObjectivePoint[] = [];
  index = 0;
  zone: Zone | null = null;
  activeAt = 0;
  rotateAt = 0;
  nextTick = 0;
  warned = false;

  override init(g: Game): void {
    this.route = g.cfg.map.objectives.hardpoints;
    const first = this.route[0];
    if (!first) return;
    this.index = 0;
    this.zone = makeZone(first, false);
    this.activeAt = g.time + MODE_PARAMS.hardpoint.firstHillDelayMs;
    this.rotateAt = this.activeAt + MODE_PARAMS.hardpoint.rotateMs;
    this.nextTick = this.activeAt + MODE_PARAMS.hardpoint.tickIntervalMs;
  }

  override tick(g: Game, dtMs: number): void {
    const P = MODE_PARAMS.hardpoint;
    const z = this.zone;
    if (!z) return;
    if (!z.active) {
      if (g.time >= this.activeAt) {
        z.active = true;
        emit(g, 'all', { e: 'objective', kind: 'moved', objId: z.id, team: -1, by: null });
      } else return;
    }
    if (g.time >= this.rotateAt) {
      this.index = (this.index + 1) % Math.max(1, this.route.length);
      const next = this.route[this.index] as ObjectivePoint;
      this.zone = makeZone(next, true);
      this.rotateAt = g.time + P.rotateMs;
      this.nextTick = g.time + P.tickIntervalMs;
      this.warned = false;
      emit(g, 'all', { e: 'objective', kind: 'moved', objId: next.id, team: -1, by: null });
      return;
    }
    if (!this.warned && this.rotateAt - g.time <= P.warnBeforeRotateMs) {
      this.warned = true;
      emit(g, 'all', { e: 'msg', key: 'hardpoint_moving', params: { ms: P.warnBeforeRotateMs } });
    }
    const [a, b] = zoneCounts(g, z.pos, z.radius);
    const wasContested = z.contested;
    z.contested = a > 0 && b > 0;
    if (z.contested && !wasContested) emit(g, 'all', { e: 'objective', kind: 'contested', objId: z.id, team: z.owner, by: null });
    const team = z.contested ? -1 : a > 0 ? 0 : b > 0 ? 1 : -1;
    if (team >= 0 && z.owner !== team) {
      if (z.capturingTeam !== team) {
        z.capturingTeam = team;
        z.progress = 0;
      }
      z.progress += dtMs / P.captureTimeMs;
      if (z.progress >= 1) {
        const prev = z.owner;
        z.owner = team;
        z.capturingTeam = -1;
        z.progress = 1;
        let first: SimPlayer | null = null;
        for (const p of g.list) {
          if (!p.alive || p.team !== team || !inZone(p, z.pos, z.radius)) continue;
          if (!first) first = p;
          p.stats.captures++;
          p.stats.objectives++;
          awardScore(g, p, SCORE_VALUES.capture / 2, 'capture', { objective: true });
          if ((team === 0 ? g.teamScore[0] <= g.teamScore[1] : g.teamScore[1] <= g.teamScore[0])) awardMedal(g, p, 'decisive_capture');
        }
        if (prev >= 0) emit(g, 'all', { e: 'objective', kind: 'lost', objId: z.id, team: prev, by: null });
        emit(g, 'all', { e: 'objective', kind: 'captured', objId: z.id, team, by: first ? first.id : null });
      }
    } else if (team < 0 && !z.contested && z.capturingTeam >= 0) {
      z.progress = Math.max(0, z.progress - dtMs / P.captureTimeMs);
      if (z.progress <= 0) z.capturingTeam = -1;
    }
    if (g.time >= this.nextTick) {
      this.nextTick += P.tickIntervalMs;
      if (z.owner >= 0 && team === z.owner) {
        for (const p of g.list) {
          if (p.alive && p.team === z.owner && inZone(p, z.pos, z.radius)) awardScore(g, p, SCORE_VALUES.objectiveTick, 'zone_hold', { objective: true });
        }
        addScore(g, z.owner, P.pointsPerTick);
      }
    }
  }

  override objectiveKillKind(_g: Game, victim: SimPlayer, killer: SimPlayer): 'defense' | 'offense' | null {
    const z = this.zone;
    if (!z || !z.active) return null;
    if (inZone(victim, z.pos, z.radius + GAME_TUNING.objectiveDefenseRadiusPad, 4) && (z.owner === killer.team || inZone(killer, z.pos, z.radius))) return 'defense';
    if (inZone(killer, z.pos, z.radius)) return 'offense';
    return null;
  }

  override objectiveState(g: Game): ObjectiveState {
    const zones = this.zone ? [zoneState(this.zone)] : [];
    const st: ObjectiveState = { mode: g.cfg.modeId, zones };
    if (this.zone) st.hardpointMoveInMs = Math.max(0, Math.round((this.zone.active ? this.rotateAt : this.activeAt) - g.time));
    return st;
  }

  override hotZones(_g: Game): Array<{ pos: Vec3; radius: number }> {
    return this.zone && this.zone.active ? [{ pos: this.zone.pos, radius: this.zone.radius + 4 }] : [];
  }

  override botObjectives(_g: Game, p: SimPlayer): BotObjective[] {
    const z = this.zone;
    if (!z) return [];
    return [{ kind: z.owner === p.team ? 'hold' : 'capture', pos: z.pos, radius: z.radius * 0.7, priority: z.active ? 3 : 1.5, interact: false, id: z.id }];
  }
}
