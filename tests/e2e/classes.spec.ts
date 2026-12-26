import { test, expect, openMenu, waitPersisted } from './support/helpers';
import type { Page } from '@playwright/test';

const slot = (p: Page, n: number) => p.locator('#screen button.card', { hasText: new RegExp(`^${n}\\. `) });
const weaponCard = (p: Page, kind: string) => p.locator('#screen .card', { has: p.locator('.field-label', { hasText: kind }) });
const lethal = (p: Page) => p.locator('#screen [data-slot="lethal"]');

async function openEditor(page: Page): Promise<void> {
  await openMenu(page);
  await page.goto('./#/classes');
  await slot(page, 1).click();
  await page.getByRole('button', { name: 'Crear clase', exact: true }).click();
  await expect(weaponCard(page, 'Primaria').locator('.t')).toHaveText('AX-14');
}

test.describe('editor de clases', () => {
  test('cambiar el arma primaria, guardar y recargar: persiste', async ({ page, errors }) => {
    await openEditor(page);
    await weaponCard(page, 'Primaria').getByRole('button', { name: 'Cambiar' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.locator('button.card', { hasText: 'VX-9' }).click();
    await dlg.getByRole('button', { name: 'Usar arma' }).click();
    await expect(dlg).toHaveCount(0);
    await expect(weaponCard(page, 'Primaria').locator('.t')).toHaveText('VX-9');

    await waitPersisted(page, /"weaponId":\s*"vx9"/);
    await page.reload();
    await expect(weaponCard(page, 'Primaria').locator('.t')).toHaveText('VX-9');
    await expect(slot(page, 1)).toContainText('VX-9');
    expect(errors).toEqual([]);
  });

  test('código compartido: exportar e importar en otra ranura; un código inválido se rechaza', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'lee el portapapeles con permisos de Chromium');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await openEditor(page);
    const name = page.locator('#screen .panel', { has: page.locator('.panel-title', { hasText: 'Nombre de la clase' }) }).locator('input');
    await name.fill('Exportada');
    let chosen = (await lethal(page).getAttribute('data-value')) ?? '';
    expect(chosen).not.toBe('');
    await lethal(page).click();
    const picker = page.getByRole('dialog');
    await expect(picker.locator(`[role="radio"][data-value="${chosen}"]`)).toHaveAttribute('aria-checked', 'true');
    // Con el perfil recién creado puede haber una sola letal desbloqueada.
    const other = picker.locator(`[role="radio"]:not(.locked):not([data-value="${chosen}"])`);
    if (await other.count()) {
      chosen = (await other.first().getAttribute('data-value')) ?? '';
      await other.first().click();
    }
    await picker.getByRole('button', { name: 'Equipar' }).click();
    await expect(picker).toHaveCount(0);
    await expect(lethal(page)).toHaveAttribute('data-value', chosen);

    // se recarga antes de exportar: comprueba además que la clase guardada es la que se exporta
    await waitPersisted(page, /Exportada/);
    await page.reload();
    await expect(name).toHaveValue('Exportada');
    await page.getByRole('button', { name: 'Copiar código' }).click();
    const code = await page.evaluate(() => navigator.clipboard.readText());
    expect(code.length).toBeGreaterThan(8);

    await slot(page, 2).click();
    await page.getByRole('button', { name: 'Importar código' }).click();
    await page.getByRole('dialog').locator('input').fill(code);
    await page.getByRole('dialog').getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.locator('.toast', { hasText: 'Clase importada' })).toBeVisible();
    await expect(slot(page, 2)).toContainText('Exportada');
    await expect(lethal(page)).toHaveAttribute('data-value', chosen);

    await slot(page, 3).click();
    await page.getByRole('button', { name: 'Importar código' }).click();
    await page.getByRole('dialog').locator('input').fill('esto-no-es-un-codigo');
    await page.getByRole('dialog').getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.locator('.toast', { hasText: /Código de clase/ })).toBeVisible();
    await expect(slot(page, 3)).toContainText('Vacía');
  });

  // BUG de producto: classes.ts drawEditor() captura "existing"; editar la clase no vuelve a dibujar las acciones,
  // así que "Copiar código" (y "Duplicar") usan la versión anterior a los cambios hasta recargar o cambiar de ranura.
  test('copiar código justo después de editar exporta los cambios', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'lee el portapapeles con permisos de Chromium');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await openEditor(page);
    await page.locator('#screen .panel', { has: page.locator('.panel-title', { hasText: 'Nombre de la clase' }) }).locator('input').fill('Exportada');
    await page.getByRole('button', { name: 'Copiar código' }).click();
    const code = await page.evaluate(() => navigator.clipboard.readText());
    await slot(page, 2).click();
    await page.getByRole('button', { name: 'Importar código' }).click();
    await page.getByRole('dialog').locator('input').fill(code);
    await page.getByRole('dialog').getByRole('button', { name: 'Aceptar' }).click();
    await expect(slot(page, 2)).toContainText('Exportada');
  });
});
