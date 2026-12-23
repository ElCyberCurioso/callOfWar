/** Shared bits of the dressing meshes. */
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { DetailContext } from './index';

// same value as STATIC_LAYER of ../mapRenderer (importing it would be a cycle): lit like the map, not like actors
const STATIC_LAYER = 0x0fffffff & ~0x08000000;

export function staticMesh(ctx: DetailContext, mesh: Mesh): Mesh {
  mesh.parent = ctx.root;
  mesh.isPickable = false;
  mesh.layerMask = STATIC_LAYER;
  mesh.receiveShadows = true;
  mesh.doNotSyncBoundingInfo = true;
  mesh.freezeWorldMatrix();
  return mesh;
}

export function rgbaTexture(ctx: DetailContext, key: string, data: Uint8Array, width: number, height: number): RawTexture {
  const t = new RawTexture(data, width, height, Constants.TEXTUREFORMAT_RGBA, ctx.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.name = `${ctx.scope}:${key}`;
  t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 8;
  ctx.assets.adoptTexture(t.name, t, ctx.scope);
  return t;
}
