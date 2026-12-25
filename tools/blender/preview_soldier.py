"""Render de comprobación del soldado horneado, con los tintes de un operador."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import zf
import baking as K

bpy.ops.wm.open_mainfile(filepath=os.path.join(zf.ROOT, 'art', 'build', 'soldier_baked.blend'))
LOOK = dict(skin=(0.62, 0.37, 0.27), eye=(1.25, 1.25, 1.25), cloth2=(0.24, 0.23, 0.17), uniform=(0.24, 0.23, 0.17), vest=(0.13, 0.12, 0.09), accent=(0.3, 0.28, 0.18), rel=(0.6, 0.07, 0.05), gloves=(0.08, 0.075, 0.07), metal=(0.5, 0.5, 0.5), gear=(1.25, 1.25, 1.25))
for o in bpy.data.collections['Equipo_alta'].objects:
    o.hide_render = True
for o in bpy.data.collections['Equipo_juego'].objects:
    o.hide_render = o['group'] in zf.arg('sin', '').split(',')
    K.paint(o, [a * b for a, b in zip(o['color'], LOOK[o['mat']])])
VIEWS = ((0.5, (0, 0.92, 0), 4.6), (0.35, (0, 1.25, 0), 1.7), (math.pi + 0.5, (0, 1.05, 0), 2.6), (0.5, (0, 1.60, 0.0), 1.15))
for i, (yaw, t, d) in enumerate(VIEWS):
    zf.studio(t, d, yaw=yaw, lens=75, samples=24, size=(760, 1000))
    zf.render(zf.arg('png').replace('.png', f'{i}.png'))
