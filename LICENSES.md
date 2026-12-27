# LICENSES — Recursos y licencias

ZERO FRONT no incluye recursos de terceros protegidos. El contenido audiovisual se genera
proceduralmente a partir de código original de este repositorio, salvo las texturas escaneadas y las
grabaciones de sonido de las siguientes tablas, que son de dominio público (CC0).

## Texturas escaneadas (CC0)

Procedencia: [Poly Haven](https://polyhaven.com), licencia [CC0 1.0](https://polyhaven.com/license)
(uso comercial y redistribución permitidos, atribución no requerida). Descargadas el 2026-12-22 a 1K
(color, normal GL y AO/rugosidad/metal) y procesadas con `tools/textures/prepare.py`: se igualan color y
exposición, se calcula la altura a partir del normal y se guardan en WebP en `client/public/textures/`.

| Fichero | Recurso original |
|---|---|
| concrete | https://polyhaven.com/a/concrete_wall_008 |
| concreteFloor | https://polyhaven.com/a/concrete_floor_worn_001 |
| asphalt | https://polyhaven.com/a/asphalt_02 |
| brick | https://polyhaven.com/a/red_brick_03 |
| panel | https://polyhaven.com/a/box_profile_metal_sheet |
| plates | https://polyhaven.com/a/metal_plate |
| metal | https://polyhaven.com/a/blue_metal_plate |
| rust | https://polyhaven.com/a/rusty_metal_02 |
| wood | https://polyhaven.com/a/weathered_planks |
| snow | https://polyhaven.com/a/snow_02 |
| sand | https://polyhaven.com/a/sand_01 |
| dirt | https://polyhaven.com/a/brown_mud_dry |
| tiles | https://polyhaven.com/a/large_grey_tiles |
| linen | https://polyhaven.com/a/rough_linen |
| jersey | https://polyhaven.com/a/cotton_jersey |
| leather | https://polyhaven.com/a/fabric_leather_02 |

## Grabaciones de sonido (CC0)

Licencia CC0 1.0 (uso comercial y redistribución permitidos, atribución no requerida). Descargadas el 2026-12-25, cortadas con
`tools/audio/cut_cc0.py` y convertidas a Opus con `tools/audio/prepare.py` en `client/public/audio/`.

- **[The Free Firearm Sound Library](https://archive.org/details/the-free-firearm-sound-effects-library-by-still-north-media)**, de Ben
  Jaszczak, Brian Nelson, Kevin Heras y Matthew Nanney (Still North Media).
- **Impact Sounds**, de [Kenney](https://kenney.nl), desde su [copia en GitHub](https://github.com/Boyquotes/kenney-impact-sounds-for-godot).

| Ficheros | Recurso original |
|---|---|
| rifle_shot | Free Firearm: AR-15 (`D_32P.wav`) |
| smg_shot | Free Firearm: Carl Gustav M45 (`G_31P.wav`) |
| sniper_shot | Free Firearm: Mosin Nagant (`M_21P.wav`) |
| shotgun_shot | Free Firearm: Benelli Nova (`O_21P.wav`) |
| lmg_shot | Free Firearm: AK-47 (`C_28P.wav`) |
| pistol_shot | Free Firearm: Walther PPQ (`X_39P.wav`) |
| magnum_shot | Free Firearm: Smith & Wesson 642 (`V_27P.wav`) |
| grenade_bounce_hard | Kenney: `impact_metal_medium` |
| grenade_bounce_metal | Kenney: `impact_plate_light` |
| grenade_bounce_wood | Kenney: `impact_wood_light` |
| grenade_bounce_soft | Kenney: `impact_punch_medium` |
| impact_metal | Kenney: `impact_metal_light` |
| melee_hit | Kenney: `impact_punch_heavy` |

## Recursos propios (generados por código)

| Recurso | Procedencia | Autor | Licencia | Atribución |
|---|---|---|---|---|
| Modelos 3D de armas, operadores, props y mapas | Geometría procedural (`client/src/render`, `shared/src/maps`) | Proyecto ZERO FRONT | Igual que el código del proyecto | No requerida |
| Soldado, fusil AX-14, brazos, animaciones y módulos del mapa (`client/public/models`) | Modelados con código en Blender (`tools/blender`), sin recursos de terceros | Proyecto ZERO FRONT | Igual que el código del proyecto | No requerida |
| Resto de texturas (camuflajes, desgaste, calcomanías, cielo, efectos…) | Generadas por código (`client/src/engine`, `client/src/render`) | Proyecto ZERO FRONT | Igual que el código | No requerida |
| Resto de efectos de sonido, ambiente y música | Síntesis con Web Audio API (`client/src/audio`) | Proyecto ZERO FRONT | Igual que el código | No requerida |
| Emblemas, iconos y tarjetas | Dibujados por código (SVG/Canvas) | Proyecto ZERO FRONT | Igual que el código | No requerida |
| Tipografía | Fuentes del sistema (`system-ui`, `Segoe UI`, `Roboto`, monospace) | Sistema operativo del usuario | N/A (no se distribuyen) | No requerida |

Los recursos provisionales son sustituibles: el `AssetManager` del cliente admite ficheros en
`client/public/` (modelos glTF, texturas, audio) que, si existen, reemplazan al generador procedural.
Cualquier recurso externo que se añada debe registrarse aquí con nombre, procedencia, autor,
licencia y requisitos de atribución. No se aceptan recursos con licencia desconocida.

## Dependencias de software

| Paquete | Licencia | Uso |
|---|---|---|
| @babylonjs/core | Apache-2.0 | Motor gráfico 3D |
| qrcode | MIT | Código QR de invitación |
| dijkstrajs | MIT | Dependencia de qrcode, incluida en el bundle |
| ws | MIT | Servidor WebSocket Node (alternativo) |
| vite | MIT | Empaquetado del cliente |
| typescript | Apache-2.0 | Lenguaje |
| vitest | MIT | Pruebas unitarias/integración |
| @playwright/test | Apache-2.0 | Pruebas E2E |
| wrangler, @cloudflare/workers-types | MIT / Apache-2.0 | Despliegue y tipos de Cloudflare |
| Microsoft.Web.WebView2 | BSD-3-Clause | Motor de la versión de Windows; su licencia se instala con el programa |
| tsx | MIT | Ejecución de TypeScript en Node |
