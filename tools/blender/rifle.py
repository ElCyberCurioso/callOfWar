"""AX-14, paso 1: piezas del fusil (alta y juego).  -> art/build/rifle.blend

Origen en el gatillo a la altura del ánima, +Z hacia la boca. Medidas iguales a las del modelo procedural del juego
(client/src/render/weapon/bodies.ts), de donde salen los anclajes de manos, miras y accesorios.
"""
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
import hard as H
from hard import arc, bevel, box, cut, cyl, lathe, loft, merge, prism, rail, roll, screw, slot, sweep, text, union

T0 = time.time()
zf.reset()
HC, LC = zf.collection('Arma_alta'), zf.collection('Arma_juego')
HW, TOP, BOT = 0.012, 0.030, -0.042
Z0, Z1, HG1 = -0.115, 0.150, 0.423
MZ = 0.074                      # cargador
PARTS = []


def part(name, group, mat, f, bev=0.0008, low_bev=True, seg=3, angle=32, engrave=None):
    """Construye la pieza dos veces: alta con detalle, y malla de juego."""
    out = []
    for hi in (True, False):
        o = f(hi)
        if bev:
            bevel(o, hi, bev, seg, angle, low_bev)
        if hi and engrave:      # los grabados van después del bisel
            cut(o, engrave())
        o.name = o.data.name = name + ('.hi' if hi else '.low')
        for c in list(o.users_collection):
            c.objects.unlink(o)
        (HC if hi else LC).objects.link(o)
        o['part'], o['group'], o['mat'] = name, group, mat
        o.hide_render = not hi
        out.append(o)
    n = [sum(len(p.vertices) - 2 for p in o.data.polygons) for o in out]
    PARTS.append((name, group, *n))
    return out


# ================================================================ cajón superior
def upper(hi):
    s = [(-HW, -0.0105), (HW, -0.0105), (HW, 0.0185), (0.0085, 0.0275), (0.0085, TOP), (-0.0085, TOP), (-0.0085, 0.0275), (-HW, 0.0185)]
    o = prism(s, Z0, Z1, 'z')
    # refuerzo delantero y alojamiento del empujador
    o = union(o, [prism([(Z1 - 0.012, -0.0098), (Z1 - 0.0002, -0.0098), (Z1 - 0.0002, 0.021), (Z1 - 0.009, 0.021)], -HW - 0.0016, HW + 0.0016),
                  prism([(-0.060, 0.0035), (-0.020, 0.0065), (-0.006, 0.0125), (-0.006, 0.0165), (-0.020, 0.021), (-0.060, 0.0215)], 0.008, HW + 0.0078)])
    cuts = [box(HW + 0.001, 0.0095, 0.038, 0.017, 0.0148, 0.056)]          # ventana de expulsión, con hueco real
    if hi:
        cuts += [slot(s_ * HW, 0.0135, -0.088, 0.030, 0.0060, 0.0016) for s_ in (-1, 1)]
        cuts += [slot(-HW, 0.0060, z, 0.040, 0.0050, 0.0016) for z in (0.110,)]
        cuts += [box(s_ * HW, -0.0045, 0.03, 0.0010, 0.0008, 0.22) for s_ in (-1,)]
    return cut(o, cuts)
part('cajon_sup', 'fijo', 'body', upper, engrave=lambda: [text('CAL. 5.56 mm', 0.0062, 0.0006, (-HW, 0.0135, 0.030), -1), text('T14', 0.0065, 0.0006, (HW, 0.0130, 0.105), 1)])

part('rail_cajon', 'fijo', 'dark', lambda hi: rail(Z0 + 0.002, Z1 - 0.0005, TOP - 0.0004, hi), 0.0005)


def port(hi):   # marco, deflector de vainas y bisagra
    x = HW + 0.0004
    o = prism([(0.0065, -0.0010), (0.0695, -0.0010), (0.0695, 0.0200), (0.0065, 0.0200)], x - 0.002, x + 0.0014)
    cut(o, [box(x, 0.0095, 0.038, 0.02, 0.0148, 0.0565)])
    d = prism([(-0.006, 0.0030), (0.0055, 0.0005), (0.0055, 0.0185), (0.0, 0.0175)], x - 0.002, x + 0.0075)
    cut(d, [box(x + 0.0105, 0.010, 0.0085, 0.012, 0.04, 0.012, zf.ry(0.7))])
    return merge([o, d])
part('ventana', 'fijo', 'body', port)


def assist(hi):
    o = lathe([(-0.0095, 0.0050), (-0.0085, 0.0062), (-0.0035, 0.0062), (-0.0030, 0.0052), (0.008, 0.0052)], (HW + 0.0036, 0.0125, -0.061), 'z', 28 if hi else 12)
    if hi:
        cut(o, [box(HW + 0.0036 + 0.0062 * math.cos(a), 0.0125 + 0.0062 * math.sin(a), -0.0665, 0.0011, 0.0011, 0.0055, zf.rz(a)) for a in np.linspace(0, H.TAU, 14, endpoint=False)])
    return o
part('empujador', 'fijo', 'steel', assist, 0.0003)


def cover(hi):   # tapa guardapolvo abierta, colgando de su eje
    o = box(0, 0, 0, 0.0013, 0.0150, 0.0540)
    if hi:
        union(o, [box(0.0009, 0, 0, 0.0008, 0.0085, 0.040), cyl(-0.001, -0.003, 0.012, 0.0028, 0.0035, 'x', 14)])
    zf.place(o, (HW + 0.0052, -0.0105, 0.038), zf.rz(0.22))
    return merge([o, cyl(HW + 0.0030, -0.0030, 0.038, 0.0014, 0.066, 'z', 10 if hi else 6)])
