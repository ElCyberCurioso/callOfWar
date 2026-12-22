/**
 * Registro global de salas (un único Durable Object con nombre "global"): reserva de códigos,
 * índice de salas públicas, contadores y límites por IP. El índice y los contadores se guardan en
 * el almacenamiento del DO (escritura agrupada cada pocos segundos); las ventanas de límite de
 * frecuencia viven en memoria (se pierden si el objeto se desaloja, lo que es aceptable).
 */
import { DurableObject } from 'cloudflare:workers';
import type { RoomSummary } from '@zf/shared/room/types';
import type { Env } from '../env';
import { cryptoRandomBytes } from '../http/util';
import { DEFAULT_LIMITS, RegistryCore } from './RegistryCore';
import type { CreateRoomResult, LookupResult, RegistryStats, RoomIndexEntry, RoomPresence } from './RegistryCore';

const FLUSH_MS = 3000;

export class RegistryDO extends DurableObject<Env> {
  private core: RegistryCore;
  private dirty = new Set<string>();
  private deleted = new Set<string>();
  private countersDirty = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const maxRooms = Number(env.MAX_ROOMS ?? DEFAULT_LIMITS.maxRooms);
    this.core = new RegistryCore(
      () => Date.now(),
      cryptoRandomBytes,
      env.REGION ?? 'cf',
      { ...DEFAULT_LIMITS, maxRooms: Number.isFinite(maxRooms) && maxRooms > 0 ? maxRooms : DEFAULT_LIMITS.maxRooms },
      {
        putRoom: (e) => this.markDirty(e.code),
        deleteRoom: (code) => {
          this.dirty.delete(code);
          this.deleted.add(code);
          this.scheduleFlush();
        },
        putCounters: () => {
          this.countersDirty = true;
          this.scheduleFlush();
        },
      },
    );
    ctx.blockConcurrencyWhile(async () => {
      const rooms = await ctx.storage.list<RoomIndexEntry>({ prefix: 'room:' });
      const counters = await ctx.storage.get<Record<string, number>>('counters');
      this.core.load([...rooms.values()], counters ?? undefined);
    });
  }

  async createRoom(ipKey: string): Promise<CreateRoomResult> {
    const r = this.core.createRoom(ipKey);
    if (r.ok) await this.flush(); // el código reservado debe sobrevivir a un desalojo
    return r;
  }

  async lookup(code: string, ipKey: string): Promise<LookupResult> {
    return this.core.lookup(code, ipKey);
  }

  async listPublic(limit: number): Promise<RoomSummary[]> {
    return this.core.listPublic(limit);
  }

  async update(code: string, summary: RoomSummary, extra?: { messages?: number; matchEnded?: boolean }): Promise<void> {
    this.core.update(code, summary, extra);
  }

  async remove(code: string): Promise<void> {
    this.core.remove(code);
  }

  async rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
    return this.core.hit(key, limit, windowMs);
  }

  async presence(profileIds: string[]): Promise<Record<string, RoomPresence>> {
    return this.core.presence(profileIds);
  }

  async exists(code: string): Promise<boolean> {
    return this.core.exists(code);
  }

  async stats(): Promise<RegistryStats> {
    return this.core.stats();
  }

  private markDirty(code: string): void {
    this.deleted.delete(code);
    this.dirty.add(code);
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.ctx.waitUntil(this.flush());
    }, FLUSH_MS);
  }

  private async flush(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const puts: Record<string, RoomIndexEntry> = {};
    for (const code of this.dirty) {
      const e = this.core.rooms.get(code);
      if (e) puts[`room:${code}`] = e;
    }
    const dels = [...this.deleted].map((c) => `room:${c}`);
    this.dirty.clear();
    this.deleted.clear();
    // La API KV admite como máximo 128 claves por llamada.
    const entries = Object.entries(puts);
    for (let i = 0; i < entries.length; i += 128) await this.ctx.storage.put(Object.fromEntries(entries.slice(i, i + 128)));
    for (let i = 0; i < dels.length; i += 128) await this.ctx.storage.delete(dels.slice(i, i + 128));
    if (this.countersDirty) {
      this.countersDirty = false;
      await this.ctx.storage.put('counters', { ...this.core.counters });
    }
  }
}
