/**
 * Servidor Node.js alternativo (desarrollo local, VPS, pruebas de integración y carga).
 * Reutiliza RoomCore, la API HTTP común y el registro; persistencia en memoria con volcado
 * opcional a un fichero JSON.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname } from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { RawData, WebSocket } from 'ws';
import { DEFAULT_TICK_HZ, EMPTY_ROOM_TTL_MS, MAX_MESSAGE_BYTES } from '@zf/shared/constants/index';
import { CloseCode } from '@zf/shared/protocol/messages';
import { normalizeRoomCode } from '@zf/shared/protocol/sanitize';
import { RoomCore } from '@zf/shared/room/RoomCore';
import type { LogLevel, RoomConnection, RoomMetrics } from '@zf/shared/room/types';
import type { IMatchSim, MatchConfig } from '@zf/shared/types/game';
import type { MapDef } from '@zf/shared/types/map';
import { SIM_IMPL } from '../game/simFactory';
import { handleApi } from '../http/api';
import type { ApiDeps, RoomInitParams } from '../http/api';
import { cryptoRandomBytes, ipKey, originAllowed } from '../http/util';
import { MemoryPersistence } from '../persistence/MemoryPersistence';
import type { MemorySnapshot } from '../persistence/MemoryPersistence';
import type { Persistence } from '../persistence/Persistence';
import { DEFAULT_LIMITS, RegistryCore } from '../registry/RegistryCore';
import type { RegistryLimits } from '../registry/RegistryCore';
import { createServerRoomHost } from '../rooms/roomHost';

export interface NodeServerOptions {
  port?: number;
  /** Interfaz de escucha (por defecto 0.0.0.0). */
  host?: string;
  allowedOrigins?: string[];
  /** Fichero JSON de persistencia (null/undefined = solo memoria). */
  dataFile?: string | null;
  tickHz?: number;
  region?: string;
  maxRooms?: number;
  /** % de XP extra del modo destacado de la semana (por defecto 25). */
  eventXpPct?: number;
  limits?: Partial<RegistryLimits>;
  /** Sal para el hash de IPs (aleatoria por defecto). */
  ipSalt?: string;
  /** Confiar en X-Forwarded-For (detrás de un proxy inverso). */
  trustProxy?: boolean;
  publicWsBase?: string | null;
  logLevel?: LogLevel;
  /** Compresión permessage-deflate (más CPU, ~3-4x menos bytes). */
  compression?: boolean;
  /** Persistencia personalizada (pruebas). */
  persistence?: Persistence;
  createMatchSim?: (cfg: MatchConfig) => IMatchSim;
  loadMap?: (id: string) => Promise<MapDef>;
  /** TTL de sala vacía (pruebas). */
  emptyRoomTtlMs?: number;
}

export interface NodeServerHandle {
  url: string;
  wsBase: string;
  port: number;
  rooms: Map<string, RoomCore>;
  registry: RegistryCore;
  persistence: Persistence;
  metrics(): NodeMetrics;
  close(): Promise<void>;
}

export interface NodeMetrics {
  region: string;
  sim: string;
  uptimeSec: number;
  rooms: number;
  connections: number;
  memoryMB: number;
  tick: { avgMs: number; p95Ms: number; maxMs: number };
  totals: { bytesOut: number; msgsOut: number; msgsIn: number; snapshotsSent: number; snapshotsDropped: number; avgSnapshotBytes: number };
  perRoom: Array<RoomMetrics & { code: string }>;
}

const HEARTBEAT_MS = 30_000;

