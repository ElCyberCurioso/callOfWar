/**
 * Prueba de carga: N salas × M clientes enviando inputs a 30 Hz durante una partida.
 *
 *   npx tsx tests/load/load-test.ts --rooms 5 --players 6 [--duration 20] [--bots 0] [--url http://host:8787]
 *
 * Sin --url arranca un servidor Node en proceso (puerto aleatorio). Ojo: en ese modo los clientes
 * comparten hilo con el servidor, así que los tiempos de tick son pesimistas; para cifras limpias
 * arranca el servidor aparte (npm run dev:server) y usa --url.
 * Informa: tiempo de tick del servidor (media/p95/máx, vía /api/metrics), bytes/s y mensajes/s por
 * cliente, tamaño medio de snapshot y snapshots descartados por backpressure.
 */
import WebSocket from 'ws';
import { DEFAULT_CLASSES } from '@zf/shared/content/classes';
import { DEFAULT_COSMETICS } from '@zf/shared/content/cosmetics';
import { Btn, PROTOCOL_VERSION } from '@zf/shared/constants/index';
import { SnapshotDecoder } from '@zf/shared/protocol/codec';
import type { CreateRoomResponse } from '@zf/shared/protocol/lobby';
import { stubMap } from '@zf/shared/room/testing/stubMatchSim';
import { startNodeServer } from '../../server/src/node/server';
import type { NodeMetrics, NodeServerHandle } from '../../server/src/node/server';

const ORIGIN = 'http://localhost:5173';

function arg(name: string, def: number): number;
function arg(name: string, def: string | null): string | null;
function arg(name: string, def: number | string | null): number | string | null {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0 || i + 1 >= process.argv.length) return def;
  const v = process.argv[i + 1]!;
  return typeof def === 'number' ? Number(v) : v;
}

const ROOMS = arg('rooms', 5);
const PLAYERS = Math.min(12, arg('players', 6));
const DURATION_S = arg('duration', 20);
const BOTS = arg('bots', 0);
const EXTERNAL = arg('url', null);
const INPUT_HZ = 30;

interface Client {
  ws: WebSocket;
  room: string;
  you: number;
  bytesIn: number;
  msgsIn: number;
  snapshots: number;
  snapshotBytes: number;
  started: boolean;
  seq: number;
  decoder: SnapshotDecoder;
  desyncs: number;
  errors: string[];
  closed: number | null;
}

async function post<T>(base: string, path: string, body: unknown): Promise<T> {
  const r = await fetch(`${base}${path}`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} → ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}

