/** Shell de la aplicación: barra superior, router de pantallas, overlays de carga/error. */
import { h, clear } from './dom';
import { t, onLanguageChange } from '../localization';
import { Router, type Route } from '../core/router';
import { config, isOnlineConfigured } from '../core/config';
import { getProfile, levelInfo, stateEvents, updateProfile, getSettings } from '../core/state';
import { isDesktopApp, quitDesktopApp } from '../core/desktop';
import { services } from '../core/services';
import { api } from '../net/api';
import { emblemSvg } from './icons';
import { confirmDialog, promptDialog, sfx, toast } from './components/kit';
import { MIN_NAME_LEN, MAX_NAME_LEN } from '@zf/shared/constants/index';

export interface Screen { el: HTMLElement; dispose?(): void; bare?: boolean; fullBleed?: boolean }
export interface ScreenCtx { route: Route; router: Router }
export type ScreenFactory = (ctx: ScreenCtx) => Screen | Promise<Screen>;

export const router = new Router();
const factories = new Map<string, () => Promise<ScreenFactory>>();
export function defineScreens(map: Record<string, () => Promise<ScreenFactory>>): void { for (const [k, v] of Object.entries(map)) factories.set(k, v); }

export interface ConnInfo { state: 'unconfigured' | 'checking' | 'online' | 'offline'; region?: string; players?: number; rtt?: number }
export let conn: ConnInfo = { state: isOnlineConfigured() ? 'checking' : 'unconfigured' };
const connListeners = new Set<(c: ConnInfo) => void>();
export function onConn(cb: (c: ConnInfo) => void): () => void { connListeners.add(cb); return () => connListeners.delete(cb); }
export function onlineAvailable(): boolean { return conn.state === 'online'; }
/**
 * Avisa cuando una pantalla que se dibujó SIN servidor debe repintarse (p. ej. enlace directo abierto antes de que responda
 * /api/health). No avisa al perder la conexión: borraría lo que se esté escribiendo.
 */
export function onServerKnown(cb: () => void): () => void {
  let last = conn.state;
  return onConn((c) => { const was = last; last = c.state; if (was !== 'online' && c.state !== was) cb(); });
}
/** Aviso de «sin servidor», o «comprobando» mientras aún no se sabe. null si hay servidor. */
export function offlineNotice(): HTMLElement | null {
  if (conn.state === 'online') return null;
  if (conn.state === 'checking') return h('div', { class: 'notice' }, t('net.checking'));
  return h('div', { class: 'notice bad' }, t(conn.state === 'unconfigured' ? 'net.notConfigured' : 'net.unavailable'));
}
function setConn(c: ConnInfo): void { conn = c; for (const l of connListeners) l(c); }

export async function pollServer(): Promise<void> {
  if (!isOnlineConfigured()) { setConn({ state: 'unconfigured' }); return; }
  const t0 = performance.now();
  try {
    const hl = await api.health();
    const st = await api.stats().catch(() => null);
    const info: ConnInfo = { state: hl.ok === false ? 'offline' : 'online', rtt: Math.round(performance.now() - t0) };
    const region = st?.region ?? hl.region; if (region) info.region = region;
    if (st) info.players = st.playersOnline;
    setConn(info);
  } catch { setConn({ state: 'offline' }); }
}

let screenHost: HTMLElement;
let shellEl: HTMLElement;
let topbarEl: HTMLElement;
let current: Screen | null = null;
let navSeq = 0;

export function buildShell(root: HTMLElement): void {
  clear(root);
  topbarEl = h('header', { class: 'topbar' });
  screenHost = h('main', { class: 'screen', id: 'screen' });
  shellEl = h('div', { class: 'shell' }, topbarEl, screenHost, h('div', { class: 'version mono' }, `ZERO FRONT v${config.version}`));
  root.appendChild(shellEl);
  renderTopbar();
  stateEvents.on('profile', renderTopbar);
  onLanguageChange(() => { renderTopbar(); if (router.current) void mountRoute(router.current); });
  onConn(renderTopbar);
}

