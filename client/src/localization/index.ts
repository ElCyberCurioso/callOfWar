/** i18n mínimo: t(key, params). Español por defecto. */
import { applyContentLanguage } from './content';
import { STRINGS } from './strings';

export type Lang = 'es' | 'en';
type Dict = Record<string, string>;

function build(i: 0 | 1): Dict {
  const d: Dict = {};
  for (const [k, v] of Object.entries(STRINGS)) d[k] = v[i];
  return d;
}
export const es: Dict = build(0);
export const en: Dict = build(1);
const dicts: Record<Lang, Dict> = { es, en };

let lang: Lang = 'es';
const listeners = new Set<(l: Lang) => void>();

export function getLanguage(): Lang { return lang; }
export function setLanguage(l: Lang): void {
  if (l !== 'es' && l !== 'en') return;
  if (l === lang) return;
  lang = l;
  applyContentLanguage(l);
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  for (const cb of [...listeners]) cb(l);
}
export function onLanguageChange(cb: (l: Lang) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
export function detectLanguage(nav: { language?: string } = typeof navigator !== 'undefined' ? navigator : {}): Lang {
  return (nav.language ?? 'es').toLowerCase().startsWith('en') ? 'en' : 'es';
}

export function format(s: string, params?: Record<string, string | number>): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export function t(key: string, params?: Record<string, string | number>): string {
  const s = dicts[lang][key] ?? dicts.es[key];
  if (s === undefined) return key;
  return format(s, params);
}
export function hasKey(key: string): boolean { return key in es; }
