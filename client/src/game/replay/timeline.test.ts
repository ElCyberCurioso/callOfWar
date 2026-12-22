/** Línea de tiempo de repeticiones: interpolación, huecos, disparos y duración frente a la reaparición. */
import { describe, expect, it } from 'vitest';
import { GAME_TUNING } from '@zf/shared/game/tuning';
import type { KillcamData, KillcamFrame } from '@zf/shared/types/game';
import { KILLCAM_DELAY_MS, MIN_CLIP_MS, ReplayTimeline, isReplayable, isSkipPress, killcamLength, newReplayPose, segmentStart } from './timeline';

function frame(t: number, kx: number, yaw = 0, vx = 10, flags = 1, stance: 0 | 1 | 2 = 0): KillcamFrame {
  return {
    t,
    killer: { pos: { x: kx, y: 0, z: 0 }, yaw, pitch: 0.1, stance, flags, weaponId: 'ax14' },
    victim: { pos: { x: vx, y: 0, z: 5 }, yaw: Math.PI, pitch: 0, stance: 0, flags },
  };
}

function data(frames: KillcamFrame[], shots: KillcamData['shots'] = []): KillcamData {
  return { killerId: 2, victimId: 1, killerName: 'K', victimName: 'V', weaponId: 'ax14', attachments: [], distance: 10, hits: 3, killerHpLeft: 80, headshot: false, frames, shots };
}

describe('skipping the best play', () => {
  it('ignores a key held or mashed as the match ends, accepts a deliberate press', () => {
    expect(isSkipPress({ code: 'Space', repeat: true }, 3000)).toBe(false);
    expect(isSkipPress({ code: 'Space', repeat: false }, 100)).toBe(false);
    expect(isSkipPress({ code: 'Space', repeat: false }, 1500)).toBe(true);
    expect(isSkipPress({ code: 'KeyW', repeat: false }, 1500)).toBe(false);
  });
});

describe('replay timeline', () => {
  it('interpolates positions, wraps yaw the short way and holds after the kill', () => {
    const d = data([frame(1000, 0, 3.0), frame(1100, 1, -3.0), frame(1200, 2, -3.0, 10, 0)]);
    const tl = new ReplayTimeline(d, { leadMs: 5000, holdMs: 500 });
    expect(tl.startAt).toBe(1000);
    expect(tl.killAt).toBe(1200);
    expect(tl.endAt).toBe(1700);
    const k = newReplayPose(), v = newReplayPose();
    tl.sample(1050, k, v);
    expect(k.pos.x).toBeCloseTo(0.5);
    expect(k.vel.x).toBeCloseTo(10);
    // 3.0 → −3.0 cruza ±π: a mitad de camino está en π, no en 0
    expect(Math.abs(Math.abs(k.yaw) - Math.PI)).toBeLessThan(0.01);
    expect(k.flags).toBe(1);
    tl.sample(1600, k, v);
    expect(k.pos.x).toBeCloseTo(2);
    expect(k.vel.x).toBe(0);
    tl.sample(1000, k, v);
    expect(k.pos.x).toBeCloseTo(0);
  });

  it('starts after the last gap (a respawn inside the window)', () => {
    const frames = [frame(0, -50), frame(66, -49), frame(2000, 0), frame(2066, 1), frame(2133, 2), frame(2400, 3)];
    expect(segmentStart(frames)).toBe(2);
    const tl = new ReplayTimeline(data(frames), { leadMs: 5000, holdMs: 0 });
    expect(tl.startAt).toBe(2000);
    const k = newReplayPose(), v = newReplayPose();
    tl.sample(0, k, v);
    expect(k.pos.x).toBeCloseTo(0);
  });

  it('respects the lead length and only replays shots inside the clip, once each', () => {
    const frames = Array.from({ length: 76 }, (_, i) => frame(i * 66, i));
    const o = { x: 0, y: 1, z: 0 };
    const shots = [{ t: 100, origin: o, end: { x: 1, y: 1, z: 1 } }, { t: 4900, origin: o, end: { x: 2, y: 1, z: 1 } }, { t: 4800, origin: o, end: { x: 3, y: 1, z: 1 } }];
    const tl = new ReplayTimeline(data(frames, shots), { leadMs: 1000, holdMs: 200 });
    expect(tl.startAt).toBe(tl.killAt - 1000);
    expect(tl.nextShot(tl.startAt)).toBeNull();
    const seen: number[] = [];
    for (let s = tl.nextShot(tl.endAt); s; s = tl.nextShot(tl.endAt)) seen.push(s.t);
    expect(seen).toEqual([4800, 4900]);
    tl.rewind();
    expect(tl.nextShot(tl.endAt)?.t).toBe(4800);
  });

  it('smooths eye height between stances', () => {
    const tl = new ReplayTimeline(data([frame(0, 0, 0, 10, 1, 0), frame(100, 0, 0, 10, 1, 1), frame(400, 0, 0, 10, 0, 1)]), { leadMs: 5000, holdMs: 0 });
    const k = newReplayPose(), v = newReplayPose();
    tl.sample(0, k, v);
    const stand = k.eyeH;
    tl.sample(50, k, v);
    const mid = k.eyeH;
    tl.sample(100, k, v);
    expect(stand).toBeCloseTo(1.62, 2);
    expect(k.eyeH).toBeCloseTo(1.05, 2);
    expect(mid).toBeLessThan(stand);
    expect(mid).toBeGreaterThan(k.eyeH);
  });

  it('rejects clips that are too short or malformed', () => {
    expect(isReplayable(null)).toBe(false);
    expect(isReplayable(data([frame(0, 0)]))).toBe(false);
    expect(isReplayable(data([frame(0, 0), frame(MIN_CLIP_MS - 1, 1)]))).toBe(false);
    expect(isReplayable(data([frame(0, 0), frame(5000, 1), frame(5000 + MIN_CLIP_MS - 50, 2)]))).toBe(false);
    expect(isReplayable(data([frame(0, 0), frame(200, 1), frame(300, 2)]))).toBe(true);
  });

  it('a killcam always ends before the automatic respawn', () => {
    for (const delay of [0, 1000, 3000, 5000, 10_000]) {
      const len = killcamLength(delay, true);
      expect(len.leadMs).toBeGreaterThan(0);
      expect(len.holdMs).toBeGreaterThan(0);
      expect(KILLCAM_DELAY_MS + len.leadMs + len.holdMs).toBeLessThan(delay + GAME_TUNING.autoRespawnExtraMs);
      expect(len.leadMs).toBeLessThanOrEqual(GAME_TUNING.killcamWindowMs);
    }
    expect(killcamLength(0, false).leadMs).toBe(GAME_TUNING.killcamWindowMs);
  });
});