function headersFrom(req: IncomingMessage): Headers {
  const h = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) for (const x of v) h.append(k, x);
    else h.set(k, v);
  }
  return h;
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function startNodeServer(opts: NodeServerOptions = {}): Promise<NodeServerHandle> {
  const region = opts.region ?? 'local';
  const allowedOrigins = opts.allowedOrigins ?? ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];
  const ipSalt = opts.ipSalt ?? Buffer.from(cryptoRandomBytes(16)).toString('hex');
  const tickHz = opts.tickHz ?? DEFAULT_TICK_HZ;
  const emptyTtl = opts.emptyRoomTtlMs ?? EMPTY_ROOM_TTL_MS;
  const startedAt = Date.now();

  // ---------------------------------------------------------------- persistencia
  let persistence: Persistence;
  let flushData: (() => void) | null = null;
  if (opts.persistence) persistence = opts.persistence;
  else {
    let snap: MemorySnapshot | null = null;
    if (opts.dataFile && existsSync(opts.dataFile)) {
      try {
        snap = JSON.parse(readFileSync(opts.dataFile, 'utf8')) as MemorySnapshot;
      } catch (err) {
        console.error(`[node] could not read ${opts.dataFile}:`, err);
      }
    }
    const mem = MemoryPersistence.fromSnapshot(snap);
    if (opts.dataFile) {
      const file = opts.dataFile;
      let timer: NodeJS.Timeout | null = null;
      flushData = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        try {
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(`${file}.tmp`, JSON.stringify(mem.snapshot()));
          renameSync(`${file}.tmp`, file);
        } catch (err) {
          console.error('[node] persist failed', err);
        }
      };
      mem.onChange = () => {
        if (!timer) timer = setTimeout(() => flushData?.(), 1000);
      };
    }
    persistence = mem;
  }

  const registry = new RegistryCore(() => Date.now(), cryptoRandomBytes, region, {
    ...DEFAULT_LIMITS,
    ...(opts.maxRooms !== undefined ? { maxRooms: opts.maxRooms } : {}),
    ...opts.limits,
  });
  const registryApi = registry.asApi();
  const rooms = new Map<string, RoomCore>();
  const expiryTimers = new Map<string, NodeJS.Timeout>();

  const dropRoom = (code: string) => {
    const t = expiryTimers.get(code);
    if (t) clearTimeout(t);
    expiryTimers.delete(code);
    rooms.get(code)?.shutdown();
    rooms.delete(code);
    registry.remove(code);
  };

  const scheduleExpiry = (code: string) => {
    const prev = expiryTimers.get(code);
    if (prev) clearTimeout(prev);
    expiryTimers.set(
      code,
      setTimeout(() => {
        expiryTimers.delete(code);
        const core = rooms.get(code);
        if (!core) return;
        if (core.isEmpty()) {
          core.close('expired');
          dropRoom(code);
        }
      }, emptyTtl),
    );
  };

  const initRoom = async (p: RoomInitParams) => {
    const code = p.code;
    const host = createServerRoomHost({
      code,
      region,
      persistence,
      createMatchSim: opts.createMatchSim,
      loadMap: opts.loadMap,
      logLevel: opts.logLevel ?? 'warn',
      preciseTimers: true,
      onSummary: (s) => registry.update(code, s),
      onEmpty: () => scheduleExpiry(code),
      onClosed: () => setTimeout(() => dropRoom(code), 0),
      onMatchEnded: () => {
        registry.counters.matchesPlayed++;
      },
    });
    const core = new RoomCore(code, host, {
      adminTokenHash: p.adminTokenHash,
      tickHz,
      tournament: p.tournament,
      eventXpPct: opts.eventXpPct,
    });
    rooms.set(code, core);
    await core.configure({ name: p.name, isPublic: p.isPublic, password: p.password ?? null, settings: p.settings });
    scheduleExpiry(code); // nadie ha entrado aún
    return core.getSummary();
  };

  const collectMetrics = (): NodeMetrics => {
    const perRoom: NodeMetrics['perRoom'] = [];
    let wsum = 0;
    let wn = 0;
    let p95 = 0;
    let max = 0;
    const totals = { bytesOut: 0, msgsOut: 0, msgsIn: 0, snapshotsSent: 0, snapshotsDropped: 0, avgSnapshotBytes: 0 };
    let snapBytes = 0;
    let connections = 0;
    for (const [code, core] of rooms) {
      const m = core.getMetrics();
      perRoom.push({ code, ...m });
      connections += m.connections;
      if (m.phase === 'playing' && m.ticks > 0) {
        wsum += m.tickAvgMs;
        wn++;
        p95 = Math.max(p95, m.tickP95Ms);
        max = Math.max(max, m.tickMaxMs);
      }
      totals.bytesOut += m.bytesOut;
      totals.msgsOut += m.msgsOut;
      totals.msgsIn += m.msgsIn;
      totals.snapshotsSent += m.snapshotsSent;
      totals.snapshotsDropped += m.snapshotsDropped;
      snapBytes += m.snapshotBytes;
    }
    totals.avgSnapshotBytes = totals.snapshotsSent ? snapBytes / totals.snapshotsSent : 0;
    return {
      region,
      sim: SIM_IMPL,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      rooms: rooms.size,
      connections,
      memoryMB: Math.round(process.memoryUsage().rss / 1048576),
      tick: { avgMs: wn ? wsum / wn : 0, p95Ms: p95, maxMs: max },
      totals,
      perRoom,
    };
  };

  const deps: ApiDeps = {
    region,
    allowedOrigins,
    persistence,
    registry: registryApi,
    rooms: { init: initRoom },
    randomBytes: cryptoRandomBytes,
    now: () => Date.now(),
    publicWsBase: opts.publicWsBase ?? null,
    metrics: collectMetrics,
    eventXpPct: opts.eventXpPct,
  };

  const clientIp = (req: IncomingMessage): string => {
    if (opts.trustProxy) {
      const xf = req.headers['x-forwarded-for'];
      const first = (Array.isArray(xf) ? xf[0] : xf)?.split(',')[0]?.trim();
      if (first) return first;
    }
    return req.socket.remoteAddress ?? 'unknown';
  };

  // ---------------------------------------------------------------- HTTP
  const onRequest = async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const method = req.method ?? 'GET';
      const body = method === 'GET' || method === 'HEAD' || method === 'OPTIONS' ? null : await readBody(req, 128 * 1024);
      if (body === null && !(method === 'GET' || method === 'HEAD' || method === 'OPTIONS')) {
        res.writeHead(413, { 'content-type': 'application/json' });
        res.end('{"error":"payload_too_large"}');
        return;
      }
      const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, {
        method,
        headers: headersFrom(req),
        body: body && body.length ? body : undefined,
      });
      const response = await handleApi(request, deps, await ipKey(clientIp(req), ipSalt));
      const headers: Record<string, string> = {};
      response.headers.forEach((v, k) => (headers[k] = v));
      res.writeHead(response.status, headers);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (err) {
      console.error('[node] request failed', err);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{"error":"internal"}');
    }
  };

  const server = http.createServer((req, res) => void onRequest(req, res));
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_MESSAGE_BYTES * 2,
    perMessageDeflate: opts.compression ? { threshold: 256, zlibDeflateOptions: { level: 1 } } : false,
  });
  const alive = new WeakMap<WebSocket, boolean>();

  /** Acepta y cierra con un código de aplicación (el navegador puede leer el código de cierre). */
  const rejectWs = (req: IncomingMessage, socket: Duplex, head: Buffer, code: number, errCode: string, reason: string) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.send(JSON.stringify({ t: 'err', code: errCode, msg: reason }));
      ws.close(code, reason);
    });
  };

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const m = /^\/ws\/([^/]+)\/?$/.exec(url.pathname);
      if (!m) {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const origin = req.headers.origin ?? null;
      if (!originAllowed(origin, allowedOrigins)) return rejectWs(req, socket, head, CloseCode.ORIGIN, 'origin_not_allowed', 'origin not allowed');
      const ip = await ipKey(clientIp(req), ipSalt);
      const code = normalizeRoomCode(decodeURIComponent(m[1]!));
      const look = registry.lookup(code ?? `invalid:${m[1]!.slice(0, 16)}`, ip);
      if (look.status === 'rate_limited') return rejectWs(req, socket, head, CloseCode.RATE_LIMITED, 'rate_limited', 'rate limited');
      const core = code ? rooms.get(code) : undefined;
      if (look.status !== 'ok' || !core || core.isClosed()) return rejectWs(req, socket, head, CloseCode.NOT_FOUND, 'room_not_found', 'room not found');
      wss.handleUpgrade(req, socket, head, (ws) => {
        alive.set(ws, true);
        ws.on('pong', () => alive.set(ws, true));
        const conn: RoomConnection = {
          remoteId: ip,
          send: (text) => {
            if (ws.readyState === ws.OPEN) ws.send(text);
          },
          close: (c, reason) => {
            try {
              ws.close(c, reason.slice(0, 120));
            } catch {
              /* ignore */
            }
          },
          bufferedAmount: () => ws.bufferedAmount,
        };
        const t = expiryTimers.get(core.code);
        if (t) clearTimeout(t);
        expiryTimers.delete(core.code);
        core.handleOpen(conn);
        ws.on('message', (data: RawData, isBinary: boolean) => {
          registry.counters.messages++;
          core.handleMessage(conn, isBinary ? new Uint8Array(0) : data.toString());
        });
        ws.on('close', () => {
          core.handleClose(conn);
          if (core.isEmpty() && !expiryTimers.has(core.code) && rooms.has(core.code)) scheduleExpiry(core.code);
        });
        ws.on('error', () => {
          /* el cierre llega después */
        });
      });
    })().catch((err) => {
      console.error('[node] upgrade failed', err);
      socket.destroy();
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      try {
        ws.ping();
      } catch {
        /* ignore */
      }
    }
  }, HEARTBEAT_MS);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 8787, opts.host ?? '0.0.0.0', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  const shownHost = !opts.host || opts.host === '0.0.0.0' ? '127.0.0.1' : opts.host;

  return {
    url: `http://${shownHost}:${port}`,
    wsBase: `ws://${shownHost}:${port}`,
    port,
    rooms,
    registry,
    persistence,
    metrics: collectMetrics,
    async close() {
      clearInterval(heartbeat);
      for (const t of expiryTimers.values()) clearTimeout(t);
      expiryTimers.clear();
      for (const core of rooms.values()) core.shutdown();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      flushData?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections?.();
    },
  };
}
