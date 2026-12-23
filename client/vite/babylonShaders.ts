import { readFile } from 'node:fs/promises';
import type { Plugin } from 'vite';

/**
 * Babylon pide cada shader con `import()` la primera vez que lo necesita: decenas de ficheros sueltos que se descargan
 * con la partida ya en marcha. Si uno falla (red cortada, versión nueva publicada con la pestaña abierta, caché de
 * dependencias de Vite regenerada) su material no se dibuja nunca y la pantalla queda de un color liso.
 * Este plugin los convierte en imports estáticos: si el motor carga, sus shaders ya están dentro.
 * Los WGSL se quitan: el juego solo usa WebGL.
 */
const SHADER_IMPORT = /\bimport\(\s*"([^"]*\/Shaders(WGSL)?\/[^"]+)"\s*\)/g;
const BABYLON = /[\\/]@babylonjs[\\/]core[\\/].*\.js$/;

/** Código con los shaders como imports estáticos, o null si no pide ninguno. */
export function inlineShaderImports(code: string): string | null {
  const names = new Map<string, string>();
  const body = code.replace(SHADER_IMPORT, (_m, path: string, wgsl: string | undefined) => {
    if (wgsl) return 'Promise.reject(new Error("WGSL shaders are not bundled"))';
    let name = names.get(path);
    if (!name) names.set(path, (name = `__zfShader${names.size}`));
    return `Promise.resolve(${name})`;
  });
  if (body === code) return null;
  // Al final y no al principio: los imports se elevan igual y las líneas del original no se mueven.
  return `${body}\n${[...names].map(([path, name]) => `import * as ${name} from "${path}";`).join('\n')}\n`;
}

export function babylonShadersPlugin(): Plugin {
  return {
    name: 'zf-babylon-shaders',
    enforce: 'pre',
    // Desarrollo: las dependencias no pasan por `transform`, las empaqueta esbuild.
    config: () => ({
      optimizeDeps: {
        esbuildOptions: {
          plugins: [{
            name: 'zf-babylon-shaders',
            setup(b) {
              b.onLoad({ filter: BABYLON }, async ({ path }) => {
                const contents = inlineShaderImports(await readFile(path, 'utf8'));
                return contents === null ? undefined : { contents, loader: 'js' };
              });
            },
          }],
        },
      },
    }),
    transform(code, id) {
      if (!BABYLON.test(id.split('?')[0]!)) return null;
      const out = inlineShaderImports(code);
      return out === null ? null : { code: out, map: null };
    },
  };
}
