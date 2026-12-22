import type { AbilityId, ClassLoadout, EquipmentId, StreakId, WeaponLoadout, WeaponClass, RulesConfig } from '../types/content';
import { ABILITY_BY_ID } from './abilities';
import { ATTACHMENT_BY_ID, ATTACHMENTS } from './attachments';
import { CAMO_BY_ID, CAMOS } from './cosmetics';
import { EQUIPMENT, EQUIPMENT_BY_ID } from './equipment';
import { PERK_BY_ID, PERKS } from './perks';
import { isUnlocked } from './progression';
import { STREAK_BY_ID, STREAKS } from './streaks';
import type { LoadoutValidation, UnlockContext, ValidateContext } from './types';
import { WEAPON_BY_ID, WEAPONS } from './weapons';
import { ABILITIES } from './abilities';

/** Presupuesto de clase (estilo "elige 12"). Las rachas son gratuitas. */
export const CLASS_BUDGET = 12;
export const MAX_ATTACHMENTS_PER_WEAPON = 5;
export const MAX_CUSTOM_CLASSES = 10;
export const MAX_CLASS_NAME_LEN = 24;
export const DEFAULT_CAMO_ID = 'matte_black';

const ABILITY_IDS = ABILITIES.map((a) => a.id);

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

// ============================================================
// Reglas -> armas permitidas
// ============================================================
/** ¿Está permitida el arma por las reglas (clases/ids permitidos)? */
export function weaponAllowedByRules(weaponId: string, rules?: RulesConfig): boolean {
  const w = WEAPON_BY_ID[weaponId];
  if (!w) return false;
  if (!rules) return true;
  if (rules.allowedWeapons && rules.allowedWeapons.length > 0 && !rules.allowedWeapons.includes(weaponId)) return false;
  if (rules.allowedWeaponClasses && !rules.allowedWeaponClasses.includes(w.class)) return false;
  return true;
}

/**
 * Ranura "deshabilitada" por las reglas: ninguna arma de esa ranura está permitida (p. ej. solo
 * pistolas => no hay arma primaria). Las ranuras deshabilitadas no se validan por reglas.
 */
export function slotDisabledByRules(slot: 'primary' | 'secondary', rules?: RulesConfig): boolean {
  if (!rules) return false;
  return !WEAPONS.some((w) => w.slot === slot && weaponAllowedByRules(w.id, rules));
}

// ============================================================
// Coste
// ============================================================
function weaponCost(wl: WeaponLoadout): number {
  const w = WEAPON_BY_ID[wl.weaponId];
  let c = w ? w.cost : 0;
  if (Array.isArray(wl.attachments)) for (const a of wl.attachments) c += ATTACHMENT_BY_ID[a]?.cost ?? 0;
  return c;
}

export function loadoutCost(l: ClassLoadout): number {
  let c = 0;
  if (l.primary) c += weaponCost(l.primary);
  if (l.secondary) c += weaponCost(l.secondary);
  c += EQUIPMENT_BY_ID[l.lethal]?.cost ?? 0;
  c += EQUIPMENT_BY_ID[l.tactical]?.cost ?? 0;
  if (Array.isArray(l.perks)) for (const p of l.perks) if (p) c += PERK_BY_ID[p]?.cost ?? 0;
  if (l.ability) c += ABILITY_BY_ID[l.ability]?.cost ?? 0;
  return c;
}

