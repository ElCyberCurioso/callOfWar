import type { MapDef, MapTheme } from '../types/map';
import type { RangeTarget } from './range';

/**
 * Catálogo de mapas.
 *  - MAP_INFOS: metadatos SÍNCRONOS para menús (no arrastra la geometría).
 *  - loadMap(id): carga diferida con import() dinámico → el cliente solo descarga el mapa elegido.
 *
 * Los metadatos de MAP_INFOS se comprueban en los tests contra cada MapDef real.
 */

export interface MapInfo {
  id: MapId;
  name: string;
  description: string;
  size: 'small' | 'medium';
  uiColor: string;
  theme: { weather: MapTheme['weather']; night: boolean };
  /** false solo para el campo de tiro. */
  multiplayer: boolean;
}

/** Rotación multijugador (sin el campo de tiro). */
export const ALL_MAP_IDS = ['foundry', 'skyline', 'whiteout', 'terminal09', 'mirage', 'blackcurrent'] as const;
export type MultiplayerMapId = (typeof ALL_MAP_IDS)[number];
export const RANGE_MAP_ID = 'range' as const;
export type MapId = MultiplayerMapId | typeof RANGE_MAP_ID;

export const MAP_INFOS: MapInfo[] = [
  {
    id: 'foundry',
    name: 'FOUNDRY',
    description:
      'Complejo metalúrgico al atardecer. Nave de fundición central con horno y entreplanta, parque de contenedores al oeste y línea de laminación con pasarelas al este. Combate cercano y rápido.',
    size: 'small',
    uiColor: '#ff7a2a',
    theme: { weather: 'embers', night: false },
    multiplayer: true,
  },
  {
    id: 'skyline',
    name: 'SKYLINE',
    description:
      'Azoteas de una ciudad del futuro cercano en la hora azul. Puentes entre edificios, oficinas acristaladas y torres a varias alturas. Caer a la calle es mortal.',
    size: 'medium',
    uiColor: '#4fa3ff',
    theme: { weather: 'none', night: true },
    multiplayer: true,
  },
  {
    id: 'whiteout',
    name: 'WHITEOUT',
    description:
      'Estación científica en plena ventisca. Laboratorios interiores, patio nevado con visibilidad reducida y túneles de mantenimiento bajo el hielo que cruzan el mapa.',
    size: 'medium',
    uiColor: '#9fdcff',
    theme: { weather: 'snow', night: false },
    multiplayer: true,
  },
  {
    id: 'terminal09',
    name: 'TERMINAL 09',
    description:
      'Terminal ferroviaria de alta tecnología abandonada. Trenes detenidos entre andenes, pasillos de servicio y pasarelas superiores bajo una cubierta de acero. Combate muy rápido.',
    size: 'small',
    uiColor: '#36e0c8',
    theme: { weather: 'none', night: true },
    multiplayer: true,
  },
  {
    id: 'mirage',
    name: 'MIRAGE',
    description:
      'Complejo de investigación brutalista en el desierto. Patios abiertos, antenas parabólicas, vehículos abandonados y galerías subterráneas bajo un sol implacable.',
    size: 'medium',
    uiColor: '#e8b04a',
    theme: { weather: 'dust', night: false },
    multiplayer: true,
  },
  {
    id: 'blackcurrent',
    name: 'BLACK CURRENT',
    description:
      'Plataforma petrolífera en alta mar durante una tormenta nocturna. Cubiertas a tres alturas, salas de control, pasillos industriales y helipuerto. Caer al mar es mortal.',
    size: 'medium',
    uiColor: '#e0473a',
    theme: { weather: 'rain', night: true },
    multiplayer: true,
  },
];

export const RANGE_MAP_INFO: MapInfo = {
  id: 'range',
  name: 'CAMPO DE TIRO',
  description: 'Campo de tiro cerrado con línea de fuego, calles con marcas a 10, 25, 50 y 75 m, coberturas y dianas fijas y móviles.',
  size: 'medium',
  uiColor: '#a3d15a',
  theme: { weather: 'none', night: false },
  multiplayer: false,
};

export function isMapId(id: string): id is MapId {
  return id === RANGE_MAP_ID || (ALL_MAP_IDS as readonly string[]).includes(id);
}

export function getMapInfo(id: string): MapInfo | undefined {
  if (id === RANGE_MAP_ID) return RANGE_MAP_INFO;
  return MAP_INFOS.find((m) => m.id === id);
}

const LOADERS: Record<MapId, () => Promise<MapDef>> = {
  foundry: () => import('./foundry').then((m) => m.MAP),
  skyline: () => import('./skyline').then((m) => m.MAP),
  whiteout: () => import('./whiteout').then((m) => m.MAP),
  terminal09: () => import('./terminal09').then((m) => m.MAP),
  mirage: () => import('./mirage').then((m) => m.MAP),
  blackcurrent: () => import('./blackcurrent').then((m) => m.MAP),
  range: () => import('./range').then((m) => m.MAP),
};

/** Carga diferida de un mapa por id (incluye 'range'). Rechaza si el id no existe. */
export function loadMap(id: string): Promise<MapDef> {
  if (!isMapId(id)) return Promise.reject(new Error(`Mapa desconocido: ${id}`));
  return LOADERS[id]();
}

/** Campo de tiro con sus dianas. */
export async function loadRange(): Promise<{ map: MapDef; targets: RangeTarget[] }> {
  const m = await import('./range');
  return { map: m.MAP, targets: m.RANGE_TARGETS };
}
