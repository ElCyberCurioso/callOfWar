/** Barridos del radar en el minimapa: una onda y puntos fijos que se apagan hasta el barrido siguiente. */
import type { MinimapPoint } from './hud';

/** Un barrido del radar: dónde estaba cada enemigo en ese instante. */
export interface RadarSweep { at: number; ms: number; contacts: ReadonlyArray<MinimapPoint & { yaw?: number }> }

/** Lo que tarda la onda en cruzar el minimapa, como mucho (ms). */
const SWEEP_WAVE_MS = 620;

/**
 * Brillo (0..1) de un contacto a los `age` ms del barrido, a una distancia `far` (0 = centro, 1 = borde) de quien mira:
 * se enciende cuando le llega la onda y se apaga poco a poco hasta el barrido siguiente.
 */
export function contactGlow(age: number, ms: number, far: number): number {
  const lit = Math.min(1, far) * Math.min(SWEEP_WAVE_MS, ms * 0.4);
  if (age < lit || age >= ms) return 0;
  const k = 1 - (age - lit) / (ms - lit);
  return Math.pow(k, 1.35);
}

export function drawSweep(g: CanvasRenderingContext2D, s: RadarSweep, age: number, me: { u: number; v: number }, sc: number, S: number, color: string, pt: (p: MinimapPoint) => { u: number; v: number }): void {
  const R = (S * 0.72) / sc;
  const wave = Math.min(SWEEP_WAVE_MS, s.ms * 0.4);
  const w = age / wave;
  g.save();
  g.strokeStyle = color; g.fillStyle = color;
  if (w < 1) {
    // la onda sale de quien mira y pierde fuerza al alejarse
    const r = R * w;
    const halo = g.createRadialGradient(me.u, me.v, r * 0.6, me.u, me.v, Math.max(1, r));
    halo.addColorStop(0, 'rgba(255,255,255,0)'); halo.addColorStop(1, 'rgba(255,255,255,0.22)');
    g.globalAlpha = 1 - w * 0.7;
    g.fillStyle = halo; g.beginPath(); g.arc(me.u, me.v, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = color;
    g.lineWidth = 2 / sc; g.beginPath(); g.arc(me.u, me.v, r, 0, Math.PI * 2); g.stroke();
  }
  for (const c of s.contacts) {
    const q = pt(c);
    const far = Math.hypot(q.u - me.u, q.v - me.v) / R;
    const k = contactGlow(age, s.ms, far);
    if (k <= 0) continue;
    const since = age - Math.min(1, far) * wave;
    // destello al detectarlo: un anillo que se abre
    if (since < 380) { const f = since / 380; g.globalAlpha = (1 - f) * 0.9; g.lineWidth = 1.6 / sc; g.beginPath(); g.arc(q.u, q.v, (4 + 9 * f) / sc, 0, Math.PI * 2); g.stroke(); }
    g.globalAlpha = k * 0.3; g.beginPath(); g.arc(q.u, q.v, 7.5 / sc, 0, Math.PI * 2); g.fill();
    g.globalAlpha = k; g.beginPath(); g.arc(q.u, q.v, 4 / sc, 0, Math.PI * 2); g.fill();
    if (c.yaw !== undefined) {
      // hacia dónde mira: +Z arriba en el mapa, igual que el resto
      const a = pt({ x: c.x + Math.sin(c.yaw), z: c.z + Math.cos(c.yaw) });
      const d = Math.hypot(a.u - q.u, a.v - q.v) || 1;
      const dx = (a.u - q.u) / d, dy = (a.v - q.v) / d;
      g.beginPath(); g.moveTo(q.u + (dx * 11) / sc, q.v + (dy * 11) / sc);
      g.lineTo(q.u + (dx * 5 - dy * 4) / sc, q.v + (dy * 5 + dx * 4) / sc); g.lineTo(q.u + (dx * 5 + dy * 4) / sc, q.v + (dy * 5 - dx * 4) / sc);
      g.closePath(); g.fill();
    }
  }
  g.restore();
}
