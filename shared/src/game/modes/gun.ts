/**
 * Gun Game (FFA): each weapon kill advances the killer one step of GUN_GAME_PROGRESSION; a kill with the
 * final weapon wins. Melee kills demote the victim; suicides demote the suicider.
 */
import { GUN_GAME_PROGRESSION, MODE_PARAMS } from '../../content/modes';
import { createWeaponRuntime, drawFresh } from '../../sim/weapon';
import type { Game, SimPlayer } from '../state';
import { emit } from '../state';
import { applyLoadout } from '../players';
import { BaseMode, endMatch, topPlayer } from './common';
import type { KillInfo } from './types';

export class GunMode extends BaseMode {
  override onKill(g: Game, victim: SimPlayer, killer: SimPlayer | null, info: KillInfo): void {
    const P = MODE_PARAMS.gun;
    if (!killer || killer === victim) {
      if (P.suicideDemotes) setLevel(g, victim, victim.gunLevel - 1);
      return;
    }
    if (info.melee) {
      if (P.meleeDemotes) setLevel(g, victim, victim.gunLevel - 1);
      return;
    }
    const next = killer.gunLevel + P.killsPerStep;
    if (next >= GUN_GAME_PROGRESSION.length) {
      killer.gunLevel = GUN_GAME_PROGRESSION.length;
      emit(g, 'all', { e: 'gun_level', id: killer.id, level: killer.gunLevel, weaponId: GUN_GAME_PROGRESSION[GUN_GAME_PROGRESSION.length - 1] ?? '' });
      endMatch(g, 'score', null, killer.id);
      return;
    }
    setLevel(g, killer, next);
  }

  override onTimeUp(g: Game): void {
    const w = topPlayer(g, (p) => p.gunLevel * 1000 + p.stats.kills);
    endMatch(g, 'time', null, w ? w.id : null);
  }
}

export function setLevel(g: Game, p: SimPlayer, level: number): void {
  const lv = Math.max(0, Math.min(GUN_GAME_PROGRESSION.length - 1, level));
  if (lv === p.gunLevel) return;
  p.gunLevel = lv;
  const prevBtn = p.weapon.prevBtn;
  const from = p.lo.stats[p.weapon.active];
  applyLoadout(g, p);
  if (p.alive) {
    p.weapon = createWeaponRuntime(p.lo.stats[0], p.lo.stats[1]);
    // the kill sinks in, the old weapon goes away and the new one comes up and is chambered
    drawFresh(p.weapon, p.lo.stats, 0, from, p.lo.perks.switchSpeedMult);
    p.weapon.prevBtn = prevBtn;
    p.weapon.triggerLatch = true;
  }
  emit(g, 'all', { e: 'gun_level', id: p.id, level: lv, weaponId: p.lo.weaponIds[0] });
}
