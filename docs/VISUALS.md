# Aspecto visual: materiales, luz y cámara

Valores exactos del acabado «cámara de combate» y dónde se cambian. Motor: Babylon.js 9 (WebGL2, PBR metálico-rugoso).
Los presets `verylow` y `low` recortan casi todo lo de esta página; la tabla final dice qué hace cada uno.

## 1. Materiales

### Superficies de los mapas

Cada patrón de `MaterialDef` usa un escaneo CC0 (ver [LICENSES.md](../LICENSES.md)): color, normal con altura en alfa y
AO/rugosidad/metal. El color del mapa tiñe el escaneo y su `roughness` fija la **media**; el escaneo aporta la variación
(`rugosidad final = roughness × G / media del escaneo`).

| Escaneo | Metallic | Roughness media del escaneo | Mosaico (m) | Relieve (parallax, m) |
|---|---|---|---|---|
| concrete | 0 | 0,74 | 3 | 0,012 |
| concreteFloor | 0 | 0,54 | 2,4 | — |
| asphalt | 0 | 0,77 | 3 | 0,02 |
| brick | 0 | 0,53 | 1,5 | 0,03 |
| panel (chapa grecada) | 0; 1 en los desconchones | 0,45 | 2 | 0,03 |
| plates (chapa lagrimada) | el del material | 0,59 | 1 | 0,012 |
| metal pintado | 0; 1 en los desconchones | 0,28 | 2,6 | — |
| rust | según el mapa B | 0,42 | 2 | — |
| wood | 0 | 0,74 | 2 | 0,015 |
| snow / sand / dirt | 0 | 0,80 / 0,99 / 0,53 | 3 / 3,5 / 2,5 | — / — / 0,025 |
| tiles | 0 | 0,81 | 2 | 0,012 |
| linen / jersey / leather | 0 | 0,66 / 0,80 / 0,47 | 0,18 / 0,16 / 0,35 | — |

Una superficie metálica maciza (`metallic ≥ 0,65`) conserva su valor en toda la superficie. Los datos exactos de cada
escaneo están en `client/src/engine/scans.generated.ts`, que escribe `tools/textures/prepare.py`.

`windows` no usa escaneo: es la fachada de los edificios lejanos (24 vanos × 12 plantas por mosaico). Su `emissive` solo enciende algunas
ventanas (`generateWindowLights`), así que a la luz del mapa cuenta por su media, no por la cara entera. Las esquinas deben caer entre dos vanos.

**Mapas normales: XY = +pendiente (+dh/du, +dh/dv).** La base tangente de Babylon sale negada en una escena zurda con los
valores por defecto; con un mapa GL normal las juntas del ladrillo sobresalen. No usar `invertNormalMapX/Y`: arregla la luz pero
invierte el parallax.

`SurfacePlugin` (`client/src/render/surface/surfacePlugin.ts`) añade en el propio shader:

- **Repetición**: una segunda muestra del escaneo a otra escala (×0,79) mezclada con ruido grande, y variación de tono.
- **Suciedad** donde se juntan suelo y pared, a partir de la rejilla de ocupación (0,4 m); chorretones verticales.
- **Desgaste** en aristas expuestas: metal desnudo en pintura, piedra clara en hormigón.
- **Clima**: nieve, arena u hollín sobre lo que mira al cielo; suelo mojado y charcos en BLACK CURRENT.

### Armas (`weapon/wsurf.ts`, `weapon/wtex.ts`)

Cada vértice lleva acabado, desgaste de arista, suciedad/aceite y picado del agarre; el shader compone la superficie con dos texturas
de 512 px generadas una vez.

| Acabado | Albedo lineal | Metallic | Roughness | Normal |
|---|---|---|---|---|
| Acero pavonado | 0,108 · 0,116 · 0,130 | 1 | 0,34 | 0,30 |
| Aluminio anodizado negro | 0,090 · 0,0875 · 0,085 | 0,9 | 0,50 | 0,30 |
| Cajón de mecanismos | color del arma, luminancia 0,058–0,15 | 0,6–0,9 | 0,48–0,55 | 0,30 |
| Polímero (agarres con picado completo) | color del arma, luminancia 0,011–0,085 | 0 | 0,72 | 0,62 × picado |
| Cargador de polímero | 0,017 | 0 | 0,66 | 0,62 × 0,4 |
| Goma | 0,0135 | 0 | 0,9 | 0,62 × 0,45 |
| Acero desnudo (cerrojo, recámara) | 0,50 · 0,49 · 0,47 | 1 | 0,27 | 0,30 |
| Latón / cobre | 0,75 · 0,5 · 0,2 / 0,62 · 0,3 · 0,17 | 1 | 0,28 / 0,34 | 0,30 |
| Cristal de la óptica | 0,006 · 0,012 · 0,014, alfa 0,1, IOR 1,62, iridiscente | 0 | 0,03 | — |
| Arista gastada | hasta 0,30 | — | 0,30 | — |

