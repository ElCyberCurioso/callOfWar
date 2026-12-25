"""Piezas comunes de las armas de fuego: cada función devuelve `f(hi)` para `Gun.part`.

Las medidas salen de `Gun`, que repite las de client/src/render/weapon/bodies.ts (longParams): de ahí toma el juego los
anclajes de manos, miras, cargador y accesorios, así que la forma puede cambiar, pero no dónde se agarra ni por dónde se apunta.
"""
import math

import numpy as np
import zf
import hard as H
from hard import arc, bevel, box, cut, cyl, lathe, loft, merge, prism, rail, roll, screw, slot, sweep, text, union

PI = math.pi
SIDES = (-1, 1)


class Gun:
    """Medidas de un arma larga y registro de sus piezas."""

    def __init__(self, **k):
        self.PARTS = []
        self.HC, self.LC = zf.collection('Arma_alta'), zf.collection('Arma_juego')
        self.__dict__.update(k)
        if 'length' in k:
            self.MUZ = self.length - self.butt          # fin del cañón
            self.BUTT = -self.butt                      # cantonera
            self.HG1 = self.Z1 + (self.MUZ - self.Z1) * self.frac
            self.S = self.hs / 2

    def part(self, name, group, mat, f, bev=0.0008, low_bev=True, seg=3, angle=32, engrave=None):
        """Construye la pieza dos veces: alta con detalle, y malla de juego."""
        for hi in (True, False):
            o = f(hi)
            if o is None:
                return
            if bev:
                bevel(o, hi, bev, seg, angle, low_bev)
            if hi and engrave:
                H.engrave(o, engrave())
            o.name = o.data.name = name + ('.hi' if hi else '.low')
            for c in list(o.users_collection):
                c.objects.unlink(o)
            (self.HC if hi else self.LC).objects.link(o)
            o['part'], o['group'], o['mat'] = name, group, mat
            o.hide_render = not hi
            n = sum(len(p.vertices) - 2 for p in o.data.polygons)
            v = H.volume(o)
            if hi:
                nh, vh = n, v
        if not 0.5 < vh / v < 2:
            raise RuntimeError(f'{name}: la pieza en alta no se parece a la de juego ({vh:.2e} / {v:.2e} m3)')
        self.PARTS.append((name, group, nh, n))


def rr(w, h, r, cx=0.0, cy=0.0, n=5):
    """Rectángulo de esquinas redondas."""
    p = []
    for x, y, a in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, PI / 2), (-w / 2 + r, -h / 2 + r, PI), (w / 2 - r, -h / 2 + r, PI * 1.5)):
        p += [(cx + x + r * math.cos(q), cy + y + r * math.sin(q)) for q in np.linspace(a, a + PI / 2, n)]
    return p


def rloft(rows, n=6, axis='z'):
    """Secciones de esquinas redondas a lo largo de Z: filas (z, ancho, alto, y, radio)."""
    v, f = [], []
    k = 0
    for z, w, h, y, r in rows:
        p = rr(w, h, min(r, w / 2 - 1e-4, h / 2 - 1e-4), 0, y, n); k = len(p)
        v += [(a, b, z) if axis == 'z' else (a, z, b) for a, b in p]
    m = len(rows)
    for j in range(m - 1):
        f += [(j * k + i, j * k + (i + 1) % k, (j + 1) * k + (i + 1) % k, (j + 1) * k + i) for i in range(k)]
    f += [tuple(range(k)), tuple(range(m * k - 1, (m - 1) * k - 1, -1))]
    return H._solid('secciones', v, f)


def smooth(pts, n=5, keep=()):
    """Suaviza un contorno cerrado redondeando cada vértice salvo los de `keep`: pts=(z, y[, radio])."""
    out = []; m = len(pts)
    for i, q in enumerate(pts):
        r = q[2] if len(q) > 2 else 0
        b = np.array(q[:2], float)
        if not r or i in keep:
            out.append(tuple(b)); continue
        a, c = np.array(pts[i - 1][:2], float), np.array(pts[(i + 1) % m][:2], float)
        u, w = a - b, c - b; lu, lw = np.linalg.norm(u), np.linalg.norm(w)
        r = min(r, lu * 0.48, lw * 0.48)
        p0, p2 = b + u / lu * r, b + w / lw * r
        out += [tuple((1 - t) ** 2 * p0 + 2 * t * (1 - t) * b + t * t * p2) for t in np.linspace(0, 1, n)]
    return out


def pins(g, spec, w):
    """Pasadores a ambos lados: (z, y, radio)."""
    def f(hi):
        out = []
        for z, y, r in spec:
            for s in SIDES:
                e = [(-0.002, r), (0.0007, r), (0.0011, r * 0.82)]
                o = lathe([(a * s, b) for a, b in (e if s > 0 else e[::-1])], (s * w, y, z), 'x', 24 if hi else 8)
                if hi:
                    cut(o, [cyl(s * (w + 0.0012), y, z, r * 0.42, 0.0014, 'x', 6 if r > 0.003 else 14)])
                out.append(o)
        return merge(out)
    return f


# ================================================================ ventana de expulsión
def port_cut(x, y, z, L, h, depth=0.017):
    return box(x, y, z, depth, h, L)


def port_frame(x, y, z, L, h, deflector=True):
    def f(hi):
        o = prism([(z - L / 2 - 0.003, y - h / 2 - 0.0028), (z + L / 2 + 0.003, y - h / 2 - 0.0028), (z + L / 2 + 0.003, y + h / 2 + 0.0026), (z - L / 2 - 0.003, y + h / 2 + 0.0026)], x - 0.002, x + 0.0013)
        cut(o, [box(x, y, z, 0.02, h, L)])
        if not deflector:
            return o
        d = prism([(z - L / 2 - 0.0165, y - h / 2 + 0.002), (z - L / 2 - 0.0035, y - h / 2 - 0.001), (z - L / 2 - 0.0035, y + h / 2 + 0.0015), (z - L / 2 - 0.0095, y + h / 2 + 0.0005)], x - 0.002, x + 0.0070)
        cut(d, [box(x + 0.0103, y, z - L / 2 - 0.0005, 0.012, 0.04, 0.012, zf.ry(0.7))])
        return merge([o, d])
    return f


def carrier(x, y, z, L, r):
    """Portacierre visto por la ventana: barra pulida con planos, estrías y uña extractora."""
    def f(hi):
        o = lathe([(z - L * 0.62, r * 0.84), (z - L * 0.60, r), (z + L * 0.36, r), (z + L * 0.37, r * 0.84), (z + L * 0.46, r * 0.84)], (x - r - 0.0005, y, 0), 'z', 36 if hi else 14)
        c = [box(x - r, y + r + 0.0028, z, 0.03, 0.008, L * 2), box(x - r, y - r - 0.0028, z, 0.03, 0.008, L * 2)]
        if hi:
            c += [slot(x, y - 0.0006, z - L * 0.1, L * 0.34, r * 0.5, 0.0028), cyl(x, y + 0.001, z + L * 0.22, 0.0011, 0.003, 'x', 14)]
            c += [box(x + 0.0004, y, z - L * 0.34 - i * 0.003, 0.0016, 0.02, 0.0013) for i in range(3)]
        return merge([cut(o, c), box(x - 0.0008, y + 0.0002, z + L * 0.30, 0.0022, r * 0.62, L * 0.28)])
    return f


# ================================================================ cajones
def ar_upper(g, ribs=0, mono=False):
    """Cajón superior mecanizado. ribs: nervios laterales; mono: paredes altas que siguen al guardamanos."""
    w, T = g.HW, g.TOP
    def f(hi):
        s = [(-w, -0.0105), (w, -0.0105), (w, T - (0.006 if mono else 0.0115)), (w * 0.70, T - 0.0025), (w * 0.70, T), (-w * 0.70, T), (-w * 0.70, T - 0.0025), (-w, T - (0.006 if mono else 0.0115))]
        o = prism(s, g.Z0, g.Z1, 'z')
        add = [prism([(g.Z1 - 0.013, -0.0098), (g.Z1 - 0.0002, -0.0098), (g.Z1 - 0.0002, T - 0.009), (g.Z1 - 0.009, T - 0.009)], -w - 0.0016, w + 0.0016)]
        if ribs:
            add += [prism([(g.Z0 + 0.012, 0.0205 - i * 0.0075), (g.Z1 - 0.018, 0.0205 - i * 0.0075), (g.Z1 - 0.021, 0.0180 - i * 0.0075), (g.Z0 + 0.015, 0.0180 - i * 0.0075)], *sorted((-w - 0.0012, -w + 0.001))) for i in range(ribs)]
        else:
            add.append(prism([(-0.060, 0.0035), (-0.020, 0.0065), (-0.006, 0.0125), (-0.006, 0.0165), (-0.020, 0.021), (-0.060, 0.0215)], w - 0.004, w + 0.0070))
        o = union(o, add)
        c = [port_cut(w + 0.001, 0.0095, 0.038, 0.056, 0.0148)]
        if hi:
            c += [slot(s_ * w, T - 0.0170, g.Z0 + 0.028, 0.030, 0.0052, 0.0016) for s_ in SIDES if not ribs]
            c += [box(-w, -0.0045, 0.02, 0.0010, 0.0008, g.Z1 - g.Z0 - 0.04), slot(-w, 0.0060, g.Z1 - 0.040, 0.034, 0.0050, 0.0016)]
        return cut(o, c)
    return f


