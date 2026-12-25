"""Vista previa de piezas duras: -- blend=rifle alta=1 yaw=1.57,-1.2 png=ruta sin=miras,base_plus dist=1.6 at=0,0,.1 size=1500x640"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import zf
import materials as M

bpy.ops.wm.open_mainfile(filepath=os.path.join(zf.ROOT, 'art', 'build', zf.arg('blend', 'rifle') + '.blend'))
hi = zf.arg('alta', '1') == '1'
skip = set(zf.arg('sin', '').split(','))
only = set(filter(None, zf.arg('solo', '').split(',')))
mats = getattr(M, zf.arg('mats', 'gun'))()
for o in bpy.data.objects:
    if o.type != 'MESH':
        continue
    o.hide_render = (o.name.endswith('.hi') != hi) or o['group'] in skip or bool(only and o['group'] not in only)
    if o['mat'] in mats:
        o.data.materials.clear(); o.data.materials.append(mats[o['mat']])
w, h = map(int, zf.arg('size', '1500x640').split('x'))
at = [float(v) for v in zf.arg('at', '0,-0.02,0.1').split(',')]
for i, y in enumerate(zf.arg('yaw', '1.57').split(',')):
    zf.studio(at, float(zf.arg('dist', '1.9')), (w, h), float(y), float(zf.arg('pitch', '0.12')), 85, 40)
    w0 = bpy.context.scene.world; w0.use_nodes = True
    t = w0.node_tree; t.nodes.clear()
    # cielo de estudio en degradado: sin nada que reflejar el metal sale negro
    g = t.nodes.new('ShaderNodeTexGradient'); m = t.nodes.new('ShaderNodeMapping'); c = t.nodes.new('ShaderNodeTexCoord'); r = t.nodes.new('ShaderNodeValToRGB'); b = t.nodes.new('ShaderNodeBackground'); o = t.nodes.new('ShaderNodeOutputWorld')
    m.inputs['Rotation'].default_value = (0, 1.5708, 0); m.inputs['Location'].default_value = (0.5, 0, 0); m.inputs['Scale'].default_value = (0.5, 1, 1)
    r.color_ramp.elements[0].color = (0.03, 0.03, 0.03, 1); r.color_ramp.elements[1].color = (0.75, 0.8, 0.9, 1)
    t.links.new(c.outputs['Generated'], m.inputs[0]); t.links.new(m.outputs[0], g.inputs[0]); t.links.new(g.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], b.inputs[0]); t.links.new(b.outputs[0], o.inputs[0])
    b.inputs[1].default_value = 0.8
    for n, e in (('prev_key', 45), ('prev_fill', 14), ('prev_rim', 40)):
        bpy.data.objects[n].data.energy = e * (float(zf.arg('dist', '1.9')) / 2.6) ** 2
    zf.render(zf.arg('png') + f'{i}.png')
