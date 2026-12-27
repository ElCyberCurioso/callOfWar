/**
 * Pantalla de partida: une red/sala (NetRoomSession), simulación compartida (predicción + reconciliación),
 * render (mapa, viewmodel, avatares, efectos, entidades, zonas), audio, entrada y HUD.
 *
 * Bucle por frame (`frame`):
 *   1. Vista: deltas de ratón → yaw/pitch a la tasa de render.
 *   2. Pasos fijos de 60 Hz pendientes: muestrea la entrada → InputCmd → predicción → feedback local.
 *   3. Envío por lotes (2 comandos ≈ 30 Hz, o ≥30 ms de antigüedad).
 *   4. Cámara: ojos interpolados entre pasos + corrección suave + CameraFx (retroceso, flinch, bob, FOV).
 *   5. Remotos interpolados a `serverNow − 100 ms` (el mismo `rt` que se envía), entidades, zonas, efectos.
 *   6. Viewmodel, oyente de audio, HUD, efectos de pantalla, diagnóstico.
 *
 * Repeticiones (`replay/`) y espectador (`spectator.ts`) toman la cámara por `cameraOverride`. El campo de tiro
 * (`client/src/range`) se engancha con `onLocalShot`, `onLocalStep`, `onExplosion`, `onAction` y `onFrame`.
 */
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { Btn } from '@zf/shared/constants/index';
import { ABILITY_BY_ID } from '@zf/shared/content/abilities';
import { EQUIPMENT_BY_ID } from '@zf/shared/content/equipment';
import { MODE_BY_ID } from '@zf/shared/content/modes';
import { QUICK_MESSAGES } from '@zf/shared/content/social';
import { STREAK_BY_ID } from '@zf/shared/content/streaks';
import { barrierBox } from '@zf/shared/game/abilities';
import type { ResolvedLoadout } from '@zf/shared/game/loadout';
import { weaponSeedFor, type PlayerStepInputs } from '@zf/shared/game/playerStep';
import { MAP_INFOS, loadMap } from '@zf/shared/maps/index';
import { MAX_INPUTS_PER_MSG, type MarkerKind, type MatchEndMsg, type MatchStartMsg } from '@zf/shared/protocol/messages';
import { CollisionWorld, type RayHit } from '@zf/shared/sim/collision';
import { HeldDevice, type DeviceKind } from '../render/weapon/heldDevice';
import { HANDS, abilityHandsMs, equipmentHandsMs } from '@zf/shared/sim/hands';
import type { InputCmd } from '@zf/shared/sim/input';
import { eyePos } from '@zf/shared/sim/movement';
import type { EquipmentId } from '@zf/shared/types/content';
import { PF, type EntityState, type GameEvent, type KillcamData, type ObjectiveState, type SelfState, type SnapshotData } from '@zf/shared/types/game';
import type { MapDef, ObjectivePoint } from '@zf/shared/types/map';
import type { Vec3 } from '@zf/shared/types/math';
import type { AudioEngine } from '../audio/audioEngine';
import { occlusionBetween, probeAcoustics } from '../audio/acoustics';
import { getAudioEngine, getGameEngine, adoptGameEngine, restoreMenuScene, whenSceneReady } from '../core/adapters';
import type { ConnectionState } from '../core/services';
import { getProfile, getSettings, stateEvents, updatePrefs } from '../core/state';
import { AssetManager, CLOTH_SCANS, type ModelId } from '../engine/assets';
import { ScopeView } from '../ui/hud/scopeView';
import { entityMaps } from '../render/entities/baked';
import { weaponModelIds } from '../render/weapon/baked';
import { sceneLook } from '../engine/sceneLook';
import type { GameEngine } from '../engine/gameEngine';
import { horizontalFovToVerticalRad, type GraphicsSettings } from '../engine/graphicsSettings';
import { t } from '../localization';
import type { NetRoomSession, SpawnEvent } from '../net/roomService';
import { InputController, InputMapper, lookDelta, type InputPrefs, type StepInput, type UiAction } from '../player/input';
import { FixedStepper, Predictor, type StepResult } from '../player/prediction';
import { CameraFx } from '../render/cameraFx';
import { EffectsManager } from '../render/effects';
import { EntityVisuals, ZoneVisuals, type Relation } from '../render/entities';
import { nextTurn, runInSlices } from '../core/slices';
import { warmScene } from '../engine/warmScene';
import { mapScans, mapVisualSteps, type MapVisual } from '../render/mapRenderer';
import { ViewModel, type ViewModelInput } from '../render/viewmodel';
import type { Settings } from '../settings/model';
import { modal, toast } from '../ui/components/kit';
import { enterGameUi, type GameUi } from '../ui/gameLayer';
import type { Hud, Side } from '../ui/hud/hud';
import { finalizeMatch, showEndOfMatch, type EndHandle } from '../ui/overlays/endOfMatch';
import type { GameOverlays } from '../ui/overlays/gameOverlays';
import { resolvePredictionLoadout, visualWeapon } from '../weapons/weaponInfo';
import { ReplayDirector } from './replay/ReplayDirector';
import { isReplayable } from './replay/timeline';
import { SpectatorController } from './spectator';
import { Feedback, causeName } from './feedback';
import { HudFeed } from './hudFeed';
import { switchProgress } from './switchProgress';
import { angleDelta, Interpolator } from './interpolation';
import { MotionBlur } from './motionBlur';
import { wheelKey } from './quickKeys';
import { RemotePlayers } from './remotes';
import { ScreenFx } from './screenFx';
import { SubtitleTrack } from './subtitles';

export type GameMode = 'online' | 'offline' | 'range';
export type ExitReason = 'leave' | 'ended' | 'rematch' | 'closed' | 'kicked' | 'error' | 'restart';
export type GameState = 'loading' | 'playing' | 'ended' | 'disposed';

export interface GameScreenOptions {
  mode: GameMode;
  /** Se llama tras `dispose()`; el lanzador decide adónde navegar. */
  onExit?: (reason: ExitReason, screen: GameScreen) => void;
  /** Permite jugar sin pointer lock (automatización: `?devinput=1`). */
  devInput?: boolean;
}

interface Marker { x: number; z: number; kind: MarkerKind; until: number; from: number }

const PITCH_LIMIT = 1.5;
const SEND_MAX_AGE_MS = 30;
const RESPAWN_RETRY_MS = 400;
/** Margen que debe quedar para ver los resultados tras la mejor jugada (online). */
const MIN_RESULTS_MS = 11_000;

function prefsFrom(s: Settings): InputPrefs {
  return { bindings: s.controls.bindings, adsMode: s.controls.adsMode, crouchMode: s.controls.crouchMode, autoSprint: s.controls.autoSprint };
}

/** Una partida normal hace cientos de dibujos por fotograma; por debajo de esto, pasado un rato, no se está viendo nada. */
const MIN_DRAW_CALLS = 10;
/** Cada cuánto se mira si el oyente está bajo techo (13 rayos). */
const ACOUSTICS_MS = 250;
const DRAW_CHECK_MS = 10_000;

export class GameScreen {
  /** Partida activa (una a la vez). */
  static current: GameScreen | null = null;

  // ----------------------------------------------------------------- ganchos
  /** Killcam: true = el gancho se encarga (repetición 3D); false = resumen de texto. */
  onKillcam: ((data: KillcamData, screen: GameScreen) => boolean) | null = null;
  /** Repeticiones y espectador: si devuelve true ya colocó la cámara este frame. */
  cameraOverride: ((camera: FreeCamera, dtMs: number, screen: GameScreen) => boolean) | null = null;
  /** Llamado al final de cada frame (diagnóstico, pruebas E2E, campo de tiro). */
  onFrame: ((dtMs: number, screen: GameScreen) => void) | null = null;
  /**
   * Disparo propio predicho, con TODOS sus perdigones. Puede devolver la distancia de cada perdigón a lo que
   * haya alcanzado (Infinity si nada): ahí terminan la trazadora y el impacto.
   */
  onLocalShot: ((eye: Vec3, pellets: readonly Vec3[], slot: 0 | 1, screen: GameScreen) => readonly number[] | null) | null = null;
  /** Cada paso local de 60 Hz (eventos de arma y movimiento predichos). */
  onLocalStep: ((res: StepResult, screen: GameScreen) => void) | null = null;
  onExplosion: ((pos: Vec3, kind: string, radius: number, screen: GameScreen) => void) | null = null;
  /** Acciones de interfaz (marcador, rachas…): true = atendida, GameScreen no hace nada más. */
  onAction: ((a: UiAction, down: boolean) => boolean) | null = null;
  /** Escape con un panel propio abierto: true = ya se ha cerrado, no abrir la pausa. */
  onEscape: (() => boolean) | null = null;
  /** Sustituye a «Cambiar clase» en el menú de pausa. */
  pauseAction: { label: string; run: () => void } | null = null;

