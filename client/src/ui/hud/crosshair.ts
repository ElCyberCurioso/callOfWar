/** Dibujo de la mira (HUD y vista previa de ajustes). */
import type { CrosshairSettings } from '../../settings/model';

/** Reconstruye los hijos de `el` con la mira configurada. `spread` en px (apertura dinámica). */
export function renderCrosshair(el: HTMLElement, c: CrosshairSettings, spread = 0): void {
  el.replaceChildren();
  el.classList.toggle('outline', c.outline);
  el.style.setProperty('--ch-color', c.color);
  el.style.setProperty('--ch-op', String(c.opacity));
  const bar = (x: number, y: number, w: number, hgt: number): void => {
    const d = document.createElement('div');
    d.className = 'ch';
    d.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${hgt}px`;
    el.appendChild(d);
  };
  const g = c.gap + spread, s = c.size, th = c.thickness, o = th / 2;
  switch (c.style) {
    case 'cross':
      bar(-o, -g - s, th, s); bar(-o, g, th, s); bar(-g - s, -o, s, th); bar(g, -o, s, th); break;
    case 'tcross':
      bar(-o, g, th, s); bar(-g - s, -o, s, th); bar(g, -o, s, th); break;
    case 'circle': {
      const d = document.createElement('div');
      const r = g + s / 2;
      d.className = 'ch';
      d.style.cssText = `left:${-r}px;top:${-r}px;width:${r * 2}px;height:${r * 2}px;border-radius:50%;background:transparent;border:${th}px solid ${c.color}`;
      el.appendChild(d); break;
    }
    case 'chevron':
      bar(-s - o, g, s, th); bar(o, g, s, th); break;
    case 'dot': break;
  }
  if (c.dot || c.style === 'dot') bar(-th, -th, th * 2, th * 2);
}
