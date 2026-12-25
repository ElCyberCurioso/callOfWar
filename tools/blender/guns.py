"""Las 17 armas que no son el AX-14, paso 1: piezas (alta y juego).  -> art/build/<arma>.blend

    -- arma=halcyon_g3

Mismo origen y ejes que rifle.py: gatillo a la altura del ánima, +Z hacia la boca. Cada receta elige piezas de
gun_parts.py y añade las propias. Los grupos son los que pide client/src/render/weapon/bodies.ts.
"""
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
import hard as H
import gun_parts as P
from gun_parts import PI, SIDES, Gun, rloft, rr, smooth
from hard import arc, box, cut, cyl, lathe, loft, merge, prism, rail, roll, screw, slot, sweep, text, union

T0 = time.time()
NAME = zf.arg('arma', 'halcyon_g3')
zf.reset()

# acabados propios: (color lineal, rugosidad, metal, tipo). Lo que no se nombra sale de materials.gun()
TAN, OLIVE, BLACK = (0.215, 0.165, 0.096), (0.062, 0.070, 0.038), (0.022, 0.022, 0.024)
FIN = dict(
    halcyon_g3=dict(body=((0.105, 0.115, 0.130), 0.42, 0.92, 'alu'), poly=(BLACK, 0.62, 0, 'polymer'), grip=(BLACK, 0.74, 0, 'grip')),
    vectoris=dict(body=((0.066, 0.071, 0.080), 0.44, 0.92, 'alu'), poly=(TAN, 0.68, 0, 'polymer'), grip=(TAN, 0.76, 0, 'grip')),
    sentinel_sd8=dict(body=((0.048, 0.051, 0.055), 0.44, 0.92, 'alu')),
    longinus_sa50=dict(body=(TAN, 0.50, 0.55, 'alu'), poly=(BLACK, 0.62, 0, 'polymer'), grip=(BLACK, 0.74, 0, 'grip')),
    corvus_c5=dict(body=(TAN, 0.50, 0.55, 'alu'), poly=(BLACK, 0.62, 0, 'polymer'), grip=(BLACK, 0.74, 0, 'grip')),
    phantom_12=dict(body=((0.040, 0.042, 0.045), 0.44, 0.92, 'alu')),
    vx9=dict(body=((0.046, 0.048, 0.052), 0.42, 0.92, 'alu'), poly=((0.030, 0.031, 0.033), 0.64, 0, 'polymer'), grip=((0.030, 0.031, 0.033), 0.75, 0, 'grip')),
    wraith_5=dict(body=((0.082, 0.080, 0.058), 0.48, 0.55, 'alu'), poly=(TAN, 0.68, 0, 'polymer'), grip=(TAN, 0.76, 0, 'grip')),
    nox_s7=dict(body=((0.044, 0.049, 0.057), 0.58, 0, 'polymer'), poly=(BLACK, 0.66, 0, 'polymer'), grip=(BLACK, 0.76, 0, 'grip')),
    kestrel_v=dict(body=(OLIVE, 0.58, 0, 'polymer'), poly=(BLACK, 0.64, 0, 'polymer'), grip=(BLACK, 0.76, 0, 'grip')),
    atlas_r=dict(body=((0.052, 0.064, 0.034), 0.50, 0.55, 'alu'), poly=(BLACK, 0.62, 0, 'polymer'), grip=(BLACK, 0.74, 0, 'grip')),
    striker_m3=dict(body=((0.072, 0.074, 0.080), 0.36, 1.0, 'steel')),
    bastion_lm5=dict(body=((0.066, 0.076, 0.034), 0.50, 0.55, 'alu'), poly=(BLACK, 0.62, 0, 'polymer'), grip=(BLACK, 0.74, 0, 'grip'), mag=(OLIVE, 0.62, 0, 'polymer')),
    anvil_hg=dict(body=((0.092, 0.100, 0.112), 0.44, 0.92, 'alu'), poly=((0.150, 0.125, 0.074), 0.68, 0, 'polymer'), grip=((0.150, 0.125, 0.074), 0.76, 0, 'grip')),
    sparrow_p9=dict(body=((0.046, 0.048, 0.052), 0.36, 0.95, 'steel'), poly=((0.030, 0.031, 0.033), 0.62, 0, 'polymer'), grip=((0.030, 0.031, 0.033), 0.72, 0, 'grip')),
    raven_k2=dict(body=((0.115, 0.088, 0.055), 0.40, 0.92, 'alu')),
    hades_44=dict(body=((0.300, 0.305, 0.312), 0.27, 1.0, 'steel')),
)


# ================================================================ medidas (longParams de bodies.ts)
def rifle(L, mag, quad='quad', curved=False):
    h = quad == 'heavy'
    return Gun(length=L, butt=0.34, Z0=-0.115, Z1=0.15, TOP=0.03, BOT=-0.042, HW=0.012, MZ=0.074, GZ=-0.035, bd=0.019 if h else 0.016, frac=0.7, hs=0.052 if h else 0.044,
               mag=dict(len=0.07 + mag * 0.0028, w=0.022 if curved else 0.026, d=0.06 if curved else 0.068, tilt=0.06))


def dmr(L, mag):
    return Gun(length=L, butt=0.36, Z0=-0.125, Z1=0.165, TOP=0.033, BOT=-0.046, HW=0.0135, MZ=0.08, GZ=-0.035, bd=0.019, frac=0.8, hs=0.048, mag=dict(len=0.05 + mag * 0.004, w=0.026, d=0.072, tilt=0.04))


def smg(L, mag):
    return Gun(length=L, butt=0.29, Z0=-0.075, Z1=0.13, TOP=0.027, BOT=-0.032, HW=0.0135, MZ=0.055, GZ=-0.035, bd=0.014, frac=0.86, hs=0.04, mag=dict(len=0.06 + mag * 0.0032, w=0.021, d=0.036, tilt=0.05))


def sniper(L, mag):
    return Gun(length=L, butt=0.42, Z0=-0.13, Z1=0.13, TOP=0.024, BOT=-0.046, HW=0.017, MZ=0.04, GZ=-0.06, bd=0.022, frac=0.55, hs=0.05, mag=dict(len=0.045 + mag * 0.004, w=0.03, d=0.085, tilt=0.0))


def lmg(L):
    return Gun(length=L, butt=0.38, Z0=-0.15, Z1=0.19, TOP=0.046, BOT=-0.055, HW=0.024, MZ=0.075, GZ=-0.045, bd=0.021, frac=0.58, hs=0.058, mag=dict(len=0.1, w=0.03, d=0.07, tilt=0.0))


# ================================================================ conjuntos
def marks(g, name, cal, w, y, z, size=0.0100, low=None, small=True):
    """Grabados a ambos lados."""
    def f():
        t = [text(name, size, 0.0008, (-w, y, z), -1), text(name, size, 0.0008, (w, y, z), 1)]
        if small:
            t.append(text('ZERO FRONT ARMS', 0.0048, 0.0007, (-w, y - size * 1.02, z), -1))
        if low:
            t.append(text(low, 0.0050, 0.0006, (-g.HW - 0.0009, g.BOT + 0.022, g.Z0 + 0.060), -1))
        return t
    return f


def ar_receiver(g, name, cal, ribs=0, mono=False, square=False):
    w = g.HW + 0.0009; m = g.mag
    wm = max(w, m['w'] / 2 + 0.0024) + 0.0016
    g.part('cajon_sup', 'fijo', 'body', P.ar_upper(g, ribs, mono), engrave=lambda: [text(cal, 0.0055, 0.0006, (-g.HW, 0.0135, 0.030), -1)] if not ribs else [text(cal, 0.0055, 0.0006, (g.HW, 0.0135, 0.105), 1)])
    g.part('rail_cajon', 'fijo', 'dark', lambda hi: rail(g.Z0 + 0.002, g.Z1 - 0.0005, g.TOP - 0.0004, hi), 0.0005)
    g.part('ventana', 'fijo', 'body', P.port_frame(g.HW + 0.0004, 0.0095, 0.038, 0.0565, 0.0148))
    g.part('empujador', 'fijo', 'steel', P.assist(g), 0.0003)
    g.part('guardapolvo', 'fijo', 'steel', P.dust_cover(g), 0.0003)
    a0, a1 = g.MZ - m['d'] / 2 - 0.0072, g.MZ + m['d'] / 2 + 0.0085
    g.part('cajon_inf', 'fijo', 'body', P.ar_lower(g, square), engrave=None if square else marks(g, name, cal, wm, g.BOT + 0.0075, (a0 + a1) / 2, 0.0088, 'ZF 01' + str(1000 + sum(map(ord, name)))))
    if square:
        g.part('placa_marca', 'fijo', 'body', lambda hi: box(0, g.BOT + 0.0125, g.GZ - 0.022, 2 * w + 0.0010, 0.0105, 0.034), 0.0005, engrave=lambda: [text(name, 0.0062, 0.0007, (s * (w + 0.0005), g.BOT + 0.0125, g.GZ - 0.022), s) for s in SIDES])
    g.part('orejas', 'fijo', 'body', P.ears(g), 0.0005)
    g.part('pasadores', 'fijo', 'steel', P.pins(g, [(g.Z0 + 0.022, -0.018, 0.0040), (g.Z1 - 0.024, -0.018, 0.0040), (0.006, g.BOT + 0.019, 0.0024), (-0.019, g.BOT + 0.021, 0.0024)], w + 0.0008), 0)
    g.part('mandos', 'fijo', 'steel', P.controls(g), 0.0004)
    g.part('guardamonte', 'fijo', 'body', P.guard(g), 0.0006)
    g.part('gatillo', 'gatillo', 'bare', P.trigger(g), 0.0005)
    g.part('cerrojo', 'cerrojo', 'bare', P.carrier(g.HW - 0.0010, 0.0095, 0.040, 0.066, 0.0072), 0.0004)
    g.part('palanca', 'palanca', 'dark', P.t_handle(g), 0.0006)


def ar_furniture(g, style='ergo'):
    g.part('empunadura', 'empunadura', 'grip', P.grip(g, style=style), 0.0010, angle=50)
    g.part('talon', 'empunadura', 'pblack', P.grip_plate(g), 0.0008)


def mags(g, py, kind='poly', mat='mag', base='pblack', what=None):
    if kind == 'curved':
        g.part('cargador', 'cargador', mat, P.mag_curved(g, py), 0.0006)
        g.part('base_cargador', 'cargador', base, P.mag_curve_base(g, py), 0.0010)
        g.part('base_plus', 'base_plus', base, P.mag_curve_base(g, py, 0.0240), 0.0012)
    else:
        g.part('cargador', 'cargador', mat, P.mag_box(g, py, waffle=kind == 'waffle', windows=3 if kind == 'poly' else 0), 0.0007)
        g.part('base_cargador', 'cargador', base, P.mag_base(g, py), 0.0010)
        g.part('base_plus', 'base_plus', base, P.base_plus(g, py), 0.0012)
    shell = what == 'shell'
    g.part('vaina', 'cargador', 'brass', P.cartridge(g, py, 'case', shell=shell), 0.0002)
    g.part('bala', 'cargador', 'redhull' if shell else 'copper', P.cartridge(g, py, 'bullet', shell=shell), 0.0002)


def irons(g, zr, zf_, base=None, L=0.025):
    ay = g.TOP + 0.037
    g.part('alza', 'miras', 'dark', P.rear_iron(zr, g.TOP), 0.0004)
    g.part('punto_mira', 'miras', 'dark', P.front_iron(zf_, base if base is not None else g.TOP + 0.0105, ay, L=L), 0.0004)
    g.part('miras_plegadas', 'miras_plegadas', 'dark', P.folded([(zr, g.TOP), (zf_, (base - 0.0105) if base is not None else g.TOP)]), 0.0006)


def quad_guard(g, covers=True, T=None):
    q = -g.hs * 0.43; S = g.S * 0.88
    g.part('guardamanos', 'fijo', 'body', P.hg_quad(g), 0.0007)
    if T is None:
        g.part('rail_guardamanos', 'fijo', 'dark', lambda hi: rail(g.Z1 + 0.0015, g.HG1 - 0.002, g.TOP - 0.0004, hi), 0.0005)
    g.part('rail_lados', 'fijo', 'dark', P.side_rails(g), 0.0004)
    if covers:
        z1 = max(g.HG1 - 0.070, g.Z1 + 0.05)
        for n, a, x, y in (('der', -PI / 2, S - 0.0002, 0.0), ('izq', PI / 2, -S + 0.0002, 0.0), ('inf', PI, 0, q + 0.0002)):
            g.part('cubierta_' + n, 'cubiertas', 'poly', P.rail_cover(g, a, x, y, g.Z1 + 0.012, z1), 0.0010)


