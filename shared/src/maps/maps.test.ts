import { describe, expect, it } from 'vitest';
import type { MapDef } from '../types/map';
import { checkReachability, longestSightlines } from './analyze';
import { rectsMinusHoles, stairsInfo, MapBuilder, v } from './builder';
import { ALL_MAP_IDS, MAP_INFOS, RANGE_MAP_INFO, getMapInfo, isMapId, loadMap, loadRange } from './index';
import { palette } from './materials';
import { validateMap } from './validate';

const MP_IDS = [...ALL_MAP_IDS];
const ALL_IDS = [...MP_IDS, 'range'] as const;

const cache = new Map<string, MapDef>();
async function get(id: string): Promise<MapDef> {
  let m = cache.get(id);
  if (!m) {
    m = await loadMap(id);
    cache.set(id, m);
  }
  return m;
}

describe('fachadas con ventanas', () => {
  it('ninguna torre corta una ventana por la mitad en sus esquinas', async () => {
    let towers = 0;
    for (const id of ALL_IDS) {
      const m = await get(id);
      for (const b of m.boxes) {
        const def = m.materials[b.material];
        if (def?.pattern !== 'windows') continue;
        towers++;
        expect(def.emissive, b.material).toBeTruthy();
        const bay = (def.tile ?? 48) / 24; // vanos por repetición: BAYS en proceduralTextures.ts
        for (const c of [b.min.x, b.max.x, b.min.z, b.max.z]) expect(Math.abs(c / bay - Math.round(c / bay)), `${id} ${c}`).toBeLessThan(1e-6);
      }
    }
    expect(towers).toBeGreaterThan(0);
  });
});

describe('catálogo de mapas', () => {
  it('ids únicos y seis mapas multijugador', () => {
    expect(new Set(MP_IDS).size).toBe(6);
    expect(new Set(MAP_INFOS.map((m) => m.id)).size).toBe(MAP_INFOS.length);
    expect(MAP_INFOS.map((m) => m.id)).toEqual(MP_IDS);
    expect(MP_IDS).not.toContain('range');
  });

  it('getMapInfo / isMapId', () => {
    for (const id of ALL_IDS) {
      expect(isMapId(id)).toBe(true);
      expect(getMapInfo(id)?.id).toBe(id);
    }
    expect(isMapId('nope')).toBe(false);
    expect(getMapInfo('nope')).toBeUndefined();
    expect(getMapInfo('range')).toBe(RANGE_MAP_INFO);
  });

  it('loadMap rechaza ids desconocidos', async () => {
    await expect(loadMap('nope')).rejects.toThrow();
  });

  it.each(ALL_IDS)('MAP_INFOS coincide con el MapDef de %s', async (id) => {
    const map = await get(id);
    const info = getMapInfo(id);
    expect(info).toBeDefined();
    expect(map.id).toBe(id);
    expect(info?.name).toBe(map.name);
    expect(info?.description).toBe(map.description);
    expect(info?.size).toBe(map.size);
    expect(info?.uiColor).toBe(map.uiColor);
    expect(info?.theme.weather).toBe(map.theme.weather);
    expect(info?.theme.night).toBe(map.theme.night);
  });
});

