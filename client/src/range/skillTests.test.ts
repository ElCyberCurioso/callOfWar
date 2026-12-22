/** Pruebas de habilidad: puntuación, avance y fin de cada una. */
import { describe, expect, it } from 'vitest';
import { RANGE_TARGETS } from '@zf/shared/maps/range';
import { COUNTDOWN_MS, HANDLING_STEPS, HandlingTest, PRECISION_GRACE_MS, PRECISION_SEQUENCE, PrecisionTest, REACTION_ROUNDS, REACTION_WINDOW_MS, RECOIL_MAX_DEG, RECOIL_REST_MS, RECOIL_SERIES, RECOIL_SHOTS, ReactionTest, RecoilTest, TRACKING_MS, TrackingTest, handlingScore, precisionPoints, reactionPoints } from './skillTests';
import { TargetField, type TargetHit, type TargetState } from './targets';

const hitOn = (target: TargetState, zone: TargetHit['zone'] = 'chest'): TargetHit[] => [{ target, damage: 30, zone, headshot: zone === 'head', dist: target.def.distance, pellets: 1, killed: false, ttkMs: 0, point: { x: 0, y: 0, z: 0 } }];
const noInput = { aimed: null };
const lit = (f: TargetField): TargetState[] => f.targets.filter((x) => x.wantUp);

describe('skill test scoring', () => {
  it('precision: zone × distance', () => {
    expect(precisionPoints('head', 10)).toBe(110);
    expect(precisionPoints('chest', 50)).toBe(105);
    expect(precisionPoints('limb', 75)).toBe(53);
    expect(precisionPoints('head', 75)).toBeGreaterThan(precisionPoints('head', 25));
  });
  it('reaction: faster is better, floor 10, headshot bonus', () => {
    expect(reactionPoints(0, false)).toBe(150);
    expect(reactionPoints(REACTION_WINDOW_MS / 2, false)).toBe(75);
    expect(reactionPoints(REACTION_WINDOW_MS, false)).toBe(10);
    expect(reactionPoints(200, true) - reactionPoints(200, false)).toBe(25);
  });
  it('handling: 6000 at zero, 0 at the limit', () => {
    expect(handlingScore(0)).toBe(6000);
    expect(handlingScore(30_000)).toBe(3000);
    expect(handlingScore(70_000)).toBe(0);
  });
});

