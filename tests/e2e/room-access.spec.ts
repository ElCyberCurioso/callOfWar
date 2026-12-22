import { test, expect, newPlayer, createRoomUi, fillNameIfAsked, openMenu, players } from './support/helpers';

test.describe('acceso a salas', () => {
  test('sala con contraseña: la incorrecta no entra, la correcta sí', async ({ browser, errors }) => {
    const host = await newPlayer(browser, errors, 'host');
    const guest = await newPlayer(browser, errors, 'guest');
    const code = await createRoomUi(host.page, 'Anfitrion', { password: 'secreto1' });
    // el anfitrión ve que la sala está protegida
    await expect(host.page.getByRole('button', { name: 'Cambiar contraseña' })).toBeVisible();

    const gp = guest.page;
    await gp.goto(`./#/room/${code}`);
    await fillNameIfAsked(gp, 'Invitado');
    const dlg = gp.getByRole('dialog', { name: 'Sala protegida' });
    await expect(dlg).toBeVisible();
    await dlg.locator('input').fill('equivocada');
    await dlg.getByRole('button', { name: 'Aceptar' }).click();
    // contraseña incorrecta: se vuelve a pedir y NO se entra al lobby
    await expect(gp.getByRole('dialog', { name: 'Sala protegida' })).toBeVisible();
    await expect(gp.locator('.lobby')).toHaveCount(0);
    await expect(players(host.page)).toHaveCount(1);

    await gp.getByRole('dialog', { name: 'Sala protegida' }).locator('input').fill('secreto1');
    await gp.getByRole('dialog', { name: 'Sala protegida' }).getByRole('button', { name: 'Aceptar' }).click();
    await expect(gp.locator('.code-big')).toHaveText(code, { timeout: 20_000 });
    await expect(players(host.page)).toHaveCount(2);
    await host.ctx.close(); await guest.ctx.close();
  });

  // BUG de producto (UX): con contraseña incorrecta room.ts vuelve a abrir el diálogo sin mostrar 'Contraseña incorrecta' (err.bad_password).
  test('contraseña incorrecta muestra un mensaje de error visible', async ({ browser, errors }) => {
    const host = await newPlayer(browser, errors, 'host');
    const guest = await newPlayer(browser, errors, 'guest');
    const code = await createRoomUi(host.page, 'Anfitrion', { password: 'secreto1' });
    await guest.page.goto(`./#/room/${code}`);
    await fillNameIfAsked(guest.page, 'Invitado');
    const dlg = guest.page.getByRole('dialog', { name: 'Sala protegida' });
    await dlg.locator('input').fill('equivocada');
    await dlg.getByRole('button', { name: 'Aceptar' }).click();
    await expect(guest.page.locator('body')).toContainText('Contraseña incorrecta');
    await host.ctx.close(); await guest.ctx.close();
  });

  test('código de sala inexistente muestra un error claro', async ({ page, errors }) => {
    await page.goto('./#/room/ZZZZZZ');
    await fillNameIfAsked(page, 'Perdido').catch(() => undefined);
    await expect(page.locator('#screen')).toContainText('La sala no existe o ya se cerró.');
    await expect(page.locator('.lobby')).toHaveCount(0);
    // el error tiene salida: volver
    await page.locator('#screen .screen-head button.back').click();
    await expect(page).toHaveURL(/#\/play/);
    expect(errors.filter((e) => !/404|Failed to load resource/.test(e))).toEqual([]);
  });

  test('unirse por código o enlace desde la pestaña "Unirse a sala"', async ({ browser, errors }) => {
    const host = await newPlayer(browser, errors, 'host');
    const guest = await newPlayer(browser, errors, 'guest');
    const code = await createRoomUi(host.page, 'Anfitrion');
    const gp = guest.page;
    // se entra por el menú (servidor ya "en línea"); el enlace directo a #/play se prueba aparte, más abajo
    await openMenu(gp, 'Invitado');
    await gp.goto('./#/play?tab=join');
    await gp.getByPlaceholder('Código de sala o enlace de invitación').fill(`http://localhost:4273/#/room/${code}`);
    await gp.getByRole('button', { name: 'Unirse', exact: true }).click();
    await expect(gp.locator('.code-big')).toHaveText(code, { timeout: 20_000 });
    await gp.goto('./#/play?tab=join');
    await gp.getByPlaceholder('Código de sala o enlace de invitación').fill('!!');
    await gp.getByRole('button', { name: 'Unirse', exact: true }).click();
    await expect(gp.locator('.toast', { hasText: 'Código o enlace no válido' })).toBeVisible();
    await host.ctx.close(); await guest.ctx.close();
  });

  // BUG de producto: play.ts dibuja una sola vez y no escucha onConn. Si se abre #/play (enlace directo o recarga) antes de
  // que responda /api/health, queda para siempre "Servidor multijugador no disponible" aunque la cabecera diga "en línea".
  test('abrir #/play antes de conocer el estado del servidor muestra el formulario al conectar', async ({ browser, errors }) => {
    const p = await newPlayer(browser, errors, 'lento', { noSw: true });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await p.page.route('**/api/health*', async (route) => { await gate; await route.continue(); });
    await p.page.goto('./#/play?tab=join');
    await fillNameIfAsked(p.page, 'Lento');
    await expect(p.page.locator('.tabs .on')).toHaveText('Unirse a sala');
    release();
    await expect(p.page.locator('.top-meta')).toContainText('Servidor en línea');
    await expect(p.page.getByPlaceholder('Código de sala o enlace de invitación')).toBeVisible();
    await p.ctx.close();
  });
});
