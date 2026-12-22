/** Modelo de ajustes, valores por defecto, validación y migración. Puro (testeable en node). */
import { resolveGraphics, type GraphicsSettings } from '../engine/graphicsSettings';

export const SETTINGS_VERSION = 2;

export type Lang = 'es' | 'en';
export type ColorblindMode = 'none' | 'deuteranopia' | 'protanopia' | 'tritanopia';
export type CrosshairStyle = 'cross' | 'tcross' | 'dot' | 'circle' | 'chevron';
export type HoldToggle = 'hold' | 'toggle';

export const ACTIONS = [
  'forward', 'back', 'left', 'right', 'sprint', 'jump', 'crouch', 'prone', 'fire', 'ads', 'reload',
  'interact', 'melee', 'lethal', 'tactical', 'ability', 'weapon1', 'weapon2', 'streak1', 'streak2',
  'streak3', 'inspect', 'chat', 'teamChat', 'scoreboard', 'pause', 'quickMessage', 'ping',
] as const;
export type ActionId = (typeof ACTIONS)[number];
export type Bindings = Record<ActionId, string>;

export const DEFAULT_BINDINGS: Readonly<Bindings> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', sprint: 'ShiftLeft', jump: 'Space',
  crouch: 'ControlLeft', prone: 'KeyZ', fire: 'Mouse0', ads: 'Mouse2', reload: 'KeyR', interact: 'KeyF',
  melee: 'KeyV', lethal: 'KeyG', tactical: 'KeyQ', ability: 'KeyE', weapon1: 'Digit1', weapon2: 'Digit2',
  streak1: 'Digit3', streak2: 'Digit4', streak3: 'Digit5', inspect: 'KeyX', chat: 'KeyT', teamChat: 'KeyY',
  scoreboard: 'Tab', pause: 'Escape', quickMessage: 'KeyB', ping: 'Mouse1',
};

export interface CrosshairSettings {
  style: CrosshairStyle;
  color: string;
  size: number;
  gap: number;
  thickness: number;
  dot: boolean;
  outline: boolean;
  opacity: number;
}

/** Colores propios del HUD; `null` = el de la paleta (daltonismo) o el de serie. */
export interface HudColors { ally: string | null; enemy: string | null; objective: string | null; accent: string | null }
export const HUD_COLOR_KEYS = ['ally', 'enemy', 'objective', 'accent'] as const;

export interface Settings {
  version: number;
  language: Lang;
  graphics: GraphicsSettings & { fullscreen: boolean };
  controls: {
    sensitivity: number;
    adsSensitivityMult: number;
    invertY: boolean;
    autoSprint: boolean;
    adsMode: HoldToggle;
    crouchMode: HoldToggle;
    bindings: Bindings;
  };
  audio: { master: number; sfx: number; music: number; ambient: number; ui: number; voice: number };
  accessibility: {
    colorblind: ColorblindMode;
    crosshair: CrosshairSettings;
    hudScale: number;
    hudOpacity: number;
    hudColors: HudColors;
    reducedHud: boolean;
    highContrast: boolean;
    reduceCameraMotion: boolean;
    reduceFlashes: boolean;
    motionBlur: boolean;
    subtitles: boolean;
    visualSoundIndicators: boolean;
    /** No reproducir la killcam (queda el resumen de texto). */
    skipKillcam: boolean;
    /** Pasar directamente a los resultados (la mejor jugada se puede ver desde ahí). */
    skipBestPlay: boolean;
  };
  network: { showPing: boolean; autoReconnect: boolean };
}

