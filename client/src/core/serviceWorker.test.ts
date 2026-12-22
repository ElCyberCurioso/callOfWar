import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashFiles, listPrecacheFiles, renderServiceWorker } from '../../sw/plugin';

describe('Service Worker generado', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'zf-sw-'));
    mkdirSync(join(dir, 'assets'));
    for (const f of ['index.html', '404.html', 'sw.js', 'favicon.svg', 'assets/a-1.js', 'assets/a-1.js.map']) writeFileSync(join(dir, f), f);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('precarga el build sin mapas de código, sin sw.js y sin 404.html', () => {
    expect(listPrecacheFiles(dir)).toEqual(['assets/a-1.js', 'favicon.svg', 'index.html']);
  });

  it('la versión es estable y cambia si cambia cualquier fichero o la plantilla', () => {
    const files = listPrecacheFiles(dir);
    const v1 = hashFiles(dir, files, 'plantilla');
    expect(hashFiles(dir, files, 'plantilla')).toBe(v1);
    expect(hashFiles(dir, files, 'otra')).not.toBe(v1);
    writeFileSync(join(dir, 'favicon.svg'), 'cambiado');
    expect(hashFiles(dir, files, 'plantilla')).not.toBe(v1);
  });

  it('la plantilla real queda sin marcadores y es JavaScript válido', () => {
    const template = readFileSync(fileURLToPath(new URL('../../sw/sw.template.js', import.meta.url)), 'utf8');
    const out = renderServiceWorker(template, 'v$&1', ['index.html', "assets/raro'$&.js"]);
    expect(out).not.toMatch(/__VERSION__|__FILES__/);
    expect(out).toContain('"v$&1"');
    expect(() => new Function('self', 'caches', out)).not.toThrow();
  });
});
