/**
 * Weapons modelled in Blender (tools/blender/rifle.py and guns.py): geometry by group and one atlas of baked maps.
 *
 * bodies.ts still computes the layout (grips, sights, slots) and builds whatever attachment the model does not bring;
 * here the groups it asked for are merged into a handful of meshes. UV 1 is a box projection in metres, for the
 * camos; UV 2 is the atlas.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import type { AttachmentDef, CamoDef } from '@zf/shared/types/content';
import type { GlbDoc, GlbPrimitive } from '../../engine/glb';
import type { AssetManager, ModelId, ModelMaps } from '../../engine/assets';
import type { BakedParts } from './bodies';
import { camoAlbedo, camoFinish } from './wmat';

/** Weapons with a baked model. */
const MODELS: Readonly<Record<string, ModelId>> = {
  ax14: 'rifle',
  ...Object.fromEntries((['halcyon_g3', 'corvus_c5', 'kestrel_v', 'vx9', 'nox_s7', 'wraith_5', 'atlas_r', 'longinus_sa50', 'vectoris', 'sentinel_sd8', 'striker_m3', 'phantom_12', 'bastion_lm5', 'anvil_hg', 'sparrow_p9', 'raven_k2', 'hades_44'] as const).map((id) => [id, id])),
};
/** Accessories modelled once, in the rifle's file, and mounted on any long gun. */
export const SHARED_PARTS: readonly string[] = ['punto_rojo', 'asidero'];
const SHARED_BY: Readonly<Record<string, string>> = { optic_red_dot: 'punto_rojo', grip_vertical: 'asidero' };
/** Average roughness of the bare anodising in the atlas: camos scale their own from it. */
const BODY_ROUGHNESS = 0.46;
/** Metres per camo repeat. */
const CAMO_TILE = 0.34;

export type BakedMat = 'gun' | 'body';

export interface BakedModel {
  id: ModelId;
  doc: GlbDoc;
  maps: ModelMaps;
}

/** Model of a weapon with the best maps loaded; from afar (`lod` 1) the small ones will do. */
export function bakedModelOf(assets: AssetManager, weaponId: string, lod: 0 | 1 = 0): BakedModel | null {
  return modelOf(assets, MODELS[weaponId], lod);
}

/** The rifle's file, where the shared accessories are. */
export function sharedModel(assets: AssetManager, lod: 0 | 1): BakedModel | null {
  return modelOf(assets, 'rifle', lod);
}

function modelOf(assets: AssetManager, id: ModelId | undefined, lod: 0 | 1): BakedModel | null {
  if (!id) return null;
  for (const maps of lod === 1 ? (['hi', 'lo'] as const) : (['hi'] as const)) {
    const doc = assets.model(id, maps);
    if (doc) return { id, doc, maps };
  }
  return null;
}

/** What the builder may leave out of a weapon that has a model. */
export function bakedParts(model: BakedModel, shared: BakedModel | null): BakedParts {
  return {
    has: (g) => model.doc.meshes.has(g) || (!!shared && SHARED_PARTS.includes(g)),
    used: new Set(),
    at: new Map(),
  };
}

/** Models a weapon needs with its attachments. */
export function weaponModelIds(weaponId: string, attachments: readonly Pick<AttachmentDef, 'id'>[] = []): ModelId[] {
  const id = MODELS[weaponId];
  if (!id) return [];
  return attachments.some((a) => SHARED_BY[a.id]) ? [...new Set<ModelId>([id, 'rifle'])] : [id];
}

/**
 * Asks for the models of a weapon that was just built without them. Resolves to true when they have arrived and it is
 * worth building it again; null when there is nothing to wait for.
 */
export function awaitWeaponModel(assets: AssetManager, weaponId: string, attachments: readonly Pick<AttachmentDef, 'id'>[], lod: 0 | 1): Promise<boolean> | null {
  if (!assets.usesModels) return null;
  const missing = weaponModelIds(weaponId, attachments).filter((id) => !modelOf(assets, id, lod));
  if (!missing.length) return null;
  return assets.loadModels(missing, 60_000, lod === 1 ? 'lo' : 'hi').then(() => missing.every((id) => !!modelOf(assets, id, lod)));
}

