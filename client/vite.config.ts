import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import { serviceWorkerPlugin } from './sw/plugin';
import { babylonShadersPlugin } from './vite/babylonShaders';

const rootDir = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, 'VITE_');
  return {
    // Rutas relativas por defecto: funciona en https://usuario.github.io/zero-front/ y en dominio propio.
    base: env.VITE_BASE_PATH || './',
    envDir: rootDir,
    plugins: [babylonShadersPlugin(), serviceWorkerPlugin(fileURLToPath(new URL('./sw/sw.template.js', import.meta.url)))],
    server: { port: 5173, host: true },
    preview: { port: 4173, host: true },
    worker: { format: 'es' },
    build: {
      target: 'es2022',
      outDir: 'dist',
      sourcemap: true,
      chunkSizeWarningLimit: 5000,
      // Todos los shaders en un solo fichero que se carga con el motor.
      rollupOptions: { output: { manualChunks: (id) => (/@babylonjs[\\/]core[\\/]Shaders[\\/]/.test(id) ? 'shaders' : undefined) } },
    },
  };
});
