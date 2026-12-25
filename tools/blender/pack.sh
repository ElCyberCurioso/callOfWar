#!/usr/bin/env bash
# Lotes hechos con pack.py: piezas -> horneado -> GLB.  BLENDER=ruta  PASO=piezas|hornear|todo  HILOS=n
#   pack.sh accesorios|equipo|rachas|dianas [size=2048 lod=0 dist=0.008 ...]
set -eo pipefail
cd "$(dirname "$0")/../.."
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
W=$1; shift
run() { "$B" --background --factory-startup --threads "${HILOS:-0}" --python-exit-code 1 -P "tools/blender/$1" -- "${@:2}" 2>&1 | grep -E "LOTE|HORNO|FIN|UV|El mapa|EXPORTADO|triángulos|webp|Error|File \"D"; }
[ "${PASO:-todo}" = hornear ] || run "$W.py"
[ "${PASO:-todo}" = piezas ] && exit
run hard_bake.py blend=$W size=2048 gap=0.02 context=todo "$@"
run hard_export.py blend=$W lod=0 "$@"
run lo_maps.py blend=$W