  // ----------------------------------------------------------------- estado público (feedback/hud)
  state: GameState = 'loading';
  readonly mode: GameMode;
  readonly session: NetRoomSession;
  readonly start: MatchStartMsg;
  readonly you: number;
  readonly teams: boolean;
  myTeam = -1;
  map!: MapDef;
  scene!: Scene;
  camera!: FreeCamera;
  ge!: GameEngine;
  assets!: AssetManager;
  visual!: MapVisual;
  world!: CollisionWorld;
  effects!: EffectsManager;
  entities!: EntityVisuals;
  zones!: ZoneVisuals;
  vm!: ViewModel;
  readonly camFx: CameraFx;
  remotes!: RemotePlayers;
  readonly interp = new Interpolator();
  predictor!: Predictor;
  hud!: Hud;
  overlays!: GameOverlays;
  screenFx!: ScreenFx;
  readonly subs = new SubtitleTrack((text) => this.hud.subtitle(text));
  lo: ResolvedLoadout | null = null;
  self: SelfState | null = null;
  snap: SnapshotData | null = null;
  viewYaw = 0;
  viewPitch = 0;
  readonly eye: Vec3 = { x: 0, y: 2, z: 0 };
  settings: Settings;
  readonly markers: Marker[] = [];
  bombSites: ObjectivePoint[] | null = null;
  nearSupply = false;
  canvasHeight = 1080;
  /** Observador: recibe `snapshotSpectator` y no tiene jugador propio. */
  readonly isSpectator: boolean;
  /** Repetición en curso: el mundo vivo está oculto y en silencio. */
  replaying = false;
  replay!: ReplayDirector;
  spectator!: SpectatorController;
  /** Viewmodel ajeno (repetición / espectador en primera persona); null = el propio. */
  vmOverride: ViewModelInput | null = null;
  /** Estadísticas de diagnóstico. */
  readonly stats = { steps: 0, sent: 0, frames: 0, lastFrameMs: 0 };

  // ----------------------------------------------------------------- privados
  private ui: GameUi | null = null;
  private input: InputController | null = null;
  private mapper: InputMapper;
  private readonly stepper = new FixedStepper();
  private stepInputs!: PlayerStepInputs;
  private feedback!: Feedback;
  private motionBlur: MotionBlur | null = null;
  private wheelOff: (() => void) | null = null;
  private wheelCancel: (() => void) | null = null;
  hudFeed!: HudFeed;
  private readonly unsubs: Array<() => void> = [];
  private readonly out: InputCmd[] = [];
  private outCount = 0;
  private outOldestAt = 0;
  private readonly outArr: InputCmd[] = [];
  private readonly stepIn: StepInput = { fwd: 0, str: 0, btn: 0 };
  private readonly look = { dx: 0, dy: 0 };
  private readonly lookOut = { yaw: 0, pitch: 0 };
  private lastLookYaw = 0;
  private lastLookPitch = 0;
  private prevBtn = 0;
  private loKey = '';
  private spawnSeq = 0;
  private spawnSnapPending = false;
  private wasAlive = false;
  private lastPumpAt = 0;
  private bgTimer: ReturnType<typeof setInterval> | null = null;
  private lastRespawnReq = 0;
  private readonly entitySeen = new Map<number, number>();
  private readonly barrierBoxes = new Map<number, number>();
  private readonly grenadeWarnAt = new Map<number, number>();
  private snapStamp = 0;
  private lastSnapAt = 0;
  private readonly lifeDamage = new Map<number, { dealt: number; recv: number }>();
  deathShown = false;
  private killcamShown = false;
  private eom: EndHandle | null = null;
  private scoreboardOpen = false;
  private hint: HTMLElement | null = null;
  private loadingEl: HTMLElement | null = null;
  private hintShown = false;
  private diagAt = 0;
  private diagBytes = { at: 0, inB: 0, outB: 0, kbIn: 0, kbOut: 0 };
  private audioRef: AudioEngine | null = null;
  private readonly preparedWeapons = new Set<string>();
  private readonly vmIn: ViewModelInput = {
    activeSlot: 0, adsT: 0, moveSpeed: 0, sprinting: false, sliding: false, crouched: false, prone: false, airborne: false, landed: 0,
    reloadT: null, reloadEmpty: false, switchT: null, inspectT: null, meleeT: null, throwT: null, lookDeltaYaw: 0, lookDeltaPitch: 0,
    reduceMotion: false, hidden: false,
  };
  private readonly tmpV3 = new Vector3();
  private readonly ray: RayHit = { dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, boxIndex: -1, surface: 'concrete' };
  private readonly tmpDir: Vec3 = { x: 0, y: 0, z: 1 };
  private readonly tmpEye: Vec3 = { x: 0, y: 0, z: 0 };
  /** Punto de vista de este frame: ojos propios o cámara prestada (repetición, espectador). */
  readonly viewFrom: Vec3 = { x: 0, y: 0, z: 0 };
  viewFromYaw = 0;
  private exitReason: ExitReason = 'leave';
  private exiting = false;
  private lastAcoustics = -Infinity;
  private eomTimer: ReturnType<typeof setInterval> | null = null;
  private readonly devInput: boolean;

  constructor(session: NetRoomSession, private readonly opts: GameScreenOptions) {
    this.mode = opts.mode;
    this.session = session;
    if (!session.startMsg) throw new Error('GameScreen: no hay mensaje start');
    this.start = session.startMsg;
    this.you = session.you;
    this.teams = MODE_BY_ID[this.start.modeId]?.teams ?? true;
    this.settings = getSettings();
    this.devInput = opts.devInput ?? false;
    const g = this.settings.graphics;
    this.camFx = new CameraFx({ seed: (this.start.seed ^ this.you) >>> 0, baseFovDeg: g.fov, reduceMotion: g.reduceMotion || this.settings.accessibility.reduceCameraMotion });
    this.camFx.recoil.visualOnly = false;
    this.mapper = new InputMapper(prefsFrom(this.settings));
    for (let i = 0; i < 16; i++) this.out.push({ seq: 0, fwd: 0, str: 0, yaw: 0, pitch: 0, btn: 0, rt: 0 });
    this.isSpectator = this.start.spectator;
    const me = this.start.roster.find((r) => r.id === this.you);
    // Un observador no tiene bando: se colorea al equipo Alfa como aliado y a Bravo como enemigo.
    this.myTeam = this.isSpectator ? (this.teams ? 0 : -1) : me?.team ?? -1;
  }

  /** Motor de audio (disponible tras el primer gesto del usuario). */
  audio(): AudioEngine | null {
    if (this.audioRef) return this.audioRef;
    const a = getAudioEngine() as unknown as AudioEngine | null;
    if (a && typeof a.playWeaponShot === 'function' && a.isReady) {
      this.audioRef = a;
      a.setAmbient(this.start.mapId);
      this.unsubs.push(a.onSoundEvent((e) => this.onSoundEvent(e.key, e.pos, e.category, e.loudness)));
      a.setOcclusionProvider((from, to) => (this.world ? occlusionBetween(this.world, from, to) : 0));
      a.setAcoustics({ indoor: 0, size: 1 });
      this.prepareWeaponAudio();
      void a.preloadMatch();
      return a;
    }
    return null;
  }

  /** Los sonidos se generan en otro hilo mientras se carga el mapa: así están listos al empezar. */
  private preloadAudio(): void {
    const a = getAudioEngine() as unknown as AudioEngine | null;
    if (!a || typeof a.preloadMatch !== 'function' || !a.isReady) return;
    this.prepareWeaponAudio(a);
    void a.preloadMatch();
  }

  private prepareWeaponAudio(a = this.audioRef): void {
    if (!a) return;
    const add = (id: string, suppressed: boolean): void => {
      const key = `${id}|${suppressed}`;
      if (this.preparedWeapons.has(key)) return;
      this.preparedWeapons.add(key);
      const def = visualWeapon({ weaponId: id, attachments: [], camo: '' }).def;
      void a.prepareWeapon(def.id, def.sound, { suppressed, distant: true, bolt: def.fireMode === 'bolt' });
    };
    if (this.lo) { add(this.lo.weaponIds[0], this.lo.suppressed[0]); add(this.lo.weaponIds[1], this.lo.suppressed[1]); }
    for (const r of this.session.roster.values()) { add(r.primary.weaponId, false); add(r.secondary.weaponId, false); }
  }

  // =================================================================== ciclo de vida

