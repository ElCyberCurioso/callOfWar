import type { MapDef } from '../types/map';
import { MapBuilder, stairsInfo, v, type MapView } from './builder';
import { glow, mat, palette } from './materials';

/**
 * SKYLINE — azoteas de una ciudad del futuro cercano en la hora azul. Mapa MEDIANO (72×72 m)
 * con simetría puntual (giro de 180°): se construye la mitad oeste (x ≤ 0) y se rota.
 *
 *  Fila sur  (equipo 0): azotea SO (3 m) · terraza central (0 m) · torre SE (terraza 3 m + 6 m)
 *  Calle sur (vacío, 6 m) cruzada por 3 puentes: oeste (3 m), centro (0 m), este (3 m)
 *  Fila media: oficinas O (interior 0 m + azotea 3 m) · plaza central (0 m) · oficinas E
 *  Calle norte y fila norte (equipo 1) = giro de la sur.
 *  Caer por debajo de y = -8 es muerte (las calles están ~40 m más abajo).
 */

const MATERIALS = palette({
  roof_conc: mat('#6d7279', 'concrete', { tile: 4 }),
  roof_tile: mat('#5a6068', 'tiles', { tile: 1.5 }),
  plaza_tile: mat('#7c8189', 'tiles', { tile: 2 }),
  facade_a: mat('#27303d', 'panel', { tile: 3.5, surface: 'concrete' }),
  facade_b: mat('#323845', 'panel', { tile: 3.5, surface: 'concrete' }),
  parapet: mat('#868b92', 'concrete', { tile: 2 }),
  office_ext: mat('#c9ccd0', 'panel', { tile: 2, surface: 'concrete' }),
  office_wall: mat('#d9d6cf', 'plain', { surface: 'concrete' }),
  carpet: mat('#34445a', 'plain', { roughness: 0.95, surface: 'tile' }),
  desk: mat('#6b5640', 'wood', { tile: 1 }),
  cabinet: mat('#5d646d', 'metal', { tile: 1 }),
  glass_tint: mat('#6fb7e0', 'glass', { alpha: 0.32, roughness: 0.05, metallic: 0.2 }),
  hvac: mat('#8b9197', 'metal', { tile: 1.5 }),
  bridge_deck: mat('#4a5058', 'grate', { tile: 1.2 }),
  truss: mat('#2f343b', 'metal', { tile: 2 }),
  tank_wood: mat('#6b4a30', 'wood', { tile: 1 }),
  kiosk: mat('#2a2f38', 'panel', { tile: 1.5 }),
  totem: mat('#1d2129', 'metal', { tile: 1 }),
  planter: mat('#5b5246', 'concrete', { tile: 1 }),
  solar: mat('#1f3c66', 'glass', { alpha: 0.95, roughness: 0.15, metallic: 0.6, surface: 'metal' }),
  helipad: mat('#3a3d42', 'asphalt', { tile: 4 }),
  helipad_mark: mat('#e8e8e8', 'plain'),
  neon_blue: glow('#2fa8ff', 2.6),
  neon_pink: glow('#ff3fa8', 2.6),
  billboard: glow('#ff5ab8', 1.6, '#401030', 'panel'),
  // 24 vanos de 2 m y 12 plantas de 4 m por repetición: las torres del decorado miden un número par de metros
  windows_lit: { ...glow('#ffc27a', 1.3, '#454046', 'windows', 48), roughness: 0.9 },
  windows_cool: { ...glow('#a9d4ff', 1.05, '#37414f', 'windows', 48), roughness: 0.9 },
  street: mat('#15171b', 'asphalt', { tile: 8 }),
  car_lights: glow('#ffb35a', 2.5),
  backdrop: mat('#1c222c', 'panel', { tile: 6, surface: 'concrete' }),
});

const ROOF_T = 0.4;

