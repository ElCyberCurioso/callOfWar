"""Elementos del mapa, paso 1: módulos de hormigón, cajas, sacos y escombros.  -> art/build/props.blend

Cada módulo llena la caja de colisión que viste (cara a ras, erosión hacia dentro), así que el juego los repite y ajusta
sin tocar la jugabilidad. En la escena están separados 4 m; `ox` guarda ese desplazamiento para el exportador.
"""
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
from cloth import noise
from hard import bevel, box, cut, cyl, sweep, text

T0 = time.time()
zf.reset()
HC, LC = zf.collection('Alta'), zf.collection('Juego')
GROUPS, PARTS = [], []
rnd = np.random.default_rng(14)
sm = zf.smoothstep


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def slot(o, mat):
    m = bpy.data.materials.get('k:' + mat) or bpy.data.materials.new('k:' + mat)
    o.data.materials.clear(); o.data.materials.append(m)
    return o


def attr(o, name, v):
    a = o.data.color_attributes.get(name) or o.data.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.asarray(v, np.float32).ravel())
    return o


def emit(name, group, mat, hi, low, ex=0.012, dup=False, density=1.0):
    """hi: objeto u [(objeto, material)]. `dup`: el exportador añade una copia girada 180 grados."""
    if group not in GROUPS:
        GROUPS.append(group)
    ox = 4.0 * GROUPS.index(group)
    if isinstance(hi, list):
        for o, m in hi:
            slot(o, m)
        hi = zf.join([o for o, _ in hi], 'pieza')
    else:
        slot(hi, mat)
    for o, is_hi in ((hi, True), (low, False)):
        zf.place(o, (ox, 0, 0))
        o.name = o.data.name = name + ('.hi' if is_hi else '.low')
        for c in list(o.users_collection):
            c.objects.unlink(o)
        (HC if is_hi else LC).objects.link(o)
        o['part'], o['group'], o['mat'], o['ox'], o['ex'], o['dup'], o['density'] = name, group, mat, ox, ex, dup, density
        o.hide_render = not is_hi
    PARTS.append((group, tris(hi), tris(low) * (2 if dup else 1)))
    return hi, low


def strip(o, keep):
    """Quita de la malla de juego las caras que no se ven. keep(centro, normal) en espacio de juego."""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    dead = [f for f in bm.faces if not keep(zf.G(np.array([f.calc_center_median()]))[0], zf.G(np.array([f.normal]))[0])]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(o.data); bm.free()
    return o


# ================================================================ hormigón: aristas comidas por los golpes
def concrete(L, H, W, seed, voxel, chip, bites=(), taper=0.0):
    """Bloque L x H x W apoyado en y=0. `bites`: desconchones grandes (x, y, z, radio, profundidad)."""
    rng = np.random.default_rng(seed)
    o = zf.voxel(zf.box('bloque', (L, H, W), 0.006, 2, at=(0, H / 2, 0)), voxel)
    p = zf.coords(o); q = p.copy()
    big, mid, fine = noise(p, rng, 2.5, 9), noise(p, rng, 14, 45), noise(p, rng, 70, 190)
    k = 0.007 + chip * (0.55 * sm(0.35, 1.5, big) + 0.45 * sm(0.5, 1.6, mid) * sm(-0.3, 0.8, big)) + 0.0035 * np.maximum(mid, 0)
    for bx, by, bz, r, d in bites:
        k += d * sm(r, r * 0.25, np.linalg.norm(p - (bx, by, bz), axis=1) + 0.035 * mid)
    sx, sz = np.sign(q[:, 0]), np.sign(q[:, 2])
    def edges():
        return L / 2 - np.abs(q[:, 0]), H - q[:, 1], W / 2 - np.abs(q[:, 2]), q[:, 1]
    # cada arista se corta con un plano a 45 grados cuya distancia varía con el ruido
    for a, b in ((0, 1), (2, 1), (0, 2), (0, 1), (2, 1), (0, 3), (2, 3)):
        e = edges(); m = np.maximum(0, k * (0.6 if 3 in (a, b) else 1) - (e[a] + e[b])) / 2
        for i in (a, b):
            if i == 0: q[:, 0] -= sx * m
            elif i == 1: q[:, 1] -= m
            elif i == 2: q[:, 2] -= sz * m
            else: q[:, 1] += m
    moved = np.linalg.norm(q - p, axis=1)
    broken = sm(0.002, 0.009, moved)
    n = zf.normals(o)
    q -= n * (broken * (0.0035 * np.abs(fine) + 0.004 * np.abs(mid)))[:, None]
    # planeidad de encofrado: ondulación de 1-2 mm
    q -= n * ((1 - broken) * (0.0009 * big + 0.0009 + 0.0004 * fine))[:, None]
    if taper:
        q[:, 2] *= 1 - taper * q[:, 1] / H
    zf.set_coords(o, q)
    return attr(o, 'roto', np.stack([broken, big, mid, np.ones(len(q))], 1))


