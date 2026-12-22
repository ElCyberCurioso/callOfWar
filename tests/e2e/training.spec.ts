import { test, expect, startTraining, lockPointer, ammo, compass, lockedId, hudText } from './support/helpers';

/** Entrenamiento en FOUNDRY con ratón y teclado reales (pointer lock, sin `?devinput=1`). */
test.describe('entrenamiento en FOUNDRY (entrada real)', () => {
  test('captura de puntero, mirar, disparar, apuntar, recargar, moverse, marcador, pausa y salida', async ({ page, errors }) => {
    await startTraining(page, 'RealInput', { map: 'foundry', bots: 0 });
    await expect(page.locator('.zf-center-msg')).toBeVisible();

    // --- pointer lock con un clic real
    expect(await lockedId(page)).toBeNull();
    await lockPointer(page);
    const start = await ammo(page);
    expect(start).not.toBeNull();
    // el clic que captura el puntero no gasta munición
    expect(start?.mag).toBeGreaterThan(0);

    // --- mirar con el ratón cambia la brújula
    const c0 = await compass(page);
    await page.mouse.move(640, 360);
    await page.mouse.move(980, 360, { steps: 12 });
    await expect.poll(() => compass(page), { message: 'la brújula cambia al mover el ratón' }).not.toBe(c0);

    // --- disparar consume munición
    const before = (await ammo(page))!;
    await page.mouse.down({ button: 'left' });
    await expect.poll(async () => (await ammo(page))!.mag, { timeout: 8000 }).toBeLessThan(before.mag);
    await page.mouse.up({ button: 'left' });
    const afterFire = (await ammo(page))!;
    expect(afterFire.mag).toBeLessThan(before.mag);

    // --- ADS (botón derecho) + disparo a la vez
    await page.mouse.down({ button: 'right' });
    // al apuntar con óptica el HUD oculta la mira
    await expect(page.locator('#game-layer .crosshair')).toHaveClass(/hidden/);
    const preAds = (await ammo(page))!;
    await page.mouse.down({ button: 'left' });
    await expect.poll(async () => (await ammo(page))!.mag, { timeout: 8000 }).toBeLessThan(preAds.mag);
    await page.mouse.up({ button: 'left' });
    await page.mouse.up({ button: 'right' });
    await expect(page.locator('#game-layer .crosshair')).not.toHaveClass(/hidden/);

    // --- recargar (R): el cargador vuelve a estar lleno y la reserva baja
    const preReload = (await ammo(page))!;
    expect(preReload.mag).toBeLessThan(start!.mag);
    await page.keyboard.press('KeyR');
    await expect.poll(async () => (await ammo(page))!.mag, { timeout: 10_000 }).toBe(start!.mag);
    const post = (await ammo(page))!;
    expect(post.reserve).toBeLessThan(preReload.reserve);

    // --- W mueve al jugador: el minimapa (lienzo) cambia
    const hashMap = (): Promise<string> => page.evaluate(() => {
      const cv = document.querySelector<HTMLCanvasElement>('#game-layer .minimap-wrap canvas');
      if (!cv) return '';
      const d = cv.getContext('2d')?.getImageData(0, 0, cv.width, cv.height).data;
      if (!d) return cv.toDataURL().length + ':' + cv.toDataURL().slice(-60);
      let h = 0; for (let i = 0; i < d.length; i += 7) h = (h * 31 + d[i]!) | 0;
      return String(h);
    });
    const m0 = await hashMap();
    await page.keyboard.down('KeyW');
    await expect.poll(hashMap, { timeout: 8000, message: 'el minimapa cambia al avanzar' }).not.toBe(m0);
    await page.keyboard.up('KeyW');

    // --- Tab: marcador con mi nombre mientras se mantiene
    await page.keyboard.down('Tab');
    await expect(page.locator('#game-layer .sb-table').first()).toContainText('RealInput');
    await page.keyboard.up('Tab');
    await expect(page.locator('#game-layer .sb-table')).toHaveCount(0);

    // --- Esc con el puntero capturado lo consume el navegador (suelta el pointer lock) y el juego abre la pausa.
    // Playwright no puede simular esa tecla de navegador, así que se libera el lock igual que lo hace Chrome.
    await page.evaluate(() => document.exitPointerLock());
    await expect(page.locator('.pause-menu')).toBeVisible();
    await page.locator('.pause-menu').getByRole('button', { name: 'Continuar' }).click();
    await expect(page.locator('.pause-menu')).toHaveCount(0);
    await expect.poll(() => lockedId(page), { timeout: 5000 }).toBe('game-canvas');

    // --- salir al menú
    await page.evaluate(() => document.exitPointerLock());
    await page.locator('.pause-menu').getByRole('button', { name: 'Abandonar partida' }).click();
    await expect(page.locator('nav.main-menu, #screen')).toBeVisible();
    await expect(page.locator('body')).not.toHaveClass(/in-game/);
    expect(await hudText(page)).toBe('');
    expect(errors).toEqual([]);
  });

  test('con bots activos la partida arranca y el marcador los lista', async ({ page, errors }) => {
    await startTraining(page, 'ConBots', { map: 'foundry', bots: 2 });
    await lockPointer(page);
    await page.keyboard.down('Tab');
    await expect(page.locator('#game-layer .sb-table tbody tr')).not.toHaveCount(0);
    await expect(page.locator('#game-layer .sb-table').first()).toContainText('[BOT]');
    await page.keyboard.up('Tab');
    expect(errors).toEqual([]);
  });
});