def cannon(g, **k):
    g.part('canon', 'canon', 'steel', P.barrel(g, **{a: b for a, b in k.items() if a != 'reg'}), 0.0004)
    g.part('bloque_gas', 'canon', 'steel', P.gas_block(g, min(0.022, g.TOP - 0.006), k.get('reg', False)), 0.0006)
    g.part('anima', 'canon', 'void', P.bore(g.MUZ + 0.0012, 0, g.bd * 0.24), 0)


def device(g, f, mat='steel'):
    g.part('bocacha', 'apagallamas', mat, f, 0.0005)


# ================================================================ fusiles de patrón AR
def halcyon_g3():
    g = rifle(0.98, 20, 'heavy')
    ar_receiver(g, 'HALCYON G3', 'CAL. 7.62 mm', ribs=2, square=True)
    g.part('guardamanos', 'fijo', 'body', P.hg_heavy(g), 0.0008)
    g.part('rail_guardamanos', 'fijo', 'dark', lambda hi: rail(g.Z1 + 0.0015, g.HG1 - 0.002, g.TOP - 0.0004, hi), 0.0005)
    g.part('pie_bipode', 'fijo', 'dark', lambda hi: merge([box(0, -0.037, g.HG1 - 0.030, 0.026, 0.010, 0.030), cyl(0, -0.046, g.HG1 - 0.030, 0.0060, 0.014, 'y', 20 if hi else 8)]), 0.0012)
    cannon(g, reg=True)
    device(g, P.muzzle_cage(g))
    ar_furniture(g, 'plain')
    top = g.TOP - 0.012
    g.part('tubo_culata', 'culata', 'dark', P.buffer_tube(g, top - 0.012), 0.0005)
    g.part('culata', 'culata', 'poly', P.stock_precision(g, top), 0.0016, angle=30)
    g.part('carrillera', 'culata', 'grip', P.cheek(g, top + 0.001, g.BUTT + 0.050, g.Z0 - 0.090), 0.0010, angle=50)
    g.part('ajuste', 'culata', 'steel', P.cheek_posts(g, top + 0.002, g.BUTT + 0.050, g.Z0 - 0.090, 0.038), 0.0004)
    g.part('placa', 'culata', 'steel', P.butt_plate(g, top, top - 0.124, 0.036), 0.0006)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.001, top - 0.126, 0.038), 0.0018)
    mags(g, g.BOT - 0.016, 'waffle')
    irons(g, g.Z0 + 0.03, g.HG1 - 0.03)
    return g


def vectoris():
    g = dmr(0.95, 24)
    ar_receiver(g, 'VECTORIS', 'CAL. 6.5 mm', mono=True)
    quad_guard(g)
    cannon(g, reg=True)
    device(g, P.muzzle_brake(g, 0.075, 'box'))
    ar_furniture(g, 'ergo')
    top = g.TOP - 0.012
    g.part('tubo_culata', 'culata', 'dark', P.buffer_tube(g, top - 0.012), 0.0005)
    g.part('culata', 'culata', 'poly', P.stock_a2(g, top), 0.0014, angle=40)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.001, top - 0.111, 0.0350), 0.0016)
    g.part('anilla', 'culata', 'steel', P.sling(-0.0178, top - 0.082, g.BUTT + 0.075), 0.0003)
    mags(g, g.BOT - 0.016, 'poly', 'pblack')
    irons(g, g.Z0 + 0.03, g.HG1 - 0.03)
    return g


def spine(g, y0, z0, z1, w=0.0075):
    """Nervio que sube del guardamanos tubular hasta el raíl."""
    def f(hi):
        o = prism([(-w - 0.002, y0), (w + 0.002, y0), (w, g.TOP), (-w, g.TOP)], z0, z1, 'z')
        n = max(1, int((z1 - z0) / 0.045)); p = (z1 - z0) / n
        return cut(o, [slot(0, (y0 + g.TOP) / 2 + 0.001, z0 + p * (i + 0.5), 0.028, max(0.003, (g.TOP - y0) * 0.42), 0.06) for i in range(n)])
    return f


def sentinel_sd8():
    g = dmr(1.02, 12)
    ar_receiver(g, 'SENTINEL SD-8', 'CAL. 7.62 mm')
    r = g.hs * 0.47
    g.part('guardamanos', 'fijo', 'body', P.hg_slim(g, r=r), 0.0006)
    g.part('nervio', 'fijo', 'body', spine(g, r - 0.0015, g.Z1 + 0.0015, g.HG1 - 0.006), 0.0005)
    g.part('rail_guardamanos', 'fijo', 'dark', lambda hi: rail(g.Z1 + 0.0015, g.HG1 - 0.006, g.TOP - 0.0004, hi), 0.0005)
    g.part('tuerca', 'fijo', 'dark', P.barrel_nut(g.Z1 + 0.003, r + 0.0010), 0.0004)
    cannon(g, flutes=6)
    device(g, P.muzzle_brake(g, 0.075, 'round'))
    ar_furniture(g, 'finger')
    top = g.TOP - 0.012
    g.part('tubo_culata', 'culata', 'dark', P.buffer_tube(g, top - 0.012), 0.0005)
    g.part('culata', 'culata', 'body', P.stock_skeleton(g, top, g.Z0 - 0.020), 0.0012)
    g.part('carrillera', 'culata', 'poly', P.cheek(g, top + 0.001, g.BUTT + 0.045, g.Z0 - 0.085, 0.0310, h=0.0130), 0.0010, angle=50)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.003, top - 0.113, 0.0330), 0.0016)
    mags(g, g.BOT - 0.016, 'waffle')
    irons(g, g.Z0 + 0.03, g.Z1 - 0.01)
    return g


def longinus_sa50():
    g = sniper(1.10, 10)
    ar_receiver(g, 'LONGINUS SA-50', 'CAL. 12.7 mm', ribs=2, square=True)
    quad_guard(g)
    g.part('bipode', 'bipode', 'dark', P.bipod(g.HG1 - 0.12, -g.hs * 0.43 - 0.011, 0.21), 0.0006)
    g.part('patas', 'bipode', 'rubber', P.bipod_feet(g.HG1 - 0.12, -g.hs * 0.43 - 0.011, 0.21), 0.0004)
    cannon(g, flutes=8, reg=True)
    device(g, P.muzzle_brake(g, 0.075, 'box'))
    ar_furniture(g, 'ergo')
    top = g.TOP - 0.012
    g.part('tubo_culata', 'culata', 'dark', P.buffer_tube(g, top - 0.012), 0.0005)
    g.part('culata', 'culata', 'body', P.stock_skeleton(g, top, g.Z0 - 0.020, 0.028), 0.0012)
    g.part('carrillera', 'culata', 'poly', P.cheek(g, top + 0.004, g.BUTT + 0.055, g.Z0 - 0.095, 0.0340, h=0.0200), 0.0010, angle=50)
    g.part('ajuste', 'culata', 'steel', P.cheek_posts(g, top + 0.002, g.BUTT + 0.055, g.Z0 - 0.095, 0.028), 0.0004)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.003, top - 0.113, 0.0370), 0.0016)
    mags(g, g.BOT - 0.016, 'waffle')
    irons(g, g.Z0 + 0.03, g.Z1 - 0.01)
    return g


# ================================================================ cajón estampado
def stamped_receiver(g, name, cal, x_handle=0.0):
    g.part('cajon', 'fijo', 'body', P.stamped(g), 0.0008, engrave=lambda: [text(name, 0.0088, 0.0007, (-g.HW, g.BOT + 0.0185, g.Z0 + 0.055), -1), text(cal, 0.0048, 0.0006, (-g.HW, g.BOT + 0.0100, g.Z0 + 0.055), -1), text('ZERO FRONT ARMS', 0.0046, 0.0006, (-g.HW - 0.0009, 0.0030, g.Z1 - 0.040), -1)])
    g.part('tapa', 'fijo', 'body', P.dust_top(g), 0.0006, angle=40)
    g.part('remaches', 'fijo', 'steel', P.rivets(g, [(g.Z0 + 0.018, g.BOT + 0.020, 0.0030), (g.Z0 + 0.018, g.BOT + 0.034, 0.0030), (g.Z1 - 0.012, g.BOT + 0.022, 0.0032), (g.Z1 - 0.030, g.BOT + 0.022, 0.0032), (0.008, g.BOT + 0.014, 0.0026), (-0.018, g.BOT + 0.014, 0.0026)]), 0)
    g.part('selector', 'fijo', 'steel', P.long_selector(g), 0.0003)
    z0 = g.Z0 + 0.038
    g.part('base_rail', 'fijo', 'dark', lambda hi: prism([(-0.0112, g.TOP - 0.0085), (0.0112, g.TOP - 0.0085), (0.0088, g.TOP), (-0.0088, g.TOP)], z0, g.Z1 - 0.001, 'z'), 0.0006)
    g.part('rail_cajon', 'fijo', 'dark', lambda hi: rail(z0, g.Z1 - 0.0005, g.TOP - 0.0004, hi), 0.0005)
    g.part('guardamonte', 'fijo', 'steel', P.guard(g), 0.0005)
    g.part('reten', 'fijo', 'steel', lambda hi: prism(smooth([(g.MZ - g.mag['d'] / 2 - 0.0085, g.BOT + 0.004), (g.MZ - g.mag['d'] / 2 - 0.0030, g.BOT + 0.004), (g.MZ - g.mag['d'] / 2 - 0.0030, g.BOT - 0.018, 0.003), (g.MZ - g.mag['d'] / 2 - 0.0085, g.BOT - 0.021, 0.004)]), -0.0075, 0.0075), 0.0006)
    g.part('gatillo', 'gatillo', 'bare', P.trigger(g), 0.0005)
    g.part('portacierre', 'palanca', 'bare', P.carrier(g.HW - 0.0008, 0.0125, 0.052, 0.090, 0.0078), 0.0004)
    g.part('pomo', 'palanca', 'steel', P.knob_handle(g.HW - 0.002, 0.0125, 0.078, 1, 0.026, 0.0062, 0.004), 0.0004)


def corvus_c5():
    g = Gun(length=0.8, butt=0.31, Z0=-0.11, Z1=0.16, TOP=0.034, BOT=-0.04, HW=0.0145, MZ=0.078, GZ=-0.03, bd=0.017, frac=0.66, hs=0.048, mag=dict(len=0.06 + 25 * 0.003, w=0.026, d=0.066, tilt=0.14))
    stamped_receiver(g, 'CORVUS C5', 'CAL. 7.62 x 39')
    g.part('guardamanos', 'fijo', 'body', P.hg_shroud(g), 0.0004)
    g.part('nervio', 'fijo', 'dark', spine(g, g.S - 0.0020, g.Z1 + 0.0005, g.HG1 - 0.004, 0.0085), 0.0005)
    g.part('rail_guardamanos', 'fijo', 'dark', lambda hi: rail(g.Z1 + 0.0015, g.HG1 - 0.004, g.TOP - 0.0004, hi), 0.0005)
    cannon(g)
    device(g, P.muzzle_cone(g))
    ar_furniture(g, 'plain')
    top = g.TOP - 0.010
    g.part('bisagra', 'culata', 'body', P.hinge(g, top, 0.032), 0.0008)
    g.part('culata', 'culata', 'steel', P.stock_tubes(g, top, g.Z0 - 0.016), 0)
    g.part('funda', 'culata', 'poly', lambda hi: rloft([(g.BUTT + 0.050, 0.0190, 0.0190, top - 0.0070, 0.0090), (g.BUTT + 0.056, 0.0235, 0.0235, top - 0.0060, 0.0105), (g.Z0 - 0.072, 0.0235, 0.0235, top - 0.0060, 0.0105), (g.Z0 - 0.066, 0.0190, 0.0190, top - 0.0070, 0.0090)], 6 if hi else 3), 0.0006, angle=50)
    g.part('zapata', 'culata', 'poly', P.butt_shoe(g, top + 0.004, top - 0.112), 0.0010, angle=40)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.005, top - 0.113, 0.0310), 0.0016)
    mags(g, g.BOT - 0.008, 'poly', 'pblack')
    irons(g, g.Z0 + 0.055, g.HG1 - 0.03)
    return g


