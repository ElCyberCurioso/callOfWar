/**
 * Helpers for tests and tools (headless matches). Not used by the runtime.
 */
import type { MapDef } from '../types/map';
import type { ModeId, RulesConfig } from '../types/content';
import type { SimPlayerInit } from '../types/game';
import type { BotDifficulty, BotProfile } from '../types/content';
import { resolveRules } from '../content/modes';
import { DEFAULT_CLASSES } from '../content/classes';
import { DEFAULT_COSMETICS } from '../content/cosmetics';
import { BOT_NAMES } from '../content/bots';
import { SIM_DT_MS } from './tuning';
import { MatchSim } from './match';
import type { MapBox, SpawnPoint } from '../types/map';
import type { Vec3 } from '../types/math';
import type { InputCmd } from '../sim/input';
import { spawnPlayer } from './players';
import type { SimPlayer } from './state';

export interface TestMatchOpts {
  map: MapDef;
  mode?: ModeId;
  rules?: Partial<RulesConfig>;
  hardcore?: boolean;
  seed?: number;
}

export function makeSim(o: TestMatchOpts): MatchSim {
  const mode = o.mode ?? 'tdm';
  const rules = resolveRules(mode, o.rules, [], o.hardcore ?? false);
  return new MatchSim({ map: o.map, modeId: mode, rules, seed: o.seed ?? 1234, ranked: false });
}

export function playerInit(id: number, team: number, extra: Partial<SimPlayerInit> = {}): SimPlayerInit {
  const lo = DEFAULT_CLASSES[0];
  if (!lo) throw new Error('no default class');
  return {
    id,
    name: extra.bot ? (BOT_NAMES[id % BOT_NAMES.length] ?? `Bot${id}`) : `P${id}`,
    team,
    bot: false,
    loadout: JSON.parse(JSON.stringify(lo)),
    cosmetics: { ...DEFAULT_COSMETICS },
    level: 50,
    ...extra,
  };
}

export function botInit(id: number, team: number, difficulty: BotDifficulty = 'normal', profile?: BotProfile): SimPlayerInit {
  const lo = DEFAULT_CLASSES[id % DEFAULT_CLASSES.length] ?? DEFAULT_CLASSES[0];
  if (!lo) throw new Error('no default class');
  const init = playerInit(id, team, { bot: true, botDifficulty: difficulty, loadout: JSON.parse(JSON.stringify(lo)) });
  if (profile) init.botProfile = profile;
  return init;
}

/** Advance `ms` of simulated time in server-like ticks (default 30 Hz). Returns the final time. */
export function runFor(sim: MatchSim, startMs: number, ms: number, tickMs = 1000 / 30, onTick?: (now: number) => void): number {
  let now = startMs;
  const end = startMs + ms;
  while (now < end - 1e-6) {
    now = Math.min(end, now + tickMs);
    sim.step(now);
    if (onTick) onTick(now);
    if (sim.g.ended) break;
  }
  return now;
}

export const DT = SIM_DT_MS;

// ------------------------------------------------------------ flat arena + direct control

export function box(min: Vec3, max: Vec3, extra: Partial<MapBox> = {}): MapBox {
  return { min, max, material: 'm', surface: 'concrete', ...extra };
}

