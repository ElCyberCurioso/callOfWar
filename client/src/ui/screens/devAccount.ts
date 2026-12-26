/** Cuenta local (`#/dev/account`): ver y cambiar todo el perfil de este navegador. Solo existe en local. */
import '../devAccount.css';
import { h, fmtNum, type Child } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { badge, bar, confirmDialog, panel, select, sfx, tabs, toast } from '../components/kit';
import { localToolsEnabled } from '../components/devEntry';
import { emblemSvg, streakIcon, weaponClassIcon } from '../icons';
import {
  CAMOS, CARDS, EMBLEMS, GLOVES, MAX_LEVEL, MAX_PRESTIGE, OPERATORS, OPERATOR_BY_ID, STREAKS, STREAK_BY_ID,
  WEAPONS, WEAPON_BY_ID, WEAPON_MAX_LEVEL, DEFAULT_CAMO_ID, DEFAULT_COSMETICS, levelFromXp, weaponLevelFromXp, xpToAdvance,
} from '@zf/shared/content/index';
import type { ClassLoadout, OperatorDef, PlayerCosmetics, StreakId, WeaponDef } from '@zf/shared/types/content';
import { MAP_INFOS } from '@zf/shared/maps/index';
import { currentEvent } from '@zf/shared/room/events';
import { MAX_NAME_LEN } from '@zf/shared/constants/index';
import {
  allClassesForPicker, chosenClass, customClassId, getCustomClasses, getPrefs, getProfile, getRangeRecords,
  getRangeTestRecords, replaceRecords, setCustomClass, updatePrefs, updateProfile,
} from '../../core/state';
import { rolloverChallenges } from '../../progression/apply';
import { SKILL_TEST_IDS, type SkillTestId } from '../../range/records';
import { emptyTotals, type ProfileData, type TrainingRecord } from '../../progression/model';
import {
  HELMETS, MASKS, MAX_COUNT, applyPreset, challengeDefs, exportBackup, int, parseBackup, sampleHistory, validName,
  weaponSpan, weaponXpFromLevel, withAllWeapons, withChallenges, withEventProgress, withRequirement, withWeaponXp,
  xpFromLevel, type ChallengeScopeId, type PresetId, type Snapshot,
} from '../../progression/devTools';

const TABS = ['profile', 'weapons', 'streaks', 'look', 'stats', 'challenges', 'records', 'backup'] as const;
type Tab = (typeof TABS)[number];
const UNDO_LIMIT = 40;

const snapshot = (): Snapshot => structuredClone({
  profile: getProfile(), classes: getCustomClasses(), activeClass: getPrefs().activeClass,
  range: getRangeRecords(), rangeTests: getRangeTestRecords(),
});

/** Restaura una copia; la cuenta vinculada siempre es la que haya ahora. */
function restore(s: Snapshot): void {
  const c = structuredClone(s);
  updateProfile((p) => ({ ...c.profile, account: p.account }));
  c.classes.forEach((cls, i) => setCustomClass(i, cls));
  updatePrefs({ activeClass: c.activeClass });
  replaceRecords(c.range, c.rangeTests);
}

/** Imagen de `img/<carpeta>/<id>.webp`; si no existe, el icono vectorial. */
function art(folder: 'streaks' | 'weapons', id: string, fallback: () => Element): HTMLElement {
  const box = h('span', { class: `da-art da-art-${folder}` });
  const img = h('img', { src: `${import.meta.env.BASE_URL}img/${folder}/${id}.webp`, alt: '', loading: 'lazy' });
  img.addEventListener('error', () => img.replaceWith(fallback()));
  box.appendChild(img);
  return box;
}