def phantom_12():
    g = Gun(length=0.95, butt=0.33, Z0=-0.12, Z1=0.17, TOP=0.036, BOT=-0.046, HW=0.018, MZ=0.085, GZ=-0.035, bd=0.024, frac=0.62, hs=0.056, mag=dict(len=0.05 + 8 * 0.008, w=0.036, d=0.075, tilt=0.1))
    stamped_receiver(g, 'PHANTOM 12', 'CAL. 12 x 76')
    g.part('guardamanos', 'fijo', 'body', P.hg_heavy(g), 0.0008)
    g.part('rail_guardamanos', 'fijo', 'dark', lambda hi: rail(g.Z1 + 0.0015, g.HG1 - 0.002, g.TOP - 0.0004, hi), 0.0005)
    g.part('rail_bajo', 'fijo', 'dark', lambda hi: roll(rail(g.HG1 - 0.080, g.HG1 - 0.018, 0, hi), PI, 0, -0.004 - g.hs * 0.525 + 0.0004), 0.0004)
    cannon(g, reg=True)
    device(g, P.muzzle_brake(g, 0.075, 'round'))
    ar_furniture(g, 'ergo')
    top = g.TOP - 0.010
    g.part('bisagra', 'culata', 'body', P.hinge(g, top, 0.040), 0.0008)
    g.part('culata', 'culata', 'pblack', P.stock_skeleton(g, top - 0.002, g.Z0 - 0.016, 0.027), 0.0014)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.001, top - 0.115, 0.0360), 0.0018)
    mags(g, g.BOT - 0.008, 'poly', 'pblack', what='shell')
    irons(g, g.Z0 + 0.055, g.HG1 - 0.03)
    return g


# ================================================================ subfusiles
def smg_receiver(g, name, cal, squared=False):
    w, T = g.HW, g.TOP; uy = 0.006; ur = w + 0.006; m = g.mag; py = g.BOT - 0.022
    def upper(hi):
        n = 56 if hi else 24
        if squared:
            o = prism([(-ur * 0.92, -0.008), (ur * 0.92, -0.008), (ur * 0.92, 0.0165), (ur * 0.55, T - 0.0015), (-ur * 0.55, T - 0.0015), (-ur * 0.92, 0.0165)], g.Z0, g.Z1, 'z')
        else:
            o = lathe([(g.Z0 - 0.006, ur * 0.80), (g.Z0 - 0.004, ur * 0.93), (g.Z0 + 0.001, ur), (g.Z0 + 0.012, ur), (g.Z0 + 0.013, ur - 0.0014), (g.Z0 + 0.015, ur - 0.0014), (g.Z0 + 0.016, ur), (g.Z1, ur)], (0, uy, 0), 'z', n)
        x = ur * 0.92 if squared else ur
        o = union(o, [prism([(-0.0090, uy + ur * 0.7), (0.0090, uy + ur * 0.7), (0.0085, T), (-0.0085, T)], g.Z0 + 0.008, g.Z1, 'z')])
        c = [box(x, 0.0085, 0.028, 0.017, 0.0130, 0.042)]
        if hi:
            c += [slot(-x, 0.0105, g.Z1 - 0.045, 0.060, 0.0042, 0.0022), slot(-x, 0.0105, g.Z0 + 0.040, 0.036, 0.0042, 0.0022)]
        return cut(o, c)
    g.part('cajon_sup', 'fijo', 'body', upper, 0.0007, engrave=(lambda: [text(cal, 0.0048, 0.0006, (-ur * 0.92, 0.0020, 0.030), -1)]) if squared else None)
    g.part('rail_cajon', 'fijo', 'dark', lambda hi: rail(g.Z0 + 0.010, g.Z1 - 0.0005, T - 0.0004, hi), 0.0005)
    def lower(hi):
        q = w + 0.0014
        a0, a1 = g.MZ - m['d'] / 2 - 0.0060, g.MZ + m['d'] / 2 + 0.0060
        o = prism(smooth([(g.Z0 + 0.004, -0.0045), (g.Z1 - 0.014, -0.0045), (g.Z1 - 0.018, -0.0165, 0.004), (a1 + 0.004, g.BOT + 0.004, 0.006), (a1, py + 0.001), (a0, py + 0.001), (a0 - 0.001, g.BOT - 0.001, 0.003), (g.Z0 + 0.028, g.BOT, 0.008), (g.Z0 + 0.006, -0.018, 0.006)]), -q, q)
        o = union(o, [prism([(a0 - 0.0020, py - 0.0060), (a1 + 0.0030, py - 0.0060), (a1 + 0.0024, py + 0.0045), (a0 - 0.0014, py + 0.0045)], -q - 0.0016, q + 0.0016)])
        c = [box(0, (py - 0.02) / 2, g.MZ, m['w'] + 0.0014, abs(py) - 0.006, m['d'] + 0.0024)]
        if hi:
            c += [prism(smooth([(a0 + 0.005, py + 0.009, 0.002), (a1 - 0.005, py + 0.009, 0.002), (a1 - 0.005, -0.014, 0.003), (a0 + 0.005, -0.014, 0.003)]), *sorted((s * (q - 0.0009), s * (q + 0.003)))) for s in SIDES]
        return cut(o, c)
    g.part('cajon_inf', 'fijo', 'poly', lower, 0.0010, engrave=lambda: [text(name, 0.0070, 0.0007, (-w - 0.0014, g.BOT + 0.0190, g.Z0 + 0.040), -1), text('ZERO FRONT', 0.0040, 0.0006, (-w - 0.0014, g.BOT + 0.0115, g.Z0 + 0.040), -1)])
    g.part('pasadores', 'fijo', 'steel', P.pins(g, [(g.Z0 + 0.018, -0.0135, 0.0036), (g.Z1 - 0.028, -0.0125, 0.0036), (0.004, g.BOT + 0.0085, 0.0022)], w + 0.0014), 0)
    g.part('mandos', 'fijo', 'steel', P.controls(g, w + 0.0014, False, g.BOT + 0.0130, g.GZ + 0.002, 0.017), 0.0004)
    g.part('ventana', 'fijo', 'body', P.port_frame((ur * 0.92 if squared else ur) - 0.0016, 0.0085, 0.028, 0.0420, 0.0125), 0.0004)
    g.part('cerrojo', 'cerrojo', 'bare', P.carrier((ur * 0.92 if squared else ur) - 0.0026, 0.0085, 0.030, 0.050, 0.0064), 0.0004)
    # tubo de la palanca, a la izquierda y por delante del cajón
    hy = uy + 0.018
    g.part('tubo_palanca', 'fijo', 'body', lambda hi: merge([lathe([(g.Z1 - 0.030, 0.0050), (g.Z1 - 0.028, 0.0062), (g.Z1 + 0.055, 0.0062), (g.Z1 + 0.058, 0.0050)], (-w - 0.0015, hy - 0.002, 0), 'z', 28 if hi else 10), box(-w + 0.002, hy - 0.006, g.Z1 + 0.012, 0.010, 0.008, 0.074)]), 0.0005)
    g.part('palanca', 'palanca', 'steel', P.knob_handle(-w - 0.005, hy - 0.002, g.Z1 + 0.032, -1, 0.020, 0.0052, 0.003), 0.0004)
    g.part('guardamonte', 'fijo', 'poly', P.guard(g, w=0.0120), 0.0008)
    g.part('gatillo', 'gatillo', 'bare', P.trigger(g), 0.0005)
    return uy, py


def vx9():
    g = smg(0.58, 32)
    uy, py = smg_receiver(g, 'VX-9', '9 x 19 mm')
    r = g.hs * 0.47
    g.part('guardamanos', 'fijo', 'body', P.hg_slim(g, uy, r), 0.0006)
    g.part('rail_guardamanos', 'fijo', 'dark', lambda hi: merge([rail(g.Z1 + 0.0015, g.HG1 - 0.006, g.TOP - 0.0004, hi), box(0, uy + r - 0.001, (g.Z1 + g.HG1) / 2 - 0.002, 0.0160, 0.0070, g.HG1 - g.Z1 - 0.008)]), 0.0005)
    g.part('canon', 'canon', 'steel', P.barrel(g, tube=False), 0.0004)
    device(g, P.muzzle_crown(g), 'steel')
    g.part('anima', 'apagallamas', 'void', P.bore(g.MUZ - 0.004, 0, g.bd * 0.34), 0)
    ar_furniture(g, 'ergo')
    top = uy + 0.006
    g.part('bisagra', 'culata', 'body', P.hinge(g, top + 0.004, 0.034), 0.0008)
    g.part('culata', 'culata', 'steel', P.stock_tubes(g, top, g.Z0 - 0.016), 0)
    g.part('zapata', 'culata', 'poly', P.butt_shoe(g, top + 0.004, top - 0.106, 0.028), 0.0010, angle=40)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.005, top - 0.107, 0.0290), 0.0014)
    mags(g, py, 'waffle')
    irons(g, g.Z0 + 0.03, g.HG1 - 0.03)
    return g


def wraith_5():
    g = smg(0.64, 24)
    uy, py = smg_receiver(g, 'WRAITH 5', '.45 ACP', True)
    quad_guard(g)
    g.part('canon', 'canon', 'steel', P.barrel(g, tube=False), 0.0004)
    device(g, P.muzzle_prong(g))
    ar_furniture(g, 'finger')
    top = uy + 0.006
    g.part('culata', 'culata', 'body', P.stock_skeleton(g, top, g.Z0 - 0.001, 0.0240), 0.0012)
    g.part('carrillera', 'culata', 'poly', P.cheek(g, top + 0.001, g.BUTT + 0.040, g.Z0 - 0.050, 0.0300, h=0.0110), 0.0010, angle=50)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.003, top - 0.113, 0.0320), 0.0016)
    mags(g, py, 'curved')
    irons(g, g.Z0 + 0.03, g.HG1 - 0.03)
    return g


