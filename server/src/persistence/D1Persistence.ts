/**
 * Persistencia sobre Cloudflare D1 (SQLite). Todas las escrituras de fin de partida van en un único
 * `batch` (transacción). También funciona con cualquier objeto compatible con la API de D1
 * (las pruebas usan un adaptador sobre node:sqlite).
 */
import { MAX_LEVEL, MAX_PRESTIGE, levelFromXp, weaponLevelFromXp } from '@zf/shared/content/progression';
import { currentEvent } from '@zf/shared/room/events';
import { aggregateMatch } from './aggregate';
import type {
  AddFriendResult,
  BlockEntry,
  BlockResult,
  FriendEntry,
  FriendStatus,
  LeaderboardEntry,
  LeaderboardMetric,
  MatchHistoryEntry,
  MatchRecordInput,
  Persistence,
  PrestigeResult,
  PublicProfile,
  SyncBlob,
  TournamentDoc,
  VerifiedProfileData,
} from './Persistence';
import { KD_MIN_MATCHES, MAX_BLOCKS, MAX_FRIENDS, deriveRatios, emptyStats, timingSafeEqualStr } from './Persistence';

/** Subconjunto de la API de D1 que usamos. */
export interface SqlStatement {
  bind(...values: unknown[]): SqlStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface SqlDatabase {
  prepare(sql: string): SqlStatement;
  batch(statements: SqlStatement[]): Promise<unknown[]>;
}

type Row = Record<string, unknown>;
const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : Number(v ?? 0) || 0);
/** Nivel dentro del prestigio actual. */
const levelOf = (row: Row): number => levelFromXp(Math.max(0, num(row.xp) - num(row.prestige_xp))).level;
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

const STAT_COLS = [
  ['matches', 'matches'],
  ['wins', 'wins'],
  ['losses', 'losses'],
  ['kills', 'kills'],
  ['deaths', 'deaths'],
  ['assists', 'assists'],
  ['score', 'score'],
  ['shots', 'shots'],
  ['hits', 'hits'],
  ['headshots', 'headshots'],
  ['damage', 'damage'],
  ['objectives', 'objectives'],
  ['time_played_ms', 'timePlayedMs'],
  ['best_streak', 'bestStreak'],
] as const;

export class D1Persistence implements Persistence {
  constructor(private readonly db: SqlDatabase) {}

  async createProfile(p: { id: string; name: string; tokenHash: string; now: number }): Promise<void> {
    await this.db
      .prepare('INSERT INTO profiles (id, token_hash, name, xp, prestige, created_at, last_seen) VALUES (?, ?, ?, 0, 0, ?, ?)')
      .bind(p.id, p.tokenHash, p.name, p.now, p.now)
      .run();
  }

  async getProfile(id: string): Promise<PublicProfile | null> {
    const prof = await this.db
      .prepare('SELECT id, name, xp, prestige, prestige_xp, created_at, last_seen FROM profiles WHERE id = ?')
      .bind(id)
      .first<Row>();
    if (!prof) return null;
    const st = await this.db.prepare('SELECT * FROM player_stats WHERE profile_id = ?').bind(id).first<Row>();
    const weapons = await this.db
      .prepare('SELECT weapon_id, kills, shots, hits, headshots, xp FROM weapon_stats WHERE profile_id = ? ORDER BY kills DESC LIMIT 40')
      .bind(id)
      .all<Row>();
    const stats = emptyStats();
    if (st) for (const [col, key] of STAT_COLS) stats[key] = num(st[col]);
    const xp = num(prof.xp);
    const ev = currentEvent(Date.now());
    const ep = await this.db
      .prepare('SELECT progress FROM event_progress WHERE profile_id = ? AND event_key = ?')
      .bind(id, ev.key)
      .first<Row>();
    const progress = Math.min(ev.def.challenge.target, num(ep?.progress));
    return {
      id: str(prof.id),
      name: str(prof.name),
      xp,
      level: levelOf(prof),
      prestige: num(prof.prestige),
      event: { key: ev.key, progress, done: progress >= ev.def.challenge.target },
      grants: await this.grants(id),
      createdAt: num(prof.created_at),
      lastSeen: num(prof.last_seen),
      stats: deriveRatios(stats),
      weapons: weapons.results.map((w) => ({
        weaponId: str(w.weapon_id),
        kills: num(w.kills),
        shots: num(w.shots),
        hits: num(w.hits),
        headshots: num(w.headshots),
        xp: num(w.xp),
        level: weaponLevelFromXp(num(w.xp)).level,
      })),
    };
  }

