/**
 * Web Worker de entrenamiento: ejecuta RoomCore + MatchSim (las mismas reglas que el servidor) y habla
 * el protocolo de texto con el hilo principal mediante postMessage. Ver `localTransport.ts`.
 */
import { createMatchSim } from '@zf/shared/game/index';
import { loadMap } from '@zf/shared/maps/index';
import { LocalRoom, type FromWorker, type ToWorker } from './localRoom';

interface WorkerScope { postMessage(m: unknown): void; onmessage: ((ev: MessageEvent<ToWorker>) => void) | null; close(): void }
const scope = self as unknown as WorkerScope;

const post = (m: FromWorker): void => scope.postMessage(m);
const room = new LocalRoom({ loadMap, createMatchSim, fastCountdownMs: 300 });

scope.onmessage = (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  try {
    switch (m.op) {
      case 'open':
        room.open({ send: (text) => post({ op: 'msg', text }), close: (code, reason) => post({ op: 'close', code, reason }) });
        break;
      case 'msg':
        room.message(m.text);
        break;
      case 'close':
        room.closeConn();
        break;
      case 'dispose':
        room.dispose();
        scope.close();
        break;
    }
  } catch (e) {
    post({ op: 'error', msg: String((e as Error)?.stack ?? e) });
  }
};
post({ op: 'ready' });
