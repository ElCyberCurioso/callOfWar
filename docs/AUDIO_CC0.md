# Grabaciones CC0

Alternativa a [ElevenLabs](AUDIO_ELEVENLABS.md) para sustituir la síntesis por grabaciones. Licencias y tamaños leídos en la página o en los metadatos de
cada fuente el 2026-12-25.

**Estado:** lotes A y B, descargados e integrados. C, D y E, fuera por ahora: no se ha descargado nada de ellos. Los sonidos se han elegido por descripción y
medidas (espectro, duración y volumen); **falta escucharlos**.

## Lo que se usa

| Sonido | Origen |
|---|---|
| Los 7 disparos (`*_shot`), 3 o 4 tomas cada uno | Lote A, un arma por familia para que el timbre no salte de un tiro a otro |
| `grenade_bounce_*`, `impact_metal`, `melee_hit`, 5 tomas cada uno | Lote B |

El archivo exacto de cada uno está en [LICENSES.md](../LICENSES.md). Del lote B se descartaron los pasos (golpes sordos de 0,1 s) y los impactos de madera
(demasiado flojos): ahí la síntesis suena más completa.

Para rehacerlos hay que dejar los WAV del zip sin carpetas en `art/audio-src/firearms/wav/` y los OGG de Kenney en `art/audio-src/kenney/`, y ejecutar:

```
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P tools/audio/cut_cc0.py
"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup -P tools/audio/prepare.py -- art/audio-raw
```

`cut_cc0.py` separa los disparos y los compacta. Las tomas son de campo abierto y no traen eco ni apenas graves, así que el motor deja debajo el golpe grave y la
cola de la síntesis.

## Resumen

