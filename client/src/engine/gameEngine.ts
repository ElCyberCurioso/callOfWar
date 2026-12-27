/**
 * GameEngine — owns the Babylon engine, the render loop, FPS cap, render scale, dynamic resolution,
 * post-processing of the active camera and graceful WebGL context loss handling.
 *
 * Usage:
 *   const ge = await createGameEngine(canvas, gfx);
 *   const scene = ge.createScene();
 *   ge.setScene(scene, camera);          // rendered automatically each frame (after the callback)
 *   ge.setFrameCallback((dtMs) => { ...update game/render objects... });
 *   ge.start();
 *
 * The frame callback runs only on frames that are actually rendered (after the FPS cap), with
 * dtMs = time since the previous rendered frame (clamped to 250 ms).
 */
import { Effect } from '@babylonjs/core/Materials/effect';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Observable } from '@babylonjs/core/Misc/observable';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { pixelRatioFor, type GraphicsSettings } from './graphicsSettings';
import { PostFx } from './postFx';

export interface EngineStats {
  fps: number;
  /** Average time between rendered frames (ms). */
  frameMs: number;
  /** CPU time spent in callback + scene.render (ms). */
  cpuMs: number;
  drawCalls: number;
  activeMeshes: number;
  activeParticles: number;
  /** Current effective resolution scale (renderScale × dynamic factor). */
  resolutionScale: number;
  textureMemoryMB?: number;
  jsHeapMB?: number;
}

export interface GameEngine {
  readonly engine: AbstractEngine;
  readonly canvas: HTMLCanvasElement;
  /** 'webgl2' | 'webgl1' */
  readonly backend: string;
  /** Fired when the GPU context is lost / restored (UI may show a notice). */
  readonly onContextLost: Observable<void>;
  readonly onContextRestored: Observable<void>;
  /** A shader could not be prepared: whatever uses it is not drawn. Late observers are told too. */
  readonly onDrawError: Observable<string>;
  readonly graphics: GraphicsSettings;
  setGraphics(gfx: GraphicsSettings): void;
  /** Creates a scene with ZERO FRONT defaults (tone mapping, no pointer picking, dark clear colour). */
  createScene(): Scene;
  /** Scene rendered automatically every frame with post-processing attached to `camera`. */
  setScene(scene: Scene | null, camera?: Camera | null): void;
  readonly activeScene: Scene | null;
  /** While true nothing is drawn or updated and the last image stays on screen (a scene is being prepared). */
  held: boolean;
  setFrameCallback(cb: ((dtMs: number) => void) | null): void;
  start(): void;
  stop(): void;
  readonly running: boolean;
  getStats(): EngineStats;
  resize(): void;
  dispose(): void;
}

type DrawCounterEngine = AbstractEngine & { _drawCalls?: { fetchNewFrame(): void; current: number } };

class GameEngineImpl implements GameEngine {
  readonly onContextLost = new Observable<void>();
  readonly onContextRestored = new Observable<void>();
  readonly onDrawError = new Observable<string>(undefined, true);
  private gfx: GraphicsSettings;
  private scene: Scene | null = null;
  private camera: Camera | null = null;
  private postFx: PostFx | null = null;
  held = false;
  private frameCb: ((dtMs: number) => void) | null = null;
  private isRunning = false;
  private contextLost = false;
  private disposed = false;

  // timing
  private lastTick = 0;
  private lastRender = 0;
  private acc = 0;
  // stats
  private frameCount = 0;
  private statWindowStart = 0;
  private fps = 0;
  private frameMsAvg = 16.7;
  private cpuMsAvg = 0;
  private drawCalls = 0;
  private texMemMB = 0;
  private texMemAt = 0;
  // dynamic resolution
  private dynScale = 1;
  private dynWindowStart = 0;
  private dynFrames = 0;
  private dynGoodWindows = 0;

  private readonly onResize = (): void => this.resize();
  private resizeObserver: ResizeObserver | null = null;

