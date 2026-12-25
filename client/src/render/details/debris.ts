/** Small litter gathered at the foot of walls: one merged mesh per material (stone, matte, metal). */
import type { Steps } from '../../core/slices';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { mulberry32 } from '../../engine/proceduralTextures';
import { GeoBatch, tr } from '../geo';
import { vertexColor } from '../props/common';
import { concreteTint, propShape, propsMaterial, propsModel } from '../props/modules';
import { staticMesh } from './common';
import type { DetailContext } from './index';
import { planDebris, planPiles, type DebrisPiece } from './placement';
import type { DetailTheme } from './themes';

/** Irregular flat-faceted stone (8 triangles) of radius ~0.5, half as tall as wide. */
function stone(seed: number): VertexData {
  const rng = mulberry32(seed);
  const r = (): number => 0.3 + rng() * 0.3;
  const X: [number[], number[]] = [
    [r(), (rng() - 0.5) * 0.2, (rng() - 0.5) * 0.3],
    [-r(), (rng() - 0.5) * 0.2, (rng() - 0.5) * 0.3],
  ];
  const Y: [number[], number[]] = [
    [(rng() - 0.5) * 0.3, r() * 0.7, (rng() - 0.5) * 0.3],
    [0, -0.2, 0],
  ];
  const Z: [number[], number[]] = [
    [(rng() - 0.5) * 0.3, (rng() - 0.5) * 0.2, r()],
    [(rng() - 0.5) * 0.3, (rng() - 0.5) * 0.2, -r()],
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const a of X)
    for (const b of Y)
      for (const c of Z) {
        const [ux, uy, uz] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
        const [vx, vy, vz] = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
        let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const out = nx * (a[0]! + b[0]! + c[0]!) + ny * (a[1]! + b[1]! + c[1]!) + nz * (a[2]! + b[2]! + c[2]!);
        const l = (Math.hypot(nx, ny, nz) || 1) * (out < 0 ? -1 : 1);
        nx /= l;
        ny /= l;
        nz /= l;
        const base = positions.length / 3;
        positions.push(...a, ...b, ...c);
        for (let k = 0; k < 3; k++) normals.push(nx, ny, nz);
        uvs.push(0, 0, 0.4, 0, 0, 0.4);
        // clockwise seen from outside
        if (out > 0) indices.push(base, base + 2, base + 1);
        else indices.push(base, base + 1, base + 2);
      }
  const vd = new VertexData();
  Object.assign(vd, { positions, normals, uvs, indices });
  return vd;
}

/** Longest side of each loose chunk (escombro2, 3 and 4) in metres. */
const CHUNK_SIZE = [0.3, 0.22, 0.15];
const STONES = ['#8d877c', '#6f6a62', '#a39a8a', '#57524c'];
const SAND_STONES = ['#a8906c', '#8c7452', '#bba27c'];
const WOOD = ['#8a6a45', '#6b5137', '#9c8260', '#55483a'];
const PAPER = ['#cfc9bb', '#b9ab8a', '#9c8a66', '#d8d6d0'];
const LEAF = ['#8a6a2e', '#6e5a2c', '#7a4a24', '#62663a'];
const CAN = ['#9ea3a6', '#8e3b30', '#35607c', '#4d6a44'];