// ============================================================
// Validación
// ============================================================
function validateWeapon(
  wl: WeaponLoadout | undefined,
  slot: 'primary' | 'secondary',
  ctx: ValidateContext,
  errors: string[],
): void {
  const label = slot === 'primary' ? 'primaria' : 'secundaria';
  if (!wl || typeof wl.weaponId !== 'string') {
    errors.push(`Arma ${label} ausente`);
    return;
  }
  const w = WEAPON_BY_ID[wl.weaponId];
  if (!w) {
    errors.push(`Arma ${label} desconocida: ${wl.weaponId}`);
    return;
  }
  if (w.slot !== slot) errors.push(`${w.name} no puede ir en la ranura ${label}`);
  const unlockAll = ctx.unlockAll || ctx.rules?.unlockAll === true;
  const uctx: UnlockContext = { ...ctx, unlockAll, weaponId: w.id };
  if (!isUnlocked('weapon', w.id, uctx)) errors.push(`${w.name} no está desbloqueada`);
  if (!slotDisabledByRules(slot, ctx.rules) && !weaponAllowedByRules(w.id, ctx.rules)) {
    errors.push(`${w.name} no está permitida en este modo`);
  }
  if (!Array.isArray(wl.attachments)) {
    errors.push(`Accesorios inválidos en ${w.name}`);
  } else {
    if (wl.attachments.length > MAX_ATTACHMENTS_PER_WEAPON) errors.push(`${w.name}: máximo ${MAX_ATTACHMENTS_PER_WEAPON} accesorios`);
    const usedSlots = new Set<string>();
    const usedIds = new Set<string>();
    for (const aid of wl.attachments) {
      const a = typeof aid === 'string' ? ATTACHMENT_BY_ID[aid] : undefined;
      if (!a) {
        errors.push(`${w.name}: accesorio desconocido ${String(aid)}`);
        continue;
      }
      if (!w.allowedAttachments.includes(a.id)) errors.push(`${a.name} no es compatible con ${w.name}`);
      if (usedSlots.has(a.slot)) errors.push(`${w.name}: dos accesorios en la ranura ${a.slot}`);
      if (usedIds.has(a.id)) errors.push(`${w.name}: accesorio repetido ${a.id}`);
      usedSlots.add(a.slot);
      usedIds.add(a.id);
      if (!isUnlocked('attachment', a.id, uctx)) errors.push(`${a.name} no está desbloqueado para ${w.name}`);
    }
  }
  const camo = CAMO_BY_ID[wl.camo];
  if (!camo) errors.push(`${w.name}: camuflaje desconocido ${String(wl.camo)}`);
  else if (!isUnlocked('camo', camo.id, uctx)) errors.push(`Camuflaje ${camo.name} no desbloqueado para ${w.name}`);
}

export function validateLoadout(l: ClassLoadout, ctx: ValidateContext): LoadoutValidation {
  const errors: string[] = [];
  const rec = asRecord(l);
  if (!rec) return { ok: false, errors: ['Clase inválida'], cost: 0 };
  const unlockAll = ctx.unlockAll || ctx.rules?.unlockAll === true;
  const uctx: UnlockContext = { ...ctx, unlockAll };

  if (typeof l.id !== 'string' || l.id.length === 0 || l.id.length > 40) errors.push('Identificador de clase inválido');
  if (typeof l.name !== 'string' || l.name.trim().length === 0 || l.name.length > MAX_CLASS_NAME_LEN) {
    errors.push(`Nombre de clase inválido (1-${MAX_CLASS_NAME_LEN} caracteres)`);
  }

  validateWeapon(l.primary, 'primary', ctx, errors);
  validateWeapon(l.secondary, 'secondary', ctx, errors);

  for (const [key, id, type] of [
    ['letal', l.lethal, 'lethal'],
    ['táctico', l.tactical, 'tactical'],
  ] as const) {
    const e = (EQUIPMENT_BY_ID as Record<string, (typeof EQUIPMENT)[number] | undefined>)[id as string];
    if (!e) errors.push(`Equipamiento ${key} desconocido: ${String(id)}`);
    else {
      if (e.type !== type) errors.push(`${e.name} no es equipamiento ${key}`);
      if (!isUnlocked('equipment', e.id, uctx)) errors.push(`${e.name} no está desbloqueado`);
    }
  }

  if (!Array.isArray(l.perks) || l.perks.length !== 3) errors.push('Se requieren 3 ranuras de ventaja');
  else {
    l.perks.forEach((pid, i) => {
      if (pid === null) return;
      const p = typeof pid === 'string' ? PERK_BY_ID[pid] : undefined;
      if (!p) errors.push(`Ventaja desconocida: ${String(pid)}`);
      else {
        if (p.category !== i + 1) errors.push(`${p.name} pertenece a la categoría ${p.category}, no a la ${i + 1}`);
        if (!isUnlocked('perk', p.id, uctx)) errors.push(`${p.name} no está desbloqueada`);
      }
    });
  }

  if (l.ability !== null) {
    const a = (ABILITY_BY_ID as Record<string, (typeof ABILITY_BY_ID)[AbilityId] | undefined>)[l.ability as string];
    if (!a) errors.push(`Habilidad desconocida: ${String(l.ability)}`);
    else if (!isUnlocked('ability', a.id, uctx)) errors.push(`${a.name} no está desbloqueada`);
  }

  if (!Array.isArray(l.streaks) || l.streaks.length !== 3) errors.push('Se requieren 3 ranuras de racha');
  else {
    const seen = new Set<string>();
    for (const sid of l.streaks) {
      if (sid === null) continue;
      const s = (STREAK_BY_ID as Record<string, (typeof STREAK_BY_ID)[StreakId] | undefined>)[sid as string];
      if (!s) errors.push(`Racha desconocida: ${String(sid)}`);
      else {
        if (seen.has(s.id)) errors.push(`Racha repetida: ${s.name}`);
        seen.add(s.id);
        if (!isUnlocked('streak', s.id, uctx)) errors.push(`${s.name} no está desbloqueada`);
      }
    }
  }

  const cost = loadoutCost(l);
  if (cost > CLASS_BUDGET) errors.push(`Presupuesto excedido: ${cost}/${CLASS_BUDGET}`);
  return { ok: errors.length === 0, errors, cost };
}

