/** Hilo de síntesis: genera los sonidos por adelantado sin parar el juego. */
import { renderJob, type Rendered, type SynthJob } from './synth/render';

export interface SynthReply {
  id: number;
  out: Rendered | null;
}

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; job: SynthJob }>) => void) | null; postMessage(m: SynthReply, t: Transferable[]): void };
scope.onmessage = (e) => {
  const out = renderJob(e.data.job);
  scope.postMessage({ id: e.data.id, out }, out ? out.chs.map((c) => c.buffer) : []);
};
