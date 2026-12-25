"""Cabeza, pasamontañas, casco de corte alto con montura para visión nocturna y auriculares.

Espacio de la cabeza: origen en la articulación, ojos en y = 0,104, barbilla en -0,01, coronilla en 0,215, nariz hacia +Z.
"""
import math

import bpy
import numpy as np
import zf
from gear import add, binding, both, crumple, g, slab, step_up

S = zf.smoothstep

def ball(c, r, rot=None, seg=28):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=1)
    o = bpy.context.object
    p = zf.coords(o) * np.array(r)
    if rot is not None:
        p = p @ np.asarray(rot).T
    zf.set_coords(o, p + np.array(c))
    return o


class Field:
    """Campo de distancia en una rejilla: uniones y restas suaves, como modelar con arcilla."""

    def __init__(self, lo, hi, vox):
        self.v = vox
        self.lo = np.array(lo, float)
        n = np.ceil((np.array(hi) - self.lo) / vox).astype(int) + 1
        self.ax = [self.lo[i] + np.arange(n[i]) * vox for i in range(3)]
        self.d = np.full(n, 1.0, np.float32)

    def _apply(self, fn, c, reach, k, cut):
        sl = []
        for i in range(3):
            a, b = np.searchsorted(self.ax[i], [c[i][0] - reach, c[i][1] + reach])
            sl.append(slice(a, b))
        X, Y, Z = np.meshgrid(*[self.ax[i][sl[i]].astype(np.float32) for i in range(3)], indexing='ij', sparse=True)
        e = fn(X, Y, Z)
        d = self.d[tuple(sl)]
        if cut:
            e = -e
            h = np.clip(0.5 - 0.5 * (d - e) / k, 0, 1)
            self.d[tuple(sl)] = d + (e - d) * h + k * h * (1 - h)
        else:
            h = np.clip(0.5 + 0.5 * (d - e) / k, 0, 1)
            self.d[tuple(sl)] = d + (e - d) * h - k * h * (1 - h)

    def ell(self, c, r, k=0.004, cut=False, mirror=True, rot=None):
        for q in ((1, -1) if mirror and abs(c[0]) > 1e-9 else (1,)):
            cc = np.array(c, float) * (q, 1, 1)
            R = None if rot is None else (np.diag([q, 1, 1]) @ np.asarray(rot) @ np.diag([q, 1, 1])).T
            def fn(X, Y, Z):
                P = [X - cc[0], Y - cc[1], Z - cc[2]]
                if R is not None:
                    P = [R[i, 0] * P[0] + R[i, 1] * P[1] + R[i, 2] * P[2] for i in range(3)]
                k0 = np.sqrt(sum((P[i] / r[i]) ** 2 for i in range(3)))
                k1 = np.sqrt(sum((P[i] / r[i] ** 2) ** 2 for i in range(3))) + 1e-6
                return k0 * (k0 - 1) / k1
            m = max(r)
            self._apply(fn, [(x - m, x + m) for x in cc], k * 1.5 + 0.004, k, cut)

    def cap(self, a, b, ra, rb, k=0.004, cut=False, mirror=True):
        for q in ((1, -1) if mirror and (abs(a[0]) > 1e-9 or abs(b[0]) > 1e-9) else (1,)):
            A, B = np.array(a, float) * (q, 1, 1), np.array(b, float) * (q, 1, 1)
            D = B - A; L = D @ D
            def fn(X, Y, Z):
                t = np.clip(((X - A[0]) * D[0] + (Y - A[1]) * D[1] + (Z - A[2]) * D[2]) / L, 0, 1)
                return np.sqrt((X - A[0] - t * D[0]) ** 2 + (Y - A[1] - t * D[1]) ** 2 + (Z - A[2] - t * D[2]) ** 2) - (ra + (rb - ra) * t)
            m = max(ra, rb)
            self._apply(fn, [(min(A[i], B[i]) - m, max(A[i], B[i]) + m) for i in range(3)], k * 1.5 + 0.004, k, cut)

    def mesh(self, name):
        import openvdb
        grid = openvdb.FloatGrid(background=1.0)
        grid.copyFromArray(self.d.astype(np.float32))
        pts, quads = grid.convertToQuads(isovalue=0.0)
        o = zf.mesh_object(name, np.asarray(pts, float) * self.v + self.lo, [tuple(int(i) for i in q) for q in quads])
        zf.recalc(o)
        m = o.modifiers.new('Smooth', 'SMOOTH'); m.factor = 0.5; m.iterations = 2
        zf.apply_mods(o); zf.shade_smooth(o)
        return o


