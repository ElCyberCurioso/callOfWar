import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { inlineShaderImports } from './babylonShaders';

const babylon = (file: string): string => readFileSync(createRequire(import.meta.url).resolve(`@babylonjs/core/${file}`), 'utf8');

describe('shaders de Babylon dentro del motor', () => {
  it('cambia cada import() de un shader GLSL por uno estático, sin repetirlo', () => {
    const out = inlineShaderImports('a(import("../Shaders/x.fragment.js"), import("../Shaders/x.vertex.js"));\nb(import("../Shaders/x.fragment.js"));')!;
    expect(out.split('\n').slice(0, 2)).toEqual(['a(Promise.resolve(__zfShader0), Promise.resolve(__zfShader1));', 'b(Promise.resolve(__zfShader0));']);
    expect(out.match(/^import \* as/gm)).toHaveLength(2);
    expect(out).toContain('import * as __zfShader0 from "../Shaders/x.fragment.js";');
  });

  it('no incluye los WGSL ni toca los demás import()', () => {
    const out = inlineShaderImports('a(import("../ShadersWGSL/x.fragment.js")); b(import("./loader.js"));')!;
    expect(out).not.toContain('ShadersWGSL');
    expect(out).toContain('b(import("./loader.js"))');
    expect(inlineShaderImports('b(import("./loader.js"));')).toBeNull();
  });

  // Si una versión nueva de Babylon los pide de otra forma, el plugin dejaría de hacer nada sin avisar.
  it.each(['Materials/PBR/pbrBaseMaterial.pure.js', 'Materials/standardMaterial.pure.js', 'PostProcesses/postProcess.pure.js', 'Lights/Shadows/shadowGenerator.js'])('reconoce los de %s', (file) => {
    const src = babylon(file);
    expect(src).toMatch(/Shaders\/\w+\.(fragment|vertex)/);
    expect(inlineShaderImports(src)).not.toMatch(/import\([^)]*Shaders/);
  });
});
