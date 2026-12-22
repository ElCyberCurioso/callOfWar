/**
 * Idioma del contenido. S/content está en español y lo comparten cliente y servidor; aquí se cambian `name` y
 * `description` de los propios objetos del catálogo al cambiar de idioma, así toda la interfaz los lee igual que
 * siempre. Solo textos: ni ids, ni valores, ni el ORDEN de las listas (los códigos de clase guardan posiciones).
 * El servidor y el Worker de la partida offline tienen su propia copia del módulo y no se enteran.
 */
import { ABILITIES, ATTACHMENTS, CAMOS, CARDS, CHALLENGES, DEFAULT_CLASSES, EMBLEMS, EQUIPMENT, GLOVES, MEDALS, MODES, MUTATORS, OPERATORS, PERKS, STREAKS, WEAPONS, WEAPON_BY_ID } from '@zf/shared/content/index';
import { CHALLENGE_TEMPLATES } from '@zf/shared/content/challenges';
import * as EN from './content.en';
import type { Entry, Table } from './content.en';

/** Escrituras preparadas: objeto, campo y sus dos textos ([español, inglés]). */
interface Swap { o: Record<string, string>; k: string; es: string; en: string }
let swaps: Swap[] | null = null;

function build(): Swap[] {
  const out: Swap[] = [];
  const put = (item: object, k: string, en: string | undefined): void => {
    const o = item as Record<string, string>;
    if (en !== undefined && typeof o[k] === 'string') out.push({ o, k, es: o[k], en });
  };
  const list = (items: readonly { id: string }[], table: Table, second = 'description'): void => {
    for (const x of items) { const e = table[x.id]; put(x, 'name', e?.[0]); put(x, second, e?.[1]); }
  };
  for (const w of WEAPONS) put(w, 'description', EN.WEAPON_DESC[w.id]);
  list(ATTACHMENTS, EN.ATTACHMENTS_EN); list(PERKS, EN.PERKS_EN); list(ABILITIES, EN.ABILITIES_EN); list(STREAKS, EN.STREAKS_EN);
  list(EQUIPMENT, EN.EQUIPMENT_EN); list(MODES, EN.MODES_EN); list(MUTATORS, EN.MUTATORS_EN); list(MEDALS, EN.MEDALS_EN);
  list(OPERATORS, EN.OPERATORS_EN); list(CAMOS, EN.CAMOS_EN); list(EMBLEMS, EN.EMBLEMS_EN); list(CARDS, EN.CARDS_EN, 'title'); list(GLOVES, EN.GLOVES_EN);
  list(DEFAULT_CLASSES, EN.CLASSES_EN);
  for (const c of CHALLENGES) {
    const tpl: Entry | undefined = c.weaponId ? EN.WEAPON_CHALLENGES_EN[c.metric] : EN.CHALLENGES_EN[c.id];
    const fill = (x: string | undefined): string | undefined => x?.replace('{n}', String(c.target)).replace('{w}', WEAPON_BY_ID[c.weaponId ?? '']?.name ?? '');
    put(c, 'name', fill(tpl?.[0])); put(c, 'description', fill(tpl?.[1]));
  }
  for (const [pool, table] of [[CHALLENGE_TEMPLATES.daily, EN.DAILY_EN], [CHALLENGE_TEMPLATES.weekly, EN.WEEKLY_EN]] as const) {
    for (const x of pool) { put(x, 'name', table[x.metric]?.[0]); put(x, 'desc', table[x.metric]?.[1]); }
  }
  return out;
}

let current: 'es' | 'en' = 'es';

/** Lo llama `setLanguage` antes de avisar a los oyentes, para que la pantalla se redibuje ya traducida. */
export function applyContentLanguage(lang: 'es' | 'en'): void {
  if (lang === current) return;
  current = lang;
  swaps ??= build();
  for (const s of swaps) s.o[s.k] = s[lang];
}

/** Los mapas se cargan aparte (núcleo diferido): se traducen al leerlos. */
export function mapText(id: string, es: { name: string; description: string }): { name: string; description: string } {
  const e = current === 'en' ? EN.MAPS_EN[id] : undefined;
  return e ? { name: e[0], description: e[1] ?? es.description } : es;
}

/** Traduce un error de `validateLoadout`. */
export function loadoutErrorText(err: string): string {
  if (current !== 'en') return err;
  for (const [re, f] of EN.LOADOUT_ERRORS_EN) { const m = err.match(re); if (m) return f(m); }
  return err;
}
