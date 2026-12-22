import { test, expect, startTraining, waitInGame, openMenu, lockPointer, ammo } from './support/helpers';
import type { Page } from '@playwright/test';

/** Espera `n` fotogramas reales (condición, no un sleep): tolera FPS bajos de CI sin GPU. */
async function frames(page: Page, n: number): Promise<void> {
  await page.evaluate((count) => new Promise<void>((res) => { let i = 0; const f = (): void => { if (++i >= count) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }), n);
}

const MAPS: Array<[id: string, name: string]> = [
  ['foundry', 'FOUNDRY'], ['skyline', 'SKYLINE'], ['whiteout', 'WHITEOUT'], ['terminal09', 'TERMINAL 09'], ['mirage', 'MIRAGE'], ['blackcurrent', 'BLACK CURRENT'],
];

test.describe('los 6 mapas cargan en entrenamiento', () => {
  for (const [id, name] of MAPS) {
    test(`mapa ${name}`, async ({ page, errors }) => {
      await startTraining(page, 'Mapas', { map: id, bots: 2 });
      await frames(page, 45);
      await expect(page.locator('#game-canvas')).toBeVisible();
      await expect(page.locator('#game-layer .hud .compass')).toHaveText(/[NSEWO]{1,2} \d{3}°/);
      // el lienzo 3D realmente pinta algo: una captura de la zona central (sin HUD) no es un fotograma plano (un JPEG plano pesa < 3 KB)
      const shot = await page.screenshot({ type: 'jpeg', quality: 70, clip: { x: 340, y: 200, width: 600, height: 320 } });
      expect(shot.length).toBeGreaterThan(6000);
      expect(errors).toEqual([]);
    });
  }
});

type Check = (page: Page) => Promise<void>;
const score2: Check = async (p) => { await expect(p.locator('.hud .score-top span.a')).toBeVisible(); await expect(p.locator('.hud .score-top span.e')).toBeVisible(); await expect(p.locator('.hud .score-top .time')).toHaveText(/\d+:\d{2}/); };
const score1: Check = async (p) => { await expect(p.locator('.hud .score-top span.a')).toBeVisible(); await expect(p.locator('.hud .score-top span.e')).toBeHidden(); };
const zones = (labels: string[]): Check => async (p) => { await expect(p.locator('.hud .obj-row > *')).toHaveCount(labels.length); await expect(p.locator('.hud .obj-row')).toContainText(labels.join('')); };

const MODES: Array<[id: string, name: string, check: Check]> = [
  ['tdm', 'Duelo por equipos', score2],
  ['ffa', 'Todos contra todos', score1],
  ['dom', 'Dominio', async (p) => { await score2(p); await zones(['A', 'B', 'C'])(p); }],
  ['hardpoint', 'Punto móvil', async (p) => { await score2(p); await zones(['HP1'])(p); }],
  ['sd', 'Eliminación táctica', async (p) => { await zones(['A', 'B'])(p); await expect(p.locator('.hud .obj-text')).toHaveText(/\d+-\d+/); }],
  ['kc', 'Baja confirmada', score2],
  ['gun', 'Juego de armas', score1],
  ['snipers', 'Francotiradores', score2],
  ['duel', 'Duelo 1v1', async (p) => { await expect(p.locator('.hud .obj-text')).toHaveText(/\d+-\d+/); }],
];

test.describe('los modos arrancan y muestran su HUD de objetivo', () => {
  for (const [id, name, check] of MODES) {
    test(`modo ${name} (${id})`, async ({ page, errors }) => {
      await startTraining(page, 'Modos', { map: 'foundry', mode: id, bots: 1 });
      await frames(page, 20);
      await check(page);
      await expect(page.locator('#game-layer .hud .ammo .wn')).not.toBeEmpty();
      expect(errors).toEqual([]);
    });
  }

  test('el campo de tiro arranca y un disparo real a una diana cambia las estadísticas', async ({ page, errors }) => {
    await openMenu(page);
    await page.goto('./#/range');
    await page.getByRole('button', { name: 'Entrar al campo de tiro' }).click();
    await waitInGame(page);
    await lockPointer(page);
    const stat = (label: string) => page.locator('.range-live .l', { hasText: label }).locator('b');
    await expect(stat('Impactos / disparos')).toHaveText('0 / 0');
    await expect(stat('Último impacto')).toHaveText('—');

    // con ratón real: se baja un poco la mira y se barre la línea de dianas disparando hasta registrar un impacto
    const hits = async (): Promise<number> => Number((await stat('Impactos / disparos').textContent())?.split('/')[0]);
    let x = 640;
    const y = 385;
    await page.mouse.move(x, 360);
    await page.mouse.move(x, y, { steps: 3 });
    await page.mouse.down();
    for (let i = 0; i < 80 && (await hits()) === 0; i++) {
      // vaivén creciente a izquierda y derecha del frente
      x += (i % 2 === 0 ? -1 : 1) * 12 * (i + 1);
      await page.mouse.move(x, y, { steps: 4 });
      if ((await ammo(page))?.mag === 0) { await page.mouse.up(); await page.keyboard.press('KeyR'); await expect.poll(async () => (await ammo(page))?.mag ?? 0, { timeout: 10_000 }).toBeGreaterThan(0); await page.mouse.down(); }
    }
    await page.mouse.up();
    await expect.poll(hits, { message: 'al menos un impacto en una diana' }).toBeGreaterThan(0);
    await expect(stat('Último impacto')).toHaveText(/^\d+ · .+ · \d+ m$/);
    await expect(stat('Precisión')).toHaveText(/\d+ %/);
    expect(errors).toEqual([]);
  });
});