  /** Carga escena y empieza a jugar. Lanza si no hay WebGL o falla el mapa. */
  async begin(): Promise<void> {
    GameScreen.current = this;
    this.ui = enterGameUi();
    this.hud = this.ui.hud;
    this.overlays = this.ui.overlays;
    this.screenFx = new ScreenFx(this.ui.layer);
    this.screenFx.reduceFlashes = this.settings.accessibility.reduceFlashes || this.settings.graphics.reduceFlashes;
    this.loadingEl = this.centerText(t('game.loading'));
    this.overlays.setConnection(this.session.connectionState());

    await whenSceneReady();
    if (this.isDisposed()) return;
    let ge = getGameEngine() as unknown as GameEngine | null;
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    canvas.style.display = '';
    if (!ge) {
      const { createGameEngine } = await import('../engine/gameEngine');
      ge = await createGameEngine(canvas, this.settings.graphics);
      adoptGameEngine(ge as unknown as Parameters<typeof adoptGameEngine>[0]);
      ge.start();
    }
    this.ge = ge;
    ge.held = true; // el menú que hay detrás no se sigue dibujando: retrasa la carga
    const gfx: GraphicsSettings = this.settings.graphics;
    this.map = await loadMap(this.start.mapId);
    if (this.isDisposed()) return;
    this.preloadAudio();

    // ---- escena
    const scene = ge.createScene();
    // Babylon se engancha solo al lienzo y hace preventDefault en `pointerdown`, lo que suprime `mousedown`:
    // sin esto no se puede capturar el puntero, disparar ni apuntar. La entrada es solo de InputController.
    scene.detachControl();
    this.scene = scene;
    const cam = new FreeCamera('player:cam', new Vector3(0, 2, 0), scene);
    cam.inputs.clear();
    cam.minZ = 0.05;
    cam.maxZ = Math.max(600, gfx.drawDistance);
    cam.fov = horizontalFovToVerticalRad(gfx.fov);
    cam.rotationQuaternion = null as unknown as FreeCamera['rotationQuaternion'];
    this.camera = cam;
    this.assets = new AssetManager(scene, gfx);
    await Promise.all([
      this.assets.loadScans([...mapScans(this.map), ...CLOTH_SCANS]),
      this.assets.loadModels(['soldier', 'rifle', 'arms', 'fpanim', 'props', ...this.ownWeaponModels()]),
      // las de los demás, con mapas pequeños; la que no llegue a tiempo se cambia cuando llegue
      this.assets.loadModels(this.rosterWeaponModels(), 6000, 'lo'),
      // granadas, dispositivos y apoyos: sin ellos se dibujan los de siempre
      this.assets.loadModels(this.mode === 'range' ? ['equipo', 'rachas', 'manos', 'dianas'] : ['equipo', 'rachas', 'manos'], 8000, entityMaps(gfx)),
    ]);
    if (this.isDisposed()) return;
    // Por trozos: de una vez son más de 1,5 s sin responder.
    const alive = (): boolean => !this.isDisposed();
    const visual = await runInSlices(mapVisualSteps(scene, this.map, gfx, this.assets), alive);
    if (!visual) return;
    this.visual = visual;
    this.world = new CollisionWorld(this.map.boxes);
    await nextTurn();
    if (this.isDisposed()) return;
    this.vm = new ViewModel(scene, cam, this.assets, gfx);
    this.vm.setFov(gfx.viewmodelFov);
    this.vm.onReloadCue = (cue) => this.feedback.reloadCue(cue);
    this.motionBlur = new MotionBlur(cam);
    await nextTurn();
    if (this.isDisposed()) return;
    this.effects = new EffectsManager(scene, this.assets, gfx);
    this.entities = new EntityVisuals(scene, this.assets, gfx);
    this.zones = new ZoneVisuals(scene, gfx);
    const mode = MODE_BY_ID[this.start.modeId];
    if (mode?.requires.includes('bombSites')) { this.bombSites = this.map.objectives.bombSites; this.zones.setBombSites(this.bombSites); }
    try { await runInSlices(this.entities.prewarmSteps(), alive); } catch (e) { console.warn('[game] prewarm', e); }
    if (this.isDisposed()) return;
    try { this.effects.prewarm(); } catch (e) { console.warn('[game] prewarm', e); }
    this.remotes = new RemotePlayers(scene, this.assets, this.world, this.session.roster, {
      footstep: (surface, pos, gait, loud) => this.audio()?.playFootstep(surface, pos, { gait, volumeMult: loud }),
      slide: (surface, pos, loud) => this.audio()?.playSlide(surface, pos, false, loud),
      oneShot: (key, pos, loud) => this.audio()?.play3D(key, pos, { category: 'footstep', volume: loud }),
    });
    await this.remotes.prewarm([...this.session.roster.keys()].filter((id) => id !== this.you), 1500);
    if (this.isDisposed()) return;
    this.remotes.myTeam = this.myTeam;
    this.remotes.teams = this.teams;
    this.remotes.showAll = this.isSpectator;
    await runInSlices(this.remotes.createSteps(this.you), alive);
    if (this.isDisposed()) return;
    const mm = this.visual.minimap;
    this.hud.setMinimapBase(mm.canvas, (x, z) => { const r = mm.worldToMinimap(x, z); return { u: r.u * mm.canvas.width, v: r.v * mm.canvas.height }; });

    // ---- predicción
    const lo = resolvePredictionLoadout(this.session.loadout, this.session.lastSpawn, this.start.rules, this.start.modeId, this.joinLevel(), 0, null);
    this.lo = lo;
    this.stepInputs = {
      stats: lo.stats, defs: lo.defs, perks: lo.perks, rules: this.start.rules, stunned: false, boosted: false, alive: true, frozen: false,
      seed: weaponSeedFor(this.start.seed, this.you),
    };
    this.predictor = new Predictor(this.world, this.stepInputs);
    await nextTurn();
    if (this.isDisposed()) return;
    this.applyLoadoutVisuals(lo);
    await nextTurn();
    if (this.isDisposed()) return;
    const sp = this.map.spawns[0];
    if (sp) { this.eye.x = sp.pos.x; this.eye.y = sp.pos.y + 1.62; this.eye.z = sp.pos.z; this.viewYaw = sp.yaw; }

    this.feedback = new Feedback(this);
    this.replay = new ReplayDirector(this);
    this.spectator = new SpectatorController(this);
    this.onKillcam = (d) => this.replay.queueKillcam(d);
    this.cameraOverride = (c, dt) => this.replay.update(c, dt) || this.spectator.update(c, dt);
    this.hudFeed = new HudFeed(this);
    this.hud.root.classList.toggle('spectating', this.isSpectator);
    this.hud.root.classList.toggle('range', this.mode === 'range');

    // ---- entrada
    this.mapper.onUiAction = (a, down) => this.onUiAction(a, down);
    this.input = new InputController({ canvas: ge.canvas, mapper: this.mapper, onPauseRequest: () => this.togglePause(), devInput: this.devInput });
    this.overlays.chat.onSend = (text, ch) => this.session.chat(text, ch === 'team' ? 'team' : 'lobby');
    this.overlays.chat.onFocusChange = (open) => {
      if (!this.input) return;
      this.input.enabled = !open && !this.overlays.pauseVisible;
      if (open) this.mapper.releaseAll();
    };

    // ---- red
    const s = this.session;
    this.unsubs.push(
      s.onGame('snapshot', (snap) => this.onSnapshot(snap)),
      s.onGame('events', (evs) => this.onEvents(evs)),
      s.onGame('scoreboard', (sb) => { if (this.scoreboardOpen) this.overlays.showScoreboard(sb, this.you, this.sbMeta()); }),
      s.onGame('roster', (m) => { for (const r of m.updated ?? []) this.remotes.refreshRoster(r.id); for (const id of m.left ?? []) this.remotes.remove(id); }),
      s.onGame('end', (m) => this.onEnd(m)),
      s.onGame('welcome', (w) => { if (w.resumed) this.onResumed(); }),
      s.onGame('start', (m) => { if (m.matchNumber === this.start.matchNumber && m.startedAt === this.start.startedAt) this.onResumed(); }),
      s.on('chat', (m) => { if (m.channel === 'system') this.overlays.chat.add('•', m.text, 'lobby'); else this.overlays.chat.add(m.name, m.text, m.channel === 'team' ? 'team' : 'lobby'); }),
      s.on('connection', (c: ConnectionState) => this.overlays.setConnection(c)),
      s.on('closed', () => this.exit('closed')),
      s.on('kicked', () => this.exit('kicked')),
      s.on('lobby', (l) => { this.eom?.updateVote(l.vote); }),
      stateEvents.on('settings', (st) => this.applySettings(st)),
    );
    const ctxLost = ge.onContextLost.add(() => { this.loadingEl?.remove(); this.loadingEl = this.centerText(t('game.contextLost')); });
    const ctxBack = ge.onContextRestored.add(() => { this.loadingEl?.remove(); this.loadingEl = null; });
    this.unsubs.push(() => { ge?.onContextLost.remove(ctxLost); ge?.onContextRestored.remove(ctxBack); });
    const onVis = (): void => this.onVisibility();
    document.addEventListener('visibilitychange', onVis);
    this.unsubs.push(() => document.removeEventListener('visibilitychange', onVis));
    this.audio();

    // ---- arranque
    ge.setScene(scene, cam);
    this.applyExtras(); // después de los efectos del motor: el desenfoque va el último
    this.vm.attachCamera();
    // Todos los shaders antes de enseñar nada: si no, los prepara el primer fotograma, con el jugador ya en la partida.
    try {
      this.effects.update(16);
      this.visual.update(16, cam.position);
      const clear = this.screenFx.rehearse();
      try { await warmScene(scene, alive, () => this.remotes.rehearse()); } finally { clear(); }
    } catch (e) { console.warn('[game] shaders', e); }
    if (this.isDisposed()) return;
    // Quien se fue antes de escuchar la red sigue creado: aquí ya no está en la plantilla.
    for (const id of [...this.remotes.map.keys()]) if (!s.roster.has(id)) this.remotes.remove(id);
    ge.held = false;
    ge.setFrameCallback((dt) => this.frame(dt));
    this.loadingEl?.remove();
    this.loadingEl = null;
    this.state = 'playing';
    this.lastPumpAt = performance.now();
    if (s.lastSnapshot) this.onSnapshot(s.lastSnapshot);
    this.hint = this.centerText(t(this.isSpectator ? 'spec.clickToControl' : 'game.clickToPlay'));
    this.hint.style.cursor = 'pointer';
    this.hintShown = true;
    this.bgTimer = setInterval(() => { if (document.hidden) this.pump(performance.now(), true); }, 100);
    if (this.devInput) this.installDebug();
    // Sin shader no hay imagen: que se sepa, en vez de dejar un fondo liso con el marcador encima.
    // Aquí y no antes: durante la carga nadie lo vería.
    let warned = false;
    const warn = (): void => { if (!warned) { warned = true; toast(t('game.drawFailed'), 'error', 300_000); } };
    const drawErr = ge.onDrawError.addOnce(warn);
    // Babylon prueba decenas de versiones reducidas de cada shader antes de darlo por perdido: mejor mirar si se dibuja algo.
    const drawCheck = setTimeout(() => { if (!document.hidden && (ge?.getStats().drawCalls ?? 0) < MIN_DRAW_CALLS) warn(); }, DRAW_CHECK_MS);
    this.unsubs.push(() => { ge?.onDrawError.remove(drawErr); clearTimeout(drawCheck); });
    // La sala pudo cerrarse o la partida terminar mientras cargaba la escena.
    if (s.lastEnd) this.onEnd(s.lastEnd);
    else if (s.hasLeft || s.connectionState() === 'closed') this.exit('closed');
  }

