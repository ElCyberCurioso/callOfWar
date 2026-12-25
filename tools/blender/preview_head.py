"""Comprobación rápida de la cabeza: -- png=salida.png sin=grupo,grupo"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import zf

bpy.ops.wm.open_mainfile(filepath=os.path.join(zf.ROOT, 'art', 'build', 'gear.blend'))
hide = set(zf.arg('sin', '').split(','))
base = dict(uniform=(0.16, 0.155, 0.12), vest=(0.085, 0.08, 0.06), accent=(0.2, 0.19, 0.12), rel=(0.5, 0.06, 0.04), metal=(0.7, 0.7, 0.7), gear=(1, 1, 1), skin=(0.62, 0.37, 0.27), eye=(1, 1, 1), cloth2=(0.16, 0.155, 0.12), gloves=(0.05, 0.05, 0.045))
for o in list(bpy.data.objects):
    if o.type != 'MESH':
        continue
    o.hide_render = bool(o.name in bpy.data.collections['Equipo_juego'].objects or o['group'] in hide or (o['group'] == 'cuerpo' and zf.coords(o)[:, 1].min() < 1.25))
    if o.hide_render:
        continue
    m = bpy.data.materials.new(o.name); m.use_nodes = True
    t = m.node_tree; n = t.nodes['Principled BSDF']
    col = [a * b for a, b in zip(base[o['mat']], o['color'])]
    n.inputs['Base Color'].default_value = (*col, 1)
    n.inputs['Roughness'].default_value = {'skin': 0.48, 'eye': 0.08, 'gear': 0.55, 'metal': 0.3}.get(o['mat'], 0.88)
    n.inputs['Metallic'].default_value = float(o['mat'] == 'metal')
    if o['mat'] in ('skin', 'eye'):
        a = t.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'zona'
        v = t.nodes.new('ShaderNodeVectorMath'); v.operation = 'MULTIPLY'; v.inputs[1].default_value = col
        t.links.new(a.outputs['Color'], v.inputs[0]); t.links.new(v.outputs[0], n.inputs['Base Color'])
        if o['mat'] == 'skin':
            n.inputs['Subsurface Weight'].default_value = 0.15; n.inputs['Subsurface Radius'].default_value = (1, 0.35, 0.2); n.inputs['Subsurface Scale'].default_value = 0.008
    o.data.materials.clear(); o.data.materials.append(m)
for i, yaw in enumerate((0.45, 1.5, math.pi + 0.5)):
    zf.studio((0, 1.63, 0.01), 0.95, yaw=yaw, lens=75, samples=24, size=(620, 720))
    zf.render(zf.arg('png').replace('.png', f'{i}.png'))