part('guardapolvo', 'fijo', 'steel', cover, 0.0003)


# ================================================================ cajón inferior
def lower(hi):
    w = HW + 0.0009
    s = [(Z0 + 0.004, -0.0100), (Z1 - 0.013, -0.0100), (Z1 - 0.013, -0.0250), (Z1 - 0.028, -0.0390), (0.116, -0.0400), (0.1125, -0.0590), (0.0372, -0.0590), (0.0372, -0.0440), (-0.060, -0.0440), (-0.074, -0.0380), (-0.090, -0.0340), (Z0 + 0.010, -0.0200)]
    o = prism(s, -w, w)
    well = prism([(0.0358, -0.0590), (0.1140, -0.0590), (0.1160, -0.0460), (0.1120, -0.0190), (0.0385, -0.0190), (0.0345, -0.0460)], -w - 0.0022, w + 0.0022)
    o = union(o, [well])
    lip = prism([(0.0335, -0.0595), (0.1155, -0.0595), (0.1165, -0.0535), (0.0330, -0.0535)], -w - 0.0036, w + 0.0036)
    o = union(o, [lip])
    cuts = [box(0, -0.045, MZ + 0.001, 0.0236, 0.052, 0.0640)]
    if hi:
        for s_ in (-1, 1):
            cuts += [prism([(0.047, -0.0525), (0.102, -0.0525), (0.105, -0.0440), (0.100, -0.0255), (0.049, -0.0255), (0.045, -0.0440)], s_ * (w + 0.0022) - 0.0007, s_ * (w + 0.0022) + 0.0007)]
            cuts += [cyl(s_ * w, -0.0275, -0.0040, 0.0100, 0.0008, 'x', 32)]
    return cut(o, cuts)
_w = HW + 0.0024
part('cajon_inf', 'fijo', 'body', lower, engrave=lambda: [
    text('AX-14', 0.0115, 0.0008, (-_w, -0.0350, 0.075), -1), text('ZERO FRONT ARMS', 0.0050, 0.0007, (-_w, -0.0462, 0.075), -1),
    text('ZF 014207', 0.0054, 0.0006, (-HW - 0.0009, -0.0200, -0.0560), -1), text('AX-14', 0.0115, 0.0008, (_w, -0.0350, 0.079), 1)])


def ears(hi):   # orejas de los pasadores y nervio de unión
    w = HW + 0.0009
    out = []
    for z in (Z0 + 0.022, Z1 - 0.024):
        out.append(cut(union(box(0, -0.0145, z, w * 2 + 0.0016, 0.0100, 0.0150), [cyl(0, -0.0180, z, 0.0068, w * 2 + 0.0016, 'x', 28 if hi else 12)]), [box(0, -0.018, z, w * 2 - 0.006, 0.04, 0.04)]))
    return merge(out)
part('orejas', 'fijo', 'body', ears, 0.0005)


def pins(hi):
    w = HW + 0.0018; n = 24 if hi else 8
    out = []
    for z, y, r in ((Z0 + 0.022, -0.0180, 0.0040), (Z1 - 0.024, -0.0180, 0.0040), (0.0060, -0.0230, 0.0024), (-0.0190, -0.0210, 0.0024), (0.0300, -0.0170, 0.0018)):
        for s_ in (-1, 1):
            e = [(-0.002, r), (0.0007, r), (0.0011, r * 0.82)]
            o = lathe([(a * s_, b) for a, b in (e if s_ > 0 else e[::-1])], (s_ * (w if r > 0.003 else w - 0.0009), y, z), 'x', n)
            if hi:
                cut(o, [cyl(s_ * (w + 0.0012), y, z, r * 0.42, 0.0014, 'x', 16)])
            out.append(o)
    return merge(out)
part('pasadores', 'fijo', 'steel', pins, 0)


def controls(hi):   # selector a ambos lados, retén del cierre, retén del cargador
    w = HW + 0.0009; out = []
    for s_ in (-1, 1):
        L = 0.021 if s_ < 0 else 0.014
        o = union(cyl(s_ * (w + 0.0014), -0.0275, -0.0400, 0.0058, 0.0040, 'x', 32 if hi else 12),
                  [prism([(-0.0400, -0.0312), (-0.0400 + L, -0.0288), (-0.0400 + L + 0.002, -0.0262), (-0.0400 + L, -0.0240), (-0.0400, -0.0232)], *sorted((s_ * (w + 0.0008), s_ * (w + 0.0046))))])
        if hi:
            cut(o, [box(s_ * (w + 0.0048), -0.0265, -0.0400 + L * 0.55 + i * 0.0022, 0.0012, 0.02, 0.0009) for i in range(3)])
        out.append(o)
    # retén del cierre (izquierda): paleta superior estriada y cola
    x = -w - 0.0020
    b = prism([(0.0250, -0.0440), (0.0335, -0.0440), (0.0345, -0.0300), (0.0375, -0.0265), (0.0375, -0.0120), (0.0215, -0.0120), (0.0215, -0.0265), (0.0245, -0.0300)], x - 0.0018, x + 0.0012)
    if hi:
        cut(b, [box(x - 0.0018, -0.0145 - i * 0.0022, 0.0295, 0.0012, 0.0010, 0.03) for i in range(6)])
    out.append(b)
    return merge(out)
part('mandos', 'fijo', 'steel', controls, 0.0005)