EYE = np.array([0.0315, 0.1035, 0.0610])


def sculpt(name, vox, full=True):
    """Cráneo, músculos y rasgos; `full` añade cuencas abiertas, labios y orejas."""
    f = Field((-0.092, -0.128, -0.118), (0.092, 0.226, 0.116), vox)
    f.ell((0, 0.133, -0.012), (0.0735, 0.0850, 0.0975), 0.001)
    f.ell((0, 0.098, 0.004), (0.0675, 0.0820, 0.0800), 0.020)
    f.ell((0, 0.055, 0.020), (0.0530, 0.0640, 0.0575), 0.024)
    f.cap((0.0510, 0.034, -0.006), (0.0190, -0.001, 0.0520), 0.0115, 0.0110, 0.022)      # mandíbula
    f.ell((0, 0.0020, 0.0635), (0.0185, 0.0135, 0.0135), 0.014)                          # mentón
    f.ell((0.0430, 0.0420, 0.0220), (0.0150, 0.0270, 0.0240), 0.020)                      # masetero
    f.ell((0, 0.0400, 0.0600), (0.0300, 0.0230, 0.0180), 0.020)                          # arco dental
    f.cap((0.0350, 0.0800, 0.0560), (0.0610, 0.0840, 0.0190), 0.0110, 0.0080, 0.020)      # pómulo
    f.cap((0.0080, 0.1205, 0.0730), (0.0440, 0.1215, 0.0510), 0.0075, 0.0070, 0.014)      # arco de la ceja
    f.ell((0.0500, 0.0540, 0.0660), (0.0130, 0.0200, 0.0110), 0.026, cut=True)            # hueco de la mejilla
    f.ell((0.0320, 0.1010, 0.0860), (0.0150, 0.0095, 0.0150), 0.013, cut=True)            # cuenca
    f.cap((0, 0.1130, 0.0730), (0, 0.0780, 0.0900), 0.0058, 0.0068, 0.011)               # dorso de la nariz
    f.ell((0, 0.0735, 0.0925), (0.0088, 0.0080, 0.0095), 0.008)
    f.ell((0.0112, 0.0700, 0.0850), (0.0060, 0.0062, 0.0085), 0.0055)                    # aletas
    f.cap((0, 0.0665, 0.0940), (0, 0.0610, 0.0800), 0.0032, 0.0038, 0.005)
    # cuello
    f.cap((0, 0.030, -0.018), (0, -0.140, -0.026), 0.0500, 0.0590, 0.018)
    f.cap((0.0500, 0.0420, -0.0220), (0.0130, -0.1080, 0.0230), 0.0085, 0.0070, 0.014)    # esternocleidomastoideo
    f.ell((0, -0.0480, 0.0255), (0.0090, 0.0110, 0.0080), 0.010)                          # nuez
    if full:
        f.ell(EYE, (0.0142, 0.0142, 0.0142), 0.0035)                                     # párpados
        f.cap((0.0185, 0.0890, 0.0670), (0.0440, 0.0905, 0.0580), 0.0022, 0.0018, 0.008)
        f.ell(EYE + (0, 0.0002, 0.010), (0.0128, 0.0047, 0.0200), 0.0012, cut=True)      # abertura del ojo
        f.cap((0.0052, 0.0650, 0.0865), (0.0062, 0.0720, 0.0830), 0.0026, 0.0022, 0.002, cut=True)  # narinas
        # labios
        f.cap((0.0035, 0.0408, 0.0780), (0.0235, 0.0366, 0.0660), 0.0036, 0.0016, 0.006)
        f.cap((0, 0.0308, 0.0772), (0.0215, 0.0338, 0.0670), 0.0044, 0.0020, 0.006)
        f.cap((-0.012, 0.0195, 0.0790), (0.012, 0.0195, 0.0790), 0.0030, 0.0030, 0.008, cut=True, mirror=False)
        # oreja
        r = zf.ry(0.36) @ zf.rx(-0.16)
        f.ell((0.0735, 0.0925, -0.0135), (0.0050, 0.0240, 0.0165), 0.0045, rot=r)
        f.ell((0.0715, 0.0660, -0.0060), (0.0045, 0.0090, 0.0070), 0.0045, rot=r)
        f.ell((0.0792, 0.0950, -0.0130), (0.0042, 0.0172, 0.0108), 0.0030, cut=True, rot=r)
        f.ell((0.0752, 0.0920, -0.0145), (0.0030, 0.0120, 0.0040), 0.0040, rot=r)
        f.ell((0.0770, 0.0830, -0.0030), (0.0060, 0.0075, 0.0050), 0.0025, cut=True, rot=r)
        f.ell((0.0705, 0.0840, 0.0045), (0.0040, 0.0060, 0.0035), 0.0030)
    return f.mesh(name)