// ============================================================
// Saneado
// ============================================================
function defaultWeaponId(slot: 'primary' | 'secondary', ctx: ValidateContext, ignoreUnlock = false): string {
  const unlockAll = ctx.unlockAll || ctx.rules?.unlockAll === true;
  const candidates = WEAPONS.filter((w) => w.slot === slot).sort((a, b) => a.unlockLevel - b.unlockLevel);
  const ok = candidates.find(
    (w) =>
      weaponAllowedByRules(w.id, ctx.rules) &&
      (ignoreUnlock || isUnlocked('weapon', w.id, { ...ctx, unlockAll })),
  );
  if (ok) return ok.id;
  if (!ignoreUnlock) return defaultWeaponId(slot, ctx, true);
  return slot === 'primary' ? 'ax14' : 'sparrow_p9';
}

function sanitizeWeapon(raw: unknown, slot: 'primary' | 'secondary', ctx: ValidateContext): WeaponLoadout {
  const unlockAll = ctx.unlockAll || ctx.rules?.unlockAll === true;
  const rec = asRecord(raw);
  let weaponId = typeof rec?.weaponId === 'string' ? rec.weaponId : '';
  const w0 = WEAPON_BY_ID[weaponId];
  const disabled = slotDisabledByRules(slot, ctx.rules);
  const valid =
    w0 !== undefined &&
    w0.slot === slot &&
    isUnlocked('weapon', w0.id, { ...ctx, unlockAll }) &&
    (disabled || weaponAllowedByRules(w0.id, ctx.rules));
  if (!valid) weaponId = defaultWeaponId(slot, ctx);
  const w = WEAPON_BY_ID[weaponId] as NonNullable<(typeof WEAPON_BY_ID)[string]>;
  const uctx: UnlockContext = { ...ctx, unlockAll, weaponId };
  const attachments: string[] = [];
  const usedSlots = new Set<string>();
  if (valid && Array.isArray(rec?.attachments)) {
    for (const aid of rec.attachments as unknown[]) {
      const a = typeof aid === 'string' ? ATTACHMENT_BY_ID[aid] : undefined;
      if (!a || !w.allowedAttachments.includes(a.id) || usedSlots.has(a.slot)) continue;
      if (!isUnlocked('attachment', a.id, uctx)) continue;
      if (attachments.length >= MAX_ATTACHMENTS_PER_WEAPON) break;
      usedSlots.add(a.slot);
      attachments.push(a.id);
    }
  }
  let camo = typeof rec?.camo === 'string' ? rec.camo : DEFAULT_CAMO_ID;
  if (!CAMO_BY_ID[camo] || !isUnlocked('camo', camo, uctx)) camo = DEFAULT_CAMO_ID;
  return { weaponId, attachments, camo };
}

/**
 * Corrige cualquier campo inválido de una clase con valores por defecto y la recorta hasta
 * ajustarla al presupuesto. Siempre devuelve una clase que pasa `validateLoadout`.
 */
