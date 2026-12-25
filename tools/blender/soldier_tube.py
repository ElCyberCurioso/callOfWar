"""Tubo a lo largo de una polilínea (cordones, cables, varillas)."""
import math

import numpy as np
import zf


def tube(path, r, nu=8):
    path = np.asarray(path, float)
    V, F = [], []
    for i, p in enumerate(path):
        t = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]; t /= np.linalg.norm(t)
        a = np.cross(t, (0, 1, 0.3)); a /= np.linalg.norm(a); b = np.cross(t, a)
        V += [p + (a * math.cos(q) + b * math.sin(q)) * r for q in np.linspace(0, math.tau, nu, endpoint=False)]
    for j in range(len(path) - 1):
        F += [(j * nu + i, j * nu + (i + 1) % nu, (j + 1) * nu + (i + 1) % nu, (j + 1) * nu + i) for i in range(nu)]
    F += [tuple(range(nu)), tuple((len(path) - 1) * nu + i for i in range(nu))]
    o = zf.mesh_object('tubo', V, F); zf.recalc(o)
    return o
