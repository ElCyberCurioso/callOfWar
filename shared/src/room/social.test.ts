/** Anfitrión en partida, votaciones, espectadores a mitad de partida, salas de torneo, rtc, eventos. */
import { describe, expect, it } from 'vitest';
import { LOBBY_COUNTDOWN_MS, POST_MATCH_MS, PROTOCOL_VERSION, RECONNECT_GRACE_MS, SPECTATOR_TEAM } from '../constants/index';
import { DEFAULT_CLASSES } from '../content/classes';
import { DEFAULT_COSMETICS, EMBLEM_BY_ID, CARD_BY_ID } from '../content/cosmetics';
import { MODE_BY_ID, MUTATOR_BY_ID } from '../content/modes';
import { CloseCode } from '../protocol/messages';
import { parseC2S } from '../protocol/validate';
import type { MatchResult } from '../types/game';
import { POLL_COOLDOWN_MS, POLL_MS, RTC_BURST, RTC_RATE_PER_SEC, RoomCore } from './RoomCore';
import { GAME_EVENTS, SPECIAL_PLAYLISTS, clampEventPct, currentEvent, eventProgressFrom, eventXpPct, specialOfDay } from './events';
import { computeXp, sanitizeCosmetics } from './helpers';
import { sha256Hex } from './sha256';
import type { RoomCoreOptions, TournamentOutcome } from './types';
import { FakeConn, FakeHost, settle } from './testing/fakeHost';
import { matchWeaponXp } from './weaponXp';

const PA = 'profile-aaaaaaaaaaaa';
const PB = 'profile-bbbbbbbbbbbb';
const PC = 'profile-cccccccccccc';
const TOK = 'token-0123456789abcdef';
const ALL = { domination: true, hardpoints: true, bombSites: true };
const MAPS = ['foundry', 'harbor', 'summit'].map((id) => ({ id, name: id, objectives: ALL }));

function setup(opts: Partial<RoomCoreOptions> = {}) {
  const outcomes: TournamentOutcome[] = [];
  const host = new FakeHost({ verifyProfile: async (id, tk) => (tk === TOK && id.startsWith('profile-') ? { level: 3, prestige: 0 } : null) });
  (host as { onTournamentResult?: unknown }).onTournamentResult = (_r: unknown, o: TournamentOutcome) => void outcomes.push(o);
  const room = new RoomCore('ABC234', host, { adminTokenHash: sha256Hex('admin-token-0123456789'), maps: MAPS, tickHz: 30, ...opts });
  return { host, room, outcomes };
}
async function join(room: RoomCore, name: string, extra: Record<string, unknown> = {}) {
  const c = new FakeConn(`ip-${name}`);
  room.handleOpen(c);
  room.handleMessage(c, JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name, level: 10, prestige: 0, cosmetics: DEFAULT_COSMETICS, loadout: DEFAULT_CLASSES[0], ...extra }));
  await settle();
  return c;
}
const send = (room: RoomCore, c: FakeConn, msg: Record<string, unknown>) => room.handleMessage(c, JSON.stringify(msg));
const idOf = (c: FakeConn) => c.of('welcome')[0]!.you;
async function begin(host: FakeHost, room: RoomCore) {
  host.clock.advance(LOBBY_COUNTDOWN_MS);
  await settle();
  expect(room.getPhase()).toBe('playing');
}
async function match(host: FakeHost, room: RoomCore, c: FakeConn) {
  send(room, c, { t: 'host', action: { a: 'start' } });
  await begin(host, room);
}

