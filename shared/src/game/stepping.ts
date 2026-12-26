/**
 * One InputCmd for one player: shared core step (movement + weapon) followed by the server-only parts
 * (hitscan, melee, equipment, ability, interaction flag, fall damage, bounds, noise for bot hearing).
 */
import { Btn } from '../constants/index';
import { HANDS, abilityHandsMs, equipmentHandsMs } from '../sim/hands';
import { handsFree, startHands } from '../sim/weapon';
import type { InputCmd } from '../sim/input';
import { isOutOfBounds } from '../sim/movement';
import { stepPlayerCore } from './playerStep';
import type { Game, SimPlayer } from './state';
import { emit } from './state';
import { GAME_TUNING } from './tuning';
import { applyDamage, killPlayer, processMelee, processShots } from './combat';
import { hasArmedCharge, useEquipment } from './equipment';
import { activateAbility } from './abilities';
import { beginCast, releaseCast } from './streaks';
import { roundV } from './util';

export function isFrozen(g: Game): boolean {
  return g.ended || g.modeCtl.frozen(g);
}

/** Refresh the step inputs of a player from its current state. */
export function refreshStepInputs(g: Game, p: SimPlayer, frozen: boolean): void {
  const inp = p.inputs;
  inp.stats = p.lo.stats;
  inp.defs = p.lo.defs;
  inp.perks = p.lo.perks;
  inp.rules = g.rules;
  inp.stunned = p.fx.stunMs > 0;
  inp.boosted = p.fx.boostMs > 0;
  inp.alive = p.alive;
  inp.frozen = frozen;
  inp.seed = p.seed;
  const h = (inp.hands ??= { lethal: 0, tactical: 0, ability: 0, detonate: false });
  h.lethal = p.lethalCount > 0 && p.lo.lethal ? equipmentHandsMs(p.lo.lethal) : 0;
  h.tactical = p.tacticalCount > 0 && p.lo.tactical ? equipmentHandsMs(p.lo.tactical) : 0;
  h.ability = g.rules.abilities && p.lo.ability && p.abilityCooldownMs <= 0 ? abilityHandsMs(p.lo.ability) : 0;
  h.detonate = hasArmedCharge(g, p);
}

/** Step a living player by one command. `p.rewindT` must be set by the caller (lag compensation). */
export function stepPlayerInput(g: Game, p: SimPlayer, cmd: InputCmd): void {
  if (!p.alive) {
    p.prevBtn = cmd.btn;
    p.lastCmd = cmd;
    return;
  }
  const frozen = isFrozen(g);
  refreshStepInputs(g, p, frozen);
  const res = stepPlayerCore(p.move, p.weapon, cmd, p.inputs, g.world, p.scratch);
  const pressed = cmd.btn & ~p.prevBtn;
  p.prevBtn = cmd.btn;
  p.lastCmd = cmd;
  const wev = res.weapon;
  const mev = res.move;
  const T = g.time;

  if (wev.shots.length > 0) {
    processShots(g, p, wev);
    if (!p.alive) return;
  }
  if (wev.meleeSwing) {
    processMelee(g, p);
    if (!p.alive) return;
  }
  if (wev.reloadStart) {
    emit(g, { near: roundV(p.move.pos), radius: GAME_TUNING.actionSoundRadius, except: p.id }, { e: 'reload', id: p.id, empty: p.weapon.reloadEmpty });
  }
  // Noise for bot hearing (footsteps scaled by the Discreto perk).
  if (mev.footstep) {
    const loud = mev.footstepLoudness * p.lo.perks.footstepVolumeMult * 22;
    if (T - p.noiseAt > 300 || loud >= p.noiseLoud) {
      p.noisePos = { x: p.move.pos.x, y: p.move.pos.y, z: p.move.pos.z };
      p.noiseAt = T;
      p.noiseLoud = loud;
    }
  }
  // Fall damage
  if (mev.landed && mev.fallSpeed > GAME_TUNING.fallDamageMinSpeed) {
    const dmg = (mev.fallSpeed - GAME_TUNING.fallDamageMinSpeed) * GAME_TUNING.fallDamagePerMs;
    applyDamage(g, p, dmg, { attacker: null, cause: 'fall', fromPos: null, ignoreProtection: true });
    if (!p.alive) return;
  }
  // Actions
  const canAct = !frozen && p.move.mantleTime <= 0;
  if (canAct) {
    // the simulation counts the gesture; what it does happens when the hand lets go or presses
    if (wev.handsStart === HANDS.LETHAL || wev.handsStart === HANDS.TACTICAL) {
      const equip = wev.handsStart === HANDS.LETHAL ? p.lo.lethal : p.lo.tactical;
      if (equip) emit(g, { near: roundV(p.move.pos), radius: GAME_TUNING.actionSoundRadius, except: p.id }, { e: 'throw', id: p.id, equip });
    }
    switch (wev.handsRelease) {
      case HANDS.LETHAL: useEquipment(g, p, 'lethal'); break;
      case HANDS.DETONATE: useEquipment(g, p, 'lethal'); break;
      case HANDS.TACTICAL: useEquipment(g, p, 'tactical'); break;
      case HANDS.ABILITY: activateAbility(g, p); break;
      case HANDS.STREAK: releaseCast(g, p); break;
      default: break;
    }
    if (!p.alive) return;
    // not ready: says why
    if ((pressed & Btn.ABILITY) !== 0 && p.abilityCooldownMs > 0 && p.weapon.busy === HANDS.NONE) activateAbility(g, p);
    if (p.cast && p.weapon.busy === HANDS.NONE) {
      if (T > p.cast.until) p.cast = null;
      else if (handsFree(p.weapon)) startHands(p.weapon, HANDS.STREAK, beginCast(g, p, p.cast.streak));
    }
  }
  // planting and defusing take both hands: shooting or aiming lets go
  p.interacting = canAct && (cmd.btn & Btn.INTERACT) !== 0 && (cmd.btn & (Btn.FIRE | Btn.ADS)) === 0 && p.weapon.busy === HANDS.NONE;
  if (!p.interacting) p.interactMs = 0;
  // Out of bounds / fell off the map
  if (isOutOfBounds(p.move.pos, g.cfg.map.bounds)) {
    killPlayer(g, p, { attacker: null, cause: 'bounds', fromPos: null, ignoreProtection: true });
  }
}
