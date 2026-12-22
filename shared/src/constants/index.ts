/**
 * Constantes globales compartidas entre cliente y servidor.
 * Valores de balance NO van aquí: van en shared/src/content (configuración de datos).
 */

export const GAME_NAME = 'ZERO FRONT';
export const GAME_VERSION = '0.1.0';
export const PROTOCOL_VERSION = 1;

// ---- Tiempo / simulación ----
/** Frecuencia del paso fijo de movimiento (cliente y servidor). */
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;
/** Frecuencia por defecto del tick del servidor (procesado + snapshots). Configurable 20–30. */
export const DEFAULT_TICK_HZ = 30;
export const MIN_TICK_HZ = 10;
export const MAX_TICK_HZ = 60;
/** Retardo de interpolación de entidades remotas en el cliente. */
export const INTERP_DELAY_MS = 100;
/** Máximo rebobinado para compensación de latencia. */
export const MAX_LAG_COMP_MS = 250;
/** Máximo de inputs que el servidor acepta en cola por jugador (anti speed-hack). */
export const MAX_QUEUED_INPUTS = 12;

// ---- Salas ----
export const MAX_PLAYERS_PER_ROOM = 12;
export const ROOM_CODE_LENGTH = 6;
/** Alfabeto sin caracteres ambiguos (0/O, 1/I). 32^6 ≈ 1.07e9 combinaciones. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const RECONNECT_GRACE_MS = 60_000;
export const EMPTY_ROOM_TTL_MS = 5 * 60_000;
export const LOBBY_COUNTDOWN_MS = 5_000;
export const POST_MATCH_MS = 20_000;

// ---- Mensajes ----
export const MAX_MESSAGE_BYTES = 16_384;
export const MAX_CHAT_LEN = 160;
export const MAX_NAME_LEN = 16;
export const MIN_NAME_LEN = 2;
export const MAX_PASSWORD_LEN = 32;
/** Límite de mensajes por segundo por conexión (token bucket). Inputs llegan a ~SIM_HZ/2 paquetes. */
export const MSG_RATE_PER_SEC = 90;
export const MSG_BURST = 140;
export const CHAT_RATE_PER_10S = 6;

// ---- Jugador (dimensiones físicas; metros) ----
export const PLAYER_RADIUS = 0.35;
export const PLAYER_HEIGHT_STAND = 1.8;
export const PLAYER_HEIGHT_CROUCH = 1.2;
export const PLAYER_HEIGHT_PRONE = 0.6;
export const EYE_HEIGHT_STAND = 1.62;
export const EYE_HEIGHT_CROUCH = 1.05;
export const EYE_HEIGHT_PRONE = 0.42;
export const STEP_HEIGHT = 0.45;
export const MANTLE_MAX_HEIGHT = 1.25;

// ---- Botones de input (bitmask) ----
export const Btn = {
  JUMP: 1 << 0,
  SPRINT: 1 << 1,
  /** Estado "quiere agacharse" ya resuelto (hold/toggle se resuelve en el cliente). */
  CROUCH: 1 << 2,
  /** Estado "quiere tumbarse" ya resuelto. */
  PRONE: 1 << 3,
  FIRE: 1 << 4,
  ADS: 1 << 5,
  RELOAD: 1 << 6,
  MELEE: 1 << 7,
  LETHAL: 1 << 8,
  TACTICAL: 1 << 9,
  ABILITY: 1 << 10,
  /** Cambiar al otro arma (alternar primaria/secundaria). */
  SWITCH: 1 << 11,
  INTERACT: 1 << 12,
  INSPECT: 1 << 13,
  /** Selección directa de arma: primaria / secundaria. */
  SLOT1: 1 << 14,
  SLOT2: 1 << 15,
} as const;
export type BtnName = keyof typeof Btn;

// ---- Equipos ----
export const TEAM_NONE = -1; // FFA / sin equipo
export const TEAM_A = 0;
export const TEAM_B = 1;
export const SPECTATOR_TEAM = 9;
