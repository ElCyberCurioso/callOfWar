/**
 * IMatchSim mínima para pruebas de protocolo/sala y pruebas de carga (sin física real).
 *  - Los jugadores andan en el plano XZ según sus InputCmd (1 input por paso de SIM_DT).
 *  - Flanco de FIRE: elimina al enemigo vivo más cercano (≤ 100 m).
 *  - Bots: paseo aleatorio determinista (semilla de la partida).
 *  - Fin por scoreLimit (equipos: puntuación de equipo; FFA: bajas) o timeLimitSec.
 *  - `stubKill(killer, victim)` y `forceEnd()` para las pruebas.
 */
import { Btn, MAX_QUEUED_INPUTS, SIM_DT, TEAM_A, TEAM_B, TEAM_NONE } from '../../constants/index';
import { createMoveState } from '../../sim/movement';
import type { InputCmd } from '../../sim/input';
import type { WeaponRuntime } from '../../sim/weapon';
import type {
  GameAction,
  IMatchSim,
  MatchConfig,
  MatchResult,
  OutEvent,
  PlayerMatchStats,
  PlayerPublic,
  Scoreboard,
  ScoreRow,
  SelfState,
  SimPlayerInit,
  SnapshotData,
} from '../../types/game';
import { PF } from '../../types/game';
import type { Vec3 } from '../../types/math';

interface StubPlayer {
  init: SimPlayerInit;
  team: number;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  alive: boolean;
  hp: number;
  connected: boolean;
  queue: InputCmd[];
  lastSeq: number;
  prevBtn: number;
  respawnAt: number;
  stats: PlayerMatchStats;
  streak: number;
  wanderYaw: number;
}

const SPEED = 5;
const STEP_MS = SIM_DT * 1000;

function emptyStats(): PlayerMatchStats {
  return {
    kills: 0,
    deaths: 0,
    assists: 0,
    score: 0,
    shots: 0,
    hits: 0,
    headshots: 0,
    damage: 0,
    objectives: 0,
    captures: 0,
    defends: 0,
    bestStreak: 0,
    streaksUsed: 0,
    abilitiesUsed: 0,
    medals: [],
    timePlayedMs: 0,
    weapons: {},
    classesUsed: [],
  };
}

function stubWeaponRuntime(): WeaponRuntime {
  return {
    active: 0,
    ammo: [30, 12],
    reserve: [120, 48],
    fireCooldownMs: 0,
    reloadLeftMs: 0,
    reloadTotalMs: 0,
    reloadEmpty: false,
    reloadCommitted: false,
    switchLeftMs: 0,
    switchTotalMs: 0,
    switchTo: 0,
    switchSwapMs: 0,
    switchFresh: false,
    busy: 0,
    busyLeftMs: 0,
    busyTotalMs: 0,
    nextBtn: 0,
    nextBtnMs: 0,
    sprintRecoverMs: 0,
    burstLeft: 0,
    burstCooldownMs: 0,
    adsT: 0,
    shotIndex: 0,
    triggerLatch: false,
    meleeLeftMs: 0,
    meleeCooldownMs: 0,
    inspectLeftMs: 0,
    boltLeftMs: 0,
    fireBufferMs: 0,
    prevBtn: 0,
  };
}

export class StubMatchSim implements IMatchSim {
  readonly config: MatchConfig;
  private readonly players = new Map<number, StubPlayer>();
  private events: OutEvent[] = [];
  private simTime = 0;
  private startNow: number | null = null;
  private tickN = 0;
  private result: MatchResult | null = null;
  private teamScores: [number, number] = [0, 0];
  private rng: number;
  /** Número de llamadas a step() (diagnóstico). */
  steps = 0;
  readonly actions: Array<{ id: number; a: GameAction }> = [];

  constructor(cfg: MatchConfig) {
    this.config = cfg;
    this.rng = cfg.seed >>> 0 || 1;
  }

