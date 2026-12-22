import { describe, expect, it } from 'vitest';
import { ACTIONS, DEFAULT_BINDINGS, COLORBLIND_PALETTES, conflictFor, defaultSettings, findConflicts, HUD_ACCENT, hudPalette, migrateSettings, rebind, sanitizeSettings } from './model';
import { applyPreset, pixelRatioFor } from '../engine/graphicsSettings';

describe('new preferences', () => {
  it('own HUD colours win over the colourblind palette, one by one', () => {
    const s = sanitizeSettings({ accessibility: { colorblind: 'tritanopia', hudColors: { enemy: '#123456', ally: 'red' } } });
    expect(hudPalette(s)).toEqual({ ...COLORBLIND_PALETTES.tritanopia, enemy: '#123456', accent: HUD_ACCENT });
  });
  it('resolution fixes the number of lines whatever the window or DPR, and survives a preset change', () => {
    const g = sanitizeSettings({ graphics: { preset: 'medium', resolution: 720 } }).graphics;
    expect(pixelRatioFor(g, 1080, 2) * 1080).toBeCloseTo(720);
    expect(pixelRatioFor(g, 500, 1) * 500).toBeCloseTo(720);
    expect(g.preset).toBe('medium');
    expect(applyPreset(g, 'low').resolution).toBe(720);
    expect(pixelRatioFor({ ...g, resolution: 0 }, 1080, 1)).toBe(1);
    expect(sanitizeSettings({ graphics: { resolution: 123 } }).graphics.resolution).toBe(0);
  });
});

describe('settings', () => {
  it('defaults are stable under sanitize', () => {
    const d = defaultSettings();
    expect(sanitizeSettings(d)).toEqual(d);
  });
  it('defaults have no binding conflicts and cover all actions', () => {
    expect(findConflicts({ ...DEFAULT_BINDINGS })).toEqual([]);
    for (const a of ACTIONS) expect(DEFAULT_BINDINGS[a]).toBeTruthy();
  });
  it('clamps and falls back', () => {
    const s = sanitizeSettings({ controls: { sensitivity: 99, adsMode: 'zzz' }, audio: { master: -3 }, language: 'fr' });
    expect(s.controls.sensitivity).toBe(5);
    expect(s.controls.adsMode).toBe('hold');
    expect(s.audio.master).toBe(0);
    expect(s.language).toBe('es');
  });
  it('garbage input yields defaults', () => {
    expect(sanitizeSettings(null)).toEqual(defaultSettings());
    expect(sanitizeSettings('x')).toEqual(defaultSettings());
  });
  it('migrates v1', () => {
    const m = migrateSettings({ version: 1, sensitivity: 2, accessibility: { crosshairColor: '#ff0000' } }) as Record<string, any>;
    expect(m.version).toBe(2);
    const s = sanitizeSettings({ version: 1, accessibility: { crosshairColor: '#ff0000' } });
    expect(s.accessibility.crosshair.color).toBe('#ff0000');
  });
  it('repairs conflicting stored bindings', () => {
    const s = sanitizeSettings({ controls: { bindings: { reload: 'KeyW' } } });
    expect(findConflicts(s.controls.bindings)).toEqual([]);
  });
  it('detects and swaps conflicts', () => {
    const b = { ...DEFAULT_BINDINGS };
    expect(conflictFor(b, 'reload', 'KeyF')).toBe('interact');
    const r = rebind(b, 'reload', 'KeyF');
    expect(r.conflict).toBe('interact');
    expect(r.bindings.reload).toBe('KeyR');
    const sw = rebind(b, 'reload', 'KeyF', true);
    expect(sw.bindings.reload).toBe('KeyF');
    expect(sw.bindings.interact).toBe('KeyR');
    expect(findConflicts(sw.bindings)).toEqual([]);
  });
});