/** 80×80 m flat arena (floor top at y=0), optional extra boxes/spawns. */
export function flatMap(extra: MapBox[] = [], spawns?: SpawnPoint[]): MapDef {
  const sp: SpawnPoint[] = spawns ?? [
    { pos: { x: -30, y: 0, z: -30 }, yaw: 0, team: 0 },
    { pos: { x: -25, y: 0, z: -30 }, yaw: 0, team: 0 },
    { pos: { x: 30, y: 0, z: 30 }, yaw: Math.PI, team: 1 },
    { pos: { x: 25, y: 0, z: 30 }, yaw: Math.PI, team: 1 },
    { pos: { x: -30, y: 0, z: 30 }, yaw: Math.PI, team: -1 },
    { pos: { x: 30, y: 0, z: -30 }, yaw: 0, team: -1 },
  ];
  const obj = (id: string, x: number, z: number, r = 3) => ({ id, pos: { x, y: 0, z }, radius: r });
  return {
    id: `flat_test_${extra.length}`,
    name: 'Flat',
    description: '',
    size: 'small',
    bounds: { min: { x: -40, y: -10, z: -40 }, max: { x: 40, y: 30, z: 40 } },
    materials: { m: { albedo: '#888888', roughness: 1, metallic: 0, pattern: 'plain' } },
    boxes: [box({ x: -40, y: -1, z: -40 }, { x: 40, y: 0, z: 40 }), ...extra],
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
    spawns: sp,
    objectives: {
      domination: [obj('A', 0, -20), obj('B', 0, 0), obj('C', 0, 20)],
      hardpoints: [obj('HP1', -15, 0), obj('HP2', 15, 0), obj('HP3', 0, 15)],
      bombSites: [obj('A', -20, 20), obj('B', 20, 20)],
      duelArea: { min: { x: -15, y: -1, z: -15 }, max: { x: 15, y: 10, z: 15 } },
    },
    uiColor: '#ffffff',
  };
}

export function P(sim: MatchSim, id: number): SimPlayer {
  const p = sim.g.players.get(id);
  if (!p) throw new Error(`no player ${id}`);
  return p;
}

/** Teleport (re)spawn without spawn protection and with the weapon already drawn. */
export function place(sim: MatchSim, id: number, pos: Vec3, yaw = 0, keepProtection = false): SimPlayer {
  const p = P(sim, id);
  spawnPlayer(sim.g, p, { pos: { ...pos }, yaw });
  if (!keepProtection) p.protectedUntil = sim.g.time;
  p.weapon.switchLeftMs = 0;
  p.weapon.switchFresh = false;
  p.move.yaw = yaw;
  p.lastCmd = { ...p.lastCmd, yaw, pitch: 0 };
  return p;
}

const seqs = new WeakMap<MatchSim, Map<number, number>>();
export function nextSeq(sim: MatchSim, id: number): number {
  let m = seqs.get(sim);
  if (!m) {
    m = new Map();
    seqs.set(sim, m);
  }
  const s = (m.get(id) ?? Math.max(0, P(sim, id).lastSeq)) + 1;
  m.set(id, s);
  return s;
}

/** Queue `n` identical inputs for each listed player and advance n substeps. */
export function drive(sim: MatchSim, cmds: Record<number, Partial<InputCmd>>, n = 1, rt?: (now: number) => number): void {
  for (let i = 0; i < n; i++) {
    const now = sim.g.time + SIM_DT_MS;
    for (const [k, c] of Object.entries(cmds)) {
      const id = Number(k);
      const p = P(sim, id);
      sim.queueInput(id, {
        seq: nextSeq(sim, id),
        fwd: c.fwd ?? 0,
        str: c.str ?? 0,
        yaw: c.yaw ?? p.move.yaw,
        pitch: c.pitch ?? p.move.pitch,
        btn: c.btn ?? 0,
        rt: c.rt ?? (rt ? rt(now) : sim.g.time),
      });
    }
    sim.step(now);
  }
}

/** Press `btn` once and let the gesture it starts finish (throw, ability…). */
export function useHands(sim: MatchSim, id: number, btn: number, cmd: Partial<InputCmd> = {}): void {
  drive(sim, { [id]: { ...cmd, btn } });
  for (let i = 0; i < 180 && P(sim, id).weapon.busy !== 0; i++) drive(sim, { [id]: { ...cmd, btn: 0 } });
}

/** Advance time without inputs. */
export function idle(sim: MatchSim, ms: number): void {
  const n = Math.max(1, Math.ceil(ms / SIM_DT_MS - 1e-6));
  for (let i = 0; i < n && !sim.g.ended; i++) sim.step(sim.g.time + SIM_DT_MS);
}

/** Started sim with human players (team by id parity unless given). */
export function humanSim(o: TestMatchOpts & { players: Array<{ id: number; team: number; extra?: Partial<SimPlayerInit> }> }): MatchSim {
  const sim = makeSim(o);
  for (const pl of o.players) sim.addPlayer(playerInit(pl.id, pl.team, pl.extra), 0);
  sim.step(SIM_DT_MS);
  sim.drainEvents();
  return sim;
}
