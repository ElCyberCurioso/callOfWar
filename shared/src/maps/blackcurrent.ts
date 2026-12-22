import type { MapDef } from '../types/map';
import { MapBuilder, v, type MapView } from './builder';
import { glow, mat, palette } from './materials';

/**
 * BLACK CURRENT — plataforma petrolífera en alta mar, tormenta nocturna. Mapa MEDIANO (64×70 m)
 * con simetría puntual (giro de 180°). Se define la mitad sur (z ≤ 0) y, de lo que cruza z = 0,
 * solo lo que está en x < 0.
 *
 *  Sur → norte: módulo de alojamiento (equipo 0, cubierta 0 + azotea a 4 m) · brecha sobre el mar
 *  (dos puentes a 0 m y una pasarela a 4 m) · módulo de proceso (cubierta 0, anillo a 4 m alrededor
 *  de la torre de control, plantas de perforación a 4 m al oeste/este, helipuerto a 8 m sobre la
 *  torre) · brecha · módulo de alojamiento norte (equipo 1).
 *  El mar está a -6 m; por debajo de y = -4 se sale de los límites (caer = muerte).
 */

const MATERIALS = palette({
  deck: mat('#646c76', 'plates', { tile: 2, surface: 'metal' }),
  deck_grate: mat('#6d757f', 'grate', { tile: 1 }),
  module_white: mat('#c9ccd0', 'panel', { tile: 3, surface: 'metal' }),
  module_red: mat('#a8322a', 'panel', { tile: 3, surface: 'metal' }),
  steel_yellow: mat('#d6a21e', 'metal', { tile: 1 }),
  lifeboat: mat('#ff6a1a', 'plain', { roughness: 0.5, surface: 'metal' }),
  helipad: mat('#48705a', 'plates', { tile: 4, surface: 'metal' }),
  heli_paint: mat('#e6e6e6', 'plain', { roughness: 0.6 }),
  sea: mat('#0b1a24', 'plain', { roughness: 0.08, metallic: 0.3 }),
  pipe: mat('#6d7378', 'metal', { tile: 1 }),
  pipe_red: mat('#8a2a22', 'metal', { tile: 1 }),
  leg: mat('#5b5f63', 'rust', { tile: 3 }),
  derrick: mat('#c23b22', 'metal', { tile: 1 }),
  crane: mat('#e0a21a', 'metal', { tile: 1 }),
  zone_s: glow('#ffb020', 0.8),
  zone_n: glow('#36a0ff', 0.8),
});

