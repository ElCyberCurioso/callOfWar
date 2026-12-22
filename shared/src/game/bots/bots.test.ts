import { describe, it, expect } from 'vitest';
import type { MapDef } from '../../types/map';
import { MAP as foundry } from '../../maps/foundry';
import { MAP as skyline } from '../../maps/skyline';
import { MAP as whiteout } from '../../maps/whiteout';
import { MAP as terminal09 } from '../../maps/terminal09';
import { MAP as mirage } from '../../maps/mirage';
import { MAP as blackcurrent } from '../../maps/blackcurrent';
import { Btn } from '../../constants/index';
import { box, botInit, drive, flatMap, idle, makeSim, P, place, playerInit, runFor } from '../testkit';
import { getNavGraph } from './nav';

// `shared` compila sin DOM ni tipos de Node; los tests solo necesitan esto.
declare const console: { log(...args: unknown[]): void };

const MAPS: MapDef[] = [foundry, skyline, whiteout, terminal09, mirage, blackcurrent];

describe('bot soak 6v6 (90 s simulated)', () => {
  for (const map of MAPS) {
    it(map.id, () => {
      const sim = makeSim({ map, mode: 'tdm', rules: { scoreLimit: 0, timeLimitSec: 0 }, seed: 99 });
      for (let i = 1; i <= 12; i++) sim.addPlayer(botInit(i, i <= 6 ? 0 : 1, i % 3 === 0 ? 'veteran' : 'normal'), 0);
      let kills = 0;
      runFor(sim, 0, 90000, 1000 / 30, () => {
        for (const e of sim.drainEvents()) if (e.ev.e === 'kill') kills++;
      });
      expect(kills).toBeGreaterThan(0);
      // Nobody stuck outside the map / in NaN land.
      for (const p of sim.g.list) {
        expect(Number.isFinite(p.move.pos.x) && Number.isFinite(p.move.pos.y) && Number.isFinite(p.move.pos.z)).toBe(true);
      }
    }, 60000);
  }
});

describe('bot objectives', () => {
  it('domination bots capture zones', () => {
    const sim = makeSim({ map: foundry, mode: 'dom', rules: { scoreLimit: 0, timeLimitSec: 0 }, seed: 5 });
    for (let i = 1; i <= 8; i++) sim.addPlayer(botInit(i, i <= 4 ? 0 : 1), 0);
    let captures = 0;
    runFor(sim, 0, 60000, 1000 / 30, () => {
      for (const e of sim.drainEvents()) if (e.ev.e === 'objective' && e.ev.kind === 'captured') captures++;
    });
    expect(captures).toBeGreaterThan(0);
  }, 60000);

  it('search & destroy bots plant the bomb', () => {
    // Rounds often end by elimination: play full matches until a plant happens.
    let plants = 0;
    let rounds = 0;
    for (let seed = 1; seed <= 8 && plants === 0; seed++) {
      const sim = makeSim({ map: foundry, mode: 'sd', seed });
      for (let i = 1; i <= 12; i++) sim.addPlayer(botInit(i, i <= 6 ? 0 : 1), 0);
      runFor(sim, 0, 600000, 1000 / 30, () => {
        for (const e of sim.drainEvents()) {
          if (e.ev.e === 'objective' && e.ev.kind === 'planted') plants++;
          if (e.ev.e === 'round' && e.ev.kind === 'end') rounds++;
        }
      });
    }
    expect(rounds).toBeGreaterThan(5);
    expect(plants).toBeGreaterThan(0);
  }, 120000);
});

