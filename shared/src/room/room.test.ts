import { describe, expect, it } from 'vitest';
import { LOBBY_COUNTDOWN_MS, MAX_QUEUED_INPUTS, POST_MATCH_MS, PROTOCOL_VERSION, RECONNECT_GRACE_MS } from '../constants/index';
import { DEFAULT_CLASSES } from '../content/classes';
import { DEFAULT_COSMETICS } from '../content/cosmetics';
import { CloseCode, HELLO_TIMEOUT_MS } from '../protocol/messages';
import type { C2S } from '../protocol/messages';
import type { RoomMapInfo } from './rules';
import { RoomCore } from './RoomCore';
import { generateRoomCode, generateToken } from './codes';
import { sha256Hex } from './sha256';
import { FakeConn, FakeHost, settle } from './testing/fakeHost';
import { StubMatchSim, stubMap } from './testing/stubMatchSim';
import { balanceTeams, computeXp } from './helpers';
import { isValidRoomCode } from '../protocol/sanitize';
import { SnapshotDecoder } from '../protocol/codec';

const ADMIN = 'admin-token-0123456789abcdef';
const MAPS: RoomMapInfo[] = [
  { id: 'foundry', name: 'Foundry', objectives: { domination: true, hardpoints: true, bombSites: true } },
  { id: 'harbor', name: 'Harbor', objectives: { domination: true, hardpoints: true, bombSites: true } },
  { id: 'arena', name: 'Arena', objectives: { domination: false, hardpoints: false, bombSites: false } },
  { id: 'summit', name: 'Summit', objectives: { domination: true, hardpoints: false, bombSites: false } },
];

function setup(opts: { maxPlayers?: number; host?: FakeHost } = {}) {
  const host = opts.host ?? new FakeHost();
  const room = new RoomCore('ABC234', host, { adminTokenHash: sha256Hex(ADMIN), maps: MAPS, maxPlayers: opts.maxPlayers, tickHz: 30 });
  return { host, room };
}

function helloMsg(name: string, extra: Record<string, unknown> = {}) {
  return { t: 'hello', v: PROTOCOL_VERSION, name, level: 10, prestige: 0, cosmetics: DEFAULT_COSMETICS, loadout: DEFAULT_CLASSES[0], ...extra };
}

async function join(room: RoomCore, name: string, extra: Record<string, unknown> = {}) {
  const c = new FakeConn(`ip-${name}`);
  room.handleOpen(c);
  room.handleMessage(c, JSON.stringify(helloMsg(name, extra)));
  await settle();
  return c;
}

const send = (room: RoomCore, c: FakeConn, msg: C2S | Record<string, unknown>) => room.handleMessage(c, JSON.stringify(msg));
const idOf = (c: FakeConn) => c.of('welcome')[0]!.you;
const lobby = (room: RoomCore) => room.getLobbyState();

async function startMatch(host: FakeHost, room: RoomCore, hostConn: FakeConn) {
  send(room, hostConn, { t: 'host', action: { a: 'start' } });
  expect(room.getPhase()).toBe('countdown');
  host.clock.advance(LOBBY_COUNTDOWN_MS);
  await settle();
  expect(room.getPhase()).toBe('playing');
  return host.lastSim;
}