function half(V: MapView) {
  const south = V.Z(-1) < 0;
  const zone = south ? 'zone_s' : 'zone_n';
  const tag = south ? 'S' : 'N';

  // ============================================================ PATAS DE LA PLATAFORMA (decorado)
  for (const [x, z] of [
    [-28.5, -13.5],
    [28.5, -13.5],
    [-22.5, -31.5],
    [22.5, -31.5],
    [-22.5, -20.5],
    [22.5, -20.5],
  ] as Array<[number, number]>) {
    V.deco(x - 0.9, z - 0.9, x + 0.9, z + 0.9, -9, -0.6, 'leg', 'leg');
  }
  V.deco(-28.5, -13.8, 28.5, -13.2, -4, -3.4, 'leg', 'brace');

  // ============================================================ MÓDULO DE ALOJAMIENTO (equipo 0)
  V.rect(-24, -33, 24, -19, -0.6, 0, 'deck', { tag: 'deck' });
  V.railing(-24, -33, 24, -33, 0);
  V.railing(-24, -33, -24, -19, 0);
  V.railing(24, -33, 24, -19, 0);
  V.railing(-24, -19, 24, -19, 0, { gaps: [[-23, -19], [15, 19]] });
  V.deco(-24, -19.6, 24, -19.3, 0, 0.02, zone);

  V.room({
    x0: -9,
    z0: -33,
    x1: 9,
    z1: -25,
    y0: 0,
    height: 3.7,
    thickness: 0.3,
    wall: 'module_white',
    openings: {
      n: [
        { from: -6.5, to: -5 },
        { from: -3, to: 3, bottom: 1.0, top: 2.4, glass: 'glass' },
        { from: 5, to: 6.5 },
      ],
      w: [{ from: -30, to: -28.5 }],
    },
  });
  V.rect(-9, -33, 9, -25, 3.7, 4, 'deck', { tag: 'deck_upper' });
  V.rect(-6, -30, -2, -29.2, 0, 0.9, 'steel', { tag: 'table' });
  V.rect(2, -30, 6, -29.2, 0, 0.9, 'steel', { tag: 'table' });
  V.rect(-6, -27.6, -2, -26.8, 0, 0.9, 'steel', { tag: 'table' });
  V.rect(5.5, -32.7, 8.7, -31.8, 0, 2.0, 'steel_dark', { tag: 'lockers' });
  V.lamp(0, 3.62, -29, 'lamp_cool', 6, 0.3, 0.06);
  // azotea (4 m) con barandillas, escalera exterior este y equipos
  V.railing(-9, -33, 9, -33, 4);
  V.railing(-9, -33, -9, -25, 4);
  V.railing(-9, -25, 9, -25, 4, { gaps: [[-1.5, 1.5]] });
  V.railing(9, -33, 9, -25, 4, { gaps: [[-32.6, -30]] });
  V.stairs(v(11, 0, -25.5), '-z', 2, 4, 0.35, 'deck_grate');
  V.platform(9, -32.6, 12.5, -30.05, 4, 'deck_grate', { thickness: 0.3, rails: { s: true, e: true } });
  V.rect(2.5, -31.5, 5.5, -29.5, 4, 5.4, 'steel_dark', { tag: 'hvac' });
  V.rect(-6.5, -28, -5, -26.5, 4, 5.2, 'steel_dark', { tag: 'hvac' });
  V.prop('antenna', -7.5, 4, -32, { scale: v(1, 1.5, 1) });

  // botes salvavidas, contenedor y cajas
  V.rect(-22, -32.8, -14, -31.2, 0, 2.2, 'lifeboat', { tag: 'lifeboat' });
  V.rect(14, -32.8, 22, -31.2, 0, 2.2, 'lifeboat', { tag: 'lifeboat' });
  V.container(17, -23, false, 'cont_red');
  V.crateStack(-15, -22.5, 2, 1.1, 'crate_mil');
  V.cover(-19.5, -25.5, 2.5, 'low', true, 'steel_yellow');
  V.cover(8, -21.5, 2.5, 'low', false, 'steel_yellow');

  // ============================================================ PUENTES Y PASARELA SOBRE EL MAR
  V.platform(-23, -19, -19, -15, 0, 'deck_grate', { thickness: 0.3, rails: { w: true, e: true } });
  V.platform(15, -19, 19, -15, 0, 'deck_grate', { thickness: 0.3, rails: { w: true, e: true } });
  V.catwalk(-1.5, -25, 1.5, -11, 4, { rails: { w: true, e: true }, material: 'deck_grate' });
  for (const [x, z] of [
    [-1.3, -14.8],
    [1.3, -14.8],
    [-1.3, -19.2],
    [1.3, -19.2],
  ] as Array<[number, number]>) {
    V.pillar(x, z, 0.3, 0, 3.8, 'steel_yellow');
  }

  // ============================================================ MÓDULO DE PROCESO: cubierta 0
  V.rect(-30, -15, 30, 0, -0.6, 0, 'deck', { tag: 'deck' });
  V.railing(-30, -15, 30, -15, 0, { gaps: [[-23, -19], [15, 19]] });
  V.railing(-30, -15, -30, 15, 0);
  V.deco(-30, -14.9, 30, -14.6, 0, 0.02, 'hazard');

  // ============================================================ TORRE DE CONTROL
  // planta baja (0–3.7): sala de control
  V.wallWithOpenings(-7, -7, 7, -7, 0, 3.7, 0.3, 'module_red', [
    { from: -6, to: -1, bottom: 1.1, top: 2.5, glass: 'glass' },
    { from: 2, to: 3.6 },
  ]);
  V.wallWithOpenings(-7, -7, -7, 7, 0, 3.7, 0.3, 'module_red', [
    { from: -4, to: -2.4 },
    { from: 1, to: 6, bottom: 1.1, top: 2.5, glass: 'glass' },
  ]);
  V.rect(-4, -3.6, -1, -3, 0, 1.1, 'steel_dark', { tag: 'console' });
  V.rect(1, -3.6, 4, -3, 0, 1.1, 'steel_dark', { tag: 'console' });
  V.deco(-4, -3.6, 4, -3.4, 1.1, 1.5, 'screen');
  V.stairs(v(-5.5, 0, -6), '+x', 1.4, 4, 0.35, 'deck_grate');
  // forjado a 4 m con hueco de escalera
  V.rect(-7, -5.2, 7, 0, 3.7, 4, 'deck', { tag: 'floor' });
  V.rect(-7, -7, -5.6, -5.2, 3.7, 4, 'deck', { tag: 'floor' });
  V.rect(-0.95, -7, 7, -5.2, 3.7, 4, 'deck', { tag: 'floor' });
  V.lamp(-3, 3.62, -1.5, 'lamp_cool', 3, 0.3, 0.06);
  // planta alta (4–7.7): sala del supervisor
  V.wallWithOpenings(-7, -7, 7, -7, 4, 3.7, 0.3, 'module_white', [
    { from: -6, to: 0.5, bottom: 1.0, top: 2.6, glass: 'glass' },
    { from: 1.5, to: 3 },
    { from: 4, to: 6, bottom: 1.0, top: 2.6, glass: 'glass' },
  ]);
  V.wallWithOpenings(-7, -7, -7, 7, 4, 3.7, 0.3, 'module_white', [
    { from: -6, to: -2.5, bottom: 1.0, top: 2.6, glass: 'glass' },
    { from: -1, to: 1 },
    { from: 2.5, to: 6, bottom: 1.0, top: 2.6, glass: 'glass' },
  ]);
  V.rect(-1.5, -1.5, 1.5, 0, 4, 5.8, 'steel_dark', { tag: 'console_bank' });
  V.deco(-1.5, -1.55, 1.5, -1.5, 4.9, 5.6, 'screen');

  // anillo exterior a 4 m (franja oeste + franja sur; el giro aporta este + norte)
  V.platform(-11, -11, -7, 11, 4, 'deck_grate', { thickness: 0.3, tag: 'ring' });
  V.platform(-7, -11, 7, -7, 4, 'deck_grate', { thickness: 0.3, tag: 'ring' });
  V.railing(-11, -11, -11, 11, 4, { gaps: [[-1.5, 1.5]] });
  V.railing(-11, -11, 7, -11, 4, { gaps: [[-1.5, 1.5]] });
  V.railing(-11, 11, -7, 11, 4);
  for (const [x, z] of [
    [-10.8, -10.8],
    [-10.8, 0],
    [-4, -10.8],
    [4, -10.8],
  ] as Array<[number, number]>) {
    V.pillar(x, z, 0.4, 0, 3.7, 'steel_yellow');
  }

  // helipuerto (8 m) sobre la torre, con escalera desde el anillo
  V.rect(-8, -8, 8, 0, 7.7, 8, 'helipad', { tag: 'helipad' });
  V.deco(-2, -2.5, -1.4, 2.5, 8, 8.02, 'heli_paint', 'helipad_marking');
  V.deco(-1.4, -0.3, 0, 0.3, 8, 8.02, 'heli_paint', 'helipad_marking');
  V.deco(-7.6, -7.6, 7.6, -7.3, 8, 8.02, zone, 'helipad_marking');
  V.railing(-8, -8, 8, -8, 8, { gaps: [[-2.3, 0]] });
  V.railing(-8, -8, -8, 8, 8);
  V.stairs(v(-6.8, 4, -9.8), '+x', 2, 4, 0.35, 'deck_grate');
  V.rect(-2.3, -10.8, 0, -8, 7.7, 8, 'deck_grate', { tag: 'landing' });
  V.rect(-1.2, -6.5, 0, -5.5, 8, 9.0, 'crate_mil', { tag: 'cover_low' });
  V.lamp(-7.7, 8.1, -7.7, 'lamp_green', 0.25, 0.25, 0.15);
  V.lamp(-7.7, 8.1, 7.7, 'lamp_green', 0.25, 0.25, 0.15);

  // ============================================================ PLANTA DE PERFORACIÓN OESTE (4 m)
  V.platform(-30, -6, -20, 6, 4, 'deck_grate', {
    thickness: 0.4,
    rails: { w: true, n: true, s: [[-26, -24]], e: [[-1.5, 1.5]] },
    supports: 5,
    supportMaterial: 'derrick',
    supportSize: 0.5,
    tag: 'drill_floor',
  });
  V.stairs(v(-25, 0, -10.6), '+z', 2, 4, 0.35, 'deck_grate');
  V.catwalk(-20, -1.5, -11, 1.5, 4, { rails: { s: true, n: true }, material: 'deck_grate' });
  for (const [x, z] of [
    [-28, -3],
    [-22, -3],
    [-28, 3],
    [-22, 3],
  ] as Array<[number, number]>) {
    V.pillar(x, z, 0.5, 4, 12, 'derrick', { tag: 'derrick' });
  }
  V.deco(-28.3, -3.3, -21.7, 3.3, 16, 16.6, 'derrick', 'derrick');
  V.deco(-28.2, -3.2, -21.8, -2.8, 9.8, 10.1, 'derrick', 'derrick');
  V.deco(-28.2, 2.8, -21.8, 3.2, 9.8, 10.1, 'derrick', 'derrick');
  V.pillar(-25, 0, 0.6, 4, 8, 'pipe', { tag: 'drill_pipe' });
  V.rect(-26.5, -1.5, -23.5, 1.5, 4, 4.8, 'steel_dark', { tag: 'rotary_table' });
  V.rect(-29.6, -5.6, -28.4, -2, 4, 5.1, 'pipe', { tag: 'pipe_rack' });
  V.lamp(-25, 16.7, 0, 'lamp_red', 0.4, 0.4, 0.3);
  // bajo la planta: tanques de lodo y tuberías
  V.rect(-29, -4, -26, -1, 0, 2.2, 'steel_dark', { tag: 'mud_tank' });
  V.rect(-23, 1.5, -21, 4.5, 0, 1.0, 'pipe_red', { tag: 'cover_low' });

  // ============================================================ SUROESTE: contenedor y tuberías
  V.container(-16, -12, false, 'cont_blue');
  V.rect(-29.5, -13, -27.5, -9, 0, 1.0, 'pipe', { tag: 'pipe_stack' });
  V.rect(-14, -8.5, -12.5, -7, 0, 2.2, 'crate_mil', { tag: 'cover_high' });
  V.rect(-10, -9.5, -8.5, -8, 0, 1.1, 'steel_dark', { tag: 'junction_box' });

  // ============================================================ SURESTE: grúa y cubierta de tubos
  V.rect(23, -12, 26.5, -8.5, 0, 6, 'crane', { tag: 'crane_pedestal' });
  V.rect(22.5, -12.5, 27, -8, 6, 8.5, 'crane', { tag: 'crane_cab' });
  V.deco(9, -10.6, 23, -9.9, 10.5, 11.2, 'crane', 'crane_boom');
  V.deco(10, -10.3, 10.1, -10.2, 4.5, 10.5, 'steel_dark', 'crane_cable');
  V.rect(13, -13.5, 19, -12.3, 0, 1.0, 'pipe', { tag: 'pipe_stack' });
  V.rect(13, -9.5, 15, -7.5, 0, 2.2, 'crate_mil', { tag: 'cover_high' });
  V.rect(8.5, -12, 10, -10.5, 0, 1.1, 'steel_dark', { tag: 'junction_box' });
  V.barrels(28.5, -14, 3, '#c23b22');
  V.cover(-5, -12.5, 2.5, 'low', false, 'steel_yellow');
  V.cover(5.5, -13, 2.5, 'low', false, 'steel_yellow');

  // ============================================================ SEÑALES
  V.sign(0, 3.0, -24.8, `ALOJAMIENTO ${tag}`, 0, '#e8e8e8');
  V.sign(2.8, 3.1, -7.2, 'CONTROL', Math.PI, '#ff5a3a');
  V.sign(-21, 2.2, -15.2, 'PUENTE OESTE', Math.PI, south ? '#ffb020' : '#36a0ff');
  V.sign(17, 2.2, -15.2, 'PUENTE ESTE', Math.PI, south ? '#ffb020' : '#36a0ff');
  V.sign(-25, 6.5, -6.1, 'PERFORACIÓN', Math.PI, '#e0473a');
  V.sign(24.75, 7.2, -12.6, 'GRÚA', Math.PI, '#e0a21a');
  V.sign(-18, 2.6, -31.1, 'BOTE SALVAVIDAS', 0, '#ff6a1a');
  V.sign(-1.15, 9.2, -10.7, 'HELIPUERTO', Math.PI, '#7cff7c');
  V.prop('cable', -10, 6, -20, { scale: v(1, 1, 8) });
  V.prop('vent', 4, 4, -27);

  // ============================================================ LUCES (5 por mitad → 10)
  V.light(-3, 3.3, -3, '#cfe6ff', 0.9, 10);
  V.light(0, 6, -20, '#ffb060', 1.1, 18);
  V.light(-25, 9, 0, '#e8f0ff', 1.0, 16);
  V.light(24.75, 9, -10.25, '#ffb060', 0.9, 14);
  V.light(-25, 16.9, 0, '#ff3020', 1.2, 14, true);

  // ============================================================ APARICIONES
  for (const [x, z] of [
    [-20, -27.5],
    [-14, -25],
    [-6, -22],
    [6, -22.5],
    [14, -26.5],
    [21, -27.5],
    [-12, -30],
    [0, -31.5],
    [22, -20.5],
    [-22, -21],
  ] as Array<[number, number]>) {
    V.spawn(x, 0, z, 0);
  }
  for (const [x, y, z] of [
    [-25.8, 0, -12.5],
    [-16, 0, -8.5],
    [-9, 4, -9],
    [4.5, 0, -5],
    [16, 0, -10.5],
    [26, 0, -4],
    [-27, 4, 3],
  ] as Array<[number, number, number]>) {
    V.spawn(x, y, z, -1);
  }
}

