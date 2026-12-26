/**
 * Measurement page (client/dev/check.html): numbers instead of opinions for the art problems that
 * hurt gameplay. Side-effect free on import: call runCheckDemo(canvas, out).
 *
 *   /dev/check.html                     prints the ADS table (weapon × optic) on the page
 *   /dev/check.html?run=contrast        prints the avatar contrast table (every map)
 *   ?idle=1                             does nothing: drive it from the console / Playwright through window.zfCheck
 *
 * window.zfCheck:
 *   adsAll(vmFov?, weaponId?)           reticle offset (px) + occlusion of the central 30 % × 30 % window at full ADS
 *   view({ map, pos, yaw, pitch, weapon, atts, ads, reloadT, preset })   poses the scene for a screenshot
 *   contrast(map, preset)               luminance contrast of an enemy at ≈30 m in the darkest playable spots
 *   blacks(map, preset)                 share of crushed / blown pixels seen from the spawn points
 *   perf(map, preset, frames)           draw calls + GPU-synchronised frame time with viewmodel and 6 avatars
 */
import { ScopeView } from '../../ui/hud/scopeView';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Material } from '@babylonjs/core/Materials/material';
import type { Scene } from '@babylonjs/core/scene';
import type { MapDef } from '@zf/shared/types/map';
import type { AttachmentDef, WeaponDef } from '@zf/shared/types/content';
import { ATTACHMENT_BY_ID, DEFAULT_COSMETICS, OPERATORS, WEAPONS } from '@zf/shared/content/index';
import { ALL_MAP_IDS, RANGE_MAP_ID, loadMap } from '@zf/shared/maps/index';
import { getNavGraph } from '@zf/shared/game/bots/nav';
import { createGameEngine, type GameEngine } from '../../engine/gameEngine';
import { AssetManager, CLOTH_SCANS } from '../../engine/assets';
import { sceneLook } from '../../engine/sceneLook';
import { horizontalFovToVerticalRad, resolveGraphics, type GraphicsSettings, type NamedGraphicsPreset } from '../../engine/graphicsSettings';
import { buildMapVisual, mapScans, type MapVisual } from '../mapRenderer';
import { PlayerAvatar, type AvatarState } from '../avatar';
import { ViewModel, VIEWMODEL_LAYER, type ViewModelInput } from '../viewmodel';
import { resolveSunDirection } from '../sky';
import { addGlowMesh } from '../sceneRegistry';
import { EntityVisuals } from '../entities';
import { entityMaps } from '../entities/baked';
import type { EntityKind } from '@zf/shared/types/game';
import { getEmissiveMaterial } from '../props/common';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';

/** Central window used by the occlusion metric (fraction of the screen width and height). */
const WINDOW = 0.3;
const FRAME_MS = 1000 / 60;

export interface AdsRow {
  weapon: string;
  optic: string;
  /** Worst reticle / front-sight distance to the screen centre over 4 s of idle breathing (px). */
  offsetPx: number;
  /** Opaque viewmodel share of the central window, its lower half, and the whole screen (0..1). */
  central: number;
  lower: number;
  screen: number;
  /** Free pixels straight below the aim point before the first solid viewmodel pixel. */
  clearBelowPx: number;
}

export interface ContrastRow {
  map: string;
  samples: number;
  /** CIE L* of the avatar and of the background ring around it (means). */
  avatarL: number;
  backL: number;
  /** |ΔL*| mean and worst sample; ratio = (Ymax+0.05)/(Ymin+0.05) mean and worst; dE = CIE76 colour distance. */
  dL: number;
  dLMin: number;
  ratio: number;
  ratioMin: number;
  dE: number;
  dEMin: number;
  /** Darkest avatar sample (L*). */
  avatarLMin: number;
}

interface PixelStats {
  avatarL: number;
  backL: number;
  dL: number;
  ratio: number;
  dE: number;
  px: number;
}

export interface ContrastSample extends PixelStats {
  spot: number;
  op: string;
  feet: number[];
  eye: number[];
  lux: number;
}

interface StagedAvatar {
  av: PlayerAvatar;
  st: AvatarState;
  meshes: AbstractMesh[];
}

interface Stage {
  scene: Scene;
  assets: AssetManager;
  cam: FreeCamera;
  gfx: GraphicsSettings;
  map: MapDef | null;
  visual: MapVisual | null;
  vm: ViewModel | null;
  avatars: StagedAvatar[];
}

export interface ViewOpts {
  map?: string | null;
  preset?: NamedGraphicsPreset;
  pos?: [number, number, number];
  /** Degrees. */
  yaw?: number;
  pitch?: number;
  weapon?: string | null;
  atts?: string[];
  ads?: number;
  reloadT?: number | null;
  reloadEmpty?: boolean;
  /** World FOV multiplier (default: the weapon / optic zoom blended by `ads`). */
  zoom?: number;
  vmFov?: number;
  input?: Partial<ViewModelInput>;
  /** Enemy avatars: [x, y, z, yaw rad]. */
  avatars?: [number, number, number, number][];
  weather?: boolean;
}