  constructor(
    readonly engine: AbstractEngine,
    readonly canvas: HTMLCanvasElement,
    readonly backend: string,
    gfx: GraphicsSettings,
  ) {
    this.gfx = gfx;
    engine.onContextLostObservable.add(() => {
      this.contextLost = true;
      this.onContextLost.notifyObservers();
    });
    engine.onContextRestoredObservable.add(() => {
      this.contextLost = false;
      this.applyScaling();
      this.onContextRestored.notifyObservers();
    });
    engine.onEffectErrorObservable.add(({ errors }) => {
      if (!this.contextLost) this.onDrawError.notifyObservers(errors);
    });
    window.addEventListener('resize', this.onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
    this.applyScaling();
  }

  get graphics(): GraphicsSettings {
    return this.gfx;
  }
  get activeScene(): Scene | null {
    return this.scene;
  }
  get running(): boolean {
    return this.isRunning;
  }

  setGraphics(gfx: GraphicsSettings): void {
    const dynChanged = gfx.dynamicResolution !== this.gfx.dynamicResolution;
    this.gfx = gfx;
    if (!gfx.dynamicResolution || dynChanged) this.dynScale = 1;
    this.applyScaling();
    this.postFx?.setGraphics(gfx);
    if (this.camera) this.camera.maxZ = Math.max(this.camera.maxZ, gfx.drawDistance);
  }

  private applyScaling(): void {
    const css = this.canvas.clientHeight || window.innerHeight;
    this.engine.setHardwareScalingLevel(1 / pixelRatioFor(this.gfx, css, window.devicePixelRatio, this.dynScale));
  }

  createScene(): Scene {
    const scene = new Scene(this.engine);
    scene.clearColor = new Color4(0.06, 0.065, 0.07, 1);
    scene.skipPointerMovePicking = true;
    scene.autoClearDepthAndStencil = true;
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.0;
    ip.contrast = 1.12;
    return scene;
  }

  setScene(scene: Scene | null, camera: Camera | null = null): void {
    if (this.postFx && (this.postFx.scene !== scene || this.postFx.camera !== camera)) {
      this.postFx.dispose();
      this.postFx = null;
    }
    this.scene = scene;
    this.camera = camera ?? scene?.activeCamera ?? null;
    if (scene && this.camera) {
      scene.activeCamera = this.camera;
      if (!this.postFx) this.postFx = new PostFx(scene, this.camera, this.gfx);
    }
  }

  setFrameCallback(cb: ((dtMs: number) => void) | null): void {
    this.frameCb = cb;
  }

  start(): void {
    if (this.isRunning || this.disposed) return;
    this.isRunning = true;
    const now = performance.now();
    this.lastTick = now;
    this.lastRender = now;
    this.statWindowStart = now;
    this.dynWindowStart = now;
    this.acc = 0;
    this.engine.runRenderLoop(this.loop);
  }

  stop(): void {
    if (!this.isRunning) return;
    this.isRunning = false;
    this.engine.stopRenderLoop(this.loop);
  }

  private readonly loop = (): void => {
    const now = performance.now();
    const tickDt = now - this.lastTick;
    this.lastTick = now;
    if (this.contextLost || this.disposed || this.held) return;
    const cap = this.gfx.fpsLimit;
    if (cap > 0) {
      const interval = 1000 / cap;
      this.acc += tickDt;
      if (this.acc < interval - 1) return; // skip this display refresh
      this.acc -= interval;
      if (this.acc < 0) this.acc = 0;
      if (this.acc > interval) this.acc = 0;
    }
    const dt = Math.min(250, Math.max(0, now - this.lastRender));
    this.lastRender = now;

    const eng = this.engine as DrawCounterEngine;
    eng._drawCalls?.fetchNewFrame();
    const t0 = performance.now();
    try {
      this.frameCb?.(dt);
      if (this.scene && this.scene.activeCamera && !this.scene.isDisposed) this.scene.render();
    } catch (err) {
      console.error('[GameEngine] frame error', err);
    }
    const cpu = performance.now() - t0;
    this.drawCalls = eng._drawCalls?.current ?? 0;

    // stats
    this.frameCount++;
    this.frameMsAvg += (dt - this.frameMsAvg) * 0.1;
    this.cpuMsAvg += (cpu - this.cpuMsAvg) * 0.1;
    const win = now - this.statWindowStart;
    if (win >= 500) {
      this.fps = (this.frameCount * 1000) / win;
      this.frameCount = 0;
      this.statWindowStart = now;
    }
    this.updateDynamicResolution(now);
  };

  private updateDynamicResolution(now: number): void {
    if (!this.gfx.dynamicResolution) return;
    this.dynFrames++;
    const win = now - this.dynWindowStart;
    if (win < 1000) return;
    const fps = (this.dynFrames * 1000) / win;
    this.dynFrames = 0;
    this.dynWindowStart = now;
    const target = this.gfx.fpsLimit > 0 ? Math.min(this.gfx.fpsLimit, 60) : 60;
    let changed = false;
    if (fps < target * 0.88 && this.dynScale > 0.55) {
      this.dynScale = Math.max(0.55, this.dynScale - (fps < target * 0.7 ? 0.1 : 0.05));
      this.dynGoodWindows = 0;
      changed = true;
    } else if (fps >= target * 0.97) {
      this.dynGoodWindows++;
      if (this.dynGoodWindows >= 3 && this.dynScale < 1) {
        this.dynScale = Math.min(1, this.dynScale + 0.05);
        this.dynGoodWindows = 0;
        changed = true;
      }
    } else {
      this.dynGoodWindows = 0;
    }
    if (changed) this.applyScaling();
  }

  getStats(): EngineStats {
    const now = performance.now();
    if (now - this.texMemAt > 2000) {
      this.texMemAt = now;
      let bytes = 0;
      for (const t of this.engine.getLoadedTexturesCache()) {
        const faces = t.isCube ? 6 : 1;
        bytes += t.width * t.height * 4 * faces * (t.generateMipMaps ? 1.33 : 1);
      }
      this.texMemMB = bytes / (1024 * 1024);
    }
    const perf = performance as Performance & { memory?: { usedJSHeapSize: number } };
    return {
      fps: this.fps,
      frameMs: this.frameMsAvg,
      cpuMs: this.cpuMsAvg,
      drawCalls: this.drawCalls,
      activeMeshes: this.scene ? this.scene.getActiveMeshes().length : 0,
      activeParticles: this.scene ? this.scene.getActiveParticles() : 0,
      resolutionScale: this.gfx.renderScale * this.dynScale,
      textureMemoryMB: this.texMemMB,
      jsHeapMB: perf.memory ? perf.memory.usedJSHeapSize / (1024 * 1024) : undefined,
    };
  }

  resize(): void {
    if (this.disposed) return;
    if (this.gfx.resolution > 0) this.applyScaling(); // fixed line count: the ratio depends on the window
    else this.engine.resize();
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.resizeObserver?.disconnect();
    this.postFx?.dispose();
    this.postFx = null;
    this.scene = null;
    this.engine.dispose();
  }
}

/**
 * A material that changes while its shader is still compiling in the background discards the program half way, and
 * Chromium, which is still waiting for it, floods the console with GL_INVALID_VALUE. It is deleted when it is done.
 */
export function deleteProgramsOnceLinked(gl: WebGL2RenderingContext | WebGLRenderingContext): void {
  const ext = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
  if (!ext) return;
  const remove = gl.deleteProgram.bind(gl);
  gl.deleteProgram = (program): void => {
    if (!program || gl.isContextLost() || gl.getProgramParameter(program, ext.COMPLETION_STATUS_KHR) !== false) remove(program);
    else setTimeout(() => gl.deleteProgram(program), 50);
  };
}

/**
 * An <img> is decoded inside `texImage2D`, stopping the match for ≈20 ms per 1024 px map; an ImageBitmap arrives decoded
 * from another thread. Not in Safari, whose bitmaps ignore part of the options.
 */
function decodesOffThread(): boolean {
  return typeof createImageBitmap === 'function' && !(/Safari\//.test(navigator.userAgent) && !/Chrom(e|ium)\//.test(navigator.userAgent));
}

/**
 * Creates the engine (WebGL2, WebGL1 as fallback). There is no WebGPU option: tried with Babylon 9.40 (Dec 2026)
 * the game starts and renders on the default preset, but with SSAO (ultra preset) and motion blur enabled the
 * screen stayed black, and resolution changes lose frames with "Destroyed texture" validation errors.
 */
export async function createGameEngine(canvas: HTMLCanvasElement, gfx: GraphicsSettings): Promise<GameEngine> {
  const engine = new Engine(
    canvas,
    false,
    {
      preserveDrawingBuffer: false,
      stencil: true,
      antialias: false,
      powerPreference: 'high-performance',
      audioEngine: false,
      doNotHandleContextLost: false,
      failIfMajorPerformanceCaveat: false,
      premultipliedAlpha: false,
    },
    false,
  );
  engine.enableOfflineSupport = false;
  // Babylon drops a shader with the last material that uses it, and compiles it again when it comes back: every change
  // of weapon, and every killcam, cost several frames of 15 ms. They stay until the engine is disposed of.
  Effect.PersistentMode = true;
  engine._features.forceBitmapOverHTMLImageElement = decodesOffThread();
  deleteProgramsOnceLinked(engine._gl);
  return new GameEngineImpl(engine, canvas, engine.webGLVersion >= 2 ? 'webgl2' : 'webgl1', gfx);
}
