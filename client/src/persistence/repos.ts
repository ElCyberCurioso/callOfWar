/** Repositorios tipados sobre KVStore. Cada `load*` sanea y nunca lanza. */
import type { ClassLoadout } from '@zf/shared/types/content';
import { MAX_CUSTOM_CLASSES } from '@zf/shared/content/index';
import { SETTINGS_VERSION, sanitizeSettings, type Settings, type Lang } from '../settings/model';
import type { NamedGraphicsPreset } from '../engine/graphicsSettings';
import { createProfile, sanitizeProfile, type ProfileData } from '../progression/model';
import { sanitizeTestBook, type RangeTestBook } from '../range/records';
import { DebouncedSaver, openStore, runMigrations, type KVStore, type Migration } from './kv';

export const KEYS = {
  profile: 'profile', settings: 'settings', classes: 'classes', range: 'range', rangeTests: 'rangeTests', recent: 'recent',
  blocked: 'blocked', adminTokens: 'adminTokens', prefs: 'prefs', social: 'social',
} as const;

export interface RangeRecord { weaponId: string; bestScore: number; bestAccuracy: number; bestTtkMs: number; runs: number; at: number }
export interface RecentPlayer { name: string; at: number; roomCode?: string; profileId?: string }
export interface UiPrefs {
  activeClass: string;
  lastTraining?: Record<string, unknown>;
  lastRoom?: string;
  armoryWeapon?: string;
}
/** Por nombre, y además por perfil (`ids`) cuando el bloqueado tiene cuenta. */
export interface BlockLists { muted: string[]; blocked: string[]; ids: string[] }

export type SocialKey = 'talk' | 'voteYes' | 'voteNo';
/** Preferencias sociales. La voz no se guarda como «activada»: hay que activarla cada vez. */
export interface SocialPrefs {
  hidePresence: boolean;
  keys: Record<SocialKey, string>;
  voiceVolume: number;
  /** Volumen propio de cada jugador (por nombre), 0-1. */
  playerVolume: Record<string, number>;
  /** Torneos abiertos hace poco en este dispositivo. */
  tournaments: Array<{ code: string; name: string; at: number }>;
}
export const DEFAULT_SOCIAL_KEYS: Readonly<Record<SocialKey, string>> = { talk: 'KeyN', voteYes: 'KeyJ', voteNo: 'KeyK' };

export function sanitizeSocial(raw: unknown): SocialPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SocialPrefs>;
  const vol = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
  const keys = { ...DEFAULT_SOCIAL_KEYS };
  for (const k of Object.keys(keys) as SocialKey[]) {
    const v = (r.keys as Record<string, unknown> | undefined)?.[k];
    if (typeof v === 'string' && v.length > 0 && v.length < 24) keys[k] = v;
  }
  if (new Set(Object.values(keys)).size < 3) Object.assign(keys, DEFAULT_SOCIAL_KEYS);
  const playerVolume: Record<string, number> = {};
  if (r.playerVolume && typeof r.playerVolume === 'object') for (const [n, v] of Object.entries(r.playerVolume).slice(-200)) playerVolume[n] = vol(v, 1);
  return {
    hidePresence: r.hidePresence === true, keys, voiceVolume: vol(r.voiceVolume, 1), playerVolume,
    tournaments: Array.isArray(r.tournaments)
      ? r.tournaments.filter((x) => x && typeof x.code === 'string' && typeof x.name === 'string').slice(0, 20).map((x) => ({ code: x.code, name: x.name, at: Number(x.at) || 0 }))
      : [],
  };
}

export interface ClassBook { slots: Array<ClassLoadout | null> }

/** Migraciones del esquema del almacén (añadir al final). */
export const MIGRATIONS: Migration[] = [
  async () => { /* v1: esquema inicial */ },
];

export class Repos {
  readonly saver: DebouncedSaver;
  constructor(readonly store: KVStore, delayMs = 400) { this.saver = new DebouncedSaver(store, delayMs); }

