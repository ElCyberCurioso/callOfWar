import { test, expect, newPlayer, createRoomUi, fillNameIfAsked, waitInGame, lockPointer, ammo, players, openMenu } from './support/helpers';
import type { Page } from '@playwright/test';

const XSS = '<img src=x onerror="window.__xss=1"><b>negrita</b>';

async function setTimeLimit(page: Page, sec: number): Promise<void> {
  const input = page.getByLabel('Tiempo (s)');
  await input.fill(String(sec));
  await input.blur();
  await expect(input).toHaveValue(String(sec));
}

test.describe('sala privada (dos contextos independientes)', () => {
  test('lobby, chat seguro, partida con ratón real, resultados, vuelta a la sala y segunda partida', async ({ browser, errors }) => {
    test.setTimeout(300_000);
    const host = await newPlayer(browser, errors, 'host');
    const guest = await newPlayer(browser, errors, 'guest');
    const hp = host.page, gp = guest.page;

    // --- crear sala y leer el enlace de invitación (portapapeles real en Chromium/Edge)
    const code = await createRoomUi(hp, 'Anfitrion', { roomName: 'Sala E2E' });
    expect(code).toMatch(/^[A-Z0-9]{4,8}$/);
    let invite = hp.url();
    if (browser.browserType().name() === 'chromium') {
      await hp.getByRole('button', { name: 'Copiar enlace' }).click();
      invite = await hp.evaluate(() => navigator.clipboard.readText());
    }
    expect(invite).toContain(`#/room/${code}`);

    // --- el segundo jugador abre el enlace en su propio contexto: pide nombre y entra al lobby
    await gp.goto(invite);
    await fillNameIfAsked(gp, 'Invitado');
    await expect(gp.locator('.code-big')).toHaveText(code, { timeout: 20_000 });
    await expect(players(hp)).toHaveCount(2);
    await expect(players(gp)).toHaveCount(2);
    for (const p of [hp, gp]) {
      await expect(p.locator('.lobby .player', { hasText: 'Anfitrion' })).toBeVisible();
      await expect(p.locator('.lobby .player', { hasText: 'Invitado' })).toBeVisible();
    }
    // sólo el anfitrión ve los controles de anfitrión
    await expect(hp.getByRole('button', { name: 'Iniciar partida' })).toBeVisible();
    await expect(gp.getByRole('button', { name: 'Iniciar partida' })).toHaveCount(0);

    // --- listo: lo ven ambos
    await gp.getByRole('button', { name: 'Estoy listo' }).click();
    await expect(hp.locator('.lobby .player', { hasText: 'Invitado' }).locator('.ready')).toBeVisible();
    await expect(gp.locator('.lobby .player.me .ready')).toBeVisible();

    // --- chat: el HTML se muestra como texto, no se inyecta
    await gp.getByPlaceholder('Escribe un mensaje…').fill(XSS);
    await gp.getByPlaceholder('Escribe un mensaje…').press('Enter');
    for (const p of [hp, gp]) {
      await expect(p.locator('.chat-log .l', { hasText: 'negrita' })).toContainText(XSS);
      await expect(p.locator('.chat-log img, .chat-log b:not(:first-child)')).toHaveCount(0);
      expect(await p.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    }
    await hp.getByPlaceholder('Escribe un mensaje…').fill('hola desde el anfitrión');
    await hp.getByPlaceholder('Escribe un mensaje…').press('Enter');
    await expect(gp.locator('.chat-log')).toContainText('hola desde el anfitrión');

    // --- partida corta (60 s) para poder ver los resultados
    await setTimeLimit(hp, 60);
    await hp.getByRole('button', { name: 'Iniciar partida' }).click();
    await Promise.all([waitInGame(hp, 90_000), waitInGame(gp, 90_000)]);

    // --- el marcador (Tab, con el puntero capturado) lista a los dos
    for (const p of [hp, gp]) {
      await lockPointer(p);
      await p.keyboard.down('Tab');
      const sb = p.locator('#game-layer .overlay-full', { has: p.locator('.sb-table') });
      await expect(sb).toContainText('Anfitrion');
      await expect(sb).toContainText('Invitado');
      await p.keyboard.up('Tab');
      await expect(p.locator('#game-layer .sb-table')).toHaveCount(0);
    }

    // --- ratón REAL online: capturar puntero y disparar consume munición y se mantiene tras la reconciliación
    for (const p of [hp, gp]) {
      const before = (await ammo(p))!;
      await p.mouse.down({ button: 'left' });
      await expect.poll(async () => (await ammo(p))!.mag, { timeout: 10_000 }).toBeLessThan(before.mag);
      await p.mouse.up({ button: 'left' });
      const after = (await ammo(p))!.mag;
      await p.waitForTimeout(1200); // varias confirmaciones del servidor: la predicción no debe revertirse
      expect((await ammo(p))!.mag).toBeLessThanOrEqual(after);
      expect((await ammo(p))!.mag).toBeLessThan(before.mag);
    }

    // --- fin por límite de tiempo: ambos ven los resultados
    for (const p of [hp, gp]) {
      await expect(p.getByRole('dialog', { name: 'Fin de la partida' })).toBeVisible({ timeout: 120_000 });
      await expect(p.getByRole('dialog', { name: 'Fin de la partida' })).toContainText('MARCADOR FINAL', { ignoreCase: true });
      await expect(p.getByRole('dialog', { name: 'Fin de la partida' })).toContainText('Invitado');
      await expect(p.getByRole('dialog', { name: 'Fin de la partida' })).toContainText('Anfitrion');
    }

    // --- volver a la misma sala
    for (const p of [hp, gp]) await p.getByRole('dialog', { name: 'Fin de la partida' }).getByRole('button', { name: 'Continuar' }).click();
    for (const p of [hp, gp]) {
      await expect(p.locator('body')).not.toHaveClass(/in-game/, { timeout: 30_000 });
      await expect(p.locator('.code-big')).toHaveText(code);
      expect(p.url()).toContain(`#/room/${code}`);
      await expect(players(p)).toHaveCount(2);
    }

    // --- segunda partida. Al volver, la sala sigue 'Finalizada' hasta que acaba la ventana de revancha del servidor;
    // iniciar antes devuelve 'Acción no válida ahora mismo' (la UI deja el botón activo: ver informe).
    for (const p of [hp, gp]) await expect(p.locator('.lobby .row.between .mono.muted').first()).toContainText('En espera', { timeout: 45_000 });
    const readyBtn = gp.getByRole('button', { name: 'Estoy listo' });
    if (await readyBtn.isVisible()) await readyBtn.click();
    await expect(hp.locator('.lobby .player', { hasText: 'Invitado' }).locator('.ready')).toBeVisible();
    await hp.getByRole('button', { name: 'Iniciar partida' }).click();
    await Promise.all([waitInGame(hp, 90_000), waitInGame(gp, 90_000)]);
    await lockPointer(gp);
    expect(errors.filter((e) => !/WebSocket|ws:\/\//i.test(e))).toEqual([]);
    await host.ctx.close();
    await guest.ctx.close();
  });
});