def face_detail(p, n, full=True):
    """Relieve fino (m) por posición: cuencas, párpados, nariz, labios, arrugas de expresión, poros."""
    x, y, z = p.T
    ax = np.abs(x)
    fr = S(0.020, 0.045, z)
    d = np.zeros(len(p))
    d -= 0.0007 * g(y - 0.0880 - 0.20 * (0.030 - ax), 0.0014) * g(ax - 0.027, 0.012) * fr
    d -= 0.0014 * g(ax - (0.0165 + 0.50 * np.clip(0.070 - y, 0, 0.04)), 0.0032) * S(0.036, 0.046, y) * S(0.076, 0.066, y) * fr   # surco nasogeniano
    d -= 0.0009 * g(ax, 0.0024) * g(y - 0.0535, 0.0060) * fr                                            # filtrum
    d -= 0.0009 * g(np.hypot(ax - 0.0315, (y - 0.1035) * 1.25) - 0.0128, 0.0011) * S(0.106, 0.110, y) * fr   # pliegue del párpado
    d -= 0.0021 * g(y - 0.0360 + 0.0012 * (ax / 0.025) ** 2 - 0.0006 * np.cos(ax * 420), 0.00095) * S(0.0275, 0.0235, ax) * fr       # línea de la boca
    for yy, a in ((0.1430, 0.00050), (0.1515, 0.00060), (0.1600, 0.00045)):
        d -= a * g(y - yy - 0.0016 * np.sin(x * 95 + yy * 900), 0.0009) * S(0.050, 0.030, ax) * fr       # frente
    d -= 0.0007 * g(ax - 0.0062 - 0.05 * (y - 0.121), 0.0010) * S(0.112, 0.117, y) * S(0.135, 0.128, y) * fr
    for i, q in enumerate((-0.0050, 0.0, 0.0050)):
        d -= 0.0005 * g(y - 0.1035 - q - (ax - 0.050) * (0.35 * (i - 1) * 1.3), 0.0008) * S(0.049, 0.052, ax) * S(0.064, 0.058, ax) * fr  # patas de gallo
    # labios: arruguitas verticales
    d += 0.00016 * np.sin(x * 3800) * g(y - 0.0360, 0.0060) * S(0.018, 0.012, ax) * fr
    return d if full else d * 0.35