  private rand(): number {
    // mulberry32
    this.rng = (this.rng + 0x6d2b79f5) >>> 0;
    let t = this.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private spawnPos(team: number): Vec3 {
    const spawns = this.config.map.spawns.filter((s) => s.team === team || s.team === -1 || team === TEAM_NONE);
    const s = spawns[Math.floor(this.rand() * spawns.length)];
    if (s) return { ...s.pos };
    return { x: (this.rand() - 0.5) * 40, y: 0, z: (this.rand() - 0.5) * 40 };
  }

  addPlayer(p: SimPlayerInit, nowMs: number): void {
    if (this.startNow === null) this.startNow = nowMs;
    const pos = this.spawnPos(p.team);
    this.players.set(p.id, {
      init: p,
      team: p.team,
      pos,
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      alive: true,
      hp: this.config.rules.maxHealth,
      connected: true,
      queue: [],
      lastSeq: -1,
      prevBtn: 0,
      respawnAt: 0,
      stats: emptyStats(),
      streak: 0,
      wanderYaw: this.rand() * Math.PI * 2,
    });
    this.events.push({
      to: 'all',
      ev: { e: 'spawn', id: p.id, pos, yaw: 0, primary: p.loadout.primary, secondary: p.loadout.secondary, protectedMs: 0 },
    });
  }

  removePlayer(id: number): void {
    this.players.delete(id);
  }

  setPlayerConnected(id: number, connected: boolean): void {
    const p = this.players.get(id);
    if (p) p.connected = connected;
  }

  replaceBot(botId: number, human: SimPlayerInit): void {
    const bot = this.players.get(botId);
    if (!bot) {
      this.addPlayer(human, this.startNow ?? 0);
      return;
    }
    this.players.delete(botId);
    bot.init = { ...human, team: bot.team };
    bot.queue = [];
    bot.lastSeq = -1;
    this.players.set(human.id, bot);
  }

  readonly botDifficulty = new Map<number, string>();
  setBotDifficulty(id: number, difficulty: string): void {
    this.botDifficulty.set(id, difficulty);
  }

  changeTeam(id: number, team: number): void {
    const p = this.players.get(id);
    if (p) p.team = team;
  }

  queueInput(id: number, cmd: InputCmd): void {
    const p = this.players.get(id);
    if (!p) return;
    p.queue.push(cmd);
    if (p.queue.length > MAX_QUEUED_INPUTS) p.queue.shift();
  }

  action(id: number, a: GameAction): void {
    this.actions.push({ id, a });
    if (a.a === 'quick') this.events.push({ to: { team: this.players.get(id)?.team ?? TEAM_NONE }, ev: { e: 'quick', from: id, msg: a.msg } });
    if (a.a === 'marker') this.events.push({ to: { team: this.players.get(id)?.team ?? TEAM_NONE }, ev: { e: 'marker', from: id, pos: a.pos, kind: a.kind } });
  }

  step(nowMs: number): void {
    this.steps++;
    if (this.startNow === null) this.startNow = nowMs;
    if (this.result) return;
    const target = nowMs - this.startNow;
    let guard = 0;
    while (this.simTime + STEP_MS <= target && guard++ < 120) {
      this.simTime += STEP_MS;
      this.fixedStep();
      if (this.result) return;
    }
    if (guard >= 120) this.simTime = target; // evita espiral tras pausas largas
    this.tickN++;
    const limit = this.config.rules.timeLimitSec;
    if (limit > 0 && this.simTime >= limit * 1000) this.finish('time');
  }

  private fixedStep(): void {
    for (const [id, p] of this.players) {
      if (!p.alive) {
        if (this.simTime >= p.respawnAt) {
          p.alive = true;
          p.hp = this.config.rules.maxHealth;
          p.pos = this.spawnPos(p.team);
          this.events.push({
            to: 'all',
            ev: { e: 'spawn', id, pos: p.pos, yaw: p.yaw, primary: p.init.loadout.primary, secondary: p.init.loadout.secondary, protectedMs: 0 },
          });
        }
        continue;
      }
      p.stats.timePlayedMs += STEP_MS;
      let fwd = 0;
      let str = 0;
      let btn = 0;
      if (p.init.bot) {
        if (this.rand() < 0.02) p.wanderYaw += (this.rand() - 0.5) * 2;
        p.yaw = p.wanderYaw;
        fwd = 0.6;
      } else {
        const cmd = p.queue.shift();
        if (cmd) {
          p.lastSeq = cmd.seq;
          fwd = cmd.fwd;
          str = cmd.str;
          p.yaw = cmd.yaw;
          p.pitch = cmd.pitch;
          btn = cmd.btn;
        } else btn = p.prevBtn;
      }
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);
      const rx = Math.cos(p.yaw);
      const rz = -Math.sin(p.yaw);
      p.vel = { x: (fwd * fx + str * rx) * SPEED, y: 0, z: (fwd * fz + str * rz) * SPEED };
      p.pos = { x: p.pos.x + p.vel.x * SIM_DT, y: p.pos.y, z: p.pos.z + p.vel.z * SIM_DT };
      if (btn & Btn.FIRE && !(p.prevBtn & Btn.FIRE)) {
        p.stats.shots++;
        const victim = this.nearestEnemy(id, p);
        if (victim !== null) {
          p.stats.hits++;
          this.stubKill(id, victim);
          if (this.result) return;
        }
      }
      p.prevBtn = btn;
    }
  }

