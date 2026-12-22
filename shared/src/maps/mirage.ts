import type { MapDef } from '../types/map';
import { MapBuilder, v, type MapView } from './builder';
import { glow, mat, palette } from './materials';

/**
 * MIRAGE — complejo de investigación brutalista en el desierto. Mapa MEDIANO (72×72 m) con
 * simetría puntual (giro de 180°). Se define la mitad sur (z ≤ 0) y, de lo que cruza z = 0, solo
 * lo que está en x < 0.
 *
 *  Centro : Bloque Central de hormigón (anillo interior de 5.5 m de alto) alrededor de un patio a
 *           cielo abierto (B). Debajo, la galería subterránea (y = -4) cruza de oeste a este.
 *  Cuadrante SO / NE: campo de antenas (parábolas, mástiles, muretes).
 *  Cuadrante SE / NO: cementerio de vehículos con puesto de observación a 3 m.
 *  Sur / norte: parque móvil (zona de aparición) y patio con obelisco (A / C).
 */

const MATERIALS = palette({
  sand: mat('#d6b688', 'sand', { tile: 6 }),
  sand_dune: mat('#d0ad7c', 'sand', { tile: 3 }),
  brutal: mat('#a59d8e', 'concrete', { tile: 3 }),
  brutal_dark: mat('#7c766b', 'concrete', { tile: 3 }),
  conc_floor: mat('#8f897d', 'concrete', { tile: 2 }),
  compound: mat('#b3a690', 'concrete', { tile: 4 }),
  rust_truck: mat('#7a4a2c', 'rust', { tile: 2 }),
  machine: mat('#5b5f5a', 'metal', { tile: 1.5 }),
  rack: mat('#3b4045', 'panel', { tile: 1 }),
  lab_table: mat('#c9c4b8', 'metal', { tile: 1 }),
  barrier: mat('#c9c1b0', 'stripes', { tile: 1, surface: 'concrete' }),
  monolith: mat('#5e5850', 'concrete', { tile: 2 }),
  warning: glow('#ff5a2a', 1.5),
  mesa: mat('#b88a5a', 'dirt', { tile: 10 }),
});