def nox_s7():
    g = Gun(length=0.48, butt=0.2, Z0=-0.2, Z1=0.11, TOP=0.04, BOT=-0.045, HW=0.021, MZ=0.058, GZ=-0.02, bd=0.014, frac=1.0, hs=0.046, mag=dict(len=0.07 + 25 * 0.003, w=0.022, d=0.038, tilt=0.0))
    w = g.HW; py = -0.082
    def shell(hi):
        n = 6 if hi else 3
        o = prism(smooth([(g.Z0, 0.018, 0.010), (g.Z0 + 0.020, g.TOP, 0.008), (g.Z1 - 0.010, g.TOP, 0.004), (g.Z1, 0.022, 0.004), (g.Z1, -0.030, 0.006), (0.092, -0.044, 0.004), (0.026, -0.0450), (-0.110, -0.0455, 0.010), (g.Z0 + 0.030, -0.066, 0.010), (g.Z0, -0.050, 0.008)], n), -w, w)
        c = [box(w, 0.020, 0.0, 0.017, 0.0135, 0.036)]
        c += [prism(smooth([(g.Z0 + 0.046, -0.022, 0.005), (-0.090, -0.022, 0.005), (-0.110, -0.040, 0.005), (g.Z0 + 0.046, -0.052, 0.005)], n), -0.05, 0.05)]     # hueco de la culata
        if hi:
            for s in SIDES:
                c += [prism([(0.040 + i * 0.016, -0.006), (0.048 + i * 0.016, -0.006), (0.056 + i * 0.016, 0.016), (0.048 + i * 0.016, 0.016)], *sorted((s * (w - 0.003), s * (w + 0.003)))) for i in range(3)]
                c += [box(s * w, 0.0275, -0.045, 0.0012, 0.0012, 0.250), prism(smooth([(-0.170, 0.021, 0.004), (-0.050, 0.021, 0.004), (-0.038, 0.004, 0.004), (-0.060, -0.012, 0.005), (-0.170, -0.012, 0.004)]), *sorted((s * (w - 0.0012), s * (w + 0.003))))]
        return cut(o, c)
    g.part('carcasa', 'fijo', 'body', shell, 0.0016, angle=30, engrave=lambda: [text('NOX S7', 0.0120, 0.0009, (s * (w - 0.0012), 0.0050, -0.110), s) for s in SIDES] + [text('ZERO FRONT ARMS', 0.0050, 0.0008, (-w + 0.0012, -0.0060, -0.110), -1)])
    def well(hi):
        o = prism(smooth([(g.MZ - 0.030, -0.038), (g.MZ + 0.030, -0.038), (g.MZ + 0.0265, py - 0.001, 0.003), (g.MZ - 0.0265, py - 0.001, 0.003)]), -0.0175, 0.0175)
        c = [box(0, -0.065, g.MZ, g.mag['w'] + 0.0014, 0.060, g.mag['d'] + 0.0024)]
        if hi:
            c += [slot(s * 0.0175, -0.050 - i * 0.0085, g.MZ, 0.040, 0.0042, 0.0020) for s in SIDES for i in range(3)]
        return cut(o, c)
    g.part('brocal', 'fijo', 'poly', well, 0.0014)
    g.part('ventana', 'fijo', 'body', P.port_frame(w + 0.0002, 0.020, 0.0, 0.0360, 0.0130, False), 0.0004)
    g.part('cerrojo', 'cerrojo', 'bare', P.carrier(w - 0.0010, 0.020, 0.002, 0.044, 0.0066), 0.0004)
    g.part('rail_cajon', 'fijo', 'dark', lambda hi: rail(g.Z0 + 0.030, g.Z1 - 0.011, g.TOP - 0.0004, hi), 0.0005)
    g.part('cantonera', 'fijo', 'rubber', lambda hi: cut(rloft([(g.Z0 - 0.010, w * 2 - 0.010, 0.060, -0.016, 0.009), (g.Z0 - 0.007, w * 2 - 0.004, 0.066, -0.016, 0.010), (g.Z0 + 0.004, w * 2 - 0.003, 0.068, -0.016, 0.010)], 6 if hi else 3), [box(0, 0.010 - i * 0.0062, g.Z0 - 0.010, 0.06, 0.0024, 0.006) for i in range(9)] if hi else []), 0.0012, angle=40)
    def can(hi):
        n = 56 if hi else 24; r = 0.022; p = [(g.Z1 - 0.004, r)]
        for i in range(3):
            z = g.Z1 + 0.018 + i * 0.044
            p += [(z, r), (z + 0.0012, r - 0.0020), (z + 0.0032, r - 0.0020), (z + 0.0044, r)] if hi else []
        o = lathe(p + [(g.MUZ - 0.0020, r), (g.MUZ, r - 0.0020)], (0, 0, 0), 'z', n)
        c = [lathe([(g.MUZ - 0.020, 0.0048), (g.MUZ - 0.0030, 0.0048), (g.MUZ + 0.001, 0.0085)], (0, 0, 0), 'z', 28 if hi else 12)]
        if hi:
            c += [zf.place(slot(r, 0, g.Z1 + 0.040 + k * 0.044, 0.026, 0.0036, 0.0022), (0, 0, 0), zf.rz(a)) for k in range(3) for a in np.linspace(0, H.TAU, 10, endpoint=False)]
        return cut(o, c)
    g.part('silenciador', 'silenciador', 'dark', can, 0.0004, engrave=lambda: [])
    g.part('pasadores', 'fijo', 'steel', P.pins(g, [(-0.140, -0.040, 0.0038), (g.Z1 - 0.014, -0.028, 0.0038), (0.004, -0.0385, 0.0024), (-0.030, -0.0365, 0.0024)], w + 0.0002), 0)
    g.part('mandos', 'fijo', 'steel', P.controls(g, w, False, -0.0300, g.GZ - 0.002, 0.018), 0.0004)
    g.part('palanca', 'palanca', 'steel', P.knob_handle(-w + 0.003, g.TOP - 0.012, 0.020, -1, 0.019, 0.0056), 0.0004)
    g.part('guardamonte', 'fijo', 'poly', P.guard(g, front=0.034), 0.0008)
    g.part('gatillo', 'gatillo', 'bare', P.trigger(g, tz=0.0), 0.0005)
    g.part('empunadura', 'empunadura', 'grip', P.grip(g, -0.045, g.GZ, 'ergo'), 0.0010, angle=50)
    g.part('talon', 'empunadura', 'pblack', P.grip_plate(g, -0.045, g.GZ), 0.0008)
    mags(g, py, 'waffle')
    ay = g.TOP + 0.037; zr, zf_ = g.Z0 + 0.045, 0.16
    irons(g, zr, zf_, 0.0195)
    return g


# ================================================================ bullpup
def kestrel_v():
    g = Gun(length=0.68, butt=0.4, Z0=-0.4, Z1=0.13, TOP=0.038, BOT=-0.056, HW=0.021, MZ=-0.16, GZ=0.0, bd=0.016, frac=0.62, hs=0.044, mag=dict(len=0.07 + 30 * 0.0028, w=0.024, d=0.066, tilt=0.08))
    w = g.HW; py = -0.068
    def shell(hi):
        n = 6 if hi else 3
        o = prism(smooth([(-0.400, 0.026, 0.010), (-0.330, g.TOP, 0.030), (0.120, g.TOP, 0.004), (g.Z1, 0.030, 0.004), (g.Z1, -0.018, 0.005), (0.104, -0.030, 0.008), (0.062, -0.0555, 0.010), (-0.104, -0.056, 0.006), (-0.114, py, 0.003), (-0.206, py, 0.003), (-0.216, -0.058, 0.006), (-0.300, -0.062, 0.020), (-0.362, -0.086, 0.014), (-0.400, -0.086, 0.008)], n), -w, w)
        c = [box(w, 0.008, -0.130, 0.017, 0.0160, 0.058), box(0, -0.066, g.MZ, g.mag['w'] + 0.0016, 0.080, g.mag['d'] + 0.004)]
        c += [prism(smooth([(-0.262, -0.024, 0.008), (-0.378, -0.024, 0.008), (-0.378, -0.064, 0.008), (-0.330, -0.056, 0.012), (-0.262, -0.044, 0.008)], n), *sorted((s * (w - 0.0055), s * 0.05))) for s in SIDES]
        if hi:
            for s in SIDES:
                c += [prism([(0.020 + i * 0.020, 0.010), (0.030 + i * 0.020, 0.010), (0.036 + i * 0.020, 0.024), (0.026 + i * 0.020, 0.024)], *sorted((s * (w - 0.004), s * (w + 0.004)))) for i in range(4) if s > 0 or i > 2]
                c += [box(s * w, -0.0100, -0.020, 0.0014, 0.0014, 0.290), box(s * w, 0.0290, -0.100, 0.0014, 0.0014, 0.440)]
            c += [slot(-w, 0.022, 0.030, 0.100, 0.0074, 0.0060)]
        return cut(o, c)
    g.part('carcasa', 'fijo', 'body', shell, 0.0018, angle=28, engrave=lambda: [text('KESTREL V', 0.0110, 0.0009, (s * w, 0.0085, -0.045 if s < 0 else -0.055), s) for s in SIDES] + [text('CAL. 5.56 mm  ZERO FRONT ARMS', 0.0046, 0.0008, (-w, -0.0030, -0.045), -1)])
    g.part('panel', 'fijo', 'grip', lambda hi: merge([prism(smooth([(-0.090, -0.016, 0.004), (0.030, -0.016, 0.004), (0.048, -0.030, 0.006), (0.030, -0.044, 0.006), (-0.086, -0.044, 0.004)], 5 if hi else 2), *sorted((s * (w - 0.001), s * (w + 0.0009)))) for s in SIDES]), 0.0006)
    g.part('carrillera', 'fijo', 'poly', lambda hi: rloft([(-0.372, 0.0330, 0.0100, g.TOP - 0.0050, 0.0045), (-0.345, 0.0410, 0.0160, g.TOP - 0.0015, 0.0070), (-0.212, 0.0410, 0.0170, g.TOP + 0.0005, 0.0070), (-0.202, 0.0340, 0.0110, g.TOP - 0.0020, 0.0050)], 7 if hi else 3), 0.0010, angle=50)
    g.part('cantonera', 'fijo', 'rubber', lambda hi: cut(rloft([(-0.4115, 0.0350, 0.108, -0.0305, 0.012), (-0.4080, 0.0410, 0.114, -0.0305, 0.013), (-0.3960, 0.0424, 0.115, -0.0305, 0.013)], 7 if hi else 3), [box(0, 0.016 - i * 0.0062, -0.4115, 0.06, 0.0024, 0.006) for i in range(16)] if hi else []), 0.0012, angle=40)
    g.part('ventana', 'fijo', 'pblack', P.port_frame(w + 0.0002, 0.008, -0.130, 0.0580, 0.0155), 0.0005)
    g.part('cerrojo', 'cerrojo', 'bare', P.carrier(w - 0.0010, 0.008, -0.128, 0.068, 0.0076), 0.0004)
    g.part('rail_cajon', 'fijo', 'dark', lambda hi: rail(-0.200, g.Z1 - 0.005, g.TOP - 0.0004, hi), 0.0005)
    g.part('guardamanos', 'fijo', 'dark', P.hg_slim(g, 0.0), 0.0006)
    g.part('nervio', 'fijo', 'dark', spine(g, g.hs * 0.47 - 0.0015, g.Z1 + 0.0015, g.HG1 - 0.006), 0.0005)
    g.part('rail_guardamanos', 'fijo', 'dark', lambda hi: rail(g.Z1 + 0.0015, g.HG1 - 0.006, g.TOP - 0.0004, hi), 0.0005)
    g.part('canon', 'canon', 'steel', P.barrel(g, tube=False), 0.0004)
    g.part('bloque_gas', 'canon', 'steel', P.gas_block(g, 0.020, True), 0.0006)
    device(g, P.muzzle_prong(g))
    g.part('pasadores', 'fijo', 'steel', P.pins(g, [(0.090, 0.002, 0.0036), (-0.020, -0.0125, 0.0030), (-0.250, 0.010, 0.0040), (-0.235, -0.045, 0.0032)], w + 0.0002), 0)
    g.part('mandos', 'fijo', 'steel', P.controls(g, w + 0.0008, False, -0.0365, 0.008, 0.018), 0.0004)
    g.part('palanca', 'palanca', 'steel', P.knob_handle(-w + 0.004, 0.022, 0.060, -1, 0.021, 0.0060), 0.0004)
    g.part('guardamonte', 'fijo', 'pblack', P.guard(g, front=0.045, back=0.013, w=0.0140), 0.0008)
    g.part('gatillo', 'gatillo', 'bare', P.trigger(g, tz=0.006), 0.0005)
    ar_furniture(g, 'ergo')
    mags(g, py, 'poly', 'pblack')
    irons(g, -0.15, 0.185)
    return g


