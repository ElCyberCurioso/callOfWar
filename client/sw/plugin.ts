import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

const EXCLUDED = (file: string): boolean => file === 'sw.js' || file === '404.html' || file.endsWith('.map');

/** Ficheros del build que se precargan, con rutas relativas a la raíz de publicación. */
export function listPrecacheFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'))
    .filter((f) => !EXCLUDED(f))
    .sort();
}

/** Versión = hash de nombres y contenidos: cambia si y solo si cambia el build. */
export function hashFiles(dir: string, files: readonly string[], extra = ''): string {
  const h = createHash('sha256').update(extra);
  for (const f of files) h.update(f).update('\0').update(readFileSync(join(dir, f)));
  return h.digest('hex').slice(0, 16);
}

export function renderServiceWorker(template: string, version: string, files: readonly string[]): string {
  return template.replace("'__VERSION__'", () => JSON.stringify(version)).replace('__FILES__', () => JSON.stringify(files, null, 2));
}

/** Escribe sw.js al terminar el build, cuando ya están en disco los chunks y los ficheros de public/. */
export function serviceWorkerPlugin(templatePath: string): Plugin {
  let outDir = '';
  return {
    name: 'zf-service-worker',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      if (!existsSync(join(outDir, 'index.html'))) return; // build fallido
      const template = readFileSync(templatePath, 'utf8');
      const files = listPrecacheFiles(outDir);
      writeFileSync(join(outDir, 'sw.js'), renderServiceWorker(template, hashFiles(outDir, files, template), files));
    },
  };
}
