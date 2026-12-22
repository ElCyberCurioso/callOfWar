import { h } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { badge, bar, field, modal, panel, select, sfx, toast } from '../components/kit';
import { ATTACHMENTS, ATTACHMENT_BY_ID, CAMOS, DEFAULT_CLASSES, HIGHER_IS_BETTER, MAX_ATTACHMENTS_PER_WEAPON, WEAPONS, WEAPON_BY_ID, isUnlocked, weaponLevelFromXp, DEFAULT_CAMO_ID, MAX_CUSTOM_CLASSES, modEffect } from '@zf/shared/content/index';
import type { ClassLoadout, StatModKey, WeaponLoadout, WeaponClass } from '@zf/shared/types/content';
import { activeClass, customClassId, getCustomClasses, getPrefs, getProfile, setCustomClass, unlockCtx, updatePrefs, updateProfile, weaponConfig } from '../../core/state';
import { services } from '../../core/services';
import { compareTable } from '../components/weaponCompare';
import { weaponClassIcon } from '../icons';
import { BAR_STATS, effectiveStats, quality } from '../weaponStats';
import { launchRange } from '../launch';

const CLASS_ORDER: WeaponClass[] = ['ar', 'smg', 'lmg', 'sniper', 'shotgun', 'tactical', 'pistol'];

export interface WeaponConfigOpts {
  weaponId: string;
  loadout: WeaponLoadout;
  onChange: (wl: WeaponLoadout) => void;
  /** Mostrar acciones de campo de tiro / guardar en clase. */
  actions?: boolean;
}