# ================================================================ cerrojo
def atlas_r():
    g = sniper(1.20, 5)
    w = 0.019; y = 0.004; py = g.BOT - 0.016; m = g.mag
    def action(hi):
        n = 56 if hi else 26
        o = lathe([(g.Z0 + 0.020, 0.0180), (g.Z1, 0.0180)], (0, y, 0), 'z', n)
        o = union(o, [prism([(-0.0100, y + 0.012), (0.0100, y + 0.012), (0.0085, g.TOP), (-0.0085, g.TOP)], g.Z0 + 0.021, g.Z1 - 0.0005, 'z')])
        c = [lathe([(g.Z0, 0.0154), (0.085, 0.0154)], (0, y, 0), 'z', n), box(0.018, 0.007, 0.030, 0.026, 0.0155, 0.070), box(0.018, 0.0, g.Z0 + 0.020, 0.026, 0.0095, 0.034)]
        return cut(o, c)
    g.part('accion', 'fijo', 'steel', action, 0.0005, engrave=lambda: [text('ATLAS R', 0.0085, 0.0010, (-0.0176, 0.0060, 0.020), -1)])
    def chassis(hi):
        n = 6 if hi else 3
        a0, a1 = g.MZ - m['d'] / 2 - 0.007, g.MZ + m['d'] / 2 + 0.008
        o = prism(smooth([(g.Z0 - 0.008, -0.0015), (g.Z1 + 0.020, -0.0015), (g.Z1 + 0.020, -0.024, 0.006), (g.Z1 + 0.006, g.BOT + 0.004, 0.010), (a1, g.BOT, 0.003), (a1 - 0.001, py), (a0 + 0.001, py), (a0, g.BOT, 0.003), (g.Z0 + 0.030, g.BOT, 0.010), (g.Z0 - 0.008, -0.034, 0.008)], n), -w, w)
        c = [box(0, -0.045, g.MZ, m['w'] + 0.0016, 0.060, m['d'] + 0.003)]
        if hi:
            for s in SIDES:
                c += [prism(smooth([(a0 + 0.008, py + 0.006, 0.003), (a1 - 0.008, py + 0.006, 0.003), (a1 - 0.012, -0.018, 0.004), (a0 + 0.012, -0.018, 0.004)]), *sorted((s * (w - 0.0010), s * (w + 0.003))))]
                c += [slot(s * w, -0.014, g.Z0 + 0.026, 0.040, 0.0060, 0.0024)]
        return cut(o, c)
    g.part('chasis', 'fijo', 'body', chassis, 0.0008, engrave=lambda: [text('ATLAS R', 0.0100, 0.0009, (s * (w - 0.0010), -0.0400, g.MZ), s) for s in SIDES] + [text('.338  ZERO FRONT ARMS', 0.0044, 0.0008, (-w + 0.0010, -0.0300, g.MZ), -1)])
    g.part('rail_cajon', 'fijo', 'dark', lambda hi: rail(g.Z0 + 0.021, g.Z1 - 0.0005, g.TOP - 0.0004, hi), 0.0005)
    r = g.hs * 0.47
    g.part('guardamanos', 'fijo', 'body', P.hg_slim(g, 0.0, r, z0=g.Z1 + 0.0005), 0.0006)
    g.part('bipode', 'bipode', 'dark', P.bipod(g.HG1 - 0.085, -r - 0.0005, 0.23), 0.0006)
    g.part('patas', 'bipode', 'rubber', P.bipod_feet(g.HG1 - 0.085, -r - 0.0005, 0.23), 0.0004)
    g.part('canon', 'canon', 'steel', P.barrel(g, flutes=8, tube=False, step=g.HG1 + 0.012), 0.0004)
    device(g, P.muzzle_brake(g, 0.075, 'box'))
    def bolt(hi):
        n = 40 if hi else 18; z = g.Z0
        o = lathe([(z - 0.012, 0.0142), (z - 0.011, 0.0148), (0.064, 0.0148), (0.065, 0.0130)], (0, y, 0), 'z', n)
        if hi:
            cut(o, [zf.place(slot(0.0148, 0, z + 0.075, 0.110, 0.0042, 0.0030), (0, y, 0), zf.rz(a)) for a in np.linspace(0.5, H.TAU + 0.5, 6, endpoint=False)])
        a = -0.30
        arm = zf.place(rloft([(0.010, 0.0085, 0.0110, 0, 0.0030), (0.022, 0.0075, 0.0085, 0, 0.0034), (0.052, 0.0066, 0.0066, 0, 0.0032)], 5 if hi else 2), (0, y - 0.0005, z + 0.015), zf.ry(PI / 2))
        zf.place(arm, (0, 0, 0))
        return merge([o, zf.place(arm, (0, 0, 0), zf.rz(a))])
    g.part('cerrojo_mano', 'palanca', 'bare', bolt, 0.0004)
    def knob(hi):
        k = lathe([(0.046, 0.0052), (0.050, 0.0080), (0.060, 0.0105), (0.070, 0.0098), (0.0745, 0.0062)], (0, y - 0.0005, g.Z0 + 0.015), 'x', 32 if hi else 12)
        if hi:
            cut(k, [zf.place(box(0.061, 0.0106, 0, 0.018, 0.0014, 0.0014), (0, y - 0.0005, g.Z0 + 0.015), zf.rx(q)) for q in np.linspace(0, H.TAU, 18, endpoint=False)])
        return zf.place(k, (0, 0, 0), zf.rz(-0.30))
    g.part('pomo', 'palanca', 'pblack', knob, 0.0005)
    g.part('casquillo', 'palanca', 'dark', lambda hi: lathe([(g.Z0 - 0.036, 0.0070), (g.Z0 - 0.034, 0.0110), (g.Z0 - 0.022, 0.0140), (g.Z0 - 0.0125, 0.0150)], (0, y, 0), 'z', 36 if hi else 16), 0.0005)
    g.part('pasadores', 'fijo', 'steel', P.pins(g, [(g.Z0 + 0.046, -0.026, 0.0042), (g.Z1 - 0.010, -0.018, 0.0042)], w), 0)
    g.part('seguro', 'fijo', 'steel', P.controls(g, w, False, -0.0180, g.GZ - 0.010, 0.016), 0.0004)
    g.part('guardamonte', 'fijo', 'body', P.guard(g), 0.0006)
    g.part('gatillo', 'gatillo', 'bare', P.trigger(g), 0.0005)
    ar_furniture(g, 'finger')
    top = 0.008
    g.part('culata', 'culata', 'body', P.stock_precision(g, top, 0.0400), 0.0016, angle=30)
    g.part('carrillera', 'culata', 'poly', P.cheek(g, top + 0.006, g.BUTT + 0.060, g.Z0 - 0.120, 0.0340, h=0.0230), 0.0010, angle=50)
    g.part('ajuste', 'culata', 'steel', P.cheek_posts(g, top + 0.004, g.BUTT + 0.060, g.Z0 - 0.120, 0.040), 0.0004)
    g.part('placa', 'culata', 'steel', P.butt_plate(g, top, top - 0.124, 0.038), 0.0006)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.001, top - 0.126, 0.040), 0.0018)
    mags(g, py, 'waffle')
    irons(g, g.Z0 + 0.03, g.Z1 - 0.01)
    return g


# ================================================================ escopeta de corredera
def striker_m3():
    g = Gun(length=1.0, butt=0.36, Z0=-0.1, Z1=0.13, TOP=0.028, BOT=-0.046, HW=0.016, MZ=0.05, GZ=-0.045, bd=0.026, frac=0.0, hs=0.05, mag=dict(len=0, w=0.024, d=0.024, tilt=0))
    w, T, B = g.HW, g.TOP, g.BOT; ty = -0.030; pz = g.Z1 + 0.13; te = g.MUZ - 0.1
    def receiver(hi):
        n = 7 if hi else 3
        o = prism(smooth([(g.Z0, 0.006, 0.010), (g.Z0 + 0.030, T - 0.004, 0.022), (g.Z1, T - 0.004), (g.Z1, B + 0.004, 0.003), (g.Z1 - 0.020, B, 0.006), (g.Z0 + 0.020, B, 0.010), (g.Z0, B + 0.016, 0.006)], n), -w, w)
        # lomo redondeado
        k = prism([(-w - 0.01, T + 0.01), (-w - 0.01, T - 0.018)] + [(-w * math.cos(a), T - 0.0165 + 0.0125 * math.sin(a)) for a in np.linspace(0, PI, 17 if hi else 7)] + [(w + 0.01, T - 0.018), (w + 0.01, T + 0.01)], g.Z0 - 0.01, g.Z1 + 0.01, 'z')
        c = [k, box(w, 0.004, 0.040, 0.019, 0.0180, 0.066), slot(0, B, 0.050, 0.070, 0.0190, 0.030, 'y')]
        return cut(o, c)
    g.part('cajon', 'fijo', 'body', receiver, 0.0009, engrave=lambda: [text('STRIKER M3', 0.0098, 0.0008, (s * w, -0.0160, 0.028), s) for s in SIDES] + [text('CAL. 12  ZERO FRONT ARMS', 0.0046, 0.0007, (-w, -0.0270, 0.028), -1)])
    g.part('elevador', 'fijo', 'bare', lambda hi: prism([(0.018, B + 0.006), (0.082, B + 0.003), (0.082, B + 0.006), (0.018, B + 0.010)], -0.0085, 0.0085), 0.0005)
    g.part('cerrojo', 'cerrojo', 'bare', P.carrier(w - 0.0012, 0.004, 0.040, 0.078, 0.0088), 0.0004)
    g.part('rail_cajon', 'fijo', 'dark', lambda hi: merge([rail(g.Z0 + 0.034, g.Z1 - 0.004, T - 0.0004, hi), box(0, T - 0.0030, (g.Z0 + g.Z1) / 2 + 0.015, 0.0150, 0.0070, g.Z1 - g.Z0 - 0.040)]), 0.0005)
    g.part('canon', 'canon', 'steel', lambda hi: merge([lathe([(g.Z1 - 0.006, 0.0142), (g.Z1 + 0.030, 0.0142), (g.Z1 + 0.040, 0.0130), (g.MUZ - 0.001, 0.0122), (g.MUZ, 0.0112)], (0, 0, 0), 'z', 48 if hi else 20)] + [box(0, 0.0158, (g.Z1 + g.MUZ) / 2, 0.0072, 0.0026, g.MUZ - g.Z1 - 0.004)] + [box(0, 0.0135, z, 0.0050, 0.0050, 0.0100) for z in np.linspace(g.Z1 + 0.030, g.MUZ - 0.030, 9)]), 0.0004)
    g.part('boca', 'apagallamas', 'steel', P.muzzle_crown(g), 0.0004)
    g.part('anima', 'apagallamas', 'void', P.bore(g.MUZ - 0.006, 0, 0.0088), 0)
    g.part('tubo', 'tubo', 'steel', lambda hi: merge([lathe([(g.Z1 - 0.010, 0.0120), (te - 0.001, 0.0120)], (0, ty, 0), 'z', 36 if hi else 16), cut(lathe([(te - 0.002, 0.0128), (te, 0.0138), (te + 0.012, 0.0138), (te + 0.016, 0.0110), (te + 0.018, 0.0060)], (0, ty, 0), 'z', 36 if hi else 16), [box(0.0138 * math.cos(a), ty + 0.0138 * math.sin(a), te + 0.006, 0.0016, 0.0016, 0.014, zf.rz(a)) for a in np.linspace(0, H.TAU, 20, endpoint=False)] if hi else []),
                                                             prism(smooth([(-0.0150, 0.004, 0.004), (0.0150, 0.004, 0.004), (0.0150, -0.036, 0.008), (0.0070, -0.0450, 0.006), (-0.0070, -0.0450, 0.006), (-0.0150, -0.036, 0.008)]), te - 0.028, te - 0.016, 'z')]), 0.0004)
    def fore(hi):
        n = 40 if hi else 18; p = [(pz - 0.080, 0.0190), (pz - 0.077, 0.0215), (pz - 0.062, 0.0222)]
        if hi:
            for i in range(9):
                a = pz - 0.054 + i * 0.0145; p += [(a, 0.0222), (a + 0.0022, 0.0198), (a + 0.0058, 0.0198), (a + 0.0080, 0.0222)]
        p += [(pz + 0.079, 0.0222), (pz + 0.088, 0.0240), (pz + 0.092, 0.0232)]
        o = lathe(p, (0, ty, 0), 'z', n)
        return cut(o, [lathe([(pz - 0.09, 0.0124), (pz + 0.10, 0.0124)], (0, ty, 0), 'z', n), box(0, 0.0, pz, 0.0270, 0.0270, 0.2)])
    g.part('corredera', 'palanca', 'wood', fore, 0.0007, angle=45)
    g.part('barras', 'palanca', 'bare', lambda hi: merge([box(s * 0.0128, ty + 0.006, pz - 0.105, 0.0022, 0.0068, 0.080) for s in SIDES]), 0.0003)
    g.part('pasadores', 'fijo', 'steel', P.pins(g, [(g.Z0 + 0.034, -0.030, 0.0036), (g.Z1 - 0.030, -0.034, 0.0036)], w), 0)
    g.part('seguro', 'fijo', 'steel', lambda hi: cyl(0, B - 0.0015, 0.030, 0.0036, 0.022, 'x', 22 if hi else 8), 0.0004)
    g.part('guardamonte', 'fijo', 'body', P.guard(g), 0.0006)
    g.part('gatillo', 'gatillo', 'bare', P.trigger(g), 0.0005)
    g.part('empunadura', 'empunadura', 'wood', P.grip(g, style='plain'), 0.0010, angle=50)
    g.part('tornillo', 'empunadura', 'steel', P.pins(g, [(g.GZ - 0.024, B - 0.048, 0.0036)], 0.0138), 0)
    g.part('culata', 'culata', 'wood', P.stock_wood(g, T - 0.008), 0.0010, angle=50)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, T - 0.0088, T - 0.1200, 0.0395, 0.006), 0.0018)
    ay = T + 0.026; zr = g.Z0 + 0.030
    def rear(hi):
        ring = lathe([(zr - 0.0019, 0.0092), (zr + 0.0019, 0.0092)], (0, ay, 0), 'z', 40 if hi else 20)
        cut(ring, [lathe([(zr - 0.004, 0.0072), (zr + 0.004, 0.0072)], (0, ay, 0), 'z', 40 if hi else 20)])
        return merge([ring, prism(smooth([(zr - 0.012, T - 0.006), (zr + 0.014, T - 0.006), (zr + 0.012, T + 0.008, 0.003), (zr - 0.008, T + 0.008, 0.003)]), -0.0090, 0.0090), prism([(-0.0046, T + 0.006), (0.0046, T + 0.006), (0.0026, ay - 0.0080), (-0.0026, ay - 0.0080)], zr - 0.0022, zr + 0.0022, 'z'), screw(0.0090, T + 0.002, zr, 0.0028, 1, hi)])
    g.part('alza', 'miras', 'dark', rear, 0.0004)
    zf_ = g.MUZ - 0.020
    g.part('punto_mira', 'miras', 'dark', lambda hi: merge([prism(smooth([(zf_ - 0.050, 0.0150), (zf_ + 0.014, 0.0150), (zf_ + 0.006, ay - 0.012, 0.003), (zf_ - 0.006, ay - 0.012, 0.003)]), -0.0034, 0.0034), box(0, ay - 0.0065, zf_, 0.0024, 0.0130, 0.0036)]), 0.0004)
    return g


