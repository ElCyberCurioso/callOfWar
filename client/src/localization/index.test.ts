import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en, es, format, hasKey } from './index';

describe('i18n', () => {
  it('es and en have identical key sets', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
  });
  it('no empty values and matching placeholders', () => {
    const ph = (s: string): string => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const k of Object.keys(es)) {
      expect((es[k] ?? '').length, k).toBeGreaterThan(0);
      expect((en[k] ?? '').length, k).toBeGreaterThan(0);
      expect(ph(en[k] ?? ''), k).toBe(ph(es[k] ?? ''));
    }
  });
  it('formats params', () => {
    expect(format('Hola {name} {n}', { name: 'X', n: 3 })).toBe('Hola X 3');
  });
  it('every statically referenced key exists', () => {
    const root = join(__dirname, '..');
    const files: string[] = [];
    const walk = (d: string): void => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.ts$/.test(f) && !/\.test\.ts$/.test(f) && !/\.d\.ts$/.test(f)) files.push(p);
      }
    };
    for (const dir of ['ui', 'core', 'settings']) walk(join(root, dir));
    const prefixes = 'acc|act|armory|aud|cb|ch|challenges|chat|classes|common|conn|credits|ctl|death|dev|diff|end|err|fatal|game|gfx|helmet|hud|killcam|lang|leaderboard|lobby|mask|menu|name|net|notfound|operators|opt|pause|phase|play|profile|range|room|rules|settings|slot|slotkind|stat|stats|streakact|streaks|tac|training|unlock|vote|wclass|xp';
    const re = new RegExp(`'((?:${prefixes})\\.[A-Za-z_.]+)'`, 'g');
    const missing: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, 'utf8').matchAll(re)) {
        const k = m[1] as string;
        if (!hasKey(k)) missing.push(`${k} (${f.slice(root.length)})`);
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });
});