export function sanitizeLoadout(l: unknown, ctx: ValidateContext): ClassLoadout {
  const rec = asRecord(l) ?? {};
  const unlockAll = ctx.unlockAll || ctx.rules?.unlockAll === true;
  const uctx: UnlockContext = { ...ctx, unlockAll };

  const id = typeof rec.id === 'string' && rec.id.length > 0 ? rec.id.slice(0, 40) : 'class';
  let name = typeof rec.name === 'string' ? rec.name.trim().slice(0, MAX_CLASS_NAME_LEN) : '';
  if (name.length === 0) name = 'Clase';

  const out: ClassLoadout = {
    id,
    name,
    primary: sanitizeWeapon(rec.primary, 'primary', ctx),
    secondary: sanitizeWeapon(rec.secondary, 'secondary', ctx),
    lethal: 'frag',
    tactical: 'smoke',
    perks: [null, null, null],
    ability: null,
    streaks: [null, null, null],
  };

  const lethal = (EQUIPMENT_BY_ID as Record<string, (typeof EQUIPMENT)[number] | undefined>)[rec.lethal as string];
  if (lethal && lethal.type === 'lethal' && isUnlocked('equipment', lethal.id, uctx)) out.lethal = lethal.id;
  const tactical = (EQUIPMENT_BY_ID as Record<string, (typeof EQUIPMENT)[number] | undefined>)[rec.tactical as string];
  if (tactical && tactical.type === 'tactical' && isUnlocked('equipment', tactical.id, uctx)) out.tactical = tactical.id;

  if (Array.isArray(rec.perks)) {
    for (let i = 0; i < 3; i++) {
      const pid = rec.perks[i];
      const p = typeof pid === 'string' ? PERK_BY_ID[pid] : undefined;
      if (p && p.category === i + 1 && isUnlocked('perk', p.id, uctx)) out.perks[i] = p.id;
    }
  }

  const abil = (ABILITY_BY_ID as Record<string, { id: AbilityId } | undefined>)[rec.ability as string];
  if (abil && ABILITY_IDS.includes(abil.id) && isUnlocked('ability', abil.id, uctx)) out.ability = abil.id;

  if (Array.isArray(rec.streaks)) {
    const seen = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const sid = rec.streaks[i];
      const s = typeof sid === 'string' ? (STREAK_BY_ID as Record<string, { id: StreakId } | undefined>)[sid] : undefined;
      if (s && !seen.has(s.id) && isUnlocked('streak', s.id, uctx)) {
        out.streaks[i] = s.id;
        seen.add(s.id);
      }
    }
  }

  // Ajuste de presupuesto: quitar accesorios (secundaria primero), luego ventajas, habilidad, equipo.
  const over = () => loadoutCost(out) > CLASS_BUDGET;
  while (over() && out.secondary.attachments.length > 0) out.secondary.attachments.pop();
  while (over() && out.primary.attachments.length > 0) out.primary.attachments.pop();
  for (let i = 2; i >= 0 && over(); i--) out.perks[i] = null;
  if (over()) out.ability = null;
  if (over()) {
    out.lethal = 'frag';
    out.tactical = 'smoke';
  }
  if (over()) {
    out.primary = { weaponId: defaultWeaponId('primary', ctx), attachments: [], camo: DEFAULT_CAMO_ID };
    out.secondary = { weaponId: defaultWeaponId('secondary', ctx), attachments: [], camo: DEFAULT_CAMO_ID };
  }
  return out;
}

// ============================================================
// Clases por defecto (solo elementos de nivel <= 4)
// ============================================================
function wl(weaponId: string, attachments: string[]): WeaponLoadout {
  return { weaponId, attachments, camo: DEFAULT_CAMO_ID };
}

