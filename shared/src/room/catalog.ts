/**
 * Catálogo de mapas por defecto para RoomCore (id + qué objetivos tiene cada mapa).
 * Fuente: shared/src/maps (MAP_INFOS, solo metadatos síncronos; la geometría se carga con loadMap).
 * Todos los mapas multijugador incluyen dominación, puntos móviles y sitios de bomba (lo exige la
 * validación de mapas), así que todos soportan todos los modos.
 */
import { MAP_INFOS } from '../maps/index';
import type { RoomMapInfo } from './rules';

export const DEFAULT_MAP_CATALOG: RoomMapInfo[] = MAP_INFOS.filter((m) => m.multiplayer).map((m) => ({
  id: m.id,
  name: m.name,
  objectives: { domination: true, hardpoints: true, bombSites: true },
}));
