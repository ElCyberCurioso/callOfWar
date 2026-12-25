/**
 * Procedural map props: dispatch by MapProp.kind and map-wide batching.
 *
 * buildProps() accumulates every prop of a map into ~10 shared vertex-coloured material batches
 * plus one batch per emissive colour and one sign-atlas mesh, so a whole map's props cost roughly
 * 10–16 draw calls regardless of how many props it has. Unknown kinds use a generic fallback.
 */
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { MapProp } from '@zf/shared/types/map';
import type { AssetManager } from '../../engine/assets';
import { hexColor } from '../../engine/assets';
import type { GraphicsSettings } from '../../engine/graphicsSettings';
import { drawSignText, makeCanvas } from '../../engine/proceduralTextures';
import { GeoBatch, tr } from '../geo';
import { PropCtx, SHADOW_CASTING_MATS, getEmissiveMaterial, getPropMaterial, type PropGenerator, type PropMat, type SignRequest, type SurfaceAttach, type WaterRequest } from './common';
import * as ind from './industrial';
import { runAll, type Steps } from '../../core/slices';
import * as st from './structures';
import * as inn from './interior';

export { PropCtx } from './common';
export type { PropGenerator, PropMat, WaterRequest } from './common';

/** Registry of generators by MapProp.kind. Integrators may add their own kinds at runtime. */
export const PROP_GENERATORS: Record<string, PropGenerator> = {
  lamp: st.lamp,
  pipe: ind.pipe,
  antenna: st.antenna,
  satellite_dish: st.satelliteDish,
  vehicle: ind.vehicle,
  car: ind.vehicle,
  train_car: ind.trainCar,
  crate: st.crate,
  barrel: st.barrel,
  sign: st.sign,
  console: inn.consoleProp,
  tank: ind.tank,
  railing: st.railing,
  fence: st.fence,
  light_strip: st.lightStrip,
  vent: ind.vent,
  tree_dead: st.treeDead,
  helipad_marking: st.helipadMarking,
  cable: ind.cable,
  forklift: ind.forklift,
  crane: ind.crane,
  furnace: ind.furnace,
  container_detail: ind.containerDetail,
  desk: inn.desk,
  monitor: inn.monitor,
  server_rack: inn.serverRack,
  generator: ind.generator,
  water_surface: st.waterSurface,
};

export function normalizePropKind(kind: string): string {
  return kind.trim().toLowerCase().replace(/[-\s]+/g, '_');
}

export interface BuiltProps {
  meshes: Mesh[];
  /** Emissive meshes (register in the glow layer). */
  glowMeshes: Mesh[];
  /** Opaque batches to merge into the map's shadow-caster proxy. */
  casterBatches: GeoBatch[];
  /** Alpha-tested meshes that must cast their own (textured) shadows. */
  alphaTestMeshes: Mesh[];
  water: WaterRequest[];
  /** Kinds that used the generic fallback (diagnostics). */
  unknownKinds: string[];
}

/** Builds all props of a map into merged meshes parented to `parent`. */
export function buildProps(
  scene: Scene,
  props: readonly MapProp[],
  assets: AssetManager,
  gfx: GraphicsSettings,
  scope: string,
  parent: Node | null,
  seed = 7,
  attach?: SurfaceAttach,
): BuiltProps {
  return runAll(propsSteps(scene, props, assets, gfx, scope, parent, seed, attach));
}

/** The same, a piece per step. */
export function* propsSteps(
  scene: Scene,
  props: readonly MapProp[],
  assets: AssetManager,
  gfx: GraphicsSettings,
  scope: string,
  parent: Node | null,
  seed = 7,
  attach?: SurfaceAttach,
): Steps<BuiltProps> {
  const ctx = new PropCtx(scene, assets, gfx, scope, seed);
  const unknown = new Set<string>();
  for (const p of props) {
    const kind = normalizePropKind(p.kind);
    const gen = PROP_GENERATORS[kind];
    if (!gen) unknown.add(kind);
    const m = tr(p.pos.x, p.pos.y, p.pos.z, 0, p.rotY ?? 0, 0);
    const s = p.scale ?? { x: 1, y: 1, z: 1 };
    try {
      (gen ?? inn.generic)(ctx, p, m, s);
    } catch (e) {
      console.warn(`[props] generator '${kind}' failed`, e);
    }
    yield;
  }
  return yield* finalizeSteps(ctx, parent, [...unknown], attach);
}

/** Turns an accumulated PropCtx into meshes (also used by entity/demo builders). */
export function finalizeProps(ctx: PropCtx, parent: Node | null, unknownKinds: string[] = [], attach?: SurfaceAttach): BuiltProps {
  return runAll(finalizeSteps(ctx, parent, unknownKinds, attach));
}

