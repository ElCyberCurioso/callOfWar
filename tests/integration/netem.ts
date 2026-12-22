/**
 * Emulador de red en proceso para pruebas: proxy TCP (node `net`) entre el cliente `ws` y el servidor de pruebas.
 *
 *  - Latencia: cada sentido retrasa `rttMs / 2`.
 *  - Jitter: a cada trozo se le suma un valor uniforme en [-jitterMs/2, +jitterMs/2] (PRNG con semilla, mulberry32,
 *    una secuencia por sentido). El RTT de un ida/vuelta es `rttMs + (u1 + u2)`, es decir `rttMs ± jitterMs`.
 *  - Orden: un flujo TCP nunca se reordena. El instante de entrega de cada trozo es `max(propio, anterior)`; por eso el
 *    jitter se manifiesta como ráfagas (bloqueo de cabeza de línea), igual que en una red real.
 *  - Interrupciones: `pause(ms)` congela ambos sentidos (los datos se acumulan y salen en ráfaga al terminar) y
 *    `cut()` destruye los sockets de ambos lados (como un corte de red / RST).
 *
 * No hay pérdida de paquetes: TCP la oculta como retardo, que ya está cubierto por jitter + pause.
 */
import net from 'node:net';
import type { AddressInfo } from 'node:net';

export interface NetemConditions {
  /** RTT objetivo en ms (ida y vuelta, sin contar el procesamiento del servidor). */
  rttMs: number;
  /** Amplitud total del jitter por sentido (ms): cada sentido varía en ±jitterMs/2. */
  jitterMs: number;
  /** Semilla del PRNG de jitter (determinista). */
  seed: number;
}

export interface NetemHandle {
  /** Puerto local al que conectan los clientes (127.0.0.1). */
  readonly port: number;
  /** URL base `ws://127.0.0.1:port`. */
  readonly wsBase: string;
  setConditions(c: Partial<NetemConditions>): void;
  /** Congela ambos sentidos `ms` milisegundos. Resuelve al terminar la pausa (los datos retenidos ya se están liberando). */
  pause(ms: number): Promise<void>;
  /** Destruye todos los sockets abiertos (cliente y servidor). Las conexiones nuevas siguen aceptándose. */
  cut(): void;
  /** Número de conexiones activas a través del proxy. */
  connections(): number;
  close(): Promise<void>;
}

/** PRNG pequeño y determinista (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Queued {
  due: number;
  data: Buffer | null;
}

/**
 * Planificador común de todos los `Pipe`. En Windows `setTimeout` tiene una granularidad de ~15,6 ms (medido:
 * retraso medio de ≈ 8 ms por temporizador, máx. 15), lo que añadiría decenas de ms de RTT falsos al proxy. Por eso se
 * duerme con `setTimeout` hasta ~18 ms antes del vencimiento más cercano y los últimos milisegundos se esperan con
 * `setImmediate` (el bucle de eventos sigue atendiendo E/S y temporizadores del servidor entre iteraciones).
 */
const SPIN_WINDOW_MS = 18;
const activePipes = new Set<Pipe>();
let schedTimer: NodeJS.Timeout | null = null;
let schedImmediate: NodeJS.Immediate | null = null;

function schedule(): void {
  if (schedTimer || schedImmediate) return;
  let earliest = Infinity;
  for (const p of activePipes) earliest = Math.min(earliest, p.nextAt());
  if (earliest === Infinity) return;
  const wait = earliest - performance.now();
  if (wait > SPIN_WINDOW_MS + 2) {
    schedTimer = setTimeout(() => {
      schedTimer = null;
      schedule();
    }, wait - SPIN_WINDOW_MS);
  } else {
    schedImmediate = setImmediate(() => {
      schedImmediate = null;
      const now = performance.now();
      for (const p of [...activePipes]) p.flush(now);
      schedule();
    });
  }
}

/** Un sentido de un par de sockets: cola ordenada con retardo, jitter y pausa. */
class Pipe {
  private queue: Queued[] = [];
  private lastDue = 0;
  private dead = false;
  private readonly rnd: () => number;

  constructor(
    private readonly from: net.Socket,
    private readonly to: net.Socket,
    private readonly shared: { cond: NetemConditions; pausedUntil: number },
    seed: number,
  ) {
    this.rnd = mulberry32(seed);
    from.on('data', (buf: Buffer) => this.push(buf));
    // FIN del origen: se propaga después de entregar lo pendiente.
    from.on('end', () => this.push(null));
  }

  private push(buf: Buffer | null): void {
    if (this.dead) return;
    const { rttMs, jitterMs } = this.shared.cond;
    const now = performance.now();
    const jitter = (this.rnd() - 0.5) * jitterMs;
    const due = Math.max(now + Math.max(0, rttMs / 2 + jitter), this.lastDue);
    this.lastDue = due;
    this.queue.push({ due, data: buf });
    activePipes.add(this);
    schedule();
  }

  /** Instante en que se puede entregar el primer trozo (respeta la pausa). */
  nextAt(): number {
    return this.queue.length === 0 ? Infinity : Math.max(this.queue[0]!.due, this.shared.pausedUntil);
  }

  flush(now: number): void {
    if (this.dead || now < this.shared.pausedUntil) return;
    while (this.queue.length > 0 && this.queue[0]!.due <= now) {
      const q = this.queue.shift()!;
      if (q.data === null) this.to.end();
      else if (!this.to.destroyed) this.to.write(q.data);
    }
    if (this.queue.length === 0) activePipes.delete(this);
  }

  destroy(): void {
    this.dead = true;
    this.queue = [];
    activePipes.delete(this);
  }
}

export async function startNetem(targetPort: number, init: NetemConditions): Promise<NetemHandle> {
  const shared = { cond: { ...init }, pausedUntil: 0 };
  const pipes = new Set<Pipe>();
  const sockets = new Set<net.Socket>();
  let conns = 0;
  let connSeq = 0;

  const server = net.createServer({ allowHalfOpen: true }, (client) => {
    const idx = connSeq++;
    const upstream = net.connect({ host: '127.0.0.1', port: targetPort, allowHalfOpen: true });
    client.setNoDelay(true);
    upstream.setNoDelay(true);
    sockets.add(client);
    sockets.add(upstream);
    conns++;
    // Los datos del cliente solo se leen una vez abierta la conexión con el servidor (se retienen en el socket).
    const up = new Pipe(client, upstream, shared, init.seed * 2 + idx * 7919);
    const down = new Pipe(upstream, client, shared, init.seed * 2 + 1 + idx * 7919);
    pipes.add(up);
    pipes.add(down);
    const teardown = (): void => {
      if (!sockets.has(client) && !sockets.has(upstream)) return;
      sockets.delete(client);
      sockets.delete(upstream);
      conns--;
      up.destroy();
      down.destroy();
      pipes.delete(up);
      pipes.delete(down);
      client.destroy();
      upstream.destroy();
    };
    client.on('close', teardown);
    upstream.on('close', teardown);
    client.on('error', () => undefined);
    upstream.on('error', () => undefined);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;

  return {
    port,
    wsBase: `ws://127.0.0.1:${port}`,
    setConditions(c) {
      Object.assign(shared.cond, c);
    },
    pause(ms) {
      shared.pausedUntil = performance.now() + ms;
      schedule();
      return new Promise<void>((resolve) => setTimeout(resolve, ms));
    },
    cut() {
      for (const s of [...sockets]) s.destroy();
    },
    connections: () => conns,
    async close() {
      for (const s of [...sockets]) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
