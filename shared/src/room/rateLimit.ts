/** Token bucket simple (sin temporizadores: se recarga perezosamente con `now`). */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    readonly capacity: number,
    readonly refillPerSec: number,
    now: number,
  ) {
    this.tokens = capacity;
    this.last = now;
  }

  private refill(now: number): void {
    const dt = now - this.last;
    if (dt > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + (dt * this.refillPerSec) / 1000);
      this.last = now;
    } else if (dt < 0) {
      this.last = now; // reloj hacia atrás: no recarga
    }
  }

  take(now: number, n = 1): boolean {
    this.refill(now);
    if (this.tokens >= n) {
      this.tokens -= n;
      return true;
    }
    return false;
  }

  available(now: number): number {
    this.refill(now);
    return this.tokens;
  }
}

/** Ventana deslizante: como mucho `limit` eventos por `windowMs`. */
export class SlidingWindow {
  private times: number[] = [];

  constructor(
    readonly limit: number,
    readonly windowMs: number,
  ) {}

  hit(now: number): boolean {
    const from = now - this.windowMs;
    while (this.times.length && this.times[0]! <= from) this.times.shift();
    if (this.times.length >= this.limit) return false;
    this.times.push(now);
    return true;
  }
}