# ================================================================ ametralladoras
def lmg_receiver(g, name, cal):
    w, T, B = g.HW, g.TOP, g.BOT
    def body(hi):
        n = 6 if hi else 3
        o = prism(smooth([(g.Z0, T - 0.0185), (g.Z1, T - 0.0185), (g.Z1, B + 0.012, 0.004), (g.Z1 - 0.030, B, 0.008), (g.Z0 + 0.040, B, 0.012), (g.Z0, B + 0.024, 0.008)], n), -w, w)
        o = union(o, [box(0, -0.004, (g.Z0 + g.Z1) / 2 + 0.010, w * 2 + 0.0044, 0.0074, g.Z1 - g.Z0 - 0.050)])
        c = [box(w, -0.0145, 0.060, 0.024, 0.0135, 0.052)]
        if hi:
            for s in SIDES:
                c += [slot(s * w, -0.034, z, 0.030, 0.0100, 0.0030) for z in (-0.075, 0.115, 0.155)]
                c += [box(s * w, 0.0135, 0.02, 0.0014, 0.0014, g.Z1 - g.Z0 - 0.03)]
        return cut(o, c)
    g.part('cajon', 'fijo', 'body', body, 0.0012, engrave=lambda: [text(name, 0.0110, 0.0009, (s * w, 0.0070, -0.055), s) for s in SIDES] + [text(cal + '  ZERO FRONT ARMS', 0.0048, 0.0008, (-w, -0.0160, -0.060), -1)])
    g.part('ventana', 'fijo', 'body', P.port_frame(w + 0.0002, -0.0145, 0.060, 0.0520, 0.0130, False), 0.0004)
    g.part('cerrojo', 'cerrojo', 'bare', P.carrier(w - 0.0010, -0.0145, 0.060, 0.062, 0.0066), 0.0004)
    def tray(hi):
        o = prism([(-w - 0.018, 0.0015), (w * 0.4, 0.0040), (w * 0.4, 0.0080), (-w - 0.018, 0.0055)], 0.040, 0.112, 'z')
        lips = [prism([(-w - 0.018, 0.0015), (-w + 0.002, 0.0015), (-w + 0.002, 0.0240), (-w - 0.010, 0.0240), (-w - 0.018, 0.0140)], z, z + 0.0035, 'z') for z in (0.0385, 0.1100)]
        return merge([o] + lips)
    g.part('bandeja', 'fijo', 'steel', tray, 0.0006)
    def cover(hi):
        a = w + 0.0018; n = 5 if hi else 2; z0, z1 = g.Z0 + 0.035, g.Z1 - 0.028
        o = prism([(-a, T - 0.0180), (a, T - 0.0180), (a, T - 0.0080), (a * 0.70, T), (-a * 0.70, T), (-a, T - 0.0080)], z0, z1, 'z')
        c = [box(-a, T - 0.0180, 0.076, 0.026, 0.0170, 0.066)]
        if hi:
            c += [slot(s * a, T - 0.0125, -0.050, 0.070, 0.0050, 0.0030) for s in SIDES]
        o = cut(o, c)
        return merge([o, cyl(0, T - 0.0180, g.Z0 + 0.040, 0.0052, a * 2 + 0.006, 'x', 24 if hi else 10)])
    g.part('tapa', 'palanca', 'body', cover, 0.0010)
    g.part('cierre_tapa', 'palanca', 'steel', lambda hi: merge([prism(smooth([(g.Z1 - 0.050, T - 0.0150, 0.003), (g.Z1 - 0.029, T - 0.0150, 0.003), (g.Z1 - 0.029, T - 0.0030, 0.003), (g.Z1 - 0.050, T - 0.0060, 0.003)]), *sorted((s * (w + 0.0010), s * (w + 0.0068)))) for s in SIDES]), 0.0006)
    g.part('rail_tapa', 'palanca', 'dark', lambda hi: rail(g.Z0 + 0.052, g.Z1 - 0.032, T - 0.0004, hi), 0.0005)
    g.part('pasadores', 'fijo', 'steel', P.pins(g, [(g.Z0 + 0.024, -0.012, 0.0046), (0.024, -0.024, 0.0036), (g.Z1 - 0.016, -0.020, 0.0046)], w + 0.0002), 0)
    g.part('mandos', 'fijo', 'steel', P.controls(g, w, False, B + 0.0130, g.GZ + 0.004, 0.018), 0.0004)
    # palanca de montar a la derecha
    g.part('tirador', 'fijo', 'steel', P.knob_handle(w - 0.002, 0.0060, g.Z1 - 0.060, 1, 0.022, 0.0064), 0.0004)
    g.part('guardamonte', 'fijo', 'steel', P.guard(g, front=0.034), 0.0006)
    g.part('gatillo', 'gatillo', 'bare', P.trigger(g, tz=0.0), 0.0005)
    ar_furniture(g, 'ergo')
    ay = T + 0.037; zf_ = g.HG1 - 0.03
    g.part('alza', 'miras_corredera', 'dark', P.rear_iron(g.Z0 + 0.075, T), 0.0004)
    def front(hi):
        o = P.front_iron(zf_, g.HT, ay, L=0.030)(hi)
        t = prism(smooth([(zf_ - 0.016, g.HT - 0.002), (zf_ + 0.016, g.HT - 0.002), (zf_ + 0.0050, ay - 0.0125, 0.002), (zf_ - 0.0050, ay - 0.0125, 0.002)]), -0.0046, 0.0046)
        return merge([o, cut(t, [slot(0, g.HT + 0.017, zf_, 0.0200, 0.0075, 0.03, 'x', 'y')])])
    g.part('punto_mira', 'miras', 'dark', front, 0.0004)
    g.part('miras_plegadas', 'miras_plegadas', 'dark', P.folded([(zf_, g.HT - 0.0105)]), 0.0006)


def lmg_barrel(g, mult=1.0):
    g.part('canon', 'canon', 'steel', P.barrel(g, tube=False, flutes=6, mult=mult), 0.0004)
    g.part('bloque_gas', 'canon', 'steel', P.gas_block(g, 0.024, True), 0.0006)
    g.part('tubo_gas', 'canon', 'steel', lambda hi: lathe([(g.HG1 - 0.004, 0.0068), (g.HG1 + 0.034, 0.0068), (g.HG1 + 0.036, 0.0054)], (0, -0.0185, 0), 'z', 24 if hi else 10), 0.0004)


def carry(g, z):
    """Asa de transporte plegada a la derecha del cañón."""
    def f(hi):
        n = 24 if hi else 10
        a = box(0.012, g.HT + 0.004, z, 0.030, 0.0085, 0.0120)
        b = zf.place(lathe([(-0.052, 0.0070), (-0.049, 0.0098), (0.049, 0.0098), (0.052, 0.0070)], (0, 0, 0), 'z', n), (0.034, g.HT + 0.006, z + 0.034))
        if hi:
            cut(b, [box(0.034, g.HT + 0.0165, z + 0.034 + q, 0.03, 0.0024, 0.0030) for q in np.linspace(-0.040, 0.040, 9)])
        return merge([a, b])
    return f


def bastion_lm5():
    g = lmg(1.05); g.HT = 0.030
    lmg_receiver(g, 'BASTION LM-5', 'CAL. 5.56 mm')
    g.part('guardamanos', 'fijo', 'poly', P.hg_heavy(g), 0.0010)
    g.part('asa', 'fijo', 'poly', carry(g, g.Z1 + 0.030), 0.0008)
    g.part('bipode', 'bipode', 'dark', P.bipod(g.HG1 - 0.12, -0.004 - g.hs * 0.525 + 0.002, 0.24), 0.0006)
    g.part('patas', 'bipode', 'rubber', P.bipod_feet(g.HG1 - 0.12, -0.004 - g.hs * 0.525 + 0.002, 0.24), 0.0004)
    lmg_barrel(g)
    device(g, P.muzzle_cage(g, 0.084))
    top = g.TOP - 0.020
    g.part('culata', 'culata', 'poly', P.stock_precision(g, top, 0.0420), 0.0016, angle=30)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.001, top - 0.124, 0.042), 0.0018)
    g.part('placa', 'culata', 'steel', P.butt_plate(g, top, top - 0.122, 0.040), 0.0006)
    # caja de cinta y cinta
    py = g.BOT; bx = -0.012; z = g.MZ
    def can(hi):
        n = 7 if hi else 3
        o = rloft([(-py + 0.004, 0.070, 0.120, z, 0.0100), (-py + 0.090, 0.070, 0.120, z, 0.0100), (-py + 0.105, 0.064, 0.114, z, 0.0100)], n, 'y')
        zf.set_coords(o, zf.coords(o) * np.array([1, -1, 1]) + np.array([bx, 0, 0])); zf.recalc(o)
        if hi:
            o = cut(o, [slot(bx + s * 0.035, py - 0.054, z + q, 0.066, 0.0090, 0.0030, 'x', 'y') for s in SIDES for q in (-0.036, -0.012, 0.012, 0.036)])
        return o
    g.part('caja', 'cargador', 'mag', can, 0.0010, angle=40, engrave=lambda: [text('100', 0.0140, 0.0008, (bx - 0.035, py - 0.0130, z), -1)])
    g.part('tapa_caja', 'cargador', 'mag', lambda hi: zf.place(box(0, 0, 0, 0.0755, 0.0110, 0.1255), (bx, py - 0.0062, z)), 0.0022)
    g.part('pestillo', 'cargador', 'steel', lambda hi: merge([box(bx, py - 0.018, z + 0.0625, 0.016, 0.026, 0.0040), cyl(bx, py - 0.008, z + 0.0645, 0.0024, 0.020, 'x', 14 if hi else 6)]), 0.0006)
    belt = []
    for i in range(9):
        t = i / 8; belt.append((bx - 0.0330 - math.sin(t * PI) * 0.0100 + 0.010 * t, py + 0.001 + t * (0.0100 - py), math.cos(t * PI) * 0.6))
    def rounds(what):
        def f(hi):
            k = 14 if hi else 7; r = 0.0050; o = []
            for x, y, _ in belt:
                p = [(z - 0.028, r), (z - 0.0265, r), (z - 0.0262, r * 0.84), (z - 0.0250, r * 0.84), (z - 0.0245, r), (z + 0.010, r * 0.95), (z + 0.015, r * 0.66), (z + 0.019, r * 0.66)] if what else [(z + 0.0185, r * 0.62), (z + 0.026, r * 0.52), (z + 0.031, r * 0.32), (z + 0.034, r * 0.10)]
                o.append(lathe(p, (x, y, 0), 'z', k))
            return merge(o)
        return f
    g.part('vainas', 'cargador', 'brass', rounds(True), 0)
    g.part('balas', 'cargador', 'copper', rounds(False), 0)
    g.part('eslabones', 'cargador', 'steel', lambda hi: merge([cut(cyl(x, y, z - 0.006, 0.0062, 0.012, 'z', 16 if hi else 8), [cyl(x, y, z - 0.006, 0.0049, 0.02, 'z', 16 if hi else 8)]) for x, y, _ in belt]), 0)
    return g


