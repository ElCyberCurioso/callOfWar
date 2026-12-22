/** Calidad gráfica: el preset Ultra (con SSAO) y el Muy bajo dibujan la partida sin errores de WebGL. */
import { expect, lockPointer, openMenu, startTraining, test, waitPersisted } from './support/helpers';

for (const preset of ['verylow', 'ultra'] as const) {
  test(`el preset ${preset} juega sin errores de WebGL`, async ({ page }) => {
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
    await page.mouse.move(900, 380, { steps: 20 });
    await page.mouse.down();
    await page.waitForTimeout(1500);
    await page.mouse.up();
    await page.mouse.down({ button: 'right' });
    await page.waitForTimeout(1500);
    await page.mouse.up({ button: 'right' });
    await page.keyboard.up('KeyW');
    await page.screenshot({ path: `test-results/preset-${preset}.png` });
    // Imagen no vacía: varios tonos distintos en la franja central (sin apenas HUD), aunque se mire a una pared lisa.
    const png = (await page.screenshot({ clip: { x: 200, y: 200, width: 1000, height: 330 } })).toString('base64');
    const tones = await page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
      c.drawImage(bmp, 0, 0);
      const d = c.getImageData(0, 0, bmp.width, bmp.height).data;
      const seen = new Set<number>();
      for (let k = 0; k < d.length; k += 4) seen.add(((d[k]! >> 4) << 8) | ((d[k + 1]! >> 4) << 4) | (d[k + 2]! >> 4));
      return seen.size;
    }, png);
    expect(tones).toBeGreaterThan(40);
    expect(gl).toEqual([]);
  });
}
