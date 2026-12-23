/** Reparte los encargos: al hilo de síntesis si existe; si no, aquí mismo a ratos sueltos. */
import { renderJob, type Rendered, type SynthJob } from './synth/render';
import type { SynthReply } from './synthWorker';

export class SynthClient {
  private worker: Worker | null = null;
  private broken = typeof Worker === 'undefined';
  private nextId = 1;
  private readonly waiting = new Map<number, { job: SynthJob; done: (r: Rendered | null) => void }>();

  render(job: SynthJob): Promise<Rendered | null> {
    const w = this.open();
    if (!w) return this.here(job);
    return new Promise((done) => {
      const id = this.nextId++;
      this.waiting.set(id, { job, done });
      w.postMessage({ id, job });
    });
  }

  private open(): Worker | null {
    if (this.worker || this.broken) return this.worker;
    try {
      const w = new Worker(new URL('./synthWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<SynthReply>) => {
        this.waiting.get(e.data.id)?.done(e.data.out);
        this.waiting.delete(e.data.id);
      };
      // Si el hilo no carga o falla, lo pendiente se genera aquí.
      w.onerror = () => {
        this.broken = true;
        this.close();
        const left = [...this.waiting.values()];
        this.waiting.clear();
        void (async () => { for (const p of left) p.done(await this.here(p.job)); })();
      };
      this.worker = w;
    } catch {
      this.broken = true;
    }
    return this.worker;
  }

  private async here(job: SynthJob): Promise<Rendered | null> {
    await new Promise<void>((r) => setTimeout(r, 0));
    return renderJob(job);
  }

  private close(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  dispose(): void {
    this.close();
    for (const p of this.waiting.values()) p.done(null);
    this.waiting.clear();
  }
}
