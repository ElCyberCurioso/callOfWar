import { describe, expect, it, vi } from 'vitest';
import { Btn } from '@zf/shared/constants/index';
import { DEFAULT_BINDINGS } from '../settings/model';
import { InputMapper, lookDelta, type InputPrefs, type StepInput } from './input';

const prefs = (p: Partial<InputPrefs> = {}): InputPrefs => ({ bindings: { ...DEFAULT_BINDINGS }, adsMode: 'hold', crouchMode: 'hold', autoSprint: false, ...p });
const S = (m: InputMapper): StepInput => m.sample({ fwd: 0, str: 0, btn: 0 });

describe('InputMapper', () => {
  it('maps movement keys and normalizes diagonals', () => {
    const m = new InputMapper(prefs());
    m.keyDown('KeyW');
    expect(S(m)).toMatchObject({ fwd: 1, str: 0 });
    m.keyDown('KeyD');
    const d = S(m);
    expect(Math.hypot(d.fwd, d.str)).toBeCloseTo(1, 6);
    m.keyDown('KeyS');
    expect(S(m).fwd).toBe(0);
  });

  it('keeps a tap shorter than one step for exactly one step', () => {
    const m = new InputMapper(prefs());
    m.keyDown('KeyR'); m.keyUp('KeyR');
    expect(S(m).btn & Btn.RELOAD).toBeTruthy();
    expect(S(m).btn & Btn.RELOAD).toBe(0);
    m.keyDown('Mouse0'); m.keyUp('Mouse0');
    expect(S(m).btn & Btn.FIRE).toBeTruthy();
    expect(S(m).btn & Btn.FIRE).toBe(0);
  });

  it('ADS and crouch: hold vs toggle', () => {
    const h = new InputMapper(prefs());
    h.keyDown('Mouse2'); expect(S(h).btn & Btn.ADS).toBeTruthy();
    h.keyUp('Mouse2'); expect(S(h).btn & Btn.ADS).toBe(0);
    const g = new InputMapper(prefs({ adsMode: 'toggle', crouchMode: 'toggle' }));
    g.keyDown('Mouse2'); g.keyUp('Mouse2');
    expect(S(g).btn & Btn.ADS).toBeTruthy();
    expect(S(g).btn & Btn.ADS).toBeTruthy();
    g.keyDown('Mouse2'); g.keyUp('Mouse2');
    expect(S(g).btn & Btn.ADS).toBe(0);
    g.keyDown('ControlLeft'); g.keyUp('ControlLeft');
    expect(S(g).btn & Btn.CROUCH).toBeTruthy();
    g.keyDown('ControlLeft'); g.keyUp('ControlLeft');
    expect(S(g).btn & Btn.CROUCH).toBe(0);
  });

  it('prone toggles and is cancelled by jump, sprint and crouch', () => {
    for (const code of ['Space', 'ShiftLeft', 'ControlLeft']) {
      const m = new InputMapper(prefs());
      m.keyDown('KeyZ'); m.keyUp('KeyZ');
      expect(S(m).btn & Btn.PRONE).toBeTruthy();
      m.keyDown(code);
      expect(S(m).btn & Btn.PRONE).toBe(0);
    }
  });

  it('auto-sprint only when moving forward', () => {
    const m = new InputMapper(prefs({ autoSprint: true }));
    expect(S(m).btn & Btn.SPRINT).toBe(0);
    m.keyDown('KeyW'); expect(S(m).btn & Btn.SPRINT).toBeTruthy();
    m.keyDown('KeyS'); expect(S(m).btn & Btn.SPRINT).toBe(0);
  });

  it('emits UI actions once per press and never as sim buttons', () => {
    const m = new InputMapper(prefs());
    const cb = vi.fn();
    m.onUiAction = cb;
    m.keyDown('Digit3'); m.keyDown('Digit3');
    expect(cb.mock.calls).toEqual([['streak1', true]]);
    m.keyUp('Digit3');
    expect(cb).toHaveBeenLastCalledWith('streak1', false);
    expect(S(m).btn).toBe(0);
  });

  it('releaseAll clears held keys and notifies held UI actions', () => {
    const m = new InputMapper(prefs());
    const cb = vi.fn();
    m.onUiAction = cb;
    m.keyDown('KeyW'); m.keyDown('Tab');
    m.releaseAll();
    expect(cb).toHaveBeenLastCalledWith('scoreboard', false);
    expect(S(m)).toEqual({ fwd: 0, str: 0, btn: 0 });
  });

  it('honours rebinding', () => {
    const m = new InputMapper(prefs({ bindings: { ...DEFAULT_BINDINGS, forward: 'ArrowUp' } }));
    m.keyDown('KeyW'); expect(S(m).fwd).toBe(0);
    m.keyDown('ArrowUp'); expect(S(m).fwd).toBe(1);
  });

  it('wheel produces one SWITCH edge', () => {
    const m = new InputMapper(prefs());
    m.wheel();
    const b = [S(m).btn, S(m).btn, S(m).btn, S(m).btn].map((x) => (x & Btn.SWITCH ? 1 : 0));
    let edges = 0;
    for (let i = 0; i < b.length; i++) if (b[i] && !(b[i - 1] ?? 0)) edges++;
    expect(edges).toBe(1);
    expect(b[3]).toBe(0);
  });
});

describe('lookDelta', () => {
  const o = { yaw: 0, pitch: 0 };
  it('scales with sensitivity, ADS multiplier and zoom; inverts Y', () => {
    const s = { sensitivity: 1, adsSensitivityMult: 0.8, invertY: false };
    lookDelta(100, 50, s, 0, 0.5, o);
    const hipYaw = o.yaw, hipPitch = o.pitch;
    expect(hipYaw).toBeGreaterThan(0);
    expect(hipPitch).toBeLessThan(0);
    lookDelta(100, 50, s, 1, 0.5, o);
    expect(o.yaw / hipYaw).toBeCloseTo(0.4, 6);
    lookDelta(100, 50, { ...s, invertY: true }, 0, 1, o);
    expect(o.pitch).toBeCloseTo(-hipPitch, 9);
    lookDelta(100, 0, { ...s, sensitivity: 2 }, 0, 1, o);
    expect(o.yaw / hipYaw).toBeCloseTo(2, 6);
  });
});
