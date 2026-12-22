/**
 * Cálculo común (D1 y memoria) de las filas/deltas que produce el fin de una partida.
 * Las estadísticas agregadas y la XP solo cuentan en partidas competitivas (result.ranked).
 */
import { currentEvent, eventProgressFrom, rewardKey } from '@zf/shared/room/events';
import { matchWeaponXp } from '@zf/shared/room/weaponXp';
import type { MatchRecordInput } from './Persistence';
import { hasWinner, nn, participantWon } from './Persistence';

export interface MatchRow {
  id: string;
  roomCode: string;
  modeId: string;
  mapId: string;
  ranked: boolean;
  reason: string;
  winnerTeam: number | null;
  winnerId: number | null;
  teamScoreA: number;
  teamScoreB: number;
  durationMs: number;
  endedAt: number;
  players: number;
}

export interface MatchPlayerRow {
  playerId: number;
  profileId: string | null;
  name: string;
  team: number;
  bot: boolean;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  xp: number;
  won: boolean;
}

export interface StatsDelta {
  matches: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  assists: number;
  score: number;
  shots: number;
  hits: number;
  headshots: number;
  damage: number;
  objectives: number;
  timePlayedMs: number;
  bestStreak: number;
}

export interface WeaponDelta {
  weaponId: string;
  kills: number;
  shots: number;
  hits: number;
  headshots: number;
  xp: number;
}

export interface ProfileDelta {
  profileId: string;
  name: string;
  xp: number;
  /** null = partida no competitiva: no se agregan estadísticas. */
  stats: StatsDelta | null;
  weapons: WeaponDelta[];
  /** Avance en el desafío de la semana (null = la partida no suma). */
  event: EventDelta | null;
}

export interface EventDelta {
  key: string;
  progress: number;
  target: number;
  rewardXp: number;
  /** Cosmético que se concede al completarlo. */
  grant: string;
}

const WEAPON_ID_RE = /^[a-z0-9_-]{1,40}$/;

export function aggregateMatch(m: MatchRecordInput): { match: MatchRow; players: MatchPlayerRow[]; profiles: ProfileDelta[] } {
  const r = m.result;
  const match: MatchRow = {
    id: m.matchId,
    roomCode: m.roomCode,
    modeId: String(r.modeId).slice(0, 32),
    mapId: String(r.mapId).slice(0, 40),
    ranked: !!r.ranked,
    reason: String(r.reason).slice(0, 16),
    winnerTeam: r.winnerTeam,
    winnerId: r.winnerId,
    teamScoreA: nn(r.teamScores?.[0]),
    teamScoreB: nn(r.teamScores?.[1]),
    durationMs: nn(r.durationMs),
    endedAt: m.endedAt,
    players: m.participants.length,
  };
  const decided = hasWinner(r);
  const players: MatchPlayerRow[] = [];
  const profiles: ProfileDelta[] = [];
  const seenProfiles = new Set<string>();
  const ev = currentEvent(m.endedAt);
  for (const p of m.participants) {
    const s = r.stats[p.id];
    const row = r.rows.find((x) => x.id === p.id);
    const won = participantWon(r, p);
    const xp = p.bot ? 0 : nn(m.xp[p.id]?.total, 1e6);
    players.push({
      playerId: p.id,
      profileId: p.profileId ?? null,
      name: p.name.slice(0, 32),
      team: p.team,
      bot: p.bot,
      kills: nn(s?.kills ?? row?.kills),
      deaths: nn(s?.deaths ?? row?.deaths),
      assists: nn(s?.assists ?? row?.assists),
      score: nn(s?.score ?? row?.score),
      xp,
      won,
    });
    if (p.bot || !p.profileId || seenProfiles.has(p.profileId)) continue;
    seenProfiles.add(p.profileId);
    const weapons: WeaponDelta[] = [];
    let stats: StatsDelta | null = null;
    if (r.ranked && s) {
      stats = {
        matches: 1,
        wins: won ? 1 : 0,
        losses: decided && !won ? 1 : 0,
        kills: nn(s.kills),
        deaths: nn(s.deaths),
        assists: nn(s.assists),
        score: nn(s.score),
        shots: nn(s.shots),
        hits: nn(s.hits),
        headshots: nn(s.headshots),
        damage: nn(s.damage),
        objectives: nn(s.objectives),
        timePlayedMs: nn(s.timePlayedMs),
        bestStreak: nn(s.bestStreak),
      };
      const weaponXp = matchWeaponXp(s);
      for (const [weaponId, w] of Object.entries(s.weapons ?? {}).slice(0, 40)) {
        if (!WEAPON_ID_RE.test(weaponId)) continue;
        const kills = nn(w.kills);
        const headshots = Math.min(nn(w.headshots), kills);
        weapons.push({
          weaponId,
          kills,
          shots: nn(w.shots),
          hits: nn(w.hits),
          headshots,
          xp: weaponXp[weaponId] ?? 0,
        });
      }
    }
    const progress = eventProgressFrom(r, p.id, won, m.endedAt);
    const c = ev.def.challenge;
    const event: EventDelta | null =
      progress > 0 ? { key: ev.key, progress, target: c.target, rewardXp: c.rewardXp, grant: rewardKey(ev.def.reward) } : null;
    profiles.push({ profileId: p.profileId, name: p.name.slice(0, 32), xp, stats, weapons, event });
  }
  return { match, players, profiles };
}
