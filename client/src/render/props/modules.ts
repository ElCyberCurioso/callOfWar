/**
 * Modules modelled in Blender (tools/blender/props.py) that dress the collision boxes of covers, crates and ruins.
 *
 * Purely visual: a box keeps its size, its bullets and its footsteps; it is filled with copies of a module, whose faces
 * are flush with the box and whose wear goes inwards. All modules share one atlas, so they are one draw call per map.
 * Without the model (low presets, failed download) the renderer draws the plain box as before.
 */
import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import type { Material } from '@babylonjs/core/Materials/material';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { MapBox, MapDef } from '@zf/shared/types/map';
import type { AssetManager } from '../../engine/assets';
import { useCheapMaterials, type GraphicsSettings } from '../../engine/graphicsSettings';
import type { GlbDoc } from '../../engine/glb';
import { GeoBatch, tr } from '../geo';
import { vertexColor, type SurfaceAttach } from './common';

export type ModuleId = 'bloque' | 'muro' | 'barrera' | 'caja' | 'caja_mil' | 'sacos';

/** Size of each module in metres: along x, up, along z. */
export const MODULE_SIZE: Readonly<Record<ModuleId, readonly [number, number, number]>> = {
  bloque: [1.5, 1, 0.6],
  muro: [1.5, 2.2, 0.6],
  barrera: [1.5, 1, 0.6],
  caja: [1.2, 1.2, 1.2],
  caja_mil: [1.2, 1.1, 1.1],
  sacos: [1.5, 1, 0.6],
};
/** Average reflectance (linear) of the concrete in the atlas: each map tints it with its own colour. */
const CONCRETE = 0.55;
/** The caster behind a module is smaller than its box, so that recessed faces are not in its shadow. */
const CASTER_INSET = 0.05;

const COVER = /^(cover_|ruin_wall$)/;
const WOODEN = /^(cover_|crate$|pallets$|supply_stack$)/;

/** Module that dresses a box of the map, or null if it is drawn as it is. */
export function moduleOf(map: MapDef, b: MapBox): ModuleId | null {
  const tag = b.tag;
  if (!tag || b.visible === false) return null;
  const def = map.materials[b.material];
  if (!def || def.emissive || (def.alpha ?? 1) < 1) return null;
  if (def.pattern === 'wood' && WOODEN.test(tag)) return b.material === 'crate_mil' ? 'caja_mil' : 'caja';
  if (!COVER.test(tag)) return null;
  if (b.material === 'sandbag') return 'sacos';
  if (def.pattern === 'stripes') return 'barrera';
  if (def.pattern === 'concrete' && b.material !== 'planter') return b.max.y - b.min.y > 1.5 ? 'muro' : 'bloque';
  return null;
}

/** Copies of a module needed to fill `size` metres: they stretch between about 0.7 and 1.4 times. */
export function copies(size: number, base: number): number {
  const n = Math.max(1, Math.round(size / base));
  return size / (n * base) > 1.4 ? n + 1 : n;
}

/** Transforms that fill the box with the module. Copies that nobody can see (inside a thick stack) are left out. */
export function fillBox(b: MapBox, id: ModuleId): Matrix[] {
  const [L, H, W] = MODULE_SIZE[id];
  const sx = b.max.x - b.min.x;
  const sy = b.max.y - b.min.y;
  const sz = b.max.z - b.min.z;
  const quarter = sz > sx + 0.01; // the module runs along the long side
  const nx = copies(sx, quarter ? W : L);
  const ny = copies(sy, H);
  const nz = copies(sz, quarter ? L : W);
  const dx = sx / nx;
  const dy = sy / ny;
  const dz = sz / nz;
  const out: Matrix[] = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        if (i > 0 && i < nx - 1 && k > 0 && k < nz - 1 && j < ny - 1) continue;
        const x = b.min.x + dx * (i + 0.5);
        const z = b.min.z + dz * (k + 0.5);
        const half = (Math.floor(Math.abs(x * 7.3 + z * 3.1)) + i + j + k) % 2;
        const yaw = (quarter ? Math.PI / 2 : 0) + half * Math.PI;
        out.push(tr(x, b.min.y + dy * j, z, 0, yaw, 0, (quarter ? dz : dx) / L, dy / H, (quarter ? dx : dz) / W));
      }
  return out;
}

const shapes = new WeakMap<GlbDoc, Map<string, VertexData>>();

/** Geometry of a mesh of props.glb, ready for a GeoBatch (one UV set: the atlas). */
export function propShape(doc: GlbDoc, name: string): VertexData | null {
  let of = shapes.get(doc);
  if (!of) shapes.set(doc, (of = new Map()));
  const hit = of.get(name);
  if (hit) return hit;
  const p = doc.meshes.get(name)?.prims[0];
  if (!p) return null;
  const d = new VertexData();
  d.positions = p.positions;
  d.normals = p.normals;
  d.uvs = p.uvs;
  d.indices = p.indices;
  of.set(name, d);
  return d;
}

/** Atlas of the baked props, or null when this preset or this session has no model. */
export function propsModel(assets: AssetManager, gfx: GraphicsSettings): GlbDoc | null {
  return useCheapMaterials(gfx) ? null : assets.model('props');
}

export function propsMaterial(assets: AssetManager, scope: string, attach: SurfaceAttach): Material {
  const key = `${scope}:baked-props`;
  const hit = assets.getMaterial(key);
  if (hit) return hit;
  const m = assets.material(
    key,
    { color: '#ffffff', roughness: 1, metallic: 1, texture: assets.modelTexture('props', 'color'), bump: assets.modelTexture('props', 'normal'), orm: assets.modelTexture('props', 'orm'), vertexColors: true },
    scope,
  );
  if (m instanceof PBRMaterial) m.invertNormalMapX = true; // the geometry is a mirror image of the glTF one
  attach(m, null, 'none', 0.5);
  return m;
}

const WHITE = new Color4(1, 1, 1, 1);

/** Tint that takes the neutral concrete of the atlas to the colour of the map. */
export function concreteTint(albedo: string): Color4 {
  const c = vertexColor(albedo, false);
  return new Color4(c.r / CONCRETE, c.g / CONCRETE, c.b / CONCRETE, 1);
}

export interface MapModules {
  geo: GeoBatch;
  /** Simple boxes that cast the shadows of the modules. */
  casters: GeoBatch;
  /** Draws the box with its module. False: the caller has to draw it. */
  add(b: MapBox): boolean;
}

export function mapModules(map: MapDef, doc: GlbDoc): MapModules {
  const geo = new GeoBatch(1);
  const casters = new GeoBatch(1);
  return {
    geo,
    casters,
    add(b) {
      const id = moduleOf(map, b);
      const shape = id && propShape(doc, id);
      if (!shape) return false;
      const color = id === 'bloque' || id === 'muro' || id === 'barrera' ? concreteTint(map.materials[b.material]!.albedo) : WHITE;
      for (const m of fillBox(b, id)) geo.add(shape, m, { color, uvMode: 'keep', uv: 1 });
      const i = CASTER_INSET;
      casters.aabb(b.min.x + i, b.min.y, b.min.z + i, b.max.x - i, b.max.y - i, b.max.z - i);
      return true;
    },
  };
}