  private nearestEnemy(id: number, p: StubPlayer): number | null {
    let best: number | null = null;
    let bestD = 100 * 100;
    for (const [oid, o] of this.players) {
      if (oid === id || !o.alive) continue;
      if (p.team !== TEAM_NONE && o.team === p.team) continue;
      const dx = o.pos.x - p.pos.x;
      const dz = o.pos.z - p.pos.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = oid;
      }
    }
    return best;
  }

  /** Eliminación directa (pruebas). */
  stubKill(killerId: number, victimId: number): void {
    const k = this.players.get(killerId);
    const v = this.players.get(victimId);
    if (!k || !v || !v.alive || this.result) return;
    v.alive = false;
    v.hp = 0;
    v.respawnAt = this.simTime + Math.max(500, this.config.rules.respawnDelayMs);
    v.stats.deaths++;
    v.streak = 0;
    k.stats.kills++;
    k.stats.score += 100;
    k.streak++;
    k.stats.bestStreak = Math.max(k.stats.bestStreak, k.streak);
    const w = (k.stats.weapons[k.init.loadout.primary.weaponId] ??= { kills: 0, shots: 0, hits: 0, headshots: 0, xp: 0 });
    w.kills++;
    if (k.team === TEAM_A || k.team === TEAM_B) this.teamScores[k.team]++;
    this.events.push({
      to: 'all',
      ev: { e: 'kill', killer: killerId, victim: victimId, cause: k.init.loadout.primary.weaponId, headshot: false, assister: null, dist: 10, lastBullet: false },
    });
    this.events.push({ to: { near: { ...v.pos }, radius: 30, except: killerId }, ev: { e: 'explosion', pos: { ...v.pos }, kind: 'stub', radius: 1 } });
    const limit = this.config.rules.scoreLimit;
    const teams = k.team === TEAM_A || k.team === TEAM_B;
    if (limit > 0 && (teams ? this.teamScores[k.team as 0 | 1] >= limit : k.stats.kills >= limit)) this.finish('score');
  }

  /** Fuerza el final (pruebas). */
  forceEnd(reason: MatchResult['reason'] = 'score'): void {
    this.finish(reason);
  }

  private finish(reason: MatchResult['reason']): void {
    if (this.result) return;
    const sb = this.getScoreboard();
    const rows = [...sb.rows].sort((a, b) => b.score - a.score);
    const anyTeams = rows.some((r) => r.team === TEAM_A || r.team === TEAM_B);
    let winnerTeam: number | null = null;
    if (anyTeams && this.teamScores[0] !== this.teamScores[1]) winnerTeam = this.teamScores[0] > this.teamScores[1] ? TEAM_A : TEAM_B;
    this.result = {
      modeId: this.config.modeId,
      mapId: this.config.map.id,
      winnerTeam,
      winnerId: !anyTeams && rows[0] ? rows[0].id : null,
      teamScores: [...this.teamScores] as [number, number],
      rows: sb.rows,
      mvpId: rows[0]?.id ?? null,
      durationMs: this.simTime,
      reason,
      stats: this.getStats(),
      bestPlay: null,
      ranked: this.config.ranked,
    };
  }

  drainEvents(): OutEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private publicOf(id: number, p: StubPlayer, viewerTeam: number | null): PlayerPublic {
    const pub: PlayerPublic = {
      id,
      team: p.team,
      pos: { ...p.pos },
      vel: { ...p.vel },
      yaw: p.yaw,
      pitch: p.pitch,
      stance: 0,
      flags: (p.alive ? PF.ALIVE : 0) | (p.connected ? 0 : PF.DISCONNECTED),
      weaponId: p.init.loadout.primary.weaponId,
    };
    if (viewerTeam === null || (viewerTeam !== TEAM_NONE && viewerTeam === p.team)) pub.hp = p.hp;
    return pub;
  }

  private selfOf(id: number, p: StubPlayer): SelfState {
    const move = createMoveState({ ...p.pos }, p.yaw);
    move.vel = { ...p.vel };
    move.pitch = p.pitch;
    return {
      id,
      alive: p.alive,
      hp: p.hp,
      maxHp: this.config.rules.maxHealth,
      armor: 0,
      move,
      weapon: stubWeaponRuntime(),
      weapons: [p.init.loadout.primary.weaponId, p.init.loadout.secondary.weaponId],
      loadoutVersion: 1,
      lethal: { id: p.init.loadout.lethal, count: 1, armed: false },
      tactical: { id: p.init.loadout.tactical, count: 1 },
      ability: { id: p.init.loadout.ability, cooldownMs: 0, activeMs: 0, ready: true },
      streakPoints: p.streak * 100,
      streakSlots: p.init.loadout.streaks,
      streakReady: [false, false, false],
      effects: { blindMs: 0, stunMs: 0, empMs: 0, boostMs: 0, armorMs: 0, inSmoke: false, jammed: false },
      respawnInMs: p.alive ? 0 : Math.max(0, p.respawnAt - this.simTime),
      gunLevel: 0,
      spectating: null,
    };
  }

  private timeLeft(): number {
    const limit = this.config.rules.timeLimitSec;
    return limit > 0 ? Math.max(0, limit * 1000 - this.simTime) : 0;
  }

  snapshotFor(viewerId: number): SnapshotData {
    const viewer = this.players.get(viewerId);
    const team = viewer ? viewer.team : TEAM_NONE;
    const players: PlayerPublic[] = [];
    for (const [id, p] of this.players) players.push(this.publicOf(id, p, id === viewerId ? null : team));
    return {
      tick: this.tickN,
      time: this.simTime,
      ack: viewer ? viewer.lastSeq : -1,
      self: viewer ? this.selfOf(viewerId, viewer) : null,
      players,
      entities: [],
      objective: { mode: this.config.modeId, zones: [] },
      timeLeftMs: this.timeLeft(),
    };
  }

  snapshotSpectator(): SnapshotData {
    const players: PlayerPublic[] = [];
    for (const [id, p] of this.players) players.push(this.publicOf(id, p, null));
    return {
      tick: this.tickN,
      time: this.simTime,
      ack: -1,
      self: null,
      players,
      entities: [],
      objective: { mode: this.config.modeId, zones: [] },
      timeLeftMs: this.timeLeft(),
    };
  }

  lastProcessedSeq(id: number): number {
    return this.players.get(id)?.lastSeq ?? -1;
  }

  getScoreboard(): Scoreboard {
    const rows: ScoreRow[] = [];
    for (const [id, p] of this.players) {
      rows.push({
        id,
        name: p.init.name,
        team: p.team,
        bot: p.init.bot,
        kills: p.stats.kills,
        deaths: p.stats.deaths,
        assists: p.stats.assists,
        score: p.stats.score,
        objectives: p.stats.objectives,
        bestStreak: p.stats.bestStreak,
        gunLevel: 0,
        alive: p.alive,
        ping: 0,
      });
    }
    return { teams: [...this.teamScores] as [number, number], rows };
  }

  getResult(): MatchResult | null {
    return this.result;
  }

  getStats(): Record<number, PlayerMatchStats> {
    const out: Record<number, PlayerMatchStats> = {};
    for (const [id, p] of this.players) out[id] = JSON.parse(JSON.stringify(p.stats)) as PlayerMatchStats;
    return out;
  }

  entityCount(): number {
    return 0;
  }

  /** Pruebas: ids presentes en la simulación. */
  playerIds(): number[] {
    return [...this.players.keys()];
  }

  isConnected(id: number): boolean | undefined {
    return this.players.get(id)?.connected;
  }

  teamOf(id: number): number | undefined {
    return this.players.get(id)?.team;
  }
}

