/**
 * The throwable in the left hand of the first person view, from tools/blender/equipo.py: the body in one mesh, and the
 * ring and the safety lever apart, because they come off. Null while the model is not loaded (or on the presets that do
 * not use it): the viewmodel then keeps its simple grenade.
 */
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { AssetManager } from '../../engine/assets';
import type { GlbDoc } from '../../engine/glb';
import { clamp01, easeOutQuad, smoothstep } from '../../animation/easing';
import { EntityModels, entityMaps, mergeGroups } from '../entities/baked';

const PI = Math.PI;

/** A group of the model and where it goes in the folded device: position, turn about Y and pitch. */
type Part = readonly [group: string, x: number, y: number, z: number, yaw?: number, pitch?: number];

interface Kit {
  parts: readonly Part[];
  scale: number;
  /** Safety lever and height of the fuze, on those that have one. */
  lever?: readonly [string, number];
  /** Flat ones lean on the palm instead of standing in the fist. */
  flat?: boolean;
}

const at0 = (group: string): Part => [group, 0, 0, 0];
const around = (group: string, n: number, a0: number, r: number, y: number, pitch: number): Part[] =>
  Array.from({ length: n }, (_, i) => {
    const a = a0 + (i / n) * PI * 2;
    return [group, Math.sin(a) * r, y, Math.cos(a) * r, a, pitch] as const;
  });

const KITS: Readonly<Record<string, Kit>> = {
  frag: { parts: [at0('frag')], scale: 0.8, lever: ['palanca', 0.0455] },
  stun: { parts: [at0('stun')], scale: 0.78, lever: ['palanca', 0.0505] },
  sticky: { parts: [at0('sticky')], scale: 0.8 },
  smoke: { parts: [at0('smoke')], scale: 0.74, lever: ['palanca_bote', 0.08] },
  incendiary: { parts: [at0('incendiary')], scale: 0.74, lever: ['palanca_bote', 0.085] },
  flash: { parts: [at0('flash')], scale: 0.78, lever: ['palanca_bote', 0.074] },
  emp: { parts: [at0('emp')], scale: 0.74, lever: ['palanca_bote', 0.079] },
  decoy: { parts: [at0('decoy'), at0('decoy_cono'), ...around('decoy_pata', 3, PI / 6, 0.0355, -0.06, 0)], scale: 0.76 },
  motion_sensor: {
    parts: [at0('motion_sensor'), ['sensor_mastil', 0, -0.115, 0], ['sensor_aro', 0, 0.095, 0], ['sensor_cabeza', 0, 0.165, 0], ...around('sensor_pata', 3, PI / 3, 0.0475, 0.013, -1.4)],
    scale: 0.66,
  },
  prox_mine: { parts: [at0('prox_mine'), at0('mina_cabeza'), ...around('mina_pata', 4, 0, 0.129, -0.023, -1.45)], scale: 0.6, flat: true },
  remote_charge: { parts: [at0('remote_charge')], scale: 0.68, flat: true },
};

export class HeldGrenade {
  private constructor(
    readonly kind: string,
    private readonly root: TransformNode,
    private readonly body: Mesh,
    private readonly lever: Mesh | null,
    private readonly ring: Mesh | null,
    private readonly fuze: number,
  ) {
    this.setEnabled(false);
  }

  /** What is shown for an equipment id; the fragmentation grenade when it is not known. */
  static kindOf(id: string | undefined): string {
    return id !== undefined && id in KITS ? id : 'frag';
  }

  static create(assets: AssetManager, scene: Scene, hand: TransformNode, layerMask: number, kind: string): HeldGrenade | null {
    const kit = KITS[kind] as Kit;
    const models = new EntityModels(assets, assets.graphics);
    const groups = [...kit.parts.map((p) => p[0]), ...(kit.lever ? [kit.lever[0], 'anilla'] : [])];
    if (!models.has('equipo', groups)) return null;
    const doc = assets.model('equipo', entityMaps(assets.graphics)) as GlbDoc;
    const root = new TransformNode(`viewmodel:held:${kind}`, scene);
    root.parent = hand;
    root.scaling.setAll(kit.scale);
    if (kit.flat) {
      root.position.set(0.05, -0.1, 0.01);
      root.rotation.set(0, 0, -PI / 2);
    } else {
      // the fuze comes out by the thumb and the lever lies under the fingertips
      root.position.set(0.036, -0.092, 0.004);
      root.rotation.set(PI / 2, 0, 0);
    }
    const mesh = (name: string, d: VertexData): Mesh => {
      const m = new Mesh(`viewmodel:held:${kind}:${name}`, scene);
      d.applyToMesh(m);
      m.parent = root;
      m.material = models.material('equipo');
      m.layerMask = layerMask;
      m.alwaysSelectAsActiveMesh = true;
      return m;
    };
    const parts = kit.parts.map(([group, x, y, z, yaw = 0, pitch = 0]) => {
      const m = Matrix.RotationX(pitch).multiply(Matrix.RotationY(yaw)).multiply(Matrix.Translation(x, y, z));
      return mergeGroups(doc, [group]).transform(m);
    });
    const first = parts[0] as VertexData;
    if (parts.length > 1) first.merge(parts.slice(1));
    const body = mesh('body', first);
    const lever = kit.lever ? mesh('lever', mergeGroups(doc, [kit.lever[0]])) : null;
    const ring = kit.lever ? mesh('ring', mergeGroups(doc, ['anilla'])) : null;
    return new HeldGrenade(kind, root, body, lever, ring, kit.lever?.[1] ?? 0);
  }

  get visible(): boolean {
    return this.root.isEnabled();
  }

  get drawCalls(): number {
    return this.visible ? 1 + (this.lever ? 1 : 0) + (this.ring?.isEnabled() ? 1 : 0) : 0;
  }

  setEnabled(on: boolean): void {
    this.root.setEnabled(on);
  }

  /** Poses it at `g` (0..1) of the throw, which lets go at 0.42 and lasts `sec` seconds. */
  pose(g: number, sec: number): void {
    const on = g > 0.06 && g < 0.42;
    if (on !== this.visible) this.setEnabled(on);
    if (!on) return;
    if (this.lever) {
      // the hand opens: the lever starts to turn on the fuze
      this.lever.position.set(0, this.fuze, 0);
      this.lever.rotation.z = 0.5 * smoothstep(0.37, 0.42, g);
    }
    if (this.ring) {
      // pulled out along its pin; then it drops
      const k = easeOutQuad(clamp01((g - 0.15) / 0.07));
      const t = Math.max(0, g - 0.2) * sec;
      const gone = t > 0.13;
      if (this.ring.isEnabled(false) === gone) this.ring.setEnabled(!gone);
      this.ring.position.set(0, this.fuze - 9 * t * t, 0.075 * k + 0.9 * t);
      this.ring.rotation.set(t * 16, 0, 1.2 * k + t * 10);
    }
  }

  dispose(): void {
    this.body.dispose(false, false);
    this.lever?.dispose(false, false);
    this.ring?.dispose(false, false);
    this.root.dispose();
  }
}
