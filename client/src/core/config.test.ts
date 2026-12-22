import { describe, expect, it } from 'vitest';
import { deriveWsUrl, resolveConfig } from './config';

describe('config', () => {
  it('derives ws from api', () => {
    expect(deriveWsUrl('https://api.x.dev/')).toBe('wss://api.x.dev');
    expect(deriveWsUrl('http://localhost:8787')).toBe('ws://localhost:8787');
    expect(deriveWsUrl('')).toBe('');
  });
  it('no localhost in production', () => {
    expect(resolveConfig({}, false).apiUrl).toBe('');
    expect(resolveConfig({}, true).apiUrl).toBe('http://localhost:8787');
  });
  it('explicit ws wins', () => {
    const c = resolveConfig({ VITE_API_URL: 'https://a.b', VITE_WS_URL: 'wss://ws.b' }, false);
    expect(c.wsUrl).toBe('wss://ws.b');
    expect(c.version).toBe('0.1.0');
  });
});
