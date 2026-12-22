import { test, expect, startOnlineMatch, waitInGame, ammo, players, lockPointer } from './support/helpers';

// serviceWorkers: 'block' en estos contextos: se cortan y simulan fallos de red y no queremos respuestas desde la caché del SW.
test.describe('reconexión durante la partida', () => {
  test('F5 en plena partida recupera el mismo asiento', async ({ browser, errors }) => {
    test.setTimeout(200_000);
    const m = await startOnlineMatch(browser, errors, { noSw: true });
    const gp = m.guest.page, hp = m.host.page;
    await lockPointer(hp);
    await gp.reload();
    await waitInGame(gp, 60_000);
    expect(gp.url()).toContain(`#/room/${m.code}`);
    // mismo asiento: no hay un jugador duplicado y nadie figura como desconectado (el lobby sigue montado bajo la partida)
    await expect(players(hp)).toHaveCount(2);
    await expect(hp.locator('.lobby .player.off')).toHaveCount(0, { timeout: 20_000 });
    await expect(hp.locator('.lobby .player', { hasText: 'Invitado' })).toHaveCount(1);
    // el invitado sigue jugando: puede capturar el puntero y disparar
    await lockPointer(gp);
    const before = (await ammo(gp))!;
    await gp.mouse.down();
    await expect.poll(async () => (await ammo(gp))!.mag, { timeout: 10_000 }).toBeLessThan(before.mag);
    await gp.mouse.up();
    // y el anfitrión lo ve en el marcador (una sola fila)
    await hp.keyboard.down('Tab');
    const sb = hp.locator('#game-layer .overlay-full', { has: hp.locator('.sb-table') });
    await expect(sb).toContainText('Invitado');
    await expect(sb.locator('tr', { hasText: 'Invitado' })).toHaveCount(1);
    await hp.keyboard.up('Tab');
    await m.host.ctx.close(); await m.guest.ctx.close();
  });

  test('perder la red unos segundos muestra el aviso de reconexión y se recupera', async ({ browser, errors }) => {
    test.setTimeout(200_000);
    const m = await startOnlineMatch(browser, errors, { noSw: true, gate: true });
    const gp = m.guest.page;
    await m.guest.net.cut();
    // al cortar la red el cliente avisa (banner .conn-lost) (context.setOffline + cierre del WebSocket abierto, que Chromium no corta por sí solo)
    await expect(gp.locator('.conn-lost')).toBeVisible({ timeout: 45_000 });
    await expect(gp.locator('.conn-lost')).toContainText(/Reconectando|Conexión perdida/);
    await m.guest.net.restore();
    await expect(gp.locator('.conn-lost')).toHaveCount(0, { timeout: 60_000 });
    await expect.poll(() => ammo(gp)).not.toBeNull();
    await expect(gp.locator('body')).toHaveClass(/in-game/);
    await expect(players(m.host.page)).toHaveCount(2);
    await expect(m.host.page.locator('.lobby .player.off')).toHaveCount(0, { timeout: 30_000 });
    await m.host.ctx.close(); await m.guest.ctx.close();
  });
});