describe('codes', () => {
  it('generates valid, unbiased room codes and url-safe tokens', () => {
    const host = new FakeHost({ seed: 99 });
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i++) {
      const c = generateRoomCode((n) => host.randomBytes(n));
      expect(isValidRoomCode(c)).toBe(true);
      for (const ch of c) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
    expect(counts.size).toBe(32);
    const expected = (4000 * 6) / 32;
    for (const n of counts.values()) expect(Math.abs(n - expected) / expected).toBeLessThan(0.2);
    const t = generateToken((n) => host.randomBytes(n));
    expect(t).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it('sha256 matches known vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('ñ€😀')).toBe(sha256Hex('ñ€😀'));
  });
});

describe('RoomCore · join flow', () => {
  it('first human becomes host, gets welcome; teams auto-balance; others see lobby updates', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    const w = a.of('welcome')[0]!;
    expect(w.you).toBeGreaterThan(0);
    expect(w.reconnectToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(w.room.hostId).toBe(w.you);
    expect(w.isAdmin).toBe(false);
    const b = await join(room, 'Bravo');
    const st = lobby(room);
    expect(st.players.map((p) => p.team).sort()).toEqual([0, 1]);
    expect(a.last('lobby')!.room.players).toHaveLength(2);
    expect(a.of('chat').some((m) => m.system && m.text.includes('Bravo'))).toBe(true);
    expect(idOf(b)).not.toBe(idOf(a));
  });

  it('dedupes names, rejects invalid names, version mismatch and messages before hello', async () => {
    const { room } = setup();
    await join(room, 'Alpha');
    const dup = await join(room, 'alpha');
    expect(dup.of('welcome')[0]!.room.players.map((p) => p.name)).toContain('alpha#2');
    const bad = await join(room, '\u200B');
    expect(bad.last('err')!.code).toBe('name_invalid');
    expect(bad.closed?.code).toBe(CloseCode.BAD_MESSAGE);
    const old = await join(room, 'Oldie', { v: PROTOCOL_VERSION + 1 });
    expect(old.last('err')!.code).toBe('version_mismatch');
    expect(old.closed?.code).toBe(CloseCode.VERSION);
    const rude = new FakeConn();
    room.handleOpen(rude);
    send(room, rude, { t: 'ready', ready: true });
    expect(rude.closed?.code).toBe(CloseCode.BAD_MESSAGE);
  });

  it('closes sockets that never say hello within 10 s', () => {
    const { host, room } = setup();
    const c = new FakeConn();
    room.handleOpen(c);
    host.clock.advance(HELLO_TIMEOUT_MS - 1);
    expect(c.closed).toBeNull();
    host.clock.advance(2);
    expect(c.closed?.code).toBe(CloseCode.HELLO_TIMEOUT);
  });

  it('password: required, wrong, right; admin token bypasses and becomes host', async () => {
    const { room } = setup();
    await room.configure({ password: 'secret' });
    expect(lobby(room).hasPassword).toBe(true);
    const none = await join(room, 'NoPw');
    expect(none.last('err')!.code).toBe('password_required');
    expect(none.closed?.code).toBe(CloseCode.AUTH_FAILED);
    const wrong = await join(room, 'Wrong', { password: 'nope' });
    expect(wrong.last('err')!.code).toBe('bad_password');
    const ok = await join(room, 'Right', { password: 'secret' });
    expect(ok.of('welcome')).toHaveLength(1);
    const admin = await join(room, 'Admin', { adminToken: ADMIN });
    const w = admin.of('welcome')[0]!;
    expect(w.isAdmin).toBe(true);
    expect(lobby(room).hostId).toBe(w.you);
  });

  it('room full; a joining human takes a bot seat', async () => {
    const { room } = setup({ maxPlayers: 2 });
    const a = await join(room, 'Alpha');
    await join(room, 'Bravo');
    const c = await join(room, 'Charlie');
    expect(c.last('err')!.code).toBe('room_full');
    expect(c.closed?.code).toBe(CloseCode.ROOM_FULL);
    // libera una plaza y la ocupa un bot; el siguiente humano lo sustituye
    const bravoId = lobby(room).players.find((p) => p.name === 'Bravo')!.id;
    send(room, a, { t: 'host', action: { a: 'kick', id: bravoId } });
    send(room, a, { t: 'host', action: { a: 'add_bot' } });
    expect(lobby(room).players.filter((p) => p.bot)).toHaveLength(1);
    const d = await join(room, 'Delta');
    expect(d.of('welcome')).toHaveLength(1);
    expect(lobby(room).players.filter((p) => p.bot)).toHaveLength(0);
    expect(lobby(room).settings.rules.botCount).toBe(0);
  });
});

describe('RoomCore · host', () => {
  it('non-host actions are rejected; host can transfer; auto-transfer on leave/disconnect', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    const c = await join(room, 'Charlie');
    send(room, b, { t: 'host', action: { a: 'start' } });
    expect(b.last('err')!.code).toBe('not_host');
    send(room, a, { t: 'host', action: { a: 'transfer', id: idOf(b) } });
    expect(lobby(room).hostId).toBe(idOf(b));
    send(room, b, { t: 'leave' });
    expect(b.closed?.code).toBe(CloseCode.NORMAL);
    expect(lobby(room).hostId).toBe(idOf(a)); // el más antiguo conectado
    room.handleClose(a); // desconexión (sin leave)
    expect(lobby(room).hostId).toBe(idOf(c));
    expect(lobby(room).players.find((p) => p.id === idOf(a))!.connected).toBe(false);
  });

  it('kick bans name and token for the room session', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    const token = b.of('welcome')[0]!.reconnectToken;
    send(room, a, { t: 'host', action: { a: 'kick', id: idOf(b) } });
    expect(b.last('kicked')).toBeDefined();
    expect(b.closed?.code).toBe(CloseCode.KICKED);
    expect(lobby(room).players).toHaveLength(1);
    const again = await join(room, 'BRAVO');
    expect(again.last('err')!.code).toBe('kicked');
    const viaToken = await join(room, 'Other Name', { reconnectToken: token });
    expect(viaToken.last('err')!.code).toBe('kicked');
    const admin = await join(room, 'Bravo', { adminToken: ADMIN });
    expect(admin.of('welcome')).toHaveLength(1); // el admin es inmune
  });

  it('bots: add/remove/difficulty keep rules.botCount in sync; settings.botCount adds bots', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    send(room, a, { t: 'host', action: { a: 'add_bot', difficulty: 'expert' } });
    send(room, a, { t: 'host', action: { a: 'add_bot', team: 0 } });
    let st = lobby(room);
    expect(st.players.filter((p) => p.bot)).toHaveLength(2);
    expect(st.settings.rules.botCount).toBe(2);
    send(room, a, { t: 'host', action: { a: 'bot_difficulty', id: 'all', difficulty: 'recruit' } });
    st = lobby(room);
    expect(st.players.filter((p) => p.bot).every((p) => p.botDifficulty === 'recruit')).toBe(true);
    const botId = st.players.find((p) => p.bot)!.id;
    send(room, a, { t: 'host', action: { a: 'remove_bot', id: botId } });
    expect(lobby(room).settings.rules.botCount).toBe(1);
    send(room, a, { t: 'host', action: { a: 'settings', settings: { rules: { botCount: 5 } } } });
    expect(lobby(room).players.filter((p) => p.bot)).toHaveLength(5);
    expect(lobby(room).settings.rules.botCount).toBe(5);
    // modo entrenamiento trae 6 bots por defecto
    send(room, a, { t: 'host', action: { a: 'settings', settings: { modeId: 'training' } } });
    expect(lobby(room).players.filter((p) => p.bot)).toHaveLength(6);
  });

  it('settings: validated, clamped, mode↔map coherence, ranked only with default rules', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    send(room, a, { t: 'host', action: { a: 'settings', settings: { mapId: 'nowhere' } } });
    expect(a.last('err')!.code).toBe('invalid_action');
    send(room, a, { t: 'host', action: { a: 'settings', settings: { mapId: 'arena', modeId: 'dom' } } });
    expect(a.last('err')!.msg).toContain('does not support');
    send(room, a, { t: 'host', action: { a: 'settings', settings: { mapId: 'arena' } } });
    expect(lobby(room).settings.mapId).toBe('arena');
    send(room, a, { t: 'host', action: { a: 'settings', settings: { modeId: 'sd' } } }); // arena no tiene sitios
    expect(lobby(room).settings.modeId).toBe('sd');
    expect(lobby(room).settings.mapId).toBe('foundry');
    send(room, a, { t: 'host', action: { a: 'settings', settings: { modeId: 'tdm', rules: { scoreLimit: 999999, gravityMult: -4, maxHealth: 0 } } } });
    const r = lobby(room).settings.rules;
    expect(r.scoreLimit).toBe(10000);
    expect(r.gravityMult).toBe(0.1);
    expect(r.maxHealth).toBe(1);
    send(room, a, { t: 'host', action: { a: 'settings', settings: { mutators: ['low_gravity', 'fake_mutator'], name: '  Mi\u0000 sala  ', maxPlayers: 40 } } });
    const s = lobby(room).settings;
    expect(s.mutators).toEqual(['low_gravity']);
    expect(s.rules.gravityMult).toBe(0.1); // el override explícito gana al mutador
    expect(s.name).toBe('Mi sala');
    expect(s.maxPlayers).toBe(12);
    send(room, a, { t: 'host', action: { a: 'settings', settings: { modeId: 'ffa' } } });
    expect(lobby(room).players[0]!.team).toBe(-1);
    send(room, a, { t: 'host', action: { a: 'visibility', isPublic: true } });
    expect(room.getSummary().isPublic).toBe(true);
  });

  it('teams: balance limit, lock, host override, spectators, balance action', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha'); // 0
    const b = await join(room, 'Bravo'); // 1
    const c = await join(room, 'Charlie'); // 0
    const teamOf = (conn: FakeConn) => lobby(room).players.find((p) => p.id === idOf(conn))!.team;
    expect([teamOf(a), teamOf(b), teamOf(c)]).toEqual([0, 1, 0]);
    send(room, b, { t: 'team', team: 0 }); // 3-0 → rechazado
    expect(b.last('err')!.code).toBe('invalid_action');
    send(room, c, { t: 'team', team: 1 }); // 1-2 → ok
    expect(teamOf(c)).toBe(1);
    send(room, a, { t: 'host', action: { a: 'lock_teams', locked: true } });
    send(room, c, { t: 'team', team: 0 });
    expect(c.last('err')!.msg).toContain('locked');
    send(room, a, { t: 'host', action: { a: 'move_team', id: idOf(c), team: 0 } });
    expect(teamOf(c)).toBe(0);
    send(room, a, { t: 'host', action: { a: 'lock_teams', locked: false } });
    send(room, b, { t: 'team', team: 9 });
    expect(teamOf(b)).toBe(9);
    send(room, a, { t: 'host', action: { a: 'add_bot', difficulty: 'expert' } });
    send(room, a, { t: 'host', action: { a: 'add_bot', difficulty: 'expert' } });
    send(room, a, { t: 'host', action: { a: 'balance' } });
    const teams = lobby(room).players.filter((p) => p.team !== 9).map((p) => p.team);
    expect(Math.abs(teams.filter((t) => t === 0).length - teams.filter((t) => t === 1).length)).toBeLessThanOrEqual(1);
  });
});

