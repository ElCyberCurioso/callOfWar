/** Bindings y variables del Worker (ver wrangler.toml). */
import type { RegistryDO } from './registry/RegistryDO';
import type { RoomDO } from './rooms/RoomDO';

export interface Env {
  ROOMS: DurableObjectNamespace<RoomDO>;
  REGISTRY: DurableObjectNamespace<RegistryDO>;
  DB?: D1Database;
  /** Orígenes permitidos separados por comas. `*` solo si se configura explícitamente. */
  ALLOWED_ORIGINS?: string;
  REGION?: string;
  MAX_ROOMS?: string;
  TICK_HZ?: string;
  /** Secreto: sal para el hash de IPs (wrangler secret put IP_SALT). */
  IP_SALT?: string;
  /** % de XP extra en el modo destacado de la semana (0-100; por defecto 25; 0 = sin bonificación). */
  EVENT_XP_BONUS?: string;
  /** Base pública ws(s):// opcional para `wsUrl` en POST /api/rooms. */
  PUBLIC_WS_URL?: string;
}
