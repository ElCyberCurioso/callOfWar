#!/usr/bin/env bash
# Armas de guns.py: piezas -> horneado -> GLB, varias a la vez. BLENDER=ruta  JOBS=n  PASO=piezas|todo
#   guns.sh [arma ...]      (sin nombres, las 17)
set -eo pipefail
cd "$(dirname "$0")/../.."
export B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}" PASO="${PASO:-todo}"
[ $# -gt 0 ] || set -- halcyon_g3 vectoris sentinel_sd8 longinus_sa50 corvus_c5 phantom_12 vx9 wraith_5 nox_s7 kestrel_v atlas_r striker_m3 bastion_lm5 anvil_hg sparrow_p9 raven_k2 hades_44
one() {
  set -eo pipefail
  run() { "$B" --background --factory-startup --python-exit-code 1 -P "tools/blender/$1" -- "${@:2}" 2>&1 | grep -E "^ARMA|FIN|EXPORTADO|Error|File \"D" | sed "s/^/[$W] /"; }
  W=$1
  run guns.py arma=$W
  [ "$PASO" = piezas ] && return
  run hard_bake.py blend=$W size=1024 context=fijo,silenciador,canon,empunadura,culata,cargador,cerrojo,palanca,gatillo,apagallamas,tubo margin=0.0022
  run hard_export.py blend=$W pintura=body
  run lo_maps.py blend=$W
}
export -f one
printf '%s\n' "$@" | xargs -P "${JOBS:-5}" -I{} bash -c 'one {}'
