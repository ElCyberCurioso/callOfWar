"""Utilidades comunes de los modelos de ZERO FRONT en Blender.

Todo se describe en el espacio del JUEGO (metros, +X derecha, +Y arriba, +Z delante) y `B()` lo pasa al de Blender
(Z arriba, el personaje mira a -Y), que es el que espera el exportador glTF.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TAU = math.pi * 2


def B(p):
    """Juego -> Blender, para un punto o un array (n, 3)."""
    a = np.asarray(p, dtype=float)
    return np.stack([-a[..., 0], -a[..., 2], a[..., 1]], axis=-1)


def G(p):
    """Blender -> juego."""
    a = np.asarray(p, dtype=float)
    return np.stack([-a[..., 0], a[..., 2], -a[..., 1]], axis=-1)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.unit_settings.system = 'METRIC'
    s.render.fps = 30
    return s


def collection(name, parent=None):
    c = bpy.data.collections.get(name)
    if not c:
        c = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(c)
    return c


def mesh_object(name, verts, faces, coll=None, smooth=True):
    """Objeto de malla con vértices en espacio de juego. La conversión es una reflexión: se invierten las caras."""
    me = bpy.data.meshes.new(name)
    me.from_pydata(B(verts).tolist(), [], [tuple(reversed(f)) for f in faces])
    me.validate()
    o = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(o)
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    return o


def activate(o):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def apply_mods(o):
    activate(o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def join(objs, name):
    objs = [o for o in objs if o]
    activate(objs[0])
    for o in objs[1:]:
        o.select_set(True)
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.object
    o.name = o.data.name = name
    return o


def coords(o):
    """Vértices en espacio de juego (n, 3)."""
    n = len(o.data.vertices)
    a = np.empty(n * 3)
    o.data.vertices.foreach_get('co', a)
    return G(a.reshape(n, 3))


def set_coords(o, p):
    o.data.vertices.foreach_set('co', B(p).ravel())
    o.data.update()


def normals(o):
    n = len(o.data.vertices)
    a = np.empty(n * 3)
    o.data.vertices.foreach_get('normal', a)
    return G(a.reshape(n, 3))


def smoothstep(a, b, x):
    t = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def resample(rows, step):
    """Interpola filas de parámetros (la primera columna es la abscisa) con Catmull-Rom."""
    rows = np.asarray(rows, dtype=float)
    out = []
    for i in range(len(rows) - 1):
        p0, p1, p2, p3 = rows[max(i - 1, 0)], rows[i], rows[i + 1], rows[min(i + 2, len(rows) - 1)]
        n = max(1, int(math.ceil(abs(p2[0] - p1[0]) / step)))
        for k in range(n):
            t = k / n
            v = 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3)
            v[0] = p1[0] + (p2[0] - p1[0]) * t
            out.append(v)
    out.append(rows[-1])
    return np.array(out)


def loft(name, rows, origin, axis, right, nu=48, step=0.01, coll=None, caps=True, disp=None):
    """Tubo a lo largo de `axis` desde `origin`.

    filas: (s, a, b_delante, b_detrás, dx, dz, exponente): distancia, semiejes y desplazamiento del centro.
    `right` marca el semieje `a`; el semieje `b` es perpendicular a los dos (hacia +Z si se puede).
    """
    ax = np.asarray(axis, float); ax /= np.linalg.norm(ax)
    rt = np.asarray(right, float); rt -= ax * rt.dot(ax); rt /= np.linalg.norm(rt)
    fw = np.cross(ax, rt)
    if fw[2] < 0:
        fw = -fw
    r = resample(rows, step)
    verts, faces = [], []
    for s, a, bf, bb, dx, dz, n in r:
        c = np.asarray(origin, float) + ax * s + rt * dx + fw * dz
        for i in range(nu):
            t = i / nu * TAU
            ct, st = math.cos(t), math.sin(t)
            e = 2 / n
            x = math.copysign(abs(ct) ** e, ct) * a
            z = math.copysign(abs(st) ** e, st) * (bf if st >= 0 else bb)
            if disp:
                k = 1 + disp(t, s)
                x *= k; z *= k
            verts.append(c + rt * x + fw * z)
    m = len(r)
    for j in range(m - 1):
        for i in range(nu):
            k = (i + 1) % nu
            faces.append((j * nu + i, j * nu + k, (j + 1) * nu + k, (j + 1) * nu + i))
    if caps:
        faces.append(tuple(reversed(range(nu))))
        faces.append(tuple((m - 1) * nu + i for i in range(nu)))
    o = mesh_object(name, verts, faces, coll)
    recalc(o)
    return o


def recalc(o):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free(); o.data.update()


def voxel(o, size, smooth_iter=0, factor=0.5):
    activate(o)
    o.data.remesh_voxel_size = size
    o.data.remesh_voxel_adaptivity = 0
    bpy.ops.object.voxel_remesh()
    if smooth_iter:
        m = o.modifiers.new('suave', 'SMOOTH'); m.iterations = smooth_iter; m.factor = factor
        apply_mods(o)
    shade_smooth(o)
    return o


def shade_smooth(o):
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons)); o.data.update()


def delete_where(o, mask):
    """Borra los vértices marcados (array booleano)."""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.nonzero(mask)[0]], context='VERTS')
    bm.to_mesh(o.data); bm.free(); o.data.update()


def vgroup(o, name, w):
    g = o.vertex_groups.get(name) or o.vertex_groups.new(name=name)
    w = np.asarray(w, float)
    q = np.round(w, 3)
    for val in np.unique(q):
        if val > 0:
            g.add(np.nonzero(q == val)[0].tolist(), float(val), 'REPLACE')
    return g


def box(name, size, bevel=0.004, seg=3, at=(0, 0, 0), rot=None, coll=None, subdiv=0):
    """Caja biselada. `size`, `at` en espacio de juego; `rot` = Matrix 3x3 en espacio de juego."""
    sx, sy, sz = (v / 2 for v in size)
    v = np.array([(x, y, z) for x in (-sx, sx) for y in (-sy, sy) for z in (-sz, sz)])
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = mesh_object(name, v, f, coll)
    recalc(o)
    if subdiv:
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=subdiv, use_grid_fill=True)
        bm.to_mesh(o.data); bm.free()
    if bevel:
        m = o.modifiers.new('Bevel', 'BEVEL'); m.width = bevel; m.segments = seg; m.limit_method = 'ANGLE'
        m.harden_normals = False
        apply_mods(o)
    place(o, at, rot)
    shade_smooth(o)
    return o


def place(o, at=(0, 0, 0), rot=None):
    p = coords(o)
    if rot is not None:
        p = p @ np.asarray(rot, float).T
    set_coords(o, p + np.asarray(at, float))
    return o


def rx(a):
    c, s = math.cos(a), math.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def ry(a):
    c, s = math.cos(a), math.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rz(a):
    c, s = math.cos(a), math.sin(a); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


# ------------------------------------------------------------------ vista previa

def studio(target, dist, size=(900, 1100), yaw=0.5, pitch=0.12, lens=70, samples=48):
    """Cámara (yaw 0 = de frente) y tres luces de estudio."""
    s = bpy.context.scene
    for n in ('prev_cam', 'prev_key', 'prev_fill', 'prev_rim'):
        o = bpy.data.objects.get(n)
        if o:
            bpy.data.objects.remove(o)
    t = Vector(B(target))
    d = Vector(B([math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)]))
    cam = bpy.data.objects.new('prev_cam', bpy.data.cameras.new('prev_cam'))
    cam.data.lens = lens; cam.data.clip_start = 0.01
    cam.location = t + d * dist
    cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    s.collection.objects.link(cam); s.camera = cam
    for n, off, power, sz in (('prev_key', (1.6, 2.2, 2.2), 110, 1.0), ('prev_fill', (-2.4, 0.6, 1.8), 28, 2.0), ('prev_rim', (-1.0, 2.0, -2.4), 90, 0.8)):
        l = bpy.data.lights.new(n, 'AREA'); l.energy = power * (dist / 2.6) ** 2; l.size = sz * dist / 2.6
        o = bpy.data.objects.new(n, l)
        o.location = t + Vector(B(off)) * (dist / 2.6)
        o.rotation_euler = (o.location - t).to_track_quat('Z', 'Y').to_euler()
        s.collection.objects.link(o)
    if not s.world:
        s.world = bpy.data.worlds.new('estudio')
    s.world.color = (0.05, 0.055, 0.06)
    cycles(samples)
    s.render.resolution_x, s.render.resolution_y = size
    s.render.film_transparent = False
    s.view_settings.view_transform = 'AgX'


def cycles(samples=48):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
        try:
            p.compute_device_type = t; p.get_devices()
            if any(d.type == t for d in p.devices):
                for d in p.devices:
                    d.use = d.type == t
                s.cycles.device = 'GPU'
                break
        except TypeError:
            pass
    s.cycles.samples = samples
    s.cycles.use_denoising = True


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.context.scene.render.image_settings.file_format = 'PNG'
    bpy.ops.render.render(write_still=True)


def arg(name, default=None):
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for x in reversed(a):     # si se repite, manda el último
        if x.startswith(name + '='):
            return x.split('=', 1)[1]
    return default


def tidy(root):
    """Rutas relativas a la carpeta del .blend: el fichero no lleva dentro las carpetas de quien lo generó."""
    def rel(p):
        if not p or p.startswith('//') or p.startswith('<'):
            return p
        try:
            return '//' + os.path.relpath(p, root).replace('\\', '/')
        except ValueError:      # otra unidad
            return '//' + os.path.basename(p)
    d = bpy.data
    for im in d.images:
        if im.filepath_raw != rel(im.filepath_raw):
            im.filepath_raw = rel(im.filepath_raw)
        for k in im.packed_files:
            k.filepath = rel(k.filepath)
    for x in [*d.libraries, *d.sounds, *d.fonts, *d.movieclips, *d.cache_files, *d.texts]:
        if x.filepath != rel(x.filepath):
            x.filepath = rel(x.filepath)
    for s in d.scenes:
        s.render.filepath = '//'
    for s in d.screens:
        for a in s.areas:
            for sp in a.spaces:
                if sp.type == 'FILE_BROWSER' and sp.params:
                    sp.params.directory = b'/' * 1000      # el campo es fijo: hay que pisar entera la ruta anterior
                    sp.params.directory = b'//'


def save(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    tidy(os.path.dirname(os.path.abspath(path)))
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, relative_remap=False)
