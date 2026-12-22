/**
 * Validación estricta, escrita a mano, de TODOS los mensajes cliente→servidor.
 * Nunca se confía en el cliente: tipos, rangos, longitudes, tamaños de arrays, números finitos y
 * pertenencia a enumeraciones. Los objetos resultantes se construyen campo a campo (las claves
 * desconocidas se descartan, lo que también evita contaminación de prototipos).
 */
import { MAX_MESSAGE_BYTES, MAX_PASSWORD_LEN, SPECTATOR_TEAM, TEAM_A, TEAM_B, TEAM_NONE } from '../constants/index';
import { MAX_LEVEL, MAX_PRESTIGE, WEAPON_MAX_LEVEL } from '../content/progression';
import { DEFAULT_RULES, MODE_BY_ID } from '../content/modes';
import { sanitizeInput } from '../sim/input';
import type { InputCmd } from '../sim/input';
import type {
  AbilityId,
  BotDifficulty,
  ClassLoadout,
  EquipmentId,
  ModeId,
  PlayerCosmetics,
  RulesConfig,
  StreakId,
  WeaponClass,
  WeaponLoadout,
} from '../types/content';
import type { GameAction } from '../types/game';
import type { Vec3 } from '../types/math';
import { utf8Length } from './codec';
import type { HostAction, JoinRequest, RoomSettings, StartableVote } from './lobby';
import { STARTABLE_VOTES } from './lobby';
import { MARKER_KINDS, MAX_INPUTS_PER_MSG, MAX_RTC_DATA } from './messages';
import type { C2S, ChatChannel, MarkerKind } from './messages';

type Obj = Record<string, unknown>;

// ------------------------------------------------------------------ primitivas
export const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const isStr = (v: unknown, maxLen: number, minLen = 0): v is string =>
  typeof v === 'string' && v.length >= minLen && v.length <= maxLen;
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
/** Identificadores de contenido: minúsculas, dígitos, guion bajo/medio. */
const ID_RE = /^[a-z0-9_-]{1,40}$/;
const isId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
const isToken = (v: unknown): v is string => typeof v === 'string' && TOKEN_RE.test(v);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const MAX_COORD = 100_000;
export function parseVec3(v: unknown, max = MAX_COORD): Vec3 | null {
  if (!isObj(v)) return null;
  const { x, y, z } = v;
  if (!isFiniteNum(x) || !isFiniteNum(y) || !isFiniteNum(z)) return null;
  if (Math.abs(x) > max || Math.abs(y) > max || Math.abs(z) > max) return null;
  return { x, y, z };
}

const BOT_DIFFICULTIES: readonly BotDifficulty[] = ['recruit', 'normal', 'veteran', 'expert'];
const WEAPON_CLASSES: readonly WeaponClass[] = ['ar', 'smg', 'sniper', 'shotgun', 'lmg', 'tactical', 'pistol'];
const HELMETS: ReadonlyArray<PlayerCosmetics['helmet']> = ['none', 'cap', 'tactical', 'heavy', 'hood'];
const MASKS: ReadonlyArray<PlayerCosmetics['mask']> = ['none', 'balaclava', 'respirator', 'visor', 'goggles'];
const VALID_TEAMS: readonly number[] = [TEAM_NONE, TEAM_A, TEAM_B, SPECTATOR_TEAM];

export const isBotDifficulty = (v: unknown): v is BotDifficulty => BOT_DIFFICULTIES.includes(v as BotDifficulty);
export const isValidTeam = (v: unknown): v is number => typeof v === 'number' && VALID_TEAMS.includes(v);
export const isModeId = (v: unknown): v is ModeId => typeof v === 'string' && Object.hasOwn(MODE_BY_ID, v);

