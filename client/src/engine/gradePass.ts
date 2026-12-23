/**
 * Last look of the image in one full-screen pass: colour grading (the maths of a small LUT), vignette, film grain and,
 * while aiming, a slight defocus of the edges of the view. The centre is never blurred: that is where people aim.
 */
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import { sceneLook } from './sceneLook';

/** Blur radius at the corners when aiming, as a fraction of the image height. */
const FOCUS_RADIUS = 0.0036;

ShaderStore.ShadersStore.zfGradeFragmentShader = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec4 grade;   // saturation, contrast, vignette, grain
uniform vec4 shadowT; // rgb, focus radius
uniform vec4 highT;   // rgb, time
uniform vec2 aspect;  // 1/aspect, image height
void main(void) {
  vec2 d = vUV - 0.5;
  vec2 q = vec2(d.x / aspect.x, d.y);
  float r = length(q);
  vec3 c = texture2D(textureSampler, vUV).rgb;
  float f = shadowT.w * smoothstep(0.24, 0.8, r);
  if (f > 0.0004) {
    vec2 s = vec2(aspect.x, 1.0) * f;
    c += texture2D(textureSampler, vUV + s * vec2(1.0, 0.0)).rgb;
    c += texture2D(textureSampler, vUV + s * vec2(-0.5, 0.866)).rgb;
    c += texture2D(textureSampler, vUV + s * vec2(-0.5, -0.866)).rgb;
    c += texture2D(textureSampler, vUV + s * vec2(0.3, 0.52)).rgb;
    c += texture2D(textureSampler, vUV + s * vec2(-0.6, 0.0)).rgb;
    c += texture2D(textureSampler, vUV + s * vec2(0.3, -0.52)).rgb;
    c /= 7.0;
  }
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(y), c, grade.x);
  c = mix(c, c * c * (3.0 - 2.0 * c), grade.y);
  c = c * mix(vec3(1.0), highT.rgb, smoothstep(0.35, 0.95, y)) + shadowT.rgb * (1.0 - smoothstep(0.0, 0.45, y));
  c *= 1.0 - grade.z * smoothstep(0.35, 1.05, r);
  float n = fract(sin(dot(floor(vUV * vec2(aspect.y / aspect.x, aspect.y)) + highT.w, vec2(12.9898, 78.233))) * 43758.5453);
  c += (n - 0.5) * grade.w * (1.0 - 0.6 * y);
  gl_FragColor = vec4(c, 1.0);
}`;

export class GradePass {
  private readonly pp: PostProcess;
  private t = 0;

  constructor(private readonly camera: Camera) {
    const pp = new PostProcess('zf-grade', 'zfGrade', {
      uniforms: ['grade', 'shadowT', 'highT', 'aspect'],
      size: 1,
      camera,
      samplingMode: Texture.BILINEAR_SAMPLINGMODE,
    });
    const look = sceneLook(camera.getScene());
    pp.onApply = (e) => {
      this.t = (this.t + 7.13) % 97;
      const s = look.shadowTint;
      const h = look.highlightTint;
      e.setFloat4('grade', look.saturation, look.contrast, look.vignette, look.grain);
      e.setFloat4('shadowT', s[0], s[1], s[2], look.focus * FOCUS_RADIUS);
      e.setFloat4('highT', h[0], h[1], h[2], this.t);
      e.setFloat2('aspect', pp.height / Math.max(1, pp.width), pp.height);
    };
    this.pp = pp;
  }

  dispose(): void {
    this.pp.dispose(this.camera);
  }
}
