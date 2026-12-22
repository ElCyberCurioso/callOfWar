import { h } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { badge, panel, toast, sfx } from '../components/kit';
import { DEFAULT_CLASSES, STREAKS, STREAK_BY_ID, isUnlocked } from '@zf/shared/content/index';
import type { ClassLoadout, StreakId } from '@zf/shared/types/content';
import { activeClass, customClassId, getCustomClasses, setCustomClass, unlockCtx, updatePrefs, getProfile } from '../../core/state';
import { streakIcon } from '../icons';
import { fmtNum } from '../dom';

const screen: ScreenFactory = ({ router }) => {
  const host = h('div');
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
    const tgt = ensureCustom(); if (!tgt) return;
    const s = [...tgt.cls.streaks] as ClassLoadout['streaks'];
    const at = s.indexOf(id);
    if (at >= 0) s[at] = null;
    else { const free = s.indexOf(null); if (free < 0) { toast(t('streaks.full'), 'warn'); return; } s[free] = id; }
    setCustomClass(tgt.idx, { ...tgt.cls, streaks: s });
    sfx('ui_click'); draw();
  };
  const draw = (): void => {
    const a = activeClass();
    const ctx = unlockCtx(false);
    host.replaceChildren(
      panel(t('streaks.current', { name: a.name }), h('div', { class: 'row' }, a.streaks.map((sid, i) => {
        const s = sid ? STREAK_BY_ID[sid] : null;
        return h('div', { class: 'card', style: 'min-width:170px' }, h('div', { class: 'field-label' }, `${t('classes.streakSlot')} ${i + 3}`), s ? h('div', { class: 'row' }, streakIcon(s.icon), s.name) : h('span', { class: 'muted' }, t('classes.none')));
      }))),
      h('div', { class: 'cards', style: 'grid-template-columns:repeat(auto-fill,minmax(300px,1fr))' }, STREAKS.map((s) => {
        const un = isUnlocked('streak', s.id, ctx);
        const eq = a.streaks.includes(s.id);
        const b = h('button', { class: `card${eq ? ' sel' : ''}${un ? '' : ' locked'}`, disabled: !un },
          h('div', { class: 'row' }, streakIcon(s.icon, 34), h('div', null, h('div', { class: 't' }, s.name), h('div', { class: 'mono muted' }, `${fmtNum(s.cost)} ${t('streaks.points')}`))),
          h('div', { class: 'd' }, s.description),
          h('div', { class: 'row' }, badge(`${Math.round(s.durationMs / 1000)}s`), badge(t(`streakact.${s.activation}`)), s.counterable ? badge(t('streaks.counterable'), 'red') : null, un ? null : badge(`${t('common.lvl')} ${s.unlockLevel}`, 'amber')));
        b.addEventListener('click', () => toggleStreak(s.id)); return b;
      })));
  };
  draw();
  void DEFAULT_CLASSES; void getProfile;
  return { el: h('div', null, h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.streaks')), h('span', { class: 'sub' }, t('streaks.sub'))), host) };
};
export default screen;
