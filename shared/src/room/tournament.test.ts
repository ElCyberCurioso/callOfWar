import { describe, expect, it } from 'vitest';
import { NO_SHOW_MS, cancel, createTournament, join, leave, reportResult, roomRef, start, walkover } from './tournament';
import type { Tournament, TournamentMatch } from './tournament';

const MAPS = ['foundry', 'skyline', 'whiteout'];
/** Sin barajar: el orden de inscripción es el del cuadro. */
const keep = (n: number) => n - 1;

function make(n: number, max = 16): Tournament {
  const t = createTournament({ code: 'T', name: 'Copa', modeId: 'duel', maxPlayers: max, owner: { id: 'p1', name: 'P1' }, play: true, now: 0 });
  for (let i = 2; i <= n; i++) expect(join(t, { id: `p${i}`, name: `P${i}` })).toEqual({ ok: true });
  return t;
}
const m = (t: Tournament, id: string): TournamentMatch => t.matches.find((x) => x.id === id)!;
const ids = (x: TournamentMatch) => x.slots.map((s) => (s.state === 'player' ? s.id : s.state));
function win(t: Tournament, id: string, winnerId: string | null, now = 10) {
  m(t, id).roomCode = `ROOM-${id}`;
  return reportResult(t, id, `ROOM-${id}`, { winnerId, scores: [5, 2], reason: 'played' }, now);
}

describe('tournament bracket', () => {
  it('registers players only while open and up to the limit', () => {
    const t = make(2, 2);
    expect(join(t, { id: 'p2', name: 'x' })).toEqual({ ok: false, error: 'already_in' });
    expect(join(t, { id: 'p9', name: 'x' })).toEqual({ ok: false, error: 'full' });
    expect(start(t, 'p2', MAPS, keep, 1)).toEqual({ ok: false, error: 'not_owner' });
    expect(start(t, 'p1', MAPS, keep, 1)).toEqual({ ok: true });
    expect(join(t, { id: 'p9', name: 'x' })).toEqual({ ok: false, error: 'not_open' });
  });

  it('plays 4 players to a champion', () => {
    const t = make(4);
    start(t, 'p1', MAPS, keep, 1);
    expect(t.rounds).toBe(2);
    expect(ids(m(t, 'r1m1'))).toEqual(['p1', 'p4']);
    expect(ids(m(t, 'r1m2'))).toEqual(['p2', 'p3']);
    expect(roomRef(t, 'r2m1')).toEqual({ ok: false, error: 'not_ready' });
    expect(win(t, 'r1m1', 'p4')).toEqual({ ok: true });
    expect(m(t, 'r2m1').status).toBe('waiting');
    win(t, 'r1m2', 'p2');
    expect(ids(m(t, 'r2m1'))).toEqual(['p4', 'p2']);
    expect(m(t, 'r2m1').status).toBe('ready');
    win(t, 'r2m1', 'p2');
    expect(t).toMatchObject({ status: 'finished', championId: 'p2' });
  });

  it('spreads byes so no first-round match is empty, for every size', () => {
    for (let n = 2; n <= 16; n++) {
      const t = make(n);
      start(t, 'p1', MAPS, keep, 1);
      const first = t.matches.filter((x) => x.round === 0);
      expect(first.every((x) => x.slots.some((s) => s.state === 'player'))).toBe(true);
      expect(first.filter((x) => x.reason === 'bye')).toHaveLength(first.length * 2 - n);
      let guard = 0;
      while (t.status === 'running' && guard++ < 40) {
        const r = t.matches.find((x) => x.status === 'ready')!;
        win(t, r.id, (r.slots[0] as { id: string }).id);
      }
      expect(t.status).toBe('finished');
      expect(t.championId).toBeTruthy();
    }
  });

  it('a player dropping out loses the current match and every later one', () => {
    const t = make(4);
    start(t, 'p1', MAPS, keep, 1);
    win(t, 'r1m1', 'p1');
    // p1 espera rival en la final y se va: quien gane la otra semifinal es campeón sin jugar.
    expect(leave(t, 'p1', 5)).toEqual({ ok: true });
    expect(t.status).toBe('running');
    win(t, 'r1m2', 'p3');
    expect(m(t, 'r2m1')).toMatchObject({ status: 'done', winnerId: 'p3', reason: 'forfeit' });
    expect(t).toMatchObject({ status: 'finished', championId: 'p3' });
    // Y si se va con su enfrentamiento listo, pasa el rival.
    const u = make(4);
    start(u, 'p1', MAPS, keep, 1);
    leave(u, 'p4', 5);
    expect(m(u, 'r1m1')).toMatchObject({ status: 'done', winnerId: 'p1', reason: 'forfeit' });
  });

  it('everyone gone in one half leaves an empty slot, not a stuck bracket', () => {
    const t = make(4);
    start(t, 'p1', MAPS, keep, 1);
    leave(t, 'p1', 2);
    leave(t, 'p4', 3); // ya había pasado p4; ahora la final recibe a alguien fuera
    win(t, 'r1m2', 'p2');
    expect(t).toMatchObject({ status: 'finished', championId: 'p2' });
  });

  it('accepts a result only from the room of that match, once, and only for its players', () => {
    const t = make(4);
    start(t, 'p1', MAPS, keep, 1);
    m(t, 'r1m1').roomCode = 'REAL';
    const r = { winnerId: 'p1', scores: [5, 0] as [number, number], reason: 'played' as const };
    expect(reportResult(t, 'r1m1', 'OTHER', r, 2)).toEqual({ ok: false, error: 'wrong_room' });
    expect(reportResult(t, 'r1m1', 'REAL', { ...r, winnerId: 'p2' }, 2)).toEqual({ ok: false, error: 'not_participant' });
    expect(reportResult(t, 'r1m1', 'REAL', { ...r, winnerId: null }, 2)).toEqual({ ok: true });
    expect(m(t, 'r1m1')).toMatchObject({ status: 'ready', draws: 1 });
    expect(reportResult(t, 'r1m1', 'REAL', r, 2)).toEqual({ ok: true });
    expect(reportResult(t, 'r1m1', 'REAL', { ...r, winnerId: 'p4' }, 2)).toEqual({ ok: false, error: 'not_ready' });
  });

  it('walkover: organiser only, after the no-show period', () => {
    const t = make(4);
    start(t, 'p1', MAPS, keep, 100);
    expect(walkover(t, 'p2', 'r1m1', 'p4', 100 + NO_SHOW_MS)).toEqual({ ok: false, error: 'not_owner' });
    expect(walkover(t, 'p1', 'r1m1', 'p4', 99 + NO_SHOW_MS)).toEqual({ ok: false, error: 'too_early' });
    expect(walkover(t, 'p1', 'r1m1', 'p2', 100 + NO_SHOW_MS)).toEqual({ ok: false, error: 'not_participant' });
    expect(walkover(t, 'p1', 'r1m1', 'p4', 100 + NO_SHOW_MS)).toEqual({ ok: true });
    expect(cancel(t, 'p2', 1)).toEqual({ ok: false, error: 'not_owner' });
    expect(cancel(t, 'p1', 1)).toEqual({ ok: true });
    expect(leave(t, 'p2', 1)).toEqual({ ok: false, error: 'not_running' });
  });

  it('draws maps at random without repeating until the pool runs out', () => {
    const t = make(4);
    start(t, 'p1', MAPS, keep, 1);
    expect(new Set(t.matches.map((x) => x.mapId)).size).toBe(3);
  });
});
