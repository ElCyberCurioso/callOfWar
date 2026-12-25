/**
 * Phase of the player's own steps, shared by the weapon bob and the head bob: whole numbers are heel strikes (even =
 * left foot). It advances with the distance covered, at the step length of the simulation, and each footstep the
 * simulation reports pulls it onto the beat, so the weapon drops when the boot is heard.
 */
import { defaultMoveParams, stepLength } from '@zf/shared/sim/movement';

const BASE = defaultMoveParams().footstepStride;

export class StepClock {
  /** Steps taken, 0..2 (two steps = one cycle). */
  phase = 0;
  private late = 0;

  /** The simulation has just put a foot down. */
  strike(): void {
    this.late = Math.round(this.phase) - this.phase;
  }

  update(dt: number, speed: number, sprinting: boolean, stance: 0 | 1 | 2): void {
    const fix = this.late * (1 - Math.exp(-18 * dt));
    this.late -= fix;
    this.phase = (this.phase + (speed * dt) / stepLength(BASE, sprinting, stance) + fix + 2) % 2;
  }
}