def mag_release(hi):
    w = HW + 0.0009
    f = prism([(0.0365, -0.0385), (0.0560, -0.0385), (0.0560, -0.0350), (0.0400, -0.0350), (0.0400, -0.0240), (0.0365, -0.0240)], w - 0.001, w + 0.0060)
    b = cyl(w + 0.0025, -0.0300, 0.0470, 0.0052, 0.0060, 'x', 28 if hi else 12)
    if hi:
        cut(b, [box(w + 0.0056, -0.0300 + i * 0.0018, 0.0470, 0.0010, 0.0007, 0.02) for i in range(-2, 3)])
    return merge([f, b])
part('reten_cargador', 'fijo', 'steel', mag_release, 0.0005)


def guard(hi):
    p = [(-0.021, -0.0445), (-0.018, -0.0560)] + arc(-0.010, -0.0560, 0.0085, math.pi, math.pi * 1.5, 7 if hi else 4) + arc(0.0270, -0.0560, 0.0085, -math.pi / 2, 0, 7 if hi else 4) + [(0.0365, -0.0480), (0.0370, -0.0425)]
    o = sweep(p, 0.0125, 0.0026)
    if hi:
        union(o, [cyl(s_ * 0.0058, -0.0445, 0.0350, 0.0024, 0.0030, 'x', 16) for s_ in (-1, 1)])
    return o
part('guardamonte', 'fijo', 'body', guard, 0.0006)


def trigger(hi):
    p = [(0.0010, -0.0400), (0.0078, -0.0400), (0.0062, -0.0470), (0.0056, -0.0525), (0.0066, -0.0585), (0.0092, -0.0632), (0.0072, -0.0640), (0.0035, -0.0600), (0.0018, -0.0530), (0.0014, -0.0460)]
    o = prism(p, -0.0034, 0.0034)
    if hi:
        cut(o, [box(0.0011 * i, -0.055, 0.0068, 0.0004, 0.016, 0.0016) for i in range(-2, 3)])
    return o
part('gatillo', 'gatillo', 'bare', trigger, 0.0009, angle=25)


# ================================================================ cierre y palanca
def carrier(hi):
    o = lathe([(-0.052, 0.0060), (-0.0505, 0.0072), (0.022, 0.0072), (0.0225, 0.0060), (0.0268, 0.0060)], (HW - 0.0062, 0.0095, 0.038), 'z', 36 if hi else 14)
    cuts = [box(HW - 0.0062, 0.0095 + 0.0105, 0.030, 0.03, 0.008, 0.2), box(HW - 0.0062, 0.0095 - 0.0106, 0.030, 0.03, 0.008, 0.2)]
    if hi:
        cuts += [slot(HW + 0.001, 0.0088, 0.022, 0.020, 0.0034, 0.0030), cyl(HW + 0.001, 0.0105, 0.044, 0.0011, 0.004, 'x', 14), cyl(HW + 0.001, 0.0105, 0.049, 0.0011, 0.004, 'x', 14)]
        cuts += [box(HW + 0.0012, 0.0095, -0.004 - i * 0.0030, 0.0016, 0.02, 0.0013) for i in range(3)]
    o = cut(o, cuts)
    ext = box(HW - 0.0004, 0.0098, 0.0555, 0.0024, 0.0046, 0.0170)
    return merge([o, ext])
part('portacierre', 'cerrojo', 'bare', carrier, 0.0004)


def handle(hi):   # palanca de montar en T
    y = TOP - 0.0062
    stem = box(0, y, Z0 + 0.020, 0.0120, 0.0070, 0.056)
    t = prism([(-0.0195, Z0 - 0.0065), (-0.0140, Z0 - 0.0010), (0.0140, Z0 - 0.0010), (0.0195, Z0 - 0.0065), (0.0195, Z0 - 0.0135), (0.0120, Z0 - 0.0120), (-0.0120, Z0 - 0.0120), (-0.0195, Z0 - 0.0135)], y - 0.0034, y + 0.0040, 'y')
    latch = prism([(-0.0245, Z0 - 0.0145), (-0.0105, Z0 - 0.0125), (-0.0105, Z0 - 0.0020), (-0.0150, Z0 - 0.0010), (-0.0225, Z0 - 0.0060)], y - 0.0026, y + 0.0032, 'y')
    if hi:
        cut(t, [box(0.0195 - 0.0004, y, Z0 - 0.0125 + i * 0.0021, 0.0016, 0.02, 0.0009) for i in range(3)])
        cut(latch, [box(-0.0245 + 0.0010, y, Z0 - 0.0125 + i * 0.0021, 0.0020, 0.02, 0.0009, zf.ry(0.35)) for i in range(4)])
        cut(latch, [cyl(-0.0135, y + 0.003, Z0 - 0.006, 0.0015, 0.0018, 'y', 14)])
    return merge([stem, t, latch])
part('palanca', 'palanca', 'dark', handle, 0.0006)


# ================================================================ empuñadura y culata
def grip(hi):
    gy, gz = -0.034, -0.035
    k = 14 if hi else 8
    rows = []
    for i in range(k + 1):
        t = i / k
        y = gy + 0.0035 - t * 0.1175
        front = gz + 0.0185 - 0.0325 * t - 0.0030 * math.sin(t * math.pi) + (0.0011 * math.cos((t - 0.24) * math.pi * 7.6) if 0.08 < t < 0.92 else 0)
        back = gz - 0.0285 - 0.0285 * t - 0.0035 * math.sin(min(1, t * 1.25) * math.pi)
        w = 0.0262 + 0.0040 * math.sin(min(1, 0.15 + t) * math.pi) + 0.0020 * zf.smoothstep(0.85, 1, t)
        rows.append((y, (front + back) / 2, 0, w, front - back))
    o = loft(rows, 40 if hi else 14, 2.9)
    tail = prism([(gz - 0.044, gy + 0.0085), (gz - 0.020, gy + 0.0040), (gz - 0.018, gy - 0.0110), (gz - 0.031, gy - 0.0150), (gz - 0.036, gy - 0.0020)], -0.0112, 0.0112)
    return union(o, [tail])
