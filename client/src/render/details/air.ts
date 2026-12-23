/**
 * What floats: dust motes around the camera and, far beyond the bounds, smoke columns and banks of mist (plus wisps over
 * roof vents). Two draw calls, animated entirely in the vertex shader. The vertex positions are all zero, so any other
 * pass that draws these meshes (glow, depth) gets degenerate triangles.
 */
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { particleScale } from '../../engine/graphicsSettings';
import { hashString, mulberry32 } from '../../engine/proceduralTextures';
import { staticMesh } from './common';
import type { DetailContext } from './index';
import type { DetailTheme } from './themes';

const MOTE_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec4 aSeed;
attribute vec2 aCorner;
uniform mat4 view;
uniform mat4 projection;
uniform vec3 uCam;
uniform float uTime;
uniform float uAlpha;
uniform vec4 uLights[12];
varying vec2 vC;
varying float vA;
void main() {
  vec3 box = vec3(10.0, 5.0, 10.0);
  float s = aSeed.w;
  vec3 drift = vec3(0.07, -0.012, 0.04) * uTime + 0.15 * vec3(sin(uTime * 0.31 + s * 40.0), sin(uTime * 0.23 + s * 17.0), cos(uTime * 0.27 + s * 29.0));
  vec3 p = uCam + mod(aSeed.xyz * box + drift - uCam, box) - box * 0.5;
  vec3 d = abs(p - uCam) / (box * 0.5);
  float edge = 1.0 - smoothstep(0.65, 1.0, max(d.x, max(d.y, d.z)));
  float lamp = 0.0;
  for (int i = 0; i < 12; i++) {
    if (uLights[i].w > 0.0) lamp += max(0.0, 1.0 - length(p - uLights[i].xyz) / (uLights[i].w * 0.5));
  }
  float twinkle = 0.65 + 0.35 * sin(uTime * (0.6 + s) + s * 90.0);
  vA = uAlpha * edge * smoothstep(0.4, 1.2, length(p - uCam)) * (1.0 + min(lamp, 1.0) * 1.5) * twinkle;
  vC = aCorner;
  vec4 v = view * vec4(position + p, 1.0);
  v.xy += aCorner * (0.0035 + 0.006 * fract(s * 7.31));
  gl_Position = projection * v;
}
`;

const MOTE_FRAGMENT = `
precision highp float;
uniform vec3 uColor;
varying vec2 vC;
varying float vA;
void main() {
  gl_FragColor = vec4(uColor, vA * max(0.0, 1.0 - dot(vC, vC)));
}
`;

const PUFF_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec3 aBase;
attribute vec4 aRise;
attribute vec4 aSize;
attribute vec4 aColor;
attribute vec2 aCorner;
uniform mat4 view;
uniform mat4 projection;
uniform vec3 uCam;
uniform vec3 uFog;
uniform float uDensity;
uniform float uTime;
uniform vec2 uWind;
varying vec2 vC;
varying vec4 vColor;
varying float vSeed;
void main() {
  float age = fract(uTime / aRise.y + aRise.z);
  vec3 p = aBase;
  p.y += aRise.x * pow(age, 0.85);
  p.xz += uWind * (age * age * aRise.x * 0.55 + age * aRise.w);
  p.xz += vec2(sin(age * 9.0 + aSize.w), cos(age * 7.0 + aSize.w * 1.7)) * aSize.y * 0.12 * age;
  float size = mix(aSize.x, aSize.y, age);
  float fade = smoothstep(0.0, 0.14, age) * (1.0 - smoothstep(0.55, 1.0, age));
  float far = length(p.xz - uCam.xz) * uDensity;
  float clear = max(0.3, exp(-far * far * 0.6));
  vec3 col = mix(aColor.rgb, uFog, age * 0.7);
  vColor = vec4(mix(uFog, col, clear), aColor.a * fade);
  vC = aCorner;
  vSeed = aSize.w;
  vec4 v = view * vec4(position + p, 1.0);
  v.xy += aCorner * size * vec2(aSize.z, 1.0);
  gl_Position = projection * v;
}
`;