export function createStubMatchSim(cfg: MatchConfig): StubMatchSim {
  return new StubMatchSim(cfg);
}

/** Mapa mínimo válido para pruebas (sin geometría). */
export function stubMap(id = 'stub_map'): MatchConfig['map'] {
  return {
    id,
    name: id,
    description: 'stub',
    size: 'small',
    bounds: { min: { x: -50, y: -10, z: -50 }, max: { x: 50, y: 30, z: 50 } },
    materials: {},
    boxes: [],
    props: [],
    lights: [],
    theme: {
      skyTop: '#000000',
      skyHorizon: '#000000',
      fogColor: '#000000',
      fogDensity: 0,
      ambientColor: '#ffffff',
      ambientIntensity: 1,
      sunDir: { x: 0, y: -1, z: 0 },
      sunColor: '#ffffff',
      sunIntensity: 1,
      weather: 'none',
      night: false,
    },
    spawns: [
      { pos: { x: -10, y: 0, z: 0 }, yaw: 0, team: 0 },
      { pos: { x: 10, y: 0, z: 0 }, yaw: 0, team: 1 },
      { pos: { x: 0, y: 0, z: 10 }, yaw: 0, team: -1 },
    ],
    objectives: { domination: [], hardpoints: [], bombSites: [] },
    uiColor: '#ffffff',
  };
}
