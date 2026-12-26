/** Piezas de las pantallas visuales: cabecera, elección con imagen, ayudas emergentes y desplegables. */
import { h, type Child } from '../dom';
import { t } from '../../localization';
import { glyph, icon } from '../icons';
import { artImg } from './art';
import { modeScheme } from './schemes';
import { sfx } from './kit';
import { MODES } from '@zf/shared/content/index';
import type { ModeId } from '@zf/shared/types/content';

/** Cabecera común: volver, título y, si hace falta, un dato corto y una ayuda. */
export function screenHead(title: string, onBack: () => void, o: { sub?: Child; help?: string; aside?: Child } = {}): HTMLElement {
  return h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: onBack }, icon('back', 14), t('common.back')), h('h1', null, title),
    o.help ? tip(o.help) : null, o.sub ? h('span', { class: 'sub' }, o.sub) : null, o.aside ? h('div', { class: 'head-aside' }, o.aside) : null);
}

/**
 * Ayuda emergente: aparece al pasar el ratón, al recibir el foco o al tocar, y se cierra con Escape.
 * El texto es el nombre accesible del botón, así que un lector de pantalla lo dice sin abrir nada.
 */
export function tip(text: string): HTMLElement {
  const b = h('button', { type: 'button', class: 'tip', 'aria-label': t('common.help', { text }) }, '?');
  let pop: HTMLElement | null = null;
  const hide = (): void => { pop?.remove(); pop = null; window.removeEventListener('scroll', hide, true); };
  const show = (): void => {
    if (pop || !b.isConnected) return;
    pop = h('div', { class: 'tip-pop', role: 'presentation' }, text);
    document.body.appendChild(pop);
    const r = b.getBoundingClientRect(), w = pop.offsetWidth, hg = pop.offsetHeight;
    pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    pop.style.top = `${r.bottom + hg + 14 > innerHeight ? Math.max(8, r.top - hg - 8) : r.bottom + 8}px`;
    window.addEventListener('scroll', hide, true);
    // Si la pantalla se repinta con la ayuda abierta, no debe quedarse huérfana.
    const watch = (): void => { if (!pop) return; if (!b.isConnected) hide(); else requestAnimationFrame(watch); };
    watch();
  };
  b.addEventListener('mouseenter', show); b.addEventListener('focus', show);
  b.addEventListener('mouseleave', () => { if (document.activeElement !== b) hide(); }); b.addEventListener('blur', hide);
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); show(); });
  b.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) { e.stopPropagation(); hide(); } });
  return b;
}

/** Desplegable nativo (teclado y lector de pantalla incluidos) para lo secundario. */
export function more(label: string, open: boolean, onToggle: ((open: boolean) => void) | null, ...body: Child[]): HTMLElement {
  const d = h('details', { class: 'more', open }, h('summary', null, label), h('div', { class: 'more-body' }, body));
  if (onToggle) d.addEventListener('toggle', () => onToggle(d.open));
  return d;
}

export interface Choice<T extends string> { id: T; label: string; art?: Child; meta?: Child; title?: string; locked?: string | null; disabled?: boolean }

/** Elección única con imagen: grupo de radios con flechas, como una lista nativa. */
export function choiceGrid<T extends string>(o: { label: string; value: T | null; options: Array<Choice<T>>; onChange: (v: T) => void; onPeek?: (v: T | null) => void; cls?: string; disabled?: boolean; /** Lo bloqueado también se puede elegir (la clase avisa de lo que falta). */ pickLocked?: boolean }): HTMLElement {
  const wrap = h('div', { class: `choices ${o.cls ?? ''}`, role: 'radiogroup', 'aria-label': o.label });
  let cur = o.value;
  const btns = o.options.map((c) => {
    const locked = !!c.locked;
    const b = h('button', { type: 'button', class: `choice${locked ? ' locked' : ''}`, role: 'radio', 'data-value': c.id, 'data-key': `${o.label}-${c.id}`, title: c.title ?? null, disabled: !!o.disabled || !!c.disabled || (locked && !o.pickLocked), 'aria-label': locked ? `${c.label} (${c.locked})` : c.label },
      c.art ? h('span', { class: 'choice-art' }, c.art) : null,
      h('span', { class: 'choice-txt' }, h('span', { class: 'choice-name' }, c.label), c.meta ? h('span', { class: 'choice-meta' }, c.meta) : null),
      locked ? h('span', { class: 'lock' }, icon('lock', 13), c.locked) : null);
    b.addEventListener('click', () => { if (cur === c.id) return; cur = c.id; paint(); sfx('ui_click'); o.onChange(c.id); });
    if (o.onPeek) {
      b.addEventListener('mouseenter', () => o.onPeek?.(c.id)); b.addEventListener('focus', () => o.onPeek?.(c.id));
      b.addEventListener('mouseleave', () => o.onPeek?.(null)); b.addEventListener('blur', () => o.onPeek?.(null));
    }
    return b;
  });
  const paint = (): void => {
    const free = btns.filter((b) => !b.disabled);
    const on = free.find((b) => b.dataset.value === cur) ?? free[0];
    for (const b of btns) { const sel = b.dataset.value === cur; b.classList.toggle('sel', sel); b.setAttribute('aria-checked', String(sel)); b.tabIndex = b === on ? 0 : -1; }
  };
  wrap.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    const free = btns.filter((b) => !b.disabled);
    const n = free[(free.indexOf(document.activeElement as HTMLButtonElement) + step + free.length) % free.length];
    if (n) { e.preventDefault(); e.stopPropagation(); n.focus(); n.click(); }
  });
  paint();
  wrap.append(...btns);
  return wrap;
}

export function mapChoices(maps: Array<{ id: string; name: string }>, value: string, onChange: (id: string) => void, disabled = false): HTMLElement {
  return choiceGrid({ label: t('room.map'), value, cls: 'maps', disabled, onChange, options: maps.map((m) => ({ id: m.id, label: m.name, art: artImg('maps', m.id) })) });
}
/** Todos los modos con su esquema. `count` = jugadores máximos, para distinguir el duelo de un vistazo. */
export function modeChoices(value: ModeId, onChange: (m: ModeId) => void, disabled = false): HTMLElement {
  return choiceGrid<ModeId>({ label: t('room.mode'), value, cls: 'modes', disabled, onChange, options: MODES.filter((m) => m.id !== 'training').map((m) => ({ id: m.id, label: m.name, art: modeScheme(m.id), title: m.description })) });
}

/** Repinta sin perder el foco: los controles con `data-key` lo recuperan. */
export function keepFocus(root: HTMLElement, paint: () => void): void {
  const a = document.activeElement as HTMLElement | null;
  const key = a && root.contains(a) ? a.dataset.key : undefined;
  paint();
  if (key) root.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

/** Estado vacío con dibujo: qué falta y, si se puede, qué hacer. */
export function emptyArt(name: string, text: Child, action?: Child): HTMLElement {
  return h('div', { class: 'empty empty-art' }, glyph(name, 56), h('div', null, text), action ?? null);
}