  /** Comprobación tras un `await` (la partida pudo cerrarse mientras tanto). */
  private isDisposed(): boolean { return this.state === 'disposed'; }

  /** Registra una limpieza que se ejecuta al cerrar la pantalla, antes de liberar la escena. */
  addCleanup(fn: () => void): void { this.unsubs.push(fn); }

  private ownWeaponModels(): ModelId[] {
    if (this.isSpectator) return [];
    const lo = resolvePredictionLoadout(this.session.loadout, this.session.lastSpawn, this.start.rules, this.start.modeId, this.joinLevel(), 0, null);
    return lo.weaponLoadouts.flatMap((w) => weaponModelIds(w.weaponId, w.attachments.map((id) => ({ id }))));
  }

  private rosterWeaponModels(): ModelId[] {
    const out = new Set<ModelId>();
    for (const r of this.session.roster.values()) {
      if (r.id === this.you) continue;
      for (const w of [r.primary, r.secondary]) for (const id of weaponModelIds(w.weaponId, w.attachments.map((a) => ({ id: a })))) out.add(id);
    }
    return [...out];
  }

  private joinLevel(): number {
    const lv = this.session.roster.get(this.you)?.level;
    return lv ?? 1;
  }

  private centerText(text: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'zf-center-msg';
    el.style.cssText = 'position:absolute;left:50%;top:58%;transform:translate(-50%,-50%);padding:10px 18px;background:rgba(10,12,16,.72);border:1px solid rgba(255,255,255,.15);border-radius:6px;font:600 15px var(--font,sans-serif);letter-spacing:.04em;color:#fff;pointer-events:none;z-index:5;text-transform:uppercase;';
    el.textContent = text;
    this.ui?.layer.appendChild(el);
    return el;
  }

  private sbMeta(): { modeName: string; mapName: string; teams: boolean; limit?: number } {
    return { modeName: MODE_BY_ID[this.start.modeId]?.name ?? this.start.modeId, mapName: this.map?.name ?? this.start.mapId, teams: this.teams, limit: this.start.rules.scoreLimit };
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    this.mapper.setPrefs(prefsFrom(s));
    const g = s.graphics;
    this.camFx.setBaseFov(g.fov);
    this.camFx.setReduceMotion(g.reduceMotion || s.accessibility.reduceCameraMotion);
    this.screenFx.reduceFlashes = s.accessibility.reduceFlashes || g.reduceFlashes;
    if (this.state === 'loading' || this.state === 'disposed') return;
    this.vm.setFov(g.viewmodelFov);
    this.vm.setReduceMotion(g.reduceMotion || s.accessibility.reduceCameraMotion);
    this.camera.maxZ = Math.max(600, g.drawDistance);
    this.assets.setGraphics(g);
    this.visual.setGraphics(g);
    this.effects.setGraphics(g);
    this.entities.setGraphics(g);
    this.zones.setGraphics(g);
    this.hud.applySettings(s);
    this.applyFlinchScale();
    this.applyExtras();
  }

  /** Ajustes que no dependen de gráficos ni de la mira: desenfoque y subtítulos. */
  private applyExtras(): void {
    const a = this.settings.accessibility;
    this.subs.enabled = a.subtitles;
    // «Reducir movimiento de cámara» manda sobre el desenfoque.
    this.motionBlur?.setEnabled(a.motionBlur && !a.reduceCameraMotion);
  }

  private applyFlinchScale(): void {
    this.camFx.flinch.scale = (this.lo?.perks.flinchMult ?? 1) * (this.settings.accessibility.reduceCameraMotion ? 0.4 : 1);
  }

  // =================================================================== red → estado

  private onResumed(): void {
    // Reconexión: el servidor reinicia el codificador y la numeración (seq desde ack+1).
    this.predictor?.reset();
    this.interp.clear();
    this.outCount = 0;
  }

  private onEvents(evs: GameEvent[]): void {
    if (this.state === 'disposed' || !this.feedback) return;
    this.feedback.onEvents(evs);
  }

  private isFrozen(s: SnapshotData): boolean {
    return this.state === 'ended' || s.objective.round?.phase === 'prematch';
  }

  private onSnapshot(s: SnapshotData): void {
    if (this.state === 'disposed' || this.state === 'loading') return;
    const now = performance.now();
    const dtSnap = this.lastSnapAt > 0 ? now - this.lastSnapAt : 33;
    this.lastSnapAt = now;
    this.snap = s;
    this.interp.ingest(s.time, s.players, this.you);
    const self = s.self;
    if (self) {
      this.self = self;
      this.ensureLoadout(self);
      const inp = this.stepInputs;
      inp.alive = self.alive;
      inp.stunned = self.effects.stunMs > 0;
      inp.boosted = self.effects.boostMs > 0;
      inp.frozen = this.isFrozen(s);
      this.updateHands(self);
      const wasReady = this.predictor.ready;
      this.predictor.reconcile(self, s.ack);
      if (!wasReady) {
        this.viewYaw = self.move.yaw;
        this.viewPitch = self.move.pitch;
        this.predictor.snapVisual();
      }
      if (this.spawnSnapPending && self.alive) { this.spawnSnapPending = false; this.predictor.snapVisual(); }
      if (self.alive && !this.wasAlive) this.onRespawned();
      else if (!self.alive && this.wasAlive && !this.deathShown) this.showDeath(null, null, 0);
      this.wasAlive = self.alive;
      const myTeamNow = s.players.find((p) => p.id === this.you)?.team;
      if (myTeamNow !== undefined && myTeamNow !== this.myTeam) { this.myTeam = myTeamNow; this.remotes.myTeam = myTeamNow; }
    }
    // entidades
    const stamp = ++this.snapStamp;
    const myPos = this.predictor.move.pos;
    let supply = false;
    for (let i = 0; i < s.entities.length; i++) {
      const e = s.entities[i] as EntityState;
      const rel = this.entityRelation(e);
      if (!this.replaying) this.entities.upsert(this.withBombClock(e, s.objective), rel, dtSnap);
      this.entitySeen.set(e.id, stamp);
      if (e.kind === 'barrier' && !this.barrierBoxes.has(e.id)) {
        const P = ABILITY_BY_ID.barrier.params;
        const b = barrierBox(e.pos, e.yaw ?? 0, P.width ?? 2.4, P.height ?? 1.6, P.thickness ?? 0.25);
        this.barrierBoxes.set(e.id, this.world.addDynamicBox({ min: b.min, max: b.max, surface: 'metal' }));
      }
      const dx = e.pos.x - myPos.x, dz = e.pos.z - myPos.z;
      const d2 = dx * dx + dz * dz;
      if ((e.kind === 'supply_box' || e.kind === 'supply_drop') && d2 < 2.6 * 2.6 && rel !== 'enemy') supply = true;
      const eq = EQUIPMENT_BY_ID[e.kind as EquipmentId];
      if (eq && eq.type === 'lethal' && e.owner !== this.you && d2 < 8 * 8 && eq.fuseMs > 0) {
        const last = this.grenadeWarnAt.get(e.id) ?? 0;
        if (now - last > 700) {
          this.grenadeWarnAt.set(e.id, now);
          const ang = Math.atan2(dx, dz) - this.viewYaw;
          this.hud.grenadeNearby(ang, eq.name);
        }
      }
    }
    this.nearSupply = supply;
    for (const [id, st] of this.entitySeen) {
      if (st === stamp) continue;
      this.entitySeen.delete(id);
      this.entities.remove(id);
      this.grenadeWarnAt.delete(id);
      const box = this.barrierBoxes.get(id);
      if (box !== undefined) { this.world.removeDynamicBox(box); this.barrierBoxes.delete(id); }
    }
  }