describe('host powers during a match', () => {
  it('only the host can end, restart, kick, add bots or transfer', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    await match(host, room, a);
    for (const action of [{ a: 'end_match' }, { a: 'restart' }, { a: 'kick', id: idOf(a) }, { a: 'add_bot' }, { a: 'transfer', id: idOf(b) }, { a: 'close' }]) {
      b.clear();
      send(room, b, { t: 'host', action });
      expect(b.last('err')?.code).toBe('not_host');
    }
    expect(room.getPhase()).toBe('playing');
    expect(room.getLobbyState()).toMatchObject({ hostId: idOf(a) });
    expect(room.getLobbyState().players).toHaveLength(2);
    send(room, a, { t: 'host', action: { a: 'end_match' } });
    expect(b.last('end')?.result).toMatchObject({ reason: 'host', ranked: false });
    expect(Object.values(b.last('end')!.xp).every((x) => x.total === 0)).toBe(true);
  });

  it('after a transfer the old host loses the powers and the new one has them', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    await match(host, room, a);
    send(room, a, { t: 'host', action: { a: 'transfer', id: idOf(b) } });
    send(room, a, { t: 'host', action: { a: 'end_match' } });
    expect(a.last('err')?.code).toBe('not_host');
    send(room, b, { t: 'host', action: { a: 'kick', id: idOf(a) } });
    expect(a.closed?.code).toBe(CloseCode.KICKED);
  });
});

describe('player votes', () => {
  it('validates the message', () => {
    const p = (m: Record<string, unknown>) => parseC2S(JSON.stringify({ t: 'vote_start', ...m }));
    expect(p({ kind: 'restart' })).toEqual({ t: 'vote_start', kind: 'restart' });
    expect(p({ kind: 'change_map', option: 'harbor' })).toBeTruthy();
    expect(p({ kind: 'change_map' })).toBeNull();
    expect(p({ kind: 'next_map' })).toBeNull();
    expect(p({ kind: 'restart', option: 'x' })).toBeNull();
    expect(p({ kind: 'next_mode', option: { x: 1 } })).toBeNull();
  });

  it('change map: needs a majority, then restarts on the new map', async () => {
    const { host, room } = setup();
    const [a, b, c] = [await join(room, 'A1'), await join(room, 'B1'), await join(room, 'C1')];
    await match(host, room, a);
    send(room, b, { t: 'vote_start', kind: 'change_map', option: 'harbor' });
    expect(room.getLobbyState().vote).toMatchObject({ kind: 'change_map', target: 'harbor', by: idOf(b), options: ['yes', 'no'] });
    expect(room.getPhase()).toBe('playing');
    send(room, c, { t: 'vote', choice: 0 });
    expect(room.getLobbyState()).toMatchObject({ phase: 'countdown', vote: null, settings: { mapId: 'harbor' } });
    await begin(host, room);
    expect(a.last('start')?.mapId).toBe('harbor');
  });

  it('rejected, expired and repeated proposals change nothing', async () => {
    const { host, room } = setup();
    const [a, b] = [await join(room, 'A1'), await join(room, 'B1')];
    await match(host, room, a);
    send(room, a, { t: 'vote_start', kind: 'restart' });
    send(room, b, { t: 'vote_start', kind: 'balance' });
    expect(b.last('err')?.code).toBe('invalid_action');
    send(room, b, { t: 'vote', choice: 1 });
    expect(room.getLobbyState().vote).toBeNull();
    expect(room.getPhase()).toBe('playing');
    a.clear();
    send(room, a, { t: 'vote_start', kind: 'restart' });
    expect(a.last('err')?.code).toBe('rate_limited');
    host.clock.advance(POLL_COOLDOWN_MS);
    send(room, a, { t: 'vote_start', kind: 'restart' });
    expect(room.getLobbyState().vote).not.toBeNull();
    host.clock.advance(POLL_MS);
    expect(room.getLobbyState().vote).toBeNull();
    expect(room.getPhase()).toBe('playing');
  });

  it('next mode waits for the end of the match; the map vote already offers maps for it', async () => {
    const { host, room } = setup();
    const a = await join(room, 'A1');
    await match(host, room, a);
    send(room, a, { t: 'vote_start', kind: 'next_mode', option: 'dom' }); // único humano: mayoría inmediata
    expect(room.getPhase()).toBe('playing');
    expect(room.getLobbyState().settings.modeId).toBe('tdm');
    send(room, a, { t: 'host', action: { a: 'end_match' } });
    host.clock.advance(POST_MATCH_MS);
    expect(room.getLobbyState().settings.modeId).toBe('dom');
  });

  it('rematch only after a match; balance only with teams; a leaver is no longer counted', async () => {
    const { host, room } = setup();
    const [a, b] = [await join(room, 'A1'), await join(room, 'B1')];
    send(room, a, { t: 'vote_start', kind: 'rematch' });
    expect(a.last('err')?.code).toBe('invalid_action');
    await match(host, room, a);
    send(room, a, { t: 'vote_start', kind: 'restart' });
    send(room, b, { t: 'leave' });
    expect(room.getPhase()).toBe('countdown');
  });
});

