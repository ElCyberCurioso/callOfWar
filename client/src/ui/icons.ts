/** Iconos procedurales (SVG): emblemas, rachas, clases de arma, habilidades. */
import type { EmblemDef } from '@zf/shared/content/types';
import { EMBLEM_BY_ID } from '@zf/shared/content/index';
import { svgEl } from './dom';

const NS = 'http://www.w3.org/2000/svg';

function shapePath(shape: EmblemDef['shape']): string {
  switch (shape) {
    case 'circle': return 'M32 4a28 28 0 1 0 0.01 0z';
    case 'shield': return 'M32 3 55 11v20c0 14-9 25-23 30C18 56 9 45 9 31V11z';
    case 'diamond': return 'M32 3 60 32 32 61 4 32z';
    case 'hexagon': return 'M32 3 57 17.5v29L32 61 7 46.5v-29z';
    case 'star': return 'M32 3l8.5 17.5 19.3 2.7-14 13.5 3.4 19.1L32 46.700 14.800 55.800l3.400-19.100-14-13.500 19.300-2.700z';
    case 'triangle': return 'M32 5 60 56H4z';
    case 'square': return 'M8 8h48v48H8z';
    case 'chevron': return 'M6 8h52v30L32 58 6 38z';
  }
}

function glyphPath(g: string): string {
  switch (g) {
    case 'chevron': return 'M18 24l14 10 14-10v8L32 42 18 32zM18 34l14 10 14-10v6L32 50 18 40z';
    case 'dot': return 'M32 24a8 8 0 1 0 0.01 0z';
    case 'bolt': return 'M35 14 22 34h9l-4 16 15-22h-9z';
    case 'star': return 'M32 18l4 9 10 1-7.500 6.500L40.800 45 32 40l-8.800 5 2.300-10.500L18 28l10-1z';
    case 'crosshair': return 'M31 14h2v10h-2zM31 40h2v10h-2zM14 31h10v2H14zM40 31h10v2H40zM32 26a6 6 0 1 0 0.01 0z';
    case 'exclaim': return 'M30 22h4l-1 14h-2zM30 40h4v4h-4z';
    case 'skull': return 'M32 16c-8 0-13 5-13 12 0 4 2 6 4 8v6h4v-3h2v3h6v-3h2v3h4v-6c2-2 4-4 4-8 0-7-5-12-13-12zM26 27a3 3 0 1 0 0.01 0zM38 27a3 3 0 1 0 0.01 0z';
    case 'wing': return 'M14 36c8-2 14-8 18-18 4 10 10 16 18 18-8 0-14 4-18 10-4-6-10-10-18-10z';
    case 'flame': return 'M32 14c2 8 10 12 10 22a10 10 0 0 1-20 0c0-5 3-7 4-11 3 2 4 4 4 6 2-4 2-10 2-17z';
    case 'eye': return 'M12 32c6-9 14-13 20-13s14 4 20 13c-6 9-14 13-20 13s-14-4-20-13zM32 27a5 5 0 1 0 0.01 0z';
    case 'claw': return 'M18 20c8 4 12 12 12 24-6-2-10-8-12-24zM30 18c8 4 12 12 12 26-6-2-10-10-12-26zM42 20c6 4 8 10 8 20-5-2-8-8-8-20z';
    case 'target': return 'M32 16a16 16 0 1 0 0.01 0zM32 22a10 10 0 1 1-0.01 0zM32 28a4 4 0 1 0 0.01 0z';
    case 'wave': return 'M12 34c5-10 8-10 10 0s6 10 10 0 6-10 10 0 6 10 10 0v4c-4 8-8 8-10 0s-6-10-10 0-6 10-10 0-5-10-10 0z';
    case 'arrow': return 'M32 14 48 34H38v14H26V34H16z';
    case 'crown': return 'M14 42V22l9 10 9-14 9 14 9-10v20z';
    case 'roman_1': return 'M28 18h8v4h-2v20h2v4h-8v-4h2V22h-2z';
    case 'roman_5': return 'M20 18h8l4 22 4-22h8l-8 28h-8z';
    default: return '';
  }
}

