import type { MapDef } from '../types/map';
import { MapBuilder, v, type MapView, type Opening } from './builder';
import { glow, mat, palette } from './materials';

/**
 * TERMINAL 09 — terminal ferroviaria de alta tecnología abandonada, bajo cubierta. Mapa PEQUEÑO
 * (53×61 m) con simetría puntual (giro de 180°). Se define la mitad sur (z ≤ 0) y, de lo que cruza
 * z = 0, solo la parte con x < 0; el giro genera el resto.
 *
 *  Sur → norte: vestíbulo S (equipo 0, 1.1 m) · andén S · vía 1 (0 m, tren T1) · andén isla central
 *  (1.1 m) · vía 2 (tren T2) · andén N · vestíbulo N (equipo 1).
 *  Laterales: pasillos de servicio cerrados (puertas escalonadas) y pasarelas superiores a 5.3 m.
 */

const MATERIALS = palette({
  platform: mat('#7a7f86', 'tiles', { tile: 1.2 }),
  platform_edge: mat('#d8b31c', 'hazard', { tile: 0.6 }),
  hall_floor: mat('#8a8f96', 'tiles', { tile: 2 }),
  ballast: mat('#3b3734', 'dirt', { tile: 2, surface: 'gravel' }),
  rail: mat('#9aa1a8', 'metal', { tile: 2 }),
  wall_inner: mat('#69747f', 'panel', { tile: 3, surface: 'concrete' }),
  wall_outer: mat('#525b64', 'concrete', { tile: 4 }),
  corridor_floor: mat('#5d6268', 'concrete', { tile: 2 }),
  roof_panel: mat('#343c44', 'panel', { tile: 4 }),
  pillar: mat('#c8ccd0', 'concrete', { tile: 2 }),
  train_body: mat('#d9dde2', 'panel', { tile: 2.5, surface: 'metal' }),
  train_stripe: mat('#13b5a0', 'plain', { roughness: 0.4, surface: 'metal' }),
  train_under: mat('#3d444b', 'metal', { tile: 2 }),
  train_floor: mat('#5b636c', 'plates', { tile: 1, surface: 'metal' }),
  train_roof: mat('#8e959c', 'metal', { tile: 2 }),
  train_window: glow('#7fe6ff', 0.6, '#0e2a33', 'glass'),
  seat: mat('#20526b', 'plain', { surface: 'wood' }),
  shop_wall: mat('#5f6a75', 'panel', { tile: 2, surface: 'concrete' }),
  counter: mat('#6b5640', 'wood', { tile: 1 }),
  kiosk: mat('#56616c', 'panel', { tile: 1 }),
  barrier: mat('#9aa1a8', 'metal', { tile: 1 }),
  screen_board: glow('#ffb020', 1.2, '#2a1a05', 'panel'),
  screen_cyan: glow('#36e0c8', 1.4, '#06302a', 'panel'),
  crossing: mat('#5b5246', 'wood', { tile: 1 }),
  bench: mat('#4a5058', 'metal', { tile: 1 }),
});

const DOOR = (from: number, to: number): Opening => ({ from, to, top: 2.4 });