part('empunadura', 'empunadura', 'grip', grip, 0.0014, angle=40)


def grip_plate(hi):
    o = box(0, -0.1515, -0.0708, 0.0262, 0.0050, 0.0440, zf.rx(-0.06))
    if hi:
        cut(o, [box(0, -0.1545, -0.088 + i * 0.0055, 0.018, 0.0024, 0.0022, zf.rx(-0.06)) for i in range(7)])
    return o
part('tapa_empunadura', 'empunadura', 'rubber', grip_plate, 0.0016)

BY = 0.0062    # eje del tubo de retroceso


def tube(hi):
    n = 40 if hi else 16
    t = lathe([(-0.165, 0.0146), (-0.1165, 0.0146)], (0, BY, 0), 'z', n)
    nut = lathe([(-0.1340, 0.0166), (-0.1328, 0.0178), (-0.1240, 0.0178), (-0.1230, 0.0166)], (0, BY, 0), 'z', n)
    if hi:
        cut(nut, [box(0.0178 * math.cos(a), BY + 0.0178 * math.sin(a), -0.1318, 0.0048, 0.0052, 0.0060, zf.rz(a)) for a in np.linspace(0.3, 0.3 + H.TAU, 6, endpoint=False)])
    plate = prism([(-0.0140, BY - 0.006), (-0.0085, BY - 0.0275), (0.0085, BY - 0.0275), (0.0140, BY - 0.006), (0.0130, BY + 0.0125), (0.0070, BY + 0.0165), (-0.0070, BY + 0.0165), (-0.0130, BY + 0.0125)], -0.1232, -0.1140, 'z')
    if hi:
        cut(plate, [cyl(s_ * 0.0145, BY - 0.0080, -0.1186, 0.0040, 0.0040, 'x', 20) for s_ in (-1, 1)])
    return merge([t, nut, plate])
part('tubo', 'fijo', 'dark', tube, 0.0006)


def stock(hi):
    top = 0.0205
    s = [(-0.1500, BY + 0.0165), (-0.1560, top), (-0.3240, top), (-0.3240, -0.0980), (-0.3110, -0.0980), (-0.2560, -0.0500), (-0.2200, -0.0225), (-0.1640, -0.0135), (-0.1500, -0.0110)]
    o = prism(s, -0.0170, 0.0170)
    # carrilleras a los lados y vientre estrecho
    ck = prism([(-0.1660, 0.0200), (-0.3160, 0.0200), (-0.3160, -0.0020), (-0.2900, -0.0100), (-0.1850, -0.0100), (-0.1660, -0.0020)], -0.0215, 0.0215)
    o = union(o, [ck])
    cuts = [prism([(-0.2350, -0.0215), (-0.3080, -0.0215), (-0.3080, -0.0800)] + arc(-0.3040, -0.0850, 0.003, -math.pi, -0.6, 4), -0.03, 0.03)] if False else []
    cuts += [prism([(-0.2480, -0.0250), (-0.3060, -0.0250), (-0.3060, -0.0730)], s_ * 0.0170 - 0.0050, s_ * 0.0170 + 0.0050) for s_ in (-1, 1)]
    cuts += [slot(0, -0.0480, -0.3150, 0.030, 0.0075, 0.06, 'x', 'y')]       # portafusil
    if hi:
        cuts += [slot(s_ * 0.0215, 0.0050, -0.1960 - i * 0.0230, 0.0160, 0.0042, 0.0024) for s_ in (-1, 1) for i in range(5)]
        cuts += [cyl(s_ * 0.0215, 0.0040, -0.3060, 0.0048, 0.0060, 'x', 24) for s_ in (-1, 1)]
        cuts += [box(0, top + 0.0002, -0.1800 - i * 0.0050, 0.020, 0.0016, 0.0018) for i in range(26)]
    o = cut(o, cuts)
    return o
part('culata', 'culata', 'poly', stock, 0.0022, angle=28)


def pad(hi):
    s = [(-0.3225, 0.0205), (-0.3350, 0.0190), (-0.3395, 0.0110), (-0.3400, -0.0400), (-0.3380, -0.0930), (-0.3340, -0.0990), (-0.3225, -0.0995)]
    o = prism(s, -0.0168, 0.0168)
    if hi:
        cut(o, [box(0, 0.0120 - i * 0.0058, -0.3400, 0.05, 0.0024, 0.0056) for i in range(19)])
    return o
part('cantonera', 'culata', 'rubber', pad, 0.0026)


def lever(hi):
    o = prism([(-0.2060, -0.0170), (-0.1660, -0.0150), (-0.1640, -0.0195), (-0.1900, -0.0260), (-0.2060, -0.0250)], -0.0075, 0.0075)
    if hi:
        cut(o, [box(0, -0.0258, -0.187 - i * 0.003, 0.02, 0.0020, 0.0013) for i in range(5)])
    return o
part('palanca_culata', 'culata', 'pblack', lever, 0.0008)

# ================================================================ guardamanos
S = 0.0195     # semiancho


