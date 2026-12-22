import { describe, expect, it } from 'vitest';
import { MAX_RTC_DATA } from '@zf/shared/protocol/messages';
import { decodeSignal, encodeSignal, sameChannel } from './channel';
import { parseIceServers } from '../core/config';

describe('voice rules', () => {
  it('everyone hears each other outside a match; in a match only the same team', () => {
    expect(sameChannel('lobby', { team: 0 }, { team: 1 })).toBe(true);
    expect(sameChannel('playing', { team: 0 }, { team: 0 })).toBe(true);
    expect(sameChannel('playing', { team: 0 }, { team: 1 })).toBe(false);
    // Un espectador no puede contar a un jugador lo que ve.
    expect(sameChannel('playing', { team: 0 }, { team: 2 })).toBe(false);
  });
  it('rejects anything that is not a known signal', () => {
    for (const bad of ['', '{', 'null', '1', '{"k":"exec"}', '{"k":"offer"}', '{"k":"offer","sdp":"<b>"}', '{"k":"answer","sdp":5}']) expect(decodeSignal(bad)).toBeNull();
    expect(decodeSignal(encodeSignal({ k: 'offer', sdp: 'v=0\r\n' })!)).toEqual({ k: 'offer', sdp: 'v=0\r\n' });
    expect(encodeSignal({ k: 'offer', sdp: `v=0${'x'.repeat(MAX_RTC_DATA)}` })).toBeNull();
  });
  it('ICE servers: none unless configured, list or JSON', () => {
    expect(parseIceServers(undefined)).toEqual([]);
    expect(parseIceServers('stun:a.example:3478, http://no')).toEqual([{ urls: 'stun:a.example:3478' }]);
    expect(parseIceServers('[{"urls":"turn:t.example","username":"u","credential":"c"},{"urls":5}]')).toEqual([{ urls: ['turn:t.example'], username: 'u', credential: 'c' }]);
    expect(parseIceServers('[nope')).toEqual([]);
  });
});
