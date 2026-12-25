/**
 * What the eye sees at the rear lens of a rifle scope: the black tube around the picture, its reticle, and the shadow that
 * creeps in from one side when the eye lags behind the rifle. The world behind is the game's own camera, already magnified.
 *
 * Only transforms and opacity change from frame to frame.
 */
import { drawScopeReticle } from '../../engine/proceduralTextures';

const div = (css: string, parent: HTMLElement): HTMLElement => {
  const el = document.createElement('div');
  el.style.cssText = `position:absolute;${css}`;
  parent.appendChild(el);
  return el;
};

export interface ScopeViewInput {
  /** 0 = not there, 1 = only the scope is seen. */
  t: number;
  /** Radius of the lens as a share of half the height of the screen. */
  radius: number;
  /** Camera turn of this frame (rad). */
  yaw: number;
  pitch: number;
  /** Camera kick of the recoil (rad). */
  kick: number;
  reduceMotion: boolean;
}

export class ScopeView {
  private readonly root: HTMLElement;
  private readonly tube: HTMLElement;
  private readonly shade: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private shown = false;
  private opacity = -1;
  private radius = 0;
  private drawn = 0;
  private time = 0;
  /** Eye against the axis of the scope, in vh, and its speed. */
  private x = 0;
  private y = 0;
  private vx = 0;
  private vy = 0;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'scope-view';
    this.root.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;display:none;--r:38vh;';
    if (parent === document.body) this.root.style.zIndex = '1'; // development pages: over their canvas
    const centre = 'left:50%;top:50%;width:0;height:0;will-change:transform;';
    this.shade = div(centre, this.root);
    div('left:calc(var(--r)*-1.6);top:calc(var(--r)*-1.6);width:calc(var(--r)*3.2);height:calc(var(--r)*3.2);background:radial-gradient(circle closest-side,transparent 46%,rgba(0,0,0,.16) 54%,rgba(0,0,0,.62) 61%,#000 70%);', this.shade);
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;left:calc(50% - var(--r));top:calc(50% - var(--r));width:calc(var(--r)*2);height:calc(var(--r)*2);';
    this.root.appendChild(this.canvas);
    // the tube: a square with a round hole and four plain sides
    this.tube = div(centre, this.root);
    div('left:calc(var(--r)*-1.1);top:calc(var(--r)*-1.1);width:calc(var(--r)*2.2);height:calc(var(--r)*2.2);background:radial-gradient(circle closest-side,transparent 89%,rgba(0,0,0,.55) 90%,#000 91%);', this.tube);
    const edge = 'calc(var(--r)*1.1 - 1px)';
    for (const css of [`left:-120vmax;right:-120vmax;bottom:${edge};height:120vmax;`, `left:-120vmax;right:-120vmax;top:${edge};height:120vmax;`]) div(`background:#000;${css}`, this.tube);
    for (const side of ['right', 'left']) div(`background:#000;top:calc(var(--r)*-1.1 - 1px);height:calc(var(--r)*2.2 + 2px);${side}:${edge};width:120vmax;`, this.tube);
    parent.prepend(this.root);
  }

  get visible(): boolean {
    return this.shown;
  }

  update(dtMs: number, s: ScopeViewInput): void {
    const on = s.t > 0.001;
    if (on !== this.shown) {
      this.shown = on;
      this.root.style.display = on ? '' : 'none';
      if (!on) this.x = this.y = this.vx = this.vy = 0;
    }
    if (!on) return;
    const o = Math.round(Math.min(1, s.t) * 100) / 100;
    if (o !== this.opacity) {
      this.opacity = o;
      this.root.style.opacity = String(o);
    }
    this.resize(Math.max(0.55, Math.min(0.9, s.radius)));
    const dt = Math.min(0.05, dtMs / 1000);
    this.time += dt;
    if (s.reduceMotion) {
      this.x = this.y = this.vx = this.vy = 0;
    } else {
      // the rifle turns and kicks first; the eye catches up
      this.vx += -s.yaw * 260 + (-150 * this.x - 17 * this.vx) * dt;
      this.vy += -s.pitch * 260 + (150 * (s.kick * 90 - this.y) - 17 * this.vy) * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    }
    const lim = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
    const breath = s.reduceMotion ? 0 : 0.22;
    const x = lim(this.x, 7) + Math.sin(this.time * 1.05) * breath;
    const y = lim(this.y, 7) + Math.sin(this.time * 1.7 + 0.6) * breath;
    this.shade.style.transform = `translate3d(${(x * 1.6).toFixed(2)}vh,${(y * 1.6).toFixed(2)}vh,0)`;
    this.tube.style.transform = `translate3d(${(x * 0.28).toFixed(2)}vh,${(y * 0.28).toFixed(2)}vh,0)`;
  }

  private resize(radius: number): void {
    if (radius !== this.radius) {
      this.radius = radius;
      this.root.style.setProperty('--r', `${(radius * 50).toFixed(2)}vh`);
    }
    const px = Math.round(radius * window.innerHeight * Math.min(2, window.devicePixelRatio || 1));
    if (px === this.drawn || px < 8) return;
    this.drawn = px;
    this.canvas.width = this.canvas.height = px;
    const ctx = this.canvas.getContext('2d');
    if (ctx) drawScopeReticle(ctx, px);
  }

  dispose(): void {
    this.root.remove();
  }
}
