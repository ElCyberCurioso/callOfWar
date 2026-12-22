import { describe, expect, it } from 'vitest';
import { PF } from '@zf/shared/types/game';
import { landVolume, MoveSound, newMoveSoundState, QUIET_VOLUME, stepMoveSounds } from './moveSounds';

const DT = 16;
/** Reproduce una secuencia de [marcas, velY, frames] y devuelve los sonidos con su volumen. */
function play(seq: Array<[number, number | ((i: number) => number), number]>): Array<[MoveSound, number]> {
  const s = newMoveSoundState();
  const out: Array<[MoveSound, number]> = [];
  let now = 1000;
  for (const [flags, vy, n] of seq) {
    for (let i = 0; i < n; i++) {
      const snd = stepMoveSounds(s, flags, typeof vy === 'number' ? vy : vy(i), now);
      if (snd !== MoveSound.None) out.push([snd, s.volume]);
      now += DT;
    }
  }
  return out;
}
/** Salto normal: sube a 6,3 m/s con gravedad 20. */
const arc = (i: number): number => 6.3 - 20 * (i * DT) / 1000;

describe('remote movement sounds', () => {
  it('jump, landing and slide sound once each', () => {
    expect(play([[0, 0, 5], [PF.AIR, arc, 38], [0, 0, 5], [PF.SLIDE, 0, 20], [0, 0, 5]]).map((x) => x[0]))
      .toEqual([MoveSound.Jump, MoveSound.LandSoft, MoveSound.Slide]);
  });
  it('a long fall lands hard and nobody jumped', () => {
    expect(play([[0, 0, 5], [PF.AIR, (i) => -0.32 * i, 40], [0, 0, 5]]).map((x) => x[0])).toEqual([MoveSound.LandHard]);
  });
  it('kerbs and stairs are silent', () => {
    expect(play([[0, 0, 5], [PF.AIR, -1, 4], [0, 0, 3], [PF.AIR, -1, 4], [0, 0, 3]])).toEqual([]);
  });
  it('someone first seen in mid-jump does not play the jump, but does land', () => {
    expect(play([[PF.AIR, arc, 38], [0, 0, 3]]).map((x) => x[0])).toEqual([MoveSound.LandSoft]);
  });
  it('the stealth mark lowers all of them, including a landing where it is no longer sent', () => {
    const q = PF.QUIET;
    const r = play([[0, 0, 5], [PF.AIR | q, arc, 38], [0, 0, 5], [PF.SLIDE | q, 0, 20], [0, 0, 5], [PF.SLIDE, 0, 5]]);
    expect(r.map((x) => x[1])).toEqual([QUIET_VOLUME, QUIET_VOLUME, QUIET_VOLUME, 1]);
    expect(QUIET_VOLUME).toBeLessThan(0.5);
  });
  it('landing volume grows with the fall and saturates', () => {
    expect(landVolume(3)).toBeLessThan(landVolume(6));
    expect(landVolume(50)).toBe(1);
  });
});
