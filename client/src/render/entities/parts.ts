/**
 * Thin-instanced part pools for entity visuals.
 *
 * Every entity model is a "template" (built once, lazily) made of a few parts, one per material:
 *  - solid parts  : one shared PBR material with baked vertex colours; parts
 *                   marked "tinted" get the relation colour baked in (one pool per colour key)
 *  - glow parts   : emissive material per colour key (ally / enemy / neutral) or fixed colour —
 *                   the GlowLayer reads the material colour, not the instance colour, so glow pools
 *                   are split per colour
 *  - fx parts     : translucent materials (hologram, dome, ring, beam, rotor blur) per colour key;
 *                   the instance alpha drives fades / flicker
 * Each part is ONE mesh with thin instances: N entities of a kind cost one draw call per part.
 * Per frame: begin() → draw(...) for every entity → end() (uploads only the used instances).
 */
import { Color4 } from '@babylonjs/core/Maths/math.color';
import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { GeoBatch, type PartOpts } from '../geo';
import type { EntityModelId, EntityModels } from './baked';
import { vertexColor, type PropMat } from '../props/common';

export type ColorKey = 'ally' | 'enemy' | 'neutral';
export type FxMat = 'holo' | 'dome' | 'ring' | 'beam' | 'rotor';

/** Gamma-space hex colours of each colour key. */
export const KEY_HEX: Readonly<Record<ColorKey, string>> = {
  ally: '#38c8ff',
  enemy: '#ff3b30',
  neutral: '#ffb020',
};

export class PartPool {
  readonly mesh: Mesh;
  private mats: Float32Array;
  private cols: Float32Array;
  private n = 0;
  private cap: number;

  constructor(scene: Scene, name: string, geo: GeoBatch | VertexData, material: Material, colors: boolean, initial = 8) {
    let mesh: Mesh | null;
    if (geo instanceof GeoBatch) mesh = geo.build(name, scene, material, null, { colors });
    else {
      mesh = new Mesh(name, scene);
      geo.applyToMesh(mesh);
      mesh.material = material;
      mesh.receiveShadows = true;
    }
    if (!mesh) throw new Error(`empty part ${name}`);
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    this.cap = initial;
    this.mats = new Float32Array(initial * 16);
    this.cols = new Float32Array(initial * 4).fill(1);
    mesh.thinInstanceSetBuffer('matrix', this.mats, 16, false);
    mesh.thinInstanceSetBuffer('color', this.cols, 4, false);
    mesh.thinInstanceCount = 1;
    mesh.isVisible = false;
    this.mesh = mesh;
  }

  get count(): number {
    return this.n;
  }

  begin(): void {
    this.n = 0;
  }

  push(m: Matrix, r: number, g: number, b: number, a: number): void {
    if (this.n >= this.cap) this.grow();
    m.copyToArray(this.mats, this.n * 16);
    const o = this.n * 4;
    this.cols[o] = r;
    this.cols[o + 1] = g;
    this.cols[o + 2] = b;
    this.cols[o + 3] = a;
    this.n++;
  }

  end(): void {
    const mesh = this.mesh;
    // an empty pool is hidden but keeps a count of 1: at 0 Babylon stops treating the mesh as instanced and any
    // readiness check then compiles a broken non-instanced shader ('instanceColor' undeclared)
    mesh.thinInstanceCount = Math.max(1, this.n);
    if (this.n > 0) {
      mesh.thinInstanceBufferUpdated('matrix');
      mesh.thinInstanceBufferUpdated('color');
    }
    mesh.isVisible = this.n > 0;
  }

  private grow(): void {
    const cap = this.cap * 2;
    const mats = new Float32Array(cap * 16);
    mats.set(this.mats);
    const cols = new Float32Array(cap * 4).fill(1);
    cols.set(this.cols);
    this.mats = mats;
    this.cols = cols;
    this.cap = cap;
    this.mesh.thinInstanceSetBuffer('matrix', this.mats, 16, false);
    this.mesh.thinInstanceSetBuffer('color', this.cols, 4, false);
  }

  dispose(): void {
    this.mesh.dispose(false, false);
  }
}

/**
 * Entity solid parts share ONE PBR material (dielectric 'paint'); metal/dark/rubber parts differ by
 * vertex colour only — keeps a showcase of every kind under ~70 draw calls. The 'metal' bucket is
 * kept in the code path (set METAL_BUCKET) should a metallic look ever be worth the extra pools.
 */
