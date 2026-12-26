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
/**
 * Files the parts of a weapon come from: its own (`gun`), the rifle's (red dot and vertical grip, mounted on any long gun),
 * the accessories (tools/blender/accesorios.py) and the extended magazines (cargadores.py).
 */
export type PartSource = 'gun' | 'rifle' | 'acc' | 'mag';
/** Attachments in the rifle's file, and those each weapon solves with its own parts. */
const IN_RIFLE: readonly string[] = ['optic_red_dot', 'grip_vertical'];
const OWN: readonly string[] = ['mag_standard_plus', 'mag_extended'];
/** The big feeds do not take a longer floor plate: they have a second size of box or drum. */
const BIG_FEED: readonly string[] = ['bastion_lm5', 'anvil_hg'];
/** Snipers come with a scope and the revolver with a speed loader, both in the accessories' file. */
const WITH_ACCESSORIES: readonly string[] = ['atlas_r', 'longinus_sa50', 'hades_44'];
const HANDGUNS: readonly string[] = ['sparrow_p9', 'raven_k2', 'hades_44'];

/** Where a group goes: scaled, stretched along the barrel, turned about X and Z, and moved, in that order. */
export interface PartPlace {
  x?: number;
  y?: number;
  z?: number;
  /** Scale of the section (X and Y) and of the length. Default 1. */
  s?: number;
  sz?: number;
  rx?: number;
  rz?: number;
  /** [z0, z1, dz]: what is ahead of z1 moves dz and the plain stretch between both takes up the difference. */
  stretch?: readonly [number, number, number];
  node?: 'root' | 'action' | 'mag';
}

export interface PlacedPart {
  group: string;
  src: PartSource;
  at: PartPlace;
}
export type PartRef = string | Pick<PlacedPart, 'group' | 'at'>;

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