describe('RoomCore · reconnection', () => {
  it('keeps the seat for 60 s and resumes with the token (lobby)', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    const tok = b.of('welcome')[0]!.reconnectToken;
    const id = idOf(b);
    room.handleClose(b);
    expect(lobby(room).players.find((p) => p.id === id)!.connected).toBe(false);
    host.clock.advance(RECONNECT_GRACE_MS - 1000);
    const b2 = await join(room, 'Bravo', { reconnectToken: tok });
    const w = b2.of('welcome')[0]!;
    expect(w.you).toBe(id);
    expect(w.resumed).toBe(true);
    expect(w.reconnectToken).not.toBe(tok);
    expect(lobby(room).players).toHaveLength(2);
    // el token antiguo ya no vale
    room.handleClose(b2);
    const old = await join(room, 'Bravo', { reconnectToken: tok });
    expect(old.of('welcome')[0]!.you).not.toBe(id);
    host.clock.advance(RECONNECT_GRACE_MS + 1);
    expect(lobby(room).players.find((p) => p.id === id)).toBeUndefined();
    expect(a.of('chat').some((m) => m.key === 'timeout')).toBe(true);
  });

  it('in match: disconnect marks sim disconnected, rejoin gets welcome + start + full snapshot', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    const sim = await startMatch(host, room, a);
    const tok = b.of('welcome')[0]!.reconnectToken;
    room.handleClose(b);
    expect(sim.isConnected(idOf(b))).toBe(false);
    host.clock.advance(5000);
    const b2 = await join(room, 'Bravo', { reconnectToken: tok });
    expect(sim.isConnected(idOf(b))).toBe(true);
    expect(b2.of('start')).toHaveLength(1);
    host.clock.advance(40);
    const s = b2.of('s')[0]!;
    expect(s.f).toBe(1);
    expect(new SnapshotDecoder().decode(s).players.length).toBe(2);
  });

  it('in match: rejoining and late-joining clients get the scoreboard right after start', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    await startMatch(host, room, a);
    const tok = b.of('welcome')[0]!.reconnectToken;
    host.clock.advance(3000); // marcador ya enviado y estable: el servidor no lo repetiría
    expect(a.of('sb').length).toBeGreaterThan(0);
    room.handleClose(b);
    host.clock.advance(3000);
    for (const [name, extra] of [['Bravo', { reconnectToken: tok }], ['Charlie', {}]] as const) {
      const c = await join(room, name, extra);
      expect(c.of('start')).toHaveLength(1);
      const sb = c.of('sb');
      expect(sb).toHaveLength(1);
      expect(sb[0]!.rows.map((r) => r.id)).toContain(idOf(c));
      expect(c.sent.findIndex((m) => m.t === 'sb')).toBeGreaterThan(c.sent.findIndex((m) => m.t === 'start'));
    }
  });

  it('a second connection with the same token replaces the first', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    const tok = a.of('welcome')[0]!.reconnectToken;
    const a2 = await join(room, 'Alpha', { reconnectToken: tok });
    expect(a.closed?.code).toBe(CloseCode.REPLACED);
    expect(a2.of('welcome')[0]!.you).toBe(idOf(a));
    expect(lobby(room).players).toHaveLength(1);
  });
});