/** Bloque de edificio: fachada desde el fondo hasta el forjado y losa de azotea con cara superior en `top`. */
function block(V: MapView, x0: number, z0: number, x1: number, z1: number, top: number, roof: string, facade: string) {
  V.rect(x0, z0, x1, z1, -40, top - ROOF_T, facade, { tag: 'building' });
  V.rect(x0, z0, x1, z1, top - ROOF_T, top, roof, { tag: 'rooftop' });
}

/** Pretil (cobertura baja de 1.05 m) a lo largo de un borde, con huecos. */
function parapet(V: MapView, x1: number, z1: number, x2: number, z2: number, top: number, gaps: Array<[number, number]> = []) {
  V.wallWithOpenings(x1, z1, x2, z2, top, 1.05, 0.3, 'parapet', gaps.map(([a, b]) => ({ from: a, to: b, top: 2 })));
}

function half(V: MapView) {
  const st3 = stairsInfo(3); // 10 escalones de 0.30 m, 3.5 m de huella

  // ============================================================ FILA SUR (equipo 0)
  // --- Azotea SO (3 m): depósito de agua (hito), climatización, lucernario.
  block(V, -36, -36, -12, -16, 3, 'roof_conc', 'facade_a');
  parapet(V, -35.85, -36, -35.85, -16, 3);
  parapet(V, -36, -35.85, -12, -35.85, 3);
  parapet(V, -36, -16.15, -12, -16.15, 3, [[-27, -24]]);
  parapet(V, -12.15, -35.7, -12.15, -16.3, 3, [
    [-21, -19.4],
    [-34.6, -33],
  ]);
  for (const [x, z] of [
    [-31, -31],
    [-28, -31],
    [-31, -28],
    [-28, -28],
  ] as Array<[number, number]>) {
    V.pillar(x, z, 0.35, 3, 3.5, 'truss');
  }
  V.rect(-31.6, -31.6, -27.4, -27.4, 6.5, 10, 'tank_wood', { tag: 'water_tower' });
  V.deco(-31.8, -31.8, -27.2, -27.2, 10, 10.6, 'truss');
  V.rect(-22, -33, -19, -30, 3, 4.6, 'hvac', { tag: 'hvac' });
  V.rect(-33, -22, -30, -19, 3, 3.8, 'glass_tint', { blocksBullets: false, blocksSight: false, tag: 'skylight' });
  V.crate(-16, -24, 1.1, 3, 'cabinet');
  V.rect(-24, -26, -22.8, -21, 3, 4.0, 'solar', { tag: 'solar' });

  // --- Terraza central sur (0 m): zona de aparición del equipo 0.
  block(V, -12, -36, 0, -16, 0, 'roof_tile', 'facade_b');
  parapet(V, -12, -35.85, 0, -35.85, 0);
  parapet(V, -12, -16.15, 0, -16.15, 0, [[-4, -1]]);
  V.stairs(v(-12 + st3.run, 0, -20.2), '-x', 1.6, 3, 0.35, 'parapet');
  V.stairs(v(-12 + st3.run, 0, -33.8), '-x', 1.6, 3, 0.35, 'parapet');
  V.room({
    x0: -7,
    z0: -30,
    x1: -2,
    z1: -26,
    y0: 0,
    height: 3,
    thickness: 0.25,
    wall: 'office_ext',
    roof: 'roof_conc',
    openings: { e: [{ from: -28.7, to: -27.3, top: 2.3 }], w: [{ from: -28.7, to: -27.3, top: 2.3 }] },
  });
  // núcleo de ascensores centrado (mitad oeste; la otra mitad la aporta el giro de la terraza norte)
  V.rect(-1.5, -29, 0, -27, 0, 4, 'kiosk', { tag: 'lift_core' });
  V.deco(-1.55, -29.05, 0, -26.95, 3.6, 3.75, 'neon_blue', 'neon');
  V.rect(-11, -28, -9, -25, 0, 1.8, 'hvac', { tag: 'hvac' });
  V.rect(-4, -22, -1, -21.2, 0, 0.9, 'planter', { tag: 'cover_low' });
  V.lamp(-4.5, 3.1, -26, 'neon_blue', 3, 0.1, 0.25);

  // ============================================================ FILA NORTE (equipo 1) — mitad oeste
  // --- Torre NO: terraza (3 m) + azotea (6 m) con valla publicitaria (hito).
  block(V, -36, 16, -12, 22, 3, 'roof_conc', 'facade_a');
  block(V, -36, 22, -12, 36, 6, 'helipad', 'facade_a');
  parapet(V, -35.85, 16.3, -35.85, 22, 3);
  parapet(V, -36, 16.15, -12, 16.15, 3, [[-27, -24]]);
  parapet(V, -12.15, 16.3, -12.15, 22, 3, [[18.2, 19.8]]);
  V.stairs(v(-20, 3, 22 - st3.run), '+z', 1.8, 3, 0.35, 'parapet');
  V.stairs(v(-31, 3, 22 - st3.run), '+z', 1.8, 3, 0.35, 'parapet');
  parapet(V, -35.85, 22, -35.85, 36, 6);
  parapet(V, -36, 35.85, -12, 35.85, 6);
  parapet(V, -12.15, 22, -12.15, 35.7, 6);
  parapet(V, -35.7, 22.15, -12.3, 22.15, 6, [
    [-20.9, -19.1],
    [-31.9, -30.1],
  ]);
  V.deco(-27, 27, -21, 31, 6, 6.03, 'helipad_mark');
  V.rect(-30, 34.2, -18, 34.6, 6, 13, 'truss', { tag: 'billboard' });
  V.deco(-29.8, 34.0, -18.2, 34.2, 8, 12.8, 'billboard', 'billboard_screen');
  V.rect(-16, 25, -14, 28, 6, 7.8, 'hvac', { tag: 'hvac' });
  V.rect(-34, 26, -32.8, 30, 6, 7.0, 'cabinet', { tag: 'cover_low' });
  V.crate(-22.5, 17.5, 1.1, 3, 'cabinet');

  // --- Terraza central norte (0 m) — mitad oeste: invernadero de cristal.
  block(V, -12, 16, 0, 36, 0, 'roof_tile', 'facade_b');
  parapet(V, -12, 35.85, 0, 35.85, 0);
  parapet(V, -12, 16.15, 0, 16.15, 0);
  V.stairs(v(-12 + st3.run, 0, 19), '-x', 1.6, 3, 0.35, 'parapet');
  V.glassWall(-9, 27, -4, 27, 0, 2.6, 'glass_tint', [[-7.2, -5.8]]);
  V.glassWall(-9, 32, -4, 32, 0, 2.6, 'glass_tint');
  V.glassWall(-9, 27, -9, 32, 0, 2.6, 'glass_tint');
  V.glassWall(-4, 27, -4, 32, 0, 2.6, 'glass_tint', [[28.8, 30.2]]);
  V.deco(-9, 27, -4, 32, 2.6, 2.65, 'glass_tint');
  V.rect(-8.4, 30.4, -4.6, 31.4, 0, 0.9, 'planter', { tag: 'cover_low' });
  V.rect(-10.5, 22.5, -8.5, 24.5, 0, 1.8, 'hvac', { tag: 'hvac' });
  V.rect(-1.5, 27, 0, 29, 0, 4, 'kiosk', { tag: 'lift_core' });
  V.deco(-1.55, 26.95, 0, 29.05, 3.6, 3.75, 'neon_pink', 'neon');

  // ============================================================ FILA MEDIA — oficinas oeste
  V.rect(-36, -10, -14, 10, -40, -0.4, 'facade_a', { tag: 'building' });
  V.rect(-36, -10, -14, 10, -0.4, 0, 'carpet', { tag: 'floor' });
  const win = (a: number, b: number) => ({ from: a, to: b, bottom: 0.9, top: 2.4, glass: 'glass_tint' });
  V.room({
    x0: -36,
    z0: -10,
    x1: -14,
    z1: 10,
    y0: 0,
    height: 2.7,
    thickness: 0.3,
    wall: 'office_ext',
    openings: {
      s: [win(-34, -29), win(-27, -22), win(-20, -15)],
      n: [win(-34, -29), win(-27, -22), win(-20, -15)],
      e: [{ from: 1, to: 4, top: 2.4 }, win(-8.5, -1.5), win(5.5, 8.5)],
    },
  });
  // forjado de azotea (3 m) con hueco de escalera
  V.ground(-36, -10, -14, 10, 'roof_conc', [{ x0: -34, z0: 8.0, x1: -30.4, z1: 9.7 }], 3, 0.3, { tag: 'office_roof' });
  V.stairs(v(-34, 0, 8.9), '+x', 1.6, 3, 0.35, 'cabinet');
  V.railing(-34, 7.96, -30.4, 7.96, 3);
  // tabiques: muro macizo en x=-28 y mamparas de cristal en el pasillo (z∈[1,4])
  V.wallWithOpenings(-28, -9.7, -28, 9.7, 0, 2.7, 0.15, 'office_wall', [
    { from: -6.2, to: -4.6, top: 2.3 },
    { from: 1, to: 4, top: 2.3 },
  ]);
  V.glassWall(-27.9, 1, -14.3, 1, 0, 2.7, 'glass', [[-21.6, -20]]);
  V.glassWall(-27.9, 4, -14.3, 4, 0, 2.7, 'glass', [[-24.6, -23]]);
  // planta abierta (sur): mesas (bajas) y archivadores
  V.rect(-26, -8, -23.6, -6.4, 0, 0.75, 'desk', { tag: 'desk' });
  V.rect(-20, -8, -17.6, -6.4, 0, 0.75, 'desk', { tag: 'desk' });
  V.rect(-26, -3.6, -23.6, -2, 0, 0.75, 'desk', { tag: 'desk' });
  V.rect(-20, -3.6, -17.6, -2, 0, 0.75, 'desk', { tag: 'desk' });
  V.rect(-15.2, -9.6, -14.4, -7.4, 0, 1.4, 'cabinet', { tag: 'cabinet' });
  V.rect(-27.8, -1.2, -26.4, -0.4, 0, 1.4, 'cabinet', { tag: 'cabinet' });
  // sala de reuniones (norte)
  V.rect(-24, 6, -18.5, 7.6, 0, 0.75, 'desk', { tag: 'table' });
  // office: zona de descanso al oeste
  V.rect(-35.7, -9.6, -35, -5, 0, 0.95, 'desk', { tag: 'counter' });
  V.rect(-29.6, -9.6, -28.3, -8.8, 0, 1.9, 'kiosk', { tag: 'vending' });
  for (const [x, z] of [
    [-24, -5],
    [-18, -5],
    [-21, 2.5],
    [-21, 7],
    [-32, -3],
  ] as Array<[number, number]>) {
    V.lamp(x, 2.65, z, 'lamp_cool', 1.4, 0.3, 0.06);
  }
  // azotea de oficinas (3 m): pretiles, climatización, antena
  parapet(V, -36, -9.85, -14, -9.85, 3, [[-27, -24]]);
  parapet(V, -36, 9.85, -14, 9.85, 3, [[-27, -24]]);
  parapet(V, -14.15, -9.7, -14.15, 9.7, 3);
  parapet(V, -35.85, -9.7, -35.85, 9.7, 3);
  V.rect(-22, -6, -19, -3, 3, 4.8, 'hvac', { tag: 'hvac' });
  V.rect(-30, 1.5, -28.8, 5.5, 3, 4.0, 'solar', { tag: 'solar' });

  // ============================================================ PUENTES
  const bridge = (x0: number, z0: number, x1: number, z1: number, top: number, alongZ: boolean) => {
    V.platform(x0, z0, x1, z1, top, 'bridge_deck', { thickness: 0.4, rails: alongZ ? { e: true, w: true } : { n: true, s: true }, tag: 'bridge' });
    if (alongZ) {
      V.deco(x0 + 0.2, z0, x0 + 0.5, z1, top - 1.4, top - 0.4, 'truss');
      V.deco(x1 - 0.5, z0, x1 - 0.2, z1, top - 1.4, top - 0.4, 'truss');
    } else {
      V.deco(x0, z0 + 0.2, x1, z0 + 0.5, top - 1.4, top - 0.4, 'truss');
      V.deco(x0, z1 - 0.5, x1, z1 - 0.2, top - 1.4, top - 0.4, 'truss');
    }
  };
  bridge(-27, -16, -24, -10, 3, true); // SO → azotea de oficinas
  bridge(-27, 10, -24, 16, 3, true); // azotea de oficinas → terraza NO
  bridge(-14, 1, -10, 4, 0, false); // oficinas → plaza central
  bridge(-4, -16, -1, -10, 0, true); // terraza sur → plaza central

  // ============================================================ PLAZA CENTRAL (mitad oeste)
  block(V, -10, -10, 0, 10, 0, 'plaza_tile', 'facade_b');
  parapet(V, -9.85, -9.7, -9.85, 9.7, 0, [[1, 4]]);
  parapet(V, -10, -9.85, 0, -9.85, 0, [[-4, -1]]);
  parapet(V, -10, 9.85, 0, 9.85, 0);
  V.rect(-6, -5, -1, -3, 0, 2.6, 'kiosk', { tag: 'kiosk' });
  V.deco(-6.05, -5.05, -0.95, -2.95, 2.3, 2.45, 'neon_blue', 'neon');
  V.rect(-7.5, 1, -6, 4.5, 0, 4, 'totem', { tag: 'totem' });
  V.deco(-7.55, 2.2, -7.5, 3.3, 0.5, 3.8, 'neon_pink', 'neon');
  V.rect(-9.2, -9.2, -6.6, -7, 0, 1.8, 'hvac', { tag: 'hvac' });
  V.rect(-4.5, 6, -1, 7, 0, 0.9, 'planter', { tag: 'cover_low' });

  // ============================================================ DECORADO (fuera de juego)
  V.deco(-36, -16, 0, -10, -41, -40, 'street');
  V.deco(-14, -10, -10, 10, -41, -40, 'street');
  V.deco(-30, -14, -29, -12, -39.8, -39.4, 'car_lights');
  V.deco(-8, -15, -7, -13, -39.8, -39.4, 'car_lights');
  V.deco(-12.5, 3, -11.5, 5, -39.8, -39.4, 'car_lights');
  for (const [x0, z0, x1, z1, h, m] of [
    [-62, -44, -46, -30, 48, 'windows_lit'],
    [-58, -20, -44, -6, 30, 'windows_cool'],
    [-64, 4, -48, 18, 56, 'windows_cool'],
    [-56, 26, -42, 42, 38, 'windows_lit'],
    [-30, 42, -14, 58, 44, 'windows_cool'],
    [-10, 46, 4, 60, 64, 'windows_lit'],
    [-48, 46, -36, 58, 24, 'backdrop'],
    [-76, -10, -66, 10, 70, 'windows_lit'],
  ] as Array<[number, number, number, number, number, string]>) {
    V.deco(x0, z0, x1, z1, -40, h, m, 'backdrop');
  }

  // ============================================================ PROPS
  V.sign(-29.5, 8.5, -29.5, 'AGUA · TORRE 3', Math.PI / 4, '#9fd0ff');
  V.sign(-24, 11, 34.0, 'NEXUS', Math.PI, '#ff5ab8', v(4, 2, 1));
  V.sign(-14.1, 2.2, 5, 'ARKON · PLANTA 41', -Math.PI / 2, '#d8dadc');
  V.sign(-2.1, 2.8, -28, 'ACCESO AZOTEA', Math.PI / 2, '#2fa8ff');
  V.sign(-25.5, 4.3, -16.2, 'PASARELA O-1', Math.PI, '#e8e8e8');
  V.sign(-6.75, 4.3, 2.75, 'PLAZA NEXUS', -Math.PI / 2, '#ff3fa8');
  V.prop('antenna', -15, 3, -34, { scale: v(1, 1.5, 1) });
  V.prop('satellite_dish', -32, 3, 6, { rotY: Math.PI / 4, scale: v(0.4, 0.4, 0.4) });
  V.prop('vent', -18, 3, -28);
  V.prop('light_strip', -2.5, 0.05, -13, { scale: v(1, 1, 6), color: '#2fa8ff' });
  V.prop('lamp', -11, 0, -18, { color: '#cfe6ff' });
  V.prop('lamp', -1, 0, 18, { color: '#cfe6ff' });
  V.prop('cable', -25.5, 9, 0, { scale: v(1, 1, 20) });

  // ============================================================ LUCES (5 por mitad → 10)
  V.light(-5, 4, 0, '#3fa8ff', 1.4, 14);
  V.light(-24, 2.4, -4, '#dfefff', 1.1, 14);
  V.light(-6, 4, -24, '#ffd9a0', 1.0, 16);
  V.light(-24, 9, 33, '#ff3fa8', 1.5, 20, true);
  V.light(-29.5, 5, -29.5, '#9fd0ff', 0.8, 12);

  // ============================================================ APARICIONES
  // equipo 0: terraza sur y azotea SO
  for (const [x, y, z] of [
    [-5, 0, -33],
    [-9.5, 0, -23.5],
    [-4.5, 0, -24],
    [-1.5, 0, -32],
    [-17, 3, -20],
    [-25, 3, -24],
  ] as Array<[number, number, number]>) {
    V.spawn(x, y, z, 0);
  }
  // equipo 1: terraza norte y torre NO
  for (const [x, y, z] of [
    [-2, 0, 20],
    [-10, 0, 25.5],
    [-2, 0, 33],
    [-10.5, 0, 33],
    [-29, 6, 29],
    [-17, 6, 31],
  ] as Array<[number, number, number]>) {
    V.spawn(x, y, z, 1);
  }
  // FFA
  for (const [x, y, z] of [
    [-24, 0, -4.8],
    [-18, 0, 2.5],
    [-31, 3, -4],
    [-6.5, 0, -1.5],
    [-8, 0, 7.5],
    [-16, 3, -33],
    [-25.5, 3, 19.5],
    [-32.5, 0, -6],
  ] as Array<[number, number, number]>) {
    V.spawn(x, y, z, -1);
  }
}

