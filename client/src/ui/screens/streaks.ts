import { h, fmtNum } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { toast, sfx } from '../components/kit';
import { STREAKS, STREAK_BY_ID, isUnlocked } from '@zf/shared/content/index';
import type { ClassLoadout, StreakId } from '@zf/shared/types/content';
import { activeClass, customClassId, getCustomClasses, setCustomClass, unlockCtx, updatePrefs } from '../../core/state';
import { artImg } from '../components/art';
import { factList, itemFacts } from '../components/items';
import { streakScheme } from '../components/schemes';
import { keepFocus, screenHead } from '../components/visual';
import { icon } from '../icons';

const screen: ScreenFactory = ({ router }) => {
  const host = h('div', { class: 'stack' });
  let cur: StreakId = activeClass().streaks.find((s): s is StreakId => !!s) ?? (STREAKS[0]?.id as StreakId);
  const ensureCustom = (): { cls: ClassLoadout; idx: number } | null => {
    const a = activeClass();
    const m = /^custom_(\d+)$/.exec(a.id);
    if (m) return { cls: getCustomClasses()[Number(m[1]) - 1] ?? a, idx: Number(m[1]) - 1 };
    const idx = getCustomClasses().findIndex((c) => c === null);
    if (idx < 0) { toast(t('classes.full'), 'error'); return null; }
    const copy: ClassLoadout = { ...structuredClone(a), id: customClassId(idx), name: a.name };
    setCustomClass(idx, copy); updatePrefs({ activeClass: copy.id });
    toast(t('streaks.copied', { name: a.name }));
    return { cls: copy, idx };
  };
  const toggleStreak = (id: StreakId): void => {
    if (!activeClass().streaks.includes(id) && !activeClass().streaks.includes(null)) { toast(t('streaks.full'), 'warn'); return; }
    const tgt = ensureCustom(); if (!tgt) return;
    const s = [...tgt.cls.streaks] as ClassLoadout['streaks'];
    const at = s.indexOf(id);
    if (at >= 0) s[at] = null; else s[s.indexOf(null)] = id;
    setCustomClass(tgt.idx, { ...tgt.cls, streaks: s });
    sfx('ui_click'); draw();
  };
  const max = STREAKS[STREAKS.length - 1]?.cost ?? 1;
  const draw = (): void => {
    const a = activeClass(), ctx = unlockCtx(false), s = STREAK_BY_ID[cur];
    const un = isUnlocked('streak', cur, ctx), eq = a.streaks.includes(cur);
    keepFocus(host, () => host.replaceChildren(
      h('section', { class: 'panel streak-view', 'aria-live': 'polite' }, h('div', { class: 'hero' }, artImg('streaks', cur, { class: 'hero', eager: true })),
        h('div', { class: 'col' }, h('h2', null, s.name), factList(itemFacts('streak', cur)), h('p', { style: 'margin:0' }, s.description),
          h('p', { class: 'muted', style: 'margin:0' }, t(`item.act.${s.activation}`), s.counterable ? ` ${t('item.counterable')}` : ''),
          h('div', null, un || eq ? h('button', { class: `btn ${eq ? '' : 'primary'}`, 'data-key': 'toggle', onclick: () => toggleStreak(cur) }, eq ? t('streaks.remove') : t('streaks.add')) : h('span', { class: 'lock' }, icon('lock', 15), t('armory.unlockAt', { n: s.unlockLevel })))),
        streakScheme(cur)),
      h('div', { class: 'ladder', role: 'group', 'aria-label': t('streaks.ladder') }, STREAKS.map((x) => {
        const free = isUnlocked('streak', x.id, ctx), at = a.streaks.indexOf(x.id);
        const label = [x.name, `${fmtNum(x.cost)} ${t('streaks.points')}`, at >= 0 ? t('streaks.key', { n: at + 3 }) : '', free ? '' : t('armory.unlockAt', { n: x.unlockLevel })].filter(Boolean).join(', ');
        const b = h('button', { type: 'button', class: `rung${x.id === cur ? ' sel' : ''}${at >= 0 ? ' on' : ''}${free ? '' : ' locked'}`, 'data-key': x.id, 'data-streak': x.id, 'aria-pressed': String(x.id === cur), 'aria-label': label, title: x.name, style: `min-height:${Math.round(112 + (x.cost / max) * 120)}px` },
          at >= 0 ? h('span', { class: 'key' }, at + 3) : null, artImg('streaks', x.id), h('span', { class: 'stem' }), free ? null : h('span', { class: 'lock' }, icon('lock', 12), x.unlockLevel), h('b', null, fmtNum(x.cost)));
        b.addEventListener('click', () => { sfx('ui_click'); cur = x.id; draw(); });
        b.addEventListener('dblclick', () => { if (free) toggleStreak(x.id); });
        return b;
      })),
      h('section', null, h('h3', { class: 'sec' }, t('streaks.current', { name: a.name })), h('div', { class: 'streak-slots-row' }, a.streaks.map((sid, i) => h('div', { class: `streak-slot${sid ? '' : ' none'}` },
        h('kbd', { title: t('streaks.key', { n: i + 3 }) }, i + 3), sid ? artImg('streaks', sid) : h('span'), h('span', null, sid ? STREAK_BY_ID[sid].name : t('streaks.free'))))))));
  };
  draw();
  return { el: h('div', null, screenHead(t('menu.streaks'), () => router.navigate('/'), { help: t('streaks.sub') }), host) };
};
export default screen;