def low_of(o, n, closed=False):
    c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c)
    for a in list(c.data.color_attributes):
        c.data.color_attributes.remove(a)
    m = c.modifiers.new('Decimate', 'DECIMATE'); m.ratio = n / tris(c)
    zf.apply_mods(c)
    return c if closed else strip(c, lambda p, q: not (p[1] < 0.012 and q[1] < -0.8))


def bar(path, hi, r=0.007):
    """Redondo de armadura; en alta lleva corrugas."""
    path = np.array(path, float); pts = [path[0]]
    for a, b in zip(path[:-1], path[1:]):
        n = max(1, int(np.linalg.norm(b - a) / (0.006 if hi else 9)))
        pts += [a + (b - a) * (i + 1) / n for i in range(n)]
    v, f = [], []; m = 10 if hi else 5
    pts = np.array(pts)
    for i, c in enumerate(pts):
        t = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]; t /= np.linalg.norm(t)
        u = np.cross(t, (0.31, 0.2, 0.93)); u /= np.linalg.norm(u); w = np.cross(t, u)
        rr = r * (1.13 if hi and i % 3 == 0 else 1.0)
        v += [c + rr * (math.cos(j / m * math.tau) * u + math.sin(j / m * math.tau) * w) for j in range(m)]
        if i:
            f += [((i - 1) * m + j, (i - 1) * m + (j + 1) % m, i * m + (j + 1) % m, i * m + j) for j in range(m)]
    f += [tuple(range(m))[::-1], tuple(range(len(v) - m, len(v)))]
    o = zf.mesh_object('barra', np.array(v), f); zf.recalc(o)
    return o


# bloque bajo, muro alto y barrera pintada
h = concrete(1.5, 1.0, 0.6, 3, 0.011, 0.055, [(0.62, 1.0, 0.3, 0.26, 0.07), (-0.75, 0.55, -0.3, 0.22, 0.05)])
lo = low_of(h, 760)
h = cut(h, [cyl(x, 0.72, s * 0.3, 0.016, 0.036, 'z', 20) for x in (-0.45, 0.45) for s in (-1, 1)])
emit('bloque', 'bloque', 'hormigon', h, lo, 0.02)
h = concrete(1.5, 2.2, 0.6, 8, 0.014, 0.060, [(0.66, 2.2, 0.26, 0.40, 0.16), (-0.75, 1.5, 0.3, 0.30, 0.07), (-0.5, 2.2, -0.3, 0.26, 0.07), (0.75, 0.5, -0.3, 0.3, 0.07)])
lo = low_of(h, 1050)
h = cut(h, [cyl(x, y, s * 0.3, 0.016, 0.036, 'z', 20) for x in (-0.45, 0.45) for y in (0.45, 1.65) for s in (-1, 1)])
emit('muro', 'muro', 'hormigon', h, lo, 0.024, density=0.86)
reb = lambda hi: zf.join([bar([(0.665, 1.60, 0.235), (0.668, 2.06, 0.232), (0.655, 2.17, 0.225)], hi), bar([(0.50, 1.7, 0.243), (0.502, 2.10, 0.240), (0.52, 2.19, 0.215)], hi),
                          bar([(0.30, 2.065, 0.228), (0.70, 2.065, 0.226)], hi, 0.005)], 'armadura')
