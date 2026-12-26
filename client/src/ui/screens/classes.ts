import { h, copyText, fmtNum } from '../dom';
import { t } from '../../localization';
import { loadoutErrorText } from '../../localization/content';
import type { ScreenFactory } from '../app';
import { confirmDialog, modal, panel, promptDialog, sfx, textInput, toast, toggle, type ModalHandle } from '../components/kit';
import { ABILITIES, ATTACHMENT_BY_ID, CAMOS, CLASS_BUDGET, DEFAULT_CLASSES, EQUIPMENT, MAX_CLASS_NAME_LEN, MAX_CUSTOM_CLASSES, PERKS, STREAKS, WEAPON_BY_ID, decodeLoadout, encodeLoadout, isUnlocked, sanitizeLoadout, validateLoadout, loadoutCost } from '@zf/shared/content/index';
import type { AbilityId, ClassLoadout, WeaponLoadout } from '@zf/shared/types/content';
import { customClassId, findClass, getCustomClasses, roomUnlocksAll, setCustomClass, unlockCtx, updatePrefs, getPrefs } from '../../core/state';
import { buildWeaponConfig, weaponListPanel } from './armory';
import { artImg } from '../components/art';
import { budgetBar } from '../components/charts';
import { itemArt, itemDetail, itemInfo, type ItemKind } from '../components/items';
import { choiceGrid, emptyArt, keepFocus, screenHead, tip } from '../components/visual';
import { icon } from '../icons';

type UnlockContext = ReturnType<typeof unlockCtx>;
type ItemSlot = 'lethal' | 'tactical' | 'ability' | `perk${0 | 1 | 2}` | `streak${0 | 1 | 2}`;
interface SlotDef { slot: ItemSlot; kind: ItemKind; label: string; value: string | null; nullable: boolean; options: string[] }

/** Las nueve casillas de la clase con lo que admite cada una. */
function slotDefs(c: ClassLoadout): SlotDef[] {
  const eq = (type: 'lethal' | 'tactical'): SlotDef => ({ slot: type, kind: 'equipment', label: t(`classes.${type}`), value: c[type], nullable: false, options: EQUIPMENT.filter((e) => e.type === type).map((e) => e.id) });
  return [
    eq('lethal'), eq('tactical'), { slot: 'ability', kind: 'ability', label: t('classes.ability'), value: c.ability, nullable: true, options: ABILITIES.map((a) => a.id) },
    ...([0, 1, 2] as const).map((i): SlotDef => ({ slot: `perk${i}`, kind: 'perk', label: t('classes.perkCat', { n: i + 1 }), value: c.perks[i] ?? null, nullable: true, options: PERKS.filter((p) => p.category === i + 1).map((p) => p.id) })),
    ...([0, 1, 2] as const).map((i): SlotDef => ({ slot: `streak${i}`, kind: 'streak', label: `${t('classes.streakSlot')} ${i + 3}`, value: c.streaks[i] ?? null, nullable: true, options: STREAKS.map((s) => s.id) })),
  ];
}
function withSlot(c: ClassLoadout, slot: ItemSlot, id: string | null): ClassLoadout {
  if (slot === 'lethal' || slot === 'tactical') return { ...c, [slot]: id } as ClassLoadout;
  if (slot === 'ability') return { ...c, ability: id as AbilityId | null };
  const i = Number(slot.slice(-1)), key = slot.startsWith('perk') ? 'perks' : 'streaks';
  const list = [...c[key]] as Array<string | null>;
  list[i] = id;
  return { ...c, [key]: list } as ClassLoadout;
}

