/** Editor de reglas de partida (entrenamiento y lobby). Calcula reglas con resolveRules. */
import type { BotDifficulty, ModeId, RulesConfig, WeaponClass } from '@zf/shared/types/content';
import { BOT_DIFFICULTIES, MODE_BY_ID, MODE_PARAMS, MUTATORS, WEAPONS, resolveRules } from '@zf/shared/content/index';
import { h, type Child } from '../dom';
import { t } from '../../localization';
import { numberInput, select, toggle, field } from './kit';
import { artImg } from './art';
import { keepFocus, more } from './visual';
import { icon, weaponClassIcon } from '../icons';
import { WEAPON_CLASSES, setClasses, toggleWeapon, weaponsOfClasses } from './weaponRules';

export interface RulesDraft { modeId: ModeId; overrides: Partial<RulesConfig>; mutators: string[]; hardcore: boolean }
export function resolveDraft(d: RulesDraft): RulesConfig { return resolveRules(d.modeId, d.overrides, d.mutators, d.hardcore); }
export function draftFromRules(modeId: ModeId, rules: RulesConfig, mutators: string[]): RulesDraft {
  const base = resolveRules(modeId, undefined, mutators, rules.hardcore);
  const overrides: Partial<RulesConfig> = {};
  for (const k of Object.keys(rules) as Array<keyof RulesConfig>) {
    if (JSON.stringify(rules[k]) !== JSON.stringify(base[k])) (overrides as Record<string, unknown>)[k] = rules[k];
  }
  return { modeId, overrides, mutators: [...mutators], hardcore: rules.hardcore };
}

const CLASSES = WEAPON_CLASSES;

export interface RulesEditorOpts { readOnly?: boolean; showBots?: boolean; /** Desplegables abiertos, si quien lo usa vuelve a crear el editor (sala). */ open?: Set<string> }

