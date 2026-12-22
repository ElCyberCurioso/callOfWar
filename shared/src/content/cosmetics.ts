import type { CamoDef, OperatorDef, PlayerCosmetics } from '../types/content';
import type { CardDef, EmblemDef, EmblemShape, GloveDef } from './types';

export const OPERATORS: OperatorDef[] = [
  { id: 'tactical_black', name: 'Táctico negro', description: 'Equipo oscuro de operaciones nocturnas.',
    uniform: '#1f2124', vest: '#2b2f33', accent: '#6b7a4f', skin: '#c68f6a', helmet: 'tactical', mask: 'balaclava', unlockLevel: 1 },
  { id: 'urban', name: 'Urbano', description: 'Camuflaje gris de combate en ciudad.',
    uniform: '#5b6168', vest: '#3a3f45', accent: '#c2b280', skin: '#e0ac86', helmet: 'cap', mask: 'goggles', unlockLevel: 5 },
  { id: 'desert', name: 'Desértico', description: 'Tonos arena para terreno abierto.',
    uniform: '#b8a77a', vest: '#8a7f5a', accent: '#4b5320', skin: '#a8714f', helmet: 'cap', mask: 'respirator', unlockLevel: 10 },
  { id: 'arctic', name: 'Ártico', description: 'Blancos y grises para nieve y frío.',
    uniform: '#d8dde0', vest: '#9aa3a8', accent: '#3b6a8a', skin: '#f0c9a8', helmet: 'hood', mask: 'goggles', unlockLevel: 16 },
  { id: 'forest', name: 'Forestal', description: 'Verdes y marrones para vegetación densa.',
    uniform: '#4a5a36', vest: '#3a3226', accent: '#b8a77a', skin: '#8d5a3b', helmet: 'tactical', mask: 'none', unlockLevel: 22 },
  { id: 'industrial', name: 'Industrial', description: 'Blindaje de seguridad con detalles de aviso.',
    uniform: '#3b3f44', vest: '#4a4f55', accent: '#d9a21b', skin: '#c68f6a', helmet: 'heavy', mask: 'respirator', unlockLevel: 30 },
  { id: 'tech', name: 'Tecnológico', description: 'Traje experimental con visor integrado.',
    uniform: '#202833', vest: '#2e3a4a', accent: '#35c2d6', skin: '#e0ac86', helmet: 'tactical', mask: 'visor', unlockLevel: 40 },
  { id: 'elite', name: 'Élite', description: 'Equipamiento de las unidades de mayor rango.',
    uniform: '#111214', vest: '#1c1d20', accent: '#c9a227', skin: '#a8714f', helmet: 'heavy', mask: 'visor', unlockLevel: 50 },
];
export const OPERATOR_BY_ID: Record<string, OperatorDef> = Object.fromEntries(OPERATORS.map((o) => [o.id, o]));

export const CAMOS: CamoDef[] = [
  { id: 'matte_black', name: 'Negro mate', kind: 'solid', colors: ['#16181a'], pattern: 'none', metallic: 0.1, roughness: 0.85, unlockWeaponLevel: 1 },
  { id: 'snow_white', name: 'Blanco', kind: 'solid', colors: ['#e6e9ea'], pattern: 'none', metallic: 0.05, roughness: 0.7, unlockWeaponLevel: 2 },
  { id: 'gunmetal', name: 'Gris metálico', kind: 'metal', colors: ['#6b7077'], pattern: 'none', metallic: 0.85, roughness: 0.4, unlockWeaponLevel: 3 },
  { id: 'desert', name: 'Desértico', kind: 'pattern', colors: ['#b8a77a', '#8a7f5a', '#5c5238'], pattern: 'desert', metallic: 0.05, roughness: 0.9, unlockWeaponLevel: 5 },
  { id: 'woodland', name: 'Bosque', kind: 'pattern', colors: ['#4a5a36', '#2e3a22', '#6b5a3a', '#1c1f14'], pattern: 'woodland', metallic: 0.05, roughness: 0.9, unlockWeaponLevel: 7 },
  { id: 'digital', name: 'Digital', kind: 'pattern', colors: ['#5b6168', '#3a3f45', '#8a9096'], pattern: 'digital', metallic: 0.1, roughness: 0.8, unlockWeaponLevel: 9 },
  { id: 'carbon', name: 'Carbono', kind: 'pattern', colors: ['#17191b', '#2a2d30'], pattern: 'carbon', metallic: 0.4, roughness: 0.35, unlockWeaponLevel: 11 },
  { id: 'dark_red', name: 'Rojo oscuro', kind: 'solid', colors: ['#5a1414'], pattern: 'none', metallic: 0.3, roughness: 0.5, unlockWeaponLevel: 13 },
  { id: 'deep_blue', name: 'Azul', kind: 'solid', colors: ['#16305a'], pattern: 'none', metallic: 0.3, roughness: 0.5, unlockWeaponLevel: 15 },
  { id: 'gold', name: 'Dorado', kind: 'metal', colors: ['#c9a227'], pattern: 'none', metallic: 1, roughness: 0.25, unlockWeaponLevel: 18 },
  { id: 'platinum', name: 'Platino', kind: 'metal', colors: ['#d4d8dc'], pattern: 'none', metallic: 1, roughness: 0.2, unlockWeaponLevel: 21 },
  { id: 'obsidian', name: 'Obsidiana', kind: 'metal', colors: ['#0a0b0d', '#2a1f3d'], pattern: 'none', metallic: 0.9, roughness: 0.1, unlockWeaponLevel: 23 },
  { id: 'iridescent', name: 'Iridiscente', kind: 'metal', colors: ['#35c2d6', '#9a5fd6', '#d65f9a'], pattern: 'none', metallic: 0.95, roughness: 0.15, unlockWeaponLevel: 24 },
  { id: 'pulse', name: 'Pulso (animado)', kind: 'animated', colors: ['#0a0b0d', '#35c2d6', '#d65f9a'], pattern: 'none', metallic: 0.8, roughness: 0.2, unlockWeaponLevel: 25 },
];
export const CAMO_BY_ID: Record<string, CamoDef> = Object.fromEntries(CAMOS.map((c) => [c.id, c]));

