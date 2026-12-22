/**
 * MatchSim: the authoritative match simulation (IMatchSim). Same code on the server and in the offline
 * Web Worker. Deterministic: time only comes from step(nowMs), randomness from the seeded RNG.
 */
import { Btn, MAX_QUEUED_INPUTS } from '../constants/index';
import type { BotDifficulty } from '../types/content';
import type {
  GameAction,
  IMatchSim,
  MatchConfig,
  MatchResult,
  OutEvent,
  PlayerMatchStats,
  Scoreboard,
  ScoreRow,
  SimPlayerInit,
  SnapshotData,
} from '../types/game';
import type { InputCmd } from '../sim/input';
import { sanitizeInput } from '../sim/input';
import { CollisionWorld } from '../sim/collision';
import { createRng } from '../sim/rng';
import { rewindTime } from '../sim/lagcomp';
import { MODE_BY_ID } from '../content/modes';
import { QUICK_MESSAGES } from '../content/social';
import type { Game, SimPlayer } from './state';
import { emit, groupOf, rebuildList } from './state';
import { GAME_TUNING, SIM_DT_MS } from './tuning';
import { createModeController } from './modes/index';
import { createKillcamBuffer, pruneShots, recordKillcamFrame } from './killcam';
import { createSimPlayer, processRespawns, publicFlags, spawnPlayer, tickPlayers } from './players';
import { stepPlayerInput } from './stepping';
import { tickEntities, destroyEntity } from './entities';
import { activateStreak, tickRadars } from './streaks';
import { snapshotFor, snapshotSpectator } from './interest';
import { BotBrain } from './bots/brain';
import { getNavGraph } from './bots/nav';
import { roundV } from './util';

export class MatchSim implements IMatchSim {
  readonly config: MatchConfig;
  /** Internal state (exposed for tests/tools; do not mutate from outside). */
  readonly g: Game;
  private departed = new Map<number, { row: ScoreRow; stats: PlayerMatchStats }>();
  private lastChatAt = new Map<number, number>();

  constructor(cfg: MatchConfig) {
    this.config = cfg;
    const mode = MODE_BY_ID[cfg.modeId] ?? MODE_BY_ID.tdm;
    this.g = {
      cfg,
      rules: cfg.rules,
      mode,
      teams: mode.teams,
      world: new CollisionWorld(cfg.map.boxes),
      rng: createRng(cfg.seed >>> 0),
      players: new Map(),
      list: [],
      entities: new Map(),
      nextEntityId: 1,
      events: [],
      started: false,
      t0: 0,
      tick: 0,
      time: 0,
      ended: false,
      endReason: 'time',
      endAt: 0,
      winnerTeam: null,
      winnerId: null,
      teamScore: [0, 0],
      modeCtl: createModeController(mode.id),
      firstBlood: false,
      deaths: [],
      spawnUsedAt: new Map(),
      jammedUntil: new Map(),
      radar: new Map(),
      shots: [],
      killcam: createKillcamBuffer(),
      bestPlay: null,
      nav: null,
      smokes: [],
      visCache: new Map(),
      visCacheTick: -1,
      lastStepNow: 0,
      durationMs: 0,
    };
  }

  private ensureStarted(nowMs: number): void {
    const g = this.g;
    if (g.started) return;
    g.started = true;
    g.t0 = nowMs;
    g.time = nowMs;
    g.lastStepNow = nowMs;
    g.killcam.nextAt = nowMs;
    g.modeCtl.init(g);
  }

  // ------------------------------------------------------------ membership
  addPlayer(init: SimPlayerInit, nowMs: number): void {
    const g = this.g;
    this.ensureStarted(nowMs);
    if (g.players.has(init.id)) return;
    const fixed: SimPlayerInit = { ...init };
    if (g.teams && fixed.team !== 0 && fixed.team !== 1) fixed.team = this.smallerTeam();
    const p = createSimPlayer(g, fixed);
    if (p.bot) {
      if (!g.nav) g.nav = getNavGraph(g.cfg.map);
      p.brain = new BotBrain(p, g.cfg.seed);
    }
    g.players.set(p.id, p);
    rebuildList(g);
    g.modeCtl.onPlayerAdded(g, p);
  }

  private smallerTeam(): number {
    let a = 0;
    let b = 0;
    for (const p of this.g.list) {
      if (p.team === 0) a++;
      else if (p.team === 1) b++;
    }
    return a <= b ? 0 : 1;
  }