/** Elegir una pieza: rejilla de imágenes y, al lado, la ficha de la que se está mirando. */
function openItemPicker(d: SlotDef, ctx: UnlockContext, onPick: (id: string | null) => void): void {
  let sel = d.value ?? d.options[0] ?? '';
  const detail = h('div', { class: 'picker-side' });
  const show = (id: string): void => {
    const lvl = itemInfo(d.kind, id)?.unlockLevel ?? 0, un = isUnlocked(d.kind, id, ctx);
    detail.replaceChildren(itemDetail(d.kind, id), ...(un ? [] : [h('p', { class: 'lock' }, icon('lock', 13), t('classes.lockedNote', { n: lvl }))]));
  };
  const grid = choiceGrid<string>({
    label: d.label, value: d.value, cls: 'items', pickLocked: true, onChange: (v) => { sel = v; show(v); }, onPeek: (v) => show(v ?? sel),
    options: d.options.map((id) => { const it = itemInfo(d.kind, id)!; const un = isUnlocked(d.kind, id, ctx);
      return { id, label: it.name, art: itemArt(d.kind, id), meta: d.kind === 'streak' ? `${fmtNum(it.cost)} ${t('streaks.points')}` : t('armory.cost', { n: it.cost }), locked: un ? null : t('armory.unlockAt', { n: it.unlockLevel }) }; }),
  });
  show(sel);
  modal(d.label, h('div', { class: 'picker' }, grid, detail), [
    { label: t('common.cancel'), kind: 'ghost', onClick: (m) => m.close() },
    ...(d.nullable && d.value ? [{ label: t('classes.takeOff'), onClick: (m: ModalHandle) => { m.close(); onPick(null); } }] : []),
    { label: t('common.equip'), kind: 'primary', onClick: (m) => { m.close(); if (sel && sel !== d.value) onPick(sel); } },
  ], { wide: true, leave: true });
}

/** La clase de un vistazo, sin controles: sala, tarjetas y selector. */
export function loadoutStrip(c: ClassLoadout): HTMLElement {
  const small: Node[] = [artImg('equipment', c.lethal, { alt: itemInfo('equipment', c.lethal)?.name ?? '' }), artImg('equipment', c.tactical, { alt: itemInfo('equipment', c.tactical)?.name ?? '' })];
  if (c.ability) small.push(artImg('abilities', c.ability, { alt: itemInfo('ability', c.ability)?.name ?? '' }));
  for (const s of c.streaks) if (s) small.push(artImg('streaks', s, { alt: itemInfo('streak', s)?.name ?? '' }));
  return h('div', { class: 'strip' }, h('div', { class: 'strip-guns' }, artImg('weapons', c.primary.weaponId, { alt: WEAPON_BY_ID[c.primary.weaponId]?.name ?? '' }), artImg('weapons', c.secondary.weaponId, { alt: WEAPON_BY_ID[c.secondary.weaponId]?.name ?? '' })), h('div', { class: 'strip-items' }, small));
}

