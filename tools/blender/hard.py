"""Superficie dura: perfiles, torneados, cortes booleanos y biseles. Todo en espacio de juego (metros).

Cada pieza se describe una vez con una función `f(hi)`: `hi=True` añade el detalle fino y biseles de tres segmentos;
`hi=False` da la malla de juego, con biseles de un segmento en las aristas que se ven.
"""
import math

import bmesh
import bpy
import numpy as np
import zf

TAU = math.pi * 2


def _solid(name, v, f):
    o = zf.mesh_object(name, v, f, smooth=False)
    zf.recalc(o)
    return o


def prism(pts, x0, x1, axis='x'):
    """Extruye un polígono. axis='x': pts=(z, y); axis='z': pts=(x, y); axis='y': pts=(x, z)."""
    n = len(pts)
    P = lambda a, b, t: (t, b, a) if axis == 'x' else (a, b, t) if axis == 'z' else (a, t, b)
    v = [P(a, b, x0) for a, b in pts] + [P(a, b, x1) for a, b in pts]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    return _solid('prisma', v, f)


def box(x, y, z, sx, sy, sz, rot=None):
    o = prism([(-sz / 2, -sy / 2), (sz / 2, -sy / 2), (sz / 2, sy / 2), (-sz / 2, sy / 2)], -sx / 2, sx / 2)
    return zf.place(o, (x, y, z), rot)


def lathe(prof, at=(0, 0, 0), axis='z', n=32, phase=0.0):
    """Sólido de revolución; prof=[(posición, radio)] de atrás adelante."""
    v, f = [], []
    for s, r in prof:
        for i in range(n):
            a = i / n * TAU + phase
            c, d = math.cos(a) * r, math.sin(a) * r
            v.append((c, d, s) if axis == 'z' else (s, c, d) if axis == 'x' else (d, s, c))
    m = len(prof)
    for j in range(m - 1):
        for i in range(n):
            k = (i + 1) % n
            f.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
    f.append(tuple(range(n - 1, -1, -1))); f.append(tuple((m - 1) * n + i for i in range(n)))
    return zf.place(_solid('torno', v, f), at)


def cyl(x, y, z, r, length, axis='x', n=20):
    return lathe([(-length / 2, r), (length / 2, r)], (x, y, z), axis, n)


def slot(x, y, z, length, h, depth, axis='x', along='z', n=6):
    """Cortador alargado de extremos redondos, atravesando `axis`."""
    r = h / 2; e = length / 2 - r
    p = [(e + r * math.cos(a), r * math.sin(a)) for a in np.linspace(-math.pi / 2, math.pi / 2, n + 1)]
    p += [(-e - r * math.cos(a), -r * math.sin(a)) for a in np.linspace(-math.pi / 2, math.pi / 2, n + 1)]
    if axis == 'x':
        o = prism(p if along == 'z' else [(b, a) for a, b in p], -depth / 2, depth / 2)
    elif axis == 'y':
        o = prism([(b, a) for a, b in p] if along == 'z' else p, -depth / 2, depth / 2, 'y')
    else:
        o = prism(p if along == 'x' else [(b, a) for a, b in p], -depth / 2, depth / 2, 'z')
    return zf.place(o, (x, y, z))


def loft(rows, n=28, exp=2.6):
    """Secciones superelípticas: filas (y, z, x, ancho, fondo)."""
    v, f = [], []
    for y, z, x, w, d in rows:
        for i in range(n):
            a = i / n * TAU; c, s = math.cos(a), math.sin(a); e = 2 / exp
            v.append((x + math.copysign(abs(c) ** e, c) * w / 2, y, z + math.copysign(abs(s) ** e, s) * d / 2))
    m = len(rows)
    for j in range(m - 1):
        for i in range(n):
            k = (i + 1) % n
            f.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
    f.append(tuple(range(n))); f.append(tuple((m - 1) * n + i for i in range(n - 1, -1, -1)))
    return _solid('loft', v, f)


def sweep(path, w, t):
    """Fleje de ancho w (en X) y grosor t siguiendo una línea (z, y)."""
    p = np.asarray(path, float); d = np.gradient(p, axis=0); d /= np.linalg.norm(d, axis=1)[:, None]
    nrm = np.stack([-d[:, 1], d[:, 0]], 1) * t / 2
    return prism([tuple(q) for q in p + nrm] + [tuple(q) for q in (p - nrm)[::-1]], -w / 2, w / 2)


def arc(cz, cy, r, a0, a1, n):
    return [(cz + r * math.cos(a), cy + r * math.sin(a)) for a in np.linspace(a0, a1, n)]


def _batches(cutters):
    """Une los cortadores cuyas cajas no se tocan: un solo corte booleano por lote, con el mismo resultado."""
    sets = []
    for c in cutters:
        p = zf.coords(c); lo, hi = p.min(0) - 2e-5, p.max(0) + 2e-5
        for s in sets:
            if all((lo > b).any() or (hi < a).any() for _, a, b in s):
                s.append((c, lo, hi)); break
        else:
            sets.append([(c, lo, hi)])
    return [s[0][0] if len(s) == 1 else zf.join([c for c, *_ in s], 'cortes') for s in sets]