def section(k=0.0):
    a = S + k
    return [(0.0095, -0.0205 - k), (a, -0.0100), (a, 0.0125), (0.0125, 0.0290 + k * 0.4), (0.0085, TOP), (-0.0085, TOP), (-0.0125, 0.0290 + k * 0.4), (-a, 0.0125), (-a, -0.0100), (-0.0095, -0.0205 - k)]


def handguard(hi):
    o = prism(section(), Z1 + 0.0015, HG1, 'z')
    inner = [(0.0070, -0.0170), (0.0165, -0.0080), (0.0165, 0.0110), (0.0085, 0.0225), (-0.0085, 0.0225), (-0.0165, 0.0110), (-0.0165, -0.0080), (-0.0070, -0.0170)]
    cuts = [prism(inner, Z1 + 0.012, HG1 + 0.01, 'z')]
    for z in ((0.172, 0.352, 0.398) if not hi else (0.172, 0.352, 0.398)):
        cuts.append(slot(0, 0.0012, z, 0.030, 0.0078, 0.06))                   # ranuras laterales a través
    # ranuras de aligerado en los chaflanes superiores
    for i in range(8):
        for s_ in (-1, 1):
            cuts.append(zf.place(slot(0, 0, 0, 0.0200, 0.0066, 0.010), (s_ * 0.0160, 0.0210, 0.176 + i * 0.0315), zf.rz(s_ * 0.70)))
    cuts += [slot(0, -0.0200, z, 0.030, 0.0078, 0.012, 'y') for z in (0.172, 0.398)]
    return cut(o, cuts)
part('guardamanos', 'fijo', 'body', handguard, 0.0008)

part('rail_guardamanos', 'fijo', 'dark', lambda hi: rail(Z1 + 0.0020, HG1 - 0.0010, TOP - 0.0004, hi), 0.0005)


def barrel_nut(hi):
    o = lathe([(0.1488, 0.0190), (0.1500, 0.0200), (0.1560, 0.0200), (0.1570, 0.0190)], (0, 0, 0), 'z', 40 if hi else 16)
    return o


def clamp(hi):   # abrazadera del guardamanos con dos tornillos
    o = box(0, -0.0225, 0.1620, 0.0230, 0.0070, 0.0190)
    out = [o]
    for z in (0.1570, 0.1670):
        for s_ in (-1, 1):
            out.append(screw(s_ * 0.0115, -0.0230, z, 0.0025, s_, hi))
    return merge(out)
part('abrazadera', 'fijo', 'steel', clamp, 0.0006)


def side_rails(hi):
    out = []
    for a, x in ((-math.pi / 2, S - 0.0003), (math.pi / 2, -S + 0.0003)):
        out.append(roll(rail(0.3560, 0.4150, 0, hi), a, x, 0.0012))
    out.append(roll(rail(0.3560, 0.4150, 0, hi), math.pi, 0, -0.0202))
    return merge(out)
part('railes', 'fijo', 'dark', side_rails, 0.0005)


def panel(hi, w=0.0215, z0=0.1950, z1=0.3400):
    """Cubierta de polímero con costillas para la mano de apoyo (se monta tumbada, base en y=0)."""
    sec = [(-w / 2, 0), (w / 2, 0), (w / 2, 0.0045), (w / 2 - 0.0042, 0.0085), (-w / 2 + 0.0042, 0.0085), (-w / 2, 0.0045)]
    o = prism(sec, z0, z1, 'z')
    n = 9
    p = (z1 - z0 - 0.012) / n
    o = cut(o, [prism([(z0 + 0.006 + p * (i + 0.62), 0.0098), (z0 + 0.006 + p * (i + 0.72), 0.0066), (z0 + 0.006 + p * (i + 0.95), 0.0066), (z0 + 0.006 + p * (i + 1.05), 0.0098)], -0.03, 0.03) for i in range(n - 1)] if hi else [])
    return o
part('cubierta_L', 'fijo', 'grip', lambda hi: roll(panel(hi), math.pi / 2, -S + 0.0004, 0.0012), 0.0010)
part('cubierta_R', 'cubiertas', 'grip', lambda hi: roll(panel(hi), -math.pi / 2, S - 0.0004, 0.0012), 0.0010)
part('cubierta_B', 'cubiertas', 'grip', lambda hi: roll(panel(hi, 0.0190), math.pi, 0, -0.0200), 0.0010)


def qd(hi):   # anclajes de correa
    o = [cyl(-HW - 0.0018, 0.0100, Z0 + 0.012, 0.0056, 0.0034, 'x', 28 if hi else 10)]
    if hi:
        cut(o[0], [cyl(-HW - 0.0030, 0.0100, Z0 + 0.012, 0.0036, 0.0040, 'x', 24)])
    return merge(o)
part('anclaje_correa', 'fijo', 'steel', qd, 0.0004)

# ================================================================ cañón
def barrel(hi):
    n = 40 if hi else 16
    b = lathe([(Z1 - 0.004, 0.0098), (0.300, 0.0098), (0.304, 0.0086), (0.4585, 0.0086), (0.4610, 0.0078), (0.5290, 0.0078), (0.5300, 0.0066), (0.5410, 0.0066)], (0, 0, 0), 'z', n)
    tube_ = lathe([(Z1, 0.0032), (0.452, 0.0032)], (0, 0.0175, 0), 'z', 16 if hi else 8)
    return merge([b, tube_])
part('canon', 'canon', 'steel', barrel, 0.0004)