emit('armadura', 'muro', 'oxido', reb(True), reb(False), 0.004)
h = concrete(1.5, 1.0, 0.6, 21, 0.011, 0.045, [(-0.70, 1.0, -0.28, 0.24, 0.06)], taper=0.03)
lo = low_of(h, 720, closed=True)     # el corte necesita la malla cerrada
pocket = lambda: [box(x, 0.03, 0, 0.24, 0.13, 0.8) for x in (-0.4, 0.4)]
emit('barrera', 'barrera', 'barrera', cut(h, pocket()), strip(cut(lo, pocket()), lambda p, q: not (p[1] < 0.012 and q[1] < -0.8)), 0.02)


# ================================================================ tablas
def board(size, at, hi, yaw=0.0, roll=0.0, face='z', jitter=0.0, seed=None):
    """Tabla con la veta a lo largo de su lado mayor. face: cara vista (z, x, y)."""
    s = np.array(size, float); ax = int(np.argmax(s)); r = rnd.random(4)
    if hi:
        o = zf.box('tabla', s, 0.0035, 2)
        m = o.modifiers.new('s', 'SUBSURF'); m.subdivision_type = 'SIMPLE'; m.levels = 2; zf.apply_mods(o)
        p = zf.coords(o)
        g = np.random.default_rng(int(r[0] * 1e6))
        # tabla serrada: algo alabeada y con los cantos mordidos
        t = int(np.argmin(s)); u = p[:, ax] / s[ax]
        p[:, t] += 0.0022 * math.sin(r[1] * 6) * (u * 2) ** 2 + 0.0008 * noise(p, g, 8, 30, 8)
        others = [i for i in range(3) if i != ax]
        loc = np.stack([p[:, ax], p[:, others[0]], p[:, others[1]], np.full(len(p), r[2])], 1)
    else:
        o = zf.box('tabla', s, 0, 1); p = zf.coords(o)
    rot = zf.rz(roll) if face == 'z' else zf.rx(roll) if face == 'x' else zf.ry(yaw)
    j = np.zeros(3)
    if hi and jitter:
        j['xyz'.index(face)] = (r[3] - 0.5) * 2 * jitter
        rot = rot @ (zf.rz if face == 'z' else zf.rx if face == 'x' else zf.ry)((r[1] - 0.5) * 0.008)
    zf.set_coords(o, p @ np.asarray(rot).T + np.asarray(at) + j)
    return attr(o, 'veta', loc) if hi else o


def nails(pts, face):
    """Cabezas de clavo en alta."""
    a = {'z': 'z', 'x': 'x', 'y': 'y'}[face]
    return zf.join([cyl(*p, 0.0055, 0.004, a, 8) for p in pts], 'clavos')


def outer(axis, sign=1):
    i = 'xyz'.index(axis)
    return lambda c, n: n[i] * sign > -0.5 and n[1] > -0.9