  static async open(store?: KVStore): Promise<Repos> {
    const s = store ?? (await openStore());
    await runMigrations(s, MIGRATIONS).catch(() => 0);
    return new Repos(s);
  }

  private async read<T>(key: string): Promise<T | undefined> {
    try { return await this.store.get<T>(key); } catch { return undefined; }
  }

  async loadProfile(): Promise<ProfileData> {
    const raw = await this.read<unknown>(KEYS.profile);
    return raw === undefined ? createProfile('') : sanitizeProfile(raw);
  }
  saveProfile(get: () => ProfileData): void { this.saver.schedule(KEYS.profile, get); }

  /** `firstPreset`: calidad gráfica inicial si todavía no hay ajustes guardados. */
  async loadSettings(lang: Lang, firstPreset?: NamedGraphicsPreset): Promise<Settings> {
    const raw = await this.read<unknown>(KEYS.settings);
    return sanitizeSettings(raw === undefined && firstPreset ? { version: SETTINGS_VERSION, graphics: { preset: firstPreset } } : raw, lang);
  }
  saveSettings(get: () => Settings): void { this.saver.schedule(KEYS.settings, get); }

  async loadClasses(): Promise<Array<ClassLoadout | null>> {
    const raw = await this.read<unknown>(KEYS.classes);
    const arr = Array.isArray(raw) ? raw : [];
    const out: Array<ClassLoadout | null> = [];
    for (let i = 0; i < MAX_CUSTOM_CLASSES; i++) {
      const c = arr[i] as ClassLoadout | null | undefined;
      out.push(c && typeof c === 'object' && typeof c.id === 'string' && c.primary && c.secondary ? c : null);
    }
    return out;
  }
  saveClasses(get: () => Array<ClassLoadout | null>): void { this.saver.schedule(KEYS.classes, get); }

  async loadRange(): Promise<Record<string, RangeRecord>> {
    const r = await this.read<Record<string, RangeRecord>>(KEYS.range);
    return r && typeof r === 'object' ? r : {};
  }
  saveRange(get: () => Record<string, RangeRecord>): void { this.saver.schedule(KEYS.range, get); }

  async loadRangeTests(): Promise<RangeTestBook> { return sanitizeTestBook(await this.read<unknown>(KEYS.rangeTests)); }
  saveRangeTests(get: () => RangeTestBook): void { this.saver.schedule(KEYS.rangeTests, get); }

  async loadRecent(): Promise<RecentPlayer[]> {
    const r = await this.read<RecentPlayer[]>(KEYS.recent);
    return Array.isArray(r) ? r.slice(0, 50) : [];
  }
  saveRecent(get: () => RecentPlayer[]): void { this.saver.schedule(KEYS.recent, get); }

  async loadBlocks(): Promise<BlockLists> {
    const r = await this.read<BlockLists>(KEYS.blocked);
    return { muted: Array.isArray(r?.muted) ? r.muted : [], blocked: Array.isArray(r?.blocked) ? r.blocked : [], ids: Array.isArray(r?.ids) ? r.ids : [] };
  }
  saveBlocks(get: () => BlockLists): void { this.saver.schedule(KEYS.blocked, get); }

  async loadAdminTokens(): Promise<Record<string, string>> {
    const r = await this.read<Record<string, string>>(KEYS.adminTokens);
    return r && typeof r === 'object' ? r : {};
  }
  saveAdminTokens(get: () => Record<string, string>): void { this.saver.schedule(KEYS.adminTokens, get); }

  async loadPrefs(): Promise<UiPrefs> {
    const r = await this.read<UiPrefs>(KEYS.prefs);
    return { activeClass: 'default_assault', ...(r && typeof r === 'object' ? r : {}) };
  }
  savePrefs(get: () => UiPrefs): void { this.saver.schedule(KEYS.prefs, get); }

  async loadSocial(): Promise<SocialPrefs> { return sanitizeSocial(await this.read<unknown>(KEYS.social)); }
  saveSocial(get: () => SocialPrefs): void { this.saver.schedule(KEYS.social, get); }

  flush(): Promise<void> { return this.saver.flush(); }
}