describe('joining as a spectator mid-match', () => {
  it('watches without entering the simulation, even when the match is closed to players', async () => {
    const { host, room } = setup();
    await room.configure({ settings: { rules: { allowJoinInProgress: false } } });
    const a = await join(room, 'A1');
    await join(room, 'B1');
    await match(host, room, a);
    const late = await join(room, 'Late');
    expect(late.closed?.code).toBe(CloseCode.IN_PROGRESS);
    const w = await join(room, 'Watcher', { spectate: true });
    expect(w.last('start')?.spectator).toBe(true);
    expect(w.last('start')?.roster).toHaveLength(2);
    expect(room.getLobbyState().players.find((p) => p.name === 'Watcher')?.team).toBe(SPECTATOR_TEAM);
    host.clock.advance(200);
    expect(w.of('s').length).toBeGreaterThan(0);
  });

  it('never takes the seat of a bot', async () => {
    const { host, room } = setup();
    await room.configure({ settings: { maxPlayers: 2 } });
    const a = await join(room, 'A1');
    send(room, a, { t: 'host', action: { a: 'add_bot' } });
    await match(host, room, a);
    const w = await join(room, 'Watcher', { spectate: true });
    expect(w.closed?.code).toBe(CloseCode.ROOM_FULL);
    expect(room.getLobbyState().players.some((p) => p.bot)).toBe(true);
  });
});

describe('unlock level', () => {
  it('a new account keeps the claimed level for unlocks; the server level is shown apart', async () => {
    const { room } = setup();
    const op = { ...DEFAULT_COSMETICS, operator: 'tech' }; // nivel 40
    const a = await join(room, 'A1', { level: 45, cosmetics: op, profileId: PA, profileToken: TOK });
    const me = room.getLobbyState().players.find((p) => p.id === idOf(a))!;
    expect(me).toMatchObject({ level: 45, verifiedLevel: 3, profileId: PA });
    expect(me.cosmetics.operator).toBe('tech');
    const g = await join(room, 'G1', { level: 5 });
    const guest = room.getLobbyState().players.find((p) => p.id === idOf(g))!;
    expect(guest.verifiedLevel).toBeUndefined();
    expect(guest.profileId).toBeUndefined();
  });

  it('presence lists verified connected profiles only, and can be hidden', async () => {
    const { room } = setup();
    await join(room, 'A1', { profileId: PA, profileToken: TOK });
    await join(room, 'B1', { profileId: PB, profileToken: TOK, hidePresence: true });
    await join(room, 'C1', { profileId: PC, profileToken: 'wrong-token-0123456789' });
    expect(room.getSummary().profileIds).toEqual([PA]);
  });
});

