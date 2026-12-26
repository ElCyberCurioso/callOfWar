import { h } from '../dom';
import { t } from '../../localization';
import { ensureName, type ScreenFactory } from '../app';
import { badge, bar, confirmDialog, panel, promptDialog, toast } from '../components/kit';
import { artImg } from '../components/art';
import { ring } from '../components/charts';
import { itemArt } from '../components/items';
import { screenHead, tip } from '../components/visual';
import { LEVEL_REWARDS, MAX_LEVEL, MAX_PRESTIGE } from '@zf/shared/content/index';
import { MAX_NAME_LEN, MIN_NAME_LEN } from '@zf/shared/constants/index';
import { getProfile, getSettings, getCustomClasses, levelInfo, setCustomClass, setProfile, storageBackend, updateProfile } from '../../core/state';
import { applyPrestige } from '../../progression/apply';
import { sanitizeProfile } from '../../progression/model';
import { api, ApiError } from '../../net/api';
import { isOnlineConfigured } from '../../core/config';
import { emblemSvg, glyph } from '../icons';
import { cardStyle } from './operators';
import { CARD_BY_ID, DEFAULT_COSMETICS } from '@zf/shared/content/index';
import { fmtNum, fmtDuration } from '../dom';

/** Próximas recompensas de nivel, con su imagen: lo siguiente a la izquierda. */
function unlockTrack(level: number): HTMLElement | null {
  const next = LEVEL_REWARDS.filter((r) => r.level > level).flatMap((r) => r.rewards.map((x) => ({ ...x, level: r.level }))).slice(0, 7);
  if (!next.length) return null;
  const pic = (kind: string, id: string): Node => {
    switch (kind) {
      case 'weapon': return artImg('weapons', id);
      case 'operator': return artImg('operators', id);
      case 'emblem': return emblemSvg(id, 56);
      case 'card': { const c = CARD_BY_ID[id]; return h('span', { class: 'card-chip', style: c ? cardStyle(c) : '' }); }
      case 'equipment': case 'ability': case 'perk': case 'streak': return itemArt(kind, id);
      default: return glyph('medals', 48);
    }
  };
  return h('div', null, h('h4', { class: 'sub-h' }, t('profile.next')), h('ol', { class: 'track' }, next.map((x) => h('li', { title: `${t(`unlock.${x.kind}`)}: ${x.name}` }, h('span', { class: 'track-art' }, pic(x.kind, x.id)), h('span', null, x.name), h('b', null, t('common.level', { n: x.level }))))));
}

const screen: ScreenFactory = ({ router }) => {
  const host = h('div', { class: 'stack' });
  const draw = (): void => {
    const p = getProfile(); const li = levelInfo();
    const card = CARD_BY_ID[p.cosmetics.card] ?? CARD_BY_ID[DEFAULT_COSMETICS.card];
    const acc = p.account;
    const busy = async <T,>(fn: () => Promise<T>, ok: string): Promise<void> => {
      try { await fn(); toast(ok, 'success'); draw(); } catch (e) { toast(t(e instanceof ApiError ? e.messageKey : 'err.generic'), 'error'); }
    };
    const rename = async (): Promise<void> => {
      const v = await promptDialog(t('profile.rename'), t('name.label'), { value: p.name, max: MAX_NAME_LEN, validate: (x) => (x.length >= MIN_NAME_LEN ? null : t('err.name_invalid', { min: MIN_NAME_LEN, max: MAX_NAME_LEN })) });
      if (v) { updateProfile((x) => ({ ...x, name: v })); draw(); }
    };
    host.replaceChildren(
      h('section', { class: 'id-card', style: card ? cardStyle(card) : '' }, h('div', { class: 'id-op' }, artImg('operators', p.cosmetics.operator, { eager: true })),
        h('div', { class: 'id-main' }, emblemSvg(p.cosmetics.emblem, 74), h('div', null, h('h2', null, p.name || t('profile.guest')), h('div', null, card?.title ?? ''),
          h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small', onclick: () => void rename() }, t('profile.rename')), h('button', { class: 'btn small', onclick: () => router.navigate('/operators') }, t('profile.customize'))))),
        ring(li.frac, { value: String(li.level), label: p.prestige ? `${t('profile.prestige')} ${p.prestige}` : t('common.lvl'), size: 116 })),
      panel(t('profile.progress'), h('div', { class: 'row between' }, h('span', { class: 'mono' }, li.level >= MAX_LEVEL ? t('profile.maxLevel') : `${fmtNum(li.xpIntoLevel)} / ${fmtNum(li.xpIntoLevel + li.xpForNext)} XP`), h('span', { class: 'muted' }, `${fmtNum(p.xp)} XP`, ', ', fmtDuration(p.totals.timeMs))), bar(li.frac), unlockTrack(li.level),
          li.level >= MAX_LEVEL && p.prestige < MAX_PRESTIGE ? h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn primary', onclick: async () => { if (await confirmDialog(t('profile.prestige'), t('profile.prestigeConfirm'), { danger: true })) {
            setProfile(applyPrestige(getProfile())); draw();
            // El prestigio del servidor (clasificación) solo sube con el nivel que él ha verificado.
            if (acc) await api.prestige(acc).then(() => toast(t('profile.prestigeServer'), 'success'), (e: unknown) => toast(e instanceof ApiError && e.code === 'prestige_level' ? t('profile.prestigeLocalOnly') : t(e instanceof ApiError ? e.messageKey : 'err.generic'), 'warn'));
          } } }, t('profile.prestige'))) : null),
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
            h('div', { class: 'row muted' }, t('profile.verifiedShort'), tip(t('profile.verifiedNote'))))
          : h('div', { class: 'col' }, h('p', { class: 'muted' }, t('profile.accountDesc')),
            h('div', null, h('button', { class: 'btn primary', onclick: async () => {
              if (!(await ensureName())) return;
              await busy(async () => { const r = await api.createProfile({ guestId: getProfile().guestId, name: getProfile().name }); updateProfile((x) => ({ ...x, account: { id: r.id, token: r.token, name: r.name || x.name } })); }, t('profile.created'));
            } }, t('profile.createAccount')))),
        h('div', { class: 'mono muted', style: 'margin-top:12px;font-size:12px' }, `Guest ID: ${p.guestId.slice(0, 8)}…, ${t('profile.storage').toLowerCase()}: ${storageBackend()}`)));
  };
  draw();
  return { el: h('div', null, screenHead(t('menu.profile'), () => router.navigate('/')), host) };
};
export default screen;