/** The other files a weapon takes parts from, those that are loaded. */
export function partModels(assets: AssetManager, own: BakedModel, lod: 0 | 1): Readonly<Record<PartSource, BakedModel | null>> {
  return { gun: own, rifle: modelOf(assets, 'rifle', lod), acc: modelOf(assets, 'accesorios', lod), mag: modelOf(assets, 'cargadores', lod) };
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
export function bakedParts(models: Readonly<Record<PartSource, BakedModel | null>>): BakedParts {
  const placed: PlacedPart[] = [];
  return {
    has: (g, src = 'gun') => !!models[src]?.doc.meshes.has(g),
    used: new Set(),
    placed,
    magazine(own) {
      const of = (src: PartSource): PartRef[] => placed.filter((p) => p.src === src && p.at.node === 'mag' && p.group !== 'tirador');
      return (['gun', 'rifle', 'acc', 'mag'] as const).flatMap((src) => {
        const refs = src === 'gun' ? [...own, ...of(src)] : of(src);
        const doc = models[src]?.doc;
        if (!doc || !refs.length) return [];
        return [...bakedGeometry(doc, refs, 0, { x: 0, y: 0, z: 0 }).values()].map((d) => ({ positions: d.positions!, indices: d.indices! }));
      });
    },
  };
}

/** Models a weapon needs with its attachments. */
export function weaponModelIds(weaponId: string, attachments: readonly Pick<AttachmentDef, 'id'>[] = []): ModelId[] {
  const id = MODELS[weaponId];
  if (!id) return [];
  const ids = new Set<ModelId>([id]);
  const handgun = HANDGUNS.includes(weaponId);
  if (WITH_ACCESSORIES.includes(weaponId)) ids.add('accesorios');
  for (const a of attachments) {
    if (!handgun && IN_RIFLE.includes(a.id)) ids.add('rifle');
    else if (!OWN.includes(a.id)) ids.add('accesorios');
    else if (!handgun && weaponId !== 'striker_m3' && (a.id === 'mag_extended' || BIG_FEED.includes(weaponId))) ids.add('cargadores');
  }
  return [...ids];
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
export function bakedGeometry(doc: GlbDoc, groups: Iterable<PartRef>, lod: 0 | 1, pivot: { x: number; y: number; z: number }): Map<BakedMat, VertexData> {
  const by = new Map<BakedMat, { p: GlbPrimitive; at: PartPlace | null }[]>();
  for (const g of groups) {
    const name = typeof g === 'string' ? g : g.group;
    const mesh = lod === 1 ? doc.meshes.get(`${name}@1`) : doc.meshes.get(name);
    for (const p of mesh?.prims ?? []) {
      const k: BakedMat = p.material === 'body' ? 'body' : 'gun';
      const it = { p, at: typeof g === 'string' ? null : g.at };
      const list = by.get(k);
      if (list) list.push(it);
      else by.set(k, [it]);
    }
  }
  const out = new Map<BakedMat, VertexData>();
  for (const [k, prims] of by) {
    const nv = prims.reduce((n, { p }) => n + p.positions.length / 3, 0);
    const ni = prims.reduce((n, { p }) => n + p.indices.length, 0);
    const pos = new Float32Array(nv * 3);
    const nor = new Float32Array(nv * 3);
    const uv = new Float32Array(nv * 2);
    const uv2 = new Float32Array(nv * 2);
    const idx = new Uint32Array(ni);
    let v = 0;
    let i = 0;
    for (const { p, at } of prims) {
      uv2.set(p.uvs, v * 2);
      for (let j = 0; j < p.indices.length; j++) idx[i + j] = (p.indices[j] as number) + v;
      i += p.indices.length;
      const n = p.positions.length / 3;
      pos.set(p.positions, v * 3);
      nor.set(p.normals, v * 3);
      if (at) placePart(pos, nor, v, n, at);
      for (let j = 0; j < n; j++, v++) {
        const flat = Math.abs(nor[v * 3 + 1] as number) > 0.8;
        uv[v * 2] = (pos[v * 3 + 2] as number) / CAMO_TILE;
        uv[v * 2 + 1] = (flat ? (pos[v * 3] as number) : (pos[v * 3 + 1] as number) + (pos[v * 3] as number) * 0.35) / CAMO_TILE;
        pos[v * 3]! -= pivot.x;
        pos[v * 3 + 1]! -= pivot.y;
        pos[v * 3 + 2]! -= pivot.z;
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

/** Applies a {@link PartPlace} to `n` vertices from `v`. */
export function placePart(pos: Float32Array, nor: Float32Array, v: number, n: number, at: PartPlace): void {
  const s = at.s ?? 1;
  const sz = at.sz ?? 1;
  const [z0, z1, want] = at.stretch ?? [0, 0, 0];
  // it cannot shrink past nothing
  const dz = Math.max(want, -0.92 * (z1 - z0));
  const cx = Math.cos(at.rx ?? 0);
  const sx = Math.sin(at.rx ?? 0);
  const cz = Math.cos(at.rz ?? 0);
  const sn = Math.sin(at.rz ?? 0);
  for (let j = v * 3; j < (v + n) * 3; j += 3) {
    for (const a of [pos, nor]) {
      const isPos = a === pos;
      let x = a[j] as number;
      let y = a[j + 1] as number;
      let z = a[j + 2] as number;
      if (isPos) {
        if (dz) z += z >= z1 ? dz : z > z0 ? (dz * (z - z0)) / (z1 - z0) : 0;
        x *= s;
        y *= s;
        z *= sz;
      } else if (s !== sz) {
        x /= s;
        y /= s;
        z /= sz;
        const l = Math.hypot(x, y, z) || 1;
        x /= l;
        y /= l;
        z /= l;
      }
      const y1 = y * cx - z * sx;
      a[j + 2] = y * sx + z * cx + (isPos ? (at.z ?? 0) : 0);
      a[j] = x * cz - y1 * sn + (isPos ? (at.x ?? 0) : 0);
      a[j + 1] = x * sn + y1 * cz + (isPos ? (at.y ?? 0) : 0);
    }
  }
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
