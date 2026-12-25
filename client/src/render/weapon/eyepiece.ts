/**
 * Rear lens of a magnified optic in first person.
 *
 * Away from the eye it is a coated, dark glass. When it comes up to the eye a disc that only writes depth, drawn before
 * anything else, takes the inside of the tube out of the picture: what is left in the lens is the world behind, which
 * the camera is already showing magnified. A dark ring closes in from the side the eye drifts to, as in a real scope.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Material } from '@babylonjs/core/Materials/material';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AssetManager } from '../../engine/assets';

function maskMaterial(assets: AssetManager): Material {
  const key = 'wpn:lens-mask';
  const hit = assets.getMaterial(key);
  if (hit) return hit;
  const m = new StandardMaterial(key, assets.scene);
  m.disableLighting = true;
  m.backFaceCulling = false;
  // depth only, ahead of every opaque part of the weapon
  m.needDepthPrePass = true;
  m.disableColorWrite = true;
  return assets.adoptMaterial(key, m);
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Eyepiece {
  readonly meshes: readonly Mesh[];
  private readonly veil: Mesh;
  /** Its offset is what moves the shadow: only one weapon is held at a time. */
  private readonly shade: Texture;

  constructor(scene: Scene, assets: AssetManager, name: string, parent: TransformNode, at: { x: number; y: number; z: number }, private readonly r: number, private readonly glass: readonly Mesh[], layerMask?: number) {
    this.shade = assets.sprite('lensRing', 256) as Texture;
    const black = (key: string, tex: Texture | null): Material => assets.effectMaterial(key, tex, Color3.Black(), { additive: false, alpha: 1 });
    const mats = [maskMaterial(assets), black('wpn:lens-veil', null), black('wpn:lens-ring', this.shade)];
    const discs = ['mask', 'veil', 'ring'].map((k, i) => {
      const m = CreateDisc(`${name}:lens:${k}`, { radius: r, tessellation: 48 }, scene);
      m.material = mats[i] as Material;
      m.parent = parent;
      m.position.set(at.x, at.y, at.z - i * 0.0002);
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      m.metadata = { layer: 'lens', group: 'static' };
      m.alphaIndex = i;
      if (layerMask !== undefined) m.layerMask = layerMask;
      m.setEnabled(false);
      return m;
    });
    [, this.veil] = discs as [Mesh, Mesh, Mesh];
    this.meshes = discs;
  }

  /** `x`, `y`: how far the eye is from the axis of the tube, at the lens (m). */
  update(ads: number, x: number, y: number): void {
    const open = ads > 0.22;
    for (const m of this.meshes) if (m.isEnabled(false) !== open) m.setEnabled(open);
    const clear = smooth(0.25, 0.7, ads);
    for (const g of this.glass) g.visibility = 1 - clear;
    if (!open) return;
    this.veil.visibility = 1 - clear;
    // the shadow opens up to the rim, and leans to the side the eye drifts from
    const s = 1.7 - 0.7 * clear;
    const k = clear / this.r;
    const lim = (v: number): number => Math.max(-0.45, Math.min(0.45, v));
    this.shade.uScale = this.shade.vScale = s;
    this.shade.uOffset = (1 - s) / 2 + lim(x * k);
    this.shade.vOffset = (1 - s) / 2 + lim(y * k);
  }
}
