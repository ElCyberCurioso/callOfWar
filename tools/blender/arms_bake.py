"""Brazos en primera persona, paso 2: UV, materiales, horneado y GLB.  -> client/public/models/arms.*"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
import materials as M
import baking as K
import glbpack

T0 = time.time()
BUILD, OUT = os.path.join(zf.ROOT, 'art', 'build'), os.path.join(zf.ROOT, 'client', 'public', 'models')
bpy.ops.wm.open_mainfile(filepath=os.path.join(BUILD, 'arms.blend'))
SEP, UA, FA = 0.40, 0.42, 0.40
hc, lc = bpy.data.collections['Brazos_alta'], bpy.data.collections['Brazos_juego']
his = {o['part']: o for o in hc.objects}
lows = list(lc.objects)


def sleeve_uv(o):
    """Cada manga, abierta por detrás; la parte alta, que casi no se ve, ocupa menos."""
    p = zf.coords(o); me = o.data
    lay = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    uv = np.zeros((len(me.loops), 2))
    for f in me.polygons:
        q = p[list(f.vertices)]; k = 1 if q[0, 0] > 0 else -1
        a = np.arctan2(q[:, 0] - SEP * k, q[:, 2]); c = q.mean(0); r = np.arctan2(c[0] - SEP * k, c[2])
        a = np.where(a - r > np.pi, a - 2 * np.pi, np.where(a - r < -np.pi, a + 2 * np.pi, a))
        y = q[:, 1]; v = np.where(y > -0.30, -0.30 + (y + 0.30) * 0.45, y)
        uv[f.loop_start:f.loop_start + f.loop_total] = np.stack([a * 0.054 + 3 * k, v], 1)
    lay.data.foreach_set('uv', uv.ravel())


for o in lows:
    if o['part'] == 'Manga':
        sleeve_uv(o)
    elif o['unwrap']:
        K.smart_uv(o)
K.pack(lows, 0.0014, lambda o: 1.15 if o['mat'] == 'gloves' else 1.0)
mats = dict(
    uniform=M.surface('uniforme', 0.90, kind='cloth', dust=0.35), accent=M.surface('parche', 0.88, kind='cloth'), gloves=M.surface('guante', 0.87, kind='knit', dust=0.2),
    gear=M.surface('polimero', 0.60, kind='polymer', wear=0.45, dust=0.2), metal=M.surface('metal', 0.30, 1.0, kind='metal', wear=0.4), glass=M.surface('cristal', 0.10, kind='rubber'),
)
for o in his.values():
    o.data.materials.clear(); o.data.materials.append(mats[o['mat']])
for o in lows:
    o.hide_render = True
for n in ('Brazo',):
    if bpy.data.objects.get(n):
        bpy.data.objects[n].hide_render = True
K.ao_vertices(list(his.values()), 0.05, 24)
print(f'AO {time.time()-T0:.0f} s', flush=True)
EX = lambda o: 0.012 if o['part'] == 'Manga' else 0.0035
ims = K.bake([(his[o['part']], o, EX(o)) for o in lows], int(zf.arg('size', '2048')), 'arms', maxdist=0.03, margin=6)
for k, im in ims.items():
    im.filepath_raw = os.path.join(BUILD, f'arms_{k}.png'); im.file_format = 'PNG'; im.save(); im.pack()
gm = K.baked_material('Brazos', ims)
for o in lows:
    o.hide_render = False
    K.paint(o, o['color']); zf.shade_smooth(o)
    o.data.materials.clear(); o.data.materials.append(gm)
zf.save(os.path.join(BUILD, 'arms_baked.blend'))
print(f'HORNO {time.time()-T0:.0f} s', flush=True)

# ---------------------------------------------------------------- GLB
gmat, out = {}, []
for g in ('manga', 'mano'):
    cp = []
    for o in [o for o in lows if o['group'] == g]:
        c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c)
        k = o['mat'] if o['mat'] in ('uniform', 'gloves', 'accent') else 'gear'
        gmat.setdefault(k, None) or gmat.__setitem__(k, bpy.data.materials.new('m_' + k))
        c.data.materials.clear(); c.data.materials.append(gmat[k]); cp.append(c)
    out.append(zf.join(cp, g))
bpy.ops.object.select_all(action='DESELECT')
for o in out:
    o.select_set(True); bpy.context.view_layer.objects.active = o
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
raw = os.path.join(BUILD, 'arms_raw.glb')
bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_normals=True, export_tangents=False, export_materials='EXPORT', export_image_format='NONE',
                          export_vertex_color='NAME', export_vertex_color_name='Color', export_all_vertex_colors=False, export_skins=False, export_animations=False, export_morph=False, export_cameras=False, export_lights=False)
s = bpy.context.scene; tex = {}
for k, q in (('color', 84), ('normal', 88), ('orm', 78)):
    im = bpy.data.images.load(os.path.join(BUILD, f'arms_{k}.png')); im.colorspace_settings.name = 'Non-Color'
    s.render.image_settings.file_format = 'WEBP'; s.render.image_settings.quality = q; s.render.image_settings.color_mode = 'RGB'; s.view_settings.view_transform = 'Raw'
    tex[k] = f'arms_{k}.webp'; im.save_render(os.path.join(OUT, tex[k]), scene=s)
    print(f'  {tex[k]}: {os.path.getsize(os.path.join(OUT, tex[k]))//1024} KB')
print('EXPORTADO', glbpack.pack(raw, os.path.join(OUT, 'arms.glb'), tex, extras=dict(sep=SEP, ua=UA, fa=FA)), f'{time.time()-T0:.0f} s')
