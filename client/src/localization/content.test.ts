/** Contenido en inglés: cobertura completa, orden intacto, vuelta al español y errores de clase. */
import { afterEach, describe, expect, it } from 'vitest';
import * as C from '@zf/shared/content/index';
import { CHALLENGE_TEMPLATES, generateDailyChallenges, generateWeeklyChallenges } from '@zf/shared/content/challenges';
import { MAP_INFOS, RANGE_MAP_INFO } from '@zf/shared/maps/index';
import type { ClassLoadout } from '@zf/shared/types/content';
import { setLanguage } from './index';
import * as EN from './content.en';
import { loadoutErrorText, mapText } from './content';

afterEach(() => setLanguage('es'));

const TABLES: Array<[string, readonly { id: string }[], EN.Table, string | null]> = [
  ['attachments', C.ATTACHMENTS, EN.ATTACHMENTS_EN, 'description'], ['perks', C.PERKS, EN.PERKS_EN, 'description'], ['abilities', C.ABILITIES, EN.ABILITIES_EN, 'description'],
  ['streaks', C.STREAKS, EN.STREAKS_EN, 'description'], ['equipment', C.EQUIPMENT, EN.EQUIPMENT_EN, 'description'], ['modes', C.MODES, EN.MODES_EN, 'description'],
  ['mutators', C.MUTATORS, EN.MUTATORS_EN, 'description'], ['medals', C.MEDALS, EN.MEDALS_EN, 'description'], ['operators', C.OPERATORS, EN.OPERATORS_EN, 'description'],
  ['camos', C.CAMOS, EN.CAMOS_EN, null], ['emblems', C.EMBLEMS, EN.EMBLEMS_EN, null], ['cards', C.CARDS, EN.CARDS_EN, 'title'], ['gloves', C.GLOVES, EN.GLOVES_EN, null],
  ['classes', C.DEFAULT_CLASSES, EN.CLASSES_EN, null],
];
const snapshot = (): string => JSON.stringify([C.WEAPONS, C.CHALLENGES, CHALLENGE_TEMPLATES, ...TABLES.map((x) => x[1])]);
const SPANISH = /[áéíóúñ¿¡]|\b(con|una|los|las|del|para|bajas|enemigos?)\b/i;

describe('english content', () => {
  it.each(TABLES)('%s: every id has its text and no entry is orphaned', (_n, items, table, second) => {
    expect(Object.keys(table).sort()).toEqual(items.map((x) => x.id).sort());
    setLanguage('en');
    for (const x of items as Array<{ id: string } & Record<string, string>>) {
      expect(x.name, x.id).toBe(table[x.id]![0]);
      if (second) expect(x[second], x.id).toBe(table[x.id]![1]);
    }
  });

  it('nothing shown is left in Spanish: weapons, challenges and maps', () => {
    setLanguage('en');
    const texts = [
      ...C.WEAPONS.map((w) => w.description), ...C.CHALLENGES.flatMap((c) => [c.name, c.description]),
      ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [...generateDailyChallenges(n), ...generateWeeklyChallenges(n)]).flatMap((c) => [c.name, c.description]),
      ...[...MAP_INFOS, RANGE_MAP_INFO].flatMap((m) => { const x = mapText(m.id, m); expect(x.description, m.id).not.toBe(m.description); return [x.name, x.description]; }),
    ];
    for (const x of texts) { expect(x).not.toMatch(SPANISH); expect(x).not.toMatch(/\{\w\}/); }
    for (const w of C.WEAPONS) expect(EN.WEAPON_DESC[w.id], w.id).toBeTruthy();
    for (const pool of [CHALLENGE_TEMPLATES.daily, CHALLENGE_TEMPLATES.weekly]) for (const x of pool) expect(x.desc).not.toMatch(SPANISH);
  });

  it('keeps ids, order and share codes, and Spanish comes back exactly', () => {
    const before = snapshot();
    const code = C.encodeLoadout(C.DEFAULT_CLASSES[1]!);
    const ids = TABLES.map((x) => x[1].map((i) => i.id).join());
    setLanguage('en');
    expect(snapshot()).not.toBe(before);
    expect(TABLES.map((x) => x[1].map((i) => i.id).join())).toEqual(ids);
    expect({ ...C.decodeLoadout(code), id: '', name: '' }).toEqual({ ...C.DEFAULT_CLASSES[1], id: '', name: '' });
    setLanguage('es');
    expect(snapshot()).toBe(before);
  });

  it('translates every class error', () => {
    setLanguage('en');
    const base = structuredClone(C.DEFAULT_CLASSES[0]!);
    const ctx = { level: 1, prestige: 0, weaponLevels: {}, unlockAll: false };
    const bad: unknown[] = [
      null,
      { ...base, id: '', name: '', perks: [], streaks: [], ability: 'nope', lethal: 'nope', tactical: 'frag', primary: undefined, secondary: { weaponId: 'nope', attachments: [], camo: 'x' } },
      { ...base, perks: ['spectre', 'nope', null], streaks: ['emp_storm', 'emp_storm', 'nope'], ability: 'jammer', lethal: 'remote_charge',
        primary: { weaponId: 'hades_44', attachments: 'x', camo: 'gold' }, secondary: { weaponId: 'sparrow_p9', attachments: ['nope', 'optic_red_dot', 'optic_red_dot', 'optic_holo', 'grip_vertical', 'mag_fast'], camo: 'nope' } },
      { ...base, primary: { weaponId: 'atlas_r', attachments: ['optic_precision', 'barrel_long', 'mag_extended', 'stock_stabilized', 'extra_laser'], camo: 'none' } },
    ];
    const rules = C.resolveRules('tdm', { allowedWeaponClasses: ['pistol', 'smg'] }, []);
    const errors = bad.flatMap((l) => [...C.validateLoadout(l as ClassLoadout, ctx).errors, ...C.validateLoadout(l as ClassLoadout, { ...ctx, rules }).errors]);
    expect(new Set(errors).size).toBeGreaterThan(20);
    for (const e of errors) expect(loadoutErrorText(e), e).not.toBe(e);
    setLanguage('es');
    expect(loadoutErrorText('Clase inválida')).toBe('Clase inválida');
  });
});
