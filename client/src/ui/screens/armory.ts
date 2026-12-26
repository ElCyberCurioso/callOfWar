import { h, svgEl } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { field, modal, segmented, select, sfx, toast } from '../components/kit';
import { ATTACHMENT_BY_ID, CAMOS, MAX_ATTACHMENTS_PER_WEAPON, WEAPONS, WEAPON_BY_ID, isUnlocked, weaponLevelFromXp, modEffect } from '@zf/shared/content/index';
import type { AttachmentDef, AttachmentSlot, ClassLoadout, StatModKey, WeaponClass, WeaponLoadout } from '@zf/shared/types/content';
import { activeClass, customClassId, getCustomClasses, getPrefs, getProfile, setCustomClass, unlockCtx, updatePrefs, updateProfile, weaponConfig } from '../../core/state';
import { services } from '../../core/services';
import { compareTable } from '../components/weaponCompare';
import { artImg } from '../components/art';
import { radar, ring } from '../components/charts';
import { keepFocus, screenHead, tip } from '../components/visual';
import { glyph, icon } from '../icons';
import { BAR_STATS, effectiveStats, quality } from '../weaponStats';
import { launchRange } from '../launch';

const CLASS_ORDER: WeaponClass[] = ['ar', 'smg', 'lmg', 'sniper', 'shotgun', 'tactical', 'pistol'];

/** Dónde está cada pieza en la imagen de perfil (en % del ancho y alto), en el orden de `ANCHOR_SLOTS`. */
const ANCHOR_SLOTS: AttachmentSlot[] = ['stock', 'optic', 'barrel', 'muzzle', 'grip', 'magazine', 'extra'];
const ANCHORS: Record<string, number[]> = {
  ax14: [10, 38, 40, 22, 80, 32, 95, 32, 66, 36, 47, 62, 60, 26], anvil_hg: [10, 40, 38, 26, 82, 40, 95, 40, 60, 40, 42, 69, 68, 47], atlas_r: [10, 52, 36, 30, 80, 47, 96, 47, 58, 45, 36, 64, 66, 53],
  bastion_lm5: [10, 48, 34, 30, 84, 44, 96, 45, 58, 44, 38, 66, 70, 53], corvus_c5: [8, 38, 42, 24, 84, 36, 95, 36, 64, 36, 46, 66, 56, 26], hades_44: [20, 60, 40, 6, 58, 22, 83, 22, 22, 72, 36, 22, 40, 45],
  halcyon_g3: [10, 45, 40, 24, 84, 37, 95, 37, 62, 38, 40, 62, 55, 30], kestrel_v: [10, 35, 42, 12, 80, 28, 92, 28, 51, 60, 36, 70, 46, 36], longinus_sa50: [8, 45, 38, 29, 82, 45, 94, 45, 60, 45, 39, 64, 68, 54],
  nox_s7: [24, 30, 44, 14, 70, 28, 78, 28, 40, 58, 52, 75, 63, 15], phantom_12: [8, 42, 38, 25, 82, 39, 95, 39, 60, 40, 40, 62, 55, 30], raven_k2: [30, 40, 40, 5, 60, 10, 73, 10, 32, 45, 31, 80, 51, 30],
  sentinel_sd8: [8, 40, 35, 22, 78, 38, 94, 40, 60, 38, 40, 62, 52, 28], sparrow_p9: [28, 50, 40, 10, 60, 15, 77, 17, 30, 62, 30, 90, 60, 33], striker_m3: [12, 45, 38, 26, 72, 38, 95, 42, 60, 48, 67, 47, 82, 47],
  vectoris: [10, 38, 35, 20, 82, 35, 94, 35, 58, 37, 43, 65, 70, 25], vx9: [16, 35, 44, 18, 76, 26, 85, 27, 68, 30, 56, 70, 62, 18], wraith_5: [10, 38, 40, 18, 78, 28, 94, 30, 62, 32, 52, 70, 68, 20],
};
function anchor(weaponId: string, slot: AttachmentSlot): [number, number] {
  const a = ANCHORS[weaponId] ?? ANCHORS.ax14 as number[], i = ANCHOR_SLOTS.indexOf(slot) * 2;
  return [a[i] ?? 50, a[i + 1] ?? 50];
}

