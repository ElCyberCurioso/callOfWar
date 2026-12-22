/**
 * Fábrica de la simulación de partida usada por el servidor.
 *
 * Usa la MatchSim real de shared/src/game. La simulación de pruebas (StubMatchSim)
 * sigue disponible en shared/src/room/testing para tests que la inyectan explícitamente.
 */
import { createMatchSim as createRealMatchSim } from '@zf/shared/game/index';
import type { IMatchSim, MatchConfig } from '@zf/shared/types/game';

export const SIM_IMPL: 'real' | 'stub' = 'real';

export function createMatchSim(cfg: MatchConfig): IMatchSim {
  return createRealMatchSim(cfg);
}
