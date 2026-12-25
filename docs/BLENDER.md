# Modelos y animaciones de Blender

Todo sale de los scripts de `tools/blender/` (Blender 5.3, sin complementos ni recursos externos). Cambiar un modelo es cambiar su script
y volver a ejecutarlo. `art/*.blend` son las escenas para abrir y mirar; `art/build/` son pasos intermedios y no se versiona.

## Regenerar

En Git Bash, desde la raíz. Si Blender no está en su carpeta habitual: `export BLENDER=/ruta/a/blender.exe`.

| Qué | Comando | Resultado en `client/public/models/` |
|---|---|---|
| Fusil AX-14, punto rojo y empuñadura delantera | `bash tools/blender/rifle.sh` | `rifle.glb` + 3 WebP |
| Las otras 17 armas | `bash tools/blender/guns.sh [armas…]` | `<arma>.glb` + 3 WebP por arma |
| Accesorios de las armas | `bash tools/blender/pack.sh accesorios margin=0.0011 lod=0.22` | `accesorios.glb` + 3 WebP |
| Cargadores ampliados | `bash tools/blender/pack.sh cargadores lod=0.22` | `cargadores.glb` + 3 WebP |
| Granadas, dispositivos y habilidades | `HILOS=4 bash tools/blender/pack.sh equipo margin=0.002 dist=0.02` | `equipo.glb` + 3 WebP |
| Apoyos de racha y bomba | `HILOS=4 bash tools/blender/pack.sh rachas dist=0.15 gap=0.05` | `rachas.glb` + 3 WebP |
| Muñecos del campo de tiro | `HILOS=4 bash tools/blender/dianas.sh` | `dianas.glb` + 3 WebP |
| Brazos | `bash tools/blender/arms.sh` | `arms.glb` + 3 WebP |
| Elementos del mapa | `bash tools/blender/props.sh` | `props.glb` + 3 WebP |
| Animaciones en primera persona | `blender --background --factory-startup -P tools/blender/fp_anims.py` | `fpanim.glb` |
| Soldado | `bash tools/blender/soldier.sh` | `soldier.glb` + 3 WebP |

`guns.sh` sin argumentos rehace todas, tres a la vez (`JOBS=n`); cada arma tarda cerca de un minuto. `PASO=piezas` se queda en las mallas.
En `lo/` van los mapas de 512 px para las armas que llevan los demás jugadores.

Los pasos son siempre los mismos: malla de alta y de juego → UV y horneado → GLB. `glbpack.py` cuantiza la geometría y las curvas.
`client/src/render/models.test.ts` comprueba los ficheros exportados (`npm test`).

## Escenas

- `art/soldado.blend`: soldado, `Armature` con IK en brazos y piernas, el AX-14 en las manos (colección `Arma`, no se exporta) y seis acciones a
  60 fps: `Soldier_Idle`, `Soldier_Crouch_Idle`, `Soldier_Walk`, `Soldier_Run`, `Soldier_Sprint` y `Soldier_Crouch_Walk`.
- `art/fusil_fp.blend`: fusil por piezas y brazos con IK vistos desde la cámara del jugador. Las nueve acciones `FPS_*` van seguidas en la
  línea de tiempo, con marcadores en cada gesto (`magOut`, `magIn`, `slap`, `pull`, `bolt`).
- `art/elementos_mapa.blend`: módulos con la malla de alta (colección `Alta`, materiales procedurales) y la de juego (`Juego`).

## Las 17 armas (`guns.py`, `gun_parts.py`)

Una función por arma, con las medidas de `client/src/render/weapon/bodies.ts` y piezas comunes en `gun_parts.py`. Los acabados de cada una
están en `FIN`. Cada pieza pertenece a un grupo, y el grupo decide qué hace el juego con ella:

| Grupo | En el juego |
|---|---|
| `fijo`, `empunadura`, `canon`, `culata` | quieto; un accesorio que ocupe su sitio lo sustituye |
| `apagallamas`, `silenciador`, `miras`, `miras_plegadas`, `bipode`, `base_plus` | depende de los accesorios montados |
| `cargador`, `cerrojo`, `palanca`, `gatillo`, `miras_corredera` | se mueve en primera persona |

`bodies.ts` dibuja por código solo lo que el modelo no trae. Un corte o un grabado que estropee una pieza detiene la generación: se compara el
volumen de la malla de alta con el de la de juego.

