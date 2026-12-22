import type { MapDef } from '../types/map';
import { MapBuilder, v, type MapView } from './builder';
import { glow, mat, palette } from './materials';

/**
 * WHITEOUT — estación científica polar en plena ventisca. Mapa MEDIANO (68×68 m), simétrico en Z
 * (equipo 0 al sur, equipo 1 al norte). Se construye la mitad sur y se refleja.
 *
 *  Oeste : laboratorios elevados (suelo a 0.3 m): laboratorio A/B, atrio con tanque de especímenes,
 *          y un sendero exterior junto al acantilado de hielo.
 *  Centro: patio nevado con plataforma de perforación (B) y torre de perforación (hito).
 *  Este  : depósito de combustible, caseta de generadores y antena; DEBAJO, el túnel de
 *          mantenimiento (y = -4) con sala de bombas central y tres accesos por escalera.
 */

const MATERIALS = palette({
  snow: mat('#e6edf2', 'snow', { tile: 6 }),
  snow_drift: mat('#dce6ec', 'snow', { tile: 3 }),
  ice: mat('#a9c6d9', 'plain', { roughness: 0.25, metallic: 0.05, surface: 'snow' }),
  lab_wall: mat('#d9dde0', 'panel', { tile: 2, surface: 'metal' }),
  lab_accent: mat('#d2552a', 'panel', { tile: 2, surface: 'metal' }),
  lab_floor: mat('#8f989e', 'tiles', { tile: 1 }),
  lab_roof: mat('#7f8a90', 'metal', { tile: 2 }),
  bench: mat('#c4c9cc', 'metal', { tile: 1 }),
  hood: mat('#9aa6ad', 'panel', { tile: 1 }),
  locker: mat('#5e7f99', 'metal', { tile: 1 }),
  glass_tank: mat('#7fd6e8', 'glass', { alpha: 0.35, roughness: 0.05, metallic: 0.1 }),
  specimen: glow('#38e0ff', 1.6, '#0b3e4a'),
  hut_wall: mat('#c9cfd2', 'panel', { tile: 2, surface: 'metal' }),
  hut_roof: mat('#6c767c', 'metal', { tile: 2 }),
  tunnel_wall: mat('#5c6266', 'concrete', { tile: 3 }),
  tunnel_floor: mat('#4a4f52', 'concrete', { tile: 3 }),
  machine: mat('#47535b', 'metal', { tile: 1.5 }),
  deck_metal: mat('#59636a', 'plates', { tile: 1.5 }),
  derrick: mat('#c9442a', 'metal', { tile: 2 }),
  pipe_ins: mat('#b5bcc0', 'metal', { tile: 1 }),
  mark_blue: mat('#2e6fd0', 'plain', { roughness: 0.8, surface: 'snow' }),
  mark_orange: mat('#e0661c', 'plain', { roughness: 0.8, surface: 'snow' }),
  mountain: mat('#c9d6de', 'snow', { tile: 12 }),
});