  removePlayer(id: number): void {
    const g = this.g;
    const p = g.players.get(id);
    if (!p) return;
    g.modeCtl.onPlayerRemoved(g, p);
    for (const e of [...g.entities.values()]) {
      if (e.owner === id && e.kind !== 'dog_tag' && e.kind !== 'bomb') destroyEntity(g, e, null, false);
    }
    this.departed.set(id, { row: this.row(p), stats: structuredStats(p.stats) });
    g.players.delete(id);
    rebuildList(g);
    for (const q of g.list) {
      q.visibleTo.delete(id);
      if (q.spectating === id) q.spectating = null;
    }
  }

  setPlayerConnected(id: number, connected: boolean): void {
    const p = this.g.players.get(id);
    if (!p) return;
    p.connected = connected;
    if (!connected) p.queue.length = 0;
    else p.lastInputAt = this.g.time;
  }

  replaceBot(botId: number, human: SimPlayerInit): void {
    const g = this.g;
    const bot = g.players.get(botId);
    if (!bot || !bot.bot) {
      this.addPlayer(human, g.time);
      return;
    }
    const init: SimPlayerInit = { ...human, team: bot.team, bot: false };
    delete init.botDifficulty;
    delete init.botProfile;
    const p = createSimPlayer(g, init);
    p.stats = structuredStats(bot.stats);
    p.stats.classesUsed = [...p.classesUsed];
    p.gunLevel = bot.gunLevel;
    p.lastKilledBy = bot.lastKilledBy;
    // Keep the insertion order (determinism): rebuild the map with the human in the bot's slot.
    const entries = [...g.players.entries()].map(([k, v]) => (k === botId ? ([p.id, p] as [number, SimPlayer]) : ([k, v] as [number, SimPlayer])));
    g.players = new Map(entries);
    rebuildList(g);
    for (const e of g.entities.values()) if (e.owner === botId) e.owner = p.id;
    if (bot.alive) {
      spawnPlayer(g, p, { pos: bot.move.pos, yaw: bot.move.yaw });
      p.hp = bot.hp;
      p.protectedUntil = g.time;
      p.carrier = bot.carrier;
    } else {
      p.alive = false;
      p.deathAt = bot.deathAt;
      p.respawnAllowedAt = bot.respawnAllowedAt;
      p.autoRespawnAt = Math.max(bot.autoRespawnAt, g.time + GAME_TUNING.autoRespawnExtraMs);
      p.wantRespawn = false;
    }
    p.lastInputAt = g.time;
    if (g.modeCtl.onPlayerAdded) g.modeCtl.onPlayerAdded(g, p);
  }

  setBotDifficulty(id: number, difficulty: BotDifficulty): void {
    const p = this.g.players.get(id);
    if (!p?.bot || !p.brain) return;
    p.difficulty = difficulty;
    p.brain.setDifficulty(difficulty);
  }

  changeTeam(id: number, team: number): void {
    const g = this.g;
    const p = g.players.get(id);
    if (!p || !g.teams || (team !== 0 && team !== 1) || p.team === team) return;
    g.modeCtl.onPlayerRemoved(g, p);
    if (p.alive) {
      p.alive = false;
      p.hp = 0;
      p.deathAt = g.time;
    }
    p.team = team;
    p.carrier = false;
    p.respawnAllowedAt = g.time + g.rules.respawnDelayMs;
    p.autoRespawnAt = p.respawnAllowedAt + (p.bot ? GAME_TUNING.botRespawnExtraMs : GAME_TUNING.autoRespawnExtraMs);
    p.spectating = null;
    p.reveal.clear();
    p.revealBy.clear();
    for (const e of [...g.entities.values()]) if (e.owner === id && e.kind !== 'dog_tag' && e.kind !== 'bomb') destroyEntity(g, e, null, false);
    g.modeCtl.onPlayerAdded(g, p);
  }

  // ------------------------------------------------------------ input
  queueInput(id: number, cmd: InputCmd): void {
    const p = this.g.players.get(id);
    if (!p || p.bot || !p.connected) return;
    const last = p.queue.length > 0 ? (p.queue[p.queue.length - 1] as InputCmd).seq : p.lastSeq;
    if (cmd.seq <= last && !(last > 0xfff00000 && cmd.seq < 0x100000)) return;
    p.queue.push(sanitizeInput(cmd));
    while (p.queue.length > MAX_QUEUED_INPUTS) p.queue.shift();
  }