// ------------------------------------------------------------------ contenido
function parseWeaponLoadout(v: unknown): WeaponLoadout | null {
  if (!isObj(v)) return null;
  if (!isId(v.weaponId)) return null;
  if (!Array.isArray(v.attachments) || v.attachments.length > 8 || !v.attachments.every(isId)) return null;
  const camo = v.camo === undefined ? 'default' : v.camo;
  if (!isId(camo)) return null;
  return { weaponId: v.weaponId, attachments: [...(v.attachments as string[])], camo };
}

const idOrNull = (v: unknown): v is string | null => v === null || isId(v);

/** Validación estructural del loadout. El saneado semántico (desbloqueos, presupuesto) lo hace RoomCore con sanitizeLoadout. */
export function parseLoadout(v: unknown): ClassLoadout | null {
  if (!isObj(v)) return null;
  if (!isStr(v.id, 40, 1) || !isStr(v.name, 48, 0)) return null;
  const primary = parseWeaponLoadout(v.primary);
  const secondary = parseWeaponLoadout(v.secondary);
  if (!primary || !secondary) return null;
  if (!isId(v.lethal) || !isId(v.tactical)) return null;
  const perks = v.perks;
  if (!Array.isArray(perks) || perks.length !== 3 || !perks.every(idOrNull)) return null;
  if (!idOrNull(v.ability)) return null;
  const streaks = v.streaks;
  if (!Array.isArray(streaks) || streaks.length !== 3 || !streaks.every(idOrNull)) return null;
  return {
    id: v.id,
    name: v.name,
    primary,
    secondary,
    lethal: v.lethal as EquipmentId,
    tactical: v.tactical as EquipmentId,
    perks: [perks[0] as string | null, perks[1] as string | null, perks[2] as string | null],
    ability: v.ability as AbilityId | null,
    streaks: [streaks[0] as StreakId | null, streaks[1] as StreakId | null, streaks[2] as StreakId | null],
  };
}

const colorOrNull = (v: unknown): v is string | null => v === null || (typeof v === 'string' && HEX_COLOR_RE.test(v));

export function parseCosmetics(v: unknown): PlayerCosmetics | null {
  if (!isObj(v)) return null;
  if (!isId(v.operator) || !isId(v.gloves) || !isId(v.emblem) || !isId(v.card)) return null;
  if (!colorOrNull(v.uniformColor) || !colorOrNull(v.vestColor) || !colorOrNull(v.accentColor)) return null;
  if (v.helmet !== null && !HELMETS.includes(v.helmet as PlayerCosmetics['helmet'])) return null;
  if (v.mask !== null && !MASKS.includes(v.mask as PlayerCosmetics['mask'])) return null;
  return {
    operator: v.operator,
    uniformColor: v.uniformColor as string | null,
    helmet: v.helmet as PlayerCosmetics['helmet'] | null,
    mask: v.mask as PlayerCosmetics['mask'] | null,
    gloves: v.gloves,
    vestColor: v.vestColor as string | null,
    accentColor: v.accentColor as string | null,
    emblem: v.emblem,
    card: v.card,
  };
}

/** Reglas parciales: solo claves conocidas, con el tipo de DEFAULT_RULES. Los rangos se fijan en RoomCore. */
export function parsePartialRules(v: unknown): Partial<RulesConfig> | null {
  if (!isObj(v)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(v)) {
    if (!Object.hasOwn(DEFAULT_RULES, key)) return null;
    const ref = (DEFAULT_RULES as unknown as Obj)[key];
    if (key === 'allowedWeaponClasses') {
      if (val === null) out[key] = null;
      else if (Array.isArray(val) && val.length <= WEAPON_CLASSES.length && val.every((c) => WEAPON_CLASSES.includes(c as WeaponClass)))
        out[key] = [...new Set(val as WeaponClass[])];
      else return null;
    } else if (key === 'allowedWeapons') {
      if (val === null) out[key] = null;
      else if (Array.isArray(val) && val.length <= 64 && val.every(isId)) out[key] = [...new Set(val as string[])];
      else return null;
    } else if (key === 'botDifficulty') {
      if (!isBotDifficulty(val)) return null;
      out[key] = val;
    } else if (typeof ref === 'number') {
      if (!isFiniteNum(val)) return null;
      out[key] = val;
    } else if (typeof ref === 'boolean') {
      if (!isBool(val)) return null;
      out[key] = val;
    } else return null;
  }
  return out as Partial<RulesConfig>;
}