- Los reflejos del metal sin pintar pierden el 50 % del tono (`NEUTRAL`): sin eso, el atardecer de FOUNDRY volvía cobrizas las armas.
- `wpn:tex:normal` guarda **−pendiente** porque su shader construye su propia base; no sirve como `bumpTexture`.

### Soldados y brazos (`avatar/amat.ts`, `avatar/atex.ts`)

| Material | Metallic | Roughness | Normal | Detalle (arrugas) |
|---|---|---|---|---|
| Uniforme | 0 | 0,90 | 0,6 | 2,5 |
| Manga en primera persona | 0 | 0,90 | 1,2 | 3 |
| Portaplacas | 0 | 0,82 | 0,8 | 0,3 |
| Cuero, botas y polímero | 0 | 0,64 | 0,4 | 0,2 |
| Guantes | 0 | 0,84 | 0,5 | 0,35 |
| Hebillas | 1 | 0,28 | — | — |
| Lentes | 1 | 0,14 | — | — |
| Piel | 0 | ≈ 0,53 (menos en zonas de sudor) | poros y arrugas | — |

La piel usa la translucidez de Babylon (intensidad 0,22, tinte 0,85 · 0,28 · 0,17, grosor 4–12 mm) desde `medium`; es una
aproximación barata, no dispersión real en pantalla. Las telas más oscuras no bajan de 0,07 de albedo lineal **a propósito**: con negro
real los enemigos desaparecían en los mapas de noche.

### Modelos de Blender (`tools/blender/`, `client/public/models/`)

Soldado, las 18 armas y sus accesorios, brazos en primera persona, granadas y equipo, apoyos, dianas y módulos del mapa: modelados, con materiales procedurales y horneados a un atlas
por modelo (color, normal, AO/rugosidad/metal) de 2048 px, o de 1024 en 17 de las armas. Proceso y comandos: [BLENDER.md](BLENDER.md). El preset `verylow`, o un
modelo que no se descargue, usa la geometría procedural de antes.

| Material (Principled BSDF) | Metallic | Roughness | Cómo se rompe la uniformidad |
|---|---|---|---|
| Acero pavonado / anodizado | 1 / 0,92 | 0,33 / 0,42 | arista gastada (normal frente al nodo Bevel) × AO × ruido; arañazos |
| Polímero / empuñadura | 0 | 0,70 / 0,76 | granulado fino; Voronoi en la empuñadura |
| Hormigón | 0 | 0,80–0,94 | chorretones, poros (Voronoi), árido a la vista donde está roto |
| Madera / madera pintada | 0 | 0,80–0,92 | veta propia de cada tabla, grietas, pintura saltada en los cantos |
| Yute | 0 | 0,88–0,98 | trama, manchas, suciedad entre sacos |
| Redondos oxidados | 0,15 | 0,78–0,98 | dos óxidos mezclados con ruido |

El hormigón se hornea neutro y cada mapa lo tiñe con su `albedo`. Estos mapas normales sí llevan `invertNormalMapX`: la geometría es la
imagen especular de la del glTF y no hay parallax.

### Suciedad, vegetación y aire (`client/src/render/details/`)

Calcomanías con normal propia (grietas, óxido, aceite, filtraciones, desconchones), escombros de menos de 12 cm, montones de hormigón
roto de menos de 30 cm al pie de los muros (FOUNDRY y MIRAGE), plantas que se mueven
con el viento, columnas de humo lejanas, vapor, neblina y polvo en suspensión. Todo es visual: ni bloquea ni oculta jugadores.

## 2. Luz, niebla y cámara

### Iluminación indirecta (equivalente a un horneado, calculada al cargar)

`lightVolume.ts` lanza 24 rayos por celda de 1 m con un rebote: cielo, sol y lámparas. Tarda 0,2–0,7 s por mapa en el equipo de
desarrollo y no ocupa descarga. Sustituye a la luz hemisférica plana, que en Babylon no se divide entre π y tapaba el volumen.

| Parámetro | Valor | Dónde |
|---|---|---|
| Sol | `sunIntensity × 1,7` | `SUN_BOOST`, `mapRenderer.ts` |
| Luz indirecta | × 2,2; mínimo 0,20 de día y 0,18 de noche | `ambientScale`, `ambientFloor` |
| Cielo | radiancia media ≥ 0,56 de día y 0,36 de noche, a media saturación | `lightVolumeOf` |
| Oscuridad de la sombra | 0 (la rellena la luz indirecta) | `setupShadows` |
| Sombras | PCF 1024/2048; en `ultra`, 4096 con contacto nítido que se suaviza con la distancia (PCSS) | ídem |
| SSAO | radio 0,9 m, fuerza 1,35, base 0,05, 16 muestras, media resolución | `postFx.ts` |