const idleInput = (): ViewModelInput => ({
  activeSlot: 0,
  adsT: 0,
  moveSpeed: 0,
  sprinting: false,
  sliding: false,
  crouched: false,
  prone: false,
  airborne: false,
  landed: 0,
  reloadT: null,
  reloadEmpty: false,
  switchT: null,
  inspectT: null,
  meleeT: null,
  throwT: null,
  lookDeltaYaw: 0,
  lookDeltaPitch: 0,
  reduceMotion: false,
  hidden: false,
});

const raf = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

/** sRGB byte → linear. */
const LIN = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
});
const labF = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const lstar = (y: number): number => 116 * labF(y) - 16;
const lum = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function lab(r: number, g: number, b: number): [number, number, number] {
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = lum(r, g, b);
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  return [lstar(y), 500 * (labF(x) - labF(y)), 200 * (labF(y) - labF(z))];
}

type LayerMeta = { layer?: string } | null;

class CheckRig {
  private stage: Stage | null = null;
  private live: ViewModelInput | null = null;

  constructor(readonly ge: GameEngine) {
    const tick = (): void => {
      if (this.live && this.stage) this.renderLive();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  get current(): Stage | null {
    return this.stage;
  }

  // ------------------------------------------------------------------ stage

  private disposeStage(): void {
    const s = this.stage;
    this.live = null;
    this.stage = null;
    if (!s) return;
    for (const a of s.avatars) a.av.dispose();
    s.vm?.dispose();
    s.visual?.dispose();
    s.assets.dispose();
    this.ge.setScene(null);
    s.scene.dispose();
  }

  private async makeStage(mapId: string | null, preset: NamedGraphicsPreset): Promise<Stage> {
    const cur = this.stage;
    if (cur && (cur.map?.id ?? null) === mapId && cur.gfx.preset === preset) return cur;
    this.disposeStage();
    const gfx: GraphicsSettings = { ...resolveGraphics({ preset }), dynamicResolution: false };
    this.ge.setGraphics(gfx);
    const scene = this.ge.createScene();
    scene.detachControl();
    const assets = new AssetManager(scene, gfx);
    const cam = new FreeCamera('check:cam', new Vector3(0, 1.62, 0), scene);
    cam.inputs.clear();
    cam.minZ = 0.05;
    cam.maxZ = 600;
    cam.fov = horizontalFovToVerticalRad(gfx.fov);
    const map = mapId ? await loadMap(mapId) : null;
    await Promise.all([assets.loadScans([...(map ? mapScans(map) : []), ...CLOTH_SCANS]), assets.loadModels(['soldier', 'rifle', 'arms', 'fpanim', 'props']), assets.loadModels(['accesorios', 'equipo', 'rachas', 'dianas', 'manos'], undefined, entityMaps(gfx))]);
    const visual = map ? buildMapVisual(scene, map, gfx, assets) : null;
    this.ge.setScene(scene, cam);
    this.stage = { scene, assets, cam, gfx, map, visual, vm: null, avatars: [] };
    return this.stage;
  }

  private ensureVm(s: Stage): ViewModel {
    if (!s.vm) {
      s.vm = new ViewModel(s.scene, s.cam, s.assets, s.gfx);
      this.ge.setScene(s.scene, s.cam);
      s.vm.attachCamera();
    }
    return s.vm;
  }

  /** Renders until every shader is compiled (and at least `frames` frames). */
  private async settle(s: Stage, frames = 6): Promise<void> {
    for (let i = 0; i < 600; i++) {
      s.visual?.update(FRAME_MS, s.cam.position);
      s.scene.render();
      await raf();
      if (i >= frames && s.scene.isReady(true)) break;
    }
  }

  private async pixels(s: Stage): Promise<{ w: number; h: number; px: Uint8Array }> {
    s.scene.render();
    const eng = this.ge.engine;
    const w = eng.getRenderWidth(true);
    const h = eng.getRenderHeight(true);
    const px = (await eng.readPixels(0, 0, w, h)) as Uint8Array;
    return { w, h, px };
  }

  private maskMat(s: Stage, color: Color3): StandardMaterial {
    const m = new StandardMaterial('check:mask', s.scene);
    m.disableLighting = true;
    m.emissiveColor = color;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.fogEnabled = false;
    const ip = new ImageProcessingConfiguration();
    ip.isEnabled = false;
    m.imageProcessingConfiguration = ip;
    return m;
  }

  private async waitReady(s: Stage, meshes: readonly AbstractMesh[]): Promise<void> {
    for (let i = 0; i < 300 && !meshes.every((m) => !m.isVisible || !m.isEnabled() || (m as Mesh).isReady(true)); i++) {
      s.scene.render();
      await raf();
    }
  }

  // ------------------------------------------------------------------ ADS

  async adsAll(vmFov = 68, only?: string): Promise<AdsRow[]> {
    const rows: AdsRow[] = [];
    const s = await this.makeStage(null, 'medium');
    s.scene.clearColor = new Color4(0, 0, 0, 1);
    const vm = this.ensureVm(s);
    vm.setFov(vmFov);
    const mask = this.maskMat(s, new Color3(1, 1, 1));
    for (const def of WEAPONS) {
      if (only && def.id !== only) continue;
      const optics: (AttachmentDef | null)[] = [null];
      for (const id of def.allowedAttachments) {
        const a = ATTACHMENT_BY_ID[id];
        if (a?.slot === 'optic') optics.push(a);
      }
      for (const o of optics) rows.push(await this.adsOne(s, vm, mask, def, o));
    }
    mask.dispose();
    this.disposeStage();
    return rows;
  }

  private async adsOne(s: Stage, vm: ViewModel, mask: StandardMaterial, def: WeaponDef, optic: AttachmentDef | null): Promise<AdsRow> {
    vm.setWeapons({ def, attachments: optic ? [optic] : [], camo: null }, null);
    const input = idleInput();
    input.adsT = 1;
    for (let i = 0; i < 90; i++) vm.update(FRAME_MS, input);
    const row: AdsRow = { weapon: def.id, optic: optic?.id ?? 'iron', offsetPx: 0, central: 0, lower: 0, screen: 0, clearBelowPx: 360 };
    if (vm.getAdsInfo().scopeOverlay) return row; // HUD scope overlay: the viewmodel is hidden
    const wm = vm.weapon;
    if (!wm) return row;
    const eng = this.ge.engine;
    const W = eng.getRenderWidth(true);
    const H = eng.getRenderHeight(true);
    // --- aim point: centroid of the reticle quad, or the front end of the sight line for irons
    const ret = wm.meshes.find((m) => (m.metadata as LayerMeta)?.layer === 'ret');
    const local = new Vector3();
    if (ret) {
      const p = ret.getVerticesData(VertexBuffer.PositionKind) ?? [];
      for (let i = 0; i < p.length; i += 3) local.addInPlaceFromFloats(p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0);
      local.scaleInPlace(3 / Math.max(3, p.length));
    } else {
      const front = wm.layout.frontSightZ ?? wm.layout.muzzle.z - 0.05;
      local.set(0, wm.layout.sightAxisY, front);
    }
    const node = ret ?? wm.root;
    const vp = new Matrix();
    for (let i = 0; i < 240; i++) {
      vm.update(FRAME_MS, input);
      if (i % 6 !== 0) continue;
      vm.camera.computeWorldMatrix();
      node.computeWorldMatrix(true);
      vm.camera.getViewMatrix(true).multiplyToRef(vm.camera.getProjectionMatrix(true), vp);
      const q = Vector3.TransformCoordinates(Vector3.TransformCoordinates(local, node.getWorldMatrix()), vp);
      row.offsetPx = Math.max(row.offsetPx, Math.hypot((q.x * W) / 2, (q.y * H) / 2));
    }
    // --- opaque mask: every solid viewmodel mesh in unlit white, glass / reticle / beam hidden
    const saved: [AbstractMesh, Material | null, boolean][] = [];
    for (const m of s.scene.meshes) {
      if (m.layerMask !== VIEWMODEL_LAYER) continue;
      saved.push([m, m.material, m.isVisible]);
      const layer = (m.metadata as LayerMeta)?.layer;
      if (layer === 'glass' || layer === 'ret' || m.name.endsWith(':beam')) m.isVisible = false;
      else m.material = mask;
    }
    await this.waitReady(s, saved.map(([m]) => m));
    const { w, h, px } = await this.pixels(s);
    const x0 = Math.round(w * (0.5 - WINDOW / 2));
    const x1 = Math.round(w * (0.5 + WINDOW / 2));
    const y0 = Math.round(h * (0.5 - WINDOW / 2));
    const y1 = Math.round(h * (0.5 + WINDOW / 2));
    const solid = (x: number, y: number): boolean => (px[(y * w + x) * 4] as number) >= 128;
    let all = 0;
    let cen = 0;
    let low = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (!solid(x, y)) continue;
        all++;
        if (x < x0 || x >= x1 || y < y0 || y >= y1) continue;
        cen++;
        if (y < h / 2) low++; // GL rows start at the bottom
      }
    row.central = cen / ((x1 - x0) * (y1 - y0));
    row.lower = low / (((x1 - x0) * (y1 - y0)) / 2);
    row.screen = all / (w * h);
    // first row below the centre where the weapon is wider than a thin post (±14 px)
    row.clearBelowPx = 0;
    const cx = Math.floor(w / 2);
    for (let y = Math.floor(h / 2); y >= 0 && !(solid(cx - 14, y) && solid(cx, y) && solid(cx + 14, y)); y--) row.clearBelowPx++;
    for (const [m, mat, vis] of saved) {
      m.material = mat;
      m.isVisible = vis;
    }
    return row;
  }

  // ------------------------------------------------------------------ screenshots

  async view(o: ViewOpts): Promise<void> {
    const s = await this.makeStage(o.map === undefined ? 'foundry' : o.map, o.preset ?? 'medium');
    this.live = null;
    const sp = s.map?.spawns[0];
    if (o.pos) s.cam.position.set(o.pos[0], o.pos[1], o.pos[2]);
    else if (sp) s.cam.position.set(sp.pos.x, sp.pos.y + 1.62, sp.pos.z);
    s.cam.rotation.set((-(o.pitch ?? 0) * Math.PI) / 180, o.yaw !== undefined ? (o.yaw * Math.PI) / 180 : (sp?.yaw ?? 0), 0);
    const ads = o.ads ?? 0;
    const input: ViewModelInput = { ...idleInput(), adsT: ads, reloadT: o.reloadT ?? null, reloadEmpty: o.reloadEmpty ?? false, ...o.input };
    let zoom = 1;
    if (o.weapon !== null) {
      const vm = this.ensureVm(s);
      const def = (WEAPONS.find((w) => w.id === (o.weapon ?? 'ax14')) ?? WEAPONS[0]) as WeaponDef;
      const atts = (o.atts ?? []).map((id) => ATTACHMENT_BY_ID[id]).filter((a): a is AttachmentDef => !!a);
      vm.setWeapons({ def, attachments: atts, camo: null }, null);
      vm.setFov(o.vmFov ?? 68);
      zoom = atts.find((a) => a.slot === 'optic')?.opticZoom ?? def.stats.adsZoom;
    } else input.hidden = true;
    const base = Math.tan(horizontalFovToVerticalRad(s.gfx.fov) / 2);
    s.cam.fov = 2 * Math.atan(base * (o.zoom ?? 1 + (zoom - 1) * ads));
    sceneLook(s.scene).focus = ads;
    this.placeAvatars(s, o.avatars ?? []);
    s.visual?.setWeatherEnabled(o.weather ?? false);
    this.live = input;
    for (let i = 0; i < 40; i++) this.renderLive();
    await this.settle(s, 20);
    for (let i = 0; i < 4; i++) await raf();
  }

  private scope: ScopeView | null = null;

  private renderLive(): void {
    const s = this.stage;
    if (!s || !this.live) return;
    for (const a of s.avatars) a.av.update(FRAME_MS, a.st);
    s.visual?.update(FRAME_MS, s.cam.position);
    s.vm?.update(FRAME_MS, this.live);
    const seen = s.vm?.getAdsInfo();
    if (seen) (this.scope ??= new ScopeView(document.body)).update(FRAME_MS, { t: this.live.hidden ? 0 : seen.scopeT, radius: seen.scopeRadius, yaw: this.live.lookDeltaYaw, pitch: this.live.lookDeltaPitch, kick: 0, reduceMotion: this.live.reduceMotion });
    s.scene.render();
  }

  private placeAvatars(s: Stage, list: readonly (readonly [number, number, number, number])[]): void {
    for (const a of s.avatars) a.av.dispose();
    s.avatars = list.map(([x, y, z, yaw], i) => {
      const op = OPERATORS[i % OPERATORS.length] as (typeof OPERATORS)[number];
      const before = new Set(s.scene.meshes);
      const av = new PlayerAvatar(s.scene, s.assets, { ...DEFAULT_COSMETICS, operator: op.id }, op, 'enemy');
      av.setWeapon(WEAPONS[(i * 5) % WEAPONS.length] as WeaponDef, [], null);
      const st: AvatarState = {
        pos: { x, y, z },
        yaw,
        pitch: 0,
        stance: 0,
        speed: 0,
        localVel: { fwd: 0, right: 0 },
        sprinting: false,
        sliding: false,
        airborne: false,
        ads: true,
        reloading: false,
        alive: true,
        visible: true,
      };
      for (let k = 0; k < 40; k++) av.update(FRAME_MS, st);
      return { av, st, meshes: s.scene.meshes.filter((m) => !before.has(m)) };
    });
  }

  // ------------------------------------------------------------------ avatar contrast

  /** Darkest walkable spots with a clear 26–34 m line of sight (computed from the map data only). */
  darkSpots(map: MapDef, n: number): { feet: Vector3; eye: Vector3; lux: number }[] {
    const g = getNavGraph(map);
    const w = g.world;
    const sun = resolveSunDirection(map.theme);
    const chest = { x: 0, y: 0, z: 0 };
    const sunFar = { x: 0, y: 0, z: 0 };
    const cand: { i: number; lux: number }[] = [];
    for (let i = 0; i < g.count; i++) {
      chest.x = g.x[i] as number;
      chest.y = (g.y[i] as number) + 1.2;
      chest.z = g.z[i] as number;
      let lux = 0;
      sunFar.x = chest.x + sun.x * 120;
      sunFar.y = chest.y + sun.y * 120;
      sunFar.z = chest.z + sun.z * 120;
      if (w.segmentClear(chest, sunFar, 'sight')) lux += map.theme.sunIntensity;
      for (const l of map.lights) {
        const d = Math.hypot(l.pos.x - chest.x, l.pos.y - chest.y, l.pos.z - chest.z);
        if (d < l.range) lux += l.intensity * (1 - d / l.range) ** 2;
      }
      cand.push({ i, lux });
    }
    cand.sort((a, b) => a.lux - b.lux || a.i - b.i);
    const out: { feet: Vector3; eye: Vector3; lux: number }[] = [];
    for (const c of cand) {
      if (out.length >= n) break;
      const f = new Vector3(g.x[c.i], g.y[c.i], g.z[c.i]);
      if (out.some((o) => Vector3.Distance(o.feet, f) < 9)) continue;
      let best = -1;
      let bestErr = 4;
      for (let k = 0; k < g.count; k++) {
        const dx = (g.x[k] as number) - f.x;
        const dz = (g.z[k] as number) - f.z;
        const err = Math.abs(Math.hypot(dx, dz) - 30);
        if (err >= bestErr) continue;
        const eye = { x: g.x[k] as number, y: (g.y[k] as number) + 1.62, z: g.z[k] as number };
        const lx = -dz / 30;
        const lz = dx / 30;
        const ok = [0.25, 1.0, 1.7].every((y) => [-0.28, 0.28].every((o) => w.segmentClear(eye, { x: f.x + lx * o, y: f.y + y, z: f.z + lz * o }, 'sight')));
        if (!ok) continue;
        best = k;
        bestErr = err;
        if (err < 0.4) break;
      }
      if (best < 0) continue;
      out.push({ feet: f, eye: new Vector3(g.x[best], (g.y[best] as number) + 1.62, g.z[best]), lux: c.lux });
    }
    return out;
  }

  async contrast(mapId: string, preset: NamedGraphicsPreset = 'medium', spots = 6): Promise<{ row: ContrastRow; samples: ContrastSample[] }> {
    const s = await this.makeStage(mapId, preset);
    this.live = null;
    s.visual?.setWeatherEnabled(false);
    s.cam.fov = horizontalFovToVerticalRad(s.gfx.fov);
    const list = this.darkSpots(s.map as MapDef, spots);
    const mask = this.maskMat(s, new Color3(1, 0, 1));
    const samples: ContrastSample[] = [];
    this.placeAvatars(s, OPERATORS.map(() => [0, -500, 0, 0] as const));
    await this.settle(s, 35);
    for (let si = 0; si < list.length; si++) {
      const spot = list[si] as (typeof list)[number];
      const d = spot.feet.subtract(spot.eye);
      const yaw = Math.atan2(d.x, d.z);
      s.cam.position.copyFrom(spot.eye);
      s.cam.rotation.set(-Math.atan2(spot.feet.y + 1.0 - spot.eye.y, Math.hypot(d.x, d.z)), yaw, 0);
      // two operators per spot, cycling through all of them
      for (const oi of [si % OPERATORS.length, (si + 4) % OPERATORS.length]) {
        s.avatars.forEach((a, i) => {
          a.st.pos.x = spot.feet.x;
          a.st.pos.y = i === oi ? spot.feet.y : -500;
          a.st.pos.z = spot.feet.z;
          a.st.yaw = yaw + Math.PI;
          a.av.update(FRAME_MS, a.st);
        });
        const a = s.avatars[oi] as StagedAvatar;
        await this.settle(s, 2);
        const lit = await this.pixels(s);
        const old = a.meshes.map((m) => m.material);
        for (const m of a.meshes) m.material = mask;
        await this.waitReady(s, a.meshes);
        const flat = await this.pixels(s);
        a.meshes.forEach((m, i) => (m.material = old[i] ?? null));
        const m = this.compare(lit.px, flat.px, lit.w, lit.h);
        if (m) samples.push({ spot: si, op: (OPERATORS[oi] as { id: string }).id, ...m, feet: spot.feet.asArray(), eye: spot.eye.asArray(), lux: spot.lux });
      }
    }
    mask.dispose();
    const avg = (f: (x: ContrastSample) => number): number => samples.reduce((p, x) => p + f(x), 0) / Math.max(1, samples.length);
    const min = (f: (x: ContrastSample) => number): number => samples.reduce((p, x) => Math.min(p, f(x)), Infinity);
    const row: ContrastRow = {
      map: mapId,
      samples: samples.length,
      avatarL: avg((x) => x.avatarL),
      backL: avg((x) => x.backL),
      dL: avg((x) => x.dL),
      dLMin: min((x) => x.dL),
      ratio: avg((x) => x.ratio),
      ratioMin: min((x) => x.ratio),
      dE: avg((x) => x.dE),
      dEMin: min((x) => x.dE),
      avatarLMin: min((x) => x.avatarL),
    };
    return { row, samples };
  }

  /** Avatar pixels (magenta in `mask`) versus the 3–9 px ring around them. */
  private compare(a: Uint8Array, mask: Uint8Array, w: number, h: number): PixelStats | null {
    const on = (x: number, y: number): boolean => {
      if (x < 0 || y < 0 || x >= w || y >= h) return false;
      const i = (y * w + x) * 4;
      return (mask[i] as number) > 200 && (mask[i + 1] as number) < 60 && (mask[i + 2] as number) > 200;
    };
    let x0 = w;
    let x1 = 0;
    let y0 = h;
    let y1 = 0;
    let n = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (on(x, y)) {
          n++;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
    if (n < 40) return null;
    const S = new Float64Array(4);
    const B = new Float64Array(4);
    const R = 9;
    for (let y = Math.max(0, y0 - R); y <= Math.min(h - 1, y1 + R); y++)
      for (let x = Math.max(0, x0 - R); x <= Math.min(w - 1, x1 + R); x++) {
        let T: Float64Array | null = null;
        if (on(x, y)) T = S;
        else {
          let near = 99;
          for (let dy = -R; dy <= R && near > 2; dy++) for (let dx = -R; dx <= R; dx++) if (on(x + dx, y + dy)) near = Math.min(near, Math.max(Math.abs(dx), Math.abs(dy)));
          if (near >= 3 && near <= R) T = B;
        }
        if (!T) continue;
        const i = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) T[k] = (T[k] as number) + (LIN[a[i + k] as number] as number);
        T[3] = (T[3] as number) + 1;
      }
    const mean = (T: Float64Array): [number, number, number] => {
      const c = Math.max(1, T[3] as number);
      return [(T[0] as number) / c, (T[1] as number) / c, (T[2] as number) / c];
    };
    const ca = mean(S);
    const cb = mean(B);
    const la = lab(...ca);
    const lb = lab(...cb);
    const ya = lum(...ca);
    const yb = lum(...cb);
    return {
      avatarL: la[0],
      backL: lb[0],
      dL: Math.abs(la[0] - lb[0]),
      ratio: (Math.max(ya, yb) + 0.05) / (Math.min(ya, yb) + 0.05),
      dE: Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]),
      px: n,
    };
  }

  // ------------------------------------------------------------------ crushed blacks

  /** Share of world pixels with L* < 6 ("black"), < 12 ("dark") and clipped to white, over ≤ 12 spawn views. */
  async blacks(mapId: string, preset: NamedGraphicsPreset = 'medium'): Promise<{ map: string; black: number; dark: number; blown: number; meanL: number }> {
    const s = await this.makeStage(mapId, preset);
    this.live = null;
    this.placeAvatars(s, []);
    s.visual?.setWeatherEnabled(false);
    s.cam.fov = horizontalFovToVerticalRad(s.gfx.fov);
    await this.settle(s, 35);
    const sp = (s.map as MapDef).spawns;
    const step = Math.max(1, Math.floor(sp.length / 12));
    let n = 0;
    let black = 0;
    let dark = 0;
    let blown = 0;
    let sum = 0;
    for (let k = 0; k < sp.length; k += step) {
      const p = sp[k] as (typeof sp)[number];
      s.cam.position.set(p.pos.x, p.pos.y + 1.62, p.pos.z);
      s.cam.rotation.set(0.05, p.yaw, 0);
      await this.settle(s, 1);
      const { px } = await this.pixels(s);
      for (let i = 0; i < px.length; i += 16) {
        const r = px[i] as number;
        const g = px[i + 1] as number;
        const b = px[i + 2] as number;
        const L = lstar(lum(LIN[r] as number, LIN[g] as number, LIN[b] as number));
        n++;
        sum += L;
        if (L < 6) black++;
        if (L < 12) dark++;
        if (r > 250 && g > 250 && b > 250) blown++;
      }
    }
    return { map: mapId, black: black / n, dark: dark / n, blown: blown / n, meanL: sum / n };
  }

  // ------------------------------------------------------------------ glow occlusion

  /**
   * Puts glowing boxes (same material path as entity glow parts) 1.5 m BEHIND the first wall seen
   * from a few spawns, and a visible control box in front. Returns the brightest pixel in the
   * region of the hidden ones vs the same region without them (0 = fully hidden).
   */
  async glowTest(mapId = 'foundry', preset: NamedGraphicsPreset = 'medium', keepSpot = -1, entity: EntityKind | null = null): Promise<{ spot: number; leak: number; control: number; box: number[]; dist: number; wall?: unknown }[]> {
    const s = await this.makeStage(mapId, preset);
    this.live = null;
    this.placeAvatars(s, []);
    s.visual?.setWeatherEnabled(false);
    s.cam.fov = horizontalFovToVerticalRad(s.gfx.fov);
    const map = s.map as MapDef;
    const mat = getEmissiveMaterial(s.assets, 'check', '#ff3b30', 2.2, s.gfx);
    const out: { spot: number; leak: number; control: number; box: number[]; dist: number; wall?: unknown }[] = [];
    const eng = this.ge.engine;
    for (let k = 0; k < map.spawns.length && out.length < 5; k += 2) {
      const sp = map.spawns[k] as MapDef['spawns'][number];
      const eye = new Vector3(sp.pos.x, sp.pos.y + 1.5, sp.pos.z);
      const dir = new Vector3(Math.sin(sp.yaw), 0, Math.cos(sp.yaw));
      let hit = Infinity;
      let hitBox: unknown = null;
      for (const b of map.boxes) {
        if (b.visible === false || (map.materials[b.material]?.alpha ?? 1) < 1 || map.materials[b.material]?.pattern === 'grate') continue;
        let t0 = 0;
        let t1 = 60;
        for (const ax of ['x', 'y', 'z'] as const) {
          const o = eye[ax];
          const d = dir[ax];
          if (Math.abs(d) < 1e-6) {
            if (o < b.min[ax] || o > b.max[ax]) t0 = Infinity;
            continue;
          }
          const a = (b.min[ax] - o) / d;
          const c = (b.max[ax] - o) / d;
          t0 = Math.max(t0, Math.min(a, c));
          t1 = Math.min(t1, Math.max(a, c));
        }
        if (t0 <= t1 && t0 > 2 && t0 < hit) {
          hit = t0;
          hitBox = b;
        }
      }
      if (!Number.isFinite(hit) || hit > 25) continue;
      s.cam.position.copyFrom(eye);
      s.cam.rotation.set(0, sp.yaw, 0);
      const hidden = CreateBox('check:glowHidden', { size: 0.4 }, s.scene);
      hidden.position.copyFrom(eye.add(dir.scale(hit + 1.5)));
      let ents: (EntityVisuals & { onDisposed: () => void }) | null = null;
      if (entity) {
        // a real entity (thin-instanced glow pools) instead of the box, on the floor behind the wall
        ents = Object.assign(new EntityVisuals(s.scene, s.assets, s.gfx), { onDisposed: (): void => {} });
        hidden.scaling.setAll(0.001);
        const ep = hidden.position.clone();
        ep.y = sp.pos.y + (entity === 'scout_drone' || entity === 'combat_drone' ? 1.4 : 0.6);
        const st = { id: 1, kind: entity, owner: 1, team: 1, pos: { x: ep.x, y: ep.y, z: ep.z }, yaw: sp.yaw + Math.PI, state: 1 };
        const obs = s.scene.onBeforeRenderObservable.add(() => {
          if (hidden.isEnabled()) ents?.upsert(st, 'enemy', FRAME_MS);
          else ents?.remove(1);
          ents?.update(FRAME_MS);
        });
        ents.onDisposed = () => s.scene.onBeforeRenderObservable.remove(obs);
      }
      const ctrl = CreateBox('check:glowCtrl', { size: 0.25 }, s.scene);
      ctrl.position.copyFrom(eye.add(dir.scale(Math.min(hit - 0.8, 3))).add(new Vector3(-Math.cos(sp.yaw) * 1.4, 0, Math.sin(sp.yaw) * 1.4)));
      for (const m of [hidden, ctrl]) {
        m.material = mat;
        addGlowMesh(s.scene, m);
      }
      const w = eng.getRenderWidth(true);
      const h = eng.getRenderHeight(true);
      const gl = s.scene.effectLayers[0] ?? null;
      // max |difference| around the screen centre with / without the hidden box
      const diffAt = async (glowOn: boolean, show = true): Promise<number> => {
        if (gl) gl.isEnabled = glowOn;
        hidden.setEnabled(false);
        await this.settle(s, 6);
        const a = await this.pixels(s);
        hidden.setEnabled(show);
        await this.settle(s, 6);
        const b = await this.pixels(s);
        let d = 0;
        for (let y = Math.floor(h / 2 - 60); y < h / 2 + 60; y++)
          for (let x = Math.floor(w / 2 - 60); x < w / 2 + 60; x++) {
            const i = (y * w + x) * 4;
            d = Math.max(d, Math.abs((b.px[i] as number) - (a.px[i] as number)) + Math.abs((b.px[i + 1] as number) - (a.px[i + 1] as number)) + Math.abs((b.px[i + 2] as number) - (a.px[i + 2] as number)));
          }
        return d;
      };
      const direct = await diffAt(false);
      const leak = await diffAt(true);
      if (gl) gl.isEnabled = true;
      // noise floor: same two captures without ever showing the object (animated scenery)
      const control = Math.max(await diffAt(true, false), await diffAt(true, false));
      const box = [direct];
      out.push({ spot: k, leak, control, box, dist: hit, wall: hitBox });
      if (k === keepSpot) return out;
      ents?.onDisposed();
      ents?.dispose();
      hidden.dispose();
      ctrl.dispose();
    }
    return out;
  }

  // ------------------------------------------------------------------ performance

  async perf(mapId = 'foundry', preset: NamedGraphicsPreset = 'medium', frames = 240, ads = 0): Promise<{ drawCalls: number; frameMs: number; p50: number; p95: number; cpuMs: number }> {
    const s = await this.makeStage(mapId, preset);
    this.live = null;
    const vm = this.ensureVm(s);
    const atts = ['optic_red_dot', 'muzzle_compensator', 'grip_vertical'].map((id) => ATTACHMENT_BY_ID[id]).filter((a): a is AttachmentDef => !!a);
    vm.setWeapons({ def: WEAPONS[0] as WeaponDef, attachments: atts, camo: null }, null);
    const sp = (s.map as MapDef).spawns[0] as MapDef['spawns'][number];
    s.cam.position.set(sp.pos.x, sp.pos.y + 1.62, sp.pos.z);
    s.cam.rotation.set(0, sp.yaw, 0);
    s.cam.fov = horizontalFovToVerticalRad(s.gfx.fov);
    const fx = Math.sin(sp.yaw);
    const fz = Math.cos(sp.yaw);
    this.placeAvatars(
      s,
      [0, 1, 2, 3, 4, 5].map((i) => [sp.pos.x + fx * (5 + i) + fz * (i - 2.5) * 1.4, sp.pos.y, sp.pos.z + fz * (5 + i) - fx * (i - 2.5) * 1.4, sp.yaw + Math.PI] as const),
    );
    s.visual?.setWeatherEnabled(true);
    const input = idleInput();
    input.adsT = ads;
    await this.settle(s, 60);
    const eng = this.ge.engine as unknown as { _drawCalls?: { fetchNewFrame(): void; current: number }; _gl: WebGL2RenderingContext };
    const gl = eng._gl;
    const one = new Uint8Array(4);
    const ts: number[] = [];
    let cpu = 0;
    for (let i = 0; i < frames + 20; i++) {
      eng._drawCalls?.fetchNewFrame();
      const t0 = performance.now();
      for (const a of s.avatars) a.av.update(FRAME_MS, a.st);
      s.visual?.update(FRAME_MS, s.cam.position);
      vm.update(FRAME_MS, input);
      s.scene.render();
      const t1 = performance.now();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); // waits for the GPU
      const t2 = performance.now();
      if (i >= 20) {
        ts.push(t2 - t0);
        cpu += t1 - t0;
      }
      if (i % 60 === 59) await raf();
    }
    ts.sort((a, b) => a - b);
    return {
      drawCalls: eng._drawCalls?.current ?? 0,
      frameMs: ts.reduce((a, b) => a + b, 0) / ts.length,
      p50: ts[Math.floor(ts.length * 0.5)] ?? 0,
      p95: ts[Math.floor(ts.length * 0.95)] ?? 0,
      cpuMs: cpu / ts.length,
    };
  }
}

