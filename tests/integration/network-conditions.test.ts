/**
 * Pruebas de condiciones de red simuladas (RTT 30/80/150/250 ms con jitter ≈ 20 %, parones y cortes).
 *
 * Servidor Node REAL + simulación REAL (shared/src/game) + mapa FOUNDRY, con un proxy TCP (`netem.ts`) entre el
 * cliente `ws` y el servidor. Partida de entrenamiento con 1 bot.
 *
 * Reglas elegidas (y por qué):
 *  - `training` + `maxHealth: 1000` + bot `recruit`: el bot no puede matar al jugador en los ~8 s de la prueba. Una
 *    muerte/reaparición teletransporta al jugador (mueve algo externo) y haría inválida la comparación de predicción;
 *    así el error medido es solo el de la propia predicción.
 *  - Los escenarios (uno por RTT + parón + corte) se lanzan a la vez en `beforeAll` (cada uno con su servidor, su
 *    proxy y su puerto) y cada `it` espera el suyo. Las tolerancias se han calibrado MIDIENDO con los escenarios en
 *    concurrencia (`NETEM_SEQUENTIAL=1` los ejecuta uno a uno para comparar).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CollisionWorld } from '@zf/shared/sim/collision';
import { Btn, INTERP_DELAY_MS, MAX_LAG_COMP_MS, SIM_DT } from '@zf/shared/constants/index';
import { DEFAULT_CLASSES } from '@zf/shared/content/classes';
import { createMatchSim } from '@zf/shared/game/index';
import type { MatchSim } from '@zf/shared/game/index';
import { awardScore } from '@zf/shared/game/scoring';
import { createPlayerStepScratch, stepPlayerCore, weaponSeedFor } from '@zf/shared/game/playerStep';
import type { PlayerStepInputs } from '@zf/shared/game/playerStep';
import { resolveLoadout } from '@zf/shared/game/loadout';
import { loadMap } from '@zf/shared/maps/index';
import { ClockSync } from '@zf/shared/protocol/clock';
import { rewindTime } from '@zf/shared/sim/lagcomp';
import { sanitizeInput } from '@zf/shared/sim/input';
import type { InputCmd } from '@zf/shared/sim/input';
import type { MoveState } from '@zf/shared/sim/movement';
import type { WeaponRuntime } from '@zf/shared/sim/weapon';
import type { RulesConfig } from '@zf/shared/types/content';
import type { NodeServerHandle } from '../../server/src/node/server';
import { TestClient, createRoom, helloMsg, sleep, startTestServer } from './helpers';
import { startNetem } from './netem';
import type { NetemHandle } from './netem';

const RTTS = [30, 80, 150, 250] as const;
const jitterFor = (rtt: number): number => Math.round(rtt * 0.2);
const SIM_MS = SIM_DT * 1000;
/** Reloj de pared con fracción de ms (época Unix; el servidor responde con Date.now()). */
const wall = (): number => performance.timeOrigin + performance.now();

/** Duración de la parte guionizada de movimiento y de toda la fase medida (ms). */
const SCRIPT_MS = 3200;
const MEASURE_MS = 6000;
/** Descarte inicial (calentamiento) antes de medir la tasa de snapshots (ms). */
const WARMUP_MS = 1000;

// ------------------------------------------------------------------------------------------------ utilidades

const mapPromise = loadMap('foundry');
mapPromise.catch(() => undefined);

type Raw = Record<string, unknown> & { t: string };

async function joinVia(net: NetemHandle, code: string, name: string, extra: Record<string, unknown> = {}): Promise<TestClient> {
  const c = new TestClient(`${net.wsBase}/ws/${code}`);
  await new Promise<void>((resolve, reject) => {
    c.ws.once('open', () => resolve());
    c.ws.once('error', reject);
    c.ws.once('close', () => resolve());
  });
  c.send(helloMsg(name, extra));
  await c.waitFor((m) => m.t === 'welcome' || m.t === 'err');
  return c;
}

/** Instrumentación de un cliente: llegadas de snapshots con su reloj, reloj sincronizado (ping/pong) y envíos. */
class Probe {
  readonly arrivals: Array<{ t: number; ack: number; k: number }> = [];
  readonly sentAt = new Map<number, number>();
  readonly clock = new ClockSync();
  private timer: NodeJS.Timeout | null = null;

  constructor(readonly c: TestClient) {
    c.ws.on('message', (data) => {
      const t = performance.now();
      const m = JSON.parse(data.toString()) as Raw;
      if (m.t === 's') this.arrivals.push({ t, ack: m.a as number, k: m.k as number });
      else if (m.t === 'pong') this.clock.addSample(m.c as number, m.s as number, wall());
    });
  }