  async verifyToken(id: string, tokenHash: string): Promise<boolean> {
    const row = await this.db.prepare('SELECT token_hash FROM profiles WHERE id = ?').bind(id).first<Row>();
    return !!row && timingSafeEqualStr(str(row.token_hash), tokenHash);
  }

  private async grants(id: string): Promise<string[]> {
    const rows = await this.db.prepare('SELECT item FROM profile_grants WHERE profile_id = ? ORDER BY item').bind(id).all<Row>();
    return rows.results.map((r) => str(r.item));
  }

  async getProgress(id: string): Promise<VerifiedProfileData | null> {
    const prof = await this.db.prepare('SELECT xp, prestige, prestige_xp FROM profiles WHERE id = ?').bind(id).first<Row>();
    if (!prof) return null;
    const ws = await this.db.prepare('SELECT weapon_id, xp FROM weapon_stats WHERE profile_id = ?').bind(id).all<Row>();
    const weaponLevels: Record<string, number> = {};
    for (const w of ws.results) weaponLevels[str(w.weapon_id)] = weaponLevelFromXp(num(w.xp)).level;
    return { level: levelOf(prof), prestige: num(prof.prestige), weaponLevels, grants: await this.grants(id) };
  }

  async saveSync(id: string, data: string, now: number): Promise<void> {
    await this.db
      .prepare('UPDATE profiles SET sync_data = ?, sync_updated_at = ?, last_seen = ? WHERE id = ?')
      .bind(data, now, now, id)
      .run();
  }

  async getSync(id: string): Promise<SyncBlob | null> {
    const row = await this.db.prepare('SELECT sync_data, sync_updated_at FROM profiles WHERE id = ?').bind(id).first<Row>();
    if (!row || row.sync_data === null || row.sync_data === undefined) return null;
    return { data: str(row.sync_data), updatedAt: num(row.sync_updated_at) };
  }

