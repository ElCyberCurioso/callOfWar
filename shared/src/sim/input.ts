import { Btn } from '../constants/index';
import { wrapAngle } from './vec';

/**
 * Comando de entrada de un paso de simulación (SIM_DT).
 *  - fwd/str en [-1,1] (str positivo = derecha); |(fwd,str)| <= 1.
 *  - yaw/pitch en radianes (convención de types/math.ts).
 *  - btn = bitmask de Btn con el estado MANTENIDO (no flancos); los flancos se derivan de prevBtn.
 *  - rt = tiempo de servidor (ms) al que el cliente renderizaba a las entidades remotas (lag-comp).
 */
export interface InputCmd {
  seq: number;
  fwd: number;
  str: number;
  yaw: number;
  pitch: number;
  btn: number;
  rt: number;
}

/** Pitch máximo (±89°) en radianes. */
export const MAX_PITCH_RAD = (89 * Math.PI) / 180;

/** Máscara con todos los bits de botón conocidos. */
export const BTN_ALL_MASK: number = Object.values(Btn).reduce((acc, b) => acc | b, 0);

const MAX_SEQ = 0xffffffff;

export function createInputCmd(init?: Partial<InputCmd>): InputCmd {
  return {
    seq: init?.seq ?? 0,
    fwd: init?.fwd ?? 0,
    str: init?.str ?? 0,
    yaw: init?.yaw ?? 0,
    pitch: init?.pitch ?? 0,
    btn: init?.btn ?? 0,
    rt: init?.rt ?? 0,
  };
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * Valida y normaliza un comando (el servidor lo llama con cada input recibido).
 * Acepta datos no fiables (campos ausentes, NaN, tipos erróneos). Escribe en `out` (nuevo por defecto)
 * y lo devuelve; `out` puede ser el mismo objeto de entrada.
 */
export function sanitizeInput(
  cmd: Readonly<Partial<Record<keyof InputCmd, unknown>>>,
  out: InputCmd = createInputCmd(),
): InputCmd {
  const seqRaw = Math.floor(num(cmd.seq));
  const seq = seqRaw < 0 ? 0 : seqRaw > MAX_SEQ ? MAX_SEQ : seqRaw;

  let fwd = num(cmd.fwd);
  let str = num(cmd.str);
  fwd = fwd < -1 ? -1 : fwd > 1 ? 1 : fwd;
  str = str < -1 ? -1 : str > 1 ? 1 : str;
  const l2 = fwd * fwd + str * str;
  if (l2 > 1) {
    const inv = 1 / Math.sqrt(l2);
    fwd *= inv;
    str *= inv;
  }

  const yaw = wrapAngle(num(cmd.yaw));
  let pitch = num(cmd.pitch);
  pitch = pitch < -MAX_PITCH_RAD ? -MAX_PITCH_RAD : pitch > MAX_PITCH_RAD ? MAX_PITCH_RAD : pitch;

  const btnRaw = num(cmd.btn);
  const btn = (btnRaw >>> 0) & BTN_ALL_MASK;

  const rtRaw = num(cmd.rt);
  const rt = rtRaw < 0 ? 0 : rtRaw;

  out.seq = seq;
  out.fwd = fwd;
  out.str = str;
  out.yaw = yaw;
  out.pitch = pitch;
  out.btn = btn;
  out.rt = rt;
  return out;
}

/** ¿Está mantenido alguno de los bits de `mask`? */
export function isDown(btn: number, mask: number): boolean {
  return (btn & mask) !== 0;
}

/** Flanco de subida (pulsado este paso). */
export function pressed(btn: number, prevBtn: number, mask: number): boolean {
  return (btn & ~prevBtn & mask) !== 0;
}

/** Flanco de bajada (soltado este paso). */
export function released(btn: number, prevBtn: number, mask: number): boolean {
  return (~btn & prevBtn & mask) !== 0;
}