/** Editor de una clase, dibujado como un equipamiento. `onChange` se llama con cada modificación (solo validada). */
export function buildClassEditor(initial: ClassLoadout, onChange: (c: ClassLoadout) => void, readOnly = false): HTMLElement {
  let c: ClassLoadout = structuredClone(initial);
  let unlockAll = false;
  const root = h('div', { class: 'stack' });
  const commit = (n: ClassLoadout): void => { c = n; onChange(c); render(); };

  const pickWeapon = (slot: 'primary' | 'secondary'): void => {
    // Borrador propio: cancelar no debe dejar los accesorios elegidos en la clase.
    let wl: WeaponLoadout = c[slot];
    const list = h('div', { class: 'panel wlist-host' }), cfg = h('div');
    const draw = (): void => {
      const top = list.scrollTop;
      keepFocus(list, () => list.replaceChildren(weaponListPanel(wl.weaponId, (id) => { wl = id === c[slot].weaponId ? c[slot] : { weaponId: id, attachments: [], camo: c[slot].camo }; draw(); }, (id) => WEAPON_BY_ID[id]?.slot === slot)));
      list.scrollTop = top;
      cfg.replaceChildren(buildWeaponConfig({ weaponId: wl.weaponId, loadout: wl, onChange: (n) => { wl = n; } }));
    };
    draw();
    modal(t(`slotkind.${slot}`), h('div', { class: 'arsenal in-modal' }, list, cfg), [
      { label: t('common.cancel'), kind: 'ghost', onClick: (m) => m.close() },
      { label: t('classes.useWeapon'), kind: 'primary', onClick: (m) => { commit({ ...c, [slot]: wl }); m.close(); } },
    ], { wide: true, leave: true });
    list.querySelector<HTMLElement>('.sel')?.scrollIntoView({ block: 'nearest' });
  };

  function render(): void {
    const ctx = unlockCtx(unlockAll);
    const v = validateLoadout(c, ctx);
    const cost = loadoutCost(c);
    const defs = slotDefs(c);
    const spent = (kind: ItemKind): number => defs.reduce((s, d) => s + (d.kind === kind && d.value ? itemInfo(kind, d.value)?.cost ?? 0 : 0), 0);
    const guns = Math.max(0, cost - spent('equipment') - spent('perk') - spent('ability'));
    const tile = (d: SlotDef): HTMLElement => {
      const it = d.value ? itemInfo(d.kind, d.value) : undefined;
      const locked = !!d.value && !isUnlocked(d.kind, d.value, ctx);
      const b = h('button', { type: 'button', class: `tile k-${d.kind}${it ? '' : ' none'}`, 'data-slot': d.slot, 'data-key': d.slot, 'data-value': d.value ?? '', 'aria-label': `${d.label}: ${it?.name ?? t('classes.none')}`, title: d.label },
        h('span', { class: 'tile-art' }, it ? itemArt(d.kind, d.value as string) : icon('plus', 26)),
        h('span', { class: 'tile-name' }, it?.name ?? (readOnly ? t('classes.emptySlot') : d.label)),
        locked ? h('span', { class: 'lock' }, icon('lock', 12), it?.unlockLevel) : null);
      b.addEventListener('click', () => {
        sfx('ui_click');
        if (!readOnly) openItemPicker(d, ctx, (id) => commit(withSlot(c, d.slot, id)));
        else if (it) modal(it.name, itemDetail(d.kind, d.value as string), [], { leave: true });
      });
      return b;
    };
    const wcard = (slot: 'primary' | 'secondary'): HTMLElement => {
      const wl = c[slot]; const w = WEAPON_BY_ID[wl.weaponId];
      const camo = CAMOS.find((x) => x.id === wl.camo);
      return h('div', { class: `card gun-card ${slot}` }, h('div', { class: 'row between' }, h('div', { class: 'field-label' }, t(`slotkind.${slot}`)), camo ? h('span', { class: 'camo-dot', title: `${t('armory.camo')}: ${camo.name}`, style: `background:linear-gradient(135deg,${camo.colors.join(',')})` }) : null),
        artImg('weapons', wl.weaponId),
        h('div', { class: 'row between' }, h('div', { class: 't' }, w?.name ?? '?'), readOnly ? null : h('button', { class: 'btn small', 'data-key': `w-${slot}`, onclick: () => pickWeapon(slot) }, t('classes.change'))),
        h('div', { class: 'att-row' }, wl.attachments.length ? wl.attachments.map((id) => h('span', { title: ATTACHMENT_BY_ID[id]?.name ?? id }, artImg('attachments', id, { alt: ATTACHMENT_BY_ID[id]?.name ?? id }))) : h('span', { class: 'muted none' }, t('compare.noAtt'))));
    };
    const nameInput = textInput(c.name, (val) => { c = { ...c, name: val.slice(0, MAX_CLASS_NAME_LEN) }; onChange(c); }, { max: MAX_CLASS_NAME_LEN });
    nameInput.disabled = readOnly; nameInput.dataset.key = 'name'; nameInput.setAttribute('aria-label', t('classes.name'));
    const group = (label: string, l: SlotDef[]): HTMLElement => h('section', { class: 'panel tiles-panel' }, h('h3', { class: 'panel-title' }, label), h('div', { class: 'tiles' }, l.map(tile)));
    const all = toggle(unlockAll, (x) => { unlockAll = x; render(); }, t('classes.previewUnlockAll'));
    keepFocus(root, () => root.replaceChildren(
      h('div', { class: 'class-top' }, panel(t('classes.name'), nameInput),
        h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, t('classes.budget', { cost, max: CLASS_BUDGET }), tip(t('classes.budgetHelp', { n: CLASS_BUDGET })), v.errors.length ? null : h('span', { class: 'ready', style: 'margin-left:auto' }, icon('check', 14), ' ', t('classes.valid'))),
          budgetBar([{ label: t('classes.guns'), n: guns, cls: 'b-w' }, { label: t('classes.equipment'), n: spent('equipment'), cls: 'b-e' }, { label: t('classes.perks'), n: spent('perk'), cls: 'b-p' }, { label: t('classes.ability'), n: spent('ability'), cls: 'b-a' }], CLASS_BUDGET, t('classes.budget', { cost, max: CLASS_BUDGET })),
          v.errors.length ? h('ul', { class: 'field-error' }, v.errors.map((e) => h('li', null, loadoutErrorText(e)))) : null, h('div', { style: 'margin-top:10px' }, all))),
      h('div', { class: 'gun-cards' }, wcard('primary'), wcard('secondary')),
      h('div', { class: 'grid tile-groups' }, group(t('classes.equipment'), defs.slice(0, 3)), group(t('classes.perks'), defs.slice(3, 6)), group(t('classes.streaks'), defs.slice(6)))));
  }
  render();
  return root;
}

