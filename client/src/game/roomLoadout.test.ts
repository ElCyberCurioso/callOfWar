import { afterEach, describe, expect, it } from 'vitest';
import type { ClassLoadout } from '@zf/shared/types/content';
import type { JoinRequest, LobbyState } from '@zf/shared/protocol/lobby';
import type { RoomSession } from '../core/services';
import { activeClass, setCustomClass, setRoomUnlockRule, updatePrefs } from '../core/state';
import { withRoomLoadout } from './roomLoadout';

/** Clase con cosas de nivel alto: un perfil nuevo no las tiene. */
const HIGH: ClassLoadout = {
  id: 'custom_1', name: 'Alta', primary: { weaponId: 'wraith_5', attachments: [], camo: 'matte_black' },
  secondary: { weaponId: 'sparrow_p9', attachments: [], camo: 'matte_black' }, lethal: 'frag', tactical: 'smoke',
  perks: [null, null, 'static'], ability: null, streaks: [null, null, null],
};

function fakeRoom(unlockAll: boolean) {
  const cbs = new Map<string, Array<(v: unknown) => void>>();
  const sent: ClassLoadout[] = [];
  const lobby = { phase: 'lobby', settings: { rules: { unlockAll } } } as unknown as LobbyState;
  const s = {
    lobby, setLoadout: (l: ClassLoadout) => { sent.push(l); },
    on: (e: string, cb: (v: unknown) => void) => { cbs.set(e, [...(cbs.get(e) ?? []), cb]); return () => cbs.set(e, (cbs.get(e) ?? []).filter((x) => x !== cb)); },
  } as unknown as RoomSession;
  const emit = (e: string, v: unknown): void => { for (const cb of [...(cbs.get(e) ?? [])]) cb(v); };
  const rule = (v: boolean, phase = 'lobby'): void => { lobby.settings.rules.unlockAll = v; (lobby as { phase: string }).phase = phase; emit('lobby', lobby); };
  return { s, sent, emit, rule };
}
const JOIN = { name: 'x' } as unknown as JoinRequest;

describe('class sent to a room follows its unlock rule', () => {
  afterEach(() => { setRoomUnlockRule(null); setCustomClass(0, null); updatePrefs({ activeClass: 'default_assault' }); });
  const choose = (): void => { setCustomClass(0, HIGH); updatePrefs({ activeClass: 'custom_1' }); };

  it('outside rooms the profile unlocks apply; "everything unlocked" keeps the class', () => {
    choose();
    expect(activeClass().perks[2]).toBeNull();
    expect(activeClass().primary.weaponId).not.toBe('wraith_5');
    expect(activeClass(true)).toEqual(HIGH);
  });

  it('sends the raw class at hello and then the one the room accepts, following rule changes', async () => {
    choose();
    const r = fakeRoom(true);
    let hello: JoinRequest | null = null;
    await withRoomLoadout({ connect: async (_c, j) => { hello = j; return r.s; } }).connect('ABC', JOIN);
    expect(hello!.loadout).toEqual(HIGH);
    expect(r.sent.map((l) => l.perks[2])).toEqual(['static']);
    expect(activeClass().perks[2]).toBe('static'); // selector de la sala
    r.rule(false);
    expect(r.sent.map((l) => l.perks[2])).toEqual(['static', null]);
    expect(activeClass().perks[2]).toBeNull();
    r.rule(true, 'playing'); // en juego no se toca
    expect(r.sent.length).toBe(2);
    r.rule(true);
    expect(r.sent.length).toBe(3);
    r.emit('closed', {});
    expect(activeClass().perks[2]).toBeNull();
  });
});
