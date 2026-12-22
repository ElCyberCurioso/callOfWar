/**
 * Inline sample MapDef for the render dev page (fallback when shared maps are unavailable) and a
 * showcase of every procedural prop kind.
 */
import type { MapBox, MapDef, MapProp, MaterialDef } from '@zf/shared/types/map';

const mat = (albedo: string, pattern: MaterialDef['pattern'], o: Partial<MaterialDef> = {}): MaterialDef => ({
  albedo,
  pattern,
  roughness: o.roughness ?? 0.8,
  metallic: o.metallic ?? 0,
  ...o,
});

export const PROP_KINDS = [
  'lamp',
  'pipe',
  'antenna',
  'satellite_dish',
  'vehicle',
  'train_car',
  'crate',
  'barrel',
  'sign',
  'console',
  'tank',
  'railing',
  'fence',
  'light_strip',
  'vent',
  'tree_dead',
  'helipad_marking',
  'cable',
  'forklift',
  'crane',
  'furnace',
  'container_detail',
  'desk',
  'monitor',
  'server_rack',
  'generator',
  'water_surface',
  'mystery_unknown_kind',
] as const;

export function createSampleMap(): MapDef {
  const boxes: MapBox[] = [];
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, material: string, surface: MapBox['surface'] = 'concrete', extra: Partial<MapBox> = {}): void => {
    boxes.push({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, material, surface, ...extra });
  };
  box(-40, -1, -40, 40, 0, 40, 'ground', 'concrete');
  // perimeter
  box(-40, 0, -40, 40, 4, -39.4, 'wall');
  box(-40, 0, 39.4, 40, 4, 40, 'wall');
  box(-40, 0, -39.4, -39.4, 4, 39.4, 'wall');
  box(39.4, 0, -39.4, 40, 4, 39.4, 'wall');
  // a small hall with a glass window and a grate mezzanine
  box(-30, 0, 10, -14, 6, 10.4, 'brick', 'concrete');
  box(-30, 0, 24, -14, 6, 24.4, 'brick', 'concrete');
  box(-30.4, 0, 10, -30, 6, 24.4, 'brick', 'concrete');
  box(-14.4, 0, 10.4, -14, 2.5, 14, 'brick');
  box(-14.4, 0, 18, -14, 6, 24, 'brick');
  box(-14.4, 2.5, 10.4, -14, 6, 14, 'brick');
  box(-14.4, 0, 14, -14, 1, 18, 'brick');
  box(-14.38, 1, 14, -14.02, 6, 18, 'glass', 'glass', { blocksSight: false });
  box(-30, 6, 10, -14, 6.4, 24.4, 'roof', 'metal');
  box(-29.6, 3, 19, -20, 3.3, 23.6, 'grate', 'metal');
  box(-24, 5.8, 12, -22, 5.9, 12.6, 'lamp', 'metal', { collide: false });
  // containers & cover
  const cont = ['c_red', 'c_blue', 'c_green', 'c_orange'];
  cont.forEach((c, i) => box(4 + i * 3.2, 0, 18, 6.44 + i * 3.2, 2.59, 24.06, c, 'metal'));
  box(-6, 0, -6, -3, 1, -5.4, 'barrier');
  box(3, 0, -6, 6, 1, -5.4, 'barrier');
  box(-1.5, 0, -14, 1.5, 2.2, -13, 'concrete');
  box(-2, 0, 30, 2, 0.02, 32, 'hazard', 'metal', { collide: false });
  // water pool
  box(20, -1.2, 26, 30, -0.4, 34, 'pool', 'concrete');
  box(20, -1.2, 26, 30, -0.4, 34, 'water', 'water', { collide: false });

  const props: MapProp[] = [];
  const cols = 7;
  PROP_KINDS.forEach((kind, i) => {
    const cx = -27 + (i % cols) * 9;
    const cz = -32 + Math.floor(i / cols) * 9;
    const p: MapProp = { kind, pos: { x: cx, y: 0, z: cz } };
    if (kind === 'sign') {
      p.pos.y = 1.6;
      p.text = 'ZONA DE PRUEBAS\nRENDER';
      p.color = '#ffb020';
    }
    if (kind === 'pipe' || kind === 'cable' || kind === 'light_strip') p.pos.y = 3;
    if (kind === 'pipe') p.scale = { x: 1, y: 1, z: 2.5 };
    if (kind === 'crane') p.scale = { x: 0.4, y: 0.4, z: 0.4 };
    if (kind === 'train_car') p.scale = { x: 1, y: 1, z: 0.55 };
    if (kind === 'helipad_marking') p.scale = { x: 0.6, y: 1, z: 0.6 };
    if (kind === 'water_surface') {
      p.pos.y = 0.05;
      p.scale = { x: 0.6, y: 1, z: 0.6 };
    }
    if (kind === 'vehicle') p.color = '#7a2f25';
    if (kind === 'barrel') p.color = '#2f4f6f';
    props.push(p);
  });
  props.push({ kind: 'sign', pos: { x: -22, y: 4.6, z: 9.95 }, rotY: Math.PI, text: 'NAVE 2', color: '#e0e0e0' });
  for (let i = 0; i < 4; i++) props.push({ kind: 'container_detail', pos: { x: 5.22 + i * 3.2, y: 0, z: 21.03 }, color: ['#8e2f25', '#25507a', '#2f6a3f', '#c0601f'][i] as string });

  return {
    id: 'sample',
    name: 'SAMPLE',
    description: 'Render dev sample map',
    size: 'small',
    bounds: { min: { x: -40, y: -6, z: -40 }, max: { x: 40, y: 20, z: 40 } },
    materials: {
      ground: mat('#4a4744', 'asphalt', { tile: 6, roughness: 0.9 }),
      wall: mat('#6a665f', 'concrete', { tile: 4 }),
      brick: mat('#6c3a2a', 'brick', { tile: 3 }),
      roof: mat('#3b3631', 'panel', { tile: 3, metallic: 0.45, roughness: 0.5 }),
      grate: mat('#4f565c', 'grate', { tile: 1.5, metallic: 0.75, roughness: 0.5 }),
      glass: mat('#9fc4d8', 'glass', { alpha: 0.28, roughness: 0.05, metallic: 0.2 }),
      lamp: mat('#fff1d6', 'plain', { emissive: '#ffcf8a', emissiveIntensity: 2.2, roughness: 0.4 }),
      c_red: mat('#8e2f25', 'panel', { tile: 2.6, metallic: 0.45, roughness: 0.5 }),
      c_blue: mat('#25507a', 'panel', { tile: 2.6, metallic: 0.45, roughness: 0.5 }),
      c_green: mat('#2f6a3f', 'panel', { tile: 2.6, metallic: 0.45, roughness: 0.5 }),
      c_orange: mat('#c0601f', 'panel', { tile: 2.6, metallic: 0.45, roughness: 0.5 }),
      barrier: mat('#b3aca0', 'stripes', { tile: 1, metallic: 0.3 }),
      concrete: mat('#8d8a84', 'concrete', { tile: 4, roughness: 0.9 }),
      hazard: mat('#d8b31c', 'hazard', { tile: 1, metallic: 0.3 }),
      pool: mat('#5f5d59', 'tiles', { tile: 2, roughness: 0.35 }),
      water: mat('#123642', 'plain', { roughness: 0.1 }),
    },
    boxes,
    props,
    lights: [
      { pos: { x: -22, y: 5.4, z: 17 }, color: '#ffcf8a', intensity: 1.5, range: 16 },
      { pos: { x: 0, y: 4, z: 0 }, color: '#cfe6ff', intensity: 1.2, range: 18 },
      { pos: { x: 12, y: 3, z: -20 }, color: '#ff7a2a', intensity: 1.4, range: 12, flicker: true },
    ],
    theme: {
      skyTop: '#2b3a52',
      skyHorizon: '#c9a27a',
      fogColor: '#8a7a6a',
      fogDensity: 0.008,
      ambientColor: '#5d5a58',
      ambientIntensity: 0.6,
      sunDir: { x: -0.5, y: -0.8, z: 0.35 },
      sunColor: '#ffd2a0',
      sunIntensity: 1.8,
      weather: 'dust',
      night: false,
      groundMaterial: 'ground',
    },
    spawns: [{ pos: { x: 0, y: 0, z: -20 }, yaw: 0, team: -1 }],
    objectives: {
      domination: [
        { id: 'A', pos: { x: -10, y: 0, z: 0 }, radius: 4 },
        { id: 'B', pos: { x: 0, y: 0, z: 6 }, radius: 3.5 },
        { id: 'C', pos: { x: 10, y: 0, z: 0 }, radius: 4 },
      ],
      hardpoints: [],
      bombSites: [
        { id: 'A', pos: { x: -20, y: 0, z: -12 }, radius: 3 },
        { id: 'B', pos: { x: 20, y: 0, z: -12 }, radius: 3 },
      ],
    },
    uiColor: '#ffb020',
  };
}
