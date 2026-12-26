/**
 * Screens of the devices held in the left hand: a small canvas redrawn while it is in view. The tablet starts up, shows
 * what is being asked for (a radar, a target, the view of a drone…) and confirms it; the radio shows channel and level.
 * Pictures and figures only: nothing to translate.
 */
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { clamp01, easeOutQuad, lerp, smoothstep } from '../../animation/easing';

export interface ScreenRect {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}
/** Window of each one in its model (tools/blender/manos.py). */
export const SCREENS: Readonly<Record<string, ScreenRect>> = {
  tableta: { x: -0.011, y: 0.004, z: 0.0078, w: 0.1485, h: 0.1045 },
  radio: { x: 0.004, y: 0.029, z: 0.0162, w: 0.036, h: 0.018 },
};

const W = 384;
const H = 270;
/** Moment (of the whole gesture) in which the screen turns on, and in which it confirms. */
const ON = 0.17;
const SENT = 0.62;
const FPS = 30;
const TAU = Math.PI * 2;

const INK = '#a9f5d2';
const DIM = 'rgba(122,214,176,0.34)';
const HOT = '#ffb347';
const RED = '#ff5a43';
const OK = '#7dffa0';

/** Same buildings every time. */
const BLOCKS: readonly (readonly [number, number, number, number])[] = [
  [18, 22, 70, 46], [104, 16, 46, 70], [168, 26, 84, 34], [274, 18, 90, 58], [22, 88, 54, 70], [96, 104, 74, 40], [190, 82, 58, 62], [268, 96, 44, 44], [326, 92, 40, 78],
  [18, 178, 92, 34], [128, 164, 44, 74], [190, 166, 92, 30], [296, 186, 70, 62], [22, 228, 82, 28], [196, 214, 70, 40],
];
/** Where the enemies are (radars), in turns and share of the radius. */
const BLIPS: readonly (readonly [number, number])[] = [[0.08, 0.62], [0.21, 0.38], [0.37, 0.8], [0.55, 0.5], [0.71, 0.74], [0.88, 0.45]];

type Ctx = CanvasRenderingContext2D;

export class DeviceScreen {
  readonly material: StandardMaterial;
  private readonly tex: DynamicTexture;
  private frame = -1;
  private id = '';

