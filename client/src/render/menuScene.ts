/**
 * MenuScene — 3D backdrop of the main menu / operator / armory screens: a dark hangar (concrete
 * floor, steel trusses, light shafts through high windows, haze, amber practical lights) with the
 * player's operator holding the equipped weapon (idle micro-movements, occasional inspection) and a
 * slow camera drift. The subject is framed RIGHT of centre (UI lives on the left).
 *
 * Constructor (both supported):
 *   new MenuScene(gameEngine, canvas?)   // GameEngine from engine/gameEngine.ts: creates its scene,
 *                                        // registers it with ge.setScene() and drives update() from
 *                                        // ge.setFrameCallback(). Call ge.start() to run.
 *   new MenuScene(babylonEngine, canvas?, { gfx })  // raw Babylon AbstractEngine: caller calls
 *                                        // update(dtMs) + render() every frame.
 *
 * Modes: 'background' (wide, slow), 'operator' (portrait, drag = turn the operator),
 *        'weapon' (armory turntable: drag = orbit, wheel = zoom; highlightAttachmentSlot focuses a slot).
 */
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { SpotLight } from '@babylonjs/core/Lights/spotLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Material } from '@babylonjs/core/Materials/material';
import type { AttachmentDef, AttachmentSlot, CamoDef, OperatorDef, PlayerCosmetics, WeaponDef, WeaponLoadout } from '@zf/shared/types/content';
import { ATTACHMENT_BY_ID, CAMO_BY_ID, DEFAULT_COSMETICS, OPERATOR_BY_ID, OPERATORS, WEAPONS, WEAPON_BY_ID } from '@zf/shared/content/index';
import type { GameEngine } from '../engine/gameEngine';
import { AssetManager, CLOTH_SCANS, PATTERN_SCAN } from '../engine/assets';
import { SCANS } from '../engine/scans.generated';
import { resolveGraphics, type GraphicsSettings } from '../engine/graphicsSettings';
import { GeoBatch, tr } from './geo';
import { createSky } from './sky';
import { setSceneShadowGenerator } from './sceneRegistry';
import { PlayerAvatar, type AvatarState } from './avatar';
import { awaitWeaponModel } from './weapon/baked';
import { buildWeaponMesh, type WeaponMesh } from './weaponModel';
import { clamp, damp, sinNoise } from '../animation/easing';

export type MenuSceneMode = 'background' | 'operator' | 'weapon';

export interface MenuSceneOptions {
  /** Graphics settings when constructed from a raw Babylon engine. */
  gfx?: GraphicsSettings;
  /** With a GameEngine: register scene + frame callback automatically (default true). */
  autoRun?: boolean;
}

interface GameEngineLike {
  createScene(): Scene;
  setScene(scene: Scene | null, camera?: import('@babylonjs/core/Cameras/camera').Camera | null): void;
  setFrameCallback(cb: ((dtMs: number) => void) | null): void;
  readonly graphics: GraphicsSettings;
  readonly engine: AbstractEngine;
  readonly activeScene: Scene | null;
}

function isGameEngine(e: unknown): e is GameEngineLike {
  return !!e && typeof (e as GameEngineLike).createScene === 'function' && typeof (e as GameEngineLike).setScene === 'function';
}

const SUBJECT = new Vector3(0, 0, 0);
const UP = new Vector3(0, 1, 0);

interface CamPreset {
  dist: number;
  yaw: number;
  pitch: number;
  height: number;
  /** Lateral shift (m) of the framing: positive puts the subject right of centre. */
  shift: number;
  fov: number;
}

const PRESETS: Record<MenuSceneMode, CamPreset> = {
  background: { dist: 6.2, yaw: 0.32, pitch: 0.05, height: 1.05, shift: 1.25, fov: 0.62 },
  operator: { dist: 4.3, yaw: 0.22, pitch: 0.06, height: 1.0, shift: 0.82, fov: 0.6 },
  weapon: { dist: 1.6, yaw: 0.0, pitch: 0.12, height: 1.25, shift: 0.32, fov: 0.6 },
};

