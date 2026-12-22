import { describe, expect, it } from 'vitest';
import { buildHash, parseHash } from './router';

describe('router parsing', () => {
  it('parses root and empty', () => {
    expect(parseHash('').name).toBe('home');
    expect(parseHash('#/').name).toBe('home');
  });
  it('parses params', () => {
    const r = parseHash('#/room/ABC234');
    expect(r.name).toBe('room');
    expect(r.params.code).toBe('ABC234');
    expect(parseHash('#/classes/custom_3').params.id).toBe('custom_3');
    expect(parseHash('#/armory/ax14').name).toBe('weapon');
  });
  it('optional tab', () => {
    expect(parseHash('#/settings').params.tab).toBeUndefined();
    expect(parseHash('#/settings/audio').params.tab).toBe('audio');
  });
  it('query in hash', () => {
    const r = parseHash('#/range?weapon=ax14&compare=vx9');
    expect(r.name).toBe('range');
    expect(r.query).toEqual({ weapon: 'ax14', compare: 'vx9' });
  });
  it('unknown', () => {
    expect(parseHash('#/nope/zzz').name).toBe('notfound');
    expect(parseHash('#/room').name).toBe('notfound');
  });
  it('round trip', () => {
    const h = buildHash('/range', { weapon: 'ax 14', empty: '' });
    expect(h).toBe('#/range?weapon=ax%2014');
    expect(parseHash(h).query.weapon).toBe('ax 14');
  });
});

import { extractRoomCode } from './router';
describe('extractRoomCode', () => {
  it('handles codes and urls', () => {
    expect(extractRoomCode(' abc234 ')).toBe('ABC234');
    expect(extractRoomCode('https://x.github.io/zf/#/room/KQ7M2P?x=1')).toBe('KQ7M2P');
    expect(extractRoomCode('hola mundo')).toBeNull();
    expect(extractRoomCode('')).toBeNull();
  });
});