/** Selector de clase (sala y partida). Sin `unlockAll` explícito manda la regla de la sala abierta. */
export function buildClassPicker(o: { onSelect: (c: ClassLoadout) => void; unlockAll?: boolean }): HTMLElement {
  const list = [...getCustomClasses().filter((x): x is ClassLoadout => x !== null), ...DEFAULT_CLASSES];
  const ctx = unlockCtx(o.unlockAll ?? roomUnlocksAll());
  return h('div', { class: 'cards pick-classes' }, list.map((c) => {
    const ok = validateLoadout(c, ctx).ok;
    const san = ok ? c : sanitizeLoadout(c, ctx);
    const b = h('button', { class: `card pick-class${getPrefs().activeClass === c.id ? ' sel' : ''}` }, h('span', { class: 't' }, c.name), loadoutStrip(san), h('span', { class: 'd' }, `${WEAPON_BY_ID[san.primary.weaponId]?.name} / ${WEAPON_BY_ID[san.secondary.weaponId]?.name}`), ok ? null : h('span', { class: 'd' }, t('classes.adjusted')));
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
    const active = getPrefs().activeClass;
    const item = (id: string, label: string, c: ClassLoadout | null): HTMLElement => {
      const b = h('button', { class: `card class-item${selId === id ? ' sel' : ''}${c ? '' : ' vacant'}`, 'data-key': id, 'aria-pressed': String(selId === id) },
        h('span', { class: 't' }, label), active === id ? h('span', { class: 'active-tag', title: t('classes.activeTag') }, icon('star', 14), h('span', { class: 'sr' }, t('classes.activeTag'))) : null,
        c ? [artImg('weapons', c.primary.weaponId), h('span', { class: 'd' }, WEAPON_BY_ID[c.primary.weaponId]?.name ?? '')] : null);
      b.addEventListener('click', () => { sfx('ui_click'); selId = id; router.replace(`/classes/${id}`); drawList(); drawEditor(); });
      return b;
    };
    keepFocus(listHost, () => listHost.replaceChildren(
      h('div', { class: 'field-label' }, t('classes.custom')), h('div', { class: 'class-items' }, slots.map((c, i) => item(customClassId(i), `${i + 1}. ${c ? c.name : t('classes.empty')}`, c))),
      h('div', { class: 'field-label' }, t('classes.defaults')), h('div', { class: 'class-items' }, DEFAULT_CLASSES.map((c) => item(c.id, c.name, c)))));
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
      edHost.replaceChildren(h('div', { class: 'panel' }, emptyArt('classes_used', t('classes.emptyText'), h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => { copyToCustom(DEFAULT_CLASSES[0] as ClassLoadout, idx); drawList(); drawEditor(); } }, t('classes.create')),
        h('button', { class: 'btn', onclick: () => void importCode() }, t('classes.import'))))));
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
    const el = h('div', null, screenHead(t('menu.classes'), () => router.navigate('/')), h('div', { class: 'classes-split' }, h('div', { class: 'panel col' }, listHost), edHost));
  return { el };
};
export default screen;