  /** La bomba plantada enseña en su pantalla la cuenta real, que viaja con el objetivo y no con la entidad. */
  private withBombClock(e: EntityState, o: ObjectiveState): EntityState {
    return e.kind === 'bomb' && o.bomb?.planted ? { ...e, timeLeftMs: o.bomb.timerMs } : e;
  }

  private entityRelation(e: EntityState): Relation {
    return e.owner === this.you ? 'self' : this.teams && e.team === this.myTeam ? 'ally' : 'enemy';
  }

  /** Oculta el mundo vivo durante una repetición y lo repone después con el último snapshot. */
  setReplaying(on: boolean): void {
    if (on === this.replaying) return;
    this.replaying = on;
    this.ui?.layer.classList.toggle('replaying', on);
    this.remotes.suppressed = on;
    if (on) {
      this.entities.clear();
      this.feedback.suspendWorld();
      return;
    }
    this.feedback.resumeWorld();
    if (this.snap) for (const e of this.snap.entities) this.entities.upsert(this.withBombClock(e, this.snap.objective), this.entityRelation(e), 0);
  }

  /** Devuelve el viewmodel a las armas propias tras mostrar las de otro jugador. */
  restoreViewModel(keepShown = false): void {
    const lo = this.lo;
    if (!lo) return;
    try { this.vm.setWeapons(visualWeapon(lo.weaponLoadouts[0]), visualWeapon(lo.weaponLoadouts[1]), keepShown); } catch (e) { console.warn('[game] viewmodel', e); }
  }

  /** Reconstruye el loadout de predicción cuando cambia la clase/armas efectivas. */
  private ensureLoadout(self: SelfState): void {
    const key = `${self.loadoutVersion}|${self.weapons[0]}|${self.weapons[1]}|${self.gunLevel}|${this.spawnSeq}`;
    if (key === this.loKey) return;
    this.loKey = key;
    const lo = resolvePredictionLoadout(this.session.loadout, this.session.lastSpawn, this.start.rules, this.start.modeId, this.joinLevel(), self.gunLevel, self.weapons);
    this.lo = lo;
    const inp = this.stepInputs;
    inp.stats = lo.stats;
    inp.defs = lo.defs;
    inp.perks = lo.perks;
    // en Juego de armas la vieja sigue en las manos hasta que se guarda
    this.applyLoadoutVisuals(lo, self.alive && self.weapon.switchFresh && self.weapon.switchLeftMs > self.weapon.switchSwapMs);
    this.prepareWeaponAudio();
  }

  /** Lo que las manos pueden usar ahora: la predicción cuenta el mismo gesto que el servidor. */
  private updateHands(self: SelfState): void {
    const h = (this.stepInputs.hands ??= { lethal: 0, tactical: 0, ability: 0, detonate: false });
    h.lethal = self.lethal.count > 0 ? equipmentHandsMs(self.lethal.id) : 0;
    h.tactical = self.tactical.count > 0 ? equipmentHandsMs(self.tactical.id) : 0;
    h.ability = this.start.rules.abilities && self.ability.id && self.ability.ready ? abilityHandsMs(self.ability.id) : 0;
    h.detonate = self.lethal.armed;
  }

  /** Colocando o desactivando el dispositivo. */
  private workingOnBomb(): boolean {
    const b = this.snap?.objective.bomb;
    return !!b && (b.plantProgress > 0 || b.defuseProgress > 0) && (this.prevBtn & Btn.INTERACT) !== 0;
  }

  private applyLoadoutVisuals(lo: ResolvedLoadout, keepShown = false): void {
    this.camFx.recoil.scale = lo.perks.recoilMult;
    this.applyFlinchScale();
    this.prepareDevices();
    this.camFx.recoil.reseed(this.start.seed ^ (this.you * 7919));
    if (!this.replaying) this.restoreViewModel(keepShown); // la repetición lo hace al terminar
  }

  /** Lo que esta clase puede sacar con la mano izquierda, hecho antes de usarlo. */
  private prepareDevices(): void {
    const l = this.session.loadout;
    const r = this.start.rules;
    const kinds = new Set<DeviceKind>();
    if (r.streaks) for (const s of l.streaks) if (s) kinds.add(HeldDevice.kindForStreak(s));
    if (r.abilities && l.ability) kinds.add(HeldDevice.kindForAbility(l.ability));
    if (l.lethal === 'remote_charge') kinds.add('detonador');
    this.vm.prepareDevices(kinds);
  }

  // ----------------------------------------------------------------- vida / muerte (llamado por feedback)

  onMySpawn(ev: SpawnEvent): void {
    this.spawnSeq++;
    this.replay.cancel();
    // En el campo de tiro cambiar de arma reaparece en el sitio: la vista no se mueve.
    if (this.mode !== 'range' || !this.wasAlive) { this.viewYaw = ev.yaw; this.viewPitch = 0; }
    this.spawnSnapPending = true;
    this.camFx.reset();
    this.mapper.resetStance();
    if (ev.protectedMs > 0) this.hud.notification(t('game.protected'), Math.min(4000, ev.protectedMs));
  }

  private onRespawned(): void {
    this.replay.cancel();
    this.overlays.hideDeath();
    if (this.killcamShown) { this.overlays.hideKillcam(); this.killcamShown = false; }
    this.deathShown = false;
    this.lifeDamage.clear();
    this.audio()?.play2D('ui_spawn', { volume: 0.7 });
  }

  noteDamage(id: number, dealt: number, recv: number): void {
    let d = this.lifeDamage.get(id);
    if (!d) { d = { dealt: 0, recv: 0 }; this.lifeDamage.set(id, d); }
    d.dealt += dealt;
    d.recv += recv;
  }

  onMyDeath(ev: Extract<GameEvent, { e: 'kill' }>): void {
    this.showDeath(ev.killer, ev.cause, ev.dist);
  }

  private showDeath(killer: number | null, cause: string | null, dist: number): void {
    this.deathShown = true;
    this.spectator.onDeath();
    this.mapper.releaseAll();
    const suicide = killer === null || killer === this.you;
    const dmg = killer !== null ? this.lifeDamage.get(killer) : undefined;
    const re = killer !== null ? this.session.roster.get(killer) : undefined;
    const atts = re && cause ? (re.primary.weaponId === cause ? re.primary.attachments : re.secondary.weaponId === cause ? re.secondary.attachments : []) : [];
    this.overlays.showDeath({
      killerName: killer !== null ? this.nameOf(killer) : '',
      killerLevel: re?.level ?? 1,
      weaponId: cause ? causeName(cause) : '',
      attachments: atts,
      distance: Math.round(dist),
      damageDealt: Math.round(dmg?.dealt ?? 0),
      damageReceived: Math.round(dmg?.recv ?? 0),
      respawnMs: this.self?.respawnInMs ?? 0,
      suicide,
      canChangeClass: this.mode !== 'range',
    });
  }

  onKillcamData(data: KillcamData): void {
    if (data.victimId !== this.you) return;
    if (!this.settings.accessibility.skipKillcam && this.onKillcam?.(data, this)) return;
    // Omitida por ajuste, o sin fotogramas suficientes para una repetición 3D: resumen de texto.
    if (!this.deathShown) return;
    this.killcamShown = true;
    this.overlays.showKillcam({ killerName: data.killerName, weaponId: causeName(data.weaponId), distance: Math.round(data.distance), headshot: data.headshot }); // el botón de omitir ya está en el panel de muerte
  }

