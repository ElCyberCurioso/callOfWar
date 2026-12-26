/** Iconos procedurales (SVG): emblemas, rachas, clases de arma, habilidades. */
import type { EmblemDef } from '@zf/shared/content/types';
import type { OperatorDef } from '@zf/shared/types/content';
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
  minus: 'M5 12h14',
  back: 'M14 5l-7 7 7 7',
  swap: 'M4 8h14l-4-4M20 16H6l4 4',
  dots: 'M6 12h.01M12 12h.01M18 12h.01',
  send: 'M4 12 20 5l-4 15-4-6zM12 14l8-9',
  clock: 'M12 3.5a8.500 8.500 0 1 0 .01 0zM12 7v5l3.500 2',
  range: 'M12 12 4 19M12 12l8 7M12 4v8M4 9a9 9 0 0 1 16 0',
};
export function icon(name: string, size = 18): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'icon' });
  svg.appendChild(svgEl('path', { d: GENERIC_PATHS[name] ?? '' }));
  return svg;
}

/** Trazo 48x48 para lo que no tiene imagen propia (ventajas, métricas) y como reserva de accesorios y equipo. */
const GLYPHS: Record<string, string> = {
  // ventajas
  runner: 'M30 9a3.500 3.500 0 1 0 .01 0zM27 18l-9 4-3 7M27 18l3 9-7 6-1 9M30 27l6 5 1 8M27 18l6 6 6-1M5 18h7M3 25h7M6 32h6',
  light: 'M24 40V16M24 16c-9 0-14 5-15 14 8 0 13-4 15-10M24 16c9 0 14 5 15 14-8 0-13-4-15-10M24 16V7M19 12l5-5 5 5',
  acrobat: 'M5 42V28h14V16h24M31 7a3.500 3.500 0 1 0 .01 0zM30 15l-9 3-4 6M30 15l2 1M11 21l5-6',
  agility: 'M12 8v32M12 8l-4 5M12 8l4 5M24 18v22M24 18l-4 5M24 18l4 5M36 28v12M36 28l-4 5M36 28l4 5M6 43h36',
  steady: 'M24 14a10 10 0 1 0 .01 0zM24 6v9M24 33v9M6 24h9M33 24h9M24 23.500v1',
  quick_hands: 'M8 17h26l-6-7M40 31H14l6 7M6 24h6M36 24h6',
  focus: 'M5 24c5-9 12-13 19-13s14 4 19 13c-5 9-12 13-19 13S10 33 5 24zM24 18a6 6 0 1 0 .01 0z',
  resupply: 'M14 42V24l4-8 4 8v18zM27 42V24l4-8 4 8v18zM14 30h8M27 30h8M24.500 12V4M20.500 8h8',
  quiet: 'M12 28c-3-8 0-17 6-17s6 8 4 15zM13 33l8-1c1 5-7 7-8 1zM29 18l10 12M39 18 29 30',
  static: 'M24 5 40 11v12c0 10-7 17-16 20C15 40 8 33 8 23V11zM26 13l-8 12h6l-2 10 8-13h-6z',
  engineer: 'M5 24c5-9 12-13 19-13s14 4 19 13c-5 9-12 13-19 13S10 33 5 24zM18 27h12v-6H18zM21 21v-3h6v3',
  spectre: 'M12 42V21a12 12 0 0 1 24 0v21l-6-5-6 5-6-5zM19 21v2M29 21v2',
  // ranuras de accesorio
  optic: 'M6 18h30v10H6zM36 15h6v16h-6zM12 28v7h16v-7M19 13h6v5',
  muzzle: 'M5 20h18v8H5zM23 17h18v14H23zM28 17v14M33 17v14',
  barrel: 'M4 22h40v5H4zM4 18h12v13H4zM36 19v11',
  grip: 'M6 12h36v7H6zM19 19l-3 22h13l-2-22',
  magazine: 'M16 6h16l2 14c1 8 3 14 6 20l-14 4c-5-8-8-16-9-24z',
  stock: 'M44 14H26L6 20v18l14-4 6-12h18z',
  extra: 'M8 18h20v12H8zM28 21l5-3v12l-5-3M37 20l6-3M38 24h7M37 28l6 3',
  // equipo
  frag: 'M24 16a13 13 0 1 0 .01 0zM19 16v-6h10v6M29 10h8l3 8M11 29h26M24 16v26',
  sticky: 'M14 18h20v18H14zM18 18v-5h12v5M8 40h32M19 27h10M24 22v10',
  prox_mine: 'M6 34h36l-6-10H12zM24 24v-6M18 14a9 9 0 0 1 12 0M14 9a15 15 0 0 1 20 0',
  remote_charge: 'M6 22h22v18H6zM12 22v-5h10v5M33 12h10v18H33zM38 12V5M36 18h4M28 31h5',
  incendiary: 'M24 5c3 11 14 15 14 26a14 14 0 0 1-28 0c0-7 5-10 6-16 4 3 5 5 5 8 3-5 4-10 3-18z',
  smoke: 'M12 38a8 8 0 0 1 1-16 11 11 0 0 1 21-3 9 9 0 0 1 2 19z',
  flash: 'M24 16a8 8 0 1 0 .01 0zM24 4v7M24 37v7M4 24h7M37 24h7M10 10l5 5M33 33l5 5M38 10l-5 5M10 38l5-5',
  stun: 'M8 24c4-12 28-12 28 0s-20 10-20 1 12-6 11 0M40 8l-3 7M44 18l-6 1M32 5v6',
  emp: 'M27 4 12 27h11l-3 17 17-25H25zM5 15v10M43 23v10',
  motion_sensor: 'M18 30h12v12H18zM24 30v-6M16 20a11 11 0 0 1 16 0M10 14a19 19 0 0 1 28 0',
  decoy: 'M8 19h8l12-9v28l-12-9H8zM34 17a10 10 0 0 1 0 14M39 11a18 18 0 0 1 0 26',
  // habilidades
  kinetic_boost: 'M8 10l14 14L8 38M22 10l14 14-14 14M40 10v28',
  recon_pulse: 'M24 21a3 3 0 1 0 .01 0zM24 13a11 11 0 1 0 .01 0zM24 5a19 19 0 1 0 .01 0z',
  barrier: 'M6 14h36v22H6zM6 25h36M18 14v11M30 14v11M24 25v11M10 36v6M38 36v6',
  med_station: 'M8 14h32v26H8zM18 14V8h12v6M24 20v14M17 27h14',
  armor_plate: 'M12 8h24l5 9-3 21-14 6-14-6L7 17zM24 8v36M10 25h28',
  supply_box: 'M6 16h36v24H6zM6 25h36M20 21h8v8h-8zM14 16l4-7h12l4 7',
  holo_decoy: 'M24 6a5 5 0 1 0 .01 0zM15 40V24c0-4 4-7 9-7s9 3 9 7v16M9 12v8M39 12v8M15 31h18M10 42h28',
  jammer: 'M24 20v22M16 42h16M24 14a3 3 0 1 0 .01 0zM15 9a11 11 0 0 0 0 16M33 9a11 11 0 0 1 0 16M6 6l36 36',
  // métricas de desafíos
  kills: 'M24 7c-10 0-16 6-16 15 0 5 3 8 6 10v7h5v-4h10v4h5v-7c3-2 6-5 6-10 0-9-6-15-16-15zM17 20a3 3 0 1 0 .01 0zM31 20a3 3 0 1 0 .01 0z',
  headshots: 'M24 8a16 16 0 1 0 .01 0zM24 17a7 7 0 1 0 .01 0zM24 3v8M24 37v8M3 24h8M37 24h8',
  wins: 'M14 7h20v12a10 10 0 0 1-20 0zM14 11H7c0 8 3 11 8 11M34 11h7c0 8-3 11-8 11M24 29v7M15 41h18M18 36h12',
  matches: 'M6 10h36v28H6zM6 18h36M24 18v20M14 28h.01M34 28h.01',
  captures: 'M12 43V6M12 8h25l-6 9 6 9H12M6 43h14',
  defends: 'M24 5 40 11v12c0 10-7 17-16 20C15 40 8 33 8 23V11zM16 24l6 6 11-12',
  plants: 'M10 20h28v20H10zM17 20v-6h14v6M24 26v7l5 2M31 10l6-5',
  defuses: 'M10 20h28v20H10zM17 20v-6h14v6M17 27l14 7M31 27l-14 7',
  killstreak_max: 'M24 5c3 11 14 15 14 26a14 14 0 0 1-28 0c0-7 5-10 6-16 4 3 5 5 5 8 3-5 4-10 3-18z',
  classes_used: 'M7 9h15v13H7zM26 9h15v13H26zM7 26h15v13H7zM26 26h15v13H26z',
  assists: 'M17 9a6 6 0 1 0 .01 0zM33 13a5 5 0 1 0 .01 0zM5 40c0-9 5-14 12-14s12 5 12 14zM31 27c7 0 11 4 12 12',
  streaks_used: 'M24 13a11 11 0 1 0 .01 0zM24 5v8M24 24l9-8M24 23.500v1M10 42h28',
  abilities_used: 'M27 4 12 27h11l-3 17 17-25H25z',
  damage: 'M24 4l4 12 13-5-7 11 11 6-13 2 3 13-11-8-9 9 1-13-13-1 11-7-7-10 13 3z',
  longshots: 'M4 30h40M4 30v-5M14 30v-3M24 30v-5M34 30v-3M44 30v-5M9 15h20M29 15l-6-5M29 15l-6 5M39 11a4 4 0 1 0 .01 0z',
  medals: 'M24 20a11 11 0 1 0 .01 0zM17 21 11 5h9l4 11M31 21l6-16h-9l-4 11M24 27l1.500 3 3.500.5-2.500 2.500.5 3.500-3-1.500-3 1.500.5-3.500L19 30.500l3.500-.5z',
};
export const hasGlyph = (name: string): boolean => name in GLYPHS;
export function glyph(name: string, size = 40): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 48 48', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'icon glyph', 'aria-hidden': 'true' });
  svg.appendChild(svgEl('path', { d: GLYPHS[name] ?? GLYPHS.classes_used ?? '' }));
  return svg;
}