export const GLOVES: GloveDef[] = [
  { id: 'standard', name: 'Estándar', color: '#2b2f33', unlockLevel: 1 },
  { id: 'tan', name: 'Arena', color: '#b8a77a', unlockLevel: 6 },
  { id: 'olive', name: 'Oliva', color: '#4b5320', unlockLevel: 12 },
  { id: 'white', name: 'Blancos', color: '#e6e9ea', unlockLevel: 20 },
  { id: 'tech', name: 'Tecnológicos', color: '#35c2d6', unlockLevel: 35 },
  { id: 'gold', name: 'Dorados', color: '#c9a227', unlockLevel: 50 },
];
export const GLOVE_BY_ID: Record<string, GloveDef> = Object.fromEntries(GLOVES.map((g) => [g.id, g]));

// ---------------- Emblemas procedurales ----------------
type EmblemRow = [id: string, name: string, shape: EmblemShape, bg: string, border: string, glyph: string, glyphColor: string, level: number];

const EMBLEM_ROWS: EmblemRow[] = [
  ['chevron', 'Galón', 'chevron', '#2b2f33', '#6b7a4f', 'chevron', '#c2b280', 1],
  ['circle_dot', 'Punto', 'circle', '#1f2124', '#5b6168', 'dot', '#e6e9ea', 1],
  ['shield_plain', 'Escudo', 'shield', '#3a4030', '#c2b280', 'none', '#c2b280', 2],
  ['diamond_bolt', 'Rayo', 'diamond', '#202833', '#35c2d6', 'bolt', '#35c2d6', 3],
  ['star_basic', 'Estrella', 'star', '#4b5320', '#c2b280', 'star', '#e6e9ea', 4],
  ['hex_crosshair', 'Retícula', 'hexagon', '#1f2124', '#d9a21b', 'crosshair', '#d9a21b', 6],
  ['triangle_warn', 'Alerta', 'triangle', '#3b3f44', '#d9a21b', 'exclaim', '#d9a21b', 8],
  ['square_skull', 'Calavera', 'square', '#111214', '#8a2b2b', 'skull', '#e6e9ea', 10],
  ['circle_wing', 'Ala', 'circle', '#16305a', '#9aa3a8', 'wing', '#e6e9ea', 12],
  ['shield_flame', 'Llama', 'shield', '#5a1414', '#d9a21b', 'flame', '#d9a21b', 14],
  ['diamond_eye', 'Ojo', 'diamond', '#2e3a4a', '#35c2d6', 'eye', '#e6e9ea', 16],
  ['hex_claw', 'Garra', 'hexagon', '#2a1f3d', '#9a5fd6', 'claw', '#9a5fd6', 18],
  ['star_target', 'Diana', 'star', '#1c1d20', '#c9a227', 'target', '#c9a227', 20],
  ['circle_wave', 'Onda', 'circle', '#16305a', '#35c2d6', 'wave', '#35c2d6', 22],
  ['chevron_arrow', 'Avance', 'chevron', '#3a3226', '#b8a77a', 'arrow', '#e6e9ea', 24],
  ['triangle_eye', 'Vigía', 'triangle', '#202833', '#9aa3a8', 'eye', '#9aa3a8', 27],
  ['shield_crown', 'Corona', 'shield', '#111214', '#c9a227', 'crown', '#c9a227', 30],
  ['square_bolt', 'Descarga', 'square', '#1f2124', '#35c2d6', 'bolt', '#e6e9ea', 33],
  ['hex_skull', 'Cráneo', 'hexagon', '#0a0b0d', '#e6e9ea', 'skull', '#e6e9ea', 36],
  ['diamond_crown', 'Realeza', 'diamond', '#2a1f3d', '#c9a227', 'crown', '#c9a227', 40],
  ['star_flame', 'Supernova', 'star', '#5a1414', '#d65f9a', 'flame', '#d9a21b', 44],
  ['circle_crosshair', 'Francotirador', 'circle', '#0a0b0d', '#d4d8dc', 'crosshair', '#d4d8dc', 48],
  ['prestige_1', 'Prestigio I', 'star', '#0a0b0d', '#c9a227', 'roman_1', '#c9a227', 55],
  ['prestige_5', 'Prestigio V', 'shield', '#0a0b0d', '#d4d8dc', 'roman_5', '#d4d8dc', 55],
];

