/** Evento de la semana y lista especial del día (se calculan de la fecha; ver shared/src/room/events.ts). */
import type { ModeId } from '@zf/shared/types/content';
import { CARD_BY_ID, EMBLEM_BY_ID, MODE_BY_ID, MUTATOR_BY_ID } from '@zf/shared/content/index';
import { DEFAULT_MAP_CATALOG } from '@zf/shared/room/catalog';
import { DEFAULT_EVENT_XP_PCT, currentEvent, rewardKey, specialOfDay } from '@zf/shared/room/events';
import { mapSupportsMode } from '@zf/shared/room/rules';
import { h, fmtNum } from '../dom';
import { getLanguage, t } from '../../localization';
import { api, type CreateRoomBody } from '../../net/api';
import { getProfile } from '../../core/state';
import { onlineAvailable } from '../app';
import { badge, bar, panel } from './kit';
import { callingCard } from './social';
import { emblemSvg } from '../icons';

const mapsFor = (m: ModeId): string[] => DEFAULT_MAP_CATALOG.filter((x) => mapSupportsMode(x, MODE_BY_ID[m])).map((x) => x.id);
const mapName = (id: string): string => DEFAULT_MAP_CATALOG.find((m) => m.id === id)?.name ?? id;
const left = (ms: number): string => t('events.endsIn', { d: Math.floor(ms / 86_400_000), h: Math.floor((ms % 86_400_000) / 3_600_000) });

export function eventsPanel(onCreate: (body: CreateRoomBody) => void): HTMLElement {
  const now = Date.now();
  const lang = getLanguage();
  const ev = currentEvent(now);
  const c = ev.def.challenge;
  const p = getProfile();
  const prog = p.event.key === ev.key ? p.event.progress : 0;
  const done = p.eventGrants.includes(rewardKey(ev.def.reward)) && prog >= c.target;
  const sp = specialOfDay(now, mapsFor);
  const online = onlineAvailable();
  const bonus = h('b', null, `+${DEFAULT_EVENT_XP_PCT}%`);
  // El porcentaje lo decide el servidor: se muestra el suyo.
  if (online) void api.events().then((e) => { bonus.textContent = `+${e.xpBonusPct}%`; }).catch(() => undefined);
  const reward = ev.def.reward;
  const mode = MODE_BY_ID[ev.def.featuredMode];
  const create = (body: Omit<CreateRoomBody, 'isPublic' | 'name'>, label: string): HTMLElement =>
    h('button', { class: 'btn', disabled: !online, title: online ? '' : t('net.unavailable'), onclick: () => onCreate({ name: `${p.name || 'ZF'} · ${label}`.slice(0, 32), isPublic: true, ...body }) }, t('events.create'));
  return h('div', { class: 'grid cols-2 events' },
    panel(t('events.week'),
      h('div', { class: 'row between' }, h('h3', null, ev.def.name[lang]), h('span', { class: 'mono muted' }, left(ev.endsAt - now))),
      h('p', { class: 'muted' }, ev.def.description[lang]),
      h('p', null, t('events.featured'), ' ', h('b', null, mode.name), ' · ', bonus, ' XP'),
      h('div', { class: 'row between' }, h('span', null, `${t('events.challenge')}: ${t(`events.metric.${c.metric}`, { n: c.target })}`), done ? badge(t('challenges.done'), 'green') : badge(`+${fmtNum(c.rewardXp)} XP`, 'amber')),
      bar(prog / c.target, done ? 'good' : ''), h('div', { class: 'mono muted' }, `${fmtNum(prog)} / ${fmtNum(c.target)}`),
      h('div', { class: 'row' }, h('span', null, t('events.reward')), reward.kind === 'emblem' ? emblemSvg(reward.id, 32) : callingCard({ ...p.cosmetics, card: reward.id }), h('span', { class: 'muted' }, (reward.kind === 'emblem' ? EMBLEM_BY_ID[reward.id]?.name : CARD_BY_ID[reward.id]?.name) ?? reward.id)),
      h('p', { class: 'muted' }, t('events.rankedOnly')),
      create({ modeId: ev.def.featuredMode, mapId: mapsFor(ev.def.featuredMode)[0] ?? 'foundry', maxPlayers: mode.maxPlayers }, ev.def.name[lang])),
    panel(t('events.day'),
      h('div', { class: 'row between' }, h('h3', null, MODE_BY_ID[sp.modeId].name), h('span', { class: 'mono muted' }, left(sp.endsAt - now))),
      h('p', null, sp.mutators.map((m) => badge(MUTATOR_BY_ID[m]?.name ?? m, 'amber'))),
      h('p', { class: 'muted' }, `${t('room.map')}: ${sp.mapId ? mapName(sp.mapId) : '—'}`),
      h('p', { class: 'muted' }, t('events.dayNote')),
      create({ modeId: sp.modeId, mapId: sp.mapId ?? 'foundry', maxPlayers: MODE_BY_ID[sp.modeId].maxPlayers, settings: { mutators: sp.mutators } }, t('events.day'))));
}
