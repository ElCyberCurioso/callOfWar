import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { MatchParticipant } from '@zf/shared/room/types';
import type { MatchResult, PlayerMatchStats } from '@zf/shared/types/game';
import { SqliteD1 } from '../testing/sqliteD1';
import { D1Persistence } from './D1Persistence';
import { MemoryPersistence } from './MemoryPersistence';
import { currentEvent, rewardKey } from '@zf/shared/room/events';
import { levelFromXp, MAX_LEVEL } from '@zf/shared/content/progression';
import type { MatchRecordInput, Persistence } from './Persistence';

const MIGRATIONS = ['0001_init.sql', '0002_social.sql'].map((f) => fileURLToPath(new URL(`../../migrations/${f}`, import.meta.url)));

function stats(p: Partial<PlayerMatchStats> = {}): PlayerMatchStats {
  return {
    kills: 0, deaths: 0, assists: 0, score: 0, shots: 0, hits: 0, headshots: 0, damage: 0, objectives: 0,
    captures: 0, defends: 0, bestStreak: 0, streaksUsed: 0, abilitiesUsed: 0, medals: [], timePlayedMs: 60_000,
    weapons: {}, classesUsed: [], ...p,
  };
}

function match(id: string, ranked: boolean, a: string, b: string, aWins = true): MatchRecordInput {
  const participants: MatchParticipant[] = [
    { id: 1, name: 'Alpha', profileId: a, bot: false, team: 0, finished: true },
    { id: 2, name: 'Bravo', profileId: b, bot: false, team: 1, finished: true },
    { id: 3, name: 'Bot', bot: true, team: 1, finished: true },
  ];
  const result: MatchResult = {
    modeId: 'tdm', mapId: 'foundry', winnerTeam: aWins ? 0 : 1, winnerId: null, teamScores: aWins ? [75, 40] : [40, 75],
    rows: [], mvpId: 1, durationMs: 600_000, reason: 'score', bestPlay: null, ranked,
    stats: {
      1: stats({ kills: 10, deaths: 2, score: 1000, shots: 100, hits: 40, headshots: 5, bestStreak: 6, weapons: { ar_vector: { kills: 10, shots: 100, hits: 40, headshots: 5, xp: 1200 } } }),
      2: stats({ kills: 3, deaths: 9, score: 300, shots: 80, hits: 20, bestStreak: 2 }),
      3: stats({ kills: 4, deaths: 5 }),
    },
  };
  return {
    matchId: id, roomCode: 'ABCDEF', result, participants, endedAt: 1_000_000,
    xp: ranked ? { 1: { total: 2500, breakdown: { kills: 1000 } }, 2: { total: 900, breakdown: {} } } : {},
  };
}

const backends: Array<[string, () => { p: Persistence; close(): void }]> = [
  ['memory', () => ({ p: new MemoryPersistence(), close() {} })],
  ['d1(sqlite)', () => {
    const db = new SqliteD1();
    for (const f of MIGRATIONS) db.applyMigration(f);
    return { p: new D1Persistence(db), close: () => db.close() };
  }],
];

