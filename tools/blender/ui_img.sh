#!/usr/bin/env bash
# Imágenes de los menús.  BLENDER=ruta  HILOS=n  ui_img.sh [rachas armas accesorios equipo habilidades capturas]
# `capturas` necesita los PNG de `node tools/ui_shots.mjs <carpeta>`:  PNG=<carpeta> ui_img.sh capturas
set -eo pipefail
cd "$(dirname "$0")/../.."
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
W="${*:-rachas armas accesorios equipo habilidades}"
"$B" --background --factory-startup --threads "${HILOS:-0}" --python-exit-code 1 -P tools/blender/ui_img.py -- "lote=${W// /,}" ${PNG:+"png=$PNG"} ${SOLO:+"solo=$SOLO"} ${TMPIMG:+"tmp=$TMPIMG"} 2>&1 | grep -E "IMG|Error|File \"D|line [0-9]"
