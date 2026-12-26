import { describe, expect, it } from 'vitest';
import { levelFromXp, weaponLevelFromXp, MAX_LEVEL, WEAPON_MAX_LEVEL, WEAPONS, xpToAdvance } from '@zf/shared/content/index';
import { isLocalHost } from './localHost';
import { createProfile } from './model';
import {
  applyPreset, cleanProfile, exportBackup, parseBackup, validName, weaponSpan, weaponXpFromLevel, withRequirement,
  xpFromLevel, type Snapshot,
} from './devTools';

const NOW = 1_800_000_000_000;
const snap = (p = createProfile('Ana', NOW, 'g-1')): Snapshot => ({ profile: p, classes: Array(10).fill(null), activeClass: 'default_assault', range: {}, rangeTests: {} });

describe('isLocalHost', () => {
  it('solo acepta el propio equipo', () => {
    for (const h of ['localhost', '127.0.0.1', '::1', '[::1]', 'LOCALHOST']) expect(isLocalHost(h), h).toBe(true);
    for (const h of ['', 'example.com', 'localhost.example.com', '127.0.0.1.nip.io', '192.168.1.20', '0.0.0.0', 'user.github.io']) expect(isLocalHost(h), h).toBe(false);
  });
});

describe('nivel y XP', () => {
  it('va y vuelve en todos los niveles', () => {
    for (let l = 1; l <= MAX_LEVEL; l++) {
      expect(levelFromXp(xpFromLevel(l)).level).toBe(l);
      const top = levelFromXp(xpFromLevel(l, 1e9));
      expect(top.level).toBe(l);
      if (l < MAX_LEVEL) expect(top.xpIntoLevel).toBe(xpToAdvance(l) - 1);
    }
    expect(levelFromXp(xpFromLevel(999)).level).toBe(MAX_LEVEL);
    expect(xpFromLevel(-3, -10)).toBe(0);
  });
  it('lo mismo con las armas', () => {
    for (let l = 1; l <= WEAPON_MAX_LEVEL; l++) {
      expect(weaponLevelFromXp(weaponXpFromLevel(l)).level).toBe(l);
      expect(weaponLevelFromXp(weaponXpFromLevel(l, 1e9)).level).toBe(l);
    }
    expect(weaponSpan(WEAPON_MAX_LEVEL)).toBe(0);
  });
  it('pedir un requisito sube pero nunca baja', () => {
    const p = { ...createProfile('a', NOW), xp: xpFromLevel(30, 40), prestige: 2 };
    expect(withRequirement(p, 12).xp).toBe(p.xp);
    expect(levelFromXp(withRequirement(p, 32).xp).level).toBe(32);
    expect(withRequirement(p, 1, 5).prestige).toBe(5);
    expect(withRequirement(p, 1, 1).prestige).toBe(2);
  });
});

describe('preajustes', () => {
  const base = { ...createProfile('Ana', NOW, 'g-1'), account: { id: 'a', token: 'secreto', name: 'Ana' } };
  it('conservan identidad y cuenta', () => {
    for (const id of ['fresh', 'mid', 'max'] as const) {
      const p = applyPreset(base, id, NOW);
      expect([p.name, p.guestId, p.account?.token]).toEqual(['Ana', 'g-1', 'secreto']);
    }
  });
  it('todo desbloqueado deja todo al máximo', () => {
    const p = applyPreset(base, 'max', NOW);
    expect([levelFromXp(p.xp).level, p.prestige]).toEqual([MAX_LEVEL, 10]);
    for (const w of WEAPONS) expect(weaponLevelFromXp(p.weaponXp[w.id] ?? 0).level).toBe(WEAPON_MAX_LEVEL);
    expect(p.event.done).toBe(true);
    expect(applyPreset(p, 'fresh', NOW).xp).toBe(0);
  });
});