function buildSkyline(): MapDef {
  const B = new MapBuilder({ bounds: { min: v(-36, -8, -36), max: v(36, 30, 36) }, materials: MATERIALS });
  half(B.view('id'));
  half(B.view('rot180', true));
  B.boundary();

  B.domination('A', 0, 0, -24.5, 4);
  B.domination('B', 0, 0, 0, 4);
  B.domination('C', 0, 0, 24.5, 4);
  B.hardpoint('HP1', 0, 0, 0, 4);
  B.hardpoint('HP2', -22, 0, -5, 4);
  B.hardpoint('HP3', 22, 0, 5, 4);
  B.hardpoint('HP4', 24, 3, -19.5, 3.5);
  B.hardpoint('HP5', -24, 3, 19.5, 3.5);
  B.bombSite('A', -22.5, 6, 28.5, 3);
  B.bombSite('B', 6, 0, 24.5, 3);
  B.duelArea(-12.5, -12.5, 12.5, 12.5);

  return B.build({
    id: 'skyline',
    name: 'SKYLINE',
    description:
      'Azoteas de una ciudad del futuro cercano en la hora azul. Puentes entre edificios, oficinas acristaladas y torres a varias alturas. Caer a la calle es mortal.',
    size: 'medium',
    uiColor: '#4fa3ff',
    theme: {
      skyTop: '#0e1630',
      skyHorizon: '#4a6fb0',
      fogColor: '#30406a',
      fogDensity: 0.008,
      ambientColor: '#46557a',
      ambientIntensity: 0.6,
      sunDir: { x: -0.55, y: -0.25, z: 0.8 },
      sunColor: '#9fb6ff',
      sunIntensity: 0.6,
      weather: 'none',
      night: true,
      groundMaterial: 'roof_tile',
    },
  });
}

export const MAP: MapDef = buildSkyline();
