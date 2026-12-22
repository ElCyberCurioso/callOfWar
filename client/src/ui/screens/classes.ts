import { h, copyText } from '../dom';
import { t } from '../../localization';
import { loadoutErrorText } from '../../localization/content';
import type { ScreenFactory } from '../app';
import { bar, confirmDialog, modal, panel, promptDialog, select, sfx, textInput, toast, toggle } from '../components/kit';
import { ABILITIES, CLASS_BUDGET, DEFAULT_CLASSES, EQUIPMENT, MAX_CLASS_NAME_LEN, MAX_CUSTOM_CLASSES, PERKS, STREAKS, WEAPON_BY_ID, decodeLoadout, encodeLoadout, isUnlocked, sanitizeLoadout, validateLoadout, loadoutCost } from '@zf/shared/content/index';
import type { AbilityId, ClassLoadout, StreakId, WeaponLoadout } from '@zf/shared/types/content';
import { activeClass, customClassId, findClass, getCustomClasses, roomUnlocksAll, setCustomClass, unlockCtx, updatePrefs, stateEvents, getPrefs } from '../../core/state';
import { buildWeaponConfig, weaponListPanel } from './armory';

function lockedLabel(name: string, ok: boolean, lvl: number): string { return ok ? name : `🔒 ${name} (${lvl})`; }

/** Editor de una clase. `onChange` se llama con cada modificación (ya saneada contra el presupuesto no; solo validada). */
export function buildClassEditor(initial: ClassLoadout, onChange: (c: ClassLoadout) => void, readOnly = false): HTMLElement {
  let c: ClassLoadout = structuredClone(initial);
  let unlockAll = false;
  const root = h('div', { class: 'col' });
  const commit = (n: ClassLoadout): void => { c = n; onChange(c); render(); };

  const pickWeapon = (slot: 'primary' | 'secondary'): void => {
    // Borrador propio: cancelar no debe dejar los accesorios elegidos en la clase.
    let wl: WeaponLoadout = c[slot];
    const host = h('div', { class: 'split', style: 'grid-template-columns:240px 1fr' });
    const draw = (): void => {
      host.replaceChildren(
        weaponListPanel(wl.weaponId, (id) => { wl = id === c[slot].weaponId ? c[slot] : { weaponId: id, attachments: [], camo: c[slot].camo }; draw(); }, (id) => WEAPON_BY_ID[id]?.slot === slot),
        buildWeaponConfig({ weaponId: wl.weaponId, loadout: wl, onChange: (n) => { wl = n; } }));
    };
    draw();
    modal(t(`slotkind.${slot}`), host, [
      { label: t('common.cancel'), kind: 'ghost', onClick: (m) => m.close() },
      { label: t('classes.useWeapon'), kind: 'primary', onClick: (m) => {
        commit({ ...c, [slot]: wl });
        m.close();
      } },
    ], { wide: true });
  };

  function render(): void {
    const ctx = unlockCtx(unlockAll);
    const v = validateLoadout(c, ctx);
    const cost = loadoutCost(c);
    const dis = readOnly;
    const eq = (type: 'lethal' | 'tactical'): HTMLSelectElement => {
      const s = select<string>(c[type], EQUIPMENT.filter((e) => e.type === type).map((e) => [e.id, lockedLabel(e.name, isUnlocked('equipment', e.id, ctx), e.unlockLevel)] as [string, string]), (id) => commit({ ...c, [type]: id } as ClassLoadout));
      s.disabled = dis; return s;
    };
    const perkSel = (i: 0 | 1 | 2): HTMLSelectElement => {
      const opts: Array<[string, string]> = [['', t('classes.none')], ...PERKS.filter((p) => p.category === i + 1).map((p) => [p.id, lockedLabel(p.name, isUnlocked('perk', p.id, ctx), p.unlockLevel)] as [string, string])];
      const s = select<string>(c.perks[i] ?? '', opts, (id) => { const perks = [...c.perks] as ClassLoadout['perks']; perks[i] = id || null; commit({ ...c, perks }); });
      s.disabled = dis; return s;
    };
    const streakSel = (i: 0 | 1 | 2): HTMLSelectElement => {
      const opts: Array<[string, string]> = [['', t('classes.none')], ...STREAKS.map((s) => [s.id, lockedLabel(`${s.name} · ${s.cost}`, isUnlocked('streak', s.id, ctx), s.unlockLevel)] as [string, string])];
      const s = select<string>(c.streaks[i] ?? '', opts, (id) => { const streaks = [...c.streaks] as ClassLoadout['streaks']; streaks[i] = (id || null) as StreakId | null; commit({ ...c, streaks }); });
      s.disabled = dis; return s;
    };
    const abilitySel = select<string>(c.ability ?? '', [['', t('classes.none')], ...ABILITIES.map((a) => [a.id, lockedLabel(a.name, isUnlocked('ability', a.id, ctx), a.unlockLevel)] as [string, string])], (id) => commit({ ...c, ability: (id || null) as AbilityId | null }));
    abilitySel.disabled = dis;
    const wcard = (slot: 'primary' | 'secondary'): HTMLElement => {
      const wl = c[slot]; const w = WEAPON_BY_ID[wl.weaponId];
      return h('div', { class: 'card' }, h('div', { class: 'field-label' }, t(`slotkind.${slot}`)), h('div', { class: 't' }, w?.name ?? '?'),
        h('div', { class: 'd' }, `${wl.attachments.length} ${t('classes.attachments')} · ${wl.camo}`),
        dis ? null : h('button', { class: 'btn small', onclick: () => pickWeapon(slot) }, t('classes.change')));
    };
    const nameInput = textInput(c.name, (val) => { c = { ...c, name: val.slice(0, MAX_CLASS_NAME_LEN) }; onChange(c); }, { max: MAX_CLASS_NAME_LEN });
    nameInput.disabled = dis;
    root.replaceChildren(
      panel(t('classes.name'), nameInput),
      panel(t('classes.budget', { cost, max: CLASS_BUDGET }), bar(cost / CLASS_BUDGET, cost > CLASS_BUDGET ? 'bad' : ''),
        v.errors.length ? h('ul', { class: 'field-error' }, v.errors.map((e) => h('li', null, loadoutErrorText(e)))) : h('div', { class: 'ready' }, '✔ ' + t('classes.valid')),
        h('div', { style: 'margin-top:8px' }, toggle(unlockAll, (x) => { unlockAll = x; render(); }, t('classes.previewUnlockAll')))),
      h('div', { class: 'grid cols-2' }, wcard('primary'), wcard('secondary')),
      panel(t('classes.equipment'), h('div', { class: 'grid cols-2' }, h('label', { class: 'field' }, h('span', null, t('classes.lethal')), eq('lethal')), h('label', { class: 'field' }, h('span', null, t('classes.tactical')), eq('tactical')))),
      panel(t('classes.perks'), h('div', { class: 'grid cols-3' }, ([0, 1, 2] as const).map((i) => h('label', { class: 'field' }, h('span', null, t('classes.perkCat', { n: i + 1 })), perkSel(i))))),
      panel(t('classes.ability'), abilitySel),
      panel(t('classes.streaks'), h('div', { class: 'grid cols-3' }, ([0, 1, 2] as const).map((i) => h('label', { class: 'field' }, h('span', null, `${t('classes.streakSlot')} ${i + 3}`), streakSel(i))))));
  }
  render();
  return root;
}

