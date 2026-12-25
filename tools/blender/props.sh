#!/usr/bin/env bash
# Elementos del mapa: modelado y física -> horneado -> GLB. BLENDER=ruta/al/ejecutable
set -eo pipefail
cd "$(dirname "$0")/../.."
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
run() { "$B" --background --factory-startup --python-exit-code 1 -P "tools/blender/$1" -- "${@:2}" | grep -E "PROPS|MONTON|UV|FIN|EXPORTADO|tri|webp|Error"; }
[ "$1" = "hornear" ] || run props.py
run hard_bake.py blend=props mats=props size=2048 dist=0.06 gap=0.02 margin=0.002 context=caja,caja_mil,sacos,muro
run hard_export.py blend=props lod=0
# escena para abrir y mirar: colección Alta (materiales procedurales) y Juego (malla y atlas horneado)
cp art/build/props_baked.blend art/elementos_mapa.blend
