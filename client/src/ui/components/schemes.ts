/**
 * Esquemas: planos en miniatura que explican de un vistazo un modo, una racha o un ajuste.
 * Mismo lenguaje en todos: cian = tu equipo, rojo = rival, ámbar = objetivo, triángulo = tú.
 * Son decorativos (el nombre y la descripción están siempre en texto), así que van ocultos al lector de pantalla.
 */
import { MODE_PARAMS, ABILITY_BY_ID, EQUIPMENT_BY_ID, STREAK_BY_ID } from '@zf/shared/content/index';
import type { AbilityId, EquipmentId, ModeId, StreakId } from '@zf/shared/types/content';
import { svgEl } from '../dom';

/** El marcado es siempre propio (constantes y números): nunca textos del usuario. */
function draw(w: number, hgt: number, inner: string, cls = ''): SVGSVGElement {
  const s = svgEl('svg', { viewBox: `0 0 ${w} ${hgt}`, class: `scheme ${cls}`, 'aria-hidden': 'true', focusable: 'false' });
  s.innerHTML = inner;
  return s;
}
type P = [x: number, y: number];
const dot = (x: number, y: number, c = 'a', r = 4): string => `<circle cx="${x}" cy="${y}" r="${r}" class="${c}"/>`;
const dots = (ps: P[], c: string, r = 4): string => ps.map(([x, y]) => dot(x, y, c, r)).join('');
const ln = (d: string, c = 'l', extra = ''): string => `<path d="${d}" class="${c}" ${extra}/>`;
const me = (x: number, y: number, deg = 0): string => `<path d="M0-6 5 5 0 2.500-5 5z" class="a" transform="translate(${x} ${y}) rotate(${deg})"/>`;
const facing = (x: number, y: number, deg: number, c = 'e'): string => `<g transform="translate(${x} ${y}) rotate(${deg})"><path d="M0 0-9-16H9z" class="${c} soft"/><circle r="4" class="${c}"/></g>`;
const txt = (x: number, y: number, s: string | number, c = 't', a = 'middle'): string => `<text x="${x}" y="${y}" class="${c}" text-anchor="${a}">${s}</text>`;
const rect = (x: number, y: number, w: number, hg: number, c: string): string => `<rect x="${x}" y="${y}" width="${w}" height="${hg}" class="${c}"/>`;
/** Muros de fondo: dan escala y dejan claro que se mira un plano. */
const WALLS = rect(26, 16, 26, 10, 'w') + rect(108, 14, 10, 24, 'w') + rect(62, 40, 14, 14, 'w') + rect(22, 62, 10, 22, 'w') + rect(92, 70, 34, 9, 'w');

const GUN = 'M0 4h14l1-2h6v2h3v2h-9l-1 4h-3V7H8L6 12H3l1-5H0z';