type SettingsPatch = Extract<HostAction, { a: 'settings' }>['settings'];

function parseSettingsPatch(v: unknown): SettingsPatch | null {
  if (!isObj(v)) return null;
  const out: SettingsPatch = {};
  for (const [key, val] of Object.entries(v)) {
    switch (key as keyof RoomSettings) {
      case 'mapId':
        if (!isId(val)) return null;
        out.mapId = val;
        break;
      case 'modeId':
        if (!isModeId(val)) return null;
        out.modeId = val;
        break;
      case 'mutators':
        if (!Array.isArray(val) || val.length > 12 || !val.every(isId)) return null;
        out.mutators = [...new Set(val as string[])];
        break;
      case 'maxPlayers':
        if (!isInt(val, 1, 64)) return null;
        out.maxPlayers = val;
        break;
      case 'isPublic':
        if (!isBool(val)) return null;
        out.isPublic = val;
        break;
      case 'name':
        if (!isStr(val, 128)) return null;
        out.name = val;
        break;
      case 'rules': {
        const r = parsePartialRules(val);
        if (!r) return null;
        out.rules = r;
        break;
      }
      default:
        return null;
    }
  }
  return out;
}

const PLAYER_ID_MAX = 1_000_000;
const isPlayerId = (v: unknown): v is number => isInt(v, 0, PLAYER_ID_MAX);

export function parseHostAction(v: unknown): HostAction | null {
  if (!isObj(v) || typeof v.a !== 'string') return null;
  switch (v.a) {
    case 'start':
    case 'balance':
    case 'restart':
    case 'end_match':
    case 'close':
      return { a: v.a };
    case 'pause_countdown':
      return isBool(v.paused) ? { a: 'pause_countdown', paused: v.paused } : null;
    case 'kick':
    case 'transfer':
    case 'remove_bot':
      return isPlayerId(v.id) ? { a: v.a, id: v.id } : null;
    case 'add_bot': {
      const out: Extract<HostAction, { a: 'add_bot' }> = { a: 'add_bot' };
      if (v.team !== undefined) {
        if (!isValidTeam(v.team)) return null;
        out.team = v.team;
      }
      if (v.difficulty !== undefined) {
        if (!isBotDifficulty(v.difficulty)) return null;
        out.difficulty = v.difficulty;
      }
      return out;
    }
    case 'bot_difficulty':
      if (!(v.id === 'all' || isPlayerId(v.id)) || !isBotDifficulty(v.difficulty)) return null;
      return { a: 'bot_difficulty', id: v.id as number | 'all', difficulty: v.difficulty };
    case 'lock_teams':
      return isBool(v.locked) ? { a: 'lock_teams', locked: v.locked } : null;
    case 'move_team':
      return isPlayerId(v.id) && isValidTeam(v.team) ? { a: 'move_team', id: v.id, team: v.team } : null;
    case 'password':
      if (v.password === null) return { a: 'password', password: null };
      return isStr(v.password, MAX_PASSWORD_LEN, 1) ? { a: 'password', password: v.password } : null;
    case 'visibility':
      return isBool(v.isPublic) ? { a: 'visibility', isPublic: v.isPublic } : null;
    case 'settings': {
      const s = parseSettingsPatch(v.settings);
      return s ? { a: 'settings', settings: s } : null;
    }
    default:
      return null;
  }
}

