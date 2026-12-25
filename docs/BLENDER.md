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

- `art/soldado.blend`: soldado, `Armature` con IK en brazos y piernas, y seis acciones (reposo, cuclillas, andar, correr, esprintar, agachado).
- `art/fusil_fp.blend`: fusil por piezas y brazos con IK vistos desde la cámara del jugador. Las cuatro acciones van seguidas en la línea
  de tiempo, con marcadores en cada gesto (`magOut`, `magIn`, `bolt`).
- `art/elementos_mapa.blend`: módulos con la malla de alta (colección `Alta`, materiales procedurales) y la de juego (`Juego`).

## Primera persona: qué se anima

No se exportan los huesos de los brazos sino cuatro controles, y el juego resuelve los brazos con el mismo IK. Así un clip sirve para
cualquier fusil de cargador y se suma al balanceo, al retroceso y al apuntado (`client/src/render/fpClips.ts`).

| Control | Canales |
|---|---|
| `ctl_arma` | desplazamiento y giro respecto a la postura |
| `ctl_cargador` | desplazamiento y giro respecto a su alojamiento |
| `ctl_mano` | peso de la mano izquierda en el cargador (x), el bolsillo (y) y el retén del cierre (z) |
| `ctl_piezas` | cierre (x), palanca de montar (y), gatillo (z) |

`cues`, en `fp_anims.py`, marca los segundos en que suena cada gesto; el juego los lee del propio GLB.

## Módulos del mapa

`client/src/render/props/modules.ts` decide qué módulo viste cada caja por su etiqueta y material, y la llena con copias que se estiran
entre 0,7 y 1,4 veces. El módulo ocupa la caja entera y la erosión va hacia dentro, así que lo que se ve coincide con lo que para las balas
salvo en las esquinas rotas (hasta unos 15 cm en la esquina superior del muro alto).

## Exportar a mano desde la interfaz

1. Aplicar posición, giro y escala (`Ctrl+A` → *All Transforms*).
2. *File → Export → glTF 2.0*, formato `GLB`, solo lo seleccionado, `+Y Up`; animación por pistas NLA; sin imágenes.
3. Pasar el resultado por `glbpack.pack` (última línea de cada script de exportación). El lector del juego solo admite lo que escribe ese paso:
   sin Draco, sin meshopt y con un único esqueleto.
