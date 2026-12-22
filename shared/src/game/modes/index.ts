import type { ModeId } from '../../types/content';
import type { ModeController } from './types';
import { FfaMode, TeamKillsMode } from './kills';
import { DomMode, HardpointMode } from './zones';
import { RoundsMode } from './rounds';
import { KcMode } from './kc';
import { GunMode } from './gun';

export function createModeController(id: ModeId): ModeController {
  switch (id) {
    case 'ffa':
      return new FfaMode();
    case 'dom':
      return new DomMode();
    case 'hardpoint':
      return new HardpointMode();
    case 'sd':
      return new RoundsMode(true);
    case 'duel':
      return new RoundsMode(false);
    case 'kc':
      return new KcMode();
    case 'gun':
      return new GunMode();
    case 'tdm':
    case 'snipers':
    case 'training':
    default:
      return new TeamKillsMode();
  }
}

export type { ModeController, BotObjective, KillInfo } from './types';
export { RoundsMode } from './rounds';
export { DomMode, HardpointMode } from './zones';
