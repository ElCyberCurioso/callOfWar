import { h } from '../dom';
import { t } from '../../localization';
import { ensureName, type ScreenFactory } from '../app';
import { badge, bar, confirmDialog, panel, promptDialog, toast, field, textInput } from '../components/kit';
import { MAX_LEVEL, MAX_PRESTIGE } from '@zf/shared/content/index';
import { MAX_NAME_LEN, MIN_NAME_LEN } from '@zf/shared/constants/index';
import { getProfile, getSettings, getCustomClasses, levelInfo, setCustomClass, setProfile, storageBackend, updateProfile } from '../../core/state';
import { applyPrestige } from '../../progression/apply';
import { sanitizeProfile } from '../../progression/model';
import { api, ApiError } from '../../net/api';
import { isOnlineConfigured } from '../../core/config';
import { emblemSvg } from '../icons';
import { cardStyle } from './operators';
import { CARD_BY_ID, DEFAULT_COSMETICS } from '@zf/shared/content/index';
import { fmtNum, fmtDuration } from '../dom';

const screen: ScreenFactory = ({ router }) => {
  const host = h('div');
  const draw = (): void => {
    const p = getProfile(); const li = levelInfo();
    const card = CARD_BY_ID[p.cosmetics.card] ?? CARD_BY_ID[DEFAULT_COSMETICS.card];
    const acc = p.account;
    const busy = async <T,>(fn: () => Promise<T>, ok: string): Promise<void> => {
      try { await fn(); toast(ok, 'success'); draw(); } catch (e) { toast(t(e instanceof ApiError ? e.messageKey : 'err.generic'), 'error'); }
    };
    host.replaceChildren(
      h('div', { class: 'grid cols-2' },
        h('div', { class: 'panel', style: card ? cardStyle(card) : '' }, h('div', { class: 'row' }, emblemSvg(p.cosmetics.emblem, 64),
          h('div', null, h('h2', null, p.name || t('profile.guest')), h('div', { class: 'mono' }, `${p.prestige ? 'P' + p.prestige + ' · ' : ''}${t('common.lvl')} ${li.level}`), h('div', { class: 'muted' }, card?.title ?? '')))),
        panel(t('profile.progress'), h('div', { class: 'mono' }, li.level >= MAX_LEVEL ? t('profile.maxLevel') : `${fmtNum(li.xpIntoLevel)} / ${fmtNum(li.xpIntoLevel + li.xpForNext)} XP`), bar(li.frac),
          h('div', { class: 'muted' }, `${t('profile.totalXp')}: ${fmtNum(p.xp)} · ${t('profile.playtime')}: ${fmtDuration(p.totals.timeMs)}`),
          li.level >= MAX_LEVEL && p.prestige < MAX_PRESTIGE ? h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn primary', onclick: async () => { if (await confirmDialog(t('profile.prestige'), t('profile.prestigeConfirm'), { danger: true })) {
            setProfile(applyPrestige(getProfile())); draw();
            // El prestigio del servidor (clasificación) solo sube con el nivel que él ha verificado.
            if (acc) await api.prestige(acc).then(() => toast(t('profile.prestigeServer'), 'success'), (e: unknown) => toast(e instanceof ApiError && e.code === 'prestige_level' ? t('profile.prestigeLocalOnly') : t(e instanceof ApiError ? e.messageKey : 'err.generic'), 'warn'));
          } } }, t('profile.prestige'))) : null)),
      panel(t('profile.identity'), h('div', { class: 'row' }, field(t('name.label'), textInput(p.name, () => undefined, { max: MAX_NAME_LEN })),
        h('button', { class: 'btn', onclick: async () => { const v = await promptDialog(t('profile.rename'), t('name.label'), { value: p.name, max: MAX_NAME_LEN, validate: (s) => (s.length >= MIN_NAME_LEN ? null : t('err.name_invalid', { min: MIN_NAME_LEN, max: MAX_NAME_LEN })) }); if (v) { updateProfile((x) => ({ ...x, name: v })); draw(); } } }, t('profile.rename'))),
        h('div', { class: 'mono muted' }, `Guest ID: ${p.guestId.slice(0, 8)}… · ${t('profile.storage')}: ${storageBackend()}`)),
      panel(t('profile.account'),
        !isOnlineConfigured() ? h('p', { class: 'muted' }, t('net.notConfigured')) : acc
          ? h('div', { class: 'col' }, h('div', null, badge(t('profile.linked'), 'green'), ' ', acc.name, ' ', h('span', { class: 'mono muted' }, acc.id.slice(0, 8))),
            h('div', { class: 'row' },
              h('button', { class: 'btn', onclick: () => void busy(async () => { await api.syncUp(acc.id, acc.token, { profile: { ...getProfile(), account: null }, classes: getCustomClasses(), settings: getSettings() }); }, t('profile.syncedUp')) }, t('profile.syncUp')),
              h('button', { class: 'btn', onclick: () => void busy(async () => {
                const r = await api.syncDown(acc.id, acc.token);
                const d = r.data as { profile?: unknown; classes?: unknown[] } | null;
                if (!d?.profile) throw new ApiError('parse', 'err.api.parse');
                const remote = sanitizeProfile(d.profile);
                setProfile({ ...remote, account: acc, guestId: getProfile().guestId });
                if (Array.isArray(d.classes)) d.classes.slice(0, 10).forEach((c, i) => setCustomClass(i, (c as never) ?? null));
              }, t('profile.syncedDown')) }, t('profile.syncDown')),
              h('button', { class: 'btn', onclick: () => router.navigate('/friends') }, t('social.title')),
              h('button', { class: 'btn danger ghost', onclick: async () => { if (await confirmDialog(t('profile.unlink'), t('profile.unlinkConfirm'))) { updateProfile((x) => ({ ...x, account: null })); draw(); } } }, t('profile.unlink'))),
            h('p', { class: 'muted' }, t('profile.verifiedNote')))
          : h('div', { class: 'col' }, h('p', { class: 'muted' }, t('profile.accountDesc')),
            h('div', null, h('button', { class: 'btn primary', onclick: async () => {
              if (!(await ensureName())) return;
              await busy(async () => { const r = await api.createProfile({ guestId: getProfile().guestId, name: getProfile().name }); updateProfile((x) => ({ ...x, account: { id: r.id, token: r.token, name: r.name || x.name } })); }, t('profile.created'));
            } }, t('profile.createAccount'))))));
  };
  draw();
  return { el: h('div', null, h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.profile'))), host) };
};
export default screen;
