import { h } from '../dom';
import { t } from '../../localization';
import type { ScreenFactory } from '../app';
import { bar, confirmDialog, field, panel, segmented, select, slider, tabs, toast, toggle, sfx } from '../components/kit';
import { ACTIONS, DEFAULT_BINDINGS, HUD_COLOR_KEYS, hudPalette, codeLabel, conflictFor, defaultSettings, findConflicts, rebind, type ActionId, type ColorblindMode, type CrosshairStyle } from '../../settings/model';
import { getSettings, getSocial, replaceSettings, updateSettings, updateSocial } from '../../core/state';
import { applyPreset, RESOLUTIONS, type FpsLimit, type GraphicsPreset, type NamedGraphicsPreset, type ResolutionHeight } from '../../engine/graphicsSettings';
import { renderCrosshair } from '../hud/crosshair';
import { api, ApiError } from '../../net/api';
import { services } from '../../core/services';

const row = (label: string, ctl: HTMLElement | null, hint?: string): HTMLElement => field(label, ctl, hint);
const pctFmt = (v: number): string => `${Math.round(v * 100)}%`;

function graphicsTab(redraw?: () => void): HTMLElement {
  const g = getSettings().graphics;
  const set = (patch: Record<string, unknown>): void => { updateSettings((s) => { s.graphics = { ...s.graphics, ...patch } as typeof s.graphics; }); };
  const presets: GraphicsPreset[] = ['verylow', 'low', 'medium', 'high', 'ultra', 'custom'];
  return h('div', { class: 'rules-grid' },
    row(t('gfx.preset'), select<string>(g.preset, presets.map((p) => [p, t(`gfx.preset.${p}`)] as [string, string]), (v) => {
      if (v === 'custom') return;
      updateSettings((s) => { s.graphics = { ...applyPreset(s.graphics, v as NamedGraphicsPreset), fullscreen: s.graphics.fullscreen }; });
      redraw?.(); // los controles de abajo muestran los valores del preajuste
    })),
    row(t('gfx.resolution'), select<number>(g.resolution, RESOLUTIONS.map((r) => [r, r === 0 ? t('gfx.native') : `${r}p`] as [number, string]), (v) => set({ resolution: v as ResolutionHeight })), t('gfx.resolutionHint')),
    row(t('gfx.renderScale'), slider(g.renderScale, 0.5, 1.5, 0.05, (v) => set({ renderScale: v }), pctFmt)),
    row(t('gfx.shadows'), select<string>(g.shadows, [['off', t('opt.off')], ['low', t('opt.low')], ['high', t('opt.high')]], (v) => set({ shadows: v }))),
    row(t('gfx.particles'), select<string>(g.particles, [['low', t('opt.low')], ['medium', t('opt.medium')], ['high', t('opt.high')]], (v) => set({ particles: v }))),
    row(t('gfx.drawDistance'), slider(g.drawDistance, 80, 600, 10, (v) => set({ drawDistance: v }), (v) => `${v}m`)),
    row(t('gfx.fov'), slider(g.fov, 60, 110, 1, (v) => set({ fov: v }), (v) => `${v}°`)),
    row(t('gfx.viewmodelFov'), slider(g.viewmodelFov, 50, 90, 1, (v) => set({ viewmodelFov: v }), (v) => `${v}°`)),
    row(t('gfx.fpsLimit'), select<number>(g.fpsLimit, [[0, t('gfx.unlimited')], ...[30, 60, 90, 120, 144, 165].map((n) => [n, `${n} FPS`] as [number, string])], (v) => set({ fpsLimit: v as FpsLimit }))),
    toggle(g.antialias, (v) => set({ antialias: v }), t('gfx.antialias')), toggle(g.ssao, (v) => set({ ssao: v }), 'SSAO'), toggle(g.bloom, (v) => set({ bloom: v }), t('gfx.bloom')), toggle(g.cinematic, (v) => set({ cinematic: v }), t('gfx.cinematic')),
    toggle(g.dynamicResolution, (v) => set({ dynamicResolution: v }), t('gfx.dynamicRes')), toggle(g.weather, (v) => set({ weather: v }), t('gfx.weather')), toggle(g.decals, (v) => set({ decals: v }), t('gfx.decals')),
    toggle(g.fullscreen, (v) => set({ fullscreen: v }), t('gfx.fullscreen')));
}