def crate():
    S, T, t, w = 0.6, 0.016, 0.018, 0.115
    zp = S - T
    def side(face, half):   # panel y marco de una cara vertical; `half`: media anchura del marco
        P = (lambda a, y, d: (a, y, d)) if face == 'z' else (lambda a, y, d: (d, y, -a))
        Z = (lambda a, y, d: (a, y, d)) if face == 'z' else (lambda a, y, d: (d, y, a))
        n = 7; hgt = (1.2 - 0.02) / n
        hi = [(board(Z(2 * half - 0.01, hgt - 0.007, t), P(0, 0.01 + hgt * (i + 0.5), zp - t / 2), True, face=face, jitter=0.002), 'madera') for i in range(n)]
        lo = strip(zf.box('p', Z(2 * half, 1.2, 0.01), 0, 1, at=P(0, 0.6, zp - 0.005)), lambda c, q: q['xyz'.index(face)] > 0.5)
        emit(f'caja_panel_{face}', 'caja', 'madera', hi, lo, 0.010, True)
        F = [((2 * half, w, T), (0, w / 2), 0), ((2 * half, w, T), (0, 1.2 - w / 2), 0), ((w, 1.2 - 2 * w - 0.006, T), (-half + w / 2, 0.6), 0), ((w, 1.2 - 2 * w - 0.006, T), (half - w / 2, 0.6), 0)]
        dl = math.hypot(2 * half - 2 * w, 1.2 - 2 * w); da = math.atan2(1.2 - 2 * w, 2 * half - 2 * w)
        for j, (sz, (a, y), _) in enumerate(F):
            f = lambda hi: board(Z(*sz), P(a, y, zp + T / 2), hi, face=face, jitter=0.0008)
            pts = [P(a + (sz[0] / 2 - 0.03) * sx * (1 if sz[0] > sz[1] else 0.55), y + (sz[1] / 2 - 0.03) * sy * (0.6 if sz[0] > sz[1] else 1), S - 0.0003) for sx in (-1, 1) for sy in (-1, 1)]
            emit(f'caja_marco_{face}{j}', 'caja', 'madera_vieja', [(f(True), 'madera_vieja'), (nails(pts, face), 'oxido')], strip(f(False), outer(face)), 0.004, True)
        f = lambda hi: board(Z(dl - 0.10, w * 0.85, T * 0.8), P(0, 0.6, zp + T * 0.4), hi, roll=da if face == 'z' else da, face=face)
        emit(f'caja_diag_{face}', 'caja', 'madera_vieja', f(True), strip(f(False), outer(face)), 0.004, True)
    side('z', S); side('x', S - T)
    n = 7; d = 1.2 / n
    hi = [(board((1.19, t, d - 0.006), (0, 1.2 - T - t / 2, -0.6 + d * (i + 0.5)), True, face='y', jitter=0.0015), 'madera') for i in range(n)]
    emit('caja_tapa', 'caja', 'madera', hi, strip(zf.box('p', (1.2, 0.01, 1.2), 0, 1, at=(0, 1.2 - T - 0.005, 0)), lambda c, q: q[1] > 0.5), 0.010)
    for i, x in enumerate((-0.5, 0.0, 0.5)):
        f = lambda hi: board((w, T, 1.195), (x, 1.2 - T / 2, 0), hi, face='y')
        emit(f'caja_liston{i}', 'caja', 'madera_vieja', [(f(True), 'madera_vieja'), (nails([(x + a, 1.1997, -0.51 + 0.17 * k) for k in range(7) for a in (-0.03, 0.03)], 'y'), 'oxido')], strip(f(False), outer('y')), 0.004)
crate()


