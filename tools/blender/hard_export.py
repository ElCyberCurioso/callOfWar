"""Superficie dura, paso 3: mallas por grupo, LOD, GLB y texturas.  -> client/public/models/<blend>.glb + *.webp

    -- blend=rifle lod=0.22 pintura=body

Con lod=0 no hay versión simplificada. `ox` devuelve la pieza al origen, `dup` añade su copia girada 180 grados y los
montones de la escena se arman con copias de los trozos sueltos.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
import zf
import glbpack

NAME = zf.arg('blend', 'rifle')
OUT = os.path.join(zf.ROOT, 'client', 'public', 'models')
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.join(zf.ROOT, 'art', 'build', NAME + '_baked.blend'))
paint = set(filter(None, zf.arg('pintura', '').split(',')))     # acabados que el juego puede repintar (camuflajes)
lod = float(zf.arg('lod', '0.22'))
mats = {k: bpy.data.materials.new('m_' + k) for k in ('gun', 'body')}
src = [o for o in bpy.data.objects if o.type == 'MESH' and o.name.endswith('.low')]


def copies(objs):
    for o in objs:
        for turn in ((False, True) if o.get('dup') else (False,)):
            c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c)
            if o.get('ox'):
                zf.place(c, (-o['ox'], 0, 0))
            if turn:
                zf.place(c, (0, 0, 0), np.diag((-1.0, 1.0, -1.0)))
            yield o, c


def tidy(o):
    """Topología limpia: fuera triángulos sin área y vértices sueltos."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.dissolve_degenerate(bm, dist=2e-6, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_area() < 1e-12], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(o.data); bm.free()


def group(objs, name, ratio=None):
    cp = []
    for o, c in copies(objs):
        c.data.materials.clear(); c.data.materials.append(mats['body' if o['mat'] in paint else 'gun'])
        if ratio:
            p = zf.coords(c); n = sum(len(f.vertices) - 2 for f in c.data.polygons)
            if (p.max(0) - p.min(0)).max() < 0.018:
                bpy.data.objects.remove(c); continue
            m = c.modifiers.new('Decimate', 'DECIMATE'); m.ratio = min(1.0, max(ratio, 40 / n)); m.use_symmetry = False
            zf.apply_mods(c)
        cp.append(c)
    if not cp:
        return None
    o = zf.join(cp, name)
    # Ctrl+A: posición, giro y escala aplicados
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    tidy(o)
    n = sum(len(f.vertices) - 2 for f in o.data.polygons)
    print(f'  {name}: {n} triángulos')
    return o


out = []
for g in sorted({o['group'] for o in src}):
    s = [o for o in src if o['group'] == g]
    out += [group(s, g), group(s, g + '@1', lod) if lod else None]
for name, items in json.loads(bpy.context.scene.get('montones', '{}')).items():
    cp = []
    for k, *m in items:
        m = np.array(m).reshape(3, 4)
        if abs(m[0, 3]) > 0.95 or -m[1, 3] > 0.9:     # el que ha rodado lejos del montón
            continue
        for _, c in copies([o for o in src if o['group'] == f'escombro{k}']):
            p = zf.B(zf.coords(c)) @ m[:, :3].T + m[:, 3]
            zf.set_coords(c, zf.G(p)); c.data.materials.clear(); c.data.materials.append(mats['gun']); cp.append(c)
    o = zf.join(cp, name); out.append(o)
    print(f'  {name}: {sum(len(f.vertices) - 2 for f in o.data.polygons)} triángulos')
bpy.ops.object.select_all(action='DESELECT')
for o in out:
    if o:
        o.select_set(True); bpy.context.view_layer.objects.active = o
raw = os.path.join(zf.ROOT, 'art', 'build', NAME + '_raw.glb')
bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_normals=True, export_tangents=False, export_materials='EXPORT', export_image_format='NONE',
                          export_vertex_color='NONE', export_skins=False, export_animations=False, export_morph=False, export_cameras=False, export_lights=False)
tex = {}
s = bpy.context.scene
for k, q in (('color', 86), ('normal', 90), ('orm', 80)):
    im = bpy.data.images.load(os.path.join(zf.ROOT, 'art', 'build', f'{NAME}_{k}.png')); im.colorspace_settings.name = 'Non-Color'
    s.render.image_settings.file_format = 'WEBP'; s.render.image_settings.quality = q; s.render.image_settings.color_mode = 'RGB'
    s.view_settings.view_transform = 'Raw'   # los PNG ya llevan su codificación (el color, sRGB)
    tex[k] = f'{NAME}_{k}.webp'
    im.save_render(os.path.join(OUT, tex[k]), scene=s)
    print(f'  {tex[k]}: {os.path.getsize(os.path.join(OUT, tex[k]))//1024} KB')
print('EXPORTADO', glbpack.pack(raw, os.path.join(OUT, NAME + '.glb'), tex))