/** Merges `groups` into one mesh per material, relative to `pivot`. LOD 1 uses the simplified version of each group. */
export function bakedGeometry(doc: GlbDoc, groups: Iterable<string>, lod: 0 | 1, pivot: { x: number; y: number; z: number }): Map<BakedMat, VertexData> {
  const by = new Map<BakedMat, GlbPrimitive[]>();
  for (const g of groups) {
    const mesh = lod === 1 ? doc.meshes.get(`${g}@1`) : doc.meshes.get(g);
    for (const p of mesh?.prims ?? []) {
      const k: BakedMat = p.material === 'body' ? 'body' : 'gun';
      const list = by.get(k);
      if (list) list.push(p);
      else by.set(k, [p]);
    }
  }
  const out = new Map<BakedMat, VertexData>();
  for (const [k, prims] of by) {
    const nv = prims.reduce((n, p) => n + p.positions.length / 3, 0);
    const ni = prims.reduce((n, p) => n + p.indices.length, 0);
    const pos = new Float32Array(nv * 3);
    const nor = new Float32Array(nv * 3);
    const uv = new Float32Array(nv * 2);
    const uv2 = new Float32Array(nv * 2);
    const idx = new Uint32Array(ni);
    let v = 0;
    let i = 0;
    for (const p of prims) {
      nor.set(p.normals, v * 3);
      uv2.set(p.uvs, v * 2);
      for (let j = 0; j < p.indices.length; j++) idx[i + j] = (p.indices[j] as number) + v;
      i += p.indices.length;
      for (let j = 0; j < p.positions.length / 3; j++, v++) {
        const x = p.positions[j * 3] as number;
        const y = p.positions[j * 3 + 1] as number;
        const z = p.positions[j * 3 + 2] as number;
        const flat = Math.abs(p.normals[j * 3 + 1] as number) > 0.8;
        uv[v * 2] = z / CAMO_TILE;
        uv[v * 2 + 1] = (flat ? x : y + x * 0.35) / CAMO_TILE;
        pos[v * 3] = x - pivot.x;
        pos[v * 3 + 1] = y - pivot.y;
        pos[v * 3 + 2] = z - pivot.z;
      }
    }
    const d = new VertexData();
    d.positions = pos;
    d.normals = nor;
    d.uvs = uv;
    d.uvs2 = uv2;
    d.indices = idx;
    out.set(k, d);
  }
  return out;
}

function atlas(assets: AssetManager, { id, maps }: Pick<BakedModel, 'id' | 'maps'>, map: 'color' | 'normal' | 'orm'): Texture {
  const t = assets.modelTexture(id, map, maps) as Texture;
  t.coordinatesIndex = 1;
  return t;
}

/** Material of a baked weapon: the atlas as it is, or a camo painted over its body with the baked relief underneath. */
export function bakedWeaponMaterial(assets: AssetManager, model: Pick<BakedModel, 'id' | 'maps'>, kind: BakedMat, camo: CamoDef | null): Material {
  const painted = kind === 'body' ? camo : null;
  const key = `wpn:baked:${model.maps}:${model.id}${painted ? `:${painted.id}` : ''}`;
  const hit = assets.getMaterial(key);
  if (hit) return hit;
  const look = painted ? camoAlbedo(assets, painted) : null;
  const m = assets.material(key, {
    color: look ? look.color : Color3.White(),
    roughness: painted ? painted.roughness / BODY_ROUGHNESS : 1,
    metallic: painted ? painted.metallic : 1,
    texture: look ? look.texture : atlas(assets, model, 'color'),
    bump: atlas(assets, model, 'normal'),
    orm: atlas(assets, model, 'orm'),
  });
  if (m instanceof PBRMaterial) {
    m.invertNormalMapX = true; // the geometry is a mirror image of the glTF one
    if (painted) camoFinish(assets, m, painted);
  }
  return m;
}

export function bakedMesh(name: string, scene: Scene, data: VertexData, mat: Material): Mesh {
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.material = mat;
  return mesh;
}