describe('tournament rooms', () => {
  const tournament = { code: 'TTTT2222', matchId: 'r1m1', name: 'Copa', players: [{ profileId: PA, name: 'A1' }, { profileId: PB, name: 'B1' }] } as NonNullable<RoomCoreOptions['tournament']>;
  async function two() {
    const s = setup({ tournament });
    await s.room.configure({ settings: { modeId: 'duel' } });
    const a = await join(s.room, 'A1', { profileId: PA, profileToken: TOK });
    const b = await join(s.room, 'B1', { profileId: PB, profileToken: TOK });
    return { ...s, a, b };
  }

  it('only the two verified profiles play; the rest watch; nobody is host', async () => {
    const { room, a } = await two();
    const x = await join(room, 'A1', { profileId: PA, profileToken: 'forged-token-0123456789' });
    const st = room.getLobbyState();
    expect(st.hostId).toBe(0);
    expect(st.players.map((p) => p.team)).toEqual([0, 1, SPECTATOR_TEAM]);
    send(room, a, { t: 'host', action: { a: 'add_bot' } });
    expect(a.last('err')?.code).toBe('not_host');
    send(room, x, { t: 'team', team: 0 });
    expect(x.last('err')?.code).toBe('invalid_action');
    send(room, a, { t: 'vote_start', kind: 'balance' });
    expect(a.last('err')?.code).toBe('invalid_action');
  });

  it('starts when both are ready and reports the winner of the simulation', async () => {
    const { host, room, outcomes, a, b } = await two();
    send(room, a, { t: 'ready', ready: true });
    expect(room.getPhase()).toBe('lobby');
    send(room, b, { t: 'ready', ready: true });
    await begin(host, room);
    host.lastSim.stubKill(idOf(b), idOf(a));
    host.lastSim.forceEnd();
    host.clock.advance(100);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ winnerProfileId: PB, reason: 'played' });
    host.clock.advance(POST_MATCH_MS);
    expect(room.getLobbyState().tournament?.winner).toBe('B1');
    send(room, a, { t: 'ready', ready: true });
    send(room, b, { t: 'ready', ready: true });
    expect(room.getPhase()).toBe('lobby');
  });

  it('dropping out mid-match forfeits only after the reconnection period', async () => {
    const { host, room, outcomes, a, b } = await two();
    send(room, a, { t: 'ready', ready: true });
    send(room, b, { t: 'ready', ready: true });
    await begin(host, room);
    room.handleClose(a);
    host.clock.advance(RECONNECT_GRACE_MS - 1000);
    expect(outcomes).toHaveLength(0);
    const back = await join(room, 'A1', { profileId: PA, profileToken: TOK }); // sin token de plaza: por perfil
    expect(back.of('welcome')[0]?.resumed).toBe(true);
    room.handleClose(back);
    host.clock.advance(RECONNECT_GRACE_MS + 1000);
    expect(outcomes).toEqual([expect.objectContaining({ winnerProfileId: PB, reason: 'forfeit' })]);
    expect(b.last('end')?.result).toMatchObject({ reason: 'forfeit', ranked: false });
  });

  it('survives hibernation', async () => {
    const { room } = await two();
    const r = RoomCore.restore(JSON.parse(JSON.stringify(room.serialize())), new FakeHost(), { maps: MAPS });
    expect(r.getLobbyState().tournament).toMatchObject({ matchId: 'r1m1', winner: null });
  });
});

describe('rtc relay', () => {
  it('reaches only the addressed player and is rate limited', async () => {
    const { host, room } = setup();
    const [a, b, c] = [await join(room, 'A1'), await join(room, 'B1'), await join(room, 'C1')];
    host.clock.advance(10_000);
    for (let i = 0; i < RTC_BURST + 15; i++) send(room, a, { t: 'rtc', to: idOf(b), data: `m${i}` });
    expect(b.of('rtc')).toHaveLength(RTC_BURST);
    expect(b.of('rtc')[0]).toEqual({ t: 'rtc', from: idOf(a), data: 'm0' });
    expect(c.of('rtc')).toHaveLength(0);
    host.clock.advance(1000);
    for (let i = 0; i < RTC_BURST; i++) send(room, a, { t: 'rtc', to: idOf(b), data: 'x' });
    expect(b.of('rtc')).toHaveLength(RTC_BURST + RTC_RATE_PER_SEC);
    send(room, c, { t: 'rtc', to: idOf(c), data: 'self' });
    expect(c.of('rtc')).toHaveLength(0);
  });
});

