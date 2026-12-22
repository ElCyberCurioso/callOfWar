/**
 * Transporte de sala: el mismo contrato para WebSocket (online) y Web Worker (entrenamiento offline).
 * Mensajes JSON de texto, un objeto por frame (ver docs/NETWORKING.md).
 */
import type { C2S, S2C } from '@zf/shared/protocol/messages';

export type TransportState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface TransportStats {
  bytesIn: number;
  bytesOut: number;
  msgsIn: number;
  msgsOut: number;
}

export interface Transport {
  readonly kind: 'ws' | 'local';
  readonly state: TransportState;
  readonly stats: TransportStats;
  /** Cada apertura (incluidas reconexiones): la sesión envía `hello`. */
  onOpen: (() => void) | null;
  onMessage: ((msg: S2C, bytes: number) => void) | null;
  /** Cierre del socket. `willRetry` = se intentará reconectar. */
  onClose: ((code: number, reason: string, willRetry: boolean) => void) | null;
  onState: ((s: TransportState) => void) | null;
  connect(): void;
  send(msg: C2S): void;
  /** Cierre definitivo (sin reconexión). */
  close(code?: number, reason?: string): void;
  setAutoReconnect(on: boolean): void;
}

export function createStats(): TransportStats {
  return { bytesIn: 0, bytesOut: 0, msgsIn: 0, msgsOut: 0 };
}

/** Longitud UTF-8 aproximada sin asignar (ASCII exacto; resto estimado por exceso). */
export function textBytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : 3;
  }
  return n;
}

let decoder: TextDecoder | null = null;
/** Frame entrante → texto (acepta binario con JSON UTF-8 por robustez). */
export function frameToText(data: unknown): string | null {
  if (typeof data === 'string') return data;
  try {
    decoder ??= new TextDecoder();
    if (data instanceof ArrayBuffer) return decoder.decode(new Uint8Array(data));
    if (ArrayBuffer.isView(data)) return decoder.decode(data as ArrayBufferView);
  } catch { /* inválido */ }
  return null;
}

export function parseS2C(text: string): S2C | null {
  try {
    const v = JSON.parse(text) as unknown;
    if (v && typeof v === 'object' && typeof (v as { t?: unknown }).t === 'string') return v as S2C;
  } catch { /* inválido */ }
  return null;
}

/** Códigos de cierre tras los que NO se reintenta (rechazos definitivos). */
export const NO_RETRY_CODES: ReadonlySet<number> = new Set([1000, 4400, 4401, 4403, 4404, 4409, 4410, 4411, 4423, 4426, 4429, 4430]);

/** Retardo de la reconexión n (0-based): 0.5 s, 1 s, 2 s, 4 s… máx. 5 s, con ±20 % de variación. */
export function backoffMs(attempt: number, rnd: number = Math.random()): number {
  const base = Math.min(5000, 500 * 2 ** Math.max(0, attempt));
  return Math.round(base * (0.8 + 0.4 * rnd));
}