Cada partida descarga las armas propias y las de los demás jugadores, no las 18. Si una llega tarde, se ve la procedural y se cambia al terminar.

## Accesorios (`accesorios.py`, `cargadores.py`)

Un grupo por accesorio, modelado en su propio origen: el punto donde se monta. `client/src/render/weapon/bodies.ts` lo coloca en cada arma y, si hace
falta, estira el tramo liso (cañones, tubo de la escopeta) sin deformar la boca ni las roscas. `weaponModelIds` dice qué ficheros necesita un arma con lo
que lleva puesto; mientras llegan se dibuja la versión por código.

- El punto rojo y el asidero vertical están en `rifle.glb`. Los francotiradores traen una mira de fábrica (`mira_serie`) cuando no llevan otra.
- **Miras con lente** (`weapon/eyepiece.ts`): la lente deja ver el mundo a través del tubo, con una sombra que se abre al acercar el ojo y se carga hacia
  un lado si el arma se desalinea.
- **Vista completa de la mira** (`ui/hud/scopeView.ts`): funde desde el arma con el mismo radio de lente. La sombra va detrás del giro y del retroceso;
  con el movimiento reducido se queda quieta. La retícula es la misma en los dos sitios (`drawScopeReticle`).
- El cargador rápido del revólver solo se ve durante la recarga.

Antes de empaquetar las UV, `baking.py` quita los triángulos sin superficie y encoge las islas desproporcionadas; si aun así el mapa queda por debajo del
25 %, el horneado se detiene.

## Equipo, apoyos y muñecos (`equipo.py`, `rachas.py`, `dianas.py`)

Cada pieza que se mueve es un grupo con el origen en su bisagra; el juego la anima por código según el estado de la simulación. Lo que brilla o lleva el
color del equipo lo pone el juego encima (`client/src/render/entities/`).

| Qué | Cómo se mueve |
|---|---|
| Granadas | la mano enseña la que se lanza, saca la anilla y la suelta (`weapon/heldGrenade.ts`); en el aire salta la palanca |
| Mina, sensor, señuelo, botiquín, munición, barrera | se despliegan al apoyarse; la barrera se abolla y se agujerea según la vida que le queda |
| Torreta, dron de combate, cañonero | giran hacia donde han dado sus balas y retroceden en cada tiro (`EntityVisuals.fired`) |
| Drones y suministros | se inclinan con la velocidad; la caja baja en paracaídas |
| Bomba | plantada, abre la tapa y su pantalla enseña la cuenta real de la ronda |
| Muñecos | se estremecen hacia donde empuja la bala, guardan las marcas, caen sobre su bisagra y se levantan; los móviles van en vagoneta |

- La simulación lanza la granada al pulsar la tecla, pero la mano se abre 0,27 s después: hasta entonces la propia no se dibuja, y luego sale de la mano
  y alcanza a la simulada (`EntityVisuals.throwing`). Su recorrido real no cambia.
- La silueta del muñeco y sus zonas de impacto difieren como mucho 24 mm: las zonas son las mismas que las de un jugador.

## Primera persona: qué se anima

No se exportan los huesos de los brazos sino seis controles, y el juego resuelve los brazos con el mismo IK. Así un clip sirve para
cualquier fusil de cargador y se suma al balanceo, al retroceso y al apuntado (`client/src/render/fpClips.ts`).

| Control | Canales |
|---|---|
| `ctl_arma` | desplazamiento y giro respecto a la postura |
| `ctl_cargador` | desplazamiento y giro respecto a su alojamiento |
| `ctl_mano` | peso de la mano izquierda en el cargador (x), el bolsillo (y) y el retén del cierre (z) |
| `ctl_montar` | peso de la mano izquierda en la palanca de montar (x) |
| `ctl_palma` | gesto de la mano izquierda en sus propios ejes: la muñeca que llega tarde, la palmada, el gancho en la palanca |
| `ctl_piezas` | cierre (x), palanca de montar (y), gatillo (z) |