def assist(g):
    w = g.HW
    def f(hi):
        o = lathe([(-0.0095, 0.0050), (-0.0085, 0.0062), (-0.0035, 0.0062), (-0.0030, 0.0052), (0.008, 0.0052)], (w + 0.0034, 0.0125, -0.061), 'z', 28 if hi else 12)
        if hi:
            cut(o, [box(w + 0.0034 + 0.0062 * math.cos(a), 0.0125 + 0.0062 * math.sin(a), -0.0665, 0.0011, 0.0011, 0.0055, zf.rz(a)) for a in np.linspace(0, H.TAU, 14, endpoint=False)])
        return o
    return f


def dust_cover(g):
    w = g.HW
    def f(hi):
        o = box(0, 0, 0, 0.0013, 0.0150, 0.0540)
        if hi:
            union(o, [box(0.0009, 0, 0, 0.0008, 0.0085, 0.040)])
        zf.place(o, (w + 0.0050, -0.0105, 0.038), zf.rz(0.22))
        return merge([o, cyl(w + 0.0028, -0.0030, 0.038, 0.0014, 0.066, 'z', 10 if hi else 6)])
    return f


def ar_lower(g, square=False):
    """Cajón inferior con brocal de cargador; `square`: brocal recto y ancho de fusil de batalla."""
    w, B, m = g.HW + 0.0009, g.BOT, g.mag
    a0, a1 = g.MZ - m['d'] / 2 - 0.0072, g.MZ + m['d'] / 2 + 0.0085
    wm = max(w, m['w'] / 2 + 0.0024)
    py = B - 0.016
    def f(hi):
        s = [(g.Z0 + 0.004, -0.0100), (g.Z1 - 0.012, -0.0100), (g.Z1 - 0.012, -0.0230), (g.Z1 - 0.022, B + 0.004), (a1, B + 0.002), (a1 - 0.002, py - 0.001), (a0 + 0.001, py - 0.001), (a0 + 0.001, B - 0.002), (-0.060, B - 0.002), (-0.074, B + 0.004), (-0.090, B + 0.008), (g.Z0 + 0.010, -0.0200)]
        o = prism(s, -w, w)
        slope = 0.0 if square else 0.003
        o = union(o, [prism([(a0, py - 0.001), (a1, py - 0.001), (a1 + 0.001, B - 0.002), (a1 - slope, -0.0190), (a0 + slope, -0.0190), (a0 - 0.001, B - 0.002)], -wm - 0.0016, wm + 0.0016)])
        o = union(o, [prism([(a0 - 0.0022, py - 0.0015), (a1 + 0.0022, py - 0.0015), (a1 + 0.0026, py + 0.0042), (a0 - 0.0026, py + 0.0042)], -wm - 0.0032, wm + 0.0032)])
        c = [box(0, (py - 0.0165) / 2 - 0.002, g.MZ + 0.0005, m['w'] + 0.0016, abs(py) - 0.012, m['d'] + 0.004)]
        if hi:
            for s_ in SIDES:
                x = s_ * (wm + 0.0016)
                if square:      # rejilla fresada
                    c += [slot(x, (py + B) / 2 + 0.012, a0 + 0.012 + i * 0.0115, 0.024, 0.0050, 0.0014, 'x', 'y') for i in range(int((a1 - a0 - 0.014) / 0.0115))]
                else:
                    c += [prism([(a0 + 0.009, py + 0.007), (a1 - 0.011, py + 0.007), (a1 - 0.008, B + 0.0), (a1 - 0.013, B + 0.0165), (a0 + 0.013, B + 0.0165), (a0 + 0.009, B)], *sorted((x - 0.0007, x + 0.0007)))]
                c += [cyl(s_ * w, B + 0.0145, -0.0040, 0.0100, 0.0008, 'x', 32)]
        return cut(o, c)
    return f


def ears(g):
    w = g.HW + 0.0009
    def f(hi):
        out = []
        for z in (g.Z0 + 0.022, g.Z1 - 0.024):
            o = union(box(0, -0.0145, z, w * 2 + 0.0016, 0.0100, 0.0150), [cyl(0, -0.0180, z, 0.0068, w * 2 + 0.0016, 'x', 28 if hi else 12)])
            out.append(cut(o, [box(0, -0.018, z, w * 2 - 0.006, 0.04, 0.04)]))
        return merge(out)
    return f


def controls(g, w=None, catch=True, sy=None, sz=None, long=0.021):
    """Selector a ambos lados, retén del cierre y del cargador."""
    w = w or g.HW + 0.0009; sy = sy if sy is not None else g.BOT + 0.0145; z = sz if sz is not None else g.GZ - 0.005
    a0 = g.MZ - g.mag['d'] / 2 - 0.0072
    def f(hi):
        out = []
        for s_ in SIDES:
            L = long if s_ < 0 else long * 0.67
            o = union(cyl(s_ * (w + 0.0014), sy, z, 0.0058, 0.0040, 'x', 32 if hi else 12),
                      [prism([(z, sy - 0.0037), (z + L, sy - 0.0013), (z + L + 0.002, sy + 0.0013), (z + L, sy + 0.0035), (z, sy + 0.0043)], *sorted((s_ * (w + 0.0008), s_ * (w + 0.0046))))])
            if hi:
                cut(o, [box(s_ * (w + 0.0048), sy, z + L * 0.55 + i * 0.0022, 0.0012, 0.02, 0.0009) for i in range(3)])
            out.append(o)
        if catch:
            x, d = -w - 0.0020, a0 - 0.0368
            b = prism([(0.0250 + d, g.BOT - 0.002), (0.0335 + d, g.BOT - 0.002), (0.0345 + d, -0.0300), (0.0375 + d, -0.0265), (0.0375 + d, -0.0120), (0.0215 + d, -0.0120), (0.0215 + d, -0.0265), (0.0245 + d, -0.0300)], x - 0.0018, x + 0.0012)
            if hi:
                cut(b, [box(x - 0.0018, -0.0145 - i * 0.0022, 0.0295 + d, 0.0012, 0.0010, 0.03) for i in range(6)])
            r = cyl(w + 0.0030, g.BOT + 0.012, a0 + 0.0095, 0.0052, 0.0060, 'x', 28 if hi else 12)
            if hi:
                cut(r, [box(w + 0.0061, g.BOT + 0.012 + i * 0.0018, a0 + 0.0095, 0.0010, 0.0007, 0.02) for i in range(-2, 3)])
            out += [b, r, prism([(a0 - 0.001, g.BOT + 0.0035), (a0 + 0.0185, g.BOT + 0.0035), (a0 + 0.0185, g.BOT + 0.0065), (a0 + 0.0025, g.BOT + 0.0065), (a0 + 0.0025, g.BOT + 0.018), (a0 - 0.001, g.BOT + 0.018)], w - 0.001, w + 0.0058)]
        return merge(out)
    return f


def guard(g, B=None, front=None, back=None, drop=0.0225, w=0.0125):
    """Guardamonte de fleje; `front`: dónde sube junto al cargador."""
    B = B if B is not None else g.BOT
    z1 = front if front is not None else min(g.MZ - g.mag['d'] / 2 - 0.004, 0.045)
    z0 = back if back is not None else g.GZ + 0.014
    def f(hi):
        n = 7 if hi else 4; r = min(0.0095, (z1 - z0) * 0.3); y = B - drop + r
        p = [(z0, B - 0.001), (z0 + 0.002, y)] + arc(z0 + 0.002 + r, y, r, PI, PI * 1.5, n) + arc(z1 - r, y, r, -PI / 2, 0, n) + [(z1, B - 0.006), (z1 + 0.0005, B + 0.001)]
        o = sweep(p, w, 0.0026)
        return o
    return f


def trigger(g, B=None, tz=None):
    B = B if B is not None else g.BOT
    z = tz if tz is not None else min(0.0, min(g.MZ - g.mag['d'] / 2 - 0.004, 0.045) - 0.022)
    def f(hi):
        d = B + 0.042
        p = [(0.0010, -0.0400), (0.0078, -0.0400), (0.0062, -0.0470), (0.0056, -0.0525), (0.0064, -0.0575), (0.0086, -0.0612), (0.0068, -0.0620), (0.0035, -0.0588), (0.0018, -0.0530), (0.0014, -0.0460)]
        o = prism([(a + z, b + d) for a, b in p], -0.0034, 0.0034)
        if hi:
            cut(o, [box(0.0011 * i, -0.055 + d, 0.0066 + z, 0.0004, 0.014, 0.0016) for i in range(-2, 3)])
        return o
    return f