function controlsTab(): HTMLElement {
  const c = getSettings().controls;
  const host = h('div', { class: 'col' });
  let listening: ActionId | null = null;
  let stopListen: (() => void) | null = null;
  const draw = (): void => {
    const cur = getSettings().controls;
    const conflicts = findConflicts(cur.bindings);
    const bad = new Set(conflicts.flatMap((x) => x.actions));
    host.replaceChildren(
      h('div', { class: 'rules-grid' },
        row(t('ctl.sensitivity'), slider(c.sensitivity, 0.05, 5, 0.05, (v) => updateSettings((s) => { s.controls.sensitivity = v; }), (v) => v.toFixed(2))),
        row(t('ctl.adsSens'), slider(c.adsSensitivityMult, 0.1, 2, 0.05, (v) => updateSettings((s) => { s.controls.adsSensitivityMult = v; }), (v) => v.toFixed(2) + '×')),
        toggle(c.invertY, (v) => updateSettings((s) => { s.controls.invertY = v; }), t('ctl.invertY')),
        toggle(c.autoSprint, (v) => updateSettings((s) => { s.controls.autoSprint = v; }), t('ctl.autoSprint')),
        row(t('ctl.adsMode'), segmented(c.adsMode, [['hold', t('ctl.hold')], ['toggle', t('ctl.toggle')]], (v) => updateSettings((s) => { s.controls.adsMode = v; }))),
        row(t('ctl.crouchMode'), segmented(c.crouchMode, [['hold', t('ctl.hold')], ['toggle', t('ctl.toggle')]], (v) => updateSettings((s) => { s.controls.crouchMode = v; })))),
      h('div', { class: 'row between' }, h('h3', null, t('ctl.keybinds')), h('button', { class: 'btn small', onclick: () => { updateSettings((s) => { s.controls.bindings = { ...DEFAULT_BINDINGS }; }); draw(); } }, t('ctl.resetKeys'))),
      conflicts.length ? h('div', { class: 'notice bad' }, t('ctl.conflicts')) : null,
      h('div', { class: 'keybind' }, ACTIONS.flatMap((a) => [
        h('span', null, t(`act.${a}`)),
        h('button', { class: `btn small${listening === a ? ' listening' : ''}${bad.has(a) ? ' conflict' : ''}`, onclick: () => beginListen(a) }, listening === a ? t('ctl.pressKey') : codeLabel(cur.bindings[a])),
      ])));
  };
  const beginListen = (a: ActionId): void => {
    stopListen?.(); listening = a; draw();
    const finish = (): void => { listening = null; stopListen = null; document.removeEventListener('keydown', onKey, true); document.removeEventListener('mousedown', onMouse, true); draw(); };
    const assign = async (code: string): Promise<void> => {
      const conflict = conflictFor(getSettings().controls.bindings, a, code);
      finish();
      if (conflict && !(await confirmDialog(t('ctl.conflictTitle'), t('ctl.conflictText', { key: codeLabel(code), other: t(`act.${conflict}`) }), { ok: t('ctl.swap') }))) return;
      updateSettings((s) => { s.controls.bindings = rebind(s.controls.bindings, a, code, true).bindings; }); draw();
    };
    const onKey = (e: KeyboardEvent): void => { e.preventDefault(); e.stopPropagation(); if (e.code === 'Escape' && a !== 'pause') { finish(); return; } void assign(e.code); };
    const onMouse = (e: MouseEvent): void => { if ((e.target as HTMLElement).closest('.keybind button.listening')) { e.preventDefault(); e.stopPropagation(); void assign(`Mouse${e.button}`); } };
    document.addEventListener('keydown', onKey, true); document.addEventListener('mousedown', onMouse, true);
    stopListen = finish;
  };
  draw();
  (host as HTMLElement & { _stop?: () => void })._stop = () => stopListen?.();
  return host;
}

function audioTab(): HTMLElement {
  const a = getSettings().audio;
  const keys = ['master', 'sfx', 'music', 'ambient', 'ui'] as const;
  return h('div', { class: 'rules-grid' }, keys.map((k) => row(t(`aud.${k}`), slider(a[k], 0, 1, 0.01, (v) => { updateSettings((s) => { s.audio[k] = v; }); }, pctFmt))),
    // No hay locuciones grabadas: las voces son las del chat, el mismo volumen que en Social.
    row(t('aud.voice'), slider(getSocial().voiceVolume, 0, 1, 0.05, (v) => updateSocial({ voiceVolume: v }), pctFmt)),
    h('div', null, h('button', { class: 'btn', onclick: () => services.audio.play('ui_confirm') }, t('aud.test'))));
}