function connect(wsBase: string, code: string, name: string, adminToken?: string): Promise<Client> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/ws/${code}`, { headers: { origin: ORIGIN } });
    const c: Client = { ws, room: code, you: -1, bytesIn: 0, msgsIn: 0, snapshots: 0, snapshotBytes: 0, started: false, seq: 1, decoder: new SnapshotDecoder(), desyncs: 0, errors: [], closed: null };
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name, level: 20, prestige: 0, cosmetics: DEFAULT_COSMETICS, loadout: DEFAULT_CLASSES[0], ...(adminToken ? { adminToken } : {}) }));
    });
    ws.on('message', (data) => {
      const text = data.toString();
      c.bytesIn += Buffer.byteLength(text);
      c.msgsIn++;
      const m = JSON.parse(text) as { t: string; [k: string]: unknown };
      switch (m.t) {
        case 'welcome':
          c.you = m.you as number;
          resolve(c);
          break;
        case 'start':
          c.started = true;
          c.decoder.reset();
          break;
        case 's':
          c.snapshots++;
          c.snapshotBytes += Buffer.byteLength(text);
          c.decoder.decode(m as never);
          if (c.decoder.desynced) {
            c.desyncs++;
            ws.send('{"t":"resync"}');
          }
          break;
        case 'err':
          c.errors.push(String(m.code));
          if (c.you < 0) reject(new Error(`join failed: ${String(m.code)}`));
          break;
      }
    });
    ws.on('close', (code) => {
      c.closed = code;
      if (c.you < 0) reject(new Error(`closed before welcome: ${code}`));
    });
    ws.on('error', (e) => reject(e));
  });
}

async function getMetrics(base: string): Promise<NodeMetrics | null> {
  try {
    const r = await fetch(`${base}/api/metrics`, { headers: { origin: ORIGIN } });
    return r.ok ? ((await r.json()) as NodeMetrics) : null;
  } catch {
    return null;
  }
}

const fmt = (n: number, d = 1) => n.toFixed(d);

async function main(): Promise<void> {
  let srv: NodeServerHandle | null = null;
  let base = EXTERNAL;
  let wsBase = EXTERNAL?.replace(/^http/, 'ws') ?? '';
  if (!base) {
    srv = await startNodeServer({
      port: 0,
      host: '127.0.0.1',
      allowedOrigins: [ORIGIN],
      dataFile: null,
      logLevel: 'error',
      limits: { createPerWindow: 10_000, maxRooms: 10_000 },
      loadMap: async (id) => stubMap(id),
    });
    base = srv.url;
    wsBase = srv.wsBase;
  }
  console.log(`ZERO FRONT load test → ${base}  rooms=${ROOMS} players=${PLAYERS} bots=${BOTS} duration=${DURATION_S}s`);

  const clients: Client[] = [];
  const t0 = Date.now();
  for (let r = 0; r < ROOMS; r++) {
    const room = await post<CreateRoomResponse>(base, '/api/rooms', { name: `Carga ${r + 1}` });
    const host = await connect(wsBase, room.code, `Host${r}`, room.adminToken);
    clients.push(host);
    for (let p = 1; p < PLAYERS; p++) clients.push(await connect(wsBase, room.code, `P${r}x${p}`));
    host.ws.send(JSON.stringify({ t: 'host', action: { a: 'settings', settings: { rules: { botCount: BOTS, timeLimitSec: 0, scoreLimit: 10_000 } } } }));
    host.ws.send(JSON.stringify({ t: 'host', action: { a: 'start' } }));
  }
  console.log(`${clients.length} clients joined in ${Date.now() - t0} ms; waiting for countdown…`);
  const startDeadline = Date.now() + 15_000;
  while (clients.some((c) => !c.started) && Date.now() < startDeadline) await new Promise((r) => setTimeout(r, 100));
  const notStarted = clients.filter((c) => !c.started).length;
  if (notStarted) console.warn(`${notStarted} clients never received 'start'`);

  // Reinicia contadores a partir del inicio de la partida
  for (const c of clients) {
    c.bytesIn = 0;
    c.msgsIn = 0;
    c.snapshots = 0;
    c.snapshotBytes = 0;
  }
  const m0 = await getMetrics(base);
  let sentMsgs = 0;
  let sentBytes = 0;
  const tStart = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const c of clients) {
      if (c.ws.readyState !== WebSocket.OPEN) continue;
      const phase = (now / 1000 + c.you) % 6;
      const fire = Math.random() < 0.03 ? Btn.FIRE : 0;
      const cmds = [0, 1].map((k) => ({
        seq: c.seq++,
        fwd: phase < 3 ? 1 : -1,
        str: Math.sin(now / 700 + c.you) > 0 ? 1 : 0,
        yaw: ((now / 1000) % (Math.PI * 2)) - Math.PI,
        pitch: 0,
        btn: k === 1 ? fire : 0,
        rt: now,
      }));
      const text = JSON.stringify({ t: 'in', cmds });
      c.ws.send(text);
      sentMsgs++;
      sentBytes += text.length;
      if (Math.random() < 0.01) c.ws.send(JSON.stringify({ t: 'ping', c: performance.now() }));
    }
  }, 1000 / INPUT_HZ);

  await new Promise((r) => setTimeout(r, DURATION_S * 1000));
  clearInterval(timer);
  const elapsed = (Date.now() - tStart) / 1000;
  const m1 = await getMetrics(base);

  const n = clients.length || 1;
  const bytesIn = clients.reduce((s, c) => s + c.bytesIn, 0);
  const msgsIn = clients.reduce((s, c) => s + c.msgsIn, 0);
  const snaps = clients.reduce((s, c) => s + c.snapshots, 0);
  const snapBytes = clients.reduce((s, c) => s + c.snapshotBytes, 0);
  const desyncs = clients.reduce((s, c) => s + c.desyncs, 0);
  const errors = clients.flatMap((c) => c.errors);
  const closed = clients.filter((c) => c.closed !== null).length;

  console.log('\n=== Results ===');
  console.log(`duration               ${fmt(elapsed)} s`);
  console.log(`clients                ${clients.length} (${ROOMS} rooms × ${PLAYERS})`);
  console.log(`down  per client       ${fmt(bytesIn / n / elapsed / 1024, 2)} KiB/s  (${fmt(msgsIn / n / elapsed)} msg/s)`);
  console.log(`up    per client       ${fmt(sentBytes / n / elapsed / 1024, 2)} KiB/s  (${fmt(sentMsgs / n / elapsed)} msg/s)`);
  console.log(`snapshots per client   ${fmt(snaps / n / elapsed)} /s   avg size ${fmt(snaps ? snapBytes / snaps : 0, 0)} B`);
  console.log(`decoder desyncs        ${desyncs}`);
  console.log(`errors                 ${errors.length}${errors.length ? ` (${[...new Set(errors)].join(', ')})` : ''}`);
  console.log(`closed sockets         ${closed}`);
  if (m1) {
    console.log(`server tick            avg ${fmt(m1.tick.avgMs, 3)} ms   p95 ${fmt(m1.tick.p95Ms, 3)} ms   max ${fmt(m1.tick.maxMs, 3)} ms   (budget ${fmt(1000 / 30, 1)} ms @30 Hz)`);
    const dropped = m1.totals.snapshotsDropped - (m0?.totals.snapshotsDropped ?? 0);
    const out = m1.totals.bytesOut - (m0?.totals.bytesOut ?? 0);
    console.log(`server out             ${fmt(out / elapsed / 1024, 1)} KiB/s total   snapshots dropped (backpressure) ${dropped}`);
    console.log(`server memory          ${m1.memoryMB} MB RSS   sim=${m1.sim}`);
  } else {
    console.log('server metrics         unavailable (/api/metrics only exists on the Node server)');
  }

  for (const c of clients) c.ws.terminate();
  await srv?.close();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
