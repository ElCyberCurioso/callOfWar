# shared/src/maps

Mapas de ZERO FRONT como datos declarativos (`MapDef`, contrato en `shared/src/types/map.ts`).
Los consumen la colisión/simulación del servidor, el renderer Babylon, la navegación de bots y el
minimapa. El diseño de cada mapa está en `docs/MAPS.md`.

## Ficheros

| Fichero | Contenido |
|---|---|
| `index.ts` | `ALL_MAP_IDS` (6 mapas MP), `MAP_INFOS`, `RANGE_MAP_INFO`, `isMapId`, `getMapInfo`, `loadMap(id)` (import dinámico, incluye `'range'`), `loadRange()` |
| `builder.ts` | `MapBuilder` + `MapView` (simetría), constantes de escala y utilidades |
| `materials.ts` | `COMMON_MATERIALS`, `palette()`, `mat()`, `glow()` |
| `validate.ts` | `validateMap(map, { multiplayer })` → lista de problemas (vacía = válido) |
| `analyze.ts` | `analyzeConnectivity`, `checkReachability`, `asciiMap`, `longestSightlines` |
| `foundry.ts` … `blackcurrent.ts` | un mapa por fichero; cada uno exporta `MAP` |
| `range.ts` | campo de tiro: `MAP`, `RANGE_TARGETS`, tipo `RangeTarget` |
| `maps.test.ts` | `npx vitest run shared/src/maps` |

## Convenciones

- **Ejes**: +X este, +Y arriba, +Z norte. Yaw 0 mira a +Z; yaw positivo gira hacia +X.
- **Equipos**: equipo 0 aparece en el sur (z < 0), equipo 1 en el norte. Dominio A cerca del
  equipo 0, B en el centro, C cerca del equipo 1. Los sitios de bomba están en la mitad del
  equipo 1 (defensor).
- **Suelo**: la caja de suelo tiene la cara superior en y = 0. Todo lo sólido es una `MapBox`
  alineada a los ejes.
- **Escaleras**: bloques macizos que no se solapan, subida ≤ 0.32 m (`MAX_STEP_RISE`), huella
  0.35 m. `stairsInfo(rise)` devuelve peldaños y recorrido (4 m → 13 peldaños, 4.55 m).
- **Barandillas** (`railing`): 1.05 m, `blocksBullets:false`, `blocksSight:false`. Se puede estar
  de pie encima (la sonda de suelo lo permite); ténganlo en cuenta al poner muros cerca.
- **Cristal** (`glassWall`, huecos con `glass`): colisiona, no bloquea balas ni visión.
- **Coberturas**: baja 1.0 m (se encarama, MANTLE_MAX 1.25), alta 2.2 m.
- **Props sólidos** (`vehicle`, `forklift`, `barrel`, `tank`, `satellite_dish`, `generator`,
  `console`, `tree_dead`): el prop es visual; la colisión la aportan cajas invisibles (material
  `clip`, tag `solid:<kind>`) con tamaño `PROP_BASE_SIZES[kind] × scale`. `pos` del prop = centro
  de la base. Contenedores, camiones, cajas y vagones son cajas visibles.
- **Techos** de interiores llevan tag `roof` (el minimapa/ASCII los ignora). Azoteas transitables
  usan otro tag (`deck_upper`, …).
- **Límites**: `boundary()` añade muros invisibles de 1 m fuera de `bounds` (tag `boundary`).
  Caer por debajo de `bounds.min.y` = fuera de límites (muerte en Skyline y Black Current).
- **sunDir**: dirección de viaje de la luz (y < 0). El renderer acepta ambos convenios.
- **Límites por mapa**: ≤ 600 cajas, ≤ 12 luces, extensión ≤ 64 m (small) / ≤ 96 m (medium).

## MapBuilder (resumen)

Geometría: `box`, `rect(x0,z0,x1,z1,y0,y1,mat,opts)`, `deco` (sin colisión), `ground` (con huecos),
`floor`, `wall`, `wallWithOpenings` (huecos en coordenadas absolutas del eje del muro),
`room` (muros dentro de la huella, aberturas por lado `n/s/e/w`), `stairs(pie, dir, ancho, subida)`,
`railing`, `glassWall`, `platform` (barandillas por lado con huecos, soportes), `catwalk`, `pillar`,
`crate`, `crateStack`, `container` (macizo, apilado o abierto atravesable), `cover`, `solidProp`,
`vehicle`, `truck`, `barrel(s)`.
Ambiente: `prop`, `sign` (texto obligatorio), `lamp` (emisivo), `light`.
Juego: `spawn` (yaw por defecto hacia el centro), `domination`, `hardpoint`, `bombSite`, `duelArea`.
Simetría: `B.view('rot180' | 'mirrorX' | 'mirrorZ', swapTeams)` devuelve un `MapView` con la misma
API que transforma coordenadas, direcciones de escalera, lados y equipos. Patrón habitual: una
función `half(V)` que construye la mitad sur y se llama con `'id'` y con la vista simétrica.
`build(meta)` poda materiales no usados y redondea a milímetros.

## Validación y análisis

`validateMap` comprueba metadatos, materiales, cajas, límites, luces, carteles y spawns (casco libre
0.7×1.8, 2 m de altura libre, 0.6 m a muros, apoyo), y en modo multijugador: ≥ 8/8/12 spawns,
separación entre equipos, reparto FFA por cuadrantes, objetivos (A/B/C, ≥ 4 hardpoints, sitios A/B,
duelArea 15–36 m con ≥ 4 spawns).
`checkReachability` exige que todos los spawns y objetivos estén en la misma componente
fuertemente conexa caminando (escalones ≤ 0.45 m, sin encaramarse).
`longestSightlines` traza rayos a la altura de los ojos; los mapas pequeños deben quedar ≤ 60 m.