| Mapa | Sol (color, intensidad) | Ambiente | Niebla exp² (color, densidad) |
|---|---|---|---|
| FOUNDRY | `#ffb070` 1,6 | `#6b4c3b` 0,55 | `#9a5d43` 0,011 |
| SKYLINE | `#9fb6ff` 0,6 | `#46557a` 0,60 | `#30406a` 0,008 |
| WHITEOUT | `#dfeaff` 0,9 | `#a8bccb` 0,85 | `#d3dde3` 0,022 |
| TERMINAL 09 | `#9fb6c8` 0,25 | `#3a4a55` 0,55 | `#1a2228` 0,012 |
| MIRAGE | `#fff1d6` 2,3 | `#c9b08a` 0,70 | `#d9c29a` 0,012 |
| BLACK CURRENT | `#8fa6c8` 0,35 | `#3a4658` 0,50 | `#151c24` 0,020 |

### Cámara y posprocesado (en este orden: SSAO → gradación → FXAA)

| Efecto | Valor |
|---|---|
| Exposición automática | 0,82–1,9; se cierra en 380 ms y se abre en 1100 ms. Usa el volumen de luz, no lee la imagen |
| Tono | ACES |
| Saturación | 0,82 de día, 0,78 con polvo, 0,88 de noche |
| Contraste (curva S) | 0,14 de día, 0 de noche |
| Sombras / luces | sombras hacia el azul (+0,006), luces cálidas (1,014 · 1 · 0,975); con nieve, frías |
| Viñeta / grano | 0,20 / 0,014 |
| Desenfoque al apuntar | radio máximo 0,36 % de la altura, solo del borde (empieza a 0,24 del centro). El centro no se toca |
| Halo | solo mallas emisivas, intensidad 0,5 |

La gradación es la matemática de una LUT pequeña dentro del shader, sin textura. El arma se dibuja después, con su propia cámara, y no
recibe gradación ni desenfoque. El desenfoque se anula con «Reducir movimiento de cámara», y todo el pase con
*Ajustes → Gráficos → Imagen de cámara de combate*.

## 3. Qué hace cada preset

| | verylow | low | medium | high | ultra |
|---|---|---|---|---|---|
| Escaneos | no | 512 px | 1024 px | 1024 px | 1024 px |
| Parallax | no | no | no | sí | sí |
| Luz indirecta, suciedad y desgaste | no | sí | sí | sí | sí |
| Gradación, viñeta, grano y desenfoque | no | no | sí | sí | sí |
| Sombras | no | no | 1024 | 2048 | 4096, PCSS |
| SSAO | no | no | no | no (se puede activar) | sí |
| Calcomanías / escombros, plantas y aire | no / no | 450 / no | 700 / parcial | 950 / todo | 950 / todo |

La oclusión en rincones sale del volumen de luz, así que existe desde `low` aunque no haya SSAO.

## 4. Límites

- Las siluetas de los edificios siguen siendo cajas: el parallax da profundidad dentro de la superficie, no en el borde.
- Un solo rebote y luz estática: las explosiones y los destellos no rebotan.
- Con una mira de aumento se amplía toda la imagen, no solo la lente: dibujar el mundo dos veces costaría la mitad de los fps.
- El arma no recibe la gradación ni el grano.
- De lejos, las plantas se ven planas.

## Parones: qué se prepara durante la carga

Medido en partidas de entrenamiento de unos 20 s a 2560×1440 (Radeon RX 7800 XT, pantalla de 144 Hz, build de producción): la media ya era de unos
135 fps, pero había hasta 8 parones de 60 a 256 ms. Ahora hay 0 o 1. Causas y arreglos:

| Causa | Arreglo |
|---|---|
| Babylon borra un shader con el último material que lo usa: cada cambio de arma y cada repetición lo compilaban otra vez (~15 ms cada uno) | `Effect.PersistentMode` (`gameEngine.ts`) |
| Direct3D acaba de compilar un shader al dibujar con él por primera vez | `warmScene` dibuja la escena entera, también lo oculto, con el lienzo escondido |
| Un cuerpo que se desvanece usa la versión con transparencia de 8 materiales; el marcado por radar, la del contorno | `RemotePlayers.rehearse` las pide en la carga |
| Una textura `<img>` se descomprime dentro de `texImage2D` (~20 ms) | `ImageBitmap`, que llega descomprimida de otro hilo (salvo en Safari) |
| Sonidos de habilidades y rachas generados al sonar | `AudioEngine.preloadMatch`, en otro hilo y desde el principio de la carga |
| Chrome prepara cada tipo de dibujo HTML la primera vez (~130 ms) y luego lo guarda en disco | `ScreenFx.rehearse` enseña las capas casi transparentes durante la carga |

Un material o un efecto nuevo que cambie de versión a mitad de partida (transparencia, contorno, instancias…) tiene que entrar en ese ensayo.

Sin aceleración gráfica en el navegador (SwiftShader), el mismo equipo da 12 fps a 1920×1080: por eso el juego avisa al arrancar.
