/**
 * Killcam: a ring of ~15 Hz frames with every player's public pose over the last ~5 s. On death the victim
 * receives ONLY the killer's and the victim's tracks plus the killer's shots (no other positions → no leak).
 */
import type { Vec3 } from '../types/math';
import type { KillcamData, KillcamFrame } from '../types/game';
import type { Stance } from '../sim/movement';
import { heldSlot } from '../sim/weapon';
import { GAME_TUNING } from './tuning';
import type { Game, SimPlayer } from './state';
import { dist3, roundV } from './util';

interface PoseRec {
  id: number;
  pos: Vec3;
  yaw: number;
  pitch: number;
  stance: Stance;
  flags: number;
  weaponId: string;
}

interface FrameRec {
  t: number;
  poses: PoseRec[];
}

export interface KillcamBuffer {
  frames: FrameRec[];
  nextAt: number;
}

export function createKillcamBuffer(): KillcamBuffer {
  return { frames: [], nextAt: 0 };
}

/** Record a frame if due. `flagsOf` gives the public flags of a player. */
export function recordKillcamFrame(g: Game, flagsOf: (p: SimPlayer) => number): void {
  const kb = g.killcam;
  if (g.time < kb.nextAt) return;
  kb.nextAt = g.time + 1000 / GAME_TUNING.killcamHz;
  const poses: PoseRec[] = [];
  for (const p of g.list) {
    if (!p.alive) continue;
    const m = p.move;
    poses.push({
      id: p.id,
      pos: roundV(m.pos),
      yaw: m.yaw,
      pitch: m.pitch,
      stance: m.stance,
      flags: flagsOf(p),
      weaponId: p.lo.weaponIds[heldSlot(p.weapon)],
    });
  }
  kb.frames.push({ t: g.time, poses });
  while (kb.frames.length > GAME_TUNING.killcamFramesMax) kb.frames.shift();
}

export interface KillcamExtra {
  cause: string;
  headshot: boolean;
  hits: number;
  victimPos: Vec3;
}

/** Build the killcam payload (killer + victim tracks only). */
export function buildKillcam(g: Game, killer: SimPlayer, victim: SimPlayer, x: KillcamExtra): KillcamData {
  const from = g.time - GAME_TUNING.killcamWindowMs;
  const frames: KillcamFrame[] = [];
  for (const f of g.killcam.frames) {
    if (f.t < from) continue;
    let k: PoseRec | undefined;
    let vi: PoseRec | undefined;
    for (const pr of f.poses) {
      if (pr.id === killer.id) k = pr;
      else if (pr.id === victim.id) vi = pr;
    }
    if (!k || !vi) continue;
    frames.push({
      t: f.t,
      killer: { pos: k.pos, yaw: k.yaw, pitch: k.pitch, stance: k.stance, flags: k.flags, weaponId: k.weaponId },
      victim: { pos: vi.pos, yaw: vi.yaw, pitch: vi.pitch, stance: vi.stance, flags: vi.flags },
    });
  }
  // Final frame at the moment of death.
  frames.push({
    t: g.time,
    killer: {
      pos: roundV(killer.move.pos),
      yaw: killer.move.yaw,
      pitch: killer.move.pitch,
      stance: killer.move.stance,
      flags: 0,
      weaponId: killer.lo.weaponIds[killer.weapon.active],
    },
    victim: { pos: roundV(x.victimPos), yaw: victim.move.yaw, pitch: victim.move.pitch, stance: victim.move.stance, flags: 0 },
  });
  const shots: KillcamData['shots'] = [];
  for (const s of g.shots) {
    if (s.shooter !== killer.id || s.t < from) continue;
    shots.push({ t: s.t, origin: roundV(s.origin), end: roundV(s.end) });
  }
  const wslot = killer.weapon.active;
  return {
    killerId: killer.id,
    victimId: victim.id,
    killerName: killer.name,
    victimName: victim.name,
    weaponId: x.cause,
    attachments: x.cause === killer.lo.weaponIds[wslot] ? [...killer.lo.weaponLoadouts[wslot].attachments] : [],
    distance: Math.round(dist3(killer.move.pos, x.victimPos) * 10) / 10,
    hits: x.hits,
    killerHpLeft: Math.max(0, Math.round(killer.hp)),
    headshot: x.headshot,
    frames,
    shots,
  };
}

/** Prune old shot records (kept for killcams). */
export function pruneShots(g: Game): void {
  const from = g.time - GAME_TUNING.killcamWindowMs - 500;
  let i = 0;
  while (i < g.shots.length && (g.shots[i] as { t: number }).t < from) i++;
  if (i > 0) g.shots.splice(0, i);
}