export type Bucket = 'paint' | 'metal';
const METAL_BUCKET = false;
function bucketOf(m: PropMat): Bucket {
  return METAL_BUCKET && (m === 'metal' || m === 'chrome') ? 'metal' : 'paint';
}

/** Geometry collector handed to template builders. */
export class TplCtx {
  readonly solid = new Map<Bucket, GeoBatch>();
  readonly tinted = new Map<Bucket, GeoBatch>();
  readonly glowRel = new GeoBatch(1);
  readonly glowFix = new Map<string, GeoBatch>();
  readonly fx = new Map<FxMat, GeoBatch>();
  /** Geometry of the Blender models, by file. */
  readonly baked = new Map<EntityModelId, string[]>();
  private readonly white: PartOpts;

  constructor(readonly cheap: boolean, private readonly models: EntityModels | null = null) {
    this.white = { color: new Color4(1, 1, 1, 1) };
  }

  /**
   * Takes the solid parts from groups of a Blender model. False when it is not loaded: the caller then builds them.
   * The builder still adds whatever glows or carries the colour of the team.
   */
  m(file: EntityModelId, ...groups: string[]): boolean {
    if (!this.models?.has(file, groups)) return false;
    this.baked.set(file, [...(this.baked.get(file) ?? []), ...groups]);
    return true;
  }
  /** Solid batch (vertex colours baked: pass ctx.c(hex)). Materials collapse into paint / metal. */
  b(m: PropMat): GeoBatch {
    const k = bucketOf(m);
    let g = this.solid.get(k);
    if (!g) this.solid.set(k, (g = new GeoBatch(1)));
    return g;
  }
  /** Relation-tinted batch (use ctx.w): baked per colour key. */
  t(m: PropMat): GeoBatch {
    const k = bucketOf(m);
    let g = this.tinted.get(k);
    if (!g) this.tinted.set(k, (g = new GeoBatch(1)));
    return g;
  }
  /** Emissive in the relation colour. */
  g(): GeoBatch {
    return this.glowRel;
  }
  /** Emissive in a fixed colour. */
  gf(hex: string): GeoBatch {
    let g = this.glowFix.get(hex);
    if (!g) this.glowFix.set(hex, (g = new GeoBatch(1)));
    return g;
  }
  /** Translucent fx batch (UVs kept: pass ctx.k). */
  f(kind: FxMat): GeoBatch {
    let g = this.fx.get(kind);
    if (!g) this.fx.set(kind, (g = new GeoBatch(1)));
    return g;
  }
  c(hex: string, mul = 1): PartOpts {
    return { color: vertexColor(hex, this.cheap, mul) };
  }
  get w(): PartOpts {
    return this.white;
  }
  /** Keep the generator's own UVs (fx textures). */
  readonly k: PartOpts = { uvMode: 'keep' };
}

export type TemplateBuilder = (t: TplCtx) => void;

export interface PartMaterials {
  prop(m: PropMat): Material;
  emissive(hex: string): Material;
  fx(kind: FxMat, key: ColorKey): Material;
  baked: EntityModels | null;
  /** Relation colour in vertex-colour space (baked into tinted parts). */
  keyColor(key: ColorKey): Color4;
  /** Called for every new pool mesh (shadow / glow registration). */
  register(mesh: Mesh, role: 'solid' | 'glow' | 'fx'): void;
}

const BUCKETS: readonly Bucket[] = ['paint', 'metal'];
const KEYS: readonly ColorKey[] = ['ally', 'enemy', 'neutral'];

export class Template {
  /** [bucket][key] solid pools (key index 3 = untinted shared pool). */
  private readonly solid: Array<Array<PartPool | null>> = [
    [null, null, null, null],
    [null, null, null, null],
  ];
  private readonly hasSolid: boolean[];
  private readonly hasTint: boolean[];
  private readonly bakedPools: PartPool[] = [];
  private readonly glowFix: PartPool[] = [];
  private readonly glowPools: Array<PartPool | null> = [null, null, null];
  private readonly fxPools = new Map<string, PartPool>();
  private readonly all: PartPool[] = [];
  private readonly fxKinds: FxMat[];

