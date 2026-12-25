#!/usr/bin/env bash
# Brazos en primera persona: mangas y guantes -> horneado -> GLB. BLENDER=ruta/al/ejecutable
set -eo pipefail
cd "$(dirname "$0")/../.."
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
for s in arms.py arms_bake.py; do "$B" --background --factory-startup --python-exit-code 1 -P "tools/blender/$s" | grep -E "TELA|BRAZOS|HORNO|EXPORTADO|webp|Error"; done