/** Configurador de arma: accesorios (1 por ranura, máx. 5), camuflajes, comparativa y nivel. */
export function buildWeaponConfig(o: WeaponConfigOpts): HTMLElement {
  const w = WEAPON_BY_ID[o.weaponId];
  const root = h('div', { class: 'col' });
  if (!w) return root;
  let wl: WeaponLoadout = { ...o.loadout, weaponId: o.weaponId, attachments: [...o.loadout.attachments] };
  let hover: string | null = null;

  const render = (): void => {
    const uctx = { ...unlockCtx(false), weaponId: w.id };
    const xp = getProfile().weaponXp[w.id] ?? 0;
    const lv = weaponLevelFromXp(xp);
    const cur = effectiveStats(w.id, wl.attachments);
    let cand = cur;
    if (hover) {
      const a = ATTACHMENT_BY_ID[hover];
      if (a) cand = effectiveStats(w.id, [...wl.attachments.filter((id) => ATTACHMENT_BY_ID[id]?.slot !== a.slot), a.id]);
    }
    const statRows = BAR_STATS.map((b) => {
      const cv = (cur?.[b.key] as number) ?? 0, nv = (cand?.[b.key] as number) ?? cv;
      const dir = hover ? modEffect(b.key as StatModKey, cv === 0 ? 1 : nv / cv) : 0;
      const hib = HIGHER_IS_BETTER[b.key];
      const better = hover && nv !== cv && (hib === null ? false : (nv > cv) === (hib !== false));
      const worse = hover && nv !== cv && !better && hib !== null;
      void dir;
      const barEl = bar(quality(b.key, hover ? nv : cv), better ? 'good' : worse ? 'bad' : '');
      return h('div', { class: 'stat-row' }, h('span', null, t(b.label)), barEl,
        h('span', { class: `v ${better ? 'better' : worse ? 'worse' : ''}` }, b.fmt(hover ? nv : cv)));
    });

    const slotBlocks = w.attachmentSlots.map((slot) => {
      const cands = w.allowedAttachments.map((id) => ATTACHMENT_BY_ID[id]).filter((a) => a && a.slot === slot);
      if (!cands.length) return null;
      return h('div', null, h('div', { class: 'field-label' }, t(`slot.${slot}`)),
        h('div', { class: 'maplist' },
          h('button', { class: `chip${wl.attachments.every((id) => ATTACHMENT_BY_ID[id]?.slot !== slot) ? ' on' : ''}`, onclick: () => { wl = { ...wl, attachments: wl.attachments.filter((id) => ATTACHMENT_BY_ID[id]?.slot !== slot) }; o.onChange(wl); services.scene.setWeapon(wl); render(); } }, t('armory.none')),
          cands.map((a) => {
            if (!a) return null;
            const unlocked = isUnlocked('attachment', a.id, uctx);
            const on = wl.attachments.includes(a.id);
            const full = !on && wl.attachments.filter((id) => ATTACHMENT_BY_ID[id]?.slot !== slot).length >= MAX_ATTACHMENTS_PER_WEAPON;
            const b = h('button', { class: `chip${on ? ' on' : ''}`, title: a.description, disabled: !unlocked || full }, a.name, !unlocked ? ` 🔒${a.unlockWeaponLevel}` : '');
            b.addEventListener('mouseenter', () => { hover = a.id; services.scene.highlightAttachmentSlot(slot); render(); });
            b.addEventListener('mouseleave', () => { hover = null; services.scene.highlightAttachmentSlot(null); render(); });
            b.addEventListener('click', () => {
              const others = wl.attachments.filter((id) => ATTACHMENT_BY_ID[id]?.slot !== slot);
              wl = { ...wl, attachments: on ? others : [...others, a.id] };
              sfx('ui_click'); o.onChange(wl); services.scene.setWeapon(wl); render();
            });
            return b;
          })));
    });

    const camos = h('div', { class: 'maplist' }, CAMOS.map((c) => {
      const un = isUnlocked('camo', c.id, uctx);
      const b = h('button', { class: `chip${wl.camo === c.id ? ' on' : ''}`, disabled: !un, title: c.name, style: `border-left:10px solid ${c.colors[0]}` }, c.name, !un ? ` 🔒${c.unlockWeaponLevel}` : '');
      b.addEventListener('click', () => { wl = { ...wl, camo: c.id }; updateProfile((p) => ({ ...p, weaponCamos: { ...p.weaponCamos, [w.id]: c.id } })); o.onChange(wl); services.scene.setWeapon(wl); render(); });
      return b;
    }));

    root.replaceChildren(
      h('div', null, h('h3', null, w.name), h('div', { class: 'muted' }, t(`wclass.${w.class}`), ' · ', t('armory.cost', { n: w.cost })), h('p', { class: 'muted' }, w.description)),
      h('div', null, h('div', { class: 'row between' }, h('span', { class: 'field-label' }, t('armory.weaponLevel')), h('span', { class: 'mono' }, `${lv.level}`)), bar(lv.xpForNext === 0 ? 1 : lv.xpIntoLevel / (lv.xpIntoLevel + lv.xpForNext))),
      h('div', null, statRows),
      hover ? h('div', { class: 'muted' }, ATTACHMENT_BY_ID[hover]?.description ?? '') : null,
      slotBlocks,
      h('div', null, h('div', { class: 'field-label' }, t('armory.camo')), camos),
      o.actions ? h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => void launchRange({ weaponId: w.id, attachments: wl.attachments, camo: wl.camo }) }, t('armory.tryRange')),
        h('button', { class: 'btn primary', onclick: () => saveToClass(wl) }, t('armory.saveToClass'))) : null);
  };
  render();
  return root;
}

function saveToClass(wl: WeaponLoadout): void {
  const w = WEAPON_BY_ID[wl.weaponId];
  if (!w) return;
  const slots = getCustomClasses();
  let idx = Math.max(0, slots.findIndex((c) => c === null));
  const sel = select<string>(String(idx), slots.map((c, i) => [String(i), `${i + 1}. ${c ? c.name : t('classes.empty')}`] as [string, string]), (v) => (idx = Number(v)));
  const m = modal(t('armory.saveToClass'), h('div', { class: 'col' }, h('p', null, t('armory.saveHint', { slot: t(`slotkind.${w.slot}`) })), sel), [
    { label: t('common.cancel'), kind: 'ghost', onClick: (mm) => mm.close() },
    { label: t('common.save'), kind: 'primary', onClick: (mm) => {
      const base: ClassLoadout = slots[idx] ?? { ...structuredClone(activeClass()), id: customClassId(idx), name: `${t('classes.custom')} ${idx + 1}` };
      const next: ClassLoadout = { ...base, id: customClassId(idx), [w.slot]: wl } as ClassLoadout;
      setCustomClass(idx, next); updatePrefs({ activeClass: next.id }); toast(t('armory.saved'), 'success'); mm.close();
    } },
  ]);
  void m; void MAX_CUSTOM_CLASSES; void DEFAULT_CLASSES; void ATTACHMENTS;
}