| Acción | Duración | Qué pasa |
|---|---|---|
| `FPS_Idle` | 9,6 s, bucle | respiración en ocho y pequeños ajustes de la mano |
| `FPS_Walk`, `FPS_Sprint` | 0,9 y 0,8 s, bucle | dos pasos con golpe hacia abajo en cada talón; el esprint lleva el arma cruzada y baja |
| `FPS_ADS_In` | 0,62 s | llega en 0,21 s y termina de asentarse |
| `FPS_Fire` | 0,46 s | golpe en 1-2 fotogramas y vuelta lenta: primero la boca, luego el cierre |
| `FPS_Reload_Tactical` | 2,2 s | guarda el cargador, mete otro corrigiendo la entrada y lo remata con la palma |
| `FPS_Reload_Empty` | 2,8 s | lo mismo, pero el vacío cae por su peso y el cierre se suelta de una palmada |
| `FPS_Inspect` | 4,4 s | un costado, giro de muñeca, el otro, y tira de la palanca para mirar la recámara |
| `FPS_Inspect_MagCheck` | 4,4 s | saca el cargador lo justo para ver el cartucho y lo devuelve de un golpe |

En las armas largas de cargador las dos inspecciones se alternan. Las demás usan de `FPS_Inspect` solo el movimiento del arma.

Las recargas también valen para subfusiles, bullpup y fusiles con palanca lateral: donde el AX-14 suelta el cierre de una palmada, estos tiran de la
palanca y la sueltan en la misma marca. Escopeta de corredera, ametralladoras, cerrojo, pistolas y revólver tienen su propia secuencia en
`viewmodel.ts`. Al disparar se mueve el cierre de cada arma; la palanca solo en las que la llevan unida a él. Una pistola vacía se queda abierta.

### Cómo se consigue el peso (`tools/blender/motion.py`)

1. Cada clip se escribe como unas pocas posturas de intención con su tiempo.
2. Un muelle por canal las persigue: el arma se pasa un poco, vuelve y se asienta. Los canales tienen distinta rigidez, así que no llegan a la vez.
3. Los golpes (talón, palmada, cierre) son impulsos y vibraciones que se apagan.
4. El resultado se ajusta a pocas claves Bézier con sus tiradores. `motion.audit` detiene la exportación si queda una sola clave lineal.

El único salto (`CONSTANT`) está en `FPS_Reload_Empty`: el cargador caído, ya fuera de cuadro, pasa a ser el nuevo.

En el juego, `client/src/render/stepClock.ts` da la fase del paso a la vez al arma, a la cámara y al sonido, y las transiciones entre
clips van por muelles.

`cues`, en `fp_anims.py`, marca los segundos en que suena cada gesto; el juego los lee del propio GLB.

## Tercera persona: el soldado

Las curvas salen de `locomotion.py`, todas Bézier. La pelvis cae sobre la pierna que pisa y sube más despacio; columna, pecho, cuello, cabeza,
arma y mochila la persiguen con muelles, cada uno más tarde que el anterior. El pie apoyado retrocede a la velocidad del suelo y la bota rueda
del talón a la puntera. `soldier_rig.py` mide cada acción (manos en el arma, deslizamiento de las botas, alcance de brazos y piernas, cierre del
bucle) y se detiene con error si algo se sale de tolerancia.

El juego no reproduce los huesos: `avatar/baked.ts` convierte cada acción en canales por fase, incluido el movimiento de `ctrl_arma`, y
`avatar.ts` resuelve brazos y piernas con IK. Si el brazo izquierdo no llega a la empuñadura, la mano retrocede por el arma, pero no la suelta.

Tras 1,4 s sin disparar ni apuntar, quien corre recoge el arma contra el pecho; al disparar vuelve a la postura de tiro. En el fusil de cerrojo y la
escopeta de corredera se ve a los demás accionar el arma tras cada tiro.

Límites conocidos: la bota es rígida, así que al despegar la puntera entra hasta 1,8 cm en el suelo; y en el deslizamiento, con la Kestrel V, la
mano izquierda queda a 2,3 cm del arma.

## Módulos del mapa

`client/src/render/props/modules.ts` decide qué módulo viste cada caja por su etiqueta y material, y la llena con copias que se estiran
entre 0,7 y 1,4 veces. El módulo ocupa la caja entera y la erosión va hacia dentro, así que lo que se ve coincide con lo que para las balas
salvo en las esquinas rotas (hasta unos 15 cm en la esquina superior del muro alto).

## Exportar a mano desde la interfaz

1. Aplicar posición, giro y escala (`Ctrl+A` → *All Transforms*).
2. *File → Export → glTF 2.0*, formato `GLB`, solo lo seleccionado, `+Y Up`; animación por pistas NLA; sin imágenes.
3. Pasar el resultado por `glbpack.pack` (última línea de cada script de exportación). El lector del juego solo admite lo que escribe ese paso:
   sin Draco, sin meshopt y con un único esqueleto.
