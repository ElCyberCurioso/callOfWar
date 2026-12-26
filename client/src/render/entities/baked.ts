/** Entities modelled in Blender: groups of a model merged into one mesh per template part. */
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import type { AssetManager, ModelMaps } from '../../engine/assets';
import type { GlbDoc } from '../../engine/glb';
import { useCheapMaterials, type GraphicsSettings } from '../../engine/graphicsSettings';

export type EntityModelId = 'equipo' | 'rachas' | 'dianas' | 'manos';

/** Which maps these models use: the low preset saves memory. */
export function entityMaps(gfx: GraphicsSettings): ModelMaps {
  return gfx.preset === 'low' ? 'lo' : 'hi';
}

/** Merges groups of a model. */
export function mergeGroups(doc: GlbDoc, groups: readonly string[]): VertexData {
  const prims = groups.flatMap((g) => doc.meshes.get(g)?.prims ?? []);
  const nv = prims.reduce((n, p) => n + p.positions.length / 3, 0);
  const d = new VertexData();
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const idx = new Uint32Array(prims.reduce((n, p) => n + p.indices.length, 0));
  let v = 0;
  let i = 0;
  for (const p of prims) {
    pos.set(p.positions, v * 3);
    nor.set(p.normals, v * 3);
    uv.set(p.uvs, v * 2);
    for (let j = 0; j < p.indices.length; j++) idx[i + j] = (p.indices[j] as number) + v;
    v += p.positions.length / 3;
    i += p.indices.length;
  }
  d.positions = pos;
  d.normals = nor;
  d.uvs = uv;
  d.indices = idx;
  return d;
}

export class EntityModels {
  private readonly maps: ModelMaps;

  constructor(private readonly assets: AssetManager, private readonly gfx: GraphicsSettings) {
    this.maps = entityMaps(gfx);
  }

  has(file: EntityModelId, groups: readonly string[]): boolean {
    const doc = useCheapMaterials(this.gfx) ? null : this.assets.model(file, this.maps);
    return !!doc && groups.every((g) => doc.meshes.has(g));
  }

  geometry(file: EntityModelId, groups: readonly string[]): VertexData | null {
    const doc = this.assets.model(file, this.maps);
    return doc && mergeGroups(doc, groups);
  }

  material(file: EntityModelId): Material {
    const key = `ent:baked:${this.maps}:${file}`;
    const hit = this.assets.getMaterial(key);
    if (hit) return hit;
    const t = (k: 'color' | 'normal' | 'orm') => this.assets.modelTexture(file, k, this.maps);
    const m = this.assets.material(key, { color: '#ffffff', roughness: 1, metallic: 1, texture: t('color'), bump: t('normal'), orm: t('orm') });
    if (m instanceof PBRMaterial) m.invertNormalMapX = true; // the geometry is a mirror image of the glTF one
    return m;
  }
}