export const DEFAULT_CLASSES: ClassLoadout[] = [
  {
    id: 'default_assault', name: 'Asalto',
    primary: wl('ax14', ['optic_red_dot', 'grip_vertical', 'mag_standard_plus']),
    secondary: wl('sparrow_p9', []),
    lethal: 'frag', tactical: 'flash',
    perks: ['runner', 'steady', 'quiet'], ability: 'kinetic_boost',
    streaks: ['recon_radar', 'supply_drop', 'auto_turret'],
  },
  {
    id: 'default_scout', name: 'Explorador',
    primary: wl('vx9', ['optic_red_dot', 'mag_standard_plus']),
    secondary: wl('sparrow_p9', []),
    lethal: 'frag', tactical: 'stun',
    perks: ['light', 'quick_hands', 'quiet'], ability: 'recon_pulse',
    streaks: ['recon_radar', 'radar_jammer', 'scout_drone'],
  },
  {
    id: 'default_sniper', name: 'Francotirador',
    primary: wl('atlas_r', ['mag_standard_plus']),
    secondary: wl('sparrow_p9', []),
    lethal: 'frag', tactical: 'smoke',
    perks: ['runner', 'steady', 'quiet'], ability: 'barrier',
    streaks: ['recon_radar', 'supply_drop', 'scout_drone'],
  },
  {
    id: 'default_support', name: 'Apoyo',
    primary: wl('bastion_lm5', ['grip_vertical']),
    secondary: wl('sparrow_p9', []),
    lethal: 'frag', tactical: 'stun',
    perks: ['light', 'steady', 'quiet'], ability: 'med_station',
    streaks: ['supply_drop', 'radar_jammer', 'auto_turret'],
  },
  {
    id: 'default_specialist', name: 'Especialista',
    primary: wl('vectoris', ['optic_red_dot']),
    secondary: wl('sparrow_p9', []),
    lethal: 'sticky', tactical: 'smoke',
    perks: ['runner', 'quick_hands', 'quiet'], ability: 'barrier',
    streaks: ['recon_radar', 'scout_drone', 'auto_turret'],
  },
];

// ============================================================
// Códigos para compartir (base64url de un array de bytes compacto)
// ============================================================
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const CODE_VERSION = 1;

function utf8Encode(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0) as number;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

function utf8Decode(bytes: number[]): string | null {
  let s = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i] as number;
    let cp: number;
    let n: number;
    if (b < 0x80) { cp = b; n = 1; }
    else if ((b & 0xe0) === 0xc0) { cp = b & 0x1f; n = 2; }
    else if ((b & 0xf0) === 0xe0) { cp = b & 0x0f; n = 3; }
    else if ((b & 0xf8) === 0xf0) { cp = b & 0x07; n = 4; }
    else return null;
    if (i + n > bytes.length) return null;
    for (let k = 1; k < n; k++) {
      const cb = bytes[i + k] as number;
      if ((cb & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (cb & 63);
    }
    if (cp > 0x10ffff || (cp >= 0xd800 && cp < 0xe000)) return null;
    s += String.fromCodePoint(cp);
    i += n;
  }
  return s;
}

function b64urlEncode(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] as number;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += B64[b0 >> 2];
    out += B64[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)];
    if (b1 !== undefined) out += B64[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)];
    if (b2 !== undefined) out += B64[b2 & 63];
  }
  return out;
}

function b64urlDecode(s: string): number[] | null {
  if (s.length % 4 === 1) return null;
  const vals: number[] = [];
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) return null;
    vals.push(v);
  }
  const out: number[] = [];
  for (let i = 0; i < vals.length; i += 4) {
    const v0 = vals[i] as number;
    const v1 = vals[i + 1] as number;
    const v2 = vals[i + 2];
    const v3 = vals[i + 3];
    out.push(((v0 << 2) | (v1 >> 4)) & 255);
    if (v2 !== undefined) out.push((((v1 & 15) << 4) | (v2 >> 2)) & 255);
    if (v3 !== undefined && v2 !== undefined) out.push((((v2 & 3) << 6) | v3) & 255);
  }
  return out;
}

const WEAPON_IDX = WEAPONS.map((w) => w.id);
const ATTACH_IDX = ATTACHMENTS.map((a) => a.id);
const CAMO_IDX = CAMOS.map((c) => c.id);
const EQUIP_IDX = EQUIPMENT.map((e) => e.id as string);
const PERK_IDX = PERKS.map((p) => p.id);
const STREAK_IDX = STREAKS.map((s) => s.id as string);

function checksum(bytes: number[]): number {
  let h = 0x5a;
  for (const b of bytes) h = ((h << 1) | (h >> 7)) & 255 ^ b;
  return h & 255;
}

/**
 * Codifica una clase en un código compartible. El formato depende del ORDEN de los arrays de
 * contenido (solo se añaden elementos al final); `CODE_VERSION` cambia si se rompe la compatibilidad.
 */
