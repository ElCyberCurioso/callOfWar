import { describe, expect, it } from 'vitest';
import type { ClassLoadout } from '../types/content';
import {
  ATTACHMENTS, CLASS_BUDGET, DEFAULT_CLASSES, MAX_CUSTOM_CLASSES, WEAPONS, decodeLoadout, encodeLoadout,
  loadoutCost, resolveRules, sanitizeLoadout, validateLoadout,
} from './index';
import type { ValidateContext } from './types';

const ctx4: ValidateContext = { level: 4, prestige: 0, weaponLevels: {}, unlockAll: false };
const ctxAll: ValidateContext = { level: 55, prestige: 0, weaponLevels: {}, unlockAll: true };

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

describe('default classes', () => {
  it('has 5 valid classes within budget at level 4', () => {
    expect(DEFAULT_CLASSES.length).toBe(5);
    expect(DEFAULT_CLASSES.map((c) => c.name)).toEqual(['Asalto', 'Explorador', 'Francotirador', 'Apoyo', 'Especialista']);
    for (const c of DEFAULT_CLASSES) {
      const v = validateLoadout(c, ctx4);
      expect(v.errors, c.name).toEqual([]);
      expect(v.ok).toBe(true);
      expect(v.cost).toBeLessThanOrEqual(CLASS_BUDGET);
      expect(v.cost).toBe(loadoutCost(c));
    }
    expect(MAX_CUSTOM_CLASSES).toBe(10);
  });
});

describe('validateLoadout', () => {
  const base = () => clone(DEFAULT_CLASSES[0]!);

  it('rejects unknown ids, wrong slots, bad attachments', () => {
    let c = base();
    c.primary.weaponId = 'nope';
    expect(validateLoadout(c, ctx4).ok).toBe(false);

    c = base();
    c.primary.weaponId = 'sparrow_p9';
    expect(validateLoadout(c, ctxAll).ok).toBe(false);

    c = base();
    c.primary.attachments = ['optic_red_dot', 'optic_holo'];
    expect(validateLoadout(c, ctxAll).errors.join()).toMatch(/ranura/);

    c = base();
    c.primary.attachments = ['optic_precision', 'muzzle_suppressor', 'barrel_long', 'grip_vertical', 'mag_fast', 'stock_light'];
    expect(validateLoadout(c, ctxAll).ok).toBe(false);

    c = base();
    c.secondary.attachments = ['grip_vertical'];
    expect(validateLoadout(c, ctxAll).ok).toBe(false);
  });

  it('checks perk categories, lethal/tactical types and streak duplicates', () => {
    let c = base();
    c.perks = ['steady', null, null];
    expect(validateLoadout(c, ctxAll).ok).toBe(false);
    c = base();
    c.lethal = 'smoke';
    expect(validateLoadout(c, ctxAll).ok).toBe(false);
    c = base();
    c.streaks = ['recon_radar', 'recon_radar', null];
    expect(validateLoadout(c, ctxAll).ok).toBe(false);
  });

  it('checks unlocks, budget and rules', () => {
    let c = base();
    c.primary.weaponId = 'halcyon_g3';
    expect(validateLoadout(c, ctx4).errors.join()).toMatch(/desbloquead/);
    expect(validateLoadout(c, ctxAll).ok).toBe(true);

    c = clone(DEFAULT_CLASSES[2]!);
    c.primary.attachments = ['optic_precision', 'muzzle_suppressor', 'barrel_long', 'mag_extended', 'stock_light'];
    c.secondary.attachments = ['optic_holo', 'extra_laser'];
    c.perks = ['acrobat', 'focus', 'engineer'];
    c.ability = 'jammer';
    const v = validateLoadout(c, ctxAll);
    expect(v.cost).toBeGreaterThan(CLASS_BUDGET);
    expect(v.errors.join()).toMatch(/Presupuesto/);

    const rules = resolveRules('snipers');
    expect(validateLoadout(base(), { ...ctxAll, rules }).ok).toBe(false);
    expect(validateLoadout(clone(DEFAULT_CLASSES[2]!), { ...ctxAll, rules }).ok).toBe(true);
    // solo pistolas: la primaria queda deshabilitada y no se valida por reglas
    const pistols = resolveRules('tdm', {}, ['pistols_only']);
    expect(validateLoadout(base(), { ...ctxAll, rules: pistols }).ok).toBe(true);
  });

  it('rejects garbage input without throwing', () => {
    expect(validateLoadout(null as unknown as ClassLoadout, ctx4).ok).toBe(false);
    expect(validateLoadout({} as ClassLoadout, ctx4).ok).toBe(false);
  });
});

