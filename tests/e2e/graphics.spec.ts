/** Calidad gráfica: el preset Ultra (con SSAO) y el Muy bajo dibujan la partida sin errores de WebGL. */
import type { Page } from '@playwright/test';
import { expect, lockPointer, openMenu, startTraining, test, waitPersisted } from './support/helpers';

/** Sin GPU, Ultra baja de un fotograma por segundo y la captura espera a que se dibujen varios. */
const SHOT_TIMEOUT = 45_000;

/** Tonos distintos (4 bits por canal) en una zona de la pantalla y qué parte de ella ocupa el color exacto más repetido. */
async function readTones(page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<{ tones: number; flat: number }> {
  const png = (await page.screenshot({ clip, timeout: SHOT_TIMEOUT })).toString('base64');
  return page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
    c.drawImage(bmp, 0, 0);
    const d = c.getImageData(0, 0, bmp.width, bmp.height).data;
    const tones = new Set<number>();
    const exact = new Map<number, number>();
    let most = 0;
    for (let k = 0; k < d.length; k += 4) {
      tones.add(((d[k]! >> 4) << 8) | ((d[k + 1]! >> 4) << 4) | (d[k + 2]! >> 4));
      const c = (d[k]! << 16) | (d[k + 1]! << 8) | d[k + 2]!;
      const n = (exact.get(c) ?? 0) + 1;
      exact.set(c, n);
      if (n > most) most = n;
    }
    return { tones: tones.size, flat: most / (d.length / 4) };
  }, png);
}

for (const preset of ['verylow', 'ultra'] as const) {
  test(`el preset ${preset} juega sin errores de WebGL`, async ({ page }) => {
    // Sin GPU, Ultra cuesta por píxel: mismas comprobaciones con un tercio de los píxeles.
    const software = !!process.env.CI || process.env.PW_SOFTWARE_GL === '1';
    const small = software && preset === 'ultra';
    if (small) { test.slow(); await page.setViewportSize({ width: 800, height: 450 }); }
    const gl: string[] = [];
    page.on('console', (m) => { if (/GL_INVALID|WebGL: |INVALID_OPERATION/.test(m.text())) gl.push(m.text().slice(0, 300)); });
    await openMenu(page, 'Graficos');
    await page.goto('./#/settings');
    await page.getByRole('tab', { name: 'Gráficos' }).click();
    await page.locator('select').filter({ has: page.locator('option[value="ultra"]') }).first().selectOption(preset);
    await waitPersisted(page, new RegExp(`"preset":"${preset}"`));
    await startTraining(page, 'Graficos', { bots: 4 });
    await lockPointer(page);
    // Movimiento, disparo y apuntado: ejercita cielo, efectos, arma en primera persona y avatares.
    await page.keyboard.down('KeyW');
    await page.mouse.move(small ? 560 : 900, small ? 240 : 380, { steps: 20 });
    await page.mouse.down();
    await page.waitForTimeout(1500);
    await page.mouse.up();
    await page.mouse.down({ button: 'right' });
    await page.waitForTimeout(1500);
    await page.mouse.up({ button: 'right' });
    await page.keyboard.up('KeyW');
    // El retroceso deja la mira en el cielo, que es casi liso: se baja para capturar el escenario.
    await page.mouse.move(small ? 560 : 900, small ? 440 : 600, { steps: 10 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/preset-${preset}.png`, timeout: SHOT_TIMEOUT });
    // Imagen no vacía en la franja central (sin apenas HUD), aunque se mire a una pared lisa.
    // El texto del marcador ya da decenas de tonos: lo que delata el fondo liso es que un solo color exacto lo llene casi todo.
    // Una pared oscura pegada a la cara tiene pocos tonos, pero ningún color exacto se repite tanto.
    const { tones, flat } = await readTones(page, small ? { x: 125, y: 125, width: 625, height: 206 } : { x: 200, y: 200, width: 1000, height: 330 });
    expect(tones).toBeGreaterThan(5);
    expect(flat).toBeLessThan(0.5);
    expect(gl).toEqual([]);
  });
}

test.describe('sin service worker', () => {
  test.use({ serviceWorkers: 'block' }); // si no, él serviría los ficheros sin pasar por el bloqueo

  test('la partida se dibuja aunque no se pueda descargar ningún shader suelto', async ({ page }) => {
    // Red cortada, versión nueva publicada con la pestaña abierta…: antes quedaba un color liso con el marcador encima.
    const pedidos: string[] = [];
    page.on('requestfailed', (r) => { pedidos.push(r.url()); });
    await page.route(/\.(fragment|vertex)-[^/]*\.js/, (r) => r.abort());
    await openMenu(page, 'Shaders');
    await startTraining(page, 'Shaders', { bots: 2 });
    await page.waitForTimeout(1500);
    expect((await readTones(page, { x: 200, y: 200, width: 1000, height: 330 })).flat).toBeLessThan(0.5);
    expect(pedidos.filter((u) => /fragment|vertex/.test(u))).toEqual([]);
    await expect(page.getByText('no ha podido preparar parte de los gráficos')).toHaveCount(0);
  });
});

test('avisa si el navegador no consigue compilar los shaders', async ({ page }) => {
  await page.addInitScript(() => {
    const real = WebGL2RenderingContext.prototype.shaderSource;
    WebGL2RenderingContext.prototype.shaderSource = function (s, src) { real.call(this, s, `${src}\nroto`); };
  });
  await openMenu(page, 'SinShaders');
  await startTraining(page, 'SinShaders', { bots: 2 });
  // Así era la pantalla del fallo: un solo color exacto casi por completo.
  expect((await readTones(page, { x: 200, y: 200, width: 1000, height: 330 })).flat).toBeGreaterThan(0.9);
  await expect(page.getByText('no ha podido preparar parte de los gráficos')).toBeVisible({ timeout: 30_000 });
});
