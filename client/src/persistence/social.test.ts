import { describe, expect, it } from 'vitest';
import { DEFAULT_SOCIAL_KEYS, sanitizeSocial } from './repos';
import { hasKey } from '../localization';
import { parseHash } from '../core/router';
import { STARTABLE_VOTES } from '@zf/shared/protocol/lobby';
import { GAME_EVENTS } from '@zf/shared/room/events';

describe('social preferences', () => {
  it('starts safe with nothing or garbage stored', () => {
    for (const raw of [null, undefined, 5, 'x', { keys: 1, playerVolume: 'x', tournaments: {} }]) {
      expect(sanitizeSocial(raw)).toEqual({ hidePresence: false, keys: DEFAULT_SOCIAL_KEYS, voiceVolume: 1, playerVolume: {}, tournaments: [] });
    }
  });
  it('clamps volumes and never leaves two actions on one key', () => {
    expect(sanitizeSocial({ voiceVolume: 9, playerVolume: { Ana: -1, Beto: 0.4 } })).toMatchObject({ voiceVolume: 1, playerVolume: { Ana: 0, Beto: 0.4 } });
    expect(sanitizeSocial({ keys: { talk: 'KeyT' } }).keys.talk).toBe('KeyT');
    expect(sanitizeSocial({ keys: { talk: 'KeyJ', voteYes: 'KeyJ' } }).keys).toEqual(DEFAULT_SOCIAL_KEYS);
  });
  it('links open the right screen', () => {
    expect(parseHash('#/tournament/V7X9J3')).toMatchObject({ name: 'tournament', params: { code: 'V7X9J3' } });
    expect(parseHash('#/friends?add=abc')).toMatchObject({ name: 'friends', query: { add: 'abc' } });
  });
  it('texts built from codes exist', () => {
    const keys = [
      ...STARTABLE_VOTES.map((k) => `vote.do.${k}`), ...GAME_EVENTS.map((e) => `events.metric.${e.challenge.metric}`),
      ...['vote_start', 'vote_pass', 'vote_fail'].map((k) => `sys.${k}`), ...['forfeit', 'walkover', 'bye', 'void'].map((k) => `tour.reason.${k}`),
      ...['open', 'running', 'finished', 'cancelled'].map((k) => `tour.st.${k}`), ...['on', 'off', 'connecting', 'blocked'].map((k) => `voice.st.${k}`),
      ...['not_found', 'not_open', 'full', 'already_in', 'not_in', 'not_owner', 'not_enough', 'not_running', 'no_match', 'not_ready', 'too_early', 'wrong_room', 'not_participant', 'conflict'].map((k) => `err.api.tournament_${k}`),
    ];
    expect(keys.filter((k) => !hasKey(k))).toEqual([]);
  });
});