export class MenuScene {
  readonly scene: Scene;
  readonly camera: FreeCamera;
  readonly assets: AssetManager;
  private readonly ge: GameEngineLike | null;
  private readonly gfx: GraphicsSettings;
  private mode: MenuSceneMode = 'operator';
  private avatar: PlayerAvatar | null = null;
  private display: WeaponMesh | null = null;
  private readonly displayRoot: TransformNode;
  private readonly displaySpin: TransformNode;
  private cosmetics: PlayerCosmetics;
  private operator: OperatorDef;
  private weaponArgs: { def: WeaponDef; atts: AttachmentDef[]; camo: CamoDef | null };
  private highlightSlot: AttachmentSlot | null = null;
  private readonly marker: Mesh | null;
  private shadowGen: ShadowGenerator | null = null;
  private readonly practicals: { light: PointLight; base: number; seed: number }[] = [];
  private time = 0;
  private nextInspect = 7;
  private disposed = false;
  /** Hangar, operator and weapon wait for the scanned textures (they arrive within `ready`). */
  private built = false;
  readonly ready: Promise<void>;
  private ownsLoop = false;

  // camera / orbit state
  private camYaw = PRESETS.operator.yaw;
  private camPitch = PRESETS.operator.pitch;
  private camDist = PRESETS.operator.dist;
  private camShift = PRESETS.operator.shift;
  private camHeight = PRESETS.operator.height;
  private readonly camTarget = new Vector3(0, 1, 0);
  private readonly camTargetGoal = new Vector3(0, 1, 0);
  private userYaw = 0;
  private userPitch = 0;
  private userZoom = 1;
  private operatorTurn = 0;
  private operatorTurnGoal = 0;
  private spin = 0;
  private lastInputAt = -10;
  private detachFn: (() => void) | null = null;

  private readonly avatarState: AvatarState = {
    pos: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    stance: 0,
    speed: 0,
    localVel: { fwd: 0, right: 0 },
    sprinting: false,
    sliding: false,
    airborne: false,
    ads: false,
    reloading: false,
    alive: true,
    visible: true,
    lowReady: 1,
  };

