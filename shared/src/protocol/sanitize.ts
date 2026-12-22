/**
 * Saneamiento de texto controlado por el usuario (nombres, chat, códigos de sala).
 * Entorno-agnóstico: sin APIs de Node ni de Workers.
 */
import { MAX_CHAT_LEN, MAX_NAME_LEN, MIN_NAME_LEN, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../constants/index';

/**
 * Caracteres de control (C0/C1), invisibles de ancho cero, marcas de dirección bidi,
 * separadores de línea/párrafo, BOM, guion blando y rellenos invisibles (Hangul).
 */
// eslint-disable-next-line no-control-regex
const INVISIBLE_RE = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB]/gu;
/** Etiquetas Unicode (U+E0000..E007F) y selectores de variación suplementarios. */
const TAG_RE = /[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu;
/** Más de 2 marcas combinantes seguidas ("zalgo") → se recortan a 2. */
const COMBINING_RUN_RE = /(\p{M}{2})\p{M}+/gu;
const WHITESPACE_RE = /\s+/gu;
/** Caracteres permitidos en nombres: letras, números, marcas, espacio y puntuación segura. */
const NAME_DISALLOWED_RE = /[^\p{L}\p{N}\p{M} _\-.[\]()#*!?~+:'|]/gu;

function codePointLength(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

function truncateCodePoints(s: string, max: number): string {
  if (s.length <= max) return s; // cota rápida: length >= nº de code points
  let out = '';
  let n = 0;
  for (const ch of s) {
    if (n >= max) break;
    out += ch;
    n++;
  }
  return out;
}

/** Elimina invisibles/control, recorta zalgo y colapsa espacios. No recorta longitud. */
export function stripUnsafeText(raw: string): string {
  let s = raw;
  try {
    s = s.normalize('NFKC');
  } catch {
    /* cadenas mal formadas: se sigue con la original */
  }
  return s
    .replace(INVISIBLE_RE, ' ')
    .replace(TAG_RE, '')
    .replace(COMBINING_RUN_RE, '$1')
    .replace(WHITESPACE_RE, ' ')
    .trim();
}

/**
 * Nombre de jugador saneado o null si no es válido (vacío / demasiado corto).
 * Se trunca a MAX_NAME_LEN code points.
 */
export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const input = raw.length > MAX_NAME_LEN * 8 ? raw.slice(0, MAX_NAME_LEN * 8) : raw;
  let s = stripUnsafeText(input).replace(NAME_DISALLOWED_RE, '');
  s = s.replace(WHITESPACE_RE, ' ').trim();
  s = truncateCodePoints(s, MAX_NAME_LEN).trim();
  if (codePointLength(s) < MIN_NAME_LEN) return null;
  // Al menos una letra o número (evita nombres solo de puntuación).
  if (!/[\p{L}\p{N}]/u.test(s)) return null;
  return s;
}

/** Texto de chat saneado o null si queda vacío. */
export function sanitizeChat(raw: unknown, maxLen: number = MAX_CHAT_LEN): string | null {
  if (typeof raw !== 'string') return null;
  const input = raw.length > maxLen * 8 ? raw.slice(0, maxLen * 8) : raw;
  const s = truncateCodePoints(stripUnsafeText(input), maxLen).trim();
  return s.length > 0 ? s : null;
}

/** Nombre de sala (texto libre corto). */
export function sanitizeRoomName(raw: unknown, maxLen = 32): string | null {
  const s = sanitizeChat(raw, maxLen);
  return s && s.length >= 1 ? s : null;
}

const CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export function isValidRoomCode(code: unknown): code is string {
  return typeof code === 'string' && CODE_RE.test(code);
}

/** Normaliza lo que escribe un usuario (minúsculas, espacios, guiones) a un código canónico o null. */
export function normalizeRoomCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 32) return null;
  const c = input.toUpperCase().replace(/[\s-]/g, '');
  return isValidRoomCode(c) ? c : null;
}

/** Clave de comparación de nombres (deduplicación / baneos). */
export function nameKey(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
}