export interface FigureLook { uniform: string; vest: string; accent: string; skin: string; helmet: OperatorDef['helmet']; mask: OperatorDef['mask']; gloves?: string }
/** Busto del operador con sus colores, casco y máscara: reserva de la imagen y muestra de cada opción. */
export function operatorFigure(o: FigureLook, crop: 'bust' | 'head' = 'bust'): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: crop === 'head' ? '18 6 60 60' : '0 0 96 118', class: `figure figure-${crop}`, 'aria-hidden': 'true' });
  const p = (d: string, fill: string, extra: Record<string, string | number> = {}): void => { svg.appendChild(svgEl('path', { d, fill, ...extra })); };
  const line = (d: string, w = 1.5, stroke = 'rgba(0,0,0,.45)'): void => p(d, 'none', { stroke, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  const edge = { stroke: 'rgba(255,255,255,.22)', 'stroke-width': 0.8 };
  if (o.helmet === 'hood') p('M48 8c-20 0-28 16-27 36 1 12 5 20 11 25h32c6-5 10-13 11-25C76 24 68 8 48 8z', o.uniform, edge);
  p('M4 118c0-24 10-36 28-41l8-5h16l8 5c18 5 28 17 28 41z', o.uniform, edge);
  p('M39 58h18v16c-4 5-14 5-18 0z', o.skin); p('M39 64h18v6c-6 5-12 5-18 0z', 'rgba(0,0,0,.28)');
  p('M27 80h12l3 6h12l3-6h12l4 38H23z', o.vest, edge);
  line('M31 80l3 38M65 80l-3 38M26 100h44'); p('M36 103h10v12H36zM50 103h10v12H50z', 'rgba(0,0,0,.28)', edge);
  p('M10 92l10-6 3 8-11 6z', o.accent); p('M42 90h12v3H42z', o.accent);
  p('M48 17c-11 0-17 8-17 21 0 14 7 25 17 25s17-11 17-25c0-13-6-21-17-21z', o.skin);
  if (o.mask !== 'balaclava' && o.mask !== 'visor') { line('M39 41h6M51 41h6', 2.2, 'rgba(0,0,0,.7)'); if (o.mask !== 'respirator') line('M43 54h10', 1.6); line('M48 43v6', 1.2, 'rgba(0,0,0,.25)'); }
  if (o.mask === 'balaclava') { p('M48 17c-11 0-17 8-17 21 0 14 7 26 17 26s17-12 17-26c0-13-6-21-17-21zM35 36h26v9H35z', '#17191c', { 'fill-rule': 'evenodd', ...edge }); line('M39 41h6M51 41h6', 2.2, 'rgba(0,0,0,.8)'); }
  if (o.mask === 'respirator') { p('M34 47c4-3 24-3 28 0l-3 12c-6 7-16 7-22 0z', '#24282d', edge); p('M31 52a5 5 0 1 0 .01 0zM65 52a5 5 0 1 0 .01 0zM48 52a4 4 0 1 0 .01 0z', o.accent, edge); }
  if (o.mask === 'visor') { p('M31 40c0 14 7 24 17 24s17-10 17-24z', '#17191c', edge); p('M30 33h36v10c-8 5-28 5-36 0z', o.accent, edge); p('M34 35h12l-4 7h-6z', 'rgba(255,255,255,.35)'); }
  if (o.mask === 'goggles') { p('M30 36h36v3H30z', '#17191c'); p('M33 34h13v11H36zM50 34h13l-3 11H50z', '#20262d', edge); p('M36 36h5l-2 6h-2zM53 36h5l-2 6h-3z', o.accent, { opacity: 0.75 }); }
  if (o.helmet === 'cap') { p('M30 32c0-13 7-19 18-19s18 6 18 19c-10-4-26-4-36 0z', o.vest, edge); p('M28 34c10-6 30-6 40 0 1 2-1 4-3 3-10-4-24-4-34 0-2 1-4-1-3-3z', o.uniform, edge); }
  if (o.helmet === 'tactical' || o.helmet === 'heavy') {
    p(o.helmet === 'heavy' ? 'M25 50V32c0-15 9-23 23-23s23 8 23 23v18h-6l-3-17H34l-3 17z' : 'M27 43V32c0-13 8-21 21-21s21 8 21 21v11h-5l-2-10H34l-2 10z', o.vest, edge);
    p('M43 13h10v9H43z', '#15181b', edge); line('M29 31h12M55 31h12', 2, 'rgba(255,255,255,.18)');
    if (o.helmet === 'heavy') { p('M23 36h7v14h-7zM66 36h7v14h-7z', '#15181b', edge); p('M31 25h34v3H31z', o.accent); }
  }
  return svg;
}