function hudColorsPanel(redraw?: () => void): HTMLElement {
  const pal = hudPalette(getSettings());
  return panel(t('acc.hudColors'), h('div', { class: 'rules-grid' },
    HUD_COLOR_KEYS.map((k) => {
      const inp = h('input', { type: 'color', value: pal[k], 'aria-label': t(`acc.color.${k}`) });
      inp.addEventListener('input', () => updateSettings((s) => { s.accessibility.hudColors[k] = inp.value; }));
      return row(t(`acc.color.${k}`), inp);
    }),
    h('div', null, h('button', { class: 'btn small', onclick: () => {
      updateSettings((s) => { for (const k of HUD_COLOR_KEYS) s.accessibility.hudColors[k] = null; });
      redraw?.();
    } }, t('acc.hudColorsReset')))));
}

function accessibilityTab(rebuild?: () => void): HTMLElement {
  const a = getSettings().accessibility; const ch = a.crosshair;
  const prev = h('div', { class: 'crosshair-preview' }); const chEl = h('div', { class: 'crosshair', style: 'position:absolute;top:50%;left:50%' }); prev.appendChild(chEl);
  const redraw = (): void => renderCrosshair(chEl, getSettings().accessibility.crosshair, 0);
  redraw();
  const setCh = (patch: Record<string, unknown>): void => { updateSettings((s) => { s.accessibility.crosshair = { ...s.accessibility.crosshair, ...patch } as typeof s.accessibility.crosshair; }); redraw(); };
  const colorIn = h('input', { type: 'color', value: ch.color }); colorIn.addEventListener('input', () => setCh({ color: colorIn.value }));
  const set = (fn: (s: ReturnType<typeof getSettings>) => void): void => { updateSettings(fn); };
  return h('div', { class: 'col' },
    h('div', { class: 'rules-grid' },
      row(t('acc.colorblind'), select<ColorblindMode>(a.colorblind, (['none', 'deuteranopia', 'protanopia', 'tritanopia'] as const).map((m) => [m, t(`cb.${m}`)] as [ColorblindMode, string]), (v) => { set((s) => { s.accessibility.colorblind = v; }); rebuild?.(); })),
      h('div', null, h('span', { class: 'legend-ally' }, '■ ' + t('acc.ally')), ' ', h('span', { class: 'legend-enemy' }, '■ ' + t('acc.enemy'))),
      row(t('acc.hudScale'), slider(a.hudScale, 0.6, 1.6, 0.05, (v) => set((s) => { s.accessibility.hudScale = v; }), pctFmt)),
      row(t('acc.hudOpacity'), slider(a.hudOpacity, 0.3, 1, 0.05, (v) => set((s) => { s.accessibility.hudOpacity = v; }), pctFmt)),
      toggle(a.reducedHud, (v) => set((s) => { s.accessibility.reducedHud = v; }), t('acc.reducedHud')), toggle(a.highContrast, (v) => set((s) => { s.accessibility.highContrast = v; }), t('acc.highContrast')),
      toggle(a.reduceCameraMotion, (v) => set((s) => { s.accessibility.reduceCameraMotion = v; }), t('acc.reduceMotion')), toggle(a.reduceFlashes, (v) => set((s) => { s.accessibility.reduceFlashes = v; }), t('acc.reduceFlashes')),
      toggle(a.motionBlur, (v) => set((s) => { s.accessibility.motionBlur = v; }), t('acc.motionBlur')), toggle(a.subtitles, (v) => set((s) => { s.accessibility.subtitles = v; }), t('acc.subtitles')),
      toggle(a.visualSoundIndicators, (v) => set((s) => { s.accessibility.visualSoundIndicators = v; }), t('acc.soundIndicators')),
      toggle(a.skipKillcam, (v) => set((s) => { s.accessibility.skipKillcam = v; }), t('acc.skipKillcam')), toggle(a.skipBestPlay, (v) => set((s) => { s.accessibility.skipBestPlay = v; }), t('acc.skipBestPlay'))),
    hudColorsPanel(rebuild),
    panel(t('acc.crosshair'), h('div', { class: 'row', style: 'align-items:flex-start;gap:24px' }, prev, h('div', { class: 'rules-grid', style: 'flex:1' },
      row(t('acc.chStyle'), select<CrosshairStyle>(ch.style, (['cross', 'tcross', 'dot', 'circle', 'chevron'] as const).map((m) => [m, t(`ch.${m}`)] as [CrosshairStyle, string]), (v) => setCh({ style: v }))),
      row(t('acc.chColor'), colorIn),
      row(t('acc.chSize'), slider(ch.size, 2, 40, 1, (v) => setCh({ size: v }))), row(t('acc.chGap'), slider(ch.gap, 0, 30, 1, (v) => setCh({ gap: v }))),
      row(t('acc.chThickness'), slider(ch.thickness, 1, 8, 1, (v) => setCh({ thickness: v }))), row(t('acc.chOpacity'), slider(ch.opacity, 0.1, 1, 0.05, (v) => setCh({ opacity: v }), pctFmt)),
      toggle(ch.dot, (v) => setCh({ dot: v }), t('acc.chDot')), toggle(ch.outline, (v) => setCh({ outline: v }), t('acc.chOutline'))))));
}