function renderTopbar(): void {
  const p = getProfile();
  const li = levelInfo();
  const st = getSettings();
  const dotCls = conn.state === 'online' ? 'ok' : conn.state === 'checking' ? 'warn' : 'bad';
  const connText = conn.state === 'online' ? t('conn.online') : conn.state === 'checking' ? t('conn.checking') : conn.state === 'unconfigured' ? t('conn.unconfigured') : t('conn.offline');
  clear(topbarEl);
  topbarEl.append(
    h('div', { class: 'brand', onclick: () => router.navigate('/') }, 'ZERO ', h('b', null, 'FRONT')),
    h('div', { class: 'top-meta' },
      h('span', { title: t('conn.title') }, h('i', { class: `dot ${dotCls}` }), connText),
      conn.region ? h('span', null, conn.region) : null,
      conn.players !== undefined ? h('span', null, t('conn.players', { n: conn.players })) : null,
      conn.rtt !== undefined && st.network.showPing ? h('span', null, `${conn.rtt} ms`) : null,
    ),
    h('button', { class: 'btn small ghost top-social', onclick: () => router.navigate('/friends') }, t('social.title')),
    h('div', { class: 'top-player', role: 'button', tabindex: 0, onclick: () => router.navigate('/profile'), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') router.navigate('/profile'); } },
      emblemSvg(p.cosmetics.emblem, 30),
      h('div', null,
        h('div', null, h('span', { class: 'nm' }, p.name || t('profile.guest')), ' ', h('span', { class: 'lv' }, `${p.prestige > 0 ? `P${p.prestige} ` : ''}${t('common.lvl')} ${li.level}`)),
        h('div', { class: 'xpbar' }, h('i', { style: `width:${Math.round(li.frac * 100)}%` })),
      ),
    ),
    isDesktopApp() ? h('button', { class: 'btn small ghost', onclick: () => void askQuit() }, t('app.quit')) : '',
  );
}

async function askQuit(): Promise<void> {
  if (await confirmDialog(t('app.quit'), t('app.quitAsk'), { ok: t('app.quit') })) quitDesktopApp();
}

export async function mountRoute(route: Route): Promise<void> {
  const my = ++navSeq;
  const key = route.name;
  const loader = factories.get(key) ?? factories.get('notfound');
  current?.dispose?.();
  current = null;
  clear(screenHost);
  screenHost.appendChild(h('div', { class: 'loading' }, h('div', { class: 'spinner' }), h('span', null, t('common.loading'))));
  try {
    if (!loader) throw new Error(`No screen for ${key}`);
    const factory = await loader();
    const scr = await factory({ route, router });
    if (my !== navSeq) { scr.dispose?.(); return; }
    current = scr;
    clear(screenHost);
    scr.el.classList.add('screen-enter');
    screenHost.appendChild(scr.el);
    screenHost.scrollTop = 0;
    shellEl.classList.toggle('bare', !!scr.bare);
    (scr.el.querySelector<HTMLElement>('[autofocus],.menu-item') ?? null)?.focus?.({ preventScroll: true });
  } catch (e) {
    console.error('[screen]', e);
    if (my !== navSeq) return;
    clear(screenHost);
    screenHost.appendChild(h('div', { class: 'error-block' }, h('div', null, t('err.screen')), h('button', { class: 'btn', onclick: () => router.navigate('/') }, t('common.home'))));
  }
}

export function setInGame(on: boolean): void { document.body.classList.toggle('in-game', on); services.scene.setActive(!on || true); }

let namePrompt: Promise<boolean> | null = null;
/** Pide el nombre si falta. Llamadas simultáneas (arranque + enlace de sala) comparten un único diálogo. */
export function ensureName(): Promise<boolean> {
  if (getProfile().name) return Promise.resolve(true);
  return (namePrompt ??= askName().finally(() => { namePrompt = null; }));
}

async function askName(): Promise<boolean> {
  const v = await promptDialog(t('name.title'), t('name.label'), {
    max: MAX_NAME_LEN, ok: t('common.accept'), placeholder: t('name.placeholder'),
    validate: (s) => (s.length < MIN_NAME_LEN ? t('err.name_invalid', { min: MIN_NAME_LEN, max: MAX_NAME_LEN }) : /^[\p{L}\p{N} _.\-]+$/u.test(s) ? null : t('err.name_invalid', { min: MIN_NAME_LEN, max: MAX_NAME_LEN })),
  });
  if (!v) return false;
  updateProfile((p) => ({ ...p, name: v }));
  sfx('ui_confirm');
  toast(t('name.welcome', { name: v }), 'success');
  return true;
}

export function showFatal(root: HTMLElement, err: unknown): void {
  console.error('[fatal]', err);
  const msg = err instanceof Error ? err.message : String(err);
  root.appendChild(h('div', { class: 'fullscreen-msg' },
    h('h1', null, 'ZERO FRONT'), h('p', null, t('fatal.text')), h('pre', { class: 'mono muted' }, msg),
    h('button', { class: 'btn primary', onclick: () => location.reload() }, t('common.reload'))));
}
