import { describe, expect, it } from 'vitest';
import { minimapMatrix } from './minimapView';

const SIZE = 180;
/** Norte arriba, este a la derecha, 5 px por metro (como `render/minimap.ts`). */
const toImage = (x: number, z: number): { u: number; v: number } => ({ u: (x + 50) * 5, v: (50 - z) * 5 });

function onScreen(me: { x: number; z: number }, p: { x: number; z: number }, yaw: number, rotating: boolean): { x: number; y: number } {
  const o = toImage(me.x, me.z);
  const q = toImage(p.x, p.z);
  const [a, b, c, d, e, f] = minimapMatrix(o.u, o.v, yaw, rotating, 1.1, SIZE);
  return { x: a * q.u + c * q.v + e - SIZE / 2, y: b * q.u + d * q.v + f - SIZE / 2 };
}

describe('vista del minimapa', () => {
  const me = { x: 12, z: -7 };

  it.each([0, 45, 90, 135, 180, 225, 270, 315, -90, 450])('con rumbo %i°, lo de delante sale arriba y lo de la derecha, a la derecha', (deg) => {
    const yaw = (deg * Math.PI) / 180;
    const ahead = onScreen(me, { x: me.x + Math.sin(yaw) * 10, z: me.z + Math.cos(yaw) * 10 }, yaw, true);
    expect(ahead.x).toBeCloseTo(0, 6);
    expect(ahead.y).toBeCloseTo(-55, 6);
    const right = onScreen(me, { x: me.x + Math.cos(yaw) * 10, z: me.z - Math.sin(yaw) * 10 }, yaw, true);
    expect(right.x).toBeCloseTo(55, 6);
    expect(right.y).toBeCloseTo(0, 6);
  });

  it('el jugador está siempre en el centro', () => {
    const p = onScreen(me, me, 2.1, true);
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.y).toBeCloseTo(0, 6);
  });

  it('sin giro, el norte queda arriba', () => {
    const p = onScreen(me, { x: me.x, z: me.z + 10 }, 2.1, false);
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.y).toBeCloseTo(-55, 6);
  });
});
