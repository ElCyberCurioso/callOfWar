/** All the wear of a map in one alpha-blended mesh over its faces (1 draw call). */
import { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { decalAtlas } from './atlas';
import { rgbaTexture, staticMesh } from './common';
import { moduleOf, propsModel } from '../props/modules';
import type { DetailContext } from './index';
import { CELL, facePoint, planDecals, type Decal } from './placement';

export function decalGeometry(decals: readonly Decal[]): VertexData {
  const n = decals.length;
  const positions = new Float32Array(n * 12);
  const normals = new Float32Array(n * 12);
  const uvs = new Float32Array(n * 8);
  const colors = new Float32Array(n * 16);
  const indices = new Uint16Array(n * 6);
  const inset = 0.001;
  decals.forEach((d, i) => {
    const cell = CELL[d.cell];
    const cu = (cell % 4) / 4;
    const cv = Math.floor(cell / 4) / 4;
    const c = Math.cos(d.rot);
    const s = Math.sin(d.rot);
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].forEach(([sx, sy], k) => {
      const lx = (sx! * d.w) / 2;
      const ly = (sy! * d.h) / 2;
      const p = facePoint(d.face, d.u + lx * c - ly * s, d.v + lx * s + ly * c, 0.004);
      const o = i * 4 + k;
      positions.set(p, o * 3);
      normals[o * 3 + d.face.axis] = d.face.sign;
      uvs[o * 2] = cu + (sx! > 0 ? 0.25 - inset : inset);
      uvs[o * 2 + 1] = cv + (sy! > 0 ? 0.25 - inset : inset);
      colors.set([d.tint[0], d.tint[1], d.tint[2], d.alpha], o * 4);
    });
    const b = i * 4;
    // front face towards the face normal
    indices.set([b, b + 1, b + 2, b, b + 2, b + 3], i * 6);
  });
  const vd = new VertexData();
  Object.assign(vd, { positions, normals, uvs, colors, indices });
  return vd;
}

export function buildDecals(ctx: DetailContext): Mesh | null {
  const cap = ctx.gfx.preset === 'low' ? 450 : ctx.gfx.preset === 'medium' ? 700 : 950;
  const decals = planDecals(ctx.map, cap, propsModel(ctx.assets, ctx.gfx) ? (b) => moduleOf(ctx.map, b) !== null : undefined);
  if (!decals.length) return null;
  const atlas = decalAtlas();
  const mat = new PBRMaterial(`${ctx.scope}:detail:decals`, ctx.scene);
  const albedo = rgbaTexture(ctx, 'detail:decals', atlas.color, atlas.size, atlas.size);
  albedo.hasAlpha = true;
  mat.albedoTexture = albedo;
  mat.useAlphaFromAlbedoTexture = true;
  mat.bumpTexture = rgbaTexture(ctx, 'detail:decals:n', atlas.normal, atlas.size / 2, atlas.size / 2);
  mat.metallicTexture = rgbaTexture(ctx, 'detail:decals:r', atlas.orm, atlas.size / 2, atlas.size / 2);
  mat.useRoughnessFromMetallicTextureAlpha = false;
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.useMetallnessFromMetallicTextureBlue = true;
  mat.metallic = 1;
  mat.roughness = 1;
  mat.environmentIntensity = 0.7;
  mat.maxSimultaneousLights = 6;
  mat.useHorizonOcclusion = false;
  mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
  // reflections must fade with the coverage, or the empty texels shine
  mat.useSpecularOverAlpha = false;
  mat.useRadianceOverAlpha = false;
  mat.disableDepthWrite = true;
  mat.zOffset = -2;
  mat.zOffsetUnits = -4;
  ctx.assets.adoptMaterial(mat.name, mat, ctx.scope);
  // same weather and baked light as what they are painted on
  ctx.attach(mat, null, 'none', 0.6);
  const mesh = new Mesh('detail:decals', ctx.scene);
  decalGeometry(decals).applyToMesh(mesh);
  mesh.material = mat;
  mesh.hasVertexAlpha = true;
  // under glass, water and every other transparent thing
  mesh.alphaIndex = 1;
  return staticMesh(ctx, mesh);
}