  action(id: number, a: GameAction): void {
    const g = this.g;
    const p = g.players.get(id);
    if (!p || !a || typeof a !== 'object') return;
    switch (a.a) {
      case 'streak':
        activateStreak(g, p, a.slot, a.target);
        break;
      case 'loadout':
        p.pendingLoadout = a.loadout;
        break;
      case 'marker': {
        if (!this.rateOk(id)) return;
        if (!a.pos || !Number.isFinite(a.pos.x) || !Number.isFinite(a.pos.y) || !Number.isFinite(a.pos.z)) return;
        const to = g.teams ? { team: p.team } : { player: p.id };
        emit(g, to, { e: 'marker', from: p.id, pos: roundV(a.pos), kind: a.kind });
        break;
      }
      case 'quick': {
        if (!this.rateOk(id)) return;
        if (!Number.isInteger(a.msg) || a.msg < 0 || a.msg >= QUICK_MESSAGES.length) return;
        emit(g, g.teams ? { team: p.team } : 'all', { e: 'quick', from: p.id, msg: a.msg });
        break;
      }
      case 'spectate': {
        if (p.alive) return;
        if (a.target === null) {
          p.spectating = null;
          return;
        }
        const t = g.players.get(a.target);
        if (t && t.alive && groupOf(g, t) === groupOf(g, p)) p.spectating = t.id;
        break;
      }
      case 'skip':
        if (!p.alive) p.wantRespawn = true;
        break;
    }
  }

  private rateOk(id: number): boolean {
    const last = this.lastChatAt.get(id) ?? -Infinity;
    if (this.g.time - last < 800) return false;
    this.lastChatAt.set(id, this.g.time);
    return true;
  }

  // ------------------------------------------------------------ stepping
  step(nowMs: number): void {
    const g = this.g;
    this.ensureStarted(nowMs);
    if (!Number.isFinite(nowMs)) return;
    g.lastStepNow = nowMs;
    if (g.ended) return;
    let n = Math.floor((nowMs - g.time) / SIM_DT_MS + 1e-6);
    if (n <= 0) return;
    if (n > GAME_TUNING.maxSubstepsPerStep) {
      g.time = nowMs - GAME_TUNING.maxSubstepsPerStep * SIM_DT_MS;
      n = GAME_TUNING.maxSubstepsPerStep;
    }
    for (let i = 0; i < n && !g.ended; i++) this.substep();
    // Catch-up: queued inputs beyond one per substep (bounded by the input credit).
    if (!g.ended) {
      for (const p of g.list) {
        if (p.bot) continue;
        while (p.queue.length > 0 && p.credit >= 1) this.processHuman(p, p.queue.shift() as InputCmd);
      }
    }
  }

  private processHuman(p: SimPlayer, cmd: InputCmd): void {
    const g = this.g;
    p.credit -= 1;
    p.lastSeq = cmd.seq;
    p.lastInputAt = g.time;
    p.rewindT = rewindTime(g.time, cmd.rt);
    stepPlayerInput(g, p, cmd);
  }

  private idleCmd(p: SimPlayer): InputCmd {
    const lc = p.lastCmd;
    return {
      seq: p.lastSeq,
      fwd: 0,
      str: 0,
      yaw: p.alive ? p.move.yaw : lc.yaw,
      pitch: p.alive ? p.move.pitch : lc.pitch,
      btn: lc.btn & (Btn.CROUCH | Btn.PRONE),
      rt: this.g.time,
    };
  }

  private substep(): void {
    const g = this.g;
    g.tick++;
    g.time += SIM_DT_MS;
    const T = g.time;
    processRespawns(g);
    // Humans: one queued input per substep, or idle when starved / disconnected.
    for (const p of g.list) {
      if (p.bot) continue;
      p.credit = Math.min(GAME_TUNING.maxInputCredit, p.credit + 1);
      if (!p.connected) {
        p.rewindT = T;
        stepPlayerInput(g, p, this.idleCmd(p));
        continue;
      }
      if (p.queue.length > 0 && p.credit >= 1) {
        this.processHuman(p, p.queue.shift() as InputCmd);
      } else if (T - p.lastInputAt > GAME_TUNING.idleInputAfterMs) {
        p.credit = Math.max(0, p.credit - 1);
        p.rewindT = T;
        stepPlayerInput(g, p, this.idleCmd(p));
      }
    }
    // Bots: same pipeline, generated commands.
    for (const p of g.list) {
      if (!p.brain) continue;
      const cmd = p.brain.update(g, p);
      p.rewindT = T;
      if (p.alive) p.lastSeq = cmd.seq;
      stepPlayerInput(g, p, cmd);
    }
    // World
    tickPlayers(g, SIM_DT_MS);
    tickEntities(g, SIM_DT_MS);
    tickRadars(g);
    if (!g.ended) g.modeCtl.tick(g, SIM_DT_MS);
    if (!g.ended && g.rules.timeLimitSec > 0 && T - g.t0 >= g.rules.timeLimitSec * 1000) g.modeCtl.onTimeUp(g);
    // Lag-compensation history & killcam
    for (const p of g.list) if (p.alive) p.history.push(T, p.move);
    recordKillcamFrame(g, (p) => publicFlags(g, p, null));
    pruneShots(g);
    if (g.deaths.length > 0 && T - (g.deaths[0] as { t: number }).t > GAME_TUNING.spawnDeathMemoryMs) g.deaths.shift();
    for (const p of g.list) {
      if (p.reveal.size > 0) for (const [k, until] of p.reveal) if (until < T) p.reveal.delete(k);
      while (p.dealtLog.length > 0 && T - (p.dealtLog[0] as { t: number }).t > GAME_TUNING.assistWindowMs) p.dealtLog.shift();
    }
  }

