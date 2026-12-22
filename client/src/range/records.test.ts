/** Récords del campo de tiro: fusión, saneado y persistencia en el almacén real (memoria). */
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../persistence/kv';
import { KEYS, Repos } from '../persistence/repos';
import { mergeTestRecord, sanitizeTestBook, type SkillTestResult } from './records';

const res = (score: number, over: Partial<SkillTestResult> = {}): SkillTestResult => ({
  testId: 'precision', weaponId: 'ax14', score, timeMs: 30_000, shots: 10, hits: 8, headshots: 3, accuracy: 0.8, metric: 0, completed: true, ...over,
});

describe('range records', () => {
  it('keeps the best score and always counts runs', () => {
    const a = mergeTestRecord(undefined, res(500), 1);
    expect(a).toMatchObject({ best: true, record: { bestScore: 500, runs: 1, at: 1 } });
    const b = mergeTestRecord(a.record, res(400, { weaponId: 'vx9' }), 2);
    expect(b.best).toBe(false);
    expect(b.record).toMatchObject({ bestScore: 500, weaponId: 'ax14', runs: 2, at: 1 });
    const c = mergeTestRecord(b.record, res(500), 3);
    expect(c.best).toBe(false); // empatar no es batir
    const d = mergeTestRecord(c.record, res(650, { weaponId: 'vx9' }), 4);
    expect(d).toMatchObject({ best: true, record: { bestScore: 650, weaponId: 'vx9', runs: 4, at: 4 } });
  });

  it('a zero score is not celebrated as a record', () => {
    expect(mergeTestRecord(undefined, res(0), 1).best).toBe(false);
  });

  it('sanitizes whatever is stored', () => {
    expect(sanitizeTestBook(null)).toEqual({});
    expect(sanitizeTestBook('x')).toEqual({});
    const book = sanitizeTestBook({
      precision: { bestScore: 1e9, weaponId: 'ax14', accuracy: 3, timeMs: -5, runs: 0, at: 'x', metric: 1 },
      reaction: { bestScore: 10, weaponId: 'no_such_gun' },
      tracking: 'garbage',
      bogus: { bestScore: 1, weaponId: 'ax14' },
    });
    expect(Object.keys(book)).toEqual(['precision']);
    expect(book.precision).toMatchObject({ testId: 'precision', bestScore: 1e6, accuracy: 1, timeMs: 0, runs: 1, at: 0 });
  });

  it('round-trips through the persistence layer', async () => {
    const store = new MemoryStore();
    const repos = new Repos(store, 0);
    const rec = mergeTestRecord(undefined, res(720, { testId: 'tracking', metric: 0.72 }), 99).record;
    repos.saveRangeTests(() => ({ tracking: rec }));
    await repos.flush();
    expect(await store.get(KEYS.rangeTests)).toEqual({ tracking: rec });
    expect(await new Repos(store).loadRangeTests()).toEqual({ tracking: rec });
    await store.set(KEYS.rangeTests, { tracking: { bestScore: 'nope' } });
    expect(await new Repos(store).loadRangeTests()).toEqual({});
  });
});
