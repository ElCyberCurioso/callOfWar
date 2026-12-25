#!/usr/bin/env bash
# Fusil completo: piezas -> horneado -> GLB. BLENDER=ruta/al/ejecutable
set -eo pipefail
cd "$(dirname "$0")/../.."
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
run() { "$B" --background --factory-startup --python-exit-code 1 -P "tools/blender/$1" -- "${@:2}" | grep -E "FUSIL|FIN|EXPORTADO|webp|Error"; }
run rifle.py
run hard_bake.py blend=rifle size=2048 context=fijo,canon,empunadura,culata,cargador,cerrojo,palanca,gatillo,apagallamas
run hard_export.py blend=rifle pintura=body
run lo_maps.py blend=rifle
