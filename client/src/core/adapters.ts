/**
 * Adaptadores a módulos de otros equipos (audio y render 3D). Se cargan con import dinámico perezoso y
 * toleran su ausencia: sin audio => no-op; sin 3D/WebGL => fondo CSS animado.
 */
import type { PlayerCosmetics, WeaponLoadout } from '@zf/shared/types/content';
import type { GraphicsSettings } from '../engine/graphicsSettings';
import type { AudioBus, AudioService, SceneMode, SceneService, SceneStats } from './services';
import { probeGl } from '../engine/glProbe';

// ---------------------------------------------------------------- Audio
interface AudioEngineLike {
  unlock(): Promise<void> | void;
  init?(): void;
  play2D(key: string, o?: Record<string, unknown>): unknown;
  playMusic(name: string, fade?: number): void;
  setVolumes(v: Partial<Record<AudioBus, number>>): void;
  onSoundEvent(cb: (e: { key: string; pos?: unknown; category?: string; loudness: number }) => void): () => void;
  preloadCommon?(cb?: (d: number, t: number) => void): Promise<void>;
}

let audioEngine: AudioEngineLike | null = null;
/** Motor de audio real (si se cargó). El integrador puede usarlo para audio 3D. */
export function getAudioEngine(): AudioEngineLike | null { return audioEngine; }

export function createAudioAdapter(initialVolumes: Partial<Record<AudioBus, number>>): AudioService {
  let pendingVol = { ...initialVolumes };
  let loading: Promise<AudioEngineLike | null> | null = null;
  let wantMusic: 'menu' | 'none' = 'none';
  let unlocked = false;
  const sinks = new Set<(e: { key: string; pos?: unknown; category?: string; loudness: number }) => void>();
  let sinkUnsub: (() => void) | null = null;

  const load = (): Promise<AudioEngineLike | null> => {
    loading ??= import('../audio/index')
      .then((m) => {
        const e = new m.AudioEngine() as unknown as AudioEngineLike;
        audioEngine = e;
        e.setVolumes(pendingVol);
        sinkUnsub = e.onSoundEvent((ev) => { for (const s of sinks) s(ev); });
        return e;
      })
      .catch((err) => { console.warn('[audio] no disponible', err); return null; });
    return loading;
  };
  void sinkUnsub;

  return {
    unlock() {
      unlocked = true;
      void load().then(async (e) => {
        if (!e) return;
        try { await e.unlock(); } catch { /* ignorado */ }
        if (wantMusic === 'menu') e.playMusic('menu', 1.5);
      });
    },
    play(key) { if (unlocked && audioEngine) { try { audioEngine.play2D(key); } catch { /* clave desconocida */ } } },
    playMusic(name) {
      wantMusic = name;
      if (unlocked && audioEngine) audioEngine.playMusic(name, 1.2);
    },
    setVolumes(v) { pendingVol = { ...pendingVol, ...v }; audioEngine?.setVolumes(v); },
    onSoundEvent(cb) { sinks.add(cb); return () => sinks.delete(cb); },
  };
}

// ---------------------------------------------------------------- Escena
interface MenuSceneLike {
  setMode?(m: SceneMode): void;
  setOperator?(c: PlayerCosmetics): void;
  setWeapon?(w: WeaponLoadout): void;
  highlightAttachmentSlot?(s: string | null): void;
  attachInput?(el: HTMLElement): (() => void) | void;
  dispose?(): void;
}
interface GameEngineLike {
  setGraphics(g: GraphicsSettings): void;
  start(): void;
  stop(): void;
  getStats(): { fps: number; frameMs: number; drawCalls: number; activeMeshes: number; jsHeapMB?: number };
  readonly running: boolean;
}

let gameEngineRef: GameEngineLike | null = null;
export function getGameEngine(): GameEngineLike | null { return gameEngineRef; }

