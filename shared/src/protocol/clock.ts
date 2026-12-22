/**
 * Sincronización de reloj cliente↔servidor estilo NTP a partir de muestras ping/pong.
 *
 *   cliente envía  {t:'ping', c: t0}          (t0 = reloj local)
 *   servidor responde {t:'pong', c: t0, s: ts} (ts = reloj del servidor al responder)
 *   cliente recibe en t1  →  rtt = t1 - t0 ; offset = ts - (t0 + rtt/2)
 *
 * serverTime ≈ clientTime + offset. Se usa la mediana de los offsets de las muestras con
 * menor RTT (las más fiables) y se suaviza el ajuste para no provocar saltos visibles.
 */

export interface ClockSample {
  rtt: number;
  offset: number;
  at: number;
}

export interface ClockSyncOptions {
  /** Muestras retenidas. */
  window?: number;
  /** Fracción de muestras (las de menor RTT) usadas para estimar el offset. */
  bestFraction?: number;
  /** Máximo ajuste del offset aplicado por segundo (ms/s) una vez sincronizado. 0 = sin suavizado. */
  slewMsPerSec?: number;
  /** Si el error supera esto, se salta directamente (p. ej. tras suspensión). */
  snapThresholdMs?: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export class ClockSync {
  private samples: ClockSample[] = [];
  private readonly window: number;
  private readonly bestFraction: number;
  private readonly slewMsPerSec: number;
  private readonly snapThresholdMs: number;
  private applied = 0;
  private target = 0;
  private lastApplyAt: number | null = null;
  private synced = false;
  /** Muestras consecutivas que discrepan del estimado por encima del umbral de salto. */
  private outliers = 0;

  constructor(opts: ClockSyncOptions = {}) {
    this.window = Math.max(3, opts.window ?? 16);
    this.bestFraction = Math.min(1, Math.max(0.1, opts.bestFraction ?? 0.5));
    this.slewMsPerSec = Math.max(0, opts.slewMsPerSec ?? 20);
    this.snapThresholdMs = opts.snapThresholdMs ?? 250;
  }

  /**
   * Registra una respuesta pong. `clientSend` = valor c enviado, `serverTime` = s,
   * `clientRecv` = reloj local al recibir. Devuelve la muestra o null si es inválida.
   */
  addSample(clientSend: number, serverTime: number, clientRecv: number): ClockSample | null {
    if (![clientSend, serverTime, clientRecv].every(Number.isFinite)) return null;
    const rtt = clientRecv - clientSend;
    if (rtt < 0 || rtt > 30_000) return null;
    const sample: ClockSample = { rtt, offset: serverTime - (clientSend + rtt / 2), at: clientRecv };
    // Salto real de reloj (suspensión, NTP del SO): 3 muestras seguidas lejos del estimado → se
    // descartan las antiguas para re-converger de inmediato.
    if (this.synced && Math.abs(sample.offset - this.target) > this.snapThresholdMs) {
      this.outliers++;
      if (this.outliers >= 3) {
        this.samples = this.samples.slice(-2);
        this.outliers = 0;
      }
    } else this.outliers = 0;
    this.samples.push(sample);
    if (this.samples.length > this.window) this.samples.shift();
    this.target = this.estimateOffset();
    if (!this.synced || Math.abs(this.target - this.applied) > this.snapThresholdMs || this.slewMsPerSec === 0) {
      this.applied = this.target;
      this.synced = true;
    }
    this.lastApplyAt ??= clientRecv;
    return sample;
  }

  private estimateOffset(): number {
    const byRtt = [...this.samples].sort((a, b) => a.rtt - b.rtt);
    const n = Math.max(1, Math.ceil(byRtt.length * this.bestFraction));
    return median(byRtt.slice(0, n).map((s) => s.offset));
  }

  /** Offset (ms) a sumar al reloj local para obtener el del servidor. Aplica el suavizado. */
  offsetAt(clientNow: number): number {
    if (this.lastApplyAt !== null && this.slewMsPerSec > 0) {
      const dt = Math.max(0, clientNow - this.lastApplyAt) / 1000;
      const maxStep = this.slewMsPerSec * dt;
      const err = this.target - this.applied;
      this.applied += Math.max(-maxStep, Math.min(maxStep, err));
    }
    this.lastApplyAt = clientNow;
    return this.applied;
  }

  /** Offset estimado sin suavizado. */
  get rawOffset(): number {
    return this.target;
  }

  serverNow(clientNow: number): number {
    return clientNow + this.offsetAt(clientNow);
  }

  toClientTime(serverTime: number, clientNow: number): number {
    return serverTime - this.offsetAt(clientNow);
  }

  get ready(): boolean {
    return this.samples.length >= 3;
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  /** RTT mediano (ms). */
  get rtt(): number {
    return median(this.samples.map((s) => s.rtt));
  }

  get minRtt(): number {
    return this.samples.reduce((m, s) => Math.min(m, s.rtt), Infinity);
  }

  /** Jitter: media de |rtt_i - rtt_{i-1}| (RFC 3550 simplificado). */
  get jitter(): number {
    if (this.samples.length < 2) return 0;
    let sum = 0;
    for (let i = 1; i < this.samples.length; i++) sum += Math.abs(this.samples[i]!.rtt - this.samples[i - 1]!.rtt);
    return sum / (this.samples.length - 1);
  }

  reset(): void {
    this.samples = [];
    this.applied = 0;
    this.target = 0;
    this.lastApplyAt = null;
    this.synced = false;
    this.outliers = 0;
  }
}