describe('validación de mapas', () => {
  it.each(MP_IDS)('%s pasa validateMap', async (id) => {
    expect(validateMap(await get(id))).toEqual([]);
  });

  it('range pasa validateMap (modo no multijugador)', async () => {
    expect(validateMap(await get('range'), { multiplayer: false })).toEqual([]);
  });

  it.each(MP_IDS)('%s: spawns y objetivos conectados caminando (sin encaramarse)', async (id) => {
    expect(checkReachability(await get(id))).toEqual([]);
  });

  it.each(MP_IDS.filter((id) => MAP_INFOS.find((m) => m.id === id)?.size === 'small'))(
    '%s (pequeño): ninguna línea de visión a la altura de los ojos supera 60 m',
    async (id) => {
      const [longest] = longestSightlines(await get(id), { top: 1 });
      expect(longest?.length ?? 0).toBeLessThanOrEqual(60);
    },
  );

  it.each(MP_IDS)('%s: presupuesto de cajas y luces', async (id) => {
    const map = await get(id);
    expect(map.boxes.length).toBeLessThanOrEqual(600);
    expect(map.lights.length).toBeLessThanOrEqual(12);
    expect(map.lights.length).toBeGreaterThan(0);
  });

  it('el validador detecta errores', async () => {
    const base = await get('foundry');
    const broken: MapDef = {
      ...base,
      boxes: [...base.boxes, { min: v(0, 0, 0), max: v(0, 1, 1), material: 'nope', surface: 'metal' }],
      spawns: [...base.spawns, { pos: v(0, 0.5, 0), yaw: 0, team: 0 }],
    };
    const P = validateMap(broken);
    expect(P.some((p) => p.includes('min >= max'))).toBe(true);
    expect(P.some((p) => p.includes('"nope"'))).toBe(true);
  });
});

describe('campo de tiro', () => {
  it('tiene ≥ 12 dianas variadas dentro de límites', async () => {
    const { map, targets } = await loadRange();
    expect(targets.length).toBeGreaterThanOrEqual(12);
    expect(new Set(targets.map((t) => t.id)).size).toBe(targets.length);
    expect(targets.some((t) => t.kind === 'moving')).toBe(true);
    expect(targets.some((t) => t.kind === 'static')).toBe(true);
    for (const d of [10, 25, 50, 75]) expect(targets.some((t) => t.distance === d)).toBe(true);
    for (const t of targets) {
      expect(t.pos.x).toBeGreaterThan(map.bounds.min.x);
      expect(t.pos.x).toBeLessThan(map.bounds.max.x);
      expect(t.pos.z).toBeGreaterThan(map.bounds.min.z);
      expect(t.pos.z).toBeLessThan(map.bounds.max.z);
      if (t.kind === 'moving') {
        expect(t.moveAxis).toBeDefined();
        expect(t.moveSpan).toBeGreaterThan(0);
        expect(t.moveSpeed).toBeGreaterThan(0);
      }
    }
  });
});

describe('builder', () => {
  it('stairsInfo respeta la subida máxima por escalón', () => {
    const s = stairsInfo(3.5);
    expect(s.rise).toBeLessThanOrEqual(0.35);
    expect(s.steps * s.rise).toBeCloseTo(3.5);
  });

  it('rectsMinusHoles cubre el área exacta', () => {
    const rs = rectsMinusHoles({ x0: 0, z0: 0, x1: 10, z1: 10 }, [
      { x0: 2, z0: 2, x1: 4, z1: 5 },
      { x0: 6, z0: 6, x1: 12, z1: 8 },
    ]);
    const area = rs.reduce((a, r) => a + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
    expect(area).toBeCloseTo(100 - 6 - 8);
  });

  it('escaleras: escalones ≤ 0.35 m y build() poda materiales', () => {
    const B = new MapBuilder({ bounds: { min: v(-10, -5, -10), max: v(10, 10, 10) }, materials: palette({}) });
    B.stairs(v(0, 0, 0), '+z', 2, 3, 0.35, 'concrete');
    const map = B.build({
      id: 't',
      name: 'T',
      description: 'd',
      size: 'small',
      uiColor: '#ffffff',
      theme: {
        skyTop: '#000000',
        skyHorizon: '#000000',
        fogColor: '#000000',
        fogDensity: 0,
        ambientColor: '#000000',
        ambientIntensity: 1,
        sunDir: v(0, -1, 0),
        sunColor: '#ffffff',
        sunIntensity: 1,
        weather: 'none',
        night: false,
      },
    });
    const tops = map.boxes.map((b) => b.max.y).sort((a, b) => a - b);
    for (let i = 1; i < tops.length; i++) expect((tops[i] as number) - (tops[i - 1] as number)).toBeLessThanOrEqual(0.35);
    expect(Object.keys(map.materials)).toEqual(['concrete']);
  });
});
