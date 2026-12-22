import { h } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { bar, tabs, badge } from '../components/kit';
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
      tabs([['daily', t('challenges.daily')], ['weekly', t('challenges.weekly')], ['permanent', t('challenges.permanent')]], tab, (id) => { tab = id; draw(); }),
      resets ? h('p', { class: 'muted mono' }, resets) : null,
      h('div', { class: 'grid cols-2' }, list.map(({ def, prog, done }) => h('div', { class: 'panel' },
        h('div', { class: 'row between' }, h('b', null, def.name), done ? badge(t('challenges.done'), 'green') : badge(`+${fmtNum(def.rewardXp)} XP`, 'amber')),
        h('p', { class: 'muted' }, def.description),
        bar(prog / def.target, done ? 'good' : ''), h('div', { class: 'mono muted' }, `${fmtNum(prog)} / ${fmtNum(def.target)}`)))));
  };
  draw();
  return { el: h('div', null, h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.challenges'))), host) };
};
export default screen;
