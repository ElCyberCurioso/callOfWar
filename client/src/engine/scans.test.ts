import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PATTERN_SCAN, SCANS, scanTint, type ScanId } from './assets';

const DIR = join(import.meta.dirname, '../../public/textures');
const IDS = Object.keys(SCANS) as ScanId[];

describe('texturas escaneadas', () => {
  it('existen todos los ficheros y caben en el presupuesto de descarga', () => {
    let bytes = 0;
    for (const id of IDS)
      for (const f of [...['c', 'n', 'm'].map((k) => `lo/${id}_${k}.webp`), ...(SCANS[id].hi ? [`hi/${id}_c.webp`, `hi/${id}_n.webp`] : [])]) {
        expect(existsSync(join(DIR, f)), f).toBe(true);
        bytes += statSync(join(DIR, f)).size;
      }
    expect(bytes / 1048576).toBeLessThan(11);
  });

  it('el tinte da el color pedido con tint 1 y conserva el brillo con menos', () => {
    const [r, g, b] = scanTint('metal', 0.3, 0.1, 0.05);
    const m = SCANS.metal.mean;
    expect([r * m[0], g * m[1], b * m[2]].map((v) => Number(v.toFixed(4)))).toEqual([0.3, 0.1, 0.05]);
    const lum = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    const t = scanTint('brick', 0.3, 0.1, 0.05);
    const k = SCANS.brick.mean;
    expect(lum([t[0] * k[0], t[1] * k[1], t[2] * k[2]])).toBeCloseTo(lum([0.3, 0.1, 0.05]), 3);
  });

  it('cada patrón apunta a un escaneo que existe', () => {
    for (const id of Object.values(PATTERN_SCAN)) expect(IDS).toContain(id);
  });
});
