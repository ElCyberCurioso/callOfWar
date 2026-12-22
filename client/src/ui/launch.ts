/** Puente entre la UI y GameLauncher (con overlay "en desarrollo" mientras no haya implementación real). */
import { services, type RangeOptions, type TrainingOptions } from '../core/services';
import { h } from './dom';
import { t } from '../localization';
import { modal } from './components/kit';

function devOverlay(what: string): void {
  modal(t('dev.title'), h('div', { class: 'col' }, h('p', null, t('dev.text', { what })), h('p', { class: 'muted' }, t('dev.hint'))), [{ label: t('common.accept'), kind: 'primary', onClick: (m) => m.close() }]);
}
export async function launchTraining(o: TrainingOptions): Promise<void> {
  const l = services.launcher;
  if (!l?.real) { devOverlay(t('menu.training')); return; }
  await l.startTraining(o);
}
export async function launchRange(o: RangeOptions): Promise<void> {
  const l = services.launcher;
  if (!l?.real) { devOverlay(t('menu.range')); return; }
  await l.startRange(o);
}

import type { RoomSession } from '../core/services';
export async function launchEnterMatch(s: RoomSession): Promise<void> {
  const l = services.launcher;
  if (!l?.real) { devOverlay(t('lobby.start')); return; }
  await l.enterMatch(s);
}

import type { GameLauncher } from '../core/services';
/** Lanzador por defecto: muestra "en desarrollo" hasta que el integrador registre el real. */
export const devLauncher: GameLauncher = {
  real: false,
  startTraining: () => devOverlay(t('menu.training')),
  startRange: () => devOverlay(t('menu.range')),
  enterMatch: () => devOverlay(t('lobby.start')),
  leaveGame: () => undefined,
};
