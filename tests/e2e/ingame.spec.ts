/** Funciones dentro de la partida (entrenamiento, entrada real): rueda de mensajes, chat, marcador táctico, ajustes en vivo, F3. */
import { test, expect, startTraining, lockPointer, lockedId } from './support/helpers';
import type { Page } from '@playwright/test';

const minimapHash = (page: Page): Promise<string> => page.evaluate(() => {
  const cv = document.querySelector<HTMLCanvasElement>('#game-layer .minimap-wrap canvas');
  if (!cv) return '';
  const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
  let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d[i]!) | 0;
  return String(h);
});
const nextFrames = (page: Page, n: number): Promise<void> => page.evaluate((c) => new Promise<void>((res) => { let i = 0; const f = (): void => { if (++i >= c) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), n);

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
    await expect.poll(async () => { const a = await minimapHash(page); await nextFrames(page, 15); return a === await minimapHash(page); }, { timeout: 15_000, message: 'minimapa estable antes de marcar' }).toBe(true);
    const before = await minimapHash(page);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.up({ button: 'middle' });
    await expect.poll(() => minimapHash(page), { timeout: 8000, message: 'el minimapa cambia al marcar' }).not.toBe(before);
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
