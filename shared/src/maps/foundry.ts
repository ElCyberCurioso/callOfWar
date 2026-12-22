import type { MapDef } from '../types/map';
import { MapBuilder, stairsInfo, v } from './builder';
import { glow, mat, palette } from './materials';

/**
 * FOUNDRY — complejo metalúrgico al atardecer. Mapa PEQUEÑO (56×56 m), simétrico en Z
 * (equipo 0 al sur, equipo 1 al norte).
 *
 *  Carril oeste  : parque de contenedores (CQB a nivel de suelo, contenedor atravesable).
 *  Carril central: nave de fundición (horno, crisoles, puente grúa, entreplanta a 3.5 m).
 *  Carril este   : línea de laminación (transportador saltable, pasarela a 3.5 m y puente a la nave).
 */

const MATERIALS = palette({
  yard: mat('#45423f', 'asphalt', { tile: 6 }),
  yard_concrete: mat('#77706a', 'concrete', { tile: 4 }),
  hall_floor: mat('#4b4741', 'plates', { tile: 2, surface: 'metal' }),
  hall_wall: mat('#6c3a2a', 'brick', { tile: 3 }),
  perimeter: mat('#5d5850', 'concrete', { tile: 4 }),
  corrugated: mat('#7a5a3e', 'panel', { tile: 2 }),
  roof_metal: mat('#3b3631', 'panel', { tile: 3 }),
  furnace_body: mat('#2b2725', 'plates', { tile: 1.5 }),
  furnace_glow: glow('#ff5a14', 3.5, '#ff7a2a'),
  molten: glow('#ffa526', 4, '#ffd27a'),
  crane: mat('#c99a1c', 'hazard', { tile: 1 }),
  machine: mat('#46525a', 'metal', { tile: 2 }),
  coil: mat('#8b9196', 'metal', { tile: 1 }),
  barrier: mat('#b3aca0', 'stripes', { tile: 1, surface: 'concrete' }),
  ingot: mat('#5b5855', 'metal', { tile: 0.8 }),
  office_wall: mat('#8f8676', 'panel', { tile: 2 }),
  cab_paint: mat('#9c2f1f', 'metal', { tile: 2 }),
  mark_yellow: mat('#d8b31c', 'plain', { roughness: 0.8 }),
  mark_blue: mat('#2e6fd0', 'plain', { roughness: 0.8 }),
  mark_orange: mat('#e0661c', 'plain', { roughness: 0.8 }),
  chimney: mat('#9a3b2c', 'stripes', { tile: 4, surface: 'concrete' }),
  backdrop: mat('#3c3532', 'panel', { tile: 4 }),
});