function half(V: MapView) {
  // ============================================================ ESTRUCTURA
  V.rect(-27, -31, 27, -30.5, 0, 10, 'wall_outer', { tag: 'outer_wall' });
  V.rect(-27, -30.5, -26.5, 0, 0, 10, 'wall_outer', { tag: 'outer_wall' });
  V.rect(26.5, -30.5, 27, 0, 0, 10, 'wall_outer', { tag: 'outer_wall' });
  V.rect(-27, -31, 27, 0, 10, 10.5, 'roof_panel', { tag: 'roof' });
  for (const z of [-26, -16, -4]) V.deco(-22, z - 0.2, 22, z + 0.2, 9.75, 9.9, 'lamp_cool', 'lamp');

  // suelos: vestíbulo + andén S (1.1), vía 1 (0), isla (mitad oeste), pasillos de servicio
  V.rect(-23, -30.5, 23, -11, 0, 1.1, 'hall_floor', { tag: 'hall' });
  V.deco(-23, -11.4, 23, -11, 1.1, 1.12, 'platform_edge');
  V.rect(-23, -11, 23, -6.5, -0.5, 0, 'ballast', { tag: 'track' });
  V.deco(-23, -9.95, 23, -9.8, 0, 0.15, 'rail');
  V.deco(-23, -7.7, 23, -7.55, 0, 0.15, 'rail');
  V.rect(-23, -6.5, 0, 6.5, 0, 1.1, 'platform', { tag: 'island' });
  V.deco(-23, -6.5, 0, -6.1, 1.1, 1.12, 'platform_edge');
  V.deco(-23, 6.1, 0, 6.5, 1.1, 1.12, 'platform_edge');
  V.rect(-26.5, -30.5, -23, 0, 0, 1.1, 'corridor_floor', { tag: 'corridor' });
  V.rect(23, -30.5, 26.5, 0, 0, 1.1, 'corridor_floor', { tag: 'corridor' });

  // muros interiores pasillo/estación (puertas: vestíbulo, andén, isla)
  V.wallWithOpenings(-23.15, -30.5, -23.15, 1, 0, 10, 0.3, 'wall_inner', [
    { from: -26, to: -24.5, bottom: 1.1, top: 3.5 },
    { from: -15, to: -13.5, bottom: 1.1, top: 3.5 },
    { from: -1, to: 1, bottom: 1.1, top: 3.5 },
  ]);
  V.wallWithOpenings(23.15, -30.5, 23.15, -1, 0, 10, 0.3, 'wall_inner', [
    { from: -22, to: -20.5, bottom: 1.1, top: 3.5 },
    { from: -15.5, to: -14, bottom: 1.1, top: 3.5 },
  ]);
  // tabiques del pasillo con puertas alternadas (rompen la visual de 60 m)
  V.wallWithOpenings(-26.5, -20, -23.3, -20, 1.1, 3.4, 0.3, 'wall_inner', [DOOR(-26.3, -25.1)]);
  V.wallWithOpenings(-26.5, -8, -23.3, -8, 1.1, 3.4, 0.3, 'wall_inner', [DOOR(-24.7, -23.5)]);
  V.wallWithOpenings(23.3, -22, 26.5, -22, 1.1, 3.4, 0.3, 'wall_inner', [DOOR(23.5, 24.7)]);
  V.wallWithOpenings(23.3, -6, 26.5, -6, 1.1, 3.4, 0.3, 'wall_inner', [DOOR(25.1, 26.3)]);
  V.deco(-26.5, -30.5, -23.3, 0, 4.4, 4.5, 'roof_panel');
  V.deco(23.3, -30.5, 26.5, 0, 4.4, 4.5, 'roof_panel');
  for (const z of [-27, -14, -3]) {
    V.lamp(-24.9, 4.35, z, 'lamp_amber', 0.3, 0.8, 0.06);
    V.lamp(24.9, 4.35, z - 2, 'lamp_amber', 0.3, 0.8, 0.06);
  }
  V.rect(-26.3, -12, -25.5, -10, 1.1, 2.8, 'kiosk', { tag: 'electrical_cabinet' });
  V.rect(25.5, -27, 26.3, -24.5, 1.1, 2.0, 'crate_mil', { tag: 'cover_low' });

  // ============================================================ VESTÍBULO SUR (equipo 0)
  V.room({
    x0: -17,
    z0: -30.5,
    x1: -9,
    z1: -25,
    y0: 1.1,
    height: 3.4,
    thickness: 0.25,
    wall: 'shop_wall',
    roof: 'roof_panel',
    openings: {
      n: [
        { from: -16.5, to: -13, bottom: 0.6, top: 2.6, glass: 'glass' },
        { from: -12.5, to: -11, top: 2.3 },
      ],
    },
  });
  V.rect(-16.5, -29.5, -13, -28.8, 1.1, 2.1, 'counter', { tag: 'counter' });
  V.room({
    x0: 8,
    z0: -30.5,
    x1: 16,
    z1: -25,
    y0: 1.1,
    height: 3.4,
    thickness: 0.25,
    wall: 'shop_wall',
    roof: 'roof_panel',
    openings: {
      n: [
        { from: 9, to: 11.5, bottom: 1.0, top: 2.2, glass: 'glass' },
        { from: 12.5, to: 15, bottom: 1.0, top: 2.2, glass: 'glass' },
      ],
      w: [{ from: -27.5, to: -26.3, top: 2.3 }],
    },
  });
  V.rect(8.5, -26.2, 15.5, -25.6, 1.1, 2.1, 'counter', { tag: 'counter' });
  // tornos (bajos) y máquinas expendedoras
  V.rect(-12, -19.2, -3, -18.8, 1.1, 2.1, 'barrier', { tag: 'turnstiles' });
  V.rect(3, -19.2, 12, -18.8, 1.1, 2.1, 'barrier', { tag: 'turnstiles' });
  V.rect(-1.2, -24, 1.2, -23.2, 1.1, 3.0, 'kiosk', { tag: 'vending' });
  V.rect(-6, -15.5, -3.5, -14.9, 1.1, 1.6, 'bench', { tag: 'bench' });
  V.rect(9, -15.5, 11.5, -14.9, 1.1, 1.6, 'bench', { tag: 'bench' });
  V.deco(-6, -30.45, 6, -30.4, 4, 6, 'screen_board', 'departures');

  // ============================================================ TREN T1 (vía 1)
  const zc = -8.75;
  const z0 = zc - 2.2;
  const z1 = zc + 2.2;
  // coche A: atravesable (puertas laterales y pasillo de intercomunicación)
  V.rect(-21, z0, -8, z1, 0, 0.9, 'train_under', { tag: 'train_car' });
  V.rect(-21, z0, -8, z1, 0.9, 1.1, 'train_floor', { tag: 'train_car' });
  const side: Opening[] = [
    { from: -19.2, to: -17.6, top: 2.1 },
    { from: -11.4, to: -9.8, top: 2.1 },
  ];
  V.wallWithOpenings(-21, z0 + 0.05, -8, z0 + 0.05, 1.1, 2.4, 0.1, 'train_body', side);
  V.wallWithOpenings(-21, z1 - 0.05, -8, z1 - 0.05, 1.1, 2.4, 0.1, 'train_body', side);
  V.wallWithOpenings(-20.95, z0 + 0.1, -20.95, z1 - 0.1, 1.1, 2.4, 0.1, 'train_body', [{ from: zc - 0.6, to: zc + 0.6, top: 2.1 }]);
  V.wallWithOpenings(-8.05, z0 + 0.1, -8.05, z1 - 0.1, 1.1, 2.4, 0.1, 'train_body', [{ from: zc - 0.6, to: zc + 0.6, top: 2.1 }]);
  V.rect(-21, z0, -8, z1, 3.5, 3.75, 'train_roof', { tag: 'train_car' });
  V.deco(-17.2, z0 - 0.03, -11.8, z0, 2.0, 2.9, 'train_window');
  V.deco(-17.2, z1, -11.8, z1 + 0.03, 2.0, 2.9, 'train_window');
  V.rect(-16.8, z0 + 0.1, -12.2, z0 + 0.65, 1.1, 1.55, 'seat', { tag: 'seat' });
  V.rect(-16.8, z1 - 0.65, -12.2, z1 - 0.1, 1.1, 1.55, 'seat', { tag: 'seat' });
  V.deco(-20.5, zc - 0.15, -8.5, zc + 0.15, 3.42, 3.48, 'lamp_cool', 'lamp');
  V.deco(-21, z0 - 0.02, -8, z0, 1.2, 1.4, 'train_stripe');
  V.deco(-21, z1, -8, z1 + 0.02, 1.2, 1.4, 'train_stripe');
  // coche B: cerrado (cobertura alta) con morro
  V.rect(-6.8, z0, 6.2, z1, 0, 3.75, 'train_body', { tag: 'train_car' });
  V.deco(-6.5, z0 - 0.03, 5.9, z0, 2.0, 2.8, 'train_window');
  V.deco(-6.5, z1, 5.9, z1 + 0.03, 2.0, 2.8, 'train_window');
  V.deco(-6.8, z0 - 0.02, 6.2, z0, 1.2, 1.4, 'train_stripe');
  V.deco(-6.8, z1, 6.2, z1 + 0.02, 1.2, 1.4, 'train_stripe');
  V.rect(6.2, z0 + 0.4, 7.8, z1 - 0.4, 0, 2.6, 'train_body', { tag: 'train_nose' });
  V.deco(7.8, zc - 1.2, 7.85, zc + 1.2, 1.8, 2.4, 'train_window');
  // paso de vía (tablones al nivel del andén) y topera
  V.rect(16, -11, 19, -6.5, 0, 1.1, 'crossing', { tag: 'track_crossing' });
  V.rect(-23, -9.75, -22.4, -7.75, 0, 1.2, 'hazard', { tag: 'buffer_stop' });

  // ============================================================ ANDÉN ISLA (mitad oeste)
  V.rect(-10, -1.5, -8, 1.5, 1.1, 3.3, 'kiosk', { tag: 'info_kiosk' });
  V.deco(-10.05, -1.2, -10, 1.2, 2.2, 3.1, 'screen_cyan');
  for (const [x, z] of [
    [-12.5, -4.2],
    [-12.5, 4.2],
    [-2.5, -2.5],
    [-2.5, 2.5],
  ] as Array<[number, number]>) {
    V.pillar(x, z, 0.8, 1.1, 8.9, 'pillar');
  }
  V.rect(-19, -4.6, -16.6, -4, 1.1, 1.6, 'bench', { tag: 'bench' });
  V.rect(-19, 4, -16.6, 4.6, 1.1, 1.6, 'bench', { tag: 'bench' });
  V.rect(-7, -0.5, -5.8, 0.5, 1.1, 2.1, 'crate_mil', { tag: 'cover_low' });

  // ============================================================ PASARELA OESTE (5.3 m)
  V.platform(-23, -17, -20, 17, 5.3, 'grate', {
    thickness: 0.3,
    rails: { e: [[-1, 1]], s: [[-22.5, -20.5]], n: [[-22.5, -20.5]] },
    tag: 'walkway',
  });
  V.stairs(v(-21.5, 1.1, -21.9), '+z', 2, 4.2, 0.35, 'train_floor');
  V.stairs(v(-21.5, 1.1, 21.9), '-z', 2, 4.2, 0.35, 'train_floor');
  V.stairs(v(-15.1, 1.1, 0), '-x', 2, 4.2, 0.35, 'train_floor');
  V.rect(-23, -9.5, -21.8, -8.5, 5.3, 6.3, 'kiosk', { tag: 'cover_low' });
  V.rect(-23, 8.5, -21.8, 9.5, 5.3, 6.3, 'kiosk', { tag: 'cover_low' });

  // ============================================================ PROPS
  V.sign(0, 6.5, -30.4, 'TERMINAL 09', 0, '#36e0c8', v(3, 1.5, 1));
  V.sign(-21.5, 4.6, -11.2, 'VÍA 1', Math.PI, '#ffb020');
  V.sign(-9, 3.6, -1.55, 'ANDÉN CENTRAL', Math.PI, '#36e0c8');
  V.sign(-13, 3.8, -24.9, 'CAFÉ ORBITAL', 0, '#ff7a2a');
  V.sign(12, 3.8, -24.9, 'BILLETES', 0, '#e8e8e8');
  V.sign(-24.9, 3.0, -20.2, 'SERVICIO', Math.PI, '#ffb020');
  V.sign(-14.5, 3.3, z0 - 0.1, 'T09 · COCHE 4', Math.PI, '#13b5a0');
  V.prop('light_strip', -21.5, 5.35, 0, { scale: v(1, 1, 34), color: '#ffb020' });
  V.prop('cable', -10, 9.5, -8.75, { scale: v(1, 1, 26) });
  V.prop('vent', 20, 10, -20);

  // ============================================================ LUCES (5 por mitad → 10)
  V.light(-10, 8, -20, '#d8eeff', 1.1, 22);
  V.light(-14.5, 3.2, -8.75, '#b8f4ff', 0.9, 9);
  V.light(-6, 7.5, 0, '#d8eeff', 1.0, 18);
  V.light(-24.9, 3.8, -14, '#ffb020', 1.0, 12, true);
  V.light(-21.5, 7.5, -12, '#ffb020', 0.8, 12);

  // ============================================================ APARICIONES
  for (const [x, z] of [
    [-20, -27.5],
    [-6, -28],
    [0, -26.5],
    [6, -28.5],
    [-13, -22.5],
    [5, -21.5],
    [18, -27],
    [12, -22.5],
    [-2.5, -29.5],
  ] as Array<[number, number]>) {
    V.spawn(x, 1.1, z, 0);
  }
  for (const [x, y, z] of [
    [-24.9, 1.1, -25],
    [-14.5, 1.1, zc],
    [-12, 1.1, -1.8],
    [-21.5, 5.3, -12],
    [2, 1.1, -14],
    [16, 1.1, -14],
    [24.9, 1.1, -12],
    [-6.5, 1.1, -4.5],
  ] as Array<[number, number, number]>) {
    V.spawn(x, y, z, -1);
  }
}

