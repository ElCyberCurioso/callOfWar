/**
 * Can a killcam be played back? Shared by the simulation (which kill may become the best play) and the client
 * (whether to start a replay), so the server never picks a best play the client then refuses to show.
 */
import type { KillcamData, KillcamFrame } from '../types/game';

/** Longest gap between consecutive frames of one segment (a longer one = someone respawned in between). */
export const MAX_FRAME_GAP_MS = 400;
/** Shorter clips are not worth playing. */
export const MIN_CLIP_MS = 250;

/** Index of the first frame of the last gap-free segment. */
export function segmentStart(frames: readonly KillcamFrame[]): number {
  let i = frames.length - 1;
  while (i > 0) {
    const dt = (frames[i] as KillcamFrame).t - (frames[i - 1] as KillcamFrame).t;
    if (!(dt >= 0) || dt > MAX_FRAME_GAP_MS) break;
    i--;
  }
  return Math.max(0, i);
}

export function isReplayable(d: KillcamData | null | undefined): d is KillcamData {
  if (!d || !Array.isArray(d.frames) || d.frames.length < 2) return false;
  const last = d.frames[d.frames.length - 1] as KillcamFrame;
  return last.t - (d.frames[segmentStart(d.frames)] as KillcamFrame).t >= MIN_CLIP_MS;
}