function half(V: MapView) {
  // ============================================================ CONTORNO
  V.rect(-34, -34, 34, -33.4, 0, 6, 'ice', { tag: 'cliff' });
  V.rect(-34, -33.4, -33.4, 0, 0, 6, 'ice', { tag: 'cliff' });
  V.rect(33.4, -33.4, 34, 0, 0, 6, 'ice', { tag: 'cliff' });
  V.deco(-60, -60, 60, -34, 0, 26, 'mountain', 'backdrop');
  V.deco(-60, -34, -34, 0, 0, 18, 'mountain', 'backdrop');
  V.deco(34, -34, 60, 0, 0, 22, 'mountain', 'backdrop');

  // ============================================================ LABORATORIOS (oeste)
  V.rect(-30, -12, -14, 0, 0, 0.3, 'lab_floor', { tag: 'lab_floor' });
  V.wallWithOpenings(-30, -11.8, -14, -11.8, 0.3, 4, 0.4, 'lab_accent', [{ from: -24, to: -22, top: 2.5 }]);
  V.wallWithOpenings(-29.8, -11.6, -29.8, 0, 0.3, 4, 0.4, 'lab_wall', [{ from: -1.5, to: 0, top: 2.5 }]);
  V.wallWithOpenings(-14.2, -11.6, -14.2, 0, 0.3, 4, 0.4, 'lab_wall', [
    { from: -9, to: -7, top: 2.5 },
    { from: -4, to: -1.5, bottom: 1.0, top: 2.4, glass: 'glass' },
  ]);
  V.rect(-30.2, -12.2, -13.8, 0, 4.3, 4.6, 'lab_roof', { tag: 'roof' });
  // tabique laboratorio A / atrio
  V.wallWithOpenings(-29.6, -5, -14.4, -5, 0.3, 4, 0.3, 'lab_wall', [
    { from: -27, to: -25.5, top: 2.4 },
    { from: -19, to: -17.5, top: 2.4 },
  ]);
  // laboratorio A: bancos (1.0 m), campanas extractoras (altas), isla central
  V.rect(-29.6, -11.6, -28, -9, 0.3, 2.5, 'hood', { tag: 'fume_hood' });
  V.rect(-27, -10.4, -24.8, -9.6, 0.3, 1.3, 'bench', { tag: 'bench' });
  V.rect(-21, -10.4, -17, -9.6, 0.3, 1.3, 'bench', { tag: 'bench' });
  V.rect(-24, -8, -20, -6.8, 0.3, 1.3, 'bench', { tag: 'bench' });
  V.rect(-16, -11.6, -14.4, -10.2, 0.3, 2.3, 'locker', { tag: 'rack' });
  // atrio: tanque de especímenes (hito interior), taquillas
  V.rect(-23.5, -1.5, -20.5, 0, 0.3, 1.1, 'machine', { tag: 'tank_base' });
  V.rect(-23.3, -1.3, -20.7, 0, 1.1, 3.4, 'glass_tank', { blocksBullets: false, blocksSight: false, tag: 'glass' });
  V.deco(-22.9, -0.9, -21.1, 0, 1.2, 3.0, 'specimen', 'specimen');
  V.rect(-29.6, -4.6, -29.0, -2.4, 0.3, 2.3, 'locker', { tag: 'lockers' });
  V.rect(-16.5, -3.8, -15, -2.6, 0.3, 1.3, 'bench', { tag: 'cover_low' });
  for (const [x, z] of [
    [-22, -8.5],
    [-26, -2.5],
    [-17.5, -2.5],
  ] as Array<[number, number]>) {
    V.lamp(x, 4.25, z, 'lamp_cool', 1.4, 0.3, 0.06);
  }
  // sendero oeste junto al acantilado: ventisqueros escalonados que cortan la visual
  V.rect(-33.4, -15, -31.6, -12, 0, 2.0, 'snow_drift', { tag: 'drift' });
  V.rect(-31.8, -7.5, -30, -5.5, 0, 2.0, 'snow_drift', { tag: 'drift' });
  V.rect(-33.4, -24, -32.2, -21.5, 0, 1.0, 'crate_mil', { tag: 'cover_low' });

  // ============================================================ TÚNEL DE MANTENIMIENTO (y = -4)
  V.rect(17.6, -28.55, 21.4, -6.4, -4.5, -4, 'tunnel_floor', { tag: 'tunnel' });
  V.rect(13.6, -6.4, 25.4, 0, -4.5, -4, 'tunnel_floor', { tag: 'tunnel' });
  V.rect(7.4, -1.9, 13.6, 0, -4.5, -4, 'tunnel_floor', { tag: 'tunnel' });
  // galería sur
  V.rect(17.6, -24, 18, -6.4, -4, -1, 'tunnel_wall');
  V.rect(21, -24, 21.4, -6.4, -4, -1, 'tunnel_wall');
  // caseta del acceso sur (los muros de la escalera suben hasta 3 m)
  V.rect(17.6, -28.55, 18, -24, -4, 3, 'hut_wall');
  V.rect(21, -28.55, 21.4, -24, -4, 3, 'hut_wall');
  V.rect(17.6, -24, 21.4, -23.6, 0, 3, 'hut_wall');
  V.rect(17.4, -28.75, 21.6, -23.6, 3, 3.3, 'hut_roof', { tag: 'roof' });
  V.stairs(v(19.5, -4, -24), '-z', 3, 4, 0.35, 'tunnel_floor');
  // sala de bombas central
  V.rect(13.6, -6.4, 18, -6, -4, -1, 'tunnel_wall');
  V.rect(21, -6.4, 25.4, -6, -4, -1, 'tunnel_wall');
  V.rect(13.6, -6, 14, -1.5, -4, -1, 'tunnel_wall');
  V.rect(25, -6, 25.4, 0, -4, -1, 'tunnel_wall');
  V.rect(18, -2.5, 21, 0, -4, -1, 'machine', { tag: 'pump' });
  V.rect(22.5, -5, 24.5, -3.6, -4, -2.9, 'machine', { tag: 'cover_low' });
  V.rect(14.4, -5.6, 15.8, -4.6, -4, -2.8, 'crate_mil', { tag: 'cover_low' });
  V.deco(14, -5.9, 25, -5.6, -1.6, -1.3, 'pipe_ins', 'pipe');
  // ramal y acceso central (escalera hacia el oeste, sale junto al patio)
  V.rect(12, -1.9, 13.6, -1.5, -4, -1, 'tunnel_wall');
  V.rect(7.4, -1.9, 12, -1.5, -4, 3, 'hut_wall');
  V.rect(12, -1.9, 12.4, 0, 0, 3, 'hut_wall');
  V.rect(7.2, -2.1, 12.6, 0, 3, 3.3, 'hut_roof', { tag: 'roof' });
  V.stairs(v(12, -4, -0.75), '-x', 1.5, 4, 0.35, 'tunnel_floor');
  for (const z of [-20, -13, -8.5]) V.lamp(19.5, -1.08, z, 'lamp_cool', 0.3, 1.6, 0.06);
  V.lamp(16, -1.08, -3.5, 'lamp_amber', 0.3, 1.6, 0.06);
  V.lamp(23.5, -1.08, -3.5, 'lamp_amber', 0.3, 1.6, 0.06);

  // ============================================================ PATIO CENTRAL
  // plataforma de perforación (0.96 m) con escalones al norte/sur, cabezal y torre (hito)
  V.rect(-4.5, -3.5, 4.5, 0, 0, 0.96, 'deck_metal', { tag: 'drill_deck' });
  V.stairs(v(0, 0, -4.55), '+z', 9, 0.96, 0.35, 'deck_metal');
  V.rect(-1, -1, 1, 0, 0.96, 3.5, 'machine', { tag: 'drill_head' });
  for (const x of [-3, 3]) {
    V.pillar(x, -2.2, 0.4, 0.96, 5, 'derrick');
    V.deco(x - 0.15, -2.35, x + 0.15, -2.05, 5.96, 14, 'derrick', 'derrick');
  }
  V.deco(-3, -2.3, 3, -2.1, 9.5, 9.8, 'derrick', 'derrick');
  V.deco(-3, -2.3, 3, -2.1, 13.7, 14, 'derrick', 'derrick');
  V.deco(-0.35, -0.35, 0.35, 0, 14, 14.7, 'lamp_red', 'beacon');
  // vehículos, módulos y coberturas
  V.vehicle(-7, -13.5, 0.35, '#d2552a');
  V.container(8, -15, false, 'cont_orange');
  V.rect(-10, -8, -6, -7.2, 0, 1.0, 'snow_drift', { tag: 'drift_low' });
  V.rect(4, -8.5, 7.5, -7.7, 0, 1.0, 'snow_drift', { tag: 'drift_low' });
  V.rect(-2, -12, 2, -11.2, 0, 1.1, 'snow_drift', { tag: 'drift_low' });
  V.crate(-11, -3.5, 1.2, 0, 'crate_mil');
  V.crateStack(12, -8, 2, 1.1, 'crate_mil');
  V.rect(-12.5, -18, -10.5, -16, 0, 2.2, 'machine', { tag: 'weather_station' });
  V.rect(5.5, -5.6, 7.5, -4.2, 0, 2.2, 'crate_mil', { tag: 'supply_stack' });
  V.rect(-17, -22, -15, -20.5, 0, 2.2, 'crate_mil', { tag: 'supply_stack' });

  // ============================================================ ESTE: depósito y generadores
  V.solidProp('tank', 28, 0, -10, { color: '#c8c8c0' });
  V.solidProp('tank', 28, 0, -16.5, { color: '#c8c8c0' });
  V.deco(26.4, -17, 26.6, -9.5, 0.4, 0.6, 'pipe_ins', 'pipe');
  V.wallWithOpenings(23, -3.35, 31, -3.35, 0, 3, 0.3, 'hut_wall', [{ from: 25, to: 27, bottom: 1.1, top: 2.1, glass: 'glass' }]);
  V.wallWithOpenings(23.15, -3.2, 23.15, 0, 0, 3, 0.3, 'hut_wall', [{ from: -1.2, to: 0, top: 2.3 }]);
  V.wallWithOpenings(30.85, -3.2, 30.85, 0, 0, 3, 0.3, 'hut_wall', [{ from: -1.2, to: 0, top: 2.3 }]);
  V.rect(23, -3.5, 31, 0, 3, 3.3, 'hut_roof', { tag: 'roof' });
  V.solidProp('generator', 27, 0, -1.9, { rotY: Math.PI / 2, color: '#d2552a' });
  V.pillar(31.6, -8, 0.8, 0, 1.6, 'machine');
  V.prop('antenna', 31.6, 1.6, -8, { scale: v(1, 2.2, 1) });
  V.solidProp('satellite_dish', 30, 0, -24, { rotY: -0.6, scale: v(0.8, 0.8, 0.8) });
  V.rect(32, -21, 33.4, -18, 0, 1.6, 'crate_mil', { tag: 'cover_mid' });
  V.crate(15, -12, 1.2, 0, 'crate');

  // ============================================================ ZONA DE APARICIÓN
  V.rect(-30, -33.4, -20, -28, 0, 3.2, 'lab_accent', { tag: 'dorm' });
  V.deco(-30.2, -33.4, -19.8, -27.8, 3.2, 3.5, 'lab_roof');
  V.rect(-7, -32, 7, -26, 4, 4.3, 'hut_roof', { tag: 'roof' });
  for (const [x, z] of [
    [-6.6, -31.6],
    [6.6, -31.6],
    [-6.6, -26.4],
    [6.6, -26.4],
  ] as Array<[number, number]>) {
    V.pillar(x, z, 0.4, 0, 4, 'machine');
  }
  V.crate(-9.5, -24, 1.2, 0, 'crate');
  V.crate(9.5, -23.5, 1.2, 0, 'crate_mil');
  V.deco(-6, -26, 6, -25.7, 0, 0.02, V.Z(1) < 0 ? 'mark_orange' : 'mark_blue');

  // ============================================================ PROPS
  V.sign(-22, 3.2, -12.05, 'LAB A · GLACIOLOGÍA', Math.PI, '#d2552a');
  V.sign(-14, 3.2, -8, 'ESTACIÓN VOSTOK-7', Math.PI / 2, '#e8e8e8');
  V.sign(19.5, 2.6, -28.8, 'ACCESO TÚNEL S', Math.PI, '#ffd020');
  V.sign(7.15, 2.6, -1, 'ACCESO TÚNEL C', -Math.PI / 2, '#ffd020');
  V.sign(27, 2.4, -3.55, 'GENERADORES', Math.PI, '#e8e8e8');
  V.sign(-25, 2.6, -33.4 + 5.4, 'DORMITORIOS', 0, '#e8e8e8');
  V.sign(16, -2, -6.05, 'SALA DE BOMBAS', 0, '#ffb020');
  V.prop('lamp', -8, 0, -20, { color: '#dff0ff' });
  V.prop('lamp', 10, 0, -20, { color: '#dff0ff' });
  V.prop('lamp', -12, 0, -6, { color: '#dff0ff' });
  V.prop('lamp', 22, 0, -12, { color: '#dff0ff' });
  V.prop('pipe', 26.5, 0.5, -13, { scale: v(1, 1, 7) });
  V.prop('fence', 0, 0, -33, { scale: v(20, 1, 1) });

  // ============================================================ LUCES (5 por mitad → 10)
  V.light(-22, 3.6, -6, '#e8f4ff', 1.1, 14);
  V.light(19.5, -1.8, -14, '#cfe6ff', 0.9, 12);
  V.light(19.5, -1.8, -3.5, '#ffb84a', 0.9, 10, true);
  V.light(0, 6, -16, '#ffe2b0', 1.0, 20);
  V.light(27, 2.6, -1.5, '#ffb84a', 0.8, 9);

  // ============================================================ APARICIONES (equipo 0 al sur)
  for (const [x, z] of [
    [-4, -29],
    [0, -30.5],
    [4, -29],
    [-12, -27],
    [-16, -31],
    [10, -30],
    [14, -26],
    [-25, -24],
    [25, -29],
  ] as Array<[number, number]>) {
    V.spawn(x, 0, z, 0);
  }
  for (const [x, y, z] of [
    [-17.5, 0.3, -8],
    [-26.5, 0.3, -2.8],
    [-31.7, 0, -19],
    [-8, 0, -4.5],
    [16, -4, -3.3],
    [24.6, 0, -1.6],
    [12.5, 0, -11.5],
    [31, 0, -13],
  ] as Array<[number, number, number]>) {
    V.spawn(x, y, z, -1);
  }
}