export function* debrisSteps(ctx: DetailContext, theme: DetailTheme): Steps<Mesh[]> {
  const scale = ctx.gfx.preset === 'medium' ? 0.7 : 1;
  const pieces = planDebris(ctx.map, theme.debris, Math.round(theme.clusters * scale));
  const rock = new GeoBatch(1);
  const matte = new GeoBatch(1);
  const metal = new GeoBatch(1);
  const variants = [1, 2, 3, 4, 5].map(stone);
  const sandy = ctx.map.theme.weather === 'dust';
  const col = (list: string[], p: DebrisPiece, mul = 1) => vertexColor(list[Math.floor(p.seed * 997) % list.length] as string, false, mul);
  // broken concrete modelled in Blender instead of the faceted stones, and heaps of it against the walls
  const doc = propsModel(ctx.assets, ctx.gfx);
  const rubble = new GeoBatch(1);
  const chunks = doc ? (['escombro2', 'escombro3', 'escombro4'] as const).map((n) => propShape(doc, n)) : [];
  const chunk = (p: DebrisPiece): boolean => {
    const s = chunks[Math.floor(p.seed * chunks.length)];
    if (!s) return false;
    const k = p.size / CHUNK_SIZE[Math.floor(p.seed * chunks.length)]!;
    rubble.add(s, tr(p.x, p.y + p.size * 0.16, p.z, 0, p.yaw, 0, k, k, k), { color: concreteTint((sandy ? SAND_STONES : STONES)[Math.floor(p.seed * 997) % 3] as string), uvMode: 'keep', uv: 1 });
    return true;
  };
  if (doc)
    for (const p of planPiles(ctx.map, theme.piles)) {
      const s = propShape(doc, p.seed < 0.5 ? 'monton1' : 'monton2');
      const k = 0.85 + ((p.seed * 7) % 1) * 0.25;
      if (s) rubble.add(s, tr(p.x, p.y, p.z, 0, p.yaw, 0, k, k, k), { color: concreteTint(sandy ? '#a8987c' : '#8f8a80'), uvMode: 'keep', uv: 1 });
    }
  for (const p of pieces) {
    const { x, y, z, yaw, size, seed } = p;
    const at = (h: number, rx = 0, rz = 0): Matrix => tr(x, y + h, z, rx, yaw, rz);
    switch (p.kind) {
      case 'rock':
        if (chunk(p)) break;
        rock.add(variants[Math.floor(seed * variants.length)] as VertexData, tr(x, y + size * 0.1, z, 0, yaw, 0, size, size * 0.85, size), { color: col(sandy ? SAND_STONES : STONES, p), uvMode: 'keep' });
        break;
      case 'brick':
        rock.box(at(0.032, (seed - 0.5) * 0.12, (seed - 0.5) * 0.2), 0.11 + seed * 0.11, 0.062, 0.105, { color: vertexColor(seed < 0.3 ? '#8a8378' : '#8c4a34', false, 0.85 + seed * 0.3) });
        break;
      case 'plank':
        // along local z: yaw is the wall direction
        matte.box(at(0.014 + seed * 0.03, (seed - 0.5) * (0.07 / size)), 0.07 + seed * 0.05, 0.024, size, { color: col(WOOD, p) });
        break;
      case 'paper':
        matte.box(at(0.006 + seed * 0.012, (seed - 0.5) * 0.08, (0.5 - seed) * 0.1), 0.2, 0.003, 0.28 * (0.6 + seed * 0.4), { color: col(PAPER, p) });
        break;
      case 'leaf':
        for (let i = 0; i < 5; i++) {
          const a = seed * 40 + i * 2.4;
          matte.disc(tr(x + Math.cos(a) * 0.03 * i * 0.5, y + 0.008 + i * 0.003, z + Math.sin(a) * 0.03 * i * 0.5, Math.PI / 2 + Math.sin(a) * 0.3, a, 0, 1, 0.55, 1), 0.028 + seed * 0.018, 5, {
            color: col(LEAF, p, 0.85 + i * 0.07),
          });
        }
        break;
      case 'can':
        metal.cylZ(at(0.033), 0.066, 0.066, 0.115, 8, { color: col(CAN, p) });
        break;
      case 'casing':
        for (let i = 0; i < 4; i++) {
          const a = seed * 31 + i * 1.9;
          metal.cylZ(tr(x + Math.cos(a) * 0.02 * i, y + 0.006, z + Math.sin(a) * 0.02 * i, 0, a, 0), 0.011, 0.011, 0.045, 5, { color: vertexColor('#b08a3a', false) });
        }
        break;
      case 'cable':
        for (let i = 0; i < 2 + Math.floor(seed * 2); i++)
          metal.torus(tr(x + (i * 0.02 - 0.02) * (seed * 2 - 1), y + 0.014 + i * 0.022, z + i * 0.012, (seed - 0.5) * 0.06 * i, yaw, 0), size - i * 0.03, 0.022, 10, {
            color: vertexColor(seed < 0.5 ? '#26272a' : '#8a5a20', false),
          });
        break;
      case 'scrap':
        metal.box(at(0.008 + seed * 0.015, (seed - 0.5) * 0.25, (0.5 - seed) * 0.2), size, 0.006 + seed * 0.012, size * (0.25 + seed * 0.5), { color: vertexColor(seed < 0.6 ? '#6a4532' : '#6c7276', false, 0.8 + seed * 0.4) });
        break;
    }
  }
  yield;
  const meshes: Mesh[] = [];
  if (!rubble.isEmpty()) {
    const mesh = rubble.build('detail:rubble', ctx.scene, propsMaterial(ctx.assets, ctx.scope, ctx.attach), ctx.root, { colors: true });
    if (mesh) meshes.push(staticMesh(ctx, mesh));
  }
  const batches = [
    ['stone', rock, 'concrete', 0.95, 0],
    ['matte', matte, 'noise', 0.85, 0],
    ['metal', metal, 'metal', 0.55, 0.45],
  ] as const;
  for (const [name, geo, pattern, roughness, metallic] of batches) {
    if (geo.isEmpty()) continue;
    yield;
    const mat = ctx.assets.material(`${ctx.scope}:detail:${name}`, { color: '#ffffff', roughness, metallic, pattern, tile: 1, normalStrength: 0.5, vertexColors: true, backFaceCulling: name !== 'matte' }, ctx.scope);
    yield;
    ctx.attach(mat, null, 'none', 0.7);
    const mesh = geo.build(`detail:${name}`, ctx.scene, mat, ctx.root, { colors: true });
    if (mesh) meshes.push(staticMesh(ctx, mesh));
  }
  return meshes;
}