def military():
    X, H, Z, T, t = 0.6, 1.1, 0.55, 0.020, 0.02
    y0 = 0.075; lid = 0.86
    zp, xp = Z - T, X - T
    # frente
    n = 6; d = (H - 0.018 - y0) / n
    rowsY = [y0 + d * (i + 0.5) for i in range(n)]
    def label(s, size, x, y):
        o = text(s, size, 0.0009, (0, 0, 0), 1)
        return zf.place(o, (x, y, zp + 0.0032), zf.ry(math.pi / 2) @ zf.ry(math.pi))
    front = [(board((2 * X - 0.02, d - 0.004, t), (0, y, zp - t / 2), True, face='z', jitter=0.0012), 'oliva') for y in rowsY]
    front += [(label('5,56 mm', 0.095, -0.255, 0.62), 'plantilla'), (label('1680 UDS', 0.052, -0.255, 0.52), 'plantilla'), (label('LOTE 14-B', 0.05, 0.255, 0.62), 'plantilla'), (label('ZF', 0.11, 0.255, 0.44), 'plantilla'), (label('MANTENER SECO', 0.034, -0.255, 0.30), 'plantilla')]
    emit('mil_frente', 'caja_mil', 'oliva', front, strip(zf.box('p', (2 * X, H - 0.018 - y0, 0.01), 0, 1, at=(0, (H - 0.018 + y0) / 2, zp - 0.005)), lambda c, q: q[2] > 0.5), 0.010, True)
    for j, (sz, at) in enumerate([((0.085, H - y0, T), (-X + 0.0425, (H + y0) / 2)), ((0.085, H - y0, T), (X - 0.0425, (H + y0) / 2)), ((0.085, H - y0, T), (0, (H + y0) / 2))]):
        f = lambda hi: board(sz, (*at, Z - T / 2), hi, face='z')
        emit(f'mil_mont{j}', 'caja_mil', 'oliva', f(True), strip(f(False), outer('z')), 0.004, True)
    for j, (x, L) in enumerate([(-0.28, 0.47), (0.28, 0.47)]):    # refuerzo de la tapa, partido por los montantes
        f = lambda hi: board((L - 0.01, 0.055, T * 0.8), (x, lid + 0.045, zp + T * 0.4), hi, face='z')
        emit(f'mil_tapa{j}', 'caja_mil', 'oliva', f(True), strip(f(False), outer('z')), 0.004, True)
        def latch(hi):
            a = [bevel(box(x, lid + 0.045, Z - 0.0022, 0.050, 0.050, 0.0035), hi, 0.0012), bevel(box(x, lid - 0.045, zp + 0.002, 0.050, 0.060, 0.004), hi, 0.0012), bevel(box(x, lid - 0.005, Z - 0.004, 0.026, 0.11, 0.0055), hi, 0.0018)]
            if hi:
                a += [cyl(x, lid - 0.045, zp + 0.012, 0.009, 0.05, 'x', 16)] + [cyl(x + sx * 0.019, lid + 0.045 + sy * 0.017, Z, 0.004, 0.003, 'z', 10) for sx in (-1, 1) for sy in (-1, 1)]
            return zf.join(a, 'cierre')
        emit(f'mil_cierre{j}', 'caja_mil', 'hierro', latch(True), strip(latch(False), outer('z')), 0.006, True, 1.6)
    # costado con asa de cuerda
    side = [(board((t, d - 0.004, 2 * zp - 0.01), (xp - t / 2, y, 0), True, face='x', jitter=0.0012), 'oliva') for y in rowsY]
    emit('mil_costado', 'caja_mil', 'oliva', side, strip(zf.box('p', (0.01, H - 0.018 - y0, 2 * zp), 0, 1, at=(xp - 0.005, (H - 0.018 + y0) / 2, 0)), lambda c, q: q[0] > 0.5), 0.010, True)
    for j, (sz, at) in enumerate([((T, H - y0, 0.085), ((H + y0) / 2, -zp + 0.0425)), ((T, H - y0, 0.085), ((H + y0) / 2, zp - 0.0425)), ((T * 0.9, 0.095, 2 * zp - 0.18), (0.66, 0))]):
        f = lambda hi: board(sz, (X - sz[0] / 2 - (0.002 if j == 2 else 0), *at), hi, face='x')
        emit(f'mil_lado{j}', 'caja_mil', 'oliva', f(True), strip(f(False), outer('x')), 0.004, True)
    a = np.linspace(-1, 1, 15)
    rope = lambda hi: bar([(X - 0.004 + 0.004 * (1 - u * u), 0.63 - 0.15 * (1 - u * u) ** 0.7, u * 0.17) for u in (a if hi else a[::2])], hi, 0.011)
    emit('mil_asa', 'caja_mil', 'cuerda', rope(True), rope(False), 0.006, True, 0.8)
    # tapa y patines
    n = 6; d2 = 2 * Z / n
    emit('mil_tapa', 'caja_mil', 'oliva', [(board((2 * X - 0.004, t, d2 - 0.004), (0, H - 0.018 - t / 2, -Z + d2 * (i + 0.5)), True, face='y', jitter=0.001), 'oliva') for i in range(n)],
         strip(zf.box('p', (2 * X, 0.01, 2 * Z), 0, 1, at=(0, H - 0.018 - 0.005, 0)), lambda c, q: q[1] > 0.5), 0.010)
    for i, x in enumerate((-0.42, 0.42)):
        f = lambda hi: board((0.10, 0.018, 2 * Z - 0.004), (x, H - 0.009, 0), hi, face='y')
        emit(f'mil_liston{i}', 'caja_mil', 'oliva', f(True), strip(f(False), outer('y')), 0.004)
        g = lambda hi: board((0.10, y0, 2 * Z - 0.02), (x, y0 / 2, 0), hi, face='y')
        emit(f'mil_patin{i}', 'caja_mil', 'madera_vieja', g(True), strip(g(False), lambda c, q: abs(q[1]) < 0.5), 0.004, density=0.6)
    # cantoneras de chapa con remaches
    for j, (sx, y) in enumerate([(s, y) for s in (-1, 1) for y in (0.135, H - 0.075)]):
        def corner(hi):
            e = 0.0016
            a = [bevel(box(sx * (X - 0.035), y, Z + e / 2 - 0.0002, 0.072, 0.12, e * 1.4), hi, 0.0005), bevel(box(sx * (X + e / 2 - 0.0002), y, Z - 0.035, e * 1.4, 0.12, 0.072), hi, 0.0005)]
            if hi:
                a += [cyl(sx * (X - 0.035 + q * 0.018), y + r * 0.04, Z + e, 0.0055, 0.003, 'z', 12) for q in (-1, 1) for r in (-1, 1)]
                a += [cyl(sx * (X + e), y + r * 0.04, Z - 0.035 + q * 0.018, 0.0055, 0.003, 'x', 12) for q in (-1, 1) for r in (-1, 1)]
            return zf.join(a, 'cantonera')
        emit(f'mil_cantonera{j}', 'caja_mil', 'hierro', corner(True), strip(corner(False), lambda c, q: q[2] > 0.5 or q[0] * sx > 0.5), 0.004, True, 1.4)