  startPinging(everyMs = 200): void {
    const send = (): void => this.c.send({ t: 'ping', c: wall() });
    send();
    this.timer = setInterval(send, everyMs);
  }

  stopPinging(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

/** Entradas guionizadas: caminar, strafe, sprint, salto, sprint+agacharse (deslizamiento), agachado, diagonal. */
function scriptedCmd(i: number, baseYaw: number): Omit<InputCmd, 'seq' | 'rt'> {
  const t = i / 60;
  let fwd = 0;
  let str = 0;
  let btn = 0;
  if (t < 0.6) fwd = 1;
  else if (t < 1.0) str = 1;
  else if (t < 1.6) { fwd = 1; btn = Btn.SPRINT; }
  else if (t < 1.8) { fwd = 1; btn = Btn.SPRINT | Btn.JUMP; }
  else if (t < 2.2) { fwd = 1; btn = t < 1.95 ? Btn.SPRINT : Btn.CROUCH; }
  else if (t < 2.6) { fwd = -1; btn = Btn.CROUCH; }
  else if (t < SCRIPT_MS / 1000) { fwd = 1; str = -1; }
  return { fwd, str, yaw: baseYaw + 0.6 * Math.sin(t * 1.7), pitch: 0.1 * Math.sin(t), btn };
}

/**
 * Tramos con `rt` anómalo para comprobar que no afectan a nada observable: muy antiguo (0), futuro lejano y
 * antiguo pero dentro del límite. `rt` solo lo usa el servidor para rebobinar a los demás jugadores en disparos.
 */
function rtFor(i: number, serverNow: number): number {
  const t = i / 60;
  if (t >= 1.0 && t < 1.4) return 0;
  if (t >= 2.0 && t < 2.4) return serverNow + 1e9;
  if (t >= 2.6 && t < 3.0) return serverNow - MAX_LAG_COMP_MS * 3;
  return serverNow - INTERP_DELAY_MS;
}

interface Env {
  rtt: number;
  srv: NodeServerHandle;
  net: NetemHandle;
  simRef: { sim: MatchSim | null };
  roomCode: string;
  host: TestClient;
  probe: Probe;
  start: { seed: number; rules: RulesConfig; modeId: string };
  cleanup(): Promise<void>;
}

/** Servidor + proxy + sala de entrenamiento con `bots` bots, partida iniciada y primer snapshot con el jugador vivo. */
async function setupMatch(rtt: number, seed: number, bots = 1): Promise<Env> {
  const simRef: { sim: MatchSim | null } = { sim: null };
  const srv = await startTestServer({
    loadMap,
    createMatchSim: (cfg) => {
      const sim = createMatchSim(cfg) as MatchSim;
      simRef.sim = sim;
      return sim;
    },
  });
  const net = await startNetem(srv.port, { rttMs: rtt, jitterMs: jitterFor(rtt), seed });
  const clients: TestClient[] = [];
  const cleanup = async (): Promise<void> => {
    for (const c of clients) c.terminate();
    await net.close();
    await srv.close();
  };
  try {
    const room = await createRoom(srv);
    const host = await joinVia(net, room.code, 'Alpha', { adminToken: room.adminToken });
    clients.push(host);
    const probe = new Probe(host);
    probe.startPinging();
    host.send({
      t: 'host',
      action: { a: 'settings', settings: { mapId: 'foundry', modeId: 'training', rules: { botCount: 0, timeLimitSec: 0, maxHealth: 1000, botDifficulty: 'recruit' } } },
    });
    for (let i = 0; i < bots; i++) host.send({ t: 'host', action: { a: 'add_bot', difficulty: 'recruit' } });
    await host.waitFor((m) => {
      if (m.t !== 'lobby') return false;
      const r = m.room as { settings: { mapId: string; modeId: string; rules: { maxHealth: number } }; players: unknown[] };
      return r.settings.mapId === 'foundry' && r.settings.modeId === 'training' && r.settings.rules.maxHealth === 1000 && r.players.length === 1 + bots;
    }, 8000);
    host.send({ t: 'host', action: { a: 'start' } });
    const start = await host.waitType('start', 20_000);
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && !host.snapshots[host.snapshots.length - 1]?.self?.alive) await sleep(20);
    if (!host.snapshots[host.snapshots.length - 1]?.self?.alive) throw new Error('player never alive');
    return { rtt, srv, net, simRef, roomCode: room.code, host, probe, start: start as unknown as Env['start'], cleanup };
  } catch (e) {
    await cleanup();
    throw e;
  }
}

/** Predicción local con las funciones compartidas, idéntica a la del cliente (`stepPlayerCore` por cada InputCmd). */
class Prediction {
  readonly move: MoveState;
  readonly weapon: WeaponRuntime;
  readonly inputs: PlayerStepInputs;
  readonly world: CollisionWorld;
  readonly scratch = createPlayerStepScratch();
  /** seq → posición predicha tras aplicar ese comando. */
  readonly posAt = new Map<number, { x: number; y: number; z: number }>();
  nextSeq: number;
  weaponsMatch: boolean;

