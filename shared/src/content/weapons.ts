import type {
  AttachmentSlot,
  HitZone,
  WeaponClass,
  WeaponDef,
  WeaponModelSpec,
  WeaponSoundSpec,
  WeaponStats,
  WeaponZoneMultipliers,
} from '../types/content';

// ============================================================
// Accesorios compatibles por clase de arma (ids de attachments.ts)
// ============================================================
const OPT_ALL = ['optic_red_dot', 'optic_holo', 'optic_mid', 'optic_precision'];
const MUZ_ALL = ['muzzle_suppressor', 'muzzle_compensator', 'muzzle_brake'];
const BAR_ALL = ['barrel_short', 'barrel_standard_plus', 'barrel_long', 'barrel_heavy'];
const GRIP_ALL = ['grip_vertical', 'grip_angled', 'grip_ergo'];
const MAG_ALL = ['mag_standard_plus', 'mag_extended', 'mag_fast'];
const STOCK_ALL = ['stock_light', 'stock_tactical', 'stock_stabilized'];
const EXTRA_ALL = ['extra_laser', 'extra_flashlight', 'extra_rear_grip'];

const ALLOWED_BY_CLASS: Record<WeaponClass, string[]> = {
  ar: [...OPT_ALL, ...MUZ_ALL, ...BAR_ALL, ...GRIP_ALL, ...MAG_ALL, ...STOCK_ALL, ...EXTRA_ALL],
  smg: [
    'optic_red_dot', 'optic_holo', 'optic_mid', ...MUZ_ALL, ...BAR_ALL, ...GRIP_ALL, ...MAG_ALL, ...STOCK_ALL, ...EXTRA_ALL,
  ],
  sniper: [
    'optic_mid', 'optic_precision', ...MUZ_ALL, 'barrel_standard_plus', 'barrel_long', 'barrel_heavy',
    'mag_standard_plus', 'mag_extended', ...STOCK_ALL, 'extra_laser', 'extra_flashlight',
  ],
  shotgun: [
    'optic_red_dot', 'optic_holo', 'muzzle_suppressor', 'muzzle_brake', 'barrel_short', 'barrel_long', 'barrel_heavy',
    ...GRIP_ALL, 'mag_standard_plus', 'mag_extended', ...STOCK_ALL, ...EXTRA_ALL,
  ],
  lmg: [
    'optic_red_dot', 'optic_holo', 'optic_mid', ...MUZ_ALL, 'barrel_standard_plus', 'barrel_long', 'barrel_heavy',
    ...GRIP_ALL, 'mag_standard_plus', 'mag_extended', 'mag_fast', 'stock_tactical', 'stock_stabilized', 'extra_laser',
    'extra_flashlight',
  ],
  tactical: [...OPT_ALL, ...MUZ_ALL, ...BAR_ALL, ...GRIP_ALL, ...MAG_ALL, ...STOCK_ALL, ...EXTRA_ALL],
  pistol: [
    'optic_red_dot', 'optic_holo', 'muzzle_suppressor', 'muzzle_compensator', 'barrel_short', 'barrel_standard_plus',
    'barrel_long', ...MAG_ALL, 'extra_laser', 'extra_flashlight',
  ],
};

const SLOT_OF_PREFIX: Record<string, AttachmentSlot> = {
  optic: 'optic',
  muzzle: 'muzzle',
  barrel: 'barrel',
  grip: 'grip',
  mag: 'magazine',
  stock: 'stock',
  extra: 'extra',
};

function slotOfId(id: string): AttachmentSlot {
  const prefix = id.split('_')[0] ?? '';
  const slot = SLOT_OF_PREFIX[prefix];
  if (!slot) throw new Error(`Unknown attachment prefix: ${id}`);
  return slot;
}

const SLOT_ORDER: AttachmentSlot[] = ['optic', 'muzzle', 'barrel', 'grip', 'magazine', 'stock', 'extra'];

/** Construye ranuras + accesorios permitidos; `without` quita ranuras concretas (p. ej. revólver sin cargador). */
function attach(cls: WeaponClass, without: AttachmentSlot[] = []) {
  const allowed = ALLOWED_BY_CLASS[cls].filter((id) => !without.includes(slotOfId(id)));
  const slots = SLOT_ORDER.filter((s) => allowed.some((id) => slotOfId(id) === s));
  return { attachmentSlots: slots, allowedAttachments: allowed };
}

