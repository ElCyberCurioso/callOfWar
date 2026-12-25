"""Equipo: lanzables y desplegables.  -> art/build/equipo.blend   (HILOS=4 bash tools/blender/pack.sh equipo margin=0.002 dist=0.02)

Las medidas y los orígenes son los de client/src/render/entities/models.ts: lanzables centrados, desplegables apoyados en
el suelo. Lo que se mueve en el juego (palancas, patas, tapas, mástiles, platos) es un grupo aparte con el origen en su
bisagra. Lo que brilla o lleva el color del equipo lo añade el juego encima: aquí solo están los huecos donde encaja.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
import zf
import hard as H
from gun_parts import rr
from hard import box, cut, cyl, lathe, prism, sweep
from pack import Pack

PI, TAU = math.pi, math.tau
SIDES = (-1, 1)

P = Pack('equipo', step=1.6, finishes=dict(
    oliva=((0.105, 0.122, 0.056), 0.56, 0.51, 'steel'),
    verde=((0.100, 0.116, 0.064), 0.60, 0.0, 'polymer'),
    caqui=((0.265, 0.205, 0.120), 0.66, 0.0, 'polymer'),
    masilla=((0.330, 0.255, 0.150), 0.80, 0.0, 'rubber'),
    grafito=((0.062, 0.067, 0.074), 0.50, 0.51, 'steel'),
    plomo=((0.150, 0.160, 0.172), 0.48, 0.51, 'steel'),
    azul=((0.060, 0.092, 0.145), 0.50, 0.51, 'steel'),
    teja=((0.330, 0.072, 0.026), 0.52, 0.51, 'steel'),
    niebla=((0.150, 0.172, 0.140), 0.54, 0.51, 'steel'),
    crema=((0.640, 0.620, 0.560), 0.46, 0.0, 'polymer'),
    blanco=((0.700, 0.690, 0.650), 0.52, 0.0, 'polymer'),
    amarillo=((0.640, 0.410, 0.030), 0.52, 0.0, 'polymer'),
    naranja=((0.600, 0.150, 0.020), 0.52, 0.0, 'polymer'),
    rojo=((0.420, 0.030, 0.020), 0.50, 0.0, 'polymer'),
    celeste=((0.120, 0.300, 0.480), 0.50, 0.0, 'polymer'),
    negro=((0.022, 0.022, 0.023), 0.56, 0.0, 'polymer'),
    tela=((0.540, 0.520, 0.460), 0.92, 0.0, 'rubber'),
    lente=((0.012, 0.016, 0.022), 0.14, 0.0, 'paint'),
    hollin=((0.020, 0.018, 0.016), 0.90, 0.0, 'rubber'),
    quemado=((0.052, 0.049, 0.046), 0.86, 0.0, 'rubber'),
    tiznado=((0.095, 0.094, 0.092), 0.72, 0.0, 'rubber'),
    nucleo=((0.250, 0.205, 0.140), 0.88, 0.0, 'rubber'),
))


# ------------------------------------------------------------------ utilidades
def pinta(o, mat):
    m = bpy.data.materials.get('k:' + mat) or bpy.data.materials.new('k:' + mat)
    o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons:
        p.material_index = 0
    return o


def pieza(name, group, f, density=1.0, ex=0.0025):
    """f(hi) -> [(objeto, acabado), ...]; los biseles se dan antes de juntar, porque un detalle fino los anularía."""
    def g(hi):
        r = [(o, m) for o, m in f(hi) if o]
        for o, m in r:
            if hi:
                pinta(o, m)
        return zf.join([o for o, _ in r], name)
    P.part(name, group, 'pblack', g, bev=0, density=density, ex=ex)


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


ARRIBA = zf.rx(-PI / 2)     # +Z -> +Y
ry, rx, rz = zf.ry, zf.rx, zf.rz
D = 4.2                     # densidad de lo que se ve de cerca en la mano


# ------------------------------------------------------------------ espoleta, palanca y anilla (origen: base de la espoleta)
def espoleta(y, hi, mat='steel', r=0.0165):
    """Cuello roscado y cabeza con el percutor; +X es el lado de la palanca y -X el del pasador."""
    n = 28 if hi else 14
    out = [(lathe([(y - 0.004, r), (y + 0.0035, r), (y + 0.0045, r * 0.90), (y + 0.011, r * 0.90)], axis='y', n=n), mat)]
    pr = [(-0.0140, 0.010), (0.0095, 0.010), (0.0130, 0.015), (0.0130, 0.0245), (0.0040, 0.0275), (-0.0060, 0.0275), (-0.0140, 0.0225)]
    h = B(prism([(a, y + b) for a, b in pr], -0.0095, 0.0095, 'z'), hi, 0.0012, True)
    if hi:
        cut(h, [cyl(-0.0085, y + 0.0185, 0, 0.0021, 0.05, 'z', 14), box(0.0145, y + 0.020, 0, 0.0060, 0.0200, 0.0115)])
        out += [(cyl(0.0070, y + 0.0215, 0, 0.0021, 0.0215, 'z', 14), 'bare')]
        out += [(lathe([(-0.0115, 0.0034), (0.0115, 0.0034)], (-0.0025, y + 0.0165, 0), 'z', 16), 'bare')]
    return out + [(h, mat)]


def palanca(path, w, hi):
    """Fleje estampado: path en (x, y), ancho en Z, con los bordes doblados y un nervio."""
    o = sweep([(a, b) for a, b in path], w, 0.0016)
    zf.place(o, rot=ry(PI / 2))
    B(o, hi, 0.0005)
    out = [(o, 'plomo')]
    if hi:
        tail = [q for q in path if q[1] < 0.012]
        for s in SIDES:
            e = sweep([(a - 0.0012, b) for a, b in tail], 0.0012, 0.0036); out.append((zf.place(e, (0, 0, s * (w / 2 - 0.0006)), ry(PI / 2)), 'plomo'))
        nb = sweep([(a + 0.0007, b) for a, b in tail[1:-1]], w * 0.34, 0.0014); out.append((B(zf.place(nb, rot=ry(PI / 2)), hi, 0.0005), 'plomo'))
    return out


def _pal(hi, pts, w):
    return palanca([tuple(q) for q in curva(*pts, n=5 if hi else 2)], w, hi)


# ojival: sigue la barriga de la granada; recta: baja pegada al bote
pieza('pal_ojival', 'palanca', lambda hi: _pal(hi, [(-0.0115, 0.0262), (-0.002, 0.0298), (0.009, 0.0290), (0.0185, 0.0215), (0.0290, 0.0060), (0.0405, -0.0150), (0.0462, -0.0420), (0.0440, -0.0640)], 0.0150), D)
pieza('pal_recta', 'palanca_bote', lambda hi: _pal(hi, [(-0.0115, 0.0262), (-0.002, 0.0298), (0.012, 0.0290), (0.0290, 0.0215), (0.0400, 0.0080), (0.0425, -0.0160), (0.0425, -0.0600), (0.0425, -0.0980)], 0.0150), D)


def anilla(hi):
    n, m = (40, 12) if hi else (14, 5)
    a = toro(0.0135, 0.0012, n, m, (-0.0085, 0.0185, 0.0265), rz(PI / 2) @ rx(0.35))
    return [(a, 'bare'), (tubo([(-0.0085, 0.0185, -0.0150), (-0.0085, 0.0185, 0.0120), (-0.0085, 0.0185, 0.0136)], 0.0013, 10 if hi else 5), 'bare')]


pieza('anilla', 'anilla', anilla, D)


# ------------------------------------------------------------------ fragmentación
def frag(hi):
    a, b = 0.0425, 0.0500
    env = lambda y: a * np.sqrt(np.clip(1 - (y / b) ** 2, 0.02, 1)) ** 0.86
    rowsY = np.array([-0.0355, -0.0225, -0.0085, 0.0085, 0.0225, 0.0355])
    def f(Y, A):
        r = env(Y)
        if not hi:
            return r - 0.0022 * np.exp(-(np.min(np.abs(Y[..., None] - rowsY), -1) / 0.0014) ** 4)
        g = lambda d, w: np.exp(-(d / w) ** 4)
        lat = np.max(g(np.abs(Y[..., None] - rowsY), 0.0017), -1)
        k = 12; d = np.abs((A * k / TAU + 0.5) % 1 - 0.5) * TAU / k * r
        belt = np.abs(Y) < 0.0085
        lon = g(d, 0.0017) * (np.abs(Y) < 0.0355) * ~belt
        return r - 0.0026 * np.maximum(lat, lon) - 0.0012 * belt
    if hi:
        o = revol(f, 0, 0, 300, 0, rows=np.linspace(-0.0485, 0.0470, 230))
    else:
        o = revol(f, 0, 0, 18, 0, rows=[-0.0480, -0.0430, *[q for y in rowsY[:3] for q in (y - 0.0022, y, y + 0.0022)], *[q for y in rowsY[3:] for q in (y - 0.0022, y, y + 0.0022)], 0.0440])
    out = [(o, 'oliva')]
    if hi:      # banda amarilla en el hombro y rótulo en el cinturón
        out += [(revol(lambda Y, A: env(Y) + 0.0002, 0.0390, 0.0425, 96, 6), 'amarillo')]
        out += [(rotulo_curvo('FRAG  M-26  CARGA B', 0.0056, 0.0413, 0.0044, 0.0), 'amarillo'), (rotulo_curvo('LOTE 0417', 0.0048, 0.0413, 0.0044, PI), 'amarillo')]
    return out + espoleta(0.0455, hi)


pieza('frag', 'frag', frag, D)


# ------------------------------------------------------------------ adhesiva
def sticky(hi):
    R = 0.045; n = 40 if hi else 18
    pr = [(R * math.sin(t), R * math.cos(t)) for t in np.linspace(-1.36, -0.09, 14 if hi else 4)]
    pr += [(-0.0030, R * 1.0), (-0.0026, R - 0.0022), (0.0026, R - 0.0022), (0.0030, R)] if hi else [(0.0, R)]
    pr += [(R * math.sin(t), R * math.cos(t)) for t in np.linspace(0.09, 1.20, 13 if hi else 4)]
    o = lathe(pr, axis='y', n=n)
    out = [(o, 'negro')]
    if hi:      # rebajes de la carcasa, tornillos y rejilla de purga
        cut(o, [box(math.sin(a) * R, 0.021, math.cos(a) * R, 0.0085, 0.0016, 0.010, ry(a)) for a in (PI / 3, PI, -PI / 3)] +
               [box(math.sin(a) * R, 0.0165, math.cos(a) * R, 0.0085, 0.0016, 0.010, ry(a)) for a in (PI / 3, PI, -PI / 3)])
        out += [(rotulo_curvo('ADHESIVA', 0.0070, lambda y: np.sqrt(R * R - y * y), 0.0110, a), 'crema') for a in (0.0, 2 * PI / 3, -2 * PI / 3)]
    # ventosas: tres copas con la almohadilla adhesiva dentro (la pone el juego)
    for i in range(3):
        a = i / 3 * TAU
        d = np.array([math.sin(a) * 0.04, -0.025, math.cos(a) * 0.04]); L = np.linalg.norm(d); d /= L
        z = lathe([(-0.012, 0.0150), (0.0010, 0.0185), (0.0030, 0.0185), (0.0034, 0.0165), (0.0008, 0.0145), (0.0004, 0.0010)], axis='z', n=32 if hi else 10)
        up = np.array([0, 1.0, 0]); r = np.cross(up, d); r /= np.linalg.norm(r); u = np.cross(d, r)
        out.append((zf.place(z, d * 0.0425, np.column_stack([r, u, d])), 'plomo'))
    c = lathe([(0.0360, 0.0195), (0.0480, 0.0185), (0.0500, 0.0165), (0.0530, 0.0165), (0.0530, 0.0135), (0.0510, 0.0130), (0.0505, 0.001)], axis='y', n=36 if hi else 14)
    if hi:
        cut(c, aro(12, 0.0190, lambda a, x, z: box(x, 0.0440, z, 0.0022, 0.0130, 0.0022, ry(a))))
    return out + [(c, 'steel')]


pieza('sticky', 'sticky', sticky, D)


# ------------------------------------------------------------------ mina de proximidad
def mina(hi):
    n = 64 if hi else 20
    base = lathe([(-0.0370, 0.1180), (-0.0340, 0.1280), (-0.0180, 0.1330), (-0.0100, 0.1330), (0.0060, 0.1210), (0.0120, 0.1190), (0.0120, 0.1130), (0.0090, 0.1110), (0.0090, 0.020)], axis='y', n=n)
    top = lathe([(0.0060, 0.1090), (0.0130, 0.1090), (0.0230, 0.0960), (0.0330, 0.0600), (0.0370, 0.0560), (0.0370, 0.0420), (0.0320, 0.0400), (0.0320, 0.004)], axis='y', n=n)
    out = [(base, 'oliva'), (top, 'verde')]
    if hi:
        cut(base, aro(24, 0.1335, lambda a, x, z: box(x, -0.0260, z, 0.0060, 0.0140, 0.0060, ry(a))))
        cut(top, [box(x, 0.0320, z, 0.0050, 0.0200, 0.0330, ry(a)) for a, x, z in aro(16, 0.0830, lambda *w: w, PI / 16) if abs(math.cos(a)) < 0.85])
        out += [(tornillo(x, 0.0115, z, 0.0040), 'steel') for x, z in ((math.sin(a) * 0.116, math.cos(a) * 0.116) for a in np.linspace(0, TAU, 8, endpoint=False))]
        out += [(rotulo_cono('MINA PROXIMIDAD', 0.0110, 0.0800, a, lambda r: 0.0330 - (r - 0.0600) * 0.2778), 'amarillo') for a in (0, PI)]
        out += [(rotulo_curvo('PELIGRO  -  ESTE LADO ARRIBA  -  PELIGRO', 0.0100, 0.1320, -0.0145, a), 'amarillo') for a in (0.0, PI)]
    for a in (i / 4 * TAU + PI / 4 for i in range(4)):      # cajas de los pilotos y bisagras de las patas
        s, c = math.sin(a), math.cos(a)
        out.append((caja(s * 0.1180, 0.0165, c * 0.1180, 0.0440, 0.0110, 0.0190, hi, 0.0014, rot=ry(a)), 'negro'))
    for a in (i / 4 * TAU for i in range(4)):
        s, c = math.sin(a), math.cos(a)
        out += [(caja(s * 0.1290 + c * t * 0.0130, -0.0230, c * 0.1290 - s * t * 0.0130, 0.0060, 0.0170, 0.0240, hi, 0.0014, rot=ry(a)), 'steel') for t in SIDES]
    return out


pieza('mina', 'prox_mine', mina, 2.0)


def mina_pata(hi):
    """Pata con púa; origen en el eje, estirada hacia +Z."""
    o = prism([(-0.0050, -0.0050), (0.0450, -0.0040), (0.0500, 0.0), (0.0450, 0.0045), (-0.0050, 0.0055)], -0.0085, 0.0085)
    B(o, hi, 0.0010)
    if hi:
        cut(o, [H.slot(0, 0, 0.0230, 0.0260, 0.0070, 0.05, 'y', 'z')])
    pie = lathe([(-0.0130, 0.0008), (-0.0030, 0.0045), (0.0, 0.0120), (0.0030, 0.0120), (0.0055, 0.0060), (0.0100, 0.0050)], axis='y', n=20 if hi else 8)
    return [(o, 'plomo'), (zf.place(pie, (0, -0.0010, 0.0500), rx(-0.60)), 'steel'), (cyl(0, 0, 0, 0.0040, 0.0300, 'x', 14 if hi else 6), 'bare')]


pieza('mina_pata', 'mina_pata', mina_pata, 2.0)


def mina_cabeza(hi):
    """Sensor central; sube al armarse. Origen en el de la mina."""
    n = 40 if hi else 14
    o = lathe([(0.0100, 0.0300), (0.0440, 0.0300), (0.0470, 0.0340), (0.0530, 0.0340), (0.0560, 0.0300), (0.0560, 0.0190), (0.0535, 0.0170), (0.0535, 0.001)], axis='y', n=n)
    out = [(o, 'grafito')]
    if hi:
        cut(o, aro(4, 0.0300, lambda a, x, z: box(x, 0.0360, z, 0.0230, 0.0090, 0.0080, ry(a))))
        out += [(caja(x * 0.88, 0.0360, z * 0.88, 0.0210, 0.0080, 0.0030, hi, 0.0008, rot=ry(a)), 'lente') for a, x, z in aro(4, 0.0300, lambda *q: q)]
    return out


pieza('mina_cabeza', 'mina_cabeza', mina_cabeza, 2.6)


# ------------------------------------------------------------------ carga a distancia
def carga(hi):
    out = []
    for s in SIDES:     # dos barras de masilla en su funda, con los pliegues del envoltorio
        o = B(box(0, 0, s * 0.0325, 0.2160, 0.0560, 0.0620), hi, 0.0060, True, 4)
        out.append((o, 'masilla'))
        if hi:
            out += [(B(box(e * 0.1075, 0, s * 0.0325, 0.0030, 0.0400, 0.0480), hi, 0.0010), 'masilla') for e in SIDES]
            out += [(B(prism([(-0.024, e * 0.002), (0.024, e * 0.002), (0, e * 0.020)], 0.1070, 0.1096), hi, 0.0008), 'masilla') for e in SIDES]
    if hi:
        for e, R in ((1, None), (-1, ry(PI))):
            out += [(rotulo('CARGA DEMOLICIÓN', 0.0125, (0, 0.0095, e * 0.0635), R, 0.0003), 'negro'), (rotulo('1,2 KG  EXPLOSIVO PLÁSTICO', 0.0085, (0, -0.0080, e * 0.0635), R, 0.0003), 'negro')]
    for z in (-0.040, 0.040):       # cinchas con hebilla
        q = rr(0.2235, 0.0635, 0.0070, n=6 if hi else 2)
        o = prism(q, z - 0.0070, z + 0.0070, 'z'); cut(o, [prism(rr(0.2160, 0.0560, 0.0060, n=6 if hi else 2), z - 0.02, z + 0.02, 'z')])
        out.append((o, 'negro'))
        if hi:
            out += [(B(cut(box(-0.0900, 0.0325, z, 0.0200, 0.0030, 0.0200), [box(-0.0945, 0.0325, z, 0.0040, 0.02, 0.0140), box(-0.0855, 0.0325, z, 0.0040, 0.02, 0.0140)]), hi, 0.0006), 'steel')]
    out.append((caja(-0.0600, 0.0295, 0, 0.0660, 0.0040, 0.1060, hi, 0.0010), 'negro'))     # marco del panel del equipo
    m = caja(0.0500, 0.0420, 0, 0.0720, 0.0290, 0.0640, hi, 0.0025, True)
    if hi:
        cut(m, [box(0.0580, 0.0570, -0.0140, 0.0380, 0.0040, 0.0230), cyl(0.0320, 0.0580, 0, 0.0085, 0.008, 'y', 24)])
        out += [(box(0.0580, 0.0551, -0.0140, 0.0370, 0.0010, 0.0220), 'lente'), (rotulo('ARM', 0.0100, (0.0580, 0.0557, -0.0140), ARRIBA, 0.0002, 0.0004), 'naranja')]
        out += [(caja(0.0460 + i * 0.0120, 0.0572, 0.0110 + j * 0.0100, 0.0085, 0.0030, 0.0070, hi, 0.0008), 'crema' if (i, j) != (2, 1) else 'rojo') for i in range(3) for j in range(2)]
        out += [(tornillo(0.0500 + a * 0.0310, 0.0565, b * 0.0270, 0.0024), 'steel') for a in SIDES for b in SIDES]
        for k, (c, z) in enumerate((('rojo', -0.012), ('negro', 0.0), ('amarillo', 0.012))):       # cables al detonador
            out.append((tubo(curva((0.018, 0.040, z), (0.004, 0.0445, z + 0.004), (-0.010, 0.039, z * 0.5), (-0.016, 0.029, z * 0.5), (-0.017, 0.020, z * 0.5), n=8), 0.0016, 10), c))
    out.append((m, 'grafito'))
    out.append((cyl(0.0750, 0.0560, 0.0245, 0.0060, 0.0100, 'x', 24 if hi else 10), 'steel'))      # rótula de la antena
    return out


pieza('carga', 'remote_charge', carga, 2.4)


def antena(L, r, hi, base='negro'):
    """Antena flexible hacia +Y con el origen en la rótula."""
    n = 18 if hi else 6
    out = [(lathe([(-0.0040, r * 1.6), (0.0100, r * 1.6), (0.0160, r * 1.05)], axis='y', n=n), 'steel')]
    q = [(0.0120, r), (L * 0.90, r * 0.72), (L * 0.91, r * 1.25), (L * 0.985, r * 1.25), (L, r * 0.8)]
    o = lathe(q, axis='y', n=n); out.append((o, base))
    if hi:
        out += [(toro(r * (1 - 0.2 * k), r * 0.16, 20, 6, (0, 0.022 + k * L * 0.55, 0)), base) for k in np.linspace(0, 1, 12)]
    return out


pieza('carga_antena', 'carga_antena', lambda hi: antena(0.122, 0.0032, hi), 2.4)


# ------------------------------------------------------------------ botes
def bote(hi, r, h, mat, holes=(), seams=True, n=None):
    """Bote de chapa con los cierres rebordeados; `holes`: (y, cuántos, radio, desfase) de salida."""
    n = n or (72 if hi else 18); e = h / 2
    pr = [(-e, r * 0.90), (-e + 0.0012, r + 0.0008), (-e + 0.0050, r + 0.0008), (-e + 0.0062, r - 0.0010), (e - 0.0062, r - 0.0010), (e - 0.0050, r + 0.0008), (e - 0.0012, r + 0.0008), (e, r * 0.95), (e - 0.0022, r * 0.88), (e - 0.0022, 0.0160)]
    if not hi:
        pr = [(-e, r * 0.94), (-e + 0.0020, r + 0.0006), (e - 0.0020, r + 0.0006), (e - 0.0004, r * 0.94), (e - 0.0022, r * 0.86), (e - 0.0022, 0.0160)]
    o = lathe(pr, axis='y', n=n)
    out = [(o, mat)]
    if hi:
        c, tape = [], []
        for y, k, q, ph in holes:
            c += [zf.place(cyl(0, 0, 0, q, 0.012, 'z', 24), (x, y, z), ry(a)) for a, x, z in aro(k, r, lambda *w: w, ph)]
            tape += [zf.place(lathe([(-0.0040, q), (-0.0036, q), (-0.0030, q * 0.2)], axis='z', n=20), (x, y, z), ry(a)) for a, x, z in aro(k, r, lambda *w: w, ph)]
        if c:
            cut(o, c); out += [(t, 'void') for t in tape]
        if seams:
            out.append((B(box(-r + 0.0008, 0, 0, 0.0014, h - 0.014, 0.0040), hi, 0.0004), mat))
    return out


def banda(y, w, r, mat, hi, t=0.0004):
    return [(lathe([(y - w / 2, r - 0.002), (y - w / 2, r - 0.0010 + t), (y + w / 2, r - 0.0010 + t), (y + w / 2, r - 0.002)], axis='y', n=72), mat)] if hi else []


def canal(y, r, hi, w=0.0100, mat='steel'):
    """Abrazadera con una ranura: ahí se aloja el aro luminoso del equipo."""
    n = 56 if hi else 18
    return [(lathe([(y - w / 2, r - 0.002), (y - w / 2, r + 0.0016), (y - 0.0028, r + 0.0018), (y - 0.0026, r + 0.0002), (y + 0.0026, r + 0.0002), (y + 0.0028, r + 0.0018), (y + w / 2, r + 0.0016), (y + w / 2, r - 0.002)], axis='y', n=n), mat)]


def humo(hi):
    r, h = 0.0375, 0.16; e = h / 2
    out = bote(hi, r, h, 'niebla', [(0.0605, 8, 0.0050, 0.0), (-0.0640, 8, 0.0042, PI / 8)])
    out += banda(-0.2 * h, 0.022, r, 'blanco', hi) + banda(-0.2 * h - 0.0150, 0.0040, r, 'amarillo', hi) + canal(0.25 * h, r, hi)
    if hi:
        out += [(rotulo_curvo('HUMO', 0.0190, r - 0.0008, 0.0085, a), 'blanco') for a in (PI, 0.0)] + [(rotulo_curvo('BLANCO', 0.0120, r - 0.0004, -0.2 * h, a), 'negro') for a in (PI, 0.0)]
        out += [(rotulo_curvo('MOD. 8  -  LOTE 2214', 0.0050, r - 0.0008, -0.0560, a), 'blanco') for a in (PI, 0.0)]
    return out + espoleta(e, hi)


pieza('smoke', 'smoke', humo, D)


def incendiaria(hi):
    r, h = 0.0375, 0.17; e = h / 2
    out = bote(hi, r, h, 'teja', [(-0.0560, 10, 0.0040, 0.0), (-0.0680, 10, 0.0040, PI / 10)])
    for y in (0.0210, -0.0060):     # cordones estampados que refuerzan el bote
        out.append((lathe([(y - 0.0050, r - 0.002), (y - 0.0034, r + 0.0006), (y, r + 0.0022), (y + 0.0034, r + 0.0006), (y + 0.0050, r - 0.002)] if hi else [(y - 0.0050, r - 0.002), (y, r + 0.0022), (y + 0.0050, r - 0.002)], axis='y', n=72 if hi else 18), 'teja'))
    out += banda(-0.2 * h, 0.024, r, 'crema', hi) + canal(0.25 * h, r, hi)
    if hi:
        out += [(rotulo_curvo('INCENDIARIA', 0.0100, r - 0.0004, -0.2 * h + 0.0040, a), 'rojo') for a in (PI, 0.0)] + [(rotulo_curvo('TERMITA TH-3', 0.0062, r - 0.0004, -0.2 * h - 0.0068, a), 'negro') for a in (PI, 0.0)]
        out += [(rotulo_curvo('NO INHALAR', 0.0052, r - 0.0008, 0.0085, a), 'crema') for a in (PI, 0.0)]
        out += [(lathe([(-e - 0.0002, 0.030), (-e + 0.0100, 0.030)], axis='y', n=40), 'hollin')]
    return out + espoleta(e, hi)


pieza('incendiary', 'incendiary', incendiaria, D)


def cegadora(hi):
    """Tubo de acero con ventanas redondas y culotes hexagonales."""
    r, h = 0.0335, 0.15; e = h / 2; n = 72 if hi else 18
    tube = lathe([(-e + 0.010, r), (e - 0.010, r)], axis='y', n=n)
    out = []
    if hi:
        cut(tube, [zf.place(cyl(0, 0, 0, 0.0082, 0.010, 'z', 32), (x, y, z), ry(a)) for y, ph in ((0.0405, 0), (0.0180, PI / 6), (-0.0470, 0)) for a, x, z in aro(6, r, lambda *w: w, ph)])
        out += [(zf.place(lathe([(-0.0048, 0.0082), (-0.0046, 0.0082), (-0.0046, 0.0010)], axis='z', n=24), (x, y, z), ry(a)), 'void') for y, ph in ((0.0405, 0), (0.0180, PI / 6), (-0.0470, 0)) for a, x, z in aro(6, r, lambda *w: w, ph)]
    out.append((tube, 'bare'))
    for s in SIDES:
        c = lathe([(-0.0055, 0.0385), (0.0055, 0.0385)], axis='y', n=6)
        out.append((zf.place(B(c, hi, 0.0020, True), (0, s * (e - 0.0055), 0)), 'grafito'))
    out += banda(-0.2 * h + 0.0100, 0.0200, r + 0.0012, 'amarillo', hi) + canal(0.25 * h, r, hi, 0.0080, 'grafito')
    if hi:
        out += [(rotulo_curvo('CEGADORA', 0.0098, r + 0.0006, -0.0168, a), 'negro') for a in (PI, 0.0)] + [(rotulo_curvo('PROTEJA OJOS Y OÍDOS', 0.0046, r + 0.0002, -0.0340, a), 'negro') for a in (PI, 0.0)]
    return out + espoleta(e - 0.001, hi)


pieza('flash', 'flash', cegadora, D)


def aturdidora(hi):
    """Cuerpo ovalado y ranurado entre dos coronas de goma; las ranuras dejan salir la onda."""
    a, b = 0.0425, 0.0550
    env = lambda y: a * np.clip(1 - np.abs(y / b) ** 2.6, 0.02, 1) ** 0.42
    ch = np.array([-0.020, 0.020])
    def f(Y, A):
        r = env(Y) - 0.0016 * np.exp(-(np.min(np.abs(Y[..., None] - ch), -1) / 0.0040) ** 8)
        if hi:
            k = 10; d = np.abs((A * k / TAU + 0.5) % 1 - 0.5) * TAU / k * r
            r = r - 0.0070 * zf.smoothstep(0.0040, 0.0030, d) * zf.smoothstep(0.0118, 0.0106, np.abs(Y))
            r = r - 0.0030 * zf.smoothstep(0.0034, 0.0026, d) * zf.smoothstep(0.0068, 0.0058, np.abs(np.abs(Y) - 0.0345))
        return r
    rows = np.linspace(-0.0535, 0.0520, 260) if hi else [-0.0535, -0.0470, -0.0360, -0.0250, -0.0232, -0.0168, -0.0150, 0.0, 0.0150, 0.0168, 0.0232, 0.0250, 0.0360, 0.0460, 0.0520]
    o = revol(f, 0, 0, 300 if hi else 18, 0, rows=rows)
    out = [(o, 'azul')]
    if hi:
        out += [(revol(lambda Y, A: env(Y) - 0.0064, -0.0115, 0.0115, 60, 8), 'void')]
        out += [(rotulo_curvo('ATURDIDORA', 0.0056, env, 0.0272, x), 'crema') for x in (0, PI)] + [(rotulo_curvo('SONORA 170 dB', 0.0052, env, -0.0272, x), 'amarillo') for x in (0, PI)]
    return out + espoleta(0.0505, hi)


pieza('stun', 'stun', aturdidora, D)


def pem(hi):
    """Núcleo oscuro entre dos bobinas de cobre; los tres aros del centro se cargan uno tras otro."""
    n = 72 if hi else 18; e = 0.08
    core = lathe([(-e, 0.0320), (-e + 0.003, 0.0350), (-0.0640, 0.0350), (-0.0635, 0.0300), (0.0635, 0.0300), (0.0640, 0.0350), (e - 0.003, 0.0350), (e, 0.0310)], axis='y', n=n)
    out = [(core, 'negro')]
    for s in SIDES:
        if hi:
            m = 9; pr = [(-0.0115, 0.0310)]
            for i in range(m * 8 + 1):
                u = i / (m * 8); pr.append((-0.0110 + 0.0220 * u, 0.0404 + 0.0016 * abs(math.sin(u * m * PI))))
            o = lathe(pr + [(0.0115, 0.0310)], axis='y', n=n)
        else:
            o = lathe([(-0.0115, 0.0310), (-0.0105, 0.0415), (0.0105, 0.0415), (0.0115, 0.0310)], axis='y', n=n)
        out.append((zf.place(o, (0, s * 0.05, 0)), 'copper'))
        for t in SIDES:
            y = s * 0.05 + t * 0.0128
            out.append((lathe([(y - 0.0014, 0.0300), (y - 0.0014, 0.0430), (y + 0.0014, 0.0430), (y + 0.0014, 0.0300)], axis='y', n=n), 'grafito'))
    if hi:      # aisladores entre bobinas, asientos de los aros y toma de carga
        out += [(B(box(x, 0, z, 0.0060, 0.0740, 0.0060, ry(a)), hi, 0.0010), 'crema') for a, x, z in aro(4, 0.0325, lambda *w: w, PI / 4)]
        out += [(toro(0.0325, 0.0036, 72, 14, (0, y, 0)), 'plomo') for y in (-0.025, 0, 0.025)]
        out += [(rotulo_curvo('PEM-10', 0.0090, 0.0350, y, a), 'amarillo') for y in (0.0715,) for a in (0, PI)]
    return out + espoleta(e - 0.001, hi)


pieza('emp', 'emp', pem, D)


# ------------------------------------------------------------------ sensor de movimiento (origen en el suelo)
def sensor(hi):
    n = 48 if hi else 16
    o = lathe([(0.0, 0.0380), (0.0030, 0.0420), (0.0200, 0.0420), (0.0260, 0.0370), (0.0480, 0.0330), (0.0600, 0.0220), (0.0620, 0.0150), (0.1260, 0.0135), (0.1270, 0.0165), (0.1360, 0.0165), (0.1360, 0.0105), (0.1300, 0.0100), (0.1300, 0.001)], axis='y', n=n)
    out = [(o, 'grafito')]
    if hi:
        cut(o, aro(12, 0.0170, lambda a, x, z: box(x, 0.1315, z, 0.0022, 0.0100, 0.0022, ry(a))) + aro(5, 0.0350, lambda a, x, z: box(x, 0.0370, z, 0.0150, 0.0016, 0.0120, ry(a)), 0.3) + aro(5, 0.0350, lambda a, x, z: box(x, 0.0420, z, 0.0150, 0.0016, 0.0120, ry(a)), 0.3))
        out += [(rotulo_curvo('SENSOR MOV.', 0.0056, 0.0420, 0.0115, a), 'crema') for a in (0.0, 2 * PI / 3, -2 * PI / 3)]
        out += [(tubo(curva((0.0150, 0.120, 0.0090), (0.0230, 0.100, 0.0130), (0.0210, 0.070, 0.0130), (0.0260, 0.050, 0.0160), n=8), 0.0015, 10), 'negro')]
    for a in (PI / 3 + i / 3 * TAU for i in range(3)):       # bisagras de las patas
        s, c = math.sin(a), math.cos(a)
        out += [(caja(s * 0.0430 + c * t * 0.0085, 0.0130, c * 0.0430 - s * t * 0.0085, 0.0040, 0.0170, 0.0180, hi, 0.0012, rot=ry(a)), 'steel') for t in SIDES]
    return out


pieza('motion_sensor', 'motion_sensor', sensor, 2.6)


def sensor_pata(hi):
    """Pata articulada hacia +Z, con zapata; origen en el eje."""
    o = B(prism([(-0.0050, -0.0045), (0.0600, -0.0085), (0.0680, -0.0060), (0.0680, -0.0020), (0.0100, 0.0060), (-0.0050, 0.0050)], -0.0060, 0.0060), hi, 0.0009)
    if hi:
        cut(o, [H.slot(0, 0, 0.0320, 0.0380, 0.0052, 0.05, 'y', 'z')])
    return [(o, 'plomo'), (caja(0, -0.0085, 0.0700, 0.0200, 0.0080, 0.0180, hi, 0.0020), 'rubber'), (cyl(0, 0, 0, 0.0032, 0.0230, 'x', 14 if hi else 6), 'bare')]


pieza('sensor_pata', 'sensor_pata', sensor_pata, 2.6)


def sensor_mastil(hi):
    n = 28 if hi else 10
    o = lathe([(0.1240, 0.0094), (0.2520, 0.0085), (0.2530, 0.0130), (0.2580, 0.0130), (0.2580, 0.0040)], axis='y', n=n)
    if hi:
        cut(o, [box(0, y, 0.0100, 0.0040, 0.0014, 0.0040) for y in np.linspace(0.140, 0.240, 11)])
    return [(o, 'bare')]


pieza('sensor_mastil', 'sensor_mastil', sensor_mastil, 2.6)


def sensor_cabeza(hi):
    """Cabezal giratorio con la lente hacia +Z; origen en su centro (y = 0,28)."""
    o = B(prism(rr(0.0560, 0.0460, 0.0120, n=6 if hi else 2), -0.0240, 0.0220, 'z'), hi, 0.0030, True)
    out = [(o, 'grafito')]
    n = 36 if hi else 12
    out.append((lathe([(0.0150, 0.0190), (0.0290, 0.0190), (0.0320, 0.0170), (0.0320, 0.0140), (0.0270, 0.0125), (0.0270, 0.001)], (0, -0.0010, 0), 'z', n), 'negro'))
    if hi:
        cut(o, [box(s * 0.0285, -0.012 + i * 0.006, -0.0060, 0.0040, 0.0022, 0.0220) for s in SIDES for i in range(5)])
        out += [(lathe([(0.0260, 0.0128), (0.0285, 0.0100), (0.0298, 0.0050), (0.0300, 0.001)], (0, -0.0010, 0), 'z', 36), 'lente')]
        out += [(rotulo('IR 360', 0.0070, (0, 0.0080, -0.0241), ry(PI)), 'crema'), (rotulo('14 M', 0.0070, (0, -0.0040, -0.0241), ry(PI)), 'crema')]
    out.append((caja(0, 0.0255, -0.0130, 0.0150, 0.0070, 0.0140, hi, 0.0012), 'steel'))
    out.append((lathe([(-0.0300, 0.0100), (-0.0220, 0.0130)], axis='y', n=20 if hi else 8), 'steel'))
    return out


pieza('sensor_cabeza', 'sensor_cabeza', sensor_cabeza, 2.8)
pieza('sensor_antena', 'sensor_antena', lambda hi: antena(0.105, 0.0024, hi), 2.4)


def sensor_aro(hi):
    """Aro emisor que barre alrededor del mástil: el tubo luminoso lo pone el juego por fuera."""
    n = 56 if hi else 16
    a = lathe([(-0.0050, 0.0520), (-0.0050, 0.0585), (0.0050, 0.0585), (0.0050, 0.0520)], axis='y', n=n); cut(a, [cyl(0, 0, 0, 0.0525, 0.05, 'y', n)])
    c = lathe([(-0.0080, 0.0150), (0.0080, 0.0150)], axis='y', n=28 if hi else 10)
    return [(a, 'negro'), (B(c, hi, 0.0012), 'steel')] + [(caja(s * 0.0330, 0, 0, 0.0420, 0.0050, 0.0080, hi, 0.0010), 'steel') for s in SIDES]


pieza('sensor_aro', 'sensor_aro', sensor_aro, 2.0)


# ------------------------------------------------------------------ señuelo sonoro
def senuelo(hi):
    n = 64 if hi else 18; r = 0.0345
    o = lathe([(-0.0750, 0.0310), (-0.0720, r), (-0.0480, r), (-0.0470, r - 0.0015), (-0.0125, r - 0.0015), (-0.0115, r), (0.0560, r), (0.0600, r + 0.0010), (0.0700, r + 0.0010), (0.0750, r - 0.0030), (0.0750, 0.0290), (0.0700, 0.0280), (0.0640, 0.001)], axis='y', n=n)
    out = [(o, 'plomo')]
    if hi:      # rejillas del altavoz en el costado y mandos
        cut(o, [zf.place(cyl(0, 0, 0, 0.0022, 0.008, 'z', 12), (math.sin(a) * r, y, math.cos(a) * r), ry(a)) for a0 in (PI / 2, -PI / 2) for i in range(6) for j in range(5) for a, y in ((a0 + (i - 2.5) * 0.155, 0.010 + j * 0.0080),)])
        out += [(rotulo_curvo('SEÑUELO', 0.0110, r, 0.0360, a), 'crema') for a in (PI, 0.0)] + [(rotulo_curvo('EMISOR ACÚSTICO', 0.0056, r, 0.0225, a), 'amarillo') for a in (PI, 0.0)]
        out += [(zf.place(lathe([(0, 0.0055), (0.0030, 0.0050), (0.0034, 0.0044)], axis='z', n=24), (0, 0.004, r - 0.0010)), 'steel'), (zf.place(lathe([(0, 0.0055), (0.0030, 0.0050), (0.0034, 0.0044)], axis='z', n=24), (0, 0.004, -r + 0.0010), ry(PI)), 'steel')]
    for a in (i / 3 * TAU + PI / 6 for i in range(3)):
        s, c = math.sin(a), math.cos(a)
        out += [(caja(s * 0.0355 + c * t * 0.0070, -0.0600, c * 0.0355 - s * t * 0.0070, 0.0030, 0.0120, 0.0090, hi, 0.0010, rot=ry(a)), 'steel') for t in SIDES]
    out.append((cyl(0.0305, 0.0730, 0, 0.0036, 0.0100, 'y', 20 if hi else 8), 'steel'))
    return out


pieza('decoy', 'decoy', senuelo, D * 0.8)


def senuelo_pata(hi):
    """Pata plegable: origen en el eje, estirada hacia +Y (plegada contra el cuerpo)."""
    o = B(prism([(-0.0030, -0.0040), (0.0030, -0.0040), (0.0024, 0.0480), (0.0010, 0.0530), (-0.0026, 0.0530)], -0.0048, 0.0048), hi, 0.0008)
    if hi:
        cut(o, [H.slot(0, 0.0250, 0, 0.0300, 0.0040, 0.03, 'z', 'y')])
    return [(o, 'grafito'), (caja(0, 0.0530, 0.0005, 0.0120, 0.0060, 0.0070, hi, 0.0016), 'rubber')]


pieza('decoy_pata', 'decoy_pata', senuelo_pata, D * 0.8)


def senuelo_cono(hi):
    """Bocina del altavoz: vibra con cada disparo falso."""
    n = 48 if hi else 16
    o = lathe([(0.0660, 0.0120), (0.0740, 0.0150), (0.0830, 0.0245), (0.0900, 0.0290), (0.0920, 0.0290), (0.0925, 0.0270), (0.0860, 0.0220), (0.0800, 0.0120), (0.0790, 0.001)], axis='y', n=n)
    out = [(o, 'negro')]
    if hi:
        out += [(toro(q, 0.0009, 40, 8, (0, 0.0915, 0)), 'steel') for q in (0.0080, 0.0140, 0.0200)] + [(box(0, 0.0915, 0, 0.0540, 0.0016, 0.0016, ry(a)), 'steel') for a in (0, PI / 3, 2 * PI / 3)]
    return out


pieza('decoy_cono', 'decoy_cono', senuelo_cono, D * 0.8)
pieza('decoy_antena', 'decoy_antena', lambda hi: antena(0.150, 0.0025, hi), 2.4)


# ------------------------------------------------------------------ barrera: módulos de 0,8 m que se repiten a lo ancho
def chapa(w, y0, y1, t, hi, f, step=0.0045, low=(1, 1)):
    """Plancha con las dos caras en malla: f(x, y, cara) hunde (-) o abomba (+) la superficie."""
    nx, ny = (int(w / step), int((y1 - y0) / step)) if hi else low
    X, Y = np.meshgrid(np.linspace(-w / 2, w / 2, nx + 1), np.linspace(y0, y1, ny + 1), indexing='ij')
    v = np.concatenate([np.stack([X, Y, s * (t / 2 + (f(X, Y, s) if hi or nx > 1 else 0 * X))], -1).reshape(-1, 3) for s in (1, -1)])
    n = (nx + 1) * (ny + 1); q = lambda i, j: i * (ny + 1) + j
    F = [(q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1)) for i in range(nx) for j in range(ny)]
    F += [tuple(n + k for k in reversed(a)) for a in F]
    rim = [q(i, 0) for i in range(nx + 1)] + [q(nx, j) for j in range(1, ny + 1)] + [q(i, ny) for i in range(nx - 1, -1, -1)] + [q(0, j) for j in range(ny - 1, 0, -1)]
    F += [(a, n + a, n + b, b) for a, b in zip(rim, rim[1:] + rim[:1])]
    return H._solid('chapa', v, F)


def hundido(X, Y, x0, x1, y0, y1, d, r=0.010):
    """Panel embutido de bordes suaves."""
    m = np.minimum(np.minimum(X - x0, x1 - X), np.minimum(Y - y0, y1 - Y))
    return -d * zf.smoothstep(0, r, m)


def abolla(X, Y, s, dents):
    z = 0 * X
    for x, y, r, d, k in dents:
        q = np.hypot(X - x, (Y - y) * 1.15) / r
        q = q * (1 + 0.16 * np.sin(3 * np.arctan2(Y - y, X - x) + x * 40))
        z += (-d if s == k else d * 0.55) * np.exp(-q ** 2.4) + (d * 0.16 * np.exp(-((q - 1.35) / 0.35) ** 2) if s == k else 0)
    return z * zf.smoothstep(0.300, 0.345, Y)       # la franja pintada de abajo queda lisa


def pega(o, fz):
    """Amolda un rótulo a los golpes de la chapa."""
    p = zf.coords(o); s = np.sign(p[0, 2]); p[:, 2] += s * fz(p[:, 0], p[:, 1], s); zf.set_coords(o, p)
    return o


def dentro(x, y, poly):
    c = False
    for (a, b), (d, e) in zip(poly, poly[1:] + poly[:1]):
        if (b > y) != (e > y) and x < (d - a) * (y - b) / (e - b) + a:
            c = not c
    return c


def rotura(x, y, r, n, seed, ax=1.0, ay=1.0):
    """Contorno desgarrado de un agujero."""
    g = np.random.default_rng(seed)
    return [(x + math.cos(a) * r * ax * k, y + math.sin(a) * r * ay * k) for a, k in ((i / n * TAU, g.uniform(0.72, 1.18)) for i in range(n))]


def petalos(pts, z, s, seed, L=0.022):
    """Lengüetas de chapa dobladas hacia fuera en el borde de un agujero."""
    g = np.random.default_rng(seed); out = []; c = np.mean(pts, 0)
    for i in range(len(pts)):
        a, b = np.array(pts[i]), np.array(pts[(i + 1) % len(pts)]); m = (a + b) / 2; d = m - c; d /= np.linalg.norm(d); l = L * g.uniform(0.5, 1.2)
        tip = m + d * l * 0.45; e = (a - b) * 0.12
        v = [(*(a - e), z - s * 0.001), (*(b + e), z - s * 0.001), (*tip, z + s * l * 0.75)]; w = [(p[0] - d[0] * 0.002, p[1] - d[1] * 0.002, p[2] + s * 0.0014) for p in v]
        out.append((H._solid('petalo', v + w, [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]), 'bare'))
    return out


def tizne(x, y, r, s, zf_, seed, huecos=()):
    """Quemadura en tres tonos: manchas de borde desgarrado, una sobre otra, que siguen los golpes de la chapa."""
    g = np.random.default_rng(seed); st = 0.0040; n = int(r / st) + 1; m = 40
    k = np.convolve(np.tile(g.uniform(0, 1, m), 3), (0.2, 0.6, 0.2), 'same')[m:2 * m] ** 1.3; k = np.append(k, k[0])     # largo de cada lengua
    out = []
    for q, (e, mat) in enumerate(((1.0, 'tiznado'), (0.74, 'quemado'), (0.46, 'hollin'))):
        v, f = [], []
        for i in range(-n, n + 1):
            for j in range(-n, n + 1):
                a, b = i * st, j * st; t = (math.atan2(b, a) / TAU % 1) * m
                if math.hypot(a, b) > r * e * (0.42 + 0.58 * np.interp(t, np.arange(m + 1), k)) or y + b > 1.525 or any(dentro(x + a, y + b, h) for h in huecos):
                    continue
                c = len(v)
                for u, w in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    X, Y = x + a + u * st * 0.5, y + b + w * st * 0.5; v.append((X, Y, zf_(X, Y, s) + s * (0.0004 + 0.0004 * q)))
                f.append((c, c + 1, c + 2, c + 3) if s > 0 else (c + 3, c + 2, c + 1, c))
        if v:
            out.append((zf.mesh_object('tizne', v, f, smooth=False), mat))
    return out


def grieta(pts, zf_, s, seed, r=0.0020):
    g = np.random.default_rng(seed); q = [np.array(pts[0], float)]
    for a, b in zip(pts, pts[1:]):
        a, b = np.array(a, float), np.array(b, float); d = b - a; nrm = np.array([-d[1], d[0]]) / np.linalg.norm(d)
        q += [a + d * k + nrm * g.uniform(-0.010, 0.010) for k in np.linspace(0, 1, 7)[1:]]
    return tubo([(p[0], p[1], zf_(p[0], p[1], s) + s * 0.0004) for p in q], r, 5)


def impacto(x, y, s, zf_, r=0.0105):
    z = zf_(x, y, s); R = np.eye(3) if s > 0 else ry(PI)
    a = lathe([(-0.003, r), (0.0004, r), (0.0012, r * 0.72), (-0.0002, r * 0.52), (-0.0005, 0.0005)], axis='z', n=9, phase=x * 50)
    b = lathe([(-0.003, r * 0.46), (0.0006, r * 0.42), (0.0006, 0.0005)], axis='z', n=9)
    return [(zf.place(a, (x, y, z), R), 'bare'), (zf.place(b, (x, y, z), R), 'hollin')]


def galones(y, h, z, x0, x1, hi):
    """Franja de aviso amarilla y negra."""
    if not hi:
        return []
    out = []
    for s in SIDES:
        out.append((box(0, y, s * z, x1 - x0, h, 0.0012), 'negro'))
        n = 5; w = (x1 - x0) / n; k = h
        for i in range(n):
            a = x0 + i * w; q = [(a, y - h / 2), (a + w * 0.5, y - h / 2), (min(x1, a + w * 0.5 + k), y + h / 2), (min(x1, a + k), y + h / 2)]
            out.append((prism(q, s * z - 0.0011, s * z + 0.0011, 'z'), 'amarillo'))
    return out


LOW_BODY, TOP_BODY = 0.150, 0.080


def disp_baja(dents):
    def f(X, Y, s):
        return hundido(X, Y, -0.315, 0.315, 0.555, 0.825, 0.010) + hundido(X, Y, -0.315, 0.315, 0.335, 0.470, 0.008) + abolla(X, Y, s, dents)
    return f


def disp_alta(dents):
    def f(X, Y, s):
        rib = 0.006 * np.maximum(0, 1 - np.abs(np.abs(X) - 0.205) / 0.012) * (np.abs(Y - 1.15) < 0.20)
        return hundido(X, Y, -0.300, 0.300, 0.925, 1.375, 0.009, 0.014) + rib + abolla(X, Y, s, dents)
    return f


def agujeros(o, specs, t, hi):
    """Atraviesa la plancha y ennegrece el corte: specs = (x, y, radio, lados, semilla, ax, ay)."""
    if not specs:
        return []
    ctr = [rotura(x, y, r, n, k, ax, ay) for x, y, r, n, k, ax, ay in specs]
    cut(o, [prism(q, -0.3, 0.3, 'z') for q in ctr])
    return ctr


def barrera_baja(dents=(), holes=(), shots=(), soot=(), cracks=(), low=(1, 1), rib=True):
    fz = disp_baja(dents); at = lambda x, y, s: float(s * (LOW_BODY / 2 + fz(np.array(x), np.array(y), s)))
    def f(hi):
        o = chapa(0.740, 0.050, 0.905, LOW_BODY, hi, fz, low=low); ctr = agujeros(o, holes, LOW_BODY, hi)
        if hi:
            pinta(o, 'plomo')
        out = [(o, 'plomo')]
        out += [(caja(s * 0.3760, 0.4600, 0, 0.0480, 0.9100, 0.2100, hi, 0.0050, True), 'grafito') for s in SIDES]
        out.append((caja(0, 0.0300, 0, 0.7980, 0.0600, 0.2500, hi, 0.0060, True), 'negro'))
        for y in (0.115, 0.515, 0.880):
            r = caja(0, y, 0, 0.7060, 0.0560, 0.1860, hi, 0.0050, True)
            if not rib and y == 0.515:
                cut(r, [prism(rotura(0.02, 0.52, 0.13, 9, 5, 1.0, 1.2), -0.3, 0.3, 'z')])
            out.append((r, 'grafito'))
        if hi:
            for s in SIDES:
                R = np.eye(3) if s > 0 else ry(PI)
                out += [(tornillo(e * 0.3760, y, s * 0.1050, 0.0090, R @ rx(PI / 2), 0.0030), 'steel') for e in SIDES for y in np.linspace(0.10, 0.86, 6)]
                out += [(tornillo(x, y, s * 0.0930, 0.0060, R @ rx(PI / 2), 0.0024), 'steel') for y in (0.115, 0.880) for x in np.linspace(-0.30, 0.30, 5)]
                if not holes:
                    out += [(pega(rotulo(a, k, (x * s, y, s * LOW_BODY / 2), R, 0.0006, 0.004), fz), c) for a, k, x, y, c in (('BLINDAJE MÓVIL', 0.0640, 0, 0.730, 'crema'), ('ZF-B2', 0.0560, 0.20, 0.625, 'amarillo'))]
                out.append((tubo(curva((-0.10, 0.375, s * 0.066), (-0.095, 0.400, s * 0.088), (0, 0.404, s * 0.092), (0.095, 0.400, s * 0.088), (0.10, 0.375, s * 0.066), n=8), 0.0085, 14), 'rubber'))
        out += galones(0.235, 0.130, LOW_BODY / 2 + (0.0004 if not dents else -0.0002), -0.330, 0.330, hi)
        return out + danos(hi, ctr, holes, shots, soot, cracks, at, LOW_BODY)
    return f


def danos(hi, ctr, holes, shots, soot, cracks, at, t):
    if not hi:
        return []
    out = []
    for q, (x, y, r, *_, seed, ax, ay) in zip(ctr, holes):
        for s in SIDES:
            out += petalos(q, at(x, y, s), s, seed + s, r * 0.55)
    for x, y, s in shots:
        out += impacto(x, y, s, at)
    for i, (x, y, r, s) in enumerate(soot):
        out += tizne(x, y, r * 1.15, s, at, i + 3, ctr)
    for i, (pts, s) in enumerate(cracks):
        out.append((grieta(pts, at, s, i + 11), 'void'))
    return out


def barrera_alta(dents=(), holes=(), shots=(), soot=(), cracks=(), low=(1, 1), bite=None):
    fz = disp_alta(dents); at = lambda x, y, s: float(s * (TOP_BODY / 2 + fz(np.array(x), np.array(y), s)))
    def f(hi):
        o = chapa(0.690, 0.780, 1.560, TOP_BODY, hi, fz, low=low)
        ctr = agujeros(o, holes, TOP_BODY, hi)
        rail = caja(0, 1.5500, 0, 0.7900, 0.0440, 0.1300, hi, 0.0050, True)
        tops = [caja(s * 0.3650, 1.5820, 0, 0.0600, 0.0360, 0.1300, hi, 0.0050, True) for s in SIDES]
        if bite:
            for q in (o, rail):
                cut(q, [prism(bite, -0.3, 0.3, 'z')])
        out = [(o, 'plomo'), (rail, 'grafito'), *((q, 'grafito') for q in tops)]
        out += [(caja(s * 0.3500, 1.1600, 0, 0.0440, 0.7600, 0.1000, hi, 0.0040, True), 'grafito') for s in SIDES]
        if hi:
            for s in SIDES:
                R = np.eye(3) if s > 0 else ry(PI)
                out += [(tornillo(e * 0.3500, y, s * 0.0500, 0.0075, R @ rx(PI / 2), 0.0026), 'steel') for e in SIDES for y in np.linspace(0.95, 1.50, 5)]
                out += [(B(box(e * 0.3500, 0.865 + i * 0.030, s * 0.0505, 0.0300, 0.0100, 0.0040), hi, 0.0010), 'steel') for e in SIDES for i in range(2)]
                out.append((caja(0, 1.4300, s * (TOP_BODY / 2), 0.6340, 0.0760, 0.0040, hi, 0.0010), 'negro') if not bite else (None, ''))
                if not bite:
                    out += [(pega(rotulo(a, k, (0, y, s * TOP_BODY / 2), R, 0.0006, 0.004), fz), 'crema') for a, k, y in (('ZERO FRONT', 0.0760, 1.170),)]
        if bite:    # costillas partidas y cable colgando en la rotura
            m = 14 if hi else 6
            out += [(tubo(curva((-0.10, 1.40, 0.012), (-0.06, 1.44, 0.016), (-0.045, 1.50, 0.030), n=5), 0.0055, m), 'steel'), (tubo(curva((0.10, 1.38, -0.010), (0.075, 1.43, -0.020), (0.080, 1.475, -0.050), n=5), 0.0055, m), 'steel')]
            if hi:
                out += [(tubo(curva((0.125, 1.545, 0.02), (0.10, 1.535, 0.03), (0.075, 1.49, 0.045), (0.07, 1.44, 0.05), n=8), 0.0040, 10), 'rojo')]
                for s in SIDES:
                    out += petalos([p for p in bite if p[1] < 1.52], at(0, 1.40, s), s, 9 + s, 0.026)
        return out + danos(hi, ctr + ([bite] if bite else []), holes, shots, soot, cracks, at, TOP_BODY)
    return f


def disparos(n, seed, y0, y1, w=0.30):
    g = np.random.default_rng(seed)
    return [(g.uniform(-w, w), g.uniform(y0, y1), 1 if i % 2 else -1) for i in range(n)]


BAR = dict(density=0.85, ex=0.006)
pieza('bar_baja0', 'barrera_baja', barrera_baja(), **BAR)
pieza('bar_baja1', 'barrera_baja1', barrera_baja(
    dents=[(-0.14, 0.66, 0.10, 0.030, 1), (0.18, 0.42, 0.075, 0.022, 1), (0.13, 0.70, 0.11, 0.030, -1), (-0.20, 0.38, 0.07, 0.020, -1)], shots=disparos(16, 3, 0.30, 0.82),
    soot=[(-0.14, 0.66, 0.15, 1), (0.13, 0.70, 0.17, -1), (0.18, 0.42, 0.10, 1)], cracks=[([(-0.10, 0.70), (0.02, 0.76), (0.14, 0.80)], 1), ([(0.08, 0.66), (-0.06, 0.60), (-0.16, 0.62)], -1)], low=(10, 11)), **BAR)
pieza('bar_baja2', 'barrera_baja2', barrera_baja(
    dents=[(0.02, 0.53, 0.17, 0.034, 1), (-0.22, 0.74, 0.09, 0.026, 1), (0.02, 0.53, 0.15, 0.018, -1), (0.22, 0.75, 0.10, 0.030, -1)], holes=[(0.02, 0.53, 0.062, 9, 5, 1.1, 0.95), (-0.21, 0.40, 0.024, 7, 8, 1, 1)],
    shots=disparos(18, 7, 0.32, 0.84), soot=[(0.02, 0.53, 0.25, 1), (0.02, 0.53, 0.25, -1), (0.22, 0.75, 0.12, -1), (-0.22, 0.74, 0.12, 1)],
    cracks=[([(0.08, 0.57), (0.18, 0.66), (0.29, 0.70)], 1), ([(-0.04, 0.58), (-0.12, 0.70), (-0.10, 0.80)], 1), ([(0.09, 0.50), (0.20, 0.44), (0.30, 0.45)], -1), ([(-0.05, 0.56), (-0.18, 0.62), (-0.30, 0.60)], -1)], low=(12, 13), rib=False), **BAR)
pieza('bar_alta0', 'barrera_alta', barrera_alta(), **BAR)
pieza('bar_alta1', 'barrera_alta1', barrera_alta(
    dents=[(0.12, 1.14, 0.11, 0.024, 1), (-0.19, 1.30, 0.08, 0.018, 1), (-0.13, 1.08, 0.11, 0.024, -1), (0.20, 1.27, 0.07, 0.016, -1)], holes=[(-0.17, 1.02, 0.022, 7, 4, 1, 1), (0.21, 1.33, 0.017, 7, 6, 1, 1)],
    shots=disparos(16, 12, 0.95, 1.38), soot=[(0.12, 1.14, 0.17, 1), (-0.13, 1.08, 0.17, -1), (-0.17, 1.02, 0.07, 1)], cracks=[([(0.16, 1.18), (0.25, 1.28), (0.24, 1.40)], 1), ([(-0.16, 1.13), (-0.22, 1.25), (-0.30, 1.30)], -1)], low=(10, 10)), **BAR)
_mella = [(-0.150, 1.70), (-0.128, 1.560), (-0.098, 1.505), (-0.105, 1.455), (-0.058, 1.415), (-0.030, 1.352), (0.012, 1.388), (0.048, 1.362), (0.072, 1.428), (0.118, 1.462), (0.104, 1.512), (0.142, 1.565), (0.160, 1.70)]
pieza('bar_alta2', 'barrera_alta2', barrera_alta(
    dents=[(0.0, 1.36, 0.20, 0.020, 1), (0.0, 1.36, 0.17, 0.016, -1), (0.18, 1.05, 0.09, 0.024, 1), (-0.18, 1.06, 0.09, 0.024, -1)], holes=[(0.19, 1.14, 0.030, 8, 2, 1.0, 1.15), (-0.20, 1.21, 0.020, 7, 3, 1, 1)],
    shots=disparos(16, 21, 0.95, 1.30), soot=[(0.0, 1.38, 0.24, 1), (0.0, 1.38, 0.24, -1), (0.19, 1.14, 0.09, 1), (0.19, 1.14, 0.09, -1)],
    cracks=[([(-0.03, 1.35), (-0.05, 1.24), (-0.13, 1.14), (-0.12, 1.02)], 1), ([(0.05, 1.36), (0.09, 1.25), (0.17, 1.16)], 1), ([(0.02, 1.38), (0.02, 1.22), (-0.08, 1.10)], -1), ([(-0.10, 1.45), (-0.20, 1.36), (-0.30, 1.34)], -1)], low=(12, 12), bite=_mella), **BAR)


def barrera_pata(hi):
    """Estabilizador: origen en la bisagra, abierto hacia +Z."""
    o = B(prism([(-0.012, -0.020), (0.205, -0.030), (0.210, -0.010), (0.150, 0.012), (0.012, 0.030), (-0.012, 0.026)], -0.030, 0.030), hi, 0.0040, True)
    if hi:
        cut(o, [H.slot(0, 0.0, 0.085, 0.100, 0.020, 0.2, 'x', 'z'), H.slot(0, 0.0, 0.085, 0.090, 0.026, 0.2, 'y', 'z')])
    out = [(o, 'grafito'), (caja(0, -0.0390, 0.1800, 0.1500, 0.0220, 0.0600, hi, 0.0050, True), 'rubber'), (cyl(0, 0.004, 0, 0.0130, 0.1000, 'x', 28 if hi else 10), 'steel')]
    if hi:
        out += [(rotulo('PISAR', 0.0170, (0, 0.0160, 0.110), ARRIBA @ rx(0.13), 0.0005, 0.02), 'amarillo')]
    return out


pieza('bar_pata', 'barrera_pata', barrera_pata, 1.0, 0.004)


# ------------------------------------------------------------------ botiquín
GRANDE = dict(density=1.1, ex=0.004)


def arcon(w, d, y0, y1, t, r, hi, b=0.006):
    """Caja abierta por arriba."""
    o = losa(w, d, y0, y1, r, hi, b, True)
    return cut(o, [losa(w - 2 * t, d - 2 * t, y0 + t, y1 + 0.1, max(0.004, r - t), hi)])


def botiquin(hi):
    out = [(losa(0.660, 0.480, 0.0, 0.040, 0.030, hi, 0.0060, True), 'negro')]
    c = arcon(0.600, 0.420, 0.036, 0.345, 0.016, 0.030, hi)
    q = losa(0.606, 0.426, 0.0750, 0.1250, 0.033, hi); cut(q, [losa(0.590, 0.410, 0, 0.3, 0.026, hi)])
    out += [(c, 'crema'), (q, 'grafito')]
    for x in SIDES:
        for z in SIDES:     # esquineras de goma
            out.append((losa(0.050, 0.050, 0.040, 0.335, 0.018, hi, 0.0040, True, x * 0.282, z * 0.192), 'negro'))
        out.append((caja(x * 0.3060, 0.3000, 0, 0.0180, 0.0560, 0.1900, hi, 0.0040, True), 'negro'))
        if hi:
            out.append((tubo(curva((x * 0.312, 0.300, -0.070), (x * 0.334, 0.297, -0.062), (x * 0.336, 0.296, 0), (x * 0.334, 0.297, 0.062), (x * 0.312, 0.300, 0.070), n=8), 0.0070, 14), 'rubber'))
    for z in SIDES:
        R = np.eye(3) if z > 0 else ry(PI)
        out.append((caja(0, 0.2500, z * 0.2095, 0.2100, 0.1760, 0.0060, hi, 0.0030, True), 'grafito'))
        if hi:
            out += [(rotulo(a, 0.0270, (z * -x * 0.1980, 0.262, z * 0.2100), R, 0.0005), 'rojo') for a, x in (('AUXILIO', 1), ('MÉDICO', -1))]
            out += [(rotulo(a, 0.0125, (z * -x * 0.1980, 0.230, z * 0.2100), R, 0.0005), 'negro') for a, x in (('PRIMERA RESPUESTA', 1), ('ESTACIÓN DE CURA', -1))]
            out += [(tornillo(x * 0.0940, 0.2500 + y * 0.0760, z * 0.2125, 0.0050, R @ rx(PI / 2), 0.0018), 'steel') for x in SIDES for y in SIDES]
    for x in SIDES:         # cierres abiertos al frente
        out.append((caja(x * 0.200, 0.3200, 0.2150, 0.0400, 0.0400, 0.0120, hi, 0.0020, True), 'steel'))
    for x in SIDES:
        out.append((cyl(x * 0.190, 0.3470, -0.2170, 0.0090, 0.0800, 'x', 24 if hi else 8), 'steel'))
    out.append((cyl(0.3180, 0.3300, -0.1200, 0.0110, 0.0200, 'x', 24 if hi else 8), 'steel'))
    return out


pieza('botiquin', 'med_station', botiquin, **GRANDE)


def tapa(w, d, h, r, mat, extra, hi, t=0.014, hueco=True):
    """Tapa con la bisagra en el origen: cerrada ocupa z de 0 a d."""
    o = losa(w, d, 0.0, h, r, hi, 0.0060, True)
    if hueco:
        cut(o, [losa(w - 2 * t, d - 2 * t, -0.1, h - t, max(0.004, r - t), hi)])
    zf.place(o, (0, 0, d / 2))
    return [(o, mat)] + extra


def botiquin_tapa(hi):
    e = [(caja(0, 0.0580, 0.2100, 0.2400, 0.0100, 0.0900, hi, 0.0030, True), 'negro'), (caja(0, 0.0290, 0.2100, 0.3300, 0.0240, 0.2300, hi, 0.0040, True), 'negro')]
    e += [(losa(0.0440, 0.0440, 0.0040, 0.0570, 0.016, hi, 0.0040, True, x * 0.284, 0.210 + z * 0.194), 'negro') for x in SIDES for z in SIDES]
    if hi:
        e += [(tubo(curva((-0.080, 0.062, 0.210), (-0.074, 0.076, 0.210), (0, 0.079, 0.210), (0.074, 0.076, 0.210), (0.080, 0.062, 0.210), n=8), 0.0065, 14), 'rubber')]
        e += [(rotulo('MATERIAL SANITARIO', 0.0280, (0, 0.0550, 0.330), ARRIBA, 0.0005), 'rojo'), (rotulo('ABRIR EN CASO DE EMERGENCIA', 0.0135, (0, 0.0550, 0.100), ARRIBA, 0.0005), 'negro')]
    return tapa(0.600, 0.420, 0.055, 0.030, 'crema', e, hi)


pieza('botiquin_tapa', 'med_tapa', botiquin_tapa, **GRANDE)


def frasco(x, z, r, h, cuerpo, tapon, hi, y=0.012):
    n = 28 if hi else 9
    out = [(lathe([(y, r * 0.92), (y + 0.003, r), (y + h * 0.70, r), (y + h * 0.80, r * 0.55), (y + h * 0.84, r * 0.55)], (x, 0, z), 'y', n), cuerpo), (lathe([(y + h * 0.82, r * 0.70), (y + h, r * 0.70)], (x, 0, z), 'y', n), tapon)]
    if hi:
        out.append((lathe([(y + h * 0.18, r - 0.002), (y + h * 0.18, r + 0.0004), (y + h * 0.58, r + 0.0004), (y + h * 0.58, r - 0.002)], (x, 0, z), 'y', n), 'blanco'))
    return out


def botiquin_bandeja(hi):
    """Bandeja que sube con el material y el emisor de cura en el centro."""
    out = [(losa(0.552, 0.372, 0.0, 0.012, 0.018, hi, 0.0020), 'grafito')]
    out += [(caja(0, 0.0200, s * 0.1820, 0.5400, 0.0280, 0.0060, hi, 0.0015), 'steel') for s in SIDES]
    n = 40 if hi else 14
    out.append((lathe([(0.010, 0.0950), (0.030, 0.0900), (0.060, 0.0560), (0.170, 0.0480), (0.176, 0.0600), (0.205, 0.0720), (0.212, 0.0720), (0.212, 0.0640), (0.196, 0.0500), (0.192, 0.001)], axis='y', n=n), 'plomo'))
    if hi:
        out += [(B(box(x * 0.0515, 0.115, z * 0.0515, 0.0070, 0.0900, 0.0070, ry(PI / 4)), hi, 0.0015), 'steel') for x in SIDES for z in SIDES]
    out += frasco(-0.215, -0.110, 0.030, 0.120, 'celeste', 'blanco', hi) + frasco(-0.140, -0.125, 0.024, 0.100, 'naranja', 'blanco', hi) + frasco(-0.215, -0.035, 0.022, 0.090, 'blanco', 'rojo', hi)
    for i, z in enumerate((0.055, 0.115)):      # vendas enrolladas
        out.append((lathe([(-0.032, 0.0270), (-0.030, 0.0290), (0.030, 0.0290), (0.032, 0.0270)], (-0.205, 0.041, z), 'x', 28 if hi else 9), 'tela'))
        if hi:
            out += [(lathe([(s * 0.0326, 0.0050 + k * 0.0060), (s * 0.0330, 0.0055 + k * 0.0060)] if s > 0 else [(-0.0330, 0.0055 + k * 0.0060), (-0.0326, 0.0050 + k * 0.0060)], (-0.205, 0.041, z), 'x', 28), 'crema' if k % 2 else 'tela') for s in SIDES for k in range(4)]
    out.append((caja(-0.120, 0.034, 0.105, 0.0700, 0.0440, 0.1000, hi, 0.0020), 'blanco'))
    for i in range(4):          # autoinyectores
        x = 0.135 + i * 0.036
        out += [(cyl(x, 0.028, 0.070, 0.0125, 0.110, 'z', 20 if hi else 7), 'amarillo'), (cyl(x, 0.028, 0.138, 0.0100, 0.030, 'z', 20 if hi else 7), 'naranja')]
    out += [(caja(0.190, 0.044, -0.090, 0.1300, 0.0640, 0.1200, hi, 0.0060, True), 'rojo')]
    if hi:
        out += [(box(0.190, 0.0764, -0.090, 0.0560, 0.0012, 0.0170), 'blanco'), (box(0.190, 0.0764, -0.090, 0.0170, 0.0012, 0.0560), 'blanco'), (rotulo('GASAS', 0.0180, (-0.120, 0.0562, 0.105), ARRIBA, 0.0004), 'rojo')]
    return out


pieza('botiquin_bandeja', 'med_bandeja', botiquin_bandeja, **GRANDE)
pieza('med_antena', 'med_antena', lambda hi: antena(0.480, 0.0050, hi), density=1.6)


# ------------------------------------------------------------------ caja de suministros
def suministros(hi):
    out = [(arcon(0.850, 0.500, 0.020, 0.430, 0.018, 0.020, hi), 'oliva')]
    out += [(caja(x * 0.360, 0.0100, 0, 0.0800, 0.0200, 0.5000, hi, 0.0040, True), 'rubber') for x in SIDES]
    for x in SIDES:
        out += [(caja(x * 0.4260, 0.2950, 0, 0.0140, 0.1000, 0.2700, hi, 0.0040, True), 'grafito')]
        out += [(losa(0.0500, 0.0500, 0.0220, 0.4260, 0.010, hi, 0.0030, True, x * 0.4060, z * 0.2310), 'grafito') for z in SIDES]
        if hi:
            out.append((tubo(curva((x * 0.430, 0.300, -0.095), (x * 0.452, 0.292, -0.085), (x * 0.455, 0.288, 0), (x * 0.452, 0.292, 0.085), (x * 0.430, 0.300, 0.095), n=8), 0.0095, 14), 'rubber'))
    for z in SIDES:
        R = np.eye(3) if z > 0 else ry(PI)
        out += [(caja(x * 0.300, 0.4000, z * 0.2560, 0.0560, 0.0560, 0.0140, hi, 0.0025, True), 'steel') for x in SIDES]
        out.append((caja(0, 0.3550, z * 0.2515, 0.5400, 0.0420, 0.0080, hi, 0.0020, True), 'grafito'))        # asiento de la tira luminosa
        if hi:
            out.append((box(0, 0.1200, z * 0.2500, 0.7600, 0.0560, 0.0016), 'amarillo'))
            out += [(prism([(a, 0.092), (a + 0.040, 0.092), (a + 0.096, 0.148), (a + 0.056, 0.148)], z * 0.2500 - 0.0014, z * 0.2500 + 0.0014, 'z'), 'negro') for a in np.arange(-0.380, 0.290, 0.112)]
            out += [(rotulo('MUNICIÓN', 0.0900, (0, 0.268, z * 0.2500), R, 0.0007), 'crema'), (rotulo('5,56   7,62   9 mm   CAL. 12', 0.0270, (0, 0.196, z * 0.2500), R, 0.0007), 'crema')]
            out += [(B(box(x * 0.3650, 0.230, z * 0.2505, 0.0200, 0.2600, 0.0080), hi, 0.0030), 'oliva') for x in SIDES]
    out += [(cyl(x * 0.280, 0.4320, -0.2580, 0.0100, 0.1100, 'x', 24 if hi else 8), 'steel') for x in SIDES]
    # contenido: espuma, cargadores de pie, cajas de cartuchos y granadas
    out.append((box(0, 0.2900, 0, 0.8120, 0.0200, 0.4620), 'negro'))
    for i in range(6):
        x = 0.080 + i * 0.056
        m = B(prism([(-0.170, 0.290), (-0.098, 0.290), (-0.090, 0.350), (-0.076, 0.405), (-0.148, 0.418), (-0.163, 0.350)], x - 0.0135, x + 0.0135), hi, 0.0020)
        out.append((m, 'mag' if i % 3 else 'caqui'))
        if hi:
            out += [(cyl(x, 0.4180, -0.112, 0.0048, 0.050, 'z', 14), 'brass')]
    for i, (c, s) in enumerate((('verde', '5,56'), ('caqui', '7,62'))):
        x = 0.140 + i * 0.170
        out += [(caja(x, 0.345, 0.110, 0.1500, 0.1100, 0.1650, hi, 0.0040, True), c), (caja(x, 0.4040, 0.110, 0.1560, 0.0140, 0.1720, hi, 0.0030), c)]
        if hi:
            out += [(rotulo(s, 0.0400, (x, 0.4110, 0.110), ARRIBA, 0.0005), 'amarillo')]
    for i in range(2):
        for j in range(3):
            x, z = -0.340 + i * 0.090, -0.130 + j * 0.130
            out.append((lathe([(0.295, 0.0160), (0.310, 0.0310), (0.335, 0.0360), (0.360, 0.0310), (0.374, 0.0160), (0.376, 0.0130), (0.398, 0.0120)], (x, 0, z), 'y', 28 if hi else 9), 'oliva'))
            if hi:
                out += [(lathe([(0.3655, 0.0250), (0.3705, 0.0215)], (x, 0, z), 'y', 28), 'amarillo'), (sweep_xy([(x - 0.010, 0.402), (x + 0.008, 0.402), (x + 0.030, 0.375), (x + 0.040, 0.335)], 0.012, z), 'steel')]
    for i in range(5):          # cartuchos de escopeta en su canana
        for j in range(2):
            x, z = -0.140 + j * 0.034, -0.140 + i * 0.034
            out.append((cyl(x, 0.345, z, 0.0115, 0.0900, 'y', 20 if hi else 6), 'redhull'))
            if hi:
                out.append((cyl(x, 0.3860, z, 0.0122, 0.0140, 'y', 20), 'brass'))
    out.append((caja(-0.123, 0.330, 0.130, 0.1100, 0.0800, 0.1200, hi, 0.0030), 'crema'))
    if hi:
        out.append((rotulo('BATERÍAS', 0.0170, (-0.123, 0.3700, 0.130), ARRIBA, 0.0004), 'negro'))
    return out


def sweep_xy(path, w, z):
    return zf.place(sweep([(a, b) for a, b in path], w, 0.0016), (0, 0, z), ry(PI / 2))


pieza('suministros', 'supply_box', suministros, **GRANDE)


def suministros_tapa(hi):
    e = [(caja(0, 0.0660, 0.2600, 0.5600, 0.0060, 0.1200, hi, 0.0015, True), 'grafito')]
    e += [(caja(x * 0.3100, 0.0350, 0.5170, 0.0560, 0.0500, 0.0140, hi, 0.0025, True), 'steel') for x in SIDES]
    e += [(caja(0, 0.0400, 0.5150, 0.5300, 0.0380, 0.0060, hi, 0.0015, True), 'grafito')]
    if hi:
        e += [(B(prism([(0.050, 0.069), (0.480, 0.069), (0.470, 0.074), (0.060, 0.074)], x - 0.018, x + 0.018), hi, 0.0020), 'oliva') for x in (-0.385, -0.330, 0.330, 0.385)]
        e += [(rotulo('SUMINISTROS', 0.0600, (0, 0.0700, 0.1300), ARRIBA, 0.0006), 'crema'), (rotulo('PESO BRUTO 38 KG', 0.0240, (0, 0.0700, 0.4000), ARRIBA, 0.0006), 'crema')]
        e += [(B(box(0, 0.0490, 0.2650, 0.7600, 0.0140, 0.4100), hi, 0.0040), 'negro'), (rotulo('CONTROL DE MUNICIÓN', 0.0300, (0, 0.0420, 0.2000), rx(PI / 2), 0.0005), 'crema')]
        e += [(box(0, 0.0418, 0.2700 + i * 0.030, 0.4600, 0.0006, 0.0020), 'crema') for i in range(5)]
    else:
        e += [(box(0, 0.0490, 0.2650, 0.7600, 0.0140, 0.4100), 'negro')]
    return tapa(0.880, 0.530, 0.070, 0.020, 'oliva', e, hi)


pieza('suministros_tapa', 'supply_tapa', suministros_tapa, **GRANDE)


# ------------------------------------------------------------------ inhibidor
def inhibidor(hi):
    o = zf.place(B(prism(rr(0.3200, 0.2000, 0.0180, 0, 0.62, 6 if hi else 3), -0.1300, 0.1300, 'z'), hi, 0.0050, True), (0, 0, 0))
    out = [(o, 'grafito')]
    if hi:
        cut(o, [box(0, 0.700, -0.030 + i * 0.022, 0.2300, 0.060, 0.0090) for i in range(-3, 6)] + [box(s * 0.1600, 0.620, z, 0.0100, 0.1200, 0.0080) for s in SIDES for z in np.arange(-0.085, 0.09, 0.0170)])
        cut(o, [box(0, 0.6200, 0.1310, 0.2720, 0.0520, 0.0060)])
        R = ry(PI)
        out += [(rotulo('INHIBIDOR RF', 0.0230, (0, 0.5570, 0.1300), None, 0.0004), 'crema'), (rotulo('20 MHz - 6 GHz', 0.0120, (0, 0.5350, 0.1300), None, 0.0004), 'crema'),
                (rotulo('ALTA TENSIÓN', 0.0230, (0, 0.6750, -0.1300), R, 0.0004), 'amarillo'), (rotulo('RADIACIÓN - MANTENER 1 M', 0.0110, (0, 0.6480, -0.1300), R, 0.0004), 'amarillo')]
        for i in range(3):      # conectores traseros y cables a la antena
            x = -0.070 + i * 0.070
            out += [(lathe([(-0.016, 0.0120), (-0.013, 0.0140), (0, 0.0160)], (x, 0.590, -0.1300), 'z', 28), 'steel'), (tubo(curva((x, 0.590, -0.140), (x, 0.588, -0.165), (x * 0.7, 0.62, -0.178), (x * 0.4, 0.70, -0.150), (x * 0.2, 0.735, -0.060), n=8), 0.0055, 12), 'negro')]
        out += [(zf.place(lathe([(0, 0.0160), (0.0120, 0.0140), (0.0130, 0.0120)], axis='z', n=28), (x, 0.7000, 0.1290)), 'negro') for x in (-0.030, 0.030)]
        out += [(caja(x, 0.7000, 0.1300, 0.0560, 0.0560, 0.0060, hi, 0.0015), 'negro') for x in (-0.100, 0.100)]
        out += [(tornillo(x * 0.1450, 0.62 + y * 0.0850, z * 0.1300, 0.0060, (np.eye(3) if z > 0 else R) @ rx(PI / 2), 0.0022), 'steel') for x in SIDES for y in SIDES for z in SIDES]
    out += [(caja(x * 0.1680, 0.6900, 0, 0.0200, 0.0220, 0.1500, hi, 0.0040, True), 'rubber') for x in SIDES]
    n = 36 if hi else 12
    out.append((lathe([(0.700, 0.0560), (0.7260, 0.0520), (0.7300, 0.0400), (0.7460, 0.0360), (0.7460, 0.0230), (0.7300, 0.0220), (0.7300, 0.001)], axis='y', n=n), 'steel'))
    out.append((lathe([(0.4960, 0.0700), (0.5100, 0.0980), (0.5260, 0.0980)], axis='y', n=n), 'plomo'))
    for a in (i / 3 * TAU for i in range(3)):
        s, c = math.sin(a), math.cos(a)
        out += [(caja(s * 0.0900 + c * t * 0.0270, 0.5080, c * 0.0900 - s * t * 0.0270, 0.0090, 0.0480, 0.0480, hi, 0.0030, True, ry(a)), 'steel') for t in SIDES]
    return out


pieza('inhibidor', 'jammer_device', inhibidor, density=1.25, ex=0.004)
PATA_ANG = math.atan2(0.36, 0.50); PATA_L = math.hypot(0.36, 0.50)


def inhibidor_pata(hi):
    """Pata telescópica hacia -Y con el origen en la bisagra (a 0,50 m); la zapata queda plana con la pata abierta."""
    L = PATA_L; n = 28 if hi else 9
    out = [(lathe([(-0.330, 0.0165), (0.0120, 0.0165)], axis='y', n=n), 'plomo'), (lathe([(-L + 0.020, 0.0115), (-0.320, 0.0115)], axis='y', n=n), 'bare'), (lathe([(-0.345, 0.0170), (-0.340, 0.0220), (-0.300, 0.0220), (-0.295, 0.0170)], axis='y', n=n), 'negro')]
    if hi:
        out += [(B(box(0, -0.320, 0.024, 0.0140, 0.0340, 0.0120), hi, 0.0020), 'steel')] + [(toro(0.0166, 0.0009, 28, 6, (0, y, 0)), 'negro') for y in (-0.060, -0.075, -0.230, -0.245)]
    pie = lathe([(-0.0180, 0.0420), (-0.0120, 0.0440), (-0.0060, 0.0400), (0.0100, 0.0180), (0.0220, 0.0160)], axis='y', n=32 if hi else 12)
    out.append((zf.place(pie, (0, -L + 0.018 * math.cos(PATA_ANG), 0.018 * math.sin(PATA_ANG) * 0), rx(PATA_ANG)), 'rubber'))
    out.append((cyl(0, 0, 0, 0.0085, 0.0660, 'x', 20 if hi else 8), 'steel'))
    return out


pieza('inhibidor_pata', 'jammer_pata', inhibidor_pata, density=1.25, ex=0.004)


def inhibidor_mastil(hi):
    n = 32 if hi else 10
    out = [(lathe([(-0.270, 0.0185), (-0.010, 0.0185), (-0.010, 0.0270), (0.004, 0.0270), (0.004, 0.0100)], axis='y', n=n), 'bare')]
    if hi:
        out += [(rotulo_curvo(str(k), 0.0110, 0.0185, -0.250 + k * 0.045, 0.0), 'negro') for k in range(1, 5)]
        cut(out[0][0], [box(0, -0.020 - i * 0.0110, 0.0190, 0.0080 if i % 4 else 0.0140, 0.0010, 0.0016) for i in range(20)])
    return out


pieza('inhibidor_mastil', 'jammer_mastil', inhibidor_mastil, density=1.25, ex=0.004)


def inhibidor_plato(hi):
    """Plato parabólico con bocina; origen en la rótula, apuntando adelante y arriba."""
    M = rx(-0.4); n = 64 if hi else 20; R = 0.170
    prof = [(-0.0060 + 0.75 * (r * r) / 0.30, r) for r in np.linspace(0.001, R, 12 if hi else 5)]
    inn = [(0.0010 + 0.75 * (r * r) / 0.30, r) for r in np.linspace(R - 0.004, 0.001, 12 if hi else 5)]
    bowl = lathe(prof + [(prof[-1][0] + 0.004, R + 0.0030), (prof[-1][0] + 0.010, R)] + inn, axis='z', n=n)
    c = np.array([0, 0.045, 0.085]); put = lambda o: zf.place(o, c, M)
    out = [(put(bowl), 'crema')]
    m = 12 if hi else 5
    for i in range(3):
        a = i / 3 * TAU + PI / 2
        out.append((put(tubo([(math.cos(a) * 0.150, math.sin(a) * 0.150, 0.056), (math.cos(a) * 0.080, math.sin(a) * 0.080, 0.120), (math.cos(a) * 0.014, math.sin(a) * 0.014, 0.178)], 0.0035, m)), 'steel'))
    out.append((put(lathe([(0.150, 0.0100), (0.156, 0.0200), (0.182, 0.0200), (0.190, 0.0120)], axis='z', n=28 if hi else 10)), 'grafito'))
    if hi:      # costillas del reverso y tornillos del borde
        out += [(put(zf.place(B(prism([(0.030, -0.020), (0.155, 0.044), (0.160, 0.056), (0.030, -0.002)], -0.0025, 0.0025), hi, 0.0008), rot=rz(a) @ np.array([[1, 0, 0], [0, 0, 1], [0, 1, 0]]).T)), 'plomo') for a in np.linspace(0, TAU, 8, endpoint=False)]
        out += [(put(toro(0.118, 0.0010, 64, 6, (0, 0, 0.0365), rx(PI / 2))), 'plomo')]
    out.append((put(zf.place(B(prism(rr(0.0800, 0.0800, 0.0120, n=5 if hi else 2), -0.0560, 0.0, 'z'), hi, 0.0030, True))), 'grafito'))
    out.append((caja(0, 0.0160, 0.0080, 0.0420, 0.0560, 0.0480, hi, 0.0050, True), 'steel'))
    out.append((cyl(0, 0.0260, 0.0120, 0.0120, 0.0660, 'x', 24 if hi else 10), 'bare'))
    return out


pieza('inhibidor_plato', 'jammer_dish', inhibidor_plato, density=1.25, ex=0.004)


# ------------------------------------------------------------------ proyector del doble
def proyector(hi):
    n = 72 if hi else 24
    o = lathe([(0.0, 0.1620), (0.0060, 0.1700), (0.0240, 0.1700), (0.0320, 0.1640), (0.0560, 0.1510), (0.0600, 0.1460), (0.0600, 0.1380), (0.0560, 0.1370), (0.0560, 0.1230), (0.0600, 0.1220), (0.0600, 0.1150), (0.0400, 0.1080), (0.0400, 0.001)], axis='y', n=n)
    out = [(o, 'grafito')]
    if hi:
        cut(o, aro(18, 0.1690, lambda a, x, z: box(x, 0.0150, z, 0.0200, 0.0080, 0.0100, ry(a))))
        out += [(tornillo(x, 0.0430, z, 0.0045, ry(a) @ rx(0.50)), 'steel') for a, x, z in aro(9, 0.1580, lambda *w: w, 0.2)]
        out += [(toro(r, 0.0016, 64, 8, (0, 0.0405, 0)), 'plomo') for r in (0.0960, 0.0820)]
        out += [(zf.place(lathe([(0, 0.0090), (0.0060, 0.0085), (0.0080, 0.0050)], axis='y', n=20), (x, 0.0400, z)), 'lente') for a, x, z in aro(6, 0.0890, lambda *w: w)]
    out.append((lathe([(0.0380, 0.0640), (0.0560, 0.0560), (0.0640, 0.0520), (0.0640, 0.0440), (0.0600, 0.0420), (0.0660, 0.0300), (0.0700, 0.0140), (0.0705, 0.001)] if hi else [(0.0380, 0.0640), (0.0640, 0.0520), (0.0640, 0.0440), (0.0700, 0.001)], axis='y', n=48 if hi else 16), 'steel'))
    if hi:
        out.append((lathe([(0.0590, 0.0415), (0.0665, 0.0300), (0.0706, 0.0140), (0.0712, 0.001)], axis='y', n=48), 'lente'))
    return out


pieza('proyector', 'holo_base', proyector, density=1.6)


def proyector_petalo(hi):
    """Hoja del obturador: origen en la bisagra, cerrada hacia -Z sobre la lente."""
    n = 14 if hi else 5; r0, r1 = 0.108, 0.012
    a = np.linspace(-PI / 4 + 0.03, PI / 4 - 0.03, n)
    pts = [(math.sin(q) * r0, math.cos(q) * r0) for q in a] + [(math.sin(q) * r1, math.cos(q) * r1) for q in a[::-1]]
    o = B(prism([(x, z - r0) for x, z in pts], 0.0, 0.0050, 'y'), hi, 0.0010)
    if hi:
        cut(o, [box(0, 0.0052, -0.030 - i * 0.014, 0.052 - i * 0.012, 0.0024, 0.0030) for i in range(4)])
    return [(o, 'plomo'), (cyl(0, 0.0015, -0.0060, 0.0042, 0.0520, 'x', 16 if hi else 6), 'steel')]


pieza('proyector_petalo', 'holo_petalo', proyector_petalo, density=1.6)


# ------------------------------------------------------------------ placas de identificación (2,6 veces su tamaño)
def placa(hi):
    s = 2.6; w, h, t = 0.050 * s, 0.085 * s, 0.004 * s
    o = prism(rr(w, h, 0.045, n=9 if hi else 4), -t / 2, t / 2, 'z'); cut(o, [cyl(0, h / 2 - 0.018, 0, 0.0085, 0.1, 'z', 28 if hi else 10)])
    B(o, hi, 0.0018)
    out = [(o, 'bare')]
    if hi:
        b = prism(rr(w - 0.004, h - 0.004, 0.043, n=9), -t / 2 - 0.0008, t / 2 + 0.0008, 'z'); cut(b, [prism(rr(w - 0.012, h - 0.012, 0.039, n=9), -0.1, 0.1, 'z')]); out.append((b, 'bare'))
        for z in SIDES:
            R = np.eye(3) if z > 0 else ry(PI)
            out += [(rotulo(a, 0.0165, (0, 0.048 - i * 0.0265, z * t / 2), R, 0.0011), 'bare') for i, a in enumerate(('OPERADOR', 'ZF 014207', 'GRUPO 0+', 'UNIDAD 7', 'CÓDIGO N'))]
    return out


pieza('placa', 'dog_tag', placa, density=1.8)


def placa_cadena(hi):
    """Cadena de bolas; origen en el centro de las placas."""
    A, C, y = 0.034, 0.060, 0.150       # lazo que pasa por el ojal
    e = lambda o: (zf.set_coords(o, np.stack([zf.coords(o)[:, 0], zf.coords(o)[:, 1] * C / A + y, zf.coords(o)[:, 2]], 1)), o)[1]
    if not hi:
        return [(e(toro(A, 0.0036, 22, 5, (0, 0, 0), rx(PI / 2))), 'bare')]
    out = [(e(toro(A, 0.0012, 48, 6, (0, 0, 0), rx(PI / 2))), 'steel')]
    for a in np.linspace(0, TAU, 38, endpoint=False):
        out.append((lathe([(0.0038 * math.sin(q), max(0.0002, 0.0038 * math.cos(q))) for q in np.linspace(-1.5, 1.5, 9)], (A * math.cos(a), y + C * math.sin(a), 0), 'y', 14), 'bare'))
    return out


pieza('placa_cadena', 'dog_cadena', placa_cadena, density=1.8)

P.save()
