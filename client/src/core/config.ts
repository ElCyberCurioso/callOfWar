/** Configuración de la aplicación (variables Vite). Sin URLs localhost salvo en desarrollo. */
import { isDesktopApp } from './desktop';

export interface AppConfig {
  apiUrl: string;
  wsUrl: string;
  version: string;
  base: string;
  /** Servidores ICE del chat de voz. Vacío = solo conexiones directas (misma red o IP pública). */
  iceServers: IceServer[];
}

export interface IceServer { urls: string | string[]; username?: string; credential?: string }

/** `stun:host:puerto,…` o un array JSON de RTCIceServer (TURN con credenciales). Lo no válido se ignora. */
export function parseIceServers(raw: string | undefined): IceServer[] {
  const s = (raw ?? '').trim();
  if (!s) return [];
  const okUrl = (u: unknown): u is string => typeof u === 'string' && /^(stuns?|turns?):\S+$/i.test(u);
  if (!s.startsWith('[')) return s.split(',').map((u) => u.trim()).filter(okUrl).map((urls) => ({ urls }));
  try {
    return (JSON.parse(s) as unknown[]).flatMap((x) => {
      const e = (x ?? {}) as { urls?: unknown; username?: unknown; credential?: unknown };
      const urls = (Array.isArray(e.urls) ? e.urls : [e.urls]).filter(okUrl);
      if (!urls.length) return [];
      return [{ urls, ...(typeof e.username === 'string' ? { username: e.username } : {}), ...(typeof e.credential === 'string' ? { credential: e.credential } : {}) }];
    });
  } catch { return []; }
}

export interface RawEnv {
  VITE_API_URL?: string;
  VITE_WS_URL?: string;
  VITE_GAME_VERSION?: string;
  BASE_URL?: string;
  VITE_ICE_SERVERS?: string;
}

/**
 * `import.meta.env.DEV` escrito tal cual: Vite lo sustituye por `false` al compilar y así ni la URL local ni el
 * código de desarrollo que depende de `isDev` llegan al build de producción.
 */
export const isDev: boolean = (import.meta as unknown as { env: { DEV: boolean } }).env.DEV;

export const DEV_API_FALLBACK = isDev ? 'http://localhost:8787' : '';

/** http→ws, https→wss. Devuelve '' si la entrada es vacía. */
export function deriveWsUrl(apiUrl: string): string {
  const u = apiUrl.trim().replace(/\/+$/, '');
  if (!u) return '';
  if (/^https:/i.test(u)) return u.replace(/^https:/i, 'wss:');
  if (/^http:/i.test(u)) return u.replace(/^http:/i, 'ws:');
  return u;
}

export function resolveConfig(env: RawEnv, dev: boolean): AppConfig {
  let apiUrl = (env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
  if (!apiUrl && dev) apiUrl = DEV_API_FALLBACK;
  const wsExplicit = (env.VITE_WS_URL ?? '').trim().replace(/\/+$/, '');
  return {
    apiUrl,
    wsUrl: wsExplicit || deriveWsUrl(apiUrl),
    version: (env.VITE_GAME_VERSION ?? '').trim() || '0.1.0',
    base: env.BASE_URL ?? './',
    iceServers: parseIceServers(env.VITE_ICE_SERVERS),
  };
}

const viteEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env ?? {};
export const config: AppConfig = resolveConfig(
  {
    VITE_API_URL: viteEnv.VITE_API_URL as string | undefined,
    VITE_WS_URL: viteEnv.VITE_WS_URL as string | undefined,
    VITE_GAME_VERSION: viteEnv.VITE_GAME_VERSION as string | undefined,
    BASE_URL: viteEnv.BASE_URL as string | undefined,
    VITE_ICE_SERVERS: viteEnv.VITE_ICE_SERVERS as string | undefined,
  },
  isDev,
);

export function isOnlineConfigured(): boolean {
  return config.apiUrl.length > 0;
}

interface Page { origin: string; pathname: string }

/**
 * Enlace para compartir. La versión de Windows tiene una dirección interna que no le sirve a nadie más: usa la de la
 * versión web (`VITE_PUBLIC_URL`) o, si no hay, solo el código.
 */
export function shareLink(kind: 'room' | 'tournament', code: string, o: { desktop: boolean; publicUrl: string; loc: Page }): string {
  if (!o.desktop) return `${o.loc.origin}${o.loc.pathname}#/${kind}/${code}`;
  return o.publicUrl ? `${o.publicUrl}#/${kind}/${code}` : code;
}

const share = (kind: 'room' | 'tournament', code: string, loc: Page): string =>
  shareLink(kind, code, { desktop: isDesktopApp(), publicUrl: ((viteEnv.VITE_PUBLIC_URL as string | undefined) ?? '').trim(), loc });

/** URL absoluta de invitación a una sala. */
export const inviteUrl = (code: string, loc: Page = location): string => share('room', code, loc);

/** URL absoluta de invitación a un torneo. */
export const tournamentUrl = (code: string, loc: Page = location): string => share('tournament', code, loc);

/** Modo mock (solo desarrollo): `?mock=1` en la URL. */
export function isMockMode(): boolean {
  try { return isDev && new URLSearchParams(location.search).get('mock') === '1'; } catch { return false; }
}
