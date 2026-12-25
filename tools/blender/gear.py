"""Equipo del soldado como relieves sobre superficies curvas.

Cada pieza es una losa: un contorno en (u, v) con una altura w(u, v), envuelta sobre una sección (torso, cintura, muslo).
La misma función se muestrea densa (para hornear) y ligera (para el juego), así que las dos coinciden siempre.
"""
import math

import numpy as np

import zf

PARTS = []  # dict(name, hi, low, mat, color, weight)


class Wrap:
    """Sección superelíptica alrededor de un eje. u = arco desde el frente (+ hacia la derecha), v = altura, w = hacia fuera."""

    def __init__(self, a, bf, bb, n=2.5, origin=(0, 0, 0), axis=(0, 1, 0), right=(1, 0, 0), taper=None):
        t = np.linspace(0, math.pi * 2, 1441)
        e = 2 / n
        s, c = np.sin(t), np.cos(t)
        x = np.sign(s) * np.abs(s) ** e * a
        z = np.sign(c) * np.abs(c) ** e * np.where(c >= 0, bf, bb)
        d = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(z)))])
        self.L = d[-1]
        self.d, self.x, self.z = d, x, z
        tx, tz = np.gradient(x, d), np.gradient(z, d)
        k = 9
        ker = np.ones(k) / k
        tx = np.convolve(np.r_[tx[-k:], tx, tx[:k]], ker, 'same')[k:-k]
        tz = np.convolve(np.r_[tz[-k:], tz, tz[:k]], ker, 'same')[k:-k]
        ln = np.hypot(tx, tz)
        self.nx, self.nz = -tz / ln, tx / ln
        self.o = np.asarray(origin, float)
        self.ax = np.asarray(axis, float) / np.linalg.norm(axis)
        r = np.asarray(right, float); r = r - self.ax * r.dot(self.ax); self.rt = r / np.linalg.norm(r)
        f = np.cross(self.rt, self.ax)
        self.fw = f if f[2] > 0 else -f
        self.taper = taper

    def at_x(self, x, back=False):
        """u del punto de la sección con esa x (delante o detrás)."""
        h = len(self.x) // 2
        q = self.x[: h // 2]
        u = float(np.interp(abs(x), q, self.d[: h // 2]))
        u = self.L / 2 - u if back else u
        return u if x >= 0 else -u

    def __call__(self, u, v, w):
        u = np.mod(u, self.L)
        x, z = np.interp(u, self.d, self.x), np.interp(u, self.d, self.z)
        nx, nz = np.interp(u, self.d, self.nx), np.interp(u, self.d, self.nz)
        # las normales deben apuntar hacia fuera
        sg = np.sign(nx * x + nz * z); sg[sg == 0] = 1
        nx, nz = nx * sg, nz * sg
        k = self.taper(v) if self.taper else 1.0
        x, z = x * k + nx * w, z * k + nz * w
        return self.o + self.rt * x[..., None] + self.ax * np.asarray(v)[..., None] + self.fw * z[..., None]


class Flat:
    """Superficie plana con marco propio (rot 3x3: columnas = u, v, w)."""

    def __init__(self, at, rot=np.eye(3)):
        self.o = np.asarray(at, float); self.r = np.asarray(rot, float)

    def __call__(self, u, v, w):
        return self.o + np.stack([u, v, w], -1) @ self.r.T


def _axis(a, b, step, edge):
    """Muestras de a..b con filas extra junto a los bordes (redondeo)."""
    e = [0, edge * 0.12, edge * 0.4, edge] if step < 0.004 else [0, edge * 0.3, edge]
    n = max(1, int(round((b - a - 2 * edge) / step)))
    mid = np.linspace(a + edge, b - edge, n + 1)
    return np.concatenate([a + np.array(e[:-1]), mid, b - np.array(e[:-1])[::-1]])


def slab(name, wrap, cu, cv, w, h, t, mat='vest', color=1.0, base=0.0, edge=0.006, relief=None, outline=None, step=(0.0022, 0.022), weight='chest', round_corner=0.0, sag=0.0, bow=0.0):
    """Losa de w x h x t centrada en (cu, cv). `relief(u, v)` suma altura en metros; `outline(v01)` escala el ancho por fila."""

    def build(st, tag):
        us = _axis(-w / 2, w / 2, st, min(edge, w * 0.3))
        vs = _axis(-h / 2, h / 2, st, min(edge, h * 0.3))
        U, V = np.meshgrid(us, vs)
        e = min(edge, w * 0.3, h * 0.3)
        du = np.clip((w / 2 - np.abs(U)) / e, 0, 1)
        dv = np.clip((h / 2 - np.abs(V)) / e, 0, 1)
        prof = np.sqrt(np.clip(1 - (1 - du) ** 2, 0, 1)) * np.sqrt(np.clip(1 - (1 - dv) ** 2, 0, 1))
        H = t * prof
        if bow:
            H = H + bow * (1 - (2 * U / w) ** 2) * (1 - (2 * V / h) ** 2)
        if relief is not None:
            H = H + relief(U, V) * np.minimum(prof * 1.6, 1)
        U2 = U.copy()
        V2 = V.copy()
        if outline is not None:
            U2 = U * outline(V / h + 0.5)
        if round_corner:
            r = round_corner
            ex = np.clip(np.abs(U) - (w / 2 - r), 0, None) / r
            ey = np.clip(np.abs(V) - (h / 2 - r), 0, None) / r
            # cuadrado -> esquina redondeada
            sx = np.where(ey > 0, 1 - (1 - np.sqrt(np.clip(1 - ey ** 2 * 0.5, 0, 1))) * 1.0, 1)
            sy = np.where(ex > 0, 1 - (1 - np.sqrt(np.clip(1 - ex ** 2 * 0.5, 0, 1))) * 1.0, 1)
            U2 = np.sign(U2) * (np.abs(U2) - ex * r * (1 - sx)); V2 = np.sign(V) * (np.abs(V) - ey * r * (1 - sy))
        if sag:
            V2 = V2 - sag * (1 - (2 * U / w) ** 2)
        P = wrap(U2 + cu, V2 + cv, H + base)
        # faldón: el borde baja hasta la superficie
        ny, nx = U.shape
        rim = [(0, i) for i in range(nx)] + [(j, nx - 1) for j in range(1, ny)] + [(ny - 1, i) for i in range(nx - 2, -1, -1)] + [(j, 0) for j in range(ny - 2, 0, -1)]
        ri = np.array([a * nx + b for a, b in rim])
        PB = wrap((U2 + cu).ravel()[ri], (V2 + cv).ravel()[ri], np.full(len(ri), base - 0.004))
        verts = np.concatenate([P.reshape(-1, 3), PB])
        F = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
        m = nx * ny
        n = len(ri)
        F += [(int(ri[i]), m + i, m + (i + 1) % n, int(ri[(i + 1) % n])) for i in range(n)]
        o = zf.mesh_object(f'{name}.{tag}', verts, F)
        # orientación: la cara de arriba debe mirar hacia fuera
        c = zf.coords(o)
        nrm = zf.normals(o)[(ny // 2) * nx + nx // 2]
        q = wrap(np.array([cu]), np.array([cv]), np.array([1.0]))[0] - wrap(np.array([cu]), np.array([cv]), np.array([0.0]))[0]
        if nrm.dot(q) < 0:
            o.data.flip_normals()
        del c
        # UV en metros: la propia (u, v), con el faldón hacia fuera
        uv = np.concatenate([np.stack([U.ravel(), V.ravel()], 1), np.stack([U.ravel()[ri] + np.sign(U.ravel()[ri]) * 0.008 * (np.abs(U.ravel()[ri]) > w / 2 - 1e-6), V.ravel()[ri] + np.sign(V.ravel()[ri]) * 0.008 * (np.abs(V.ravel()[ri]) > h / 2 - 1e-6)], 1)])
        set_uv(o, uv)
        return o

    return add(name, build(step[0], 'hi'), build(step[1], 'low'), mat, color, weight)


def set_uv(o, uv):
    me = o.data
    lay = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    idx = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', idx)
    lay.data.foreach_set('uv', uv[idx].astype(np.float32).ravel())


def add(name, hi, low, mat, color=1.0, weight='chest', unwrap=False):
    c = (color, color, color) if np.isscalar(color) else tuple(color)
    PARTS.append(dict(name=name, hi=hi, low=low, mat=mat, color=c, weight=weight, unwrap=unwrap))
    return PARTS[-1]


def ribbon(name, path, nrm, width, t, mat='vest', color=0.8, weight='chest', step=(0.003, 0.022), relief=None):
    """Cinta plana a lo largo de una polilínea suavizada; `nrm` = normal en cada punto."""
    path = np.asarray(path, float); nrm = np.asarray(nrm, float)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    rows = np.column_stack([d, path, nrm])

    class W:
        def __call__(self, u, v, w):
            r = zf.resample(rows, 0.002)
            q = np.clip(np.asarray(v) + d[-1] / 2, 0, d[-1])
            p = np.stack([np.interp(q, r[:, 0], r[:, i]) for i in (1, 2, 3)], -1)
            n = np.stack([np.interp(q, r[:, 0], r[:, i]) for i in (4, 5, 6)], -1)
            q2 = np.clip(q + 0.002, 0, d[-1]); q1 = np.clip(q - 0.002, 0, d[-1])
            tan = np.stack([np.interp(q2, r[:, 0], r[:, i]) - np.interp(q1, r[:, 0], r[:, i]) for i in (1, 2, 3)], -1)
            tan /= np.linalg.norm(tan, axis=-1, keepdims=True)
            n -= tan * (n * tan).sum(-1, keepdims=True); n /= np.linalg.norm(n, axis=-1, keepdims=True)
            side = np.cross(tan, n)
            return p + side * np.asarray(u)[..., None] + n * np.asarray(w)[..., None]

    return slab(name, W(), 0, 0, width, d[-1], t, mat, color, edge=min(0.003, t), step=step, weight=weight, relief=relief)


# ------------------------------------------------------------------ relieves
def g(x, s):
    return np.exp(-(x / s) ** 2)


def binding(w, h, bw=0.009, up=0.0014):
    """Ribete cosido en el borde, con pespunte."""
    def f(u, v):
        d = np.minimum(w / 2 - np.abs(u), h / 2 - np.abs(v))
        s = np.where(w / 2 - np.abs(u) < h / 2 - np.abs(v), v, u)
        return up * (1 - zf.smoothstep(bw - 0.001, bw + 0.0005, d)) - 0.0007 * g(d - bw * 0.72, 0.0009) * (0.4 + 0.6 * (np.sin(s * 1400) > -0.2))
    return f


def molle(rows, w, pitch=0.038, bw=0.0125, up=0.0026, margin=0.012):
    """Cinchas MOLLE: abultan entre costuras."""
    def f(u, v):
        out = np.zeros_like(u)
        k = np.abs(np.cos(u / pitch * math.pi))  # 0 en la costura
        ins = zf.smoothstep(w / 2 - margin + 0.004, w / 2 - margin, np.abs(u))
        for y in rows:
            b = zf.smoothstep(bw + 0.0008, bw - 0.0006, np.abs(v - y)) * ins
            out = np.maximum(out, b * (0.0011 + (up - 0.0011) * np.minimum(1, k * 2.2)) - 0.0005 * b * g(np.mod(u + pitch / 2, pitch) - pitch / 2, 0.0012))
        return out
    return f


def crumple(seed, amp=0.0016, lo=20, hi=90):
    """Tela rellena: ondulación suave e irregular."""
    rng = np.random.default_rng(seed)
    k = [(rng.uniform(0, math.pi), rng.uniform(lo, hi), rng.uniform(0, 6.28)) for _ in range(12)]
    def f(u, v):
        s = sum(np.sin((u * math.cos(a) + v * math.sin(a)) * q + p) for a, q, p in k) / math.sqrt(12)
        return amp * s
    return f


def both(*fs):
    return lambda u, v: sum(f(u, v) for f in fs)


def stitch(lines, depth=0.0009, s=0.0011):
    """Pespuntes: [('u'|'v', posición, desde, hasta)]"""
    def f(u, v):
        o = np.zeros_like(u)
        for ax, at, a, b in lines:
            d, l = (u - at, v) if ax == 'u' else (v - at, u)
            o -= depth * g(d, s) * (l > a) * (l < b) * (0.45 + 0.55 * (np.sin(l * 1400) > -0.2))
        return o
    return f


def step_up(ax, at, h, sign=1, soft=0.0012):
    """Escalón (solapa): sube `h` más allá de `at`."""
    return lambda u, v: h * zf.smoothstep(at - soft, at + soft, (u if ax == 'u' else v)) if sign > 0 else h * (1 - zf.smoothstep(at - soft, at + soft, (u if ax == 'u' else v)))
