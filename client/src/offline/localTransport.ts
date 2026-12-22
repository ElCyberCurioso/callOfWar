/**
 * Transportes locales (entrenamiento): mismo contrato que `WsTransport`.
 * - `WorkerTransport`: RoomCore en un Web Worker (no bloquea el render).
 * - `InProcessTransport`: RoomCore en el hilo principal (respaldo si no hay Workers, y pruebas).
 */
import type { C2S } from '@zf/shared/protocol/messages';
import { createStats, parseS2C, textBytes, type Transport, type TransportState, type TransportStats } from '../net/transport';
import { LocalRoom, type FromWorker, type LocalHostDeps, type ToWorker } from './localRoom';

/** Base de los transportes locales (también la usa el campo de tiro, `range/rangeTransport.ts`). */
export abstract class LocalBase implements Transport {
  readonly kind = 'local' as const;
  readonly stats: TransportStats = createStats();
  onOpen: (() => void) | null = null;
  onMessage: Transport['onMessage'] = null;
  onClose: Transport['onClose'] = null;
  onState: ((s: TransportState) => void) | null = null;
  protected st: TransportState = 'idle';
  get state(): TransportState { return this.st; }
  protected setState(s: TransportState): void { if (s !== this.st) { this.st = s; this.onState?.(s); } }
  setAutoReconnect(): void { /* local: no hay red */ }
  abstract connect(): void;
  abstract send(msg: C2S): void;
  abstract close(code?: number, reason?: string): void;

  protected deliver(text: string): void {
    const bytes = textBytes(text);
    this.stats.bytesIn += bytes;
    this.stats.msgsIn++;
    const msg = parseS2C(text);
    if (msg) this.onMessage?.(msg, bytes);
  }
  protected remoteClosed(code: number, reason: string): void {
    if (this.st === 'closed') return;
    this.onClose?.(code, reason, false);
    this.setState('closed');
  }
  protected encode(msg: C2S): string {
    const text = JSON.stringify(msg);
    this.stats.bytesOut += textBytes(text);
    this.stats.msgsOut++;
    return text;
  }
}

export class WorkerTransport extends LocalBase {
  private worker: Worker | null = null;
  private ready = false;
  private wantOpen = false;

  connect(): void {
    if (this.worker) return;
    this.setState('connecting');
    const w = new Worker(new URL('./roomWorker.ts', import.meta.url), { type: 'module', name: 'zf-room' });
    this.worker = w;
    this.wantOpen = true;
    w.onmessage = (ev: MessageEvent<FromWorker>) => {
      const m = ev.data;
      switch (m.op) {
        case 'ready':
          this.ready = true;
          if (this.wantOpen) this.openNow();
          break;
        case 'msg':
          this.deliver(m.text);
          break;
        case 'close':
          this.remoteClosed(m.code, m.reason);
          break;
        case 'error':
          console.error('[local room worker]', m.msg);
          break;
      }
    };
    w.onerror = (e) => {
      console.error('[local room worker] error', e.message);
      this.remoteClosed(4500, 'worker error');
    };
  }

  private openNow(): void {
    this.wantOpen = false;
    this.post({ op: 'open' });
    this.setState('open');
    this.onOpen?.();
  }

  private post(m: ToWorker): void { this.worker?.postMessage(m); }

  send(msg: C2S): void {
    if (!this.worker || !this.ready || this.st !== 'open') return;
    this.post({ op: 'msg', text: this.encode(msg) });
  }

  close(): void {
    if (this.worker) {
      this.post({ op: 'dispose' });
      const w = this.worker;
      this.worker = null;
      // El worker se cierra solo tras 'dispose'; terminate como red de seguridad.
      setTimeout(() => w.terminate(), 500);
    }
    this.setState('closed');
  }
}

/** RoomCore en el mismo hilo (respaldo / pruebas). Las entregas son asíncronas (como un socket). */
export class InProcessTransport extends LocalBase {
  readonly room: LocalRoom;
  constructor(deps: LocalHostDeps, private readonly schedule: (fn: () => void) => void = (fn) => queueMicrotask(fn)) {
    super();
    this.room = new LocalRoom(deps);
  }
  connect(): void {
    this.setState('connecting');
    this.schedule(() => {
      this.room.open({
        send: (text) => this.schedule(() => this.deliver(text)),
        close: (code, reason) => this.schedule(() => this.remoteClosed(code, reason)),
      });
      this.setState('open');
      this.onOpen?.();
    });
  }
  send(msg: C2S): void {
    if (this.st !== 'open') return;
    const text = this.encode(msg);
    this.schedule(() => this.room.message(text));
  }
  close(): void {
    this.room.dispose();
    this.setState('closed');
  }
}

/** Crea el transporte local: Worker si está disponible, si no en el hilo principal. */
export async function createLocalTransport(): Promise<Transport> {
  if (typeof Worker !== 'undefined') {
    try { return new WorkerTransport(); } catch (e) { console.warn('[offline] Worker no disponible, usando hilo principal', e); }
  }
  const [{ loadMap }, { createMatchSim }] = await Promise.all([import('@zf/shared/maps/index'), import('@zf/shared/game/index')]);
  return new InProcessTransport({ loadMap, createMatchSim, fastCountdownMs: 300 });
}