// ============================================================
// Bases por clase (se sobrescriben por arma)
// ============================================================
const AR_BASE: WeaponStats = {
  damage: 30, minDamage: 22, rangeStart: 18, rangeEnd: 45, maxRange: 150, rpm: 680,
  magSize: 30, reserveAmmo: 150, reloadMs: 2200, reloadEmptyMs: 2800, adsMs: 210,
  moveSpeedMult: 0.96, adsMoveMult: 0.75, switchMs: 450, sprintToFireMs: 240,
  recoilVert: 0.8, recoilHoriz: 0.35, recoilRecovery: 12, hipSpread: 4, adsSpread: 0.1,
  adsZoom: 0.85, soundRange: 90,
};
const SMG_BASE: WeaponStats = {
  damage: 26, minDamage: 17, rangeStart: 10, rangeEnd: 28, maxRange: 100, rpm: 900,
  magSize: 32, reserveAmmo: 160, reloadMs: 1900, reloadEmptyMs: 2400, adsMs: 150,
  moveSpeedMult: 1.0, adsMoveMult: 0.85, switchMs: 350, sprintToFireMs: 150,
  recoilVert: 0.55, recoilHoriz: 0.4, recoilRecovery: 16, hipSpread: 3, adsSpread: 0.05,
  adsZoom: 0.9, soundRange: 70,
};
const SNIPER_BASE: WeaponStats = {
  damage: 110, minDamage: 100, rangeStart: 40, rangeEnd: 90, maxRange: 400, rpm: 52,
  magSize: 5, reserveAmmo: 30, reloadMs: 3300, reloadEmptyMs: 3300, adsMs: 380,
  moveSpeedMult: 0.9, adsMoveMult: 0.6, switchMs: 700, sprintToFireMs: 420,
  recoilVert: 1.6, recoilHoriz: 0.4, recoilRecovery: 8, hipSpread: 8, adsSpread: 0,
  adsZoom: 0.3, soundRange: 120,
};
const SHOTGUN_BASE: WeaponStats = {
  damage: 15, minDamage: 3, rangeStart: 6, rangeEnd: 18, maxRange: 60, rpm: 75,
  magSize: 6, reserveAmmo: 36, reloadMs: 3400, reloadEmptyMs: 3800, adsMs: 200,
  moveSpeedMult: 0.95, adsMoveMult: 0.8, switchMs: 500, sprintToFireMs: 280,
  recoilVert: 1.4, recoilHoriz: 0.3, recoilRecovery: 10, hipSpread: 5.5, adsSpread: 0.4,
  adsZoom: 0.9, soundRange: 85,
};
const LMG_BASE: WeaponStats = {
  damage: 28, minDamage: 22, rangeStart: 20, rangeEnd: 50, maxRange: 180, rpm: 620,
  magSize: 100, reserveAmmo: 200, reloadMs: 5200, reloadEmptyMs: 5800, adsMs: 400,
  moveSpeedMult: 0.88, adsMoveMult: 0.55, switchMs: 600, sprintToFireMs: 380,
  recoilVert: 0.6, recoilHoriz: 0.5, recoilRecovery: 9, hipSpread: 5, adsSpread: 0.1,
  adsZoom: 0.85, soundRange: 100,
};
const TAC_BASE: WeaponStats = {
  damage: 22, minDamage: 18, rangeStart: 25, rangeEnd: 60, maxRange: 220, rpm: 700,
  magSize: 24, reserveAmmo: 120, reloadMs: 2400, reloadEmptyMs: 2900, adsMs: 230,
  moveSpeedMult: 0.95, adsMoveMult: 0.7, switchMs: 450, sprintToFireMs: 260,
  recoilVert: 0.9, recoilHoriz: 0.3, recoilRecovery: 14, hipSpread: 4, adsSpread: 0.05,
  adsZoom: 0.75, soundRange: 90,
};
const PISTOL_BASE: WeaponStats = {
  damage: 24, minDamage: 17, rangeStart: 12, rangeEnd: 30, maxRange: 80, rpm: 380,
  magSize: 15, reserveAmmo: 75, reloadMs: 1500, reloadEmptyMs: 1900, adsMs: 140,
  moveSpeedMult: 1.05, adsMoveMult: 0.9, switchMs: 250, sprintToFireMs: 120,
  recoilVert: 0.8, recoilHoriz: 0.3, recoilRecovery: 14, hipSpread: 3, adsSpread: 0.1,
  adsZoom: 0.92, soundRange: 60,
};

