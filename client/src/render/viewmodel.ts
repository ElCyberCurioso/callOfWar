/**
 * First-person viewmodel: arms (sleeves, multi-part gloves with fingers, watch) holding the active
 * weapon. Idle, steps, sprint, aiming, shots, rifle reloads and inspection are clips made in Blender (fpClips.ts) laid
 * over springs for the look sway; without the clips, or for other mechanisms, the movement is procedural.
 *
 * Rendering: a SECOND camera (`vm.camera`) parented to the world camera renders only the
 * VIEWMODEL_LAYER after the world, with the depth buffer cleared → the weapon never clips into
 * walls, and it has its own FOV (gfx.viewmodelFov). The constructor appends it to
 * `scene.activeCameras` ([world, vm]); meshes of the viewmodel use layerMask VIEWMODEL_LAYER, which
 * the world camera (default mask 0x0FFFFFFF) does not draw. Shadow maps / render targets are
 * rendered once per frame (scene level), so the second camera is cheap (~10 draw calls).
 * Glow layers / world post-processes should be bound to the world camera only.
 *
 *   const vm = new ViewModel(scene, worldCamera, assets, gfx);
 *   vm.setWeapons({ def, attachments, camo }, { def: pistol, attachments: [], camo: null });
 *   vm.onShot = (e) => effects.muzzleFlash(e.pos, e.dir, e.suppressed);
 *   // per frame, after moving the world camera:
 *   vm.update(dtMs, input);
 *   // when the sim fires:
 *   vm.fire();
 */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Camera } from '@babylonjs/core/Cameras/camera';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Observer } from '@babylonjs/core/Misc/observable';
import type { AttachmentDef, CamoDef, WeaponDef } from '@zf/shared/types/content';
import type { AssetManager } from '../engine/assets';
import { horizontalFovToVerticalRad, type GraphicsSettings } from '../engine/graphicsSettings';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { setSceneGlowCamera } from './sceneRegistry';
import { GeoBatch, tr, under } from './geo';
import { Rig, type BoneSpec } from './avatar/rig';
import { useCheapMaterials } from '../engine/graphicsSettings';
import { buildFpArms } from './avatar/fpArms';
import { accentMat, gearMat, glovesMat, grenadeMat, metalMat, paintVertex, bakedArmsMat, onDemand, sleeveMat, type AvatarMatKey } from './avatar/amat';
import type { Material } from '@babylonjs/core/Materials/material';
import { awaitWeaponModel } from './weapon/baked';
import { FP_HAND_BONES } from './avatar/fpHand';
import { palmAt } from './weapon/bodies';
import { buildWeaponMesh, type WeaponMesh } from './weaponModel';
import { deviceHand, deviceHandTurn, HeldDevice, type DeviceKind } from './weapon/heldDevice';
import { HeldGrenade } from './weapon/heldGrenade';
import { FP, fpClips, sampleFp, type FpClip, type FpClips, type FpCue } from './fpClips';
import { StepClock } from './stepClock';
import { solveTwoBone, quatRotX } from '../animation/ik';
import { Spring } from '../animation/spring';
import { bump, clamp, clamp01, damp, easeInOutCubic, easeOutQuad, lerp, sinNoise, smoothstep, window01 } from '../animation/easing';

/** Layer of every viewmodel mesh (rendered only by the viewmodel camera). */
export const VIEWMODEL_LAYER = 0x10000000;
/** Mask the world camera should keep (Babylon default) so it never draws the viewmodel. */
export const WORLD_LAYER_MASK = 0x0fffffff;

export interface ViewModelWeapon {
  def: WeaponDef;
  attachments: readonly AttachmentDef[];
  camo: CamoDef | null;
}

export interface ViewModelInput {
  /** Slot to show (0 primary, 1 secondary). */
  activeSlot: 0 | 1;
  /** Aim-down-sights blend 0..1 (from the sim). */
  adsT: number;
  /** Horizontal speed (m/s). */
  moveSpeed: number;
  sprinting: boolean;
  sliding: boolean;
  crouched: boolean;
  prone: boolean;
  airborne: boolean;
  /** Downward impact speed (m/s) on the frame the player landed; omit/0 otherwise. */
  landed?: number;
  /** The player put a foot down since the last frame: keeps the bob on the beat of the footsteps. */
  stepped?: boolean;
  /** Reload progress 0..1, null when not reloading. */
  reloadT: number | null;
  /** Empty reload (chamber / bolt / slide release added). */
  reloadEmpty: boolean;
  /** Magazine empty: the bolt stays back. */
  dry?: boolean;
  /**
   * Weapon switch progress 0..1, null when idle. 0..0.5 lowers the previously shown weapon,
   * 0.5..1 raises `activeSlot`.
   */
  switchT: number | null;
  /** The weapon being raised was never in these hands: once up, it is chambered. */
  switchFresh?: boolean;
  /** Climbing progress 0..1 or null: the left hand goes to the ledge. */
  mantleT?: number | null;
  /** Both hands on the bomb (planting or defusing). */
  working?: boolean;
  /** Inspect progress 0..1 or null. */
  inspectT: number | null;
  /** Melee (weapon bash) progress 0..1 or null. */
  meleeT: number | null;
  /** Grenade throw (left arm) progress 0..1 or null. Release at ≈0.42. */
  throwT: number | null;
  /** Equipment id of what is being thrown (default: the fragmentation grenade). */
  throwKind?: string;
  /** Length of the throw (s, default 0.65). */
  throwSec?: number;
  /** Killstreak, ability or detonator in the left hand: progress 0..1 or null. Its effect happens at ≈0.62. */
  deviceT?: number | null;
  deviceKind?: DeviceKind;
  /** Streak or ability id: what its screen shows. */
  deviceVariant?: string;
  /** Length of the gesture (s). */
  deviceSec?: number;
  /** Look delta this frame (rad, + = right / up) for sway. */
  lookDeltaYaw: number;
  lookDeltaPitch: number;
  reduceMotion: boolean;
  /** Hide the viewmodel (dead, spectating, scoped, menus). */
  hidden: boolean;
}

export interface ViewModelShot {
  /** Muzzle position/direction in WORLD space, corrected for the FOV difference so that world-camera effects line up on screen. */
  pos: Vector3;
  dir: Vector3;
  /** Ejection port (world, FOV-corrected) and ejection direction. */
  ejectPos: Vector3;
  ejectDir: Vector3;
  /** Raw viewmodel muzzle node (VIEWMODEL_LAYER space) for effects rendered by the VM camera. */
  muzzleNode: TransformNode;
  suppressed: boolean;
  slot: 0 | 1;
}

export interface AdsInfo {
  reticle: WeaponMesh['reticle'];
  /** High-magnification optic: HUD draws a scope overlay; the viewmodel hides near full ADS. */
  scoped: boolean;
  /** FOV multiplier of the optic (null = use WeaponStats.adsZoom). */
  opticZoom: number | null;
  /** True while the viewmodel is hidden for the scope overlay. */
  scopeOverlay: boolean;
  /** How much of the view belongs to the inside of the scope (ui/hud/scopeView.ts), 0..1. */
  scopeT: number;
  /** Radius of its lens on the screen, as a share of half its height. */
  scopeRadius: number;
}

const THROW_SEC = 0.65;

const UA = 0.42;
const FA = 0.4;
const VM_BONES: readonly BoneSpec[] = [
  { name: 'upperArmR', parent: null, x: 0.2, y: -0.32, z: 0.12 },
  { name: 'foreArmR', parent: 'upperArmR', x: 0, y: -UA, z: 0 },
  { name: 'handR', parent: 'foreArmR', x: 0, y: -FA, z: 0 },
  { name: 'upperArmL', parent: null, x: -0.12, y: -0.32, z: 0.2 },
  { name: 'foreArmL', parent: 'upperArmL', x: 0, y: -UA, z: 0 },
  { name: 'handL', parent: 'foreArmL', x: 0, y: -FA, z: 0 },
  ...FP_HAND_BONES,
];

interface Pose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}
const pose = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Pose => ({ x, y, z, rx, ry, rz });
function addPose(o: Pose, p: Pose, w: number): void {
  o.x += p.x * w;
  o.y += p.y * w;
  o.z += p.z * w;
  o.rx += p.rx * w;
  o.ry += p.ry * w;
  o.rz += p.rz * w;
}

/** Hip hold: right wrist (gripR anchor) position + weapon rotation, camera space. */
/** Moment of a pistol's empty reload in which the slide goes home. */
const SLIDE_RELEASE = 0.83;
const HIP_LONG = pose(0.17, -0.235, 0.6, 0.0, -0.045, 0.03);
const HIP_HAND = pose(0.12, -0.2, 0.62, 0.0, -0.035, 0.0);
/** Turn of the left hand (camera space): carrying a grenade, flat on a ledge, and working on something below. */
const CARRY_TURN = Quaternion.RotationYawPitchRoll(-0.3, -1.3, -0.2);
const turned = (palm: readonly [number, number, number], fingers: readonly [number, number, number]): Quaternion => {
  const a = palmAt([0, 0, 0], palm, fingers);
  return Quaternion.RotationYawPitchRoll(a.ry, a.rx, a.rz);
};
const LEDGE_TURN = turned([0.1, -1, 0.2], [0.3, 0.2, 1]);
const WORK_TURN = turned([0.3, -1, 0.3], [0.5, -0.1, 1]);
/** Mark of a bolt action's reload by which the new magazine is home. */
const BOLT_MAG = 0.7;
/** Left wrist at the magazine pouch, below the view (camera space). */
const POUCH = pose(-0.17, -0.5, 0.2, -0.35, 0.25, 0.9);
const SPRINT_LONG = pose(-0.03, -0.035, -0.06, 0.42, -0.85, 0.5);
const SPRINT_HAND = pose(-0.03, -0.07, -0.1, 0.95, -0.25, 0.1);

