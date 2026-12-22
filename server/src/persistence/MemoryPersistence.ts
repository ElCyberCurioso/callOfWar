/**
 * Persistencia en memoria (desarrollo local, pruebas, servidor Node). Opcionalmente se vuelca a un
 * fichero JSON desde la capa Node (`snapshot()` / `MemoryPersistence.fromSnapshot()` + `onChange`).
 */
import { MAX_LEVEL, MAX_PRESTIGE, levelFromXp, weaponLevelFromXp } from '@zf/shared/content/progression';
import { currentEvent } from '@zf/shared/room/events';
import { aggregateMatch } from './aggregate';
import type { StatsDelta } from './aggregate';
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

interface ProfileRec {
  id: string;
  tokenHash: string;
  name: string;
  xp: number;
  prestige: number;
  createdAt: number;
  lastSeen: number;
  sync: SyncBlob | null;
  stats: StatsDelta | null;
  weapons: Record<string, { kills: number; shots: number; hits: number; headshots: number; xp: number }>;
  friends: Record<string, number>;
  // Opcionales: los volcados anteriores a estas funciones no los tienen.
  blocks?: Record<string, number>;
  prestigeXp?: number;
  events?: Record<string, { progress: number; rewarded: boolean }>;
  grants?: string[];
}

export interface MemorySnapshot {
  v: 1;
  profiles: ProfileRec[];
  history: Array<MatchHistoryEntry & { profileId: string }>;
  tournaments?: Array<TournamentDoc & { code: string; updatedAt: number }>;
}

/** Nivel dentro del prestigio actual. */
const levelOf = (p: ProfileRec): number => levelFromXp(Math.max(0, p.xp - (p.prestigeXp ?? 0))).level;

const MAX_HISTORY_PER_PROFILE = 50;

export class MemoryPersistence implements Persistence {
  private profiles = new Map<string, ProfileRec>();
  private history = new Map<string, MatchHistoryEntry[]>();
  private recorded = new Set<string>();
  private tournaments = new Map<string, TournamentDoc & { updatedAt: number }>();
  /** Llamado tras cada escritura (la capa Node lo usa para guardar a disco con debounce). */
  onChange: (() => void) | null = null;

  static fromSnapshot(s: MemorySnapshot | null | undefined): MemoryPersistence {
    const p = new MemoryPersistence();
    if (s && s.v === 1) {
      for (const rec of s.profiles) p.profiles.set(rec.id, rec);
      for (const h of s.history) {
        const { profileId, ...entry } = h;
        const list = p.history.get(profileId) ?? [];
        list.push(entry);
        p.history.set(profileId, list);
        p.recorded.add(entry.matchId);
      }
      for (const { code, ...doc } of s.tournaments ?? []) p.tournaments.set(code, doc);
    }
    return p;
  }

  snapshot(): MemorySnapshot {
    const history: MemorySnapshot['history'] = [];
    for (const [profileId, list] of this.history) for (const e of list) history.push({ ...e, profileId });
    return { v: 1, profiles: [...this.profiles.values()], history, tournaments: [...this.tournaments].map(([code, d]) => ({ code, ...d })) };
  }

  private changed(): void {
    try {
      this.onChange?.();
    } catch {
      /* ignore */
    }
  }

  async createProfile(p: { id: string; name: string; tokenHash: string; now: number }): Promise<void> {
    if (this.profiles.has(p.id)) throw new Error('profile exists');
    this.profiles.set(p.id, {
      id: p.id,
      tokenHash: p.tokenHash,
      name: p.name,
      xp: 0,
      prestige: 0,
      createdAt: p.now,
      lastSeen: p.now,
      sync: null,
      stats: null,
      weapons: {},
      friends: {},
    });
    this.changed();
  }

  async getProfile(id: string): Promise<PublicProfile | null> {
    const p = this.profiles.get(id);
    if (!p) return null;
    const stats = emptyStats();
    if (p.stats) Object.assign(stats, p.stats);
    const ev = currentEvent(Date.now());
    const progress = Math.min(ev.def.challenge.target, p.events?.[ev.key]?.progress ?? 0);
    return {
      id: p.id,
      name: p.name,
      xp: p.xp,
      level: levelOf(p),
      prestige: p.prestige,
      event: { key: ev.key, progress, done: progress >= ev.def.challenge.target },
      grants: [...(p.grants ?? [])].sort(),
      createdAt: p.createdAt,
      lastSeen: p.lastSeen,
      stats: deriveRatios(stats),
      weapons: Object.entries(p.weapons)
        .map(([weaponId, w]) => ({ weaponId, ...w, level: weaponLevelFromXp(w.xp).level }))
        .sort((a, b) => b.kills - a.kills)
        .slice(0, 40),
    };
  }