describe('sanitizeLoadout', () => {
  it('returns valid loadouts for garbage and broken input', () => {
    const inputs: unknown[] = [
      null, undefined, 42, 'x', {}, [],
      { id: 1, name: '', primary: 5, secondary: null, perks: 'x', streaks: {} },
      { ...clone(DEFAULT_CLASSES[0]!), primary: { weaponId: 'nope', attachments: ['x', 'y'], camo: 'nope' } },
      { ...clone(DEFAULT_CLASSES[0]!), perks: ['quiet', 'runner', 'steady'], streaks: ['gunship', 'gunship', 'emp_storm'] },
      { ...clone(DEFAULT_CLASSES[2]!), primary: { weaponId: 'sparrow_p9', attachments: [], camo: 'gold' } },
    ];
    for (const ctx of [ctx4, ctxAll, { ...ctx4, level: 1 }]) {
      for (const i of inputs) {
        const out = sanitizeLoadout(i, ctx);
        const v = validateLoadout(out, ctx);
        expect(v.errors, JSON.stringify(i)).toEqual([]);
      }
    }
  });

  it('keeps valid loadouts unchanged and trims over-budget ones', () => {
    for (const c of DEFAULT_CLASSES) expect(sanitizeLoadout(c, ctx4)).toEqual(c);
    const c = clone(DEFAULT_CLASSES[2]!);
    c.primary.attachments = ['optic_precision', 'muzzle_suppressor', 'barrel_long', 'mag_extended', 'stock_light'];
    c.perks = ['acrobat', 'focus', 'engineer'];
    c.ability = 'jammer';
    const out = sanitizeLoadout(c, ctxAll);
    expect(validateLoadout(out, ctxAll).ok).toBe(true);
    expect(out.primary.weaponId).toBe('atlas_r');
  });

  it('respects rules when replacing weapons', () => {
    const rules = resolveRules('snipers');
    const out = sanitizeLoadout(DEFAULT_CLASSES[0], { ...ctx4, rules });
    expect(validateLoadout(out, { ...ctx4, rules }).ok).toBe(true);
    expect(out.primary.weaponId).toBe('atlas_r');
  });

  it('fuzz: random loadouts always sanitize to valid', () => {
    let s = 12345;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)] as T;
    for (let n = 0; n < 200; n++) {
      const l = clone(DEFAULT_CLASSES[0]!);
      l.primary = { weaponId: pick(WEAPONS).id, attachments: Array.from({ length: 6 }, () => pick(ATTACHMENTS).id), camo: 'gold' };
      l.secondary = { weaponId: pick(WEAPONS).id, attachments: [pick(ATTACHMENTS).id], camo: 'nope' };
      const out = sanitizeLoadout(l, ctxAll);
      expect(validateLoadout(out, ctxAll).errors).toEqual([]);
    }
  });
});

describe('encode/decode', () => {
  it('roundtrips default classes', () => {
    for (const c of DEFAULT_CLASSES) {
      const code = encodeLoadout(c);
      expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(code.length).toBeLessThan(120);
      const d = decodeLoadout(code);
      expect(d).not.toBeNull();
      expect({ ...d!, id: c.id }).toEqual(c);
    }
  });

  it('roundtrips a maxed loadout with unicode name', () => {
    const c = clone(DEFAULT_CLASSES[1]!);
    c.name = 'Ñandú ✓ 😀';
    c.primary.attachments = ['optic_holo', 'muzzle_suppressor', 'barrel_long', 'grip_ergo', 'mag_fast'];
    c.perks = [null, 'focus', 'spectre'];
    c.ability = null;
    c.streaks = [null, null, 'emp_storm'];
    const d = decodeLoadout(encodeLoadout(c));
    expect({ ...d!, id: c.id }).toEqual(c);
  });

  it('returns null for garbage', () => {
    for (const g of ['', 'x', 'hello world', '!!!!!!!!!!!!', 'AAAAAAAAAAAAAAAA', '////++++', 'a'.repeat(1000), '💥💥💥💥💥💥💥💥']) {
      expect(decodeLoadout(g), g).toBeNull();
    }
    expect(decodeLoadout(null as unknown as string)).toBeNull();
    const good = encodeLoadout(DEFAULT_CLASSES[0]!);
    expect(decodeLoadout(good.slice(0, -3))).toBeNull();
    const mutated = (good[0] === 'A' ? 'B' : 'A') + good.slice(1);
    expect(decodeLoadout(mutated)).toBeNull();
  });
});