// ---- Integración con la partida (GameScreen): comparte el GameEngine y aparca la escena del menú.
interface MenuSceneHandle { scene?: unknown; camera?: unknown; update?(dtMs: number): void }
let menuSceneRef: (MenuSceneLike & MenuSceneHandle) | null = null;
let sceneInitPromise: Promise<boolean> | null = null;
/** Espera a que termine la inicialización diferida del 3D (true = hay motor). */
export function whenSceneReady(): Promise<boolean> { return sceneInitPromise ?? Promise.resolve(gameEngineRef !== null); }
/** Registra un motor creado fuera del adaptador (p. ej. sin escena de menú disponible). */
export function adoptGameEngine(ge: GameEngineLike): void { if (!gameEngineRef) gameEngineRef = ge; }
/** Devuelve el motor al menú: su escena, su cámara y su bucle. */
export function restoreMenuScene(): void {
  const ge = gameEngineRef as (GameEngineLike & { setScene?(s: unknown, c?: unknown): void; setFrameCallback?(cb: ((dt: number) => void) | null): void }) | null;
  const m = menuSceneRef;
  if (!ge?.setScene || !ge.setFrameCallback) return;
  if (m?.scene && m.camera && typeof m.update === 'function') {
    ge.setScene(m.scene, m.camera);
    ge.setFrameCallback((dt) => m.update?.(dt));
  } else {
    ge.setScene(null);
    ge.setFrameCallback(null);
    // Sin escena de menú, el lienzo conservaría el último fotograma de la partida sobre el fondo estático.
    const canvas = document.getElementById('game-canvas');
    if (canvas) canvas.style.display = 'none';
  }
}

export function createSceneAdapter(): SceneService {
  let scene: MenuSceneLike | null = null;
  let engine: GameEngineLike | null = null;
  let ok = false;
  let canvasRef: HTMLCanvasElement | null = null;
  const initImpl = async (canvas: HTMLCanvasElement, gfx: GraphicsSettings): Promise<boolean> => {
    canvasRef = canvas;
    const gl = probeGl();
    // Sin GPU, el menú 3D ocupa toda la CPU y la interfaz deja de responder: fondo estático. La partida crea su propio motor.
    if (!gl.available || gl.software) return false;
    try {
      const eng = await import('../engine/gameEngine');
      const ge = (await eng.createGameEngine(canvas, gfx)) as unknown as GameEngineLike;
      engine = ge; gameEngineRef = ge;
      // Import directo: recorrer render/** ejecutaría las páginas de demostración de render/dev.
      const { MenuScene } = await import('../render/menuScene');
      const menu = new MenuScene(ge as unknown as ConstructorParameters<typeof MenuScene>[0]);
      // Comparte lienzo con la partida: el gestor de entrada de Babylon suprimiría `mousedown` (ver GameScreen).
      // El menú usa sus propios listeners (`attachInput`).
      menu.scene.detachControl();
      scene = menu as unknown as MenuSceneLike;
      menuSceneRef = scene as MenuSceneLike & MenuSceneHandle;
      ge.start();
      ok = true;
      return true;
    } catch (e) {
      console.warn('[scene] 3D no disponible, usando fondo CSS', e);
      ok = false;
      return false;
    }
  };
  const adapter: SceneService = {
    get available() { return ok; },
    init(canvas, gfx) {
      sceneInitPromise = initImpl(canvas, gfx);
      return sceneInitPromise;
    },
    setGraphics(g) { try { engine?.setGraphics(g); } catch { /* ignorar */ } },
    setMode(m) { try { scene?.setMode?.(m); } catch { /* ignorar */ } },
    setOperator(c) { try { scene?.setOperator?.(c); } catch { /* ignorar */ } },
    setWeapon(w) { try { scene?.setWeapon?.(w); } catch { /* ignorar */ } },
    highlightAttachmentSlot(s) { try { scene?.highlightAttachmentSlot?.(s); } catch { /* ignorar */ } },
    attachInput(el) {
      try { const off = scene?.attachInput?.(el); return typeof off === 'function' ? off : () => {}; } catch { return () => {}; }
    },
    setActive(active) {
      try {
        if (!engine) return;
        if (active && !engine.running) engine.start();
        if (!active && engine.running) engine.stop();
        if (canvasRef) canvasRef.style.display = active ? '' : 'none';
      } catch { /* ignorar */ }
    },
    stats(): SceneStats | null { return engine ? engine.getStats() : null; },
  };
  return adapter;
}