describe('RoomCore · limits', () => {
  it('message flood → rate_limited and disconnect', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    for (let i = 0; i < 600 && !a.closed; i++) send(room, a, { t: 'ping', c: i });
    expect(a.of('err').some((e) => e.code === 'rate_limited')).toBe(true);
    expect(a.closed?.code).toBe(CloseCode.RATE_LIMITED);
  });

  it('repeated invalid messages → bad_message and kick', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    for (let i = 0; i < 20 && !a.closed; i++) room.handleMessage(a, '{"t":"bogus"}');
    expect(a.of('err')[0]!.code).toBe('bad_message');
    expect(a.closed?.code).toBe(CloseCode.BAD_MESSAGE);
  });

  it('chat is sanitized, rate-limited and team chat only reaches the team', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    const c = await join(room, 'Charlie');
    send(room, a, { t: 'chat', ch: 'all', text: '  hola\u200B\n\nmundo ' });
    expect(b.last('chat')!.text).toBe('hola mundo');
    expect(b.last('chat')!.from).toBe(idOf(a));
    b.clear();
    send(room, a, { t: 'chat', ch: 'team', text: 'equipo' });
    expect(c.last('chat')!.text).toBe('equipo');
    expect(b.of('chat')).toHaveLength(0);
    for (let i = 0; i < 10; i++) send(room, a, { t: 'chat', ch: 'all', text: `m${i}` });
    expect(a.of('err').some((e) => e.code === 'rate_limited')).toBe(true);
  });

  it('rtc relay only to other players in the room', async () => {
    const { room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    send(room, a, { t: 'rtc', to: idOf(b), data: 'offer' });
    expect(b.last('rtc')).toEqual({ t: 'rtc', from: idOf(a), data: 'offer' });
    send(room, a, { t: 'rtc', to: 999, data: 'x' });
    send(room, a, { t: 'rtc', to: idOf(a), data: 'x' });
    expect(a.of('rtc')).toHaveLength(0);
  });
});