def zones(p):
    """Color de la piel por zonas: labios, mejillas y nariz más rojas, barba de tres días, pelo rapado, cejas."""
    x, y, z = p.T
    ax = np.abs(x)
    rng = np.random.default_rng(9)
    n1 = sum(np.sin(p @ (rng.normal(size=3) * rng.uniform(30, 130)) + rng.uniform(0, 6)) for _ in range(10)) / 3.2
    grain = rng.random(len(p))
    fr = S(0.0, 0.03, z)
    c = np.tile(np.array([0.80, 0.80, 0.80]), (len(p), 1)) * (1 + 0.05 * n1)[:, None]
    red = 0.55 * g(ax - 0.040, 0.020) * g(y - 0.072, 0.018) * fr + 0.6 * g(ax, 0.014) * g(y - 0.072, 0.010) * fr + 0.5 * S(0.068, 0.074, ax)
    c *= 1 + red[:, None] * np.array([0.05, -0.13, -0.12])
    lip = S(1.12, 0.88, np.hypot(ax / 0.0255, (y - 0.0358 + 0.0010 * (ax / 0.025) ** 2) / np.where(y > 0.0358, 0.0068, 0.0082))) * S(0.058, 0.064, z)
    c *= 1 + lip[:, None] * np.array([-0.08, -0.24, -0.18])
    beard = np.clip(S(0.062, 0.040, y - 0.30 * np.clip(ax - 0.022, 0, 1)) * S(-0.045, -0.015, y) * S(-0.010, 0.012, z) + S(0.0245, 0.020, ax) * S(0.0480, 0.0505, y) * S(0.062, 0.058, y) * fr, 0, 1) * (1 - lip)
    # nacimiento del pelo: frente, entradas, patilla y nuca en un solo contorno
    line = np.interp(z, [-0.11, -0.055, -0.030, -0.012, 0.004, 0.020, 0.030, 0.045, 0.070, 0.10], [0.030, 0.034, 0.055, 0.070, 0.074, 0.100, 0.135, 0.158, 0.166, 0.166])
    hair = S(-0.004, 0.005, y - line + 0.0015 * n1) * (1 - S(0.0715, 0.0735, ax) * S(0.030, 0.026, np.hypot((z + 0.0135) * 1.35, y - 0.0900)))
    c *= 1 - (hair * (0.62 + 0.22 * grain))[:, None] * np.array([1.0, 1.02, 1.04])
    beard = beard * (1 - hair)
    c *= 1 - (beard * (0.26 + 0.22 * grain))[:, None] * np.array([1.0, 0.94, 0.86])
    brow = g(y - 0.1215 - 0.10 * (ax - 0.030) + 20.0 * np.clip(ax - 0.038, 0, 1) ** 2, 0.0032) * S(0.010, 0.016, ax) * S(0.054, 0.046, ax) * fr
    c *= 1 - (np.clip(brow, 0, 1) * (0.60 + 0.25 * grain))[:, None]
    socket = g(ax - 0.0315, 0.014) * g(y - 0.1000, 0.0095) * fr
    c *= 1 - socket[:, None] * np.array([0.10, 0.17, 0.13])
    return np.clip(c, 0.03, 1)


class Dome:
    """Casquete elipsoidal. u = arco horizontal desde el frente, v = arco desde el ecuador."""

    def __init__(self, at, r):
        self.o, self.r = np.asarray(at, float), np.asarray(r, float)

    def __call__(self, u, v, w):
        R = self.r[0]
        el = np.asarray(v) / R
        a = np.asarray(u) / (R * 1.08)
        d = np.stack([np.sin(a) * np.cos(el), np.sin(el), np.cos(a) * np.cos(el)], -1)
        p = d * self.r
        n = d / self.r; n /= np.linalg.norm(n, axis=-1, keepdims=True)
        return self.o + p + n * np.asarray(w)[..., None]


