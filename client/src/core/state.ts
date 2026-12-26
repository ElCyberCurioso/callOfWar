/** Estado global de la aplicación: ajustes, perfil, clases, preferencias. Autoguardado con debounce. */
import type { ClassLoadout, WeaponLoadout } from '@zf/shared/types/content';
import { DEFAULT_CAMO_ID, DEFAULT_CLASSES, MAX_CUSTOM_CLASSES, sanitizeLoadout, CLASS_BUDGET } from '@zf/shared/content/index';
import { levelFromXp } from '@zf/shared/content/index';
import type { UnlockContext } from '@zf/shared/content/types';
import { WEAPON_MAX_LEVEL, weaponLevelFromXp } from '@zf/shared/content/index';
import { Emitter } from './emitter';
import { Repos, sanitizeSocial, type BlockLists, type RangeRecord, type RecentPlayer, type SocialPrefs, type UiPrefs } from '../persistence/repos';
import { mergeTestRecord, type RangeTestBook, type RangeTestRecord, type SkillTestResult } from '../range/records';
import { MemoryStore } from '../persistence/kv';
import { defaultSettings, sanitizeSettings, type Settings } from '../settings/model';
import { createProfile, type ProfileData } from '../progression/model';
import { detectLanguage, setLanguage } from '../localization';
import { detectRecommendedPreset } from '../engine/graphicsSettings';
import { probeGl } from '../engine/glProbe';

interface StateEvents { settings: Settings; profile: ProfileData; classes: Array<ClassLoadout | null>; prefs: UiPrefs; blocks: BlockLists; social: SocialPrefs }

let repos: Repos = new Repos(new MemoryStore());
let settings: Settings = defaultSettings();
let profile: ProfileData = createProfile('');
let classes: Array<ClassLoadout | null> = Array.from({ length: MAX_CUSTOM_CLASSES }, () => null);
let prefs: UiPrefs = { activeClass: 'default_assault' };
let range: Record<string, RangeRecord> = {};
let rangeTests: RangeTestBook = {};
let recent: RecentPlayer[] = [];
let blocks: BlockLists = { muted: [], blocked: [], ids: [] };
let social: SocialPrefs = sanitizeSocial(null);
let adminTokens: Record<string, string> = {};
export const stateEvents = new Emitter<StateEvents>();
let storageKind = 'memory';

export async function initState(): Promise<void> {
  repos = await Repos.open();
  storageKind = repos.store.kind;
  settings = await repos.loadSettings(detectLanguage(), detectRecommendedPreset(probeGl()));
  profile = await repos.loadProfile();
  classes = await repos.loadClasses();
  prefs = await repos.loadPrefs();
  range = await repos.loadRange();
  rangeTests = await repos.loadRangeTests();
  recent = await repos.loadRecent();
  blocks = await repos.loadBlocks();
  social = await repos.loadSocial();
  adminTokens = await repos.loadAdminTokens();
  setLanguage(settings.language);
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => void repos.flush());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void repos.flush(); });
  }
}
export function storageBackend(): string { return storageKind; }

// ---- Ajustes
export const getSettings = (): Settings => settings;
export function updateSettings(fn: (s: Settings) => void): Settings {
  const next = structuredClone(settings);
  fn(next);
  settings = sanitizeSettings(next, settings.language);
  repos.saveSettings(() => settings);
  stateEvents.emit('settings', settings);
  return settings;
}
export function replaceSettings(s: Settings): void { settings = sanitizeSettings(s); repos.saveSettings(() => settings); stateEvents.emit('settings', settings); }

// ---- Perfil
export const getProfile = (): ProfileData => profile;
export function updateProfile(fn: (p: ProfileData) => ProfileData | void): ProfileData {
  const res = fn(profile);
  profile = { ...(res ?? profile), updatedAt: Date.now() };
  repos.saveProfile(() => profile);
  stateEvents.emit('profile', profile);
  return profile;
}
export function setProfile(p: ProfileData): void { profile = p; repos.saveProfile(() => profile); stateEvents.emit('profile', profile); }
export function levelInfo(): { level: number; frac: number; xpIntoLevel: number; xpForNext: number } {
  const l = levelFromXp(profile.xp);
  const span = l.xpIntoLevel + l.xpForNext;
  return { level: l.level, frac: span > 0 ? l.xpIntoLevel / span : 1, xpIntoLevel: l.xpIntoLevel, xpForNext: l.xpForNext };
}
export function weaponLevels(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, xp] of Object.entries(profile.weaponXp)) out[id] = Math.min(WEAPON_MAX_LEVEL, weaponLevelFromXp(xp).level);
  return out;
}
export function unlockCtx(unlockAll = false): UnlockContext {
  return { level: levelInfo().level, prestige: profile.prestige, weaponLevels: weaponLevels(), unlockAll };
}