def t_handle(g):
    """Palanca de montar en T."""
    Z0 = g.Z0
    def f(hi):
        y = g.TOP - 0.0062
        stem = box(0, y, Z0 + 0.020, 0.0120, 0.0070, 0.056)
        t = prism([(-0.0195, Z0 - 0.0065), (-0.0140, Z0 - 0.0010), (0.0140, Z0 - 0.0010), (0.0195, Z0 - 0.0065), (0.0195, Z0 - 0.0135), (0.0120, Z0 - 0.0120), (-0.0120, Z0 - 0.0120), (-0.0195, Z0 - 0.0135)], y - 0.0034, y + 0.0040, 'y')
        latch = prism([(-0.0245, Z0 - 0.0145), (-0.0105, Z0 - 0.0125), (-0.0105, Z0 - 0.0020), (-0.0150, Z0 - 0.0010), (-0.0225, Z0 - 0.0060)], y - 0.0026, y + 0.0032, 'y')
        if hi:
            cut(t, [box(0.0191, y, Z0 - 0.0125 + i * 0.0021, 0.0016, 0.02, 0.0009) for i in range(3)])
            cut(latch, [box(-0.0235, y, Z0 - 0.0125 + i * 0.0021, 0.0020, 0.02, 0.0009, zf.ry(0.35)) for i in range(4)])
        return merge([stem, t, latch])
    return f


def knob_handle(x, y, z, side=1, L=0.020, r=0.0058, rake=0.0):
    """Palanca lateral con pomo torneado."""
    def f(hi):
        n = 28 if hi else 12
        arm = box(x + side * L * 0.4, y, z, L * 0.9, 0.0062, 0.0085)
        e = [(L * 0.45, r * 0.72), (L * 0.55, r), (L * 0.92, r * 1.06), (L, r * 0.8)]
        k = lathe([(a * side, b) for a, b in (e if side > 0 else e[::-1])], (0, 0, 0), 'x', n)
        if hi:
            cut(k, [box(side * L * 0.75, (r * 1.08) * math.cos(a), (r * 1.08) * math.sin(a), L * 0.34, 0.0010, 0.0010, zf.rx(a)) for a in np.linspace(0, H.TAU, 16, endpoint=False)])
        zf.place(k, (x, y, z - rake))
        return merge([arm, k])
    return f


def stamped(g, cover_ribs=3):
    """Cajón de chapa estampada: costados planos con remaches y acanaladuras."""
    w, T, B = g.HW, g.TOP, g.BOT
    def f(hi):
        o = prism(smooth([(g.Z0, B + 0.012, 0.004), (g.Z0, T - 0.0145), (g.Z1, T - 0.0125), (g.Z1, B + 0.007, 0.002), (g.Z1 - 0.022, B + 0.001, 0.004), (g.Z0 + 0.024, B, 0.006)]), -w, w)
        m = g.mag; wm = m['w'] / 2 + 0.0042
        lip = prism([(g.MZ - m['d'] / 2 - 0.006, B - 0.0085), (g.MZ + m['d'] / 2 + 0.006, B - 0.0085), (g.MZ + m['d'] / 2 + 0.0075, B + 0.007), (g.MZ - m['d'] / 2 - 0.0075, B + 0.007)], -wm, wm)
        o = union(o, [lip])
        # refuerzo soldado del muñón y puente trasero
        o = union(o, [prism([(g.Z1 - 0.040, B + 0.013), (g.Z1 - 0.0005, B + 0.010), (g.Z1 - 0.0005, T - 0.016), (g.Z1 - 0.034, T - 0.017)], -w - 0.0009, w + 0.0009)])
        c = [port_cut(w + 0.001, 0.0125, 0.052, 0.074, 0.0160), box(0, B - 0.002, g.MZ, m['w'] + 0.0016, 0.026, m['d'] + 0.003)]
        if hi:
            c += [slot(s_ * w, -0.0065, (g.Z0 + g.MZ - m['d'] / 2) / 2 - 0.004, g.MZ - m['d'] / 2 - g.Z0 - 0.034, 0.0060, 0.0016) for s_ in SIDES]
            c += [slot(s_ * w, -0.0140, g.MZ, m['d'] * 0.72, 0.0110, 0.0012) for s_ in SIDES]
        return cut(o, c)
    return f


def dust_top(g, z1=None, ribs=3):
    """Tapa curva del cajón con nervios prensados."""
    w, T = g.HW, g.TOP; z1 = z1 or g.Z1 - 0.016
    def sec(k, y0=None):
        a = w + 0.0007 + k; y = y0 or T - 0.0190
        return [(-a, y), (a, y), (a, T - 0.0105)] + [(a * math.cos(q) * 1.0, T - 0.0105 + (0.0105 + k) * math.sin(q)) for q in np.linspace(0.18, PI - 0.18, 11)] + [(-a, T - 0.0105)]
    def f(hi):
        o = prism(sec(0), g.Z0 + 0.003, z1, 'z')
        if hi:
            o = union(o, [prism(sec(0.0010), z - 0.0035, z + 0.0035, 'z') for z in np.linspace(g.Z0 + 0.034, z1 - 0.022, ribs)])
        return cut(o, [port_cut(w + 0.003, 0.0145, 0.052, 0.074, 0.0140)])
    return f


def rivets(g, spec):
    w = g.HW
    def f(hi):
        out = []
        for z, y, r in spec:
            for s in SIDES:
                e = [(-0.001, r), (0.0004, r), (0.0011, r * 0.75), (0.0014, r * 0.3)]
                out.append(lathe([(a * s, b) for a, b in (e if s > 0 else e[::-1])], (s * w, y, z), 'x', 18 if hi else 6))
        return merge(out)
    return f


def long_selector(g):
    w = g.HW
    def f(hi):
        o = prism(smooth([(-0.062, -0.006, 0.003), (-0.054, 0.0065, 0.004), (-0.040, 0.0062, 0.003), (0.030, 0.0022, 0.002), (0.034, -0.0035, 0.002), (0.028, -0.0055, 0.002), (-0.040, -0.0065, 0.003)]), w + 0.0006, w + 0.0021)
        tab = prism([(0.018, -0.0055), (0.030, -0.0055), (0.030, -0.0020), (0.018, -0.0020)], w + 0.0015, w + 0.0075)
        return merge([union(o, [tab]), cyl(w + 0.0016, 0.0, -0.050, 0.0056, 0.0034, 'x', 28 if hi else 10)])
    return f


# ================================================================ empuñadura
def grip(g, gy=None, gz=None, style='ergo', w=0.0262):
    """Empuñadura de pistola. ergo | plain | finger."""
    gy = gy if gy is not None else g.BOT + 0.008; gz = gz if gz is not None else g.GZ
    def f(hi):
        k = 16 if hi else 8; rows = []
        for i in range(k + 1):
            t = i / k; y = gy + 0.0035 - t * 0.1175
            amp = {'ergo': 0.0011, 'plain': 0.0, 'finger': 0.0022}[style]
            front = gz + 0.0185 - 0.0325 * t - 0.0030 * math.sin(t * PI) + (amp * math.cos((t - 0.24) * PI * 7.6) if 0.08 < t < 0.92 else 0)
            back = gz - 0.0285 - 0.0285 * t - 0.0035 * math.sin(min(1, t * 1.25) * PI)
            q = w + 0.0040 * math.sin(min(1, 0.15 + t) * PI) + 0.0020 * zf.smoothstep(0.85, 1, t)
            rows.append((y, (front + back) / 2, 0, q, front - back))
        o = loft(rows, 40 if hi else 14, 2.9 if style != 'plain' else 3.6)
        tail = prism(smooth([(gz - 0.044, gy + 0.0085, 0.002), (gz - 0.020, gy + 0.0040), (gz - 0.018, gy - 0.0110), (gz - 0.031, gy - 0.0150), (gz - 0.036, gy - 0.0020, 0.004)]), -0.0112, 0.0112)
        o = union(o, [tail])
        if hi and style == 'plain':      # paneles rehundidos
            o = cut(o, [slot(s * (w / 2 + 0.0020), gy - 0.058, gz - 0.024, 0.066, 0.026, 0.0026, 'x', 'y') for s in SIDES])
        return o
    return f


def grip_plate(g, gy=None, gz=None):
    gy = gy if gy is not None else g.BOT + 0.008; gz = gz if gz is not None else g.GZ
    def f(hi):
        o = box(0, gy - 0.1150, gz - 0.0366, 0.0272, 0.0052, 0.0478)
        if hi:
            cut(o, [box(0, gy - 0.1178, gz - 0.053 + i * 0.0055, 0.018, 0.0020, 0.0022) for i in range(7)])
        return o
    return f