const MODE_ART: Partial<Record<ModeId, () => string>> = {
  tdm: () => WALLS + dots([[30, 40], [44, 52], [28, 54], [46, 34]], 'a') + dots([[128, 42], [114, 52], [132, 56], [116, 60]], 'e')
    + ln('M50 34h42M50 52h44', 'l a-l dash') + ln('M110 46H78', 'l e-l dash') + rect(20, 88, 120, 4, 'w') + rect(20, 88, 78, 4, 'a') + rect(20, 95, 120, 4, 'w') + rect(20, 95, 62, 4, 'e'),
  ffa: () => WALLS + ([[80, 50, 24, 30], [80, 50, 132, 34], [132, 34, 128, 88], [24, 30, 44, 86], [44, 86, 128, 88], [80, 50, 100, 18]] as const).map(([a, b, c, d]) => ln(`M${a} ${b} ${c} ${d}`, 'l e-l dash')).join('')
    + dots([[24, 30], [132, 34], [128, 88], [44, 86], [100, 18]], 'e') + dot(80, 50, 'halo', 10) + me(80, 52),
  dom: () => WALLS + ([['A', 34, 50, 'a'], ['B', 80, 30, 'n'], ['C', 126, 52, 'e']] as const).map(([k, x, y, c]) => `<circle cx="${x}" cy="${y}" r="15" class="zn ${c}-z"/>` + txt(x, y + 4.5, k, 't big')).join('')
    + ln('M80 15a15 15 0 0 1 0 30', 'l a-l thick') + dots([[22, 66], [46, 66], [66, 48]], 'a') + dots([[96, 46], [138, 70]], 'e') + rect(20, 90, 120, 5, 'w') + rect(20, 90, 82, 5, 'a'),
  hardpoint: () => WALLS + ln('M36 34 80 66 124 30 126 80', 'l o-l dash') + ([[36, 34], [124, 30], [126, 80]] as const).map(([x, y]) => `<rect x="${x - 10}" y="${y - 10}" width="20" height="20" class="zn n-z"/>`).join('')
    + `<rect x="64" y="50" width="32" height="32" class="zn o-z pulse"/>` + dots([[74, 60], [86, 70], [72, 74]], 'a') + dots([[110, 58], [54, 84]], 'e')
    + `<circle cx="146" cy="14" r="9" class="w"/>` + ln('M146 8v6h4', 'l') + txt(134, 18, `${MODE_PARAMS.hardpoint.rotateMs / 1000}s`, 't', 'end'),
  sd: () => WALLS + ([['A', 116, 28], ['B', 118, 80]] as const).map(([k, x, y]) => `<circle cx="${x}" cy="${y}" r="16" class="zn o-z"/>` + txt(x, y + 4.500, k, 't big')).join('')
    + ln('M36 56C62 56 70 30 94 28', 'l a-l dash') + ln('M36 60c26 0 34 20 60 20', 'l a-l dash') + dots([[24, 48], [24, 68], [34, 58]], 'a') + rect(38, 53, 9, 10, 'o') + dots([[142, 44], [142, 66], [96, 50]], 'e') + txt(20, 96, 'x1', 't', 'start'),
  kc: () => WALLS + ln('M96 34l10 10M106 34 96 44', 'l e-l thick') + `<path d="M78 58l8 10-8 10-8-10z" class="o pulse"/>` + ln('M101 48 88 60', 'l o-l dash') + ln('M36 78h28', 'l a-l') + ln('M58 73l7 5-7 5', 'l a-l') + dot(28, 78) + dots([[46, 40]], 'a') + dots([[134, 74]], 'e') + txt(112, 74, '+1', 't big'),
  gun: () => ln('M12 92h24V78h24V64h24V50h24V36h24V22h20', 'l') + [0, 1, 2, 3, 4].map((i) => `<path d="${GUN}" class="${i < 2 ? 'a' : i === 2 ? 'o' : 'n'}" transform="translate(${15 + i * 24} ${78 - i * 14 - 1}) scale(.78)"/>`).join('')
    + ln('M142 6l2.500 5 5.500.8-4 3.800 1 5.400-5-2.600-5 2.600 1-5.400-4-3.800 5.500-.8z', 'o') + ln('M22 58l14-9M30 48l7 .5-3 6', 'l a-l'),
  snipers: () => rect(20, 70, 26, 12, 'w') + rect(118, 34, 30, 10, 'w') + ln('M30 66 128 28', 'l a-l dash') + [0.25, 0.5, 0.75].map((f) => ln(`M${30 + 98 * f - 1.500} ${66 - 38 * f - 4}l3 8`, 'l')).join('') + dot(30, 66, 'a', 5) + dot(128, 28, 'e')
    + ln('M128 12v8M128 36v8M112 28h8M136 28h8', 'l o-l') + `<circle cx="128" cy="28" r="12" class="ring-o"/>` + txt(84, 74, '40 m+', 't'),
  duel: () => `<circle cx="80" cy="44" r="34" class="zn n-z"/>` + rect(74, 26, 12, 10, 'w') + rect(72, 54, 16, 7, 'w') + ln('M62 44h36', 'l dash') + dot(54, 44, 'a', 6) + dot(106, 44, 'e', 6)
    + Array.from({ length: 5 }, (_, i) => rect(20 + i * 11, 90, 8, 5, i < 3 ? 'a' : 'w') + rect(132 - i * 11, 90, 8, 5, i < 2 ? 'e' : 'w')).join(''),
};
export function modeScheme(id: ModeId): SVGSVGElement { return draw(160, 104, (MODE_ART[id] ?? MODE_ART.tdm)!(), 'mode-scheme'); }

const seconds = (ms: number): string => `${Math.round(ms / 100) / 10} s`;
const FOES: P[] = [[34, 28], [120, 24], [132, 74], [58, 84]];
/** Barrido con pulso: el punto aparece al pasar la onda y se apaga hasta la siguiente. */
const sweep = (cls: string): string => `<circle cx="80" cy="54" r="46" class="wave ${cls}"/>`;

