/**
 * RoomHost y RoomConnection falsos con reloj virtual (pruebas deterministas de RoomCore).
 */
import type { S2C } from '../../protocol/messages';
import type { IMatchSim, MatchConfig, MatchResult } from '../../types/game';
import type { MapDef } from '../../types/map';
import { sha256Hex } from '../sha256';
import type { LogLevel, MatchParticipant, RoomConnection, RoomHost, RoomSummary, VerifiedProfile } from '../types';
import type { XpAward } from '../../protocol/messages';
import { StubMatchSim, stubMap } from './stubMatchSim';

interface Timer {
  id: number;
  at: number;
  fn: () => void;
  every: number | null;
}

export class FakeClock {
  now = 1_000_000;
  private timers = new Map<number, Timer>();
  private nextId = 1;

  setTimeout(fn: () => void, ms: number): number {
    const id = this.nextId++;
    this.timers.set(id, { id, at: this.now + Math.max(0, ms), fn, every: null });
    return id;
  }

  setInterval(fn: () => void, ms: number): number {
    const id = this.nextId++;
    this.timers.set(id, { id, at: this.now + Math.max(1, ms), fn, every: Math.max(1, ms) });
    return id;
  }

  clear(h: unknown): void {
    this.timers.delete(h as number);
  }

  pending(): number {
    return this.timers.size;
  }

  intervals(): number {
    let n = 0;
    for (const t of this.timers.values()) if (t.every !== null) n++;
    return n;
  }

  /** Avanza el reloj ejecutando los temporizadores vencidos en orden. */
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      let next: Timer | null = null;
      for (const t of this.timers.values()) if (t.at <= end && (!next || t.at < next.at || (t.at === next.at && t.id < next.id))) next = t;
      if (!next) break;
      this.now = Math.max(this.now, next.at);
      if (next.every !== null) next.at += next.every;
      else this.timers.delete(next.id);
      next.fn();
    }
    this.now = end;
  }
}

export interface FakeHostOptions {
  createMatchSim?: (cfg: MatchConfig) => IMatchSim;
  loadMap?: (id: string) => Promise<MapDef>;
  verifyProfile?: (id: string, token: string) => Promise<VerifiedProfile | null>;
  seed?: number;
  quiet?: boolean;
}

export class FakeHost implements RoomHost {
  readonly clock = new FakeClock();
  region = 'test';
  sims: IMatchSim[] = [];
  persisted: Array<{ result: MatchResult; participants: MatchParticipant[]; xp: Record<number, XpAward> }> = [];
  summaries: RoomSummary[] = [];
  emptyCalls = 0;
  closedCalls = 0;
  stateChanges = 0;
  logs: Array<{ level: LogLevel; msg: string; data?: unknown }> = [];
  private rng: number;
  private readonly opts: FakeHostOptions;
  verifyProfile?: (id: string, token: string) => Promise<VerifiedProfile | null>;

  constructor(opts: FakeHostOptions = {}) {
    this.opts = opts;
    this.rng = opts.seed ?? 12345;
    if (opts.verifyProfile) this.verifyProfile = opts.verifyProfile;
  }

  now(): number {
    return this.clock.now;
  }
  setInterval(fn: () => void, ms: number): unknown {
    return this.clock.setInterval(fn, ms);
  }
  clearInterval(h: unknown): void {
    this.clock.clear(h);
  }
  setTimeout(fn: () => void, ms: number): unknown {
    return this.clock.setTimeout(fn, ms);
  }
  clearTimeout(h: unknown): void {
    this.clock.clear(h);
  }
  randomBytes(n: number): Uint8Array {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      this.rng = (Math.imul(this.rng, 1103515245) + 12345) >>> 0;
      out[i] = this.rng >>> 24;
    }
    return out;
  }
  async sha256(text: string): Promise<string> {
    return sha256Hex(text);
  }
  loadMap(id: string): Promise<MapDef> {
    return this.opts.loadMap ? this.opts.loadMap(id) : Promise.resolve(stubMap(id));
  }
  createMatchSim(cfg: MatchConfig): IMatchSim {
    const sim = this.opts.createMatchSim ? this.opts.createMatchSim(cfg) : new StubMatchSim(cfg);
    this.sims.push(sim);
    return sim;
  }
  persistMatch(result: MatchResult, participants: MatchParticipant[], xp: Record<number, XpAward>): void {
    this.persisted.push({ result, participants, xp });
  }
  onSummary(s: RoomSummary): void {
    this.summaries.push(s);
  }
  onEmpty(): void {
    this.emptyCalls++;
  }
  onClosed(): void {
    this.closedCalls++;
  }
  onStateChange(): void {
    this.stateChanges++;
  }
  log(level: LogLevel, msg: string, data?: unknown): void {
    this.logs.push({ level, msg, data });
  }

  get lastSim(): StubMatchSim {
    return this.sims[this.sims.length - 1] as StubMatchSim;
  }
}

export class FakeConn implements RoomConnection {
  readonly sent: S2C[] = [];
  closed: { code: number; reason: string } | null = null;
  buffered = 0;
  constructor(readonly remoteId = 'r1') {}
  send(text: string): void {
    if (this.closed) throw new Error('send on closed socket');
    this.sent.push(JSON.parse(text) as S2C);
  }
  close(code: number, reason: string): void {
    this.closed ??= { code, reason };
  }
  bufferedAmount(): number {
    return this.buffered;
  }
  of<T extends S2C['t']>(t: T): Array<Extract<S2C, { t: T }>> {
    return this.sent.filter((m) => m.t === t) as Array<Extract<S2C, { t: T }>>;
  }
  last<T extends S2C['t']>(t: T): Extract<S2C, { t: T }> | undefined {
    const all = this.of(t);
    return all[all.length - 1];
  }
  clear(): void {
    this.sent.length = 0;
  }
}

/** Deja correr las microtareas pendientes (hash asíncrono del hello). */
export async function settle(rounds = 30): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}