describe('RoomCore · match lifecycle', () => {
  it('countdown (pausable) → playing → end → vote → lobby; tick loop only while playing', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    expect(host.clock.intervals()).toBe(0);
    send(room, a, { t: 'host', action: { a: 'start' } });
    host.clock.advance(2000);
    send(room, a, { t: 'host', action: { a: 'pause_countdown', paused: true } });
    expect(lobby(room).countdownPaused).toBe(true);
    host.clock.advance(10_000);
    expect(room.getPhase()).toBe('countdown');
    send(room, a, { t: 'host', action: { a: 'pause_countdown', paused: false } });
    host.clock.advance(LOBBY_COUNTDOWN_MS - 2000);
    await settle();
    expect(room.getPhase()).toBe('playing');
    expect(host.clock.intervals()).toBe(1);
    const start = b.last('start')!;
    expect(start.roster.map((r) => r.id).sort()).toEqual([idOf(a), idOf(b)].sort());
    expect(start.ranked).toBe(true);
    expect(start.matchNumber).toBe(1);

    // inputs: secuencia monótona, duplicados descartados
    send(room, a, { t: 'in', cmds: [{ seq: 1, fwd: 1, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 }, { seq: 2, fwd: 1, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 }] });
    send(room, a, { t: 'in', cmds: [{ seq: 2, fwd: 1, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 }] });
    host.clock.advance(100);
    const sim = host.lastSim;
    expect(sim.lastProcessedSeq(idOf(a))).toBe(2);
    expect(a.of('s').length).toBeGreaterThanOrEqual(2);
    expect(a.of('sb').length).toBeGreaterThanOrEqual(1);

    // fin por puntuación
    send(room, a, { t: 'host', action: { a: 'settings', settings: { mapId: 'harbor' } } });
    expect(a.last('err')!.code).toBe('invalid_action'); // no se cambia en partida
    sim.forceEnd('score');
    host.clock.advance(40);
    expect(room.getPhase()).toBe('ended');
    expect(host.clock.intervals()).toBe(0);
    const end = b.last('end')!;
    expect(end.nextVote!.options).toHaveLength(3);
    expect(end.nextVote!.options[0]).toBe('foundry');
    expect(end.xp[idOf(a)]!.total).toBeGreaterThan(0);
    expect(host.persisted).toHaveLength(1);
    expect(host.persisted[0]!.participants.map((p) => p.id).sort()).toEqual([idOf(a), idOf(b)].sort());

    send(room, a, { t: 'vote', choice: 1 });
    send(room, b, { t: 'vote', choice: 1 });
    const chosen = end.nextVote!.options[1]!;
    host.clock.advance(3000);
    expect(room.getPhase()).toBe('lobby');
    expect(lobby(room).settings.mapId).toBe(chosen);
    expect(lobby(room).matchNumber).toBe(2);
    expect(lobby(room).players.every((p) => !p.ready)).toBe(true);
    expect(host.clock.intervals()).toBe(0);

    // partida encadenada
    await startMatch(host, room, a);
    expect(b.last('start')!.matchNumber).toBe(2);
    expect(b.last('start')!.mapId).toBe(chosen);
  });

  it('rematch vote (option 0) restarts the countdown automatically; no votes → back to lobby', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    let sim = await startMatch(host, room, a);
    sim.forceEnd();
    host.clock.advance(40);
    send(room, a, { t: 'vote', choice: 0 });
    host.clock.advance(3000);
    expect(room.getPhase()).toBe('countdown');
    host.clock.advance(LOBBY_COUNTDOWN_MS);
    await settle();
    expect(room.getPhase()).toBe('playing');
    sim = host.lastSim;
    sim.forceEnd();
    host.clock.advance(40);
    host.clock.advance(POST_MATCH_MS);
    expect(room.getPhase()).toBe('lobby');
    expect(lobby(room).matchNumber).toBe(3);
  });

  it('la dificultad de un bot cambiada en partida llega a la simulación', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    send(room, a, { t: 'host', action: { a: 'add_bot', difficulty: 'recruit' } });
    const sim = await startMatch(host, room, a);
    const bot = lobby(room).players.find((p) => p.bot)!;
    send(room, a, { t: 'host', action: { a: 'bot_difficulty', id: bot.id, difficulty: 'veteran' } });
    expect(sim.botDifficulty.get(bot.id)).toBe('veteran');
  });

  it('host restart / end_match; host-ended matches are not ranked', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    await join(room, 'Bravo');
    await startMatch(host, room, a);
    send(room, a, { t: 'host', action: { a: 'restart' } });
    expect(room.getPhase()).toBe('countdown');
    expect(host.clock.intervals()).toBe(0);
    host.clock.advance(LOBBY_COUNTDOWN_MS);
    await settle();
    send(room, a, { t: 'host', action: { a: 'end_match' } });
    expect(room.getPhase()).toBe('ended');
    const end = a.last('end')!;
    expect(end.result.reason).toBe('host');
    expect(end.result.ranked).toBe(false);
    expect(end.xp[idOf(a)]!.total).toBe(0);
  });

  it('host leaves mid-match: host transfers and the match keeps simulating', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    const sim = await startMatch(host, room, a);
    room.handleClose(a);
    expect(lobby(room).hostId).toBe(idOf(b));
    const before = sim.steps;
    host.clock.advance(500);
    expect(sim.steps).toBeGreaterThan(before);
    expect(room.getPhase()).toBe('playing');
  });

  it('join-in-progress replaces a bot (or is refused when disabled)', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    send(room, a, { t: 'host', action: { a: 'add_bot' } });
    const botId = lobby(room).players.find((p) => p.bot)!.id;
    send(room, a, { t: 'host', action: { a: 'settings', settings: { maxPlayers: 2 } } });
    const sim = await startMatch(host, room, a);
    expect(sim.playerIds().sort()).toEqual([idOf(a), botId].sort());
    const c = await join(room, 'Charlie');
    expect(c.of('welcome')).toHaveLength(1);
    expect(c.of('start')).toHaveLength(1);
    expect(sim.playerIds()).toContain(idOf(c));
    expect(sim.playerIds()).not.toContain(botId);
    expect(a.last('roster')).toEqual(expect.objectContaining({ left: [botId] }));
    // sin unirse en curso
    const { host: h2, room: r2 } = setup();
    const x = await join(r2, 'Xray');
    send(r2, x, { t: 'host', action: { a: 'settings', settings: { rules: { allowJoinInProgress: false } } } });
    await startMatch(h2, r2, x);
    const late = await join(r2, 'Late');
    expect(late.last('err')!.code).toBe('in_progress_locked');
  });

  it('input flood is capped per tick window; old seqs dropped', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const sim = await startMatch(host, room, a);
    const queued: number[] = [];
    const orig = sim.queueInput.bind(sim);
    sim.queueInput = (id, cmd) => {
      queued.push(cmd.seq);
      orig(id, cmd);
    };
    for (let k = 0; k < 4; k++) {
      const cmds = Array.from({ length: 8 }, (_, i) => ({ seq: 100 + k * 8 + i, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 }));
      send(room, a, { t: 'in', cmds });
    }
    expect(queued.length).toBe(MAX_QUEUED_INPUTS);
    send(room, a, { t: 'in', cmds: [{ seq: 5, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 }] });
    expect(queued.length).toBe(MAX_QUEUED_INPUTS);
    expect(room.getMetrics().inputAnomalies).toBeGreaterThan(0);
  });

  it('backpressure skips snapshots; events are routed by target', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    const sim = await startMatch(host, room, a);
    const aId = idOf(a);
    const bId = idOf(b);
    b.buffered = 10_000_000;
    const before = b.of('s').length;
    host.clock.advance(200);
    expect(b.of('s').length).toBe(before);
    expect(room.getMetrics().snapshotsDropped).toBeGreaterThan(0);
    b.buffered = 0;
    a.clear();
    b.clear();
    host.clock.advance(40);
    sim.stubKill(aId, bId);
    host.clock.advance(40);
    const evA = a.of('ev').flatMap((m) => m.evs);
    const evB = b.of('ev').flatMap((m) => m.evs);
    expect(evA.some((e) => e.e === 'kill')).toBe(true);
    expect(evB.some((e) => e.e === 'kill')).toBe(true);
    // 'near' con except = killer: el asesino no recibe la explosión
    expect(evA.some((e) => e.e === 'explosion')).toBe(false);
    send(room, a, { t: 'quick', msg: 2 });
    host.clock.advance(40);
    expect(a.of('ev').flatMap((m) => m.evs).some((e) => e.e === 'quick')).toBe(true);
    expect(b.of('ev').flatMap((m) => m.evs).some((e) => e.e === 'quick')).toBe(false);
  });

  it('everyone leaves: match aborted, loop stopped, onEmpty fired', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    await startMatch(host, room, a);
    room.handleClose(a);
    expect(host.emptyCalls).toBe(1);
    expect(room.getPhase()).toBe('playing'); // plaza reservada
    host.clock.advance(RECONNECT_GRACE_MS + 10);
    expect(room.getPhase()).toBe('lobby');
    expect(host.clock.intervals()).toBe(0);
  });
});

