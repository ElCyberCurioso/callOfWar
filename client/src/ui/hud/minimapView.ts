/** Matriz de canvas (a, b, c, d, e, f) que pasa de píxel de la imagen base a píxel del minimapa. */
export type Matrix2D = [number, number, number, number, number, number];

/**
 * Vista del minimapa: el jugador (`meU`, `meV`) queda en el centro.
 * La imagen base tiene el norte arriba y `yaw` crece hacia la derecha (0 = norte), así que para que
 * «delante» quede arriba el mapa gira al revés que el jugador.
 */
export function minimapMatrix(meU: number, meV: number, yaw: number, rotating: boolean, scale: number, size: number): Matrix2D {
  const ang = rotating ? -yaw : 0;
  const c = Math.cos(ang) * scale;
  const s = Math.sin(ang) * scale;
  return [c, s, -s, c, size / 2 - (c * meU - s * meV), size / 2 - (s * meU + c * meV)];
}
