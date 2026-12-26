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
import { badge, bar } from './kit';
import { modeScheme } from './schemes';
import { tip } from './visual';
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
    h('section', { class: 'panel event', 'aria-label': t('events.week') }, modeScheme(ev.def.featuredMode),
      h('div', { class: 'col' },
        h('div', { class: 'row between' }, h('h3', null, ev.def.name[lang]), h('span', { class: 'row' }, h('span', { class: 'muted', title: t('events.week') }, left(ev.endsAt - now)), tip(`${ev.def.description[lang]}\n${t('events.rankedOnly')}`))),
        h('div', null, h('b', null, mode.name), ', ', bonus, ' XP'),
        h('div', { class: 'row between' }, h('span', null, t(`events.metric.${c.metric}`, { n: c.target })), done ? badge(t('challenges.done'), 'green') : h('span', { class: 'muted' }, `${fmtNum(prog)} / ${fmtNum(c.target)}`)),
        bar(prog / c.target, done ? 'good' : ''),
        h('div', { class: 'row between' }, h('div', { class: 'row', title: `${t('events.reward')}: ${(reward.kind === 'emblem' ? EMBLEM_BY_ID[reward.id]?.name : CARD_BY_ID[reward.id]?.name) ?? reward.id}` }, reward.kind === 'emblem' ? emblemSvg(reward.id, 34) : callingCard({ ...p.cosmetics, card: reward.id }), badge(`+${fmtNum(c.rewardXp)} XP`, 'amber')),
          create({ modeId: ev.def.featuredMode, mapId: mapsFor(ev.def.featuredMode)[0] ?? 'foundry', maxPlayers: mode.maxPlayers }, ev.def.name[lang])))),
    h('section', { class: 'panel event', 'aria-label': t('events.day') }, modeScheme(sp.modeId),
      h('div', { class: 'col' },
        h('div', { class: 'row between' }, h('h3', null, MODE_BY_ID[sp.modeId].name), h('span', { class: 'row' }, h('span', { class: 'muted', title: t('events.day') }, left(sp.endsAt - now)), tip(`${t('events.day')}. ${t('events.dayNote')}`))),
        h('div', { class: 'row' }, sp.mutators.map((m) => h('span', { class: 'badge amber', title: MUTATOR_BY_ID[m]?.description ?? '' }, MUTATOR_BY_ID[m]?.name ?? m))),
        h('div', { class: 'row between', style: 'margin-top:auto' }, h('span', { class: 'muted' }, sp.mapId ? mapName(sp.mapId) : ''),
          create({ modeId: sp.modeId, mapId: sp.mapId ?? 'foundry', maxPlayers: MODE_BY_ID[sp.modeId].maxPlayers, settings: { mutators: sp.mutators } }, t('events.day'))))));
}
