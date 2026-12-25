"""Soldado, paso 5: mallas por grupo, LOD, GLB y texturas.  -> client/public/models/soldier.glb + *.webp"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
import glbpack
import locomotion as L

OUT = os.path.join(zf.ROOT, 'client', 'public', 'models')
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.join(zf.ROOT, 'art', 'soldado.blend'))
arm = bpy.data.objects['Soldado_rig']
col = bpy.data.collections['Soldado']
mats = {}


def group(objs, name, tris=None):
    cp = []
    for o in objs:
        c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c)
        key = o['mat']
        if key not in mats:
            mats[key] = bpy.data.materials.new('m_' + key)
        c.data.materials.clear(); c.data.materials.append(mats[key])
        if tris:   # las piezas pequeñas desaparecen de lejos
            p = zf.coords(c); n = sum(len(f.vertices) - 2 for f in c.data.polygons)
            if (p.max(0) - p.min(0)).max() < 0.05 or o['part'].startswith(('mano_R_', 'mano_L_', 'cordones', 'cable', 'antena')):
                bpy.data.objects.remove(c); continue
            m = c.modifiers.new('Decimate', 'DECIMATE'); m.ratio = max(tris, 12 / n)
            bpy.ops.object.select_all(action='DESELECT'); c.select_set(True); bpy.context.view_layer.objects.active = c
            bpy.ops.object.modifier_move_to_index(modifier='Decimate', index=0)
            bpy.ops.object.modifier_apply(modifier='Decimate')
        cp.append(c)
    o = zf.join(cp, name)
    o.parent = arm
    n = sum(len(f.vertices) - 2 for f in o.data.polygons)
    print(f'  {name}: {n} triángulos, {len(o.data.materials)} materiales')
    return o


src = [o for o in col.objects if o.type == 'MESH']
out = []
for g in sorted({o['group'] for o in src}):
    s = [o for o in src if o['group'] == g]
    out.append(group(s, g))
    out.append(group(s, g + '@1', 0.17 if g == 'cuerpo' else 0.14))
for o in src:
    o.hide_set(True); o.hide_render = True
bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
for o in out:
    o.select_set(True)
bpy.context.view_layer.objects.active = arm
raw = os.path.join(zf.ROOT, 'art', 'build', 'soldier_raw.glb')
bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_normals=True, export_tangents=False, export_materials='EXPORT', export_image_format='NONE',
                          export_vertex_color='NAME', export_vertex_color_name='Color', export_all_vertex_colors=False, export_skins=True, export_def_bones=True, export_influence_nb=4, export_animations=True, export_animation_mode='ACTIONS',
                          export_force_sampling=True, export_optimize_animation_size=False, export_reset_pose_bones=True, export_morph=False, export_cameras=False, export_lights=False)
tex = {}
for k in ('color', 'normal', 'orm'):
    im = bpy.data.images.load(os.path.join(zf.ROOT, 'art', 'build', f'soldier_{k}.png'))
    im.colorspace_settings.name = 'Non-Color'
    s = bpy.context.scene
    s.render.image_settings.file_format = 'WEBP'; s.render.image_settings.quality = {'color': 84, 'normal': 88, 'orm': 78}[k]
    s.render.image_settings.color_mode = 'RGB'
    s.view_settings.view_transform = 'Raw'   # los PNG ya llevan su codificación (el color, sRGB)
    tex[k] = f'soldier_{k}.webp'
    im.save_render(os.path.join(OUT, tex[k]), scene=s)
    print(f'  {tex[k]}: {os.path.getsize(os.path.join(OUT, tex[k]))//1024} KB')
info = glbpack.pack(raw, os.path.join(OUT, 'soldier.glb'), tex, lambda n: 6 if n in (L.IDLE, L.CROUCH) else 1, ('pelvis', 'ctrl_arma'),
                    extras=dict(clips={n: dict(stride=c['L'], speed=c['v'], duty=c['duty']) for n, c in L.CLIPS.items()}, colorGamma=2))
print('EXPORTADO', info)