def gas_block(hi):
    o = prism([(-0.0112, -0.0120), (0.0112, -0.0120), (0.0125, 0.0040), (0.0080, 0.0220), (-0.0080, 0.0220), (-0.0125, 0.0040)], HG1 + 0.0030, HG1 + 0.0270, 'z')
    if hi:
        cut(o, [box(s_ * 0.0125, 0.002, HG1 + 0.015, 0.0030, 0.0075, 0.012) for s_ in (-1, 1)])
    out = [o]
    for z in (HG1 + 0.0095, HG1 + 0.0205):
        out.append(lathe([(-0.0135, 0.0020), (-0.0130, 0.0025), (-0.010, 0.0025)], (0, 0, z), 'y', 14 if hi else 6))
    return merge(out)
part('bloque_gases', 'canon', 'steel', gas_block, 0.0008)


def flash_hider(hi):   # apagallamas de cinco ranuras
    z = 0.5400
    n = 40 if hi else 20
    o = lathe([(z - 0.0100, 0.0092), (z - 0.0090, 0.0102), (z + 0.0030, 0.0102), (z + 0.0045, 0.0090), (z + 0.0080, 0.0090), (z + 0.0110, 0.0106), (z + 0.0440, 0.0106), (z + 0.0455, 0.0094)], (0, 0, 0), 'z', n)
    cuts = [lathe([(z + 0.0110, 0.0046), (z + 0.0480, 0.0072)], (0, 0, 0), 'z', 24 if hi else 12)]
    for i in range(5):
        a = math.pi / 2 + (i - 2) * 1.13
        cuts.append(zf.place(slot(0.010, 0, z + 0.0270, 0.0240, 0.0040, 0.016), (0, 0, 0), zf.rz(a)))
    if hi:
        cuts += [box(s_ * 0.0110, 0, z - 0.0030, 0.0024, 0.03, 0.0085) for s_ in (-1, 1)]
    return cut(o, cuts)
part('apagallamas', 'apagallamas', 'steel', flash_hider, 0.0005)
part('anima', 'apagallamas', 'void', lambda hi: lathe([(0.5470, 0.0030), (0.5520, 0.0045)], (0, 0, 0), 'z', 16 if hi else 10), 0)

# ================================================================ cargador curvo de 30 (y base alargada)
def mag_path(L, n):
    """Centro y ángulo de cada sección: la misma curva que buildMagazine('curved')."""
    y, z, a = -0.058 + 0.020, MZ, 0.06
    out = [(y, z, a)]; seg = (L + 0.02) / n
    for _ in range(n):
        a += 0.55 / n; y -= math.cos(a) * seg; z += math.sin(a) * seg
        out.append((y, z, a))
    return out


L_MAG = 0.154


def mag_body(hi, L=L_MAG, w=0.0218, d=0.0600, grow=0.0, i0=0, dz=0.0, n=None):
    n = n or (22 if hi else 9)
    v, f = [], []
    path = mag_path(L, n)[i0:]
    r = 0.0034
    prof = [(w / 2 - r, d / 2), (w / 2, d / 2 - r), (w / 2, -d / 2 + r), (w / 2 - r, -d / 2), (-w / 2 + r, -d / 2), (-w / 2, -d / 2 + r), (-w / 2, d / 2 - r), (-w / 2 + r, d / 2)]
    for y, z, a in path:
        for x, q in prof:
            v.append((x, y + math.sin(a) * (q + dz), z + math.cos(a) * (q + dz)))
    k = len(prof)
    for j in range(len(path) - 1):
        for i in range(k):
            f.append((j * k + i, j * k + (i + 1) % k, (j + 1) * k + (i + 1) % k, (j + 1) * k + i))
    f += [tuple(range(k)), tuple(range(len(path) * k - 1, (len(path) - 1) * k - 1, -1))]
    return H._solid('cargador', v, f)


def magazine(hi):
    o = mag_body(hi)
    if hi:      # nervios estampados a lo largo, costura trasera y mirillas
        ribs = [mag_body(True, w=0.0218 + 0.0030, d=0.0075, i0=6, dz=q) for q in (-0.0165, 0.0, 0.0165)]
        o = union(o, ribs)
        cuts = []
        for y, z, a in mag_path(L_MAG, 22)[8:21:4]:
            cuts += [cyl(0, y + math.sin(a) * -0.0085, z + math.cos(a) * -0.0085, 0.0021, 0.04, 'x', 14)]
        o = cut(o, cuts)
    # labios de alimentación
    return cut(o, [box(0, -0.0375, MZ + 0.006, 0.0125, 0.010, 0.052)])
part('cargador', 'cargador', 'mag', magazine, 0.0006, angle=40)


def floor(hi, L=L_MAG, w=0.0262, t=0.0105, ribs=False):
    y, z, a = mag_path(L, 22)[-1]
    o = box(0, 0, 0, w, t, 0.0670)
    if hi:
        cut(o, [box(s_ * w / 2, 0, -0.018 + i * 0.006, 0.0016, t * 0.5, 0.0024) for s_ in (-1, 1) for i in range(7)] + [cyl(0, -t / 2, 0.012, 0.0030, 0.003, 'y', 16)])
    return zf.place(o, (0, y - math.cos(a) * t * 0.36, z + math.sin(a) * t * 0.36), zf.rx(-a))
part('base_cargador', 'cargador', 'pblack', floor, 0.0016)