  async verifyToken(id: string, tokenHash: string): Promise<boolean> {
    const p = this.profiles.get(id);
    return !!p && timingSafeEqualStr(p.tokenHash, tokenHash);
  }

  async getProgress(id: string): Promise<VerifiedProfileData | null> {
    const p = this.profiles.get(id);
    if (!p) return null;
    const weaponLevels: Record<string, number> = {};
    for (const [w, s] of Object.entries(p.weapons)) weaponLevels[w] = weaponLevelFromXp(s.xp).level;
    return { level: levelOf(p), prestige: p.prestige, weaponLevels, grants: [...(p.grants ?? [])].sort() };
  }

  async saveSync(id: string, data: string, now: number): Promise<void> {
    const p = this.profiles.get(id);
    if (!p) return;
    p.sync = { data, updatedAt: now };
    p.lastSeen = now;
    this.changed();
  }

  async getSync(id: string): Promise<SyncBlob | null> {
    return this.profiles.get(id)?.sync ?? null;
  }

  async recordMatch(m: MatchRecordInput): Promise<void> {
    if (this.recorded.has(m.matchId)) return;
    this.recorded.add(m.matchId);
    const { match, players, profiles } = aggregateMatch(m);
    for (const row of players) {
      if (!row.profileId || !this.profiles.has(row.profileId)) continue;
      const list = this.history.get(row.profileId) ?? [];
      list.unshift({
        matchId: match.id,
        roomCode: match.roomCode,
        modeId: match.modeId,
        mapId: match.mapId,
        ranked: match.ranked,
        reason: match.reason,
        endedAt: match.endedAt,
        durationMs: match.durationMs,
        team: row.team,
        won: row.won,
        kills: row.kills,
        deaths: row.deaths,
        assists: row.assists,
        score: row.score,
        xp: row.xp,
      });
      if (list.length > MAX_HISTORY_PER_PROFILE) list.length = MAX_HISTORY_PER_PROFILE;
      this.history.set(row.profileId, list);
    }
    for (const d of profiles) {
      const p = this.profiles.get(d.profileId);
      if (!p) continue;
      p.xp += d.xp;
      p.name = d.name;
      p.lastSeen = match.endedAt;
      if (d.event) {
        const e = ((p.events ??= {})[d.event.key] ??= { progress: 0, rewarded: false });
        e.progress += d.event.progress;
        if (!e.rewarded && e.progress >= d.event.target) {
          e.rewarded = true;
          p.xp += d.event.rewardXp;
          if (!(p.grants ??= []).includes(d.event.grant)) p.grants.push(d.event.grant);
        }
      }
      if (d.stats) {
        const s = (p.stats ??= {
          matches: 0, wins: 0, losses: 0, kills: 0, deaths: 0, assists: 0, score: 0, shots: 0, hits: 0,
          headshots: 0, damage: 0, objectives: 0, timePlayedMs: 0, bestStreak: 0,
        });
        for (const k of Object.keys(d.stats) as Array<keyof StatsDelta>) {
          if (k === 'bestStreak') s.bestStreak = Math.max(s.bestStreak, d.stats.bestStreak);
          else s[k] += d.stats[k];
        }
        for (const w of d.weapons) {
          const cur = (p.weapons[w.weaponId] ??= { kills: 0, shots: 0, hits: 0, headshots: 0, xp: 0 });
          cur.kills += w.kills;
          cur.shots += w.shots;
          cur.hits += w.hits;
          cur.headshots += w.headshots;
          cur.xp += w.xp;
        }
      }
    }
    this.changed();
  }

  async leaderboard(metric: LeaderboardMetric, limit: number): Promise<LeaderboardEntry[]> {
    const lim = Math.min(100, Math.max(1, Math.floor(limit)));
    const rows: Array<{ p: ProfileRec; value: number; tiebreak: number }> = [];
    for (const p of this.profiles.values()) {
      const s = p.stats;
      let value: number;
      let tiebreak = 0;
      if (metric === 'xp') value = p.xp;
      else if (!s) continue;
      else if (metric === 'kills') value = s.kills;
      else if (metric === 'wins') value = s.wins;
      else {
        if (s.matches < KD_MIN_MATCHES) continue;
        value = Math.round((s.kills / Math.max(1, s.deaths)) * 100) / 100;
        tiebreak = s.kills;
      }
      if (metric !== 'kd' && value <= 0) continue;
      rows.push({ p, value, tiebreak });
    }
    rows.sort((a, b) => b.value - a.value || b.tiebreak - a.tiebreak || (a.p.id < b.p.id ? -1 : 1));
    return rows.slice(0, lim).map((r, i) => ({
      rank: i + 1,
      id: r.p.id,
      name: r.p.name,
      level: levelOf(r.p),
      prestige: r.p.prestige,
      value: r.value,
      matches: r.p.stats?.matches ?? 0,
    }));
  }

