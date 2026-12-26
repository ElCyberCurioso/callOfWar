import type { AABB, Vec3 } from './math';

/**
 * Definición declarativa de un mapa. La MISMA definición alimenta:
 *  - la geometría de colisión del servidor y del cliente (boxes con collide !== false),
 *  - el render procedural del cliente (boxes + props + materiales + tema),
 *  - la navegación de bots (generada a partir de las cajas),
 *  - el minimapa (vista cenital de las cajas).
 */

export type SurfaceType = 'metal' | 'concrete' | 'dirt' | 'gravel' | 'wood' | 'water' | 'snow' | 'glass' | 'sand' | 'tile';

export type MaterialPattern =
  | 'plain'
  | 'concrete'
  | 'metal'
  | 'plates'
  | 'grate'
  | 'stripes'
  | 'hazard'
  | 'brick'
  | 'tiles'
  | 'wood'
  | 'glass'
  | 'snow'
  | 'sand'
  | 'dirt'
  | 'rust'
  | 'panel'
  | 'asphalt'
  /** Fachada con ventanas: `emissive` solo enciende algunas. */
  | 'windows';

export interface MaterialDef {
  /** Color base hex. */
  albedo: string;
  roughness: number;
  metallic: number;
  pattern: MaterialPattern;
  /** Metros por repetición de textura. */
  tile?: number;
  emissive?: string;
  emissiveIntensity?: number;
  /** <1 = translúcido (cristal). */
  alpha?: number;
}

export interface MapBox {
  min: Vec3;
  max: Vec3;
  /** Clave en MapDef.materials. */
  material: string;
  /** Superficie para pisadas/impactos. */
  surface: SurfaceType;
  /** Por defecto true. false = decorativa (no colisiona ni bloquea balas). */
  collide?: boolean;
  /** Por defecto true. false = colisión invisible (límites, clips). */
  visible?: boolean;
  /** Bloquea balas (por defecto = collide). Ej: rejillas que no bloquean disparos. */
  blocksBullets?: boolean;
  /** Bloquea visión de bots/interés (por defecto = blocksBullets). Cristal: false. */
  blocksSight?: boolean;
  /** Etiqueta opcional para depuración/diseño. */
  tag?: string;
}

/** Elemento decorativo renderizado proceduralmente. Su colisión, si la tiene, se añade como MapBox aparte. */
export interface MapProp {
  kind: string; // p.ej. 'lamp','pipe','antenna','vehicle','train_car','crate','barrel','sign','console','tank','railing','fence','light_strip','vent','tree_dead','satellite_dish','helipad_marking','cable','forklift'
  pos: Vec3;
  rotY?: number;
  scale?: Vec3;
  color?: string;
  /** Texto para carteles. */
  text?: string;
}

export interface MapLight {
  pos: Vec3;
  color: string;
  intensity: number;
  range: number;
  /** Parpadeo/ambiental. */
  flicker?: boolean;
}

export interface MapTheme {
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  /** Densidad de niebla exponencial. */
  fogDensity: number;
  ambientColor: string;
  ambientIntensity: number;
  sunDir: Vec3;
  sunColor: string;
  sunIntensity: number;
  weather: 'none' | 'snow' | 'rain' | 'dust' | 'embers';
  night: boolean;
  /** Superficie del suelo base para el plano exterior (si existe). */
  groundMaterial?: string;
}

export interface SpawnPoint {
  pos: Vec3;
  yaw: number;
  /** 0/1 = equipo inicial; -1 = cualquiera (FFA y reaparición dinámica). */
  team: -1 | 0 | 1;
}

export interface ObjectivePoint {
  id: string;
  pos: Vec3;
  radius: number;
}

export interface MapObjectives {
  /** Exactamente 3 (A, B, C) para Dominio. */
  domination: ObjectivePoint[];
  /** Ruta de puntos móviles (>=3) para Punto Móvil. */
  hardpoints: ObjectivePoint[];
  /** 2 sitios (A, B) para Eliminación Táctica. */
  bombSites: ObjectivePoint[];
  /** Zona reducida opcional para Duelo 1v1 (si no, se usa el mapa completo). */
  duelArea?: AABB;
}

export interface MapDef {
  id: string;
  name: string;
  description: string;
  size: 'small' | 'medium';
  /** Límites jugables: fuera de ellos → muerte/retorno. */
  bounds: AABB;
  materials: Record<string, MaterialDef>;
  boxes: MapBox[];
  props: MapProp[];
  lights: MapLight[];
  theme: MapTheme;
  spawns: SpawnPoint[];
  objectives: MapObjectives;
  /** Color de acento del mapa para UI. */
  uiColor: string;
}