function half(V: MapView) {
  // ============================================================ RECINTO
  V.rect(-36, -36, 36, -35.5, 0, 4, 'compound', { tag: 'compound_wall' });
  V.rect(-36, -35.5, -35.5, 0, 0, 4, 'compound', { tag: 'compound_wall' });
  V.rect(35.5, -35.5, 36, 0, 0, 4, 'compound', { tag: 'compound_wall' });
  V.deco(-80, -80, 80, -40, 0, 18, 'mesa', 'backdrop');
  V.deco(-80, -40, -40, 0, 0, 12, 'mesa', 'backdrop');

  // ============================================================ BLOQUE CENTRAL
  V.deco(-11.5, -8.5, 11.5, 0, 0, 0.02, 'conc_floor');
  V.wallWithOpenings(-12, -8.75, 12, -8.75, 0, 5.5, 0.5, 'brutal', [
    { from: -8, to: -6, top: 2.8 },
    { from: -3, to: -2.4, bottom: 1.2, top: 2.4 },
    { from: 2.4, to: 3, bottom: 1.2, top: 2.4 },
    { from: 6, to: 6.6, bottom: 1.2, top: 2.4 },
  ]);
  V.wallWithOpenings(-11.75, -8.5, -11.75, 8.5, 0, 5.5, 0.5, 'brutal', [
    { from: -2, to: 2, top: 2.8 },
    { from: 5, to: 7, top: 2.8 },
    { from: -6.2, to: -5.6, bottom: 1.2, top: 2.4 },
  ]);
  // patio interior (a cielo abierto)
  V.wallWithOpenings(-4.2, -4, 4.2, -4, 0, 5.5, 0.4, 'brutal', [{ from: -1.2, to: 1.2, top: 3 }]);
  V.wallWithOpenings(-4, -3.8, -4, 3.8, 0, 5.5, 0.4, 'brutal', [{ from: -1.2, to: 1.2, top: 3 }]);
  V.rect(-12, -9, 12, -4.2, 5.5, 6, 'brutal_dark', { tag: 'roof' });
  V.rect(-12, -4.2, -3.8, 4.2, 5.5, 6, 'brutal_dark', { tag: 'roof' });
  V.deco(-12.6, -9.6, 12.6, -9, 5.2, 6, 'brutal_dark', 'brise_soleil');
  // ala sur: tabique con puerta, mesas de laboratorio, bloque y armarios de servidores
  V.wallWithOpenings(0, -8.5, 0, -4.2, 0, 5.5, 0.3, 'brutal', [{ from: -7.4, to: -5.4, top: 2.6 }]);
  V.rect(-10, -7.6, -7.5, -6.8, 0, 1.0, 'lab_table', { tag: 'cover_low' });
  V.rect(4, -7.2, 6, -5.6, 0, 2.0, 'brutal_dark', { tag: 'block' });
  V.rect(8.5, -8.4, 11.4, -7.6, 0, 2.2, 'rack', { tag: 'servers' });
  // ala oeste: muretes bajos
  V.rect(-9, -3.2, -8.2, -1.6, 0, 1.0, 'brutal_dark', { tag: 'cover_low' });
  V.rect(-9, 1.6, -8.2, 3.2, 0, 1.0, 'brutal_dark', { tag: 'cover_low' });
  // jardineras del patio (las otras dos las aporta el giro)
  V.rect(-3, -3, -1.8, -1.8, 0, 0.8, 'brutal_dark', { tag: 'planter' });
  V.rect(-3, 1.8, -1.8, 3, 0, 0.8, 'brutal_dark', { tag: 'planter' });
  V.prop('tree_dead', -2.4, 0.8, -2.4);
  V.lamp(-8, 5.4, -6.4, 'lamp_warm', 1.2, 0.3, 0.06);
  V.lamp(-8, 5.4, 0, 'lamp_warm', 0.3, 1.2, 0.06);

  // ============================================================ GALERÍA SUBTERRÁNEA (y = -4)
  V.rect(-24.55, -1.9, 0, 1.9, -4.5, -4, 'conc_floor', { tag: 'gallery' });
  V.rect(-20, -1.9, 0, -1.5, -4, -1, 'brutal_dark');
  V.rect(-20, 1.5, 0, 1.9, -4, -1, 'brutal_dark');
  V.rect(-8, -1.5, -6, 0, -4, -1, 'machine', { tag: 'gallery_block' });
  V.stairs(v(-20, -4, 0), '-x', 3, 4, 0.35, 'conc_floor');
  // búnker de acceso oeste (la escalera sale hacia el oeste)
  V.rect(-24.55, -1.9, -20, -1.5, -4, 2.6, 'brutal');
  V.rect(-24.55, 1.5, -20, 1.9, -4, 2.6, 'brutal');
  V.rect(-20, -1.9, -19.6, 1.9, 0, 2.6, 'brutal');
  V.rect(-24.8, -2.1, -19.6, 2.1, 2.6, 3.0, 'brutal_dark', { tag: 'roof' });
  for (const x of [-16, -10, -3]) V.lamp(x, -1.08, 0, 'lamp_amber', 1.2, 0.3, 0.06);

  // ============================================================ CUADRANTE SO: campo de antenas
  V.rect(-28, -16, -24, -12, 0, 1.6, 'brutal_dark', { tag: 'dish_pedestal' });
  V.prop('satellite_dish', -26, 1.6, -14, { rotY: 0.8, scale: v(1.6, 1.6, 1.6) });
  V.pillar(-18, -21, 1.0, 0, 1.2, 'brutal_dark');
  V.prop('antenna', -18, 1.2, -21, { scale: v(1, 2.5, 1) });
  V.pillar(-31, -4.5, 1.0, 0, 1.2, 'brutal_dark');
  V.prop('antenna', -31, 1.2, -4.5, { scale: v(1, 2, 1) });
  V.cover(-20, -8, 4, 'low', false, 'brutal');
  V.rect(-21, -6.5, -19, -5, 0, 2.4, 'machine', { tag: 'generator_block' });
  V.cover(-30, -9, 3, 'low', true, 'brutal');
  V.rect(-17, -15, -15, -13, 0, 2.4, 'brutal', { tag: 'block' });
  V.rect(-33, -20, -30.5, -16.5, 0, 2.2, 'machine', { tag: 'transformer' });
  V.rect(-35.5, -12.5, -33, -11, 0, 2.4, 'brutal', { tag: 'ruin_wall' });
  V.rect(-30, -25, -28.5, -22, 0, 2.4, 'brutal', { tag: 'ruin_wall' });
  V.rect(-24, -22.5, -21, -21.8, 0, 1.0, 'brutal', { tag: 'cover_low' });
  V.barrels(-14.5, -5, 3, '#b0402a');

  // ============================================================ CUADRANTE SE: cementerio de vehículos
  V.vehicle(18, -18.5, 0.4, '#8a7a5a');
  V.vehicle(27, -6.5, 1.9, '#6b4a3a');
  V.vehicle(31.5, -20, -0.3, '#9a8a6a');
  V.truck(22, -13, false, 1, 'rust_truck', 'cont_white');
  V.container(31, -12, true, 'cont_orange');
  V.rect(24, -23.5, 29, -22, 0, 0.9, 'sand_dune', { tag: 'dune' });
  V.rect(19, -10, 21, -7, 0, 2.8, 'brutal', { tag: 'ruin_wall' });
  V.rect(26, -27.5, 28.5, -22.5, 0, 2.6, 'brutal', { tag: 'ruin_wall' });
  V.rect(33, -22, 35.5, -20.5, 0, 2.4, 'brutal', { tag: 'ruin_wall' });
  V.rect(13.5, -21, 16, -19.5, 0, 0.9, 'sand_dune', { tag: 'dune' });
  // puesto de observación (3 m) con pretil de hormigón y sombrilla
  V.platform(14.5, -6, 17.5, -3, 3, 'conc_floor', { thickness: 0.3, tag: 'watch_post' });
  V.rect(14.5, -3.25, 17.5, -3, 3, 4, 'brutal', { tag: 'parapet' });
  V.rect(17.25, -6, 17.5, -3.25, 3, 4, 'brutal', { tag: 'parapet' });
  V.rect(14.5, -6, 14.75, -3.25, 3, 4, 'brutal', { tag: 'parapet' });
  V.stairs(v(16, 0, -9.5), '+z', 1.6, 3, 0.35, 'brutal');
  for (const [x, z] of [
    [14.65, -5.85],
    [17.35, -5.85],
    [14.65, -3.15],
    [17.35, -3.15],
  ] as Array<[number, number]>) {
    V.pillar(x, z, 0.3, 4, 1.8, 'brutal_dark');
  }
  V.rect(14.3, -6.2, 17.7, -2.8, 5.8, 6.1, 'brutal_dark', { tag: 'roof' });

  // pilonos brutalistas (rompen las visuales norte-sur de los carriles laterales del bloque)
  V.rect(12.5, -16, 14, -14.5, 0, 3.2, 'monolith', { tag: 'pylon' });
  V.rect(-14, -17.5, -12.5, -16, 0, 3.2, 'monolith', { tag: 'pylon' });
  V.rect(-25, -20.5, -23, -19, 0, 2.6, 'brutal_dark', { tag: 'antenna_base' });

  // ============================================================ PATIO SUR (A) y obelisco
  V.rect(-1, -22, 1, -21, 0, 4.5, 'monolith', { tag: 'obelisk' });
  V.cover(-5, -14, 3, 'low', false, 'brutal');
  V.cover(5, -18, 3, 'high', false, 'brutal');
  V.rect(-9.5, -13.5, -8, -12, 0, 2.2, 'brutal', { tag: 'block' });
  V.rect(8, -13, 10, -11.5, 0, 2.2, 'brutal_dark', { tag: 'block' });
  for (const [x, z] of [
    [-10.8, -21.8],
    [-6.2, -21.8],
    [-10.8, -18.2],
    [-6.2, -18.2],
  ] as Array<[number, number]>) {
    V.pillar(x, z, 0.4, 0, 3.5, 'brutal');
  }
  V.rect(-11, -22, -6, -18, 3.5, 3.8, 'brutal_dark', { tag: 'roof' });

  // ============================================================ PARQUE MÓVIL (equipo 0)
  for (const x of [-7.6, 0, 7.6]) V.pillar(x, -29.4, 0.5, 0, 4.5, 'brutal');
  V.rect(-8, -35.5, 8, -29, 4.5, 4.8, 'brutal_dark', { tag: 'roof' });
  V.truck(-22, -30, false, 1, 'rust_truck', 'cont_grey');
  V.truck(22, -29, false, -1, 'rust_truck', 'cont_red');
  V.cover(-14, -25.5, 3, 'low', false, 'barrier');
  V.cover(14, -24.5, 3, 'low', false, 'barrier');
  V.rect(-3, -34.5, -1.8, -33.5, 0, 1.6, 'machine', { tag: 'fuel_pump' });
  V.rect(1.8, -34.5, 3, -33.5, 0, 1.6, 'machine', { tag: 'fuel_pump' });
  V.rect(-1, -35.5, 1, -33, 0, 2.6, 'brutal_dark', { tag: 'fuel_kiosk' });
  V.barrels(-30, -33, 4, '#3a5f8a');
  V.deco(-8, -29.3, 8, -29.1, 0, 0.02, V.Z(1) < 0 ? 'cont_orange' : 'cont_blue');

  // ============================================================ PROPS
  V.sign(0, 4.6, -9.05, 'INSTITUTO ESPEJISMO', Math.PI, '#e8b04a', v(3, 1, 1));
  V.sign(-26, 2.0, -16.05, 'ANTENA 2', Math.PI, '#e8e8e8');
  V.sign(16, 4.5, -6.05, 'PUESTO 4', Math.PI, '#e8e8e8');
  V.sign(0, 4.0, -35.4, 'PARQUE MÓVIL', 0, '#e8b04a');
  V.sign(-22.3, 2.2, 0, 'GALERÍA B-0', -Math.PI / 2, '#ff5a2a');
  V.prop('fence', 30, 0, -35, { scale: v(10, 1, 1) });
  V.prop('cable', -22, 5, -14, { scale: v(1, 1, 10) });

  // ============================================================ LUCES (5 por mitad → 10)
  V.light(-10, -2, 0, '#ffb060', 1.0, 12, true);
  V.light(-6, 4.5, -6.4, '#ffe0b0', 0.9, 12);
  V.light(0, 4, -32, '#ffe0b0', 0.8, 14);
  V.light(16, 5.4, -4.5, '#ffd090', 0.6, 8);
  V.light(-22, 2.2, 0, '#ff5a2a', 0.8, 8);

  // ============================================================ APARICIONES
  for (const [x, z] of [
    [-14, -31.5],
    [-5, -32],
    [0, -26.5],
    [5, -32],
    [13, -32.5],
    [-30, -26],
    [30, -25],
    [-10, -27],
    [10, -27.5],
  ] as Array<[number, number]>) {
    V.spawn(x, 0, z, 0);
  }
  for (const [x, y, z] of [
    [-5.5, 0, -6.5],
    [-6.5, 0, 0.5],
    [-28, 0, -6],
    [-14, -4, 0.6],
    [16, 3, -4.6],
    [28.5, 0, -3],
    [-20, 0, -17],
    [6, 0, -14],
  ] as Array<[number, number, number]>) {
    V.spawn(x, y, z, -1);
  }
}

