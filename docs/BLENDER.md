# Modelos y animaciones de Blender

Todo sale de los scripts de `tools/blender/` (Blender 5.3, sin complementos ni recursos externos). Cambiar un modelo es cambiar su script
y volver a ejecutarlo. `art/*.blend` son las escenas para abrir y mirar; `art/build/` son pasos intermedios y no se versiona.

## Regenerar

En Git Bash, desde la raíz. Si Blender no está en su carpeta habitual: `export BLENDER=/ruta/a/blender.exe`.

| Qué | Comando | Resultado en `client/public/models/` |
|---|---|---|
| Fusil AX-14 | `bash tools/blender/rifle.sh` | `rifle.glb` + 3 WebP |
| Brazos | `bash tools/blender/arms.sh` | `arms.glb` + 3 WebP |
| Elementos del mapa | `bash tools/blender/props.sh` | `props.glb` + 3 WebP |
| Animaciones en primera persona | `blender --background --factory-startup -P tools/blender/fp_anims.py` | `fpanim.glb` |
| Soldado | `bash tools/blender/soldier.sh` | `soldier.glb` + 3 WebP |

Los pasos son siempre los mismos: malla de alta y de juego → UV y horneado → GLB. `glbpack.py` cuantiza la geometría y las curvas.
`client/src/render/models.test.ts` comprueba los ficheros exportados (`npm test`).

## Escenas

- `art/soldado.blend`: soldado, `Armature` con IK en brazos y piernas, el AX-14 en las manos (colección `Arma`, no se exporta) y seis acciones a
  60 fps: `Soldier_Idle`, `Soldier_Crouch_Idle`, `Soldier_Walk`, `Soldier_Run`, `Soldier_Sprint` y `Soldier_Crouch_Walk`.
- `art/fusil_fp.blend`: fusil por piezas y brazos con IK vistos desde la cámara del jugador. Las nueve acciones `FPS_*` van seguidas en la
  línea de tiempo, con marcadores en cada gesto (`magOut`, `magIn`, `slap`, `pull`, `bolt`).
- `art/elementos_mapa.blend`: módulos con la malla de alta (colección `Alta`, materiales procedurales) y la de juego (`Juego`).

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

En los fusiles de cargador las dos inspecciones se alternan. Las demás armas usan de `FPS_Inspect` solo el movimiento del arma.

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