  async recordMatch(m: MatchRecordInput): Promise<void> {
    // Idempotencia: un reintento con el mismo matchId no vuelve a sumar estadísticas.
    if (await this.db.prepare('SELECT 1 AS x FROM matches WHERE id = ?').bind(m.matchId).first()) return;
    const { match, players, profiles } = aggregateMatch(m);
    const stmts: SqlStatement[] = [];
    stmts.push(
      this.db
        .prepare(
          `INSERT OR IGNORE INTO matches (id, room_code, mode_id, map_id, ranked, reason, winner_team, winner_id,
             team_score_a, team_score_b, duration_ms, ended_at, players) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          match.id,
          match.roomCode,
          match.modeId,
          match.mapId,
          match.ranked ? 1 : 0,
          match.reason,
          match.winnerTeam,
          match.winnerId,
          match.teamScoreA,
          match.teamScoreB,
          match.durationMs,
          match.endedAt,
          match.players,
        ),
    );
    for (const p of players) {
      stmts.push(
        this.db
          .prepare(
            `INSERT OR IGNORE INTO match_players (match_id, player_id, profile_id, name, team, bot, kills, deaths, assists,
               score, xp, won, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            match.id,
            p.playerId,
            p.profileId,
            p.name,
            p.team,
            p.bot ? 1 : 0,
            p.kills,
            p.deaths,
            p.assists,
            p.score,
            p.xp,
            p.won ? 1 : 0,
            match.endedAt,
          ),
      );
    }
    for (const d of profiles) {
      stmts.push(
        this.db
          .prepare('UPDATE profiles SET xp = xp + ?, name = ?, last_seen = ? WHERE id = ?')
          .bind(d.xp, d.name, match.endedAt, d.profileId),
      );
      if (d.event) {
        const e = d.event;
        // Todo en la misma transacción: la recompensa se paga una sola vez, al cruzar el objetivo.
        const due = `EXISTS (SELECT 1 FROM event_progress WHERE profile_id = ? AND event_key = ? AND rewarded = 0 AND progress >= ?)`;
        stmts.push(
          this.db
            .prepare(
              `INSERT INTO event_progress (profile_id, event_key, progress, rewarded)
               SELECT ?, ?, ?, 0 WHERE EXISTS (SELECT 1 FROM profiles WHERE id = ?)
               ON CONFLICT(profile_id, event_key) DO UPDATE SET progress = progress + excluded.progress`,
            )
            .bind(d.profileId, e.key, e.progress, d.profileId),
          this.db.prepare(`UPDATE profiles SET xp = xp + ? WHERE id = ? AND ${due}`).bind(e.rewardXp, d.profileId, d.profileId, e.key, e.target),
          this.db
            .prepare(`INSERT OR IGNORE INTO profile_grants (profile_id, item) SELECT ?, ? WHERE ${due}`)
            .bind(d.profileId, e.grant, d.profileId, e.key, e.target),
          this.db
            .prepare('UPDATE event_progress SET rewarded = 1 WHERE profile_id = ? AND event_key = ? AND progress >= ?')
            .bind(d.profileId, e.key, e.target),
        );
      }
      if (d.stats) {
        const s = d.stats;
        const cols = STAT_COLS.map(([c]) => c);
        const sets = STAT_COLS.map(([c]) => (c === 'best_streak' ? `${c} = MAX(${c}, excluded.${c})` : `${c} = ${c} + excluded.${c}`));
        stmts.push(
          this.db
            .prepare(
              `INSERT INTO player_stats (profile_id, ${cols.join(', ')})
               SELECT ?, ${cols.map(() => '?').join(', ')} WHERE EXISTS (SELECT 1 FROM profiles WHERE id = ?)
               ON CONFLICT(profile_id) DO UPDATE SET ${sets.join(', ')}`,
            )
            .bind(d.profileId, ...STAT_COLS.map(([, k]) => s[k]), d.profileId),
        );
        for (const w of d.weapons) {
          stmts.push(
            this.db
              .prepare(
                `INSERT INTO weapon_stats (profile_id, weapon_id, kills, shots, hits, headshots, xp)
                 SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM profiles WHERE id = ?)
                 ON CONFLICT(profile_id, weapon_id) DO UPDATE SET kills = kills + excluded.kills,
                   shots = shots + excluded.shots, hits = hits + excluded.hits,
                   headshots = headshots + excluded.headshots, xp = xp + excluded.xp`,
              )
              .bind(d.profileId, w.weaponId, w.kills, w.shots, w.hits, w.headshots, w.xp, d.profileId),
          );
        }
      }
    }
    await this.db.batch(stmts);
  }

  async leaderboard(metric: LeaderboardMetric, limit: number): Promise<LeaderboardEntry[]> {
    const lim = Math.min(100, Math.max(1, Math.floor(limit)));
    let sql: string;
    switch (metric) {
      case 'xp':
        sql = `SELECT p.id, p.name, p.xp, p.prestige, p.prestige_xp, p.xp AS value, COALESCE(s.matches, 0) AS matches
               FROM profiles p LEFT JOIN player_stats s ON s.profile_id = p.id
               WHERE p.xp > 0 ORDER BY p.xp DESC, p.id LIMIT ?`;
        break;
      case 'kills':
      case 'wins':
        sql = `SELECT p.id, p.name, p.xp, p.prestige, p.prestige_xp, s.${metric} AS value, s.matches AS matches
               FROM player_stats s JOIN profiles p ON p.id = s.profile_id
               WHERE s.${metric} > 0 ORDER BY s.${metric} DESC, p.id LIMIT ?`;
        break;
      case 'kd':
        sql = `SELECT p.id, p.name, p.xp, p.prestige, p.prestige_xp, ROUND(CAST(s.kills AS REAL) / MAX(s.deaths, 1), 2) AS value, s.matches AS matches
               FROM player_stats s JOIN profiles p ON p.id = s.profile_id
               WHERE s.matches >= ${KD_MIN_MATCHES} ORDER BY value DESC, s.kills DESC, p.id LIMIT ?`;
        break;
    }
    const rows = await this.db.prepare(sql).bind(lim).all<Row>();
    return rows.results.map((r, i) => ({
      rank: i + 1,
      id: str(r.id),
      name: str(r.name),
      level: levelOf(r),
      prestige: num(r.prestige),
      value: num(r.value),
      matches: num(r.matches),
    }));
  }

