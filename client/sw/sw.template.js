/*
 * Service Worker de ZERO FRONT. Lo genera client/sw/plugin.ts en cada build de producción.
 *
 * - Precarga todos los ficheros del build: entrenamiento y campo de tiro funcionan sin conexión.
 * - Solo atiende ficheros de esa lista. API, WebSocket y cualquier otra petición van directas a la red.
 * - index.html: primero la red (para recibir versiones nuevas), y la copia guardada si no responde.
 * - Una versión nueva espera a que se cierren las pestañas abiertas: nunca cambia ficheros a mitad de partida.
 */
const VERSION = '__VERSION__';
const FILES = __FILES__;

// En github.io todos los proyectos del usuario comparten origen: el ámbito evita tocar cachés ajenas.
const SCOPE = self.registration.scope;
const PREFIX = `zero-front:${new URL(SCOPE).pathname}:`;
const CACHE = PREFIX + VERSION;
const INDEX = new URL('index.html', SCOPE).href;
const PRECACHED = new Set(FILES.map((f) => new URL(f, SCOPE).href));
const NAVIGATION_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(
        // Los nombres de assets/ llevan hash; el resto se pide sin pasar por la caché HTTP.
        [...PRECACHED].map((url) => new Request(url, { cache: url.includes('/assets/') ? 'default' : 'reload' })),
      ),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

async function navigation(request) {
  const cache = await caches.open(CACHE);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), NAVIGATION_TIMEOUT_MS);
  try {
    // no-cache: revalida siempre. GitHub Pages permite guardar index.html 10 minutos y taparía una versión nueva.
    const response = await fetch(request, { signal: abort.signal, cache: 'no-cache' });
    if (response.ok) return response;
    return (await cache.match(INDEX)) ?? response;
  } catch (err) {
    const cached = await cache.match(INDEX);
    if (cached) return cached;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function precached(request, url) {
  const cache = await caches.open(CACHE);
  return (await cache.match(url)) ?? fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.hash = '';
  url.search = '';
  if (request.mode === 'navigate') {
    if (url.href === SCOPE || url.href === INDEX) event.respondWith(navigation(request));
    return;
  }
  if (PRECACHED.has(url.href)) event.respondWith(precached(request, url.href));
});