export function weaponListPanel(selected: string, onSelect: (id: string) => void, filter?: (id: string) => boolean): HTMLElement {
  const ctx = unlockCtx(false);
  const root = h('div', { class: 'col' });
  for (const cls of CLASS_ORDER) {
    const ws = WEAPONS.filter((x) => x.class === cls && (!filter || filter(x.id)));
    if (!ws.length) continue;
    root.appendChild(h('div', { class: 'field-label' }, t(`wclass.${cls}`)));
    for (const x of ws) {
      const un = isUnlocked('weapon', x.id, ctx);
      const b = h('button', { class: `card${selected === x.id ? ' sel' : ''}${un ? '' : ' locked'}`, 'aria-pressed': String(selected === x.id) },
        h('div', { class: 'row' }, weaponClassIcon(x.class), h('span', { class: 't' }, x.name)),
        h('div', { class: 'd' }, un ? t('armory.cost', { n: x.cost }) : t('armory.unlockAt', { n: x.unlockLevel })),
        un ? null : h('span', { class: 'lockbadge' }, '🔒'));
      b.addEventListener('mouseenter', () => sfx('ui_hover'));
      b.addEventListener('click', () => { sfx('ui_click'); onSelect(x.id); });
      root.appendChild(b);
    }
  }
  return root;
}

const screen: ScreenFactory = ({ route, router }) => {
  let weaponId = route.params.weaponId && WEAPON_BY_ID[route.params.weaponId] ? route.params.weaponId : (getPrefs().armoryWeapon && WEAPON_BY_ID[getPrefs().armoryWeapon as string] ? getPrefs().armoryWeapon as string : activeClass().primary.weaponId);
  const listHost = h('div'); const cfgHost = h('div');
  const previewHost = h('div', { class: 'preview-slot' }, h('div', { class: 'hint' }, t('armory.previewHint')));
  const cur: Record<string, WeaponLoadout> = {};
  const cmpHost = h('div', { style: 'margin-top:16px' });
  let compareId = '';
  const configOf = (id: string): WeaponLoadout => (cur[id] ??= weaponConfig(id));
  // Compara tal como están configuradas ahora: la otra arma se ajusta seleccionándola en la lista.
  const drawCompare = (): void => {
    const other = compareId && compareId !== weaponId ? configOf(compareId) : null;
    cmpHost.replaceChildren(field(t('compare.with'), select<string>(other ? compareId : '', [['', t('armory.none')], ...WEAPONS.filter((w) => w.id !== weaponId).map((w) => [w.id, w.name] as [string, string])], (id) => { compareId = id; drawCompare(); })),
      ...(other ? [compareTable(configOf(weaponId), other), h('div', { class: 'row', style: 'margin-top:10px;flex-wrap:wrap' },
        h('button', { class: 'btn', onclick: () => { const id = compareId; compareId = weaponId; pick(id); } }, t('compare.edit', { name: WEAPON_BY_ID[other.weaponId]?.name ?? '' })),
        h('button', { class: 'btn', onclick: () => { const a = configOf(weaponId); void launchRange({ weaponId, attachments: a.attachments, camo: a.camo, compare: other }); } }, t('compare.range')))] : []));
  };
  const pick = (id: string): void => { weaponId = id; updatePrefs({ armoryWeapon: id }); draw(); };
  const draw = (): void => {
    listHost.replaceChildren(weaponListPanel(weaponId, pick));
    const wl = configOf(weaponId);
    cfgHost.replaceChildren(buildWeaponConfig({ weaponId, loadout: wl, actions: true, onChange: (n) => { cur[weaponId] = n; drawCompare(); } }));
    drawCompare();
    services.scene.setMode('weapon'); services.scene.setWeapon(wl);
  };
  draw();
  const offInput = services.scene.attachInput(previewHost);
  void badge;
  const el = h('div', null,
    h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.armory'))),
    h('div', { class: 'split armory' }, panel(null, listHost), previewHost, panel(null, cfgHost, cmpHost)));
  return { el, dispose() { offInput(); services.scene.setMode('background'); } };
};
export default screen;
