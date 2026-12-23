import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputController, InputMapper } from './input';

/** Ventana y documento mínimos: el navegador fija `pointerLockElement` antes de emitir `pointerlockchange`. */
function setup() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown, exitPointerLock: () => undefined });
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  const canvas = { requestPointerLock: () => undefined } as unknown as HTMLCanvasElement;
  const keyDown = vi.fn(() => true);
  const mapper = { keyDown, keyUp: () => true, releaseAll: vi.fn(), wheel: () => undefined } as unknown as InputMapper;
  const onPauseRequest = vi.fn();
  const input = new InputController({ canvas, mapper, onPauseRequest });
  const press = (code: string): Event => {
    const e = Object.assign(new Event('keydown', { cancelable: true }), { code });
    win.dispatchEvent(e);
    return e;
  };
  return { doc, canvas, keyDown, onPauseRequest, input, press };
}

describe('captura del puntero', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('acepta teclas desde que el puntero está capturado, sin esperar a pointerlockchange', () => {
    const s = setup();
    expect(s.press('Tab').defaultPrevented).toBe(false); // sin captura, Tab es del navegador
    s.doc.pointerLockElement = s.canvas; // el evento llega en el fotograma siguiente
    expect(s.press('Tab').defaultPrevented).toBe(true);
    expect(s.keyDown).toHaveBeenCalledTimes(1);
  });

  it('perder la captura abre la pausa una sola vez, también si se perdió antes del aviso', () => {
    const s = setup();
    s.doc.pointerLockElement = s.canvas;
    s.press('Tab');
    s.doc.dispatchEvent(new Event('pointerlockchange'));
    expect(s.onPauseRequest).not.toHaveBeenCalled();
    s.doc.pointerLockElement = null;
    s.press('KeyW');
    s.doc.dispatchEvent(new Event('pointerlockchange'));
    expect(s.onPauseRequest).toHaveBeenCalledTimes(1);
  });

  it('capturar y perder el puntero entre dos avisos también abre la pausa, una sola vez', () => {
    const s = setup();
    s.input.lock();
    s.doc.pointerLockElement = s.canvas;
    s.doc.pointerLockElement = null; // Esc inmediato: el primer aviso llega cuando ya no hay captura
    s.doc.dispatchEvent(new Event('pointerlockchange'));
    s.doc.dispatchEvent(new Event('pointerlockchange'));
    expect(s.onPauseRequest).toHaveBeenCalledTimes(1);
  });

  it('volver a capturar mientras se suelta a propósito no abre la pausa', () => {
    const s = setup();
    s.input.lock();
    s.doc.pointerLockElement = s.canvas;
    s.doc.dispatchEvent(new Event('pointerlockchange'));
    s.input.unlock();
    s.doc.pointerLockElement = null;
    s.input.lock();
    s.doc.dispatchEvent(new Event('pointerlockchange'));
    s.doc.pointerLockElement = s.canvas;
    s.doc.dispatchEvent(new Event('pointerlockchange'));
    expect(s.onPauseRequest).not.toHaveBeenCalled();
    expect(s.input.isLocked).toBe(true);
  });

  it('soltar a propósito (rueda de mensajes) antes del aviso de captura no cuenta como perderla', () => {
    const s = setup();
    s.input.lock();
    s.doc.pointerLockElement = s.canvas;
    s.press('KeyB');
    s.input.unlock();
    s.doc.pointerLockElement = null;
    s.doc.dispatchEvent(new Event('pointerlockchange')); // aviso atrasado de la captura
    s.doc.dispatchEvent(new Event('pointerlockchange')); // aviso de la suelta
    expect(s.onPauseRequest).not.toHaveBeenCalled();
  });
});
