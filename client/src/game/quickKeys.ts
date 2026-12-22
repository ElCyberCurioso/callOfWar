/** Tecla pulsada con la rueda de mensajes rápidos abierta: índice del mensaje, 'close' o null (no es suya). */
export function wheelKey(code: string, count: number, toggleCode: string): number | 'close' | null {
  if (code === 'Escape' || code === toggleCode) return 'close';
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(code);
  if (!m) return null;
  const i = Number(m[1]) - 1;
  return i < count ? i : null;
}