const STREAK_ART: Record<StreakId, () => string> = {
  recon_radar: () => [16, 31, 46].map((r) => `<circle cx="80" cy="54" r="${r}" class="ring-n"/>`).join('') + sweep('a') + `<g class="blip">${dots(FOES.map(([x, y]) => [80 + (x - 80) * 0.78, 54 + (y - 54) * 0.86]), 'e')}</g>` + me(80, 55) + txt(152, 100, seconds(STREAK_BY_ID.recon_radar.params.refreshMs ?? 0), 't', 'end'),
  supply_drop: () => WALLS + ln('M62 22c4-14 32-14 36 0M62 22l14 22M98 22 84 44M80 12v32', 'l') + rect(70, 44, 20, 16, 'o') + ln('M70 52h20M80 44v16', 'l dark') + `<ellipse cx="80" cy="82" rx="26" ry="8" class="zn a-z"/>` + ln('M80 64v12M76 72l4 5 4-5', 'l o-l') + dots([[60, 84], [102, 80], [84, 92]], 'a'),
  radar_jammer: () => rect(44, 16, 72, 72, 'screen') + Array.from({ length: 34 }, (_, i) => rect(47 + ((i * 37) % 62), 19 + ((i * 23) % 64), 4 + ((i * 7) % 9), 2, i % 3 ? 'n' : 'e')).join('') + ln('M50 82 110 22', 'l a-l thick') + txt(80, 101, seconds(STREAK_BY_ID.radar_jammer.durationMs), 't'),
  scout_drone: () => WALLS + `<circle cx="80" cy="52" r="40" class="zn a-z"/>` + drone(80, 52, 'a') + marked(104, 36) + marked(60, 72) + dot(142, 86, 'ring-e') + ln('M80 52h40', 'l dash') + txt(124, 55, `${STREAK_BY_ID.scout_drone.params.scanRadius} m`, 't', 'start'),
  auto_turret: () => WALLS + ln('M34 54 124 2V106z', 'cone') + ln('M34 54 104 40', 'l o-l') + rect(26, 47, 14, 14, 'a') + ln('M33 54h16', 'l a-l thick') + dot(106, 40, 'e') + dot(110, 72, 'e') + dot(20, 20, 'ring-e') + txt(150, 58, `${STREAK_BY_ID.auto_turret.params.range} m`, 't', 'end'),
  precision_strike: () => WALLS + ([[70, 44], [92, 56], [74, 70]] as P[]).map(([x, y], i) => ln(`M${x + 14} ${y - 40}L${x + 2} ${y - 6}`, 'l o-l dash') + `<circle cx="${x}" cy="${y}" r="13" class="zn o-z"/>` + txt(x, y + 4, i + 1, 't big')).join('') + dot(100, 74, 'e') + dot(58, 60, 'e') + me(24, 92, 40),
  combat_drone: () => WALLS + `<ellipse cx="80" cy="50" rx="52" ry="30" class="path-a"/>` + ln('M118 30 96 62M122 32 106 66', 'l o-l') + drone(120, 29, 'a') + dot(94, 65, 'e') + dot(106, 69, 'e') + dot(40, 52, 'e') + ln('M34 26l-9 3 3-9', 'l a-l'),
  advanced_radar: () => [16, 31, 46].map((r) => `<circle cx="80" cy="54" r="${r}" class="ring-n"/>`).join('') + sweep('a fast') + facing(44, 32, 120) + facing(112, 30, 200) + facing(120, 74, 300) + facing(62, 86, 20) + me(80, 55),
  gunship: () => WALLS + `<circle cx="80" cy="56" r="42" class="path-a"/><circle cx="80" cy="60" r="18" class="zn o-z"/>` + ln('M114 28 74 54M114 28 88 66', 'l o-l') + `<path d="M0-12 4 0 14 4 4 6 2 14-2 14-4 6-14 4-4 0z" class="a" transform="translate(114 28) rotate(60)"/>` + dots([[74, 58], [88, 66]], 'e') + dot(30, 88, 'ring-e') + txt(80, 101, seconds(STREAK_BY_ID.gunship.durationMs), 't'),
  emp_storm: () => [18, 32, 46].map((r) => `<circle cx="80" cy="54" r="${r}" class="ring-a"/>`).join('') + `<path d="M84 34 70 58h9l-3 18 14-25h-9z" class="a"/>` + ([[30, 28], [130, 30], [128, 82], [34, 84]] as P[]).map(([x, y]) => rect(x - 9, y - 7, 18, 14, 'screen') + ln(`M${x - 11} ${y + 9}l22-18`, 'l e-l thick')).join(''),
};
function drone(x: number, y: number, c: string): string {
  return `<g transform="translate(${x} ${y})">${ln('M-9-7 9 7M9-7-9 7', `l ${c}-l`)}${rect(-4, -3, 8, 6, c)}${([[-10, -8], [10, -8], [-10, 8], [10, 8]] as P[]).map(([a, b]) => `<circle cx="${a}" cy="${b}" r="4.500" class="ring-${c}"/>`).join('')}</g>`;
}
function marked(x: number, y: number): string { return dot(x, y, 'e') + ln(`M${x - 9} ${y - 5}v-4h4M${x + 9} ${y - 5}v-4h-4M${x - 9} ${y + 5}v4h4M${x + 9} ${y + 5}v4h-4`, 'l o-l'); }
export function streakScheme(id: StreakId): SVGSVGElement { return draw(160, 108, STREAK_ART[id]?.() ?? '', 'streak-scheme'); }

