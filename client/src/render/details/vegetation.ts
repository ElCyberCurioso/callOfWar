/** Weeds, grass and dry shrubs as alpha-tested cards that sway in the wind (1 draw call, vertex shader only). */
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { mulberry32 } from '../../engine/proceduralTextures';
import { vertexColor } from '../props/common';
import { plantAtlas } from './atlas';
import { rgbaTexture, staticMesh } from './common';
import type { DetailContext } from './index';
import { planPlants, type Plant } from './placement';
import type { DetailTheme } from './themes';

/** Clock of the wind, shared with the shader. */
export interface Wind {
  time: number;
  strength: number;
}

const BEND = `
{
  float zfT = zfWindT.x;
  float zfGust = 0.5 + 0.5 * sin(zfT * 0.9 - worldPos.x * 0.23 - worldPos.z * 0.17) * sin(zfT * 0.37 + worldPos.z * 0.11);
  float zfFlutter = sin(zfT * 4.1 + zfWind.y + worldPos.x * 2.3);
  vec2 zfPush = vec2(0.86, 0.5) * (zfGust * zfGust * 1.5 - 0.1) + vec2(-0.5, 0.86) * zfFlutter * 0.28;
  worldPos.xz += zfPush * zfWind.x * zfWindT.y;
}
`;

class WindPlugin extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private readonly wind: Wind,
  ) {
    super(material, 'ZfWind', 200, { ZF_WIND: false }, true, true);
  }

  override getClassName(): string {
    return 'ZfWindPlugin';
  }

  override prepareDefines(defines: Record<string, unknown>): void {
    defines['ZF_WIND'] = true;
  }

  override getAttributes(attributes: string[]): void {
    attributes.push('zfWind');
  }

  override getUniforms(): { ubo: { name: string; size: number; type: string }[]; vertex: string } {
    return { ubo: [{ name: 'zfWindT', size: 4, type: 'vec4' }], vertex: 'uniform vec4 zfWindT;' };
  }

  override bindForSubMesh(ubo: UniformBuffer): void {
    ubo.updateFloat4('zfWindT', this.wind.time, this.wind.strength, 0, 0);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== 'vertex') return null;
    return { CUSTOM_VERTEX_DEFINITIONS: 'attribute vec2 zfWind;', CUSTOM_VERTEX_UPDATE_WORLDPOS: BEND };
  }
}

const CARDS = 3;

function plantGeometry(plants: readonly Plant[], tint: string): { vd: VertexData; wind: Float32Array } {
  const quads = plants.length * CARDS;
  const positions = new Float32Array(quads * 12);
  const normals = new Float32Array(quads * 12);
  const uvs = new Float32Array(quads * 8);
  const colors = new Float32Array(quads * 16);
  const wind = new Float32Array(quads * 8);
  const indices = new Uint32Array(quads * 6);
  const base = vertexColor(tint, false);
  let q = 0;
  for (const p of plants) {
    const rng = mulberry32(Math.floor(p.seed * 1e9));
    const shade = 0.8 + rng() * 0.45;
    const u0 = p.species / 4 + 0.002;
    const u1 = (p.species + 1) / 4 - 0.002;
    for (let c = 0; c < CARDS; c++, q++) {
      const a = p.yaw + (c * Math.PI) / CARDS + (rng() - 0.5) * 0.4;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const half = p.width / 2;
      // cards don't cross at one point and lean outwards
      const off = (rng() - 0.5) * p.width * 0.25;
      const lean = (rng() - 0.3) * p.height * 0.35;
      const cx = p.x - dz * off;
      const cz = p.z + dx * off;
      const flip = rng() < 0.5;
      const h = p.height * (0.8 + rng() * 0.2);
      for (let k = 0; k < 4; k++) {
        const right = k === 1 || k === 2;
        const top = k >= 2;
        const s = right ? half : -half;
        const o = q * 4 + k;
        positions[o * 3] = cx + dx * s - (top ? dz * lean : 0);
        positions[o * 3 + 1] = p.y - 0.015 + (top ? h : 0);
        positions[o * 3 + 2] = cz + dz * s + (top ? dx * lean : 0);
        // lit like the ground they stand on
        normals[o * 3 + 1] = 1;
        uvs[o * 2] = right !== flip ? u1 : u0;
        uvs[o * 2 + 1] = top ? 0.995 : 0.005;
        const ao = top ? shade : shade * 0.6;
        colors.set([base.r * ao, base.g * ao, base.b * ao, 1], o * 4);
        wind[o * 2] = top ? h * h * 0.5 : 0;
        wind[o * 2 + 1] = p.seed * 40;
      }
      indices.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    }
  }
  const vd = new VertexData();
  Object.assign(vd, { positions, normals, uvs, colors, indices });
  return { vd, wind };
}

export function buildVegetation(ctx: DetailContext, theme: DetailTheme, wind: Wind): Mesh | null {
  if (!theme.plants) return null;
  const plants = planPlants(ctx.map, theme.plants, ctx.gfx.preset === 'medium' ? 0.6 : 1);
  if (!plants.length) return null;
  const atlas = plantAtlas();
  const mat = new PBRMaterial(`${ctx.scope}:detail:plants`, ctx.scene);
  const tex = rgbaTexture(ctx, 'detail:plants', atlas.color, atlas.width, atlas.height);
  tex.hasAlpha = true;
  mat.albedoTexture = tex;
  mat.useAlphaFromAlbedoTexture = true;
  mat.transparencyMode = Material.MATERIAL_ALPHATEST;
  mat.alphaCutOff = 0.35;
  mat.backFaceCulling = false;
  mat.twoSidedLighting = false;
  mat.metallic = 0;
  mat.roughness = 1;
  mat.environmentIntensity = 0.5;
  mat.specularIntensity = 0.15;
  mat.maxSimultaneousLights = 4;
  ctx.assets.adoptMaterial(mat.name, mat, ctx.scope);
  ctx.attach(mat, null, 'none', 0);
  new WindPlugin(mat, wind);
  const { vd, wind: data } = plantGeometry(plants, theme.plantTint);
  const mesh = new Mesh('detail:plants', ctx.scene);
  vd.applyToMesh(mesh);
  mesh.setVerticesData('zfWind', data, false, 2);
  mesh.material = mat;
  return staticMesh(ctx, mesh);
}