export interface WeaponConfigOpts {
  weaponId: string;
  loadout: WeaponLoadout;
  onChange: (wl: WeaponLoadout) => void;
  /** Mostrar acciones de campo de tiro / guardar en clase. */
  actions?: boolean;
  /** Hueco que deja ver el modelo 3D: si se da, se puede alternar entre esquema y 3D. */
  preview?: HTMLElement;
  /** Contenido extra bajo la ficha (comparativa del arsenal). */
  extra?: HTMLElement;
}
/** Vista y ranura abiertas: se conservan al cambiar de arma. */
const view = { mode: 'scheme' as 'scheme' | '3d', slot: 'optic' as AttachmentSlot };

/** Lo que cambia un accesorio, en las barras que se muestran: «Retroceso −12 %». */
function deltas(a: AttachmentDef): HTMLElement[] {
  return BAR_STATS.flatMap((b) => {
    const m = a.mods[b.key];
    if (m === undefined || m === 1) return [];
    const e = modEffect(b.key as StatModKey, m);
    return [h('span', { class: e > 0 ? 'better' : e < 0 ? 'worse' : 'muted' }, `${t(b.label)} ${m > 1 ? '+' : '−'}${Math.round(Math.abs(m - 1) * 100)}%`)];
  });
}

/** Configurador de arma: esquema con las piezas señaladas, accesorios (1 por ranura, máx. 5), camuflajes y gráfico. */
export function buildWeaponConfig(o: WeaponConfigOpts): HTMLElement {
  const w = WEAPON_BY_ID[o.weaponId];
  const main = h('div', { class: 'stack' }), side = h('div', { class: 'col wside' });
  const root = h('div', { class: 'wcfg' }, main, side);
  if (!w) return root;
  let wl: WeaponLoadout = { ...o.loadout, weaponId: o.weaponId, attachments: [...o.loadout.attachments] };
  const inSlot = (slot: AttachmentSlot): AttachmentDef | undefined => wl.attachments.map((id) => ATTACHMENT_BY_ID[id]).find((a) => a?.slot === slot);
  const candidates = (slot: AttachmentSlot): AttachmentDef[] => w.allowedAttachments.map((id) => ATTACHMENT_BY_ID[id]).filter((a): a is AttachmentDef => !!a && a.slot === slot);
  const slots = ANCHOR_SLOTS.filter((s) => w.attachmentSlots.includes(s) && candidates(s).length > 0);
  if (!slots.includes(view.slot)) view.slot = slots[0] ?? 'optic';
  const apply = (n: WeaponLoadout): void => { wl = n; o.onChange(wl); services.scene.setWeapon(wl); drawMain(); drawSide(null); };

  const slotTile = (slot: AttachmentSlot): HTMLElement => {
    const a = inSlot(slot);
    const b = h('button', { type: 'button', class: `slot-tile${view.slot === slot ? ' sel' : ''}${a ? ' full' : ''}`, 'data-key': `s-${slot}`, 'aria-pressed': String(view.slot === slot), 'aria-label': `${t(`slot.${slot}`)}: ${a?.name ?? t('armory.none')}` },
      a ? artImg('attachments', a.id) : glyph(slot, 34), h('span', null, a?.name ?? t(`slot.${slot}`)));
    const hi = (on: boolean): void => { services.scene.highlightAttachmentSlot(on ? slot : null); main.querySelector(`[data-line="${slot}"]`)?.classList.toggle('on', on || view.slot === slot); };
    b.addEventListener('mouseenter', () => hi(true)); b.addEventListener('mouseleave', () => hi(false));
    b.addEventListener('click', () => { view.slot = slot; sfx('ui_click'); drawMain(); });
    return b;
  };
  const rowOf = (l: AttachmentSlot[]): HTMLElement => h('div', { class: 'slot-row', style: `--n:${Math.max(1, l.length)}` }, l.map(slotTile));

  function scheme(): HTMLElement {
    const byX = (l: AttachmentSlot[]): AttachmentSlot[] => [...l].sort((a, b) => anchor(w!.id, a)[0] - anchor(w!.id, b)[0]);
    // Arriba lo que va sobre el raíl y el cañón; abajo culata, cargador y empuñadura.
    const top = byX(slots.filter((s) => ['optic', 'barrel', 'muzzle', 'extra'].includes(s))), bottom = byX(slots.filter((s) => ['stock', 'magazine', 'grip'].includes(s)));
    const line = (l: AttachmentSlot[], y: number): SVGElement[] => l.map((s, i) => {
      const [ax, ay] = anchor(w!.id, s), x = ((i + 0.5) / l.length) * 100;
      return svgEl('g', { class: `lead${view.slot === s ? ' on' : ''}${inSlot(s) ? ' full' : ''}`, 'data-line': s }, svgEl('path', { d: `M${x} ${y}L${ax} ${ay}`, 'vector-effect': 'non-scaling-stroke' }));
    });
    const marks = slots.map((s) => { const [x, y] = anchor(w!.id, s); return h('i', { class: `mark${view.slot === s ? ' on' : ''}${inSlot(s) ? ' full' : ''}`, style: `left:${x}%;top:${y}%` }); });
    return h('div', { class: 'bench' }, rowOf(top),
      h('div', { class: 'bench-gun' }, artImg('weapons', w!.id, { alt: w!.name, eager: true }), svgEl('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, line(top, 0), line(bottom, 100)), marks),
      rowOf(bottom));
  }

  function drawMain(): void {
    const uctx = { ...unlockCtx(false), weaponId: w!.id };
    const slot = view.slot, on = inSlot(slot);
    const others = wl.attachments.filter((id) => ATTACHMENT_BY_ID[id]?.slot !== slot);
    const full = others.length >= MAX_ATTACHMENTS_PER_WEAPON;
    const option = (a: AttachmentDef | null): HTMLElement => {
      const sel = a ? on?.id === a.id : !on;
      const un = !a || isUnlocked('attachment', a.id, uctx);
      const b = h('button', { type: 'button', class: `choice${sel ? ' sel' : ''}${un ? '' : ' locked'}`, 'data-key': `a-${a?.id ?? 'none'}`, 'aria-pressed': String(sel), title: a?.description ?? null, disabled: !un || (!!a && !sel && full) },
        h('span', { class: 'choice-art' }, a ? artImg('attachments', a.id) : glyph(slot, 34)),
        h('span', { class: 'choice-txt' }, h('span', { class: 'choice-name' }, a?.name ?? t('armory.none')), a ? h('span', { class: 'choice-meta' }, deltas(a).slice(0, 3)) : null),
        un ? null : h('span', { class: 'lock' }, icon('lock', 12), t('armory.unlockAt', { n: a!.unlockWeaponLevel })));
      if (a) { for (const ev of ['mouseenter', 'focus']) b.addEventListener(ev, () => drawSide(a)); for (const ev of ['mouseleave', 'blur']) b.addEventListener(ev, () => drawSide(null)); }
      b.addEventListener('click', () => { sfx('ui_click'); apply({ ...wl, attachments: a && !sel ? [...others, a.id] : others }); });
      return b;
    };
    const is3d = !!o.preview && view.mode === '3d';
    keepFocus(main, () => main.replaceChildren(
      o.preview ? h('div', { class: 'row between' }, segmented(view.mode, [['scheme', t('armory.viewScheme')], ['3d', t('armory.view3d')]], (v) => { view.mode = v; drawMain(); }),
        h('span', { class: 'muted' }, t('armory.mounted', { n: wl.attachments.length, m: MAX_ATTACHMENTS_PER_WEAPON }))) : null,
      is3d ? h('div', { class: 'bench' }, o.preview, rowOf(slots)) : scheme(),
      h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, t(`slot.${slot}`), full && !on ? h('span', { class: 'muted' }, t('armory.fullHint', { n: MAX_ATTACHMENTS_PER_WEAPON })) : null),
        h('div', { class: 'choices items atts' }, [null, ...candidates(slot)].map(option))),
      h('section', { class: 'panel' }, h('h3', { class: 'panel-title' }, t('armory.camo')), h('div', { class: 'swatches' }, CAMOS.map((c) => {
        const un = isUnlocked('camo', c.id, uctx), sel = wl.camo === c.id;
        const label = `${c.name}${un ? '' : ` (${t('armory.unlockAt', { n: c.unlockWeaponLevel })})`}`;
        const n = c.colors.length;
        const b = h('button', { type: 'button', class: `swatch${sel ? ' on' : ''}`, 'data-key': `c-${c.id}`, disabled: !un, title: label, 'aria-label': label, 'aria-pressed': String(sel), style: `background:linear-gradient(135deg,${c.colors.map((k, i) => `${k} ${(i / n) * 100}% ${((i + 1) / n) * 100}%`).join(',')})` }, un ? null : icon('lock', 13));
        b.addEventListener('click', () => { updateProfile((p) => ({ ...p, weaponCamos: { ...p.weaponCamos, [w!.id]: c.id } })); apply({ ...wl, camo: c.id }); });
        return b;
      })), h('div', { class: 'muted', style: 'margin-top:8px' }, CAMOS.find((c) => c.id === wl.camo)?.name ?? ''))));
  }

  function drawSide(hover: AttachmentDef | null): void {
    const lv = weaponLevelFromXp(getProfile().weaponXp[w!.id] ?? 0);
    const cur = effectiveStats(w!.id, wl.attachments);
    const cand = hover && !wl.attachments.includes(hover.id) ? effectiveStats(w!.id, [...wl.attachments.filter((id) => ATTACHMENT_BY_ID[id]?.slot !== hover.slot), hover.id]) : null;
    const axes = BAR_STATS.map((b) => {
      const v = (cur?.[b.key] as number) ?? 0, n = cand ? (cand[b.key] as number) : v;
      return { label: t(b.label), value: quality(b.key, v), shown: b.fmt(n), ...(cand ? { next: quality(b.key, n) } : {}) };
    });
    const frac = lv.xpForNext === 0 ? 1 : lv.xpIntoLevel / (lv.xpIntoLevel + lv.xpForNext);
    side.replaceChildren(...[
      h('div', { class: 'row between', style: 'flex-wrap:nowrap;align-items:flex-start' },
        h('div', null, h('h2', { class: 'wname' }, w!.name), h('div', { class: 'row muted' }, `${t(`wclass.${w!.class}`)}, ${t('armory.cost', { n: w!.cost }).toLowerCase()}`, tip(w!.description))),
        h('div', { title: t('armory.weaponLevel') }, ring(frac, { value: String(lv.level), size: 58 }), h('span', { class: 'sr' }, t('armory.weaponLevel')))),
      radar(axes, w!.name),
      hover ? h('p', { class: 'muted side-note' }, hover.description) : h('p', { class: 'muted side-note' }, t('armory.radarHint')),
      o.actions ? h('div', { class: 'col' },
        h('button', { class: 'btn primary', onclick: () => saveToClass(wl) }, t('armory.saveToClass')),
        h('button', { class: 'btn', onclick: () => void launchRange({ weaponId: w!.id, attachments: wl.attachments, camo: wl.camo }) }, icon('range', 15), t('armory.tryRange'))) : null,
      o.extra ?? null].filter((x): x is HTMLElement => !!x));
  }
  drawMain(); drawSide(null);
  return root;
}

