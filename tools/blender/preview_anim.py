"""Hoja de fotogramas de una acción: -- accion=Soldier_Run png=salida.png [yaw=1.57] [n=8]"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
import baking as K

bpy.ops.wm.open_mainfile(filepath=os.path.join(zf.ROOT, 'art', zf.arg('blend', 'soldado') + '.blend'))
LOOK = dict(skin=(0.62, 0.37, 0.27), eye=(1.25, 1.25, 1.25), cloth2=(0.24, 0.23, 0.17), uniform=(0.24, 0.23, 0.17), vest=(0.13, 0.12, 0.09), accent=(0.3, 0.28, 0.18), rel=(0.6, 0.07, 0.05), gloves=(0.08, 0.075, 0.07), metal=(0.5, 0.5, 0.5), gear=(1.25, 1.25, 1.25))
for o in bpy.data.objects:
    if o.type == 'MESH' and 'mat' in o:
        K.paint(o, [a * b for a, b in zip(o['color'], LOOK[o['mat']])])
        o.hide_render = o['group'] == zf.arg('sin', 'pasamontanas')
arm = bpy.data.objects['Soldado_rig']
s = bpy.context.scene
N = int(zf.arg('n', '8'))
yaw = float(zf.arg('yaw', '1.57'))
tiles = []
zf.studio((0, 0.92, 0), 5.2, yaw=yaw, lens=75, samples=6, size=(300, 480))
for name in zf.arg('accion').split(','):
    act = bpy.data.actions[name]
    arm.animation_data.action = act
    row = []
    for i in range(N):
        f = act.frame_start + (act.frame_end - act.frame_start) * i / N
        s.frame_set(int(f), subframe=f % 1)
        p = zf.arg('png').replace('.png', f'_{i}.png'); zf.render(p)
        im = bpy.data.images.load(p); a = np.empty(300 * 480 * 4, np.float32); im.pixels.foreach_get(a); row.append(a.reshape(480, 300, 4)); bpy.data.images.remove(im); os.remove(p)
    tiles.append(np.concatenate(row, 1))
a = np.concatenate(tiles[::-1], 0)
im = bpy.data.images.new('hoja', a.shape[1], a.shape[0]); im.pixels.foreach_set(a.ravel()); im.filepath_raw = zf.arg('png'); im.file_format = 'PNG'; im.save()