export function rulesEditor(draft: RulesDraft, onChange: (d: RulesDraft, rules: RulesConfig) => void, opts: RulesEditorOpts = {}): HTMLElement {
  const root = h('div', { class: 'col' });
  /** Desplegables abiertos: el editor se repinta con cada cambio y no debe cerrarlos. */
  const open = opts.open ?? new Set<string>();
  const fold = (id: string, label: string, ...body: Child[]): HTMLElement => more(label, open.has(id), (v) => { if (v) open.add(id); else open.delete(id); }, ...body);
  const render = (): void => {
    const r = resolveDraft(draft);
    const set = <K extends keyof RulesConfig>(k: K, v: RulesConfig[K]): void => patch({ [k]: v });
    const patch = (p: Partial<RulesConfig>): void => {
      draft = { ...draft, overrides: { ...draft.overrides, ...p } };
      onChange(draft, resolveDraft(draft));
      render();
    };
    const num = (k: keyof RulesConfig, label: string, min: number, max: number, step = 1, scale = 1): HTMLElement =>
      field(label, ((): HTMLElement => { const i = numberInput((r[k] as number) / scale, min, max, (v) => set(k, (v * scale) as never), step); i.dataset.key = k; if (opts.readOnly) i.disabled = true; return i; })());
    const sw = (k: keyof RulesConfig, label: string): HTMLElement => {
      const el = toggle(r[k] as boolean, (v) => set(k, v as never), label);
      (el.querySelector('button') as HTMLElement).dataset.key = k;
      if (opts.readOnly) el.querySelectorAll('button').forEach((b) => (b.disabled = true));
      return el;
    };
    const allowed = r.allowedWeaponClasses ?? CLASSES;
    const weapons = weaponsOfClasses(r);
    const usable = weapons.filter((w) => !r.allowedWeapons || r.allowedWeapons.includes(w.id)).length;
    keepFocus(root, () => root.replaceChildren(
      h('div', { class: 'rules-grid' },
        num('timeLimitSec', t('rules.time'), 0, 3600, 30), num('scoreLimit', t('rules.score'), 0, 1000, 1),
        ...(MODE_BY_ID[draft.modeId]?.rounds ? [num('roundsToWin', t('rules.rounds'), 1, 15, 1)] : []),
        ...(opts.showBots !== false ? [
          num('botCount', t('rules.bots'), 0, 11, 1),
          field(t('rules.botDifficulty'), ((): HTMLElement => { const s = select<BotDifficulty>(r.botDifficulty, BOT_DIFFICULTIES.map((d) => [d, t(`diff.${d}`)] as [BotDifficulty, string]), (v) => set('botDifficulty', v)); s.dataset.key = 'botDifficulty'; s.disabled = !!opts.readOnly; return s; })()),
        ] : []),
      ),
      fold('body', t('rules.gBody'), h('div', { class: 'rules-grid' },
        num('maxHealth', t('rules.health'), 10, 500, 10), num('respawnDelayMs', t('rules.respawn'), 0, 30, 0.5, 1000),
        num('gravityMult', t('rules.gravity'), 0.2, 2, 0.1), num('speedMult', t('rules.speed'), 0.5, 2, 0.05))),
      fold('switches', t('rules.gSwitches'), h('div', { class: 'rules-grid' },
        sw('regen', t('rules.regen')), sw('friendlyFire', t('rules.friendlyFire')), sw('radar', t('rules.radar')), sw('streaks', t('rules.streaks')),
        sw('abilities', t('rules.abilities')), sw('infiniteAmmo', t('rules.infiniteAmmo')), sw('headshotsOnly', t('rules.headshotsOnly')),
        sw('allowJoinInProgress', t('rules.joinInProgress')), sw('unlockAll', t('rules.unlockAll')), sw('killcam', t('rules.killcam')),
        ...((MODE_PARAMS[draft.modeId] as { equalLoadoutsOption?: boolean } | undefined)?.equalLoadoutsOption || r.equalLoadouts ? [sw('equalLoadouts', t('rules.equalLoadouts'))] : []),
        (() => {
          const el = toggle(draft.hardcore, (v) => { draft = { ...draft, hardcore: v }; onChange(draft, resolveDraft(draft)); render(); }, t('rules.hardcore'));
          if (opts.readOnly) el.querySelectorAll('button').forEach((b) => (b.disabled = true));
          return el;
        })(),
      )),
      fold('weapons', t('rules.gWeapons', { n: usable, m: WEAPONS.length }),
        h('div', { class: 'maplist', role: 'group', 'aria-label': t('rules.allowedClasses') }, CLASSES.map((c) => h('button', {
          class: `chip${allowed.includes(c) ? ' on' : ''}`, disabled: opts.readOnly, 'aria-pressed': String(allowed.includes(c)), 'data-key': `c-${c}`,
          onclick: () => patch(setClasses(r, allowed.includes(c) ? allowed.filter((x) => x !== c) : [...allowed, c])),
        }, weaponClassIcon(c), ' ', t(`wclass.${c}`)))),
        // Con equipo idéntico todos llevan la misma clase: elegir armas sueltas solo cambiaría cuál es.
        h('div', { class: 'wtoggles', role: 'group', 'aria-label': t('rules.allowedWeapons') }, weapons.map((w) => {
          const on = !r.allowedWeapons || r.allowedWeapons.includes(w.id);
          return h('button', { class: `wtoggle${on ? ' on' : ''}`, disabled: opts.readOnly, 'aria-pressed': String(on), 'data-key': `w-${w.id}`, onclick: () => patch(toggleWeapon(r, w.id)) }, artImg('weapons', w.id), h('span', null, on ? icon('check', 12) : null, w.name));
        }))),
      fold('mutators', draft.mutators.length ? t('rules.gMutators', { n: draft.mutators.length }) : t('rules.mutators'),
        h('div', { class: 'maplist' }, MUTATORS.map((m) => h('button', {
          class: `chip${draft.mutators.includes(m.id) ? ' on' : ''}`, title: m.description, disabled: opts.readOnly, 'aria-pressed': String(draft.mutators.includes(m.id)), 'data-key': `m-${m.id}`,
          onclick: () => { const ms = draft.mutators.includes(m.id) ? draft.mutators.filter((x) => x !== m.id) : [...draft.mutators, m.id]; draft = { ...draft, mutators: ms }; onChange(draft, resolveDraft(draft)); render(); },
        }, m.name)))),
    ));
  };
  render();
  return root;
}