function buildBlackCurrent(): MapDef {
  const B = new MapBuilder({ bounds: { min: v(-32, -4, -35), max: v(32, 24, 35) }, materials: MATERIALS });
  B.deco(-160, -160, 160, 160, -9, -6, 'sea', 'sea');
  half(B.view('id'));
  half(B.view('rot180', true));
  B.boundary();
  B.light(0, 11, 0, '#d8ffd8', 0.7, 14);

  B.domination('A', 0, 0, -11.5, 3.5);
  B.domination('B', 0, 0, 0, 3);
  B.domination('C', 0, 0, 11.5, 3.5);
  B.hardpoint('HP1', 0, 8, 2.5, 3.5);
  B.hardpoint('HP2', 0, 0, 0, 3);
  B.hardpoint('HP3', -25, 4, -3.5, 2.5);
  B.hardpoint('HP4', 25, 4, 3.5, 2.5);
  B.hardpoint('HP5', 16, 0, -10.5, 3);
  B.hardpoint('HP6', -16, 0, 10.5, 3);
  B.bombSite('A', -16, 0, 10.5, 3);
  B.bombSite('B', 20, 0, 12, 3);
  B.duelArea(-12.5, -12.5, 12.5, 12.5);

  return B.build({
    id: 'blackcurrent',
    name: 'BLACK CURRENT',
    description:
      'Plataforma petrolífera en alta mar durante una tormenta nocturna. Cubiertas a tres alturas, salas de control, pasillos industriales y helipuerto. Caer al mar es mortal.',
    size: 'medium',
    uiColor: '#e0473a',
    theme: {
      skyTop: '#04060a',
      skyHorizon: '#18202b',
      fogColor: '#151c24',
      fogDensity: 0.02,
      ambientColor: '#3a4658',
      ambientIntensity: 0.5,
      sunDir: { x: 0.3, y: -0.8, z: 0.4 },
      sunColor: '#8fa6c8',
      sunIntensity: 0.35,
      weather: 'rain',
      night: true,
      groundMaterial: 'deck',
    },
  });
}

export const MAP: MapDef = buildBlackCurrent();
