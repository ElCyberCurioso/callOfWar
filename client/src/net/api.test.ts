import { describe, expect, it } from 'vitest';
import { ApiClient, ApiError, buildUrl, errorKey, summarizeRtt } from './api';

const res = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status });

describe('api client', () => {
  it('builds urls', () => {
    expect(buildUrl('http://x/', '/api/rooms', { a: 1, b: undefined, c: 'x y' })).toBe('http://x/api/rooms?a=1&c=x%20y');
  });
  it('not configured', async () => {
    await expect(new ApiClient({ baseUrl: '' }).health()).rejects.toMatchObject({ kind: 'not_configured' });
  });
  it('maps http error codes', async () => {
    const c = new ApiClient({ baseUrl: 'http://x', fetchImpl: async () => res(404, { error: 'room_not_found' }) });
    const e = (await c.getRoom('ZZZ').catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.messageKey).toBe('err.room_not_found');
    expect(errorKey('weird')).toBe('err.generic');
  });
  it('maps network failure and timeout', async () => {
    const bad = new ApiClient({ baseUrl: 'http://x', fetchImpl: async () => { throw new TypeError('fail'); } });
    await expect(bad.health()).rejects.toMatchObject({ kind: 'network' });
    const slow = new ApiClient({
      baseUrl: 'http://x', timeoutMs: 20,
      fetchImpl: (_u, init) => new Promise((_r, rej) => { (init?.signal as AbortSignal).addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))); }),
    });
    await expect(slow.getRoom('A')).rejects.toMatchObject({ kind: 'timeout' });
  });
  it('accepts array or wrapped lists', async () => {
    const c = new ApiClient({ baseUrl: 'http://x', fetchImpl: async () => res(200, { rooms: [{ code: 'A' }] }) });
    expect(await c.listPublicRooms()).toHaveLength(1);
  });
  it('rtt summary', () => {
    expect(summarizeRtt([10, 20, 10])).toEqual({ rttMs: 13, jitterMs: 10 });
    expect(summarizeRtt([])).toEqual({ rttMs: 0, jitterMs: 0 });
  });
});
