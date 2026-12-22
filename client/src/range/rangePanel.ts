/**
 * Panel interactivo del campo de tiro (el puntero está libre mientras está abierto): arma y accesorios,
 * equipo y munición, y pruebas de habilidad con sus récords. Todo se aplica al momento.
 */
import { ATTACHMENT_BY_ID } from '@zf/shared/content/attachments';
import { MAX_ATTACHMENTS_PER_WEAPON } from '@zf/shared/content/classes';
import { CAMOS } from '@zf/shared/content/cosmetics';
import { EQUIPMENT } from '@zf/shared/content/equipment';
import { WEAPONS, WEAPON_BY_ID } from '@zf/shared/content/weapons';
import type { EquipmentId, WeaponLoadout } from '@zf/shared/types/content';
import { getRangeTestRecords } from '../core/state';
import { bar, field, select, sfx, tabs, toggle } from '../ui/components/kit';
import { compareTable } from '../ui/components/weaponCompare';
import { h } from '../ui/dom';
import { t } from '../localization';
import { BAR_STATS, effectiveStats, quality } from '../ui/weaponStats';
import { sameConfig } from './compare';
import { testedWeapon, type RangeSetup } from './loadout';
import { resultMetric } from './rangeHud';
import { SKILL_TEST_IDS, type SkillTestId } from './records';

export interface RangePanelHost {
  setup(): RangeSetup;
  infinite(): boolean;
  /** Configuración B con la que se compara la actual (null = ninguna). */
  compare(): WeaponLoadout | null;
  onCompare(w: WeaponLoadout | null): void;
  onWeapon(w: WeaponLoadout): void;
  onEquipment(kind: 'lethal' | 'tactical', id: EquipmentId): void;
  onInfinite(on: boolean): void;
  onRefill(): void;
  onResetStats(): void;
  onTest(id: SkillTestId): void;
  onClose(): void;
}

type Tab = 'weapon' | 'equip' | 'tests';

/** Lista de récords: la comparten el panel y la pantalla del menú. */
export function testRows(onStart?: (id: SkillTestId) => void): HTMLElement {
  const book = getRangeTestRecords();
  return h('div', { class: 'range-tests' }, SKILL_TEST_IDS.map((id) => {
    const r = book[id];
    return h('div', { class: 't' },
      h('div', null, h('strong', null, t(`range.test.${id}`)), h('p', null, t(`range.desc.${id}`))),
      h('div', { class: 'r' }, r ? [h('b', null, String(r.bestScore)), h('div', null, WEAPON_BY_ID[r.weaponId]?.name ?? r.weaponId), h('div', { class: 'muted' }, `${resultMetric(r)} · ${t('range.runs', { n: r.runs })}`)] : h('span', { class: 'muted' }, t('range.noRecord'))),
      onStart ? h('button', { class: 'btn primary', onclick: () => onStart(id) }, t('range.startTest')) : null);
  }));
}

export class RangePanel {
  private el: HTMLElement | null = null;
  private tab: Tab = 'weapon';

  constructor(private readonly parent: HTMLElement, private readonly host: RangePanelHost) {}

  get isOpen(): boolean { return this.el !== null; }

  open(): void {
    if (this.el) return;
    this.el = h('div', { class: 'overlay-full light', style: 'z-index:45', role: 'dialog', 'aria-label': t('range.panel') });
    this.parent.appendChild(this.el);
    this.render();
  }

  close(): void { this.el?.remove(); this.el = null; }

  private render(): void {
    if (!this.el) return;
    const scroll = this.el.querySelector('.body')?.scrollTop ?? 0;
    const body = h('div', { class: 'body' }, this.tab === 'weapon' ? this.weaponTab() : this.tab === 'equip' ? this.equipTab() : testRows((id) => this.host.onTest(id)));
    this.el.replaceChildren(h('div', { class: 'panel range-panel' },
      h('div', { class: 'row between' }, h('h2', null, t('range.panel')), h('button', { class: 'btn primary', onclick: () => this.host.onClose() }, t('range.close'))),
      tabs([['weapon', t('range.tab.weapon')], ['equip', t('range.tab.equip')], ['tests', t('range.tab.tests')]], this.tab, (id) => { this.tab = id as Tab; this.render(); }),
      body));
    body.scrollTop = scroll;
  }

  private apply(w: WeaponLoadout): void { sfx('ui_click'); this.host.onWeapon(w); this.render(); }