export function encodeLoadout(l: ClassLoadout): string {
  const bytes: number[] = [CODE_VERSION];
  const put = (idx: number) => bytes.push(idx < 0 ? 255 : idx);
  for (const wlo of [l.primary, l.secondary]) {
    put(WEAPON_IDX.indexOf(wlo.weaponId));
    bytes.push(Math.min(wlo.attachments.length, 255));
    for (const a of wlo.attachments) put(ATTACH_IDX.indexOf(a));
    put(CAMO_IDX.indexOf(wlo.camo));
  }
  put(EQUIP_IDX.indexOf(l.lethal));
  put(EQUIP_IDX.indexOf(l.tactical));
  for (const p of l.perks) bytes.push(p === null ? 0 : PERK_IDX.indexOf(p) + 1);
  bytes.push(l.ability === null ? 0 : ABILITY_IDS.indexOf(l.ability) + 1);
  for (const s of l.streaks) bytes.push(s === null ? 0 : STREAK_IDX.indexOf(s) + 1);
  const nameBytes = utf8Encode(l.name.slice(0, MAX_CLASS_NAME_LEN));
  bytes.push(nameBytes.length, ...nameBytes);
  bytes.push(checksum(bytes));
  return b64urlEncode(bytes);
}

/** Decodifica un código; devuelve null si es inválido. El resultado NO está validado contra desbloqueos. */
export function decodeLoadout(code: string): ClassLoadout | null {
  if (typeof code !== 'string' || code.length < 8 || code.length > 400) return null;
  const bytes = b64urlDecode(code.trim());
  if (!bytes || bytes.length < 10) return null;
  const sum = bytes[bytes.length - 1] as number;
  const body = bytes.slice(0, -1);
  if (checksum(body) !== sum || body[0] !== CODE_VERSION) return null;
  let pos = 1;
  const next = (): number | null => (pos < body.length ? (body[pos++] as number) : null);

  const readWeapon = (): WeaponLoadout | null => {
    const wi = next();
    const n = next();
    if (wi === null || n === null) return null;
    const weaponId = WEAPON_IDX[wi];
    if (!weaponId || n > 7) return null;
    const attachments: string[] = [];
    for (let i = 0; i < n; i++) {
      const ai = next();
      const aid = ai === null ? undefined : ATTACH_IDX[ai];
      if (!aid) return null;
      attachments.push(aid);
    }
    const ci = next();
    const camo = ci === null ? undefined : CAMO_IDX[ci];
    if (!camo) return null;
    return { weaponId, attachments, camo };
  };

  const primary = readWeapon();
  if (!primary) return null;
  const secondary = readWeapon();
  if (!secondary) return null;

  const li = next();
  const ti = next();
  const lethal = li === null ? undefined : EQUIP_IDX[li];
  const tactical = ti === null ? undefined : EQUIP_IDX[ti];
  if (!lethal || !tactical) return null;

  const perks: [string | null, string | null, string | null] = [null, null, null];
  for (let i = 0; i < 3; i++) {
    const v = next();
    if (v === null) return null;
    if (v === 0) continue;
    const pid = PERK_IDX[v - 1];
    if (!pid) return null;
    perks[i] = pid;
  }
  const av = next();
  if (av === null) return null;
  let ability: AbilityId | null = null;
  if (av !== 0) {
    const aid = ABILITY_IDS[av - 1];
    if (!aid) return null;
    ability = aid;
  }
  const streaks: [StreakId | null, StreakId | null, StreakId | null] = [null, null, null];
  for (let i = 0; i < 3; i++) {
    const v = next();
    if (v === null) return null;
    if (v === 0) continue;
    const sid = STREAK_IDX[v - 1];
    if (!sid) return null;
    streaks[i] = sid as StreakId;
  }
  const nl = next();
  if (nl === null || nl > MAX_CLASS_NAME_LEN * 4 || pos + nl !== body.length) return null;
  const name = utf8Decode(body.slice(pos, pos + nl));
  if (name === null) return null;
  return {
    id: 'shared',
    name,
    primary,
    secondary,
    lethal: lethal as EquipmentId,
    tactical: tactical as EquipmentId,
    perks,
    ability,
    streaks,
  };
}

// Reexport de tipo útil para consumidores
export type { WeaponClass };
