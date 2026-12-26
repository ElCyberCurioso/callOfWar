/**
 * Gráficos sencillos en SVG/HTML. Una sola medida por gráfico, texto en tinta normal (nunca en el color de la serie)
 * y siempre con su equivalente en texto (`role="img"` con etiqueta, o números al lado).
 */
import { h, svgEl, type Child } from '../dom';

const TAU = Math.PI * 2;
const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Anillo de progreso con el valor en el centro. */
export function ring(frac: number, o: { value: Child; label?: string; size?: number; cls?: string }): HTMLElement {
  const f = clamp01(frac), r = 42, c = TAU * r;
  const svg = svgEl('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' },
    svgEl('circle', { cx: 50, cy: 50, r, class: 'ring-bg' }),
    f > 0 ? svgEl('circle', { cx: 50, cy: 50, r, class: 'ring-fg', 'stroke-dasharray': `${(f * c).toFixed(1)} ${c.toFixed(1)}`, transform: 'rotate(-90 50 50)' }) : null);
  return h('div', { class: `ring ${o.cls ?? ''}`, style: `--ring:${o.size ?? 104}px` }, h('div', { class: 'ring-box' }, svg, h('b', null, o.value)), o.label ? h('span', null, o.label) : null);
}

export interface RadarAxis { label: string; value: number; shown: string; /** Segunda serie (p. ej. el accesorio bajo el cursor). */ next?: number }
/** Radar de estadísticas: más grande = mejor en todos los ejes. */
export function radar(axes: RadarAxis[], label: string): HTMLElement {
  const n = axes.length, R = 72, cx = 150, cy = 100;
  const at = (i: number, f: number): [number, number] => { const a = -Math.PI / 2 + (i / n) * TAU; return [cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f]; };
  const poly = (f: (i: number) => number): string => axes.map((_, i) => at(i, f(i)).map((v) => v.toFixed(1)).join(',')).join(' ');
  const has = axes.some((a) => a.next !== undefined && Math.abs(a.next - a.value) > 1e-4);
  const svg = svgEl('svg', { viewBox: '0 0 300 208', class: 'radar', role: 'img', 'aria-label': `${label}: ${axes.map((a) => `${a.label} ${a.shown}`).join(', ')}` },
    [0.33, 0.66, 1].map((f) => svgEl('polygon', { points: poly(() => f), class: 'grid' })),
    axes.map((_, i) => { const [x, y] = at(i, 1); return svgEl('line', { x1: cx, y1: cy, x2: x, y2: y, class: 'grid' }); }),
    svgEl('polygon', { points: poly((i) => 0.08 + 0.92 * clamp01(axes[i]!.value)), class: has ? 'area ghost' : 'area' }),
    has ? svgEl('polygon', { points: poly((i) => 0.08 + 0.92 * clamp01(axes[i]!.next ?? axes[i]!.value)), class: 'area' }) : null,
    axes.map((a, i) => {
      const [x, y] = at(i, 1.17), c = Math.cos(-Math.PI / 2 + (i / n) * TAU);
      const cls = a.next === undefined || Math.abs(a.next - a.value) < 1e-4 ? '' : a.next > a.value ? ' up' : ' down';
      const tx = svgEl('text', { x, y, 'text-anchor': Math.abs(c) < 0.25 ? 'middle' : c > 0 ? 'start' : 'end' });
      tx.append(svgEl('tspan', { x, class: 'k' }, a.label), svgEl('tspan', { x, dy: 13, class: `v${cls}` }, a.shown));
      return tx;
    }));
  return h('div', { class: 'radar-box' }, svg);
}

/** Línea de tendencia con marca en el último valor. */
export function spark(values: number[], label: string, fmt: (v: number) => string = (v) => v.toFixed(2)): HTMLElement {
  const W = 220, H = 64, max = Math.max(...values, 1e-6), X = (i: number): number => 5 + (values.length < 2 ? (W - 10) / 2 : (i / (values.length - 1)) * (W - 10)), Y = (v: number): number => H - 6 - (v / max) * (H - 14);
  const last = values[values.length - 1] ?? 0;
  const pts = values.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'spark', role: 'img', 'aria-label': `${label}: ${values.map(fmt).join(', ')}` },
    svgEl('line', { x1: 4, x2: W - 4, y1: H - 5, y2: H - 5, class: 'base' }),
    pts.length ? svgEl('polygon', { points: `${X(0)},${H - 5} ${pts.join(' ')} ${X(values.length - 1)},${H - 5}`, class: 'fill' }) : null,
    pts.length ? svgEl('polyline', { points: pts.join(' '), class: 'line' }) : null,
    values.map((v, i) => { const c = svgEl('circle', { cx: X(i), cy: Y(v), r: 7, class: 'hit' }); c.appendChild(svgEl('title', undefined, fmt(v))); return c; }),
    pts.length ? svgEl('circle', { cx: X(values.length - 1), cy: Y(last), r: 4, class: 'end' }) : null);
  return h('figure', { class: 'spark-box' }, h('figcaption', null, h('span', null, label), h('b', null, values.length ? fmt(last) : '—')), svg);
}

export interface TimelineItem { up: number; down: number; state: 'win' | 'loss' | 'draw'; title: string }
/** Historial como línea temporal: bajas hacia arriba, muertes hacia abajo; el resultado, en la marca central. */
export function timeline(items: TimelineItem[], label: string): HTMLElement {
  const max = Math.max(1, ...items.map((i) => Math.max(i.up, i.down)));
  return h('ol', { class: 'timeline', 'aria-label': label }, items.map((i) => h('li', { class: i.state, title: i.title, 'aria-label': i.title },
    h('i', { class: 'up', style: `height:${(i.up / max) * 100}%` }), h('i', { class: 'mark' }), h('i', { class: 'down', style: `height:${(i.down / max) * 100}%` }))));
}

/** Presupuesto en piezas: cada punto gastado es un segmento del color de su grupo. */
export function budgetBar(parts: Array<{ label: string; n: number; cls: string }>, max: number, label: string): HTMLElement {
  const total = parts.reduce((s, p) => s + p.n, 0);
  const cells = parts.flatMap((p) => Array.from({ length: p.n }, () => p));
  return h('div', { class: `budget${total > max ? ' over' : ''}` },
    h('div', { class: 'budget-bar', role: 'img', 'aria-label': label }, Array.from({ length: Math.max(max, total) }, (_, i) => h('i', { class: `${cells[i]?.cls ?? ''}${i >= max ? ' extra' : ''}`, title: cells[i]?.label ?? null }))),
    h('div', { class: 'budget-key' }, parts.filter((p) => p.n > 0).map((p) => h('span', null, h('i', { class: p.cls }), `${p.label} ${p.n}`))));
}

/** Fila con barra: nombre, longitud y número. */
export function hbar(frac: number, cls = ''): HTMLElement { return h('span', { class: `hbar ${cls}`, 'aria-hidden': 'true' }, h('i', { style: `width:${(clamp01(frac) * 100).toFixed(1)}%` })); }