function buildTerminal(): MapDef {
  const B = new MapBuilder({ bounds: { min: v(-27, -6, -31), max: v(27, 14, 31) }, materials: MATERIALS });
  half(B.view('id'));
  half(B.view('rot180', true));
  B.boundary();

  B.domination('A', 0, 1.1, -14.5, 4);
  B.domination('B', 0, 1.1, 0, 4);
  B.domination('C', 0, 1.1, 14.5, 4);
  B.hardpoint('HP1', 0, 1.1, 0, 4);
  B.hardpoint('HP2', -14.5, 1.1, -8.75, 3);
  B.hardpoint('HP3', 21.5, 5.3, 0, 3);
  B.hardpoint('HP4', 14.5, 1.1, 8.75, 3);
  B.hardpoint('HP5', -21.5, 5.3, 0, 3);
  B.hardpoint('HP6', -24.9, 1.1, -14, 2.5);
  B.bombSite('A', -15, 1.1, 14, 3);
  B.bombSite('B', 15, 1.1, 22, 3);
  B.duelArea(-16, -12.5, 16, 12.5);

  return B.build({
    id: 'terminal09',
    name: 'TERMINAL 09',
    description:
      'Terminal ferroviaria de alta tecnología abandonada. Trenes detenidos entre andenes, pasillos de servicio y pasarelas superiores bajo una cubierta de acero. Combate muy rápido.',
    size: 'small',
    uiColor: '#36e0c8',
    theme: {
      skyTop: '#070b10',
      skyHorizon: '#18222c',
      fogColor: '#1a2228',
      fogDensity: 0.012,
      ambientColor: '#3a4a55',
      ambientIntensity: 0.55,
      sunDir: { x: 0.2, y: -0.9, z: 0.3 },
      sunColor: '#9fb6c8',
      sunIntensity: 0.25,
      weather: 'none',
      night: true,
      groundMaterial: 'hall_floor',
    },
  });
}

export const MAP: MapDef = buildTerminal();
