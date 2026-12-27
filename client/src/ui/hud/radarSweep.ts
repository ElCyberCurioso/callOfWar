/** Pulsos del radar en el minimapa: una onda que recorre el mapa entero y el rastro que deja en él cada enemigo. */
import type { MinimapPoint } from './hud';

type UV = { u: number; v: number };

/** Un pulso del radar: desde dónde salió y dónde estaba cada enemigo en ese instante (coordenadas del mundo). */
export interface RadarSweep { at: number; ms: number; from: MinimapPoint; contacts: ReadonlyArray<MinimapPoint & { yaw?: number }> }

/** Lo que tarda la onda en llegar a la esquina más lejana del mapa, como mucho (ms). */
const SWEEP_WAVE_MS = 1300;
/** Pulsos que dura un punto: el suyo a plena luz y el resto como rastro cada vez más tenue. */
export const TRACE_SWEEPS = 4;
/** Brillo con el que un punto pasa de actual a rastro. */
const TRACE_GLOW = 0.4;

const waveMs = (ms: number): number => Math.min(SWEEP_WAVE_MS, ms * 0.5);

/** Tiempo (ms) desde que la onda alcanzó un punto a la distancia `far` (0 = origen, 1 = esquina más lejana); < 0 si aún no ha llegado. */
export function contactAge(age: number, ms: number, far: number): number {
  return age - Math.min(1, far) * waveMs(ms);
}

/** Brillo (0..1) de un punto `t` ms después de detectarlo: actual hasta el pulso siguiente y luego rastro. */
export function contactGlow(t: number, ms: number): number {
  if (t < 0) return 0;
  if (t < ms) return 1 - (1 - TRACE_GLOW) * (t / ms);
  return Math.max(0, TRACE_GLOW * (1 - (t - ms) / (ms * (TRACE_SWEEPS - 1))));
}

/** true mientras quede algo que pintar de ese pulso. */
export function sweepAlive(age: number, ms: number): boolean {
  return age < ms * TRACE_SWEEPS + waveMs(ms);
}

/**
 * Cuánto hay que acercar al centro un punto para que quepa en el minimapa (1 = ya cabe). `du`, `dv` = del jugador al punto en la
 * imagen base; `ang` = giro del mapa; `half` = medio lado visible, también en píxeles de la imagen base.
 */
export function edgeClamp(du: number, dv: number, ang: number, half: number): number {
  const c = Math.cos(ang), s = Math.sin(ang);
  const far = Math.max(Math.abs(c * du - s * dv), Math.abs(s * du + c * dv));
  return far > half ? half / far : 1;
}

export interface SweepView {
  /** Quien mira, en píxeles de la imagen base. */
  me: UV;
  /** Escala y giro del mapa, y lado del minimapa en píxeles. */
  sc: number; ang: number; S: number;
  /** Tamaño de la imagen base (el mapa entero). */
  w: number; h: number;
  color: string;
  pt: (p: MinimapPoint) => UV;
}

function arrow(g: CanvasRenderingContext2D, q: UV, dx: number, dy: number, tip: number, back: number, wide: number): void {
  g.beginPath(); g.moveTo(q.u + dx * tip, q.v + dy * tip);
  g.lineTo(q.u + dx * back - dy * wide, q.v + dy * back + dx * wide); g.lineTo(q.u + dx * back + dy * wide, q.v + dy * back - dx * wide);
  g.closePath(); g.fill();
}

export function drawSweep(g: CanvasRenderingContext2D, s: RadarSweep, age: number, view: SweepView): void {
  const { me, sc, S, pt, color } = view;
  const o = pt(s.from);
  const R = Math.hypot(Math.max(o.u, view.w - o.u), Math.max(o.v, view.h - o.v)) || 1;
  const w = age / waveMs(s.ms);
  g.save();
  g.strokeStyle = color; g.fillStyle = color;
  if (w < 1) {
    // la onda sale de donde estaba quien mira y llega hasta la última esquina del mapa
    const r = R * w;
    const tail = Math.min(r, 46 / sc);
    const halo = g.createRadialGradient(o.u, o.v, r - tail, o.u, o.v, Math.max(1, r));
    halo.addColorStop(0, 'rgba(255,255,255,0)'); halo.addColorStop(1, 'rgba(255,255,255,0.24)');
    g.globalAlpha = 1 - w * 0.5;
    g.fillStyle = halo; g.beginPath(); g.arc(o.u, o.v, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = color;
    g.lineWidth = 2 / sc; g.beginPath(); g.arc(o.u, o.v, r, 0, Math.PI * 2); g.stroke();
  }
  for (const c of s.contacts) {
    const q = pt(c);
    const t = contactAge(age, s.ms, Math.hypot(q.u - o.u, q.v - o.v) / R);
    const k = contactGlow(t, s.ms);
    if (k <= 0) continue;
    const du = q.u - me.u, dv = q.v - me.v;
    const fit = edgeClamp(du, dv, view.ang, (S / 2 - 11) / sc);
    const trace = t >= s.ms;
    if (trace) {
      // rastro: por dónde pasó; solo en su sitio del mapa
      if (fit < 1) continue;
      g.globalAlpha = k; g.beginPath(); g.arc(q.u, q.v, 2.4 / sc, 0, Math.PI * 2); g.fill();
      continue;
    }
    if (fit < 1) { q.u = me.u + du * fit; q.v = me.v + dv * fit; }
    // destello al detectarlo: un anillo que se abre
    if (t < 380) { const f = t / 380; g.globalAlpha = (1 - f) * 0.9; g.lineWidth = 1.6 / sc; g.beginPath(); g.arc(q.u, q.v, (4 + 9 * f) / sc, 0, Math.PI * 2); g.stroke(); }
    if (fit < 1) {
      // fuera del minimapa: pegado al borde, con una punta hacia el enemigo
      const d = Math.hypot(du, dv) || 1;
      g.globalAlpha = k; g.beginPath(); g.arc(q.u, q.v, 3.2 / sc, 0, Math.PI * 2); g.fill();
      arrow(g, q, du / d, dv / d, 9.5 / sc, 3.6 / sc, 4 / sc);
      continue;
    }
    g.globalAlpha = k * 0.3; g.beginPath(); g.arc(q.u, q.v, 7.5 / sc, 0, Math.PI * 2); g.fill();
    g.globalAlpha = k; g.beginPath(); g.arc(q.u, q.v, 4 / sc, 0, Math.PI * 2); g.fill();
    if (c.yaw !== undefined) {
      // hacia dónde mira: +Z arriba en el mapa, igual que el resto
      const a = pt({ x: c.x + Math.sin(c.yaw), z: c.z + Math.cos(c.yaw) });
      const d = Math.hypot(a.u - q.u, a.v - q.v) || 1;
      arrow(g, q, (a.u - q.u) / d, (a.v - q.v) / d, 11 / sc, 5 / sc, 4 / sc);
    }
  }
  g.restore();
}