function saveToClass(wl: WeaponLoadout): void {
  const w = WEAPON_BY_ID[wl.weaponId];
  if (!w) return;
  const slots = getCustomClasses();
  let idx = Math.max(0, slots.findIndex((c) => c === null));
  const sel = select<string>(String(idx), slots.map((c, i) => [String(i), `${i + 1}. ${c ? c.name : t('classes.empty')}`] as [string, string]), (v) => (idx = Number(v)));
  sel.setAttribute('aria-label', t('armory.saveToClass'));
  modal(t('armory.saveToClass'), h('div', { class: 'col' }, artImg('weapons', w.id), h('p', null, t('armory.saveHint', { slot: t(`slotkind.${w.slot}`) })), sel), [
    { label: t('common.cancel'), kind: 'ghost', onClick: (mm) => mm.close() },
    { label: t('common.save'), kind: 'primary', onClick: (mm) => {
      const base: ClassLoadout = slots[idx] ?? { ...structuredClone(activeClass()), id: customClassId(idx), name: `${t('classes.custom')} ${idx + 1}` };
      const next: ClassLoadout = { ...base, id: customClassId(idx), [w.slot]: wl } as ClassLoadout;
      setCustomClass(idx, next); updatePrefs({ activeClass: next.id }); toast(t('armory.saved'), 'success'); mm.close();
    } },
  ]);
}