describe.each(backends)('Persistence %s', (_name, make) => {
  let ctx: { p: Persistence; close(): void } | null = null;
  afterEach(() => ctx?.close());
  const A = 'AAAAAAAAAAAAAAAAAAAAAA';
  const B = 'BBBBBBBBBBBBBBBBBBBBBB';
  const C = 'CCCCCCCCCCCCCCCCCCCCCC';

  async function setup() {
    ctx = make();
    const p = ctx.p;
    await p.createProfile({ id: A, name: 'Alpha', tokenHash: 'ha', now: 1 });
    await p.createProfile({ id: B, name: 'Bravo', tokenHash: 'hb', now: 2 });
    await p.createProfile({ id: C, name: 'Charlie', tokenHash: 'hc', now: 3 });
    return p;
  }

  it('profiles, tokens and sync', async () => {
    const p = await setup();
    expect(await p.verifyToken(A, 'ha')).toBe(true);
    expect(await p.verifyToken(A, 'hb')).toBe(false);
    expect(await p.verifyToken('nope', 'ha')).toBe(false);
    const prof = await p.getProfile(A);
    expect(prof?.name).toBe('Alpha');
    expect(prof?.stats.matches).toBe(0);
    expect(await p.getProfile('missing')).toBeNull();
    expect(await p.getSync(A)).toBeNull();
    await p.saveSync(A, '{"a":1}', 50);
    expect(await p.getSync(A)).toEqual({ data: '{"a":1}', updatedAt: 50 });
    expect((await p.getProgress(A))?.level).toBe(1);
  });

  it('records ranked matches once, aggregates stats, weapons, history and leaderboards', async () => {
    const p = await setup();
    await p.recordMatch(match('m1', true, A, B));
    await p.recordMatch(match('m1', true, A, B)); // duplicado ignorado
    const a = await p.getProfile(A);
    expect(a?.xp).toBe(2500);
    expect(a?.stats).toMatchObject({ matches: 1, wins: 1, losses: 0, kills: 10, deaths: 2, bestStreak: 6, kd: 5, accuracy: 0.4 });
    expect(a?.weapons.find((w) => w.weaponId === 'ar_vector')).toMatchObject({ kills: 10, xp: 10 * 100 + 5 * 50 }); // XP de arma calculada en servidor
    const b = await p.getProfile(B);
    expect(b?.stats).toMatchObject({ matches: 1, wins: 0, losses: 1, kills: 3 });
    const hist = await p.matchHistory(A, 10);
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ matchId: 'm1', won: true, kills: 10, xp: 2500, ranked: true });
    const prog = await p.getProgress(A);
    expect(prog?.weaponLevels.ar_vector).toBeGreaterThanOrEqual(1);

    await p.recordMatch(match('m2', true, A, B, false));
    const a2 = await p.getProfile(A);
    expect(a2?.stats.matches).toBe(2);
    expect(a2?.stats.wins).toBe(1);
    expect(a2?.stats.bestStreak).toBe(6);
    expect(a2?.xp).toBe(5000);

    const byXp = await p.leaderboard('xp', 10);
    expect(byXp[0]).toMatchObject({ rank: 1, id: A, value: 5000 });
    const byKills = await p.leaderboard('kills', 10);
    expect(byKills.map((e) => e.id).slice(0, 2)).toEqual([A, B]);
    expect((await p.leaderboard('wins', 10))[0]?.id).toBe(A);
    // K/D exige un mínimo de partidas
    expect(await p.leaderboard('kd', 10)).toEqual([]);
  });

  it('unranked matches go to history without touching stats or xp', async () => {
    const p = await setup();
    await p.recordMatch(match('u1', false, A, B));
    const a = await p.getProfile(A);
    expect(a?.xp).toBe(0);
    expect(a?.stats.matches).toBe(0);
    expect(await p.matchHistory(A, 10)).toHaveLength(1);
  });

  it('friendship needs both sides; pending requests reveal nothing', async () => {
    const p = await setup();
    expect(await p.addFriend(A, B, 10)).toBe('ok');
    expect(await p.listFriends(A)).toMatchObject([{ id: B, status: 'sent', lastSeen: 0 }]);
    expect(await p.listFriends(B)).toMatchObject([{ id: A, status: 'received', lastSeen: 0 }]);
    expect(await p.addFriend(B, A, 20)).toBe('accepted');
    const [f] = await p.listFriends(A);
    expect(f).toMatchObject({ id: B, status: 'friend', since: 20 });
    expect(f!.lastSeen).toBeGreaterThan(0);
    expect(await p.removeFriend(B, A)).toBe(true);
    expect(await p.listFriends(A)).toEqual([]);
    expect(await p.listFriends(B)).toEqual([]);
  });

  it('blocking breaks the friendship and stops new requests both ways', async () => {
    const p = await setup();
    await p.addFriend(A, B, 10);
    await p.addFriend(B, A, 11);
    expect(await p.addBlock(A, B, 12)).toBe('ok');
    expect(await p.addBlock(A, B, 13)).toBe('exists');
    expect(await p.addBlock(A, A, 13)).toBe('self');
    expect(await p.listFriends(B)).toEqual([]);
    expect(await p.addFriend(B, A, 14)).toBe('blocked');
    expect(await p.addFriend(A, B, 14)).toBe('blocked');
    expect(await p.listBlocks(A)).toEqual([{ id: B, name: 'Bravo' }]);
    expect(await p.listBlocks(B)).toEqual([]);
    expect(await p.removeBlock(A, B)).toBe(true);
    expect(await p.removeBlock(A, B)).toBe(false);
    expect(await p.addFriend(B, A, 15)).toBe('ok');
  });

  it('tournament documents use optimistic versions', async () => {
    const p = await setup();
    expect(await p.createTournament('TTTTTT', '{"a":1}', 5)).toBe(true);
    expect(await p.createTournament('TTTTTT', '{}', 5)).toBe(false);
    expect(await p.getTournament('TTTTTT')).toEqual({ data: '{"a":1}', version: 1 });
    expect(await p.saveTournament('TTTTTT', '{"a":2}', 1, 6)).toBe(true);
    expect(await p.saveTournament('TTTTTT', '{"a":3}', 1, 7)).toBe(false);
    expect(await p.getTournament('TTTTTT')).toEqual({ data: '{"a":2}', version: 2 });
    await p.pruneTournaments(6);
    expect(await p.getTournament('TTTTTT')).not.toBeNull();
    await p.pruneTournaments(7);
    expect(await p.getTournament('TTTTTT')).toBeNull();
  });

  it('event challenge: ranked matches only, reward paid once', async () => {
    const p = await setup();
    const now = Date.now();
    const ev = currentEvent(now);
    const c = ev.def.challenge;
    const play = (id: string, ranked: boolean) => {
      const m = { ...match(id, ranked, A, B), endedAt: now, xp: {} };
      Object.assign(m.result.stats[1]!, { kills: c.target, assists: c.target, headshots: c.target, captures: c.target, defends: c.target, objectives: c.target, streaksUsed: c.target });
      return m;
    };
    await p.recordMatch(play('u1', false));
    expect((await p.getProfile(A))!.event.progress).toBe(0);
    const need = c.metric === 'wins' || c.metric === 'matches' ? c.target : 1;
    for (let i = 0; i < need; i++) await p.recordMatch(play(`r${i}`, true));
    const done = (await p.getProfile(A))!;
    expect(done.event).toEqual({ key: ev.key, progress: c.target, done: true });
    expect(done.xp).toBe(c.rewardXp);
    expect(done.grants).toEqual([rewardKey(ev.def.reward)]);
    expect((await p.getProgress(A))!.grants).toEqual(done.grants);
    await p.recordMatch(play('again', true));
    expect((await p.getProfile(A))!.xp).toBe(c.rewardXp);
  });

  it('prestige only at the verified maximum level; the level restarts, XP is kept', async () => {
    const p = await setup();
    expect(await p.prestige(A)).toMatchObject({ ok: false, reason: 'level' });
    let xp = 0;
    while (levelFromXp(xp).level < MAX_LEVEL) xp += 5000;
    const m = match('big', true, A, B);
    m.xp = { 1: { total: xp, breakdown: {} } };
    await p.recordMatch(m);
    expect(await p.prestige(A)).toEqual({ ok: true, prestige: 1 });
    expect(await p.getProfile(A)).toMatchObject({ level: 1, prestige: 1, xp });
    expect(await p.prestige(A)).toMatchObject({ ok: false, reason: 'level' });
  });

  it('friends', async () => {
    const p = await setup();
    expect(await p.addFriend(A, B, 10)).toBe('ok');
    expect(await p.addFriend(A, B, 11)).toBe('exists');
    expect(await p.addFriend(A, A, 12)).toBe('self');
    expect(await p.addFriend(A, 'ZZZZZZZZZZZZZZZZZZZZZZ', 12)).toBe('not_found');
    expect(await p.addFriend(A, C, 13)).toBe('ok');
    const list = await p.listFriends(A);
    expect(list.map((f) => f.id).sort()).toEqual([B, C].sort());
    expect(list.find((f) => f.id === B)).toMatchObject({ name: 'Bravo', since: 10 });
    expect(await p.removeFriend(A, B)).toBe(true);
    expect(await p.removeFriend(A, B)).toBe(false);
    expect((await p.listFriends(A)).map((f) => f.id)).toEqual([C]);
  });
});