  constructor(env: Env, mapBoxes: ConstructorParameters<typeof CollisionWorld>[0], first: NonNullable<TestClient['snapshots'][number]>, speedMult = 1) {
    const self = first.self!;
    const rules = { ...env.start.rules, speedMult: env.start.rules.speedMult * speedMult };
    const lo = resolveLoadout(DEFAULT_CLASSES[0]!, env.start.rules, env.start.modeId as never, 10, 0);
    this.weaponsMatch = lo.weaponIds[0] === self.weapons[0] && lo.weaponIds[1] === self.weapons[1];
    this.inputs = {
      stats: lo.stats,
      defs: lo.defs,
      perks: lo.perks,
      rules,
      stunned: false,
      boosted: false,
      alive: true,
      frozen: false,
      seed: weaponSeedFor(env.start.seed, env.host.you),
    };
    this.move = structuredClone(self.move);
    this.weapon = structuredClone(self.weapon);
    this.world = new CollisionWorld(mapBoxes);
    this.nextSeq = Math.max(1, first.ack + 1);
  }

  step(cmd: InputCmd): void {
    const c = sanitizeInput(cmd);
    stepPlayerCore(this.move, this.weapon, c, this.inputs, this.world, this.scratch);
    this.posAt.set(c.seq, { x: this.move.pos.x, y: this.move.pos.y, z: this.move.pos.z });
  }
}

/** Bucle de envío a 60 cmds/s en mensajes de 2 (≈ 30 Hz), guionizado y con predicción local. */
class Driver {
  lastSeq = 0;
  private running = true;
  private loop: Promise<void>;
  private i = 0;

  constructor(
    private readonly env: Env,
    private readonly pred: Prediction,
    private readonly client: TestClient,
    private readonly probe: Probe,
    private readonly baseYaw: number,
    private readonly mode: 'script' | 'idle' | 'walk',
  ) {
    this.loop = this.run();
  }

  private mk(): InputCmd {
    const i = this.i++;
    const now = this.probe.clock.ready ? this.probe.clock.serverNow(wall()) : Date.now();
    let body: Omit<InputCmd, 'seq' | 'rt'>;
    if (this.mode === 'script' && i / 60 < SCRIPT_MS / 1000) body = scriptedCmd(i, this.baseYaw);
    else if (this.mode === 'walk') body = { fwd: 1, str: 0, yaw: this.baseYaw + 0.4 * Math.sin(i / 45), pitch: 0, btn: 0 };
    else body = { fwd: 0, str: 0, yaw: this.baseYaw, pitch: 0, btn: 0 };
    const rt = this.mode === 'script' ? rtFor(i, now) : now - INTERP_DELAY_MS;
    const cmd: InputCmd = { seq: this.pred.nextSeq++, ...body, rt };
    this.pred.step({ ...cmd });
    this.lastSeq = cmd.seq;
    return cmd;
  }

