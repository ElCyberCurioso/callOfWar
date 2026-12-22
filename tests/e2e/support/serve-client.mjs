/**
 * Compila el cliente (producción) en tests/e2e/.dist apuntando al servidor Node de E2E y lo sirve en estático.
 * Se lanza desde `webServer` de playwright.config.ts. E2E_SKIP_BUILD=1 reutiliza un build previo.
 * Otros agentes pueden dejar el árbol sin compilar un instante: se reintenta el build.
 */
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const dist = join(root, 'tests', 'e2e', '.dist');
const apiPort = process.env.E2E_API_PORT ?? '8797';
const port = Number(process.env.E2E_CLIENT_PORT ?? 4273);

function build() {
  const env = {
    ...process.env,
    VITE_API_URL: `http://localhost:${apiPort}`,
    VITE_WS_URL: `ws://localhost:${apiPort}`,
    VITE_BASE_PATH: './',
    VITE_GAME_VERSION: 'e2e',
  };
  const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  return spawnSync(process.execPath, [vite, 'build', '--outDir', dist, '--emptyOutDir'], { cwd: join(root, 'client'), env, stdio: 'inherit' });
}

if (process.env.E2E_SKIP_BUILD === '1' && existsSync(join(dist, 'index.html'))) {
  console.log('[e2e] reutilizando build existente');
} else {
  let ok = false;
  for (let i = 1; i <= 4 && !ok; i++) {
    ok = build().status === 0;
    if (!ok) { console.error(`[e2e] build fallido (intento ${i}/4); reintentando en 15 s`); await new Promise((r) => setTimeout(r, 15000)); }
  }
  if (!ok) { console.error('[e2e] el build del cliente falla de forma persistente'); process.exit(1); }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.map': 'application/json', '.ico': 'image/x-icon', '.txt': 'text/plain' };
createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  let file = join(dist, p);
  if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(file));
}).listen(port, '127.0.0.1', () => console.log(`[e2e] cliente en http://127.0.0.1:${port}`));