  constructor(engine: GameEngine | AbstractEngine, _canvas?: HTMLCanvasElement | null, opts: MenuSceneOptions = {}) {
    if (isGameEngine(engine)) {
      this.ge = engine;
      this.gfx = engine.graphics;
      this.scene = engine.createScene();
    } else {
      this.ge = null;
      this.gfx = opts.gfx ?? resolveGraphics(null);
      const scene = new Scene(engine as AbstractEngine);
      scene.skipPointerMovePicking = true;
      const ip = scene.imageProcessingConfiguration;
      ip.toneMappingEnabled = true;
      ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      ip.contrast = 1.12;
      this.scene = scene;
    }
    const scene = this.scene;
    this.assets = new AssetManager(scene, this.gfx);
    scene.clearColor = new Color4(0.035, 0.038, 0.043, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = new Color3(0.07, 0.074, 0.08);
    scene.fogDensity = 0.028;
    scene.imageProcessingConfiguration.exposure = 1.25;
    scene.imageProcessingConfiguration.vignetteEnabled = true;
    scene.imageProcessingConfiguration.vignetteWeight = 1.6;
    scene.imageProcessingConfiguration.vignetteColor = new Color4(0, 0, 0, 0);

    const cam = new FreeCamera('menu:cam', new Vector3(0, 1.4, 4.5), scene, false);
    cam.inputs.clear();
    cam.minZ = 0.05;
    cam.maxZ = 80;
    cam.fov = PRESETS.operator.fov;
    this.camera = cam;
    scene.activeCamera = cam;

    this.buildLighting();

    // display (armory) nodes
    this.displayRoot = new TransformNode('menu:display', scene);
    this.displayRoot.position.set(0, 1.25, 0);
    this.displaySpin = new TransformNode('menu:display:spin', scene);
    this.displaySpin.parent = this.displayRoot;
    this.marker = this.buildMarker();

    this.cosmetics = { ...DEFAULT_COSMETICS };
    this.operator = OPERATOR_BY_ID[this.cosmetics.operator] ?? (OPERATORS[0] as OperatorDef);
    const def = WEAPONS[0] as WeaponDef;
    this.weaponArgs = { def, atts: [], camo: null };
    this.setMode('operator');
    this.snapCamera();

    if (this.ge && opts.autoRun !== false) {
      this.ge.setScene(scene, cam);
      this.ge.setFrameCallback((dt) => this.update(dt));
      this.ownsLoop = true;
    }
    const soldier = this.assets.loadModels(['soldier', 'rifle']);
    // on a slow connection the menu starts with the procedural soldier and swaps it when the model arrives
    const soon = Promise.race([soldier, new Promise((r) => setTimeout(r, 3500))]);
    this.ready = Promise.all([this.assets.loadScans(['concreteFloor', 'panel', 'metal', ...CLOTH_SCANS], 2500), soon]).then(() => {
      if (this.disposed) return;
      this.built = true;
      this.buildHangar();
      const early = !this.assets.model('soldier');
      this.rebuildAvatar();
      this.rebuildDisplay();
      if (early) void soldier.then(() => { if (!this.disposed && this.assets.model('soldier')) this.rebuildAvatar(); });
    });
  }

  // ================================================================== environment

  private buildLighting(): void {
    const scene = this.scene;
    const sky = createSky(
      scene,
      {
        skyTop: '#1c2026',
        skyHorizon: '#5a5850',
        fogColor: '#2a2d31',
        fogDensity: 0,
        ambientColor: '#3a3d42',
        ambientIntensity: 0.3,
        sunDir: { x: -0.6, y: 0.5, z: 0.4 },
        sunColor: '#ffcf8a',
        sunIntensity: 0.8,
        weather: 'none',
        night: false,
      },
      this.assets,
      40,
      { environment: true, stars: false },
    );
    sky.root.setEnabled(false);
    if (sky.envTexture) scene.environmentTexture = sky.envTexture;
    scene.environmentIntensity = 1.1;

    const hemi = new HemisphericLight('menu:hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.3;
    hemi.diffuse = new Color3(0.7, 0.75, 0.82);
    hemi.groundColor = new Color3(0.08, 0.075, 0.07);
    // key: warm, from the high windows (camera-left, above)
    const key = new DirectionalLight('menu:key', new Vector3(0.55, -0.72, -0.42), scene);
    key.position = new Vector3(-5.5, 8, 5);
    key.intensity = 4.6;
    key.diffuse = new Color3(1, 0.88, 0.7);
    key.specular = new Color3(1, 0.9, 0.75);
    // cool rim from behind
    const rim = new DirectionalLight('menu:rim', new Vector3(-0.35, -0.35, 0.87), scene);
    rim.intensity = 3;
    rim.diffuse = new Color3(0.72, 0.8, 0.95);
    // fill spot (soft) from the front-right
    const fill = new SpotLight('menu:fill', new Vector3(3.5, 3.2, 4.5), new Vector3(-0.55, -0.35, -0.75).normalize(), 1.0, 2, scene);
    fill.intensity = 46;
    fill.diffuse = new Color3(0.85, 0.88, 0.95);
    fill.range = 14;
    if (this.gfx.shadows !== 'off') {
      const size = this.gfx.shadows === 'high' ? 2048 : 1024;
      const sg = new ShadowGenerator(size, key);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = this.gfx.shadows === 'high' ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM;
      sg.bias = 0.0008;
      sg.normalBias = 0.01;
      key.shadowMinZ = 1;
      key.shadowMaxZ = 22;
      key.autoUpdateExtends = false;
      key.orthoLeft = -4;
      key.orthoRight = 4;
      key.orthoTop = 4;
      key.orthoBottom = -4;
      this.shadowGen = sg;
      setSceneShadowGenerator(scene, sg);
    }
    // amber practicals (wall cage lamps)
    const spots: [number, number, number, number][] = [
      [-4.6, 2.6, -5.6, 7],
      [3.8, 2.6, -5.6, 6],
      [-7.6, 3.1, 0.5, 5],
    ];
    spots.forEach(([x, y, z, i], k) => {
      const pl = new PointLight(`menu:amber${k}`, new Vector3(x, y, z + 0.35), scene);
      pl.diffuse = new Color3(1, 0.62, 0.24);
      pl.specular = new Color3(0.6, 0.38, 0.15);
      pl.intensity = i;
      pl.range = 9;
      this.practicals.push({ light: pl, base: i, seed: k * 3.1 });
    });
  }

  private mat(key: string, color: string, pattern: Parameters<AssetManager['material']>[1]['pattern'], extra: Partial<Parameters<AssetManager['material']>[1]> = {}): Material {
    const scan = key === 'floor' ? 'concreteFloor' : pattern ? PATTERN_SCAN[pattern] : undefined;
    const p = { color, roughness: 0.8, metallic: 0.1, pattern, ...extra };
    if (scan && this.assets.hasScan(scan)) Object.assign(p, { scan, tile: SCANS[scan].tile });
    return this.assets.material(`menu:${key}`, p);
  }

  private build(name: string, mat: Material, fill: (g: GeoBatch) => void, receive = true, cast = false): Mesh | null {
    const g = new GeoBatch(this.assets.uvScaleOf(mat.name));
    fill(g);
    const m = g.build(`menu:${name}`, this.scene, mat, null);
    if (!m) return null;
    m.isPickable = false;
    m.receiveShadows = receive;
    m.freezeWorldMatrix();
    if (cast) this.shadowGen?.addShadowCaster(m);
    return m;
  }

  private buildHangar(): void {
    const concrete = this.mat('floor', '#55575a', 'concrete', { roughness: 0.82, tile: 2.5, normalStrength: 0.8 });
    const wall = this.mat('wall', '#363a3f', 'panel', { roughness: 0.7, metallic: 0.25, tile: 2 });
    const steel = this.mat('steel', '#2b2e32', 'metal', { roughness: 0.55, metallic: 0.7, tile: 1 });
    const paint = this.mat('paint', '#c8902e', 'grunge', { roughness: 0.6, metallic: 0.05, tile: 1.5 });
    const white = this.mat('lines', '#bdb9ae', 'grunge', { roughness: 0.7, tile: 2 });
    const crate = this.mat('crate', '#3d4136', 'panel', { roughness: 0.75, metallic: 0.2, tile: 1 });
    const glow = this.assets.material('menu:lamp', { color: '#c8902e', emissive: '#ff9a3c', emissiveIntensity: 0.9, roughness: 0.4, fog: false });
    const windowMat = this.assets.material('menu:window', { color: '#d6d2c4', emissive: '#e8dcc0', emissiveIntensity: 1.3, roughness: 0.4, fog: false });

    // floor + expansion joints + markings
    this.build('floor', concrete, (g) => {
      g.box(tr(0, -0.1, 0), 34, 0.2, 34);
    });
    this.build('joints', steel, (g) => {
      for (let i = -4; i <= 4; i++) {
        g.box(tr(i * 3.6, 0.002, 0), 0.03, 0.004, 34);
        g.box(tr(0, 0.002, i * 3.6), 34, 0.004, 0.03);
      }
    });
    this.build('lines', white, (g) => {
      g.box(tr(-2.6, 0.004, 0), 0.09, 0.006, 14);
      g.box(tr(2.6, 0.004, 0), 0.09, 0.006, 14);
      for (let i = -3; i <= 3; i++) g.box(tr(-2.6 + 0.28, 0.004, i * 1.6), 0.5, 0.006, 0.05);
    });
    this.build('paint', paint, (g) => {
      // hazard chevrons near the back wall + platform rim + door frame stripes
      for (let i = 0; i < 18; i++) g.box(tr(-6 + i * 0.7, 0.004, -4.6, 0, 0.6, 0), 0.16, 0.006, 0.9);
      g.box(tr(-7.9, 2.2, -1.2), 0.08, 4.4, 0.25);
      g.box(tr(-7.9, 2.2, 2.2), 0.08, 4.4, 0.25);
    });
    // walls
    this.build('walls', wall, (g) => {
      g.box(tr(0, 5, -7.2), 34, 10, 0.4);
      g.box(tr(-8.2, 5, 0), 0.4, 10, 34);
      g.box(tr(8.2, 5, 0), 0.4, 10, 34);
      g.box(tr(0, 5, 14), 34, 10, 0.4);
      // ceiling
      g.box(tr(0, 9.5, 0), 34, 0.3, 34);
    });
    // trusses, columns, ribs, door frame, catwalk rail
    this.build('steel', steel, (g) => {
      for (let i = -3; i <= 3; i++) {
        const z = i * 3.2;
        // ceiling I-beams
        g.box(tr(0, 7.4, z), 16.2, 0.06, 0.32);
        g.box(tr(0, 7.1, z), 16.2, 0.55, 0.05);
        g.box(tr(0, 6.82, z), 16.2, 0.06, 0.32);
        // truss diagonals
        for (let k = -6; k < 6; k++) g.box(tr(k * 1.3 + 0.65, 6.6, z, 0, 0, (k % 2 ? 1 : -1) * 0.55), 0.06, 1.2, 0.06);
        g.box(tr(0, 6.15, z), 16.2, 0.08, 0.08);
      }
      for (const x of [-6.4, 6.4]) {
        for (const z of [-6.4, -1.6, 3.2]) {
          g.box(tr(x, 3.6, z), 0.32, 7.2, 0.04);
          g.box(tr(x, 3.6, z + 0.16), 0.32, 7.2, 0.04);
          g.box(tr(x, 3.6, z + 0.08), 0.05, 7.2, 0.18);
          g.box(tr(x, 0.08, z + 0.08), 0.5, 0.16, 0.5);
        }
      }
      // wall ribs (back)
      for (let i = -7; i <= 7; i++) g.box(tr(i * 1.1, 4, -6.98), 0.12, 8, 0.08);
      // catwalk on the back wall
      g.box(tr(0, 3.4, -6.3), 14, 0.08, 1.4);
      g.box(tr(0, 4.45, -5.62), 14, 0.05, 0.05);
      g.box(tr(0, 3.95, -5.62), 14, 0.04, 0.04);
      for (let i = -7; i <= 7; i++) g.box(tr(i, 3.95, -5.62), 0.04, 1.05, 0.04);
      // lamp cages
      for (const [x, y, z] of [
        [-4.6, 2.6, -6.95],
        [3.8, 2.6, -6.95],
      ] as const) {
        g.box(tr(x, y, z + 0.12), 0.34, 0.08, 0.24);
        g.torus(tr(x, y - 0.12, z + 0.22, Math.PI / 2, 0, 0), 0.26, 0.012, 12);
      }
      g.box(tr(-7.96, 3.1, 0.5), 0.12, 0.3, 0.3);
      // weapon rack frame on the right wall
      g.box(tr(7.95, 1.6, -2.5), 0.08, 2.6, 3.2);
    });
    this.build('lamps', glow, (g) => {
      g.cyl(tr(-4.6, 2.48, -6.75), 0.2, 0.16, 0.18, 12);
      g.cyl(tr(3.8, 2.48, -6.75), 0.2, 0.16, 0.18, 12);
      g.box(tr(-7.86, 3.1, 0.5), 0.05, 0.18, 0.18);
      // platform light strip
      g.torus(tr(0, 0.07, 0), 2.32, 0.02, 48);
    });
    // high windows (left wall) — emissive panes
    this.build('windows', windowMat, (g) => {
      for (let i = -3; i <= 2; i++) g.box(tr(-7.98, 6.4, i * 2.4 + 1), 0.04, 1.4, 1.8);
    });
    // platform under the operator
    this.build('platform', steel, (g) => {
      g.cyl(tr(0, 0.03, 0), 2.4, 2.45, 0.06, 48);
      g.cyl(tr(0, 0.065, 0), 2.1, 2.1, 0.012, 48);
    });
    // props: crates, barrels, workbench
    this.build('crates', crate, (g) => {
      g.box(tr(-4.2, 0.45, -3.8, 0, 0.2, 0), 1.2, 0.9, 0.9);
      g.box(tr(-4.1, 1.2, -3.85, 0, 0.32, 0), 0.9, 0.6, 0.7);
      g.box(tr(-2.9, 0.35, -4.5, 0, -0.1, 0), 0.9, 0.7, 0.7);
      g.box(tr(4.8, 0.5, -3.2, 0, -0.25, 0), 1.6, 1.0, 1.0);
      g.box(tr(5.9, 0.4, -1.8, 0, 0.4, 0), 0.8, 0.8, 0.8);
      for (const [x, z] of [
        [-5.6, -2.2],
        [-5.1, -1.6],
      ] as const)
        g.cyl(tr(x, 0.45, z), 0.58, 0.58, 0.9, 16);
      // workbench (back right)
      g.box(tr(3.3, 0.92, -5.9), 2.4, 0.06, 0.9);
      g.box(tr(2.2, 0.45, -5.9), 0.06, 0.9, 0.8);
      g.box(tr(4.4, 0.45, -5.9), 0.06, 0.9, 0.8);
    }, true, true);
    // light shafts (additive) from the windows towards the floor
    const shaftMat = this.assets.effectMaterial('menu:shaft', this.assets.sprite('soft', 64), new Color3(0.42, 0.36, 0.26), { additive: true, alpha: 0.11 });
    shaftMat.backFaceCulling = false;
    const sg = new GeoBatch(1);
    for (let i = -3; i <= 2; i++) {
      const z = i * 2.4 + 1;
      // slanted quad from the window down-right
      sg.plane(tr(-4.6, 3.6, z + 0.4, 0, Math.PI / 2, 0.9), 2.2, 9.5);
    }
    const shafts = sg.build('menu:shafts', this.scene, shaftMat, null);
    if (shafts) {
      shafts.isPickable = false;
      shafts.applyFog = false;
    }
    // drifting dust in the light (cheap: a few billboards)
    const dustMat = this.assets.effectMaterial('menu:dust', this.assets.sprite('soft', 32), new Color3(0.55, 0.48, 0.36), { additive: true, alpha: 0.5 });
    const dust = new GeoBatch(1);
    for (let i = 0; i < 70; i++) {
      const x = -6 + Math.random() * 7;
      const y = 0.3 + Math.random() * 5;
      const z = -5 + Math.random() * 9;
      const s = 0.015 + Math.random() * 0.02;
      dust.plane(tr(x, y, z, Math.random() * 3, Math.random() * 3, 0), s, s);
    }
    const dm = dust.build('menu:dust', this.scene, dustMat, null);
    if (dm) {
      dm.isPickable = false;
      this.scene.onBeforeRenderObservable.add(() => {
        dm.position.y = Math.sin(this.time * 0.1) * 0.15;
        dm.position.x = Math.sin(this.time * 0.07) * 0.2;
      });
    }
  }

  private buildMarker(): Mesh | null {
    const g = new GeoBatch(1);
    g.torus(tr(0, 0, 0, Math.PI / 2, 0, 0), 0.06, 0.004, 32);
    g.torus(tr(0, 0, 0, Math.PI / 2, 0, 0), 0.085, 0.0015, 32);
    const mat = this.assets.material('menu:marker', { color: '#ffb347', emissive: '#ffb347', emissiveIntensity: 2.5, unlit: true, fog: false });
    const m = g.build('menu:marker', this.scene, mat, null);
    if (!m) return null;
    m.billboardMode = Mesh.BILLBOARDMODE_ALL;
    m.isPickable = false;
    m.renderingGroupId = 1;
    m.setEnabled(false);
    return m;
  }

  // ================================================================== subject

  private rebuildAvatar(): void {
    if (!this.built) return;
    if (!this.avatar) {
      this.avatar = new PlayerAvatar(this.scene, this.assets, this.cosmetics, this.operator, 'self', { lod: 0, weaponLod: 0, castShadows: true });
    } else {
      this.avatar.setCosmetics(this.cosmetics, this.operator);
    }
    this.avatar.setWeapon(this.weaponArgs.def, this.weaponArgs.atts, this.weaponArgs.camo);
  }

  private rebuildDisplay(): void {
    if (!this.built) return;
    this.display?.dispose();
    const w = buildWeaponMesh(this.scene, this.weaponArgs.def, this.weaponArgs.atts, this.weaponArgs.camo, this.assets, { lod: 0, flashlightLight: false });
    w.root.parent = this.displaySpin;
    // centre the weapon on its bounding box
    const L = w.layout;
    w.root.position.set(0, -(L.yMin + L.yMax) / 2, -(L.zMin + L.zMax) / 2);
    for (const m of w.meshes) {
      m.receiveShadows = true;
      this.shadowGen?.addShadowCaster(m);
    }
    w.setEnabled(this.mode === 'weapon');
    this.display = w;
    if (this.highlightSlot) this.highlightAttachmentSlot(this.highlightSlot);
    void awaitWeaponModel(this.assets, this.weaponArgs.def.id, this.weaponArgs.atts, 0)?.then((ok) => {
      if (ok && !this.disposed && this.display === w) this.rebuildDisplay();
    });
  }

  /** Operator cosmetics. `operator` defaults to OPERATOR_BY_ID[cosmetics.operator]. */
  setOperator(cosmetics: PlayerCosmetics, operator?: OperatorDef | null): void {
    this.cosmetics = { ...cosmetics };
    this.operator = operator ?? OPERATOR_BY_ID[cosmetics.operator] ?? this.operator;
    this.rebuildAvatar();
  }

  /**
   * Equipped weapon. Accepts (def, attachments, camo) or a WeaponLoadout {weaponId, attachments: ids, camo: id}.
   */
  setWeapon(def: WeaponDef | WeaponLoadout, attachments: readonly AttachmentDef[] = [], camo: CamoDef | null = null): void {
    let d: WeaponDef | undefined;
    let atts: AttachmentDef[];
    let c: CamoDef | null;
    if ('weaponId' in def) {
      d = WEAPON_BY_ID[def.weaponId];
      atts = def.attachments.map((id) => ATTACHMENT_BY_ID[id]).filter((a): a is AttachmentDef => !!a);
      c = CAMO_BY_ID[def.camo] ?? null;
    } else {
      d = def;
      atts = [...attachments];
      c = camo;
    }
    if (!d) return;
    const prev = this.weaponArgs;
    const sameGeo = prev.def.id === d.id && prev.atts.map((a) => a.id).sort().join() === atts.map((a) => a.id).sort().join();
    this.weaponArgs = { def: d, atts, camo: c };
    if (sameGeo) {
      this.display?.setCamo(c);
      this.avatar?.setWeaponCamo(c);
      return;
    }
    this.avatar?.setWeapon(d, atts, c);
    this.rebuildDisplay();
  }

  setMode(mode: MenuSceneMode): void {
    this.mode = mode;
    this.userYaw = 0;
    this.userPitch = 0;
    this.userZoom = 1;
    const weapon = mode === 'weapon';
    this.display?.setEnabled(weapon);
    if (this.avatar) this.avatarState.visible = !weapon;
    if (!weapon) this.highlightAttachmentSlot(null);
    this.lastInputAt = -10;
  }

  getMode(): MenuSceneMode {
    return this.mode;
  }

  /** Focus the armory camera on an attachment slot and show a marker (null = clear). */
  highlightAttachmentSlot(slot: AttachmentSlot | string | null): void {
    this.highlightSlot = (slot as AttachmentSlot | null) ?? null;
    if (!this.marker) return;
    const anchor = slot && this.display ? this.display.slotAnchors[slot as AttachmentSlot] : undefined;
    this.marker.setEnabled(!!anchor && this.mode === 'weapon');
    if (anchor) this.marker.parent = anchor;
  }

  // ================================================================== input

  /** Drag = rotate (operator) / orbit (weapon); wheel = zoom (weapon). Returns the detach function. */
  attachInput(el: HTMLElement): () => void {
    this.detachInput();
    let dragging = false;
    let lx = 0;
    let ly = 0;
    const down = (e: PointerEvent): void => {
      if (e.button !== 0) return;
      dragging = true;
      lx = e.clientX;
      ly = e.clientY;
      el.setPointerCapture?.(e.pointerId);
      this.lastInputAt = this.time;
    };
    const move = (e: PointerEvent): void => {
      if (!dragging) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      this.lastInputAt = this.time;
      if (this.mode === 'weapon') {
        this.userYaw += dx * 0.008;
        this.userPitch = clamp(this.userPitch + dy * 0.005, -0.5, 0.9);
      } else {
        this.operatorTurnGoal += dx * 0.01;
      }
    };
    const up = (e: PointerEvent): void => {
      dragging = false;
      el.releasePointerCapture?.(e.pointerId);
    };
    const wheel = (e: WheelEvent): void => {
      if (this.mode !== 'weapon') return;
      e.preventDefault();
      this.userZoom = clamp(this.userZoom * Math.exp(e.deltaY * 0.0012), 0.45, 1.8);
      this.lastInputAt = this.time;
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    this.detachFn = () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel);
    };
    return () => this.detachInput();
  }

  detachInput(): void {
    this.detachFn?.();
    this.detachFn = null;
  }

  // ================================================================== frame

  private snapCamera(): void {
    const p = PRESETS[this.mode];
    this.camYaw = p.yaw;
    this.camPitch = p.pitch;
    this.camDist = p.dist;
    this.camShift = p.shift;
    this.camHeight = p.height;
    this.update(0);
  }

  update(dtMs: number): void {
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    this.time += dt;
    const t = this.time;
    const mode = this.mode;
    const p = PRESETS[mode];
    const idle = t - this.lastInputAt > 4;

    // ---- operator idle + inspect
    const av = this.avatar;
    if (av) {
      this.operatorTurn = damp(this.operatorTurn, this.operatorTurnGoal, 6, dt);
      if (idle) this.operatorTurnGoal = damp(this.operatorTurnGoal, 0, 0.6, dt);
      const st = this.avatarState;
      st.yaw = -0.38 + this.operatorTurn + sinNoise(t * 0.12, 5) * 0.05;
      st.pitch = -0.08 + sinNoise(t * 0.2, 9) * 0.04;
      st.visible = mode !== 'weapon';
      if (st.visible && t > this.nextInspect) {
        av.playGesture('inspect');
        this.nextInspect = t + 10 + Math.random() * 6;
      }
      av.update(dtMs, st);
    }

    // ---- armory turntable
    let focus: Vector3 | null = null;
    if (mode === 'weapon' && this.display) {
      const spinning = idle && !this.highlightSlot;
      if (spinning) this.spin += dt * 0.35;
      const ry = this.highlightSlot ? 0 : this.spin;
      this.displaySpin.rotation.y = damp(this.displaySpin.rotation.y, Math.PI / 2 + Math.sin(ry) * 0.6 + ry * 0, 3, dt);
      this.displaySpin.rotation.x = 0;
      if (this.highlightSlot && this.display) {
        const a = this.display.slotAnchors[this.highlightSlot];
        if (a) {
          a.computeWorldMatrix(true);
          focus = a.getAbsolutePosition();
        }
      }
      if (this.marker?.isEnabled()) {
        const s = 1 + Math.sin(t * 5) * 0.12;
        this.marker.scaling.set(s, s, s);
      }
    }

    // ---- camera
    const len = this.display ? this.display.layout.zMax - this.display.layout.zMin : 0.9;
    const goalDist = (mode === 'weapon' ? Math.max(0.9, len * 1.8) * (this.highlightSlot ? 0.55 : 1) : p.dist) * this.userZoom;
    this.camDist = damp(this.camDist, goalDist, 3, dt);
    this.camYaw = damp(this.camYaw, p.yaw + this.userYaw, 4, dt);
    this.camPitch = damp(this.camPitch, p.pitch + this.userPitch, 4, dt);
    this.camShift = damp(this.camShift, mode === 'weapon' ? (this.highlightSlot ? 0.06 : len * 0.2) : p.shift, 3, dt);
    this.camHeight = damp(this.camHeight, p.height, 3, dt);
    this.camera.fov = damp(this.camera.fov, p.fov, 3, dt);
    const drift = mode === 'background' ? 1 : mode === 'operator' ? 0.6 : 0.25;
    const yaw = this.camYaw + Math.sin(t * 0.09) * 0.06 * drift;
    const pitch = this.camPitch + Math.sin(t * 0.13 + 1) * 0.02 * drift;
    const center = mode === 'weapon' ? this.displayRoot.position : this.vecTmp.set(SUBJECT.x, this.camHeight, SUBJECT.z);
    this.camTargetGoal.copyFrom(focus ?? center);
    this.camTarget.x = damp(this.camTarget.x, this.camTargetGoal.x, 4, dt);
    this.camTarget.y = damp(this.camTarget.y, this.camTargetGoal.y, 4, dt);
    this.camTarget.z = damp(this.camTarget.z, this.camTargetGoal.z, 4, dt);
    if (dtMs === 0) this.camTarget.copyFrom(this.camTargetGoal);
    // orbit position (camera on +Z looking back at the subject)
    const cp = Math.cos(pitch);
    const off = this.vecTmp2.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp).scaleInPlace(this.camDist);
    const pos = this.camTarget.add(off);
    // shift framing: subject right of centre → move camera + look point to screen-left
    const fwd = off.scale(-1).normalize();
    const right = Vector3.Cross(UP, fwd).normalize();
    const shift = right.scale(-this.camShift);
    pos.addInPlace(shift);
    pos.y += Math.sin(t * 0.21) * 0.02 * drift;
    this.camera.position.copyFrom(pos);
    this.camera.setTarget(this.camTarget.add(shift));

    // ---- practical lights flicker (subtle)
    for (const pr of this.practicals) {
      const f = 1 + sinNoise(t * 3 + pr.seed, pr.seed) * 0.04 + (Math.sin(t * 37 + pr.seed) > 0.995 ? -0.25 : 0);
      pr.light.intensity = pr.base * f;
    }
  }

  private readonly vecTmp = new Vector3();
  private readonly vecTmp2 = new Vector3();

  /** Renders the scene (only needed with a raw Babylon engine; GameEngine renders automatically). */
  render(): void {
    if (!this.disposed) this.scene.render();
  }

  /** Approximate draw calls of the last frame (Babylon instrumentation not required). */
  activeMeshCount(): number {
    return this.scene.getActiveMeshes().length;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.detachInput();
    if (this.ge && this.ownsLoop) {
      if (this.ge.activeScene === this.scene) {
        this.ge.setFrameCallback(null);
        this.ge.setScene(null);
      }
    }
    this.avatar?.dispose();
    this.display?.dispose();
    setSceneShadowGenerator(this.scene, null);
    this.assets.dispose();
    this.scene.dispose();
  }
}