def anvil_hg():
    g = lmg(1.0); g.HT = 0.030
    lmg_receiver(g, 'ANVIL HG', 'CAL. 7.62 mm')
    top_, g.TOP = g.TOP, g.HT
    quad_guard(g, True, T=0)
    g.TOP = top_
    g.part('nervio', 'fijo', 'dark', lambda hi: rail(g.Z1 + 0.030, g.HG1 - 0.055, g.HT - 0.0004, hi), 0.0005)
    g.part('bipode', 'bipode', 'dark', P.bipod(g.HG1 - 0.10, -g.hs * 0.43 - 0.011, 0.22), 0.0006)
    g.part('patas', 'bipode', 'rubber', P.bipod_feet(g.HG1 - 0.10, -g.hs * 0.43 - 0.011, 0.22), 0.0004)
    lmg_barrel(g)
    device(g, P.muzzle_cone(g, 0.084))
    top = g.TOP - 0.020
    g.part('culata', 'culata', 'body', P.stock_skeleton(g, top, g.Z0 - 0.001, 0.030), 0.0014)
    g.part('carrillera', 'culata', 'poly', P.cheek(g, top + 0.001, g.BUTT + 0.050, g.Z0 - 0.060, 0.0360, h=0.0140), 0.0010, angle=50)
    g.part('cantonera', 'culata', 'rubber', P.pad(g, top + 0.003, top - 0.113, 0.0380), 0.0018)
    py = g.BOT
    g.part('tambor', 'cargador', 'mag', P.drum(g, py), 0.0010, angle=35, engrave=lambda: [text('75', 0.0150, 0.0008, (-0.036, py - 0.090, g.MZ + 0.010), -1)])
    g.part('llave', 'cargador', 'steel', P.drum_key(g, py), 0.0005)
    g.part('vaina', 'cargador', 'brass', P.cartridge(g, py, 'case'), 0.0002)
    g.part('bala', 'cargador', 'copper', P.cartridge(g, py, 'bullet'), 0.0002)
    return g


# ================================================================ pistolas
def pistol(name, L, back, mp, cal, slope):
    g = Gun(HW=0.012); M = L - back; Z = -back; gz = -0.030; gt = -0.018
    # ---- corredera
    def slide(hi):
        s = [(-0.0118, -0.0060), (0.0118, -0.0060), (0.0118, 0.0120), (slope, 0.0200), (-slope, 0.0200), (-0.0118, 0.0120)]
        o = prism(s, Z, M, 'z')
        c = [prism([(-0.0088, -0.02), (0.0088, -0.02), (0.0088, 0.0120), (0.0060, 0.0150), (-0.0060, 0.0150), (-0.0088, 0.0120)], Z + 0.030, M - 0.008, 'z'),
             box(0.0060, 0.0165, 0.0, 0.0260, 0.0140, 0.0370), cyl(0, 0.004, M - 0.004, 0.0084, 0.03, 'z', 32 if hi else 16),
             prism([(M - 0.030, -0.0065), (M + 0.01, -0.0065), (M + 0.01, 0.0030), (M - 0.012, 0.0000)], 0.0098, 0.03), prism([(M - 0.030, -0.0065), (M + 0.01, -0.0065), (M + 0.01, 0.0030), (M - 0.012, 0.0000)], -0.03, -0.0098)]
        if hi:
            for q in SIDES:
                c += [box(q * 0.0119, 0.0040, Z + 0.0095 + i * 0.0040, 0.0016, 0.0190, 0.0018, zf.rx(0.16)) for i in range(8)]
                c += [box(q * 0.0119, 0.0050, M - 0.0400 + i * 0.0040, 0.0016, 0.0160, 0.0018, zf.rx(0.16)) for i in range(5)]
            c += [box(0.0119, 0.0070, -0.0290, 0.0014, 0.0040, 0.0200), cyl(0, 0.0065, Z, 0.0034, 0.003, 'z', 16)]
        if mp:
            c += [box(0, 0.0200, M - 0.030 + i * 0.0105, 0.0110, 0.0110, 0.0062) for i in range(2)]
        return cut(o, c)
    g.part('corredera', 'palanca', 'body', slide, 0.0007, engrave=lambda: [text(name, 0.0084, 0.0006, (-0.0118, 0.0052, 0.044), -1), text(cal, 0.0060, 0.0005, (0.0118, 0.0045, 0.052), 1), text('ZERO FRONT', 0.0048, 0.0005, (-0.0118, -0.0018, 0.044), -1)])
    g.part('extractor', 'palanca', 'steel', lambda hi: box(0.0114, 0.0070, -0.0295, 0.0016, 0.0032, 0.0190), 0.0004)
    ax = 0.031
    def sights(hi):
        r = prism(smooth([(Z + 0.003, 0.0190), (Z + 0.016, 0.0190), (Z + 0.013, 0.0245, 0.001), (Z + 0.0095, ax, 0.001), (Z + 0.0045, ax, 0.001)]), -0.0080, 0.0080)
        r = cut(r, [box(0, ax, Z + 0.008, 0.0068, 0.0120, 0.03)])
        f = prism([(M - 0.0240, 0.0190), (M - 0.0060, 0.0190), (M - 0.0085, ax), (M - 0.0130, ax)], -0.0016, 0.0016)
        return merge([r, f])
    g.part('miras', 'miras_corredera', 'dark', sights, 0.0003)
    g.part('tritio', 'miras_corredera', 'tritium', lambda hi: merge([cyl(s * 0.0056, ax - 0.0028, Z + 0.0052, 0.0011, 0.0022, 'z', 14 if hi else 8) for s in SIDES] + [cyl(0, ax - 0.0022, M - 0.0130, 0.0011, 0.0016, 'z', 14 if hi else 8)]), 0)
    # ---- cañón con su recámara en la ventana
    def barrel(hi):
        n = 36 if hi else 16
        b = lathe([(-0.012, 0.0072), (M + 0.0010, 0.0072), (M + 0.0020, 0.0062)], (0, 0.004, 0), 'z', n)
        h = prism([(-0.0084, 0.000), (0.0084, 0.000), (0.0110, 0.0120), (slope - 0.0004, 0.0196), (-0.0060, 0.0196), (-0.0060, 0.0120)], -0.0178, 0.0170, 'z')
        return merge([b, h])
    g.part('canon', 'canon', 'bare', barrel, 0.0005, engrave=lambda: [])
    g.part('anima', 'canon', 'void', P.bore(M + 0.0022, 0.004, 0.0046), 0)
    # ---- armazón de polímero
    f1 = M - 0.010
    def frame(hi):
        n = 7 if hi else 3
        o = prism(smooth([(Z + 0.006, -0.0052), (f1, -0.0052), (f1, -0.0185, 0.003), (f1 - 0.004, -0.0215, 0.002), (0.0440, -0.0220, 0.004), (0.0400, -0.0260, 0.004), (0.0150, -0.0265), (-0.0060, -0.0270, 0.006), (-0.0600, -0.0230, 0.004), (Z - 0.004, -0.0150, 0.004)], n), -0.0126, 0.0126)
        c = [box(0, 0, (Z + f1) / 2, 0.0150, 0.0200, f1 - Z - 0.030)]
        if hi:
            c += [box(0, -0.0225, 0.0620 + i * 0.0100, 0.03, 0.0034, 0.0050) for i in range(max(1, int((f1 - 0.066) / 0.010)))]
            c += [slot(q * 0.0126, -0.0140, 0.030, 0.020, 0.0050, 0.0014) for q in SIDES]
        return cut(o, c)
    g.part('armazon', 'fijo', 'poly', frame, 0.0010)
    def handle(hi):
        k = 18 if hi else 8; rows = []
        for i in range(k + 1):
            t = i / k; y = gt + 0.003 - t * 0.0975
            fr = gz + 0.0205 - 0.0190 * t - 0.0024 * math.sin(t * PI) + (0.0009 * math.cos((t - 0.24) * PI * 7) if 0.1 < t < 0.9 else 0)
            bk = gz - 0.0270 - 0.0200 * t - 0.0030 * math.sin(min(1, t * 1.3) * PI)
            rows.append((y, (fr + bk) / 2, 0, 0.0256 + 0.0055 * zf.smoothstep(0, 0.30, t) - 0.0012 * zf.smoothstep(0.5, 0.85, t) + 0.0014 * zf.smoothstep(0.88, 1, t), fr - bk))
        return loft(rows, 44 if hi else 16, 3.3)
    g.part('empunadura', 'fijo', 'grip', handle, 0.0010, angle=50)
    g.part('cola', 'fijo', 'poly', lambda hi: prism(smooth([(Z - 0.0075, -0.0150, 0.0024), (Z + 0.006, -0.0075, 0.004), (gz - 0.006, -0.0075), (gz - 0.008, -0.0460, 0.004), (gz - 0.0325, -0.0460, 0.008), (gz - 0.0290, -0.0265, 0.009), (Z - 0.0060, -0.0192, 0.0024)], 7 if hi else 3), -0.0122, 0.0122), 0.0022)
    g.part('guardamonte', 'fijo', 'poly', lambda hi: sweep([(-0.0140, -0.0265), (-0.0125, -0.0385)] + arc(-0.0055, -0.0385, 0.0070, PI, PI * 1.5, 7 if hi else 3) + arc(0.0290, -0.0385, 0.0070, -PI / 2, -0.10, 7 if hi else 3) + [(0.0385, -0.0260), (0.0400, -0.0215)], 0.0116, 0.0034), 0.0009)
    g.part('gatillo', 'gatillo', 'steel', lambda hi: prism([(0.0045, -0.0220), (0.0120, -0.0220), (0.0100, -0.0275), (0.0092, -0.0325), (0.0100, -0.0368), (0.0118, -0.0395), (0.0096, -0.0402), (0.0066, -0.0370), (0.0052, -0.0320), (0.0050, -0.0260)], -0.0034, 0.0034), 0.0006)
    def ctl(hi):
        st = prism(smooth([(-0.0160, -0.0120, 0.002), (0.0140, -0.0125, 0.002), (0.0150, -0.0080, 0.002), (-0.0100, -0.0070, 0.002), (-0.0165, -0.0078, 0.002)]), -0.0148, -0.0122)
        mr = cyl(-0.0134, -0.0235, -0.0110, 0.0040, 0.0040, 'x', 24 if hi else 10)
        out = [st, mr] + [cyl(0, y, z, 0.0018, 0.0258, 'x', 14 if hi else 8) for z, y in ((0.026, -0.0165), (-0.040, -0.0125))]
        if mp:
            out += [prism(smooth([(-0.050, -0.0130, 0.002), (-0.036, -0.0105, 0.002), (-0.036, -0.0060, 0.002), (-0.050, -0.0070, 0.002)]), *sorted((s * 0.0122, s * 0.0152))) for s in SIDES]
        return merge(out)
    g.part('mandos', 'fijo', 'steel', ctl, 0.0005)
    # ---- cargador
    ln = 0.072 if mp else 0.0
    def at(y): return gz - 0.0035 - 0.0190 * ((gt + 0.003 - y) / 0.0975) * 1.0
    a = math.atan2(0.0195, 0.0975)
    def mag(hi):
        y1 = gt - 0.094 - ln; ys = (-0.026, y1)
        o = prism([(at(y) + q, y) for y, q in ((ys[0], 0.0150), (ys[1], 0.0150), (ys[1], -0.0150), (ys[0], -0.0150))], -0.0108, 0.0108)
        if hi and mp:
            cut(o, [cyl(0, gt - 0.110 - i * 0.016, at(gt - 0.110 - i * 0.016) - 0.006, 0.0018, 0.04, 'x', 12) for i in range(int((ln - 0.02) / 0.016))])
        return o
    g.part('cargador', 'cargador', 'mag', mag, 0.0010)
    yb = gt - 0.0955 - ln
    g.part('base_cargador', 'cargador', 'pblack', lambda hi: prism(smooth([(at(yb) - 0.0200, yb + 0.0020, 0.001), (at(yb) + 0.0195, yb + 0.0040, 0.001), (at(yb) + 0.0215, yb - 0.0050, 0.003), (at(yb) - 0.0210, yb - 0.0070, 0.003)]), -0.0148, 0.0148), 0.0012)
    g.part('base_plus', 'base_plus', 'pblack', lambda hi: prism(smooth([(at(yb) - 0.0200, yb + 0.0020, 0.001), (at(yb) + 0.0195, yb + 0.0040, 0.001), (at(yb) + 0.0200, yb - 0.0190, 0.004), (at(yb) - 0.0240, yb - 0.0210, 0.004)]), -0.0150, 0.0150), 0.0014)
    g.part('vaina', 'cargador', 'brass', lambda hi: lathe([(at(-0.02) - 0.0120, 0.0048), (at(-0.02) + 0.0060, 0.0047)], (0, -0.0215, 0), 'z', 16 if hi else 8), 0.0002)
    g.part('bala', 'cargador', 'copper', lambda hi: lathe([(at(-0.02) + 0.0055, 0.0045), (at(-0.02) + 0.0110, 0.0036), (at(-0.02) + 0.0142, 0.0012)], (0, -0.0215, 0), 'z', 16 if hi else 8), 0.0002)
    if mp:
        g.part('asidero_frontal', 'fijo', 'poly', lambda hi: zf_flip(rloft([(0.0205, 0.0150, 0.0230, 0.0560, 0.0060), (0.0340, 0.0150, 0.0200, 0.0580, 0.0060), (0.0500, 0.0135, 0.0170, 0.0610, 0.0060), (0.0530, 0.0100, 0.0130, 0.0615, 0.0045)], 6 if hi else 3, 'y')), 0.0010, angle=45)
    return g