export function weaponListPanel(selected: string, onSelect: (id: string) => void, filter?: (id: string) => boolean): HTMLElement {
  const ctx = unlockCtx(false);
  const root = h('div', { class: 'wlist' });
  for (const cls of CLASS_ORDER) {
    const ws = WEAPONS.filter((x) => x.class === cls && (!filter || filter(x.id)));
    if (!ws.length) continue;
    root.appendChild(h('div', { class: 'field-label' }, t(`wclass.${cls}`)));
    for (const x of ws) {
      const un = isUnlocked('weapon', x.id, ctx);
      const b = h('button', { class: `card wcard${selected === x.id ? ' sel' : ''}${un ? '' : ' locked'}`, 'aria-pressed': String(selected === x.id), 'data-key': x.id },
        artImg('weapons', x.id), h('span', { class: 'row between' }, h('span', { class: 't' }, x.name), un ? null : h('span', { class: 'lock', title: t('armory.unlockAt', { n: x.unlockLevel }) }, icon('lock', 12), x.unlockLevel)));
      b.addEventListener('mouseenter', () => sfx('ui_hover'));
      b.addEventListener('click', () => { sfx('ui_click'); onSelect(x.id); });
      root.appendChild(b);
    }
  }
  return root;
}

const screen: ScreenFactory = ({ route, router }) => {
  const saved = getPrefs().armoryWeapon;
  let weaponId = route.params.weaponId && WEAPON_BY_ID[route.params.weaponId] ? route.params.weaponId : saved && WEAPON_BY_ID[saved] ? saved : activeClass().primary.weaponId;
  const listHost = h('div', { class: 'panel wlist-host' }); const cfgHost = h('div');
  const previewHost = h('div', { class: 'preview-slot' }, h('div', { class: 'hint' }, t('armory.previewHint')));
  const cur: Record<string, WeaponLoadout> = {};
  const cmpHost = h('div', { class: 'compare-host' });
  let compareId = '';
  const configOf = (id: string): WeaponLoadout => (cur[id] ??= weaponConfig(id));
  // Compara tal como están configuradas ahora: la otra arma se ajusta seleccionándola en la lista.
  const drawCompare = (): void => {
    const other = compareId && compareId !== weaponId ? configOf(compareId) : null;
    cmpHost.replaceChildren(field(t('compare.with'), select<string>(other ? compareId : '', [['', t('armory.none')], ...WEAPONS.filter((w) => w.id !== weaponId).map((w) => [w.id, w.name] as [string, string])], (id) => { compareId = id; drawCompare(); })),
      ...(other ? [artImg('weapons', other.weaponId), compareTable(configOf(weaponId), other), h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn small', onclick: () => { const id = compareId; compareId = weaponId; pick(id); } }, t('compare.edit', { name: WEAPON_BY_ID[other.weaponId]?.name ?? '' })),
        h('button', { class: 'btn small', onclick: () => { const a = configOf(weaponId); void launchRange({ weaponId, attachments: a.attachments, camo: a.camo, compare: other }); } }, t('compare.range')))] : []));
  };
  const pick = (id: string): void => { weaponId = id; updatePrefs({ armoryWeapon: id }); draw(); };
  const draw = (): void => {
    const top = listHost.scrollTop;
    keepFocus(listHost, () => listHost.replaceChildren(weaponListPanel(weaponId, pick)));
    listHost.scrollTop = top;
    const wl = configOf(weaponId);
    cfgHost.replaceChildren(buildWeaponConfig({ weaponId, loadout: wl, actions: true, preview: previewHost, extra: cmpHost, onChange: (n) => { cur[weaponId] = n; drawCompare(); } }));
    drawCompare();
    services.scene.setMode('weapon'); services.scene.setWeapon(wl);
  };
  draw();
  requestAnimationFrame(() => listHost.querySelector<HTMLElement>('.sel')?.scrollIntoView({ block: 'nearest' }));
  const offInput = services.scene.attachInput(previewHost);
  const el = h('div', null, screenHead(t('menu.armory'), () => router.navigate('/')), h('div', { class: 'arsenal' }, listHost, cfgHost));
  return { el, dispose() { offInput(); services.scene.setMode('background'); } };
};
export default screen;
