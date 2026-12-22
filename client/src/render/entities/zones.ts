/**
 * Objective visuals: capture zones (domination / hardpoint) and bomb sites.
 *
 * Each zone = ground ring (exact radius) + low light curtain on the perimeter + capture-progress
 * fill disc + soft vertical beam at the centre + ground letter. Colours: neutral off-white, ally
 * cyan, enemy red; contested zones pulse amber. Bomb sites are static amber rings with a letter.
 * ~5 draw calls per visible zone; nothing is allocated per frame.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { Scene } from '@babylonjs/core/scene';
import type { ZoneState } from '@zf/shared/types/game';
import type { ObjectivePoint } from '@zf/shared/types/map';
import type { GraphicsSettings } from '../../engine/graphicsSettings';

const HEX = {
  neutral: '#e6e0d0',
  ally: '#38c8ff',
  enemy: '#ff3b30',
  contested: '#ffb020',
  site: '#ffb020',
} as const;

const CURTAIN_H = 1.7;
const BEAM_H = 32;

function color3(hex: string): Color3 {
  return Color3.FromHexString(hex);
}

/** Vertical alpha gradient (opaque at v=0, transparent at v=1). */
function makeGradient(scene: Scene, name: string): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 4, height: 128 }, scene, false);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  // canvas top = v 1 (invertY) → transparent at the top
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  g.addColorStop(0.9, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.clearRect(0, 0, 4, 128);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = 1;
  tex.wrapV = 0;
  return tex;
}

function annulus(name: string, scene: Scene, rIn: number, rOut: number, segs = 72): Mesh {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const s = Math.sin(a),
      c = Math.cos(a);
    pos.push(s * rIn, 0, c * rIn, s * rOut, 0, c * rOut);
    nrm.push(0, 1, 0, 0, 1, 0);
    uv.push(i / segs, 0, i / segs, 1);
    if (i < segs) {
      const b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = nrm;
  vd.uvs = uv;
  vd.indices = idx;
  const m = new Mesh(name, scene);
  vd.applyToMesh(m, false);
  return m;
}

function fxMat(scene: Scene, name: string, additive: boolean, tex: DynamicTexture | null): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = Color3.White();
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  m.alphaMode = additive ? 1 : 2;
  m.alpha = 0.99;
  if (tex) {
    m.opacityTexture = tex;
  }
  return m;
}

function letterTexture(scene: Scene, name: string, text: string): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 128, height: 128 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${text.length > 1 ? 64 : 96}px "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 70);
  tex.update(true);
  tex.hasAlpha = true;
  return tex;
}

function zoneLetter(id: string): string {
  if (id.length <= 2) return id.toUpperCase();
  const m = /([A-Za-z0-9])$/.exec(id);
  return m ? (m[1] as string).toUpperCase() : '';
}

interface ZoneRt {
  id: string;
  root: TransformNode;
  ring: Mesh;
  curtain: Mesh;
  fill: Mesh;
  beam: Mesh;
  label: Mesh | null;
  ringMat: StandardMaterial;
  curtainMat: StandardMaterial;
  fillMat: StandardMaterial;
  beamMat: StandardMaterial;
  labelMat: StandardMaterial | null;
  labelTex: DynamicTexture | null;
  radius: number;
  seen: number;
  fade: number;
}

export class ZoneVisuals {
  private readonly zones = new Map<string, ZoneRt>();
  private readonly list: ZoneRt[] = [];
  private readonly sites: ZoneRt[] = [];
  private readonly grad: DynamicTexture;
  private readonly cNeutral = color3(HEX.neutral);
  private readonly cAlly = color3(HEX.ally);
  private readonly cEnemy = color3(HEX.enemy);
  private readonly cCont = color3(HEX.contested);
  private readonly cSite = color3(HEX.site);
  private readonly tmp = new Color3();
  private frame = 0;
  private time = 0;
  private disposed = false;