function buildFoundry(): MapDef {
  const B = new MapBuilder({ bounds: { min: v(-28, -6, -28), max: v(28, 18, 28) }, materials: MATERIALS });
  const st = stairsInfo(3.5); // 11 escalones, 3.85 m de huella
  const SIDES = [-1, 1] as const; // -1 = sur (equipo 0), +1 = norte (equipo 1)

  // ------------------------------------------------------------------ suelo y límites
  B.ground(-28, -28, -10, 28, 'yard_concrete');
  B.ground(10, -28, 28, 28, 'yard');
  B.ground(-10, -28, 10, -9, 'yard');
  B.ground(-10, 9, 10, 28, 'yard');
  B.ground(-10, -9, 10, 9, 'hall_floor');
  B.rect(-28, -28, 28, -27.4, 0, 6, 'perimeter');
  B.rect(-28, 27.4, 28, 28, 0, 6, 'perimeter');
  B.rect(-28, -27.4, -27.4, 27.4, 0, 6, 'perimeter');
  B.rect(27.4, -27.4, 28, 27.4, 0, 6, 'perimeter');
  B.boundary();

  // ------------------------------------------------------------------ nave de fundición
  const highWin = (a: number, b: number) => ({ from: a, to: b, bottom: 6, top: 8, glass: 'glass' });
  B.room({
    x0: -10,
    z0: -9,
    x1: 10,
    z1: 9,
    y0: 0,
    height: 9,
    thickness: 0.5,
    wall: 'hall_wall',
    roof: 'roof_metal',
    roofThickness: 0.4,
    openings: {
      s: [{ from: -3, to: 3, top: 4.5 }, highWin(-8.5, -4.5), highWin(4.5, 8.5)],
      n: [{ from: -3, to: 3, top: 4.5 }, highWin(-8.5, -4.5), highWin(4.5, 8.5)],
      w: [
        { from: -7.5, to: -5, top: 3.2 },
        { from: 5, to: 7.5, top: 3.2 },
      ],
      e: [
        { from: -6.5, to: -4, top: 3.0 },
        { from: 4, to: 6.5, top: 3.0 },
        { from: -1.2, to: 1.2, bottom: 3.5, top: 6 },
      ],
    },
  });
  // Horno (oeste) con boca incandescente y canal de colada hacia el centro.
  B.rect(-9.5, -3, -5.5, 3, 0, 6.5, 'furnace_body', { tag: 'furnace' });
  B.rect(-9.5, -1.5, -7.5, 1.5, 6.5, 9, 'furnace_body', { tag: 'furnace' });
  B.deco(-5.62, -1.1, -5.5, 1.1, 0.7, 2.3, 'furnace_glow', 'furnace_mouth');
  B.deco(-5.62, -1.5, -5.5, 1.5, 2.3, 2.6, 'crane');
  B.rect(-5.5, -0.45, -2.2, 0.45, 0, 0.4, 'furnace_body', { tag: 'trough' });
  B.deco(-5.4, -0.28, -2.3, 0.28, 0.4, 0.44, 'molten', 'molten_channel');
  // Crisoles: dos soportes altos desplazados (simetría puntual) que cortan la línea puerta-puerta.
  for (const s of SIDES) {
    const xa = s < 0 ? -0.5 : -2.8;
    const xb = s < 0 ? 2.8 : 0.5;
    B.rect(xa, s * 3.6, xb, s * 5.6, 0, 2.4, 'steel_dark', { tag: 'crucible_stand' });
    B.rect(xa + 0.4, s * 3.9, xb - 0.4, s * 5.3, 2.4, 3.5, 'rust', { tag: 'crucible' });
    B.deco(xa + 0.6, s * 4.1, xb - 0.6, s * 5.1, 3.5, 3.56, 'molten');
    // lingoteras (cobertura baja) junto a B
    B.rect(3, s * 1.4, 5, s * 2.2, 0, 1.0, 'ingot', { tag: 'cover_low' });
    // carro de colada (cobertura alta) junto a la pared del horno
    B.rect(-8.6, s * 4.6, -6.8, s * 6.0, 0, 1.8, 'machine', { tag: 'ladle_cart' });
  }
  B.crate(-4, -7.6, 1.2);
  B.crate(4, 7.6, 1.2);
  B.barrels(-8.6, -7.6, 3, '#7a2f1f');
  B.barrels(-8.6, 7.6, 3, '#7a2f1f');
  // Entreplanta este (3.5 m) con dos escaleras y salida al puente.
  B.platform(6.8, -8.5, 9.5, 8.5, 3.5, 'grate', { thickness: 0.3, rails: { w: [[-8.5, -6.9], [6.9, 8.5]] }, tag: 'mezzanine' });
  for (const s of SIDES) {
    B.stairs(v(6.8 - st.run, 0, s * 7.7), '+x', 1.6, 3.5, 0.35, 'plates');
    B.pillar(6.95, s * 3, 0.3, 0, 3.2, 'steel_dark');
    B.rect(8.3, s * 3.3, 9.5, s * 4.5, 3.5, 4.5, 'machine', { tag: 'cover_low' });
  }
  // Puente grúa (decorativo) y luminarias.
  B.deco(-9.5, -0.35, 9.5, 0.35, 7.4, 8.0, 'crane', 'crane_girder');
  B.deco(-9.5, -8.5, 9.5, -8.2, 7.6, 7.9, 'steel_dark');
  B.deco(-9.5, 8.2, 9.5, 8.5, 7.6, 7.9, 'steel_dark');
  B.deco(1.4, -0.6, 2.6, 0.6, 6.0, 7.4, 'steel_dark', 'crane_hook');
  for (const s of SIDES) {
    B.lamp(-4, 8.7, s * 4.5, 'lamp_sodium', 1.4, 0.4);
    B.lamp(4, 8.7, s * 4.5, 'lamp_sodium', 1.4, 0.4);
    B.lamp(9.3, 5.2, s * 5, 'lamp_sodium', 0.2, 0.8, 0.3);
  }

  // ------------------------------------------------------------------ carril este: laminación
  B.platform(10, -1.2, 23.5, 1.2, 3.5, 'grate', { thickness: 0.3, rails: { n: true, s: true }, tag: 'bridge' });
  B.pillar(12.5, -1.05, 0.3, 0, 3.2, 'steel_dark');
  B.pillar(12.5, 1.05, 0.3, 0, 3.2, 'steel_dark');
  B.pillar(21, -1.05, 0.3, 0, 3.2, 'steel_dark');
  B.pillar(21, 1.05, 0.3, 0, 3.2, 'steel_dark');
  B.platform(23.5, -13, 27.4, 13, 3.5, 'grate', {
    thickness: 0.3,
    rails: { w: [[-13, -11.4], [-1.2, 1.2], [11.4, 13]] },
    tag: 'catwalk',
  });
  for (const s of SIDES) {
    // panel ciego al extremo de la pasarela: impide vigilar la zona de aparición
    B.rect(23.5, s * 13, 27.4, s * 13.15, 3.2, 7.2, 'corrugated', { tag: 'catwalk_panel' });
    B.stairs(v(23.5 - st.run, 0, s * 12.2), '+x', 1.6, 3.5, 0.35, 'plates');
    B.pillar(23.65, s * 4.5, 0.3, 0, 3.2, 'steel_dark');
    B.pillar(23.65, s * 8.5, 0.3, 0, 3.2, 'steel_dark');
    B.rect(26.2, s * 6, 27.4, s * 7.2, 3.5, 4.5, 'machine', { tag: 'cover_low' });
    B.barrels(26.6, s * 10.2, 2, '#2f4f6f');
    // transportador de rodillos (1.1 m, encaramable) con hueco bajo el puente
    B.rect(15.5, s * 2, 17, s * 10, 0, 1.1, 'machine', { tag: 'conveyor' });
    B.deco(15.6, s * 2.1, 16.9, s * 9.9, 1.1, 1.16, 'steel');
    // laminador / cizalla (cobertura alta)
    B.rect(10, s * 6.5, 13.5, s * 10.5, 0, 3.2, 'machine', { tag: s < 0 ? 'shear' : 'rolling_mill' });
    B.deco(10.3, s * 7, 13.2, s * 10, 3.2, 3.8, 'steel_dark');
    // bobinas de acero y palé bajo
    B.rect(19.5, s * 5.5, 21, s * 7, 0, 1.5, 'coil', { tag: 'coil' });
    B.rect(19.6, s * 2.8, 21, s * 3.8, 0, 0.9, 'crate', { tag: 'cover_low' });
    B.lamp(27.3, 3.1, s * 6, 'lamp_sodium', 0.2, 1.0, 0.3);
  }
  B.deco(15.8, 5, 16.7, 7.2, 1.16, 1.4, 'molten', 'hot_slab');
  // bombas bajo la pasarela, escalonadas: cortan la visión del pasillo inferior sin cerrarlo
  B.rect(23.8, -4, 25.6, -2.5, 0, 2.0, 'machine', { tag: 'pump' });
  B.rect(25.6, 2.5, 27.4, 4, 0, 2.0, 'machine', { tag: 'pump' });

  // ------------------------------------------------------------------ carril oeste: contenedores
  B.container(-24, 0, true, 'cont_blue', { stack: 2 });
  B.container(-16, 0, false, 'cont_orange');
  B.crateStack(-21, 0, 2, 1.1, 'crate_mil');
  for (const s of SIDES) {
    B.container(-22, s * 10.5, true, s < 0 ? 'cont_red' : 'cont_green', { open: true });
    B.container(-15.5, s * 5, false, s < 0 ? 'cont_yellow' : 'cont_white');
    B.container(-15.5, s * 13, false, 'cont_grey');
    // escalera de cajas (1.0 → 2.0 → techo del contenedor 2.59) para encaramarse
    B.rect(-20.8, s * 4.5, -19.6, s * 5.5, 0, 1.0, 'crate', { tag: 'crate' });
    B.rect(-19.6, s * 4.5, -18.53, s * 5.5, 0, 2.0, 'crate', { tag: 'crate' });
    B.crate(-12, s * 9, 1.2);
    B.crateStack(-26.3, s * 6.5, 2, 1.1);
    B.crate(-20, s * 16.5, 1.2, 0, 'crate_mil');
    B.barrels(-11, s * 2.6, 3, '#3a5f8a');
  }

  // ------------------------------------------------------------------ patios de los equipos
  for (const s of SIDES) {
    const zo = (a: number, b: number) => [s * a, s * b] as const;
    // caseta de turno (sur) / laboratorio de muestras (norte)
    const [oz0, oz1] = s < 0 ? [-27.4, -22.5] : [22.5, 27.4];
    B.room({
      x0: -27.4,
      z0: oz0,
      x1: -21.5,
      z1: oz1,
      y0: 0,
      height: 3.2,
      thickness: 0.25,
      wall: 'office_wall',
      roof: 'roof_metal',
      openings: {
        [s < 0 ? 'n' : 's']: [{ from: -24.4, to: -23, top: 2.3 }],
        e: [{ from: s * 24, to: s * 26.2, bottom: 1.0, top: 2.1, glass: 'glass' }],
      },
    });
    B.rect(-26.9, s * 25.6, -25.3, s * 26.6, 0, 0.8, 'crate', { tag: 'desk' });
    // patio frontal: pila de lingotes (alta), barreras (bajas), carretilla, palé
    const [a0, a1] = zo(17.4, 18.6);
    B.rect(-1.5, a0, 1.5, a1, 0, 2.2, 'ingot', { tag: 'ingot_stack' });
    B.cover(-5.5, s * 13, 3, 'low', false, 'barrier');
    B.cover(5.5, s * 13, 3, 'low', false, 'barrier');
    B.solidProp('forklift', -6.5, 0, s * 17.5, { rotY: s * (Math.PI / 2), color: '#d9a21b' });
    B.rect(5.8, s * 16.9, 7.3, s * 18.1, 0, 0.9, 'ingot', { tag: 'cover_low' });
    B.truck(16, s * 22.2, false, s < 0 ? -1 : 1, 'cab_paint', s < 0 ? 'cont_white' : 'cont_blue');
    // cortes de visión en los patios: vigas apiladas, centro de transformación y grupo electrógeno
    B.rect(-12, s * 18.3, -9, s * 19.5, 0, 2.2, 'ingot', { tag: 'beam_stack' });
    B.rect(8, s * 14.5, 11, s * 17, 0, 3.0, 'office_wall', { tag: 'transformer' });
    B.deco(8.3, s * 14.8, 10.7, s * 16.7, 3.0, 3.6, 'steel_dark');
    B.rect(-1.5, s * 25.8, 1.5, s * 27.4, 0, 2.5, 'machine', { tag: 'generator' });
    B.rect(3.5, s * 21.6, 6, s * 22.8, 0, 2.2, 'crate', { tag: 'pallets' });
    B.rect(-20, s * 24.2, -17.5, s * 25.4, 0, 2.2, 'crate_mil', { tag: 'pallets' });
    // marcas de zona (decorativas)
    B.deco(-3, s * 9.1, 3, s * 9.9, 0, 0.02, 'hazard');
    B.deco(-20, s * 20, 25, s * 20.3, 0, 0.02, s < 0 ? 'mark_blue' : 'mark_orange');
    B.deco(-10.1, s * 5, -9.95, s * 7.5, 3.2, 3.5, 'hazard');
  }

  // ------------------------------------------------------------------ fondo (fuera de límites, decorativo)
  B.deco(-38, 16, -33, 21, 0, 40, 'chimney', 'chimney');
  B.deco(33, -24, 37, -20, 0, 34, 'chimney', 'chimney');
  B.deco(-45, -30, -29, -10, 0, 14, 'backdrop');
  B.deco(29, 6, 44, 26, 0, 12, 'backdrop');
  B.deco(-20, 29, 6, 40, 0, 16, 'backdrop');
  B.deco(-8, -42, 18, -29, 0, 11, 'backdrop');

  // ------------------------------------------------------------------ props
  B.sign(0, 5.6, -9.08, 'FUNDICIÓN 3', Math.PI, '#ffb020');
  B.sign(0, 5.6, 9.08, 'FUNDICIÓN 3', 0, '#ffb020');
  B.sign(-5.45, 4.2, 0, 'PELIGRO · METAL FUNDIDO', Math.PI / 2, '#ff6a1a');
  B.sign(-22.7, 4.2, 0, 'PARQUE DE CONTENEDORES', Math.PI / 2, '#e0e0e0');
  B.sign(11.75, 3.9, -6.4, 'CIZALLA', Math.PI, '#e0e0e0');
  B.sign(11.75, 3.9, 6.4, 'LAMINADOR', 0, '#e0e0e0');
  B.sign(9.5, 2.4, -15.75, 'ALTA TENSIÓN', -Math.PI / 2, '#ffd020');
  B.sign(9.5, 2.4, 15.75, 'ALTA TENSIÓN', -Math.PI / 2, '#ffd020');
  B.sign(-24.45, 2.7, -22.4, 'CASETA DE TURNO', 0, '#2e6fd0');
  B.sign(-24.45, 2.7, 22.4, 'LAB. DE MUESTRAS', Math.PI, '#e0661c');
  B.sign(25.5, 5, -13.2, 'LÍNEA 2', Math.PI, '#e0e0e0');
  B.sign(25.5, 5, 13.2, 'LÍNEA 2', 0, '#e0e0e0');
  for (const [x, z] of [
    [-8, -20],
    [8, -20],
    [-8, 20],
    [8, 20],
    [-12, -2.6],
    [-12, 2.6],
    [18.2, -16],
    [18.2, 16],
  ] as Array<[number, number]>) {
    B.prop('lamp', x, 0, z, { color: '#ffae55' });
  }
  for (const s of [-1, 1]) {
    B.prop('pipe', -10.4, 4.5, s * 3, { rotY: 0, scale: v(1, 1, 3) });
    B.prop('pipe', 27, 1.2, s * 18, { rotY: 0, scale: v(1, 1, 4) });
    B.prop('vent', 6, 9.4, s * 5);
  }
  B.prop('cable', 2, 7.4, 0, { scale: v(1, 1.4, 1) });
  B.prop('tank', 0, 9.4, 0, { scale: v(0.8, 0.6, 0.8), color: '#5a5550' });

  // ------------------------------------------------------------------ luces reales (≤ 12)
  B.light(-4.6, 1.8, 0, '#ff6a1a', 3.0, 14, true);
  B.light(3, 7.5, 0, '#ffb35c', 1.6, 22);
  B.light(0, 7, -20, '#ffae55', 1.3, 20);
  B.light(0, 7, 20, '#ffae55', 1.3, 20);
  B.light(-19, 6, -8, '#ffb060', 1.1, 16);
  B.light(-19, 6, 8, '#ffb060', 1.1, 16);
  B.light(20, 6, -7, '#ffb060', 1.1, 16);
  B.light(20, 6, 7, '#ffb060', 1.1, 16);
  B.light(17, 5.5, 0, '#ffa040', 1.0, 12);
  B.light(16.2, 2, 6, '#ff7a2a', 1.2, 7, true);

  // ------------------------------------------------------------------ apariciones
  for (const s of SIDES) {
    const team = s < 0 ? 0 : 1;
    for (const [x, z] of [
      [-18, 20],
      [-14, 24.5],
      [-9, 21],
      [-4.5, 25],
      [0, 22],
      [4.5, 25],
      [9, 21],
      [10, 25.5],
      [23.5, 23],
      [24.5, 19],
    ] as Array<[number, number]>) {
      B.spawn(x, 0, s * z, team);
    }
  }
  for (const [x, y, z] of [
    [-5.8, 0, -6.8],
    [-5.8, 0, 6.8],
    [8.1, 3.5, -2.6],
    [3.5, 0, 4.8],
    [-3.5, 0, -4.8],
    [-20.9, 0, -2.4],
    [-26.3, 0, -1.5],
    [-14, 0, 9],
    [-14, 0, -9],
    [13, 0, 2.5],
    [13, 0, -2.5],
    [25.5, 0, 0],
    [25.2, 3.5, -9.5],
    [-12, 0, -17.5],
    [12.5, 0, 17.5],
  ] as Array<[number, number, number]>) {
    B.spawn(x, y, z, -1);
  }

  // ------------------------------------------------------------------ objetivos
  B.domination('A', 0, 0, -13, 4);
  B.domination('B', 0, 0, 0, 3.5);
  B.domination('C', 0, 0, 13, 4);
  B.hardpoint('HP1', 0, 0, 0, 4);
  B.hardpoint('HP2', -17, 0, -9.5, 3.5);
  B.hardpoint('HP3', 19.5, 0, 9.5, 3.5);
  B.hardpoint('HP4', 8.1, 3.5, 0, 3);
  B.hardpoint('HP5', -17, 0, 9.5, 3.5);
  B.hardpoint('HP6', 19.5, 0, -9.5, 3.5);
  B.bombSite('A', -17, 0, 17.5, 3);
  B.bombSite('B', 13, 0, 15.5, 3);
  B.duelArea(-12.5, -12.5, 12.5, 12.5);

  return B.build({
    id: 'foundry',
    name: 'FOUNDRY',
    description:
      'Complejo metalúrgico al atardecer. Nave de fundición central con horno y entreplanta, parque de contenedores al oeste y línea de laminación con pasarelas al este. Combate cercano y rápido.',
    size: 'small',
    uiColor: '#ff7a2a',
    theme: {
      skyTop: '#27304d',
      skyHorizon: '#ff8c42',
      fogColor: '#9a5d43',
      fogDensity: 0.011,
      ambientColor: '#6b4c3b',
      ambientIntensity: 0.55,
      sunDir: { x: 0.72, y: -0.3, z: 0.62 },
      sunColor: '#ffb070',
      sunIntensity: 1.6,
      weather: 'embers',
      night: false,
      groundMaterial: 'yard',
    },
  });
}

export const MAP: MapDef = buildFoundry();
