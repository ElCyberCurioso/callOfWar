/** Acceso tolerante al catálogo de mapas (shared/src/maps): usa MAP_INFOS/loadMap si existen. */
import type { MapDef } from '@zf/shared/types/map';
import { mapText } from '../localization/content';

export interface MapInfoLite {
  id: string; name: string; description: string; color: string;
  objectives: { domination: boolean; hardpoints: boolean; bombSites: boolean };
}

const ALL_OBJ = { domination: true, hardpoints: true, bombSites: true };
let infos: MapInfoLite[] | null = null;
const cache = new Map<string, MapDef>();
type MapsModule = typeof import('@zf/shared/maps/index');
let mod: Promise<MapsModule | null> | null = null;
/** Carga diferida y tolerante del catálogo (si falla, se usa una lista mínima). */
const maps = (): Promise<MapsModule | null> => (mod ??= import('@zf/shared/maps/index').catch((e) => { console.warn('[maps] catálogo no disponible', e); return null; }));

/** Nombre y descripción en el idioma actual. */
export async function listMaps(): Promise<MapInfoLite[]> {
  return (await rawMaps()).map((i) => ({ ...i, ...mapText(i.id, i) }));
}
async function rawMaps(): Promise<MapInfoLite[]> {
  if (infos) return infos;
  const m = await maps();
  infos = m
    ? m.MAP_INFOS.filter((i) => i.multiplayer).map((i) => ({ id: i.id, name: i.name, description: i.description, color: i.uiColor, objectives: { ...ALL_OBJ } }))
    : [{ id: 'foundry', name: 'FOUNDRY', description: '', color: '#ff7a2a', objectives: { ...ALL_OBJ } }];
  return infos;
}
export async function getMapInfo(id: string): Promise<MapInfoLite | undefined> { return (await listMaps()).find((m) => m.id === id); }
export async function loadMapDef(id: string): Promise<MapDef | null> {
  const c = cache.get(id);
  if (c) return c;
  try { const m = await maps(); if (!m) return null; const d = await m.loadMap(id); cache.set(id, d); return d; } catch { return null; }
}

/** Dibuja una vista cenital 2D del mapa (cajas coloreadas por altura/material + objetivos). */
export function drawMapPreview(canvas: HTMLCanvasElement, map: MapDef | null, size = 320): void {
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  canvas.width = size * dpr; canvas.height = size * dpr;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.scale(dpr, dpr);
  g.fillStyle = '#0a0c0e'; g.fillRect(0, 0, size, size);
  if (!map) { g.fillStyle = '#8a939e'; g.font = '12px sans-serif'; g.textAlign = 'center'; g.fillText('—', size / 2, size / 2); return; }
  const b = map.bounds;
  const w = b.max.x - b.min.x, d = b.max.z - b.min.z;
  const sc = (size - 16) / Math.max(w, d);
  const ox = (size - w * sc) / 2, oz = (size - d * sc) / 2;
  const X = (x: number): number => ox + (x - b.min.x) * sc;
  const Z = (z: number): number => size - (oz + (z - b.min.z) * sc);
  g.strokeStyle = 'rgba(230,228,223,.25)'; g.strokeRect(X(b.min.x), Z(b.max.z), w * sc, d * sc);
  const sorted = [...map.boxes].filter((bx) => bx.visible !== false).sort((a, c) => a.max.y - c.max.y);
  for (const bx of sorted) {
    const mat = map.materials[bx.material];
    const hgt = bx.max.y;
    const base = mat?.albedo ?? '#666';
    g.globalAlpha = bx.collide === false ? 0.25 : 0.35 + Math.min(0.6, hgt / 12);
    g.fillStyle = base;
    g.fillRect(X(bx.min.x), Z(bx.max.z), Math.max(1, (bx.max.x - bx.min.x) * sc), Math.max(1, (bx.max.z - bx.min.z) * sc));
  }
  g.globalAlpha = 1;
  const marks: Array<[string, Array<{ id: string; pos: { x: number; z: number }; radius: number }>]> = [
    ['#3cc8e6', map.objectives.domination], ['#f0a020', map.objectives.hardpoints], ['#e5484d', map.objectives.bombSites],
  ];
  g.font = '10px monospace'; g.textAlign = 'center';
  for (const [col, list] of marks) {
    for (const o of list) {
      g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); g.arc(X(o.pos.x), Z(o.pos.z), Math.max(4, o.radius * sc), 0, Math.PI * 2); g.stroke();
      g.fillStyle = col; g.fillText(o.id.toUpperCase().slice(-2), X(o.pos.x), Z(o.pos.z) + 3);
    }
  }
  for (const s of map.spawns) {
    g.fillStyle = s.team === 0 ? '#3cc8e6' : s.team === 1 ? '#e5484d' : '#8a939e';
    g.fillRect(X(s.pos.x) - 1.5, Z(s.pos.z) - 1.5, 3, 3);
  }
}
