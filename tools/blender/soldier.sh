#!/usr/bin/env bash
# Soldado completo: tela -> equipo -> horneado -> esqueleto y ciclos -> GLB. BLENDER=ruta/al/ejecutable
set -eo pipefail
cd "$(dirname "$0")/../.."
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
run() { "$B" --background --factory-startup --python-exit-code 1 -P "tools/blender/$1" -- "${@:2}" | grep -E "TELA|FIN|EXPORTADO|webp|Error"; }
run soldier_cloth.py part=jacket
run soldier_cloth.py part=trousers
run soldier_gear.py
run soldier_bake.py
run soldier_rig.py
run soldier_export.py