def build(G, H, low_of):
    POLY, POLYG, RUB, STEEL = (0.066, 0.066, 0.068), (0.115, 0.116, 0.118), (0.05, 0.05, 0.051), (0.40, 0.40, 0.41)

    def put(o):
        zf.set_coords(o, zf.coords(o) + H)
        return o

    def piece(name, hi, tris, mat, col, w, group):
        lo = low_of(hi, name + '.low', tris)
        q = add(name, put(hi), put(lo), mat, col, w, unwrap=True); q['group'] = group
        return q

    # ------------------------------------------------------------ cara
    f = sculpt('cara.hi', 0.0011)
    p, n = zf.coords(f), zf.normals(f)
    zf.set_coords(f, p + n * face_detail(p, n)[:, None])
    c = zones(zf.coords(f))
    a = f.data.color_attributes.new('zona', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.column_stack([c, np.ones(len(c))]).ravel())
    piece('cara', f, 2600, 'skin', 1.0, 'headneck', 'cara')
    eyes = zf.join([ball(EYE * (k, 1, 1), (0.0128,) * 3, seg=48) for k in (1, -1)], 'ojos.hi')
    q = zf.coords(eyes)
    ang = np.hypot(np.abs(q[:, 0]) - 0.0308, q[:, 1] - 0.1030)
    front = q[:, 2] > EYE[2]
    ir = S(0.0060, 0.0056, ang) * front; pu = S(0.0024, 0.0020, ang) * front
    th = np.arctan2(q[:, 1] - 0.1035, np.abs(q[:, 0]) - 0.0310)
    white = np.array([0.62, 0.58, 0.54]) * (1 - 0.25 * S(0.006, 0.012, ang))[:, None]
    iris = np.array([0.10, 0.075, 0.045]) * (0.8 + 0.5 * np.abs(np.sin(th * 19)) * S(0.002, 0.005, ang))[:, None] * (1 - 0.6 * S(0.0050, 0.0058, ang))[:, None]
    c = white * (1 - ir)[:, None] + iris * ir[:, None]
    c = c * (1 - pu)[:, None] + 0.008 * pu[:, None]
    a = eyes.data.color_attributes.new('zona', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.column_stack([c, np.ones(len(c))]).ravel())
    piece('ojos', eyes, 480, 'eye', 1.0, 'head', 'ojos')

    # ------------------------------------------------------------ pasamontañas
    b = sculpt('pasamontanas.hi', 0.0018, full=False)
    p, n = zf.coords(b), zf.normals(b)
    d = 0.0036 + face_detail(p, n, False)
    x, y, z = p.T
    ax = np.abs(x)
    d += 0.0030 * g(y - 0.036, 0.016) * g(ax, 0.030) * S(0.02, 0.05, z)
    d += 0.0011 * np.sin(y * 210 + 1.8 * np.sin(np.arctan2(x, z) * 2)) * S(0.0, -0.03, y)                 # pliegues del cuello
    d += 0.0009 * np.sin(y * 330 + 9 * np.sin(x * 40)) * S(0.055, 0.02, y) * S(0.02, 0.05, z)
    d += 0.0012 * g(np.abs(y - 0.1055) - 0.0205 * np.sqrt(np.clip(1 - (ax / 0.066) ** 4, 0, 1)), 0.0022) * S(0.0, 0.03, z)   # dobladillo del ojo
    zf.set_coords(b, p + n * d[:, None])
    q = zf.coords(b)
    zf.delete_where(b, (np.abs(q[:, 1] - 0.1055) < 0.0205 * np.sqrt(np.clip(1 - (np.abs(q[:, 0]) / 0.066) ** 4, 0, 1))) & (q[:, 2] > 0.004))
    import bmesh
    bm = bmesh.new(); bm.from_mesh(b.data)
    for v in bm.verts:   # dobladillo limpio: los vértices del borde van a la curva
        if v.is_boundary:
            q = zf.G(np.array([v.co[:]]))[0]
            if q[1] > 0.05:
                t = math.atan2((q[1] - 0.1055) / 0.0205, q[0] / 0.066)
                c_, s_ = abs(math.cos(t)), math.sin(t)
                ex = 0.066 * math.copysign(math.sqrt(c_), math.cos(t))
                q[1] = 0.1055 + 0.0205 * math.sqrt(max(0, 1 - (abs(ex) / 0.066) ** 4)) * math.copysign(1, s_)
                q[0] = ex
                v.co = zf.B(np.array([q]))[0]
    bm.to_mesh(b.data); bm.free()
    piece('pasamontanas', b, 1900, 'cloth2', 1.0, 'headneck', 'pasamontanas')

    # ------------------------------------------------------------ casco de corte alto
    D = Dome(H + np.array([0, 0.128, -0.006]), (0.1005, 0.1080, 0.1245))
    hv, hu = [], []
    nu, nv = 200, 64
    rim = lambda a: 0.1 * (-0.02 + 0.0) + np.interp(np.abs(np.arctan2(np.sin(a), np.cos(a))), [0, 0.75, 1.15, 1.75, 2.2, 2.6, math.pi], [0.010, 0.008, 0.022, 0.026, 0.002, -0.030, -0.034])
    shell = []
    for tag, (NU, NV) in (('hi', (240, 80)), ('low', (28, 8))):
        A = np.linspace(0, math.tau, NU, endpoint=False)
        V, F = [], []
        R = 0.1005
        rows = np.linspace(0, 1, NV)
        for s in rows:
            v0 = rim(A)
            v = v0 + (R * math.pi / 2 - 0.0005 - v0) * s
            w = np.zeros(NU)
            if tag == 'hi':
                edge = (v - v0)
                w += 0.0012 * g(edge - 0.004, 0.003) - 0.0010 * g(edge - 0.0085, 0.0009)
                aa = np.arctan2(np.sin(A), np.cos(A))
                for c in (0.0, math.pi):   # costuras de la funda
                    dd = np.abs(np.arctan2(np.sin(A - c), np.cos(A - c))) * np.cos(v / R) * R
                    w += 0.0010 * g(np.abs(dd) - 0.031, 0.0016) - 0.0008 * g(np.abs(dd) - 0.0345, 0.0008)
                w += 0.0009 * np.sin(aa * 9 + 7 * np.sin(v * 45)) * np.sin(v * 70 + aa * 3) * S(0, 0.01, edge)
            V.append(D(A * R * 1.08, v, w))
        # canto y cara interior
        v0 = rim(A)
        V.append(D(A * R * 1.08, v0 - 0.001, np.full(NU, -0.006))); V.append(D(A * R * 1.08, v0 + 0.020, np.full(NU, -0.009)))
        VV = np.concatenate(V)
        for j in range(NV - 1):
            F += [(j * NU + i, j * NU + (i + 1) % NU, (j + 1) * NU + (i + 1) % NU, (j + 1) * NU + i) for i in range(NU)]
        F.append(tuple((NV - 1) * NU + i for i in range(NU)))
        F += [(i, NV * NU + i, NV * NU + (i + 1) % NU, (i + 1) % NU) for i in range(NU)]
        F += [(NV * NU + i, (NV + 1) * NU + i, (NV + 1) * NU + (i + 1) % NU, NV * NU + (i + 1) % NU) for i in range(NU)]
        o = zf.mesh_object('casco.' + tag, VV, F)
        if (zf.normals(o)[: NU * (NV // 2)] * (VV[: NU * (NV // 2)] - D.o)).sum() < 0:
            o.data.flip_normals()
        shell.append(o)
    add('casco', shell[0], shell[1], 'vest', 1.0, 'head', unwrap=True)['group'] = 'casco'

    def hs(*a, group='casco', **k):
        q = slab(*a, weight='head', **k); q['group'] = group
        return q
    fine = (0.0014, 0.012)
    # montura de visión nocturna: placa atornillada, zócalo y cordón
    hs('nvg_placa', D, 0, 0.040, 0.040, 0.046, 0.0045, mat='gear', color=POLY, base=0.0004, edge=0.003, step=fine, round_corner=0.010)
    hs('nvg_zocalo', D, 0, 0.038, 0.025, 0.032, 0.0085, mat='metal', color=0.30, base=0.0040, edge=0.0025, step=fine, round_corner=0.004,
       relief=lambda u, v: -0.0060 * S(0.0080, 0.0070, np.abs(u)) * S(0.0110, 0.0100, np.abs(v)) + 0.0030 * S(0.0042, 0.0034, np.abs(u)) * (v > 0.002) * (v < 0.009))
    for i, (u, v) in enumerate(((-0.0150, 0.056), (0.0150, 0.056), (0, 0.0205))):
        hs(f'nvg_tornillo_{i}', D, u, v, 0.0062, 0.0062, 0.0014, mat='metal', color=0.55, base=0.0046, edge=0.001, step=(0.0007, 0.004), round_corner=0.003, relief=lambda u, v: -0.0009 * S(0.0016, 0.0012, np.hypot(u, v)))
    # velcro y parche
    hs('casco_velcro', D, 0, 0.108, 0.058, 0.046, 0.0014, color=0.72, edge=0.0012, base=0.0006, step=(0.0016, 0.012))
    for k in (1, -1):
        uu = (math.pi / 2) * 0.1005 * 1.08 * k
        hs(f'casco_velcro_{k}', D, uu, 0.072, 0.070, 0.034, 0.0014, color=0.72, edge=0.0012, base=0.0006, step=(0.0016, 0.012))
        hs(f'casco_parche_{k}', D, uu + 0.008 * k, 0.072, 0.040, 0.026, 0.0014, mat='accent', color=0.9, edge=0.001, base=0.0018, step=(0.0016, 0.014))
        # raíl lateral con ranuras
        hs(f'rail_{k}', D, uu - 0.002 * k, 0.040, 0.108, 0.017, 0.0070, mat='gear', color=POLY, edge=0.0028, base=0.0006, step=fine, sag=-0.004,
           relief=lambda u, v: -0.0030 * S(0.0032, 0.0024, np.abs(np.mod(u + 0.009, 0.018) - 0.009)) * S(0.0050, 0.0042, np.abs(v)) * (np.abs(u) < 0.047))
    hs('luz', D, -(math.pi / 2) * 0.108 + 0.040, 0.058, 0.030, 0.016, 0.012, mat='gear', color=POLYG, edge=0.004, base=0.004, step=fine)
    # batería trasera
    back = math.pi * 0.1005 * 1.08
    hs('bateria', D, back, 0.030, 0.078, 0.042, 0.021, color=0.92, edge=0.008, base=0.0008, step=fine, relief=both(binding(0.078, 0.042, 0.005, 0.0008), crumple(120, 0.0009), step_up('v', 0.006, 0.0020)))
    hs('bateria_velcro', D, back, 0.074, 0.050, 0.026, 0.0014, color=0.72, edge=0.0012, base=0.0006, step=(0.0016, 0.012))

    # ------------------------------------------------------------ auriculares, micrófono y barboquejo
    from gear import Flat
    for k in (1, -1):
        cx = H + np.array([0.0800 * k, 0.082, -0.014])
        rot = np.column_stack([(0, 0, -k), (0, 1, 0), (k, 0, 0)])
        fl = Flat(cx, rot)
        hs(f'copa_{k}', fl, 0, 0, 0.058, 0.076, 0.0250, mat='gear', color=(0.105, 0.103, 0.088), edge=0.010, step=fine, round_corner=0.026, bow=0.003, group='auriculares',
           relief=lambda u, v: 0.0022 * S(0.0180, 0.0165, np.abs(u)) * S(0.0260, 0.0245, np.abs(v)) - 0.0015 * g(np.abs(v) - 0.0110, 0.0009) * (np.abs(u) < 0.0150))
        hs(f'almohadilla_{k}', Flat(cx - np.array([0.0090 * k, 0, 0]), rot), 0, 0, 0.066, 0.084, 0.0125, mat='gear', color=RUB, edge=0.006, step=fine, round_corner=0.030, group='auriculares')
        hs(f'brazo_{k}', D, (math.pi / 2) * 0.1085 * k + 0.004 * k, 0.012, 0.012, 0.075, 0.0050, mat='gear', color=POLY, edge=0.002, base=0.0045, step=fine, group='auriculares')
        # correas en Y hasta la barbilla
        for j, (a, b) in enumerate((((0.086, 0.118, 0.034), (0.066, 0.040, 0.030)), ((0.088, 0.112, -0.052), (0.066, 0.040, 0.022)))):
            _strap(G, f'correa_{k}_{j}', H, [np.array(a) * (k, 1, 1), (np.array(a) + np.array(b)) / 2 * (k, 1, 1) + (0.0015 * k, 0, 0), np.array(b) * (k, 1, 1)], k, 'barboquejo')
        hs(f'hebilla_barbo_{k}', Flat(H + np.array([0.0690 * k, 0.041, 0.026]), rot), 0, 0, 0.017, 0.020, 0.0048, mat='gear', color=POLY, edge=0.002, step=(0.001, 0.008), group='barboquejo')
    chin = [np.array([0.0675 * math.cos(t), 0.040 - 0.056 * math.sin(t) ** 0.8 if math.sin(t) > 0 else 0.040, 0.026 + 0.022 * math.sin(t)]) for t in np.linspace(0, math.pi, 13)]
    nr = [np.array([math.cos(t), -math.sin(t), 0.25]) for t in np.linspace(0, math.pi, 13)]
    from gear import ribbon
    q = ribbon('barboquejo', [c + H for c in chin], nr, 0.017, 0.0022, color=0.7, weight='head', step=(0.0014, 0.016)); q['group'] = 'barboquejo'
    # micrófono
    mic = zf.resample(np.column_stack([np.arange(4), [(-0.098, 0.066, -0.004), (-0.090, 0.040, 0.050), (-0.058, 0.030, 0.092), (-0.026, 0.033, 0.104)]]), 0.12)[:, 1:]
    from soldier_tube import tube
    hi = tube(mic, 0.0021, 12); lo = tube(np.vstack([mic[::5], mic[-1:]]), 0.0021, 5)
    q = add('varilla_mic', put(hi), put(lo), 'gear', RUB, 'head', unwrap=True); q['group'] = 'auriculares'
    m = [ball((-0.022, 0.0335, 0.1050), (0.0120, 0.0062, 0.0058), seg=s) for s in (32, 8)]
    q = add('espuma_mic', put(m[0]), put(m[1]), 'gear', (0.035, 0.035, 0.036), 'head', unwrap=True); q['group'] = 'auriculares'


def _strap(G, name, H, pts, k, group):
    from gear import ribbon
    q = ribbon(name, [p + H for p in pts], [(k, 0.05, 0.1)] * 3, 0.016, 0.0020, color=0.7, weight='head', step=(0.0014, 0.020))
    q['group'] = group
