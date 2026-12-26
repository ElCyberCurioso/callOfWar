/** Componentes básicos: toasts, modales, formularios, barras. */
import { h, clear, type Child } from '../dom';
import { t } from '../../localization';
import { services } from '../../core/services';
import { icon } from '../icons';

export function sfx(key: 'ui_click' | 'ui_hover' | 'ui_confirm' | 'ui_back' | 'ui_error' | 'ui_toggle' | 'ui_notification'): void { services.audio.play(key); }

// ---------------- Toasts
let toastRoot: HTMLElement | null = null;
export type ToastKind = 'info' | 'success' | 'error' | 'warn';
export function toast(message: string, kind: ToastKind = 'info', ms = 3500): void {
  toastRoot ??= document.getElementById('toast-root') ?? document.body.appendChild(h('div', { id: 'toast-root', class: 'toast-root', 'aria-live': 'polite' }));
  const el = h('div', { class: `toast toast-${kind}`, role: 'status' }, message);
  toastRoot.appendChild(el);
  sfx(kind === 'error' ? 'ui_error' : 'ui_notification');
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, ms);
}

// ---------------- Modales
export interface ModalHandle { el: HTMLElement; close(v?: unknown): void }
export function modal(title: string, body: Child, actions: Array<{ label: string; kind?: 'primary' | 'danger' | 'ghost'; onClick?: (m: ModalHandle) => void | boolean }> = [], opts: { wide?: boolean; onClose?: () => void; /** Se cierra al cambiar de pantalla. */ leave?: boolean } = {}): ModalHandle {
  const prevFocus = document.activeElement as HTMLElement | null;
  const root = document.getElementById('modal-root') ?? document.body;
  const box = h('div', { class: `modal${opts.wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const back = h('div', { class: 'modal-back' }, box);
  const handle: ModalHandle = {
    el: box,
    close() { document.removeEventListener('keydown', onKey, true); window.removeEventListener('hashchange', handle.close); back.remove(); prevFocus?.focus?.(); opts.onClose?.(); },
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.stopPropagation(); handle.close(); }
    if (e.key === 'Tab') {
      const f = [...box.querySelectorAll<HTMLElement>('button,input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
      if (f.length === 0) return;
      const first = f[0] as HTMLElement, last = f[f.length - 1] as HTMLElement;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', onKey, true);
  if (opts.leave) window.addEventListener('hashchange', handle.close);
  back.addEventListener('mousedown', (e) => { if (e.target === back) handle.close(); });
  box.append(h('div', { class: 'modal-head' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': t('common.close'), onclick: () => handle.close() }, icon('close', 16))));
  box.append(h('div', { class: 'modal-body' }, body));
  if (actions.length) {
    box.append(h('div', { class: 'modal-actions' }, actions.map((a) => h('button', {
      class: `btn ${a.kind ?? ''}`, onclick: () => { sfx('ui_click'); if (a.onClick?.(handle) !== false && !a.onClick) handle.close(); },
    }, a.label))));
  }
  root.appendChild(back);
  setTimeout(() => (box.querySelector<HTMLElement>('input,select,button.primary,button.btn') ?? box).focus(), 20);
  return handle;
}

export function confirmDialog(title: string, text: string, opts: { danger?: boolean; ok?: string } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v: boolean): void => { if (!done) { done = true; resolve(v); } };
    modal(title, h('p', null, text), [
      { label: t('common.cancel'), kind: 'ghost', onClick: (m) => { fin(false); m.close(); } },
      { label: opts.ok ?? t('common.confirm'), kind: opts.danger ? 'danger' : 'primary', onClick: (m) => { fin(true); m.close(); } },
    ], { onClose: () => fin(false) });
  });
}

export function promptDialog(title: string, label: string, opts: { value?: string; password?: boolean; max?: number; placeholder?: string; ok?: string; error?: string; validate?: (v: string) => string | null } = {}): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v: string | null): void => { if (!done) { done = true; resolve(v); } };
    const err = h('div', { class: 'field-error', role: 'alert' }, opts.error ?? '');
    const input = h('input', { type: opts.password ? 'password' : 'text', value: opts.value ?? '', maxlength: opts.max ?? 32, placeholder: opts.placeholder ?? '', autocomplete: 'off', spellcheck: 'false' });
    const submit = (m: ModalHandle): void => {
      const v = input.value.trim();
      const e = opts.validate?.(v) ?? null;
      if (e) { err.textContent = e; sfx('ui_error'); return; }
      fin(v); m.close();
    };
    const m = modal(title, h('label', { class: 'field' }, h('span', null, label), input, err), [
      { label: t('common.cancel'), kind: 'ghost', onClick: (mm) => { fin(null); mm.close(); } },
      { label: opts.ok ?? t('common.accept'), kind: 'primary', onClick: (mm) => { submit(mm); return false; } },
    ], { onClose: () => fin(null) });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(m); });
  });
}

export function messageDialog(title: string, text: string): void { modal(title, h('p', null, text), [{ label: t('common.accept'), kind: 'primary', onClick: (m) => m.close() }]); }

// ---------------- Pantallas de carga / error
export function loadingBlock(text = t('common.loading')): HTMLElement { return h('div', { class: 'loading' }, h('div', { class: 'spinner' }), h('span', null, text)); }
export function emptyBlock(text: string): HTMLElement { return h('div', { class: 'empty' }, text); }
export function errorBlock(text: string, retry?: () => void): HTMLElement {
  return h('div', { class: 'error-block' }, h('div', { class: 'error-msg' }, text), retry ? h('button', { class: 'btn', onclick: retry }, t('common.retry')) : null);
}

// ---------------- Formularios
export function field(label: string, control: Child, hint?: string): HTMLElement {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('small', null, hint) : null);
}
export function toggle(value: boolean, onChange: (v: boolean) => void, label?: string): HTMLElement {
  const b = h('button', { class: `switch${value ? ' on' : ''}`, role: 'switch', 'aria-checked': String(value), type: 'button' }, h('i'));
  let v = value;
  b.addEventListener('click', () => { v = !v; b.classList.toggle('on', v); b.setAttribute('aria-checked', String(v)); sfx('ui_toggle'); onChange(v); });
  return label ? h('div', { class: 'switch-wrap' }, b, h('span', null, label)) : b;
}
export function slider(value: number, min: number, max: number, step: number, onChange: (v: number) => void, fmt: (v: number) => string = (v) => String(v)): HTMLElement {
  const out = h('output', null, fmt(value));
  const input = h('input', { type: 'range', min, max, step, value });
  input.addEventListener('input', () => { const v = Number(input.value); out.textContent = fmt(v); onChange(v); });
  return h('div', { class: 'slider' }, input, out);
}
export function select<T extends string | number>(value: T, options: Array<[T, string]>, onChange: (v: T) => void): HTMLSelectElement {
  const s = h('select', null, options.map(([v, l]) => h('option', { value: String(v), selected: v === value }, l)));
  s.addEventListener('change', () => { const o = options[s.selectedIndex]; if (o) onChange(o[0]); });
  return s;
}
export function segmented<T extends string>(value: T, options: Array<[T, string]>, onChange: (v: T) => void): HTMLElement {
  const wrap = h('div', { class: 'segmented', role: 'radiogroup' });
  for (const [v, l] of options) {
    const b = h('button', { type: 'button', class: v === value ? 'on' : '', role: 'radio', 'aria-checked': String(v === value) }, l);
    b.addEventListener('click', () => { for (const c of wrap.children) { c.classList.remove('on'); c.setAttribute('aria-checked', 'false'); } b.classList.add('on'); b.setAttribute('aria-checked', 'true'); sfx('ui_click'); onChange(v); });
    wrap.appendChild(b);
  }
  return wrap;
}
export function textInput(value: string, onChange: (v: string) => void, o: { max?: number; placeholder?: string; password?: boolean } = {}): HTMLInputElement {
  const i = h('input', { type: o.password ? 'password' : 'text', value, maxlength: o.max ?? 64, placeholder: o.placeholder ?? '', autocomplete: 'off', spellcheck: 'false' });
  i.addEventListener('input', () => onChange(i.value));
  return i;
}
export function numberInput(value: number, min: number, max: number, onChange: (v: number) => void, step = 1): HTMLInputElement {
  const i = h('input', { type: 'number', min, max, step, value });
  i.addEventListener('change', () => { const v = Math.min(max, Math.max(min, Number(i.value) || min)); i.value = String(v); onChange(v); });
  return i;
}

export function bar(frac: number, cls = ''): HTMLElement {
  const fill = h('i', { style: `width:${Math.round(Math.min(1, Math.max(0, frac)) * 100)}%` });
  return h('div', { class: `bar ${cls}` }, fill);
}
export function setBar(el: HTMLElement, frac: number): void {
  const f = el.firstElementChild as HTMLElement | null;
  if (f) f.style.width = `${Math.round(Math.min(1, Math.max(0, frac)) * 100)}%`;
}
export function tabs(items: Array<[string, string]>, active: string, onSelect: (id: string) => void): HTMLElement {
  const wrap = h('div', { class: 'tabs', role: 'tablist' });
  for (const [id, label] of items) {
    wrap.appendChild(h('button', { class: id === active ? 'on' : '', role: 'tab', 'aria-selected': String(id === active), onclick: () => { sfx('ui_click'); onSelect(id); } }, label));
  }
  return wrap;
}
export function badge(text: string, cls = ''): HTMLElement { return h('span', { class: `badge ${cls}` }, text); }
export function panel(title: string | null, ...children: Child[]): HTMLElement {
  return h('section', { class: 'panel' }, title ? h('h3', { class: 'panel-title' }, title) : null, children);
}
export { clear };
