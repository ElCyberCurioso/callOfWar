import { test, expect, openMenu, waitPersisted } from './support/helpers';

const SCREENS: Array<[label: string, hash: RegExp, heading: string]> = [
  ['Entrenamiento', /#\/training/, 'Entrenamiento'],
  ['Campo de tiro', /#\/range/, 'Campo de tiro'],
  ['Crear clase', /#\/classes/, 'Crear clase'],
  ['Arsenal', /#\/armory/, 'Arsenal'],
  ['Operadores', /#\/operators/, 'Operadores'],
  ['Rachas', /#\/streaks/, 'Rachas'],
  ['Desafíos', /#\/challenges/, 'Desafíos'],
  ['Perfil', /#\/profile/, 'Perfil'],
  ['Estadísticas', /#\/stats/, 'Estadísticas'],
  ['Clasificaciones', /#\/leaderboard/, 'Clasificaciones'],
  ['Ajustes', /#\/settings/, 'Ajustes'],
  ['Créditos', /#\/credits/, 'Créditos'],
];

test.describe('menú principal', () => {
  test('carga sin errores de consola y muestra el servidor en línea', async ({ page, errors }) => {
    await openMenu(page);
    await expect(page.locator('.brand')).toContainText('ZERO');
    await expect(page.locator('.version')).toContainText('v');
    expect(errors).toEqual([]);
  });

  test('cada entrada del menú abre una pantalla (sin botones muertos)', async ({ page, errors }) => {
    await openMenu(page);
    const menu = page.locator('nav.main-menu');
    // 13 entradas principales: Jugar (desplegable) + 12 pantallas
    await expect(menu.locator(':scope > button.menu-item')).toHaveCount(13);
    for (const [label, hash, heading] of SCREENS) {
      await menu.getByRole('button', { name: label, exact: true }).click();
      await expect(page).toHaveURL(hash);
      await expect(page.locator('#screen h1').first()).toHaveText(heading, { ignoreCase: true });
      await expect(page.locator('#screen')).not.toContainText('No se pudo cargar esta pantalla');
      await expect(page.locator('#screen .screen-head button.back')).toBeVisible();
      await page.locator('#screen .screen-head button.back').click();
      await expect(menu).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test('"Jugar" despliega sus 4 submenús y cada uno abre su pestaña', async ({ page, errors }) => {
    await openMenu(page);
    const menu = page.locator('nav.main-menu');
    await menu.getByRole('button', { name: /^Jugar/ }).click();
    const subs: Array<[string, string]> = [['Partida rápida', 'quick'], ['Crear sala privada', 'create'], ['Unirse a sala', 'join'], ['Explorar salas públicas', 'browse']];
    await expect(menu.locator('.sub-menu .menu-item')).toHaveCount(4);
    for (const [label, tab] of subs) {
      if (!(await menu.locator('.sub-menu').isVisible())) await menu.getByRole('button', { name: /^Jugar/ }).click();
      await menu.locator('.sub-menu').getByRole('button', { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`#/play\\?tab=${tab}`));
      await expect(page.locator('.tabs .on')).toHaveText(label);
      await page.locator('#screen .screen-head button.back').click();
    }
    expect(errors).toEqual([]);
  });

  test('cambio de idioma es → en y los ajustes persisten tras recargar', async ({ page }) => {
    await openMenu(page);
    await page.goto('./#/settings/language');
    await page.locator('.segmented button', { hasText: 'English' }).click();
    await expect(page.locator('#screen h1')).toHaveText('Settings', { ignoreCase: true });
    // ajuste de juego (FOV) en la pestaña de gráficos
    await page.getByRole('tab', { name: 'Graphics' }).click();
    const fov = page.locator('.slider', { has: page.locator('input[type=range][min="60"][max="110"]') }).locator('input');
    await fov.fill('97');
    await expect(page.locator('.slider output', { hasText: '97°' })).toBeVisible();
    await waitPersisted(page, /"fov":\s*97/);
    await page.reload();
    await page.goto('./#/');
    await expect(page.locator('nav.main-menu')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Training', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entrenamiento', exact: true })).toHaveCount(0);
    await page.goto('./#/settings/graphics');
    await page.reload();
    await expect(page.locator('.slider output', { hasText: '97°' })).toBeVisible();
    // volver a español
    await page.getByRole('tab', { name: 'Language' }).click();
    await page.locator('.segmented button', { hasText: 'Español' }).click();
    await expect(page.locator('#screen h1')).toHaveText('Ajustes', { ignoreCase: true });
  });
});
