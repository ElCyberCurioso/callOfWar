/** Números de daño flotantes: elementos DOM reutilizados, proyectados con la cámara del mundo. */
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { h } from '../ui/dom';
import type { TargetHit } from './targets';

const POOL = 14;
const LIFE_MS = 950;

interface Num { el: HTMLElement; text: HTMLElement; dist: HTMLElement; pos: Vector3; age: number; dx: number }

export class DamageNumbers {
  private readonly root = h('div', { style: 'position:absolute;inset:0;overflow:hidden;pointer-events:none' });
  private readonly pool: Num[] = [];
  private next = 0;
  private readonly vp = new Matrix();
  private readonly tmp = new Vector3();

  constructor(parent: HTMLElement) {
    for (let i = 0; i < POOL; i++) {
      const text = h('span'), dist = h('small');
      const el = h('div', { class: 'dmg-num', style: 'display:none' }, text, dist);
      this.root.appendChild(el);
      this.pool.push({ el, text, dist, pos: new Vector3(), age: Infinity, dx: 0 });
    }
    parent.prepend(this.root);
  }

  show(hit: TargetHit): void {
    const n = this.pool[this.next] as Num;
    this.next = (this.next + 1) % POOL;
    n.text.textContent = String(Math.round(hit.damage));
    n.dist.textContent = `${hit.dist.toFixed(0)} m`;
    n.el.className = `dmg-num${hit.killed ? ' kill' : hit.headshot ? ' head' : ''}`;
    n.pos.set(hit.point.x, hit.point.y + 0.15, hit.point.z);
    n.dx = 14 + (this.next % 3) * 16;
    n.age = 0;
    n.el.style.display = '';
  }

  update(dtMs: number, cam: Camera, width: number, height: number): void {
    let ready = false;
    for (const n of this.pool) {
      if (n.age > LIFE_MS) continue;
      n.age += dtMs;
      if (n.age > LIFE_MS) { n.el.style.display = 'none'; continue; }
      if (!ready) { cam.getViewMatrix().multiplyToRef(cam.getProjectionMatrix(), this.vp); ready = true; }
      const p = n.pos;
      const m = this.vp.m;
      const w = p.x * (m[3] as number) + p.y * (m[7] as number) + p.z * (m[11] as number) + (m[15] as number);
      if (w <= 0.05) { n.el.style.opacity = '0'; continue; }
      Vector3.TransformCoordinatesToRef(p, this.vp, this.tmp);
      const k = n.age / LIFE_MS;
      const x = (this.tmp.x * 0.5 + 0.5) * width + n.dx;
      const y = (0.5 - this.tmp.y * 0.5) * height - 34 * k - 12;
      n.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      n.el.style.opacity = String(k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
    }
  }

  dispose(): void { this.root.remove(); this.pool.length = 0; }
}
