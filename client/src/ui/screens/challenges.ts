import { h } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { tabs, badge } from '../components/kit';
import { artImg } from '../components/art';
import { ring } from '../components/charts';
import { screenHead } from '../components/visual';
import { glyph, hasGlyph, icon } from '../icons';
import { CHALLENGES } from '@zf/shared/content/index';
import type { ChallengeDef } from '@zf/shared/content/types';
import { getProfile } from '../../core/state';
import { DAY_MS, dailyChallenges, rolloverChallenges, weeklyChallenges, daySeed, weekSeed } from '../../progression/apply';
import { fmtNum } from '../dom';
import { eventsPanel } from '../components/events';
import { createRoomAndGo } from './play';

const screen: ScreenFactory = ({ router }) => {
  let tab = 'daily';
  const host = h('div');
  const draw = (): void => {
    const now = Date.now();
    const p = rolloverChallenges(getProfile(), now);
    const list: Array<{ def: ChallengeDef; prog: number; done: boolean }> = [];
    let resets = '';
    if (tab === 'daily') {
      for (const d of dailyChallenges(now)) list.push({ def: d, prog: p.challenges.daily.progress[d.id] ?? 0, done: !!p.challenges.daily.done[d.id] });
      const left = (daySeed(now) + 1) * DAY_MS - now; resets = t('challenges.resetsIn', { h: Math.floor(left / 3600000), m: Math.floor((left % 3600000) / 60000) });
    } else if (tab === 'weekly') {
      for (const d of weeklyChallenges(now)) list.push({ def: d, prog: p.challenges.weekly.progress[d.id] ?? 0, done: !!p.challenges.weekly.done[d.id] });
      const left = ((weekSeed(now) * 7 - 3 + 7) * DAY_MS) - now; resets = t('challenges.resetsIn', { h: Math.floor(left / 3600000), m: Math.floor((left % 3600000) / 60000) });
    } else for (const d of CHALLENGES) list.push({ def: d, prog: p.challenges.permanent[d.id] ?? 0, done: !!p.challenges.permanentDone[d.id] });
    list.sort((a, b) => Number(a.done) - Number(b.done) || b.prog / b.def.target - a.prog / a.def.target);
    host.replaceChildren(
      eventsPanel((body) => void createRoomAndGo(body, (p) => router.navigate(p))),
      h('div', { class: 'row between ch-tabs' }, tabs([['daily', t('challenges.daily')], ['weekly', t('challenges.weekly')], ['permanent', t('challenges.permanent')]], tab, (id) => { tab = id; draw(); host.querySelector<HTMLElement>('.tabs .on')?.focus(); }),
        h('span', { class: 'row muted' }, resets ? [icon('clock', 14), resets] : null, h('b', null, `${list.filter((x) => x.done).length}/${list.length}`))),
      h('div', { class: 'ch-grid' }, list.map(({ def, prog, done }) => {
        const f = Math.min(1, prog / def.target);
        return h('article', { class: `panel ch-card${done ? ' done' : ''}`, 'aria-label': def.name },
          ring(f, { value: done ? icon('check', 30) : def.weaponId ? `${Math.floor(f * 100)}%` : glyph(hasGlyph(def.metric) ? def.metric : 'medals', 40), size: 78, cls: done ? 'good' : '' }),
          h('div', { class: 'col' }, h('b', null, def.name), h('span', { class: 'muted' }, def.description),
            h('span', { class: 'row between' }, h('span', { class: 'mono' }, `${fmtNum(prog)} / ${fmtNum(def.target)}`), done ? badge(t('challenges.done'), 'green') : badge(`+${fmtNum(def.rewardXp)} XP`, 'amber'))),
          def.weaponId ? artImg('weapons', def.weaponId, { class: 'ch-gun' }) : null);
      })));
  };
  draw();
  return { el: h('div', null, screenHead(t('menu.challenges'), () => router.navigate('/')), host) };
};
export default screen;