describe('RoomCore · persistence & close', () => {
  it('serialize/restore keeps lobby state; reattach reconnects a live socket', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    await join(room, 'Bravo');
    await room.configure({ password: 'pw' });
    send(room, a, { t: 'host', action: { a: 'add_bot' } });
    send(room, a, { t: 'host', action: { a: 'settings', settings: { modeId: 'dom', mapId: 'summit' } } });
    const data = JSON.parse(JSON.stringify(room.serialize()));
    room.shutdown();
    const host2 = new FakeHost();
    const restored = RoomCore.restore(data, host2, { maps: MAPS });
    const st = restored.getLobbyState();
    expect(st.settings.modeId).toBe('dom');
    expect(st.settings.mapId).toBe('summit');
    expect(st.hasPassword).toBe(true);
    expect(st.players).toHaveLength(3);
    expect(st.players.filter((p) => !p.bot).every((p) => !p.connected)).toBe(true);
    const sock = new FakeConn();
    expect(restored.reattach(sock, idOf(a))).toBe(true);
    expect(restored.getLobbyState().players.find((p) => p.id === idOf(a))!.connected).toBe(true);
    send(restored, sock, { t: 'ready', ready: true });
    expect(restored.getLobbyState().players.find((p) => p.id === idOf(a))!.ready).toBe(true);
    // Bravo no vuelve: su plaza caduca
    host2.clock.advance(RECONNECT_GRACE_MS + 1);
    expect(restored.getLobbyState().players).toHaveLength(2);
    // la contraseña sigue funcionando tras restaurar
    const wrong = await join(restored, 'Charlie', { password: 'bad' });
    expect(wrong.last('err')!.code).toBe('bad_password');
    const right = await join(restored, 'Charlie', { password: 'pw' });
    expect(right.of('welcome')).toHaveLength(1);
  });

  it('close room notifies everyone and rejects new sockets', async () => {
    const { host, room } = setup();
    const a = await join(room, 'Alpha');
    const b = await join(room, 'Bravo');
    send(room, a, { t: 'host', action: { a: 'close' } });
    expect(b.last('closed')!.reason).toBe('host_closed');
    expect(b.closed?.code).toBe(CloseCode.ROOM_CLOSED);
    expect(host.closedCalls).toBe(1);
    const c = new FakeConn();
    room.handleOpen(c);
    expect(c.closed?.code).toBe(CloseCode.ROOM_CLOSED);
  });

  it('summaries are throttled and reflect players', async () => {
    const { host, room } = setup();
    await join(room, 'Alpha');
    await join(room, 'Bravo');
    host.clock.advance(5000);
    const last = host.summaries[host.summaries.length - 1]!;
    expect(last.humans).toBe(2);
    expect(last.code).toBe('ABC234');
    expect(host.summaries.length).toBeLessThanOrEqual(3);
  });
});

