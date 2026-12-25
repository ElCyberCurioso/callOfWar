"""Cargadores ampliados de cada arma.  -> art/build/cargadores.blend    (todo: bash tools/blender/pack.sh cargadores size=2048)

Un grupo por arma (`ampliado_<arma>`), con las medidas de guns.py y el largo x1.6 que usa el juego (magModOf en bodies.ts). El
origen es el del arma: el juego los pone en el mismo sitio que el cargador normal. La ametralladora de cinta lleva además su caja mediana.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import zf
import hard as H
import gun_parts as G
from hard import box, cut, cyl, lathe, merge, prism, slot, text
from gun_parts import PI, SIDES, rloft, smooth
from pack import Pack

K = 1.6
P = Pack('cargadores', step=0.6, finishes=dict(oliva=((0.062, 0.070, 0.038), 0.62, 0.0, 'polymer'), tan=((0.215, 0.165, 0.096), 0.68, 0.0, 'polymer')))


class M:
    """Lo que las funciones de gun_parts leen de un arma."""
    def __init__(self, MZ, **mag):
        self.MZ, self.mag = MZ, mag


#            z del cargador, boca, largo, ancho, fondo, inclinación, tipo, material
W = dict(
    halcyon_g3=(0.074, -0.058, 0.07 + 20 * 0.0028, 0.026, 0.068, 0.06, 'waffle', 'mag'),
    ax14=(0.074, -0.058, 0.154, 0.022, 0.060, 0.06, 'curved', 'mag'),
    vectoris=(0.080, -0.062, 0.05 + 24 * 0.004, 0.026, 0.072, 0.04, 'poly', 'pblack'),
    sentinel_sd8=(0.080, -0.062, 0.05 + 15 * 0.004, 0.026, 0.072, 0.04, 'waffle', 'mag'),
    longinus_sa50=(0.040, -0.062, 0.045 + 8 * 0.004, 0.030, 0.085, 0.0, 'waffle', 'mag'),
    atlas_r=(0.040, -0.062, 0.045 + 5 * 0.004, 0.030, 0.085, 0.0, 'waffle', 'mag'),
    corvus_c5=(0.078, -0.048, 0.06 + 25 * 0.003, 0.026, 0.066, 0.14, 'poly', 'pblack'),
    phantom_12=(0.085, -0.054, 0.05 + 8 * 0.008, 0.036, 0.075, 0.10, 'shell', 'pblack'),
    vx9=(0.055, -0.054, 0.06 + 30 * 0.0032, 0.021, 0.036, 0.05, 'waffle', 'mag'),
    wraith_5=(0.055, -0.054, 0.06 + 32 * 0.0032, 0.021, 0.036, 0.05, 'curved', 'mag'),
    nox_s7=(0.058, -0.082, 0.07 + 25 * 0.003, 0.022, 0.038, 0.0, 'waffle', 'mag'),
    kestrel_v=(-0.160, -0.068, 0.07 + 30 * 0.0028, 0.024, 0.066, 0.08, 'poly', 'pblack'),
)

for name, (mz, py, L, w, d, tilt, kind, mat) in W.items():
    g = M(mz, len=L * K, w=w, d=d, tilt=tilt); s = 'ampliado_' + name
    if kind == 'curved':
        g.mag['tilt'] = tilt - 0.06        # la misma curva, más repartida
        P.part(s, s, mat, G.mag_curved(g, py), 0.0006)
        P.part(s + '_base', s, 'pblack', G.mag_curve_base(g, py), 0.0010, density=0.7)
    else:
        P.part(s, s, mat, G.mag_box(g, py, waffle=kind == 'waffle', windows=5 if kind != 'waffle' else 0), 0.0007)
        P.part(s + '_base', s, 'pblack', G.mag_base(g, py), 0.0010, density=0.7)
    shell = kind == 'shell'
    P.part(s + '_vaina', s, 'brass', G.cartridge(g, py, 'case', shell=shell), 0.0002, density=0.8)
    P.part(s + '_bala', s, 'redhull' if shell else 'copper', G.cartridge(g, py, 'bullet', shell=shell), 0.0002, density=0.8)


# ================================================================ cajas de cinta y tambor
def belt_box(name, bw, bh, count):
    py, bx, z = -0.055, -0.012, 0.075
    def can(hi):
        n = 7 if hi else 3
        o = rloft([(-py + 0.004, bw, 0.120, z, 0.0100), (-py + bh - 0.012, bw, 0.120, z, 0.0100), (-py + bh + 0.003, bw - 0.006, 0.114, z, 0.0100)], n, 'y')
        zf.set_coords(o, zf.coords(o) * np.array([1, -1, 1]) + np.array([bx, 0, 0])); zf.recalc(o)
        return cut(o, [slot(bx + s * bw / 2, py - bh * 0.53, z + q, bh * 0.64, 0.0090, 0.0030, 'x', 'y') for s in SIDES for q in (-0.036, -0.012, 0.012, 0.036)]) if hi else o
    P.part(name, name, 'oliva', can, 0.0010, angle=40, engrave=lambda: [text(count, 0.0140, 0.0008, (bx - bw / 2, py - 0.0130, z), -1)])
    P.part(name + '_tapa', name, 'oliva', lambda hi: zf.place(box(0, 0, 0, bw + 0.0055, 0.0110, 0.1255), (bx, py - 0.0062, z)), 0.0022)
    P.part(name + '_pestillo', name, 'steel', lambda hi: merge([box(bx, py - 0.018, z + 0.0625, 0.016, 0.026, 0.0040), cyl(bx, py - 0.008, z + 0.0645, 0.0024, 0.020, 'x', 14 if hi else 6)]), 0.0006)
    belt = [(bx - 0.0330 - math.sin(i / 8 * PI) * 0.0100 + 0.010 * i / 8, py + 0.001 + i / 8 * (0.0100 - py)) for i in range(9)]
    def rounds(case):
        def f(hi):
            k = 14 if hi else 7; r = 0.0050
            p = [(z - 0.028, r), (z - 0.0265, r), (z - 0.0262, r * 0.84), (z - 0.0250, r * 0.84), (z - 0.0245, r), (z + 0.010, r * 0.95), (z + 0.015, r * 0.66), (z + 0.019, r * 0.66)] if case else [(z + 0.0185, r * 0.62), (z + 0.026, r * 0.52), (z + 0.031, r * 0.30), (z + 0.034, r * 0.08)]
            return merge([lathe(p, (x, y, 0), 'z', k) for x, y in belt])
        return f
    P.part(name + '_vainas', name, 'brass', rounds(True), 0)
    P.part(name + '_balas', name, 'copper', rounds(False), 0)
    P.part(name + '_eslabones', name, 'steel', lambda hi: merge([cut(cyl(x, y, z - 0.006, 0.0062, 0.012, 'z', 16 if hi else 8), [cyl(x, y, z - 0.006, 0.0049, 0.02, 'z', 16 if hi else 8)]) for x, y in belt]), 0)


belt_box('mediana_bastion_lm5', 0.0700, 0.1150, '115')
belt_box('ampliado_bastion_lm5', 0.0910, 0.1300, '160')

g = M(0.075, len=0.1, w=0.03, d=0.07, tilt=0.0)
for s, R, n in (('mediana_anvil_hg', 0.0650, '86'), ('ampliado_anvil_hg', 0.0730, '120')):
    P.part(s, s, 'mag', G.drum(g, -0.055, R), 0.0010, angle=35, engrave=lambda R=R, n=n: [text(n, 0.0150, 0.0008, (-0.036, -0.055 - 0.030 - R, 0.085), -1)])
    P.part(s + '_llave', s, 'steel', G.drum_key(g, -0.055, R), 0.0005)
    P.part(s + '_vaina', s, 'brass', G.cartridge(g, -0.055, 'case'), 0.0002)
    P.part(s + '_bala', s, 'copper', G.cartridge(g, -0.055, 'bullet'), 0.0002)

P.save()