const ZONES_STD: WeaponZoneMultipliers = { head: 1.4, chest: 1, stomach: 1, limb: 0.9 };

function stats(base: WeaponStats, over: Partial<WeaponStats>): WeaponStats {
  return { ...base, ...over };
}
function zones(head: number): WeaponZoneMultipliers {
  return { head, chest: 1, stomach: 1, limb: 0.9 };
}
function model(m: WeaponModelSpec): WeaponModelSpec {
  return m;
}
function snd(kind: WeaponSoundSpec['kind'], pitch: number, punch: number, tail: number): WeaponSoundSpec {
  return { kind, pitch, punch, tail };
}

export const WEAPONS: WeaponDef[] = [
  // ======================= FUSILES DE ASALTO =======================
  {
    id: 'ax14', name: 'AX-14', class: 'ar', slot: 'primary', fireMode: 'auto',
    stats: stats(AR_BASE, {}),
    zoneMult: ZONES_STD, ...attach('ar'),
    model: model({ body: 'rifle', length: 0.88, barrelLength: 0.42, magType: 'curved', stock: 'fixed', handguard: 'quad',
      primaryColor: '#2b2f33', secondaryColor: '#6b7a4f', details: ['carry_handle_rail', 'flash_hider'] }),
    sound: snd('rifle', 1.0, 0.6, 0.5),
    unlockLevel: 1, cost: 3,
    description: 'Fusil de asalto fiable y equilibrado. 4 impactos al torso a corta distancia, ideal para aprender.',
  },
  {
    id: 'kestrel_v', name: 'Kestrel V', class: 'ar', slot: 'primary', fireMode: 'auto',
    stats: stats(AR_BASE, { damage: 28, minDamage: 21, rangeStart: 22, rangeEnd: 52, rpm: 720, adsMs: 230,
      moveSpeedMult: 0.95, recoilVert: 0.7, recoilHoriz: 0.45, hipSpread: 4.5, soundRange: 85 }),
    zoneMult: ZONES_STD, ...attach('ar'),
    model: model({ body: 'bullpup', length: 0.68, barrelLength: 0.4, magType: 'box', stock: 'fixed', handguard: 'slim',
      primaryColor: '#4a4f3a', secondaryColor: '#1d1f21', details: ['top_rail'] }),
    sound: snd('rifle', 1.1, 0.5, 0.45),
    unlockLevel: 6, cost: 3,
    description: 'Bullpup compacto de cadencia alta y retroceso suave. Alcance excelente para su tamaño.',
  },
  {
    id: 'corvus_c5', name: 'Corvus C5', class: 'ar', slot: 'primary', fireMode: 'auto',
    stats: stats(AR_BASE, { damage: 34, minDamage: 26, rangeStart: 15, rangeEnd: 40, rpm: 600, magSize: 25,
      reserveAmmo: 125, recoilVert: 1.0, recoilHoriz: 0.4, adsMs: 200, soundRange: 95 }),
    zoneMult: ZONES_STD, ...attach('ar'),
    model: model({ body: 'carbine', length: 0.8, barrelLength: 0.36, magType: 'box', stock: 'folding', handguard: 'shroud',
      primaryColor: '#b8a77a', secondaryColor: '#2a2a2a' }),
    sound: snd('rifle', 0.95, 0.75, 0.5),
    unlockLevel: 13, cost: 3,
    description: 'Carabina de calibre pesado: solo 3 impactos al torso de cerca, pero cargador corto y retroceso marcado.',
  },
  {
    id: 'halcyon_g3', name: 'Halcyon G3', class: 'ar', slot: 'primary', fireMode: 'auto',
    stats: stats(AR_BASE, { damage: 36, minDamage: 28, rangeStart: 20, rangeEnd: 50, rpm: 520, magSize: 20,
      reserveAmmo: 100, reloadMs: 2400, reloadEmptyMs: 3000, adsMs: 240, moveSpeedMult: 0.93, recoilVert: 1.3,
      recoilHoriz: 0.5, hipSpread: 4.5, soundRange: 105 }),
    zoneMult: zones(1.4), ...attach('ar'),
    model: model({ body: 'rifle', length: 0.98, barrelLength: 0.5, magType: 'box', stock: 'heavy', handguard: 'heavy',
      primaryColor: '#4a4f55', secondaryColor: '#1c1c1c', details: ['bipod_stub'] }),
    sound: snd('rifle', 0.85, 0.9, 0.6),
    unlockLevel: 38, cost: 3,
    description: 'Fusil de batalla automático de gran pegada y cadencia baja. Recompensa la disciplina de ráfagas.',
  },
  // ======================= SUBFUSILES =======================
  {
    id: 'vx9', name: 'VX-9', class: 'smg', slot: 'primary', fireMode: 'auto',
    stats: stats(SMG_BASE, { moveSpeedMult: 1.04 }),
    zoneMult: ZONES_STD, ...attach('smg'),
    model: model({ body: 'smg', length: 0.58, barrelLength: 0.2, magType: 'box', stock: 'folding', handguard: 'slim',
      primaryColor: '#1f2124', secondaryColor: '#7a6f4f' }),
    sound: snd('smg', 1.15, 0.4, 0.3),
    unlockLevel: 2, cost: 3,
    description: 'Subfusil de alta cadencia para combate cercano. 4 impactos de cerca, pierde mucho con la distancia.',
  },
  {
    id: 'nox_s7', name: 'Nox S7', class: 'smg', slot: 'primary', fireMode: 'auto',
    stats: stats(SMG_BASE, { damage: 28, minDamage: 18, rangeStart: 9, rangeEnd: 24, rpm: 780, magSize: 25,
      reserveAmmo: 150, adsMs: 140, moveSpeedMult: 1.05, recoilVert: 0.5, recoilHoriz: 0.35, soundRange: 60 }),
    zoneMult: ZONES_STD, ...attach('smg'),
    model: model({ body: 'pdw', length: 0.48, barrelLength: 0.16, magType: 'box', stock: 'none', handguard: 'shroud',
      primaryColor: '#3b3f44', secondaryColor: '#101113', details: ['integrated_suppressor_shroud'] }),
    sound: snd('smg', 1.25, 0.3, 0.2),
    unlockLevel: 9, cost: 3,
    description: 'PDW sigiloso y muy ágil. Disparo discreto, ideal para flanquear.',
  },
  {
    id: 'wraith_5', name: 'Wraith 5', class: 'smg', slot: 'primary', fireMode: 'auto',
    stats: stats(SMG_BASE, { damage: 34, minDamage: 20, rangeStart: 8, rangeEnd: 22, rpm: 720, magSize: 24,
      reserveAmmo: 120, reloadMs: 2100, reloadEmptyMs: 2600, moveSpeedMult: 1.0, recoilVert: 0.9, recoilHoriz: 0.55,
      hipSpread: 3.5, soundRange: 80 }),
    zoneMult: ZONES_STD, ...attach('smg'),
    model: model({ body: 'smg', length: 0.64, barrelLength: 0.26, magType: 'curved', stock: 'skeletal', handguard: 'quad',
      primaryColor: '#4b4a40', secondaryColor: '#c2b280' }),
    sound: snd('smg', 0.9, 0.7, 0.4),
    unlockLevel: 20, cost: 3,
    description: 'Subfusil de calibre grande: 3 impactos a quemarropa. Retroceso exigente y alcance muy corto.',
  },
  // ======================= FRANCOTIRADORES =======================
  {
    id: 'atlas_r', name: 'Atlas R', class: 'sniper', slot: 'primary', fireMode: 'bolt',
    stats: stats(SNIPER_BASE, {}),
    zoneMult: zones(2.5), ...attach('sniper'),
    model: model({ body: 'sniper', length: 1.2, barrelLength: 0.7, magType: 'box', stock: 'heavy', handguard: 'slim',
      primaryColor: '#3a4030', secondaryColor: '#1a1a1a', details: ['scope_mount', 'bolt_handle'] }),
    sound: snd('sniper', 0.8, 0.95, 0.9),
    unlockLevel: 3, cost: 4,
    description: 'Fusil de cerrojo: una bala al torso o cabeza a cualquier distancia; dos a las extremidades.',
  },
  {
    id: 'longinus_sa50', name: 'Longinus SA-50', class: 'sniper', slot: 'primary', fireMode: 'semi',
    stats: stats(SNIPER_BASE, { damage: 75, minDamage: 55, rangeStart: 35, rangeEnd: 80, rpm: 150, magSize: 10,
      reserveAmmo: 40, reloadMs: 2800, reloadEmptyMs: 3200, adsMs: 330, moveSpeedMult: 0.92, adsMoveMult: 0.65,
      switchMs: 600, sprintToFireMs: 380, recoilHoriz: 0.5, adsZoom: 0.33, soundRange: 110 }),
    zoneMult: zones(2.2), ...attach('sniper'),
    model: model({ body: 'sniper', length: 1.1, barrelLength: 0.62, magType: 'box', stock: 'skeletal', handguard: 'quad',
      primaryColor: '#c2b280', secondaryColor: '#2b2b2b', details: ['scope_mount'] }),
    sound: snd('sniper', 0.9, 0.8, 0.8),
    unlockLevel: 30, cost: 4,
    description: 'Francotirador semiautomático: dos impactos al torso, uno a la cabeza. Permite repetir el disparo.',
  },
  // ======================= ESCOPETAS =======================
  {
    id: 'striker_m3', name: 'Striker M3', class: 'shotgun', slot: 'primary', fireMode: 'semi',
    pellets: 8,
    stats: stats(SHOTGUN_BASE, {}),
    zoneMult: zones(1.3), ...attach('shotgun'),
    model: model({ body: 'shotgun_pump', length: 1.0, barrelLength: 0.55, magType: 'tube', stock: 'fixed', handguard: 'slim',
      primaryColor: '#3a3226', secondaryColor: '#7b6a45', details: ['pump_slide'] }),
    sound: snd('shotgun', 0.9, 0.9, 0.5),
    unlockLevel: 4, cost: 3,
    description: 'Escopeta de corredera: mata de un disparo hasta 6 m, inútil pasados 18 m.',
  },
  {
    id: 'phantom_12', name: 'Phantom 12', class: 'shotgun', slot: 'primary', fireMode: 'semi',
    pellets: 8,
    stats: stats(SHOTGUN_BASE, { damage: 13, minDamage: 2, rangeStart: 4, rangeEnd: 15, maxRange: 55, rpm: 260,
      magSize: 8, reserveAmmo: 40, reloadMs: 3000, reloadEmptyMs: 3400, adsMs: 230, moveSpeedMult: 0.93,
      recoilVert: 1.5, hipSpread: 6, soundRange: 90 }),
    zoneMult: zones(1.3), ...attach('shotgun'),
    model: model({ body: 'shotgun_auto', length: 0.95, barrelLength: 0.5, magType: 'box', stock: 'folding', handguard: 'shroud',
      primaryColor: '#1d1f21', secondaryColor: '#4b5320' }),
    sound: snd('shotgun', 1.0, 1.0, 0.45),
    unlockLevel: 26, cost: 3,
    description: 'Escopeta semiautomática de cadencia alta. Dos disparos seguidos limpian una habitación.',
  },
  // ======================= AMETRALLADORAS LIGERAS =======================
  {
    id: 'bastion_lm5', name: 'Bastion LM-5', class: 'lmg', slot: 'primary', fireMode: 'auto',
    stats: stats(LMG_BASE, {}),
    zoneMult: ZONES_STD, ...attach('lmg'),
    model: model({ body: 'lmg', length: 1.05, barrelLength: 0.5, magType: 'belt', stock: 'fixed', handguard: 'heavy',
      primaryColor: '#4b5320', secondaryColor: '#202020', details: ['bipod', 'carry_handle'] }),
    sound: snd('lmg', 0.9, 0.8, 0.6),
    unlockLevel: 4, cost: 4,
    description: 'Ametralladora con cargador de 100 balas. Lenta de apuntar y de mover, pero sostiene el fuego.',
  },
  {
    id: 'anvil_hg', name: 'Anvil HG', class: 'lmg', slot: 'primary', fireMode: 'auto',
    stats: stats(LMG_BASE, { damage: 34, minDamage: 26, rangeStart: 18, rangeEnd: 45, rpm: 520, magSize: 75,
      reserveAmmo: 150, reloadMs: 5600, reloadEmptyMs: 6200, adsMs: 450, recoilVert: 1.0, recoilHoriz: 0.7,
      soundRange: 110 }),
    zoneMult: ZONES_STD, ...attach('lmg'),
    model: model({ body: 'lmg', length: 1.0, barrelLength: 0.48, magType: 'drum', stock: 'heavy', handguard: 'quad',
      primaryColor: '#4a4f55', secondaryColor: '#8a7f5a' }),
    sound: snd('lmg', 0.75, 1.0, 0.7),
    unlockLevel: 18, cost: 4,
    description: 'Ametralladora de tambor y calibre pesado: 3 impactos al torso, retroceso enorme.',
  },
  // ======================= TÁCTICAS (DMR) =======================
  {
    id: 'vectoris', name: 'Vectoris', class: 'tactical', slot: 'primary', fireMode: 'burst',
    burstCount: 3, burstDelayMs: 200,
    stats: stats(TAC_BASE, {}),
    zoneMult: zones(1.5), ...attach('tactical'),
    model: model({ body: 'dmr', length: 0.95, barrelLength: 0.5, magType: 'box', stock: 'fixed', handguard: 'quad',
      primaryColor: '#3b3f44', secondaryColor: '#b8a77a', details: ['top_rail'] }),
    sound: snd('rifle', 0.95, 0.7, 0.6),
    unlockLevel: 3, cost: 3,
    description: 'Fusil táctico de ráfagas de tres balas. Dos ráfagas de cerca, precisión excelente a media distancia.',
  },
  {
    id: 'sentinel_sd8', name: 'Sentinel SD-8', class: 'tactical', slot: 'primary', fireMode: 'semi',
    stats: stats(TAC_BASE, { damage: 42, minDamage: 34, rangeStart: 35, rangeEnd: 80, maxRange: 300, rpm: 240,
      magSize: 12, reserveAmmo: 60, reloadMs: 2600, reloadEmptyMs: 3000, adsMs: 250, moveSpeedMult: 0.93,
      recoilVert: 1.2, recoilRecovery: 9, hipSpread: 6, adsSpread: 0.02, adsZoom: 0.6, soundRange: 100 }),
    zoneMult: zones(1.6), ...attach('tactical'),
    model: model({ body: 'dmr', length: 1.02, barrelLength: 0.56, magType: 'box', stock: 'skeletal', handguard: 'slim',
      primaryColor: '#2b2f33', secondaryColor: '#6b7a4f', details: ['scope_mount'] }),
    sound: snd('rifle', 0.8, 0.85, 0.75),
    unlockLevel: 23, cost: 3,
    description: 'Fusil de tirador designado semiautomático: tres impactos al torso, dos a la cabeza.',
  },
  // ======================= PISTOLAS =======================
  {
    id: 'sparrow_p9', name: 'Sparrow P9', class: 'pistol', slot: 'secondary', fireMode: 'semi',
    stats: stats(PISTOL_BASE, {}),
    zoneMult: ZONES_STD, ...attach('pistol'),
    model: model({ body: 'pistol', length: 0.2, barrelLength: 0.11, magType: 'pistol', stock: 'none', handguard: 'slim',
      primaryColor: '#1f2124', secondaryColor: '#5c5c5c' }),
    sound: snd('pistol', 1.1, 0.5, 0.3),
    unlockLevel: 1, cost: 1,
    description: 'Pistola reglamentaria semiautomática. Cambio rápido, cargador generoso.',
  },
  {
    id: 'raven_k2', name: 'Raven K2', class: 'pistol', slot: 'secondary', fireMode: 'auto',
    stats: stats(PISTOL_BASE, { damage: 20, minDamage: 13, rangeStart: 8, rangeEnd: 22, maxRange: 70, rpm: 950,
      magSize: 20, reserveAmmo: 100, reloadMs: 1700, reloadEmptyMs: 2100, adsMs: 130, recoilVert: 0.9,
      recoilHoriz: 0.7, hipSpread: 5, adsSpread: 0.2, soundRange: 65 }),
    zoneMult: ZONES_STD, ...attach('pistol'),
    model: model({ body: 'machine_pistol', length: 0.26, barrelLength: 0.13, magType: 'pistol', stock: 'none', handguard: 'slim',
      primaryColor: '#3a3226', secondaryColor: '#1a1a1a' }),
    sound: snd('pistol', 1.3, 0.4, 0.25),
    unlockLevel: 11, cost: 1,
    description: 'Pistola ametralladora automática. Cadencia altísima y dispersión alta: solo para emergencias cercanas.',
  },
  {
    id: 'hades_44', name: 'Hades 44', class: 'pistol', slot: 'secondary', fireMode: 'semi',
    stats: stats(PISTOL_BASE, { damage: 38, minDamage: 30, rangeStart: 15, rangeEnd: 40, maxRange: 120, rpm: 160,
      magSize: 6, reserveAmmo: 36, reloadMs: 3000, reloadEmptyMs: 3000, adsMs: 170, moveSpeedMult: 1.0,
      switchMs: 350, recoilVert: 1.6, recoilHoriz: 0.8, recoilRecovery: 8, adsZoom: 0.9, soundRange: 95 }),
    zoneMult: zones(2.7), ...attach('pistol', ['magazine']),
    model: model({ body: 'revolver', length: 0.28, barrelLength: 0.15, magType: 'pistol', stock: 'none', handguard: 'slim',
      primaryColor: '#4a4f55', secondaryColor: '#5a3d24', details: ['wood_grip'] }),
    sound: snd('magnum', 0.8, 1.0, 0.6),
    unlockLevel: 15, cost: 2,
    description: 'Revólver magnum: tres impactos al torso y muerte instantánea con un disparo a la cabeza.',
  },
];