/** Where the weapon goes when it is put away and where it comes from (offsets from the hold). */
const STOW_LONG = pose(0.05, -0.27, -0.1, 0.75, -0.4, 0.6);
const STOW_HAND = pose(0.07, -0.26, -0.2, 1.2, 0.1, 0.12);
const DRAW_LONG = pose(-0.03, -0.27, -0.12, 0.75, -0.6, 0.4);
const DRAW_HAND = pose(0.08, -0.27, -0.22, 1.15, 0.12, -0.1);
/** A weapon that was not in the hands is home by this share of the draw; the rest is to chamber it. */
const FRESH_HOME = 0.62;
/** Left hand while it holds nothing: down, out of the view. */
const HAND_AWAY = new Vector3(-0.22, -0.52, 0.2);

/** Viewmodel FOV (deg) at full ADS, whatever the player's viewmodel FOV is: sights are designed for it. */
const ADS_VM_FOV = 68;

interface Slot {
  spec: ViewModelWeapon;
  key: string;
  w: WeaponMesh;
  /** Reticle sprite of the mounted optic. */
  ret: Mesh | null;
}

/** 0..1 that goes a little past the mark and settles on it. */
function settle(t: number): number {
  return t <= 0 ? 0 : t < 0.7 ? 1.06 * easeOutQuad(smoothstep(0, 0.7, t)) : 1 + 0.06 * (1 - smoothstep(0.7, 1, t));
}

function specKey(s: ViewModelWeapon): string {
  return `${s.def.id}|${s.attachments.map((a) => a.id).sort().join(',')}`;
}

export class ViewModel {
  readonly camera: TargetCamera;
  /** Camera-space root of the viewmodel. */
  readonly root: TransformNode;
  /** Pose node: origin = the active weapon's ADS eye point. */
  readonly gunPivot: TransformNode;
  private readonly recoilNode: TransformNode;
  private readonly armsRoot: TransformNode;
  private readonly rig: Rig;
  private armMeshes: Mesh[] = [];
  /** Simple grenade, for when the model of the held one is not there. */
  private grenade: Mesh | null = null;
  private held: HeldGrenade | null = null;
  private slots: [Slot | null, Slot | null] = [null, null];
  /** Weapon that was taken away (Gun Game) and is still in the hands while it is put down. */
  private outgoing: Slot | null = null;
  private chamberPrev = 0;
  private workW = 0;
  /** One of each kind, kept: making one compiles shaders and draws its screen. */
  private readonly devices = new Map<DeviceKind, HeldDevice>();
  private device: HeldDevice | null = null;
  private deviceOn = false;
  private readonly deviceTurn = new Quaternion();
  private deviceOf(kind: DeviceKind): HeldDevice | null {
    let d = this.devices.get(kind) ?? null;
    if (!d) {
      d = HeldDevice.create(this.assets, this.scene, this.rig.node('handL'), VIEWMODEL_LAYER, kind);
      if (d) this.devices.set(kind, d);
    }
    return d;
  }

  /** Makes ahead what this player can bring out, so that the first use costs nothing. */
  prepareDevices(kinds: Iterable<DeviceKind>): void {
    for (const k of kinds) this.deviceOf(k);
  }

  /** How far the eyes go down to what the left hand holds (rad). */
  gaze = 0;
  private shown: 0 | 1 = 0;
  private hipPivot = new Vector3();
  private hipRot = new Vector3();
  private fovDeg: number;
  private reduceMotion = false;
  private hidden = false;
  private disposed = false;
  private sleeveColor = '#3a3f44';
  private gloveColor = '#2b2f33';
  private accentColor = '#c8902e';
  private beforeRender: Observer<Scene> | null = null;
  private scopeHidden = false;
  private scopeT = 0;
  private scopeRadius = 0.75;
  private readonly keyLight: DirectionalLight;
  private readonly rimLight: DirectionalLight;
  private moodSrc: HemisphericLight | null | undefined = undefined;
  /** Called by fire() with world-aligned muzzle/eject info. */
  onShot: ((e: ViewModelShot) => void) | null = null;
  /** Moments of the reload and inspection clips that sound (magazine out / in, palm, bolt). Not called without clips. */
  onReloadCue: ((cue: FpCue) => void) | null = null;

  // animation state
  private t = 0;
  private readonly steps = new StepClock();
  private bobW = 0;
  /** Sprint carry: the turn of the weapon arrives after its travel, and both overshoot a little. */
  private readonly sprintP = new Spring(0, 95, 0.66);
  private readonly sprintR = new Spring(0, 62, 0.6);
  private sprintW = 0;
  private slideW = 0;
  private crouchW = 0;
  private proneW = 0;
  private airW = 0;
  private ads = 0;
  private adsPrev = 0;
  /** Weight of the aiming clip (raising) and seconds since the sight reached the eye (-1: not there). */
  private adsK = 0;
  private adsHold = -1;
  private cycleT = -1;
  private cycleDur = 0.6;
  private slideKick = 0;
  /** Seconds since the last shot, for the firing clip (-1: over). */
  private shotT = -1;
  private reloadPrev = -1;
  /** Null until the file has arrived (and always on the presets without models). */
  private get clips(): FpClips | null {
    return fpClips(this.assets.model('fpanim'));
  }
  private readonly fp = new Float32Array(FP.N);
  /** Channels of the reload / inspection being played, and what was left of an interrupted one. */
  private readonly act = new Float32Array(FP.N);
  private readonly left = new Float32Array(FP.N);
  private actKind: 0 | 1 | 2 = 0;
  private leftT = 1;
  /** Kick still in the weapon when the next shot goes off. */
  private readonly kick = new Float32Array(6);
  private kickK = 1;
  private readonly palm = new Float32Array(6);
  private inspecting = false;
  private inspections = 0;
  private wasCrouched = false;
  private wasSwitching = false;
  private readonly pouch = new Matrix();
  private readonly kickZ = new Spring(0, 420, 0.6);
  private readonly kickRx = new Spring(0, 380, 0.5);
  private readonly kickRy = new Spring(0, 300, 0.55);
  private readonly kickRz = new Spring(0, 260, 0.5);
  private readonly swayX = new Spring(0, 90, 0.75);
  private readonly swayY = new Spring(0, 90, 0.75);
  private readonly swayRoll = new Spring(0, 80, 0.7);
  private readonly landY = new Spring(0, 140, 0.55);
  private seed = 1;

  // scratch
  private readonly cur = pose();
  private readonly tmpP = pose();
  private readonly mA = new Matrix();
  private readonly mB = new Matrix();
  private readonly mC = new Matrix();
  private readonly mD = new Matrix();
  private readonly vA = new Vector3();
  private readonly vB = new Vector3();
  private readonly vC = new Vector3();
  private readonly qA = new Quaternion();
  private readonly qB = new Quaternion();
  private readonly qC = new Quaternion();
  private readonly sc = new Vector3();
  private readonly poleR = new Vector3(0.7, -1, -0.15);
  private readonly poleL = new Vector3(-0.7, -1, -0.1);
  private readonly shot: ViewModelShot;

  constructor(
    readonly scene: Scene,
    readonly worldCamera: Camera,
    private readonly assets: AssetManager,
    gfx: GraphicsSettings,
  ) {
    this.fovDeg = gfx.viewmodelFov;
    Quaternion.RotationYawPitchRollToRef(POUCH.ry, POUCH.rx, POUCH.rz, this.qA);
    Matrix.ComposeToRef(Vector3.OneReadOnly, this.qA, new Vector3(POUCH.x, POUCH.y, POUCH.z), this.pouch);
    this.reduceMotion = gfx.reduceMotion;
    const cam = new TargetCamera('viewmodel:cam', Vector3.Zero(), scene, false);
    cam.parent = worldCamera;
    cam.rotation.set(0, 0, 0);
    cam.minZ = 0.012;
    cam.maxZ = 12;
    cam.layerMask = VIEWMODEL_LAYER;
    cam.fov = horizontalFovToVerticalRad(this.fovDeg);

    this.camera = cam;
    if ((worldCamera.layerMask & VIEWMODEL_LAYER) !== 0) worldCamera.layerMask = worldCamera.layerMask & ~VIEWMODEL_LAYER;
    this.attachCamera();

    // Viewmodel-only light rig, fixed to the camera: a soft key from the upper left and a rim from
    // the front right that draws the top edges. Colour and strength follow the map (updateMood).
    const rig = (name: string, x: number, y: number, z: number): DirectionalLight => {
      const l = new DirectionalLight(name, new Vector3(x, y, z).normalize(), scene);
      l.parent = cam;
      l.includeOnlyWithLayerMask = VIEWMODEL_LAYER;
      l.shadowEnabled = false;
      return l;
    };
    this.keyLight = rig('vm-key', 0.55, -0.75, 0.6);
    this.rimLight = rig('vm-rim', -0.6, -0.55, -0.75);

    this.root = new TransformNode('viewmodel', scene);
    this.root.parent = cam;
    this.gunPivot = new TransformNode('viewmodel:gun', scene);
    this.gunPivot.parent = this.root;
    this.gunPivot.rotationQuaternion = Quaternion.Identity();
    this.recoilNode = new TransformNode('viewmodel:recoil', scene);
    this.recoilNode.parent = this.gunPivot;
    this.recoilNode.rotationQuaternion = Quaternion.Identity();
    this.armsRoot = new TransformNode('viewmodel:arms', scene);
    this.armsRoot.parent = this.root;
    this.rig = new Rig(scene, 'vmarms', this.armsRoot, VM_BONES);
    this.buildArms();
    this.shot = {
      pos: new Vector3(),
      dir: new Vector3(0, 0, 1),
      ejectPos: new Vector3(),
      ejectDir: new Vector3(1, 0, 0),
      muzzleNode: this.gunPivot,
      suppressed: false,
      slot: 0,
    };
    // keep the world camera as the scene's "main" camera for picking/audio after multi-camera renders
    this.beforeRender = scene.onAfterRenderObservable.add(() => {
      if (scene.activeCamera === this.camera) scene.activeCamera = this.worldCamera;
    });
  }

