"""Superficie dura, paso 2: UV, materiales y horneado de art/build/<blend>.blend  -> <blend>_baked.blend y texturas.

    -- blend=rifle size=2048 mats=gun context=fijo,canon ex=0.0025 dist=0.008
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import zf
import materials as M
import baking as K

T0 = time.time()
NAME = zf.arg('blend', 'rifle')
BUILD = os.path.join(zf.ROOT, 'art', 'build')
bpy.ops.wm.open_mainfile(filepath=os.path.join(BUILD, NAME + '.blend'))
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
his = {o['part']: o for o in meshes if o.name.endswith('.hi')}
lows = [o for o in meshes if o.name.endswith('.low')]
mats = getattr(M, zf.arg('mats', 'gun'))()
for o in his.values():
    K.finish_normals(o, 0.62)
    # las piezas de varios materiales traen una ranura provisional 'k:<nombre>' por cada uno
    if o.data.materials and o.data.materials[0] and o.data.materials[0].name.startswith('k:'):
        for i, m in enumerate(list(o.data.materials)):
            o.data.materials[i] = mats[m.name[2:].split('.')[0]]
    else:
        o.data.materials.clear(); o.data.materials.append(mats[o['mat']])
for o in lows:
    K.finish_normals(o, 1.05)
    K.triangulate(o)
    K.drop_slivers(o)
    K.smart_uv(o, 1.1)
    o.hide_render = True
K.pack(lows, float(zf.arg('margin', '0.0014')), lambda o: o.get('density', 1.0))
print(f'UV {time.time()-T0:.0f} s', flush=True)
ctx = set(zf.arg('context', '').split(','))
ex = float(zf.arg('ex', '0.0025'))
ims = K.bake([(his[o['part']], o, o.get('ex', ex)) for o in lows], int(zf.arg('size', '2048')), NAME, ex, float(zf.arg('dist', '0.008')),
             margin=5, context=[o for o in his.values() if o['group'] in ctx or 'todo' in ctx], samples=int(zf.arg('samples', '3')), gap=float(zf.arg('gap', '0.001')))
for k, im in ims.items():
    im.filepath_raw = os.path.join(BUILD, f'{NAME}_{k}.png'); im.file_format = 'PNG'; im.save(); im.pack()
gm = K.baked_material(NAME, ims)
for o in lows:
    o.hide_render = False
    K.paint(o, (1, 1, 1))
    o.data.materials.clear(); o.data.materials.append(gm)
for o in his.values():
    o.hide_render = True
zf.save(os.path.join(BUILD, NAME + '_baked.blend'))
print(f'FIN {time.time()-T0:.0f} s', flush=True)
