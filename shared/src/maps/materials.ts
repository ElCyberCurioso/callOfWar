import type { MaterialDef, MaterialPattern, SurfaceType } from '../types/map';

/**
 * Biblioteca de materiales para los mapas.
 *
 * Un `MaterialSpec` es un `MaterialDef` (contrato del renderer) con una pista opcional de
 * superficie (`surface`) que el builder usa como valor por defecto para las cajas que lo usan.
 * `MapBuilder.build()` elimina `surface` y descarta los materiales que no se usan.
 */
export interface MaterialSpec extends MaterialDef {
  surface?: SurfaceType;
}

export type Palette = Record<string, MaterialSpec>;

/** Superficie por defecto según el patrón del material. */
export function surfaceForPattern(pattern: MaterialPattern): SurfaceType {
  switch (pattern) {
    case 'metal':
    case 'plates':
    case 'grate':
    case 'rust':
    case 'panel':
    case 'stripes':
    case 'hazard':
      return 'metal';
    case 'wood':
      return 'wood';
    case 'glass':
      return 'glass';
    case 'snow':
      return 'snow';
    case 'sand':
      return 'sand';
    case 'dirt':
      return 'dirt';
    case 'tiles':
      return 'tile';
    case 'plain':
    case 'concrete':
    case 'brick':
    case 'asphalt':
    case 'windows':
      return 'concrete';
  }
}

const METALLIC: Partial<Record<MaterialPattern, number>> = {
  metal: 0.85,
  plates: 0.7,
  grate: 0.75,
  rust: 0.35,
  panel: 0.45,
  stripes: 0.3,
  hazard: 0.3,
  glass: 0.1,
};

const ROUGHNESS: Partial<Record<MaterialPattern, number>> = {
  metal: 0.4,
  plates: 0.55,
  grate: 0.5,
  rust: 0.85,
  panel: 0.5,
  glass: 0.05,
  tiles: 0.35,
  snow: 0.95,
  sand: 0.95,
  dirt: 0.95,
  asphalt: 0.9,
  concrete: 0.9,
  brick: 0.9,
  wood: 0.8,
};

/** Crea un material con valores razonables por patrón. */
export function mat(albedo: string, pattern: MaterialPattern, o: Partial<MaterialSpec> = {}): MaterialSpec {
  return {
    albedo,
    pattern,
    roughness: o.roughness ?? ROUGHNESS[pattern] ?? 0.7,
    metallic: o.metallic ?? METALLIC[pattern] ?? 0,
    ...(o.tile !== undefined ? { tile: o.tile } : {}),
    ...(o.emissive !== undefined ? { emissive: o.emissive } : {}),
    ...(o.emissiveIntensity !== undefined ? { emissiveIntensity: o.emissiveIntensity } : {}),
    ...(o.alpha !== undefined ? { alpha: o.alpha } : {}),
    ...(o.surface !== undefined ? { surface: o.surface } : {}),
  };
}

/** Material emisivo (lámparas, pantallas, metal fundido...). Superficie por defecto: metal. */
export function glow(color: string, intensity = 1.5, albedo = color, pattern: MaterialPattern = 'plain', tile?: number): MaterialSpec {
  return mat(albedo, pattern, { emissive: color, emissiveIntensity: intensity, roughness: 0.4, metallic: 0, surface: 'metal', ...(tile !== undefined ? { tile } : {}) });
}

/**
 * Materiales comunes que el builder usa en sus ayudantes (barandillas, cristal, cajas, límites...).
 * Cada mapa puede sobrescribir cualquiera con su propia versión temática.
 */
export const COMMON_MATERIALS: Palette = {
  /** Material neutro de colisión invisible (límites y clips). */
  clip: mat('#ff00ff', 'plain', { surface: 'concrete' }),
  glass: mat('#9fc4d8', 'glass', { alpha: 0.28, roughness: 0.05, metallic: 0.2 }),
  railing: mat('#5d646b', 'grate', { alpha: 0.6, tile: 1 }),
  grate: mat('#4f565c', 'grate', { tile: 1.5 }),
  steel: mat('#6e767d', 'metal', { tile: 2 }),
  steel_dark: mat('#3b4045', 'metal', { tile: 2 }),
  plates: mat('#5a6166', 'plates', { tile: 2 }),
  rust: mat('#7a4a2c', 'rust', { tile: 3 }),
  hazard: mat('#d8b31c', 'hazard', { tile: 1 }),
  concrete: mat('#8d8a84', 'concrete', { tile: 4 }),
  concrete_dark: mat('#5f5d59', 'concrete', { tile: 4 }),
  asphalt: mat('#3e3f42', 'asphalt', { tile: 6 }),
  crate: mat('#8a6a43', 'wood', { tile: 1.2 }),
  crate_mil: mat('#4f5a3a', 'wood', { tile: 1.2 }),
  tire: mat('#1c1d1f', 'plain', { roughness: 0.95, surface: 'dirt' }),
  vehicle_glass: mat('#1d2a33', 'glass', { alpha: 0.7, roughness: 0.1 }),
  // Contenedores
  cont_red: mat('#8e2f25', 'panel', { tile: 2.6 }),
  cont_blue: mat('#25507a', 'panel', { tile: 2.6 }),
  cont_green: mat('#2f6a3f', 'panel', { tile: 2.6 }),
  cont_yellow: mat('#c39a24', 'panel', { tile: 2.6 }),
  cont_orange: mat('#c0601f', 'panel', { tile: 2.6 }),
  cont_white: mat('#c9c9c2', 'panel', { tile: 2.6 }),
  cont_grey: mat('#6d7275', 'panel', { tile: 2.6 }),
  // Lámparas emisivas
  lamp_warm: glow('#ffcf8a', 2.2, '#fff1d6'),
  lamp_sodium: glow('#ffa53a', 2.4, '#ffd9a8'),
  lamp_cool: glow('#cfe6ff', 2.2, '#eef6ff'),
  lamp_red: glow('#ff3b2e', 2.0, '#ff8a80'),
  lamp_amber: glow('#ffb020', 2.0, '#ffd27a'),
  lamp_green: glow('#46ff8a', 1.8, '#b7ffd1'),
  lamp_cyan: glow('#3ce7ff', 2.0, '#b5f6ff'),
  screen: glow('#58c8ff', 1.2, '#123447', 'panel'),
};

/** Une la paleta común con la temática del mapa (la temática gana). */
export function palette(theme: Palette): Palette {
  return { ...COMMON_MATERIALS, ...theme };
}