  /** (Re)inserts the viewmodel camera after the world camera in scene.activeCameras. */
  attachCamera(): void {
    const s = this.scene;
    const list = s.activeCameras && s.activeCameras.length > 0 ? s.activeCameras.filter((c) => c !== this.camera) : [this.worldCamera];
    if (!list.includes(this.worldCamera)) list.unshift(this.worldCamera);
    const wi = list.indexOf(this.worldCamera);
    list.splice(wi + 1, 0, this.camera);
    s.activeCameras = list;
    setSceneGlowCamera(s, this.worldCamera);
    if (!s.activeCamera || s.activeCamera === this.camera) s.activeCamera = this.worldCamera;
  }

  /** Tints and scales the rig from the map's lights (looked up again when the map changes). */
  private updateMood(): void {
    const hemi = this.scene.getLightByName('map-hemi') as HemisphericLight | null;
    if (hemi === this.moodSrc) return;
    this.moodSrc = hemi;
    const sun = this.scene.getLightByName('map-sun');
    const y = (c: Color3): number => Math.max(1e-3, 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
    // hue of a light, half way to white
    const hue = (c: Color3 | undefined, k: number): Color3 => {
      if (!c) return Color3.White();
      const l = y(c);
      return new Color3(1 - k + (k * c.r) / l, 1 - k + (k * c.g) / l, 1 - k + (k * c.b) / l);
    };
    const day = clamp01((sun?.intensity ?? 1) / 2);
    this.keyLight.diffuse = hue(sun?.diffuse, 0.5);
    this.keyLight.specular = this.keyLight.diffuse.scale(0.8);
    this.keyLight.intensity = lerp(0.5, 0.65, day);
    this.rimLight.diffuse = hue(hemi?.diffuse, 0.7);
    this.rimLight.specular = this.rimLight.diffuse;
    this.rimLight.intensity = lerp(0.8, 0.75, day);
  }

  // ================================================================ arms

  private buildArms(): void {
    for (const m of this.armMeshes) m.dispose(false, false);
    this.armMeshes = [];
    const a = this.assets;
    const mats = onDemand<Partial<Record<AvatarMatKey | 'arms', Material>>>({
      arms: () => bakedArmsMat(a),
      uniform: () => sleeveMat(a, this.sleeveColor),
      gloves: () => glovesMat(a, this.gloveColor),
      gear: () => gearMat(a),
      accent: () => accentMat(a, this.accentColor),
      metal: () => metalMat(a),
    });
    const rig = this.rig;
    const look = { uniform: this.sleeveColor, vest: this.sleeveColor, accent: this.accentColor, gloves: this.gloveColor, skin: '#c68f6a', helmet: 'none', mask: 'none' } as const;
    const parts = buildFpArms(a, rig, UA, FA, look).map((p) => ({ ...p, mat: mats[p.key] ?? gearMat(a) }));
    const bounds = { min: new Vector3(-1.5, -1.5, -1.5), max: new Vector3(1.5, 1.5, 1.5) };
    const meshes = rig.buildSkinned(parts, 'viewmodel:arms', bounds);
    for (const m of meshes) {
      m.layerMask = VIEWMODEL_LAYER;
      m.alwaysSelectAsActiveMesh = true;
      m.receiveShadows = true;
    }
    this.armMeshes = meshes;
    // grenade (left hand, shown during throws)
    this.held ??= HeldGrenade.create(a, this.scene, rig.node('handL'), VIEWMODEL_LAYER, 'frag');
    if (!this.grenade && !this.held) {
      // a white base: paint comes from the vertices
      const mat = grenadeMat(a);
      const cheap = useCheapMaterials(a.graphics);
      const shade = (r: number, gr: number, b: number): { color: Color3 } => {
        const c = paintVertex([r, gr, b], cheap);
        return { color: new Color3(c[0], c[1], c[2]) };
      };
      const olive = shade(0.1, 0.115, 0.062);
      const steel = shade(0.16, 0.16, 0.155);
      const g = new GeoBatch(a.uvScaleOf(mat.name));
      g.ellipsoid(tr(0, 0, 0), 0.058, 0.072, 0.058, 12, olive);
      g.cyl(tr(0, 0.045, 0), 0.026, 0.03, 0.03, 10, steel);
      g.box(tr(0.016, 0.03, 0, 0, 0, -0.35), 0.01, 0.06, 0.016, steel);
      g.torus(tr(-0.02, 0.062, 0, Math.PI / 2, 0, 0), 0.022, 0.004, 10, steel);
      const mesh = g.build('viewmodel:grenade', this.scene, mat, rig.node('handL'));
      if (mesh) {
        mesh.position.set(0.035, -0.095, 0.0);
        mesh.layerMask = VIEWMODEL_LAYER;
        mesh.alwaysSelectAsActiveMesh = true;
        mesh.setEnabled(false);
        this.grenade = mesh;
      }
    }
  }

  setGloves(color: string): void {
    this.gloveColor = color;
    if (this.assets.model('arms')) return this.buildArms(); // the paint is in the vertices
    const mat = glovesMat(this.assets, color);
    for (const m of this.armMeshes) if ((m.metadata as { matKey?: string } | null)?.matKey === 'gloves') m.material = mat;
  }

  /** Sleeve (uniform) colour, optional accent (patch/watch face). */
  setSleeves(color: string, accent?: string): void {
    this.sleeveColor = color;
    if (this.assets.model('arms')) {
      this.accentColor = accent ?? this.accentColor;
      return this.buildArms();
    }
    const mat = sleeveMat(this.assets, color);
    for (const m of this.armMeshes) if ((m.metadata as { matKey?: string } | null)?.matKey === 'uniform') m.material = mat;
    if (accent) {
      this.accentColor = accent;
      const am = accentMat(this.assets, accent);
      for (const m of this.armMeshes) if ((m.metadata as { matKey?: string } | null)?.matKey === 'accent') m.material = am;
    }
  }

  // ================================================================ weapons

  /**
   * Sets the primary/secondary weapons (rebuilds only what changed; camo-only changes are cheap). `keepShown`: the
   * weapon in the hands stays until the switch in progress has put it down.
   */
  setWeapons(primary: ViewModelWeapon | null, secondary: ViewModelWeapon | null, keepShown = false): void {
    const inHands = this.slots[this.shown];
    if (!keepShown) this.dropOutgoing();
    else if (!this.outgoing && inHands) {
      const next = [primary, secondary][this.shown];
      if (!next || specKey(next) !== inHands.key) {
        this.outgoing = inHands;
        this.slots[this.shown] = null;
      }
    }
    const specs = [primary, secondary] as const;
    for (const i of [0, 1] as const) {
      const spec = specs[i];
      const cur = this.slots[i];
      if (!spec) {
        cur?.w.dispose();
        this.slots[i] = null;
        continue;
      }
      const key = specKey(spec);
      if (cur && cur.key === key) {
        if ((cur.spec.camo?.id ?? null) !== (spec.camo?.id ?? null)) cur.w.setCamo(spec.camo);
        cur.spec = spec;
        continue;
      }
      cur?.w.dispose();
      const w = buildWeaponMesh(this.scene, spec.def, spec.attachments, spec.camo, this.assets, { viewmodel: true, lod: 0, layerMask: VIEWMODEL_LAYER });
      for (const m of w.meshes) m.receiveShadows = true;
      w.setEnabled(false);
      this.slots[i] = { spec, key, w, ret: w.meshes.find((m) => (m.metadata as { layer?: string } | null)?.layer === 'ret') ?? null };
      void awaitWeaponModel(this.assets, spec.def.id, spec.attachments, 0)?.then((ok) => {
        const now = this.slots[i];
        if (!ok || this.disposed || now?.w !== w) return;
        now.key = ''; // same weapon: build it again with its model
        this.setWeapons(this.slots[0]?.spec ?? null, this.slots[1]?.spec ?? null, this.outgoing !== null);
      });
    }
    this.showSlot(this.shown, true);
  }

  private dropOutgoing(): void {
    this.outgoing?.w.dispose();
    this.outgoing = null;
  }

  /** Active (shown) weapon mesh. */
  get weapon(): WeaponMesh | null {
    return this.outgoing?.w ?? this.slots[this.shown]?.w ?? null;
  }

  private showSlot(i: 0 | 1, force = false): void {
    if (!force && i === this.shown && this.slots[i]?.w.root.isEnabled()) return;
    this.shown = i;
    if (this.outgoing) {
      for (const s of this.slots) s?.w.setEnabled(false);
      return;
    }
    for (const j of [0, 1] as const) {
      const s = this.slots[j];
      if (!s) continue;
      const on = j === i;
      s.w.setEnabled(on && !this.hidden);
      if (on) {
        const w = s.w;
        w.root.parent = this.recoilNode;
        w.root.rotationQuaternion = Quaternion.Identity();
        const L = w.layout;
        // recoil pivot at the trigger hand; gunPivot origin = ADS eye point
        this.recoilNode.position.set(L.gripR.x - L.sightEye.x, L.gripR.y - L.sightEye.y, L.gripR.z - L.sightEye.z);
        w.root.position.set(-L.gripR.x, -L.gripR.y, -L.gripR.z);
        // hip pivot: places the trigger hand at the hip hold
        const hp = L.isHandgun ? HIP_HAND : HIP_LONG;
        this.hipRot.set(hp.rx, hp.ry, hp.rz);
        Quaternion.RotationYawPitchRollToRef(hp.ry, hp.rx, hp.rz, this.qA);
        this.vA.set(L.gripR.x - L.sightEye.x, L.gripR.y - L.sightEye.y, L.gripR.z - L.sightEye.z);
        this.vA.rotateByQuaternionToRef(this.qA, this.vB);
        this.hipPivot.set(hp.x - this.vB.x, hp.y - this.vB.y, hp.z - this.vB.z);
        this.cycleDur = clamp(60 / Math.max(1, s.spec.def.stats.rpm) * 0.85, 0.25, 0.95);
        this.cycleT = -1;
        this.seed = (this.seed * 16807) % 2147483647;
      }
    }
  }

  // ================================================================ events

  /** Shot feedback (recoil kick, slide/bolt cycling). Returns world-aligned muzzle info (shared object). */
  fire(intensity = 1): ViewModelShot {
    const w = this.weapon;
    const k = clamp(intensity, 0, 3) * (this.reduceMotion ? 0.6 : 1);
    const ads = this.ads;
    const vert = w ? clamp(w.def.stats.recoilVert, 0.2, 3) : 1;
    const heavy = w?.def.class === 'sniper' || w?.def.class === 'shotgun' ? 1.6 : 1;
    const r = sinNoise(this.t * 13.7, this.seed % 31);
    if (this.clips) {
      // the clip carries the kick (1-2 frames back, slow return); the springs, what no two shots share
      const c = this.clips.Fire;
      if (this.shotT >= 0) {
        const f = sampleFp(c, this.shotT / c.seconds, this.fp);
        for (let i = 0; i < 6; i++) this.kick[i]! += f[FP.gun + i]! * this.kickK;
      }
      this.kickK = k * heavy * (0.6 + 0.4 * vert);
      this.shotT = 0;
      this.kickRy.impulse(r * 0.17 * this.kickK * (1 - ads * 0.7));
      this.kickRz.impulse((r * 0.3 + 0.06) * this.kickK * (1 - ads * 0.5));
    } else {
      this.kickZ.impulse(-(0.55 + 0.25 * vert) * k * heavy * (1 - ads * 0.35));
      this.kickRx.impulse(-(0.16 + 0.12 * vert) * k * heavy * (1 - ads * 0.6));
      this.kickRy.impulse(r * 0.09 * k * (1 - ads * 0.7));
      this.kickRz.impulse((r * 0.16 + 0.05) * k * (1 - ads * 0.5));
    }
    if (w) {
      if (w.actionKind === 'slide' || w.reciprocating) this.slideKick = 1;
      if (w.actionKind === 'bolt' || w.actionKind === 'pump') this.cycleT = 0;
    }
    return this.computeShot();
  }

  private computeShot(): ViewModelShot {
    const s = this.shot;
    const w = this.weapon;
    s.slot = this.shown;
    s.suppressed = w?.suppressed ?? false;
    if (!w) {
      this.worldCamera.getWorldMatrix().getTranslationToRef(s.pos);
      return s;
    }
    s.muzzleNode = w.muzzle;
    this.toWorldAligned(w.muzzle, 0, 0, 1, s.pos, s.dir);
    this.toWorldAligned(w.eject, 1, 0.25, -0.15, s.ejectPos, s.ejectDir);
    this.onShot?.(s);
    return s;
  }

  /** Muzzle position/direction in world space, aligned with the world camera's projection. */
  getMuzzleWorld(): { pos: Vector3; dir: Vector3 } {
    const w = this.weapon;
    if (w) this.toWorldAligned(w.muzzle, 0, 0, 1, this.shot.pos, this.shot.dir);
    return { pos: this.shot.pos, dir: this.shot.dir };
  }

  getEjectWorld(): { pos: Vector3; dir: Vector3 } {
    const w = this.weapon;
    if (w) this.toWorldAligned(w.eject, 1, 0.25, -0.15, this.shot.ejectPos, this.shot.ejectDir);
    return { pos: this.shot.ejectPos, dir: this.shot.ejectDir };
  }

  /** tan(half vertical FOV) of a camera. */
  private tanHalfV(cam: Camera): number {
    const t = Math.tan(cam.fov / 2);
    if (cam.fovMode === Camera.FOVMODE_HORIZONTAL_FIXED) {
      const aspect = this.scene.getEngine().getAspectRatio(cam) || 16 / 9;
      return t / aspect;
    }
    return t;
  }

  /**
   * Transforms a VM node point (+ local direction) into world space so that, seen through the WORLD
   * camera, it lands where the VM camera draws it (camera-space x/y scaled by tanW/tanVM).
   */
  private toWorldAligned(node: TransformNode, dx: number, dy: number, dz: number, outPos: Vector3, outDir: Vector3): void {
    node.computeWorldMatrix(true);
    this.camera.computeWorldMatrix();
    const camWorld = this.camera.getWorldMatrix();
    camWorld.invertToRef(this.mA); // world → vm camera space
    node.getWorldMatrix().multiplyToRef(this.mA, this.mB); // node in camera space
    this.mB.getTranslationToRef(this.vA);
    Vector3.TransformNormalFromFloatsToRef(dx, dy, dz, this.mB, this.vB);
    const k = this.tanHalfV(this.worldCamera) / Math.max(1e-4, this.tanHalfV(this.camera));
    // point + a second point along the direction, both projected-corrected
    this.vC.copyFrom(this.vA).addInPlace(this.vB.normalize().scaleInPlace(0.5));
    this.vA.x *= k;
    this.vA.y *= k;
    this.vC.x *= k;
    this.vC.y *= k;
    const wc = this.worldCamera.getWorldMatrix();
    Vector3.TransformCoordinatesToRef(this.vA, wc, outPos);
    Vector3.TransformCoordinatesToRef(this.vC, wc, this.vC);
    this.vC.subtractToRef(outPos, outDir);
    outDir.normalize();
  }

  /** Adds an offset whose travel and turn have their own weights. */
  private addMove(o: Pose, p: Pose, at: number, turn: number): void {
    o.x += p.x * at;
    o.y += p.y * at;
    o.z += p.z * at;
    o.rx += p.rx * turn;
    o.ry += p.ry * turn;
    o.rz += p.rz * turn;
  }

  /** Chambers the weapon: `c` 0..1. Leaves in `act` the hand that does it and returns how far back the action is. */
  private chamber(p: Pose, w: WeaponMesh, c: number): number {
    const prev = this.chamberPrev;
    this.chamberPrev = c;
    if (c <= 0 || c >= 1) return 0;
    const clip = this.clips?.Reload_Empty;
    if (clip && this.isMagRifle(w) && w.actionKind !== 'side') {
      // the end of the empty reload: a slap on the magazine that lets the bolt go home
      const bolt = clip.cues.find((q) => q.cue === 'bolt')?.at ?? 0.8;
      const from = bolt - 0.13;
      const at = (x: number): number => (x < 0.6 ? lerp(from, bolt, x / 0.6) : lerp(bolt, 1, (x - 0.6) / 0.4));
      const f = sampleFp(clip, at(c), this.fp);
      const k = smoothstep(0, 0.35, c);
      for (let i = 0; i < FP.N; i++) this.act[i]! += f[i]! * k;
      if (prev < 0.6 && c >= 0.6) this.onReloadCue?.('bolt');
      return 0;
    }
    if (prev < 0.36 && c >= 0.36) this.onReloadCue?.('pull');
    if (prev < 0.64 && c >= 0.64) this.onReloadCue?.('bolt');
    const k = window01(c, 0, 0.3, 0.72, 1);
    const back = smoothstep(0.34, 0.54, c) * (1 - smoothstep(0.62, 0.67, c));
    addPose(p, w.isHandgun ? pose(-0.02, 0.012, -0.05, -0.1, 0.16, 0.3) : pose(-0.012, 0.01, -0.015, -0.07, 0.07, 0.26), k);
    addPose(p, pose(0, 0.004, -0.012, -0.03, 0, 0.03), back);
    addPose(p, pose(0, -0.003, 0.014, 0.03, 0, -0.02), window01(c, 0.62, 0.68, 0.7, 0.86)); // it goes home
    if (w.actionKind === 'cover' || w.actionKind === 'cylinder') return 0;
    if (w.actionKind !== 'pump') this.act[FP.hand + 3] = window01(c, 0.02, 0.3, 0.6, 0.9);
    return back;
  }

  /** Horizontal FOV (deg, same convention as gfx.fov) of the viewmodel camera. */
  setFov(deg: number): void {
    this.fovDeg = clamp(deg, 40, 110);
  }

  setReduceMotion(on: boolean): void {
    this.reduceMotion = on;
  }

  getAdsInfo(): AdsInfo {
    const w = this.weapon;
    return {
      reticle: w?.reticle ?? 'iron',
      scoped: w?.scoped ?? false,
      opticZoom: w?.opticZoom ?? null,
      scopeOverlay: this.scopeHidden,
      scopeT: this.scopeT,
      scopeRadius: this.scopeRadius,
    };
  }

  /** Draw calls of the viewmodel (arms + active weapon). */
  drawCalls(): number {
    if (this.hidden || this.scopeHidden) return 0;
    let n = 0;
    for (const m of this.armMeshes) if (m.isEnabled()) n++;
    if (this.grenade?.isEnabled()) n++;
    n += this.held?.drawCalls ?? 0;
    return n + (this.weapon?.drawCalls() ?? 0);
  }

  // ================================================================ update

  update(dtMs: number, s: ViewModelInput): void {
    if (this.disposed) return;
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    this.t += dt;
    this.reduceMotion = s.reduceMotion;
    this.updateMood();
    const rm = s.reduceMotion ? 0.45 : 1;

    // ---------------------------------------------------------- slot / switch / visibility
    let stowT = -1; // putting the weapon away
    let drawT = -1; // taking the other one out
    if (s.switchT !== null && s.switchT !== undefined && s.switchT < 0.5) stowT = clamp01(s.switchT * 2);
    else {
      if (s.switchT !== null && s.switchT !== undefined) drawT = clamp01(s.switchT * 2 - 1);
      const swap = this.outgoing !== null;
      if (swap) this.dropOutgoing();
      if ((swap || this.shown !== s.activeSlot) && this.slots[s.activeSlot]) this.showSlot(s.activeSlot, swap);
    }
    const w = this.weapon;
    // scope overlay: hide the viewmodel at full ADS with a precision scope
    const adsRaw = clamp01(s.adsT);
    this.scopeT = w?.scoped && !s.hidden && s.reloadT === null ? smoothstep(0.7, 0.92, adsRaw) : 0;
    this.scopeHidden = this.scopeT >= 1;
    const hide = s.hidden || !w || this.scopeHidden;
    if (hide !== this.hidden) {
      this.hidden = hide;
      this.root.setEnabled(!hide);
      if (w) w.setEnabled(!hide);
    }
    // camera FOV: the player's viewmodel FOV at the hip, the sight's own framing at full ADS
    const adsE = easeInOutCubic(adsRaw);
    const tanHip = Math.tan(horizontalFovToVerticalRad(this.fovDeg) / 2);
    const tanAds = Math.tan(horizontalFovToVerticalRad(ADS_VM_FOV) / 2) * (w?.layout.adsVmZoom ?? 0.88);
    this.camera.fov = 2 * Math.atan(lerp(tanHip, tanAds, adsE));
    const eye = w?.layout.eyepiece;
    if (eye && w) this.scopeRadius = eye.r / Math.max(0.01, eye.z - w.layout.sightEye.z) / tanAds;
    if (hide || !w) return;

    // ---------------------------------------------------------- smoothed state
    const ads = easeInOutCubic(adsRaw);
    this.ads = ads;
    // raising plays the clip up to `ready` at the pace of the weapon, then its settling in real time
    this.adsK = damp(this.adsK, adsRaw > this.adsPrev || adsRaw >= 1 ? 1 : adsRaw < this.adsPrev ? 0.35 : this.adsK, 16, dt);
    this.adsPrev = adsRaw;
    this.adsHold = adsRaw >= 1 ? (this.adsHold < 0 ? 0 : this.adsHold + dt) : -1;
    const moving = s.moveSpeed > 0.25;
    const run = s.sprinting && moving && !s.sliding && s.reloadT === null ? 1 : 0;
    // the weapon has to be back in time for the shot
    this.sprintP.stiffness = run ? 95 : 190;
    this.sprintR.stiffness = run ? 62 : 150;
    this.sprintP.step(dt, run);
    this.sprintR.step(dt, run);
    this.sprintW = clamp01(this.sprintP.value);
    this.slideW = damp(this.slideW, s.sliding ? 1 : 0, 10, dt);
    this.crouchW = damp(this.crouchW, s.crouched ? 1 : 0, 8, dt);
    this.proneW = damp(this.proneW, s.prone ? 1 : 0, 6, dt);
    this.airW = damp(this.airW, s.airborne ? 1 : 0, 8, dt);
    const ground = s.airborne ? 0 : 1;
    this.bobW = damp(this.bobW, ground * clamp01(s.moveSpeed / 5.2), 8, dt);
    if (s.stepped) this.steps.strike();
    if (!s.airborne) this.steps.update(dt, s.moveSpeed, s.sprinting, s.prone ? 2 : s.crouched ? 1 : 0);
    // changing stance or weapon shakes the arms a little
    if (s.crouched !== this.wasCrouched) this.landY.impulse((s.crouched ? -0.45 : 0.3) * rm);
    this.wasCrouched = s.crouched;
    const switching = s.switchT !== null && s.switchT !== undefined;
    if (this.wasSwitching && !switching) this.landY.impulse(-0.22 * rm);
    this.wasSwitching = switching;
    this.palm.fill(0);
    if (s.landed && s.landed > 1.2) this.landY.impulse(-clamp(s.landed, 0, 12) * 0.09 * rm);
    this.landY.step(dt, 0);

    // ---------------------------------------------------------- base pose (pivot = sight point)
    const p = this.cur;
    const hp = w.isHandgun ? HIP_HAND : HIP_LONG;
    p.x = lerp(this.hipPivot.x, 0, ads);
    p.y = lerp(this.hipPivot.y, 0, ads);
    p.z = lerp(this.hipPivot.z, 0, ads);
    p.rx = lerp(hp.rx, 0, ads);
    p.ry = lerp(hp.ry, 0, ads);
    p.rz = lerp(hp.rz, 0, ads);
    const notAds = 1 - ads;
    // stance offsets
    addPose(p, pose(-0.006, -0.008, 0, 0.0, 0, 0.06), this.crouchW * notAds);
    addPose(p, pose(0.0, -0.01, -0.01, -0.02, 0, 0.03), this.proneW * notAds);
    // sprint / crawl
    const crawl = this.proneW * clamp01(s.moveSpeed / 0.8) * notAds;
    const cp = this.clips?.Sprint.pose;
    const carry = w.isHandgun ? SPRINT_HAND : cp ? pose(cp[0], cp[1], cp[2], cp[3], cp[4], cp[5]) : SPRINT_LONG;
    const carryP = Math.max(this.sprintP.value, crawl * 0.7) * notAds;
    const carryR = Math.max(this.sprintR.value, crawl * 0.7) * notAds;
    p.x += carry.x * carryP;
    p.y += carry.y * carryP;
    p.z += carry.z * carryP;
    p.rx += carry.rx * carryR;
    p.ry += carry.ry * carryR;
    p.rz += carry.rz * carryR;
    // slide: cant + lower
    addPose(p, pose(-0.02, -0.03, -0.02, 0.08, -0.1, 0.35), this.slideW * notAds);
    // airborne: weapon floats up slightly
    addPose(p, pose(0, 0.012, 0, -0.05, 0, 0), this.airW * notAds);

    // idle breathing (less when aiming)
    const breathA = (1 - 0.9 * ads) * rm;
    if (this.clips) {
      const c = this.clips.Idle;
      this.addGun(p, sampleFp(c, (this.t / c.seconds) % 1, this.fp), breathA * (1 - 0.55 * this.bobW));
      this.addPalm(this.fp, rm * (1 - this.bobW));
    } else {
      p.y += Math.sin(this.t * 1.55) * 0.0028 * breathA;
      p.rx += Math.sin(this.t * 1.55 + 0.7) * 0.006 * breathA;
    }
    p.ry += sinNoise(this.t * 0.35, 3) * 0.005 * breathA;
    // steps: the clips are played by distance, so the weapon drops when the boot lands
    const bobAmp = this.bobW * (1 - 0.82 * ads) * rm;
    if (this.clips) {
      const u = this.steps.phase / 2;
      const sw = this.sprintW * notAds;
      this.addGun(p, sampleFp(this.clips.Walk, u, this.fp), bobAmp * (1 - sw));
      if (sw > 0.001) {
        const c = this.clips.Sprint;
        sampleFp(c, u, this.fp);
        for (let i = 0; i < 6; i++) this.fp[FP.gun + i]! -= c.pose[i]!;
        this.addGun(p, this.fp, bobAmp * sw);
        this.addPalm(this.fp, bobAmp * sw);
      }
      const c = this.clips.ADS_In;
      const ready = c.cues[0]!.at * c.seconds;
      const at = this.adsHold >= 0 ? ready + this.adsHold : adsRaw * ready;
      if (at > 0 && at < c.seconds) this.addGun(p, sampleFp(c, at / c.seconds, this.fp), this.adsK * rm);
    } else {
      const a = this.steps.phase * Math.PI;
      const amp = bobAmp * (1 + this.sprintW * 0.9);
      p.x += Math.sin(a) * 0.012 * amp;
      p.y += (0.006 - 0.012 * Math.abs(Math.cos(a))) * amp;
      p.rz += Math.sin(a) * 0.025 * amp;
      p.ry += Math.sin(a) * 0.012 * amp;
    }
    // landing dip
    p.y += this.landY.value * 0.06;
    p.rx += this.landY.value * -0.25;

    // look sway (lagging springs)
    const inv = dt > 0 ? 1 / dt : 0;
    const yawVel = clamp(s.lookDeltaYaw * inv, -12, 12);
    const pitVel = clamp(s.lookDeltaPitch * inv, -12, 12);
    // a heavy weapon lags further behind the look and takes longer to settle
    const heft = clamp01((w.def.stats.adsMs - 130) / 270);
    const swayK = (1 - 0.75 * ads) * rm * (0.8 + 0.55 * heft);
    const lag = dt * (1.18 - 0.42 * heft);
    this.swayX.step(lag, -yawVel * 0.0065 * swayK);
    this.swayY.step(lag, -pitVel * 0.0055 * swayK);
    this.swayRoll.step(lag, -yawVel * 0.02 * swayK);
    p.x += this.swayX.value;
    p.y += this.swayY.value;
    p.ry += this.swayX.value * 0.8;
    p.rx += this.swayY.value * -0.9;
    p.rz += this.swayRoll.value;

    // Aiming: whatever the sway / bob does, it turns AROUND the sight picture. The front post tip
    // stays on the screen centre (that is where the bullet goes); optics keep a little lens play
    // because their reticle is collimated (alignReticle).
    const aimK = ads * ads * (w.layout.lens ? 0.7 : 1);
    if (aimK > 0.001) {
      const L = w.layout;
      Quaternion.RotationYawPitchRollToRef(p.ry, p.rx, p.rz, this.qA);
      this.vA.set(L.aimPoint.x - L.sightEye.x, L.aimPoint.y - L.sightEye.y, L.aimPoint.z - L.sightEye.z);
      this.vA.rotateByQuaternionToRef(this.qA, this.vB);
      p.x -= (p.x + this.vB.x) * aimK;
      p.y -= (p.y + this.vB.y) * aimK;
    }

    // ---------------------------------------------------------- one-shot actions
    let actRW = 0; // right hand → action (bolt)
    let freeL = 0; // left hand free (throw)
    let relW = 0; // reload pose weight
    let actionT = 0;
    // position of the bolt and the trigger
    // the last shot leaves the action open, except in the mechanisms without a hold-open catch
    let boltT = s.dry && w.actionKind === 'charging' ? 1 : 0;
    let trigT = 0;
    const pumpGun = w.actionKind === 'pump';

    // reload
    const kickA = 1 - 0.65 * ads;
    const fade = Math.exp(-16 * dt);
    for (let i = 0; i < 6; i++) this.fp[FP.gun + i] = this.kick[i]! *= fade;
    this.addGun(p, this.fp, kickA);
    if (this.shotT >= 0 && this.clips) {
      const c = this.clips.Fire;
      this.shotT += dt;
      if (this.shotT >= c.seconds) this.shotT = -1;
      else {
        const f = sampleFp(c, this.shotT / c.seconds, this.fp);
        this.addGun(p, f, this.kickK * kickA);
        this.addPalm(f, this.kickK);
        if (w.actionKind !== 'bolt' && w.actionKind !== 'pump') boltT = Math.max(boltT, f[FP.parts]!);
        trigT = f[FP.parts + 2]!;
      }
    }
    const act = this.act;
    const reloading = s.reloadT !== null && s.reloadT !== undefined;
    const looking = !reloading && s.inspectT !== null && s.inspectT !== undefined;
    if (looking && !this.inspecting) this.inspections++;
    this.inspecting = looking;
    const clip = this.actionClip(w, s, reloading, looking);
    const kind = reloading ? 1 : looking ? 2 : 0;
    if (this.actKind && kind !== this.actKind) {
      // over, or interrupted half way: whatever is left dies out instead of vanishing
      this.left.set(act);
      this.leftT = 0;
    }
    this.actKind = kind;
    act.fill(0);
    if (clip) {
      const t = clamp01((reloading ? s.reloadT : s.inspectT) as number);
      const bolted = reloading && w.actionKind === 'bolt';
      // a bolt action changes the magazine like the rest, a little faster at the end, and the right hand works the bolt
      sampleFp(clip, bolted && s.reloadEmpty && t > BOLT_MAG ? BOLT_MAG + (1 - BOLT_MAG) * clamp01((t - BOLT_MAG) / (0.82 - BOLT_MAG)) : t, act);
      if (bolted) {
        if (s.reloadEmpty) {
          actRW = window01(t, 0.78, 0.83, 0.93, 0.98);
          const c = clamp01((t - 0.82) / 0.13);
          actionT = c < 0.5 ? smoothstep(0, 0.45, c) : 1 - smoothstep(0.55, 1, c);
          act[FP.gun + 5]! -= 0.12 * window01(t, 0.76, 0.83, 0.92, 0.99);
          act[FP.gun + 3]! -= 0.05 * window01(t, 0.76, 0.83, 0.92, 0.99);
        }
        act.fill(0, FP.parts);
      } else if (this.isMagRifle(w)) {
        if (w.actionKind === 'side') {
          // no bolt release: the hand that would press it pulls the charging handle and lets it fly at the same mark
          const mark = clip.cues.find((q) => q.cue === 'bolt')?.at ?? 2;
          const pull = act[FP.hand + 2]!;
          act[FP.hand + 3] = pull + act[FP.hand + 3]!;
          act[FP.hand + 2] = 0;
          // the gesture of the clip is the one of the bolt release
          for (let i = 0; i < 6; i++) act[FP.palm + i]! *= 1 - pull;
          actionT = reloading ? smoothstep(mark - 0.045, mark - 0.006, t) * (1 - smoothstep(mark, mark + 0.014, t)) : act[FP.parts + 1]!;
          act[FP.gun + 5]! += 0.05 * actionT;
          act[FP.gun + 2]! -= 0.008 * actionT;
          boltT = Math.max(boltT, actionT);
        } else {
          if (reloading) boltT = act[FP.parts]!;
          else boltT = Math.max(boltT, act[FP.parts]!);
          actionT = act[FP.parts + 1]!;
        }
      } else act.fill(0, FP.mag); // other mechanisms only borrow the way the weapon is turned over
      if (reloading) relW = window01(t, 0, 0.14, 0.86, 1) * 0.4;
      // a new clip starts over; marks already behind at the first frame seen are skipped
      if (this.reloadPrev < 0 || t < this.reloadPrev) this.reloadPrev = Math.max(0, t - 0.05);
      if (this.isMagRifle(w)) for (const q of clip.cues) if (q.at > this.reloadPrev && q.at <= t) this.onReloadCue?.(q.cue);
      this.reloadPrev = Math.max(t, 1e-6);
    } else if (reloading) {
      const t = clamp01(s.reloadT as number);
      const r = this.reloadAnim(w, t, s.reloadEmpty);
      act.set([r.pose.x, r.pose.y, r.pose.z, r.pose.rx, r.pose.ry, r.pose.rz], FP.gun);
      act.set(r.mag, FP.mag);
      act[FP.hand] = r.magW;
      act[FP.hand + 3] = r.actLW;
      relW = window01(t, 0, 0.14, 0.86, 1);
      actRW = r.actRW;
      actionT = r.actionT;
    } else if (looking) {
      const it = clamp01(s.inspectT as number);
      const a = window01(it, 0.02, 0.18, 0.82, 0.98);
      const flip = window01(it, 0.4, 0.55, 0.72, 0.84);
      act.set([-0.075 * a + 0.02 * flip, 0.03 * a + 0.01 * flip, 0.03 * a, -0.12 * a + 0.1 * flip, 0.75 * a - 0.2 * flip, -0.55 * a + 1.55 * flip], FP.gun);
    }
    if (reloading) this.cycleT = -1;
    if (!clip) this.reloadPrev = -1;
    if (this.leftT < 1) {
      this.leftT = Math.min(1, this.leftT + dt / 0.24);
      const k = 1 - smoothstep(0, 1, this.leftT);
      for (let i = 0; i < FP.parts; i++) act[i]! += this.left[i]! * k;
    }
    // the first time in the hands: it is chambered as soon as it is up
    if (drawT >= 0 && s.switchFresh && !clip) {
      const pull = this.chamber(p, w, clamp01((drawT - FRESH_HOME + 0.1) / (1.08 - FRESH_HOME)));
      if (w.actionKind === 'bolt') {
        actRW = act[FP.hand + 3]!;
        act[FP.hand + 3] = 0;
      }
      actionT = Math.max(actionT, pull);
      if (this.isMagRifle(w)) boltT = Math.max(boltT, act[FP.parts]!);
    } else this.chamberPrev = 0;
    this.addGun(p, act, looking ? notAds : 1);
    this.addPalm(act, 1);
    // left hand at the magazine / the pouch / the bolt release / the action
    const magW = clamp01(act[FP.hand]!);
    const pouchW = clamp01(act[FP.hand + 1]!);
    const relH = clamp01(act[FP.hand + 2]!);
    const actLW = clamp01(act[FP.hand + 3]!);
    // bolt / pump cycling after a shot
    if (this.cycleT >= 0) {
      this.cycleT += dt / this.cycleDur;
      const c = this.cycleT;
      if (c >= 1) this.cycleT = -1;
      else {
        const start = 0.15;
        const ct = clamp01((c - start) / (1 - start));
        if (w.actionKind === 'bolt') {
          actRW = window01(c, 0.0, 0.18, 0.82, 1);
          actionT = ct < 0.5 ? smoothstep(0, 0.45, ct) : 1 - smoothstep(0.55, 1, ct);
          addPose(p, pose(-0.01, -0.01, 0, 0.04, 0.05, 0.12), window01(c, 0, 0.15, 0.85, 1) * (1 - ads * 0.6));
        } else {
          actionT = bump(ct, 0, 1);
          addPose(p, pose(0, -0.004, 0.0, 0.04, 0, -0.04), bump(c, 0, 1) * (1 - ads * 0.5));
        }
      }
    }
    // slide / AK charging handle reciprocation on fire
    if (this.slideKick > 0) {
      actionT = Math.max(actionT, this.slideKick > 0.5 ? (1 - this.slideKick) * 2 : this.slideKick * 2);
      this.slideKick = Math.max(0, this.slideKick - dt * 16);
    }
    // an empty pistol stays open until the new magazine is in and the slide is let go
    if (w.actionKind === 'slide' && (reloading ? s.reloadEmpty && (s.reloadT as number) < SLIDE_RELEASE : s.dry)) actionT = 1;
    // melee (weapon bash)
    if (s.meleeT !== null && s.meleeT !== undefined) {
      const m = clamp01(s.meleeT);
      const wind = window01(m, 0.0, 0.18, 0.18, 0.32);
      const hit = window01(m, 0.2, 0.32, 0.48, 0.85);
      addPose(p, pose(0.05, -0.02, -0.06, 0.1, 0.35, -0.35), wind);
      addPose(p, pose(-0.12, 0.02, 0.16, -0.05, -0.6, 0.55), hit);
    }
    // grenade throw (left arm), weapon lowered to the right
    let throwPos: Vector3 | null = null;
    let inView = false; // `throwPos` is a place in the view, wherever the shoulders go
    let throwTurn = 0;
    let bend = 0; // of the wrist, towards the palm
    let handTurn = CARRY_TURN;
    if (s.throwT !== null && s.throwT !== undefined) {
      const g = clamp01(s.throwT);
      freeL = window01(g, 0.0, 0.12, 0.8, 0.95);
      addPose(p, pose(0.04, -0.08, -0.03, 0.5, 0.25, -0.35), window01(g, 0, 0.12, 0.75, 0.95) * notAds);
      // left hand path: up in front, where the ring comes off → wind up back-left → throw forward → follow through
      const show = smoothstep(0.02, 0.13, g);
      const wind = smoothstep(0.22, 0.33, g);
      const thr = smoothstep(0.32, 0.46, g);
      const x = lerp(lerp(-0.13, -0.27, wind), -0.02, thr);
      const y = lerp(lerp(lerp(-0.35, -0.08, show), 0.0, wind), -0.1, thr);
      const z = lerp(lerp(lerp(0.25, 0.36, show), 0.05, wind), 0.6, thr);
      throwPos = this.vC.set(x, y, z);
      throwTurn = -0.85 * show * (1 - wind); // the palm turns up to show what it holds
      const kind = HeldGrenade.kindOf(s.throwKind);
      if (g < 0.42 && this.held?.kind !== kind) {
        const next = HeldGrenade.create(this.assets, this.scene, this.rig.node('handL'), VIEWMODEL_LAYER, kind);
        if (next) {
          this.held?.dispose();
          this.held = next;
        }
      }
      this.held?.pose(g, s.throwSec ?? THROW_SEC);
      this.grenade?.setEnabled(!this.held && g > 0.06 && g < 0.42);
    } else {
      if (this.held?.visible) this.held.setEnabled(false);
      if (this.grenade?.isEnabled()) this.grenade.setEnabled(false);
    }
    // putting a weapon away: it lifts a little first, and the left hand is the first to leave
    if (stowT >= 0) {
      const at = smoothstep(0.1, 1.15, stowT);
      const turn = smoothstep(0.02, 0.95, stowT);
      const to = w.isHandgun ? STOW_HAND : STOW_LONG;
      addPose(p, pose(-0.004, 0.018, -0.012, -0.09, 0, -0.07), window01(stowT, 0, 0.2, 0.2, 0.5));
      this.addMove(p, to, at, turn);
      freeL = smoothstep(0.3, 0.72, stowT);
      throwPos = HAND_AWAY;
    } else if (drawT >= 0) {
      // taking it out: the travel arrives before the turn, both go a little past the mark, and the left hand meets it
      const r = clamp01(drawT / (s.switchFresh ? FRESH_HOME : 0.97));
      const from = w.isHandgun ? DRAW_HAND : DRAW_LONG;
      this.addMove(p, from, 1 - settle(r / 0.92), 1 - settle((r - 0.08) / 0.92));
      freeL = 1 - smoothstep(0.42, 0.8, r);
      throwPos = HAND_AWAY;
    }
    // climbing: the weapon is tucked away and the left hand finds the ledge and pushes
    if (s.mantleT !== null && s.mantleT !== undefined && !throwPos) {
      const m = clamp01(s.mantleT);
      const k = window01(m, 0, 0.22, 0.68, 1);
      addPose(p, pose(0.07, -0.13, -0.12, 0.25, 0.45, -0.55), k * notAds);
      const reach = smoothstep(0, 0.28, m);
      const push = smoothstep(0.3, 0.85, m);
      freeL = window01(m, 0, 0.12, 0.8, 1);
      inView = true;
      throwPos = this.vC.set(-0.15 + 0.03 * push, lerp(lerp(-0.5, -0.1, reach), -0.42, push), lerp(0.34, 0.3, push));
      bend = -0.5 * (1 - reach) + 0.35 * push; // fingers up on the way, then the wrist folds over the ledge
      handTurn = LEDGE_TURN;
    }
    // planting / defusing: the weapon hangs from the right hand and the left one works in front
    this.workW = damp(this.workW, s.working ? 1 : 0, s.working ? 7 : 10, dt);
    if (this.workW > 0.01 && !throwPos) {
      const k = this.workW;
      addPose(p, pose(0.09, -0.2, -0.08, 0.7, 0.5, -0.5), k * notAds);
      freeL = smoothstep(0.1, 0.9, k);
      inView = true;
      const tap = Math.max(0, Math.sin(this.t * 7.3)) ** 4;
      throwPos = this.vC.set(-0.03 + 0.045 * sinNoise(this.t * 1.7, 5), -0.115 - 0.018 * tap, 0.38 + 0.03 * sinNoise(this.t * 1.3, 9));
      bend = 0.12 * tap + 0.1 * sinNoise(this.t * 2.1, 2);
      handTurn = WORK_TURN;
    }

    // a killstreak or an ability: the weapon hangs aside and the left hand brings out what it needs
    this.gaze = 0;
    if (s.deviceT !== null && s.deviceT !== undefined && s.deviceKind && !throwPos) {
      const g = clamp01(s.deviceT);
      const h = deviceHand(s.deviceKind, g);
      addPose(p, h.gun, notAds);
      freeL = h.free;
      inView = true;
      throwPos = this.vC.set(h.x, h.y, h.z);
      handTurn = deviceHandTurn(h, this.deviceTurn);
      if (!s.reduceMotion) this.gaze = h.look;
      if (this.device?.kind !== s.deviceKind) {
        this.device?.setEnabled(false);
        this.device = this.deviceOf(s.deviceKind);
      }
      if (this.device?.kind === s.deviceKind) this.device.pose(g, s.deviceSec ?? 1.4, s.deviceVariant);
    } else if (this.device?.visible || this.deviceOn) this.device?.setEnabled(false);
    this.deviceOn = s.deviceT !== null && s.deviceT !== undefined;

    // recoil springs
    this.kickZ.step(dt, 0);
    this.kickRx.step(dt, 0);
    this.kickRy.step(dt, 0);
    this.kickRz.step(dt, 0);
    this.recoilNode.position.z = w.layout.gripR.z - w.layout.sightEye.z + this.kickZ.value * 0.06;
    Quaternion.RotationYawPitchRollToRef(this.kickRy.value, this.kickRx.value, this.kickRz.value, this.recoilNode.rotationQuaternion as Quaternion);

    // apply pose
    this.gunPivot.position.set(p.x, p.y, p.z);
    Quaternion.RotationYawPitchRollToRef(p.ry, p.rx, p.rz, this.gunPivot.rotationQuaternion as Quaternion);
    const hg = w.isHandgun ? 1 : 0;
    // shoulders follow the gun's translation partially (keeps the arms attached); handguns are held
    // with nearly straight arms, so the forearms stay in line with the hands and low in the view
    this.armsRoot.position.set((p.x - this.hipPivot.x) * 0.55, (p.y - this.hipPivot.y) * 0.5 - hg * 0.15 * ads - 0.16 * relW, (p.z - this.hipPivot.z) * 0.5 - hg * (0.24 - 0.06 * ads) * (1 - relW));
    // aiming a handgun: elbows out, so the forearms leave the lower centre of the screen free
    this.rig.node('upperArmR').position.x = 0.2 + hg * 0.16 * ads + 0.14 * relW;
    this.rig.node('upperArmL').position.x = -0.12 - hg * 0.14 * ads;

    // weapon parts
    w.setActionT(actionT);
    w.setBoltT(boltT);
    w.setTriggerT(trigT);
    w.setMagOffset(act[FP.mag]!, act[FP.mag + 1]!, act[FP.mag + 2]!, act[FP.mag + 3]!, act[FP.mag + 4]!);
    if (w.laserBeam || w.flashlight) w.setLightsEnabled(true);

    // ---------------------------------------------------------- arms IK
    this.root.computeWorldMatrix(true);
    this.gunPivot.computeWorldMatrix(true);
    this.recoilNode.computeWorldMatrix(true);
    w.root.computeWorldMatrix(true);
    this.alignReticle(w, ads);
    this.armsRoot.computeWorldMatrix(true);
    this.armsRoot.getWorldMatrix().invertToRef(this.mD); // world → arms space
    // right hand
    this.anchorInArms(actRW > 0.001 ? w.actionHand : null, w.gripR, actRW, this.mC);
    this.solveArm('R', this.mC);
    // left hand
    const leftBase = pumpGun ? w.actionHand : w.gripL;
    if (freeL > 0.001 && throwPos) {
      this.anchorInArms(null, leftBase, 0, this.mC);
      this.mC.decompose(this.sc, this.qA, this.vA);
      if (inView) throwPos.subtractInPlace(this.armsRoot.position);
      this.qB.copyFrom(handTurn);
      Quaternion.RotationYawPitchRollToRef(throwTurn, 0, bend, this.qC);
      this.qB.multiplyToRef(this.qC, this.qB);
      Vector3.LerpToRef(this.vA, throwPos, freeL, this.vB);
      Quaternion.SlerpToRef(this.qA, this.qB, freeL, this.qC);
      Matrix.ComposeToRef(this.sc.set(1, 1, 1), this.qC, this.vB, this.mC);
    } else {
      // one anchor after another, in the order of the constraints in Blender, and the gesture of the hand on top
      this.anchorInArms(null, leftBase, 0, this.mC);
      if (pouchW > 0.001) {
        this.pouch.multiplyToRef(this.root.getWorldMatrix(), this.mA);
        this.mA.multiplyToRef(this.mD, this.mB);
        this.blendAnchor(this.mC, this.mB, pouchW);
      }
      this.reach(w.magHand, magW);
      this.reach(w.releaseHand, relH);
      this.reach(w.actionHand, actLW);
      const g = this.palm;
      Quaternion.RotationYawPitchRollToRef(g[4]!, g[3]!, g[5]!, this.qA);
      Matrix.ComposeToRef(Vector3.OneReadOnly, this.qA, this.vA.set(g[0]!, g[1]!, g[2]!), this.mA);
      this.mA.multiplyToRef(this.mC, this.mC);
    }
    this.solveArm('L', this.mC);
  }

  /**
   * Collimated reticle: at ADS the sprite slides inside the lens so that it stays on the camera axis
   * (= the bullet direction) while the housing sways and kicks. Outside the window it disappears.
   */
  private alignReticle(w: WeaponMesh, ads: number): void {
    const ret = this.slots[this.shown]?.ret;
    const L = w.layout;
    if (!ret || !L.lens) return;
    if (ads < 0.02) {
      ret.position.set(0, 0, 0);
      ret.visibility = L.eyepiece ? 0 : 1;
      w.setEyepiece(0, 0, 0);
      return;
    }
    // weapon space → viewmodel camera space (root is the identity under the camera)
    this.root.getWorldMatrix().invertToRef(this.mA);
    w.root.getWorldMatrix().multiplyToRef(this.mA, this.mB);
    Vector3.TransformCoordinatesFromFloatsToRef(L.aimPoint.x, L.aimPoint.y, L.aimPoint.z, this.mB, this.vA);
    this.mB.invertToRef(this.mB);
    Vector3.TransformNormalFromFloatsToRef(-this.vA.x, -this.vA.y, 0, this.mB, this.vB);
    const inside = Math.abs(this.vB.x) < L.lens.x && Math.abs(this.vB.y) < L.lens.y;
    ret.position.set(this.vB.x * ads, this.vB.y * ads, this.vB.z * ads);
    ret.visibility = (inside ? 1 : 1 - ads) * (L.eyepiece ? smoothstep(0.3, 0.7, ads) : 1);
    w.setEyepiece(ads, this.vB.x, this.vB.y);
  }

  /** Writes into `out` the arms-space matrix of `base` blended towards `other` by `t`. */
  private anchorInArms(other: TransformNode | null, base: TransformNode, t: number, out: Matrix): void {
    base.computeWorldMatrix(true);
    base.getWorldMatrix().multiplyToRef(this.mD, out);
    if (!other || t <= 0.001) return;
    other.computeWorldMatrix(true);
    other.getWorldMatrix().multiplyToRef(this.mD, this.mB);
    this.blendAnchor(out, this.mB, t);
  }

  /** Moves the left hand target (mC) towards an anchor of the weapon. */
  private reach(n: TransformNode, k: number): void {
    if (k <= 0.001) return;
    n.computeWorldMatrix(true);
    n.getWorldMatrix().multiplyToRef(this.mD, this.mB);
    this.blendAnchor(this.mC, this.mB, k);
  }

  /** out = out → other, blended by `t` (position and turn). */
  private blendAnchor(out: Matrix, other: Matrix, t: number): void {
    out.decompose(this.sc, this.qA, this.vA);
    other.decompose(this.sc, this.qB, this.vB);
    Vector3.LerpToRef(this.vA, this.vB, t, this.vA);
    Quaternion.SlerpToRef(this.qA, this.qB, t, this.qC);
    Matrix.ComposeToRef(this.sc.set(1, 1, 1), this.qC, this.vA, out);
  }

  /** Two-bone IK in arms space towards the target wrist matrix, then wrist orientation. */
  private solveArm(side: 'R' | 'L', target: Matrix): void {
    const rig = this.rig;
    const ua = rig.node(`upperArm${side}`);
    const fa = rig.node(`foreArm${side}`);
    const hand = rig.node(`hand${side}`);
    target.getTranslationToRef(this.vA);
    const res = solveTwoBone(ua.position, this.vA, side === 'R' ? this.poleR : this.poleL, UA, FA, ua.rotationQuaternion as Quaternion);
    quatRotX(res.bend, fa.rotationQuaternion as Quaternion);
    // forearm frame in arms space = (fa local) * (ua local)
    Matrix.ComposeToRef(Vector3.OneReadOnly, ua.rotationQuaternion as Quaternion, ua.position, this.mA);
    Matrix.ComposeToRef(Vector3.OneReadOnly, fa.rotationQuaternion as Quaternion, fa.position, this.mB);
    this.mB.multiplyToRef(this.mA, this.mB);
    this.mB.invertToRef(this.mB);
    target.multiplyToRef(this.mB, this.mA);
    this.mA.decompose(this.sc, hand.rotationQuaternion as Quaternion, this.vB);
  }

  private addGun(p: Pose, f: Float32Array, k: number): void {
    const o = this.tmpP;
    o.x = f[FP.gun] as number;
    o.y = f[FP.gun + 1] as number;
    o.z = f[FP.gun + 2] as number;
    o.rx = f[FP.gun + 3] as number;
    o.ry = f[FP.gun + 4] as number;
    o.rz = f[FP.gun + 5] as number;
    addPose(p, o, k);
  }

  private addPalm(f: Float32Array, k: number): void {
    for (let i = 0; i < 6; i++) this.palm[i]! += f[FP.palm + i]! * k;
  }

  /** Long guns with a detachable magazine and a self-loading bolt: the whole clip applies. */
  private isMagRifle(w: WeaponMesh): boolean {
    return (w.actionKind === 'charging' || w.actionKind === 'side') && !w.isHandgun;
  }

  /** Clip of the reload or the inspection. Every other inspection of a rifle checks the magazine. */
  private actionClip(w: WeaponMesh, s: ViewModelInput, reloading: boolean, looking: boolean): FpClip | null {
    const c = this.clips;
    if (!c) return null;
    const rifle = this.isMagRifle(w);
    if (reloading && w.actionKind === 'bolt') return c.Reload_Tactical;
    if (reloading) return !rifle ? null : s.reloadEmpty ? c.Reload_Empty : c.Reload_Tactical;
    return !looking ? null : rifle && this.inspections % 2 === 0 ? c.Inspect_MagCheck : c.Inspect;
  }

  /** True when the reload of the shown weapon follows a clip, and so `onReloadCue` marks its sounds. */
  get reloadCues(): boolean {
    const w = this.weapon;
    return !!this.clips && !!w && this.isMagRifle(w);
  }

  /** Reload choreography per action/magazine type. */
  private reloadAnim(
    w: WeaponMesh,
    t: number,
    empty: boolean,
  ): { pose: Pose; magW: number; actLW: number; actRW: number; actionT: number; mag: [number, number, number, number, number] } {
    const o = this.tmpP;
    o.x = o.y = o.z = o.rx = o.ry = o.rz = 0;
    let magW = 0;
    let actLW = 0;
    let actRW = 0;
    let actionT = 0;
    const mag: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    const kind = w.actionKind;
    const L = w.layout;
    const tilt = window01(t, 0.0, 0.14, 0.86, 1.0);
    if (kind === 'pump' && L.magKind === 'tube') {
      // shotgun: roll to show the loading port, feed shells one by one, pump if empty
      addPose(o, pose(-0.02, 0.02, 0.0, -0.1, 0.12, -0.55), tilt);
      const n = 4;
      const feed = clamp01((t - 0.14) / 0.62);
      magW = window01(t, 0.08, 0.16, 0.76, 0.84);
      if (feed > 0 && feed < 1) {
        const f = (feed * n) % 1;
        const push = bump(f, 0.15, 0.95);
        mag[0] = 0;
        mag[1] = -0.09 * (1 - push);
        mag[2] = -0.05 * (1 - push) + 0.05 * push;
      }
      if (empty) actionT = bump(clamp01((t - 0.82) / 0.13), 0, 1);
      o.y += -0.006 * bump(t, 0.86, 0.92);
      return { pose: o, magW, actLW, actRW, actionT, mag };
    }
    if (kind === 'cylinder') {
      // revolver: swing out, eject (muzzle up), speed loader in, close
      const open = smoothstep(0.06, 0.16, t) * (1 - smoothstep(0.74, 0.8, t));
      actionT = open;
      addPose(o, pose(-0.06, 0.03, -0.02, -0.25, 0.25, 0.6), tilt);
      addPose(o, pose(0, -0.05, 0.05, -0.42, 0, 0), window01(t, 0.16, 0.24, 0.3, 0.38));
      magW = window01(t, 0.3, 0.42, 0.66, 0.76);
      const ins = smoothstep(0.42, 0.58, t);
      const away = smoothstep(0.62, 0.72, t);
      const cy = -L.magPivot.y;
      const cz = -L.magPivot.z + 0.005;
      if (t > 0.3 && t < 0.74) {
        const below = 1 - ins;
        mag[0] = lerp(-0.035, -0.06, below) - 0.03 * away;
        mag[1] = lerp(cy, cy - 0.2, below) - 0.22 * away;
        mag[2] = lerp(cz, cz - 0.05, below);
      }
      return { pose: o, magW, actLW, actRW, actionT, mag };
    }
    // box / curved / drum / pistol / belt magazines
    const handgun = w.isHandgun;
    addPose(o, handgun ? pose(-0.12, 0.05, 0.02, -0.3, 0.25, 0.3) : pose(-0.075, 0.07, 0.05, -0.2, -0.32, -0.3), tilt);
    const cover = kind === 'cover';
    if (cover) {
      // LMG: open the feed cover, swap the box, close it
      actLW = window01(t, 0.06, 0.14, 0.2, 0.26) + window01(t, 0.66, 0.72, 0.8, 0.86);
      actionT = smoothstep(0.1, 0.2, t) * (1 - smoothstep(0.72, 0.8, t));
      magW = window01(t, 0.24, 0.32, 0.6, 0.68);
    } else {
      magW = window01(t, 0.08, 0.2, 0.68, 0.78);
    }
    const out0 = cover ? 0.32 : 0.2;
    const out1 = cover ? 0.42 : 0.38;
    const in0 = cover ? 0.5 : 0.5;
    const in1 = cover ? 0.62 : 0.66;
    const o1 = smoothstep(out0, out1, t) * (1 - smoothstep(in0, in1, t));
    if (handgun) {
      // pistol mag drops free, new one comes from below
      mag[1] = -0.16 * o1;
      mag[2] = -0.01 * o1;
      mag[3] = 0.25 * o1;
    } else {
      // down to the pouch, out of sight, and back with the new one
      mag[0] = -0.1 * o1;
      mag[1] = -0.46 * o1;
      mag[2] = -0.06 * o1;
      mag[3] = 0.45 * o1;
      mag[4] = -0.35 * o1;
    }
    // slap
    o.y += -0.01 * bump(t, in1 - 0.02, in1 + 0.06);
    o.rx += 0.03 * bump(t, in1 - 0.02, in1 + 0.06);
    if (empty && !cover) {
      if (kind === 'bolt') {
        actRW = window01(t, 0.72, 0.78, 0.9, 0.96);
        const c = clamp01((t - 0.76) / 0.16);
        actionT = c < 0.5 ? smoothstep(0, 0.45, c) : 1 - smoothstep(0.55, 1, c);
      } else {
        actLW = window01(t, 0.7, 0.76, 0.86, 0.92);
        if (handgun) actionT = 1 - smoothstep(SLIDE_RELEASE, SLIDE_RELEASE + 0.016, t);
        else actionT = smoothstep(0.77, 0.82, t) * (1 - smoothstep(0.835, 0.85, t));
        o.rz += 0.15 * window01(t, 0.7, 0.76, 0.86, 0.92);
      }
    }
    return { pose: o, magW, actLW, actRW, actionT, mag };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.beforeRender) this.scene.onAfterRenderObservable.remove(this.beforeRender);
    for (const s of this.slots) s?.w.dispose();
    this.slots = [null, null];
    for (const m of this.armMeshes) m.dispose(false, false);
    this.grenade?.dispose(false, false);
    this.held?.dispose();
    for (const d of this.devices.values()) d.dispose();
    this.rig.dispose();
    this.keyLight.dispose();
    this.rimLight.dispose();
    setSceneGlowCamera(this.scene, null);
    this.root.dispose();
    if (this.scene.activeCameras) {
      const i = this.scene.activeCameras.indexOf(this.camera);
      if (i >= 0) this.scene.activeCameras.splice(i, 1);
      if (this.scene.activeCameras.length <= 1) this.scene.activeCameras = [];
    }
    if (this.scene.activeCamera === this.camera) this.scene.activeCamera = this.worldCamera;
    this.camera.dispose();
  }
}