export function defaultSettings(lang: Lang = 'es'): Settings {
  return {
    version: SETTINGS_VERSION,
    language: lang,
    graphics: { ...resolveGraphics({ preset: 'medium' }), fullscreen: false },
    controls: {
      sensitivity: 1, adsSensitivityMult: 0.8, invertY: false, autoSprint: false, adsMode: 'hold',
      crouchMode: 'hold', bindings: { ...DEFAULT_BINDINGS },
    },
    audio: { master: 0.8, sfx: 1, music: 0.6, ambient: 0.8, ui: 0.8, voice: 1 },
    accessibility: {
      colorblind: 'none',
      crosshair: { style: 'cross', color: '#e6e4df', size: 10, gap: 4, thickness: 2, dot: false, outline: true, opacity: 0.9 },
      hudScale: 1, hudOpacity: 1, hudColors: { ally: null, enemy: null, objective: null, accent: null }, reducedHud: false, highContrast: false, reduceCameraMotion: false,
      reduceFlashes: false, motionBlur: false, subtitles: false, visualSoundIndicators: false, skipKillcam: false, skipBestPlay: false,
    },
    network: { showPing: true, autoReconnect: true },
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const num = (v: unknown, d: number, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d;
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
const colorOrNull = (v: unknown): string | null => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : null);
const color = (v: unknown, d: string): string => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);

/** Migra versiones antiguas al formato actual (sobre un objeto desconocido). */
export function migrateSettings(raw: unknown): unknown {
  if (!isObj(raw)) return {};
  const r: Record<string, unknown> = { ...raw };
  const v = typeof r.version === 'number' ? r.version : 0;
  if (v < 2) {
    // v1: accessibility.crosshairColor plano y 'sensitivity' en la raíz.
    if (typeof r.sensitivity === 'number' && !isObj(r.controls)) r.controls = { sensitivity: r.sensitivity };
    const acc = isObj(r.accessibility) ? { ...r.accessibility } : {};
    if (typeof acc.crosshairColor === 'string' && !isObj(acc.crosshair)) acc.crosshair = { color: acc.crosshairColor };
    r.accessibility = acc;
  }
  r.version = SETTINGS_VERSION;
  return r;
}

/** Valida/normaliza cualquier entrada (rellenando con defaults y limitando rangos). */
export function sanitizeSettings(input: unknown, fallbackLang: Lang = 'es'): Settings {
  const raw = migrateSettings(input) as Record<string, unknown>;
  const d = defaultSettings(fallbackLang);
  const g = isObj(raw.graphics) ? raw.graphics : {};
  const c = isObj(raw.controls) ? raw.controls : {};
  const a = isObj(raw.audio) ? raw.audio : {};
  const x = isObj(raw.accessibility) ? raw.accessibility : {};
  const ch = isObj(x.crosshair) ? x.crosshair : {};
  const hc = isObj(x.hudColors) ? x.hudColors : {};
  const n = isObj(raw.network) ? raw.network : {};
  const rb = isObj(c.bindings) ? c.bindings : {};

  const bindings = { ...DEFAULT_BINDINGS } as Bindings;
  for (const act of ACTIONS) {
    const b = rb[act];
    if (typeof b === 'string' && b.length > 0 && b.length < 24) bindings[act] = b;
  }
  // Si el conjunto tiene conflictos (datos corruptos) se restauran los defaults de las acciones en conflicto.
  for (const group of findConflicts(bindings)) for (const act of group.actions) bindings[act] = DEFAULT_BINDINGS[act];

  const graphics = {
    ...resolveGraphics(g as Partial<GraphicsSettings>),
    fullscreen: bool(g.fullscreen, false),
  };
  const acc = d.accessibility;
  const out: Settings = {
    version: SETTINGS_VERSION,
    language: pick(raw.language, ['es', 'en'] as const, fallbackLang),
    graphics,
    controls: {
      sensitivity: num(c.sensitivity, d.controls.sensitivity, 0.05, 5),
      adsSensitivityMult: num(c.adsSensitivityMult, d.controls.adsSensitivityMult, 0.1, 2),
      invertY: bool(c.invertY, false),
      autoSprint: bool(c.autoSprint, false),
      adsMode: pick(c.adsMode, ['hold', 'toggle'] as const, 'hold'),
      crouchMode: pick(c.crouchMode, ['hold', 'toggle'] as const, 'hold'),
      bindings,
    },
    audio: {
      master: num(a.master, d.audio.master, 0, 1), sfx: num(a.sfx, d.audio.sfx, 0, 1),
      music: num(a.music, d.audio.music, 0, 1), ambient: num(a.ambient, d.audio.ambient, 0, 1),
      ui: num(a.ui, d.audio.ui, 0, 1), voice: num(a.voice, d.audio.voice, 0, 1),
    },
    accessibility: {
      colorblind: pick(x.colorblind, ['none', 'deuteranopia', 'protanopia', 'tritanopia'] as const, 'none'),
      crosshair: {
        style: pick(ch.style, ['cross', 'tcross', 'dot', 'circle', 'chevron'] as const, 'cross'),
        color: color(ch.color, acc.crosshair.color),
        size: num(ch.size, acc.crosshair.size, 2, 40),
        gap: num(ch.gap, acc.crosshair.gap, 0, 30),
        thickness: num(ch.thickness, acc.crosshair.thickness, 1, 8),
        dot: bool(ch.dot, false),
        outline: bool(ch.outline, true),
        opacity: num(ch.opacity, acc.crosshair.opacity, 0.1, 1),
      },
      hudScale: num(x.hudScale, 1, 0.6, 1.6),
      hudOpacity: num(x.hudOpacity, 1, 0.3, 1),
      hudColors: { ally: colorOrNull(hc.ally), enemy: colorOrNull(hc.enemy), objective: colorOrNull(hc.objective), accent: colorOrNull(hc.accent) },
      reducedHud: bool(x.reducedHud, false),
      highContrast: bool(x.highContrast, false),
      reduceCameraMotion: bool(x.reduceCameraMotion, graphics.reduceMotion),
      reduceFlashes: bool(x.reduceFlashes, graphics.reduceFlashes),
      motionBlur: bool(x.motionBlur, false),
      subtitles: bool(x.subtitles, false),
      visualSoundIndicators: bool(x.visualSoundIndicators, false),
      skipKillcam: bool(x.skipKillcam, false),
      skipBestPlay: bool(x.skipBestPlay, false),
    },
    network: { showPing: bool(n.showPing, true), autoReconnect: bool(n.autoReconnect, true) },
  };
  // El motor lee estas dos banderas desde graphics: mantenerlas sincronizadas.
  out.graphics.reduceMotion = out.accessibility.reduceCameraMotion;
  out.graphics.reduceFlashes = out.accessibility.reduceFlashes;
  return out;
}

// ---------------- Atajos ----------------
export interface BindingConflict { code: string; actions: ActionId[] }

export function findConflicts(b: Bindings): BindingConflict[] {
  const by = new Map<string, ActionId[]>();
  for (const act of ACTIONS) {
    const code = b[act];
    if (!code) continue;
    const arr = by.get(code) ?? [];
    arr.push(act);
    by.set(code, arr);
  }
  return [...by.entries()].filter(([, a]) => a.length > 1).map(([code, actions]) => ({ code, actions }));
}

/** Acción que ya usa `code` (distinta de `action`), si existe. */
export function conflictFor(b: Bindings, action: ActionId, code: string): ActionId | null {
  for (const act of ACTIONS) if (act !== action && b[act] === code) return act;
  return null;
}

/** Reasigna; si hay conflicto con `swap` intercambia las teclas, si no devuelve el conflicto sin cambiar. */
export function rebind(
  b: Bindings, action: ActionId, code: string, swap = false,
): { bindings: Bindings; conflict: ActionId | null } {
  const conflict = conflictFor(b, action, code);
  if (conflict && !swap) return { bindings: b, conflict };
  const next = { ...b };
  if (conflict) next[conflict] = b[action];
  next[action] = code;
  return { bindings: next, conflict };
}

export function codeLabel(code: string): string {
  if (code.startsWith('Mouse')) return ['LMB', 'MMB', 'RMB'][Number(code.slice(5))] ?? `Mouse ${code.slice(5)}`;
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    ShiftLeft: 'Shift', ShiftRight: 'R-Shift', ControlLeft: 'Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'Alt', Space: 'Space',
    Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Tab: 'Tab', Enter: 'Enter',
  };
  return map[code] ?? code;
}

export const COLORBLIND_PALETTES: Record<ColorblindMode, { ally: string; enemy: string; objective: string }> = {
  none: { ally: '#3cc8e6', enemy: '#e5484d', objective: '#f0a020' },
  deuteranopia: { ally: '#4aa3ff', enemy: '#ffb000', objective: '#e6e4df' },
  protanopia: { ally: '#4aa3ff', enemy: '#ffd23f', objective: '#e6e4df' },
  tritanopia: { ally: '#3cd6a0', enemy: '#ff5f8a', objective: '#f0a020' },
};

export const HUD_ACCENT = '#f0a020';
/** Colores vigentes del HUD: los propios y, donde no haya, los de la paleta elegida. */
export function hudPalette(s: Settings): Record<(typeof HUD_COLOR_KEYS)[number], string> {
  const base = COLORBLIND_PALETTES[s.accessibility.colorblind];
  const c = s.accessibility.hudColors;
  return { ally: c.ally ?? base.ally, enemy: c.enemy ?? base.enemy, objective: c.objective ?? base.objective, accent: c.accent ?? HUD_ACCENT };
}