export function parseGameAction(v: unknown): GameAction | null {
  if (!isObj(v) || typeof v.a !== 'string') return null;
  switch (v.a) {
    case 'streak': {
      if (!isInt(v.slot, 0, 2)) return null;
      if (v.target === undefined) return { a: 'streak', slot: v.slot };
      const target = parseVec3(v.target);
      return target ? { a: 'streak', slot: v.slot, target } : null;
    }
    case 'loadout': {
      const loadout = parseLoadout(v.loadout);
      return loadout ? { a: 'loadout', loadout } : null;
    }
    case 'marker': {
      const pos = parseVec3(v.pos);
      return pos && MARKER_KINDS.includes(v.kind as MarkerKind) ? { a: 'marker', pos, kind: v.kind as MarkerKind } : null;
    }
    case 'quick':
      return isInt(v.msg, 0, 63) ? { a: 'quick', msg: v.msg } : null;
    case 'spectate':
      return v.target === null || isPlayerId(v.target) ? { a: 'spectate', target: v.target as number | null } : null;
    case 'skip':
      return { a: 'skip' };
    default:
      return null;
  }
}

function parseWeaponLevels(v: unknown): Record<string, number> | null {
  if (!isObj(v)) return null;
  const entries = Object.entries(v);
  if (entries.length > 64) return null;
  const out: Record<string, number> = {};
  for (const [k, lvl] of entries) {
    if (!ID_RE.test(k) || !isInt(lvl, 1, WEAPON_MAX_LEVEL)) return null;
    out[k] = lvl;
  }
  return out;
}

function parseHello(v: Obj): C2S | null {
  if (!isInt(v.v, 0, 1_000_000)) return null;
  if (!isStr(v.name, 64)) return null;
  if (!isInt(v.level, 1, MAX_LEVEL) || !isInt(v.prestige, 0, MAX_PRESTIGE)) return null;
  const cosmetics = parseCosmetics(v.cosmetics);
  const loadout = parseLoadout(v.loadout);
  if (!cosmetics || !loadout) return null;
  const out: { t: 'hello'; v: number } & JoinRequest = {
    t: 'hello',
    v: v.v,
    name: v.name,
    level: v.level,
    prestige: v.prestige,
    cosmetics,
    loadout,
  };
  if (v.password !== undefined && v.password !== null) {
    if (!isStr(v.password, MAX_PASSWORD_LEN)) return null;
    out.password = v.password;
  }
  for (const k of ['reconnectToken', 'adminToken', 'profileToken'] as const) {
    if (v[k] !== undefined && v[k] !== null) {
      if (!isToken(v[k])) return null;
      out[k] = v[k] as string;
    }
  }
  if (v.profileId !== undefined && v.profileId !== null) {
    if (!isToken(v.profileId)) return null;
    out.profileId = v.profileId;
  }
  if (v.weaponLevels !== undefined && v.weaponLevels !== null) {
    const wl = parseWeaponLevels(v.weaponLevels);
    if (!wl) return null;
    out.weaponLevels = wl;
  }
  for (const k of ['spectate', 'hidePresence'] as const) {
    if (v[k] !== undefined && v[k] !== null) {
      if (!isBool(v[k])) return null;
      out[k] = v[k] as boolean;
    }
  }
  return out;
}

function parseInputs(v: unknown): InputCmd[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_INPUTS_PER_MSG) return null;
  const out: InputCmd[] = [];
  for (const raw of v) {
    if (!isObj(raw)) return null;
    // Estricto: todos los campos presentes, finitos y en rango razonable; luego normalización canónica.
    if (!isInt(raw.seq, 0, 0xffffffff)) return null;
    if (!isFiniteNum(raw.fwd) || Math.abs(raw.fwd) > 1.001) return null;
    if (!isFiniteNum(raw.str) || Math.abs(raw.str) > 1.001) return null;
    if (!isFiniteNum(raw.yaw) || Math.abs(raw.yaw) > 1e4) return null;
    if (!isFiniteNum(raw.pitch) || Math.abs(raw.pitch) > 2) return null;
    if (!isInt(raw.btn, 0, 0x7fffffff)) return null;
    if (!isFiniteNum(raw.rt) || raw.rt < 0 || raw.rt > 1e15) return null;
    out.push(sanitizeInput(raw));
  }
  return out;
}

