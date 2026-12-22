import { describe, expect, it } from 'vitest';
import { DebouncedSaver, MemoryStore, LocalStorageStore, openStore, runMigrations, type StorageLike } from './kv';

function fakeLs(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k),
    key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; },
  };
}

describe('persistence', () => {
  it('falls back to memory with no storage', async () => {
    const s = await openStore({});
    expect(s.kind).toBe('memory');
    await s.set('a', { x: 1 });
    expect(await s.get('a')).toEqual({ x: 1 });
  });
  it('falls back to localStorage when idb missing', async () => {
    const s = await openStore({ localStorage: fakeLs() });
    expect(s.kind).toBe('localstorage');
    await s.set('k', [1, 2]);
    expect(await s.get('k')).toEqual([1, 2]);
    expect(await s.keys()).toEqual(['k']);
    await s.delete('k');
    expect(await s.get('k')).toBeUndefined();
  });
  it('falls back to memory if localStorage throws', async () => {
    const bad: StorageLike = { ...fakeLs(), setItem() { throw new Error('quota'); } };
    expect((await openStore({ localStorage: bad })).kind).toBe('memory');
  });
  it('runs migrations once', async () => {
    const s = new MemoryStore();
    let n = 0;
    const m = [async () => { n++; }, async () => { n++; }];
    expect(await runMigrations(s, m)).toBe(2);
    expect(await runMigrations(s, m)).toBe(2);
    expect(n).toBe(2);
  });
  it('debounces saves', async () => {
    const s = new MemoryStore();
    const d = new DebouncedSaver(s, 10_000);
    d.schedule('a', () => 1);
    d.schedule('a', () => 2);
    await d.flush();
    expect(await s.get('a')).toBe(2);
    void LocalStorageStore;
  });
});