def zf_flip(o):
    """Refleja en Y las secciones hechas hacia arriba."""
    zf.set_coords(o, zf.coords(o) * np.array([1, -1, 1])); zf.recalc(o)
    return o


def sparrow_p9():
    return pistol('SPARROW P9', 0.20, 0.06, False, '9 x 19', 0.0080)


def raven_k2():
    return pistol('RAVEN K2', 0.26, 0.07, True, '9 x 19 AUTO', 0.0074)


def hades_44():
    g = Gun(HW=0.012); L, Z = 0.28, -0.085; M = L - 0.085; gz, gt = -0.030, -0.018; y = 0.006; cy = 0.004
    def frame(hi):
        n = 8 if hi else 3
        o = prism(smooth([(Z + 0.016, 0.0220, 0.008), (Z + 0.034, 0.0295, 0.008), (0.062, 0.0295), (0.062, -0.0160, 0.006), (0.040, -0.0265, 0.006), (-0.022, -0.0265, 0.003), (-0.050, -0.0300, 0.006), (Z + 0.018, -0.0120, 0.010)], n), -0.0118, 0.0118)
        c = [prism([(-0.0215, -0.0190), (0.0290, -0.0190), (0.0290, 0.0255), (-0.0215, 0.0255)], -0.03, 0.03)]
        if hi:
            c += [slot(q * 0.0118, -0.0225, 0.004, 0.030, 0.0014, 0.0014) for q in SIDES]
        return cut(o, c)
    g.part('armazon', 'fijo', 'body', frame, 0.0014, angle=30, engrave=lambda: [text('.44 MAG', 0.0050, 0.0007, (0.0118, -0.0050, 0.0450), 1)])
    g.part('escudo', 'fijo', 'body', lambda hi: lathe([(-0.0290, 0.0150), (-0.0215, 0.0200), (-0.0195, 0.0200)], (0, cy, 0), 'z', 44 if hi else 20), 0.0006)
    def barrel(hi):
        n = 44 if hi else 20
        b = lathe([(0.055, 0.0128), (M - 0.0015, 0.0124), (M, 0.0110)], (0, y, 0), 'z', n)
        rib = prism([(-0.0062, 0.010), (0.0062, 0.010), (0.0046, 0.0275), (-0.0046, 0.0275)], 0.056, M - 0.002, 'z')
        lug = prism(smooth([(0.056, 0.000), (M - 0.002, 0.000), (M - 0.002, -0.0100, 0.002), (M - 0.010, -0.0165, 0.004), (0.056, -0.0165)], 6 if hi else 3), -0.0078, 0.0078)
        o = union(b, [rib, lug])
        c = [cyl(0, y, M, 0.0058, 0.05, 'z', 28 if hi else 12), lathe([(M - 0.0015, 0.0056), (M + 0.001, 0.0080)], (0, y, 0), 'z', 28 if hi else 12)]
        c += [slot(0, 0.0205, 0.0760 + i * 0.0260, 0.0175, 0.0052, 0.03) for i in range(int((M - 0.075) / 0.026))]
        return cut(o, c)
    g.part('canon', 'fijo', 'body', barrel, 0.0007, engrave=lambda: [text('HADES 44', 0.0096, 0.0009, (-0.0124, y - 0.001, 0.122), -1), text('ZERO FRONT ARMS', 0.0058, 0.0008, (0.0124, y - 0.001, 0.118), 1)])
    g.part('anima', 'fijo', 'void', P.bore(M - 0.018, y, 0.0056), 0)
    def cylinder(hi):
        n = 60 if hi else 24; r = 0.0212
        o = lathe([(-0.0185, r - 0.0012), (-0.0175, r), (0.0205, r), (0.0262, r - 0.0030)], (0, cy, 0), 'z', n)
        c = []
        for i in range(6):
            a = i / 6 * H.TAU
            fl = lathe([(-0.0020, 0.0008), (0.0040, 0.0046), (0.0400, 0.0046)], (0, 0, 0), 'z', 20 if hi else 8)
            c.append(zf.place(zf.place(fl, (0.0232, 0, 0)), (0, cy, 0), zf.rz(a)))
            q = a + PI / 6
            c.append(cyl(0.0130 * math.cos(q), cy + 0.0130 * math.sin(q), 0.0200, 0.0056, 0.030, 'z', 22 if hi else 10))
            if hi:
                c.append(zf.place(box(0.0212, 0.0030, -0.0125, 0.0024, 0.0042, 0.0050), (0, cy, 0), zf.rz(q)))
        return cut(o, c)
    g.part('tambor', 'palanca', 'body', cylinder, 0.0004)
    g.part('culotes', 'palanca', 'brass', lambda hi: merge([lathe([(-0.0196, 0.0058), (-0.0186, 0.0062), (-0.0180, 0.0062)], (0.0130 * math.cos(i / 6 * H.TAU + PI / 6), cy + 0.0130 * math.sin(i / 6 * H.TAU + PI / 6), 0), 'z', 20 if hi else 10) for i in range(6)]), 0)
    g.part('balas', 'palanca', 'copper', lambda hi: merge([lathe([(0.0080, 0.0054), (0.0150, 0.0048), (0.0180, 0.0030)], (0.0130 * math.cos(i / 6 * H.TAU + PI / 6), cy + 0.0130 * math.sin(i / 6 * H.TAU + PI / 6), 0), 'z', 18 if hi else 8) for i in range(6)]), 0)
    g.part('varilla', 'palanca', 'steel', lambda hi: merge([lathe([(0.020, 0.0034), (0.0560, 0.0034)], (0, cy, 0), 'z', 18 if hi else 8), prism(smooth([(0.0262, 0.0040), (0.0288, 0.0040), (0.0288, -0.0200), (0.0262, -0.0200)]), -0.0090, 0.0060)]), 0.0003)
    ax = 0.038
    g.part('punto_mira', 'fijo', 'dark', lambda hi: cut(prism([(M - 0.0360, 0.0265), (M - 0.0040, 0.0265), (M - 0.0100, ax), (M - 0.0140, ax)], -0.0017, 0.0017), [box(0, 0.0265 + 0.0024 + i * 0.0020, M - 0.0335 + i * 0.0042, 0.01, 0.0006, 0.0040) for i in range(4)] if hi else []), 0.0003)
    zr = Z + 0.020
    def rear(hi):
        o = merge([box(0, 0.0300, zr + 0.010, 0.0110, 0.0040, 0.034)])
        b = cut(box(0, 0.0340, zr, 0.0160, 0.0080, 0.0050), [box(0, 0.0380, zr, 0.0070, 0.0110, 0.02)])
        return merge([o, b])
    g.part('alza', 'miras', 'dark', rear, 0.0004)
    g.part('martillo', 'fijo', 'steel', lambda hi: cut(prism(smooth([(Z + 0.0300, 0.0100), (Z + 0.0270, 0.0270, 0.003), (Z + 0.0120, 0.0345, 0.003), (Z - 0.0040, 0.0330, 0.002), (Z - 0.0020, 0.0295, 0.002), (Z + 0.0100, 0.0270, 0.004), (Z + 0.0120, 0.0080)], 6 if hi else 3), -0.0038, 0.0038), [box(0, 0.0345 - i * 0.0002, Z + 0.0005 + i * 0.0022, 0.01, 0.0014, 0.0010) for i in range(4)] if hi else []), 0.0006)
    g.part('guardamonte', 'fijo', 'body', lambda hi: sweep([(-0.0170, -0.0275), (-0.0155, -0.0380)] + arc(-0.0065, -0.0380, 0.0085, PI, PI * 1.5, 7 if hi else 3) + arc(0.0260, -0.0360, 0.0105, -PI / 2, -0.10, 7 if hi else 3) + [(0.0385, -0.0250)], 0.0100, 0.0036), 0.0010)
    g.part('gatillo', 'gatillo', 'bare', lambda hi: prism(smooth([(0.0020, -0.0240), (0.0110, -0.0240), (0.0080, -0.0310, 0.004), (0.0110, -0.0410, 0.002), (0.0085, -0.0418, 0.001), (0.0040, -0.0340, 0.005)]), -0.0036, 0.0036), 0.0008)
    def wood(hi):
        k = 20 if hi else 9; rows = []
        for i in range(k + 1):
            t = i / k; yy = gt + 0.008 - t * 0.104
            fr = gz + 0.0170 - 0.0290 * t - 0.0040 * math.sin(t * PI) + (0.0016 * math.cos((t - 0.26) * PI * 6.4) if 0.12 < t < 0.9 else 0)
            bk = gz - 0.0270 - 0.0330 * t - 0.0030 * math.sin(min(1, t * 1.2) * PI)
            rows.append((yy, (fr + bk) / 2, 0, 0.0270 + 0.0060 * math.sin(min(1, 0.1 + t * 0.8) * PI) + 0.0030 * zf.smoothstep(0.7, 1, t), fr - bk))
        return loft(rows, 48 if hi else 16, 2.4)
    g.part('cachas', 'fijo', 'wood', wood, 0.0012, angle=50)
    g.part('tornillo', 'fijo', 'brass', P.pins(g, [(gz - 0.026, gt - 0.050, 0.0038)], 0.0158), 0)
    g.part('pestillo', 'fijo', 'steel', lambda hi: prism(smooth([(Z + 0.040, -0.0010, 0.002), (Z + 0.054, 0.0000, 0.002), (Z + 0.054, 0.0070, 0.002), (Z + 0.040, 0.0080, 0.002)]), -0.0148, -0.0116), 0.0008)
    g.part('pasadores', 'fijo', 'steel', P.pins(g, [(-0.030, -0.0150, 0.0024), (0.044, -0.0150, 0.0026)], 0.0116), 0)
    return g


g = globals()[NAME]()
bpy.context.scene['acabados'] = json.dumps(FIN[NAME])
bpy.context.scene['veta'] = 'z' if NAME == 'hades_44' else 'y'      # la madera sigue la forma de la pieza
zf.save(os.path.join(zf.ROOT, 'art', 'build', NAME + '.blend'))
print(f'ARMA {NAME}: {len(g.PARTS)} piezas, juego {sum(p[3] for p in g.PARTS)} triángulos, alta {sum(p[2] for p in g.PARTS)}, {time.time()-T0:.0f} s')
if zf.arg('lista'):
    for p in g.PARTS:
        print(f'  {p[1]:14s} {p[0]:18s} alta {p[2]:6d} juego {p[3]:5d}')