# ================================================================ culatas
def buffer_tube(g, y, z1=None):
    z1 = z1 if z1 is not None else g.Z0
    def f(hi):
        n = 40 if hi else 16
        t = lathe([(z1 - 0.050, 0.0146), (z1 - 0.001, 0.0146)], (0, y, 0), 'z', n)
        nut = lathe([(z1 - 0.0190, 0.0166), (z1 - 0.0178, 0.0178), (z1 - 0.0090, 0.0178), (z1 - 0.0080, 0.0166)], (0, y, 0), 'z', n)
        if hi:
            cut(nut, [box(0.0178 * math.cos(a), y + 0.0178 * math.sin(a), z1 - 0.0168, 0.0048, 0.0052, 0.0060, zf.rz(a)) for a in np.linspace(0.3, 0.3 + H.TAU, 6, endpoint=False)])
        plate = prism([(-0.0140, y - 0.006), (-0.0085, y - 0.0255), (0.0085, y - 0.0255), (0.0140, y - 0.006), (0.0130, y + 0.0110), (0.0070, y + 0.0150), (-0.0070, y + 0.0150), (-0.0130, y + 0.0110)], z1 - 0.0082, z1 + 0.001, 'z')
        return merge([t, nut, plate])
    return f


def pad(g, top, bot, w=0.0340, curve=0.004, ribs=True):
    """Cantonera de goma, algo cóncava."""
    e = g.BUTT
    def f(hi):
        k = 9; mid = (top + bot) / 2; hh = (top - bot) / 2
        back = [(e + curve * (1 - ((y - mid) / hh) ** 2) * 0.8 + (0.004 if i in (0, k - 1) else 0), y) for i, y in enumerate(np.linspace(top, bot, k))]
        o = prism([(e + 0.0165, top + 0.0005)] + back + [(e + 0.0165, bot - 0.0005)], -w / 2, w / 2)
        if hi and ribs:
            n = int((top - bot - 0.012) / 0.0062)
            cut(o, [box(0, top - 0.008 - i * 0.0062, e - 0.0005, 0.06, 0.0024, 0.0075) for i in range(n)])
        return o
    return f


def stock_a2(g, top, w=0.0350):
    """Culata fija maciza de fusil: cresta recta, vientre que baja hacia la cantonera."""
    e = g.BUTT + 0.0155; z = g.Z0 - 0.036; b = top - 0.110
    def f(hi):
        o = rloft([(z, 0.0330, 0.0390, top - 0.0205, 0.0145), (z - 0.045, 0.0325, 0.0430, top - 0.0215, 0.0135), (z - (z - e) * 0.55, w - 0.002, 0.0760, top - 0.0380, 0.0125), (e, w, top - b, (top + b) / 2, 0.0110)], 7 if hi else 3)
        c = [slot(0, b + 0.016, e + 0.036, 0.030, 0.0080, 0.06)]
        if hi:
            for s in SIDES:
                c += [prism(smooth([(e + 0.020, top - 0.026, 0.004), (e + 0.112, top - 0.026, 0.006), (e + 0.050, top - 0.070, 0.006), (e + 0.020, top - 0.078, 0.004)]), *sorted((s * (w / 2 - 0.0022), s * (w / 2 + 0.004))))]
            c += [box(0, top + 0.0004, e + 0.026 + i * 0.0052, 0.018, 0.0018, 0.0019) for i in range(18)]
        return cut(o, c)
    return f


def stock_precision(g, top, w=0.0380):
    """Culata de precisión: gancho para la mano, carrillera y cantonera regulables."""
    e = g.BUTT + 0.024; z = g.Z0 - 0.004; b = top - 0.122
    def f(hi):
        s = smooth([(z, top - 0.002, 0.002), (e, top - 0.002, 0.003), (e, b, 0.006), (e + 0.052, b + 0.002, 0.010), (e + 0.078, top - 0.072, 0.014), (z - 0.090, top - 0.052, 0.016), (z - 0.030, top - 0.046, 0.010), (z, top - 0.046, 0.003)], 6 if hi else 3)
        o = prism(s, -w / 2 + 0.003, w / 2 - 0.003)
        o = union(o, [prism(smooth([(z - 0.036, top - 0.004, 0.003), (e + 0.012, top - 0.004, 0.003), (e + 0.012, top - 0.034, 0.005), (z - 0.052, top - 0.034, 0.005)]), -w / 2, w / 2)])
        c = [prism(smooth([(e + 0.026, top - 0.046, 0.005), (e + 0.096, top - 0.046, 0.006), (e + 0.060, top - 0.066, 0.008), (e + 0.026, b + 0.026, 0.006)]), -0.04, 0.04)]
        c += [box(0, top, (z + e) / 2 - 0.004, 0.0190, 0.020, (z - e) * 0.52)]
        if hi:
            c += [slot(s_ * w / 2, top - 0.019, z - 0.066 - i * 0.022, 0.0150, 0.0052, 0.0026) for s_ in SIDES for i in range(max(2, int((z - e - 0.08) / 0.024)))]
        return cut(o, c)
    return f


def cheek(g, top, z0, z1, w=0.0300, posts=True, h=0.0190):
    """Carrillera; con `posts`, sobre dos columnas de acero."""
    def f(hi):
        o = rloft([(z0, w - 0.006, h - 0.006, top + h / 2 - 0.003, 0.0050), (z0 + 0.010, w, h, top + h / 2, 0.0075), (z1 - 0.012, w, h, top + h / 2, 0.0075), (z1, w - 0.007, h - 0.008, top + h / 2 - 0.004, 0.0045)], 7 if hi else 3)
        return o
    return f


def cheek_posts(g, top, z0, z1, w):
    def f(hi):
        n = 20 if hi else 8
        out = [cyl(0, top - 0.004, z, 0.0038, 0.022, 'y', n) for z in (z0 + (z1 - z0) * 0.24, z0 + (z1 - z0) * 0.76)]
        k = cyl(w / 2 + 0.004, top - 0.018, (z0 + z1) / 2, 0.0072, 0.0090, 'x', 32 if hi else 12)
        if hi:
            cut(k, [box(w / 2 + 0.005, top - 0.018 + 0.0072 * math.cos(a), (z0 + z1) / 2 + 0.0072 * math.sin(a), 0.008, 0.0013, 0.0013, zf.rx(a)) for a in np.linspace(0, H.TAU, 14, endpoint=False)])
        return merge(out + [k])
    return f


def butt_plate(g, top, bot, w):
    e = g.BUTT
    def f(hi):
        o = prism(smooth([(e + 0.0150, top, 0.002), (e + 0.0215, top, 0.002), (e + 0.0215, bot, 0.002), (e + 0.0150, bot, 0.002)]), -w / 2, w / 2)
        return merge([o, cyl(0, top - 0.030, e + 0.030, 0.0055, 0.022, 'z', 20 if hi else 8), cyl(0, bot + 0.034, e + 0.030, 0.0055, 0.022, 'z', 20 if hi else 8)])
    return f


def stock_skeleton(g, top, z=None, w=0.0250):
    """Culata esqueleto mecanizada: una sola pieza de aluminio aligerada en triángulos."""
    e = g.BUTT + 0.0150; z = z if z is not None else g.Z0 - 0.002; b = top - 0.112
    def f(hi):
        n = 6 if hi else 3
        o = prism(smooth([(z, top + 0.002, 0.003), (e, top + 0.002, 0.004), (e, b, 0.004), (e + 0.018, b, 0.006), (e + 0.050, top - 0.074, 0.018), (z - 0.026, top - 0.044, 0.012), (z, top - 0.044, 0.003)], n), -w / 2, w / 2)
        L = z - e
        c = [prism(smooth([(z - 0.030, top - 0.012, 0.004), (e + L * 0.46, top - 0.012, 0.004), (e + L * 0.40, top - 0.047, 0.004), (z - 0.036, top - 0.034, 0.004)], n), -0.03, 0.03),
             prism(smooth([(e + L * 0.40, top - 0.012, 0.004), (e + 0.014, top - 0.012, 0.004), (e + 0.014, top - 0.084, 0.006), (e + L * 0.34, top - 0.054, 0.005)], n), -0.03, 0.03)]
        o = cut(o, c)
        o = union(o, [box(0, top - 0.021, z - 0.008, w + 0.005, 0.046, 0.022)])
        if hi:
            o = cut(o, [slot(s * w / 2, top - 0.005, z - 0.04 - i * 0.03, 0.020, 0.0040, 0.0020) for s in SIDES for i in range(max(1, int((L - 0.05) / 0.03)))])
        return o
    return f


