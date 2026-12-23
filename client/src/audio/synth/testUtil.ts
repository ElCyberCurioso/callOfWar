/** ¿Dos señales difieren en algo? (solo para tests) */
export function differs(a: Float32Array, b: Float32Array): boolean {
  return a.length !== b.length || a.some((x, i) => x !== b[i]);
}