function* finalizeSteps(ctx: PropCtx, parent: Node | null, unknownKinds: string[], attach?: SurfaceAttach): Steps<BuiltProps> {
  const out: BuiltProps = { meshes: [], glowMeshes: [], casterBatches: [], alphaTestMeshes: [], water: ctx.water, unknownKinds };
  const { scene, assets, gfx, scope } = ctx;
  for (const [key, g] of ctx.batches) {
    yield;
    const mat = getPropMaterial(assets, scope, key as PropMat, gfx, attach);
    const mesh = g.build(`props:${key}`, scene, mat, parent, { colors: true });
    if (!mesh) continue;
    mesh.receiveShadows = key !== 'glass';
    out.meshes.push(mesh);
    if (SHADOW_CASTING_MATS.has(key as PropMat)) out.casterBatches.push(g);
    if (key === 'grate') out.alphaTestMeshes.push(mesh);
  }
  yield;
  for (const [key, g] of ctx.emissive) {
    const [hex, inten] = key.split('|') as [string, string];
    const mat = getEmissiveMaterial(assets, scope, hex, Number(inten), gfx);
    const mesh = g.build(`props:em:${hex}`, scene, mat, parent, { colors: false });
    if (!mesh) continue;
    out.meshes.push(mesh);
    out.glowMeshes.push(mesh);
  }
  if (ctx.signs.length) {
    const mesh = buildSigns(ctx, ctx.signs, parent);
    if (mesh) out.meshes.push(mesh);
  }
  return out;
}

/** Packs every sign text into one atlas texture and builds one mesh with all sign faces. */
function buildSigns(ctx: PropCtx, signs: readonly SignRequest[], parent: Node | null): Mesh | null {
  const W = 1024;
  let cellH = 128;
  // shelf packing; shrink cell height until everything fits in 1024×1024
  type Cell = { x: number; y: number; w: number; h: number };
  let cells: Cell[] = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    cells = [];
    let x = 0;
    let y = 0;
    let ok = true;
    for (const s of signs) {
      const w = Math.min(W, Math.max(cellH, Math.round((s.w / s.h) * cellH)));
      if (x + w > W) {
        x = 0;
        y += cellH;
      }
      if (y + cellH > W) {
        ok = false;
        break;
      }
      cells.push({ x, y, w, h: cellH });
      x += w;
    }
    if (ok) break;
    cellH /= 2;
  }
  const usedH = Math.min(W, (cells.reduce((a, c) => Math.max(a, c.y + c.h), 0) || cellH));
  const H = Math.pow(2, Math.ceil(Math.log2(Math.max(64, usedH))));
  const canvas = makeCanvas(W, H);
  const c2 = canvas.getContext('2d');
  if (!c2) return null;
  c2.fillStyle = '#1a1c1f';
  c2.fillRect(0, 0, W, H);
  const g = new GeoBatch(1);
  signs.forEach((s, i) => {
    const cell = cells[i];
    if (!cell) return;
    drawSignText(c2, s.text, cell.x, cell.y, cell.w, cell.h, '#1d1f22', s.color);
    const u0 = (cell.x + 1) / W;
    const u1 = (cell.x + cell.w - 1) / W;
    const vTop = 1 - (cell.y + 1) / H;
    const vBot = 1 - (cell.y + cell.h - 1) / H;
    const hw = s.w / 2;
    const hh = s.h / 2;
    const vd = new VertexData();
    vd.positions = [-hw, -hh, 0, hw, -hh, 0, hw, hh, 0, -hw, hh, 0];
    vd.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
    // viewer in front (+Z) sees local -X on their right → text runs from +X to -X
    vd.uvs = [u1, vBot, u0, vBot, u0, vTop, u1, vTop];
    vd.indices = [0, 2, 1, 0, 3, 2];
    g.add(vd, s.m, { uvMode: 'keep', uv: 1 });
  });
  const tex = new DynamicTexture(`${ctx.scope}:signs`, canvas, ctx.scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  tex.update(true);
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  ctx.assets.adoptTexture(`${ctx.scope}:signs`, tex, ctx.scope);
  const mat = ctx.assets.material(
    `${ctx.scope}:signs:${ctx.cheap ? 'c' : 'p'}`,
    { color: '#ffffff', texture: tex, roughness: 0.55, metallic: 0.1, emissive: '#ffffff', emissiveIntensity: 0.55 },
    ctx.scope,
  ) as PBRMaterial;
  // the emissive term is modulated by the atlas so only the text/frame glows
  (mat as unknown as { emissiveTexture: Texture | null }).emissiveTexture = tex;
  (mat as unknown as { emissiveColor: ReturnType<typeof hexColor> }).emissiveColor = hexColor('#ffffff', 0.55);
  const mesh = g.build('props:signs', ctx.scene, mat, parent, { colors: false });
  if (mesh) mesh.receiveShadows = true;
  return mesh;
}

/** Identity helper so callers can build props at the origin (menus, showcases). */
export const IDENTITY = Matrix.Identity();