  constructor(
    private readonly scene: Scene,
    readonly id: string,
    private readonly ctx: TplCtx,
    private readonly mats: PartMaterials,
  ) {
    this.hasTint = BUCKETS.map((b) => !(ctx.tinted.get(b)?.isEmpty() ?? true));
    this.hasSolid = BUCKETS.map((b, i) => (this.hasTint[i] as boolean) || !(ctx.solid.get(b)?.isEmpty() ?? true));
    for (const [file, groups] of ctx.baked) {
      const geo = mats.baked?.geometry(file, groups);
      if (geo) this.bakedPools.push(this.pool(`${id}:m:${file}`, geo, mats.baked!.material(file), false, 'solid'));
    }
    for (const [hex, g] of ctx.glowFix) if (!g.isEmpty()) this.glowFix.push(this.pool(`${id}:gf:${hex}`, g, mats.emissive(hex), false, 'glow'));
    this.fxKinds = [...ctx.fx.keys()];
  }

  private pool(name: string, g: GeoBatch | VertexData, mat: Material, colors: boolean, role: 'solid' | 'glow' | 'fx'): PartPool {
    const p = new PartPool(this.scene, `ent:${name}`, g, mat, colors);
    this.all.push(p);
    this.mats.register(p.mesh, role);
    return p;
  }

  /** Solid pool of a bucket; tinted geometry is baked with the key colour (key 3 = untinted). */
  private solidPool(bi: number, ki: number): PartPool {
    const row = this.solid[bi] as Array<PartPool | null>;
    let p = row[ki];
    if (p) return p;
    const b = BUCKETS[bi] as Bucket;
    const geo = new GeoBatch(1);
    const s = this.ctx.solid.get(b);
    if (s) geo.append(s);
    const t = this.ctx.tinted.get(b);
    if (t && ki < 3) {
      const start = geo.col.length;
      geo.append(t);
      const c = this.mats.keyColor(KEYS[ki] as ColorKey);
      for (let i = start; i < geo.col.length; i += 4) {
        geo.col[i] = (geo.col[i] as number) * c.r;
        geo.col[i + 1] = (geo.col[i + 1] as number) * c.g;
        geo.col[i + 2] = (geo.col[i + 2] as number) * c.b;
      }
    }
    p = row[ki] = this.pool(`${this.id}:${b}:${ki}`, geo, this.mats.prop(b), true, 'solid');
    return p;
  }

  private glowPool(ki: number): PartPool | null {
    if (this.ctx.glowRel.isEmpty()) return null;
    let p = this.glowPools[ki];
    if (!p) {
      const key = KEYS[ki] as ColorKey;
      p = this.glowPools[ki] = this.pool(`${this.id}:g:${key}`, this.ctx.glowRel, this.mats.emissive(KEY_HEX[key]), false, 'glow');
    }
    return p;
  }

  private fxPool(kind: FxMat, key: ColorKey): PartPool | null {
    const g = this.ctx.fx.get(kind);
    if (!g || g.isEmpty()) return null;
    const k = `${kind}:${key}`;
    let p = this.fxPools.get(k);
    if (!p) {
      p = this.pool(`${this.id}:fx:${k}`, g, this.mats.fx(kind, key), false, 'fx');
      this.fxPools.set(k, p);
    }
    return p;
  }

  /**
   * Draws one instance. `glow` false hides emissive parts (blink off); `alpha` scales fx parts;
   * `dim` (0..1) darkens the solid parts (damage look).
   */
  draw(m: Matrix, key: ColorKey, glow = true, alpha = 1, dim = 1): void {
    const ki = key === 'ally' ? 0 : key === 'enemy' ? 1 : 2;
    for (let bi = 0; bi < 2; bi++) if (this.hasSolid[bi]) this.solidPool(bi, this.hasTint[bi] ? ki : 3).push(m, dim, dim, dim, 1);
    for (let i = 0; i < this.bakedPools.length; i++) (this.bakedPools[i] as PartPool).push(m, dim, dim, dim, 1);
    if (glow) {
      for (const p of this.glowFix) p.push(m, 1, 1, 1, 1);
      this.glowPool(ki)?.push(m, 1, 1, 1, 1);
    }
    if (alpha > 0.002) for (let i = 0; i < this.fxKinds.length; i++) this.fxPool(this.fxKinds[i] as FxMat, key)?.push(m, 1, 1, 1, alpha);
  }

  begin(): void {
    for (const p of this.all) p.begin();
  }

  end(): void {
    for (const p of this.all) p.end();
  }

  get drawCalls(): number {
    let n = 0;
    for (const p of this.all) if (p.count > 0) n++;
    return n;
  }

  dispose(): void {
    for (const p of this.all) p.dispose();
    this.all.length = 0;
  }
}