def floor_plus(hi):   # base de +5: más alta y con tirador
    y, z, a = mag_path(L_MAG, 22)[-1]
    o = prism([(-0.0350, 0.004), (0.0350, 0.004), (0.0365, -0.0190), (0.0320, -0.0240), (-0.0310, -0.0240), (-0.0360, -0.0170)], -0.0142, 0.0142)
    if hi:
        cut(o, [box(s_ * 0.0142, -0.006 - i * 0.0042, 0, 0.0022, 0.0018, 0.056) for s_ in (-1, 1) for i in range(4)])
    return zf.place(o, (0, y, z), zf.rx(-a))
part('base_plus', 'base_plus', 'pblack', floor_plus, 0.0016)


def cartridge(hi, what):
    y, z0 = -0.0375, MZ - 0.0255
    n = 24 if hi else 10
    if what == 'case':
        o = lathe([(0.0, 0.0047), (0.0012, 0.0047), (0.0014, 0.0040), (0.0024, 0.0040), (0.0030, 0.0047), (0.0330, 0.0044), (0.0360, 0.0031), (0.0410, 0.0031)], (0, y, z0), 'z', n)
    else:
        o = lathe([(0.0400, 0.0028), (0.0470, 0.0026), (0.0520, 0.0018), (0.0555, 0.0006)], (0, y, z0), 'z', n)
    return o
part('vaina', 'cargador', 'brass', lambda hi: cartridge(hi, 'case'), 0)
part('bala', 'cargador', 'copper', lambda hi: cartridge(hi, 'bullet'), 0)
part('elevador', 'cargador', 'pblack', lambda hi: box(0, -0.0440, MZ + 0.004, 0.0118, 0.006, 0.050), 0.001)

# ================================================================ miras metálicas abatibles
RT = TOP + 0.0105


def sight_base(z, hi, w=0.0235, L=0.0270):
    o = prism([(z - L / 2, RT - 0.0040), (z + L / 2, RT - 0.0040), (z + L / 2, RT + 0.0045), (z + L * 0.25, RT + 0.0085), (z - L * 0.25, RT + 0.0085), (z - L / 2, RT + 0.0045)], -w / 2, w / 2)
    if hi:
        cut(o, [box(0, RT + 0.0085, z, 0.0110, 0.006, L * 0.7)])
    return merge([o, screw(w / 2, RT + 0.0008, z, 0.0030, 1, hi), screw(-w / 2, RT + 0.0008, z, 0.0030, -1, hi)])


def rear_sight(hi):
    z, ay = -0.0850, TOP + 0.037
    n = 40 if hi else 20
    ring = lathe([(z - 0.0019, 0.0092), (z + 0.0019, 0.0092)], (0, ay, 0), 'z', n)
    cut(ring, [lathe([(z - 0.004, 0.0072), (z + 0.004, 0.0072)], (0, ay, 0), 'z', n)])
    stem = prism([(-0.0042, RT + 0.003), (0.0042, RT + 0.003), (0.0026, ay - 0.0085), (-0.0026, ay - 0.0085)], z - 0.0022, z + 0.0022, 'z')
    knob = cyl(0.0088, RT + 0.0068, z + 0.006, 0.0044, 0.0052, 'x', 20 if hi else 10)
    return merge([sight_base(z, hi), ring, stem, knob])
part('alza', 'miras', 'dark', rear_sight, 0.0005)


def front_sight(hi):
    z, ay = 0.3930, TOP + 0.037
    neck = ay - 0.0130
    post = box(0, (neck + ay) / 2, z, 0.0022, ay - neck, 0.0024)
    stem = prism([(-0.0050, RT + 0.003), (0.0050, RT + 0.003), (0.0036, neck + 0.001), (-0.0036, neck + 0.001)], z - 0.0030, z + 0.0030, 'z')
    u = prism([(-0.0125, neck - 0.0010), (0.0125, neck - 0.0010), (0.0140, neck + 0.0120), (0.0120, neck + 0.0125), (0.0106, neck + 0.0016), (-0.0106, neck + 0.0016), (-0.0120, neck + 0.0125), (-0.0140, neck + 0.0120)], z - 0.0034, z + 0.0034, 'z')
    return merge([sight_base(z, hi), post, stem, u])
part('punto_mira', 'miras', 'dark', front_sight, 0.0004)


def folded(hi):    # miras plegadas cuando hay visor
    out = []
    for z in (-0.0850, 0.3930):
        o = prism([(z - 0.0140, RT - 0.0040), (z + 0.0140, RT - 0.0040), (z + 0.0140, RT + 0.0050), (z - 0.0110, RT + 0.0062), (z - 0.0140, RT + 0.0040)], -0.0118, 0.0118)
        if hi:
            cut(o, [box(0, RT + 0.0070, z, 0.0100, 0.0036, 0.020)])
        out += [o, screw(0.0118, RT + 0.0005, z, 0.0030, 1, hi), screw(-0.0118, RT + 0.0005, z, 0.0030, -1, hi)]
    return merge(out)
part('miras_plegadas', 'miras_plegadas', 'dark', folded, 0.0006)

# ================================================================ visor de punto rojo
OZ = -0.015            # centro del visor sobre el raíl
OY = RT + 0.020
AX = OY + 0.0206       # eje óptico


