/**
 * Utilidades E2E de ZERO FRONT. Todo se hace con ratón y teclado reales (sin `?devinput=1`) salvo indicación expresa.
 * Selectores: roles, textos (es-ES) y clases existentes; no hay `data-testid`.
 */
import { expect, test as base, type BrowserContext, type Locator, type Page } from '@playwright/test';

export const API = 'http://localhost:8797';

/** Mensajes de consola que no son un fallo del producto (ruido de la plataforma de pruebas). */
const IGNORED_CONSOLE = [
  /GPU stall due to ReadPixels/i,
  /Automatic fallback to software WebGL/i,
  /GroupMarkerNotSet/i,
  /\[Violation\]/i,
  /Download the React DevTools/i,
];

export interface Diagnostics { errors: string[] }

/** Registra errores de consola y excepciones de página en `sink`. */
export function watchErrors(page: Page, sink: string[], label = ''): void {
  const tag = label ? `[${label}] ` : '';
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (IGNORED_CONSOLE.some((r) => r.test(text))) return;
    sink.push(`${tag}console.error: ${text.slice(0, 300)}`);
  });
  page.on('pageerror', (e) => sink.push(`${tag}pageerror: ${e.message.slice(0, 300)}`));
}

/**
 * El juego captura el ratón en crudo (`unadjustedMovement`) y así Chromium entrega también el ratón físico, aunque
 * la ventana sea invisible: si alguien usa el equipo durante las pruebas, la vista gira sola. Aquí se captura sin esa opción.
 */
export const ignoreRealMouse = (ctx: BrowserContext): Promise<unknown> => ctx.addInitScript(() => {
  const lock = Element.prototype.requestPointerLock;
  Element.prototype.requestPointerLock = function (this: Element) { return lock.call(this); };
});

export const test = base.extend<{ errors: string[]; page: Page }>({
  context: async ({ browser, baseURL }, use) => {
    const ctx = await browser.newContext({ baseURL, locale: 'es-ES', viewport: { width: 1280, height: 720 } });
    await ignoreRealMouse(ctx);
    await use(ctx);
    await ctx.close();
  },
  errors: async ({}, use) => { await use([]); },
  page: async ({ context, errors }, use) => {
    const page = await context.newPage();
    watchErrors(page, errors);
    await use(page);
  },
});
export { expect };

/**
 * Corte de red real de una pestaña: `context.setOffline` no cierra un WebSocket ya abierto en Chromium, así que además
 * se intermedia el WebSocket con `routeWebSocket` para cerrarlo y rechazar los intentos de reconexión mientras dure el corte.
 */
export class NetGate {
  offline = false;
  private sockets: import('@playwright/test').WebSocketRoute[] = [];
  constructor(private ctx: BrowserContext) {}
  accept(ws: import('@playwright/test').WebSocketRoute): void {
    if (this.offline) { void ws.close({ code: 1006 }); return; }
    ws.connectToServer();
    this.sockets.push(ws);
  }
  async cut(): Promise<void> {
    this.offline = true;
    await this.ctx.setOffline(true);
    const s = this.sockets.splice(0);
    await Promise.all(s.map((w) => w.close({ code: 1006 })));
  }
  async restore(): Promise<void> {
    this.offline = false;
    await this.ctx.setOffline(false);
  }
}

/** Segundo (o n-ésimo) jugador aislado: contexto de navegador independiente (otro localStorage / perfil). */
export async function newPlayer(browser: import('@playwright/test').Browser, errors: string[], label: string, opts: { noSw?: boolean; gate?: boolean } = {}, baseURL = 'http://localhost:4273'): Promise<{ ctx: BrowserContext; page: Page; net: NetGate }> {
  const chromiumLike = browser.browserType().name() === 'chromium';
  const ctx = await browser.newContext({ baseURL, locale: 'es-ES', viewport: { width: 1280, height: 720 }, ...(chromiumLike ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}), ...(opts.noSw ? { serviceWorkers: 'block' as const } : {}) });
  await ignoreRealMouse(ctx);
  const page = await ctx.newPage();
  watchErrors(page, errors, label);
  const net = new NetGate(ctx);
  if (opts.gate) await page.routeWebSocket(/\/ws\//, (ws) => net.accept(ws));
  return { ctx, page, net };
}

// ------------------------------------------------------------------ menú / nombre

/** Responde el diálogo "Bienvenido, operador" si aparece. */
export async function fillNameIfAsked(page: Page, name: string): Promise<void> {
  const dlg = page.getByRole('dialog', { name: 'Bienvenido, operador' });
  await dlg.waitFor({ state: 'visible', timeout: 15_000 });
  await dlg.locator('input').fill(name);
  await dlg.getByRole('button', { name: 'Aceptar' }).click();
  await dlg.waitFor({ state: 'hidden' });
}