describe('events', () => {
  const MON = Date.UTC(2026, 11, 21);
  const res = (modeId: string, ranked = true) => ({
    modeId, ranked, winnerTeam: 0, winnerId: null, rows: [{ id: 1, team: 0 }],
    stats: { 1: { kills: 10, assists: 4, headshots: 2, captures: 3, defends: 0, objectives: 3, streaksUsed: 0, medals: [], score: 0, weapons: {} } },
  }) as unknown as MatchResult;

  it('is the same all week, changes on Monday UTC and rotates through all', () => {
    expect(currentEvent(MON).key).toBe(currentEvent(MON + 7 * 86_400_000 - 1).key);
    expect(currentEvent(MON).startsAt).toBe(MON);
    expect(currentEvent(MON - 1).key).not.toBe(currentEvent(MON).key);
    const seen = new Set(GAME_EVENTS.map((_, i) => currentEvent(MON + i * 7 * 86_400_000).def.id));
    expect(seen.size).toBe(GAME_EVENTS.length);
  });

  it('refers to real modes, mutators and cosmetics', () => {
    for (const e of GAME_EVENTS) {
      expect(MODE_BY_ID[e.featuredMode].ranked).toBe(true);
      expect((e.reward.kind === 'emblem' ? EMBLEM_BY_ID : CARD_BY_ID)[e.reward.id]).toBeTruthy();
    }
    for (const p of SPECIAL_PLAYLISTS) for (const x of p.mutators) expect(MUTATOR_BY_ID[x]).toBeTruthy();
    expect(specialOfDay(MON, () => ['a', 'b']).mapId).not.toBe(specialOfDay(MON + 86_400_000, () => ['a', 'b']).mapId);
  });

  it('gives extra XP and progress only in ranked matches', () => {
    const mode = currentEvent(MON).def.featuredMode;
    expect(eventXpPct(res(mode), MON, 25)).toBe(25);
    expect(eventXpPct(res(mode, false), MON, 25)).toBe(0);
    expect(eventXpPct(res(mode === 'ffa' ? 'tdm' : 'ffa'), MON, 25)).toBe(0);
    expect([clampEventPct('500'), clampEventPct('0'), clampEventPct('abc')]).toEqual([100, 0, 25]);
    const base = computeXp(res(mode), 1, true);
    const plus = computeXp(res(mode), 1, true, 25);
    expect(plus.breakdown.event).toBe(Math.floor(base.total / 4));
    expect(plus.total).toBe(base.total + plus.breakdown.event!);
    expect(eventProgressFrom(res(mode, false), 1, true, MON)).toBe(0);
  });

  it('a granted cosmetic is accepted below its level, others are not', () => {
    const ctx = { level: 1, prestige: 0, weaponLevels: {}, unlockAll: false };
    const c = { ...DEFAULT_COSMETICS, emblem: 'emblem_star_target', card: 'card_gold_hex' };
    const out = sanitizeCosmetics(c, ctx, ['emblem:emblem_star_target']);
    expect(out.emblem).toBe('emblem_star_target');
    expect(out.card).toBe(DEFAULT_COSMETICS.card);
  });
});

describe('weapon XP', () => {
  it('counts kills, headshots and assists (assists go to the weapon with most hits)', () => {
    const w = (kills: number, hits: number, headshots = 0) => ({ kills, hits, headshots, shots: 50, xp: 0 });
    expect(matchWeaponXp({ assists: 3, weapons: { vx9: w(2, 10, 1), nox: w(1, 30) } })).toEqual({ vx9: 250, nox: 250 });
    expect(matchWeaponXp({ assists: 3, weapons: {} })).toEqual({});
  });
});
