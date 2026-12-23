import { defineConfig } from 'vitest/config';

/** Mide latencias en tiempo real: con otros tests compitiendo por la CPU (4 núcleos en GitHub Actions) falla sin motivo. */
const REAL_TIME = 'tests/integration/network-conditions.test.ts';
const common = { environment: 'node', testTimeout: 20000 } as const;

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          ...common,
          name: 'general',
          include: [
            'shared/src/**/*.test.ts',
            'server/src/**/*.test.ts',
            'client/src/**/*.test.ts',
            'client/vite/**/*.test.ts',
            'tests/integration/**/*.test.ts',
          ],
          exclude: ['**/node_modules/**', 'tests/e2e/**', REAL_TIME],
        },
      },
      // Otro grupo: empieza cuando ha acabado el anterior.
      { test: { ...common, name: 'tiempo-real', include: [REAL_TIME], sequence: { groupOrder: 1 } } },
    ],
  },
});