/** Abre el menú y espera a que el estado del servidor sea "en línea". */
export async function openMenu(page: Page, name = 'Tester'): Promise<void> {
  await page.goto('./');
  await expect(page.locator('nav.main-menu')).toBeVisible();
  await expect(page.locator('.top-meta')).toContainText('Servidor en línea', { timeout: 20_000 });
  // la primera visita pide el nombre de operador
  const dlg = page.getByRole('dialog', { name: 'Bienvenido, operador' });
  // sin nombre guardado siempre acaba saliendo, aunque en un equipo cargado tarde
  const timeout = (await page.locator('.top-player .nm').textContent()) === 'Invitado' ? 15_000 : 1000;
  if (await dlg.waitFor({ state: 'visible', timeout }).then(() => true, () => false)) await fillNameIfAsked(page, name);
}

/** Fija el nombre del jugador desde el menú (clic en el perfil del encabezado abre el diálogo si hace falta). */
export async function setProfileName(page: Page, name: string): Promise<void> {
  await page.goto('./#/training');
  await fillNameIfAsked(page, name);
  await expect(page.locator('.top-player .nm')).toHaveText(name);
}

// ------------------------------------------------------------------ partida (HUD)

export const gameLayer = (page: Page): Locator => page.locator('#game-layer');
export const hudText = (page: Page): Promise<string> => page.evaluate(() => (document.querySelector('#game-layer') as HTMLElement | null)?.innerText ?? '');

export async function ammo(page: Page): Promise<{ mag: number; reserve: number } | null> {
  return page.evaluate(() => {
    const el = document.querySelector('#game-layer .hud .ammo .mag');
    // la reserva puede ser infinita (campo de tiro)
    const m = el?.textContent?.match(/(\d+)\s*\/\s*(\d+|∞)/);
    return m ? { mag: Number(m[1]), reserve: m[2] === '∞' ? Number.MAX_SAFE_INTEGER : Number(m[2]) } : null;
  });
}
export const compass = (page: Page): Promise<string> => page.evaluate(() => document.querySelector('#game-layer .hud .compass')?.textContent ?? '');
export const lockedId = (page: Page): Promise<string | null> => page.evaluate(() => document.pointerLockElement?.id ?? null);

/** Espera a que el HUD de la partida esté montado y con datos de arma. */
export async function waitInGame(page: Page, timeout = 45_000): Promise<void> {
  await page.waitForSelector('body.in-game', { timeout });
  await expect.poll(() => ammo(page), { timeout, message: 'HUD con munición' }).not.toBeNull();
}

/** Clic real en el lienzo para capturar el puntero; espera al pointer lock. */
export async function lockPointer(page: Page): Promise<void> {
  const vp = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.mouse.move(vp.width / 2, vp.height / 2);
  await expect(async () => {
    if ((await lockedId(page)) === 'game-canvas') return;
    await page.mouse.click(vp.width / 2, vp.height / 2);
    await expect.poll(() => lockedId(page), { timeout: 2_000 }).toBe('game-canvas');
  }).toPass({ timeout: 15_000 });
}

export interface TrainingOpts { map?: string; mode?: string; bots?: number; difficulty?: string }

/** Elige una tarjeta de un grupo de opciones con imagen (mapa, modo) por su id. */
export async function choose(page: Page, group: string, value: string): Promise<void> {
  const card = page.getByRole('radiogroup', { name: group, exact: true }).locator(`[role="radio"][data-value="${value}"]`);
  await card.click();
  await expect(card).toHaveAttribute('aria-checked', 'true');
}

/** Entrenamiento desde la UI real (#/training). Devuelve con la partida ya montada y el HUD visible. */
export async function startTraining(page: Page, name: string, o: TrainingOpts = {}): Promise<void> {
  await page.goto('./#/training');
  if (!(await page.locator('.top-player .nm').textContent())?.includes(name)) {
    // el diálogo de nombre sólo aparece si el perfil no tiene nombre
    if (await page.getByRole('dialog', { name: 'Bienvenido, operador' }).isVisible().catch(() => false) || (await page.getByRole('dialog', { name: 'Bienvenido, operador' }).waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false))) await fillNameIfAsked(page, name);
  }
  const start = page.getByRole('button', { name: 'Comenzar entrenamiento' });
  await expect(start).toBeVisible();
  if (o.map) await choose(page, 'Mapa', o.map);
  if (o.mode) await choose(page, 'Modo', o.mode);
  const bots = o.bots ?? 0;
  const botsInput = page.getByLabel('Bots', { exact: true });
  await botsInput.fill(String(bots));
  await botsInput.blur();
  if (o.difficulty) await page.getByLabel('Dificultad de bots').selectOption({ label: o.difficulty });
  await start.click();
  await waitInGame(page);
}