  requestRespawn(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastRespawnReq < RESPAWN_RETRY_MS) return;
    this.lastRespawnReq = now;
    this.session.act({ a: 'skip' });
  }

  nameOf(id: number): string {
    return this.session.roster.get(id)?.name ?? (id === this.you ? getProfile().name : `#${id}`);
  }

  sideOf(id: number): Side {
    if (id === this.you) return 'ally';
    const team = this.session.roster.get(id)?.team ?? this.remotes?.map.get(id)?.pose.team ?? -1;
    if (!this.teams) return 'enemy';
    return team === this.myTeam ? 'ally' : 'enemy';
  }

  addMarker(pos: Vec3, kind: MarkerKind, from: number): void {
    const now = performance.now();
    for (let i = this.markers.length - 1; i >= 0; i--) if ((this.markers[i] as Marker).until < now || (this.markers[i] as Marker).from === from) this.markers.splice(i, 1);
    this.markers.push({ x: pos.x, z: pos.z, kind, until: now + 8000, from });
  }

  // =================================================================== entrada

  private onUiAction(a: UiAction, down: boolean): void {
    if (this.state !== 'playing' && a !== 'scoreboard' && a !== 'diagnostics') return;
    if (this.onAction?.(a, down)) return;
    switch (a) {
      case 'scoreboard':
        this.scoreboardOpen = down;
        if (down && this.session.scoreboard) this.overlays.showScoreboard(this.session.scoreboard, this.you, this.sbMeta());
        else this.overlays.hideScoreboard();
        break;
      case 'diagnostics':
        if (down) this.overlays.toggleDiagnostics();
        break;
      case 'chat':
      case 'teamChat':
        if (down) setTimeout(() => this.overlays.chat.open(a === 'teamChat' && this.teams ? 'team' : 'lobby'), 0);
        break;
      case 'quickMessage':
        if (down) this.openQuickWheel();
        break;
      case 'ping':
        if (down) this.placeMarker();
        break;
      case 'streak1':
      case 'streak2':
      case 'streak3':
        if (down) this.useStreak(a === 'streak1' ? 0 : a === 'streak2' ? 1 : 2);
        break;
      case 'pause': // tecla reasignada (Escape lo gestiona InputController)
        if (down) this.togglePause();
        break;
    }
  }

  private openQuickWheel(): void {
    this.closeQuickWheel();
    this.mapper.releaseAll();
    this.input?.unlock();
    if (this.input) this.input.enabled = false;
    const close = (index: number | null): void => {
      this.closeQuickWheel();
      if (index !== null) this.session.quick(index);
      if (this.input && this.state === 'playing') { this.input.enabled = true; this.input.lock(); }
    };
    this.overlays.showQuickWheel(close);
    this.wheelCancel = () => close(null);
    // Números para elegir; la misma tecla para cerrar. Con la rueda abierta la entrada de juego está apagada.
    const openedAt = performance.now();
    const onKey = (e: KeyboardEvent): void => {
      if (e.timeStamp <= openedAt) return; // la propia pulsación que la abrió sigue propagándose
      const k = wheelKey(e.code, QUICK_MESSAGES.length, this.settings.controls.bindings.quickMessage);
      if (k === null || e.repeat) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close(k === 'close' ? null : k);
    };
    document.addEventListener('keydown', onKey, true);
    this.wheelOff = () => document.removeEventListener('keydown', onKey, true);
  }

  private closeQuickWheel(): void {
    this.wheelOff?.();
    this.wheelOff = this.wheelCancel = null;
    this.overlays.hideQuickWheel();
  }

  private placeMarker(): void {
    if (!this.self?.alive) return;
    const d = this.tmpDir;
    const cp = Math.cos(this.viewPitch);
    d.x = Math.sin(this.viewYaw) * cp; d.y = Math.sin(this.viewPitch); d.z = Math.cos(this.viewYaw) * cp;
    const hit = this.world.raycast(this.eye, d, 250, 'sight', this.ray);
    if (!hit) return;
    // ¿un enemigo visible cerca del punto de mira? → marcador de enemigo
    let kind: MarkerKind = 'generic';
    for (const r of this.remotes.map.values()) {
      if (!r.shown || !r.alive || r.relation !== 'enemy') continue;
      const px = r.pose.pos.x - this.eye.x, py = r.pose.pos.y + 1.2 - this.eye.y, pz = r.pose.pos.z - this.eye.z;
      const l = Math.hypot(px, py, pz) || 1;
      if ((px * d.x + py * d.y + pz * d.z) / l > 0.995 && l < hit.dist + 1) { kind = 'enemy'; break; }
    }
    this.session.marker({ x: hit.point.x, y: hit.point.y, z: hit.point.z }, kind);
  }

  private useStreak(slot: number): void {
    const self = this.self;
    if (!self || !this.start.rules.streaks) return;
    const id = self.streakSlots[slot];
    if (!id || !self.streakReady[slot]) { this.audio()?.play2D('ui_error', { volume: 0.5 }); return; }
    const def = STREAK_BY_ID[id];
    if (def?.activation === 'target') {
      this.input?.unlock();
      if (this.input) this.input.enabled = false;
      const mm = this.visual.minimap;
      this.overlays.showTacticalMap({
        map: mm.canvas,
        title: def.name,
        toWorld: (u, v) => mm.minimapToWorld(u / mm.canvas.width, v / mm.canvas.height),
        onPick: (x, z) => {
          const y = this.world.groundHeight(x, z, 200);
          this.session.act({ a: 'streak', slot, target: { x, y: Number.isFinite(y) ? y : 0, z } });
          if (this.input) this.input.enabled = true;
        },
        onCancel: () => { if (this.input) this.input.enabled = true; },
      });
    } else this.session.act({ a: 'streak', slot });
  }

  private togglePause(): void {
    if (this.state !== 'playing') return;
    // El oyente del juego va antes que el del diálogo: con uno abierto (Ajustes, clase…) Escape solo lo cierra a él.
    if (document.querySelector('#modal-root > .modal-back')) return;
    if (this.onEscape?.()) return;
    if (this.overlays.chat.isOpen) { this.overlays.chat.close(); return; }
    if (this.overlays.pauseVisible) { this.resume(); return; }
    if (this.wheelCancel) { this.wheelCancel(); return; } // Escape cierra la rueda, no abre la pausa
    this.overlays.hideTacticalMap();
    this.mapper.releaseAll();
    if (this.input) this.input.enabled = false;
    this.overlays.showPause({
      onResume: () => this.resume(),
      onSettings: () => void this.openSettings(),
      onChangeClass: this.pauseAction ? this.pauseAction.run : this.isSpectator ? undefined : () => void this.openClassPicker(),
      changeClassLabel: this.pauseAction?.label,
      onLeave: () => this.exit('leave'),
    });
  }

  resume(): void {
    this.overlays.hidePause();
    if (this.input) { this.input.enabled = true; this.input.lock(); }
  }

  private async openSettings(): Promise<void> {
    const { buildSettingsPanel } = await import('../ui/screens/settings');
    modal(t('pause.settings'), buildSettingsPanel('controls'), [], { wide: true });
  }

  private async openClassPicker(): Promise<void> {
    this.input?.unlock();
    const { buildClassPicker } = await import('../ui/screens/classes');
    const m = modal(t('pause.changeClass'), buildClassPicker({
      unlockAll: this.start.rules.unlockAll,
      onSelect: (c) => {
        updatePrefs({ activeClass: c.id });
        this.session.setLoadout(c);
        toast(t('game.loadoutNext'), 'success');
        m.close();
      },
    }), [], { wide: true });
  }

  // =================================================================== bucle

  private onVisibility(): void {
    this.mapper.releaseAll();
    if (!document.hidden) {
      // al volver: no recuperar los pasos perdidos (ya se enviaron en segundo plano)
      this.lastPumpAt = performance.now();
      this.stepper.reset();
    }
  }

  /**
   * Avanza la simulación local hasta `now`. En segundo plano (pestaña oculta) envía comandos neutros
   * para que el servidor no te considere ausente.
   */
  private pump(now: number, background = false): void {
    if (this.isSpectator) { this.lastPumpAt = now; this.spectatorInput(); return; }
    if (this.state !== 'playing' || !this.predictor.ready) { this.lastPumpAt = now; return; }
    const dt = now - this.lastPumpAt;
    this.lastPumpAt = now;
    this.stepper.maxSteps = background ? 12 : 8;
    const n = this.stepper.advance(dt);
    for (let i = 0; i < n; i++) this.simStep(now, background);
    this.flush(now, background);
  }

  /** Un observador no simula ni envía nada: la entrada solo mueve la cámara. */
  private spectatorInput(): void {
    const si = this.stepIn;
    if (this.input?.active && this.state === 'playing') this.mapper.sample(si);
    else { si.fwd = 0; si.str = 0; si.btn = 0; }
    this.spectator.input(this.spectatorEdges(si.btn), si.fwd, si.str, si.btn);
    this.prevBtn = si.btn;
  }

  /** Pulsaciones nuevas. Con «apuntar» en modo alternar, cada clic cambia el bit: ambos flancos cuentan. */
  private spectatorEdges(btn: number): number {
    const up = btn & ~this.prevBtn;
    return this.settings.controls.adsMode === 'toggle' ? up | ((btn ^ this.prevBtn) & Btn.ADS) : up;
  }

  private simStep(now: number, idle: boolean): void {
    const si = this.stepIn;
    const active = !idle && !!this.input?.active && this.state === 'playing';
    if (active) this.mapper.sample(si);
    else { si.fwd = 0; si.str = 0; si.btn = this.prevBtn & (Btn.CROUCH | Btn.PRONE); }
    const pressed = si.btn & ~this.prevBtn;
    const self = this.self;
    if (self && !self.alive) this.spectator.input(active ? this.spectatorEdges(si.btn) : 0, si.fwd, si.str, si.btn);
    this.prevBtn = si.btn;
    // muerto: clic/salto omite la repetición o pide reaparecer
    if (self && !self.alive) {
      if ((pressed & (Btn.FIRE | Btn.JUMP)) !== 0) {
        if (this.replay.playing) this.replay.skip();
        else if (self.respawnInMs === 0) this.requestRespawn();
      }
    }
    const slot = this.outCount < this.out.length ? this.outCount : this.out.length - 1;
    const cmd = this.out[slot] as InputCmd;
    // Redondeo ANTES de predecir: cliente y servidor simulan exactamente los mismos números (y el JSON abulta menos).
    cmd.fwd = Math.round(si.fwd * 1e4) / 1e4;
    cmd.str = Math.round(si.str * 1e4) / 1e4;
    cmd.btn = si.btn;
    const rc = this.camFx.recoil;
    const fl = this.camFx.flinch;
    cmd.yaw = Math.round((this.viewYaw + rc.climbYaw + fl.yaw) * 1e5) / 1e5;
    const p = Math.round((this.viewPitch + rc.climbPitch + fl.pitch) * 1e5) / 1e5;
    cmd.pitch = p > PITCH_LIMIT ? PITCH_LIMIT : p < -PITCH_LIMIT ? -PITCH_LIMIT : p;
    cmd.rt = Math.round(this.interp.renderTime(this.session.serverNow(now)));
    const res: StepResult = this.predictor.step(cmd);
    if (this.outCount < this.out.length) {
      if (this.outCount === 0) this.outOldestAt = now;
      this.outCount++;
    }
    this.stats.steps++;
    if (!idle) { this.feedback.onLocalStep(res); this.onLocalStep?.(res, this); }
  }

  private flush(now: number, force: boolean): void {
    const n = this.outCount;
    if (n === 0) return;
    if (!force && n < 2 && now - this.outOldestAt < SEND_MAX_AGE_MS) return;
    let i = 0;
    while (i < n) {
      const m = Math.min(MAX_INPUTS_PER_MSG, n - i);
      this.outArr.length = m;
      for (let k = 0; k < m; k++) this.outArr[k] = this.out[i + k] as InputCmd;
      this.session.sendInputs(this.outArr);
      i += m;
    }
    this.stats.sent += n;
    this.outCount = 0;
  }

  private frame(dtMs: number): void {
    if (this.state === 'disposed' || this.state === 'loading') return;
    const now = performance.now();
    const S = this.settings;
    const pred = this.predictor;
    const move = pred.move;
    const w = pred.weapon;
    this.canvasHeight = this.ge.canvas.clientHeight || 1080;

    // 1. vista
    const input = this.input;
    let ldYaw = 0, ldPitch = 0;
    if (input) {
      input.takeLook(this.look);
      if ((this.look.dx !== 0 || this.look.dy !== 0) && input.active) {
        const base = horizontalFovToVerticalRad(S.graphics.fov);
        const zoom = Math.tan(this.camera.fov / 2) / Math.tan(base / 2);
        lookDelta(this.look.dx, this.look.dy, S.controls, w.adsT, zoom, this.lookOut);
        const stunned = (this.self?.effects.stunMs ?? 0) > 0;
        const k = stunned ? 0.45 : 1;
        ldYaw = this.lookOut.yaw * k;
        ldPitch = this.lookOut.pitch * k;
        this.viewYaw += ldYaw;
        if (this.viewYaw > Math.PI) this.viewYaw -= Math.PI * 2; else if (this.viewYaw < -Math.PI) this.viewYaw += Math.PI * 2;
        this.viewPitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.viewPitch + ldPitch));
      }
    }
    this.lastLookYaw = ldYaw;
    this.lastLookPitch = ldPitch;

    // 2-3. simulación local + envío
    this.pump(now);

    // 4. cámara
    pred.decay(dtMs);
    const alive = !!this.self?.alive;
    if (pred.ready && alive) pred.renderEye(this.stepper.alpha, this.eye);
    const lo = this.lo;
    const hs = Math.sqrt(move.vel.x * move.vel.x + move.vel.z * move.vel.z);
    const adsInfo = this.vm.getAdsInfo();
    const fxo = this.camFx.update(dtMs, {
      adsT: w.adsT, adsZoom: lo ? lo.stats[w.active].adsZoom : 1, opticZoom: adsInfo.opticZoom ?? undefined,
      sprinting: move.sprinting, speed: hs, grounded: move.onGround, crouched: move.stance !== 0, stepped: this.feedback.stepped,
    });
    const cam = this.camera;
    const taken = this.cameraOverride?.(cam, dtMs, this) ?? false;
    if (!taken) {
      const ry = Math.cos(this.viewYaw), rz = -Math.sin(this.viewYaw);
      cam.position.set(this.eye.x + ry * fxo.x, this.eye.y + fxo.y, this.eye.z + rz * fxo.x);
      cam.rotation.set(-(this.viewPitch + fxo.pitch) + (this.vm?.gaze ?? 0), this.viewYaw + fxo.yaw, fxo.roll);
      cam.fov = horizontalFovToVerticalRad(fxo.fovDeg);
    }
    // Desde dónde se ve y se oye: la cámara prestada o los ojos propios.
    const from = this.viewFrom;
    if (taken) { from.x = cam.position.x; from.y = cam.position.y; from.z = cam.position.z; }
    else { from.x = this.eye.x; from.y = this.eye.y; from.z = this.eye.z; }
    this.viewFromYaw = taken ? cam.rotation.y : this.viewYaw;
    this.motionBlur?.update(dtMs);
    sceneLook(this.scene).focus = alive && !taken && !this.settings.accessibility.reduceCameraMotion ? w.adsT : 0;

    // 5. mundo
    const serverNow = this.session.serverNow(now);
    const renderT = this.interp.renderTime(serverNow);
    this.remotes.update(dtMs, this.interp, renderT, from, now);
    this.interp.prune(serverNow, 2000);
    if (this.snap) this.zones.update(this.snap.objective.zones, this.myTeam, dtMs);
    this.entities.update(dtMs);
    this.effects.update(dtMs);
    this.visual.update(dtMs, cam.position);

    // 6. viewmodel
    const v = this.vmIn;
    v.activeSlot = w.switchLeftMs > 0 ? w.switchTo : w.active;
    v.adsT = w.adsT;
    v.moveSpeed = hs;
    v.sprinting = move.sprinting;
    v.sliding = move.slideTime > 0;
    v.crouched = move.stance === 1;
    v.prone = move.stance === 2;
    v.airborne = !move.onGround;
    v.landed = this.feedback.landedSpeed;
    this.feedback.landedSpeed = 0;
    v.stepped = this.feedback.stepped;
    this.feedback.stepped = false;
    v.reloadT = w.reloadLeftMs > 0 ? 1 - w.reloadLeftMs / Math.max(1, w.reloadTotalMs) : null;
    v.reloadEmpty = w.reloadEmpty;
    v.dry = w.ammo[w.active] === 0;
    v.switchT = switchProgress(w);
    v.switchFresh = w.switchFresh;
    v.inspectT = w.inspectLeftMs > 0 ? Math.min(1, 1 - w.inspectLeftMs / this.feedback.inspectTotal) : null;
    v.meleeT = w.meleeLeftMs > 0 ? Math.min(1, 1 - w.meleeLeftMs / this.feedback.meleeTotal) : null;
    const throwing = w.busyLeftMs > 0 && (w.busy === HANDS.LETHAL || w.busy === HANDS.TACTICAL);
    v.throwT = throwing ? 1 - w.busyLeftMs / Math.max(1, w.busyTotalMs) : null;
    v.throwSec = w.busyTotalMs / 1000;
    v.throwKind = this.feedback.throwKind;
    const device = w.busyLeftMs > 0 && (w.busy === HANDS.ABILITY || w.busy === HANDS.STREAK || w.busy === HANDS.DETONATE);
    v.deviceT = device ? 1 - w.busyLeftMs / Math.max(1, w.busyTotalMs) : null;
    if (device) {
      const ability = this.self?.ability.id;
      const streak = this.feedback.castKind;
      v.deviceSec = w.busyTotalMs / 1000;
      v.deviceKind = w.busy === HANDS.DETONATE ? 'detonador' : w.busy === HANDS.ABILITY ? (ability ? HeldDevice.kindForAbility(ability) : undefined) : streak ? HeldDevice.kindForStreak(streak) : undefined;
      v.deviceVariant = (w.busy === HANDS.ABILITY ? ability : streak) ?? undefined;
    }
    v.mantleT = move.mantleTime > 0 ? 1 - move.mantleTime / Math.max(0.01, move.mantleDuration) : null;
    v.working = alive && this.workingOnBomb();
    v.lookDeltaYaw = this.lastLookYaw;
    v.lookDeltaPitch = this.lastLookPitch;
    v.reduceMotion = S.graphics.reduceMotion || S.accessibility.reduceCameraMotion;
    v.hidden = !alive || taken || this.state !== 'playing';
    this.vm.update(dtMs, this.vmOverride ?? v);
    const scope = this.vm.getAdsInfo();
    if (this.ui && (scope.scopeT > 0 || this.scope?.visible)) {
      this.scope ??= new ScopeView(this.ui.layer);
      this.scope.update(dtMs, {
        t: alive || this.vmOverride !== null ? scope.scopeT : 0, radius: scope.scopeRadius,
        yaw: this.lastLookYaw, pitch: this.lastLookPitch, kick: fxo.pitch, reduceMotion: v.reduceMotion,
      });
    }

    // 7. audio
    const a = this.audio();
    if (a) {
      a.setListener(from, this.viewFromYaw, taken ? -cam.rotation.x : this.viewPitch);
      if (now - this.lastAcoustics > ACOUSTICS_MS) { this.lastAcoustics = now; a.setAcoustics(probeAcoustics(this.world, from)); }
    }

    // 8. HUD
    if (this.self && !alive) this.overlays.updateDeath(this.self.respawnInMs);
    this.hud.update(this.hudFeed.build(now, serverNow));
    this.subs.update(now);
    const e = this.self?.effects;
    this.screenFx.update(dtMs, {
      blindMs: e?.blindMs ?? 0, stunMs: e?.stunMs ?? 0, empMs: e?.empMs ?? 0,
      lowHealth: this.self && alive ? Math.max(0, 1 - this.self.hp / Math.max(1, this.self.maxHp) / 0.4) : 0,
      dead: !!this.self && !alive && !taken,
    });
    const showHint = !this.devInput && !!input && !input.isLocked && this.state === 'playing' && !this.overlays.pauseVisible && !this.overlays.chat.isOpen && input.enabled;
    if (showHint !== this.hintShown && this.hint) { this.hintShown = showHint; this.hint.style.display = showHint ? '' : 'none'; }
    if (now - this.diagAt > 250) { this.diagAt = now; this.updateDiagnostics(now); }
    this.stats.frames++;
    this.stats.lastFrameMs = dtMs;
    this.onFrame?.(dtMs, this);
  }

  private scope: ScopeView | null = null;

  private updateDiagnostics(now: number): void {
    const st = this.session.transport.stats;
    const d = this.diagBytes;
    if (d.at > 0) {
      const sec = (now - d.at) / 1000;
      if (sec > 0) { d.kbIn = (st.bytesIn - d.inB) / 1024 / sec; d.kbOut = (st.bytesOut - d.outB) / 1024 / sec; }
    }
    d.at = now; d.inB = st.bytesIn; d.outB = st.bytesOut;
    const es = this.ge.getStats();
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    this.overlays.updateDiagnostics({
      fps: es.fps, frameMs: es.frameMs, pingMs: this.session.rttMs, jitterMs: this.session.jitterMs, tickRate: Math.round(1000 / Math.max(1, this.session.snapshotIntervalMs)),
      kbIn: d.kbIn, kbOut: d.kbOut, drawCalls: es.drawCalls, entities: (this.snap?.entities.length ?? 0) + (this.snap?.players.length ?? 0),
      memoryMB: mem ? mem.usedJSHeapSize / 1048576 : es.jsHeapMB ?? 0,
    });
  }

  private onSoundEvent(key: string, pos: Vec3 | undefined, category: string, loudness: number): void {
    const acc = this.settings.accessibility;
    if (!pos || (!acc.visualSoundIndicators && !acc.subtitles) || this.state !== 'playing') return;
    const from = this.viewFrom;
    const dx = pos.x - from.x, dy = pos.y - from.y, dz = pos.z - from.z;
    const ang = angleDelta(this.viewFromYaw, Math.atan2(dx, dz));
    this.subs.onSound(key, category, Math.sqrt(dx * dx + dy * dy + dz * dz), ang, performance.now());
    if (!acc.visualSoundIndicators || dx * dx + dz * dz < 4) return;
    if (category !== 'gunshot' && category !== 'footstep' && category !== 'explosion') return;
    this.hud.soundIndicator(ang, Math.min(1, loudness));
  }

  // =================================================================== fin / salida

  private onEnd(m: MatchEndMsg): void {
    if (this.state === 'disposed' || this.state === 'ended') return;
    this.replay.cancel();
    this.state = 'ended';
    this.stepInputs.frozen = true;
    this.mapper.releaseAll();
    if (this.input) { this.input.enabled = false; this.input.unlock(); }
    this.overlays.hideDeath();
    this.overlays.hideKillcam();
    this.overlays.hidePause();
    this.overlays.hideScoreboard();
    this.closeQuickWheel();
    this.overlays.hideTacticalMap();
    if (this.hint) this.hint.style.display = 'none';
    this.audio()?.play2D('music_stinger_end', { volume: 0.8 });
    const online = this.mode === 'online';
    const mapNames: Record<string, string> = Object.fromEntries(MAP_INFOS.map((i) => [i.id, i.name]));
    const xp = online ? m.xp[this.you] : undefined;
    // Las partidas locales nunca puntúan para la progresión.
    const result = online ? m.result : { ...m.result, ranked: false };
    const xpAward = xp ? { total: xp.total, breakdown: Object.entries(xp.breakdown).map(([key, amount]) => ({ key, amount })) } : undefined;
    const backMs = (): number => Math.max(0, m.returnToLobbyAt - this.session.serverNow());
    const best = result.bestPlay;
    const showResults = (): void => {
      if (this.isDisposed()) return;
      this.eom = showEndOfMatch(result, this.you, {
        context: online ? 'online' : 'training',
        spectator: this.isSpectator,
        xpAward,
        vote: online ? this.session.lobby.vote ?? m.nextVote : null,
        onVote: (c) => this.session.vote(c),
        rematchMs: online ? backMs() : 0,
        onRematch: online ? () => this.session.vote(0) : () => this.exit('rematch'),
        onClose: () => this.exit('ended'),
        onBestPlay: isReplayable(best) ? () => this.replayBest(best) : undefined,
        mapNames,
      });
    };
    // La progresión se guarda ya: cerrar la pestaña durante la repetición no debe perderla.
    if (!this.isSpectator) finalizeMatch(result, this.you, xpAward);
    const play = best && !this.settings.accessibility.skipBestPlay; // desde los resultados se puede ver igualmente
    if (!(play && (!online || backMs() > MIN_RESULTS_MS) && this.replay.playBest(best, showResults))) showResults();
    // Cuenta atrás hasta la revancha/lobby (el overlay solo pinta el valor que se le pasa).
    if (online) this.eomTimer = setInterval(() => this.eom?.setRematch(backMs()), 250);
  }

  /** Vuelve a ver la mejor jugada desde los resultados. */
  private replayBest(best: KillcamData): void {
    const el = this.eom?.el;
    if (!el || this.replay.playing) return;
    el.style.display = 'none';
    if (!this.replay.playBest(best, () => { el.style.display = ''; })) el.style.display = '';
  }

  /** Sale de la partida (dispose + callback del lanzador). */
  exit(reason: ExitReason): void {
    if (this.state === 'disposed' || this.exiting) return;
    this.exiting = true; // cerrar el fin de partida vuelve a llamar a exit()
    this.exitReason = reason;
    const eom = this.eom;
    this.eom = null;
    if (eom && reason !== 'ended') eom.close();
    this.dispose();
    this.opts.onExit?.(reason, this);
  }

  get lastExitReason(): ExitReason { return this.exitReason; }

  dispose(): void {
    if (this.state === 'disposed') return;
    this.state = 'disposed';
    if (GameScreen.current === this) GameScreen.current = null;
    try { this.replay?.dispose(); } catch (e) { console.warn('[game] dispose', e); }
    for (const u of this.unsubs) { try { u(); } catch { /* ignorado */ } }
    this.unsubs.length = 0;
    if (this.bgTimer) clearInterval(this.bgTimer);
    this.bgTimer = null;
    if (this.eomTimer) clearInterval(this.eomTimer);
    this.eomTimer = null;
    this.wheelOff?.();
    this.wheelOff = null;
    this.input?.dispose();
    this.input = null;
    const a = this.audioRef;
    if (a) { a.setOcclusionProvider(null); a.setAmbient(null); a.setAcoustics(null); }
    if (this.ge) { this.ge.setFrameCallback(null); this.ge.held = false; }
    // Cada módulo por separado: un fallo de carga a medias no debe impedir liberar el resto.
    const parts: Array<{ dispose(): void } | null | undefined> = [this.motionBlur, this.remotes, this.vm, this.effects, this.entities, this.zones, this.visual, this.assets, this.scene];
    for (const part of parts) {
      try { part?.dispose(); } catch (e) { console.warn('[game] dispose', e); }
    }
    restoreMenuScene();
    this.screenFx?.dispose();
    this.scope?.dispose();
    this.hint?.remove();
    this.loadingEl?.remove();
    this.ui?.dispose();
    this.ui = null;
    const w = window as unknown as { __zf?: { game?: unknown } };
    if (w.__zf && w.__zf.game === this) w.__zf.game = null;
  }

  // =================================================================== depuración (?devinput=1)

  private installDebug(): void {
    void import('./debug').then((m) => m.installDebugHooks(this, this.mapper)).catch(() => undefined);
  }

  /** Eye position of the predicted player (sin interpolación) — utilidades/pruebas. */
  predictedEye(out: Vec3 = this.tmpEye): Vec3 { return eyePos(this.predictor.move, out); }
  /** Acceso para depuración. */
  get inputController(): InputController | null { return this.input; }
  get headTmp(): Vector3 { return this.tmpV3; }
}