export const EMBLEMS: EmblemDef[] = EMBLEM_ROWS.map(([id, name, shape, bg, border, glyph, glyphColor, level]) => {
  const e: EmblemDef = { id: id === 'chevron' ? 'emblem_chevron' : `emblem_${id}`, name, shape, colors: [bg, border, glyphColor], glyph, unlockLevel: level };
  if (id === 'prestige_1') e.unlockPrestige = 1;
  if (id === 'prestige_5') e.unlockPrestige = 5;
  return e;
});
export const EMBLEM_BY_ID: Record<string, EmblemDef> = Object.fromEntries(EMBLEMS.map((e) => [e.id, e]));

// ---------------- Tarjetas de presentación ----------------
export const CARDS: CardDef[] = [
  { id: 'card_default', name: 'Reglamentaria', title: 'RECLUTA', gradient: ['#2b2f33', '#1f2124'], angle: 135, pattern: 'none', patternColor: '#3a3f45', unlockLevel: 1 },
  { id: 'card_olive_stripes', name: 'Franjas oliva', title: 'EN EL FRENTE', gradient: ['#4b5320', '#2b3010'], angle: 90, pattern: 'stripes', patternColor: '#6b7a4f', unlockLevel: 3 },
  { id: 'card_steel_grid', name: 'Rejilla de acero', title: 'PRECISIÓN', gradient: ['#4a4f55', '#202428'], angle: 160, pattern: 'grid', patternColor: '#6b7077', unlockLevel: 7 },
  { id: 'card_desert_dots', name: 'Arena', title: 'OPERADOR', gradient: ['#b8a77a', '#6b5a3a'], angle: 45, pattern: 'dots', patternColor: '#d8c89a', unlockLevel: 12 },
  { id: 'card_night_chevrons', name: 'Noche', title: 'SIN RASTRO', gradient: ['#101820', '#2e3a4a'], angle: 200, pattern: 'chevrons', patternColor: '#35c2d6', unlockLevel: 17 },
  { id: 'card_crimson_hex', name: 'Carmesí', title: 'AGRESIVO', gradient: ['#5a1414', '#1c0808'], angle: 120, pattern: 'hex', patternColor: '#8a2b2b', unlockLevel: 22 },
  { id: 'card_arctic_noise', name: 'Ártico', title: 'SANGRE FRÍA', gradient: ['#d8dde0', '#6b8aa0'], angle: 180, pattern: 'noise', patternColor: '#ffffff', unlockLevel: 27 },
  { id: 'card_tech_grid', name: 'Circuito', title: 'SISTEMA ACTIVO', gradient: ['#0a1f2a', '#1f6a7a'], angle: 150, pattern: 'grid', patternColor: '#35c2d6', unlockLevel: 32 },
  { id: 'card_violet_chevrons', name: 'Violeta', title: 'FANTASMA', gradient: ['#2a1f3d', '#5a3a8a'], angle: 70, pattern: 'chevrons', patternColor: '#9a5fd6', unlockLevel: 38 },
  { id: 'card_gold_hex', name: 'Dorada', title: 'VETERANO', gradient: ['#c9a227', '#6b5410'], angle: 135, pattern: 'hex', patternColor: '#e6c85a', unlockLevel: 44 },
  { id: 'card_obsidian', name: 'Obsidiana', title: 'ÉLITE', gradient: ['#0a0b0d', '#2a1f3d'], angle: 135, pattern: 'noise', patternColor: '#3a3f45', unlockLevel: 50 },
  { id: 'card_platinum', name: 'Platino', title: 'LEYENDA', gradient: ['#d4d8dc', '#7a8088'], angle: 135, pattern: 'stripes', patternColor: '#ffffff', unlockLevel: 55 },
];
export const CARD_BY_ID: Record<string, CardDef> = Object.fromEntries(CARDS.map((c) => [c.id, c]));

export const DEFAULT_COSMETICS: PlayerCosmetics = {
  operator: 'tactical_black',
  uniformColor: null,
  helmet: null,
  mask: null,
  gloves: 'standard',
  vestColor: null,
  accentColor: null,
  emblem: 'emblem_chevron',
  card: 'card_default',
};