/** Alcance real de un equipo o habilidad: círculo a escala junto a una persona (cada marca son 5 m). */
export function reachScheme(kind: 'equipment' | 'abilities', id: string): SVGSVGElement {
  const e = kind === 'equipment' ? EQUIPMENT_BY_ID[id as EquipmentId] : null;
  const r = e ? e.radius : ABILITY_BY_ID[id as AbilityId]?.params.radius ?? 0;
  // Tres escalas redondas: la regla de abajo mide siempre lo que dice.
  const [s, len] = r <= 8 ? [4.8, 5] : r <= 16 ? [2.6, 10] : [Math.min(1.5, 42 / r), 20];
  const R = r * s, hurts = !!e && e.damage > 0, L = len * s;
  return draw(160, 100, (r > 0 ? `<circle cx="80" cy="45" r="${R.toFixed(1)}" class="zn ${hurts ? 'e' : 'a'}-z"/>${hurts ? `<circle cx="80" cy="45" r="${(R * 0.45).toFixed(1)}" class="zn o-z"/>` : ''}` + ln(`M80 45h${R.toFixed(1)}`, 'l dash') : '')
    + (r === 0 ? me(80, 47) : dot(80, 45, hurts ? 'o' : 'a')) + (r > 0 ? ln(`M12 93v-4M12 91h${L.toFixed(1)}m0-2v4`, 'l') + txt(12 + L / 2, 86, `${len} m`, 't') + txt(148, 94, `r ${r} m`, 't', 'end') : ''), 'reach-scheme');
}

