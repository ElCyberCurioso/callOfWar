import { describe, expect, it } from 'vitest';
import type { HitZone, StatModKey, WeaponClass } from '../types/content';
import {
  ABILITIES, ABILITY_BY_ID, ATTACHMENTS, ATTACHMENT_BY_ID, CAMOS, CARDS, EMBLEMS, EQUIPMENT, GUN_GAME_PROGRESSION,
  HIGHER_IS_BETTER, MEDALS, MODES, MUTATORS, OPERATORS, PERKS, QUICK_MESSAGES, STREAKS, WEAPONS, WEAPON_BY_ID,
  BOT_DIFFICULTY_PARAMS, BOT_PROFILES, BOT_NAMES, DEFAULT_COSMETICS, DEFAULT_RULES, HARDCORE_PATCH, resolveRules,
  modEffect, shotsToKill, bulletsToKill, weaponDamageAt, timeToKillMs, MODE_BY_ID, MODE_PARAMS,
} from './index';
import { ATTACHMENT_SLOTS } from './attachments';

function unique(ids: string[]) {
  expect(new Set(ids).size).toBe(ids.length);
}

describe('weapons', () => {
  it('has exact class counts', () => {
    const counts: Record<WeaponClass, number> = { ar: 4, smg: 3, sniper: 2, shotgun: 2, lmg: 2, tactical: 2, pistol: 3 };
    expect(WEAPONS.length).toBe(18);
    for (const [cls, n] of Object.entries(counts)) {
      expect(WEAPONS.filter((w) => w.class === cls).length, cls).toBe(n);
    }
  });

  it('ids are unique and slots are right', () => {
    unique(WEAPONS.map((w) => w.id));
    for (const w of WEAPONS) expect(w.slot).toBe(w.class === 'pistol' ? 'secondary' : 'primary');
    for (const w of WEAPONS) expect(WEAPON_BY_ID[w.id]).toBe(w);
  });

  it('has burst, bolt and semi fire modes with proper params', () => {
    expect(WEAPONS.some((w) => w.fireMode === 'burst')).toBe(true);
    expect(WEAPONS.some((w) => w.fireMode === 'bolt')).toBe(true);
    expect(WEAPONS.some((w) => w.fireMode === 'semi')).toBe(true);
    for (const w of WEAPONS.filter((w) => w.fireMode === 'burst')) {
      expect(w.burstCount).toBeGreaterThan(1);
      expect(w.burstDelayMs).toBeGreaterThan(0);
    }
    for (const w of WEAPONS.filter((w) => w.class === 'shotgun')) expect(w.pellets).toBe(8);
  });

  it('allowed attachments exist, match slots and are unique', () => {
    for (const w of WEAPONS) {
      unique(w.allowedAttachments);
      for (const id of w.allowedAttachments) {
        const a = ATTACHMENT_BY_ID[id];
        expect(a, `${w.id}:${id}`).toBeDefined();
        expect(w.attachmentSlots).toContain(a!.slot);
      }
      for (const s of w.attachmentSlots) {
        expect(w.allowedAttachments.some((id) => ATTACHMENT_BY_ID[id]!.slot === s)).toBe(true);
      }
    }
  });

  it('has a weapon of each class at level 1-4 and spreads unlock levels up to 40', () => {
    for (const cls of ['ar', 'smg', 'sniper', 'shotgun', 'lmg', 'tactical', 'pistol']) {
      expect(WEAPONS.some((w) => w.class === cls && w.unlockLevel >= 1 && w.unlockLevel <= 4), cls).toBe(true);
    }
    const max = Math.max(...WEAPONS.map((w) => w.unlockLevel));
    expect(max).toBeLessThanOrEqual(40);
    expect(max).toBeGreaterThanOrEqual(30);
  });

  it('models are distinct and colors are hex', () => {
    const sigs = WEAPONS.map((w) =>
      JSON.stringify([w.model.body, w.model.magType, w.model.stock, w.model.handguard, w.model.primaryColor, w.model.secondaryColor]),
    );
    unique(sigs);
    for (const w of WEAPONS) {
      expect(w.model.primaryColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(w.model.secondaryColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(w.description.length).toBeGreaterThan(10);
    }
  });

  it('stats are within sane balance ranges', () => {
    for (const w of WEAPONS) {
      const s = w.stats;
      expect(s.minDamage, w.id).toBeLessThanOrEqual(s.damage);
      expect(s.rangeStart).toBeLessThan(s.rangeEnd);
      expect(s.rangeEnd).toBeLessThanOrEqual(s.maxRange);
      expect(s.adsMs).toBeGreaterThanOrEqual(120);
      expect(s.adsMs).toBeLessThanOrEqual(450);
      expect(s.moveSpeedMult).toBeGreaterThanOrEqual(0.88);
      expect(s.moveSpeedMult).toBeLessThanOrEqual(1.05);
      expect(s.recoilVert).toBeGreaterThanOrEqual(0.3);
      expect(s.recoilVert).toBeLessThanOrEqual(1.6);
      expect(s.recoilHoriz).toBeGreaterThanOrEqual(0.1);
      expect(s.recoilHoriz).toBeLessThanOrEqual(0.8);
      expect(s.recoilRecovery).toBeGreaterThanOrEqual(8);
      expect(s.recoilRecovery).toBeLessThanOrEqual(20);
      expect(s.hipSpread).toBeGreaterThanOrEqual(2);
      expect(s.hipSpread).toBeLessThanOrEqual(8);
      expect(s.adsSpread).toBeLessThanOrEqual(0.4);
      expect(s.soundRange).toBeGreaterThanOrEqual(55);
      expect(s.soundRange).toBeLessThanOrEqual(120);
    }
  });

  it('shots to kill at 0 m (chest) match the intended ranges', () => {
    const ranges: Record<WeaponClass, [number, number]> = {
      ar: [3, 4], smg: [3, 4], sniper: [1, 2], shotgun: [1, 1], lmg: [3, 4], tactical: [3, 5], pistol: [2, 6],
    };
    for (const w of WEAPONS) {
      const n = shotsToKill(w, 0, 'chest');
      const [lo, hi] = ranges[w.class];
      expect(n, `${w.id} chest`).toBeGreaterThanOrEqual(lo);
      expect(n, `${w.id} chest`).toBeLessThanOrEqual(hi);
    }
  });

  it('snipers: bolt one-shots chest and head, two shots on limbs', () => {
    const bolt = WEAPONS.filter((w) => w.class === 'sniper' && w.fireMode === 'bolt');
    expect(bolt.length).toBeGreaterThan(0);
    for (const w of bolt) {
      for (const d of [0, 50, 150]) {
        expect(shotsToKill(w, d, 'chest')).toBe(1);
        expect(shotsToKill(w, d, 'head')).toBe(1);
        expect(shotsToKill(w, d, 'stomach')).toBe(1);
      }
      expect(shotsToKill(w, 0, 'limb')).toBe(2);
    }
    const semi = WEAPON_BY_ID['longinus_sa50']!;
    expect(shotsToKill(semi, 0, 'chest')).toBe(2);
    expect(shotsToKill(semi, 0, 'head')).toBe(1);
  });

  it('shotguns: one shot <= 6 m (pump), harmless beyond 18 m', () => {
    const pump = WEAPON_BY_ID['striker_m3']!;
    expect(shotsToKill(pump, 6, 'chest')).toBe(1);
    for (const w of WEAPONS.filter((w) => w.class === 'shotgun')) {
      expect(w.pellets! * weaponDamageAt(w, 18, 'chest')).toBeLessThan(40);
      expect(shotsToKill(w, 0, 'chest')).toBe(1);
    }
  });

  it('class feel: AR 5 shots at range, SMG 6 at range, bursts need two bursts close', () => {
    expect(shotsToKill(WEAPON_BY_ID['ax14']!, 60, 'chest')).toBe(5);
    expect(shotsToKill(WEAPON_BY_ID['vx9']!, 40, 'chest')).toBe(6);
    const vec = WEAPON_BY_ID['vectoris']!;
    expect(Math.ceil(bulletsToKill(vec, 0) / (vec.burstCount ?? 3))).toBe(2);
    expect(timeToKillMs(vec, 0)).toBeGreaterThan(0);
    expect(shotsToKill(WEAPON_BY_ID['hades_44']!, 0, 'head')).toBe(1);
    const zones: HitZone[] = ['head', 'chest', 'stomach', 'limb'];
    for (const w of WEAPONS) {
      expect(w.zoneMult.head).toBeGreaterThanOrEqual(1.25);
      expect(zones.every((z) => w.zoneMult[z] > 0)).toBe(true);
    }
  });
});

describe('attachments', () => {
  it('cover all required slots and unique ids', () => {
    unique(ATTACHMENTS.map((a) => a.id));
    const bySlot = (s: string) => ATTACHMENTS.filter((a) => a.slot === s).length;
    expect(bySlot('optic')).toBe(4);
    expect(bySlot('muzzle')).toBe(3);
    expect(bySlot('barrel')).toBe(4);
    expect(bySlot('grip')).toBe(3);
    expect(bySlot('magazine')).toBe(3);
    expect(bySlot('stock')).toBe(3);
    expect(bySlot('extra')).toBe(3);
    for (const a of ATTACHMENTS) expect(ATTACHMENT_SLOTS).toContain(a.slot);
  });

  it('every attachment has at least one advantage and one drawback', () => {
    for (const a of ATTACHMENTS) {
      let pro = 0;
      let con = 0;
      for (const [k, v] of Object.entries(a.mods)) {
        expect(k in HIGHER_IS_BETTER, k).toBe(true);
        const e = modEffect(k as StatModKey, v as number);
        if (e > 0) pro++;
        if (e < 0) con++;
      }
      expect(pro, `${a.id} pro`).toBeGreaterThan(0);
      expect(con, `${a.id} con`).toBeGreaterThan(0);
      expect(a.unlockWeaponLevel).toBeGreaterThanOrEqual(1);
      expect(a.unlockWeaponLevel).toBeLessThanOrEqual(25);
    }
  });

  it('suppressor is flagged suppressed; optics have zoom and reticle', () => {
    expect(ATTACHMENT_BY_ID['muzzle_suppressor']!.suppressed).toBe(true);
    for (const a of ATTACHMENTS.filter((a) => a.slot === 'optic')) {
      expect(a.opticZoom).toBeDefined();
      expect(a.reticle).toBeDefined();
    }
  });
});

describe('perks, abilities, streaks, equipment', () => {
  it('perks: 12 in 3 categories of 4', () => {
    expect(PERKS.length).toBe(12);
    for (const c of [1, 2, 3]) expect(PERKS.filter((p) => p.category === c).length).toBe(4);
    unique(PERKS.map((p) => p.id));
    for (const p of PERKS) expect(Object.keys(p.effects).length).toBeGreaterThan(0);
  });

  it('abilities match spec', () => {
    expect(ABILITIES.length).toBe(8);
    unique(ABILITIES.map((a) => a.id));
    expect(ABILITY_BY_ID.kinetic_boost.params['speedMult']).toBe(1.3);
    expect(ABILITY_BY_ID.kinetic_boost.durationMs).toBe(4000);
    expect(ABILITY_BY_ID.kinetic_boost.cooldownMs).toBe(30000);
    expect(ABILITY_BY_ID.barrier.params['hp']).toBe(300);
    expect(ABILITY_BY_ID.barrier.cooldownMs).toBe(40000);
    expect(ABILITY_BY_ID.med_station.params['healPerSec']).toBe(20);
    expect(ABILITY_BY_ID.armor_plate.params['armor']).toBe(40);
    expect(ABILITY_BY_ID.jammer.params['radius']).toBe(15);
    expect(ABILITY_BY_ID.recon_pulse.params['radius']).toBe(25);
    for (const a of ABILITIES) expect(a.counters.length).toBeGreaterThan(5);
  });

  it('streak costs are exact', () => {
    const costs: Record<string, number> = {
      recon_radar: 300, supply_drop: 450, radar_jammer: 550, scout_drone: 650, auto_turret: 800,
      precision_strike: 950, combat_drone: 1100, advanced_radar: 1250, gunship: 1500, emp_storm: 2000,
    };
    expect(STREAKS.length).toBe(10);
    for (const [id, c] of Object.entries(costs)) expect(STREAKS.find((s) => s.id === id)?.cost, id).toBe(c);
    expect(STREAKS.find((s) => s.id === 'auto_turret')!.activation).toBe('placed');
    for (const id of ['precision_strike', 'gunship']) expect(STREAKS.find((s) => s.id === id)!.activation).toBe('target');
    for (const id of ['scout_drone', 'combat_drone', 'auto_turret', 'gunship']) {
      const s = STREAKS.find((x) => x.id === id)!;
      expect(s.counterable).toBe(true);
      expect(s.params['hp']).toBeGreaterThan(0);
    }
  });

  it('equipment: 11 items, 5 lethal + 6 tactical', () => {
    expect(EQUIPMENT.length).toBe(11);
    expect(EQUIPMENT.filter((e) => e.type === 'lethal').length).toBe(5);
    expect(EQUIPMENT.filter((e) => e.type === 'tactical').length).toBe(6);
    unique(EQUIPMENT.map((e) => e.id));
    for (const e of EQUIPMENT.filter((e) => e.type === 'lethal' && e.id !== 'incendiary')) expect(e.damage).toBeGreaterThanOrEqual(100);
  });
});

describe('modes', () => {
  it('has 10 modes with spec values', () => {
    expect(MODES.length).toBe(10);
    unique(MODES.map((m) => m.id));
    expect(MODE_BY_ID.tdm.defaultRules.scoreLimit).toBe(75);
    expect(MODE_BY_ID.tdm.defaultRules.timeLimitSec).toBe(600);
    expect(MODE_BY_ID.ffa.defaultRules.scoreLimit).toBe(30);
    expect(MODE_BY_ID.dom.defaultRules.scoreLimit).toBe(200);
    expect(MODE_BY_ID.hardpoint.defaultRules.scoreLimit).toBe(250);
    expect(MODE_BY_ID.sd.rounds).toBe(true);
    expect(MODE_BY_ID.sd.defaultRules.roundsToWin).toBe(6);
    expect(MODE_BY_ID.training.ranked).toBe(false);
    expect(MODE_BY_ID.training.defaultRules.botCount).toBeGreaterThan(0);
    expect(MODE_BY_ID.duel.maxPlayers).toBe(2);
    expect(MODE_BY_ID.snipers.defaultRules.allowedWeaponClasses).toContain('sniper');
    expect(MODE_PARAMS.hardpoint.rotateMs).toBe(60000);
    expect(MODE_PARAMS.sd.plantTimeMs).toBe(4000);
    expect(MODE_PARAMS.sd.defuseTimeMs).toBe(6000);
    expect(MODE_PARAMS.sd.bombTimerMs).toBe(40000);
    expect(MODES.map((m) => m.name)).toContain('Eliminación táctica');
  });

  it('gun game progression uses valid weapons and ends in a pistol', () => {
    expect(GUN_GAME_PROGRESSION.length).toBeGreaterThanOrEqual(12);
    for (const id of GUN_GAME_PROGRESSION) expect(WEAPON_BY_ID[id], id).toBeDefined();
    expect(WEAPON_BY_ID[GUN_GAME_PROGRESSION[GUN_GAME_PROGRESSION.length - 1]!]!.class).toBe('pistol');
    expect(MODE_BY_ID.gun.defaultRules.scoreLimit).toBe(GUN_GAME_PROGRESSION.length);
  });

  it('mutators and hardcore resolve', () => {
    expect(MUTATORS.length).toBe(10);
    unique(MUTATORS.map((m) => m.id));
    expect(resolveRules('tdm')).toEqual(MODE_BY_ID.tdm.defaultRules);
    expect(resolveRules('tdm')).not.toBe(MODE_BY_ID.tdm.defaultRules);
    const r = resolveRules('tdm', { scoreLimit: 10 }, ['one_shot', 'low_gravity', 'no_radar'], true);
    expect(r.oneShotKill).toBe(true);
    expect(r.gravityMult).toBe(0.5);
    expect(r.radar).toBe(false);
    expect(r.maxHealth).toBe(HARDCORE_PATCH.maxHealth);
    expect(r.maxHealth).toBe(30);
    expect(r.regen).toBe(false);
    expect(r.friendlyFire).toBe(true);
    expect(r.limitedHud).toBe(true);
    expect(r.hardcore).toBe(true);
    expect(r.scoreLimit).toBe(10);
    expect(resolveRules('tdm', {}, ['pistols_only']).allowedWeaponClasses).toEqual(['pistol']);
    expect(resolveRules('ffa', { maxHealth: 80 }, ['reduced_health']).maxHealth).toBe(80);
    expect(resolveRules('tdm', undefined, ['nope']).scoreLimit).toBe(75);
    expect(DEFAULT_RULES.regenDelayMs).toBe(5000);
    expect(DEFAULT_RULES.maxHealth).toBe(100);
  });
});

describe('scoring, cosmetics, bots, social', () => {
  it('medals cover the required set', () => {
    unique(MEDALS.map((m) => m.id));
    for (const id of [
      'first_blood', 'double_kill', 'triple_kill', 'multi_kill', 'headshot', 'longshot', 'revenge', 'rescue',
      'objective_defense', 'decisive_capture', 'streak_5', 'streak_10', 'streak_15', 'streak_20', 'last_bullet',
    ]) {
      expect(MEDALS.some((m) => m.id === id), id).toBe(true);
    }
    for (const m of MEDALS) expect(m.xp).toBeGreaterThan(0);
  });

  it('cosmetic counts and references', () => {
    expect(OPERATORS.length).toBe(8);
    expect(CAMOS.length).toBe(14);
    expect(EMBLEMS.length).toBeGreaterThanOrEqual(22);
    expect(CARDS.length).toBeGreaterThanOrEqual(12);
    unique(OPERATORS.map((x) => x.id));
    unique(CAMOS.map((x) => x.id));
    unique(EMBLEMS.map((x) => x.id));
    unique(CARDS.map((x) => x.id));
    expect(OPERATORS.some((o) => o.id === DEFAULT_COSMETICS.operator)).toBe(true);
    expect(EMBLEMS.some((o) => o.id === DEFAULT_COSMETICS.emblem)).toBe(true);
    expect(CARDS.some((o) => o.id === DEFAULT_COSMETICS.card)).toBe(true);
    expect(CAMOS.some((c) => c.kind === 'animated')).toBe(true);
    expect(CAMOS[0]!.unlockWeaponLevel).toBe(1);
  });

  it('bots: monotonic difficulty, never perfect', () => {
    const order = ['recruit', 'normal', 'veteran', 'expert'] as const;
    for (let i = 1; i < order.length; i++) {
      const a = BOT_DIFFICULTY_PARAMS[order[i - 1]!];
      const b = BOT_DIFFICULTY_PARAMS[order[i]!];
      expect(b.reactionMs).toBeLessThan(a.reactionMs);
      expect(b.aimErrorDeg).toBeLessThan(a.aimErrorDeg);
      expect(b.turnSpeedDegPerSec).toBeGreaterThan(a.turnSpeedDegPerSec);
    }
    expect(BOT_DIFFICULTY_PARAMS.expert.reactionMs).toBeGreaterThanOrEqual(200);
    expect(BOT_DIFFICULTY_PARAMS.expert.aimErrorDeg).toBeGreaterThan(1);
    expect(Object.keys(BOT_PROFILES).sort()).toEqual(['aggressive', 'defensive', 'scout', 'sniper', 'support']);
    expect(BOT_NAMES.length).toBeGreaterThanOrEqual(40);
    unique(BOT_NAMES);
  });

  it('quick messages', () => {
    expect(QUICK_MESSAGES.length).toBe(7);
    unique(QUICK_MESSAGES.map((m) => m.id));
    expect(QUICK_MESSAGES.map((m) => m.es)).toContain('Enemigo aquí');
  });
});