  constructor(
    readonly scene: Scene,
    private gfx: GraphicsSettings,
  ) {
    this.grad = makeGradient(scene, 'zone:grad');
  }

  setGraphics(gfx: GraphicsSettings): void {
    this.gfx = gfx;
  }

  private build(id: string, radius: number, letter: string, site: boolean): ZoneRt {
    const scene = this.scene;
    const root = new TransformNode(`zone:${id}`, scene);
    const ring = annulus(`zone:${id}:ring`, scene, Math.max(0.2, radius - (site ? 0.3 : 0.22)), radius);
    const ringMat = fxMat(scene, `zone:${id}:ring`, true, null);
    ringMat.zOffset = -2;
    ring.material = ringMat;
    ring.parent = root;
    ring.position.y = 0.05;
    const curtain = CreateCylinder(`zone:${id}:curtain`, { diameter: radius * 2, height: site ? CURTAIN_H * 0.6 : CURTAIN_H, tessellation: 64, cap: Mesh.NO_CAP }, scene);
    const curtainMat = fxMat(scene, `zone:${id}:curtain`, true, this.grad);
    curtain.material = curtainMat;
    curtain.parent = root;
    curtain.position.y = ((site ? CURTAIN_H * 0.6 : CURTAIN_H) / 2) + 0.02;
    const fill = CreateDisc(`zone:${id}:fill`, { radius: 1, tessellation: 48 }, scene);
    const fillMat = fxMat(scene, `zone:${id}:fill`, false, null);
    fillMat.zOffset = -1;
    fill.material = fillMat;
    fill.parent = root;
    fill.rotation.x = Math.PI / 2;
    fill.position.y = 0.04;
    const beam = CreateCylinder(`zone:${id}:beam`, { diameter: site ? 0.5 : 0.7, height: BEAM_H, tessellation: 12, cap: Mesh.NO_CAP }, scene);
    const beamMat = fxMat(scene, `zone:${id}:beam`, true, this.grad);
    beam.material = beamMat;
    beam.parent = root;
    beam.position.y = BEAM_H / 2;
    let label: Mesh | null = null;
    let labelMat: StandardMaterial | null = null;
    let labelTex: DynamicTexture | null = null;
    if (letter) {
      labelTex = letterTexture(scene, `zone:${id}:label`, letter);
      labelMat = fxMat(scene, `zone:${id}:label`, true, labelTex);
      labelMat.zOffset = -3;
      label = CreatePlane(`zone:${id}:label`, { size: Math.min(3, radius * 0.6) }, scene);
      label.material = labelMat;
      label.parent = root;
      label.rotation.x = Math.PI / 2;
      label.position.y = 0.06;
    }
    for (const m of [ring, curtain, fill, beam, label]) {
      if (!m) continue;
      m.isPickable = false;
      m.receiveShadows = false;
    }
    return {
      id,
      root,
      ring,
      curtain,
      fill,
      beam,
      label,
      ringMat,
      curtainMat,
      fillMat,
      beamMat,
      labelMat,
      labelTex,
      radius,
      seen: 0,
      fade: 0,
    };
  }

  private destroy(z: ZoneRt): void {
    for (const m of [z.ring, z.curtain, z.fill, z.beam, z.label]) m?.dispose(false, false);
    for (const m of [z.ringMat, z.curtainMat, z.fillMat, z.beamMat, z.labelMat]) m?.dispose(false, false);
    z.labelTex?.dispose();
    z.root.dispose();
  }

  private teamColor(team: number, myTeam: number): Color3 {
    return team < 0 ? this.cNeutral : team === myTeam ? this.cAlly : this.cEnemy;
  }

