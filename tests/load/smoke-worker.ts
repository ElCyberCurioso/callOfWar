/**
 * Humo contra un servidor ya arrancado (wrangler dev o Node): crea sala, une 2 clientes, chatea,
 * arranca partida y comprueba snapshots.   npx tsx tests/load/smoke-worker.ts --url http://127.0.0.1:8787
 */
import WebSocket from 'ws';
import { DEFAULT_CLASSES } from '@zf/shared/content/classes';
import { DEFAULT_COSMETICS } from '@zf/shared/content/cosmetics';
import { PROTOCOL_VERSION } from '@zf/shared/constants/index';

const i = process.argv.indexOf('--url');
const base = i > 0 ? process.argv[i + 1]! : 'http://127.0.0.1:8787';
const ORIGIN = 'http://localhost:5173';

async function main() {
  const h = await fetch(`${base}/api/health`);
  console.log('health', h.status, await h.text());
  const r = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: '{"name":"Humo"}' });
  const room = (await r.json()) as { code: string; adminToken: string; wsUrl: string };
  console.log('room', r.status, room.code, room.wsUrl);
  const prof = await fetch(`${base}/api/profiles`, { method: 'POST', headers: { origin: ORIGIN }, body: '{"name":"Humo"}' });
  console.log('profile', prof.status);
  const seen: Record<string, number> = {};
  const join = (name: string, extra: object) =>
    new Promise<WebSocket>((resolve, reject) => {
      const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws/${room.code}`, { headers: { origin: ORIGIN } });
      ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name, level: 5, prestige: 0, cosmetics: DEFAULT_COSMETICS, loadout: DEFAULT_CLASSES[0], ...extra })));
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as { t: string };
        seen[`${name}:${m.t}`] = (seen[`${name}:${m.t}`] ?? 0) + 1;
        if (m.t === 'welcome') resolve(ws);
      });
      ws.on('close', (c) => reject(new Error(`closed ${c}`)));
      ws.on('error', reject);
    });
  const a = await join('Alpha', { adminToken: room.adminToken });
  const b = await join('Bravo', {});
  a.send(JSON.stringify({ t: 'chat', ch: 'all', text: 'hola' }));
  a.send(JSON.stringify({ t: 'host', action: { a: 'start' } }));
  await new Promise((res) => setTimeout(res, 7000));
  const bad = await new Promise<number>((res) => {
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws/ZZZZZZ`, { headers: { origin: ORIGIN } });
    ws.on('close', (c) => res(c));
    ws.on('error', () => res(-1));
  });
  console.log('unknown room close code', bad);
  console.log(seen);
  a.close();
  b.close();
  const stats = await fetch(`${base}/api/stats`);
  console.log('stats', await stats.text());
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
