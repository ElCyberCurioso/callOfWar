/**
 * Service Worker (client/sw): precarga, arranque sin servidor, actualización en espera y aislamiento de cachés.
 * Usa su propio servidor estático en el puerto 4373 bajo `/zero-front/` (como GitHub Pages) para poder PARARLO
 * de verdad sin afectar a las demás pruebas (que usan el 4273). Todos los tests comparten estado: van en serie.
 */
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { ammo, ignoreRealMouse, lockPointer, startTraining } from './support/helpers';

const DIST = resolve(process.cwd(), 'tests', 'e2e', '.dist');
const PORT = 4373;
const BASE = `http://localhost:${PORT}/zero-front/`;
const MIME: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.wasm': 'application/wasm' };

let bump = '';
let server: Server | null = null;

function serve(): Promise<Server> {
  return new Promise((res) => {
    const s = createServer((q, r) => {
      void (async () => {
        const p = new URL(q.url ?? '/', 'http://x').pathname;
        if (!p.startsWith('/zero-front/')) { r.writeHead(404).end(); return; }
        const f = p.slice('/zero-front/'.length) || 'index.html';
        try {
          let b = await readFile(join(DIST, f));
          if (bump && f === 'sw.js') b = Buffer.from(b.toString().replace(/VERSION = "[^"]+"/, `VERSION = "${bump}"`));
          if (bump && f === 'index.html') b = Buffer.from(b.toString().replace('<title>ZERO FRONT</title>', '<title>ZERO FRONT</title><meta name="probe" content="v2">'));
          r.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(b);
        } catch { r.writeHead(404).end(); }
      })();
    });
    s.listen(PORT, '127.0.0.1', () => res(s));
  });
}
const stop = (s: Server): Promise<void> => new Promise((r) => { s.close(() => r()); s.closeAllConnections(); });

const cacheKeys = (p: Page): Promise<string[]> => p.evaluate(() => caches.keys());
const swState = (p: Page): Promise<{ installing: boolean; waiting: boolean; active: boolean }> =>
  p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { installing: !!r?.installing, waiting: !!r?.waiting, active: !!r?.active }; });
const cacheSize = (p: Page, key: string): Promise<number> => p.evaluate(async (k) => (await (await caches.open(k)).keys()).length, key);

test.describe.configure({ mode: 'serial' });

