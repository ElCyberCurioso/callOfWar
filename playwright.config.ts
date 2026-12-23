import { defineConfig, devices } from '@playwright/test';

/**
 * E2E de ZERO FRONT. Cliente de producción compilado en tests/e2e/.dist (puerto 4273) + servidor Node real (8797).
 * Variables:
 *   PW_CHROMIUM_PATH  ejecutable de Chromium alternativo (p. ej. %LOCALAPPDATA%\ms-playwright\chromium-1255\chrome-win64\chrome.exe)
 *   PW_WORKERS        nº de workers (por defecto 3 en local, 1 en CI)
 *   E2E_SKIP_BUILD=1  reutiliza tests/e2e/.dist
 *   PW_SOFTWARE_GL=1  fuerza WebGL por software (SwiftShader); se activa solo si CI está definido
 */
const CLIENT_PORT = 4273;
const API_PORT = 8797;
const ci = !!process.env.CI;
const software = ci || process.env.PW_SOFTWARE_GL === '1';
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

const glArgs = software
  ? ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  : process.platform === 'win32'
    ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
    : ['--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const chromiumArgs = ['--headless=new', ...glArgs, '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];

// La traza graba imágenes y DOM de cada acción: sin GPU compite con el juego por la CPU, así que en CI solo se graba al reintentar.
const use = { baseURL: `http://localhost:${CLIENT_PORT}`, viewport: { width: 1280, height: 720 }, trace: ci ? ('on-first-retry' as const) : ('retain-on-failure' as const), screenshot: 'only-on-failure' as const, video: 'off' as const, actionTimeout: 10_000 };

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: /.*\.spec\.ts/,
  outputDir: 'test-results',
  timeout: ci ? 120_000 : 90_000,
  expect: { timeout: ci ? 15_000 : 8_000 },
  fullyParallel: false,
  // Sin GPU cada partida ocupa varios núcleos: en paralelo dejan sin CPU al servidor, que descarta disparos por llegar amontonados.
  workers: Number(process.env.PW_WORKERS ?? (ci ? 1 : 3)),
  retries: ci ? 1 : 0,
  reporter: ci ? [['list'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use,
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...use, launchOptions: { executablePath, args: chromiumArgs } } },
    { name: 'edge', use: { ...devices['Desktop Edge'], ...use, channel: 'msedge', launchOptions: { args: chromiumArgs } } },
    // Firefox: solo configurado (necesita `npx playwright install firefox`). Sin pointer lock fiable en headless: ver README.
    { name: 'firefox', use: { ...devices['Desktop Firefox'], ...use, launchOptions: { firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false, 'media.autoplay.default': 0 } } } },
  ],
  webServer: [
    {
      command: 'npx tsx server/src/node/main.ts',
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: !ci,
      timeout: 60_000,
      env: { PORT: String(API_PORT), HOST: '127.0.0.1', ALLOWED_ORIGINS: `http://localhost:${CLIENT_PORT},http://127.0.0.1:${CLIENT_PORT}`, DATA_FILE: '', LOG_LEVEL: 'warn', MAX_ROOMS: '200' },
    },
    {
      command: 'node tests/e2e/support/serve-client.mjs',
      url: `http://localhost:${CLIENT_PORT}/`,
      reuseExistingServer: !ci,
      timeout: 360_000,
      env: { E2E_API_PORT: String(API_PORT), E2E_CLIENT_PORT: String(CLIENT_PORT), E2E_SKIP_BUILD: process.env.E2E_SKIP_BUILD ?? '' },
    },
  ],
});