military()


# ================================================================ sacos terreros
def bag(L, H, W, at, seed, hi, flat=0.0):
    nu, nv = (72, 56) if hi else (6, 8)
    g = np.random.default_rng(seed); se = lambda c, e: np.sign(c) * np.abs(c) ** e
    v = []
    for i in range(1, nu):
        a = -math.pi / 2 + math.pi * i / nu
        for j in range(nv):
            b = math.tau * j / nv + (0 if hi else math.pi / nv)
            v.append((L / 2 * se(math.sin(a), 0.42), H / 2 * se(math.cos(a), 0.42) * se(math.sin(b), 0.62), W / 2 * se(math.cos(a), 0.36) * se(math.cos(b), 0.55)))
    v = np.array(v + [(-L / 2, 0, 0), (L / 2, 0, 0)]); m = (nu - 1) * nv
    f = [(i * nv + j, i * nv + (j + 1) % nv, (i + 1) * nv + (j + 1) % nv, (i + 1) * nv + j) for i in range(nu - 2) for j in range(nv)]
    f += [(m, (j + 1) % nv, j) for j in range(nv)] + [(m + 1, m - nv + j, m - nv + (j + 1) % nv) for j in range(nv)]
    big = noise(v * (1, 1, 1), np.random.default_rng(seed + 5), 7, 16, 10)
    p = v * (1 + 0.035 * big[:, None])
    loc = np.stack([v[:, 0], np.arctan2(v[:, 1], v[:, 2]) * 0.12, v[:, 2], np.full(len(v), g.random())], 1)
    if hi:
        u = np.abs(v[:, 0]) / (L / 2)
        fold = noise(np.stack([v[:, 0] * 0.35, v[:, 1], v[:, 2]], 1), g, 45, 110, 14)
        out = v / (np.linalg.norm(v, axis=1)[:, None] + 1e-9)
        p += out * (fold * (0.0016 + 0.0065 * sm(0.45, 0.98, u)) + 0.0012 * noise(v, g, 60, 160, 10))[:, None]
        p[:, 1] -= 0.006 * sm(0.0055, 0.0, np.abs(v[:, 2] - W * 0.16)) * (v[:, 1] > 0)      # costura
    p = p @ zf.ry((g.random() - 0.5) * 0.05).T @ zf.rx((g.random() - 0.5) * 0.10).T
    o = zf.mesh_object('saco', p + at, f); zf.recalc(o); zf.shade_smooth(o)
    return attr(o, 'veta', loc) if hi else o


bags = []
for r in range(5):
    xs = [(-0.5, 0.5), (0.0, 0.5), (0.5, 0.5)] if r % 2 == 0 else [(-0.625, 0.25), (-0.25, 0.5), (0.25, 0.5), (0.625, 0.25)]
    bags += [(x, r, L) for x, L in xs]
for i, (x, r, L) in enumerate(bags):
    f = lambda hi: bag(L + 0.018, 0.222, 0.315, (x, 0.2 * r + 0.1 - (0.006 if r == 4 else 0), 0.149), 100 + i, hi)
    emit(f'saco{i}', 'sacos', 'yute', f(True), strip(f(False), lambda c, q: c[1] > 0.02 and not (c[2] < 0.05 and q[2] < -0.3 and c[1] < 0.9)), 0.016, True)


