/**
 * Camera post-processing driven by GraphicsSettings: SSAO, colour grading (cinematic) and FXAA (antialias), in that order.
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
import { GradePass } from './gradePass';

export class PostFx {
  private fxaa: FxaaPostProcess | null = null;
  private ssao: SSAO2RenderingPipeline | null = null;
  private grade: GradePass | null = null;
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
        // junctions of props and small steps: the large-scale occlusion is baked (render/surface)
        ssao.radius = 0.9;
        ssao.totalStrength = 1.35;
        ssao.base = 0.05;
        ssao.samples = 16;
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
    // fixed order (SSAO, grading, FXAA): a pass inserted before others means recreating those after it
    const reorder = ssaoCreated || gfx.cinematic !== (this.grade !== null);
    if (reorder) {
      this.grade?.dispose();
      this.grade = null;
      this.fxaa?.dispose(this.camera);
      this.fxaa = null;
    }
    if (gfx.cinematic && !this.grade) this.grade = new GradePass(this.camera);
    if (gfx.antialias && !this.fxaa) this.fxaa = new FxaaPostProcess('zf-fxaa', 1.0, this.camera, Texture.BILINEAR_SAMPLINGMODE);
    else if (!gfx.antialias && this.fxaa) {
      this.fxaa.dispose(this.camera);
      this.fxaa = null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.fxaa) this.fxaa.dispose(this.camera);
    this.fxaa = null;
    this.grade?.dispose();
    this.grade = null;
    if (this.ssao) {
      this.scene.postProcessRenderPipelineManager?.detachCamerasFromRenderPipeline('zf-ssao', [this.camera]);
      this.ssao.dispose(true);
    }
    this.ssao = null;
  }
}