  async matchHistory(id: string, limit: number): Promise<MatchHistoryEntry[]> {
    const lim = Math.min(50, Math.max(1, Math.floor(limit)));
    const rows = await this.db
      .prepare(
        `SELECT m.id, m.room_code, m.mode_id, m.map_id, m.ranked, m.reason, m.ended_at, m.duration_ms,
                mp.team, mp.won, mp.kills, mp.deaths, mp.assists, mp.score, mp.xp
         FROM match_players mp JOIN matches m ON m.id = mp.match_id
         WHERE mp.profile_id = ? ORDER BY mp.ended_at DESC LIMIT ?`,
      )
      .bind(id, lim)
      .all<Row>();
    return rows.results.map((r) => ({
      matchId: str(r.id),
      roomCode: str(r.room_code),
      modeId: str(r.mode_id),
      mapId: str(r.map_id),
      ranked: num(r.ranked) === 1,
      reason: str(r.reason),
      endedAt: num(r.ended_at),
      durationMs: num(r.duration_ms),
      team: num(r.team),
      won: num(r.won) === 1,
      kills: num(r.kills),
      deaths: num(r.deaths),
      assists: num(r.assists),
      score: num(r.score),
      xp: num(r.xp),
    }));
  }

  async addFriend(id: string, targetId: string, now: number): Promise<AddFriendResult> {
    if (id === targetId) return 'self';
    const target = await this.db.prepare('SELECT id FROM profiles WHERE id = ?').bind(targetId).first<Row>();
    if (!target) return 'not_found';
    if (await this.blockedBetween(id, targetId)) return 'blocked';
    const count = await this.db.prepare('SELECT COUNT(*) AS n FROM friends WHERE profile_id = ?').bind(id).first<Row>();
    if (num(count?.n) >= MAX_FRIENDS) return 'limit';
    const existing = await this.db
      .prepare('SELECT 1 AS x FROM friends WHERE profile_id = ? AND friend_id = ?')
      .bind(id, targetId)
      .first<Row>();
    if (existing) return 'exists';
    await this.db.prepare('INSERT OR IGNORE INTO friends (profile_id, friend_id, created_at) VALUES (?, ?, ?)').bind(id, targetId, now).run();
    const back = await this.db.prepare('SELECT 1 AS x FROM friends WHERE profile_id = ? AND friend_id = ?').bind(targetId, id).first<Row>();
    return back ? 'accepted' : 'ok';
  }

  /** Una fila por sentido: amistad = existen las dos. */
  async listFriends(id: string): Promise<FriendEntry[]> {
    const rows = await this.db
      .prepare(
        `SELECT p.id, p.name, p.xp, p.prestige_xp, p.last_seen, o.created_at AS sent_at, i.created_at AS recv_at
         FROM (SELECT friend_id AS pid FROM friends WHERE profile_id = ? UNION SELECT profile_id FROM friends WHERE friend_id = ?) x
         JOIN profiles p ON p.id = x.pid
         LEFT JOIN friends o ON o.profile_id = ? AND o.friend_id = p.id
         LEFT JOIN friends i ON i.friend_id = ? AND i.profile_id = p.id
         ORDER BY p.last_seen DESC LIMIT ${MAX_FRIENDS * 2}`,
      )
      .bind(id, id, id, id)
      .all<Row>();
    return rows.results.map((r) => {
      const sent = r.sent_at !== null && r.sent_at !== undefined;
      const recv = r.recv_at !== null && r.recv_at !== undefined;
      const status: FriendStatus = sent && recv ? 'friend' : sent ? 'sent' : 'received';
      return {
        id: str(r.id),
        name: str(r.name),
        level: levelOf(r),
        status,
        lastSeen: status === 'friend' ? num(r.last_seen) : 0,
        since: Math.max(num(r.sent_at), num(r.recv_at)),
      };
    });
  }

  async removeFriend(id: string, targetId: string): Promise<boolean> {
    const pair = [id, targetId, targetId, id];
    const where = 'WHERE (profile_id = ? AND friend_id = ?) OR (profile_id = ? AND friend_id = ?)';
    const before = await this.db.prepare(`SELECT 1 AS x FROM friends ${where}`).bind(...pair).first<Row>();
    if (!before) return false;
    await this.db.prepare(`DELETE FROM friends ${where}`).bind(...pair).run();
    return true;
  }

