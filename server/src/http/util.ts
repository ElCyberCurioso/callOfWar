/**
 * Utilidades HTTP comunes (Worker y Node usan la API estándar Fetch: Request/Response).
 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

const BASE_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { ...BASE_HEADERS, ...extra } });
}

export function errorResponse(status: number, code: string, message?: string): Response {
  return json({ error: code, message: message ?? code }, status);
}

/** Lista de orígenes permitidos a partir de "a,b,c". `*` solo si aparece explícitamente. */
export function parseOrigins(raw: string | undefined | null): string[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Comprueba el Origin. Sin cabecera Origin (clientes no-navegador: curl, pruebas de carga) se
 * permite: el CSRF solo es posible desde navegadores, que SIEMPRE la envían en peticiones cruzadas
 * y en WebSocket.
 */
export function originAllowed(origin: string | null, allowed: readonly string[]): boolean {
  if (origin === null || origin === '') return true;
  if (allowed.includes('*')) return true;
  return allowed.includes(origin.replace(/\/+$/, ''));
}

export function corsHeaders(origin: string | null, allowed: readonly string[]): Record<string, string> {
  if (!origin || !originAllowed(origin, allowed)) return { vary: 'Origin' };
  return {
    'access-control-allow-origin': allowed.includes('*') ? '*' : origin,
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

export function withHeaders(res: Response, headers: Record<string, string>): Response {
  // Las respuestas 101 (WebSocket) no se pueden reconstruir.
  if (res.status === 101) return res;
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(headers)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

/** Lee el cuerpo como texto con límite de tamaño (413 si se supera). */
export async function readText(req: Request, maxBytes: number): Promise<string> {
  const len = req.headers.get('content-length');
  if (len !== null && Number(len) > maxBytes) throw new HttpError(413, 'payload_too_large');
  const text = await req.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw new HttpError(413, 'payload_too_large');
  return text;
}

export async function readJson(req: Request, maxBytes: number): Promise<unknown> {
  const text = await readText(req, maxBytes);
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'bad_json');
  }
}

export function hex(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

/** SHA-256 hex con WebCrypto (disponible en Workers y en Node ≥ 20). */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return hex(digest);
}

export function cryptoRandomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

/** Clave opaca de IP para límites (no se guarda la IP en claro). */
export async function ipKey(ip: string, salt: string): Promise<string> {
  return (await sha256Hex(`zf-ip:${salt}:${ip}`)).slice(0, 24);
}

export function intParam(url: URL, name: string, def: number, min: number, max: number): number {
  const raw = url.searchParams.get(name);
  const n = raw === null ? def : Number.parseInt(raw, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

/** URL WebSocket pública para una sala a partir de la petición (o de una base configurada). */
export function wsUrlFor(req: Request, code: string, publicBase?: string | null): string {
  if (publicBase) return `${publicBase.replace(/\/+$/, '')}/ws/${code}`;
  const u = new URL(req.url);
  const proto = (req.headers.get('x-forwarded-proto') ?? u.protocol.replace(':', '')) === 'https' ? 'wss' : 'ws';
  return `${proto}://${u.host}/ws/${code}`;
}