// ---- Clases
export const getCustomClasses = (): Array<ClassLoadout | null> => classes;
export const customClassId = (i: number): string => `custom_${i + 1}`;
export function allClassesForPicker(): ClassLoadout[] {
  return [...classes.filter((c): c is ClassLoadout => c !== null), ...DEFAULT_CLASSES];
}
export function findClass(id: string): ClassLoadout | undefined {
  return classes.find((c) => c?.id === id) ?? DEFAULT_CLASSES.find((c) => c.id === id);
}
export function setCustomClass(i: number, c: ClassLoadout | null): void {
  if (i < 0 || i >= MAX_CUSTOM_CLASSES) return;
  classes = classes.map((x, k) => (k === i ? c : x));
  repos.saveClasses(() => classes);
  stateEvents.emit('classes', classes);
}
/** Clase elegida, sin recortar por desbloqueos (el servidor aplica los suyos). */
export function chosenClass(): ClassLoadout {
  return findClass(prefs.activeClass) ?? (DEFAULT_CLASSES[0] as ClassLoadout);
}
let roomUnlock: (() => boolean) | null = null;
/** Regla «todo desbloqueado» de la sala abierta (la fija `game/roomLoadout`); null = sin sala. */
export function setRoomUnlockRule(fn: (() => boolean) | null): void { roomUnlock = fn; }
export const roomUnlocksAll = (): boolean => roomUnlock?.() ?? false;
/** Un arma tal como la lleva la clase activa; si no la lleva, sin accesorios y con su camuflaje guardado. */
export function weaponConfig(id: string): WeaponLoadout {
  const a = activeClass();
  const own = [a.primary, a.secondary].find((x) => x.weaponId === id);
  return own ? { ...own, attachments: [...own.attachments] } : { weaponId: id, attachments: [], camo: getProfile().weaponCamos[id] ?? DEFAULT_CAMO_ID };
}
/** Clase elegida tal como la aceptará el servidor: dentro de una sala, según la regla de esa sala. */
export function activeClass(unlockAll = roomUnlocksAll()): ClassLoadout {
  return sanitizeLoadout(chosenClass(), unlockCtx(unlockAll));
}
export { CLASS_BUDGET };

// ---- Preferencias UI
export const getPrefs = (): UiPrefs => prefs;
export function updatePrefs(patch: Partial<UiPrefs>): void {
  prefs = { ...prefs, ...patch };
  repos.savePrefs(() => prefs);
  stateEvents.emit('prefs', prefs);
}

// ---- Campo de tiro / recientes / bloqueos / tokens
export const getRangeTestRecords = (): RangeTestBook => rangeTests;
/** Registra el resultado de una prueba de habilidad; devuelve si es récord y el récord vigente. */
export function saveRangeTestResult(r: SkillTestResult): { best: boolean; record: RangeTestRecord } {
  const m = mergeTestRecord(rangeTests[r.testId], r, Date.now());
  rangeTests = { ...rangeTests, [r.testId]: m.record };
  repos.saveRangeTests(() => rangeTests);
  return m;
}

export const getRangeRecords = (): Record<string, RangeRecord> => range;
export function saveRangeRecord(r: RangeRecord): void {
  const prev = range[r.weaponId];
  range = { ...range, [r.weaponId]: prev ? { ...r, bestScore: Math.max(prev.bestScore, r.bestScore), bestAccuracy: Math.max(prev.bestAccuracy, r.bestAccuracy), bestTtkMs: prev.bestTtkMs > 0 ? Math.min(prev.bestTtkMs, r.bestTtkMs || prev.bestTtkMs) : r.bestTtkMs, runs: prev.runs + 1 } : r };
  repos.saveRange(() => range);
}
/** Sustituye todos los récords (campo de tiro y pruebas): lo usa la cuenta local. */
export function replaceRecords(r: Record<string, RangeRecord>, tests: RangeTestBook): void {
  range = r;
  rangeTests = tests;
  repos.saveRange(() => range);
  repos.saveRangeTests(() => rangeTests);
}
export const getRecent = (): RecentPlayer[] => recent;
export function addRecent(p: RecentPlayer): void {
  recent = [p, ...recent.filter((x) => x.name !== p.name && (!p.profileId || x.profileId !== p.profileId))].slice(0, 50);
  repos.saveRecent(() => recent);
}
export const getBlocks = (): BlockLists => blocks;
export function toggleBlock(kind: 'muted' | 'blocked', name: string): boolean {
  const list = blocks[kind];
  const has = list.includes(name);
  blocks = { ...blocks, [kind]: has ? list.filter((n) => n !== name) : [...list, name] };
  repos.saveBlocks(() => blocks);
  stateEvents.emit('blocks', blocks);
  return !has;
}
/** Bloquea o desbloquea en este dispositivo; con perfil conocido también vale si cambia de nombre. */
export function setBlocked(name: string, profileId: string | undefined, on: boolean): void {
  const without = blocks.blocked.filter((n) => n !== name);
  const ids = blocks.ids.filter((i) => i !== profileId);
  blocks = { ...blocks, blocked: on ? [...without, name] : without, ids: on && profileId ? [...ids, profileId] : ids };
  repos.saveBlocks(() => blocks);
  stateEvents.emit('blocks', blocks);
}
export const isBlocked = (name: string, profileId?: string): boolean => blocks.blocked.includes(name) || (!!profileId && blocks.ids.includes(profileId));
export const isMuted = (name: string, profileId?: string): boolean => blocks.muted.includes(name) || isBlocked(name, profileId);

// ---- Preferencias sociales (presencia, atajos, voz, torneos recientes)
export const getSocial = (): SocialPrefs => social;
export function updateSocial(patch: Partial<SocialPrefs>): void {
  social = sanitizeSocial({ ...social, ...patch });
  repos.saveSocial(() => social);
  stateEvents.emit('social', social);
}
export const getAdminToken = (code: string): string | undefined => adminTokens[code];
export function setAdminToken(code: string, token: string): void {
  adminTokens = { ...adminTokens, [code]: token };
  repos.saveAdminTokens(() => adminTokens);
}
export function flushState(): Promise<void> { return repos.flush(); }