# ================================================================ escombros
def chunk(name, size, seed, rebar=None):
    g = np.random.default_rng(seed)
    p = (g.random((26, 3)) - 0.5) * size
    import bmesh
    bm = bmesh.new()
    for q in zf.B(p):
        bm.verts.new(q)
    r = bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    zf.recalc(o); zf.voxel(o, max(size) / 42)
    p = zf.coords(o); n = zf.normals(o); s = max(size)
    d = 0.028 * noise(p, g, 9 / s, 24 / s) + 0.012 * np.abs(noise(p, g, 40 / s, 110 / s))
    zf.set_coords(o, p - n * (d * s * 0.8)[:, None])
    attr(o, 'roto', np.stack([np.ones(len(p)), d, d, np.ones(len(p))], 1))
    lo = low_of(o, 84, closed=True)     # rueda: se ve por todas partes
    hi, lo = emit(name, name, 'roto', o, lo, 0.05 * s + 0.004, density=0.9)
    if rebar:
        emit(name + '_barra', name, 'oxido', bar(rebar, True, 0.006), bar(rebar, False, 0.006), 0.004)
    return hi, lo


chunks = [chunk('escombro1', (0.42, 0.17, 0.32), 1, [(0.10, 0.0, 0.05), (0.24, 0.02, 0.07), (0.33, 0.07, 0.06), (0.38, 0.13, 0.04)]), chunk('escombro2', (0.30, 0.20, 0.24), 2), chunk('escombro3', (0.22, 0.13, 0.17), 5), chunk('escombro4', (0.15, 0.11, 0.13), 9)]


# montón: los trozos se dejan caer junto a una pared con el simulador de sólidos rígidos
def pile(seed, count):
    s = bpy.context.scene
    bpy.ops.rigidbody.world_add() if not s.rigidbody_world else None
    s.rigidbody_world.collection = s.rigidbody_world.collection or bpy.data.collections.new('fisica')
    col = s.rigidbody_world.collection
    s.rigidbody_world.point_cache.frame_end = 200
    def add(o, kind, shape):
        zf.activate(o); bpy.ops.rigidbody.object_add(type=kind); o.rigid_body.collision_shape = shape; o.rigid_body.friction = 0.9; o.rigid_body.restitution = 0.0
        o.rigid_body.use_margin = True; o.rigid_body.collision_margin = 0.002
    g = np.random.default_rng(seed); st = [box(0, -0.05, 0, 6, 0.1, 6), box(0, 1, -0.05, 6, 2, 0.1)]
    for o in st:
        add(o, 'PASSIVE', 'BOX')
    live = []
    for i in range(count):
        k = [0, 1, 2, 2, 3, 3, 1, 3, 2, 3][i % 10]; src = chunks[k][1]
        o = src.copy(); o.data = src.data.copy(); s.collection.objects.link(o)
        zf.place(o, (-src['ox'], 0, 0))
        o.location = zf.B(np.array([[g.normal(0, 0.30), 0.25 + 0.16 * i, 0.12 + abs(g.normal(0, 0.12))]]))[0]
        o.rotation_euler = g.random(3) * (0.6, 0.6, 6.28)
        add(o, 'ACTIVE', 'CONVEX_HULL'); live.append((o, k))
    for f in range(1, 201):
        s.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get(); out = []
    for o, k in live:
        m = np.array(o.evaluated_get(dg).matrix_world)
        out.append((k + 1, *m[:3].ravel().tolist()))
    s.frame_set(1)
    for o in st + [o for o, _ in live]:
        bpy.data.objects.remove(o)
    y = [r[12] for r in out]; print('MONTON', count, 'altura', round(max(y), 2), 'ancho', round(max(r[4] for r in out) - min(r[4] for r in out), 2), flush=True)
    return out


import json
bpy.context.scene['montones'] = json.dumps({'monton1': pile(4, 27), 'monton2': pile(11, 20)})
for g in GROUPS:
    print(f'PROPS {g}: alta {sum(p[1] for p in PARTS if p[0]==g)}, juego {sum(p[2] for p in PARTS if p[0]==g)}')
zf.save(os.path.join(zf.ROOT, 'art', 'build', 'props.blend'))
print(f'FIN {time.time()-T0:.0f} s')