  async matchHistory(id: string, limit: number): Promise<MatchHistoryEntry[]> {
    return (this.history.get(id) ?? []).slice(0, Math.min(50, Math.max(1, Math.floor(limit))));
  }

  async addFriend(id: string, targetId: string, now: number): Promise<AddFriendResult> {
    if (id === targetId) return 'self';
    const p = this.profiles.get(id);
    const o = this.profiles.get(targetId);
    if (!p || !o) return 'not_found';
    if (p.blocks?.[targetId] !== undefined || o.blocks?.[id] !== undefined) return 'blocked';
    if (p.friends[targetId] !== undefined) return 'exists';
    if (Object.keys(p.friends).length >= MAX_FRIENDS) return 'limit';
    p.friends[targetId] = now;
    this.changed();
    return o.friends[id] !== undefined ? 'accepted' : 'ok';
  }

  async listFriends(id: string): Promise<FriendEntry[]> {
    const p = this.profiles.get(id);
    if (!p) return [];
    const out: Array<FriendEntry & { seen: number }> = [];
    for (const f of this.profiles.values()) {
      const sent = p.friends[f.id];
      const recv = f.friends[id];
      if (sent === undefined && recv === undefined) continue;
      const status: FriendStatus = sent !== undefined && recv !== undefined ? 'friend' : sent !== undefined ? 'sent' : 'received';
      out.push({
        id: f.id, name: f.name, level: levelOf(f), status, lastSeen: status === 'friend' ? f.lastSeen : 0,
        since: Math.max(sent ?? 0, recv ?? 0), seen: f.lastSeen,
      });
    }
    return out.sort((a, b) => b.seen - a.seen).slice(0, MAX_FRIENDS * 2).map(({ seen: _s, ...e }) => e);
  }

  async removeFriend(id: string, targetId: string): Promise<boolean> {
    const p = this.profiles.get(id);
    const o = this.profiles.get(targetId);
    if (p?.friends[targetId] === undefined && o?.friends[id] === undefined) return false;
    if (p) delete p.friends[targetId];
    if (o) delete o.friends[id];
    this.changed();
    return true;
  }

  async addBlock(id: string, targetId: string, now: number): Promise<BlockResult> {
    if (id === targetId) return 'self';
    const p = this.profiles.get(id);
    const o = this.profiles.get(targetId);
    if (!p || !o) return 'not_found';
    const blocks = (p.blocks ??= {});
    if (blocks[targetId] !== undefined) return 'exists';
    if (Object.keys(blocks).length >= MAX_BLOCKS) return 'limit';
    blocks[targetId] = now;
    delete p.friends[targetId];
    delete o.friends[id];
    this.changed();
    return 'ok';
  }

  async listBlocks(id: string): Promise<BlockEntry[]> {
    const p = this.profiles.get(id);
    return Object.entries(p?.blocks ?? {})
      .sort((a, b) => b[1] - a[1])
      .flatMap(([bid]) => {
        const o = this.profiles.get(bid);
        return o ? [{ id: o.id, name: o.name }] : [];
      });
  }

  async removeBlock(id: string, targetId: string): Promise<boolean> {
    const p = this.profiles.get(id);
    if (p?.blocks?.[targetId] === undefined) return false;
    delete p.blocks[targetId];
    this.changed();
    return true;
  }

  async prestige(id: string): Promise<PrestigeResult> {
    const p = this.profiles.get(id);
    if (!p) return { ok: false, reason: 'not_found' };
    if (p.prestige >= MAX_PRESTIGE) return { ok: false, reason: 'max' };
    const level = levelOf(p);
    if (level < MAX_LEVEL) return { ok: false, reason: 'level', level };
    p.prestige++;
    p.prestigeXp = p.xp;
    this.changed();
    return { ok: true, prestige: p.prestige };
  }

  async createTournament(code: string, data: string, now: number): Promise<boolean> {
    if (this.tournaments.has(code)) return false;
    this.tournaments.set(code, { data, version: 1, updatedAt: now });
    this.changed();
    return true;
  }

  async getTournament(code: string): Promise<TournamentDoc | null> {
    const d = this.tournaments.get(code);
    return d ? { data: d.data, version: d.version } : null;
  }

  async saveTournament(code: string, data: string, version: number, now: number): Promise<boolean> {
    const d = this.tournaments.get(code);
    if (!d || d.version !== version) return false;
    this.tournaments.set(code, { data, version: version + 1, updatedAt: now });
    this.changed();
    return true;
  }

  async pruneTournaments(olderThan: number): Promise<void> {
    for (const [code, d] of this.tournaments) if (d.updatedAt < olderThan) this.tournaments.delete(code);
  }
}