export function formatAds(rows: readonly AdsRow[]): string {
  const pct = (v: number, w: number): string => `${(v * 100).toFixed(1).padStart(w)}%`;
  return [
    'weapon          optic             offset px  central   lower  screen  clear below px',
    ...rows.map((r) => `${r.weapon.padEnd(15)} ${r.optic.padEnd(17)} ${r.offsetPx.toFixed(2).padStart(9)} ${pct(r.central, 7)} ${pct(r.lower, 6)} ${pct(r.screen, 6)} ${String(r.clearBelowPx).padStart(15)}`),
  ].join('\n');
}

export async function runCheckDemo(canvas: HTMLCanvasElement, out: HTMLElement): Promise<void> {
  const params = new URLSearchParams(location.search);
  const ge = await createGameEngine(canvas, resolveGraphics({ preset: 'medium' }));
  const rig = new CheckRig(ge);
  const maps = [...ALL_MAP_IDS, RANGE_MAP_ID];
  const w = window as unknown as Record<string, unknown>;
  w.zfCheck = rig;
  w.zfMaps = maps;
  if (params.get('idle') === '1') return;
  if (params.get('run') === 'contrast') {
    out.textContent = 'map           avatar L*  back L*    ΔL*  min ΔL*  ratio    min\n';
    for (const id of maps) {
      const { row: r } = await rig.contrast(id);
      const f = (v: number, n: number, d = 1): string => v.toFixed(d).padStart(n);
      out.textContent += `${id.padEnd(13)} ${f(r.avatarL, 9)} ${f(r.backL, 8)} ${f(r.dL, 6)} ${f(r.dLMin, 8)} ${f(r.ratio, 6, 2)} ${f(r.ratioMin, 6, 2)}\n`;
    }
    return;
  }
  out.textContent = 'measuring…';
  out.textContent = formatAds(await rig.adsAll());
}
