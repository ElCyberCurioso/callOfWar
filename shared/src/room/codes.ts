/**
 * Generación de códigos de sala y tokens. La fuente de aleatoriedad se inyecta
 * (crypto.getRandomValues en navegador/Workers, node:crypto en Node).
 */
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../constants/index';

export type RandomBytes = (n: number) => Uint8Array;

/**
 * Elige `count` símbolos de `alphabet` sin sesgo (muestreo por rechazo sobre bytes).
 */
export function randomString(randomBytes: RandomBytes, alphabet: string, count: number): string {
  const n = alphabet.length;
  if (n < 2 || n > 256) throw new Error('alphabet size must be 2..256');
  const limit = 256 - (256 % n); // bytes >= limit se descartan
  let out = '';
  while (out.length < count) {
    const buf = randomBytes(Math.max(8, (count - out.length) * 2));
    for (let i = 0; i < buf.length && out.length < count; i++) {
      const b = buf[i]!;
      if (b < limit) out += alphabet[b % n];
    }
  }
  return out;
}

export function generateRoomCode(randomBytes: RandomBytes): string {
  return randomString(randomBytes, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH);
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function base64url(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64URL[(n >> 18) & 63]! + B64URL[(n >> 12) & 63]! + B64URL[(n >> 6) & 63]! + B64URL[n & 63]!;
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i]! << 16;
    out += B64URL[(n >> 18) & 63]! + B64URL[(n >> 12) & 63]!;
  } else if (rem === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64URL[(n >> 18) & 63]! + B64URL[(n >> 12) & 63]! + B64URL[(n >> 6) & 63]!;
  }
  return out;
}

/** Token opaco base64url (por defecto 24 bytes = 192 bits → 32 caracteres). */
export function generateToken(randomBytes: RandomBytes, bytes = 24): string {
  return base64url(randomBytes(bytes));
}

export function isTokenShaped(s: unknown, maxLen = 128): s is string {
  return typeof s === 'string' && s.length >= 16 && s.length <= maxLen && /^[A-Za-z0-9_-]+$/.test(s);
}

/** Semilla uint32 aleatoria. */
export function randomSeed(randomBytes: RandomBytes): number {
  const b = randomBytes(4);
  return ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0;
}

/** Comparación de cadenas en tiempo constante (para hashes hex de igual longitud). */
export function timingSafeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}
