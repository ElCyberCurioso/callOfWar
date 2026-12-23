import type { MapDef } from '../types/map';
import type { Vec3 } from '../types/math';
import { MapBuilder, v } from './builder';
import { glow, mat, palette } from './materials';

/**
 * CAMPO DE TIRO — mapa de práctica (no entra en la rotación multijugador).
 *
 *  Zona de tiradores (z ∈ [-9, 0], cubierta) · línea de fuego en z = 0 (mostrador de 1 m con
 *  cabinas) · siete calles de 4 m (x ∈ [-14, 14]) hasta el talud del fondo (z = 80).
 *  Marcas de distancia (líneas en el suelo + carteles) a 10, 25, 50 y 75 m.
 *  La distancia de cada diana se mide desde la línea de fuego (z = 0).
 */

export interface RangeTarget {
  id: string;
  /** Centro de la diana (altura de pecho). */
  pos: Vec3;
  kind: 'static' | 'moving';
  /** Distancia a la línea de fuego en metros. */
  distance: number;
  /** Eje de movimiento (solo dianas móviles). */
  moveAxis?: 'x' | 'z';
  /** Recorrido total en metros (oscila ±moveSpan/2 alrededor de `pos`). */
  moveSpan?: number;
  /** Velocidad en m/s. */
  moveSpeed?: number;
}

const MARKS = [10, 25, 50, 75] as const;
const TARGET_Y = 1.35;

const MATERIALS = palette({
  range_floor: mat('#8c7a5c', 'dirt', { tile: 4, surface: 'gravel' }),
  shooter_floor: mat('#7d8288', 'concrete', { tile: 2 }),
  wall: mat('#9a9488', 'concrete', { tile: 3 }),
  berm: mat('#6e5a40', 'dirt', { tile: 4 }),
  baffle: mat('#4f565e', 'panel', { tile: 2, surface: 'metal' }),
  counter: mat('#5d6a4a', 'wood', { tile: 1 }),
  lane_line: mat('#e8e8e0', 'plain', { roughness: 0.8 }),
  mark_line: mat('#d8b31c', 'hazard', { tile: 0.5 }),
  roof_panel: mat('#3b4148', 'metal', { tile: 3 }),
  sandbag: mat('#a08e66', 'sand', { tile: 1 }),
  board: glow('#a3d15a', 1.0, '#1a2410', 'panel'),
});

function rangeTargets(): RangeTarget[] {
  const t: RangeTarget[] = [];
  const add = (x: number, distance: number, extra: Partial<RangeTarget> = {}) => {
    t.push({
      id: `T${String(t.length + 1).padStart(2, '0')}`,
      pos: v(x, TARGET_Y, distance),
      kind: extra.moveAxis ? 'moving' : 'static',
      distance,
      ...extra,
    });
  };
  // fijas
  add(-10, 10);
  add(-2, 10);
  add(6, 10);
  add(-12, 25);
  add(0, 25);
  add(10, 25);
  add(-6, 50);
  add(6, 50);
  add(-10, 75);
  add(2, 75);
  add(12, 75);
  // móviles
  add(0, 15, { moveAxis: 'x', moveSpan: 8, moveSpeed: 2 });
  add(-4, 35, { moveAxis: 'x', moveSpan: 10, moveSpeed: 3 });
  add(4, 60, { moveAxis: 'x', moveSpan: 12, moveSpeed: 3.5 });
  add(12, 40, { moveAxis: 'z', moveSpan: 8, moveSpeed: 1.5 });
  return t;
}

export const RANGE_TARGETS: RangeTarget[] = rangeTargets();