  private weaponTab(): HTMLElement {
    const cur = testedWeapon(this.host.setup());
    const def = WEAPON_BY_ID[cur.weaponId];
    const classes = [...new Set(WEAPONS.map((w) => w.class))];
    const list = h('div', { class: 'col', style: 'gap:6px' }, classes.map((c) => h('div', { class: 'wgroup' }, h('span', null, t(`wclass.${c}`)), h('div', { class: 'maplist' },
      WEAPONS.filter((w) => w.class === c).map((w) => h('button', { class: `chip${w.id === cur.weaponId ? ' on' : ''}`, onclick: () => { if (w.id !== cur.weaponId) this.apply({ weaponId: w.id, attachments: [], camo: cur.camo }); } }, w.name))))));
    if (!def) return list;
    const n = cur.attachments.length;
    const slots = def.attachmentSlots.map((slot) => {
      const cands = def.allowedAttachments.map((id) => ATTACHMENT_BY_ID[id]).filter((a) => a?.slot === slot);
      if (cands.length === 0) return null;
      const others = cur.attachments.filter((id) => ATTACHMENT_BY_ID[id]?.slot !== slot);
      return h('div', null, h('div', { class: 'field-label' }, t(`slot.${slot}`)), h('div', { class: 'maplist' }, cands.map((a) => {
        if (!a) return null;
        const on = cur.attachments.includes(a.id);
        const full = !on && others.length >= MAX_ATTACHMENTS_PER_WEAPON;
        return h('button', { class: `chip${on ? ' on' : ''}`, title: a.description, disabled: full, 'aria-pressed': String(on), onclick: () => this.apply({ ...cur, attachments: on ? others : [...others, a.id] }) }, a.name);
      })));
    });
    return h('div', { class: 'col' }, list, h('div', { class: 'two' },
      h('div', { class: 'col', style: 'gap:10px' }, h('div', { class: 'row between' }, h('h3', null, def.name), h('span', { class: 'mono muted' }, t('range.attLimit', { n, max: MAX_ATTACHMENTS_PER_WEAPON }))), slots,
        field(t('armory.camo'), select(cur.camo, CAMOS.map((c) => [c.id, c.name] as [string, string]), (id) => this.apply({ ...cur, camo: id })))),
      this.statBars(cur)));
  }

  private statBars(cur: WeaponLoadout): HTMLElement {
    const other = this.host.compare();
    const copy = (w: WeaponLoadout): WeaponLoadout => ({ ...w, attachments: [...w.attachments] });
    if (other) {
      return h('div', null, compareTable(cur, other), h('div', { class: 'row', style: 'margin-top:10px;flex-wrap:wrap' },
        h('button', { class: 'btn', onclick: () => { this.host.onCompare(copy(cur)); this.apply(copy(other)); } }, t('compare.swap')),
        h('button', { class: 'btn', disabled: sameConfig(cur, other), onclick: () => { this.host.onCompare(copy(cur)); this.render(); } }, t('compare.replace')),
        h('button', { class: 'btn ghost', onclick: () => { this.host.onCompare(null); this.render(); } }, t('compare.remove'))));
    }
    const s = effectiveStats(cur.weaponId, cur.attachments), base = effectiveStats(cur.weaponId, []);
    return h('div', null, BAR_STATS.map((b) => {
      const v = Number(s?.[b.key] ?? 0), v0 = Number(base?.[b.key] ?? v);
      const q = quality(b.key, v), q0 = quality(b.key, v0);
      const cls = Math.abs(v - v0) < 1e-6 ? '' : q > q0 ? 'good' : 'bad';
      return h('div', { class: 'stat-row' }, h('span', null, t(b.label)), bar(q, cls), h('span', { class: `v ${cls === 'good' ? 'better' : cls === 'bad' ? 'worse' : ''}` }, b.fmt(v)));
    }), h('p', { class: 'muted' }, t('compare.hint')), h('button', { class: 'btn', onclick: () => { this.host.onCompare(copy(cur)); this.render(); } }, t('compare.save')));
  }

  private equipTab(): HTMLElement {
    const l = this.host.setup().loadout;
    const pick = (kind: 'lethal' | 'tactical'): HTMLElement => field(t(`range.${kind}`), select<EquipmentId>(l[kind], EQUIPMENT.filter((e) => e.type === kind).map((e) => [e.id, e.name] as [EquipmentId, string]), (id) => { this.host.onEquipment(kind, id); this.render(); }));
    return h('div', { class: 'col', style: 'max-width:520px' }, pick('lethal'), pick('tactical'),
      h('div', null, toggle(this.host.infinite(), (v) => this.host.onInfinite(v), t('range.infinite')), h('p', { class: 'muted' }, t('range.infiniteHint'))),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => this.host.onRefill() }, t('range.refill')), h('button', { class: 'btn', onclick: () => this.host.onResetStats() }, t('range.resetStats'))));
  }
}