describe('copia de seguridad', () => {
  const s = snap({ ...applyPreset(createProfile('Ana', NOW, 'g-1'), 'mid', NOW), account: { id: 'a', token: 'secreto-1', name: 'Ana' } });
  const keep = snap({ ...createProfile('Bea', NOW, 'g-2'), account: { id: 'b', token: 'secreto-2', name: 'Bea' } });

  it('no exporta la cuenta ni su token', () => {
    const text = exportBackup(s, NOW);
    expect(text).not.toContain('secreto-1');
    expect(JSON.parse(text).profile.account).toBeUndefined();
  });
  it('importa lo exportado y conserva cuenta e identidad actuales', () => {
    const r = parseBackup(exportBackup(s, NOW), keep)!;
    expect(r.profile.account?.token).toBe('secreto-2');
    expect(r.profile.guestId).toBe('g-2');
    expect(r.profile.name).toBe('Ana');
    expect(r.profile.xp).toBe(s.profile.xp);
    expect(r.profile.weaponXp).toEqual(s.profile.weaponXp);
    expect(r.profile.totals).toEqual(s.profile.totals);
    expect(r.profile.history).toEqual(s.profile.history);
    expect(r.profile.challenges.permanent).toEqual(s.profile.challenges.permanent);
  });
  it('rechaza lo que no es un perfil', () => {
    for (const bad of ['', 'x', '[]', '{}', '{"profile":{}}', '{"profile":{"version":9}}', ' '.repeat(2_000_001)]) expect(parseBackup(bad, keep)).toBeNull();
  });
  it('sanea valores fuera de rango o inventados', () => {
    const p = cleanProfile({
      version: 1, name: '<img src=x>', xp: -5, prestige: 99, account: { id: 'x', token: 'ajeno', name: 'x' }, guestId: 'otro',
      cosmetics: { emblem: 'nope', operator: '__proto__', uniformColor: 'red;}', helmet: 'x', gloves: 'gold' },
      weaponXp: { inventada: 5, [WEAPONS[0]!.id]: -1 }, weaponCamos: { [WEAPONS[0]!.id]: 'nope' }, totals: { kills: -3, deaths: 'muchas' },
      history: [null, 7, { modeId: 'nope' }], training: 'hola', eventGrants: ['emblem:nope', 'weapon:x'],
    }, keep.profile);
    expect([p.name, p.guestId, p.account?.token]).toEqual(['Bea', 'g-2', 'secreto-2']);
    expect([p.xp, p.prestige]).toEqual([0, 10]);
    expect(p.cosmetics).toMatchObject({ emblem: 'emblem_chevron', operator: 'tactical_black', uniformColor: null, helmet: null, gloves: 'gold' });
    expect(p.weaponXp).toEqual({ [WEAPONS[0]!.id]: 0 });
    expect(p.weaponCamos).toEqual({});
    expect([p.totals.kills, p.totals.deaths]).toEqual([0, 0]);
    expect(p.history).toEqual([]);
    expect(p.training.kills).toBe(0);
    expect(p.eventGrants).toEqual([]);
  });
  it('sanea clases y récords', () => {
    const w = WEAPONS[0]!.id;
    const r = parseBackup(JSON.stringify({
      profile: { version: 1 }, classes: [{ primary: { weaponId: 'nope' }, secondary: {}, streaks: ['nope', 'gunship', 'gunship'] }, 'x'],
      range: { [w]: { bestScore: -2, bestAccuracy: 7, runs: 0 }, nope: {} }, rangeTests: { precision: { weaponId: 'nope' } },
    }), keep)!;
    expect(r.classes).toHaveLength(10);
    expect(r.classes[0]?.id).toBe('custom_1');
    expect(r.classes[0]?.streaks).toEqual([null, 'gunship', null]);
    expect(r.classes[1]).toBeNull();
    expect(r.range).toEqual({ [w]: { weaponId: w, bestScore: 0, bestAccuracy: 1, bestTtkMs: 0, runs: 1, at: 0 } });
    expect(r.rangeTests).toEqual({});
  });
  it('valida nombres', () => {
    expect(validName('  Eva_1 ')).toBe('Eva_1');
    expect(validName('a')).toBeNull();
    expect(validName('<b>')).toBeNull();
  });
});