function buildRange(): MapDef {
  const B = new MapBuilder({ bounds: { min: v(-20, -2, -10), max: v(20, 16, 84) }, materials: MATERIALS });
  B.ground(-20, -10, 20, 84, 'range_floor');
  B.deco(-19.5, -9.5, 19.5, 0, 0, 0.02, 'shooter_floor');

  // ---------------- recinto
  B.rect(-20, -10, -19.5, 84, 0, 6, 'wall', { tag: 'wall' });
  B.rect(19.5, -10, 20, 84, 0, 6, 'wall', { tag: 'wall' });
  B.rect(-19.5, -10, 19.5, -9.5, 0, 6, 'wall', { tag: 'wall' });
  B.rect(-19.5, 79, 19.5, 84, 0, 9, 'berm', { tag: 'berm' });
  B.rect(-20, -10, 20, 0, 4, 4.3, 'roof_panel', { tag: 'roof' });
  for (const z of [20, 40, 60]) B.deco(-19.5, z, 19.5, z + 0.6, 5.2, 6, 'baffle', 'baffle');
  B.boundary();

  // ---------------- línea de fuego y cabinas
  B.rect(-15, -0.6, 15, 0, 0, 1.0, 'counter', { tag: 'firing_line' });
  for (const x of [-10, -6, -2, 2, 6, 10]) B.rect(x - 0.05, -2.2, x + 0.05, -0.6, 0, 2.2, 'baffle', { tag: 'booth' });
  for (const x of [-14, -10, -6, -2, 2, 6, 10, 14]) B.deco(x - 0.05, 0, x + 0.05, 79, 0, 0.02, 'lane_line');
  for (let i = 0; i < 7; i++) {
    const x = -12 + i * 4;
    B.sign(x, 1.3, -0.65, `CALLE ${i + 1}`, Math.PI, '#e8e8e8');
  }
  B.lamp(0, 3.95, -5, 'lamp_cool', 30, 0.3, 0.06);
  B.deco(-6, -9.45, 6, -9.4, 1.5, 3.5, 'board', 'scoreboard');
  B.sign(0, 3.6, -9.4, 'CAMPO DE TIRO', 0, '#a3d15a', v(2, 1, 1));

  // ---------------- marcas de distancia
  for (const d of MARKS) {
    B.deco(-19.5, d - 0.15, 19.5, d + 0.15, 0, 0.03, 'mark_line', 'distance_mark');
    B.sign(-19.4, 3, d, `${d} m`, Math.PI / 2, '#ffd23a', v(1.5, 1.5, 1));
    B.sign(19.4, 3, d, `${d} m`, -Math.PI / 2, '#ffd23a', v(1.5, 1.5, 1));
  }

  // ---------------- coberturas (fuera de las calles centrales)
  B.cover(-17, 6, 3, 'low', true, 'sandbag');
  B.cover(17, 6, 3, 'high', true, 'wall');
  B.cover(-17, 18, 2.5, 'high', true, 'wall');
  B.cover(17, 18, 2.5, 'low', true, 'sandbag');
  B.crateStack(-16.5, -6, 2);
  B.crate(16.5, -6, 1.2);
  B.barrels(16, -3, 2, '#3f6a3a');

  // ---------------- soportes de dianas (decorativos, sin colisión)
  for (const t of RANGE_TARGETS) {
    if (t.kind === 'static') B.deco(t.pos.x - 0.05, t.pos.z - 0.05, t.pos.x + 0.05, t.pos.z + 0.05, 0, 0.8, 'baffle', 'target_post');
    else if (t.moveAxis === 'x') {
      const h = (t.moveSpan ?? 0) / 2;
      B.deco(t.pos.x - h - 0.5, t.pos.z - 0.1, t.pos.x + h + 0.5, t.pos.z + 0.1, 0, 0.12, 'baffle', 'target_rail');
    } else {
      const h = (t.moveSpan ?? 0) / 2;
      B.deco(t.pos.x - 0.1, t.pos.z - h - 0.5, t.pos.x + 0.1, t.pos.z + h + 0.5, 0, 0.12, 'baffle', 'target_rail');
    }
  }

  // ---------------- luces
  B.light(-8, 3.6, -5, '#f4f8ff', 0.9, 14);
  B.light(8, 3.6, -5, '#f4f8ff', 0.9, 14);
  B.light(0, 7, 40, '#fff2d8', 0.6, 30);

  // ---------------- apariciones (detrás de la línea de fuego)
  for (const x of [-12, -8, -4, 0, 4, 8, 12]) B.spawn(x, 0, -4, 0, 0);
  B.spawn(-12, 0, -7.5, 0, 0);
  B.spawn(12, 0, -7.5, 0, 0);
  B.spawn(0, 0, -7.5, -1, 0);

  return B.build({
    id: 'range',
    name: 'CAMPO DE TIRO',
    description:
      'Campo de tiro cerrado con línea de fuego, calles con marcas a 10, 25, 50 y 75 m, coberturas y dianas fijas y móviles.',
    size: 'medium',
    uiColor: '#a3d15a',
    theme: {
      skyTop: '#4f8fd0',
      skyHorizon: '#cfe2ef',
      fogColor: '#c8d6df',
      fogDensity: 0.004,
      ambientColor: '#b8c4cc',
      ambientIntensity: 0.75,
      sunDir: { x: -0.3, y: -0.85, z: 0.4 },
      sunColor: '#fff4e0',
      sunIntensity: 1.8,
      weather: 'none',
      night: false,
      groundMaterial: 'range_floor',
    },
  });
}

export const MAP: MapDef = buildRange();
