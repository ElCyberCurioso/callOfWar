/**
 * Curve through a few keys `[t, a, b, c…]`. The speed at each one is that of the line between its neighbours, so what
 * follows it arcs through them, runs a little past a key it reaches fast, and comes back. It starts and ends at rest.
 */
import { clamp01 } from './easing';

export class Track {
  private readonly m: number[][] = [];

  constructor(private readonly k: readonly (readonly number[])[]) {
    const n = k.length;
    for (let i = 0; i < n; i++) {
      const a = k[Math.max(0, i - 1)]!;
      const b = k[Math.min(n - 1, i + 1)]!;
      this.m.push(k[i]!.slice(1).map((_, c) => (i === 0 || i === n - 1 ? 0 : (b[c + 1]! - a[c + 1]!) / (b[0]! - a[0]!))));
    }
  }

  /** Number of values per key. */
  get width(): number {
    return this.m[0]!.length;
  }

  at(t: number, out: Float64Array): Float64Array {
    const k = this.k;
    let i = 0;
    while (i < k.length - 2 && t > k[i + 1]![0]!) i++;
    const a = k[i]!;
    const b = k[i + 1]!;
    const dt = b[0]! - a[0]!;
    const u = clamp01((t - a[0]!) / dt);
    const u2 = u * u;
    const u3 = u2 * u;
    const h1 = 3 * u2 - 2 * u3;
    const h2 = (u3 - 2 * u2 + u) * dt;
    const h3 = (u3 - u2) * dt;
    const ma = this.m[i]!;
    const mb = this.m[i + 1]!;
    for (let c = 0; c < ma.length; c++) out[c] = a[c + 1]! * (1 - h1) + b[c + 1]! * h1 + ma[c]! * h2 + mb[c]! * h3;
    return out;
  }
}