export type ParseFailure = 'too_large' | 'not_json' | 'bad_shape';

/** Parsea y valida un mensaje cliente→servidor; null si es inválido. */
export function parseC2S(raw: unknown): C2S | null {
  const r = parseC2SDetailed(raw);
  return 'msg' in r ? r.msg : null;
}

export function parseC2SDetailed(raw: unknown): { msg: C2S } | { error: ParseFailure } {
  if (typeof raw !== 'string') return { error: 'bad_shape' };
  if (raw.length > MAX_MESSAGE_BYTES || (raw.length * 3 > MAX_MESSAGE_BYTES && utf8Length(raw) > MAX_MESSAGE_BYTES))
    return { error: 'too_large' };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { error: 'not_json' };
  }
  const msg = validateC2S(v);
  return msg ? { msg } : { error: 'bad_shape' };
}

/** Valida un objeto ya parseado. */
export function validateC2S(v: unknown): C2S | null {
  if (!isObj(v) || typeof v.t !== 'string') return null;
  switch (v.t) {
    case 'hello':
      return parseHello(v);
    case 'ping': {
      if (!isFiniteNum(v.c)) return null;
      if (v.rtt !== undefined && !(isFiniteNum(v.rtt) && v.rtt >= 0 && v.rtt <= 60_000)) return null;
      return v.rtt === undefined ? { t: 'ping', c: v.c } : { t: 'ping', c: v.c, rtt: v.rtt as number };
    }
    case 'in': {
      const cmds = parseInputs(v.cmds);
      return cmds ? { t: 'in', cmds } : null;
    }
    case 'chat':
      if ((v.ch !== 'all' && v.ch !== 'team') || !isStr(v.text, 1024, 1)) return null;
      return { t: 'chat', ch: v.ch as ChatChannel, text: v.text };
    case 'quick':
      return isInt(v.msg, 0, 63) ? { t: 'quick', msg: v.msg } : null;
    case 'marker': {
      const pos = parseVec3(v.pos);
      if (!pos || !MARKER_KINDS.includes(v.kind as MarkerKind)) return null;
      return { t: 'marker', pos, kind: v.kind as MarkerKind };
    }
    case 'ready':
      return isBool(v.ready) ? { t: 'ready', ready: v.ready } : null;
    case 'team':
      return isValidTeam(v.team) ? { t: 'team', team: v.team } : null;
    case 'loadout': {
      const loadout = parseLoadout(v.loadout);
      return loadout ? { t: 'loadout', loadout } : null;
    }
    case 'cosmetics': {
      const cosmetics = parseCosmetics(v.cosmetics);
      return cosmetics ? { t: 'cosmetics', cosmetics } : null;
    }
    case 'host': {
      const action = parseHostAction(v.action);
      return action ? { t: 'host', action } : null;
    }
    case 'vote':
      return isInt(v.choice, 0, 15) ? { t: 'vote', choice: v.choice } : null;
    case 'vote_start': {
      const kind = v.kind as StartableVote;
      if (!STARTABLE_VOTES.includes(kind)) return null;
      // Solo cambiar de mapa o de modo llevan opción, y ahí es obligatoria.
      if (kind === 'change_map' || kind === 'next_mode') return isId(v.option) ? { t: 'vote_start', kind, option: v.option } : null;
      return v.option === undefined ? { t: 'vote_start', kind } : null;
    }
    case 'act': {
      const action = parseGameAction(v.action);
      return action ? { t: 'act', action } : null;
    }
    case 'spectate':
      return v.target === null || isPlayerId(v.target) ? { t: 'spectate', target: v.target as number | null } : null;
    case 'rtc':
      if (!isPlayerId(v.to) || !isStr(v.data, MAX_RTC_DATA, 1)) return null;
      return { t: 'rtc', to: v.to, data: v.data };
    case 'resync':
      return { t: 'resync' };
    case 'leave':
      return { t: 'leave' };
    default:
      return null;
  }
}
