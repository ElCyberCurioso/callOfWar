"""Formas y rótulos comunes de los lotes de objetos pequeños (`equipo.py`, `manos.py`). `f(hi)` como en `hard.py`."""
import math

import bpy
import numpy as np
import zf
import hard as H
from gun_parts import rr
from hard import box, cut, cyl, lathe, prism, sweep

PI, TAU = math.pi, math.tau
SIDES = (-1, 1)
ry, rx, rz = zf.ry, zf.rx, zf.rz
ARRIBA = rx(-PI / 2)     # +Z -> +Y


def pieza_en(P):
    """Registro de piezas de un lote: f(hi) -> [(objeto, acabado), ...]; los biseles se dan antes de juntar, porque un detalle
    fino los anularía."""
    def pieza(name, group, f, density=1.0, ex=0.0025):
        def g(hi):
            r = [(o, m) for o, m in f(hi) if o]
            for o, m in r:
                if hi:
                    pinta(o, m)
            return zf.join([o for o, _ in r], name)
        P.part(name, group, 'pblack', g, bev=0, density=density, ex=ex)
    return pieza


def pinta(o, mat):
    m = bpy.data.materials.get('k:' + mat) or bpy.data.materials.new('k:' + mat)
    o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons:
        p.material_index = 0
    return o


def B(o, hi, w=0.0010, low=False, seg=3, angle=32):
    return H.bevel(o, hi, w, seg, angle, low)


def caja(x, y, z, sx, sy, sz, hi, w=0.0010, low=False, rot=None):
    return zf.place(B(box(0, 0, 0, sx, sy, sz), hi, w, low), (x, y, z), rot)


def losa(w, d, y0, y1, r, hi, b=0.0, low=False, cx=0.0, cz=0.0):
    """Prisma vertical de planta redondeada."""
    o = prism(rr(w, d, r, cx, cz, 6 if hi else 3), y0, y1, 'y')
    return B(o, hi, b, low, angle=40) if b else o


def revol(f, y0, y1, nu, nv, rows=None):
    """Superficie de revolución con relieve: f(y, a) = radio, con a medido desde +Z."""
    ys = np.asarray(rows if rows is not None else np.linspace(y0, y1, nv)); a = np.linspace(0, TAU, nu, endpoint=False)
    Y, A = np.meshgrid(ys, a, indexing='ij'); R = f(Y, A)
    v = np.stack([np.sin(A) * R, Y, np.cos(A) * R], -1).reshape(-1, 3); m = len(ys)
    q = [(j * nu + i, j * nu + (i + 1) % nu, (j + 1) * nu + (i + 1) % nu, (j + 1) * nu + i) for j in range(m - 1) for i in range(nu)]
    return H._solid('revol', v, q + [tuple(range(nu)), tuple((m - 1) * nu + i for i in range(nu))])


def toro(R, r, n, m, at=(0, 0, 0), rot=None):
    v = [((R + r * math.cos(b)) * math.sin(a), r * math.sin(b), (R + r * math.cos(b)) * math.cos(a)) for a in np.linspace(0, TAU, n, endpoint=False) for b in np.linspace(0, TAU, m, endpoint=False)]
    f = [(i * m + j, i * m + (j + 1) % m, (i + 1) % n * m + (j + 1) % m, (i + 1) % n * m + j) for i in range(n) for j in range(m)]
    return zf.place(H._solid('toro', v, f), at, rot)


def tubo(pts, r, n=8):
    """Cable o varilla doblada por una lista de puntos."""
    p = np.asarray(pts, float); v, f = [], []
    d = np.gradient(p, axis=0); d /= np.linalg.norm(d, axis=1)[:, None]
    u = np.cross(d[0], (0.31, 0.87, 0.38)); u /= np.linalg.norm(u)
    for q, t in zip(p, d):
        u = u - t * u.dot(t); u /= np.linalg.norm(u); w = np.cross(t, u)
        v += [q + (u * math.cos(a) + w * math.sin(a)) * r for a in np.linspace(0, TAU, n, endpoint=False)]
    m = len(p)
    f = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(m - 1) for i in range(n)]
    return H._solid('tubo', v, f + [tuple(range(n)), tuple((m - 1) * n + i for i in range(n))])


def curva(*pts, n=6):
    """Pasa suavemente por los puntos."""
    q = zf.resample(np.column_stack([np.arange(len(pts)), np.asarray(pts, float)]), 1 / n)
    return q[:, 1:]


def _letras(s, size):
    c = bpy.data.curves.new('texto', 'FONT'); c.body = s; c.size = size; c.extrude = 1; c.space_character = 1.08
    c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.resolution_u = 3
    o = bpy.data.objects.new('texto', c); bpy.context.scene.collection.objects.link(o)
    zf.activate(o); bpy.ops.object.convert(target='MESH'); o = bpy.context.object
    q = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', q)
    return o, q.reshape(-1, 3)


def rotulo(s, size, at, rot=None, h=0.00022, deep=0.0012):
    """Texto pintado (una lámina que asoma `h`) en la cara +Z, girado con `rot` y llevado a `at`."""
    o, q = _letras(s, size)
    zf.set_coords(o, np.stack([-q[:, 0], q[:, 1], np.where(q[:, 2] > 0, h, -deep)], 1)); zf.recalc(o)
    return zf.place(o, at, rot)


def rotulo_curvo(s, size, r, y, a=0.0, h=0.00022, vertical=False):
    """El mismo texto enrollado en una superficie de revolución: r = radio o r(y); `a` = ángulo desde +Z."""
    o, q = _letras(s, size)
    u, w = (q[:, 1], q[:, 0]) if vertical else (-q[:, 0], q[:, 1])
    f = r if callable(r) else lambda v: r
    t = a + u / f(y); R = f(y + w) + np.where(q[:, 2] > 0, h, -0.0010)
    zf.set_coords(o, np.stack([np.sin(t) * R, y + w, np.cos(t) * R], 1)); zf.recalc(o)
    return o


def rotulo_cono(s, size, r, a, y, h=0.0004):
    """Texto sobre una tapa cónica, legible desde fuera; y(r) = altura de la tapa."""
    o, q = _letras(s, size)
    R = r - q[:, 1]; t = a - q[:, 0] / r
    zf.set_coords(o, np.stack([np.sin(t) * R, y(R) + np.where(q[:, 2] > 0, h, -0.002), np.cos(t) * R], 1)); zf.recalc(o)
    return o


def aro(n, r, f, a0=0.0):
    """Repite f(ángulo, x, z) alrededor del eje Y."""
    return [f(a, math.sin(a) * r, math.cos(a) * r) for a in (a0 + i / n * TAU for i in range(n))]


def tornillo(x, y, z, r, rot=None, h=0.0012):
    """Cabeza Allen mirando a +Y (o girada)."""
    o = lathe([(-0.002, r), (h * 0.6, r), (h, r * 0.82)], axis='y', n=20)
    cut(o, [lathe([(h * 0.3, r * 0.5), (h * 2, r * 0.5)], axis='y', n=6)])
    return zf.place(o, (x, y, z), rot)
