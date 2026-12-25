/** Sonido en partida, medido a la salida del motor: nunca hay silencio, y cada disparo suena por capas y distinto del anterior. */
import type { Page } from '@playwright/test';
import { expect, lockPointer, openMenu, test, waitInGame } from './support/helpers';

interface Started { at: number; rate: number; length: number; loop: boolean }
interface Probe { __starts: Started[]; __tap: AnalyserNode | null }

/** Anota cada fuente que arranca y deja un medidor en la salida. */
async function tapAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Probe;
    w.__starts = [];
    w.__tap = null;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a: [number?, number?, number?]) {
      w.__starts.push({ at: performance.now(), rate: this.playbackRate.value, length: this.buffer?.length ?? 0, loop: this.loop });
      return start.apply(this, a);
    };
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
      if (a[0] instanceof AudioDestinationNode && this instanceof DynamicsCompressorNode) {
        w.__tap = this.context.createAnalyser();
        w.__tap.fftSize = 8192;
        connect.call(this, w.__tap);
      }
      return connect.apply(this, a);
    } as typeof AudioNode.prototype.connect;
  });
}

/** Nivel eficaz de la salida en `n` ventanas de ~170 ms. */
const levels = (page: Page, n: number): Promise<number[]> => page.evaluate(async (count) => {
  const tap = (window as unknown as Probe).__tap;
  if (!tap) return [];
  const buf = new Float32Array(tap.fftSize);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    await new Promise((r) => setTimeout(r, 180));
    tap.getFloatTimeDomainData(buf);
    out.push(Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length));
  }
  return out;
}, n);

/** Fuentes que arrancan mientras se ejecuta `act`. */
async function during(page: Page, act: () => Promise<void>, settleMs = 400): Promise<Started[]> {
  const from = await page.evaluate(() => performance.now());
  await act();
  await page.waitForTimeout(settleMs);
  return page.evaluate((t) => (window as unknown as Probe).__starts.filter((s) => s.at >= t && !s.loop), from);
}

test('el campo de tiro nunca queda en silencio y cada disparo suena por capas y distinto', async ({ page, errors }) => {
  await tapAudio(page);
  const recordings = new Set<string>();
  page.on('response', (r) => { const m = /\/audio\/(\w+)_\d+\.ogg$/.exec(r.url()); if (m?.[1] && r.ok()) recordings.add(m[1]); });
  await openMenu(page, 'Oidos');
  await page.goto('./#/range');
  await page.getByRole('button', { name: 'Entrar al campo de tiro' }).click();
  await waitInGame(page);
  await lockPointer(page);

  // Fondo continuo.
  await expect.poll(async () => Math.min(...await levels(page, 3)), { timeout: 20_000 }).toBeGreaterThan(1e-4);
  const quiet = await levels(page, 12);
  expect(Math.min(...quiet)).toBeGreaterThan(1e-4);

  // Un disparo suelto: la grabación y, a la vez, golpe grave, mecanismo y cola, por encima del fondo.
  await expect.poll(() => recordings.has('rifle_shot')).toBe(true);
  const fire = async (): Promise<void> => { await page.mouse.down(); await page.waitForTimeout(40); await page.mouse.up(); };
  const shots: Started[][] = [];
  for (let i = 0; i < 4; i++) shots.push(await during(page, fire));
  // El disparo es el grupo más numeroso: si la bala acierta, el aviso de impacto puede sonar unos milisegundos antes.
  const groups = shots.map((s) => s.map((a) => s.filter((x) => x.at >= a.at && x.at - a.at < 5)).reduce((best, g) => (g.length > best.length ? g : best), [] as Started[]));
  for (const layers of groups) {
    expect(layers.length).toBeGreaterThanOrEqual(4);
    // La grabación va además al tono propio del arma, algo más agudo que el de la toma.
    for (const l of layers) { expect(l.rate).toBeGreaterThan(0.92); expect(l.rate).toBeLessThan(1.15); }
  }
  expect(new Set(groups.map((g) => g.map((l) => l.rate.toFixed(4)).join())).size).toBe(4);
  const [loud] = await Promise.all([levels(page, 4), fire()]);
  expect(Math.max(...loud)).toBeGreaterThan(Math.max(...quiet) * 2);

  // Pasos con el roce del equipo, y tela al apuntar.
  const steps = await during(page, async () => { await page.keyboard.down('KeyS'); await page.waitForTimeout(1500); await page.keyboard.up('KeyS'); });
  expect(steps.length).toBeGreaterThanOrEqual(4);
  const aim = await during(page, async () => { await page.mouse.down({ button: 'right' }); await page.waitForTimeout(400); await page.mouse.up({ button: 'right' }); });
  expect(aim.length).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});
