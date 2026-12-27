import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectRecommendedPreset } from './graphicsSettings';
import { gpuName, isSoftwareRenderer } from './glProbe';
import { Repos } from '../persistence/repos';
import { MemoryStore } from '../persistence/kv';

describe('software renderer detection', () => {
  it.each([
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'llvmpipe (LLVM 15.0.7, 256 bits)', 'llvmpipe, or similar',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
  ])('recognises %s', (r) => expect(isSoftwareRenderer(r)).toBe(true));
  it.each([
    'ANGLE (AMD, AMD Radeon RX 7800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', 'Apple GPU', 'WebKit WebGL', '',
  ])('does not flag %s', (r) => expect(isSoftwareRenderer(r)).toBe(false));
});

describe('first-launch preset', () => {
  afterEach(() => vi.unstubAllGlobals());
  const machine = (cores: number, mem: number): void => { vi.stubGlobal('navigator', { hardwareConcurrency: cores, deviceMemory: mem, userAgent: 'X11; Linux' }); };

  it('uses the lowest preset without a GPU, whatever the CPU', () => {
    machine(16, 32);
    expect(detectRecommendedPreset({ software: true })).toBe('verylow');
    expect(detectRecommendedPreset({ software: false })).toBe('high');
  });
  it('applies only when nothing has been saved', async () => {
    const store = new MemoryStore();
    const repos = await Repos.open(store);
    expect((await repos.loadSettings('es', 'verylow')).graphics.preset).toBe('verylow');
    await store.set('settings', { ...(await repos.loadSettings('es', 'verylow')), graphics: { preset: 'high' } });
    expect((await repos.loadSettings('es', 'verylow')).graphics.preset).toBe('high');
  });
});

describe('gpuName', () => {
  it.each([
    ['ANGLE (AMD, AMD Radeon RX 7800 XT (0x0000747E) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon RX 7800 XT'],
    ['ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel(R) UHD Graphics 620'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'Apple M2'],
    ['Radeon R9 200 Series', 'Radeon R9 200 Series'],
    ['', '—'],
  ])('%s', (r, name) => expect(gpuName(r)).toBe(name));
});
