/** Punto de entrada del campo de tiro (se importa bajo demanda desde el lanzador). */
import { loadMap } from '@zf/shared/maps/index';
import type { JoinRequest } from '@zf/shared/protocol/lobby';
import type { RangeOptions } from '../core/services';
import { NetRoomSession } from '../net/roomService';
import { initialSetup, type RangeSetup } from './loadout';
import { RANGE_CODE, RangeTransport, rangeRules } from './rangeTransport';

export { RangeController } from './RangeController';

export interface RangeSession { session: NetRoomSession; transport: RangeTransport; setup: RangeSetup }

const START_TIMEOUT_MS = 10_000;

/** Sesión local abierta y con la partida iniciada (`startMsg` recibido). */
export async function createRangeSession(o: RangeOptions, join: JoinRequest): Promise<RangeSession> {
  const setup = initialSetup(join.loadout, o, rangeRules());
  const transport = new RangeTransport(loadMap);
  transport.nextSlot = setup.slot;
  const session = new NetRoomSession(RANGE_CODE, transport, { ...join, loadout: setup.loadout }, { offline: true });
  try {
    await session.open();
    if (!session.startMsg) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('range start timeout')), START_TIMEOUT_MS);
        session.onGame('start', () => { clearTimeout(timer); resolve(); });
      });
    }
  } catch (e) {
    session.leave();
    throw e;
  }
  return { session, transport, setup };
}