test.describe('Service Worker y modo sin conexión', () => {
  let ctx: BrowserContext;
  let first: Page;
  let offlinePage: Page;
  let zfCache = '';
  const FOREIGN = ['otro-proyecto:v1', 'zero-front:/otro-juego/:abc'];

  test.beforeAll(async ({ browser }) => {
    server = await serve();
    ctx = await browser.newContext({ baseURL: BASE, locale: 'es-ES', viewport: { width: 1280, height: 720 } });
    await ignoreRealMouse(ctx);
  });
  test.afterAll(async () => { await ctx.close(); if (server) await stop(server); });

  test('tras la primera visita todos los ficheros del build quedan precargados', async () => {
    first = await ctx.newPage();
    await first.goto(BASE);
    for (const k of FOREIGN) await first.evaluate((n) => caches.open(n), k);
    await first.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    // el SW activo ya terminó de instalarse => la caché está completa
    await expect.poll(async () => (await cacheKeys(first)).some((k) => k.startsWith('zero-front:/zero-front/:'))).toBe(true);
    zfCache = (await cacheKeys(first)).find((k) => k.startsWith('zero-front:/zero-front/:')) ?? '';
    const sw = readFileSync(join(DIST, 'sw.js'), 'utf8');
    const files = JSON.parse(/const FILES = (\[[\s\S]*?\]);/.exec(sw)?.[1] ?? '[]') as string[];
    expect(files.length).toBeGreaterThan(20);
    expect(files).toContain('index.html');
    expect(await cacheSize(first, zfCache)).toBe(files.length);
    // cada fichero de la lista está realmente en la caché
    const missing = await first.evaluate(async ({ k, list, base }) => {
      const c = await caches.open(k);
      const out: string[] = [];
      for (const f of list) if (!(await c.match(new URL(f, base).href))) out.push(f);
      return out;
    }, { k: zfCache, list: files, base: BASE });
    expect(missing).toEqual([]);
    await first.close();
  });

  test('con el servidor PARADO una pestaña nueva carga, entra en entrenamiento y dispara', async () => {
    await stop(server as Server);
    server = null;
    offlinePage = await ctx.newPage();
    const errs: string[] = [];
    offlinePage.on('pageerror', (e) => errs.push(e.message));
    // comprobación de que el servidor está realmente caído (no solo setOffline)
    await expect.poll(() => offlinePage.evaluate(() => fetch('http://localhost:4373/zero-front/probe-no-existe').then(() => 'up', () => 'down')).catch(() => 'down')).toBe('down');
    await startTraining(offlinePage, 'SinRed', { bots: 0 });
    expect(await offlinePage.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await lockPointer(offlinePage);
    const before = await ammo(offlinePage);
    await offlinePage.mouse.down();
    await expect.poll(async () => (await ammo(offlinePage))?.mag ?? 99, { timeout: 8000 }).toBeLessThan(before?.mag ?? 0);
    await offlinePage.mouse.up();
    expect(errs).toEqual([]);
  });

  test('una versión nueva se instala pero queda en espera con una pestaña abierta; la caché vieja se conserva', async () => {
    bump = 'v2';
    server = await serve();
    const q = await ctx.newPage();
    await q.goto(BASE);
    // index.html se pide a la red primero: llega el nuevo
    expect(await q.evaluate(() => !!document.querySelector('meta[name=probe]'))).toBe(true);
    await expect.poll(async () => (await swState(q)).waiting, { timeout: 20_000 }).toBe(true);
    // sigue en espera aunque pasemos un rato con las pestañas abiertas
    await q.waitForTimeout(1500);
    expect((await swState(q)).waiting).toBe(true);
    const keys = await cacheKeys(q);
    expect(keys).toContain(zfCache);
    expect(keys.some((k) => k.endsWith(':v2'))).toBe(true);
    expect(await cacheSize(q, zfCache)).toBeGreaterThan(20);
    await q.close();
    // la partida de la pestaña antigua sigue viva (no se cambiaron ficheros a mitad)
    expect(await ammo(offlinePage)).not.toBeNull();
    await offlinePage.close();
  });

  test('al cerrar todas las pestañas la versión nueva se activa y borra solo su caché antigua', async () => {
    // "todas las pestañas cerradas" no es observable desde la página: si la nueva pestaña llega antes de que el navegador
    // haya soltado a las anteriores, el SW sigue en espera. Por eso cada intento abre, comprueba y vuelve a cerrar.
    let z!: Page;
    await expect(async () => {
      z = await ctx.newPage();
      await z.goto(BASE);
      try {
        await expect.poll(async () => (await cacheKeys(z)).includes(zfCache), { timeout: 4_000, message: 'caché de la versión anterior eliminada' }).toBe(false);
      } catch (e) { await z.close(); throw e; }
    }).toPass({ timeout: 40_000 });
    await expect.poll(async () => (await swState(z)).waiting, { timeout: 10_000 }).toBe(false);
    const keys = await cacheKeys(z);
    expect(keys.filter((k) => k.startsWith('zero-front:/zero-front/:'))).toEqual(['zero-front:/zero-front/:v2']);
    await z.close();
  });

  test('una caché de otro proyecto del mismo origen no se borra nunca', async () => {
    const z = await ctx.newPage();
    await z.goto(BASE);
    const keys = await cacheKeys(z);
    for (const k of FOREIGN) expect(keys).toContain(k);
    await z.close();
  });
});