  /** Call every frame (or on every objective update) with the current zones. */
  update(zones: readonly ZoneState[], myTeam: number, dtMs = 16): void {
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    this.time += dt;
    const f = ++this.frame;
    for (let i = 0; i < zones.length; i++) {
      const s = zones[i] as ZoneState;
      let z = this.zones.get(s.id);
      if (z && Math.abs(z.radius - s.radius) > 0.05) {
        this.removeZone(z);
        z = undefined;
      }
      if (!z) {
        z = this.build(s.id, s.radius, zoneLetter(s.id), false);
        this.zones.set(s.id, z);
        this.list.push(z);
      }
      z.seen = f;
      z.root.position.set(s.pos.x, s.pos.y, s.pos.z);
      const target = s.active ? 1 : 0;
      z.fade += (target - z.fade) * Math.min(1, dt * 6);
      const vis = z.fade > 0.01;
      z.root.setEnabled(vis);
      if (!vis) continue;
      const base = this.teamColor(s.owner, myTeam);
      let col = base;
      let pulse = 0.5 + 0.5 * Math.sin(this.time * 2.2);
      if (s.contested) {
        const t = 0.5 + 0.5 * Math.sin(this.time * 9);
        Color3.LerpToRef(base, this.cCont, t, this.tmp);
        col = this.tmp;
        pulse = t;
      }
      const a = z.fade;
      z.ringMat.emissiveColor.copyFrom(col);
      z.ringMat.alpha = (0.75 + 0.25 * pulse) * a;
      z.curtainMat.emissiveColor.copyFrom(col);
      z.curtainMat.alpha = (0.32 + 0.12 * pulse) * a;
      z.beamMat.emissiveColor.copyFrom(col);
      z.beamMat.alpha = 0.16 * a;
      if (z.labelMat) {
        z.labelMat.emissiveColor.copyFrom(col);
        z.labelMat.alpha = 0.7 * a;
      }
      // capture progress fill (capturing team colour)
      const capturing = s.capturingTeam >= 0 && s.progress > 0.001;
      if (capturing) {
        const r = Math.max(0.05, s.radius * Math.min(1, s.progress));
        z.fill.scaling.set(r, r, 1);
        z.fillMat.emissiveColor.copyFrom(this.teamColor(s.capturingTeam, myTeam));
        z.fillMat.alpha = 0.22 * a;
        z.fill.setEnabled(true);
      } else z.fill.setEnabled(false);
    }
    // zones no longer reported
    for (let i = this.list.length - 1; i >= 0; i--) {
      const z = this.list[i] as ZoneRt;
      if (z.seen !== f) this.removeZone(z);
    }
    // bomb sites: gentle pulse
    if (this.sites.length) {
      const p = 0.5 + 0.5 * Math.sin(this.time * 1.6);
      for (const z of this.sites) {
        z.ringMat.alpha = 0.7 + 0.2 * p;
        z.curtainMat.alpha = 0.22 + 0.08 * p;
      }
    }
  }

  private removeZone(z: ZoneRt): void {
    this.zones.delete(z.id);
    const i = this.list.indexOf(z);
    if (i >= 0) this.list.splice(i, 1);
    this.destroy(z);
  }

  /** Static bomb-site markers (Eliminación Táctica). Pass null to remove. */
  setBombSites(sites: readonly ObjectivePoint[] | null): void {
    for (const z of this.sites) this.destroy(z);
    this.sites.length = 0;
    if (!sites) return;
    for (const s of sites) {
      const z = this.build(`site-${s.id}`, s.radius, zoneLetter(s.id), true);
      z.root.position.set(s.pos.x, s.pos.y, s.pos.z);
      for (const m of [z.ringMat, z.curtainMat, z.beamMat, z.labelMat]) if (m) m.emissiveColor.copyFrom(this.cSite);
      z.beamMat.alpha = 0.12;
      if (z.labelMat) z.labelMat.alpha = 0.75;
      z.fill.setEnabled(false);
      this.sites.push(z);
    }
  }

  clear(): void {
    for (const z of this.list) this.destroy(z);
    this.list.length = 0;
    this.zones.clear();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.setBombSites(null);
    this.grad.dispose();
    void this.gfx;
  }
}
