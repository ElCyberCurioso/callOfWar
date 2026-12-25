#!/usr/bin/env bash
# Muñecos del campo de tiro: piezas -> horneado -> GLB, como pack.sh pero con los acabados de dianas_mats.py.
#   PASO=piezas|hornear|todo  HILOS=n  dianas.sh [size=2048 ...]
set -eo pipefail
cd "$(dirname "$0")/../.."
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
run() { "$B" --background --factory-startup --threads "${HILOS:-0}" --python-exit-code 1 -P "tools/blender/$1" -- "${@:2}" 2>&1 | grep -E "LOTE|UV|HORNO|FIN|EXPORTADO|triángulos|webp|Error|File \"D"; }
[ "${PASO:-todo}" = hornear ] || run dianas.py
[ "${PASO:-todo}" = piezas ] && exit
run dianas_mats.py paso=hard_bake.py blend=dianas size=2048 gap=0.02 dist=0.03 context=todo margin=0.0025 "$@"
run hard_export.py blend=dianas lod=0 "$@"
run lo_maps.py blend=dianas