/** Sale al menú desde la pausa. */
export async function leaveFromPause(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Abandonar partida' }).click();
}

// ------------------------------------------------------------------ salas

/** Crea una sala privada desde la UI y devuelve su código. El perfil debe tener nombre o se pide. */
export async function createRoomUi(page: Page, name: string, o: { password?: string; mode?: string; map?: string; roomName?: string } = {}): Promise<string> {
  await openMenu(page, name);
  await page.goto('./#/play?tab=create');
  await expect(page.locator('.tabs .on')).toHaveText('Crear sala privada');
  if (o.roomName) await page.getByLabel('Nombre de la sala').fill(o.roomName);
  if (o.password) await page.getByLabel('Contraseña').fill(o.password);
  if (o.map) await choose(page, 'Mapa', o.map);
  if (o.mode) await choose(page, 'Modo', o.mode);
  await page.getByRole('button', { name: 'Crear sala' }).click();
  await expect(page).toHaveURL(/#\/room\/[A-Z0-9]+/, { timeout: 15_000 });
  const code = /#\/room\/([A-Z0-9]+)/.exec(page.url())?.[1] ?? '';
  await expect(page.locator('.code-big')).toHaveText(code, { timeout: 20_000 });
  return code;
}

export const players = (page: Page): Locator => page.locator('.lobby .player');
export const lobbyPhase = (page: Page): Locator => page.locator('.lobby .row.between .mono.muted').first();

// ------------------------------------------------------------------ persistencia

/** Volcado JSON de la base IndexedDB `zerofront/kv` (el cliente guarda con debounce: hay que esperar al volcado antes de recargar). */
export const idbDump = (page: Page): Promise<string> =>
  page.evaluate(() => new Promise<string>((resolve) => {
    const req = indexedDB.open('zerofront', 1);
    req.onerror = () => resolve('');
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) { resolve(''); return; }
      const s = db.transaction('kv').objectStore('kv');
      const keys = s.getAllKeys(); const vals = s.getAll();
      vals.onsuccess = () => { keys.onsuccess = () => resolve(JSON.stringify({ k: keys.result, v: vals.result })); if (keys.readyState === 'done') resolve(JSON.stringify({ k: keys.result, v: vals.result })); };
    };
  }));

/** Espera a que lo guardado en IndexedDB contenga `fragment` (sin dormir a ciegas). */
export async function waitPersisted(page: Page, fragment: string | RegExp, timeout = 10_000): Promise<void> {
  await expect.poll(async () => { const d = await idbDump(page); return typeof fragment === 'string' ? d.includes(fragment) : fragment.test(d); }, { timeout, message: `guardado en IndexedDB: ${fragment}` }).toBe(true);
}

// ------------------------------------------------------------------ partida online de dos jugadores

export interface OnlineMatch { host: { ctx: BrowserContext; page: Page }; guest: { ctx: BrowserContext; page: Page; net: NetGate }; code: string }

/** Crea sala, entra el invitado, ambos listos, el anfitrión inicia y los dos esperan a estar en partida. */
export async function startOnlineMatch(browser: import('@playwright/test').Browser, errors: string[], o: { noSw?: boolean; gate?: boolean; mode?: string; map?: string } = {}): Promise<OnlineMatch> {
  const host = await newPlayer(browser, errors, 'host', { noSw: o.noSw });
  const guest = await newPlayer(browser, errors, 'guest', { noSw: o.noSw, gate: o.gate });
  const code = await createRoomUi(host.page, 'Anfitrion', { mode: o.mode, map: o.map });
  await guest.page.goto(`./#/room/${code}`);
  await fillNameIfAsked(guest.page, 'Invitado');
  await expect(players(host.page)).toHaveCount(2, { timeout: 20_000 });
  await guest.page.getByRole('button', { name: 'Estoy listo' }).click();
  await expect(host.page.locator('.lobby .player', { hasText: 'Invitado' }).locator('.ready')).toBeVisible();
  await host.page.getByRole('button', { name: 'Iniciar partida' }).click();
  await Promise.all([waitInGame(host.page, 90_000), waitInGame(guest.page, 90_000)]);
  return { host, guest, code };
}