def stock_tubes(g, top, z=None, w=0.026):
    """Culata plegable de tubo con bisagra: armazón triangular de varilla."""
    z = z if z is not None else g.Z0; e = g.BUTT + 0.014; b = top - 0.100
    def f(hi):
        n = 20 if hi else 8
        def rod(p, r):       # varilla que sigue (z, y)
            out = []
            for (z0, y0), (z1, y1) in zip(p[:-1], p[1:]):
                L = math.hypot(z1 - z0, y1 - y0); a = math.atan2(y1 - y0, z1 - z0)
                out.append(zf.place(lathe([(-L / 2 - r * 0.5, r * 0.7), (-L / 2, r), (L / 2, r), (L / 2 + r * 0.5, r * 0.7)], (0, 0, 0), 'z', n), (0, (y0 + y1) / 2, (z0 + z1) / 2), zf.rx(-a)))
            return out
        bend = [tuple(q) for q in smooth([(z - 0.004, top - 0.008), (e + 0.006, top - 0.008, 0.016), (e + 0.004, b, 0.014), (e + 0.050, b + 0.012, 0.022), (z - 0.030, top - 0.040, 0.022), (z - 0.004, top - 0.036)], 6 if hi else 3)]
        return merge(rod(bend, 0.0056))
    return f


def hinge(g, top, w, z=None):
    z = z if z is not None else g.Z0
    def f(hi):
        o = prism(smooth([(z - 0.020, top - 0.001, 0.003), (z + 0.002, top - 0.001), (z + 0.002, top - 0.047), (z - 0.020, top - 0.047, 0.004)]), -w / 2, w / 2)
        c = [box(0, top - 0.024, z - 0.010, w + 0.02, 0.0016, 0.030)] if hi else []
        o = cut(o, c)
        return merge([o, cyl(w / 2 + 0.002, top - 0.024, z - 0.009, 0.0046, 0.050, 'y', 24 if hi else 10), cyl(-w / 2 - 0.0015, top - 0.024, z - 0.009, 0.0055, 0.0040, 'x', 24 if hi else 10)])
    return f


def butt_shoe(g, top, bot, w=0.030):
    e = g.BUTT
    def f(hi):
        return rloft([(e + 0.012, w, top - bot, (top + bot) / 2, 0.009), (e + 0.020, w - 0.002, top - bot - 0.004, (top + bot) / 2, 0.009), (e + 0.027, w - 0.010, top - bot - 0.018, (top + bot) / 2, 0.007)], 6 if hi else 3)
    return f


def stock_wood(g, top, w=0.0400):
    """Culata de madera torneada: cuello fino, cresta caída y pico."""
    e = g.BUTT + 0.0165; z = g.Z0 + 0.004
    def f(hi):
        L = z - e
        rows = [(z, 0.0300, 0.0500, top - 0.0270, 0.0130), (z - L * 0.10, 0.0290, 0.0440, top - 0.0270, 0.0135), (z - L * 0.22, 0.0300, 0.0440, top - 0.0285, 0.0145), (z - L * 0.38, 0.0345, 0.0600, top - 0.0360, 0.0160),
                (z - L * 0.58, 0.0385, 0.0830, top - 0.0455, 0.0170), (z - L * 0.80, w, 0.1010, top - 0.0530, 0.0165), (e, w - 0.0005, 0.1120, top - 0.0575, 0.0150)]
        o = zf_loft(rows, hi)
        return cut(o, [slot(0, top - 0.098, e + 0.052, 0.020, 0.0060, 0.06)]) if hi else o
    return f


def zf_loft(rows, hi):
    r = zf.resample(rows, 0.012 if hi else 0.05)
    return rloft([tuple(q) for q in r], 8 if hi else 4)


# ================================================================ guardamanos
def hg_slim(g, y=0.0, r=None, n_sides=8, z0=None, z1=None):
    """Tubo flotante octogonal con ranuras M-LOK pasantes."""
    r = r or g.hs * 0.47; z0 = z0 or g.Z1 + 0.0012; z1 = z1 or g.HG1
    def f(hi):
        k = r * math.tan(PI / 8)
        ring = lambda q: [(q * math.cos(a) / math.cos(PI / 8), y + q * math.sin(a) / math.cos(PI / 8)) for a in np.linspace(PI / 8, H.TAU + PI / 8, 8, endpoint=False)]
        o = prism(ring(r), z0, z1, 'z')
        c = [prism(ring(r - 0.0024), z0 + 0.010, z1 + 0.01, 'z')]
        L = z1 - z0; n = max(2, int((L - 0.022) / 0.042)); p = (L - 0.022) / n
        for i in range(n):
            z = z0 + 0.011 + p * (i + 0.5)
            c.append(slot(0, y, z, 0.032, 0.0074, 0.08))
            if i % 2 == 0:
                c.append(slot(0, y - r, z, 0.032, 0.0074, 0.010, 'y'))
            c += [zf.place(slot(0, 0, 0, 0.032 if i % 2 else 0.020, 0.0062, 0.012), (s * r * 0.7071, y + r * 0.7071, z), zf.rz(s * PI / 4)) for s in SIDES]
        c += [prism([(z1 - 0.010, y - r - 0.01), (z1 + 0.01, y - r - 0.01), (z1 + 0.01, y - r * 0.2)], -0.05, 0.05)]    # boca en bisel
        return cut(o, c)
    return f


def hg_quad(g, z0=None, z1=None):
    """Guardamanos facetado con ventilación en los chaflanes."""
    S, T = g.S * 0.88, g.TOP; z0 = z0 or g.Z1 + 0.0015; z1 = z1 or g.HG1
    b = -g.hs * 0.43
    def f(hi):
        o = prism([(S * 0.5, b), (S, b + S * 0.52), (S, T - 0.0175), (S * 0.62, T - 0.001), (0.0085, T), (-0.0085, T), (-S * 0.62, T - 0.001), (-S, T - 0.0175), (-S, b + S * 0.52), (-S * 0.5, b)], z0, z1, 'z')
        i_ = S - 0.0032
        c = [prism([(i_ * 0.45, b + 0.0032), (i_, b + 0.0032 + i_ * 0.5), (i_, T - 0.020), (i_ * 0.5, T - 0.0075), (-i_ * 0.5, T - 0.0075), (-i_, T - 0.020), (-i_, b + 0.0032 + i_ * 0.5), (-i_ * 0.45, b + 0.0032)], z0 + 0.010, z1 + 0.01, 'z')]
        n = max(2, int((z1 - z0 - 0.02) / 0.0315)); p = (z1 - z0 - 0.02) / n
        a = math.atan2(0.0165, S * 0.38)
        for i in range(n):
            for s in SIDES:
                c.append(zf.place(slot(0, 0, 0, 0.0205, 0.0068, 0.012), (s * S * 0.81, T - 0.0092, z0 + 0.010 + p * (i + 0.5)), zf.rz(s * (PI / 2 - a) * 0.95)))
        return cut(o, c)
    return f


def side_rails(g, L=0.060):
    S, b = g.S * 0.88, -g.hs * 0.43
    def f(hi):
        z1 = g.HG1 - 0.006; z0 = max(z1 - L, g.Z1 + 0.01)
        return merge([roll(rail(z0, z1, 0, hi), -PI / 2, S - 0.0004, 0.0), roll(rail(z0, z1, 0, hi), PI / 2, -S + 0.0004, 0.0), roll(rail(z0, z1, 0, hi), PI, 0, b + 0.0004)])
    return f


def rail_cover(g, where, x, y, z0, z1, w=0.0215):
    """Cubierta de goma con costillas. where: giro alrededor de Z."""
    def f(hi):
        o = prism([(-w / 2, 0), (w / 2, 0), (w / 2, 0.0045), (w / 2 - 0.0042, 0.0085), (-w / 2 + 0.0042, 0.0085), (-w / 2, 0.0045)], z0, z1, 'z')
        n = max(3, int((z1 - z0) / 0.0155)); p = (z1 - z0 - 0.010) / n
        if hi:
            o = cut(o, [prism([(z0 + 0.005 + p * (i + 0.62), 0.0098), (z0 + 0.005 + p * (i + 0.72), 0.0066), (z0 + 0.005 + p * (i + 0.95), 0.0066), (z0 + 0.005 + p * (i + 1.05), 0.0098)], -0.03, 0.03) for i in range(n - 1)])
        return roll(o, where, x, y)
    return f


def hg_heavy(g, z0=None, z1=None):
    """Guardamanos ancho de fusil de batalla: ventanas largas y vientre acanalado."""
    S, T = g.S, g.TOP; z0 = z0 or g.Z1 + 0.0015; z1 = z1 or g.HG1; b = -0.004 - g.hs * 0.525
    def f(hi):
        o = prism([(S * 0.62, b), (S, b + 0.010), (S, T - 0.013), (S * 0.62, T - 0.001), (-S * 0.62, T - 0.001), (-S, T - 0.013), (-S, b + 0.010), (-S * 0.62, b)], z0, z1, 'z')
        q = S - 0.0035
        c = [prism([(q * 0.62, b + 0.0035), (q, b + 0.012), (q, T - 0.015), (q * 0.55, T - 0.0065), (-q * 0.55, T - 0.0065), (-q, T - 0.015), (-q, b + 0.012), (-q * 0.62, b + 0.0035)], z0 + 0.012, z1 + 0.01, 'z')]
        n = max(2, int((z1 - z0 - 0.02) / 0.046)); p = (z1 - z0 - 0.02) / n
        c += [slot(0, -0.0005, z0 + 0.010 + p * (i + 0.5), 0.036, 0.0100, 0.09) for i in range(n)]
        c += [prism([(z1 - 0.014, b - 0.01), (z1 + 0.01, b - 0.01), (z1 + 0.01, b + 0.022)], -0.05, 0.05)]
        if hi:
            m = int((z1 - z0 - 0.030) / 0.0085)
            c += [box(0, b, z0 + 0.016 + i * 0.0085, S * 1.05, 0.0030, 0.0034) for i in range(m)]
            c += [box(s * S, T - 0.0165, (z0 + z1) / 2, 0.0016, 0.0016, z1 - z0 - 0.02) for s in SIDES]
        return cut(o, c)
    return f


