"""Rachas y bomba, paso 1: piezas (alta y juego).  -> art/build/rachas.blend

    bash tools/blender/pack.sh rachas dist=0.15 gap=0.05      # hay piezas de 15 m: el rayo tiene que llegar más lejos

Medidas, orígenes y ejes de client/src/render/entities/streakModels.ts. Lo que se mueve por separado (tapa, patas, cañones,
cámaras, palas, aletas) es un grupo con el origen en su eje de giro.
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
from gun_parts import rloft, rr, smooth
from hard import box, cyl, lathe, loft, merge, prism, screw, slot
from pack import Pack

PI, TAU = math.pi, math.pi * 2
S = (-1, 1)

p = Pack('rachas', step=10.0, finishes=dict(
    maletin=((0.056, 0.062, 0.050), 0.60, 0.0, 'polymer'),
    panel=((0.075, 0.080, 0.086), 0.44, 0.9, 'alu'),
    carga=((0.420, 0.350, 0.220), 0.72, 0.0, 'polymer'),
    tecla=((0.110, 0.115, 0.120), 0.55, 0.0, 'polymer'),
    dron=((0.070, 0.076, 0.082), 0.52, 0.0, 'polymer'),
    dron2=((0.046, 0.050, 0.055), 0.55, 0.0, 'polymer'),
    armazon=((0.060, 0.064, 0.068), 0.48, 0.0, 'alu'),
    pavon=((0.165, 0.175, 0.190), 0.36, 1.0, 'steel'),
    oliva=((0.070, 0.078, 0.042), 0.62, 0.0, 'alu'),
    gris=((0.085, 0.094, 0.102), 0.50, 0.0, 'alu'),
    avion1=((0.098, 0.108, 0.116), 0.50, 0.0, 'alu'),
    avion2=((0.082, 0.091, 0.099), 0.54, 0.0, 'alu'),
    avion3=((0.200, 0.216, 0.226), 0.50, 0.0, 'alu'),
    avion4=((0.168, 0.183, 0.193), 0.54, 0.0, 'alu'),
    misil=((0.270, 0.285, 0.290), 0.42, 0.0, 'alu'),
    vidrio=((0.008, 0.011, 0.015), 0.10, 0.0, 'rubber'),
    aviso=((0.640, 0.330, 0.018), 0.55, 0.0, 'alu'),
    blanco=((0.620, 0.620, 0.580), 0.60, 0.0, 'alu'),
    rojo=((0.420, 0.022, 0.014), 0.50, 0.0, 'polymer'),
    azul=((0.020, 0.080, 0.300), 0.50, 0.0, 'polymer'),
    quemado=((0.060, 0.048, 0.040), 0.62, 0.8, 'steel'),
    cinta=((0.210, 0.175, 0.095), 0.86, 0.0, 'rubber'),
    tela=((0.420, 0.390, 0.300), 0.90, 0.0, 'rubber'),
    tela2=((0.300, 0.290, 0.200), 0.90, 0.0, 'rubber'),
    cuerda=((0.130, 0.120, 0.090), 0.90, 0.0, 'rubber'),
    pino=((0.300, 0.200, 0.110), 0.78, 0.0, 'wood'),
))


# ================================================================ formas
def k(mat, *objs):
    """Marca el acabado de un trozo dentro de una pieza de varios materiales."""
    o = merge(objs)
    o.data.materials.clear(); o.data.materials.append(slot_of(mat))
    return o


def slot_of(mat):
    return bpy.data.materials.get('k:' + mat) or bpy.data.materials.new('k:' + mat)


def mitad(*names):
    """Marca piezas de las que solo se modela media: al exportar se añade su copia girada 180 grados."""
    for n in names:
        for e in ('.hi', '.low'):
            bpy.data.objects[n + e]['dup'] = True


def cut(o, cutters):
    """Corte booleano que deja solo las ranuras de acabado de la pieza (las caras nuevas toman la primera)."""
    H.cut(o, cutters); d = o.data; ms = list(d.materials)
    if ms and None in ms:
        keep = [i for i, m in enumerate(ms) if m]
        mi = [keep.index(q.material_index) if q.material_index in keep else 0 for q in d.polygons]
        d.materials.clear()
        for i in keep:
            d.materials.append(ms[i])
        d.polygons.foreach_set('material_index', mi)
    return o


def curve(pts, n):
    """Catmull-Rom por los puntos (n tramos entre cada dos)."""
    q = np.asarray(pts, float); q = np.vstack([2 * q[0] - q[1], q, 2 * q[-1] - q[-2]]); out = []
    for i in range(1, len(q) - 2):
        a, b, c, d = q[i - 1:i + 3]
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array([*out, q[-2]])


def tube(pts, r, n=8):
    """Tubo por una línea en el espacio; r: radio o lista."""
    q = np.asarray(pts, float); d = np.gradient(q, axis=0); d /= np.linalg.norm(d, axis=1)[:, None]
    u = np.cross(d[0], (0, 1, 0) if abs(d[0][1]) < 0.9 else (1, 0, 0)); v, f = [], []
    rs = np.broadcast_to(r, len(q))
    for c, t, a in zip(q, d, rs):
        u = u - t * u.dot(t); u /= np.linalg.norm(u); w = np.cross(t, u)
        v += [c + (u * math.cos(i / n * TAU) + w * math.sin(i / n * TAU)) * a for i in range(n)]
    m = len(q)
    f = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(m - 1) for i in range(n)]
    return H._solid('tubo', v, f + [tuple(range(n)), tuple(range(m * n - 1, (m - 1) * n - 1, -1))])


def aim(o, a, b):
    """Lleva una pieza hecha a lo largo de +Z, con su base en el origen, a la recta que va de a hacia b."""
    d = np.subtract(b, a).astype(float); d /= np.linalg.norm(d)
    x = np.cross((0, 1, 0) if abs(d[1]) < 0.95 else (0, 0, 1), d); x /= np.linalg.norm(x)
    return zf.place(o, a, np.stack([x, np.cross(d, x), d], 1))


def bar(a, b, w, h=None, r=0.0, n=3):
    """Perfil rectangular entre dos puntos."""
    L = float(np.linalg.norm(np.subtract(b, a))); h = h or w
    return aim(rloft([(0, w, h, 0, r), (L, w, h, 0, r)], n) if r else prism([(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)], 0, L, 'z'), a, b)


def hoop(prof, n, axis='y', at=(0, 0, 0)):
    """Aro: perfil cerrado [(posición, radio)] girado alrededor del eje."""
    m = len(prof); v, f = [], []
    for i in range(n):
        a = i / n * TAU; c, s = math.cos(a), math.sin(a)
        v += [(c * r, s * r, q) if axis == 'z' else (q, c * r, s * r) if axis == 'x' else (s * r, q, c * r) for q, r in prof]
    f = [(i * m + j, i * m + (j + 1) % m, (i + 1) % n * m + (j + 1) % m, (i + 1) % n * m + j) for i in range(n) for j in range(m)]
    return zf.place(H._solid('aro', v, f), at)


def ball(at, r, n=24, m=None, squash=1.0):
    m = m or max(4, n // 2)
    return lathe([(-math.cos(t) * r * squash, max(1e-4, math.sin(t) * r)) for t in np.linspace(0.05, PI - 0.05, m)], at, 'y', n)


def blade(r0, r1, chord, twist, thick, hi, sweep=0.0, n=None):
    """Pala alabeada a lo largo de +X que gira alrededor de Y; chord y twist: funciones de 0..1."""
    m = 14 if hi else (n or 5); q = 14 if hi else 6; v, f = [], []
    for i in range(m):
        t = i / (m - 1); c, a = chord(t), twist(t); r = r0 + (r1 - r0) * t; th = thick * (1 - 0.55 * t)
        for j in range(q):
            b = j / q * TAU; x = math.cos(b) / 2; y = math.sin(b) / 2 * th * (0.55 + 0.45 * math.cos(b)) * 1.3
            z = x * c + sweep * t * t
            v.append((r, y * math.cos(a) + z * math.sin(a), z * math.cos(a) - y * math.sin(a)))
    f = [(j * q + i, j * q + (i + 1) % q, (j + 1) * q + (i + 1) % q, (j + 1) * q + i) for j in range(m - 1) for i in range(q)]
    return H._solid('pala', v, f + [tuple(range(q)), tuple(range(m * q - 1, (m - 1) * q - 1, -1))])


FACE = {'+x': np.eye(3), '-x': zf.ry(PI), '+y': zf.ry(PI) @ zf.rz(PI / 2), '+z': zf.ry(-PI / 2), '-z': zf.ry(PI / 2), '-y': zf.rz(-PI / 2)}


def paint(s, size, at, face, mat='blanco', turn=0.0, h=0.0004):
    """Rótulo pintado con plantilla: letras de espesor mínimo sobre una cara."""
    o = H.text(s, size, h, (0, 0, 0), 1)
    return k(mat, zf.place(o, at, FACE[face] @ zf.rx(turn)))


def finer(o, L):
    """Parte las aristas largas para poder doblar un rótulo sobre una superficie curva."""
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=bm.faces)
    for _ in range(6):
        e = [q for q in bm.edges if q.calc_length() > L]
        if not e:
            break
        bmesh.ops.subdivide_edges(bm, edges=e, cuts=1); bmesh.ops.triangulate(bm, faces=[q for q in bm.faces if len(q.verts) > 3])
    bm.to_mesh(o.data); bm.free()
    return o


def bolts(spec, r, h, axis='y', n=6):
    return [lathe([(-h, r), (h * 0.7, r), (h, r * 0.8)], c, axis, n) for c in spec]


# ================================================================ bomba: maletín con carga
def maletin(hi):
    n = 8 if hi else 2
    o = rloft([(0.0, 0.405, 0.285, 0, 0.018), (0.007, 0.42, 0.30, 0, 0.022), (0.105, 0.42, 0.30, 0, 0.022)], n, 'y')
    return cut(o, [rloft([(0.080, 0.392, 0.272, 0, 0.012), (0.12, 0.392, 0.272, 0, 0.012)], n, 'y')])


def maletin_fijo(hi):
    out = [k('maletin', maletin(hi))]
    if hi:
        out += [k('maletin', *[box(x, 0.052, s * 0.1503, 0.010, 0.070, 0.0016) for s in S for x in (-0.175, -0.15, 0.15, 0.175)], *[box(s * 0.2103, 0.052, z, 0.0016, 0.070, 0.010) for s in S for z in (-0.09, -0.03, 0.03, 0.09)])]
        out += [k('bare', *bolts([(x, 0.014, 0.1505) for x in (-0.19, -0.1, 0, 0.1, 0.19)], 0.0035, 0.0010, 'z', 10))]
    # labio metálico, cierres y asa
    lip = cut(rloft([(0.0985, 0.4236, 0.3036, 0, 0.0238), (0.1055, 0.4236, 0.3036, 0, 0.0238)], n := (8 if hi else 2), 'y'), [rloft([(0.09, 0.398, 0.278, 0, 0.014), (0.12, 0.398, 0.278, 0, 0.014)], n, 'y')])
    out.append(k('bare', lip))
    out.append(k('steel', *[box(x, 0.082, 0.1535, 0.034, 0.040, 0.006) for x in (-0.135, 0.135)], *([cyl(x, 0.094, 0.158, 0.0028, 0.036, 'x', 12) for x in (-0.135, 0.135)] if hi else [])))
    path = curve([(-0.055, 0.066, 0.150), (-0.055, 0.060, 0.167), (-0.045, 0.052, 0.174), (0.045, 0.052, 0.174), (0.055, 0.060, 0.167), (0.055, 0.066, 0.150)], 6 if hi else 1)
    out.append(k('rubber', tube(path, 0.0062, 14 if hi else 5)))
    out.append(k('steel', *[box(x, 0.066, 0.152, 0.018, 0.020, 0.005) for x in (-0.055, 0.055)]))
    out.append(k('steel', *[cyl(x, 0.106, -0.1535, 0.0055, 0.06, 'x', 14 if hi else 6) for x in (-0.13, 0.13)]))
    return merge(out)


p.part('maletin', 'bomb', 'maletin', maletin_fijo, 0.0012, density=1.9)
p.part('fondo', 'bomb', 'pblack', lambda hi: merge([k('pblack', box(0, 0.085, 0, 0.394, 0.010, 0.274))] + ([k('steel', *bolts([(x, 0.0905, z) for x in (-0.188, 0.188) for z in (-0.126, 0.126)], 0.004, 0.0012, n=12))] if hi else [])), 0.0008, density=1.9)
CX = (-0.162, -0.111, -0.060)


def cargas(hi):
    out = [k('carga', *[rloft([(-0.104, 0.043, 0.031, 0.108, 0.004), (-0.100, 0.047, 0.036, 0.108, 0.006), (0.100, 0.047, 0.036, 0.108, 0.006), (0.104, 0.043, 0.031, 0.108, 0.004)], 5 if hi else 2) if hi else rloft([(-0.104, 0.047, 0.036, 0.108, 0.006), (0.104, 0.047, 0.036, 0.108, 0.006)], 2) for x in (0,)])]
    a = [zf.place(out[0], (CX[0], 0, 0))]
    for x in CX[1:]:
        c = a[0].copy(); c.data = a[0].data.copy(); bpy.context.scene.collection.objects.link(c); a.append(zf.place(c, (x - CX[0], 0, 0)))
    if hi:
        for i, x in enumerate(CX):
            a.append(paint('CARGA %d' % (i + 1), 0.0090, (x, 0.1262, 0.034), '+y', 'dark', PI / 2))
            a.append(paint('1.25 KG', 0.0075, (x, 0.1262, 0.046), '+y', 'dark', PI / 2))
    for z in (-0.066, 0.066):
        a.append(k('cinta', rloft([(z - 0.010, 0.156, 0.040, 0.1085, 0.007), (z + 0.010, 0.156, 0.040, 0.1085, 0.007)], 5 if hi else 2)) if hi else k('cinta', box(CX[1], 0.1085, z, 0.156, 0.040, 0.020)))
        if hi:
            zf.place(a[-1], (CX[1], 0, 0))
            a.append(k('steel', cut(box(CX[1] + 0.03, 0.1295, z, 0.022, 0.003, 0.026), [box(CX[1] + 0.03, 0.1295, z, 0.013, 0.01, 0.017)])))
    # detonadores clavados en cada bloque
    a.append(k('bare', *[lathe([(0, 0.0052), (0.014, 0.0052), (0.0145, 0.0036), (0.020, 0.0036)], (x, 0.124, 0.0), 'y', 18 if hi else 6) for x in CX]))
    return merge(a)


p.part('cargas', 'bomb', 'carga', cargas, 0.0005, low_bev=False, density=1.9)
KX, KZ = [0.026 + i * 0.027 for i in range(4)], [-0.018 + i * 0.024 for i in range(3)]


def mando(hi):
    o = rloft([(0.088, 0.172, 0.228, 0, 0.008), (0.114, 0.172, 0.228, 0, 0.008), (0.117, 0.166, 0.222, 0, 0.007)] if hi else [(0.088, 0.172, 0.228, 0, 0.008), (0.117, 0.172, 0.228, 0, 0.008)], 6 if hi else 2, 'y')
    zf.place(o, (0.094, 0, 0))
    out = [k('panel', o)]
    bez = zf.place(rloft([(0.112, 0.148, 0.062, 0, 0.006), (0.122, 0.142, 0.056, 0, 0.005)], 5 if hi else 2, 'y'), (0.094, 0, -0.074))
    if hi:
        cut(bez, [box(0.094, 0.1215, -0.074, 0.126, 0.006, 0.040)])
        out.append(k('vidrio', box(0.094, 0.1183, -0.074, 0.128, 0.002, 0.042)))
        out += [k('steel', *bolts([(0.094 + a * 0.079, 0.1172, b * 0.107) for a in S for b in S], 0.0034, 0.0012, n=12))]
        out += [paint('ARMADO', 0.0058, (0.160, 0.1172, 0.038), '+y', 'blanco', PI / 2), paint('LLAVE', 0.0058, (0.160, 0.1172, -0.037), '+y', 'blanco', PI / 2)]
    out.append(k('pblack', bez))
    out.append(k('tecla', *[box(x, 0.1185, z, 0.0205, 0.007, 0.0175) for x in KX for z in KZ]))
    if hi:
        names = '123A456B789C'
        out += [paint(names[iz * 4 + (3 - ix)], 0.0105, (x, 0.1221, z), '+y', 'blanco', PI / 2) for ix, x in enumerate(KX) for iz, z in enumerate(KZ)]
    # llave, piloto, interruptor con guarda y regleta
    out.append(k('bare', lathe([(0.115, 0.0095), (0.121, 0.0095), (0.122, 0.008)], (0.160, 0, -0.016), 'y', 24 if hi else 8), box(0.160, 0.127, -0.016, 0.003, 0.014, 0.013)))
    out.append(k('steel', lathe([(0.115, 0.0105), (0.119, 0.0105), (0.120, 0.0085)], (0.160, 0, 0.016), 'y', 24 if hi else 8)))
    out.append(k('rojo', box(0.160, 0.121, 0.062, 0.018, 0.012, 0.026)))
    out.append(k('pblack', box(0.080, 0.121, 0.095, 0.112, 0.010, 0.016)))
    if hi:
        out.append(k('brass', *bolts([(0.034 + i * 0.0155, 0.126, 0.095) for i in range(7)], 0.0044, 0.0012, n=14)))
    return merge(out)


p.part('mando', 'bomb', 'panel', mando, 0.0006, low_bev=False, density=1.9)


def cables(hi):
    n, m = (10, 9) if hi else (4, 2)
    out = []
    for i, (mat, x) in enumerate(zip(('rojo', 'azul', 'aviso'), CX)):
        for d in (-0.0022, 0.0022):
            e = 0.034 + (i * 2 + (d > 0)) * 0.0155
            if not hi and d > 0:
                continue
            e = e if hi else e + 0.0077
            out.append(k(mat if d < 0 else ('dark' if hi else mat), tube(curve([(x + d, 0.140, 0), (x + d + 0.004, 0.149, 0.014 + i * 0.006), ((x + e) / 2, 0.141 - i * 0.003, 0.050 + i * 0.013 + d), (e - 0.004, 0.140, 0.074 + i * 0.004), (e, 0.127, 0.092)], m), 0.0019 if hi else 0.0024, n)))
    return merge(out)


p.part('cables', 'bomb', 'rojo', cables, 0, density=1.9)


def tapa(hi):
    n = 8 if hi else 2
    o = rloft([(0.0, 0.42, 0.30, 0.15, 0.022), (0.048, 0.42, 0.30, 0.15, 0.022), (0.055, 0.405, 0.285, 0.15, 0.018)], n, 'y')
    cut(o, [rloft([(-0.02, 0.392, 0.272, 0.15, 0.012), (0.018 if not hi else 0.040, 0.392, 0.272, 0.15, 0.012)], n, 'y')])
    out = [k('maletin', o)]
    # espuma con baterías de reserva y la chapa de instrucciones
    f = box(0, 0.030, 0.15, 0.388, 0.024 if hi else 0.026, 0.268)
    if hi:
        cut(f, [box(0, 0.017, 0.032 + i * 0.022, 0.36, 0.005, 0.004) for i in range(12)])
        out += [k('blanco', box(0.09, 0.0172, 0.15, 0.150, 0.003, 0.190)), k('aviso', box(0.09, 0.0156, 0.226, 0.140, 0.001, 0.026))]
        out += [paint('PELIGRO', 0.020, (0.09, 0.0149, 0.226), '-y', 'dark', PI / 2), paint('EXPLOSIVO', 0.0165, (0.09, 0.0155, 0.192), '-y', 'dark', PI / 2)]
        out += [k('dark', *[box(0.09 + (i % 3) * 0.004, 0.0156, 0.166 - i * 0.012, 0.118 - (i * 37 % 5) * 0.012, 0.0008, 0.0035) for i in range(9)])]
        out += [k('maletin', *[box(x, 0.0553, 0.15, 0.012, 0.0014, 0.24) for x in (-0.17, -0.145, 0.145, 0.17)])]
    out.append(k('rubber', f))
    out.append(k('steel', *[cyl(-0.10 + i * 0.046, 0.016, 0.15, 0.017, 0.13, 'z', 24 if hi else 7) for i in (-1, 0, 1)]))
    out.append(k('cinta', box(-0.10, 0.0145, 0.15, 0.148, 0.036, 0.018)))
    return merge(out)


p.part('tapa', 'bomb_lid', 'maletin', tapa, 0.0012, density=1.5)


# ================================================================ dron de reconocimiento
def zl(rows, hi, n=28, low=12, e=3.0):
    """Casco superelíptico a lo largo de Z: filas (z, ancho, alto, y)."""
    r = zf.resample(rows, 0.008) if hi else np.array(rows, float)
    q = n if hi else low; v, f = [], []
    for z, w, h, y in r:
        for i in range(q):
            a = (i + 0.5) / q * TAU; c, s = math.cos(a), math.sin(a)
            v.append((math.copysign(abs(c) ** (2 / e), c) * w / 2, y + math.copysign(abs(s) ** (2 / e), s) * h / 2, z))
    m = len(r)
    f = [(j * q + i, j * q + (i + 1) % q, (j + 1) * q + (i + 1) % q, (j + 1) * q + i) for j in range(m - 1) for i in range(q)]
    return H._solid('casco', v, f + [tuple(range(q)), tuple(range(m * q - 1, (m - 1) * q - 1, -1))])


SD = [(-0.200, 0.070, 0.044, 0.004), (-0.180, 0.118, 0.074, 0.004), (-0.110, 0.160, 0.100, 0.006), (0.060, 0.168, 0.106, 0.004), (0.140, 0.136, 0.088, 0.000), (0.190, 0.086, 0.056, -0.004), (0.206, 0.044, 0.028, -0.006)]


def sd_casco(hi):
    o = zl(SD, hi, 40, 18)
    out = []
    if hi:
        cut(o, [box(0, 0.056, -0.045, 0.118, 0.010, 0.0022), box(0, 0.055, 0.082, 0.118, 0.010, 0.0022), box(-0.058, 0.054, 0.018, 0.0022, 0.014, 0.129), box(0.058, 0.054, 0.018, 0.0022, 0.014, 0.129),
                *[slot(s * 0.083, 0.012, -0.075 + i * 0.011, 0.024, 0.0045, 0.03, 'x', 'y') for s in S for i in range(6)], *[slot(s * 0.018, 0.02, -0.196, 0.026, 0.005, 0.03, 'z', 'y') for s in (-2, -1, 0, 1, 2)]])
        out = [k('dron2', *[box(s * 0.071, 0.012, -0.0475, 0.010, 0.028, 0.070) for s in S], box(0, 0.012, -0.172, 0.09, 0.040, 0.030))]
        out += [k('steel', *bolts([(a * 0.048, 0.0575, z) for a in S for z in (-0.036, 0.074)], 0.0028, 0.0010, n=12))]
        out += [paint('ZF-R2', 0.017, (0.0853, 0.018, 0.040), '+x'), paint('ZF-R2', 0.017, (-0.0853, 0.018, 0.040), '-x')]
    return merge([k('dron', o), *out])


p.part('sd_casco', 'scout_drone', 'dron', sd_casco, 0.0008, low_bev=False, density=1.5)


def sd_equipo(hi):
    n = 20 if hi else 8
    out = [k('pblack', lathe([(0.050, 0.030), (0.064, 0.030), (0.070, 0.022)], (0, 0, -0.128), 'y', n))]          # receptor de posición
    out.append(k('pblack', *[tube([(s * 0.035, 0.030, -0.165), (s * 0.060, 0.085, -0.205), (s * 0.085, 0.145, -0.236)], [0.0045, 0.0034, 0.0030], n // 2) for s in S]))
    out.append(k('dron2', box(0, -0.050, 0.150, 0.052, 0.020, 0.052), *[bar((s * 0.032, -0.046, 0.150), (s * 0.034, -0.080, 0.150), 0.006, 0.018) for s in S]))
    out.append(k('dron2', box(0, -0.056, -0.045, 0.086, 0.018, 0.110)))                                          # batería
    for s in S:         # patines
        out.append(k('steel', tube(curve([(s * 0.100, -0.112, -0.135), (s * 0.100, -0.126, -0.105), (s * 0.100, -0.126, 0.105), (s * 0.100, -0.112, 0.135)], 5 if hi else 1), 0.0055, 12 if hi else 5)))
        out.append(k('steel', *[tube([(s * 0.058, -0.035, z), (s * 0.100, -0.126, z * 1.15)], 0.0045, 12 if hi else 4) for z in (-0.070, 0.070)]))
        if hi:
            out.append(k('rubber', *[cyl(s * 0.100, -0.126, z, 0.0075, 0.030, 'z', 16) for z in (-0.045, 0.045)]))
    if hi:
        out.append(k('vidrio', *[cyl(s * 0.026, 0.000, 0.204, 0.0085, 0.010, 'z', 20) for s in S]))
        out.append(k('bare', box(0, -0.0655, -0.045, 0.060, 0.0014, 0.080)))
    return merge(out)


p.part('sd_equipo', 'scout_drone', 'pblack', sd_equipo, 0.0006, low_bev=False, density=1.5)


def sd_brazo(hi):
    """Brazo delantero derecho; los otros tres son este girado de noventa en noventa grados."""
    n = 20 if hi else 8; a, b = (0.055, 0.006, 0.055), (0.26, 0.018, 0.26)
    out = [k('dron2', tube([a, (0.16, 0.012, 0.16), b], [0.0135, 0.0105, 0.0095], n if hi else 6))]
    out.append(k('dron', tube([(0.062, 0.006, 0.062), (0.095, 0.008, 0.095)], [0.021, 0.015], n)))
    out.append(k('dron2', lathe([(-0.012, 0.019), (-0.004, 0.025), (0.028, 0.025)], (0.26, 0, 0.26), 'y', n)))
    out.append(k('bare', lathe([(0.028, 0.022), (0.052, 0.022), (0.056, 0.016)], (0.26, 0, 0.26), 'y', n)))
    out.append(k('dron2', tube([(0.26, -0.008, 0.26), (0.26, -0.045, 0.26)], [0.006, 0.004], n // 2)))
    if hi:
        out.append(k('void', *[box(0.26 + math.sin(q) * 0.0222, 0.040, 0.26 + math.cos(q) * 0.0222, 0.004, 0.016, 0.004) for q in np.linspace(0, TAU, 12, False)]))
        out.append(k('copper', *[box(0.26 + math.sin(q) * 0.0215, 0.040, 0.26 + math.cos(q) * 0.0215, 0.003, 0.018, 0.003) for q in np.linspace(0.26, TAU + 0.26, 12, False)]))
        out.append(k('steel', tube([(0.112, 0.024, 0.112), (0.225, 0.029, 0.225)], 0.0022, 8)))
    return merge(out)


p.part('sd_brazo', 'scout_arm', 'dron2', sd_brazo, 0.0005, low_bev=False, density=1.4)


def sd_camara(hi):
    """Bola estabilizada, con el eje en su centro y las lentes hacia +Z."""
    n = 32 if hi else 16
    o = ball((0, 0, 0), 0.036, n, 24 if hi else 8)
    out = [k('dron', o), k('pblack', lathe([(0.024, 0.0235), (0.039, 0.0225), (0.040, 0.020)], (0, 0.003, 0), 'z', n)), k('steel', cyl(0, 0, 0, 0.008, 0.072, 'x', n // 2))]
    if hi:
        cut(out[1], [cyl(0, 0.003, 0.040, 0.0178, 0.010, 'z', 32)])
        out += [k('vidrio', lathe([(0.030, 0.018), (0.0355, 0.018), (0.0372, 0.010), (0.0378, 0.001)], (0, 0.003, 0), 'z', 32))]
        out += [k('vidrio', cyl(s * 0.017, -0.017, 0.029, 0.0052, 0.010, 'z', 20)) for s in S]
    return merge(out)


p.part('sd_camara', 'scout_cam', 'dron', sd_camara, 0.0004, low_bev=False, density=2.0)


def palas(r, n, chord, tw, thick, hub, mat='pblack', tips=False):
    def f(hi):
        out = [k(mat, zf.place(blade(hub[0] * 0.6, r, chord, tw, thick, hi), (0, 0, 0), zf.ry(i / n * TAU))) for i in range(n)]
        out.append(k('steel', lathe([(-hub[1], hub[0]), (hub[1], hub[0]), (hub[1] * 1.8, hub[0] * 0.45)], (0, 0, 0), 'y', 20 if hi else 8)))
        return merge(out)
    return f


p.part('sd_helice', 'rotor_small', 'pblack', palas(0.150, 2, lambda t: 0.012 + 0.017 * math.sin(min(1, 0.18 + t) * PI * 0.80), lambda t: 0.50 - 0.34 * t, 0.0042, (0.009, 0.005)), 0, density=1.2)

# ================================================================ dron de combate
CD = [(-0.350, 0.30, 0.150, 0.0), (-0.335, 0.36, 0.180, 0.0), (-0.24, 0.42, 0.20, 0.0), (0.20, 0.42, 0.20, 0.0), (0.34, 0.36, 0.180, 0.0), (0.46, 0.23, 0.130, 0.0), (0.485, 0.17, 0.10, 0.0)]


def cd_casco(hi):
    o = rloft([(z, w, h, y, 0.045) for z, w, h, y in CD], 5 if hi else 3)
    out = []
    if hi:
        cut(o, [box(0, 0.1, z, 0.30, 0.007, 0.0035) for z in (-0.20, 0.02, 0.20)] + [box(s * 0.15, 0.1, 0.0, 0.0035, 0.007, 0.40) for s in S]
            + [slot(s * 0.21, 0.022, -0.130 + i * 0.024, 0.075, 0.011, 0.04, 'x', 'y') for s in S for i in range(5)]
            + [box(0, 0.030 - i * 0.016, -0.35, 0.24, 0.008, 0.05) for i in range(4)] + [box(s * 0.105, -0.1, 0.0, 0.0035, 0.007, 0.50) for s in S])
        out.append(k('void', *[box(s * 0.188, 0.022, -0.082, 0.012, 0.085, 0.13) for s in S], box(0, 0.006, -0.318, 0.25, 0.070, 0.02)))
        out.append(k('steel', *bolts([(s * a, 0.1005, z) for s in S for a in (0.135,) for z in (-0.185, 0.005, 0.035, 0.185)], 0.0052, 0.0015, n=14)))
        out += [paint('ZF-C7', 0.044, (s * 0.2103, 0.026, 0.078), '+x' if s > 0 else '-x') for s in S]
        out += [k('aviso', box(s * 0.2101, -0.045, 0.06, 0.001, 0.016, 0.22)) for s in S]
        out += [k('rojo', box(0.085, 0.1003, -0.1, 0.060, 0.0012, 0.030)), paint('BATERIA', 0.011, (0.085, 0.1012, -0.1), '+y', 'blanco', PI / 2)]
    return merge([k('gris', o), *out])


p.part('cd_casco', 'combat_drone', 'gris', cd_casco, 0.0022, density=1.0)


def cd_equipo(hi):
    n = 24 if hi else 10
    out = [k('dron2', lathe([(0.455, 0.072), (0.490, 0.066), (0.500, 0.050)], (0, 0, 0), 'z', n))]                       # montura de la óptica del morro
    out.append(k('dron2', *[prism(smooth([(0.02, 0.098), (0.16, 0.098), (0.13, 0.125, 0.01), (0.05, 0.125, 0.01)], 4 if hi else 2), s * 0.075 - 0.028, s * 0.075 + 0.028) for s in S]))
    out.append(k('pblack', *[tube([(s * 0.13, 0.085, -0.27), (s * 0.15, 0.215, -0.33)], [0.007, 0.004], n // 2) for s in S]))
    out.append(k('dron2', *[prism([(0.02, -0.10), (0.22, -0.10), (0.17, -0.155), (0.07, -0.155)], s * 0.092 - 0.009, s * 0.092 + 0.009) for s in S], box(0, -0.103, 0.12, 0.19, 0.014, 0.24)))
    out.append(k('steel', *[cyl(s * 0.092, -0.142, 0.12, 0.015, 0.026, 'x', n) for s in S]))
    for s in S:         # bastidor de los brazos y patas
        out.append(k('dron2', box(s * 0.206, 0, 0.215, 0.030, 0.086, 0.115), box(s * 0.206, 0, -0.215, 0.030, 0.086, 0.115)))
        if hi:
            out.append(k('steel', *[cyl(s * 0.222, y, zz + d, 0.0065, 0.006, 'x', 14) for zz in (0.215, -0.215) for y in (-0.030, 0.030) for d in (-0.042, 0.042)]))
    if hi:
        out.append(k('vidrio', *[box(s * 0.075, 0.113, 0.139, 0.034, 0.010, 0.022) for s in S]))
    return merge(out)


p.part('cd_equipo', 'combat_drone', 'dron2', cd_equipo, 0.0014, low_bev=False, density=1.0)


def cd_conducto(hi):
    """Rotor carenado delantero derecho, centrado en su eje: aro, estatores, motor y brazo hacia el casco."""
    n = 40    # los mismos lados en las dos mallas: si no, la franja del canto sale dentada
    prof = [(-0.034, 0.243), (-0.030, 0.252), (0.030, 0.262), (0.052, 0.256), (0.056, 0.248), (0.048, 0.238), (0.020, 0.234), (-0.028, 0.236)] if hi else [(-0.034, 0.243), (0.030, 0.262), (0.055, 0.250), (0.022, 0.234)]
    out = [k('gris', hoop(prof, n))]
    if hi:      # canto superior amarillo
        out[0].data.materials.append(slot_of('aviso')); c = zf.coords(out[0])
        out[0].data.polygons.foreach_set('material_index', [int(c[list(q.vertices)][:, 1].min() > 0.029 and np.hypot(*c[list(q.vertices)][:, ::2].T).min() > 0.246) for q in out[0].data.polygons])
    out.append(k('dron2', *[aim(rloft([(0, 0.012, 0.034, 0, 0.005), (0.200, 0.010, 0.030, 0, 0.004)], 4 if hi else 2), (math.sin(q) * 0.04, -0.014, math.cos(q) * 0.04), (math.sin(q), -0.014, math.cos(q))) for q in (PI / 4, PI / 4 + TAU / 3, PI / 4 - TAU / 3)]))
    out.append(k('dron2', lathe([(-0.048, 0.030), (-0.036, 0.044), (0.014, 0.044)], (0, 0, 0), 'y', 32 if hi else 10)))
    out.append(k('bare', lathe([(0.010, 0.036), (0.020, 0.036), (0.024, 0.030)], (0, 0, 0), 'y', 32 if hi else 8)))
    # brazo: del borde del casco (-0.29, -0.29) al aro
    a = (-0.300, 0.0, -0.285); b = (-0.165, 0.004, -0.165)
    out.append(k('dron2', bar(a, b, 0.052, 0.058, 0.010, 5 if hi else 2)))
    out.append(k('gris', bar((-0.205, 0.004, -0.205), (-0.158, 0.006, -0.158), 0.110, 0.070, 0.012, 5 if hi else 2)))
    if hi:
        out.append(k('steel', *bolts([(math.sin(q) * 0.249, 0.0545, math.cos(q) * 0.249) for q in np.linspace(0, TAU, 10, False)], 0.0050, 0.0016, n=12)))
        out.append(k('copper', *[box(math.sin(q) * 0.0435, -0.010, math.cos(q) * 0.0435, 0.005, 0.028, 0.005) for q in np.linspace(0, TAU, 14, False)]))
    return merge(out)


p.part('cd_conducto', 'drone_duct', 'gris', cd_conducto, 0.0012, low_bev=False, density=0.95)
p.part('cd_helice', 'rotor_duct', 'pblack', palas(0.226, 3, lambda t: 0.050 - 0.012 * t, lambda t: 0.72 - 0.40 * t, 0.0070, (0.026, 0.012)), 0, density=0.8)


def cd_arma(hi):
    """Góndola del cañón: giro en el origen y boca en z = 0,57."""
    n = 28 if hi else 14
    o = rloft([(-0.170, 0.086, 0.074, 0, 0.012), (-0.155, 0.110, 0.100, 0, 0.018), (0.130, 0.110, 0.100, 0, 0.018), (0.170, 0.078, 0.078, 0, 0.018)], 5 if hi else 2)
    out = []
    if hi:
        cut(o, [box(0, 0.050, z, 0.2, 0.006, 0.003) for z in (-0.06, 0.06)] + [slot(s * 0.055, 0.010, 0.085 + i * 0.016, 0.050, 0.007, 0.03, 'x', 'y') for s in S for i in range(3)])
        out.append(k('void', *[box(s * 0.047, 0.010, 0.101, 0.010, 0.060, 0.050) for s in S]))
        out.append(paint('7.62', 0.030, (0.0553, 0.0, -0.085), '+x'))
    out.append(k('dron2', o))
    out.append(k('oliva', cyl(-0.082, -0.012, -0.050, 0.058, 0.066, 'x', 36 if hi else 12)))                              # tambor
    out.append(k('pavon', cyl(-0.119, -0.012, -0.050, 0.020, 0.010, 'x', 24 if hi else 8)))
    out.append(k('pavon', cyl(0, 0.018, 0, 0.014, 0.172, 'x', 20 if hi else 8)))
    out.append(k('pavon', lathe([(0.160, 0.026), (0.300, 0.026), (0.304, 0.018), (0.520, 0.016), (0.522, 0.026), (0.566, 0.026), (0.570, 0.023)] if hi else [(0.160, 0.026), (0.300, 0.026), (0.302, 0.017), (0.520, 0.016), (0.522, 0.026), (0.570, 0.025)], (0, -0.010, 0), 'z', n)))
    if hi:
        out[-1] = k('pavon', cut(out[-1], [cyl(0, -0.010, 0.57, 0.0095, 0.12, 'z', 20)] + [zf.place(slot(0.026, 0, 0.232, 0.090, 0.010, 0.024, 'x', 'z'), (0, -0.010, 0), zf.rz(q)) for q in np.linspace(0, TAU, 8, False)] + [box(0, -0.010, 0.545, 0.08, 0.010, 0.022)]))
    return merge(out)


p.part('cd_arma', 'drone_gun', 'dron2', cd_arma, 0.0010, low_bev=False, density=1.1)


# ================================================================ torreta automática
def to_columna(hi):
    n = 32 if hi else 16
    rows = [(0.385, 0.052), (0.395, 0.075), (0.520, 0.075), (0.530, 0.056), (0.730, 0.056), (0.735, 0.085), (0.775, 0.085)]
    out = [k('armazon', lathe(rows if hi else [(0.385, 0.066), (0.525, 0.072), (0.530, 0.056), (0.730, 0.056), (0.735, 0.085), (0.775, 0.085)], (0, 0, 0), 'y', n))]
    for i in range(3):
        a = i / 3 * TAU + PI / 3; d = np.array((math.sin(a), 0, math.cos(a))); q = np.array((d[2], 0, -d[0]))
        out.append(k('armazon', *[bar(d * 0.055 + q * s * 0.034 + (0, 0.45, 0), d * 0.125 + q * s * 0.034 + (0, 0.45, 0), 0.012, 0.062, 0.006 if hi else 0) for s in S]))
        if hi:
            out.append(k('bare', *[aim(lathe([(0.030, 0.011), (0.044, 0.011), (0.046, 0.009)], (0, 0, 0), 'z', 6), d * 0.100 + (0, 0.45, 0), d * 0.100 + q * s + (0, 0.45, 0)) for s in S]))
    if hi:
        out.append(k('bare', *bolts([(math.sin(t) * 0.073, 0.7765, math.cos(t) * 0.073) for t in np.linspace(0, TAU, 8, False)], 0.0060, 0.0018, n=6)))
        out.append(k('rubber', tube(curve([(0.130, 0.46, -0.11), (0.09, 0.57, -0.12), (0.055, 0.66, -0.075), (0.045, 0.735, -0.045)], 8), 0.009, 12)))
        out.append(k('void', *[box(math.sin(t) * 0.0555, 0.63, math.cos(t) * 0.0555, 0.010, 0.120, 0.010) for t in np.linspace(0.3, TAU + 0.3, 6, False)]))
    else:
        out.append(k('rubber', tube([(0.130, 0.46, -0.11), (0.080, 0.60, -0.115), (0.045, 0.735, -0.045)], 0.010, 5)))
    return merge(out)


p.part('to_columna', 'turret_base', 'armazon', to_columna, 0.0016, low_bev=False, density=1.0)


def to_bateria(hi):
    o = zf.place(rloft([(-0.142, 0.180, 0.144, 0, 0.012), (-0.135, 0.196, 0.160, 0, 0.016), (0.135, 0.196, 0.160, 0, 0.016), (0.142, 0.180, 0.144, 0, 0.012)] if hi else [(-0.142, 0.196, 0.160, 0, 0.016), (0.142, 0.196, 0.160, 0, 0.016)], 6 if hi else 2), (0.221, 0.42, -0.05))
    out = []
    if hi:
        cut(o, [box(0.221, 0.468, -0.05, 0.4, 0.004, 0.4)] + [box(0.32, 0.375 - i * 0.012, -0.05, 0.010, 0.005, 0.20) for i in range(3)])
        out.append(k('pavon', *[box(0.3205, 0.468, z, 0.008, 0.034, 0.022) for z in (-0.125, 0.025)], *bolts([(0.221 + a, 0.5005, -0.05 + b) for a in (-0.08, 0.08) for b in (-0.125, 0.125)], 0.005, 0.0014, n=12)))
        out.append(k('aviso', box(0.221, 0.5004, 0.055, 0.12, 0.0012, 0.040)))
        out.append(paint('24 V', 0.028, (0.221, 0.5012, 0.055), '+y', 'dark', PI / 2))
        out.append(k('pblack', *[lathe([(0.0, 0.013), (0.016, 0.013), (0.018, 0.010)], (0.150 + i * 0.045, 0.42, 0.090), 'z', 20) for i in range(3)]))
    out.append(k('armazon', box(0.105, 0.42, -0.05, 0.05, 0.060, 0.12)))
    asa = curve([(0.221, 0.498, -0.105), (0.221, 0.526, -0.092), (0.221, 0.526, -0.008), (0.221, 0.498, 0.005)], 5 if hi else 1)
    out.append(k('rubber', tube(asa, 0.0070, 12 if hi else 5)))
    return merge([k('oliva', o), *out])


p.part('to_bateria', 'turret_base', 'oliva', to_bateria, 0.0014, low_bev=False, density=1.0)


def to_pata(hi):
    """Pata: gira en el origen (la articulación de la columna) y pisa en (0, -0,45, 0,60)."""
    n = 16 if hi else 6; b = np.array((0, -0.45, 0.60)); u = b / np.linalg.norm(b)
    out = [k('armazon', cyl(0, 0, 0.100, 0.022, 0.052, 'x', 24 if hi else 8))]
    a0 = np.array((0, 0, 0.100)); e = b + (0, 0.030, -0.010); w = (e - a0) / np.linalg.norm(e - a0)
    out.append(k('armazon', bar(a0, a0 + w * 0.36, 0.044, 0.050, 0.008, 5) if hi else bar(a0, a0 + w * 0.36, 0.044, 0.050)))
    out.append(k('bare', tube([a0 + w * 0.34, e], 0.0145, n)))
    out.append(k('pavon', tube([a0 + w * 0.345, a0 + w * 0.385], 0.024, n)))
    out.append(k('pavon', bar(a0 + w * 0.375 + (0.022, 0, 0), a0 + w * 0.375 + (0.055, 0, 0), 0.010, 0.012)))
    out.append(k('armazon', zf.place(rloft([(0, 0.150, 0.150, 0, 0.030), (0.012, 0.150, 0.150, 0, 0.030), (0.022, 0.110, 0.110, 0, 0.024)] if hi else [(0, 0.150, 0.150, 0, 0.030), (0.020, 0.125, 0.125, 0, 0.026)], 5 if hi else 2, 'y'), b)))
    out.append(k('pavon', ball(b + (0, 0.030, 0), 0.024, n, None if hi else 5)))
    if hi:
        out.append(k('bare', *bolts([b + (x, 0.0205, z) for x in (-0.050, 0.050) for z in (-0.050, 0.050)], 0.0085, 0.0040, n=6)))
        out.append(k('aviso', bar(a0 + w * 0.10, a0 + w * 0.13, 0.0452, 0.0512), bar(a0 + w * 0.16, a0 + w * 0.19, 0.0452, 0.0512)))
    return merge(out)


p.part('to_pata', 'turret_leg', 'armazon', to_pata, 0.0014, low_bev=False, density=0.95)


def to_cabeza(hi):
    n = 48 if hi else 20; j = 6 if hi else 3
    out = [k('armazon', lathe([(-0.010, 0.120), (-0.006, 0.130), (0.040, 0.130), (0.050, 0.118)] if hi else [(-0.010, 0.130), (0.050, 0.126)], (0, 0, 0), 'y', n))]
    # carrilleras blindadas a los lados del arma
    side = smooth([(-0.240, 0.050, 0.02), (0.150, 0.050, 0.03), (0.215, 0.115, 0.02), (0.195, 0.205, 0.03), (0.060, 0.262, 0.03), (-0.200, 0.262, 0.03), (-0.240, 0.220, 0.03)], j)
    ch = [prism(side, *sorted((s * 0.104, s * 0.180))) for s in S]
    if hi:
        for s, o in zip(S, ch):
            cut(o, [box(s * 0.180, 0.095, -0.155 + i * 0.020, 0.012, 0.050, 0.009) for i in range(5)] + [box(s * 0.180, 0.225, -0.03, 0.008, 0.004, 0.34), box(s * 0.180, 0.15, 0.125, 0.008, 0.16, 0.004)])
        out.append(k('pavon', *[lathe([(-0.002, 0.0075), (0.0016, 0.0075), (0.0026, 0.006)], (0.1805, y, z), 'x', 6) for y, z in ((0.075, 0.095), (0.240, -0.20), (0.075, -0.215), (0.205, 0.150))], *[lathe([(-0.0026, 0.006), (-0.0016, 0.0075), (0.002, 0.0075)], (-0.1805, y, z), 'x', 6) for y, z in ((0.075, 0.095), (0.240, -0.20), (0.075, -0.215), (0.205, 0.150))]))
        out += [paint('ZF-T1', 0.034, (s * 0.1804, 0.128, 0.030), '+x' if s > 0 else '-x') for s in S]
        out += [k('aviso', box(s * 0.1802, 0.066, -0.02, 0.001, 0.012, 0.22)) for s in S]
    out.append(k('gris', *ch))
    out.append(k('gris', rloft([(-0.245, 0.215, 0.180, 0.155, 0.015), (-0.130, 0.215, 0.190, 0.158, 0.015)], j), box(0, 0.060, -0.02, 0.215, 0.024, 0.32)))
    if hi:
        out.append(k('void', *[box(0, 0.105 + i * 0.022, -0.2455, 0.150, 0.010, 0.004) for i in range(5)]))
    # óptica: cuerpo con visera y dos ventanas
    op = rloft([(-0.140, 0.120, 0.074, 0.302, 0.012), (0.015, 0.140, 0.082, 0.302, 0.014), (0.022, 0.132, 0.076, 0.302, 0.012)] if hi else [(-0.140, 0.120, 0.074, 0.302, 0.012), (0.022, 0.140, 0.082, 0.302, 0.014)], j)
    if hi:
        cut(op, [cyl(-0.034, 0.306, 0.025, 0.022, 0.024, 'z', 32), cyl(0.036, 0.312, 0.025, 0.015, 0.024, 'z', 28), box(0.036, 0.282, 0.025, 0.030, 0.012, 0.016)])
        out.append(k('vidrio', cyl(-0.034, 0.306, 0.012, 0.0215, 0.012, 'z', 32), cyl(0.036, 0.312, 0.012, 0.0145, 0.012, 'z', 28), box(0.036, 0.282, 0.014, 0.029, 0.011, 0.010)))
        out.append(k('pavon', *[cyl(s * 0.0715, 0.302, -0.06, 0.012, 0.006, 'x', 6) for s in S]))
    out.append(k('armazon', op, box(0, 0.342, -0.045, 0.146, 0.007, 0.160), box(0, 0.257, -0.075, 0.222, 0.016, 0.110)))
    # caja de munición y cinta que entra en el arma por la derecha
    out.append(k('oliva', rloft([(-0.200, 0.110, 0.170, 0.165, 0.010), (0.010, 0.110, 0.170, 0.165, 0.010)], j)))
    zf.place(out[-1], (0.246, 0, 0))
    out.append(k('pavon', box(0.246, 0.252, -0.095, 0.116, 0.008, 0.216)))
    if hi:
        out.append(k('pavon', box(0.3025, 0.225, -0.095, 0.006, 0.050, 0.030)))
        out += [paint('200', 0.050, (0.3014, 0.150, -0.095), '+x', 'aviso')]
    return merge(out)


p.part('to_cabeza', 'turret_head', 'gris', to_cabeza, 0.0018, low_bev=False, density=1.0)


def to_cinta(hi):
    """Cinta: cartuchos en arco desde la caja hasta la ventana de alimentación."""
    q = curve([(0.246, 0.250, 0.045), (0.225, 0.292, 0.045), (0.160, 0.312, 0.045), (0.100, 0.290, 0.045), (0.070, 0.235, 0.045)], 12)
    if not hi:
        c = q[::6]
        return merge([bar(a, b, 0.078, 0.014) for a, b in zip(c[:-1], c[1:])])
    L = np.cumsum(np.r_[0, np.linalg.norm(np.diff(q, axis=0), axis=1)]); m = int(L[-1] / 0.0165)
    out = []
    for i in range(m + 1):
        c = np.array([np.interp(L[-1] * i / m, L, q[:, a]) for a in range(3)])
        out.append(k('brass', lathe([(-0.040, 0.0066), (0.014, 0.0066), (0.020, 0.0046)], c, 'z', 12)))
        out.append(k('copper', lathe([(0.018, 0.0044), (0.034, 0.0030), (0.040, 0.0010)], c, 'z', 10)))
        out.append(k('armazon', box(c[0], c[1], c[2] - 0.010, 0.0140, 0.0145, 0.014)))
    return merge(out)


p.part('to_cinta', 'turret_head', 'brass', to_cinta, 0, density=1.3, ex=0.006)


def to_arma(hi):
    """Cajón y camisa del arma: cabecea en el origen."""
    n = 32 if hi else 14; j = 5 if hi else 3
    o = rloft([(-0.170, 0.070, 0.090, -0.004, 0.010), (0.090, 0.086, 0.110, 0.0, 0.012)], j)
    sl = lathe([(0.080, 0.050), (0.100, 0.055), (0.355, 0.055), (0.370, 0.046)] if hi else [(0.080, 0.055), (0.370, 0.053)], (0, 0, 0), 'z', n)
    out = []
    if hi:
        cut(o, [box(0.043, 0.028, 0.0, 0.012, 0.030, 0.090), box(0, 0.056, -0.04, 0.2, 0.006, 0.004)])
        cut(sl, [zf.place(slot(0.055, 0, z, 0.052, 0.018, 0.030, 'x', 'z'), (0, 0, 0), zf.rz(a + (i % 2) * PI / 8)) for i, z in enumerate((0.140, 0.202, 0.264, 0.326)) for a in np.linspace(0, TAU, 8, False)])
        out.append(k('void', cyl(0, 0, 0.22, 0.034, 0.29, 'z', 24)))
    out += [k('pavon', o), k('armazon', sl), k('pavon', cyl(0, 0, 0, 0.018, 0.212, 'x', n // 2)), k('armazon', box(0, -0.090, 0.150, 0.066, 0.070, 0.150), bar((0, -0.060, 0.080), (0, -0.095, 0.12), 0.05, 0.03))]
    if hi:
        out.append(k('vidrio', cyl(0, -0.090, 0.226, 0.020, 0.006, 'z', 24)))
        out.append(k('bare', lathe([(0.222, 0.026), (0.230, 0.026), (0.230, 0.021)], (0, -0.090, 0), 'z', 24)))
    return merge(out)


p.part('to_arma', 'turret_gun', 'pavon', to_arma, 0.0010, low_bev=False, density=1.0)


def to_canon(hi):
    """Cañón: retrocede dentro de la camisa."""
    n = 32 if hi else 12
    rows = [(0.300, 0.0215), (0.560, 0.0215), (0.566, 0.0185), (0.800, 0.0175), (0.804, 0.030), (0.812, 0.034), (0.890, 0.034), (0.895, 0.031)]
    if hi:      # aletas de refrigeración
        fins = []
        for i in range(9):
            z = 0.395 + i * 0.017; fins += [(z, 0.0215), (z + 0.0004, 0.0285), (z + 0.0066, 0.0285), (z + 0.0070, 0.0215)]
        rows = rows[:1] + fins + rows[1:]
    else:
        rows = [(0.300, 0.0215), (0.394, 0.0215), (0.396, 0.0280), (0.540, 0.0280), (0.542, 0.0215), (0.566, 0.0185), (0.802, 0.0180), (0.806, 0.034), (0.895, 0.033)]
    o = lathe(rows, (0, 0, 0), 'z', n)
    if hi:
        cut(o, [cyl(0, 0, 0.90, 0.0115, 0.16, 'z', 24)] + [box(0, 0, 0.832 + i * 0.024, 0.09, 0.034, 0.012) for i in range(3)])
    return o


p.part('to_canon', 'turret_barrel', 'pavon', to_canon, 0.0006, low_bev=False, density=1.0)


# ================================================================ baliza del ataque aéreo
def ma_cuerpo(hi):
    n = 36 if hi else 16
    o = lathe([(0.292, 0.050), (0.300, 0.066), (0.330, 0.0695), (0.440, 0.0610), (0.452, 0.056), (0.458, 0.042)] if hi else [(0.292, 0.060), (0.330, 0.0695), (0.445, 0.0610), (0.458, 0.045)], (0, 0, 0), 'y', n)
    out = []
    if hi:
        cut(o, [zf.place(box(0, 0.395, 0.066, 0.006, 0.052, 0.012), (0, 0, 0), zf.ry(a)) for a in np.linspace(0, TAU, 16, False)])
        out.append(paint('ZF', 0.020, (0, 0.310, 0.0690), '+z'))
        out.append(k('steel', *bolts([(math.sin(a) * 0.048, 0.4585, math.cos(a) * 0.048) for a in np.linspace(0, TAU, 6, False)], 0.0032, 0.0012, n=10)))
    for i in range(3):
        a = i / 3 * TAU; d = np.array((math.sin(a), 0, math.cos(a)))
        out.append(k('dark', tube([d * 0.040 + (0, 0.312, 0), d * 0.140 + (0, 0.176, 0)], 0.0100, n // 3 + 2), box(*(d * 0.050 + (0, 0.306, 0)), 0.026, 0.026, 0.026)))
        out.append(k('bare', tube([d * 0.135 + (0, 0.183, 0), d * 0.245 + (0, 0.010, 0)], 0.0065, n // 3 + 1)))
        out.append(k('rubber', lathe([(0, 0.022), (0.010, 0.022), (0.014, 0.012)], d * 0.247, 'y', n // 2 + 2)))
        # jaula que protege la luz
        c = [d * 0.052 + (0, 0.452, 0), d * 0.056 + (0, 0.500, 0), d * 0.038 + (0, 0.548, 0), (0, 0.562, 0)]
        c = [np.array(q) @ zf.ry(PI / 3).T for q in c]
        out.append(k('bare', tube(curve(c, 6) if hi else c, 0.0032, 10 if hi else 4)))
    out.append(k('pblack', tube([(0.048, 0.445, -0.028), (0.058, 0.560, -0.034), (0.074, 0.700, -0.043)], [0.0055, 0.0034, 0.0022], 10 if hi else 4)))
    return merge([k('dron2', o), *out])


p.part('ma_cuerpo', 'marker', 'dron2', ma_cuerpo, 0.0006, low_bev=False, density=1.1)


# ================================================================ misil (la punta mira a +Y)
def mi_cuerpo(hi):
    n = 48 if hi else 20
    nose = [(1.2 + 0.52 * math.sin(t), 0.055 + 0.095 * math.cos(t)) for t in np.linspace(0, PI / 2, 14 if hi else 5)]
    rows = [(-1.30, 0.118), (-1.20, 0.148), (-1.19, 0.150)]
    if hi:
        for y in (-0.72, -0.10, 0.30, 0.92):
            rows += [(y - 0.006, 0.150), (y - 0.004, 0.145), (y + 0.004, 0.145), (y + 0.006, 0.150)]
    o = lathe(rows + nose, (0, 0, 0), 'y', n)
    if hi:
        cut(o, [cyl(0, -1.32, 0, 0.098, 0.16, 'y', 40)] + [zf.place(box(0, 0.1, 0.150, w, h, 0.006), (0, y, 0), zf.ry(a)) for a, y, w, h in ((0.6, 0, 0.004, 0.34), (0.95, 0, 0.004, 0.34), (3.0, -0.5, 0.004, 0.30), (3.4, -0.5, 0.004, 0.30))])
    out = [k('misil', o)]
    seek = [(1.70 + 0.058 * math.sin(t), 0.056 * math.cos(t) + 0.002) for t in np.linspace(0, PI / 2, 10 if hi else 4)]
    out.append(k('vidrio', lathe([(1.69, 0.056)] + seek, (0, 0, 0), 'y', n if hi else 12)))
    out.append(k('quemado', lathe([(-1.345, 0.112), (-1.28, 0.120), (-1.25, 0.120)], (0, 0, 0), 'y', n) if not hi else cut(lathe([(-1.345, 0.112), (-1.28, 0.120), (-1.25, 0.120)], (0, 0, 0), 'y', n), [lathe([(-1.36, 0.102), (-1.27, 0.070), (-1.255, 0.066)], (0, 0, 0), 'y', n)])))
    if hi:
        out.append(k('aviso', hoop([(1.02, 0.148), (1.02, 0.1512), (1.09, 0.1512), (1.09, 0.148)], n)))
        out.append(k('quemado', hoop([(-0.98, 0.148), (-0.98, 0.1512), (-0.91, 0.1512), (-0.91, 0.148)], n)))
        out.append(k('void', lathe([(-1.30, 0.090), (-1.262, 0.090)], (0, 0, 0), 'y', n)))
        for a in (PI / 4, PI / 4 + PI):
            t = finer(H.text('ZF-120', 0.085, 0.0012, (0, 0, 0), 1), 0.02); zf.place(t, (0, 0, 0), zf.rx(-PI / 2)); q = zf.coords(t)
            q = np.stack([(0.1506 + q[:, 0]) * np.sin(a - q[:, 2] / 0.15), q[:, 1] - 0.40, (0.1506 + q[:, 0]) * np.cos(a - q[:, 2] / 0.15)], 1); zf.set_coords(t, q); zf.recalc(t); out.append(k('dark', t))
    # canales de mando: cuatro aletas fijas y el carenado de las traseras
    for i in range(4):
        r = zf.ry(i / 4 * TAU)
        out.append(k('dron2', zf.place(prism([(0.145, 0.38), (0.222, 0.44), (0.222, 0.51), (0.145, 0.62)], -0.006, 0.006), (0, 0, 0), r)))
        out.append(k('misil', zf.place(rloft([(-1.19, 0.050, 0.030, 0.156, 0.010), (-0.70, 0.050, 0.030, 0.156, 0.010), (-0.62, 0.030, 0.006, 0.150, 0.002)], 4 if hi else 2, 'y'), (0, 0, 0), r)))
    return merge(out)


p.part('mi_cuerpo', 'missile', 'misil', mi_cuerpo, 0.0014, low_bev=False, density=0.55, ex=0.006)


def mi_aleta(hi):
    """Aleta trasera desplegable: gira en el origen y sale hacia +Z."""
    o = prism([(0.0, -0.20), (0.200, -0.235), (0.215, -0.12), (0.085, 0.16), (0.0, 0.20)], -0.009, 0.009)
    out = [k('dron2', o), k('steel', cyl(0, 0, 0.004, 0.014, 0.42, 'y', 16 if hi else 6))]
    if hi:
        out.append(k('steel', *[lathe([(-0.0105, 0.008), (0.0105, 0.008)], (0, y, 0.030), 'x', 12) for y in (-0.17, -0.06, 0.05, 0.15)]))
        out.append(k('aviso', prism([(0.190, -0.232), (0.198, -0.2335), (0.213, -0.122), (0.205, -0.106)], -0.0096, 0.0096)))
    return merge(out)


p.part('mi_aleta', 'missile_fin', 'dron2', mi_aleta, 0.0030, density=0.55, ex=0.005)


# ================================================================ cápsula de suministros
def ca_pale(hi):
    """Medio palé: la otra mitad es su copia girada 180 grados, como en los flejes y la campana."""
    xs = np.linspace(-0.655, 0.655, 8)[4:]
    out = [k('pino', *[box(x, 0.128, 0, 0.150, 0.022, 1.46) for x in xs])] if hi else [k('pino', box(0.365, 0.128, 0, 0.73, 0.022, 1.46))]
    out.append(k('pino', *[box(0.65, 0.070, z, 0.150, 0.095, 0.180) for z in (-0.63, 0, 0.63)], box(0.65, 0.012, 0, 0.150, 0.024, 1.46), box(0.037, 0.070, 0, 0.074, 0.095, 0.180), box(0, 0.070, 0.63, 0.150, 0.095, 0.180)))
    if hi:
        out.append(k('steel', *bolts([(x + d, 0.1395, z) for x in xs for d in (-0.04, 0.04) for z in (-0.63, 0.0, 0.63)], 0.006, 0.0016, n=8)))
    return merge(out)


p.part('ca_pale', 'drop_crate', 'pino', ca_pale, 0.003, low_bev=False, density=0.40, ex=0.008)


def ca_caja(hi):
    j = 5 if hi else 2; h = 0.70
    o = rloft([(0.140, 1.38, 1.38, 0, 0.05), (0.160, 1.41, 1.41, 0, 0.05), (1.150, 1.41, 1.41, 0, 0.05), (1.185, 1.36, 1.36, 0, 0.045)], j, 'y')
    out = []
    if hi:
        cut(o, [box(0, 0.905, 0, 3, 0.008, 3)] + [])
        for q in range(4):
            r = zf.ry(q * PI / 2)
            add = [k('oliva', *[rloft([(0.20, 0.050, 0.030, 0.706, 0.012), (0.86, 0.050, 0.030, 0.706, 0.012)], 4, 'y') for _ in (0,)])]
            ribs = [add[0]] + [zf.place(k('oliva', rloft([(0.20, 0.050, 0.030, 0.706, 0.012), (0.86, 0.050, 0.030, 0.706, 0.012)], 4, 'y')), (0.0, 0, 0))]
            zf.place(ribs[0], (-0.22, 0, 0)); zf.place(ribs[1], (0.22, 0, 0))
            add = ribs
            add.append(k('aviso', box(0, 0.595, 0.7052, 0.400, 0.160, 0.002)))
            add.append(paint('SUMINISTROS', 0.056, (0, 0.625, 0.7064), '+z', 'dark', 0, 0.0008))
            add.append(paint('ZF-04 500 KG', 0.050, (0, 0.562, 0.7064), '+z', 'dark', 0, 0.0008))
            add.append(k('blanco', *[prism([(x - 0.030, 0.36), (x + 0.030, 0.36), (x, 0.42)], 0.7045, 0.7062, 'z') for x in (-0.07, 0.07)], *[box(x, 0.33, 0.7053, 0.020, 0.06, 0.0018) for x in (-0.07, 0.07)]))
            add.append(k('steel', *[box(x, 0.905, 0.710, 0.075, 0.115, 0.012) for x in (-0.33, 0.33)], *[cyl(x, 0.905, 0.718, 0.008, 0.085, 'x', 12) for x in (-0.33, 0.33)]))
            out += [zf.place(a, (0, 0, 0), r) for a in add]
    out.append(k('dark', *[rloft([(0.140, 0.10, 0.10, sz * 0.672, 0.02), (1.190, 0.10, 0.10, sz * 0.672, 0.02)], j, 'y') for sz in S for _ in S]))
    q = zf.coords(out[-1]); half = len(q) // 4
    for i in range(4):
        q[i * half:(i + 1) * half, 0] += (-0.672, 0.672)[i % 2]
    zf.set_coords(out[-1], q)
    return merge([k('oliva', o), *out])


p.part('ca_caja', 'drop_crate', 'oliva', ca_caja, 0.004, low_bev=False, density=0.60, ex=0.022)


def ca_flejes(hi):
    """Red de carga: cintas cruzadas por encima con tensores, y anillas donde se enganchan los tirantes."""
    out = []; j = 4 if hi else 2
    for x in (0.40,):
        for axis in (0, 1):
            w = 1.432 + 0.008 * axis
            c = rloft([(x - 0.028, w, 1.064 + 0.008 * axis, 0.6665, 0.055), (x + 0.028, w, 1.064 + 0.008 * axis, 0.6665, 0.055)], j, 'z')
            if axis:
                zf.place(c, (0, 0, 0), zf.ry(PI / 2))
            out.append(k('cinta', c))
    for q in range(2):
        r = zf.ry(q * PI / 2)
        out.append(zf.place(k('steel', box(-0.40, 0.46, 0.724, 0.070, 0.110, 0.022), cyl(-0.40, 0.485, 0.738, 0.013, 0.082, 'x', 16 if hi else 6)), (0, 0, 0), r))
        # anilla en la esquina
        out.append(zf.place(k('steel', box(0.655, 1.196, 0.655, 0.090, 0.020, 0.090), hoop([(0.655 - 0.008, 0.024), (0.655 + 0.008, 0.024), (0.655 + 0.008, 0.040), (0.655 - 0.008, 0.040)], 24 if hi else 8, 'z', (0.655, 1.225, 0))), (0, 0, 0), r))
    return merge(out)


def ca_faro(hi):
    out = [k('steel', lathe([(1.180, 0.090), (1.215, 0.088), (1.270, 0.060), (1.300, 0.056)], (0, 0, 0), 'y', 32 if hi else 12))]
    if hi:
        out.append(k('void', *[box(math.sin(a) * 0.072, 1.243, math.cos(a) * 0.072, 0.010, 0.030, 0.010) for a in np.linspace(0, TAU, 10, False)]))
    return merge(out)


p.part('ca_faro', 'drop_crate', 'steel', ca_faro, 0.001, density=0.60, ex=0.006)


p.part('ca_flejes', 'drop_crate', 'cinta', ca_flejes, 0.002, low_bev=False, density=0.50, ex=0.006)
mitad('ca_pale', 'ca_flejes')


# ================================================================ paracaídas
GORES, TOP, RAD = 16, 6.4, 2.68


def canopy(v, th, bulge):
    """Punto de la campana: v 0 = agujero de arriba, 1 = borde; cada gajo se abomba entre dos costuras."""
    t = 0.10 + (PI / 2 + 0.16 - 0.10) * v
    g = abs(math.sin(th * GORES / 2)) ** 0.75
    r = RAD * math.sin(min(t, PI / 2)) * (1 - 0.05 * max(0, v - 0.86) / 0.14)
    r *= 1 - bulge * (1 - g) * (0.35 + 0.65 * v)
    y = TOP + 1.30 * math.cos(t) - 0.10 * (1 - g) * v * bulge / 0.07 * 0.4 + 0.10 * (v > 0.99) * g * 0.9
    return np.array((math.sin(th) * r, y, math.cos(th) * r))


def campana(hi):
    """Media campana (la otra mitad es la misma girada 180 grados)."""
    per, m = (10, 36) if hi else (4, 9)
    n = GORES // 2 * per; b = 0.07; T = 0.012; v, f, mats = [], [], []
    ths = [i / n * PI - PI / 2 for i in range(n + 1)]; vs = np.linspace(0, 1, m) ** 0.9
    if hi:
        vs = sorted([*vs, 0.045, 0.055, 0.50, 0.51, 0.945, 0.955])
    m = len(vs)
    for side in (0, 1):
        for a in vs:
            for th in ths:
                q = canopy(a, th, b); c = np.array((0, TOP - 0.9, 0)); d = (q - c) / np.linalg.norm(q - c)
                e = 0.0
                if hi:      # costuras: cinta radial sobre cada unión y dobladillos
                    u = th * GORES / TAU; s = abs(u - round(u)) * TAU / GORES * max(0.3, np.hypot(q[0], q[2]))
                    e = 0.006 * (s < 0.030) + 0.004 * (a < 0.05 or a > 0.95 or 0.50 <= a <= 0.51)
                v.append(q + d * (e if side == 0 else -T - e))
    N = n + 1; K = m * N
    for j in range(m - 1):
        for i in range(n):
            for side in (0, 1):
                o = side * K; f.append((o + j * N + i, o + j * N + i + 1, o + (j + 1) * N + i + 1, o + (j + 1) * N + i)); mats.append((i // per) % 2)
    for i in range(n):
        for j in (0, m - 1):
            f.append((j * N + i, j * N + i + 1, K + j * N + i + 1, K + j * N + i)); mats.append((i // per) % 2)
    for j in range(m - 1):
        for i in (0, n):
            f.append((j * N + i, (j + 1) * N + i, K + (j + 1) * N + i, K + j * N + i)); mats.append(0)
    o = H._solid('campana', v, f)
    o.data.materials.append(slot_of('tela')); o.data.materials.append(slot_of('tela2'))
    o.data.polygons.foreach_set('material_index', mats)
    return o


p.part('pa_campana', 'chute', 'tela', campana, 0, density=0.10, ex=0.05)
mitad('pa_campana')


def cordones(hi):
    out = []
    for i in range(GORES):
        th = (i + 0.0) / GORES * TAU; e = canopy(1.0, th, 0.07)
        q = (int((th + PI / 4 - 1e-6) // (PI / 2)) % 4) * PI / 2; c = np.array((math.sin(q + PI / 4 * 0) * 0.24, 2.0, math.cos(q) * 0.24))
        out.append(tube([c, (c + e) / 2 + (0, -0.05, 0), e], 0.010, 6 if hi else 3))
    return merge(out)


p.part('pa_cordones', 'chute', 'cuerda', cordones, 0, density=0.10, ex=0.02)


def tirantes(hi):
    out = []
    for q in range(4):
        a = np.array((math.sin(q * PI / 2) * 0.24, 2.0, math.cos(q * PI / 2) * 0.24))
        for s in S:
            th = q * PI / 2 + s * PI / 4; b = np.array((math.copysign(0.655, math.sin(th)), 1.262, math.copysign(0.655, math.cos(th))))
            out.append(k('cinta', bar(b, a, 0.045, 0.010)))
        out.append(k('steel', zf.place(hoop([(-0.012, 0.030), (0.012, 0.030), (0.012, 0.052), (-0.012, 0.052)], 24 if hi else 8, 'x'), a, zf.ry(q * PI / 2))))
    return merge(out)


p.part('pa_tirantes', 'chute_risers', 'cinta', tirantes, 0.0008, low_bev=False, density=0.35, ex=0.005)


# ================================================================ avión de apoyo
FR = [  # z, y alto, y bajo, semiancho
    (-8.95, 0.56, 0.40, 0.07), (-8.60, 0.64, 0.28, 0.17), (-7.50, 0.80, 0.02, 0.44), (-6.00, 0.89, -0.40, 0.72), (-4.40, 0.90, -0.80, 0.88), (-3.30, 0.90, -0.90, 0.90), (3.40, 0.90, -0.90, 0.90),
    (4.00, 0.885, -0.895, 0.885), (4.42, 0.800, -0.865, 0.835), (4.82, 0.420, -0.800, 0.750), (5.12, 0.300, -0.690, 0.620), (5.40, 0.140, -0.540, 0.430), (5.58, -0.030, -0.370, 0.200), (5.63, -0.130, -0.270, 0.075)]
FZ = np.array(FR)


def lerp_fr(z):
    return [np.interp(z, FZ[:, 0], FZ[:, i]) for i in (1, 2, 3)]


def skin(z, th, h=0.0):
    """Punto del fuselaje: th desde arriba, positivo hacia la derecha."""
    t, b, w = lerp_fr(z); m, a = (t + b) / 2, (t - b) / 2
    s, c = math.sin(th), math.cos(th); n = np.array((s / w, c / a)); n /= np.linalg.norm(n)
    return np.array((w * s + n[0] * h, m + a * c + n[1] * h, z))


def fuselaje(hi):
    th0 = np.radians([-152, -118, -74, -32, 32, 74, 118, 152]); zp = [-7.8, -6.9, -5.9, -4.9, -3.9, -2.9, -1.9, -0.9, 0.3, 1.9, 2.9, 3.7, 4.95]
    if hi:
        zs = sorted({round(float(z), 4): 0 for z in [*FZ[:, 0], *np.arange(-8.9, 5.6, 0.12), *[z + d for z in zp for d in (-0.018, -0.008, 0.008, 0.018)]]}); ths = sorted([*np.linspace(-PI, PI, 72, endpoint=False), *[t + d for t in th0 for d in (-0.020, -0.009, 0.009, 0.020)]])
    else:
        zs = list(FZ[:, 0]); ths = [(i + 0.5) / 28 * TAU - PI for i in range(28)]
    n = len(ths); v, f, mats = [], [], []
    g = lambda z, t: hi and (min(abs(z - q) for q in zp) < 0.0085 or min(abs(t - q) for q in th0) < 0.0095)
    for z in zs:
        v += [skin(z, t, -0.012 if g(z, t) else 0) for t in ths]
    for j in range(len(zs) - 1):
        for i in range(n):
            e = (i + 1) % n; f.append((j * n + i, j * n + e, (j + 1) * n + e, (j + 1) * n + i))
            zc, t = (zs[j] + zs[j + 1]) / 2, ths[i] + 0.01; c = sum(zc > q for q in zp) * 7 + sum(t > q for q in th0) * 13
            low_side = abs(t) > 1.8326
            mats.append((2 if low_side else 0) + (c * 2654435761 % 97 < 38) if zc < 4.95 else 4)
    f += [tuple(range(n)), tuple(range(len(zs) * n - 1, (len(zs) - 1) * n - 1, -1))]; mats += [0, 4]
    o = H._solid('fuselaje', v, f)
    for m in ('avion1', 'avion2', 'avion3', 'avion4', 'dron2'):
        o.data.materials.append(slot_of(m))
    o.data.polygons.foreach_set('material_index', [int(m) for m in mats])
    return o


p.part('av_fuselaje', 'gunship', 'avion1', fuselaje, 0, density=0.150, ex=0.05)


def pane(z, deg, lz, lt, r, h0, h1, n=7, tz=0.0):
    """Placa de esquinas redondas pegada a la piel del fuselaje; tz: inclinación de los lados."""
    w = lerp_fr(z)[2]; v, f = [], []; th = math.radians(deg)
    for h in (h0, h1):
        for i in range(n):
            s = (i / (n - 1) * 2 - 1) * lt / 2; d = max(0, abs(s) - (lt / 2 - r)); L = lz / 2 - (r - math.sqrt(max(0, r * r - d * d)))
            for u in np.linspace(-1, 1, 5):
                v.append(skin(z + u * L + tz * s, th + s / w, h))
    K = n * 5
    for i in range(n - 1):
        for j in range(4):
            for o in (0, K):
                f.append((o + i * 5 + j, o + i * 5 + j + 1, o + (i + 1) * 5 + j + 1, o + (i + 1) * 5 + j))
    ring = [i for i in range(5)] + [i * 5 + 4 for i in range(1, n)] + [(n - 1) * 5 + j for j in range(3, -1, -1)] + [i * 5 for i in range(n - 2, 0, -1)]
    f += [(a, b, K + b, K + a) for a, b in zip(ring, ring[1:] + ring[:1])]
    return H._solid('placa', v, f)


def av_detalle(hi):
    """Carenados y bultos que hacen silueta, y ventanas, puertas y rótulos (solo en alta, para el horneado)."""
    j = 6 if hi else 2; n = 28 if hi else 10
    out = [k('avion2', rloft([(-1.75, 0.50, 0.10, 0.84, 0.04), (-1.10, 1.44, 0.34, 0.81, 0.13), (1.55, 1.44, 0.36, 0.81, 0.13), (2.45, 0.60, 0.12, 0.84, 0.05)], j))]                   # encastre del ala
    for s in S:         # góndolas del tren
        out.append(k('avion4', zf.place(rloft([(-1.95, 0.12, 0.10, -0.66, 0.04), (-1.35, 0.46, 0.44, -0.68, 0.14), (0.75, 0.46, 0.46, -0.68, 0.14), (1.45, 0.14, 0.12, -0.66, 0.05)], j), (s * 0.80, 0, 0))))
    out.append(k('avion4', rloft([(-2.35, 0.70, 0.03, -0.895, 0.01), (-2.0, 0.92, 0.06, -0.890, 0.02), (3.0, 0.92, 0.06, -0.890, 0.02), (3.35, 0.70, 0.03, -0.895, 0.01)], j)))        # quilla ventral
    out.append(k('pblack', lathe([(-1.080, 0.060), (-1.045, 0.135), (-0.960, 0.175), (-0.860, 0.150)], (0, 0, 3.90), 'y', n)))                                                # torreta de sensores
    out.append(k('avion1', loft([(1.02, -3.55, 0, 0.10, 0.35), (0.98, -3.55, 0, 0.34, 0.90), (0.84, -3.55, 0, 0.46, 1.20)], n, 2.2)))                                           # cúpula de comunicaciones
    out.append(k('dron2', *[prism([(z - 0.16, 0.86), (z + 0.12, 0.86), (z - 0.02, 1.18), (z - 0.12, 1.18)], -0.016, 0.016) for z in (3.0, -5.6)], prism([(-3.4, -0.86), (-3.1, -0.86), (-3.26, -1.16), (-3.36, -1.16)], -0.016, 0.016)))
    if hi:
        out.append(k('vidrio', cyl(0, -0.965, 4.03, 0.085, 0.10, 'z', 28), cyl(-0.085, -0.93, 4.03, 0.035, 0.08, 'z', 20), cyl(0.085, -0.93, 4.03, 0.035, 0.08, 'z', 20)))
        for s in S:     # cabina: parabrisas partido, ventanas laterales y de techo
            out += [k('dark', pane(z, s * d, lz + 0.09, lt + 0.09, 0.07, -0.02, 0.014, 9)) for z, d, lz, lt in ((4.62, 21, 0.36, 0.42), (4.60, 58, 0.36, 0.36), (4.22, 66, 0.30, 0.34), (3.82, 66, 0.26, 0.30))]
            out += [k('vidrio', pane(z, s * d, lz, lt, 0.05, -0.02, 0.022, 9)) for z, d, lz, lt in ((4.62, 21, 0.36, 0.42), (4.60, 58, 0.36, 0.36), (4.22, 66, 0.30, 0.34), (3.82, 66, 0.26, 0.30))]
            for z in (-2.45, -3.45, 2.45):      # ojos de buey
                out += [k('dark', pane(z, s * 72, 0.36, 0.36, 0.17, -0.01, 0.010, 11)), k('vidrio', pane(z, s * 72, 0.27, 0.27, 0.13, -0.01, 0.018, 11))]
            out.append(k('aviso', pane(-6.4, s * 80, 0.70, 0.05, 0.01, -0.01, 0.006)))
        # puerta de tripulación a la derecha y portones de tiro a la izquierda
        out += [k('dark', pane(3.2, 96, 0.78, 1.18, 0.10, -0.02, 0.004, 13)), k('avion1', pane(3.2, 96, 0.73, 1.13, 0.08, -0.02, 0.010, 13)), k('aviso', pane(3.2, 128, 0.40, 0.04, 0.01, -0.01, 0.014))]
        for z, w in ((1.2, 1.10), (-0.6, 0.95)):
            out += [k('dark', pane(z, -100, w + 0.14, 0.86, 0.09, -0.02, 0.018, 13)), k('void', pane(z, -100, w, 0.72, 0.06, -0.02, 0.024, 13))]
        for s in S:     # rótulos sobre la piel
            for txt, z0, d, size, m in (('ZF-130', -4.55, 78, 0.44, 'dark'), ('ZERO FRONT', -4.40, 98, 0.20, 'dark'), ('RESCATE', 3.2, 122, 0.075, 'aviso')):
                if s < 0 and txt == 'RESCATE':
                    continue
                t = finer(H.text(txt, size, 0.004, (0, 0, 0), s), 0.06); q = zf.coords(t)
                zf.set_coords(t, np.array([skin(z0 + b[2], s * (math.radians(d) - b[1] / 0.88), 0.006 + b[0] * s) for b in q])); zf.recalc(t); out.append(k(m, t))
    return merge(out)


p.part('av_detalle', 'gunship', 'avion2', av_detalle, 0.010, low_bev=False, density=0.150, ex=0.045)


def foil(rows, axis, hi, n=10):
    """Superficie sustentadora: filas (envergadura, z del borde de ataque, cuerda, grosor, altura). Borde de ataque en negro (deshielo)."""
    q = 40 if hi else n; v, f, mats = [], [], []
    us = [(1 + math.cos(TAU * i / q)) / 2 for i in range(q)]     # 1 = salida, 0 = ataque
    rows = np.asarray(rows, float)
    for s, le, c, t, y in rows:
        for i, u in enumerate(us):
            h = t * 1.32 * (math.sqrt(u) * 1.25 - 0.55 * u - 0.70 * u ** 2.2) * (1 if i < q / 2 else -0.8)
            v.append((s, y + h, le - u * c) if axis == 'x' else (h, s, le - u * c))
    m = len(rows)
    for j in range(m - 1):
        for i in range(q):
            f.append((j * q + i, j * q + (i + 1) % q, (j + 1) * q + (i + 1) % q, (j + 1) * q + i)); u = (us[i] + us[(i + 1) % q]) / 2
            up = i < q / 2; mats.append(4 if u < 0.055 else (0 if up else 2) + (j * 5 + int(u * 3.01) * 3) % 7 // 4)
    f += [tuple(range(q)), tuple(range(m * q - 1, (m - 1) * q - 1, -1))]; mats += [0, 0]
    o = H._solid('ala', v, f)
    for mm in ('avion1', 'avion2', 'avion3', 'avion4', 'dron2'):
        o.data.materials.append(slot_of(mm))
    o.data.polygons.foreach_set('material_index', [int(a) for a in mats])
    return o


def span(xs, tip, le, c, t, y):
    """Filas simétricas de un ala que se estrecha desde el centro."""
    out = []
    for x in sorted({s * a for a in xs for s in S}):
        k0 = abs(x) / tip; e = 1.0 if k0 < 0.985 else 0.35
        cc = (c[0] + (c[1] - c[0]) * k0) * (1 if e == 1 else 0.80); out.append((x, le[0] + (le[1] - le[0]) * k0 - (0 if e == 1 else 0.10), cc, (t[0] + (t[1] - t[0]) * k0) * e, y[0] + (y[1] - y[0]) * k0))
    return out


# borde de ataque, cuerda, grosor y altura, en el centro y en la punta
WING, TAIL = ((1.60, 1.20), (2.55, 1.35), (0.34, 0.16), (0.79, 0.86)), ((-7.45, -7.75), (1.30, 0.85), (0.16, 0.09), (0.50, 0.50))


def av_alas(hi):
    xs = [0, 0.8, 2.2, 3.4, 4.6, 5.8, 7.25, 7.5] if hi else [0, 3.4, 4.6, 7.25, 7.5]
    a = foil(span(xs, 7.5, *WING), 'x', hi, 14)
    b = foil(span([0, 0.9, 1.8, 2.5, 2.6] if hi else [0, 2.5, 2.6], 2.6, *TAIL), 'x', hi, 12)
    r = lambda y, le, c, t: (y, le, c, t, 0)
    d = foil([r(0.55, -6.55, 2.30, 0.17), r(0.95, -7.05, 1.90, 0.17), r(1.6, -7.42, 1.62, 0.15), r(2.48, -7.92, 1.18, 0.11), r(2.60, -8.05, 0.85, 0.04)] if hi else [r(0.55, -6.55, 2.30, 0.17), r(0.95, -7.05, 1.90, 0.17), r(2.48, -7.92, 1.18, 0.11), r(2.60, -8.05, 0.85, 0.04)], 'y', hi, 10)
    if hi:      # juntas de flaps, alerones, timón y registros
        def en(rows, x, u, up):
            r = np.array(rows, float); r = r[r[:, 0].argsort()]; le, c, t, y = (np.interp(x, r[:, 0], r[:, i]) for i in (1, 2, 3, 4))
            return np.array((x, y + t * 1.32 * (math.sqrt(u) * 1.25 - 0.55 * u - 0.70 * u ** 2.2) * (1 if up else -0.8), le - u * c))
        def junta(rows, x0, x1, u, w):
            for up in (True, False):
                a0, a1, b0, b1 = en(rows, x0, u, up), en(rows, x1, u, up), en(rows, x0, 0.97, up), en(rows, x1, 0.97, up)
                yield from (bar(q, r, w, 0.030) for q, r in ((a0, a1), (a0, b0), (a1, b1)))
        wa, wb = span(xs, 7.5, *WING), span([0, 2.5, 2.6], 2.6, *TAIL)
        cut(a, [c for s in S for x0, x1, u in ((0.95, 2.55, 0.74), (2.60, 4.50, 0.74), (4.65, 7.05, 0.76)) for c in junta(wa, s * x0, s * x1, u, 0.030)])
        cut(b, [c for s in S for c in junta(wb, s * 0.30, s * 2.42, 0.66, 0.026)])
        cut(d, [bar((x * 0.052, 0.98, -8.28), (x * 0.036, 2.42, -8.68), 0.030, 0.030) for x in S])
    return merge([a, b, d])


p.part('av_alas', 'gunship', 'avion1', av_alas, 0, density=0.145, ex=0.03)


def av_motores(hi):
    out = []; n = 36 if hi else 18
    for s in S:
        c = (s * 4.0, 0.60, 0)
        rows = [(-1.75, 0.10), (-1.30, 0.235), (-0.90, 0.320), (-0.50, 0.385), (0.60, 0.425), (1.90, 0.415), (2.35, 0.360), (2.56, 0.290), (2.60, 0.255)]
        if hi:
            rows = [(-1.75, 0.10), (-1.30, 0.235), (-0.50, 0.385), (0.28, 0.418), (0.292, 0.402), (0.308, 0.402), (0.32, 0.419), (0.60, 0.425), (1.18, 0.424), (1.192, 0.406), (1.208, 0.406), (1.22, 0.424), (1.90, 0.415), (1.98, 0.408), (1.99, 0.392), (2.01, 0.392), (2.02, 0.403), (2.35, 0.360), (2.56, 0.290), (2.60, 0.255)]
        o = lathe(rows, c, 'z', n)
        out.append(k('avion1', o))
        out.append(k('avion4', zf.place(rloft([(0.40, 0.20, 0.10, 0.23, 0.04), (1.10, 0.44, 0.34, 0.24, 0.11), (2.20, 0.46, 0.34, 0.24, 0.13), (2.38, 0.42, 0.30, 0.24, 0.12)], 6 if hi else 2), (s * 4.0, 0, 0))))   # toma de aire
        out.append(k('quemado', *[tube([(s * 4.0 + e * 0.36, 0.52, 0.55), (s * 4.0 + e * 0.45, 0.50, 0.28), (s * 4.0 + e * 0.46, 0.50, -0.02)], [0.085, 0.10, 0.095], 20 if hi else 7) for e in S]))
        if hi:
            out.append(k('void', zf.place(rloft([(2.37, 0.34, 0.22, 0.24, 0.09), (2.386, 0.34, 0.22, 0.24, 0.09)], 6), (s * 4.0, 0, 0)), *[cyl(s * 4.0 + e * 0.46, 0.50, -0.018, 0.075, 0.02, 'z', 20) for e in S], lathe([(2.590, 0.215), (2.606, 0.215)], c, 'z', 30)))
            out.append(k('dark', *[box(s * 4.0 + e * 0.422, 0.70, 1.55, 0.02, 0.14, 0.40) for e in S]))
            out.append(k('aviso', hoop([(2.06, 0.390), (2.06, 0.408), (2.14, 0.398), (2.14, 0.380)], n, 'z', c)))
    return merge(out)


p.part('av_motores', 'gunship', 'avion1', av_motores, 0.006, low_bev=False, density=0.165, ex=0.03)


def av_helice(hi):
    """Hélice con el eje en Z."""
    out = []
    for i in range(4):
        b = blade(0.16, 1.70, lambda t: 0.17 + 0.15 * math.sin(min(1, 0.10 + t * 0.95) * PI * 0.92), lambda t: 0.95 - 0.62 * t, 0.075, hi, 0.0, 6)
        b = zf.place(b, (0, 0, 0), zf.rz(i / 4 * TAU) @ zf.rx(PI / 2)); c = zf.coords(b)
        o = k('pblack', b)
        if hi:
            o.data.materials.append(slot_of('aviso'))
            o.data.polygons.foreach_set('material_index', [int(np.hypot(*c[list(q.vertices)][:, :2].T).min() > 1.52) for q in o.data.polygons])
        out.append(o)
    out.append(k('avion3', lathe([(-0.10, 0.235), (0.02, 0.235), (0.16, 0.200), (0.30, 0.115), (0.37, 0.020)] if not hi else [(-0.10, 0.235), (0.02, 0.236), (0.10, 0.222), (0.18, 0.190), (0.26, 0.142), (0.33, 0.080), (0.365, 0.030), (0.370, 0.005)], (0, 0, 0), 'z', 36 if hi else 12)))
    return merge(out)


p.part('av_helice', 'gunship_prop', 'pblack', av_helice, 0, density=0.24, ex=0.010)


def av_canon(hi):
    """Pieza de tiro lento: apunta a +Z desde su muñón."""
    n = 28 if hi else 9
    out = [k('armazon', rloft([(-0.42, 0.20, 0.24, 0, 0.03), (0.28, 0.24, 0.28, 0, 0.04)], 5 if hi else 2), cyl(0, 0, 0, 0.065, 0.46, 'x', n))]
    out.append(k('pavon', lathe([(0.25, 0.085), (0.62, 0.085), (0.63, 0.060), (1.24, 0.052), (1.245, 0.085), (1.42, 0.085), (1.43, 0.072)], (0, 0, 0), 'z', n)))
    out.append(k('bare', *[cyl(s * 0.075, 0.12, 0.45, 0.030, 0.52, 'z', n // 2 + 2) for s in S]))
    if hi:
        cut(out[1], [cyl(0, 0, 1.40, 0.034, 0.3, 'z', 24)] + [box(0, 0, 1.29 + i * 0.045, 0.2, 0.09, 0.020) for i in range(3)])
        out.append(k('pavon', *[box(s * 0.075, 0.12, 0.70, 0.075, 0.075, 0.025) for s in S]))
    return merge(out)


p.part('av_canon', 'gunship_gun', 'pavon', av_canon, 0.003, low_bev=False, density=0.30, ex=0.012)


def av_rotativo(hi):
    """Haz de seis cañones: gira sobre Z."""
    n = 14 if hi else 5; out = [k('armazon', lathe([(-0.30, 0.10), (-0.26, 0.125), (0.10, 0.125), (0.13, 0.105)], (0, 0, 0), 'z', 30 if hi else 10))]
    for i in range(6):
        a = i / 6 * TAU; out.append(k('pavon', cyl(math.cos(a) * 0.066, math.sin(a) * 0.066, 0.50, 0.021, 0.86, 'z', n)))
    out.append(k('armazon', *[lathe([(z, 0.098), (z + 0.045, 0.098)], (0, 0, 0), 'z', 30 if hi else 10) for z in (0.42, 0.80)]))
    if hi:
        out.append(k('void', *[cyl(math.cos(i / 6 * TAU) * 0.066, math.sin(i / 6 * TAU) * 0.066, 0.925, 0.012, 0.012, 'z', 12) for i in range(6)]))
    return merge(out)


p.part('av_rotativo', 'gunship_rot', 'pavon', av_rotativo, 0.002, low_bev=False, density=0.30, ex=0.012)

ar = {}
for o in bpy.data.objects:
    if o.name.endswith('.low'):
        a = sum(q.area for q in o.data.polygons); t = ar.setdefault(o['group'], [0, 0]); t[0] += a; t[1] += a * o['density'] ** 2
tot = sum(t[1] for t in ar.values())
for i, g in enumerate(p.groups):
    print(f'LOTE {i:2d} {g:14s} {ar[g][0]:7.2f} m2  {ar[g][1] / tot * 100:5.1f} % del atlas')
p.save()
