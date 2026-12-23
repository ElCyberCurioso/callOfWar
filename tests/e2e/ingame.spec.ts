/** Funciones dentro de la partida (entrenamiento, entrada real): rueda de mensajes, chat, marcador táctico, ajustes en vivo, F3. */
import { test, expect, startTraining, lockPointer, lockedId, compass } from './support/helpers';
import type { Page } from '@playwright/test';

const minimapHash = (page: Page): Promise<string> => page.evaluate(() => {
  const cv = document.querySelector<HTMLCanvasElement>('#game-layer .minimap-wrap canvas');
  if (!cv) return '';
  const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
  let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d[i]!) | 0;
  return String(h);
});
const nextFrames = (page: Page, n: number): Promise<void> => page.evaluate((c) => new Promise<void>((res) => { let i = 0; const f = (): void => { if (++i >= c) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), n);

/** Espera a que el minimapa deje de cambiar (jugador quieto y entrada ya procesada). */
const minimapStill = (page: Page): Promise<void> => expect.poll(async () => { const a = await minimapHash(page); await nextFrames(page, 15); return a === await minimapHash(page); }, { timeout: 15_000, message: 'minimapa quieto' }).toBe(true);

/** Guarda la imagen actual del minimapa en la página (en grises, sin la flecha central). */
const grabMinimap = (page: Page, slot: string): Promise<void> => page.evaluate((k) => {
  const cv = document.querySelector<HTMLCanvasElement>('#game-layer .minimap-wrap canvas')!;
  const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
  const g = new Float32Array(cv.width * cv.height);
  for (let i = 0; i < g.length; i++) g[i] = (d[i * 4]! + d[i * 4 + 1]! + d[i * 4 + 2]!) / 3;
  (window as unknown as Record<string, unknown>)[k] = { g, w: cv.width };
}, slot);

/** Desplazamiento en píxeles (derecha, abajo) que mejor lleva el minimapa `a` al `b`. */
const minimapShift = (page: Page, a: string, b: string): Promise<{ dx: number; dy: number }> => page.evaluate(([ka, kb]) => {
  const W = window as unknown as Record<string, { g: Float32Array; w: number }>;
  const A = W[ka!]!, B = W[kb!]!, n = A.w, R = 44;
  let best = Infinity, dx = 0, dy = 0;
  for (let oy = -R; oy <= R; oy++) for (let ox = -R; ox <= R; ox++) {
    let e = 0;
    for (let y = R; y < n - R; y += 2) for (let x = R; x < n - R; x += 2) {
      if (Math.abs(x - n / 2) < 9 && Math.abs(y - n / 2) < 9) continue;
      e += Math.abs(B.g[y * n + x]! - A.g[(y - oy) * n + x - ox]!);
    }
    if (e < best) { best = e; dx = ox; dy = oy; }
  }
  return { dx, dy };
}, [a, b]);

test.describe('funciones en partida', () => {
  test.beforeEach(async ({ page }) => {
    await startTraining(page, 'Probador', { map: 'foundry', bots: 0 });
    await lockPointer(page);
  });

  test('rueda de mensajes rápidos (B): se abre, se elige y el mensaje llega al chat', async ({ page, errors }) => {
    await page.keyboard.press('KeyB');
    const wheel = page.locator('.quickwheel');
    await expect(wheel).toBeVisible();
    await expect.poll(() => lockedId(page)).toBeNull();
    // soltar el puntero para la rueda no debe abrir la pausa
    await expect(page.locator('.pause-menu')).toHaveCount(0);
    const option = wheel.locator('button').first();
    const text = (await option.innerText()).replace(/^\s*\d+\s*/, '').trim();
    await option.click();
    await expect(wheel).toHaveCount(0);
    await expect(page.locator('#game-layer .chatbox .lines')).toContainText(text);
    expect(errors).toEqual([]);
  });

  test('chat en partida (T): el HTML se muestra como texto', async ({ page, errors }) => {
    await page.keyboard.press('KeyT');
    const input = page.locator('#game-layer .chatbox input');
    await expect(input).toBeVisible();
    await input.fill('<img src=x onerror="window.__xss=1">');
    await input.press('Enter');
    await expect(page.locator('#game-layer .chatbox .lines')).toContainText('<img src=x');
    await expect(page.locator('#game-layer .chatbox img')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    expect(errors).toEqual([]);
  });

  test('marcar (botón central) pinta un marcador en el minimapa', async ({ page, errors }) => {
    // mirar hacia abajo para que el rayo golpee el suelo cerca
    await page.mouse.move(640, 360);
    await page.mouse.move(640, 620, { steps: 10 });
    await minimapStill(page);
    const before = await minimapHash(page);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.up({ button: 'middle' });
    await expect.poll(() => minimapHash(page), { timeout: 8000, message: 'el minimapa cambia al marcar' }).not.toBe(before);
    expect(errors).toEqual([]);
  });

  test('el minimapa se mueve hacia donde anda el jugador, también mirando al este o al oeste', async ({ page, errors }) => {
    const heading = async (): Promise<number> => Number(/(\d+)°/.exec(await compass(page))?.[1] ?? NaN);
    /** Grados que faltan hasta el este o el oeste, el más cercano (positivo = girar a la derecha). */
    const toEastWest = async (): Promise<number> => { const d = await heading(); return (d < 180 ? 90 : 270) - d; };
    let x = 640;
    await page.mouse.move(x, 360);
    await nextFrames(page, 5);
    // Por el lado más corto: el ratón no puede salirse de la ventana.
    const start = await toEastWest();
    for (let i = 0; i < 80 && Math.abs(await toEastWest()) > 12; i++) {
      x += Math.sign(await toEastWest()) * 15;
      if (x < 5 || x > 1275) break;
      await page.mouse.move(x, 360);
      await nextFrames(page, 3);
    }
    await minimapStill(page);
    expect(Math.abs(await toEastWest()), `mirando al este o al oeste (faltaban ${start}°, ratón en ${x})`).toBeLessThanOrEqual(12);

    /** Anda un momento con una tecla y devuelve cuánto se ha movido el mapa. */
    const walk = async (key: string): Promise<{ dx: number; dy: number }> => {
      await grabMinimap(page, 'mmA');
      await page.keyboard.down(key);
      await page.waitForTimeout(450);
      await page.keyboard.up(key);
      await nextFrames(page, 3);
      await minimapStill(page);
      await grabMinimap(page, 'mmB');
      return minimapShift(page, 'mmA', 'mmB');
    };
    // Al avanzar, el mapa baja; al retroceder, sube; a la derecha, se va a la izquierda. Puede haber una pared cerca:
    // un paso corto no cuenta, pero en cada eje tiene que haber movimiento, y siempre en el sentido bueno.
    const fwd = await walk('KeyW'), back = await walk('KeyS'), right = await walk('KeyD'), left = await walk('KeyA');
    const seen = JSON.stringify({ rumbo: await heading(), fwd, back, right, left });
    expect(fwd.dy, seen).toBeGreaterThanOrEqual(0);
    expect(back.dy, seen).toBeLessThanOrEqual(0);
    expect(fwd.dy - back.dy, seen).toBeGreaterThan(8);
    expect(right.dx, seen).toBeLessThanOrEqual(0);
    expect(left.dx, seen).toBeGreaterThanOrEqual(0);
    expect(left.dx - right.dx, seen).toBeGreaterThan(8);
    expect(errors).toEqual([]);
  });

  test('cambiar un ajuste desde la pausa se aplica en vivo (HUD reducido) y F3 muestra diagnóstico', async ({ page, errors }) => {
    await page.keyboard.press('F3');
    await expect(page.locator('#game-layer .diag')).toContainText('FPS');
    await page.keyboard.press('F3');
    await expect(page.locator('#game-layer .diag')).toHaveCount(0);

    const hud = page.locator('#game-layer .hud');
    await expect(hud).not.toHaveClass(/reduced/);
    await page.evaluate(() => document.exitPointerLock());
    await page.locator('.pause-menu').getByRole('button', { name: 'Ajustes' }).click();
    const dlg = page.getByRole('dialog', { name: 'Ajustes' });
    await dlg.getByRole('tab', { name: 'Accesibilidad' }).click();
    await dlg.locator('.switch-wrap', { hasText: 'HUD reducido' }).getByRole('switch').click();
    await expect(hud).toHaveClass(/reduced/);
    await dlg.getByRole('button', { name: 'Cerrar' }).click();
    await expect(dlg).toHaveCount(0);
    await page.locator('.pause-menu').getByRole('button', { name: 'Continuar' }).click();
    await expect.poll(() => lockedId(page)).toBe('game-canvas');
    await expect(hud).toHaveClass(/reduced/);
    expect(errors).toEqual([]);
  });

  // BUG de producto: con Ajustes abiertos desde la pausa y el foco en un botón, Esc cierra el diálogo Y además reanuda la partida (InputController
  // escucha keydown en window en captura, antes que el stopPropagation del modal). Debe volver al menú de pausa.
  test('Esc en Ajustes (desde la pausa) vuelve al menú de pausa', async ({ page }) => {
    await page.evaluate(() => document.exitPointerLock());
    await page.locator('.pause-menu').getByRole('button', { name: 'Ajustes' }).click();
    // con el foco en un botón o pestaña del diálogo (con el foco en un <input> no ocurre)
    await page.getByRole('dialog', { name: 'Ajustes' }).getByRole('tab', { name: 'Accesibilidad' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Ajustes' })).toHaveCount(0);
    await expect(page.locator('.pause-menu')).toBeVisible();
  });
});