function networkTab(): HTMLElement {
  const n = getSettings().network;
  const out = h('div', { class: 'mono' });
  return h('div', { class: 'col' },
    h('div', { class: 'rules-grid' }, toggle(n.showPing, (v) => updateSettings((s) => { s.network.showPing = v; }), t('net.showPing')), toggle(n.autoReconnect, (v) => updateSettings((s) => { s.network.autoReconnect = v; }), t('net.autoReconnect'))),
    h('div', null, h('button', { class: 'btn', onclick: async () => {
      out.replaceChildren(h('span', { class: 'muted' }, t('net.measuring')));
      try { const r = await api.diagnostics(8); out.replaceChildren(h('div', null, `RTT: ${r.rttMs} ms`), h('div', null, `${t('net.jitter')}: ${r.jitterMs} ms`), h('div', null, `${t('net.lost')}: ${r.lost}/${r.samples.length + r.lost}`), bar(Math.min(1, r.rttMs / 300), r.rttMs > 150 ? 'bad' : 'good')); }
      catch (e) { out.replaceChildren(h('span', { class: 'field-error' }, t(e instanceof ApiError ? e.messageKey : 'err.generic'))); }
    } }, t('net.diagnostics'))), out);
}

function languageTab(): HTMLElement {
  return h('div', { class: 'col' }, row(t('lang.label'), segmented(getSettings().language, [['es', 'Español'], ['en', 'English']], (v) => updateSettings((s) => { s.language = v; }))),
    h('div', null, h('button', { class: 'btn danger ghost', onclick: async () => { if (await confirmDialog(t('settings.reset'), t('settings.resetConfirm'), { danger: true })) { replaceSettings(defaultSettings(getSettings().language)); toast(t('settings.resetDone')); sfx('ui_confirm'); } } }, t('settings.reset'))));
}

const TABS: Array<[string, (redraw?: () => void) => HTMLElement]> = [['graphics', graphicsTab], ['controls', controlsTab], ['audio', audioTab], ['accessibility', accessibilityTab], ['network', networkTab], ['language', languageTab]];

/** Panel de ajustes reutilizable (pantalla y menú de pausa). */
export function buildSettingsPanel(initial: string, onTab?: (id: string) => void): HTMLElement {
  let tab = TABS.some(([id]) => id === initial) ? initial : 'graphics';
  const host = h('div');
  const draw = (): void => {
    const cur = host.querySelector('.keybind')?.parentElement as (HTMLElement & { _stop?: () => void }) | null;
    cur?._stop?.();
    host.replaceChildren(tabs(TABS.map(([id]) => [id, t(`settings.${id}`)] as [string, string]), tab, (id) => { tab = id; onTab?.(id); draw(); }), (TABS.find(([id]) => id === tab) ?? TABS[0] as (typeof TABS)[number])[1](draw));
  };
  draw();
  return host;
}

const screen: ScreenFactory = ({ route, router }) => {
  const el = h('div', null, h('div', { class: 'screen-head' }, h('button', { class: 'back', onclick: () => router.navigate('/') }, '← ' + t('common.back')), h('h1', null, t('menu.settings')), h('span', { class: 'sub' }, t('settings.autosave'))),
    panel(null, buildSettingsPanel(route.params.tab ?? 'graphics', (id) => router.replace(`/settings/${id}`))));
  return { el };
};
export default screen;
