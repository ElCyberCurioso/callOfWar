/**
 * Localiza picos de tick: ejecuta partidas reales seguidas en el mismo proceso y anota en qué tick caen
 * los más lentos, separando step() (simulación) de snapshot+codificación y las pausas del GC.
 *
 *   npx tsx tests/load/tick-spikes.ts [--matches 6] [--ticks 900] [--map foundry]
 */
import { PerformanceObserver, performance } from 'node:perf_hooks';
import { createMatchSim } from '@zf/shared/game/index';
import { botInit } from '@zf/shared/game/testkit';
import { loadMap } from '@zf/shared/maps/index';
import { MODE_BY_ID } from '@zf/shared/content/modes';
import { SnapshotEncoder } from '@zf/shared/protocol/codec';

const arg = (n: string, d: string): string => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? (process.argv[i + 1] ?? d) : d;
};
const MATCHES = Number(arg('matches', '6'));
const TICKS = Number(arg('ticks', '900'));
const MAP = arg('map', 'foundry');
const TICK_MS = 1000 / 30;

const gc: Array<{ at: number; ms: number }> = [];
new PerformanceObserver((l) => {
  for (const e of l.getEntries()) gc.push({ at: e.startTime, ms: e.duration });
}).observe({ entryTypes: ['gc'] });

const map = await loadMap(MAP);
const mode = MODE_BY_ID.tdm;
const spikes: Array<{ match: number; tick: number; at: number; step: number; snap: number }> = [];

for (let m = 0; m < MATCHES; m++) {
  const t0 = performance.now();
  const sim = createMatchSim({ map, modeId: 'tdm', rules: { ...mode.defaultRules, scoreLimit: 100000, timeLimitSec: 0 }, seed: 1000 + m, ranked: false });
  let now = 1_000_000;
  for (let i = 1; i <= 12; i++) sim.addPlayer(botInit(i, i % 2), now);
  const setup = performance.now() - t0;
  const encoders = Array.from({ length: 12 }, () => new SnapshotEncoder());
  const all: number[] = [];
  for (let t = 0; t < TICKS; t++) {
    now += TICK_MS;
    const a = performance.now();
    sim.step(now);
    sim.drainEvents();
    const b = performance.now();
    for (let i = 0; i < 12; i++) JSON.stringify(encoders[i]!.encode(sim.snapshotFor(i + 1)));
    const c = performance.now();
    all.push(c - a);
    spikes.push({ match: m, tick: t, at: a, step: b - a, snap: c - b });
    if (t % 100 === 99) await new Promise((r) => setImmediate(r));
  }
  const s = [...all].sort((x, y) => x - y);
  const avg = all.reduce((x, y) => x + y, 0) / all.length;
  console.log(`partida ${m}: setup ${setup.toFixed(1)} ms · tick media ${avg.toFixed(2)} p95 ${s[Math.floor(s.length * 0.95)]!.toFixed(2)} máx ${s[s.length - 1]!.toFixed(2)} ms · tick 0 = ${all[0]!.toFixed(2)} ms`);
}
await new Promise((r) => setTimeout(r, 50));
spikes.sort((x, y) => y.step + y.snap - x.step - x.snap);
console.log('\n10 ticks más lentos:');
for (const s of spikes.slice(0, 10)) {
  const end = s.at + s.step + s.snap;
  const g = gc.filter((e) => e.at >= s.at && e.at <= end).reduce((x, e) => x + e.ms, 0);
  console.log(`  partida ${s.match} tick ${s.tick}: step ${s.step.toFixed(2)} + snapshots ${s.snap.toFixed(2)} ms (GC dentro: ${g.toFixed(2)} ms)`);
}