describe('bot perception (no hidden information)', () => {
  it('ignores a silent enemy behind a wall, engages one in view', () => {
    const wall = box({ x: -6, y: 0, z: 6 }, { x: 6, y: 4, z: 6.5 });
    const sim = makeSim({ map: flatMap([wall]), mode: 'tdm', rules: { radar: false, streaks: false, abilities: false } });
    sim.addPlayer(botInit(1, 0, 'expert'), 0);
    sim.addPlayer(playerInit(2, 1), 0);
    sim.step(17);
    const bot = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    const brain = bot.brain!;
    place(sim, 2, { x: 0, y: 0, z: 12 }, Math.PI);
    // Human stays crouched and silent behind the wall.
    for (let i = 0; i < 180; i++) {
      drive(sim, { 2: { btn: Btn.CROUCH } });
      // Keep the bot in place (it may roam): re-place without resetting the brain.
      bot.move.pos.x = 0;
      bot.move.pos.z = 0;
    }
    expect(brain.targetId).toBeNull();
    expect(brain.mem.has(2)).toBe(false);
    expect(P(sim, 2).hp).toBe(P(sim, 2).maxHp);
    // Step into view: the bot reacts and shoots.
    place(sim, 2, { x: 10, y: 0, z: 3 }, Math.PI);
    let hurt = false;
    for (let i = 0; i < 240 && !hurt; i++) {
      drive(sim, { 2: { btn: 0 } });
      hurt = P(sim, 2).hp < P(sim, 2).maxHp || !P(sim, 2).alive;
    }
    expect(hurt).toBe(true);
  });

  it('bots act through InputCmds (sequence advances; turn speed is bounded)', () => {
    const sim = makeSim({ map: flatMap(), mode: 'tdm' });
    sim.addPlayer(botInit(1, 0, 'expert'), 0);
    sim.addPlayer(playerInit(2, 1), 0);
    sim.step(17);
    const bot = place(sim, 1, { x: 0, y: 0, z: 0 }, 0);
    place(sim, 2, { x: 0, y: 0, z: -12 }, 0); // directly behind the bot
    const s0 = bot.lastSeq;
    const yaw0 = bot.move.yaw;
    drive(sim, { 2: {} }, 1);
    const turned = Math.abs(bot.move.yaw - yaw0);
    expect(bot.lastSeq).toBeGreaterThan(s0);
    // Expert turn speed bounds the yaw change in one substep (no instant 180).
    expect(turned).toBeLessThan(Math.PI / 4);
    idle(sim, 10);
  });
});

describe('performance', () => {
  it('12 bots: average ms per 30 Hz server tick', () => {
    const results: string[] = [];
    let worstAvg = 0;
    for (const map of [foundry, skyline, blackcurrent]) {
      getNavGraph(map);
      const sim = makeSim({ map, mode: 'tdm', rules: { scoreLimit: 0, timeLimitSec: 0 }, seed: 11 });
      for (let i = 1; i <= 12; i++) sim.addPlayer(botInit(i, i <= 6 ? 0 : 1), 0);
      runFor(sim, 0, 5000); // warm-up
      const perf = (globalThis as unknown as { performance: { now(): number } }).performance;
      const ticks = 30 * 60;
      let max = 0;
      const t0 = perf.now();
      let now = 5000;
      for (let i = 0; i < ticks; i++) {
        const a = perf.now();
        now += 1000 / 30;
        sim.step(now);
        sim.drainEvents();
        for (const p of sim.g.list) if (!p.bot) sim.snapshotFor(p.id);
        const d = perf.now() - a;
        if (d > max) max = d;
      }
      const avg = (perf.now() - t0) / ticks;
      worstAvg = Math.max(worstAvg, avg);
      results.push(`${map.id}: avg ${avg.toFixed(3)} ms/tick, max ${max.toFixed(2)} ms (nav ${getNavGraph(map).count} nodes, built in ${getNavGraph(map).buildMs.toFixed(0)} ms)`);
    }
    console.log(`[bench] 12 bots 6v6 TDM, 60 s simulated per map\n  ${results.join('\n  ')}`);
    expect(worstAvg).toBeLessThan(2);
  }, 120000);
});

describe('dificultad en plena partida', () => {
  it('cambia los parámetros del bot sin reiniciarlo y no afecta a humanos', () => {
    const sim = makeSim({ map: flatMap() });
    sim.addPlayer(botInit(1, 0, 'recruit'), 0);
    sim.addPlayer(playerInit(2, 1), 0);
    runFor(sim, 0, 500);
    const brain = P(sim, 1).brain!;
    const before = brain.diff;
    sim.setBotDifficulty(1, 'veteran');
    sim.setBotDifficulty(2, 'veteran');
    expect(P(sim, 1).brain).toBe(brain);
    expect(brain.diff.reactionMs).toBeLessThan(before.reactionMs);
    expect(P(sim, 2).brain ?? null).toBeNull();
  });
});