  drainEvents(): OutEvent[] {
    const out = this.g.events;
    this.g.events = [];
    return out;
  }

  // ------------------------------------------------------------ views
  snapshotFor(viewerId: number): SnapshotData {
    return snapshotFor(this.g, viewerId, this.lastProcessedSeq(viewerId));
  }

  snapshotSpectator(): SnapshotData {
    return snapshotSpectator(this.g);
  }

  lastProcessedSeq(id: number): number {
    const p = this.g.players.get(id);
    return p ? p.lastSeq : 0;
  }

  private row(p: SimPlayer): ScoreRow {
    return {
      id: p.id,
      name: p.name,
      team: p.team,
      bot: p.bot,
      kills: p.stats.kills,
      deaths: p.stats.deaths,
      assists: p.stats.assists,
      score: p.stats.score,
      objectives: p.stats.objectives,
      bestStreak: p.stats.bestStreak,
      gunLevel: p.gunLevel,
      alive: p.alive,
      ping: 0,
    };
  }

  getScoreboard(): Scoreboard {
    const rows = this.g.list.map((p) => this.row(p));
    rows.sort((a, b) => b.score - a.score || b.kills - a.kills || a.id - b.id);
    return { teams: [this.g.teamScore[0], this.g.teamScore[1]], rows };
  }

  getResult(): MatchResult | null {
    const g = this.g;
    if (!g.ended) return null;
    const sb = this.getScoreboard();
    let mvp: ScoreRow | null = null;
    for (const r of sb.rows) if (!mvp || r.score > mvp.score) mvp = r;
    return {
      modeId: g.cfg.modeId,
      mapId: g.cfg.map.id,
      winnerTeam: g.winnerTeam,
      winnerId: g.winnerId,
      teamScores: [g.teamScore[0], g.teamScore[1]],
      rows: sb.rows,
      mvpId: mvp ? mvp.id : null,
      durationMs: Math.round(g.durationMs),
      reason: g.endReason,
      stats: this.getStats(),
      bestPlay: g.bestPlay ? g.bestPlay.data : null,
      ranked: g.cfg.ranked,
    };
  }

  getStats(): Record<number, PlayerMatchStats> {
    const out: Record<number, PlayerMatchStats> = {};
    for (const [id, d] of this.departed) out[id] = structuredStats(d.stats);
    for (const p of this.g.list) out[p.id] = structuredStats(p.stats);
    return out;
  }

  entityCount(): number {
    return this.g.entities.size;
  }

  /** Force the end of the match (host action / tests). */
  forceEnd(reason: MatchResult['reason'] = 'host'): void {
    const g = this.g;
    if (g.ended) return;
    g.ended = true;
    g.endReason = reason;
    g.endAt = g.time;
    g.durationMs = g.time - g.t0;
    if (g.teams) g.winnerTeam = g.teamScore[0] > g.teamScore[1] ? 0 : g.teamScore[1] > g.teamScore[0] ? 1 : null;
  }
}

function structuredStats(s: PlayerMatchStats): PlayerMatchStats {
  const weapons: PlayerMatchStats['weapons'] = {};
  for (const [k, v] of Object.entries(s.weapons)) weapons[k] = { ...v };
  return { ...s, medals: [...s.medals], classesUsed: [...s.classesUsed], weapons };
}

export function createMatchSim(cfg: MatchConfig): IMatchSim {
  return new MatchSim(cfg);
}
