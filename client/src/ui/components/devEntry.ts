/** Entrada a la pantalla de cuenta local. Solo existe en desarrollo o sirviendo desde este equipo. */
import { isDev } from '../../core/config';
import { isLocalHost } from '../../progression/localHost';
import { t } from '../../localization';
import { h } from '../dom';

export { isLocalHost };

export function localToolsEnabled(): boolean {
  return isDev || (typeof location !== 'undefined' && isLocalHost(location.hostname));
}

/** Botón que abre `#/dev/account`, o null fuera de local. */
export function devAccountEntry(): HTMLElement | null {
  if (!localToolsEnabled()) return null;
  return h('button', { type: 'button', class: 'btn ghost dev-entry', title: t('dev.entry.hint'), onclick: () => { location.hash = '#/dev/account'; } }, t('dev.entry'));
}
