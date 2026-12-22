/**
 * Desenfoque de movimiento opcional: una sola pasada que promedia unas pocas muestras en la dirección en la
 * que ha girado la cámara desde el frame anterior. El centro (mira y arma) se desenfoca menos que los bordes.
 * Apagado no existe la pasada: no cuesta nada.
 */
import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import { angleDelta } from './interpolation';

/** Parte del frame que el «obturador» está abierto. */
const SHUTTER = 0.5;
/** Desplazamiento máximo, en fracción de pantalla. */
const MAX_SHIFT = 0.035;
/** Un giro mayor en un solo frame es un corte de cámara (reaparición, repetición), no movimiento. */
const CUT_RAD = 0.6;

/** Desplazamiento de la imagen (UV) por un giro de cámara. Sin asignaciones. */
export function blurShift(dYaw: number, dPitch: number, fovV: number, aspect: number, dtMs: number, out: { x: number; y: number }): void {
  out.x = 0; out.y = 0;
  if (Math.abs(dYaw) > CUT_RAD || Math.abs(dPitch) > CUT_RAD || !(dtMs > 0)) return;
  // A menos FPS el giro por frame es mayor: se normaliza a 60 Hz para que el efecto no crezca al ir mal de rendimiento.
  const k = SHUTTER * Math.min(1.5, 16.7 / dtMs);
  const h = 2 * Math.tan(fovV / 2);
  let x = (dYaw / (h * aspect)) * k;
  let y = (dPitch / h) * k;
  const l = Math.sqrt(x * x + y * y);
  if (l < 0.0004) return;
  if (l > MAX_SHIFT) { x *= MAX_SHIFT / l; y *= MAX_SHIFT / l; }
  out.x = x; out.y = y;
}

ShaderStore.ShadersStore.zfMotionBlurFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 shift;
void main(void) {
  vec2 d = vUV - 0.5;
  vec2 s = shift * mix(0.25, 1.0, smoothstep(0.05, 0.35, length(d)));
  vec4 c = texture2D(textureSampler, vUV);
  vec3 a = c.rgb;
  a += texture2D(textureSampler, vUV + s * -0.5).rgb;
  a += texture2D(textureSampler, vUV + s * -0.3).rgb;
  a += texture2D(textureSampler, vUV + s * -0.1).rgb;
  a += texture2D(textureSampler, vUV + s * 0.1).rgb;
  a += texture2D(textureSampler, vUV + s * 0.3).rgb;
  a += texture2D(textureSampler, vUV + s * 0.5).rgb;
  gl_FragColor = vec4(a / 7.0, c.a);
}`;

export class MotionBlur {
  private pp: PostProcess | null = null;
  private yaw = NaN;
  private pitch = 0;
  private readonly shift = { x: 0, y: 0 };

  constructor(private readonly camera: FreeCamera) {}

  get enabled(): boolean { return this.pp !== null; }

  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    if (!on) { this.pp?.dispose(this.camera); this.pp = null; return; }
    const pp = new PostProcess('zf-mblur', 'zfMotionBlur', { uniforms: ['shift'], size: 1, camera: this.camera, samplingMode: Texture.BILINEAR_SAMPLINGMODE });
    pp.onApply = (e) => { e.setFloat2('shift', this.shift.x, this.shift.y); };
    this.pp = pp;
    this.yaw = NaN;
  }

  /** Tras colocar la cámara. */
  update(dtMs: number): void {
    if (!this.pp) return;
    const r = this.camera.rotation;
    const dy = Number.isNaN(this.yaw) ? 0 : angleDelta(this.yaw, r.y);
    const dp = r.x - this.pitch;
    this.yaw = r.y; this.pitch = r.x;
    blurShift(dy, dp, this.camera.fov, this.camera.getEngine().getAspectRatio(this.camera), dtMs, this.shift);
  }

  dispose(): void { this.setEnabled(false); }
}
