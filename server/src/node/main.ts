/**
 * Arranque del servidor Node (npm run dev:server).
 *   PORT (8787) · HOST (0.0.0.0) · ALLOWED_ORIGINS (coma) · DATA_FILE (server/.data/db.json; "" = solo memoria)
 *   TICK_HZ (30) · REGION (local) · MAX_ROOMS (500) · TRUST_PROXY (0/1) · PUBLIC_WS_URL · WS_COMPRESSION (0/1)
 *   LOG_LEVEL (info|warn|error|debug) · EVENT_XP_BONUS (25: % de XP extra del modo destacado de la semana)
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clampEventPct } from '@zf/shared/room/events';
import { parseOrigins } from '../http/util';
import { SIM_IMPL } from '../game/simFactory';
import { startNodeServer } from './server';
import type { LogLevel } from '@zf/shared/room/types';

const here = fileURLToPath(new URL('.', import.meta.url));
// `.env` de la raíz (opcional). No sustituye a las variables que ya vengan del entorno.
const envFile = resolve(here, '../../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = process.env;
const defaultData = resolve(here, '../../.data/db.json');
const origins = parseOrigins(env.ALLOWED_ORIGINS);

const handle = await startNodeServer({
  port: Number(env.PORT ?? 8787),
  host: env.HOST ?? '0.0.0.0',
  allowedOrigins: origins.length
    ? origins
    : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'],
  dataFile: env.DATA_FILE === '' ? null : (env.DATA_FILE ?? defaultData),
  tickHz: env.TICK_HZ ? Number(env.TICK_HZ) : undefined,
  region: env.REGION ?? 'local',
  maxRooms: env.MAX_ROOMS ? Number(env.MAX_ROOMS) : undefined,
  trustProxy: env.TRUST_PROXY === '1',
  publicWsBase: env.PUBLIC_WS_URL ?? null,
  compression: env.WS_COMPRESSION === '1',
  eventXpPct: clampEventPct(env.EVENT_XP_BONUS),
  logLevel: (env.LOG_LEVEL as LogLevel | undefined) ?? 'info',
});

console.log(`ZERO FRONT server (Node) listening on ${handle.url}  ·  ws: ${handle.wsBase}/ws/:code  ·  sim: ${SIM_IMPL}`);

const shutdown = async () => {
  console.log('shutting down…');
  await handle.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
