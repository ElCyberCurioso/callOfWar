import { describe, expect, it } from 'vitest';
import { MAX_CHAT_LEN, MAX_MESSAGE_BYTES, MAX_NAME_LEN, PROTOCOL_VERSION } from '../constants/index';
import { DEFAULT_CLASSES } from '../content/classes';
import { DEFAULT_COSMETICS } from '../content/cosmetics';
import { ClockSync } from './clock';
import { isValidRoomCode, nameKey, normalizeRoomCode, sanitizeChat, sanitizeName } from './sanitize';
import { parseC2S, parseC2SDetailed } from './validate';

const hello = (over: Record<string, unknown> = {}) => ({
  t: 'hello',
  v: PROTOCOL_VERSION,
  name: 'Alpha',
  level: 5,
  prestige: 0,
  cosmetics: DEFAULT_COSMETICS,
  loadout: DEFAULT_CLASSES[0],
  ...over,
});
const cmd = (over: Record<string, unknown> = {}) => ({ seq: 1, fwd: 1, str: 0, yaw: 0.5, pitch: 0, btn: 0, rt: 1000, ...over });
const j = (v: unknown) => JSON.stringify(v);

describe('parseC2S', () => {
  it('accepts every well-formed message type', () => {
    const ok: unknown[] = [
      hello(),
      hello({ password: 'pw', reconnectToken: 'a'.repeat(32), adminToken: 'b'.repeat(32), profileId: 'p'.repeat(16), profileToken: 'c'.repeat(32), weaponLevels: { ax14: 3 } }),
      { t: 'ping', c: 123.5 },
      { t: 'ping', c: 1, rtt: 40 },
      { t: 'in', cmds: [cmd(), cmd({ seq: 2 })] },
      { t: 'chat', ch: 'all', text: 'hola' },
      { t: 'chat', ch: 'team', text: 'x' },
      { t: 'quick', msg: 3 },
      { t: 'marker', pos: { x: 1, y: 2, z: 3 }, kind: 'enemy' },
      { t: 'ready', ready: true },
      { t: 'team', team: 1 },
      { t: 'team', team: 9 },
      { t: 'loadout', loadout: DEFAULT_CLASSES[1] },
      { t: 'cosmetics', cosmetics: { ...DEFAULT_COSMETICS, uniformColor: '#112233' } },
      { t: 'host', action: { a: 'start' } },
      { t: 'host', action: { a: 'kick', id: 3 } },
      { t: 'host', action: { a: 'add_bot', team: 0, difficulty: 'expert' } },
      { t: 'host', action: { a: 'bot_difficulty', id: 'all', difficulty: 'recruit' } },
      { t: 'host', action: { a: 'password', password: null } },
      { t: 'host', action: { a: 'settings', settings: { mapId: 'foundry', modeId: 'dom', rules: { scoreLimit: 10, radar: false, allowedWeaponClasses: ['pistol'] }, mutators: ['low_gravity'] } } },
      { t: 'vote', choice: 2 },
      { t: 'act', action: { a: 'streak', slot: 1, target: { x: 0, y: 0, z: 0 } } },
      { t: 'act', action: { a: 'skip' } },
      { t: 'act', action: { a: 'spectate', target: null } },
      { t: 'spectate', target: 4 },
      { t: 'rtc', to: 2, data: '{"sdp":"x"}' },
      { t: 'resync' },
      { t: 'leave' },
    ];
    for (const m of ok) expect(parseC2S(j(m)), j(m).slice(0, 80)).not.toBeNull();
  });

  it('rejects malformed, unknown and out-of-range messages', () => {
    const bad: unknown[] = [
      null,
      [],
      { t: 'nope' },
      { t: 'ping' },
      { t: 'ping', c: '1' },
      { t: 'ping', c: 1, rtt: -5 },
      { t: 'in', cmds: [] },
      { t: 'in', cmds: new Array(9).fill(cmd()) },
      { t: 'in', cmds: [cmd({ fwd: null })] },
      { t: 'in', cmds: [cmd({ seq: -1 })] },
      { t: 'in', cmds: [cmd({ seq: 1.5 })] },
      { t: 'in', cmds: [cmd({ fwd: 5 })] },
      { t: 'in', cmds: [cmd({ btn: -1 })] },
      { t: 'in', cmds: [{ seq: 1 }] },
      { t: 'chat', ch: 'global', text: 'x' },
      { t: 'chat', ch: 'all', text: '' },
      { t: 'chat', ch: 'all', text: 'x'.repeat(2000) },
      { t: 'quick', msg: 64 },
      { t: 'marker', pos: { x: 1, y: 2 }, kind: 'enemy' },
      { t: 'marker', pos: { x: 1, y: 2, z: 3 }, kind: 'nuke' },
      { t: 'marker', pos: { x: 1e9, y: 2, z: 3 }, kind: 'enemy' },
      { t: 'ready', ready: 'yes' },
      { t: 'team', team: 5 },
      { t: 'loadout', loadout: { ...DEFAULT_CLASSES[0], perks: [null] } },
      { t: 'loadout', loadout: { ...DEFAULT_CLASSES[0], primary: { weaponId: 'AX14!', attachments: [], camo: 'x' } } },
      { t: 'cosmetics', cosmetics: { ...DEFAULT_COSMETICS, uniformColor: 'red' } },
      { t: 'cosmetics', cosmetics: { ...DEFAULT_COSMETICS, helmet: 'crown' } },
      { t: 'host', action: { a: 'explode' } },
      { t: 'host', action: { a: 'kick' } },
      { t: 'host', action: { a: 'add_bot', difficulty: 'god' } },
      { t: 'host', action: { a: 'password', password: 'x'.repeat(100) } },
      { t: 'host', action: { a: 'settings', settings: { modeId: 'battle_royale' } } },
      { t: 'host', action: { a: 'settings', settings: { rules: { scoreLimit: 'many' } } } },
      { t: 'host', action: { a: 'settings', settings: { rules: { notARule: 1 } } } },
      { t: 'host', action: { a: 'settings', settings: { rules: { botDifficulty: 'god' } } } },
      { t: 'host', action: { a: 'settings', settings: { evil: true } } },
      { t: 'vote', choice: -1 },
      { t: 'vote', choice: 100 },
      { t: 'act', action: { a: 'streak', slot: 3 } },
      { t: 'act', action: { a: 'teleport' } },
      { t: 'rtc', to: 2, data: 'x'.repeat(9000) },
      { t: 'rtc', to: -1, data: 'x' },
      hello({ v: 'x' }),
      hello({ level: 0 }),
      hello({ level: 999 }),
      hello({ name: 5 }),
      hello({ cosmetics: null }),
      hello({ reconnectToken: 'short' }),
      hello({ reconnectToken: 'has spaces and more than sixteen' }),
      hello({ weaponLevels: { ax14: 99 } }),
    ];
    for (const m of bad) expect(parseC2S(j(m)), j(m).slice(0, 100)).toBeNull();
  });

  it('rejects non-JSON, binary and oversized payloads before parsing', () => {
    expect(parseC2SDetailed('{not json')).toEqual({ error: 'not_json' });
    expect(parseC2SDetailed(new ArrayBuffer(4))).toEqual({ error: 'bad_shape' });
    const huge = j({ t: 'chat', ch: 'all', text: 'a'.repeat(MAX_MESSAGE_BYTES) });
    expect(parseC2SDetailed(huge)).toEqual({ error: 'too_large' });
    // multibyte: pocos caracteres pero muchos bytes
    const mb = j({ t: 'rtc', to: 1, data: '€'.repeat(6000) });
    expect(mb.length).toBeLessThan(MAX_MESSAGE_BYTES);
    expect(parseC2SDetailed(mb)).toEqual({ error: 'too_large' });
  });

  it('NaN/Infinity cannot sneak in (JSON null) and fields are rebuilt without extra keys', () => {
    expect(parseC2S('{"t":"ping","c":NaN}')).toBeNull();
    expect(parseC2S(j({ t: 'ping', c: Number.POSITIVE_INFINITY }))).toBeNull();
    const m = parseC2S('{"t":"ready","ready":true,"__proto__":{"polluted":1},"extra":2}');
    expect(m).toEqual({ t: 'ready', ready: true });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('normalizes inputs through sanitizeInput', () => {
    const m = parseC2S(j({ t: 'in', cmds: [cmd({ fwd: 1, str: 1, btn: 0x7fffffff, yaw: 7 })] }));
    expect(m?.t).toBe('in');
    if (m?.t !== 'in') return;
    const c = m.cmds[0]!;
    expect(Math.hypot(c.fwd, c.str)).toBeLessThanOrEqual(1.000001);
    expect(c.btn & ~0xffff).toBe(0);
    expect(Math.abs(c.yaw)).toBeLessThanOrEqual(Math.PI + 1e-9);
  });
});

describe('sanitize', () => {
  it('names: strips control/zero-width/bidi chars, collapses whitespace, enforces length', () => {
    expect(sanitizeName('  Al\u0000pha\u200B  ')).toBe('Al pha');
    expect(sanitizeName('a\u202Eb\u202Dc')).toBe('a b c');
    expect(sanitizeName('x')).toBeNull();
    expect(sanitizeName('   ')).toBeNull();
    expect(sanitizeName('!!!')).toBeNull();
    expect(sanitizeName(42)).toBeNull();
    expect([...(sanitizeName('N'.repeat(50)) ?? '')].length).toBe(MAX_NAME_LEN);
    expect(sanitizeName('<script>')).toBe('script');
    expect(sanitizeName('Ñandú Fénix')).toBe('Ñandú Fénix');
    expect(sanitizeName('ＦＵＬＬ')).toBe('FULL');
  });

  it('chat: strips invisibles, trims, limits length, rejects empty, tames zalgo', () => {
    expect(sanitizeChat('  hola \n\n mundo  ')).toBe('hola mundo');
    expect(sanitizeChat('\u200B\u200C\u2060')).toBeNull();
    expect(sanitizeChat('')).toBeNull();
    expect(sanitizeChat('x'.repeat(1000))!.length).toBe(MAX_CHAT_LEN);
    const zalgo = 'a' + '\u0301'.repeat(30);
    expect([...sanitizeChat(zalgo)!].length).toBeLessThanOrEqual(3);
    expect(sanitizeChat('<b>hi</b>')).toBe('<b>hi</b>'); // el cliente escapa al renderizar (textContent)
  });

  it('room codes', () => {
    expect(isValidRoomCode('ABC234')).toBe(true);
    expect(isValidRoomCode('ABC23')).toBe(false);
    expect(isValidRoomCode('ABC2O4')).toBe(false); // O no está en el alfabeto
    expect(isValidRoomCode('abc234')).toBe(false);
    expect(normalizeRoomCode(' abc-234 ')).toBe('ABC234');
    expect(normalizeRoomCode('nope')).toBeNull();
    expect(nameKey('Al Pha')).toBe(nameKey('alpha'));
  });
});

describe('ClockSync', () => {
  it('converges to the true offset under jittery, asymmetric delays', () => {
    const trueOffset = 12_345.6;
    const clock = new ClockSync({ slewMsPerSec: 0 });
    let t = 0;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 30; i++) {
      t += 1000;
      const up = 20 + rnd() * 30 + (i % 7 === 0 ? 200 : 0); // picos ocasionales
      const down = 20 + rnd() * 30;
      const serverAt = t + up + trueOffset;
      clock.addSample(t, serverAt, t + up + down);
    }
    expect(clock.ready).toBe(true);
    expect(Math.abs(clock.rawOffset - trueOffset)).toBeLessThan(15);
    expect(clock.rtt).toBeGreaterThan(40);
    expect(clock.rtt).toBeLessThan(110);
    expect(clock.jitter).toBeGreaterThan(0);
    expect(Math.abs(clock.serverNow(t) - (t + trueOffset))).toBeLessThan(15);
  });

  it('slews small corrections and snaps large ones; rejects invalid samples', () => {
    const clock = new ClockSync({ slewMsPerSec: 10, snapThresholdMs: 100 });
    clock.addSample(0, 1050, 100); // offset 1000
    expect(clock.offsetAt(100)).toBeCloseTo(1000);
    clock.addSample(1000, 2080, 1100);
    clock.addSample(2000, 3080, 2100); // mediana → ~1015..1030
    const before = clock.offsetAt(2100);
    expect(before).toBeLessThanOrEqual(clock.rawOffset + 1e-9);
    expect(clock.offsetAt(4100)).toBeGreaterThan(before - 1e-9);
    expect(clock.addSample(5000, 1, 4000)).toBeNull(); // rtt negativo
    expect(clock.addSample(Number.NaN, 1, 4000)).toBeNull();
    clock.addSample(6000, 6000 + 50 + 9000, 6100); // salto grande → snap
    clock.addSample(7000, 7000 + 50 + 9000, 7100);
    clock.addSample(8000, 8000 + 50 + 9000, 8100);
    expect(Math.abs(clock.offsetAt(8100) - 9000)).toBeLessThan(1);
  });
});