  private async run(): Promise<void> {
    const t0 = performance.now();
    let sent = 0;
    while (this.running) {
      const el = performance.now() - t0;
      const due = Math.floor((el * 60) / 1000);
      while (sent < due && this.running) {
        const cmds: InputCmd[] = [];
        while (sent < due && cmds.length < 2) {
          cmds.push(this.mk());
          sent++;
        }
        const at = performance.now();
        for (const c of cmds) this.probe.sentAt.set(c.seq, at);
        this.client.send({ t: 'in', cmds });
      }
      await sleep(8);
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.loop;
  }
}

function pctl(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
}

// ------------------------------------------------------------------------------------------------ escenarios

interface CaseResult {
  rtt: number;
  jitter: number;
  yourId: number;
  desynced: boolean;
  errMsgs: number;
  closed: number | null;
  snapshots: number;
  rateHz: number;
  gapMaxMs: number;
  gapP95Ms: number;
  ticksIncreasing: boolean;
  clockRtt: number;
  clockMin: number;
  clockOffset: number;
  clockSamples: number;
  ackMonotonic: boolean;
  ackAdvance: number;
  sent: number;
  finalAck: number;
  lagMeanMs: number;
  lagMinMs: number;
  lagP95Ms: number;
  predMax: number;
  predMean: number;
  predN: number;
  predAllAlive: boolean;
  weaponsMatch: boolean;
  startMapId: string;
}

async function runMatrixCase(rtt: number): Promise<CaseResult> {
  const env = await setupMatch(rtt, 1000 + rtt);
  try {
    const { host, probe } = env;
    const map = await mapPromise;
    const first = host.snapshots[host.snapshots.length - 1]!;
    const pred = new Prediction(env, map.boxes, first);
    const driver = new Driver(env, pred, host, probe, first.self!.move.yaw, 'script');
    const tStart = performance.now();
    await sleep(MEASURE_MS);
    await driver.stop();
    // dejar que se confirmen los últimos comandos
    const settle = Date.now() + rtt + 1500;
    while (Date.now() < settle && (host.snapshots[host.snapshots.length - 1]?.ack ?? 0) < driver.lastSeq) await sleep(20);
    probe.stopPinging();

    // ---- snapshots
    const arr = probe.arrivals;
    const win = arr.filter((a) => a.t >= tStart + WARMUP_MS);
    const winDur = (win[win.length - 1]!.t - win[0]!.t) / 1000;
    const gaps: number[] = [];
    for (let i = 1; i < win.length; i++) gaps.push(win[i]!.t - win[i - 1]!.t);
    const sortedGaps = [...gaps].sort((a, b) => a - b);

    // ---- acks y lag de ack
    let ackMonotonic = true;
    for (let i = 1; i < arr.length; i++) if (arr[i]!.ack < arr[i - 1]!.ack) ackMonotonic = false;
    const lags: number[] = [];
    for (const a of arr) {
      const s = probe.sentAt.get(a.ack);
      if (s !== undefined) lags.push(a.t - s);
    }
    const sortedLags = [...lags].sort((a, b) => a - b);

    // ---- paridad de predicción: posición predicha en `ack` vs self.move.pos autoritativa
    let predMax = 0;
    let predSum = 0;
    let predN = 0;
    let allAlive = true;
    for (const s of host.snapshots) {
      if (!s.self) continue;
      if (!s.self.alive) allAlive = false;
      const p = pred.posAt.get(s.ack);
      if (!p) continue;
      const e = Math.hypot(p.x - s.self.move.pos.x, p.y - s.self.move.pos.y, p.z - s.self.move.pos.z);
      predMax = Math.max(predMax, e);
      predSum += e;
      predN++;
    }

    return {
      rtt,
      jitter: jitterFor(rtt),
      yourId: host.you,
      desynced: host.decoder.desynced,
      errMsgs: host.of('err').length,
      closed: host.closeCode,
      snapshots: win.length,
      rateHz: (win.length - 1) / winDur,
      gapMaxMs: sortedGaps[sortedGaps.length - 1]!,
      gapP95Ms: pctl(sortedGaps, 0.95),
      ticksIncreasing: arr.every((a, i) => i === 0 || a.k > arr[i - 1]!.k),
      clockRtt: probe.clock.rtt,
      clockMin: probe.clock.minRtt,
      clockOffset: probe.clock.rawOffset,
      clockSamples: probe.clock.sampleCount,
      ackMonotonic,
      ackAdvance: (host.snapshots[host.snapshots.length - 1]?.ack ?? 0) - first.ack,
      sent: driver.lastSeq - first.ack,
      finalAck: host.snapshots[host.snapshots.length - 1]?.ack ?? 0,
      lagMeanMs: lags.reduce((a, b) => a + b, 0) / Math.max(1, lags.length),
      lagMinMs: sortedLags[0] ?? NaN,
      lagP95Ms: pctl(sortedLags, 0.95),
      predMax,
      predMean: predSum / Math.max(1, predN),
      predN,
      predAllAlive: allAlive,
      weaponsMatch: pred.weaponsMatch,
      startMapId: (host.of('start')[0] as unknown as { mapId: string }).mapId,
    };
  } finally {
    await env.cleanup();
  }
}

interface StallResult {
  rtt: number;
  stallMs: number;
  gapMaxMs: number;
  arrivalsDuringStall: number;
  resumedAtMs: number;
  catchUpMs: number;
  rateAfterHz: number;
  ticksIncreasing: boolean;
  desynced: boolean;
  closed: number | null;
  errMsgs: number;
  lagAfterMs: number;
  /** Mayor salto de `ack` entre dos snapshots consecutivos tras el paro (normal: ~2 por snapshot). */
  ackJumpMax: number;
  sentDuringStall: number;
  /** Error de predicción en bucle abierto justo tras el paro (m): el servidor avanzó en vacío mientras el cliente predecía. */
  postStallErrMax: number;
}

async function runStallCase(rtt: number, stallMs: number): Promise<StallResult> {
  const env = await setupMatch(rtt, 5000 + rtt);
  try {
    const { host, probe, net } = env;
    const map = await mapPromise;
    const first = host.snapshots[host.snapshots.length - 1]!;
    const pred = new Prediction(env, map.boxes, first);
    const driver = new Driver(env, pred, host, probe, first.self!.move.yaw, 'walk');
    await sleep(1500);
    const seqBefore = driver.lastSeq;
    const tPause = performance.now();
    await net.pause(stallMs);
    const tEnd = performance.now();
    const sentDuringStall = driver.lastSeq - seqBefore;
    // Catch-up: el cliente sigue enviando; "al día" = ack a menos de (rtt+120 ms) de lo enviado.
    const inSync = (): boolean => {
      const ack = host.snapshots[host.snapshots.length - 1]?.ack ?? 0;
      return (driver.lastSeq - ack) * SIM_MS <= rtt + 150;
    };
    const limit = performance.now() + 4000;
    let catchUpMs = -1;
    while (performance.now() < limit) {
      if (probe.arrivals.some((a) => a.t > tEnd) && inSync()) {
        catchUpMs = performance.now() - tEnd;
        break;
      }
      await sleep(10);
    }
    await sleep(2000);
    const tAfter = tEnd + 800;
    const after = probe.arrivals.filter((a) => a.t >= tAfter);
    const rateAfter = (after.length - 1) / ((after[after.length - 1]!.t - after[0]!.t) / 1000);
    await driver.stop();
    probe.stopPinging();
    // huecos entre llegadas desde el paro
    const arr = probe.arrivals.filter((a) => a.t >= tPause - 100);
    let gapMax = 0;
    for (let i = 1; i < arr.length; i++) gapMax = Math.max(gapMax, arr[i]!.t - arr[i - 1]!.t);
    const during = probe.arrivals.filter((a) => a.t > tPause + rtt && a.t < tEnd - 15).length;
    const resumedAt = (probe.arrivals.find((a) => a.t >= tEnd - 15)?.t ?? NaN) - tEnd;
    let ackJumpMax = 0;
    for (let i = 1; i < probe.arrivals.length; i++) if (probe.arrivals[i]!.t >= tEnd - 15) ackJumpMax = Math.max(ackJumpMax, probe.arrivals[i]!.ack - probe.arrivals[i - 1]!.ack);
    let postStallErrMax = 0;
    const tEndWall = tEnd;
    host.snapshots.forEach((sn, i) => {
      const at = probe.arrivals[i + 0];
      const p = pred.posAt.get(sn.ack);
      if (at && at.t >= tEndWall && p && sn.self) postStallErrMax = Math.max(postStallErrMax, Math.hypot(p.x - sn.self.move.pos.x, p.y - sn.self.move.pos.y, p.z - sn.self.move.pos.z));
    });
    const lagAfter = (() => {
      const a = probe.arrivals[probe.arrivals.length - 1]!;
      const s = probe.sentAt.get(a.ack);
      return s === undefined ? NaN : a.t - s;
    })();
    return {
      rtt,
      stallMs,
      gapMaxMs: gapMax,
      arrivalsDuringStall: during,
      resumedAtMs: resumedAt,
      catchUpMs,
      rateAfterHz: rateAfter,
      ticksIncreasing: probe.arrivals.every((a, i) => i === 0 || a.k > probe.arrivals[i - 1]!.k),
      desynced: host.decoder.desynced,
      closed: host.closeCode,
      errMsgs: host.of('err').length,
      lagAfterMs: lagAfter,
      ackJumpMax,
      sentDuringStall,
      postStallErrMax,
    };
  } finally {
    await env.cleanup();
  }
}

interface ReconnectResult {
  oldId: number;
  newId: number;
  resumed: boolean;
  tokenChanged: boolean;
  closeCode: number | null;
  marked: boolean;
  teamBefore: number;
  teamAfter: number;
  welcomeTeam: number | undefined;
  scoreBefore: number;
  scoreAfter: number;
  sbScoreAfter: number | null;
  tickAtCut: number;
  tickAfter: number;
  firstSnapFull: boolean;
  selfIdAfter: number | undefined;
  aliveAfter: boolean | undefined;
  desyncedAfter: boolean;
  ackAdvancedAfter: number;
  matchEnded: boolean;
  staleResumed: boolean | null;
  staleSameId: boolean | null;
  staleCode: number | null;
  staleErr: string | null;
  originalStillOpen: boolean;
  originalStillGetsSnapshots: boolean;
  tokenAfterReconnectUsable: boolean;
  resumeMsgTypes: string;
  sbAfterResume: boolean;
}

async function runReconnectCase(rtt: number): Promise<ReconnectResult> {
  const env = await setupMatch(rtt, 9000 + rtt);
  const extra: TestClient[] = [];
  try {
    const { host, probe, net, simRef } = env;
    const map = await mapPromise;
    const first = host.snapshots[host.snapshots.length - 1]!;
    const pred = new Prediction(env, map.boxes, first);
    const driver = new Driver(env, pred, host, probe, first.self!.move.yaw, 'walk');
    await sleep(1200);
    const sim = simRef.sim!;
    const you = host.you;
    awardScore(sim.g, sim.g.players.get(you)!, 300, 'test');
    // la puntuación llega por `sb` (≤ 1 Hz)
    await host.waitFor((m) => m.t === 'sb' && (m.rows as Array<{ id: number; score: number }>).some((r) => r.id === you && r.score >= 300), 4000);
    const scoreBefore = sim.g.players.get(you)!.stats.score;
    const teamBefore = sim.g.players.get(you)!.team;
    await driver.stop();
    probe.stopPinging();
    const token = host.reconnectToken;
    const tickAtCut = sim.g.tick;

    net.cut();
    const closeCode = await host.waitClose(3000);
    // el servidor detecta el corte y reserva la plaza
    let marked = false;
    for (let i = 0; i < 100 && !marked; i++) {
      marked = sim.g.players.get(you)!.connected === false;
      if (!marked) await sleep(20);
    }
    await sleep(400); // la partida sigue sin el jugador

    const c2 = await joinVia(net, env.roomCode, 'Alpha', { reconnectToken: token });
    extra.push(c2);
    const probe2 = new Probe(c2);
    probe2.startPinging();
    const w = c2.last('welcome')!;
    const wRoom = (w as unknown as { room: { players: Array<{ id: number; team: number }> } }).room;
    await c2.waitType('s', 6000);
    const resumeMsgTypes = c2.msgs.slice(0, c2.msgs.findIndex((m) => m.t === 's') + 1).map((m) => m.t).join(',');
    const s0 = c2.snapshots[0];
    // primer snapshot tras reconectar → driver nuevo con predicción desde el estado autoritativo
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && !c2.snapshots[c2.snapshots.length - 1]?.self?.alive) await sleep(20);
    const snapA = c2.snapshots[c2.snapshots.length - 1]!;
    const pred2 = new Prediction({ ...env, host: c2 }, map.boxes, snapA);
    const driver2 = new Driver({ ...env, host: c2 }, pred2, c2, probe2, snapA.self!.move.yaw, 'walk');
    await sleep(1500);
    await driver2.stop();
    await sleep(rtt + 300);
    const sbRow = c2.of('sb').flatMap((m) => (m as unknown as { rows: Array<{ id: number; score: number }> }).rows).filter((r) => r.id === you).pop();
    const last2 = c2.snapshots[c2.snapshots.length - 1]!;
    const sbAfterResume = c2.of('sb').length > 0;

    // ---- token antiguo (ya consumido por la reconexión) → no debe resucitar ni expulsar al jugador
    const staleTok = token;
    const c3 = await joinVia(net, env.roomCode, 'Alpha', { reconnectToken: staleTok });
    extra.push(c3);
    const w3 = c3.last('welcome');
    const e3 = c3.last('err');
    await sleep(300);
    const nSnapBefore = c2.snapshots.length;
    await sleep(300);
    const fresh = c2.reconnectToken;
    probe2.stopPinging();

    return {
      oldId: you,
      newId: c2.you,
      resumed: (w as unknown as { resumed: boolean }).resumed,
      tokenChanged: c2.reconnectToken !== token,
      closeCode,
      marked,
      teamBefore,
      teamAfter: sim.g.players.get(you)!.team,
      welcomeTeam: wRoom.players.find((p) => p.id === you)?.team,
      scoreBefore,
      scoreAfter: sim.g.players.get(you)!.stats.score,
      sbScoreAfter: sbRow ? sbRow.score : null,
      tickAtCut,
      tickAfter: last2.tick,
      firstSnapFull: !!s0 && s0.self !== null,
      selfIdAfter: last2.self?.id,
      aliveAfter: last2.self?.alive,
      desyncedAfter: c2.decoder.desynced,
      ackAdvancedAfter: last2.ack - snapA.ack,
      matchEnded: sim.g.ended,
      staleResumed: w3 ? (w3 as unknown as { resumed: boolean }).resumed : null,
      staleSameId: w3 ? w3.you === you : null,
      staleCode: c3.closeCode,
      staleErr: e3 ? String((e3 as unknown as { code: string }).code) : null,
      originalStillOpen: c2.closeCode === null,
      originalStillGetsSnapshots: c2.snapshots.length > nSnapBefore,
      tokenAfterReconnectUsable: fresh.length > 0 && fresh !== token,
      resumeMsgTypes,
      sbAfterResume,
    };
  } finally {
    for (const c of extra) c.terminate();
    await env.cleanup();
  }
}

// ------------------------------------------------------------------------------------------------ ejecución

const sequential = process.env.NETEM_SEQUENTIAL === '1';
const noop = (): void => undefined;
let chain: Promise<unknown> = Promise.resolve();
/** Lanza un escenario (a la vez con los demás, o encadenado si `NETEM_SEQUENTIAL=1`). Nunca produce rechazo no tratado. */
function launch<T>(fn: () => Promise<T>): Promise<T> {
  const p = sequential ? chain.then(fn, fn) : fn();
  chain = p.catch(noop);
  p.catch(noop);
  return p;
}

const matrix = new Map<number, Promise<CaseResult>>();
let stall!: Promise<StallResult>;
let reconnect!: Promise<ReconnectResult>;

beforeAll(() => {
  for (const rtt of RTTS) matrix.set(rtt, launch(() => runMatrixCase(rtt)));
  stall = launch(() => runStallCase(80, 2000));
  reconnect = launch(() => runReconnectCase(80));
});
afterAll(async () => {
  await Promise.allSettled([...matrix.values(), stall, reconnect]);
});

const fmt = (n: number, d = 1): string => (Number.isFinite(n) ? n.toFixed(d) : String(n));

describe('condiciones de red: partida real (FOUNDRY, training, 1 bot) a través de netem', () => {
  describe.each(RTTS)('RTT %i ms (jitter ±20 %)', (rtt) => {
    const get = (): Promise<CaseResult> => matrix.get(rtt)!;

    it('la partida arranca en FOUNDRY y los snapshots llegan a ~30/s sin desincronizaciones', async () => {
      const r = await get();
      console.log(`[netem rtt=${rtt}] snapshots=${r.snapshots} rate=${fmt(r.rateHz)}Hz gapMax=${fmt(r.gapMaxMs)}ms gapP95=${fmt(r.gapP95Ms)}ms`);
      expect(r.startMapId).toBe('foundry');
      expect(r.closed).toBeNull();
      expect(r.errMsgs).toBe(0);
      expect(r.desynced).toBe(false);
      expect(r.ticksIncreasing).toBe(true);
      expect(r.rateHz).toBeGreaterThan(28);
      expect(r.rateHz).toBeLessThan(32);
      // un hueco entre llegadas = 33 ms ± (diferencia de jitter) + holgura de planificador
      expect(r.gapMaxMs).toBeLessThan(33 + r.jitter + 50);
    }, 90_000);

    it('ClockSync mide un RTT cercano al configurado (jitter incluido)', async () => {
      const r = await get();
      console.log(`[netem rtt=${rtt}] clock rtt=${fmt(r.clockRtt)} min=${fmt(r.clockMin)} offset=${fmt(r.clockOffset)} n=${r.clockSamples}`);
      expect(r.clockSamples).toBeGreaterThanOrEqual(10);
      // Mediana de 16 muestras de RTT = rtt + (u1+u2), con u en ±jitter/2 (media 0). Se añaden ≈ +1..3 ms de proxy/servidor
      // y un sesgo positivo por el orden forzado (cabeza de línea). Ver docs/NETWORKING.md.
      const tolLow = Math.max(6, 0.08 * rtt);
      const tolHigh = Math.max(15, 0.12 * rtt);
      expect(r.clockRtt).toBeGreaterThan(rtt - tolLow);
      expect(r.clockRtt).toBeLessThan(rtt + tolHigh);
      // ningún RTT puede ser menor que el mínimo físico rtt - jitter
      expect(r.clockMin).toBeGreaterThan(rtt - r.jitter - 2);
      // Mismo reloj en ambos lados → el offset real es 0. Una muestra puede errar hasta (u1-u2)/2 = jitter/2 por la asimetría
      // del jitter, más unos ms de planificación con el equipo cargado. Un fallo real (no restar rtt/2) daría rtt/2, muy por encima.
      expect(Math.abs(r.clockOffset)).toBeLessThan(r.jitter / 2 + 5);
    }, 90_000);

    it('los acks de input avanzan y su retardo es coherente con el RTT', async () => {
      const r = await get();
      console.log(`[netem rtt=${rtt}] ack advance=${r.ackAdvance} sent=${r.sent} finalAck=${r.finalAck} lag mean=${fmt(r.lagMeanMs)} min=${fmt(r.lagMinMs)} p95=${fmt(r.lagP95Ms)}ms`);
      expect(r.ackMonotonic).toBe(true);
      expect(r.ackAdvance).toBeGreaterThanOrEqual(Math.floor(0.98 * r.sent)); // el servidor procesa (casi) todo lo enviado
      // Edad del input confirmado = RTT + espera hasta el siguiente snapshot (0..33 ms) + paso de sim (0..17 ms) + lote de 2 (0..17 ms)
      expect(r.lagMinMs).toBeGreaterThan(rtt - r.jitter - 2);
      expect(r.lagMeanMs).toBeGreaterThan(rtt);
      expect(r.lagMeanMs).toBeLessThan(rtt + 50);
      expect(r.lagP95Ms).toBeLessThan(rtt + r.jitter + 70);
    }, 90_000);

    it('predicción en cliente: la posición predicha en `ack` coincide con la autoritativa', async () => {
      const r = await get();
      console.log(`[netem rtt=${rtt}] prediction n=${r.predN} max=${r.predMax.toExponential(2)}m mean=${r.predMean.toExponential(2)}m`);
      expect(r.weaponsMatch).toBe(true); // el predictor usa el mismo arma que el servidor
      expect(r.predAllAlive).toBe(true); // sin muertes/reapariciones (movimiento externo)
      expect(r.predN).toBeGreaterThan(100);
      expect(r.predMax).toBeLessThan(1e-3);
    }, 90_000);

    it('`rt` anómalo (0, futuro lejano, > MAX_LAG_COMP_MS) no altera movimiento, acks ni conexión', async () => {
      const r = await get();
      // La compensación de lag solo es observable desde fuera acertando disparos a un enemigo en movimiento (no determinista
      // con bots). Lo observable es que un `rt` fuera de rango no rompe nada: mismo resultado de movimiento (paridad),
      // sin `err` ni cierre, y todo el input procesado. El recorte en sí está fijado a nivel de función (ver abajo).
      expect(r.closed).toBeNull();
      expect(r.errMsgs).toBe(0);
      expect(r.predMax).toBeLessThan(1e-3);
      expect(rewindTime(10_000, 0)).toBe(10_000 - MAX_LAG_COMP_MS);
      expect(rewindTime(10_000, 1e12)).toBe(10_000);
    }, 90_000);
  });

  describe('interrupciones a 80 ms de RTT', () => {
    it('parón de 2 s: el tráfico se reanuda y el cliente se pone al día sin desincronizarse', async () => {
      const r = await stall;
      console.log(`[netem stall] ${JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 10) / 10 : v])))}`);
      expect(r.gapMaxMs).toBeGreaterThan(r.stallMs - 150); // el parón fue real
      expect(r.arrivalsDuringStall).toBe(0);
      expect(r.closed).toBeNull();
      expect(r.errMsgs).toBe(0);
      expect(r.desynced).toBe(false);
      expect(r.ticksIncreasing).toBe(true); // los snapshots retenidos salen en orden
      expect(r.catchUpMs).toBeGreaterThanOrEqual(0);
      expect(r.catchUpMs).toBeLessThan(1500);
      expect(r.rateAfterHz).toBeGreaterThan(26);
      expect(r.lagAfterMs).toBeLessThan(80 + 120);
    }, 90_000);

    it('corte (cut) a mitad de partida: reconexión con el último token → mismo jugador, equipo, partida y puntuación', async () => {
      const r = await reconnect;
      console.log(`[netem reconnect] ${JSON.stringify(r)}`);
      expect(r.closeCode).not.toBe(1000);
      expect(r.marked).toBe(true); // el servidor reservó la plaza
      expect(r.resumed).toBe(true);
      expect(r.newId).toBe(r.oldId);
      expect(r.tokenChanged).toBe(true);
      expect(r.teamAfter).toBe(r.teamBefore);
      expect(r.welcomeTeam).toBe(r.teamBefore);
      expect(r.scoreBefore).toBeGreaterThanOrEqual(300);
      expect(r.scoreAfter).toBeGreaterThanOrEqual(r.scoreBefore);
      if (r.sbScoreAfter !== null) expect(r.sbScoreAfter).toBeGreaterThanOrEqual(r.scoreBefore);
      expect(r.matchEnded).toBe(false);
      expect(r.tickAfter).toBeGreaterThan(r.tickAtCut);
      expect(r.selfIdAfter).toBe(r.oldId);
      expect(r.aliveAfter).toBe(true);
      expect(r.desyncedAfter).toBe(false);
      expect(r.ackAdvancedAfter).toBeGreaterThan(0); // el input vuelve a procesarse
    }, 90_000);

    it('token antiguo (consumido por la reconexión) no resucita al jugador ni expulsa al conectado', async () => {
      const r = await reconnect;
      // Documentado (NETWORKING.md §5: "el anterior deja de valer"; rooms.test.ts): un token desconocido se trata como unión nueva.
      expect(r.tokenAfterReconnectUsable).toBe(true);
      expect(r.staleResumed === true && r.staleSameId === true).toBe(false);
      if (r.staleResumed !== null) {
        expect(r.staleResumed).toBe(false);
        expect(r.staleSameId).toBe(false);
      } else {
        expect(r.staleErr ?? r.staleCode).not.toBeNull(); // rechazado explícitamente
      }
      expect(r.originalStillOpen).toBe(true);
      expect(r.originalStillGetsSnapshots).toBe(true);
    }, 90_000);
  });
});