const screen: ScreenFactory = ({ route, router }) => {
  if (!localToolsEnabled()) { router.replace('/'); return { el: h('div') }; }

  const opened = snapshot();
  const undo: Snapshot[] = [];
  let tab: Tab = (TABS as readonly string[]).includes(route.query.tab ?? '') ? (route.query.tab as Tab) : 'profile';
  let openWeapon = '';
  let scope: ChallengeScopeId = 'daily';
  const host = h('div', { class: 'da' });

  // ---------------- cambios
  const remember = (): void => { undo.push(snapshot()); if (undo.length > UNDO_LIMIT) undo.shift(); };
  const change = (fn: () => void): void => { remember(); fn(); draw(); };
  const patch = (fn: (p: ProfileData) => ProfileData): void => change(() => { updateProfile(fn); });
  /** Aplica y, si exige subir de nivel para que el juego lo acepte, lo dice. */
  const patchRequiring = (level: number, prestige: number, fn: (p: ProfileData) => ProfileData): void => {
    const before = levelFromXp(getProfile().xp).level;
    patch((p) => fn(withRequirement(p, level, prestige)));
    if (level > before) toast(t('dev.raised', { n: level }), 'info');
  };

  /** La clase activa como clase propia (copiándola a un hueco libre si es de serie). */
  const ownClass = (): { cls: ClassLoadout; i: number } | null => {
    const a = chosenClass();
    const own = getCustomClasses().findIndex((c) => c?.id === a.id);
    if (own >= 0) return { cls: a, i: own };
    const i = getCustomClasses().findIndex((c) => c === null);
    if (i < 0) { toast(t('classes.full'), 'error'); return null; }
    const copy: ClassLoadout = { ...structuredClone(a), id: customClassId(i) };
    setCustomClass(i, copy);
    updatePrefs({ activeClass: copy.id });
    toast(t('streaks.copied', { name: a.name }));
    return { cls: copy, i };
  };

  // ---------------- controles
  const numberBox = (key: string, label: string, value: number, min: number, max: number, onCommit: (v: number) => void): HTMLElement => {
    const i = h('input', { type: 'number', min, max, step: 1, value: String(value), 'data-k': key, 'aria-label': label });
    i.addEventListener('change', () => {
      const n = Number(i.value);
      const v = i.value.trim() === '' || !Number.isFinite(n) ? value : Math.min(max, Math.max(min, Math.floor(n)));
      i.value = String(v);
      if (v !== value) onCommit(v);
    });
    return h('label', { class: 'da-num' }, h('span', null, label), i);
  };
  /** Deslizador con casilla: se ve mientras se arrastra y se guarda al soltar. */
  const range = (key: string, label: string, value: number, min: number, max: number, onCommit: (v: number) => void): HTMLElement => {
    const s = h('input', { type: 'range', min, max, step: 1, value: String(value), disabled: max <= min, 'data-k': `${key}-r`, 'aria-label': label });
    const n = h('input', { type: 'number', min, max, step: 1, value: String(value), disabled: max <= min, 'data-k': key, 'aria-label': label });
    const commit = (raw: string): void => {
      const x = Number(raw);
      const v = raw.trim() === '' || !Number.isFinite(x) ? value : Math.min(max, Math.max(min, Math.floor(x)));
      n.value = s.value = String(v);
      if (v !== value) onCommit(v);
    };
    s.addEventListener('input', () => { n.value = s.value; });
    s.addEventListener('change', () => commit(s.value));
    n.addEventListener('change', () => commit(n.value));
    return h('div', { class: 'da-range' }, h('span', { class: 'field-label' }, label), h('div', { class: 'da-range-row' }, s, n));
  };
  const button = (key: string, label: Child, onClick: () => void, cls = ''): HTMLElement =>
    h('button', { type: 'button', class: `btn ${cls}`, 'data-k': key, onclick: () => { sfx('ui_click'); onClick(); } }, label);
  const tile = (key: string, on: boolean, onClick: () => void, ...children: Child[]): HTMLElement =>
    h('button', { type: 'button', class: `card da-tile${on ? ' sel' : ''}`, 'aria-pressed': String(on), 'data-k': key, onclick: () => { sfx('ui_click'); onClick(); } }, children);

  // ---------------- pestañas
  const profileTab = (): Child => {
    const p = getProfile();
    const li = levelFromXp(p.xp);
    const span = li.xpIntoLevel + li.xpForNext;
    const frac = span > 0 ? li.xpIntoLevel / span : 1;
    const name = h('input', { type: 'text', maxlength: MAX_NAME_LEN, value: p.name, 'data-k': 'name', 'aria-label': t('dev.name'), autocomplete: 'off', spellcheck: 'false' });
    name.addEventListener('change', () => {
      const v = validName(name.value);
      if (!v) { toast(t('err.name_invalid', { min: 2, max: MAX_NAME_LEN }), 'error'); name.value = getProfile().name; return; }
      if (v !== getProfile().name) patch((q) => ({ ...q, name: v }));
    });
    const preset = async (id: PresetId): Promise<void> => {
      if (!(await confirmDialog(t(`dev.preset.${id}`), t('dev.preset.confirm', { name: t(`dev.preset.${id}`) })))) return;
      patch((q) => applyPreset(q, id, Date.now()));
    };
    return [
      h('div', { class: 'grid cols-2' },
        panel(t('dev.level'),
          h('div', { class: 'da-level' },
            h('div', { class: 'da-ring', style: `--frac:${Math.round(frac * 100)}%` }, h('div', null, h('b', null, String(li.level)), h('span', null, p.prestige ? `P${p.prestige}` : t('common.lvl')))),
            h('div', { class: 'col' },
              range('level', t('dev.level'), li.level, 1, MAX_LEVEL, (v) => patch((q) => ({ ...q, xp: xpFromLevel(v) }))),
              range('xp', t('dev.xpInto'), li.xpIntoLevel, 0, Math.max(0, xpToAdvance(li.level) - 1), (v) => patch((q) => ({ ...q, xp: xpFromLevel(li.level, v) }))),
              range('prestige', t('dev.prestige'), p.prestige, 0, MAX_PRESTIGE, (v) => patch((q) => ({ ...q, prestige: v }))),
              h('div', { class: 'muted mono' }, li.level >= MAX_LEVEL ? t('dev.maxLevel') : t('dev.totalXp', { n: fmtNum(p.xp) }))))),
        panel(t('dev.name'),
          h('div', { class: 'row' }, emblemSvg(p.cosmetics.emblem, 56), name),
          p.account ? h('p', { class: 'muted' }, t('dev.linked', { name: p.account.name })) : null)),
      panel(t('dev.presets'), h('div', { class: 'da-presets' }, (['fresh', 'mid', 'max'] as const).map((id, i) =>
        tile(`preset-${id}`, false, () => void preset(id),
          h('div', { class: 'da-steps' }, [0, 1, 2].map((k) => h('i', { class: k <= i ? 'on' : '' }))),
          h('span', { class: 't' }, t(`dev.preset.${id}`)), h('span', { class: 'd' }, t(`dev.preset.${id}.d`)))))),
    ];
  };

  /** Camuflaje: exige nivel de arma y se aplica también a las clases que llevan el arma. */
  const setCamo = (w: WeaponDef, camo: string, need: number): void => {
    const level = weaponLevelFromXp(getProfile().weaponXp[w.id] ?? 0).level;
    change(() => {
      updateProfile((q) => {
        const r = level >= need ? q : withWeaponXp(q, w.id, weaponXpFromLevel(need));
        return { ...r, weaponCamos: { ...r.weaponCamos, [w.id]: camo } };
      });
      const a = chosenClass();
      if (a.primary.weaponId === w.id || a.secondary.weaponId === w.id) ownClass();
      getCustomClasses().forEach((c, i) => {
        if (!c) return;
        const slot = c.primary.weaponId === w.id ? 'primary' : c.secondary.weaponId === w.id ? 'secondary' : null;
        if (slot) setCustomClass(i, { ...c, [slot]: { ...c[slot], camo } });
      });
    });
    if (level < need) toast(t('dev.raisedWeapon', { name: w.name, n: need }), 'info');
  };

  const weaponsTab = (): Child => {
    const p = getProfile();
    const detail = (w: WeaponDef): HTMLElement => {
      const lv = weaponLevelFromXp(p.weaponXp[w.id] ?? 0);
      const a = chosenClass();
      const camo = [a.primary, a.secondary].find((x) => x.weaponId === w.id)?.camo ?? p.weaponCamos[w.id] ?? DEFAULT_CAMO_ID;
      const tot = p.weaponTotals[w.id] ?? { kills: 0, shots: 0, hits: 0, headshots: 0 };
      return h('div', { class: 'da-detail panel' },
        h('h3', { class: 'panel-title' }, w.name),
        h('div', { class: 'grid cols-2' },
          range('wlevel', t('dev.weapon.level'), lv.level, 1, WEAPON_MAX_LEVEL, (v) => patch((q) => withWeaponXp(q, w.id, weaponXpFromLevel(v)))),
          range('wxp', t('dev.weapon.xp'), lv.xpIntoLevel, 0, Math.max(0, weaponSpan(lv.level) - 1), (v) => patch((q) => withWeaponXp(q, w.id, weaponXpFromLevel(lv.level, v))))),
        h('div', { class: 'field-label' }, t('dev.weapon.camo')),
        h('div', { class: 'da-camos' }, CAMOS.map((c) => h('button', {
          type: 'button', class: `da-camo${camo === c.id ? ' sel' : ''}${lv.level >= c.unlockWeaponLevel ? '' : ' locked'}`, 'data-k': `camo-${c.id}`,
          title: `${c.name} (${t('common.lvl')} ${c.unlockWeaponLevel})`, 'aria-label': c.name, 'aria-pressed': String(camo === c.id),
          style: `background:linear-gradient(135deg,${c.colors.length > 1 ? c.colors.join(',') : `${c.colors[0]},${c.colors[0]}`})`,
          onclick: () => { sfx('ui_click'); setCamo(w, c.id, c.unlockWeaponLevel); },
        }))),
        h('div', { class: 'da-nums' }, (['kills', 'shots', 'hits', 'headshots'] as const).map((k) => numberBox(`wt-${k}`, t(`dev.weapon.${k}`), tot[k], 0, MAX_COUNT,
          (v) => patch((q) => ({ ...q, weaponTotals: { ...q.weaponTotals, [w.id]: { ...tot, [k]: v } } }))))));
    };
    return [
      h('div', { class: 'row da-bar' },
        button('wmax', t('dev.weapons.max'), () => patch((q) => withAllWeapons(q, WEAPON_MAX_LEVEL))),
        button('wzero', t('dev.weapons.zero'), () => patch((q) => ({ ...withAllWeapons(q, 1), weaponCamos: {} })), 'ghost')),
      h('div', { class: 'da-grid' }, WEAPONS.map((w) => {
        const lv = weaponLevelFromXp(p.weaponXp[w.id] ?? 0).level;
        const card = tile(`w-${w.id}`, openWeapon === w.id, () => { openWeapon = openWeapon === w.id ? '' : w.id; draw(); },
          art('weapons', w.id, () => weaponClassIcon(w.class, 56)),
          h('span', { class: 't' }, w.name),
          bar((lv - 1) / (WEAPON_MAX_LEVEL - 1), lv >= WEAPON_MAX_LEVEL ? 'good' : ''),
          h('span', { class: 'd mono' }, `${t('common.lvl')} ${lv} / ${WEAPON_MAX_LEVEL}`));
        return openWeapon === w.id ? [card, detail(w)] : card;
      })),
    ];
  };

  const setStreak = (slot: number, id: StreakId | null): void => {
    const need = id ? STREAK_BY_ID[id].unlockLevel : 1;
    const before = levelFromXp(getProfile().xp).level;
    change(() => {
      const own = ownClass();
      if (!own) return;
      const s = [...own.cls.streaks] as ClassLoadout['streaks'];
      const other = id ? s.indexOf(id) : -1;
      if (other >= 0 && other !== slot) s[other] = s[slot] ?? null; // sin repetidas: se intercambian
      s[slot] = id;
      setCustomClass(own.i, { ...own.cls, streaks: s });
      updateProfile((q) => withRequirement(q, need));
    });
    if (need > before) toast(t('dev.raised', { n: need }), 'info');
  };

  let streakSlot = 0;
  const streaksTab = (): Child => {
    const a = chosenClass();
    const level = levelFromXp(getProfile().xp).level;
    const classes = allClassesForPicker();
    return [
      panel(t('dev.streaks.class'),
        select<string>(a.id, classes.map((c) => [c.id, c.name]), (id) => change(() => updatePrefs({ activeClass: id }))),
        h('div', { class: 'da-slots' }, a.streaks.map((sid, i) => {
          const s = sid ? STREAK_BY_ID[sid] : null;
          return tile(`slot-${i}`, streakSlot === i, () => { streakSlot = i; draw(); },
            h('span', { class: 'field-label' }, t('dev.streaks.slot', { n: i + 1 })),
            s ? art('streaks', s.id, () => streakIcon(s.icon, 64)) : h('span', { class: 'da-art da-empty' }, '+'),
            h('span', { class: 't' }, s ? s.name : t('dev.none')),
            s && s.unlockLevel > level ? badge(t('dev.streaks.locked', { n: s.unlockLevel }), 'red') : s ? h('span', { class: 'd mono' }, `${fmtNum(s.cost)} ${t('streaks.points')}`) : null);
        }))),
      panel(t('dev.streaks.slot', { n: streakSlot + 1 }),
        h('p', { class: 'muted' }, t('dev.streaks.hint')),
        h('div', { class: 'da-grid' },
          tile('s-none', a.streaks[streakSlot] === null, () => setStreak(streakSlot, null), h('span', { class: 'da-art da-empty' }, '×'), h('span', { class: 't' }, t('dev.none'))),
          STREAKS.map((s) => tile(`s-${s.id}`, a.streaks[streakSlot] === s.id, () => setStreak(streakSlot, s.id),
            art('streaks', s.id, () => streakIcon(s.icon, 64)),
            h('span', { class: 't' }, s.name),
            h('span', { class: 'row da-meta' }, badge(`${fmtNum(s.cost)}`, 'amber'), badge(`${t('common.lvl')} ${s.unlockLevel}`, s.unlockLevel > level ? 'red' : '')))))),
    ];
  };

  const lookTab = (): Child => {
    const c = getProfile().cosmetics;
    const op = OPERATOR_BY_ID[c.operator] ?? (OPERATORS[0] as OperatorDef);
    const look = (x: Partial<PlayerCosmetics>, level = 1, prestige = 0): void => patchRequiring(level, prestige, (q) => ({ ...q, cosmetics: { ...q.cosmetics, ...x } }));
    const lvl = (n: number, pr?: number): HTMLElement => h('span', { class: 'd mono' }, `${t('common.lvl')} ${n}${pr ? ` · P${pr}` : ''}`);
    const color = (key: 'uniformColor' | 'vestColor' | 'accentColor', def: string, label: string): HTMLElement => {
      const i = h('input', { type: 'color', value: c[key] ?? def, 'data-k': key, 'aria-label': label });
      i.addEventListener('change', () => look({ [key]: i.value } as Partial<PlayerCosmetics>));
      return h('label', { class: 'da-num' }, h('span', null, label), h('span', { class: 'row' }, i, c[key] ? button(`${key}-x`, t('dev.default'), () => look({ [key]: null } as Partial<PlayerCosmetics>), 'small ghost') : null));
    };
    const choose = (key: string, label: string, value: string, options: Array<[string, string]>, onChange: (v: string) => void): HTMLElement => {
      const s = select<string>(value, options, onChange);
      s.dataset.k = key;
      return h('label', { class: 'da-num' }, h('span', null, label), s);
    };
    return [
      panel(t('dev.look.emblem'), h('div', { class: 'da-grid small' }, EMBLEMS.map((e) =>
        tile(`e-${e.id}`, c.emblem === e.id, () => look({ emblem: e.id }, e.unlockLevel, e.unlockPrestige), emblemSvg(e.id, 52), h('span', { class: 'd' }, e.name), lvl(e.unlockLevel, e.unlockPrestige))))),
      panel(t('dev.look.card'), h('div', { class: 'da-grid' }, CARDS.map((cd) => {
        const el = tile(`c-${cd.id}`, c.card === cd.id, () => look({ card: cd.id }, cd.unlockLevel), h('span', { class: 't' }, cd.title), h('span', { class: 'd' }, cd.name), lvl(cd.unlockLevel));
        el.style.background = `linear-gradient(${cd.angle}deg,${cd.gradient[0]},${cd.gradient[1]})`;
        el.classList.add('da-cardface');
        return el;
      }))),
      panel(t('dev.look.operator'), h('div', { class: 'da-grid' }, OPERATORS.map((o) =>
        tile(`o-${o.id}`, c.operator === o.id, () => look({ operator: o.id, uniformColor: null, vestColor: null, accentColor: null, helmet: null, mask: null }, o.unlockLevel),
          h('span', { class: 'da-swatches' }, [o.uniform, o.vest, o.accent, o.skin].map((col) => h('i', { style: `background:${col}` }))),
          h('span', { class: 't' }, o.name), lvl(o.unlockLevel))))),
      panel(t('dev.look.gear'), h('div', { class: 'da-nums' },
        color('uniformColor', op.uniform, t('operators.uniform')), color('vestColor', op.vest, t('operators.vest')), color('accentColor', op.accent, t('operators.accent')),
        choose('helmet', t('operators.helmet'), c.helmet ?? op.helmet, HELMETS.map((x) => [x, t(`helmet.${x}`)]), (v) => look({ helmet: v as OperatorDef['helmet'] })),
        choose('mask', t('operators.mask'), c.mask ?? op.mask, MASKS.map((x) => [x, t(`mask.${x}`)]), (v) => look({ mask: v as OperatorDef['mask'] })),
        choose('gloves', t('operators.gloves'), c.gloves, GLOVES.map((g) => [g.id, `${g.name} (${t('common.lvl')} ${g.unlockLevel})`]), (v) => look({ gloves: v }, GLOVES.find((g) => g.id === v)?.unlockLevel ?? 1))),
        button('look-reset', t('operators.resetAll'), () => look({ ...DEFAULT_COSMETICS }), 'ghost')),
    ];
  };

  const statsTab = (): Child => {
    const p = getProfile();
    const matchesKeys = Object.keys(emptyTotals()) as Array<keyof ProfileData['totals']>;
    const block = (where: 'training' | 'unranked'): HTMLElement => {
      const r: TrainingRecord = p[where];
      const item = (k: 'matches' | 'kills' | 'deaths' | 'timeMs', label: string, scale = 1): HTMLElement =>
        numberBox(`${where}-${k}`, label, Math.round(r[k] / scale), 0, MAX_COUNT, (v) => patch((q) => ({ ...q, [where]: { ...q[where], [k]: v * scale, lastAt: Date.now() } })));
      return panel(t(`dev.stats.${where}`), h('div', { class: 'da-nums' }, item('matches', t('dev.stat.matches')), item('kills', t('dev.stat.kills')), item('deaths', t('dev.stat.deaths')), item('timeMs', t('dev.stat.timeMs'), 60_000)));
    };
    return [
      panel(t('dev.stats.totals'), h('div', { class: 'da-nums' }, matchesKeys.map((k) => {
        const scale = k === 'timeMs' ? 60_000 : 1;
        return numberBox(`tot-${k}`, t(`dev.stat.${k}`), Math.round(p.totals[k] / scale), 0, MAX_COUNT, (v) => patch((q) => ({ ...q, totals: { ...q.totals, [k]: v * scale } })));
      }))),
      panel(t('dev.stats.maps'), h('div', { class: 'da-nums' }, MAP_INFOS.map((m) =>
        numberBox(`map-${m.id}`, m.name, p.mapMatches[m.id] ?? 0, 0, MAX_COUNT, (v) => patch((q) => ({ ...q, mapMatches: { ...q.mapMatches, [m.id]: v } })))))),
      panel(t('dev.stats.history', { n: p.history.length }), h('div', { class: 'row' },
        button('hist-gen', t('dev.stats.historySample'), () => patch((q) => ({ ...q, history: sampleHistory(Date.now()) }))),
        button('hist-clear', t('dev.stats.historyClear'), () => patch((q) => ({ ...q, history: [] })), 'ghost'))),
      h('div', { class: 'grid cols-2' }, block('training'), block('unranked')),
    ];
  };

  const challengesTab = (): Child => {
    const now = Date.now();
    const p = rolloverChallenges(getProfile(), now);
    const ev = currentEvent(now);
    const defs = challengeDefs(scope, now);
    const progress = scope === 'permanent' ? p.challenges.permanent : p.challenges[scope].progress;
    const done = scope === 'permanent' ? p.challenges.permanentDone : p.challenges[scope].done;
    const card = (key: string, title: string, desc: string, value: number, target: number, isDone: boolean, set: (v: number) => void): HTMLElement =>
      h('div', { class: `panel da-ch${isDone ? ' done' : ''}` },
        h('div', { class: 'row between' }, h('b', null, title), button(`ch-${key}`, isDone ? '✓ ' + t('dev.ch.done') : t('dev.ch.done'), () => set(isDone ? 0 : target), `small${isDone ? ' primary' : ' ghost'}`)),
        h('p', { class: 'muted' }, desc), bar(value / target, isDone ? 'good' : ''),
        numberBox(`chv-${key}`, `/ ${fmtNum(target)}`, value, 0, target, set));
    const evProgress = p.event.key === ev.key ? p.event.progress : 0;
    const lang = document.documentElement.lang === 'en' ? 'en' : 'es';
    return [
      panel(t('dev.ch.event'), card('event', ev.def.name[lang], t(`events.metric.${ev.def.challenge.metric}`, { n: ev.def.challenge.target }), evProgress, ev.def.challenge.target,
        p.event.key === ev.key && p.event.done, (v) => patch((q) => withEventProgress(q, v, Date.now())))),
      tabs([['daily', t('challenges.daily')], ['weekly', t('challenges.weekly')], ['permanent', t('challenges.permanent')]], scope, (id) => { scope = id as ChallengeScopeId; draw(); }),
      h('div', { class: 'row da-bar' },
        button('ch-all', t('dev.ch.completeAll'), () => patch((q) => withChallenges(q, scope, defs, (d) => d.target, Date.now()))),
        button('ch-none', t('dev.ch.resetAll'), () => patch((q) => withChallenges(q, scope, defs, () => 0, Date.now())), 'ghost')),
      h('div', { class: 'da-grid wide' }, defs.map((d) => card(d.id, d.name, d.description, progress[d.id] ?? 0, d.target, !!done[d.id],
        (v) => patch((q) => withChallenges(q, scope, [d], () => v, Date.now()))))),
    ];
  };

  const recordsTab = (): Child => {
    const recs = getRangeRecords();
    const tests = getRangeTestRecords();
    const saveRange = (next: typeof recs): void => change(() => replaceRecords(next, getRangeTestRecords()));
    const saveTests = (next: typeof tests): void => change(() => replaceRecords(getRangeRecords(), next));
    const missing = WEAPONS.filter((w) => !recs[w.id]);
    return [
      panel(t('dev.rec.range'),
        Object.entries(recs).map(([id, r]) => {
          const set = (x: Partial<typeof r>): void => saveRange({ ...recs, [id]: { ...r, ...x, at: Date.now() } });
          return h('div', { class: 'da-rec' }, h('b', null, WEAPON_BY_ID[id]?.name ?? id), h('div', { class: 'da-nums' },
            numberBox(`r-${id}-s`, t('dev.rec.score'), r.bestScore, 0, 1e6, (v) => set({ bestScore: v })),
            numberBox(`r-${id}-a`, t('dev.rec.accuracy'), Math.round(r.bestAccuracy * 100), 0, 100, (v) => set({ bestAccuracy: v / 100 })),
            numberBox(`r-${id}-t`, t('dev.rec.ttk'), Math.round(r.bestTtkMs), 0, 1e6, (v) => set({ bestTtkMs: v })),
            numberBox(`r-${id}-n`, t('dev.rec.runs'), r.runs, 1, 1e6, (v) => set({ runs: v }))),
          button(`r-${id}-x`, t('dev.rec.remove'), () => { const { [id]: _gone, ...rest } = recs; saveRange(rest); }, 'small danger ghost'));
        }),
        missing.length ? select<string>('', [['', t('dev.rec.add')], ...missing.map((w) => [w.id, w.name] as [string, string])], (id) => {
          if (id) saveRange({ ...recs, [id]: { weaponId: id, bestScore: 0, bestAccuracy: 0, bestTtkMs: 0, runs: 1, at: Date.now() } });
        }) : null),
      panel(t('dev.rec.tests'), SKILL_TEST_IDS.map((id: SkillTestId) => {
        const r = tests[id];
        const set = (x: Partial<NonNullable<typeof r>>): void => saveTests({
          ...tests, [id]: { testId: id, weaponId: chosenClass().primary.weaponId, bestScore: 0, timeMs: 60_000, accuracy: 0, metric: 0, runs: 1, ...r, ...x, at: Date.now() },
        });
        return h('div', { class: 'da-rec' }, h('b', null, t(`range.test.${id}`)), h('div', { class: 'da-nums' },
          numberBox(`t-${id}-s`, t('dev.rec.score'), r?.bestScore ?? 0, 0, 1e6, (v) => set({ bestScore: v })),
          r ? numberBox(`t-${id}-a`, t('dev.rec.accuracy'), Math.round(r.accuracy * 100), 0, 100, (v) => set({ accuracy: v / 100 })) : null,
          r ? numberBox(`t-${id}-n`, t('dev.rec.runs'), r.runs, 1, 1e6, (v) => set({ runs: v })) : null),
        r ? button(`t-${id}-x`, t('dev.rec.remove'), () => { const { [id]: _gone, ...rest } = tests; saveTests(rest); }, 'small danger ghost') : h('span', { class: 'muted' }, t('dev.rec.none')));
      })),
    ];
  };

  const backupTab = (): Child => {
    const file = h('input', { type: 'file', accept: '.json,application/json', class: 'da-file', 'data-k': 'file' });
    file.addEventListener('change', () => void (async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      const next = f.size <= 4_000_000 ? parseBackup(await f.text(), snapshot()) : null;
      if (!next) { toast(t('dev.backup.bad'), 'error'); return; }
      if (!(await confirmDialog(t('dev.backup.import'), t('dev.backup.confirm')))) return;
      change(() => restore(next));
      toast(t('dev.backup.ok'), 'success');
    })());
    const download = (): void => {
      const url = URL.createObjectURL(new Blob([exportBackup(snapshot(), Date.now())], { type: 'application/json' }));
      const a = h('a', { href: url, download: `zero-front-perfil-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    return panel(t('dev.tab.backup'), h('p', { class: 'muted' }, t('dev.backup.note')),
      h('div', { class: 'row' }, button('export', t('dev.backup.export'), download, 'primary'), button('import', t('dev.backup.import'), () => file.click()), file));
  };

  const BODY: Record<Tab, () => Child> = {
    profile: profileTab, weapons: weaponsTab, streaks: streaksTab, look: lookTab, stats: statsTab,
    challenges: challengesTab, records: recordsTab, backup: backupTab,
  };

  // Se repinta entero tras cada cambio: se conservan el desplazamiento y el foco.
  function draw(): void {
    const scroller = host.closest<HTMLElement>('#screen');
    const top = scroller?.scrollTop ?? 0;
    const key = (document.activeElement as HTMLElement | null)?.dataset?.k;
    host.replaceChildren(
      h('div', { class: 'da-head' },
        h('div', { class: 'notice' }, t('dev.note')),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn small', disabled: !undo.length, 'data-k': 'undo', onclick: () => { const s = undo.pop(); if (s) { restore(s); draw(); } } }, `↶ ${t('dev.undo')} (${undo.length})`),
          h('button', { type: 'button', class: 'btn small ghost', disabled: !undo.length, 'data-k': 'restore', onclick: () => { change(() => restore(opened)); toast(t('dev.restored'), 'success'); } }, t('dev.restore')))),
      tabs(TABS.map((x) => [x, t(`dev.tab.${x}`)] as [string, string]), tab, (id) => { tab = id as Tab; draw(); }),
      h('div', { class: 'col' }, BODY[tab]()),
    );
    if (key) host.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
    if (scroller) scroller.scrollTop = top;
  }
  draw();

  return {
    el: h('div', null,
      h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('dev.acc.title')), h('span', { class: 'sub' }, t('dev.sub'))),
      host),
  };
};
export default screen;