| Lote | Fuente | Licencia | Tamaño | Cubre | Quién descarga |
|---|---|---|---|---|---|
| **A** | [The Free Firearm Sound Library](https://archive.org/details/the-free-firearm-sound-effects-library-by-still-north-media) (`Prepared SFX Library.zip`) | CC0 1.0 | 228,4 MB | Disparos | Claude |
| **B** | [Kenney, Impact Sounds](https://github.com/Boyquotes/kenney-impact-sounds-for-godot) (copia en GitHub) | CC0 1.0 | 1,0 MB | Impactos, rebotes y algún paso | Claude |
| **C** | [Arsenal, de RETROFLESHED](https://retrofleshed.itch.io/arsenal-128-free-3d-guns) (solo «Real gun audio») | CC0 (el audio) | 62 MB | Recargas, cerrojos y silenciador | Tú |
| **D** | [BigSoundBank](https://bigsoundbank.com/droit.html), 32 archivos | CC0 1.0 | 129,9 MB | Casquillos, pasos, ropa y ambiente | Tú |
| **E** | Colección de cine de USC en Archive.org, 13 archivos | CC0 1.0, con reserva | 51,4 MB | Explosiones y pasos que faltan | Claude, si la aceptas |

C y D los tienes que descargar tú: las normas de itch.io y BigSoundBank para programas automáticos (`robots.txt`) excluyen sus carpetas de descarga. No hace falta cuenta en
BigSoundBank. En itch.io el precio es libre.

## A. Disparos

Autoría: Ben Jaszczak, Brian Nelson, Kevin Heras y Matthew Nanney (Still North Media). Son 56 WAV de 22 armas reales, todas con toma cercana y a media distancia.
La copia de Archive.org la subió un tercero, pero [OpenGameArt](https://opengameart.org/content/the-free-firearm-sound-library) recoge la misma renuncia de derechos del equipo.

| Sonido del juego | Armas de la biblioteca |
|---|---|
| `rifle_shot` | AR-15, AK-47, SKS |
| `smg_shot` | Carl Gustav M45 (9 mm), PPSh |
| `sniper_shot` | Tikka T3, Mosin Nagant, Springfield 1917 |
| `shotgun_shot` | Benelli Nova, Winchester 12, Charles Daly, Mossberg 190 |
| `pistol_shot` | Walther PPQ (9 mm), 1911, Bersa |
| `magnum_shot` | Smith & Wesson 642 (.38; no hay .44) |
| `lmg_shot` | No hay ametralladora: AK-47, más grave |

## B. Impactos y rebotes

130 OGG de Kenney (1.034.296 bytes): metal, madera, cristal, chapa, golpes blandos, y pasos sobre hormigón, madera, nieve, hierba y moqueta, 5 variaciones de cada uno.
Son golpes genéricos, no balazos, y la fuente no dice si son grabados. 

## C. Recargas, cerrojos y silenciador

97 tomas en WAV y OGG. El autor dice que salen de la biblioteca del lote A y que incluye la lista de procedencia; las armas que no se grabaron usan la más parecida.
Descarga **solo** «Real gun audio»: los modelos 3D del mismo paquete no son CC0.

## D. BigSoundBank

La ficha de cada archivo dice «CC0 (public domain)». Elige **WAV** en cada página.

**Casquillos sobre hormigón**

| Archivo | Autoría | Dura | WAV | Para |
|---|---|---|---|---|
| [Cartridge case 9 mm on concrete #1](https://bigsoundbank.com/bullet-case-9-mm-on-concrete-1-s1355.html) | Joseph SARDIN | 00:01 | 130 KB | `casing_hard` |
| [Cartridge case 9 mm on concrete #2](https://bigsoundbank.com/bullet-case-9-mm-on-concrete-2-s1356.html) | Joseph SARDIN | 00:01 | 126 KB | `casing_hard` |
| [Cartridge case 9 mm on concrete #3](https://bigsoundbank.com/bullet-case-9-mm-on-concrete-3-s1357.html) | Joseph SARDIN | 00:01 | 111 KB | `casing_hard` |
| [Cartridge case 5.56mm on concrete #1](https://bigsoundbank.com/bullet-case-5-56mm-on-concrete-1-s1361.html) | Joseph SARDIN | 00:01 | 141 KB | `casing_hard` |
| [Cartridge case 5.56mm on concrete #2](https://bigsoundbank.com/bullet-case-5-56mm-on-concrete-2-s1362.html) | Joseph SARDIN | 00:01 | 132 KB | `casing_hard` |
| [Cartridge case 5.56mm on concrete #3](https://bigsoundbank.com/bullet-case-5-56mm-on-concrete-3-s1363.html) | Joseph SARDIN | 00:01 | 139 KB | `casing_hard` |
| [Cartridge case 7.62mm on concrete #1](https://bigsoundbank.com/bullet-case-7-62mm-on-concrete-1-s1367.html) | Joseph SARDIN | 00:01 | 142 KB | `casing_hard` |
| [Cartridge case 7.62mm on concrete #2](https://bigsoundbank.com/bullet-case-7-62mm-on-concrete-2-s1368.html) | Joseph SARDIN | 00:02 | 153 KB | `casing_hard` |

**Amartillar, cargar y martillo de pistola**

| Archivo | Autoría | Dura | WAV | Para |
|---|---|---|---|---|
| [Pistol, cocking #1](https://bigsoundbank.com/pistol-cocking-1-s1984.html) | Joseph SARDIN | 00:02 | 268 KB | `bolt_cycle_auto`, `reload_chamber` |
| [Pistol, cocking #2](https://bigsoundbank.com/pistol-cocking-2-s1985.html) | Joseph SARDIN | 00:01 | 68 KB | `reload_bolt_pull` |
| [Gun, loading #1](https://bigsoundbank.com/gun-loading-1-s1988.html) | Joseph SARDIN | 00:01 | 110 KB | `reload_mag_in` |
| [Gun, loading #2](https://bigsoundbank.com/gun-loading-2-s1989.html) | Joseph SARDIN | 00:01 | 109 KB | `reload_mag_in` |
| [Gun, loading #3](https://bigsoundbank.com/gun-loading-3-s1990.html) | Joseph SARDIN | 00:01 | 119 KB | `reload_mag_in` |
| [Pistol, cocking hammer #1](https://bigsoundbank.com/pistol-cocking-hammer-1-s1992.html) | Joseph SARDIN | 00:01 | 39 KB | `dry_fire` |

**Pasos (varios por archivo, hay que trocearlos)**

| Archivo | Autoría | Dura | WAV | Para |
|---|---|---|---|---|
| [Fast Steps on Concrete](https://bigsoundbank.com/fast-steps-on-concrete-s1318.html) | Joseph SARDIN | 01:02 | 8,7 MB | `step_concrete` |
| [Fast Steps on Concrete](https://bigsoundbank.com/fast-steps-on-concrete-s1319.html) | Joseph SARDIN | 00:39 | 5,4 MB | `sprint_concrete` |
| [Steps on a wooden floor #2](https://bigsoundbank.com/steps-on-a-wooden-floor-2-s1516.html) | Joseph SARDIN | 00:27 | 3,7 MB | `step_wood` |
| [Footsteps on Gravels #3](https://bigsoundbank.com/footsteps-on-gravels-3-s3202.html) | Joseph SARDIN | 01:14 | 10,3 MB | `step_gravel` |
| [Steps in the Mud](https://bigsoundbank.com/steps-in-the-mud-s0495.html) | Joseph SARDIN | 00:10 | 897 KB | `step_dirt` (barro muy líquido) |
| [Footstep in the Snow #2](https://bigsoundbank.com/footstep-in-the-snow-2-s2890.html) | Joseph SARDIN | 00:56 | 7,8 MB | `step_snow` (hecho en estudio) |

**Saltos, ropa, cristal y agua**

| Archivo | Autoría | Dura | WAV | Para |
|---|---|---|---|---|
| [Jumping on concrete #1](https://bigsoundbank.com/jumping-on-concrete-1-s1835.html) | Joseph SARDIN | 00:02 | 237 KB | `land_soft` |
| [Jumping on Concrete #2](https://bigsoundbank.com/jumping-on-concrete-2-s1836.html) | Joseph SARDIN | 00:01 | 127 KB | `land_soft` |
| [Synthetic Coat Rubbed](https://bigsoundbank.com/synthetic-coat-rubbed-s1104.html) | Joseph SARDIN | 00:09 | 788 KB | `gear_*`, `ads_move` |
| [Glass Burst](https://bigsoundbank.com/glass-burst-s0148.html) | Joseph SARDIN | 00:02 | 157 KB | `impact_glass` (satura un poco) |
| [Splash, Small #1](https://bigsoundbank.com/splash-small-1-s1529.html) | Joseph SARDIN | 00:03 | 370 KB | `impact_water` |
| [Splash, small #2](https://bigsoundbank.com/splash-small-2-s1530.html) | Joseph SARDIN | 00:03 | 334 KB | `impact_water` |

**Ambiente**

| Archivo | Autoría | Dura | WAV | Para |
|---|---|---|---|---|
| [Wind from inside #1](https://bigsoundbank.com/wind-from-inside-1-s1714.html) | Joseph SARDIN | 01:53 | 31,7 MB | `amb_gust`, `ambient_skyline` |
| [Rain on concrete](https://bigsoundbank.com/rain-on-concrete-s1289.html) | Joseph SARDIN | 01:21 | 11,4 MB | `ambient_blackcurrent` |
| [Pontoon, marina](https://bigsoundbank.com/pontoon-marina-s1444.html) | Joseph SARDIN | 02:24 | 40,4 MB | `ambient_blackcurrent` |
| [Electric transformer #4](https://bigsoundbank.com/electric-transformer-4-s2437.html) | Joseph SARDIN | 00:14 | 1,9 MB | `amb_hum_loop` |
| [Thunder #1](https://bigsoundbank.com/thunder-s2718.html) | Joseph SARDIN | 00:23 | 3,2 MB | `thunder` |
| [Thunder #2](https://bigsoundbank.com/thunder-2-s3113.html) | Joseph SARDIN & Axeline T. | 00:06 | 708 KB | `thunder` |

## E. Reserva: colección de cine de USC

Grabaciones de archivo cinematográfico, con el ruido propio de su época. Cada ficha está marcada CC0 y dice que procede de USC Cinema o de Sunset Editorial, pero no
acredita quién cedió los derechos. Algunos títulos de la colección citan a Warner, Columbia o la serie *Bonanza*; esos no están en la lista. Autoría individual: no consta.

| Archivo | Dura | Tamaño | Para |
|---|---|---|---|
| [EXPLReal_Hand grenade; 3 explosions_CHS_USC](https://archive.org/details/SSE_Library_EXPLOSIONS) | 4 s | 0,5 MB | `explosion_frag` |
| [EXPLReal_Grenade explodes_CHS_USC](https://archive.org/details/SSE_Library_EXPLOSIONS) | 5 s | 0,8 MB | `explosion_frag` |
| [R09-49-Short Explosion with Debris](https://archive.org/details/Red_Library_Explosions) | 16 s | 5,2 MB | `explosion_frag` |
| [R10-56-Footsteps on Metal Staircase](https://archive.org/details/Red_Library_Footsteps_2) | 7 s | 4,1 MB | `step_metal` |
| [R11-41-Walking Up Metal Stairs](https://archive.org/details/Red_Library_Footsteps_4) | 28 s | 7,0 MB | `step_metal` |
| [R10-31-Walking in Water](https://archive.org/details/Red_Library_Footsteps_2) | 29 s | 4,2 MB | `step_water` |
| [R10-46-Running in Water](https://archive.org/details/Red_Library_Footsteps_2) | 12 s | 1,8 MB | `sprint_water` |
| [R10-05-Footsteps on Hard Tile Floor](https://archive.org/details/Red_Library_Footsteps_1) | 31 s | 7,5 MB | `step_tile` |
| [R11-11-Running on Dirt](https://archive.org/details/Red_Library_Footsteps_3) | 11 s | 4,4 MB | `sprint_dirt` |
| [R10-17-Running On Gravel](https://archive.org/details/Red_Library_Footsteps_1) | 15 s | 5,1 MB | `sprint_gravel` |
| [BLLTImpt_Bullets hitting water_CS_USC](https://archive.org/details/SSE_Library_BULLETS) | 19 s | 2,7 MB | `impact_water` |
| [BLLTImpt_Shooting gallery; hitting metal targets_CS_USC](https://archive.org/details/SSE_Library_BULLETS) | 35 s | 5,1 MB | `impact_metal` |
| [GUNAuto_distant sound of a Bren machine gun_CS_USC](https://archive.org/details/SSE_Library_GUNS) | 21 s | 3,1 MB | `rifle_distant` |

## Qué seguiría con la síntesis

- Disparos en interior y `heavy_suppressed`.
- Pasos sobre arena y cristal; deslizamientos.
- Casquillos sobre metal, madera, tierra y agua.
- Sin el lote E: explosiones y pasos sobre metal, agua y baldosa.

Las voces de radio y la música siguen pendientes de ElevenLabs.

## Descartado

| Fuente | Motivo |
|---|---|
| Freesound, OpenGameArt y kenney.nl | Los dos primeros vetan a los agentes de Claude; el tercero rechazó el acceso. Puedes mirarlos tú |
| [Modern Military Weapons](https://hamsunqiu.itch.io/modern-military-weapons-sound-pack-38-wav-cc0) (33 MB) | Dice CC0, pero no consta quién grabó los sonidos |
| [Firearms Sound Effects, de Riclmbr](https://riclmbr.itch.io/firearms-sound-effects-pack-100-gun-sfx) | CC0, pero de pago y no es una grabación de campo |
| Combat & Impact Pack, Cozy Firearms, Cyrex Footsteps | Prohíben redistribuir, exigen crédito o son CC BY |
| Bibliotecas comerciales subidas a Archive.org como «dominio público» | No tienen derecho a esa licencia |

## Si se añaden C, D o E

1. Dejar los originales en `art/audio-src/` (excluida de Git) y añadirlos a `cut_cc0.py`: las grabaciones de pasos traen varios por archivo.
2. Escuchar y descartar, ejecutar `prepare.py`, igualar volúmenes en `SAMPLE_GAIN` y pasar las pruebas.
3. Registrar cada archivo usado en `LICENSES.md`.