export function emblemSvg(id: string, size = 32): SVGSVGElement {
  const e = EMBLEM_BY_ID[id] ?? EMBLEM_BY_ID.emblem_chevron;
  const svg = svgEl('svg', { viewBox: '0 0 64 64', width: size, height: size, class: 'emblem' });
  svg.setAttribute('xmlns', NS);
  if (!e) return svg;
  svg.appendChild(svgEl('path', { d: shapePath(e.shape), fill: e.colors[0], stroke: e.colors[1], 'stroke-width': 3, 'stroke-linejoin': 'round' }));
  const gp = glyphPath(e.glyph);
  if (gp) svg.appendChild(svgEl('path', { d: gp, fill: e.colors[2], 'fill-rule': 'evenodd' }));
  return svg;
}

const STREAK_PATHS: Record<string, string> = {
  radar: 'M12 4a8 8 0 1 0 0.01 0zM12 8a4 4 0 1 0 0.01 0zM12 12 18 6',
  crate: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',
  jammer: 'M12 4v8M6 7a8 8 0 0 0 0 10M18 7a8 8 0 0 1 0 10M9 9a4 4 0 0 0 0 6M15 9a4 4 0 0 1 0 6M8 20h8',
  drone_scout: 'M12 10a2 2 0 1 0 0.01 0zM4 6h6M14 6h6M7 6v4M17 6v4M9 12l-3 5M15 12l3 5',
  turret: 'M6 20h12M9 20v-5h6v5M10 15l2-8 2 8M12 7V3',
  strike: 'M12 3v14M8 13l4 5 4-5M5 21h14M7 6l5-3 5 3',
  drone_combat: 'M12 9a3 3 0 1 0 0.01 0zM3 5h7M14 5h7M6 5v5M18 5v5M9 12l-4 6M15 12l4 6M10 18h4',
  radar_adv: 'M12 3a9 9 0 1 0 0.01 0zM12 7a5 5 0 1 0 0.01 0zM12 12l6-6M3 12h2M19 12h2M12 3v2M12 19v2',
  gunship: 'M3 12h12l3-3h3M7 12 5 17h8l2-5M10 8h6M13 8v4',
  emp_storm: 'M13 2 6 13h5l-2 9 8-12h-5z',
};
export function streakIcon(key: string, size = 28): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'icon' });
  svg.appendChild(svgEl('path', { d: STREAK_PATHS[key] ?? STREAK_PATHS.radar ?? '' }));
  return svg;
}

const CLASS_PATHS: Record<string, string> = {
  ar: 'M2 13h8l2-3h6l4 2v2H12l-1 4H8l1-4H2z',
  smg: 'M3 12h10l2-2h5v3h-6l-1 5H9l1-5H3z',
  sniper: 'M1 12h22M4 12l3-3h5M14 9v-2h3v2',
  shotgun: 'M2 12h20v2H12l-2 2H6l1-2H2z',
  lmg: 'M2 11h10l2-2h8v4H12l-2 6H7l1-6H2z',
  tactical: 'M3 12h9l2-2h6v3h-6l-1 4H9l1-4H3z',
  pistol: 'M5 9h13v4h-6l-1 6H8l1-6H5z',
};
export function weaponClassIcon(cls: string, size = 22): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4, 'stroke-linejoin': 'round', class: 'icon' });
  svg.appendChild(svgEl('path', { d: CLASS_PATHS[cls] ?? CLASS_PATHS.ar ?? '' }));
  return svg;
}

const GENERIC_PATHS: Record<string, string> = {
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  check: 'M5 12l5 5 9-10',
  close: 'M6 6l12 12M18 6 6 18',
  crown: 'M4 18V8l5 5 3-7 3 7 5-5v10z',
  copy: 'M8 8h11v12H8zM5 16V4h11',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  bot: 'M6 8h12v10H6zM12 4v4M9 13h.01M15 13h.01',
  headshot: 'M12 3a9 9 0 1 0 0.01 0zM12 8a4 4 0 1 0 0.01 0z',
  star: 'M12 3l2.800 6 6.200.8-4.600 4.300L17.600 21 12 17.800 6.400 21l1.200-6.900L3 9.800 9.200 9z',
  ping: 'M3 18h3v-4H3zM9 18h3V10H9zM15 18h3V6h-3z',
  skull: 'M12 4c-4.500 0-8 3-8 7 0 2.500 1.500 4 3 5v4h3v-2h4v2h3v-4c1.500-1 3-2.500 3-5 0-4-3.500-7-8-7z',
  plus: 'M12 5v14M5 12h14',
};
export function icon(name: string, size = 18): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'icon' });
  svg.appendChild(svgEl('path', { d: GENERIC_PATHS[name] ?? '' }));
  return svg;
}
