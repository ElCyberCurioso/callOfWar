/** Killcam, mejor jugada (con bots, sin conexión) y espectador que entra con la partida empezada (online). */
import type { Locator, Page } from '@playwright/test';
import { createRoomUi, expect, fillNameIfAsked, gameLayer, lockPointer, newPlayer, openMenu, startTraining, test, waitInGame } from './support/helpers';

/** Todos contra todos con bots expertos. El modo va antes que el límite: cambiarlo restaura sus reglas. */
async function ffaWithExperts(page: Page, name: string, scoreLimit: number): Promise<Locator> {
  await openMenu(page, name);
  await page.goto('./#/training');
  await page.locator('select').nth(1).selectOption({ value: 'ffa' });
  await page.getByLabel('Límite de puntos').fill(String(scoreLimit));
  await page.getByLabel('Límite de puntos').blur();
  await startTraining(page, name, { bots: 9, difficulty: 'Experto' });
  await lockPointer(page);
  return gameLayer(page);
}

test('al morir se ve la killcam del asesino y Espacio la omite', async ({ page }) => {
  test.setTimeout(150_000);
  // Límite alto: la partida no puede acabar antes de la primera muerte del jugador.
  const killcam = (await ffaWithExperts(page, 'Diana', 200)).locator('.replay:not(.best)');
  // Con el equipo cargado pueden eliminarlo mientras arranca la partida: esa repetición ya va empezada.
  await expect(killcam).toBeHidden({ timeout: 15_000 });
  // Recorre el mapa hasta que lo eliminan: quieto en un rincón puede no encontrarlo nadie. Sin clics: omiten la killcam.
  await page.keyboard.down('KeyW');
  await expect(async () => {
    await page.mouse.move(640 + 220 * (Math.random() < 0.5 ? -1 : 1), 360);
    await expect(killcam).toBeVisible({ timeout: 900 });
  }).toPass({ timeout: 100_000, intervals: [50] });
  await page.keyboard.up('KeyW');
  await expect(killcam.locator('.replay-name')).toHaveText(/\S/); // el asesino, un bot
  await expect(killcam.locator('.replay-name')).not.toHaveText('Diana');
  await expect(killcam.locator('.replay-weapon')).not.toBeEmpty();
  await expect(async () => {
    await page.keyboard.press('Space');
    await expect(killcam).toBeHidden({ timeout: 300 });
  }).toPass({ timeout: 4_000 });
});

test('al llegar al límite de puntos se ve la mejor jugada y después los resultados', async ({ page }) => {
  test.setTimeout(150_000);
  const best = (await ffaWithExperts(page, 'Testigo', 5)).locator('.replay.best');
  await expect(best).toBeVisible({ timeout: 80_000 });
  await expect(best.locator('.replay-title')).toHaveText(/mejor jugada/i);
  await expect(best.locator('.replay-name')).not.toBeEmpty();
  await expect(page.getByRole('dialog', { name: 'Fin de la partida' })).toBeVisible({ timeout: 30_000 });
});

test('un espectador entra con la partida empezada, sigue a un jugador y no cuenta como participante', async ({ browser, errors }) => {
  test.setTimeout(150_000);
  const host = await newPlayer(browser, errors, 'host');
  const watcher = await newPlayer(browser, errors, 'mirón');
  const code = await createRoomUi(host.page, 'Anfitrion');
  await host.page.getByRole('button', { name: 'Iniciar partida' }).click();
  await waitInGame(host.page, 90_000);
  await watcher.page.goto(`./#/room/${code}?spectate=1`);
  await fillNameIfAsked(watcher.page, 'Miron');
  await watcher.page.waitForSelector('body.in-game', { timeout: 60_000 });
  const label = watcher.page.locator('#game-layer .hud .spectator');
  await expect(label).toContainText('Anfitrion', { timeout: 20_000 });
  await watcher.page.mouse.click(640, 360);
  // Sin arma propia: el espectador no aparece como jugador en el marcador del anfitrión.
  await lockPointer(host.page);
  await host.page.keyboard.down('Tab');
  const board = gameLayer(host.page);
  await expect(board.locator('table').filter({ hasText: 'Anfitrion' })).toHaveCount(1);
  await expect(board.locator('table').filter({ hasText: 'Miron' })).toHaveCount(0);
  await host.page.keyboard.up('Tab');
});
