"""Soldado, paso 4: esqueleto con IK, pesos y ciclos de animación.  -> art/soldado.blend"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
import baking as K
import locomotion as L
import rig as R

T0 = time.time()
bpy.ops.wm.open_mainfile(filepath=os.path.join(zf.ROOT, 'art', 'build', 'soldier_baked.blend'))
s = bpy.context.scene
s.render.fps = 60
for o in list(bpy.data.collections['Equipo_alta'].objects):
    bpy.data.objects.remove(o)
bpy.data.collections.remove(bpy.data.collections['Equipo_alta'])
low = bpy.data.collections['Equipo_juego']; low.name = 'Soldado'
arm = R.armature()
for o in low.objects:
    R.skin(o, arm)
acts = [L.idle(arm), L.idle(arm, 'cuclillas')] + [L.build(arm, n) for n in L.CLIPS]
arm.animation_data.action = acts[0][0]
s.frame_start, s.frame_end = 0, 360
bpy.ops.outliner.orphans_purge(do_recursive=True)
zf.save(os.path.join(zf.ROOT, 'art', 'soldado.blend'))
print(f'RIG {len(arm.data.bones)} huesos, {len(acts)} acciones, {time.time()-T0:.0f} s')