def optic_mount(hi):
    o = prism([(-0.0125, RT - 0.0036), (0.0125, RT - 0.0036), (0.0135, RT + 0.0012), (0.0110, RT + 0.0046), (0.0078, RT + 0.0070), (0.0078, OY - 0.0040), (0.0112, OY + 0.0008), (-0.0112, OY + 0.0008), (-0.0078, OY - 0.0040), (-0.0078, RT + 0.0070), (-0.0110, RT + 0.0046), (-0.0135, RT + 0.0012)], OZ - 0.0170, OZ + 0.0170, 'z')
    cuts = [slot(0, RT + 0.0125, OZ, 0.0220, 0.0080, 0.05)]
    if hi:
        cuts += [box(0, RT - 0.0036, OZ, 0.0214, 0.0074, 0.05)] if False else []
    o = cut(o, cuts)
    out = [o]
    for z in (OZ - 0.0100, OZ + 0.0100):
        out.append(screw(0.0128, RT + 0.0006, z, 0.0032, 1, hi))
    out.append(union(cyl(-0.0150, RT + 0.0006, OZ - 0.004, 0.0044, 0.0050, 'x', 22 if hi else 10), [prism([(OZ - 0.0040, RT - 0.0030), (OZ + 0.0170, RT - 0.0012), (OZ + 0.0170, RT + 0.0022), (OZ - 0.0040, RT + 0.0042)], -0.0172, -0.0148)]))
    return merge(out)
part('montura_visor', 'punto_rojo', 'dark', optic_mount, 0.0006)


def optic_body(hi):
    n = 6 if hi else 3
    base = prism([(OZ - 0.0220, OY), (OZ + 0.0220, OY), (OZ + 0.0220, OY + 0.0050), (OZ + 0.0170, OY + 0.0072), (OZ - 0.0190, OY + 0.0060), (OZ - 0.0220, OY + 0.0036)], -0.0142, 0.0142)
    lz = OZ + 0.010
    def rr(w, h, r):
        p = []
        for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, math.pi / 2), (-w / 2 + r, -h / 2 + r, math.pi), (w / 2 - r, -h / 2 + r, math.pi * 1.5)):
            p += [(cx + r * math.cos(a), AX + cy + r * math.sin(a)) for a in np.linspace(a0, a0 + math.pi / 2, n)]
        return p
    hood = prism(rr(0.0352, 0.0316, 0.0075), lz - 0.0075, lz + 0.0065, 'z')
    hood = union(hood, [box(0, OY + 0.0040, lz - 0.0005, 0.0330, 0.0075, 0.0140)])
    hood = cut(hood, [prism(rr(0.0300, 0.0262, 0.0052), lz - 0.02, lz + 0.02, 'z')])
    out = [base, hood]
    for s_, z, y in ((1, OZ - 0.0050, OY + 0.0036), (-1, OZ + 0.0060, OY + 0.0036)):
        out.append(cyl(s_ * 0.0150, y, z, 0.0032, 0.0030, 'x', 22 if hi else 10))
    top = cyl(0, OY + 0.0062, OZ - 0.0130, 0.0036, 0.0022, 'y', 22 if hi else 10)
    if hi:
        cut(top, [box(0, OY + 0.0074, OZ - 0.0130, 0.0060, 0.0010, 0.0010)])
    out.append(top)
    return merge(out)
part('cuerpo_visor', 'punto_rojo', 'dark', optic_body, 0.0006)

# ================================================================ empuñadura vertical (origen: carril inferior)
GZ, GB = min(HG1 - 0.04, Z1 + (HG1 - Z1) * 0.55), -0.0309


def vgrip(hi):
    k = 12 if hi else 7
    rows = []
    for i in range(k + 1):
        t = i / k
        w = 0.0285 - 0.0030 * math.sin(t * math.pi) + 0.0022 * zf.smoothstep(0.8, 1, t)
        rows.append((GB - 0.0100 - t * 0.0900, GZ - 0.002 * t, 0, w, w * 1.10))
    o = loft(rows, 36 if hi else 12, 2.5)
    if hi:
        rings = []
        for i in range(9):
            y = GB - 0.0260 - i * 0.0072
            r = lathe([(y - 0.0011, 0.030), (y + 0.0011, 0.030)], (0, 0, GZ), 'y', 24)
            rings.append(cut(r, [loft([(y - 0.003, GZ - 0.001, 0, 0.0246, 0.0270), (y + 0.003, GZ - 0.001, 0, 0.0246, 0.0270)], 36, 2.5)]))
        o = cut(o, rings)
    return o
part('asidero', 'asidero', 'grip', vgrip, 0.0012, angle=40)


def vgrip_mount(hi):
    o = prism([(-0.0132, GB + 0.0085), (0.0132, GB + 0.0085), (0.0140, GB + 0.0020), (0.0125, GB - 0.0120), (-0.0125, GB - 0.0120), (-0.0140, GB + 0.0020)], GZ - 0.0190, GZ + 0.0190, 'z')
    cut(o, [box(0, GB + 0.0070, GZ, 0.0216, 0.0060, 0.06)])
    return merge([o, screw(0.0134, GB - 0.0010, GZ - 0.008, 0.0034, 1, hi), screw(0.0134, GB - 0.0010, GZ + 0.008, 0.0034, 1, hi)])
part('pie_asidero', 'asidero', 'pblack', vgrip_mount, 0.0010)
part('rail_asidero', 'asidero', 'dark', lambda hi: roll(rail(0.1960, 0.3400, 0, hi), math.pi, 0, -0.0202), 0.0005)

zf.save(os.path.join(zf.ROOT, 'art', 'build', 'rifle.blend'))
print(f'FUSIL {len(PARTS)} piezas, juego {sum(p[3] for p in PARTS)} triángulos, alta {sum(p[2] for p in PARTS)}, {time.time()-T0:.0f} s')
for p in PARTS:
    print(f'  {p[1]:14s} {p[0]:18s} alta {p[2]:6d} juego {p[3]:5d}')