  // ---------------------------------------------------------------- bloqueos
  private async blockedBetween(a: string, b: string): Promise<boolean> {
    const row = await this.db
      .prepare('SELECT 1 AS x FROM blocks WHERE (profile_id = ? AND blocked_id = ?) OR (profile_id = ? AND blocked_id = ?)')
      .bind(a, b, b, a)
      .first<Row>();
    return !!row;
  }

  async addBlock(id: string, targetId: string, now: number): Promise<BlockResult> {
    if (id === targetId) return 'self';
    if (!(await this.db.prepare('SELECT 1 AS x FROM profiles WHERE id = ?').bind(targetId).first<Row>())) return 'not_found';
    if (await this.db.prepare('SELECT 1 AS x FROM blocks WHERE profile_id = ? AND blocked_id = ?').bind(id, targetId).first<Row>()) return 'exists';
    const count = await this.db.prepare('SELECT COUNT(*) AS n FROM blocks WHERE profile_id = ?').bind(id).first<Row>();
    if (num(count?.n) >= MAX_BLOCKS) return 'limit';
    await this.db.batch([
      this.db.prepare('INSERT OR IGNORE INTO blocks (profile_id, blocked_id, created_at) VALUES (?, ?, ?)').bind(id, targetId, now),
      this.db
        .prepare('DELETE FROM friends WHERE (profile_id = ? AND friend_id = ?) OR (profile_id = ? AND friend_id = ?)')
        .bind(id, targetId, targetId, id),
    ]);
    return 'ok';
  }

  async listBlocks(id: string): Promise<BlockEntry[]> {
    const rows = await this.db
      .prepare('SELECT p.id, p.name FROM blocks b JOIN profiles p ON p.id = b.blocked_id WHERE b.profile_id = ? ORDER BY b.created_at DESC')
      .bind(id)
      .all<Row>();
    return rows.results.map((r) => ({ id: str(r.id), name: str(r.name) }));
  }

  async removeBlock(id: string, targetId: string): Promise<boolean> {
    const has = await this.db.prepare('SELECT 1 AS x FROM blocks WHERE profile_id = ? AND blocked_id = ?').bind(id, targetId).first<Row>();
    if (!has) return false;
    await this.db.prepare('DELETE FROM blocks WHERE profile_id = ? AND blocked_id = ?').bind(id, targetId).run();
    return true;
  }

  // ---------------------------------------------------------------- prestigio
  async prestige(id: string): Promise<PrestigeResult> {
    const row = await this.db.prepare('SELECT xp, prestige, prestige_xp FROM profiles WHERE id = ?').bind(id).first<Row>();
    if (!row) return { ok: false, reason: 'not_found' };
    const cur = num(row.prestige);
    if (cur >= MAX_PRESTIGE) return { ok: false, reason: 'max' };
    const level = levelOf(row);
    if (level < MAX_LEVEL) return { ok: false, reason: 'level', level };
    // La condición sobre `prestige` evita subir dos veces con dos peticiones simultáneas.
    await this.db.prepare('UPDATE profiles SET prestige = ?, prestige_xp = xp WHERE id = ? AND prestige = ?').bind(cur + 1, id, cur).run();
    return { ok: true, prestige: cur + 1 };
  }

  // ---------------------------------------------------------------- torneos
  async createTournament(code: string, data: string, now: number): Promise<boolean> {
    if (await this.getTournament(code)) return false;
    await this.db.prepare('INSERT INTO tournaments (code, data, version, updated_at) VALUES (?, ?, 1, ?)').bind(code, data, now).run();
    return true;
  }

  async getTournament(code: string): Promise<TournamentDoc | null> {
    const row = await this.db.prepare('SELECT data, version FROM tournaments WHERE code = ?').bind(code).first<Row>();
    return row ? { data: str(row.data), version: num(row.version) } : null;
  }

  async saveTournament(code: string, data: string, version: number, now: number): Promise<boolean> {
    const row = await this.db
      .prepare('UPDATE tournaments SET data = ?, version = version + 1, updated_at = ? WHERE code = ? AND version = ? RETURNING version')
      .bind(data, now, code, version)
      .first<Row>();
    return !!row;
  }

  async pruneTournaments(olderThan: number): Promise<void> {
    await this.db.prepare('DELETE FROM tournaments WHERE updated_at < ?').bind(olderThan).run();
  }
}