/** Selector de clase (sala y partida). Sin `unlockAll` explícito manda la regla de la sala abierta. */
export function buildClassPicker(o: { onSelect: (c: ClassLoadout) => void; unlockAll?: boolean }): HTMLElement {
  const list = [...getCustomClasses().filter((x): x is ClassLoadout => x !== null), ...DEFAULT_CLASSES];
  const ctx = unlockCtx(o.unlockAll ?? roomUnlocksAll());
  return h('div', { class: 'cards' }, list.map((c) => {
    const ok = validateLoadout(c, ctx).ok;
    const san = ok ? c : sanitizeLoadout(c, ctx);
    const b = h('button', { class: `card${getPrefs().activeClass === c.id ? ' sel' : ''}` }, h('span', { class: 't' }, c.name), h('span', { class: 'd' }, `${WEAPON_BY_ID[san.primary.weaponId]?.name} / ${WEAPON_BY_ID[san.secondary.weaponId]?.name}`), ok ? null : h('span', { class: 'd' }, t('classes.adjusted')));
    b.addEventListener('click', () => { sfx('ui_click'); o.onSelect(san); });
    return b;
  }));
}

const screen: ScreenFactory = ({ route, router }) => {
  let selId = route.params.id ?? getPrefs().activeClass;
  const listHost = h('div', { class: 'col' });
  const edHost = h('div');
  const drawList = (): void => {
    const slots = getCustomClasses();
    listHost.replaceChildren(
      h('div', { class: 'field-label' }, t('classes.custom')),
      ...slots.map((c, i) => {
        const id = customClassId(i);
        const b = h('button', { class: `card${selId === id ? ' sel' : ''}` }, h('span', { class: 't' }, `${i + 1}. ${c ? c.name : t('classes.empty')}`), c ? h('span', { class: 'd' }, `${WEAPON_BY_ID[c.primary.weaponId]?.name ?? ''}`) : null, getPrefs().activeClass === id ? h('span', { class: 'lockbadge' }, '★') : null);
        b.addEventListener('click', () => { sfx('ui_click'); selId = id; router.replace(`/classes/${id}`); drawList(); drawEditor(); });
        return b;
      }),
      h('div', { class: 'field-label' }, t('classes.defaults')),
      ...DEFAULT_CLASSES.map((c) => {
        const b = h('button', { class: `card${selId === c.id ? ' sel' : ''}` }, h('span', { class: 't' }, c.name), getPrefs().activeClass === c.id ? h('span', { class: 'lockbadge' }, '★') : null);
        b.addEventListener('click', () => { sfx('ui_click'); selId = c.id; router.replace(`/classes/${c.id}`); drawList(); drawEditor(); });
        return b;
      }));
  };

  const drawEditor = (): void => {
    const customIdx = /^custom_(\d+)$/.exec(selId);
    const idx = customIdx ? Number(customIdx[1]) - 1 : -1;
    const isCustom = idx >= 0 && idx < MAX_CUSTOM_CLASSES;
    const existing = isCustom ? getCustomClasses()[idx] ?? null : findClass(selId) ?? null;
    const copyToCustom = (src: ClassLoadout, preferIdx = -1): number => {
      const slots = getCustomClasses();
      const target = preferIdx >= 0 ? preferIdx : slots.findIndex((x) => x === null);
      if (target < 0) { toast(t('classes.full'), 'error'); return -1; }
      setCustomClass(target, { ...structuredClone(src), id: customClassId(target), name: src.name.slice(0, MAX_CLASS_NAME_LEN) });
      return target;
    };
    const importCode = async (): Promise<void> => {
      const code = await promptDialog(t('classes.import'), t('classes.code'), { max: 400 });
      if (!code) return;
      const dec = decodeLoadout(code);
      if (!dec) { toast(t('classes.badCode'), 'error'); return; }
      const san = sanitizeLoadout(dec, unlockCtx(false));
      const i = copyToCustom({ ...san, name: dec.name || san.name });
      if (i >= 0) { selId = customClassId(i); router.replace(`/classes/${selId}`); drawList(); drawEditor(); toast(t('classes.imported'), 'success'); }
    };
    if (!existing && !isCustom) { edHost.replaceChildren(panel(null, t('classes.notFound'))); return; }
    if (!existing) {
      edHost.replaceChildren(panel(t('classes.empty'), h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => { copyToCustom(DEFAULT_CLASSES[0] as ClassLoadout, idx); drawList(); drawEditor(); } }, t('classes.create')),
        h('button', { class: 'btn', onclick: () => void importCode() }, t('classes.import')))));
      return;
    }
    // El editor guarda sin redibujar los botones: duplicar y copiar el código parten de lo último editado.
    let edited: ClassLoadout = existing;
    const actions = h('div', { class: 'row' },
      h('button', { class: 'btn primary', onclick: () => { updatePrefs({ activeClass: existing.id }); toast(t('classes.activated'), 'success'); drawList(); } }, t('classes.setActive')),
      isCustom ? null : h('button', { class: 'btn', onclick: () => { const i = copyToCustom(existing); if (i >= 0) { selId = customClassId(i); router.replace(`/classes/${selId}`); drawList(); drawEditor(); } } }, t('classes.copyToCustom')),
      isCustom ? h('button', { class: 'btn', onclick: () => { const i = copyToCustom(edited); if (i >= 0) { drawList(); toast(t('classes.duplicated'), 'success'); } } }, t('classes.duplicate')) : null,
      isCustom ? h('button', { class: 'btn', onclick: async () => { if (await confirmDialog(t('classes.reset'), t('classes.resetConfirm'))) { copyToCustom(DEFAULT_CLASSES[0] as ClassLoadout, idx); drawList(); drawEditor(); } } }, t('classes.reset')) : null,
      isCustom ? h('button', { class: 'btn danger', onclick: async () => { if (await confirmDialog(t('classes.delete'), t('classes.deleteConfirm'), { danger: true })) { setCustomClass(idx, null); if (getPrefs().activeClass === existing.id) updatePrefs({ activeClass: 'default_assault' }); drawList(); drawEditor(); } } }, t('classes.delete')) : null,
      h('button', { class: 'btn', onclick: async () => { toast(t((await copyText(encodeLoadout(edited))) ? 'classes.codeCopied' : 'common.copyFailed')); } }, t('classes.share')),
      h('button', { class: 'btn', onclick: () => void importCode() }, t('classes.import')));
    edHost.replaceChildren(actions, buildClassEditor(existing, (n) => { if (isCustom) { edited = { ...n, id: customClassId(idx) }; setCustomClass(idx, edited); drawList(); } }, !isCustom));
  };
  drawList(); drawEditor();
  const off = stateEvents.on('classes', () => undefined);
  void activeClass;
  const el = h('div', null,
    h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.classes'))),
    h('div', { class: 'split' }, panel(null, listHost), edHost));
  return { el, dispose: off };
};
export default screen;