// ------------------------------------------------------------------ ajustes
/** Cono visto desde arriba: cuánto abarca la pantalla. */
export function fovScheme(deg: number): SVGSVGElement {
  const a = (deg / 2) * (Math.PI / 180), L = 78, x = Math.sin(a) * L, y = Math.cos(a) * L;
  const foe = (d: number, r: number): string => { const t = d * (Math.PI / 180); return dot(80 + Math.sin(t) * r, 96 - Math.cos(t) * r, Math.abs(d) <= deg / 2 ? 'e' : 'ring-e'); };
  return draw(160, 104, ln(`M80 96 ${80 - x} ${96 - y}A${L} ${L} 0 0 1 ${80 + x} ${96 - y}z`, 'cone') + foe(-46, 62) + foe(-20, 70) + foe(12, 54) + foe(38, 66) + foe(52, 58) + me(80, 96) + txt(80, 14, `${deg}°`, 't big'));
}
/** Encuadre del arma: con más campo de visión se ve más pequeña. */
export function viewmodelScheme(deg: number): SVGSVGElement {
  const k = 1.9 - ((deg - 50) / 40) * 0.8;
  return draw(160, 104, rect(10, 8, 140, 80, 'screen') + ln('M76 48h8M80 44v8', 'l') + `<g transform="translate(150 88) scale(${-k} ${k}) translate(0 -26)"><path d="M0 14l30-10 3 4 8-3 1 3-8 4 2 14H22l-4-6L4 26H0z" class="n"/></g>` + txt(80, 101, `${deg}°`, 't'));
}
/** Rejilla de píxeles: más escala, más detalle. */
export function pixelScheme(scale: number): SVGSVGElement {
  const n = Math.round(6 + scale * 12), c = 72 / n;
  let s = '';
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = (i + 0.5) / n - 0.5, y = (j + 0.5) / n - 0.5; if (x * x + y * y < 0.2) s += rect(44 + i * c, 12 + j * c, c * 0.88, c * 0.88, x + y < -0.1 ? 'a' : 'a dim'); }
  return draw(160, 104, rect(44, 12, 72, 72, 'screen') + s + txt(80, 100, `${Math.round(scale * 100)}%`, 't'));
}
/** Cuánto gira la vista con el mismo gesto de ratón. */
export function sensScheme(sens: number, ads: number): SVGSVGElement {
  const arc = (r: number, d: number, c: string): string => { const a = Math.min(170, d) * (Math.PI / 180); return ln(`M${58} ${84 - r}A${r} ${r} 0 0 1 ${(58 + Math.sin(a) * r).toFixed(1)} ${(84 - Math.cos(a) * r).toFixed(1)}`, c); };
  const g = 30 + Math.sqrt(Math.max(0, sens)) * 46;
  return draw(160, 104, ln('M58 84V10', 'l dash') + arc(62, g, 'l a-l thick') + arc(38, g * ads, 'l o-l thick') + me(58, 84) + `<rect x="126" y="62" width="20" height="30" rx="10" class="screen"/>` + ln('M136 62v11M120 54h32M147 50l5 4-5 4', 'l'));
}
/** Pantalla de juego en miniatura para escala y opacidad del HUD. */
export function hudScheme(scale: number, opacity: number, reduced: boolean): SVGSVGElement {
  const g = (x: number, y: number, inner: string): string => `<g transform="translate(${x} ${y}) scale(${scale})">${inner}</g>`;
  return draw(160, 104, rect(4, 4, 152, 92, 'screen') + ln('M4 70 40 52l30 12 34-20 52 24v28H4z', 'n dim') + ln('M76 50h8M80 46v8', 'l')
    + `<g opacity="${opacity}">` + (reduced ? '' : g(9, 9, rect(0, 0, 24, 24, 'w') + me(12, 13) + dot(18, 6, 'e', 2))) + g(80, 9, rect(-20, 0, 18, 5, 'a') + rect(2, 0, 18, 5, 'e')) + g(9, 91, rect(0, -5, 40, 5, 'o') + rect(0, -9, 26, 2.500, 'a')) + g(151, 91, rect(-26, -12, 26, 12, 'o') + (reduced ? '' : rect(-46, -8, 16, 8, 'w'))) + '</g>');
}
/** Cuadro de eliminatoria para n jugadores (redondeado a la potencia de dos). */
export function bracketScheme(n: number): SVGSVGElement {
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, n))), rounds = Math.log2(size), H = 150, dx = 200 / (rounds + 0.6);
  let s = '';
  for (let r = 0; r <= rounds; r++) {
    const c = size / 2 ** r;
    for (let i = 0; i < c; i++) {
      const y = ((i + 0.5) / c) * H + 4, x = 6 + r * dx, w = dx * 0.62, live = r > 0 || i < n;
      s += `<rect x="${x.toFixed(1)}" y="${(y - Math.min(4, H / size / 2.600)).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.min(8, H / size / 1.300).toFixed(1)}" class="${r === rounds ? 'o' : live ? 'a dim' : 'w'}"/>`;
      if (r < rounds) { const y2 = ((Math.floor(i / 2) + 0.5) / (c / 2)) * H + 4; s += ln(`M${(x + w).toFixed(1)} ${y.toFixed(1)}h${(dx * 0.19).toFixed(1)}V${y2.toFixed(1)}h${(dx * 0.19).toFixed(1)}`, 'l'); }
    }
  }
  return draw(210, H + 8, s, 'bracket-scheme');
}
/** Voz directa entre jugadores, sin servidor por medio. */
export function voiceScheme(on: boolean): SVGSVGElement {
  const ps: P[] = [[80, 20], [28, 78], [132, 78]];
  return draw(160, 104, ln('M80 20 28 78h104z', on ? 'l a-l dash' : 'l dash') + ps.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="14" class="screen"/>` + ln(`M${x} ${y - 6}v6M${x - 5} ${y - 1}a5 5 0 0 0 10 0M${x} ${y + 4}v4`, on ? 'l a-l' : 'l')).join(''));
}
/** Podio de la clasificación. */
export function podiumScheme(): SVGSVGElement {
  return draw(160, 104, rect(20, 54, 36, 40, 'n') + rect(62, 30, 36, 64, 'o') + rect(104, 66, 36, 28, 'n') + txt(38, 80, 2, 't big') + txt(80, 66, 1, 't big ink') + txt(122, 86, 3, 't big') + dots([[38, 42], [122, 54]], 'n', 7) + dot(80, 17, 'o', 8));
}