function buildWhiteout(): MapDef {
  const B = new MapBuilder({ bounds: { min: v(-34, -12, -34), max: v(34, 20, 34) }, materials: MATERIALS });
  B.ground(-34, -34, 34, 34, 'snow', [
    { x0: 18, z0: -28.55, x1: 21, z1: -24 },
    { x0: 18, z0: 24, x1: 21, z1: 28.55 },
    { x0: 7.45, z0: -1.5, x1: 12, z1: 1.5 },
  ]);
  half(B.view('id'));
  half(B.view('mirrorZ', true));
  B.boundary();

  B.domination('A', 0, 0, -17, 4.5);
  B.domination('B', 2.75, 0.96, 0, 3.5);
  B.domination('C', 0, 0, 17, 4.5);
  B.hardpoint('HP1', 2.75, 0.96, 0, 3.5);
  B.hardpoint('HP2', -25.5, 0.3, -2.5, 4);
  B.hardpoint('HP3', 16, -4, -3.5, 3);
  B.hardpoint('HP4', 27, 0, 0, 3);
  B.hardpoint('HP5', -22, 0.3, 8.5, 4);
  B.bombSite('A', -22, 0.3, 8.6, 3);
  B.bombSite('B', 28, 0, 13.25, 3);
  B.duelArea(-12.5, -12.5, 12.5, 12.5);

  return B.build({
    id: 'whiteout',
    name: 'WHITEOUT',
    description:
      'Estación científica en plena ventisca. Laboratorios interiores, patio nevado con visibilidad reducida y túneles de mantenimiento bajo el hielo que cruzan el mapa.',
    size: 'medium',
    uiColor: '#9fdcff',
    theme: {
      skyTop: '#93a9bb',
      skyHorizon: '#dfe8ee',
      fogColor: '#d3dde3',
      fogDensity: 0.022,
      ambientColor: '#a8bccb',
      ambientIntensity: 0.85,
      sunDir: { x: 0.3, y: -0.55, z: 0.45 },
      sunColor: '#dfeaff',
      sunIntensity: 0.9,
      weather: 'snow',
      night: false,
      groundMaterial: 'snow',
    },
  });
}

export const MAP: MapDef = buildWhiteout();
