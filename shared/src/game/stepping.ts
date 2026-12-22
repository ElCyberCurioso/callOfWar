/**
 * One InputCmd for one player: shared core step (movement + weapon) followed by the server-only parts
 * (hitscan, melee, equipment, ability, interaction flag, fall damage, bounds, noise for bot hearing).
 */
import { Btn } from '../constants/index';
import type { InputCmd } from '../sim/input';
import { isOutOfBounds } from '../sim/movement';
import { stepPlayerCore } from './playerStep';
import type { Game, SimPlayer } from './state';
import { emit } from './state';
import { GAME_TUNING } from './tuning';
import { applyDamage, killPlayer, processMelee, processShots } from './combat';
import { useEquipment } from './equipment';
import { activateAbility } from './abilities';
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
    if (pressed & Btn.LETHAL) useEquipment(g, p, 'lethal');
    if (pressed & Btn.TACTICAL) useEquipment(g, p, 'tactical');
    if (pressed & Btn.ABILITY) activateAbility(g, p);
  }
  p.interacting = canAct && (cmd.btn & Btn.INTERACT) !== 0;
  if (!p.interacting) p.interactMs = 0;
  // Out of bounds / fell off the map
  if (isOutOfBounds(p.move.pos, g.cfg.map.bounds)) {
    killPlayer(g, p, { attacker: null, cause: 'bounds', fromPos: null, ignoreProtection: true });
  }
}