describe('skill test flow', () => {
  it('precision: one counted shot per target, countdown shots ignored, ends after the sequence', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t = new PrecisionTest(f, 'ax14', () => 0.5);
    t.shot(hitOn(f.targets[0]!));
    expect(t.shots).toBe(0);
    t.update(COUNTDOWN_MS, noInput);
    t.update(16, noInput);
    expect(lit(f).map((x) => x.name)).toEqual([PRECISION_SEQUENCE[0]]);
    let expected = 0;
    for (const name of PRECISION_SEQUENCE) {
      t.update(PRECISION_GRACE_MS + 1, noInput);
      const target = f.byName(name)!;
      expect(target.lit).toBe(true);
      t.shot(hitOn(target, 'head'));
      t.shot(hitOn(target, 'head')); // resto de la ráfaga: no cuenta
      expected += precisionPoints('head', target.def.distance);
    }
    expect(t.phase).toBe('done');
    const r = t.result()!;
    expect(r.score).toBe(expected);
    expect(r.shots).toBe(PRECISION_SEQUENCE.length);
    expect(r.headshots).toBe(PRECISION_SEQUENCE.length);
    expect(r.completed).toBe(true);
  });

  it('reaction: rounds, misses cost points and the average reaction is measured', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t = new ReactionTest(f, 'ax14', () => 0);
    t.update(COUNTDOWN_MS, noInput);
    for (let round = 0; round < REACTION_ROUNDS; round++) {
      for (let i = 0; i < 200 && lit(f).length === 0; i++) t.update(20, noInput);
      const up = lit(f);
      expect(up).toHaveLength(1);
      if (round === 0) { t.shot([]); expect(t.score).toBe(0); }
      t.update(300, noInput);
      t.shot(hitOn(up[0]!));
    }
    expect(t.phase).toBe('done');
    const r = t.result()!;
    expect(r.hits).toBe(REACTION_ROUNDS);
    expect(r.shots).toBe(REACTION_ROUNDS + 1);
    expect(r.metric).toBeGreaterThanOrEqual(300);
    expect(r.metric).toBeLessThan(340);
    expect(r.score).toBeGreaterThan(REACTION_ROUNDS * reactionPoints(340, false) - 5);
  });

  it('reaction: an unanswered target times out and the round still counts', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t = new ReactionTest(f, 'ax14', () => 0.99);
    t.update(COUNTDOWN_MS, noInput);
    for (let i = 0; i < 200 && lit(f).length === 0; i++) t.update(20, noInput);
    t.update(REACTION_WINDOW_MS + 20, noInput);
    expect(lit(f)).toHaveLength(0);
    expect(t.progress).toBe(`1/${REACTION_ROUNDS}`);
  });

  it('tracking: score is the fraction of time on target (×1000)', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t = new TrackingTest(f, 'ax14', Math.random);
    t.update(COUNTDOWN_MS, noInput);
    const target = lit(f)[0]!;
    expect(f.invulnerable).toBe(true);
    for (let ms = 0; ms < TRACKING_MS; ms += 50) t.update(50, { aimed: ms < TRACKING_MS / 4 ? target : null });
    expect(t.phase).toBe('done');
    const r = t.result()!;
    expect(r.score).toBe(250);
    expect(r.metric).toBeCloseTo(0.25, 2);
    expect(f.invulnerable).toBe(false);
  });

  it('handling: only the expected step advances the drill', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t = new HandlingTest(f, 'ax14', Math.random);
    t.update(COUNTDOWN_MS, noInput);
    const tgt = f.byName('T02')!;
    let ms = 0;
    for (const step of HANDLING_STEPS) {
      expect(t.currentStep).toBe(step);
      t.weapon({ reloadDone: step === 'swap', switchDone: step === 'reload' }); // la acción equivocada no cuenta
      expect(t.currentStep).toBe(step);
      t.update(500, noInput);
      ms += 500;
      if (step === 'hit') t.shot(hitOn(tgt)); else t.weapon({ reloadDone: step === 'reload', switchDone: step === 'swap' });
    }
    expect(t.phase).toBe('done');
    expect(t.result()!.score).toBe(handlingScore(ms));
  });

  /** Tres series completas; `climb` = grados que sube la puntería con cada disparo. */
  const recoilRun = (climb: number, hit = true): RecoilTest => {
    const f = new TargetField(RANGE_TARGETS);
    const t = new RecoilTest(f, 'ax14', Math.random);
    t.update(COUNTDOWN_MS, noInput);
    const hits = hit ? hitOn(f.byName('T02')!) : [];
    for (let s = 0; s < RECOIL_SERIES; s++) {
      for (let i = 0; i < RECOIL_SHOTS; i++) { t.shot(hits, 1, 0.1 + (i * climb * Math.PI) / 180); t.update(90, noInput); }
      t.update(RECOIL_REST_MS + 1, noInput);
    }
    return t;
  };
  it('recoil: a steady aim scores 1000, letting it climb scores less, missing the target scores 0', () => {
    expect(recoilRun(0).result()).toMatchObject({ score: 1000, metric: 0, completed: true });
    const loose = recoilRun(0.15).result()!;
    expect(loose.metric).toBeCloseTo(0.75, 3); // media de 0,15 … 1,35
    expect(loose.score).toBe(500);
    expect(recoilRun(RECOIL_MAX_DEG).result()!.score).toBe(0);
    expect(recoilRun(0, false).result()!.score).toBe(0);
  });
  it('recoil: holding the trigger does not start the next series; stopping early loses the missing shots', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t = new RecoilTest(f, 'ax14', Math.random);
    t.update(COUNTDOWN_MS, noInput);
    const hits = hitOn(f.byName('T02')!);
    const shots = (n: number): void => { for (let i = 0; i < n; i++) { t.shot(hits, 0, 0); t.update(90, noInput); } };
    shots(RECOIL_SHOTS + 20);
    expect(t.shots).toBe(RECOIL_SHOTS);
    t.update(RECOIL_REST_MS + 1, noInput);
    shots(1); t.update(1000, noInput); // un disparo suelto no gasta la serie
    expect(t.progress).toBe(`2/${RECOIL_SERIES}`);
    shots(5); t.update(1000, noInput);
    expect(t.progress).toBe(`3/${RECOIL_SERIES}`);
    t.update(RECOIL_REST_MS, noInput);
    shots(RECOIL_SHOTS);
    expect(t.phase).toBe('done');
    expect(t.result()!.score).toBe(Math.round((1000 * (9 + 4 + 9)) / 27));
  });

  it('times out with completed = false', () => {
    const f = new TargetField(RANGE_TARGETS);
    const t = new HandlingTest(f, 'ax14', Math.random);
    t.update(COUNTDOWN_MS, noInput);
    for (let i = 0; i < 70; i++) t.update(1000, noInput);
    expect(t.phase).toBe('done');
    expect(t.result()).toMatchObject({ completed: false, score: 0 });
    expect(t.elapsedMs).toBe(t.limitMs);
  });
});