const PUFF_FRAGMENT = `
precision highp float;
varying vec2 vC;
varying vec4 vColor;
varying float vSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float r = length(vC);
  if (r > 1.0) discard;
  float n = noise(vC * 2.3 + vSeed * 7.0) * 0.65 + noise(vC * 5.7 + vSeed * 3.0) * 0.35;
  float a = vColor.a * smoothstep(1.0, 0.25, r + (n - 0.5) * 0.9) * (1.0 - smoothstep(0.8, 1.0, r));
  gl_FragColor = vec4(vColor.rgb * (0.88 + 0.24 * n), a);
}
`;

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

/** A quad per particle: each attribute holds the particle's values on its 4 vertices. */
function quads(ctx: DetailContext, name: string, attrs: ReadonlyArray<readonly [string, number]>, particles: ReadonlyArray<readonly number[]>): Mesh {
  const n = particles.length;
  const mesh = new Mesh(name, ctx.scene);
  const indices: number[] = [];
  const corner = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) {
    CORNERS.forEach(([x, y], k) => corner.set([x, y], (i * 4 + k) * 2));
    indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  mesh.setVerticesData('position', new Float32Array(n * 12), false, 3);
  let at = 0;
  for (const [kind, size] of attrs) {
    const data = new Float32Array(n * 4 * size);
    particles.forEach((p, i) => {
      for (let k = 0; k < 4; k++) for (let c = 0; c < size; c++) data[(i * 4 + k) * size + c] = p[at + c] as number;
    });
    mesh.setVerticesData(kind, data, false, size);
    at += size;
  }
  mesh.setVerticesData('aCorner', corner, false, 2);
  mesh.setIndices(indices);
  staticMesh(ctx, mesh);
  mesh.receiveShadows = false;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

function material(ctx: DetailContext, key: string, vertexSource: string, fragmentSource: string, attributes: string[], uniforms: string[]): ShaderMaterial {
  const mat = new ShaderMaterial(`${ctx.scope}:detail:${key}`, ctx.scene, { vertexSource, fragmentSource }, { attributes: ['position', ...attributes], uniforms: ['view', 'projection', ...uniforms], needAlphaBlending: true });
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  ctx.assets.adoptMaterial(mat.name, mat, ctx.scope);
  return mat;
}

export interface Air {
  meshes: Mesh[];
  update(dt: number, x: number, y: number, z: number): void;
}

export function buildAir(ctx: DetailContext, theme: DetailTheme): Air | null {
  const { map, gfx } = ctx;
  const rng = mulberry32(hashString(`${map.id}:air`));
  const scale = particleScale(gfx);
  const slow = gfx.reduceMotion ? 0.35 : 1;
  const meshes: Mesh[] = [];
  const clocks: ShaderMaterial[] = [];
  const cam = new Vector3();
  let motes: ShaderMaterial | null = null;
  let indoor = 0;
  let time = 0;

  if (theme.motes[0] > 0 || theme.motes[1] > 0) {
    const seeds = Array.from({ length: Math.round(520 * scale) }, () => [rng(), rng(), rng(), rng()]);
    const mat = material(ctx, 'motes', MOTE_VERTEX, MOTE_FRAGMENT, ['aSeed', 'aCorner'], ['uCam', 'uTime', 'uAlpha', 'uLights', 'uColor']);
    mat.alphaMode = Constants.ALPHA_ADD;
    const lights: number[] = [];
    for (let i = 0; i < 12; i++) {
      const l = map.lights[i];
      lights.push(l?.pos.x ?? 0, l?.pos.y ?? 0, l?.pos.z ?? 0, l?.range ?? 0);
    }
    mat.setArray4('uLights', lights);
    mat.setColor3('uColor', Color3.Lerp(Color3.FromHexString(map.theme.sunColor), Color3.White(), 0.5));
    mat.setVector3('uCam', cam);
    mat.setFloat('uTime', 0);
    mat.setFloat('uAlpha', theme.motes[0]);
    const mesh = quads(ctx, 'detail:motes', [['aSeed', 4]], seeds);
    mesh.material = mat;
    mesh.alphaIndex = 6;
    meshes.push(mesh);
    motes = mat;
  }

  // particle: base(3), height/period/phase/drift(4), start size/end size/aspect/seed(4), colour(4)
  const puffs: number[][] = [];
  const column = (x: number, y: number, z: number, height: number, period: number, n: number, s0: number, s1: number, col: Color3, a: number): void => {
    for (let i = 0; i < n; i++)
      puffs.push([x + (rng() - 0.5) * s0 * 0.5, y, z + (rng() - 0.5) * s0 * 0.5, height * (0.9 + rng() * 0.2), period, (i + rng() * 0.6) / n, 0, s0, s1 * (0.75 + rng() * 0.5), 1, rng() * 20, col.r, col.g, col.b, a]);
  };
  const night = map.theme.night;
  const fog = Color3.FromHexString(map.theme.fogColor);
  const count = Math.max(0.6, scale);
  // at night the column is lit from below and reads lighter than the sky
  const soot = night ? Color3.Lerp(fog, Color3.White(), 0.16) : fog.scale(0.3);
  for (const p of theme.smoke) column(p.x, p.y, p.z, p.height, p.height * 1.1, Math.round(34 * count), p.width * 0.18, p.width * 0.75, soot, 0.62);
  if (theme.steam) {
    const white = Color3.Lerp(fog, Color3.White(), night ? 0.25 : 0.45);
    for (const v of map.props.filter((p) => p.kind === 'vent' && p.pos.y > 2.5).slice(0, 8)) column(v.pos.x, v.pos.y + 0.35, v.pos.z, 2.6, 4.5, 9, 0.2, 1.1, white, 0.16);
  }
  if (theme.haze) {
    const b = map.bounds;
    const hx = (b.max.x - b.min.x) / 2;
    const hz = (b.max.z - b.min.z) / 2;
    const white = Color3.Lerp(fog, Color3.White(), 0.18);
    for (let i = 0; i < theme.haze; i++) {
      // ring beyond the bounds
      const a = ((i + rng() * 0.5) / theme.haze) * Math.PI * 2;
      const out = 12 + rng() * 16;
      const k = 1 / Math.max(Math.abs(Math.cos(a)) / (hx + out), Math.abs(Math.sin(a)) / (hz + out));
      const size = 3 + rng() * 3;
      puffs.push([(b.min.x + b.max.x) / 2 + Math.cos(a) * k, rng() * 2, (b.min.z + b.max.z) / 2 + Math.sin(a) * k, 1.5, 50 + rng() * 30, rng(), 14, size, size * 1.3, 2.8, rng() * 20, white.r, white.g, white.b, 0.2]);
    }
  }
  if (puffs.length) {
    const mat = material(ctx, 'puffs', PUFF_VERTEX, PUFF_FRAGMENT, ['aBase', 'aRise', 'aSize', 'aColor', 'aCorner'], ['uCam', 'uTime', 'uWind', 'uFog', 'uDensity']);
    mat.setVector3('uCam', cam);
    mat.setFloat('uTime', 0);
    mat.setVector2('uWind', new Vector2(0.86, 0.5));
    mat.setColor3('uFog', fog);
    mat.setFloat('uDensity', map.theme.fogDensity);
    const mesh = quads(ctx, 'detail:puffs', [['aBase', 3], ['aRise', 4], ['aSize', 4], ['aColor', 4]], puffs);
    mesh.material = mat;
    mesh.alphaIndex = 4;
    meshes.push(mesh);
    clocks.push(mat);
  }

  if (!meshes.length) return null;
  return {
    meshes,
    update(dt, x, y, z) {
      time = (time + dt * slow) % 3600;
      cam.set(x, y, z);
      for (let i = 0; i < clocks.length; i++) (clocks[i] as ShaderMaterial).setFloat('uTime', time);
      if (!motes) return;
      // under a roof the lamps pick the dust out
      indoor += ((ctx.coverAt(x, z) > y ? 1 : 0) - indoor) * Math.min(1, dt * 2);
      motes.setFloat('uTime', time);
      motes.setFloat('uAlpha', theme.motes[0] + (theme.motes[1] - theme.motes[0]) * indoor);
    },
  };
}