def hg_shroud(g, r=None, y=0.0, z0=None, z1=None, holes=8, hole=0.0100):
    """Camisa tubular perforada."""
    r = r or g.S; z0 = z0 or g.Z1 - 0.001; z1 = z1 or g.HG1
    def f(hi):
        n = 48 if hi else 20
        o = lathe([(z0, r - 0.0012), (z0 + 0.0012, r), (z0 + 0.010, r), (z0 + 0.0112, r - 0.0016), (z0 + 0.0128, r - 0.0016), (z0 + 0.014, r), (z1 - 0.001, r), (z1 + 0.010, r * 0.76), (z1 + 0.0125, r * 0.70)], (0, y, 0), 'z', n)
        c = [lathe([(z0 + 0.014, r - 0.0026), (z1 - 0.002, r - 0.0026), (z1 + 0.014, r * 0.58)], (0, y, 0), 'z', n)]
        m = max(2, int((z1 - z0 - 0.022) / 0.024)); p = (z1 - z0 - 0.022) / m
        for i in range(m):
            z = z0 + 0.0165 + p * (i + 0.5)
            for k in range(holes // 2):
                a = (k + (0.5 if i % 2 else 0)) * H.TAU / holes
                c.append(zf.place(cyl(0, 0, 0, hole / 2, 0.12, 'x', 16 if hi else 8), (0, y, z), zf.rz(a)))
        return cut(o, c)
    return f


def barrel_nut(z, r, y=0.0):
    def f(hi):
        o = lathe([(z - 0.004, r - 0.001), (z - 0.003, r), (z + 0.003, r), (z + 0.004, r - 0.001)], (0, y, 0), 'z', 40 if hi else 16)
        if hi:
            cut(o, [box((r + 0.0002) * math.cos(a), y + (r + 0.0002) * math.sin(a), z, 0.0024, 0.0030, 0.010, zf.rz(a)) for a in np.linspace(0, H.TAU, 16, endpoint=False)])
        return o
    return f


# ================================================================ cañón y bocachas
def barrel(g, z0=None, gas=True, flutes=0, step=None, tube=True, mult=1.0):
    R = g.bd / 2 * mult; z0 = z0 if z0 is not None else g.Z1 - 0.006
    st = step or min(g.HG1 + 0.030, g.MUZ - 0.02)
    def f(hi):
        n = 40 if hi else 16
        b = lathe([(z0, R * 1.10), (st, R * 1.10), (st + 0.003, R), (g.MUZ - 0.0015, R), (g.MUZ + 0.001, R * 0.88)], (0, 0, 0), 'z', n)
        if flutes and hi:
            L = g.MUZ - st - 0.050
            cut(b, [zf.place(slot(R * 1.02, 0, st + 0.022 + L / 2, L, 0.0042, 0.0040), (0, 0, 0), zf.rz(a)) for a in np.linspace(0, H.TAU, flutes, endpoint=False)])
        if tube:
            return merge([b, lathe([(g.Z1, 0.0032), (g.HG1 + 0.024, 0.0032)], (0, 0.0175, 0), 'z', 16 if hi else 8)])
        return b
    return f


def gas_block(g, y1=0.022, reg=False):
    r = g.bd / 2 + 0.0035
    def f(hi):
        z = g.HG1
        o = prism([(-r * 0.9, -r - 0.001), (r * 0.9, -r - 0.001), (r + 0.001, 0.003), (0.0074, y1), (-0.0074, y1), (-r - 0.001, 0.003)], z + 0.003, z + 0.026, 'z')
        if hi:
            cut(o, [box(s * (r + 0.001), 0.0015, z + 0.0145, 0.0030, 0.0070, 0.012) for s in SIDES])
        out = [o]
        if reg:
            out.append(cyl(0, y1 - 0.0055, z + 0.030, 0.0050, 0.010, 'z', 24 if hi else 10))
        for q in (z + 0.009, z + 0.020):
            out.append(lathe([(-r - 0.0024, 0.0020), (-r - 0.0019, 0.0025), (-r + 0.001, 0.0025)], (0, 0, q), 'y', 14 if hi else 6))
        return merge(out)
    return f


def bore(z, y, r):
    return lambda hi: lathe([(z - 0.004, r * 0.8), (z + 0.0004, r)], (0, y, 0), 'z', 18 if hi else 10)


def muzzle_prong(g):
    """Apagallamas de tres puntas abiertas."""
    R = g.bd / 2 * 1.36; z = g.MUZ
    def f(hi):
        n = 40 if hi else 20
        o = lathe([(z - 0.003, R - 0.001), (z - 0.002, R), (z + 0.010, R), (z + 0.0115, R - 0.0015), (z + 0.014, R - 0.0015), (z + 0.017, R), (z + 0.0535, R * 1.05), (z + 0.055, R * 0.98)], (0, 0, 0), 'z', n)
        c = [lathe([(z + 0.018, R * 0.42), (z + 0.060, R * 0.72)], (0, 0, 0), 'z', 24 if hi else 12)]
        c += [zf.place(prism([(z + 0.023, -0.0023), (z + 0.060, -0.0030), (z + 0.060, 0.0030), (z + 0.023, 0.0023)], 0.0, 0.03), (0, 0, 0), zf.rz(a)) for a in (PI / 2, PI / 2 + H.TAU / 3, PI / 2 - H.TAU / 3)]
        if hi:
            c += [box(s * (R + 0.0004), 0, z + 0.004, 0.0022, 0.03, 0.0080) for s in SIDES]
        return cut(o, c)
    return f


def muzzle_cage(g, L=0.055):
    """Apagallamas cerrado de cinco ranuras."""
    R = g.bd / 2 * 1.38; z = g.MUZ; k = L / 0.055
    def f(hi):
        o = lathe([(z - 0.003, R - 0.001), (z - 0.002, R), (z + 0.010, R), (z + 0.0115, R * 0.90), (z + 0.0145, R * 0.90), (z + 0.017, R * 1.03), (z + L - 0.0015, R * 1.03), (z + L, R * 0.93)], (0, 0, 0), 'z', 40 if hi else 20)
        c = [lathe([(z + 0.018, R * 0.42), (z + L + 0.003, R * 0.64)], (0, 0, 0), 'z', 24 if hi else 12)]
        c += [zf.place(slot(R, 0, z + 0.017 + 0.017 * k, 0.0240 * k, 0.0040, 0.016), (0, 0, 0), zf.rz(PI / 2 + (i - 2) * 1.13)) for i in range(5)]
        if hi:
            c += [box(s * (R + 0.0004), 0, z + 0.004, 0.0022, 0.03, 0.0080) for s in SIDES]
        return cut(o, c)
    return f


def muzzle_cone(g, L=0.070):
    """Bocacha cónica con ventanas."""
    R = g.bd / 2; z = g.MUZ
    def f(hi):
        n = 44 if hi else 20
        o = lathe([(z - 0.003, R * 1.28), (z + L * 0.22, R * 1.30), (z + L * 0.25, R * 1.16), (z + L * 0.32, R * 1.18), (z + L - 0.004, R * 1.78), (z + L, R * 1.80)], (0, 0, 0), 'z', n)
        c = [lathe([(z + L * 0.36, R * 0.6), (z + L + 0.002, R * 1.52)], (0, 0, 0), 'z', n)]
        c += [zf.place(slot(R * 1.4, 0, z + L * 0.64, L * 0.38, 0.0050, 0.020), (0, 0, 0), zf.rz(a + PI / 4)) for a in np.linspace(0, H.TAU, 4, endpoint=False)]
        if hi:
            c += [box(0, s * R * 1.32, z + L * 0.10, 0.03, 0.0020, L * 0.14) for s in SIDES]
        return cut(o, c)
    return f


def muzzle_brake(g, L=0.075, style='box'):
    """Freno de boca de dos o tres cámaras."""
    d = g.bd; z = g.MUZ
    def f(hi):
        n = 28 if hi else 14
        if style == 'box':
            o = prism([(-d * 0.95, -d * 0.42), (-d * 0.62, -d * 0.72), (d * 0.62, -d * 0.72), (d * 0.95, -d * 0.42), (d * 0.95, d * 0.42), (d * 0.62, d * 0.72), (-d * 0.62, d * 0.72), (-d * 0.95, d * 0.42)], z + 0.012, z + L, 'z')
            c = [prism([(z + L * a, -d * 0.56), (z + L * (a + 0.17), -d * 0.56), (z + L * (a + 0.24), d * 0.56), (z + L * (a + 0.07), d * 0.56)], s0, s1) for a in (0.27, 0.60) for s0, s1 in ((d * 0.40, 0.05), (-0.05, -d * 0.40))]
        else:
            o = lathe([(z + 0.012, d * 0.76), (z + 0.014, d * 0.82), (z + L - 0.002, d * 0.82), (z + L, d * 0.74)], (0, 0, 0), 'z', n + 12)
            c = [slot(0, 0, z + L * a, d * 1.06, 0.0100, 0.08, 'x', 'y') for a in (0.38, 0.60, 0.82)]
        o = cut(union(o, [lathe([(z - 0.003, d * 0.60), (z - 0.002, d * 0.64), (z + 0.013, d * 0.64)], (0, 0, 0), 'z', n)]), c)
        o = cut(o, [lathe([(z + 0.02, d * 0.24), (z + L + 0.002, d * 0.30)], (0, 0, 0), 'z', n)])
        return o
    return f


def muzzle_crown(g, y=0.0):
    R = g.bd / 2; z = g.MUZ
    def f(hi):
        o = lathe([(z - 0.012, R * 1.10), (z - 0.010, R * 1.16), (z + 0.004, R * 1.16), (z + 0.006, R * 1.02)], (0, y, 0), 'z', 40 if hi else 18)
        return cut(o, [lathe([(z - 0.030, R * 0.70), (z + 0.0045, R * 0.70), (z + 0.0075, R * 0.84)], (0, y, 0), 'z', 32 if hi else 14)])
    return f


# ================================================================ cargadores
def mag_box(g, py, waffle=False, L=None, windows=0, base=0.0):
    """Cargador recto o algo inclinado. waffle: chapa estampada en rejilla; si no, polímero con costillas."""
    m = g.mag; L = L or m['len']; k = math.tan(m['tilt']); w, d = m['w'], m['d']
    at = lambda y: g.MZ + k * max(0, py - y)
    def f(hi):
        n = 2 if m['tilt'] < 0.02 else 6
        ys = np.linspace(py + 0.020, py - L, n + 1)
        r = 0.0036
        prof = [(w / 2 - r, d / 2), (w / 2, d / 2 - r), (w / 2, -d / 2 + r), (w / 2 - r, -d / 2), (-w / 2 + r, -d / 2), (-w / 2, -d / 2 + r), (-w / 2, d / 2 - r), (-w / 2 + r, d / 2)]
        v = [(x, y, at(y) + q) for y in ys for x, q in prof]; fc = []
        for j in range(n):
            fc += [(j * 8 + i, j * 8 + (i + 1) % 8, (j + 1) * 8 + (i + 1) % 8, (j + 1) * 8 + i) for i in range(8)]
        o = H._solid('cargador', v, fc + [tuple(range(8)), tuple(range((n + 1) * 8 - 1, n * 8 - 1, -1))])
        c = [box(0, py + 0.021, g.MZ + 0.005, w * 0.60, 0.012, d * 0.86)]
        if hi:
            y0, y1 = py - 0.012, py - L + 0.008
            if waffle:
                rows = max(2, int((y0 - y1) / 0.022)); p = (y0 - y1) / rows; q = d * 0.27
                for s in SIDES:
                    for i in range(rows):
                        y = y0 - p * (i + 0.5)
                        c += [box(s * w / 2, y, at(y) + z, 0.0018, p * 0.72, q * 0.78) for z in (-q, 0, q)]
            else:
                rows = max(3, int((y0 - y1) * 0.62 / 0.0095))
                add = []
                for i in range(rows):
                    y = y1 + 0.004 + i * 0.0095
                    add.append(box(0, y, at(y), w + 0.0020, 0.0052, d + 0.0022, zf.rx(m['tilt'] * 0.0)))
                o = union(o, add)
                y = (y0 + y1 + rows * 0.0095) / 2 + 0.002
                c += [slot(s * w / 2, y, at(y) + z, max(0.012, y0 - y1 - rows * 0.0095 - 0.004), 0.0042, 0.0016, 'x', 'y') for s in SIDES for z in (-d * 0.24, 0, d * 0.24)] if y0 - y1 - rows * 0.0095 > 0.010 else []
            for i in range(windows):
                y = y0 - 0.012 - i * (y0 - y1 - 0.02) / max(1, windows)
                c.append(cyl(0, y, at(y) - d * 0.33, 0.0019, 0.05, 'x', 12))
        return cut(o, c)
    return f


def mag_base(g, py, L=None, t=0.0120, grow=0.0050):
    m = g.mag; L = L or m['len']; z = g.MZ + math.tan(m['tilt']) * L
    def f(hi):
        w, d = m['w'] + grow, m['d'] + grow + 0.002
        o = prism(smooth([(z - d / 2, py - L + 0.002, 0.001), (z + d / 2, py - L + 0.002, 0.001), (z + d / 2 + 0.0012, py - L - t * 0.6, 0.003), (z + d / 2 - 0.004, py - L - t, 0.003), (z - d / 2 + 0.002, py - L - t, 0.003), (z - d / 2 - 0.0006, py - L - t * 0.5, 0.002)]), -w / 2, w / 2)
        if hi:
            cut(o, [box(s * w / 2, py - L - t * 0.45, z - d * 0.30 + i * d * 0.10, 0.0016, t * 0.5, 0.0022) for s in SIDES for i in range(7)] + [cyl(0, py - L - t, z + d * 0.18, 0.0030, 0.003, 'y', 16)])
        return o
    return f


def base_plus(g, py, L=None):
    """Base de +5: la normal, más alta y con tirador."""
    return mag_base(g, py, L, 0.0250, 0.0062)


def mag_curve(g, py):
    m = g.mag
    def path(n):
        y, z, a = py + 0.020, g.MZ, m['tilt']; out = [(y, z, a)]; seg = (m['len'] + 0.02) / n
        for _ in range(n):
            a += 0.55 / n; y -= math.cos(a) * seg; z += math.sin(a) * seg; out.append((y, z, a))
        return out
    return path


def mag_curved(g, py):
    """Cargador curvo de chapa con nervios."""
    m = g.mag; P = mag_curve(g, py)
    def body(hi, w, d, i0=0, dz=0.0, i1=None):
        n = 20 if hi else 8; r = min(0.0034, w * 0.2, d * 0.3)
        prof = [(w / 2 - r, d / 2), (w / 2, d / 2 - r), (w / 2, -d / 2 + r), (w / 2 - r, -d / 2), (-w / 2 + r, -d / 2), (-w / 2, -d / 2 + r), (-w / 2, d / 2 - r), (-w / 2 + r, d / 2)]
        q = P(n)[i0:i1]; v = [(x, y + math.sin(a) * (t + dz), z + math.cos(a) * (t + dz)) for y, z, a in q for x, t in prof]
        f = [(j * 8 + i, j * 8 + (i + 1) % 8, (j + 1) * 8 + (i + 1) % 8, (j + 1) * 8 + i) for j in range(len(q) - 1) for i in range(8)]
        return H._solid('cargador', v, f + [tuple(range(8)), tuple(range(len(q) * 8 - 1, (len(q) - 1) * 8 - 1, -1))])
    def f(hi):
        o = cut(body(hi, m['w'], m['d']), [box(0, py + 0.021, g.MZ + 0.005, m['w'] * 0.6, 0.012, m['d'] * 0.86)])
        # los nervios van clavados, sin soldar: la unión booleana fallaba según el largo
        return merge([o] + [body(True, m['w'] + 0.0028, m['d'] * 0.13, 5, q * m['d'], -1) for q in (-0.27, 0.0, 0.27)]) if hi else o
    return f


def mag_curve_base(g, py, t=0.0105):
    m = g.mag
    def f(hi):
        y, z, a = mag_curve(g, py)(20)[-1]
        o = box(0, 0, 0, m['w'] + 0.0044, t, m['d'] + 0.0068)
        if hi:
            cut(o, [box(s * (m['w'] / 2 + 0.0022), 0, -m['d'] * 0.3 + i * m['d'] * 0.1, 0.0016, t * 0.5, 0.0022) for s in SIDES for i in range(7)])
        return zf.place(o, (0, y - math.cos(a) * t * 0.36, z + math.sin(a) * t * 0.36), zf.rx(-a))
    return f


def cartridge(g, py, what, n=1, shell=False):
    """Primer cartucho en los labios del cargador."""
    m = g.mag; y = py + 0.0205; L = m['d'] * 0.84; r = min(0.0056, m['w'] * 0.215)
    if shell:
        r = m['w'] * 0.29
    z0 = g.MZ - L / 2 + 0.002
    def f(hi):
        k = 24 if hi else 10
        if what == 'case':
            if shell:
                return lathe([(z0, r * 1.06), (z0 + 0.002, r * 1.06), (z0 + 0.0024, r), (z0 + 0.012, r)], (0, y, 0), 'z', k)
            return lathe([(z0, r), (z0 + 0.0012, r), (z0 + 0.0014, r * 0.85), (z0 + 0.0024, r * 0.85), (z0 + 0.003, r), (z0 + L * 0.60, r * 0.94), (z0 + L * 0.66, r * 0.66), (z0 + L * 0.74, r * 0.66)], (0, y, 0), 'z', k)
        if shell:
            return lathe([(z0 + 0.0115, r * 0.98), (z0 + L - 0.002, r * 0.98), (z0 + L, r * 0.8)], (0, y, 0), 'z', k)
        return lathe([(z0 + L * 0.73, r * 0.60), (z0 + L * 0.85, r * 0.55), (z0 + L * 0.94, r * 0.36), (z0 + L, r * 0.12)], (0, y, 0), 'z', k)
    return f


def drum(g, py, R=0.060, h=0.036):
    """Tambor: tapas escalonadas, nervios radiales y llave de cuerda."""
    m = g.mag; cy = py - 0.030 - R; cz = g.MZ + 0.010
    def f(hi):
        n = 56 if hi else 26
        o = lathe([(-h, R * 0.86), (-h + 0.0040, R * 0.90), (-h + 0.0040, R * 0.955), (-h + 0.0080, R), (h - 0.0080, R), (h - 0.0040, R * 0.955), (h - 0.0040, R * 0.90), (h, R * 0.86)], (0, cy, cz), 'x', n)
        o = union(o, [box(0, py - 0.018, g.MZ, m['w'] + 0.004, 0.044, m['d'] + 0.004), box(0, py + 0.004, g.MZ, m['w'], 0.034, m['d'])])
        if hi:
            c = []
            for s in SIDES:
                c += [zf.place(prism(smooth([(R * 0.36, -0.0055, 0.002), (R * 0.74, -0.0085, 0.003), (R * 0.74, 0.0085, 0.003), (R * 0.36, 0.0055, 0.002)]), s * h - 0.0014, s * h + 0.0014), (0, cy, cz), zf.rx(a)) for a in np.linspace(0, H.TAU, 8, endpoint=False)]
            c += [zf.place(box(0, R, 0, h * 1.3, 0.0024, 0.0034), (0, cy, cz), zf.rx(a)) for a in np.linspace(0.3, H.TAU + 0.3, 30, endpoint=False)]
            o = cut(o, c)
        return cut(o, [box(0, py + 0.021, g.MZ + 0.004, m['w'] * 0.6, 0.012, m['d'] * 0.86)])
    return f


def drum_key(g, py, R=0.060, h=0.036):
    cy = py - 0.030 - R; cz = g.MZ + 0.010
    def f(hi):
        k = 28 if hi else 10
        o = union(cyl(h + 0.003, cy, cz, 0.0125, 0.0070, 'x', k), [zf.place(prism(smooth([(-0.021, -0.0045, 0.004), (0.021, -0.0045, 0.004), (0.021, 0.0045, 0.004), (-0.021, 0.0045, 0.004)]), h + 0.004, h + 0.0085), (0, cy, cz), zf.rx(0.5))])
        return merge([o] + [cyl(s * (h - 0.0015), cy + math.sin(a) * R * 0.80, cz + math.cos(a) * R * 0.80, 0.0028, 0.0050, 'x', 14 if hi else 6) for s in SIDES for a in np.linspace(0.39, H.TAU + 0.39, 8, endpoint=False)])
    return f


# ================================================================ miras metálicas
def rear_iron(z, base, hi_axis=0.037, w=0.0235, L=0.0270):
    """Alza abatible: base en `base` (cara superior del raíl)."""
    RT, ay = base + 0.0105, base + hi_axis
    def f(hi):
        o = prism([(z - L / 2, RT - 0.0040), (z + L / 2, RT - 0.0040), (z + L / 2, RT + 0.0045), (z + L * 0.25, RT + 0.0085), (z - L * 0.25, RT + 0.0085), (z - L / 2, RT + 0.0045)], -w / 2, w / 2)
        if hi:
            cut(o, [box(0, RT + 0.0085, z, 0.0110, 0.006, L * 0.7)])
        n = 40 if hi else 20
        ring = lathe([(z - 0.0019, 0.0092), (z + 0.0019, 0.0092)], (0, ay, 0), 'z', n)
        cut(ring, [lathe([(z - 0.004, 0.0072), (z + 0.004, 0.0072)], (0, ay, 0), 'z', n)])
        stem = prism([(-0.0042, RT + 0.003), (0.0042, RT + 0.003), (0.0026, ay - 0.0085), (-0.0026, ay - 0.0085)], z - 0.0022, z + 0.0022, 'z')
        return merge([o, ring, stem, cyl(0.0088, RT + 0.0068, z + 0.006, 0.0044, 0.0052, 'x', 20 if hi else 10), screw(w / 2, RT + 0.0008, z, 0.0030, 1, hi), screw(-w / 2, RT + 0.0008, z, 0.0030, -1, hi)])
    return f


def front_iron(z, base, ay, w=0.0225, L=0.0250, hood=False):
    """Punto de mira: la punta del poste queda en la línea de mira `ay`."""
    RT = base
    def f(hi):
        neck = ay - 0.0130
        o = prism([(z - L / 2, RT - 0.0040), (z + L / 2, RT - 0.0040), (z + L / 2, RT + 0.0045), (z + L * 0.25, RT + 0.0085), (z - L * 0.25, RT + 0.0085), (z - L / 2, RT + 0.0045)], -w / 2, w / 2)
        post = box(0, (neck + ay) / 2, z, 0.0022, ay - neck, 0.0024)
        stem = prism([(z - 0.0085, RT + 0.003), (z + 0.0085, RT + 0.003), (z + 0.0036, neck + 0.001), (z - 0.0036, neck + 0.001)], -0.0036, 0.0036)
        u = prism([(-0.0125, neck - 0.0010), (0.0125, neck - 0.0010), (0.0140, neck + 0.0120), (0.0120, neck + 0.0125), (0.0106, neck + 0.0016), (-0.0106, neck + 0.0016), (-0.0120, neck + 0.0125), (-0.0140, neck + 0.0120)], z - 0.0034, z + 0.0034, 'z')
        return merge([o, post, stem, u, screw(w / 2, RT + 0.0008, z, 0.0030, 1, hi)])
    return f


def folded(spec):
    """Miras plegadas: (z, base del raíl)."""
    def f(hi):
        out = []
        for z, b in spec:
            o = prism([(z - 0.0140, b + 0.0065), (z + 0.0140, b + 0.0065), (z + 0.0140, b + 0.0155), (z - 0.0110, b + 0.0167), (z - 0.0140, b + 0.0145)], -0.0118, 0.0118)
            if hi:
                cut(o, [box(0, b + 0.0175, z, 0.0100, 0.0036, 0.020)])
            out += [o, screw(0.0118, b + 0.0110, z, 0.0030, 1, hi)]
        return merge(out)
    return f


# ================================================================ bípode
def bipod(z, y, L=0.20):
    """Bípode plegado hacia delante bajo el guardamanos."""
    def f(hi):
        n = 18 if hi else 8
        out = [prism(smooth([(z - 0.016, y + 0.002), (z + 0.018, y + 0.002), (z + 0.016, y - 0.018, 0.004), (z - 0.012, y - 0.018, 0.004)]), -0.0145, 0.0145), cyl(0, y - 0.011, z + 0.004, 0.0055, 0.040, 'x', n)]
        for s in SIDES:
            x = s * 0.0165
            out += [lathe([(z + 0.002, 0.0062), (z + L * 0.55, 0.0062), (z + L * 0.56, 0.0074), (z + L * 0.61, 0.0074), (z + L * 0.62, 0.0045), (z + L * 0.95, 0.0045)], (x, y - 0.013, 0), 'z', n)]
        return merge(out)
    return f


def bipod_feet(z, y, L=0.20):
    def f(hi):
        n = 18 if hi else 8
        return merge([lathe([(z + L * 0.93, 0.0050), (z + L * 0.945, 0.0085), (z + L, 0.0092), (z + L * 1.015, 0.0060)], (s * 0.0165, y - 0.013, 0), 'z', n) for s in SIDES])
    return f


def sling(x, y, z):
    def f(hi):
        o = cyl(x, y, z, 0.0056, 0.0036, 'x', 28 if hi else 10)
        return cut(o, [cyl(x - 0.0012, y, z, 0.0036, 0.0036, 'x', 24)]) if hi else o
    return f