export const WEAPON_BY_ID: Record<string, WeaponDef> = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));

// ============================================================
// Utilidades de daño (usadas por tests, bots y UI)
// ============================================================

/** Daño por bala/perdigón a `distance` metros en la zona indicada (caída lineal). */
export function weaponDamageAt(def: WeaponDef, distance: number, zone: HitZone = 'chest'): number {
  const { damage, minDamage, rangeStart, rangeEnd } = def.stats;
  let base: number;
  if (distance <= rangeStart) base = damage;
  else if (distance >= rangeEnd) base = minDamage;
  else base = damage + ((minDamage - damage) * (distance - rangeStart)) / (rangeEnd - rangeStart);
  return base * def.zoneMult[zone];
}

/** Número de proyectiles (balas/perdigones) necesarios para matar. */
export function bulletsToKill(def: WeaponDef, distance: number, zone: HitZone = 'chest', health = 100): number {
  const d = weaponDamageAt(def, distance, zone);
  return Math.ceil(health / d - 1e-9);
}

/** Disparos necesarios (las escopetas cuentan todos los perdigones impactando). */
export function shotsToKill(def: WeaponDef, distance: number, zone: HitZone = 'chest', health = 100): number {
  return Math.ceil(bulletsToKill(def, distance, zone, health) / (def.pellets ?? 1));
}

/** Tiempo (ms) hasta matar con todos los disparos impactando (sin contar el primer disparo inmediato). */
export function timeToKillMs(def: WeaponDef, distance: number, zone: HitZone = 'chest', health = 100): number {
  const bullets = bulletsToKill(def, distance, zone, health);
  const shots = Math.ceil(bullets / (def.pellets ?? 1));
  if (shots <= 1) return 0;
  if (def.fireMode === 'burst') {
    const n = def.burstCount ?? 3;
    const perBullet = 60000 / def.stats.rpm;
    const fullBursts = Math.floor((bullets - 1) / n);
    const rest = (bullets - 1) % n;
    return fullBursts * ((n - 1) * perBullet + (def.burstDelayMs ?? 0)) + rest * perBullet;
  }
  return (shots - 1) * (60000 / def.stats.rpm);
}
