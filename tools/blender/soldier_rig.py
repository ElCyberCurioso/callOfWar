"""Soldado, paso 4: esqueleto con IK, pesos y ciclos de animación.  -> art/soldado.blend

Mide manos, pies, rodillas y bucles de cada acción y termina con error si algo se sale de tolerancia."""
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
BUILD = os.path.join(zf.ROOT, 'art', 'build')
bpy.ops.wm.open_mainfile(filepath=os.path.join(BUILD, 'soldier_baked.blend'))
s = bpy.context.scene
s.render.fps = 60
for o in list(bpy.data.collections['Equipo_alta'].objects):
    bpy.data.objects.remove(o)
bpy.data.collections.remove(bpy.data.collections['Equipo_alta'])
low = bpy.data.collections['Equipo_juego']; low.name = 'Soldado'
arm = R.armature()
for o in low.objects:
    R.skin(o, arm)


def rifle():
    """El AX-14 en las manos, solo para ver los agarres al animar: no se exporta con el soldado."""
    path = os.path.join(BUILD, 'rifle.blend')
    if not os.path.exists(path):
        return
    with bpy.data.libraries.load(path) as (src, dst):
        dst.collections = ['Arma_juego']
    col = zf.collection('Arma'); got = dst.collections[0]
    objs = [o for o in got.objects if o.type == 'MESH']
    for o in objs:
        col.objects.link(o)
        o.hide_render = o.hide_viewport = False
        o.data.materials.clear()
    bpy.data.collections.remove(got)
    o = zf.join(objs, 'Fusil')
    old = o.data; o.data = old.copy(); bpy.data.meshes.remove(old); o.data.name = 'Fusil'      # la copia olvida de qué fichero vino
    zf.set_coords(o, zf.coords(o) + L.POCKET - L.BUTT)
    m = bpy.data.materials.new('fusil'); m.diffuse_color = (0.03, 0.03, 0.033, 1)
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = m.diffuse_color; b.inputs['Roughness'].default_value = 0.5
    o.data.materials.append(m)
    for k in list(o.keys()):
        del o[k]
    o.vertex_groups.clear()
    o.vertex_groups.new(name='ctrl_arma').add(range(len(o.data.vertices)), 1.0, 'REPLACE')
    o.parent = arm
    o.modifiers.new('Esqueleto', 'ARMATURE').object = arm


rifle()
acts = [L.idle(arm), L.idle(arm, L.CROUCH)] + [L.build(arm, n) for n in L.CLIPS]
shown = [(m, m.show_viewport) for o in low.objects for m in o.modifiers]
for m, _ in shown:   # para medir solo hace falta el esqueleto
    m.show_viewport = False
L.check(arm, acts)
for m, on in shown:
    m.show_viewport = on
arm.animation_data.action = acts[0][0]
s.frame_start, s.frame_end = 0, acts[0][1]
s.frame_set(0)
bpy.ops.outliner.orphans_purge(do_recursive=True)
zf.save(os.path.join(zf.ROOT, 'art', 'soldado.blend'))
print(f'FIN RIG {len(arm.data.bones)} huesos, {len(acts)} acciones, {time.time()-T0:.0f} s')