def boolean(o, cutters, op='DIFFERENCE', crossed=False):
    cutters = [c for c in (cutters if isinstance(cutters, (list, tuple)) else [cutters]) if c]
    if not cutters:
        return o
    if op == 'DIFFERENCE' and len(cutters) > 3:
        cutters = _batches(cutters)
    for c in cutters:
        m = o.modifiers.new('Corte', 'BOOLEAN'); m.operation = op; m.object = c; m.solver = 'EXACT'; m.use_self = crossed
    zf.apply_mods(o)
    for c in cutters:
        bpy.data.objects.remove(c)
    if not len(o.data.polygons):
        raise RuntimeError(f'{o.name}: el corte ha vaciado la pieza')
    return o


cut = boolean


def volume(o):
    bm = bmesh.new(); bm.from_mesh(o.data); v = bm.calc_volume(signed=True); bm.free()
    return v


def engrave(o, letters):
    """Resta los grabados de uno en uno. Un corte exacto con caras casi coplanarias puede llevarse la pieza entera: si
    cambia el volumen, se repite con el texto movido unas micras y, si no, dejando que la pieza se cruce a sí misma."""
    v0 = volume(o)
    for t in letters:
        for k in range(4):
            keep = o.data.copy(); c = t.copy(); c.data = t.data.copy(); bpy.context.scene.collection.objects.link(c)
            zf.set_coords(c, zf.coords(c) + np.array((0, 3.7e-5, 2.3e-5)) * k)
            try:
                cut(o, [c], crossed=k > 1); ok = 0.9 < volume(o) / v0 < 1.02
            except RuntimeError:
                ok = False
            if ok:
                break
            o.data = keep
        else:
            raise RuntimeError(f'{o.name}: no se puede grabar')
        bpy.data.objects.remove(t)
    return o


def union(o, others):
    return boolean(o, others, 'UNION')


def merge(objs):
    """Junta piezas sin soldarlas (se tocan o se clavan unas en otras)."""
    return zf.join([o for o in objs if o], 'pieza')


def bevel(o, hi, w=0.0008, seg=3, angle=32, low=True):
    """Modificador Bevel en todas las aristas vivas: tres segmentos en alta, uno en la malla de juego."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.01, verts=bm.verts, edges=bm.edges)
    bm.to_mesh(o.data); bm.free()
    if hi or low:
        m = o.modifiers.new('Bevel', 'BEVEL'); m.width = w; m.segments = seg if hi else 1
        m.limit_method = 'ANGLE'; m.angle_limit = math.radians(angle); m.use_clamp_overlap = True; m.miter_outer = 'MITER_ARC' if hi else 'MITER_SHARP'
        zf.apply_mods(o)
    return o


def text(s, size, depth, at, side, spacing=1.05):
    """Grabado: texto extruido para restarlo. side: +1 cara derecha, -1 izquierda."""
    c = bpy.data.curves.new('texto', 'FONT'); c.body = s; c.size = size; c.extrude = depth; c.space_character = spacing
    c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.resolution_u = 3
    o = bpy.data.objects.new('texto', c); bpy.context.scene.collection.objects.link(o)
    zf.activate(o); bpy.ops.object.convert(target='MESH'); o = bpy.context.object
    q = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', q); q = q.reshape(-1, 3)
    # visto desde la derecha (+X) la boca queda a la izquierda... el texto se lee de izquierda a derecha
    p = np.stack([q[:, 2] * side + at[0], q[:, 1] + at[1], q[:, 0] * side + at[2]], 1)
    zf.set_coords(o, p); zf.recalc(o)
    return o


def rail(z0, z1, y=0.0, hi=True, h=0.0105, pitch=0.010, gap=0.0053):
    """Raíl Picatinny con la base en y; sección normalizada (21,2 mm)."""
    w = 0.0106
    sec = [(-0.0078, 0), (0.0078, 0), (0.0078, h - 0.0077), (w, h - 0.0048), (w, h - 0.0028), (0.0088, h), (-0.0088, h), (-w, h - 0.0028), (-w, h - 0.0048), (-0.0078, h - 0.0077)]
    o = prism(sec, z0, z1, 'z')
    n = int((z1 - z0 - 0.004) / pitch); m = (z1 - z0 - n * pitch) / 2
    o = cut(o, [zf.join([box(0, h, z0 + m + pitch * (i + 0.5), 0.03, 0.0062, gap) for i in range(n)], 'ranuras')])
    return zf.place(o, (0, y, 0))


def roll(o, a, x=0.0, y=0.0):
    """Gira alrededor del eje Z y desplaza."""
    return zf.place(o, (x, y, 0), zf.rz(a))


def screw(x, y, z, r=0.0032, side=1, hi=True, h=0.0014):
    """Tornillo Allen en la cara ±X."""
    p = [(-0.002, r), (h * 0.6, r), (h, r * 0.8)]
    o = lathe([(s * side, q) for s, q in (p if side > 0 else p[::-1])], (x, y, z), 'x', 20 if hi else 8)
    if hi:
        cut(o, [cyl(x + side * h, y, z, r * 0.5, h * 1.6, 'x', 6)])
    return o