function buildMirage(): MapDef {
  const B = new MapBuilder({ bounds: { min: v(-36, -10, -36), max: v(36, 20, 36) }, materials: MATERIALS });
  B.ground(-36, -36, 36, 36, 'sand', [
    { x0: -24.55, z0: -1.5, x1: -20, z1: 1.5 },
    { x0: 20, z0: -1.5, x1: 24.55, z1: 1.5 },
  ]);
  half(B.view('id'));
  half(B.view('rot180', true));
  B.boundary();

  B.domination('A', 0, 0, -16, 4.5);
  B.domination('B', 0, 0, 0, 3.5);
  B.domination('C', 0, 0, 16, 4.5);
  B.hardpoint('HP1', 0, 0, 0, 3.5);
  B.hardpoint('HP2', -6, 0, -6.4, 3.5);
  B.hardpoint('HP3', 6, 0, 6.4, 3.5);
  B.hardpoint('HP4', 16, 3, -4.5, 2.5);
  B.hardpoint('HP5', -16, 3, 4.5, 2.5);
  B.hardpoint('HP6', -12, -4, 0, 3);
  B.bombSite('A', -22, 0, 20, 3);
  B.bombSite('B', 20, 0, 10, 3);
  B.duelArea(-12.5, -12.5, 12.5, 12.5);

  return B.build({
    id: 'mirage',
    name: 'MIRAGE',
    description:
      'Complejo de investigación brutalista en el desierto. Patios abiertos, antenas parabólicas, vehículos abandonados y galerías subterráneas bajo un sol implacable.',
    size: 'medium',
    uiColor: '#e8b04a',
    theme: {
      skyTop: '#5f8fc0',
      skyHorizon: '#f2dcb0',
      fogColor: '#d9c29a',
      fogDensity: 0.012,
      ambientColor: '#c9b08a',
      ambientIntensity: 0.7,
      sunDir: { x: -0.35, y: -0.85, z: 0.25 },
      sunColor: '#fff1d6',
      sunIntensity: 2.3,
      weather: 'dust',
      night: false,
      groundMaterial: 'sand',
    },
  });
}

export const MAP: MapDef = buildMirage();