describe('helpers', () => {
  it('balanceTeams splits evenly by skill', () => {
    const plan = balanceTeams([
      { id: 1, team: 0, level: 50, prestige: 0, bot: false },
      { id: 2, team: 0, level: 48, prestige: 0, bot: false },
      { id: 3, team: 0, level: 5, prestige: 0, bot: false },
      { id: 4, team: 0, level: 3, prestige: 0, bot: false },
      { id: 5, team: 9, level: 3, prestige: 0, bot: false },
    ]);
    expect(plan.get(1)).not.toBe(plan.get(2));
    expect(plan.has(5)).toBe(false);
    expect([...plan.values()].filter((t) => t === 0)).toHaveLength(2);
  });

  it('computeXp: ranked only, includes win/completion, capped', () => {
    const sim = new StubMatchSim({ map: stubMap('m'), modeId: 'tdm', rules: { timeLimitSec: 0, scoreLimit: 0, maxHealth: 100, respawnDelayMs: 0 } as never, seed: 1, ranked: true });
    sim.addPlayer({ id: 1, name: 'a', team: 0, bot: false, loadout: DEFAULT_CLASSES[0]!, cosmetics: DEFAULT_COSMETICS, level: 1 }, 0);
    sim.addPlayer({ id: 2, name: 'b', team: 1, bot: false, loadout: DEFAULT_CLASSES[0]!, cosmetics: DEFAULT_COSMETICS, level: 1 }, 0);
    for (let i = 0; i < 3; i++) {
      sim.stubKill(1, 2);
      (sim as unknown as { players: Map<number, { alive: boolean }> }).players.get(2)!.alive = true;
    }
    sim.forceEnd();
    const res = sim.getResult()!;
    const xp1 = computeXp(res, 1, true);
    expect(xp1.breakdown.kills).toBe(300);
    expect(xp1.breakdown.win).toBeGreaterThan(0);
    expect(xp1.breakdown.completion).toBeGreaterThan(0);
    expect(computeXp(res, 2, false).breakdown.completion).toBeUndefined();
    expect(computeXp({ ...res, ranked: false }, 1, true).total).toBe(0);
    const huge = { ...res, stats: { 1: { ...res.stats[1]!, kills: 1e9, medals: [] } } };
    expect(computeXp(huge, 1, true).total).toBeLessThanOrEqual(25_000);
  });
});
