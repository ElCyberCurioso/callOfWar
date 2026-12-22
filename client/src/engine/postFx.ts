/**
 * Camera post-processing driven by GraphicsSettings: FXAA (antialias) and SSAO.
 * Bloom is implemented per scene with a GlowLayer (see render/sceneRegistry.ts), not here.
 */
import { FxaaPostProcess } from '@babylonjs/core/PostProcesses/fxaaPostProcess';
import { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import '@babylonjs/core/Rendering/geometryBufferRendererSceneComponent';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Scene } from '@babylonjs/core/scene';
import type { GraphicsSettings } from './graphicsSettings';

export class PostFx {
  private fxaa: FxaaPostProcess | null = null;
  private ssao: SSAO2RenderingPipeline | null = null;
  private disposed = false;

  constructor(
    readonly scene: Scene,
    readonly camera: Camera,
    gfx: GraphicsSettings,
  ) {
    this.setGraphics(gfx);
  }

  setGraphics(gfx: GraphicsSettings): void {
    if (this.disposed) return;
    // SSAO first so FXAA stays last in the chain.
    const eng = this.scene.getEngine() as { webGLVersion?: number };
    const wantSsao = gfx.ssao && (eng.webGLVersion ?? 0) >= 2;
    let ssaoCreated = false;
    if (wantSsao && !this.ssao) {
      ssaoCreated = true;
      try {
        // Geometry buffer in its own pass, not Babylon's prepass: the prepass draws the scene into several targets
        // and every material without those outputs (sky, effects, particles) fails with GL_INVALID_OPERATION.
        const ssao = new SSAO2RenderingPipeline('zf-ssao', this.scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [this.camera], true);
        const geometry = this.scene.geometryBufferRenderer;
        if (geometry) geometry.renderTransparentMeshes = false;
        ssao.radius = 1.2;
        ssao.totalStrength = 0.9;
        ssao.base = 0.15;
        ssao.samples = 12;
        ssao.maxZ = 120;
        ssao.expensiveBlur = false;
        this.ssao = ssao;
      } catch (e) {
        console.warn('[PostFx] SSAO unavailable', e);
        this.ssao = null;
      }
    } else if (!wantSsao && this.ssao) {
      this.scene.postProcessRenderPipelineManager?.detachCamerasFromRenderPipeline('zf-ssao', [this.camera]);
      this.ssao.dispose(true);
      this.ssao = null;
    }
    if (gfx.antialias) {
      // keep FXAA last in the chain: recreate it when SSAO was just attached
      if (this.fxaa && ssaoCreated) {
        this.fxaa.dispose(this.camera);
        this.fxaa = null;
      }
      if (!this.fxaa) this.fxaa = new FxaaPostProcess('zf-fxaa', 1.0, this.camera, Texture.BILINEAR_SAMPLINGMODE);
    } else if (this.fxaa) {
      this.fxaa.dispose(this.camera);
      this.fxaa = null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.fxaa) this.fxaa.dispose(this.camera);
    this.fxaa = null;
    if (this.ssao) {
      this.scene.postProcessRenderPipelineManager?.detachCamerasFromRenderPipeline('zf-ssao', [this.camera]);
      this.ssao.dispose(true);
    }
    this.ssao = null;
  }
}