  constructor(scene: Scene) {
    // Drawn by the CPU: on the GPU, the browser compiles its own shaders the first time (≈0.1 s frozen) and the upload waits for it.
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    canvas.getContext('2d', { willReadFrequently: true });
    const t = new DynamicTexture('device:screen', canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    t.anisotropicFilteringLevel = 4;
    this.tex = t;
    const m = new StandardMaterial('device:screen', scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveTexture = t;
    m.emissiveColor = Color3.Black();
    m.backFaceCulling = false;
    m.fogEnabled = false;
    this.material = m;
  }

  /** `g` = progress of the gesture (0..1), which lasts `sec` seconds. */
  draw(id: string, g: number, sec: number): void {
    const f = Math.floor(g * sec * FPS);
    if (f === this.frame && id === this.id) return;
    this.frame = f;
    this.id = id;
    const c = this.tex.getContext() as unknown as Ctx;
    if (id === 'radio') lcd(c, g, g * sec);
    else paint(c, id, g, g * sec);
    this.tex.update();
  }

  dispose(): void {
    this.material.dispose(false, false);
    this.tex.dispose();
  }
}

function paint(c: Ctx, id: string, g: number, t: number): void {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.fillStyle = '#020605';
  c.fillRect(0, 0, W, H);
  if (g < ON) return;
  const boot = smoothstep(ON, ON + 0.07, g);
  // it lights up from the middle outwards
  c.save();
  c.beginPath();
  c.rect(0, (H / 2) * (1 - easeOutQuad(boot)), W, H * easeOutQuad(boot));
  c.clip();
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0c2a24');
  bg.addColorStop(1, '#071a19');
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  c.lineJoin = 'round';
  const k = clamp01((g - ON - 0.05) / (SENT - ON - 0.05));
  const sent = clamp01((g - SENT) / 0.09);
  (VIEWS[id] ?? VIEWS.recon_radar!)(c, t, k, sent);
  frameOf(c, t, k, sent);
  c.fillStyle = `rgba(200,255,235,${(0.9 * (1 - smoothstep(0, 1, boot))).toFixed(3)})`;
  c.fillRect(0, 0, W, H);
  c.restore();
}

/** Lit panel of the radio: channel, signal, and the level of the voice while the key is held down. */
function lcd(c: Ctx, g: number, t: number): void {
  // the canvas is stretched over a wider window
  const w = 540;
  c.setTransform(W / w, 0, 0, 1, 0, 0);
  const on = smoothstep(0.14, 0.2, g);
  c.fillStyle = `rgb(${lerp(10, 176, on) | 0},${lerp(14, 214, on) | 0},${lerp(10, 92, on) | 0})`;
  c.fillRect(0, 0, w, H);
  c.fillStyle = '#10240c';
  const talk = g >= SENT && g < 0.79;
  c.font = 'bold 132px monospace';
  c.textBaseline = 'alphabetic';
  c.fillText('47.5', 26, 142);
  for (let i = 0; i < 5; i++) c.fillRect(w - 128 + i * 21, 142 - 18 - i * 19, 14, 18 + i * 19);
  for (let i = 0; i < 16; i++) {
    const level = talk ? 6 + 9 * Math.abs(Math.sin(t * 13) * Math.sin(t * 5.3 + 1)) : 0;
    c.globalAlpha = i < level ? 1 : 0.16;
    c.fillRect(28 + i * 31, 182, 23, 56);
  }
  c.globalAlpha = 1;
}

/** Status bar, and the button to confirm on the side of the key: it fills, and turns into a tick. */
function frameOf(c: Ctx, t: number, k: number, sent: number): void {
  c.fillStyle = 'rgba(2,10,9,0.72)';
  c.fillRect(0, 0, W, 20);
  c.fillStyle = INK;
  for (let i = 0; i < 4; i++) c.fillRect(12 + i * 6, 15 - i * 3, 4, 2 + i * 3);
  c.strokeStyle = INK;
  c.lineWidth = 1.5;
  c.strokeRect(W - 36, 5, 22, 10);
  c.fillRect(W - 34, 7, 14, 6);
  c.fillStyle = Math.sin(t * 9) > 0 ? RED : 'rgba(255,90,67,0.25)';
  circle(c, W - 52, 10, 3.5);
  c.fill();

  const y = 150;
  const press = sent > 0 ? 1 : 0;
  const pulse = 0.5 + 0.5 * Math.sin(t * 11);
  c.lineWidth = 3;
  c.fillStyle = press ? OK : `rgba(255,179,71,${(0.12 + 0.2 * k * pulse).toFixed(3)})`;
  c.strokeStyle = press ? OK : HOT;
  round(c, 10, y - 30, 40, 60, 8);
  c.fill();
  c.stroke();
  c.strokeStyle = press ? '#04211a' : HOT;
  c.lineWidth = 5;
  c.beginPath();
  if (press) {
    c.moveTo(20, y + 1);
    c.lineTo(27, y + 9);
    c.lineTo(41, y - 9);
  } else {
    c.moveTo(25, y - 9);
    c.lineTo(34, y);
    c.lineTo(25, y + 9);
  }
  c.stroke();
  if (sent <= 0) return;
  // confirmation: a flash and a big tick
  c.fillStyle = `rgba(125,255,160,${(0.55 * (1 - sent)).toFixed(3)})`;
  c.fillRect(0, 20, W, H - 20);
  const r = 46 * (sent < 1 ? 1 + 0.35 * Math.sin(sent * Math.PI) : 1) * easeOutQuad(clamp01(sent * 2.5));
  c.fillStyle = 'rgba(3,24,18,0.86)';
  circle(c, W / 2 + 18, H / 2 + 8, r + 5);
  c.fill();
  c.strokeStyle = OK;
  c.lineWidth = 6;
  c.stroke();
  c.lineWidth = 11;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(W / 2 + 18 - r * 0.45, H / 2 + 8 + r * 0.02);
  c.lineTo(W / 2 + 18 - r * 0.12, H / 2 + 8 + r * 0.36);
  c.lineTo(W / 2 + 18 + r * 0.48, H / 2 + 8 - r * 0.36);
  c.stroke();
  c.lineCap = 'butt';
}

function circle(c: Ctx, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, TAU);
}

function round(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function map(c: Ctx, dx = 0, dy = 0, bright = 1): void {
  c.save();
  c.translate(dx, dy);
  c.strokeStyle = `rgba(122,214,176,${0.14 * bright})`;
  c.lineWidth = 1;
  for (let x = -96; x < W + 96; x += 32) line(c, x, -96, x, H + 96);
  for (let y = -96; y < H + 96; y += 32) line(c, -96, y, W + 96, y);
  c.lineWidth = 1.5;
  for (const [x, y, w, h] of BLOCKS) {
    c.fillStyle = `rgba(94,190,155,${0.2 * bright})`;
    c.fillRect(x, y, w, h);
    c.strokeStyle = `rgba(150,240,205,${0.5 * bright})`;
    c.strokeRect(x, y, w, h);
  }
  c.restore();
}

function line(c: Ctx, x0: number, y0: number, x1: number, y1: number): void {
  c.beginPath();
  c.moveTo(x0, y0);
  c.lineTo(x1, y1);
  c.stroke();
}

function radar(c: Ctx, t: number, facing: boolean): void {
  map(c, 0, 0, 0.55);
  const x = W / 2 + 22;
  const y = H / 2 + 10;
  const R = 112;
  c.strokeStyle = DIM;
  c.lineWidth = 2;
  for (const q of [0.34, 0.67, 1]) {
    circle(c, x, y, R * q);
    c.stroke();
  }
  line(c, x - R, y, x + R, y);
  line(c, x, y - R, x, y + R);
  const a = t * 5.2;
  // the sweep, with its trail
  for (let i = 0; i < 16; i++) {
    c.fillStyle = `rgba(125,255,190,${(0.26 * (1 - i / 16) ** 1.6).toFixed(3)})`;
    c.beginPath();
    c.moveTo(x, y);
    c.arc(x, y, R, a - (i + 1) * 0.085, a - i * 0.085 + 0.01);
    c.fill();
  }
  c.strokeStyle = INK;
  c.lineWidth = 3;
  line(c, x, y, x + Math.cos(a) * R, y + Math.sin(a) * R);
  for (const [turn, r] of BLIPS) {
    const b = turn * TAU;
    const age = (((a - b) % TAU) + TAU) % TAU;
    const v = Math.exp(-age * 0.55);
    const px = x + Math.cos(b) * r * R;
    const py = y + Math.sin(b) * r * R;
    c.fillStyle = `rgba(255,90,67,${v.toFixed(3)})`;
    if (facing) {
      const f = b * 3.1;
      c.beginPath();
      c.moveTo(px + Math.cos(f) * 12, py + Math.sin(f) * 12);
      c.lineTo(px + Math.cos(f + 2.5) * 9, py + Math.sin(f + 2.5) * 9);
      c.lineTo(px + Math.cos(f - 2.5) * 9, py + Math.sin(f - 2.5) * 9);
      c.fill();
    } else {
      circle(c, px, py, 7);
      c.fill();
    }
  }
  c.fillStyle = INK;
  circle(c, x, y, 5);
  c.fill();
}

/** A drone from above; `turn` of its rotors. */
function drone(c: Ctx, x: number, y: number, s: number, turn: number, armed: boolean): void {
  c.strokeStyle = INK;
  c.fillStyle = INK;
  c.lineWidth = 5 * s;
  for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    line(c, x, y, x + i * 24 * s, y + j * 20 * s);
    c.save();
    c.lineWidth = 2 * s;
    circle(c, x + i * 26 * s, y + j * 22 * s, 13 * s);
    c.stroke();
    const a = turn * 22 * i * j;
    line(c, x + i * 26 * s - Math.cos(a) * 12 * s, y + j * 22 * s - Math.sin(a) * 12 * s, x + i * 26 * s + Math.cos(a) * 12 * s, y + j * 22 * s + Math.sin(a) * 12 * s);
    c.restore();
  }
  round(c, x - 11 * s, y - 16 * s, 22 * s, 32 * s, 7 * s);
  c.fill();
  if (!armed) return;
  c.fillStyle = HOT;
  c.fillRect(x - 17 * s, y - 24 * s, 4 * s, 20 * s);
  c.fillRect(x + 13 * s, y - 24 * s, 4 * s, 20 * s);
}

function droneView(c: Ctx, t: number, k: number, armed: boolean): void {
  map(c, Math.sin(t * 0.7) * 10, lerp(26, -26, k), 0.8);
  const x = W / 2 + 22;
  const y = H / 2 + 14 - Math.sin(t * 2.2) * 3;
  // what it covers, opening ahead of it
  const r = 104 * easeOutQuad(clamp01(k * 1.6));
  c.fillStyle = armed ? 'rgba(255,179,71,0.16)' : 'rgba(125,255,190,0.16)';
  c.strokeStyle = armed ? HOT : OK;
  c.lineWidth = 2;
  c.beginPath();
  if (armed) {
    c.moveTo(x, y);
    c.arc(x, y, r * 1.1, -2.15, -0.99);
    c.closePath();
  } else c.arc(x, y, r, 0, TAU);
  c.fill();
  c.stroke();
  if (!armed) {
    circle(c, x, y, r * ((t * 1.3) % 1));
    c.stroke();
  }
  for (const [i, [bx, by]] of ([[x - 34, y - 72], [x + 46, y - 58]] as const).entries()) {
    if (k < 0.35 + i * 0.25) continue;
    c.strokeStyle = RED;
    c.lineWidth = 3;
    const q = 11 + 8 * (1 - smoothstep(0.35 + i * 0.25, 0.5 + i * 0.25, k));
    c.strokeRect(bx - q, by - q, q * 2, q * 2);
  }
  drone(c, x, y, armed ? 1.15 : 0.95, t, armed);
}

const VIEWS: Readonly<Record<string, (c: Ctx, t: number, k: number, sent: number) => void>> = {
  recon_radar: (c, t) => radar(c, t, false),
  advanced_radar: (c, t) => radar(c, t, true),
  scout_drone: (c, t, k) => droneView(c, t, k, false),
  combat_drone: (c, t, k) => droneView(c, t, k, true),
  /** Their radar, drowned in noise. */
  radar_jammer: (c, t, k, sent) => {
    radar(c, t, false);
    const n = lerp(0.06, 0.55, k) + 0.4 * (sent > 0 ? 1 : 0);
    const seed = Math.floor(t * 18);
    for (let i = 0; i < 90 * n; i++) {
      const r = (q: number): number => {
        const v = Math.sin(seed * 12.9898 + i * 78.233 + q * 37.719) * 43758.5453;
        return v - Math.floor(v);
      };
      c.fillStyle = r(3) > 0.5 ? 'rgba(210,255,238,0.55)' : 'rgba(4,20,16,0.7)';
      c.fillRect(56 + r(1) * (W - 60), 22 + r(2) * (H - 26), 24 + r(4) * 90, 2 + r(5) * 5);
    }
    c.strokeStyle = RED;
    c.lineWidth = 9;
    const x = W / 2 + 22;
    const y = H / 2 + 10;
    c.globalAlpha = smoothstep(0.25, 0.6, k);
    circle(c, x, y, 60);
    c.stroke();
    line(c, x - 42, y - 42, x + 42, y + 42);
    c.globalAlpha = 1;
  },
  /** Point marked on the map: the sight closes on it. */
  precision_strike: (c, t, k) => target(c, t, k, false),
  gunship: (c, t, k) => target(c, t, k, true),
  /** Rings of the pulse over the map, and what they put out. */
  emp_storm: (c, t, k, sent) => {
    map(c, 0, 0, 0.8);
    const x = W / 2 + 22;
    const y = H / 2 + 10;
    c.strokeStyle = '#8fd8ff';
    for (let i = 0; i < 4; i++) {
      const r = ((t * 0.9 + i / 4) % 1) * 150 * (0.35 + 0.65 * k);
      c.globalAlpha = 1 - r / 160;
      c.lineWidth = 5;
      circle(c, x, y, r);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.fillStyle = sent > 0 ? '#ffffff' : '#ffe27a';
    const s = 1.5 + 0.12 * Math.sin(t * 12);
    c.beginPath();
    for (const [i, [px, py]] of ([[6, -34], [-18, 5], [-3, 5], [-8, 34], [18, -7], [3, -7]] as const).entries()) {
      if (i === 0) c.moveTo(x + px * s, y + py * s);
      else c.lineTo(x + px * s, y + py * s);
    }
    c.fill();
  },
};

function target(c: Ctx, t: number, k: number, orbit: boolean): void {
  const x = lerp(W / 2 + 70, W / 2 + 26, easeOutQuad(clamp01(k * 1.5)));
  const y = lerp(H / 2 - 40, H / 2 + 14, easeOutQuad(clamp01(k * 1.5)));
  map(c);
  c.strokeStyle = RED;
  c.lineWidth = 4;
  const r = lerp(86, 34, smoothstep(0.1, 0.8, k));
  circle(c, x, y, r);
  c.stroke();
  for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) line(c, x + i * (r - 14), y + j * (r - 14), x + i * (r + 22), y + j * (r + 22));
  c.fillStyle = RED;
  circle(c, x, y, 6);
  c.fill();
  if (!orbit) return;
  c.strokeStyle = HOT;
  c.setLineDash([12, 9]);
  c.lineWidth = 3;
  c.beginPath();
  c.ellipse(x, y, 122, 92, 0, 0, TAU);
  c.stroke();
  c.setLineDash([]);
  const a = t * 1.6;
  const px = x + Math.cos(a) * 122;
  const py = y + Math.sin(a) * 92;
  c.save();
  c.translate(px, py);
  c.rotate(a + Math.PI);
  c.fillStyle = HOT;
  c.fillRect(-4, -18, 8, 36);
  c.fillRect(-24, -5, 48, 9);
  c.fillRect(-10, 13, 20, 5);
  c.restore();
}
