"""Accesorios de las armas, paso 1.  -> art/build/accesorios.blend    (todo: bash tools/blender/pack.sh accesorios)

Cada grupo tiene su origen donde el juego lo monta (bodies.ts): los visores, en la cara superior del raíl; las bocachas y los
cañones, en el eje del ánima con z=0 en el arranque; las culatas, en la cantonera con y=0 en su línea superior; las
empuñaduras, bajo el carril; el láser y la linterna, en la cara derecha del guardamanos. Cañones y culatas se
estiran en el juego por su tramo liso (`STRETCH` en baked.ts), así que ahí no puede haber detalle.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import zf
import hard as H
from hard import box, cut, cyl, lathe, loft, merge, prism, rail, screw, slot, text, union
from gun_parts import PI, SIDES, rloft, rr, smooth
from pack import Pack

BLACK = (0.022, 0.022, 0.024)
P = Pack('accesorios', step=0.6, finishes=dict(
    visor=((0.040, 0.041, 0.044), 0.50, 0.90, 'alu'),
    anillo=((0.060, 0.061, 0.064), 0.42, 0.92, 'alu'),
    lata=((0.034, 0.035, 0.037), 0.58, 0.60, 'steel'),
    rojo=((0.420, 0.020, 0.014), 0.45, 0.0, 'polymer')))
TAU = H.TAU


def tube(prof, n=48, at=(0, 0, 0)):
    """Revolución de un contorno cerrado (z, r): cuerpos huecos sin cortes booleanos."""
    v, f = [], []
    m = len(prof)
    for z, r in prof:
        v += [(r * math.cos(i / n * TAU), r * math.sin(i / n * TAU), z) for i in range(n)]
    for j in range(m):
        q = (j + 1) % m
        f += [(j * n + i, j * n + (i + 1) % n, q * n + (i + 1) % n, q * n + i) for i in range(n)]
    return zf.place(H._solid('tubo', v, f), at)


def knurl(o, r, a0, a1, axis, at, n=36, w=0.0011, d=0.0009):
    """Moleteado: ranuras a lo largo del eje de un mando."""
    x, y, z = at; L = a1 - a0; mid = (a0 + a1) / 2; c = []
    for a in np.linspace(0, TAU, n, endpoint=False):
        p, q = r * math.cos(a), r * math.sin(a)
        if axis == 'y':
            c.append(zf.place(box(0, 0, 0, d * 2, L, w), (x + p, y + mid, z + q), zf.ry(-a)))
        elif axis == 'x':
            c.append(zf.place(box(0, 0, 0, L, d * 2, w), (x + mid, y + p, z + q), zf.rx(a)))
        else:
            c.append(zf.place(box(0, 0, 0, d * 2, w, L), (x + p, y + q, z + mid), zf.rz(a)))
    return cut(o, c)


def clamp(z0, z1, top, w=0.0125, neck=0.0085, hi=True):
    """Pie para raíl Picatinny: mordazas por debajo de las aletas y cuello hasta `top`."""
    s = [(-w, -0.0042), (-0.0108, -0.0042), (-0.0108, -0.0006), (0.0108, -0.0006), (0.0108, -0.0042), (w, -0.0042), (w + 0.0012, 0.0010), (w - 0.0012, 0.0046), (neck, 0.0068), (neck, top), (-neck, top), (-neck, 0.0068), (-w + 0.0012, 0.0046), (-w - 0.0012, 0.0010)]
    return prism(s, z0, z1, 'z')


def lever(z, y=0.0004, L=0.030, hi=True):
    """Palanca de cierre rápido en el lado izquierdo."""
    a = cyl(-0.0152, y, z, 0.0050, 0.0052, 'x', 26 if hi else 12)
    b = prism(smooth([(z - 0.004, y - 0.0040, 0.002), (z + L, y - 0.0016, 0.002), (z + L + 0.002, y + 0.0030, 0.002), (z - 0.004, y + 0.0044, 0.002)], 4 if hi else 2), -0.0178, -0.0146)
    o = union(a, [b])
    return cut(o, [box(-0.0180, y, z + L - 0.002 - i * 0.0026, 0.0014, 0.012, 0.0011) for i in range(4)]) if hi else o


# ================================================================ holográfica H2
def holo_sizes(mini):
    base, w, h, body = (0.0, 0.032, 0.024, 0.0070) if mini else (0.012, 0.044, 0.034, 0.0100)
    return base, w, h, body, base + body + 0.0019 + h / 2     # la última, el eje


def holo(mini):
    base, w, h, body, ax = holo_sizes(mini)
    k = 0.72 if mini else 1.0
    g = 'holo_mini' if mini else 'holo'
    z0, z1 = -0.030 * k, 0.034 * k
    def lower(hi):
        q = w * 0.36
        o = prism(smooth([(-q, base, 0.001), (q, base, 0.001), (q + 0.001, base + body * 0.55, 0.002), (q - 0.002, base + body + 0.0012, 0.002), (-q + 0.002, base + body + 0.0012, 0.002), (-q - 0.001, base + body * 0.55, 0.002)], 4 if hi else 2), z0, z1, 'z')
        c = []
        if hi:
            c = [slot(s * (q + 0.0010), base + body * 0.50, z0 + 0.013 * k, 0.014 * k, body * 0.42, 0.0022) for s in SIDES]      # rejillas de la electrónica
            c += [box(0, base + body + 0.0012, z0 + 0.004 * k + i * 0.0022, w * 0.42, 0.0010, 0.0010) for i in range(5)]
        o = cut(o, c)
        if not mini:
            o = merge([o, clamp(-0.022, 0.026, base + 0.001, neck=0.0105, hi=hi), screw(0.0132, 0.0008, -0.012, 0.0030, 1, hi), screw(0.0132, 0.0008, 0.016, 0.0030, 1, hi), lever(-0.010, hi=hi)])
        return o
    P.part(g + '_base', g, 'visor', lower, 0.0007, density=1.3, engrave=None if mini else lambda: [text('H2', 0.0052, 0.0007, (w * 0.36 + 0.0008, base + body * 0.5, 0.020), 1)])
    def hood(hi):       # marco protector de la ventana, con la visera más larga arriba
        n = 7 if hi else 3; t = 0.0024
        out = prism(rr(w + 2 * t, h + 2 * t, 0.0066, 0, ax, n), 0.0, 0.024 * k, 'z')
        out = cut(out, [prism(rr(w, h, 0.0044, 0, ax, n), -0.01, 0.05, 'z'), zf.place(box(0, 0, 0, 0.1, 0.05, 0.03), (0, ax - h * 0.30, 0.024 * k + 0.0135), zf.rx(0.32))])
        if hi:
            out = cut(out, [slot(s * (w / 2 + t), ax + h * 0.12, 0.0085 * k, 0.0085 * k, 0.0034, 0.0014) for s in SIDES])
        return out
    P.part(g + '_marco', g, 'visor', hood, 0.0006, density=1.4)
    def bits(hi):       # botones de brillo atrás, pila a la derecha
        n = 20 if hi else 8; out = []
        for x in (-0.0066 * k, 0.0066 * k):
            b = box(x, base + body * 0.55, z0 - 0.0006, 0.0090 * k, body * 0.48, 0.0026)
            out.append(cut(b, [box(x, base + body * 0.55, z0 - 0.0019, 0.0042, 0.0009, 0.0006)] + ([box(x, base + body * 0.55, z0 - 0.0019, 0.0009, 0.0042, 0.0006)] if x > 0 else [])) if hi else b)
        cap = cyl(w * 0.36 + 0.0022, base + body * 0.50, 0.010 * k, 0.0046 * k, 0.0044, 'x', n + 8)
        out.append(cut(cap, [box(w * 0.36 + 0.0046, base + body * 0.50, 0.010 * k, 0.0014, 0.0012, 0.0070 * k)]) if hi else cap)
        return merge(out)
    P.part(g + '_mandos', g, 'rubber', bits, 0.0004, density=1.3)


holo(False)
holo(True)


# ================================================================ punto rojo de pistola
def dot_mini(hi):
    n = 7 if hi else 3; ax = 0.006 + 0.0016 + 0.010
    o = prism(smooth([(-0.0200, 0, 0.001), (0.0200, 0, 0.001), (0.0200, 0.0052, 0.002), (0.0150, 0.0064, 0.002), (-0.0130, 0.0064, 0.003), (-0.0200, 0.0040, 0.002)], n), -0.0124, 0.0124)
    hood = prism(rr(0.0282, 0.0240, 0.0060, 0, ax, n), 0.0045, 0.0150, 'z')
    hood = cut(hood, [prism(rr(0.0240, 0.0200, 0.0042, 0, ax, n), 0, 0.03, 'z'), zf.place(box(0, 0, 0, 0.05, 0.03, 0.02), (0, ax - 0.006, 0.0238), zf.rx(0.30))])
    if hi:
        cut(o, [box(0, 0.0068, -0.0135 + i * 0.0016, 0.016, 0.0010, 0.0008) for i in range(4)] + [cyl(s * 0.0085, 0.0062, -0.0050, 0.0021, 0.0024, 'y', 18) for s in SIDES])
    out = [o, hood] + [cyl(s * 0.0128, 0.0032, -0.0010, 0.0026, 0.0022, 'x', 20 if hi else 8) for s in SIDES]
    return merge(out)
P.part('punto_mini', 'punto_mini', 'visor', dot_mini, 0.0005, density=1.5)


# ================================================================ prisma M3
def prism_scope():
    ax, z0, z1 = 0.042, -0.036, 0.040
    def body(hi):
        n = 56 if hi else 30
        # ocular, cuerpo y campana del objetivo; las dos bocas son huecos cerrados al fondo
        o = lathe([(z0 + 0.0060, 0.0004), (z0 + 0.0058, 0.0172), (z0 + 0.0010, 0.0174), (z0, 0.0182), (z0 + 0.0008, 0.0194), (z0 + 0.0125, 0.0194), (z0 + 0.0135, 0.0182), (z0 + 0.0155, 0.0182), (z0 + 0.0170, 0.0198),
                   (z1 - 0.030, 0.0200), (z1 - 0.018, 0.0246), (z1 - 0.0010, 0.0250), (z1, 0.0242), (z1 - 0.0006, 0.0230), (z1 - 0.0100, 0.0222), (z1 - 0.0102, 0.0004)], (0, ax, 0), 'z', n)
        if hi:
            o = knurl(o, 0.0194, z0 + 0.0024, z0 + 0.0112, 'z', (0, ax, 0), 44)
        return o
    P.part('prisma_tubo', 'prisma', 'visor', body, 0, density=1.5, angle=40)
    def housing(hi):    # caja del prisma sobre el pie
        s = smooth([(-0.0130, 0.0100, 0.002), (0.0130, 0.0100, 0.002), (0.0185, 0.0260, 0.004), (0.0205, ax, 0.006), (0.0150, ax + 0.0190, 0.005), (0.0060, ax + 0.0228, 0.003), (-0.0060, ax + 0.0228, 0.003), (-0.0150, ax + 0.0190, 0.005), (-0.0205, ax, 0.006), (-0.0185, 0.0260, 0.004)], 5 if hi else 2)
        o = prism(s, -0.0170, 0.0130, 'z')
        if hi:
            o = cut(o, [slot(s_ * 0.0192, 0.0325, -0.0020, 0.0190, 0.0050, 0.0030) for s_ in SIDES])
        return merge([o, clamp(-0.0250, 0.0250, 0.0120, neck=0.0100, hi=hi)])
    P.part('prisma_caja', 'prisma', 'visor', housing, 0.0010, density=1.3, engrave=lambda: [text('2.5x', 0.0056, 0.0007, (-0.0205, ax - 0.004, -0.002), -1)])
    def knobs(hi):
        n = 36 if hi else 14
        e = lathe([(ax + 0.0215, 0.0072), (ax + 0.0285, 0.0072), (ax + 0.0295, 0.0062)], (0, 0, -0.0080), 'y', n)       # torreta de altura
        d = lathe([(0.0195, 0.0072), (0.0275, 0.0072), (0.0285, 0.0062)], (0, ax, -0.0080), 'x', n)                       # deriva
        b = lathe([(-0.0305, 0.0078), (-0.0295, 0.0090), (-0.0190, 0.0090)], (0, ax, -0.0020), 'x', n)                    # reóstato
        if hi:
            e = knurl(e, 0.0072, ax + 0.0232, ax + 0.0282, 'y', (0, 0, -0.0080), 26)
            d = knurl(d, 0.0072, 0.0212, 0.0272, 'x', (0, ax, -0.0080), 26)
            b = knurl(b, 0.0090, -0.0290, -0.0215, 'x', (0, ax, -0.0020), 30)
            cut(e, [box(0, ax + 0.0296, -0.0080, 0.0100, 0.0012, 0.0014)]); cut(d, [box(0.0286, ax, -0.0080, 0.0012, 0.0014, 0.0100)])
        return merge([e, d, b])
    P.part('prisma_mandos', 'prisma', 'anillo', knobs, 0.0003, density=1.3)
    def mount(hi):
        o = [screw(0.0132, 0.0008, z, 0.0032, 1, hi) for z in (-0.0150, 0.0150)] + [lever(-0.0120, L=0.026, hi=hi)]
        fin = prism(smooth([(0.0020, ax + 0.0215, 0.001), (0.0250, ax + 0.0200, 0.001), (0.0250, ax + 0.0262, 0.002), (0.0040, ax + 0.0268, 0.002)], 3), -0.0036, 0.0036)
        return merge(o + [cut(fin, [box(0, ax + 0.0272, 0.0145, 0.0026, 0.0026, 0.0190)])])
    P.part('prisma_montura', 'prisma', 'anillo', mount, 0.0004, density=1.1)
    P.part('prisma_tritio', 'prisma', 'rojo', lambda hi: cyl(0, ax + 0.0258, 0.0145, 0.0012, 0.0186, 'z', 12 if hi else 6), 0)
    P.part('prisma_fondo', 'prisma', 'void', lambda hi: merge([lathe([(z0 + 0.0052, 0.0168), (z0 + 0.0056, 0.0168)], (0, ax, 0), 'z', 40 if hi else 24), lathe([(z1 - 0.0100, 0.0218), (z1 - 0.0096, 0.0218)], (0, ax, 0), 'z', 40 if hi else 24)]), 0, density=0.3)


prism_scope()


# ================================================================ visores de francotirador
def sniper(g, ax, zr, zf_, rt, ro, re, zt, rings, tall):
    """zr/zf_: extremos; rt/ro/re: radios de tubo, objetivo y ocular; zt: torretas; `tall`: torretas tácticas descubiertas."""
    zb = zf_ - (0.082 if tall else 0.066)       # donde acaba el tubo y empieza la campana
    ze = zr + (0.064 if tall else 0.052)        # donde acaba el ocular
    def body(hi):
        n = 64 if hi else 34
        k = 0.0008
        o = lathe([
            (zr + 0.0075, 0.0004), (zr + 0.0073, re - 0.0040), (zr + 0.0012, re - 0.0036), (zr, re - 0.0026), (zr + 0.0012, re),                             # ocular
            (ze - 0.0220, re), (ze - 0.0205, re - 0.0016), (ze - 0.0150, re - 0.0018), (ze, rt + k), (ze + 0.0012, rt),
            (zb, rt), (zb + 0.0030, rt + 0.0004), (zb + 0.0280, ro - 0.0016), (zb + 0.0330, ro - 0.0002), (zb + 0.0350, ro),                                                     # campana
            (zf_ - 0.0245, ro), (zf_ - 0.0240, ro - 0.0010), (zf_ - 0.0225, ro - 0.0010), (zf_ - 0.0220, ro + 0.0002), (zf_ - 0.0012, ro + 0.0002), (zf_, ro - 0.0008),            # parasol
            (zf_ - 0.0006, ro - 0.0020), (zf_ - 0.0220, ro - 0.0030), (zf_ - 0.0222, 0.0004)], (0, ax, 0), 'z', n)
        if hi:      # roscas y ranuras de la llave en el ocular
            o = cut(o, [zf.place(box(0, 0, 0, 0.0016, 0.0050, 0.0080), (re * math.cos(a), ax + re * math.sin(a), zr + 0.0070), zf.rz(a)) for a in np.linspace(0, TAU, 14, endpoint=False)])
        return o
    P.part(g + '_tubo', g, 'visor', body, 0, density=1.3, angle=40)
    def zoom(hi):       # anillo de aumentos con su palanquita
        z = ze - 0.0125; n = 56 if hi else 26; r = re - 0.0008
        o = tube([(z - 0.0072, r - 0.0030), (z - 0.0072, r - 0.0004), (z - 0.0064, r), (z + 0.0064, r), (z + 0.0072, r - 0.0004), (z + 0.0072, r - 0.0030)], n, (0, ax, 0))
        if hi:
            o = knurl(o, r, z - 0.0052, z + 0.0052, 'z', (0, ax, 0), 48, 0.0014, 0.0008)
        a = 1.95
        tab = zf.place(prism(smooth([(z - 0.0040, r - 0.001), (z + 0.0040, r - 0.001), (z + 0.0030, r + 0.0085, 0.002), (z - 0.0030, r + 0.0085, 0.002)], 4 if hi else 2), -0.0026, 0.0026), (0, ax, 0), zf.rz(a - PI / 2))
        return merge([o, tab])
    P.part(g + '_aumentos', g, 'rubber', zoom, 0.0003, density=1.2)
    def saddle(hi):     # alojamiento de las torretas
        s = smooth([(zt - 0.0190, ax - rt * 0.55, 0.004), (zt + 0.0190, ax - rt * 0.55, 0.004), (zt + 0.0170, ax + rt + 0.0022, 0.004), (zt - 0.0170, ax + rt + 0.0022, 0.004)], 5 if hi else 2)
        o = prism(s, -rt - 0.0022, rt + 0.0022)
        o = union(o, [lathe([(zt - 0.0190, rt + 0.0004), (zt - 0.0170, rt + 0.0030), (zt + 0.0170, rt + 0.0030), (zt + 0.0190, rt + 0.0004)], (0, ax, 0), 'z', 48 if hi else 22)])
        return o
    P.part(g + '_alojamiento', g, 'visor', saddle, 0.0008, density=1.1)
    def turret(hi):
        n = 48 if hi else 18; h = 0.0225 if tall else 0.0130; r = 0.0128 if tall else 0.0108; out = []
        b = ax + rt + 0.0018
        def knob(axis, base, sgn, at, r, h):
            p = [(0, r + 0.0008), (0.0036, r + 0.0008), (0.0040, r - 0.0008), (0.0050, r - 0.0008), (0.0054, r), (h - 0.0010, r), (h, r - 0.0012)]
            q = [(base + sgn * s, w) for s, w in p]
            o = lathe(q if sgn > 0 else q[::-1], at, axis, n)
            if hi:
                a0, a1 = sorted((base + sgn * 0.0070, base + sgn * (h - 0.0028)))
                o = knurl(o, r, a0, a1, axis, at, 32, 0.0013, 0.0008)
                m = base + sgn * h
                # moneda y agujeros de los prisioneros
                o = cut(o, [cyl(0, m, zt, r * 0.42, 0.0012, 'y', 24)] if axis == 'y' else [cyl(m, ax, zt, r * 0.42, 0.0012, 'x', 24)])
                # marcas de clic
                for a in np.linspace(0, TAU, 40, endpoint=False):
                    pass
            return o
        out.append(knob('y', b, 1, (0, 0, zt), r, h))
        out.append(knob('x', rt + 0.0018, 1, (0, ax, zt), r * 0.95, h * 0.86))
        out.append(knob('x', -rt - 0.0018, -1, (0, ax, zt), r * 1.05, h * 0.62))
        return merge(out)
    P.part(g + '_torretas', g, 'anillo', turret, 0.0002, density=1.4)
    def marks(hi):      # escala blanca de las torretas y del anillo
        out = []
        b = ax + rt + 0.0018
        r = (0.0128 if tall else 0.0108) + 0.0008
        for i, a in enumerate(np.linspace(0, TAU, 20, endpoint=False)):
            L = 0.0018 if i % 5 else 0.0028
            out.append(zf.place(box(0, 0, 0, 0.0003, L, 0.00045), (r * math.cos(a), b + 0.0018, zt + r * math.sin(a)), zf.ry(-a)))
        return merge(out)
    if tall:
        P.part(g + '_marcas', g, 'bare', marks, 0, density=0.6)
    def ring(hi):
        out = []
        for z in rings:
            n = 48 if hi else 22; w = 0.0105
            r = tube([(z - w, rt - 0.0006), (z - w, rt + 0.0036), (z - w + 0.0008, rt + 0.0042), (z + w - 0.0008, rt + 0.0042), (z + w, rt + 0.0036), (z + w, rt - 0.0006)], n, (0, ax, 0))
            ears = [box(s * (rt + 0.0036), ax, z, 0.0092, 0.0104, w * 2) for s in SIDES]
            if hi:
                ears = [cut(e, [box(s * (rt + 0.0036), ax, z, 0.02, 0.0008, 0.05)]) for e, s in zip(ears, SIDES)]
            out += [r] + ears
            for s in SIDES:
                for dz in (-0.0058, 0.0058):
                    c = lathe([(ax + 0.0040, 0.0025), (ax + 0.0074, 0.0025), (ax + 0.0078, 0.0021)], (s * (rt + 0.0046), 0, z + dz), 'y', 18 if hi else 8)
                    out.append(cut(c, [cyl(s * (rt + 0.0046), ax + 0.0076, z + dz, 0.0013, 0.0030, 'y', 6)]) if hi else c)
        return merge(out)
    P.part(g + '_anillas', g, 'anillo', ring, 0.0004)
    def mount(hi):      # base de una pieza, aligerada, con dos cierres
        a, b = rings[0] - 0.0135, rings[1] + 0.0135
        low = ax - rt
        o = clamp(a, b, 0.0100, neck=0.0112, hi=hi)
        towers = [prism(smooth([(z - 0.0118, 0.0086), (z + 0.0118, 0.0086), (z + 0.0105, low + 0.004), (z - 0.0105, low + 0.004)]), -0.0118, 0.0118) for z in rings]
        o = union(o, towers)
        o = cut(o, [lathe([(a - 0.01, rt - 0.0002), (b + 0.01, rt - 0.0002)], (0, ax, 0), 'z', 40 if hi else 20)])
        if hi:
            m = (a + b) / 2
            o = cut(o, [slot(0, 0.0062, m + d, 0.0190, 0.0060, 0.05, 'x') for d in (-0.024, 0, 0.024)] if b - a > 0.10 else [slot(0, 0.0062, m, 0.0190, 0.0060, 0.05, 'x')])
        return merge([o] + [screw(0.0130, 0.0004, z, 0.0042, 1, hi, 0.0022) for z in rings] + [lever(rings[0] - 0.004, L=0.024, hi=hi)])
    P.part(g + '_montura', g, 'visor', mount, 0.0007, density=0.9)
    P.part(g + '_fondo', g, 'void', lambda hi: merge([lathe([(zr + 0.0068, re - 0.0044), (zr + 0.0071, re - 0.0044)], (0, ax, 0), 'z', 40 if hi else 24), lathe([(zf_ - 0.0218, ro - 0.0034), (zf_ - 0.0214, ro - 0.0034)], (0, ax, 0), 'z', 40 if hi else 24)]), 0, density=0.25)


sniper('mira_p6', 0.040, -0.140, 0.170, 0.0150, 0.0262, 0.0214, -0.010, (-0.056, 0.046), True)
sniper('mira_serie', 0.034, -0.120, 0.135, 0.0127, 0.0205, 0.0195, -0.004, (-0.046, 0.040), False)


# ================================================================ bocachas: referidas a un cañón de 16 mm
D = 0.016


def suppressor():
    r, L = 0.0185, 0.170
    def can(hi):
        n = 64 if hi else 28
        o = lathe([(0.0, 0.0105), (0.0010, 0.0114), (0.0160, 0.0114), (0.0168, 0.0104), (0.0190, 0.0104), (0.0205, r - 0.0016), (0.0220, r), (0.0440, r), (0.0446, r - 0.0009), (0.0466, r - 0.0009), (0.0472, r),
                   (L - 0.0250, r), (L - 0.0244, r - 0.0009), (L - 0.0226, r - 0.0009), (L - 0.0220, r), (L - 0.0016, r), (L, r - 0.0016)], (0, 0, 0), 'z', n)
        c = [lathe([(L - 0.0100, 0.0052), (L - 0.0030, 0.0062), (L - 0.0028, 0.0120), (L + 0.002, 0.0124)], (0, 0, 0), 'z', 36 if hi else 16)]
        o = cut(o, c)
        if hi:      # llave del montaje, estrías de agarre, soldaduras y agujeros de la tapa
            q = [box(s * 0.0116, 0, 0.0085, 0.0024, 0.03, 0.0100) for s in SIDES]
            q += [zf.place(slot(r + 0.0003, 0, 0.0330, 0.0170, 0.0034, 0.0030), (0, 0, 0), zf.rz(a)) for a in np.linspace(0, TAU, 14, endpoint=False)]
            q += [cyl(0.0148 * math.cos(a), 0.0148 * math.sin(a), L, 0.0011, 0.0030, 'z', 12) for a in np.linspace(0, TAU, 6, endpoint=False)]
            o = cut(o, q)
        return o
    P.part('silenciador', 'supresor', 'lata', can, 0.0003, engrave=lambda: [text('S1  5.56 / 7.62', 0.0062, 0.0007, (-r + 0.0001, 0, 0.096), -1)])
    P.part('silenciador_anima', 'supresor', 'void', lambda hi: lathe([(L - 0.0108, 0.0050), (L - 0.0094, 0.0050)], (0, 0, 0), 'z', 20 if hi else 10), 0, density=0.3)


suppressor()


def compensator(hi):
    R, L = 0.0122, 0.060
    n = 52 if hi else 24
    o = lathe([(0.0, R - 0.0014), (0.0010, R - 0.0006), (0.0110, R - 0.0006), (0.0118, R - 0.0020), (0.0140, R - 0.0020), (0.0150, R), (L - 0.0016, R), (L, R - 0.0014)], (0, 0, 0), 'z', n)
    c = [lathe([(0.0140, 0.0046), (L + 0.002, 0.0050)], (0, 0, 0), 'z', 28 if hi else 14)]
    c += [zf.place(slot(R, 0, 0.0220 + i * 0.0118, 0.0062, 0.0044, 0.0170, 'x', 'y'), (0, 0, 0), zf.rz(a)) for i in range(3) for a in (PI / 2 - 0.52, PI / 2 + 0.52)]        # salidas hacia arriba: bajan la boca
    c += [slot(0, 0, 0.0440, 0.0160, 0.0085, 0.06)]
    if hi:
        c += [box(s * (R + 0.0002), 0, 0.0058, 0.0030, 0.03, 0.0076) for s in SIDES]
    return cut(o, c)
P.part('compensador', 'compensador', 'steel', compensator, 0.0004)


def brake(hi):
    L = 0.065
    core = prism(smooth([(-0.0128, -0.0066, 0.002), (-0.0080, -0.0098, 0.002), (0.0080, -0.0098, 0.002), (0.0128, -0.0066, 0.002), (0.0128, 0.0066, 0.002), (0.0080, 0.0098, 0.002), (-0.0080, 0.0098, 0.002), (-0.0128, 0.0066, 0.002)], 4 if hi else 2), 0.0110, L, 'z')
    wings = [prism(smooth([(-0.0235, -0.0070, 0.002), (0.0235, -0.0070, 0.002), (0.0200, 0.0094, 0.003), (-0.0200, 0.0094, 0.003)], 4 if hi else 2), z - 0.0022, z + 0.0022, 'z') for z in (0.0175, 0.0390, 0.0605)]
    o = union(core, wings)
    c = [prism([(z - 0.0072, -0.0068), (z + 0.0052, -0.0068), (z + 0.0072, 0.0068), (z - 0.0052, 0.0068)], a, b) for z in (0.0284, 0.0498) for a, b in ((0.0066, 0.05), (-0.05, -0.0066))]
    c += [lathe([(0.0150, 0.0046), (L + 0.002, 0.0052)], (0, 0, 0), 'z', 28 if hi else 14)]
    if hi:
        c += [cyl(x, 0.0098, z, 0.0013, 0.0060, 'y', 12) for z in (0.0284, 0.0498) for x in (-0.0042, 0, 0.0042)]
    o = cut(o, c)
    return union(o, [lathe([(0.0, 0.0106), (0.0010, 0.0116), (0.0112, 0.0116)], (0, 0, 0), 'z', 40 if hi else 18)])
P.part('freno', 'freno', 'steel', brake, 0.0005)
P.part('bocacha_anima', 'compensador', 'void', lambda hi: lathe([(0.0136, 0.0044), (0.0146, 0.0044)], (0, 0, 0), 'z', 18 if hi else 10), 0, density=0.3)
P.part('freno_anima', 'freno', 'void', lambda hi: lathe([(0.0146, 0.0044), (0.0156, 0.0044)], (0, 0, 0), 'z', 18 if hi else 10), 0, density=0.3)


# ================================================================ cañones: referidos a 18 mm, de z=0 a 0.30; se estiran entre 0.04 y 0.06
BR, BL = 0.009, 0.300


def barrel(name, mat, f):
    P.part(name, name, mat, f, 0.0003)
    P.part(name + '_anima', name, 'void', lambda hi: lathe([(BL - 0.0050, BR * 0.40), (BL + 0.0004, BR * 0.40)], (0, 0, 0), 'z', 18 if hi else 8), 0, density=0.3)


def turned(prof, hi, extra=()):
    o = lathe(prof + [(BL - 0.0014, BR), (BL, BR * 0.86)], (0, 0, 0), 'z', 48 if hi else 18)
    return cut(o, list(extra)) if extra else o


def b_short(hi):        # corto: bulbo refrigerador junto a la boca
    n = [(0.0, BR * 1.10), (0.170, BR * 1.10), (0.173, BR), (0.196, BR), (0.199, BR * 1.34), (0.262, BR * 1.34), (0.266, BR)]
    return turned(n, hi, [tube([(z - 0.0016, BR * 1.12), (z - 0.0016, BR * 1.6), (z + 0.0016, BR * 1.6), (z + 0.0016, BR * 1.12)], 48) for z in np.arange(0.2055, 0.2600, 0.0066)] if hi else ())
barrel('canon_corto', 'steel', b_short)


def b_plus(hi):         # reforzado: seis canales rectos
    c = [zf.place(slot(BR * 1.09, 0, 0.176, 0.205, 0.0046, 0.0052), (0, 0, 0), zf.rz(a)) for a in np.linspace(0, TAU, 6, endpoint=False)] if hi else ()
    return turned([(0.0, BR * 1.10), (0.286, BR * 1.04), (0.288, BR)], hi, c)
barrel('canon_reforzado', 'steel', b_plus)


def b_long(hi):         # largo: escalonado, con dos anillos de apoyo
    p = [(0.0, BR * 1.16), (0.100, BR * 1.14), (0.106, BR * 0.98), (0.176, BR * 0.96), (0.178, BR * 1.14), (0.188, BR * 1.14), (0.190, BR * 0.94), (0.262, BR * 0.92), (0.264, BR * 1.12), (0.280, BR * 1.12), (0.282, BR)]
    return turned(p, hi)
barrel('canon_largo', 'steel', b_long)


def b_heavy(hi):        # pesado: perfil constante, canales en espiral
    c = []
    if hi:
        for a in np.linspace(0, TAU, 5, endpoint=False):
            v, f = [], []; n = 70; w = 0.0024
            for i in range(n):
                z = 0.080 + 0.200 * i / (n - 1); q = a + 2.6 * i / (n - 1); e = min(1.0, 12 * min(i, n - 1 - i) / (n - 1) + 0.05)
                for r, d in ((BR * 1.20, -w / BR * e), (BR * 1.20, w / BR * e), (BR * (1.0 - 0.20 * e), w * 0.5 / BR * e), (BR * (1.0 - 0.20 * e), -w * 0.5 / BR * e)):
                    v.append((r * math.cos(q + d), r * math.sin(q + d), z))
            f = [(j * 4 + i, j * 4 + (i + 1) % 4, (j + 1) * 4 + (i + 1) % 4, (j + 1) * 4 + i) for j in range(n - 1) for i in range(4)] + [(0, 1, 2, 3), tuple(n * 4 - 1 - i for i in range(4))]
            c.append(H._solid('canal', v, f))
    return turned([(0.0, BR * 1.04), (BL - 0.012, BR * 1.04), (BL - 0.010, BR)], hi, c)
barrel('canon_pesado', 'steel', b_heavy)


def gas(hi):            # bloque de gas, z=0 en el extremo del guardamanos
    r = BR + 0.0035
    o = prism([(-r * 0.9, -r - 0.001), (r * 0.9, -r - 0.001), (r + 0.001, 0.003), (0.0074, 0.0205), (-0.0074, 0.0205), (-r - 0.001, 0.003)], 0.003, 0.026, 'z')
    if hi:
        cut(o, [box(s * (r + 0.001), 0.0015, 0.0145, 0.0030, 0.0070, 0.012) for s in SIDES])
    return merge([o] + [lathe([(-r - 0.0024, 0.0020), (-r - 0.0019, 0.0025), (-r + 0.001, 0.0025)], (0, 0, q), 'y', 14 if hi else 6) for q in (0.009, 0.020)])
P.part('bloque_gas', 'bloque_gas', 'steel', gas, 0.0006)


def b_pistol(hi):       # cañón de pistola roscado, asoma desde z=0
    o = lathe([(-0.020, 0.0076), (0.0085, 0.0076), (0.0090, 0.0066), (0.0205, 0.0066), (0.0212, 0.0058)], (0, 0, 0), 'z', 44 if hi else 18)
    c = [lathe([(0.004, 0.0042), (0.0190, 0.0042), (0.0220, 0.0050)], (0, 0, 0), 'z', 28 if hi else 12)]
    if hi:
        c += [tube([(z - 0.00035, 0.0061), (z - 0.00035, 0.0080), (z + 0.00035, 0.0080), (z + 0.00035, 0.0061)], 40) for z in np.arange(0.0102, 0.0198, 0.0011)]
    return cut(o, c)
P.part('canon_pistola', 'canon_pistola', 'bare', b_pistol, 0.0002)
P.part('canon_pistola_anima', 'canon_pistola', 'void', lambda hi: lathe([(0.0030, 0.0040), (0.0046, 0.0040)], (0, 0, 0), 'z', 16 if hi else 8), 0, density=0.3)


# ================================================================ empuñaduras delanteras (y=0: carril; z=0: centro)
def foot(z0, z1, hi, w=0.0132):
    o = prism([(-w, 0.0090), (w, 0.0090), (w + 0.0008, 0.0020), (w - 0.0010, -0.0085), (-w + 0.0010, -0.0085), (-w - 0.0008, 0.0020)], z0, z1, 'z')
    return cut(o, [box(0, 0.0070, (z0 + z1) / 2, 0.0216, 0.0060, 0.2)])


def under_rail(z0, z1):
    return lambda hi: H.roll(rail(z0, z1, 0, hi), PI, 0, 0.0108)


def angled(hi):
    n = 6 if hi else 3
    o = prism(smooth([(-0.0560, -0.0040, 0.002), (0.0390, -0.0040, 0.002), (0.0400, -0.0120, 0.004), (0.0330, -0.0470, 0.009), (0.0210, -0.0500, 0.008), (-0.0050, -0.0270, 0.030), (-0.0540, -0.0130, 0.006)], n), -0.0130, 0.0130)
    c = [prism(smooth([(0.0060, -0.0150, 0.003), (0.0290, -0.0150, 0.004), (0.0250, -0.0390, 0.005), (0.0180, -0.0360, 0.004)], n), -0.03, 0.03)]
    if hi:
        d = np.array([-0.0540 - 0.0210, -0.0130 + 0.0500]); d /= np.hypot(*d)
        c += [zf.place(box(0, 0, 0, 0.0200, 0.0024, 0.0018), (0, -0.0505 + 0.0365 * t - 0.004 * math.sin(t * PI) * -1, 0.0190 - 0.0700 * t), zf.rx(0.48)) for t in np.linspace(0.10, 0.92, 15)]
    return cut(o, c)
P.part('angular', 'asidero_angular', 'grip', angled, 0.0022, density=0.9)
P.part('angular_pie', 'asidero_angular', 'pblack', lambda hi: merge([foot(-0.0500, 0.0340, hi)] + [screw(0.0134, -0.0010, z, 0.0034, 1, hi) for z in (-0.036, 0.020)]), 0.0010, density=0.8)
P.part('angular_rail', 'asidero_angular', 'dark', under_rail(-0.0580, 0.0580), 0.0005, density=0.8)


def ergo(hi):           # corta, con hueco para la palma y tope delantero
    k = 14 if hi else 7; rows = []
    for i in range(k + 1):
        t = i / k; y = -0.0075 - 0.0640 * t
        front = 0.0165 - 0.0060 * t - (0.0018 * math.cos((t - 0.12) * PI * 4.6) if 0.1 < t < 0.95 else 0)
        back = -0.0200 - 0.0090 * t - 0.0030 * math.sin(t * PI)
        w = 0.0265 + 0.0036 * math.sin(min(1, 0.1 + t) * PI)
        rows.append((y, (front + back) / 2, 0, w, front - back))
    o = loft(rows, 40 if hi else 14, 2.7)
    stop = prism(smooth([(0.0080, -0.0060), (0.0360, -0.0060), (0.0385, -0.0200, 0.005), (0.0300, -0.0270, 0.006), (0.0180, -0.0170, 0.010), (0.0100, -0.0200)], 6 if hi else 3), -0.0115, 0.0115)
    return union(o, [stop])
P.part('ergo', 'asidero_ergo', 'grip', ergo, 0.0014, angle=40, density=0.9)
P.part('ergo_pie', 'asidero_ergo', 'pblack', lambda hi: merge([foot(-0.0240, 0.0340, hi)] + [screw(0.0134, -0.0010, z, 0.0034, 1, hi) for z in (-0.014, 0.022)]), 0.0010, density=0.8)
P.part('ergo_tapon', 'asidero_ergo', 'rubber', lambda hi: lathe([(-0.0772, 0.0118), (-0.0755, 0.0140), (-0.0700, 0.0142)], (0, 0, -0.0095), 'y', 32 if hi else 14), 0.0006, density=0.7)
P.part('ergo_rail', 'asidero_ergo', 'dark', under_rail(-0.0580, 0.0580), 0.0005, density=0.8)


def rear_grip(hi):      # empuñadura trasera de goma con surcos y apoyo del pulgar; origen (gz, gy)
    k = 20 if hi else 9; rows = []
    for i in range(k + 1):
        t = i / k; y = 0.0035 - t * 0.1200
        front = 0.0200 - 0.0235 * t + (0.0024 * math.cos((t - 0.22) * PI * 7.2) if 0.08 < t < 0.92 else 0)
        back = -0.0320 - 0.0150 * t - 0.0050 * math.sin(min(1, t * 1.2) * PI)
        w = 0.0300 + 0.0046 * math.sin(min(1, 0.12 + t) * PI) + 0.0022 * zf.smoothstep(0.85, 1, t)
        rows.append((y, (front + back) / 2, 0, w, front - back))
    o = loft(rows, 44 if hi else 14, 2.6)
    tail = prism(smooth([(-0.052, 0.0100, 0.003), (-0.020, 0.0045), (-0.018, -0.0110), (-0.033, -0.0170), (-0.040, -0.0010, 0.006)], 6 if hi else 3), -0.0125, 0.0125)
    o = union(o, [tail])
    if hi:      # tornillo y tapa del compartimento
        o = cut(o, [slot(s * 0.0172, -0.055, -0.0145, 0.050, 0.0110, 0.0022, 'x', 'y') for s in SIDES])
    return o
P.part('trasera', 'empunadura_goma', 'grip', rear_grip, 0.0010, angle=40, density=0.9)
P.part('trasera_base', 'empunadura_goma', 'pblack', lambda hi: box(0, -0.1185, -0.0255, 0.0300, 0.0052, 0.0480), 0.0016, density=0.6)


# ================================================================ láser y linterna (x=0: cara del guardamanos)
def laser_body(hi):
    n = 5 if hi else 3
    o = prism(smooth([(0.0060, -0.0130, 0.003), (0.0235, -0.0130, 0.004), (0.0235, 0.0120, 0.005), (0.0060, 0.0120, 0.003)], n), -0.0270, 0.0240, 'z')
    if hi:
        o = cut(o, [box(0.0235, 0.0000, -0.0200 + i * 0.0030, 0.0014, 0.0160, 0.0013) for i in range(5)] + [box(0.0150, 0.0120, -0.0080, 0.0120, 0.0012, 0.0200)])
    j = prism([(-0.0020, -0.0105), (0.0064, -0.0095), (0.0064, 0.0095), (-0.0020, 0.0105)], -0.0190, 0.0150, 'z')
    return merge([o, j])
P.part('laser_caja', 'laser', 'pblack', laser_body, 0.0008, engrave=lambda: [text('L-3R', 0.0050, 0.0006, (0.0235, 0.0045, 0.0110), 1)])


def laser_bits(hi):
    n = 36 if hi else 16
    b = tube([(0.0225, 0.0040), (0.0225, 0.0068), (0.0290, 0.0068), (0.0300, 0.0058), (0.0300, 0.0044), (0.0275, 0.0040)], n, (0.012, -0.004, 0))
    if hi:
        b = knurl(b, 0.0068, 0.0246, 0.0284, 'z', (0.012, -0.004, 0), 24)
    s = cyl(0.0150, 0.0125, 0.0100, 0.0030, 0.0026, 'y', n); k = cyl(0.0240, -0.0070, 0.0140, 0.0034, 0.0024, 'x', n)
    w = cyl(0.0175, 0.0062, 0.0245, 0.0030, 0.0030, 'z', n)
    if hi:
        cut(s, [box(0.0150, 0.0138, 0.0100, 0.0044, 0.0010, 0.0009)]); cut(k, [box(0.0252, -0.0070, 0.0140, 0.0010, 0.0009, 0.0050)])
    return merge([b, s, k, w])
P.part('laser_mandos', 'laser', 'anillo', laser_bits, 0.0003)
P.part('laser_boton', 'laser', 'rojo', lambda hi: union(box(0.0150, 0.0127, -0.0080, 0.0100, 0.0022, 0.0170), [cyl(0.0150, 0.0142, -0.0080, 0.0028, 0.0016, 'y', 20 if hi else 10)]), 0.0005, density=0.8)
P.part('laser_fondo', 'laser', 'void', lambda hi: lathe([(0.0262, 0.0044), (0.0268, 0.0044)], (0.012, -0.004, 0), 'z', 20 if hi else 10), 0, density=0.3)


def torch(hi):
    n = 52 if hi else 22; at = (0.019, 0, 0)
    o = lathe([(-0.0560, 0.0070), (-0.0552, 0.0088), (-0.0480, 0.0092), (-0.0476, 0.0106), (-0.0300, 0.0106), (-0.0296, 0.0118), (0.0140, 0.0118), (0.0180, 0.0128), (0.0240, 0.0158), (0.0420, 0.0160), (0.0430, 0.0150), (0.0424, 0.0134), (0.0350, 0.0126), (0.0348, 0.0004)], at, 'z', n)
    if hi:
        o = knurl(o, 0.0118, -0.0250, 0.0100, 'z', at, 34, 0.0012, 0.0009)
        o = cut(o, [tube([(z - 0.0009, 0.0148), (z - 0.0009, 0.0175), (z + 0.0009, 0.0175), (z + 0.0009, 0.0148)], 52, at) for z in (0.0275, 0.0310, 0.0345)])       # aletas de refrigeración
    return o
P.part('linterna_cuerpo', 'linterna', 'visor', torch, 0, angle=40)


def torch_mount(hi):
    r = tube([(-0.0210, 0.0112), (-0.0210, 0.0142), (-0.0205, 0.0147), (0.0005, 0.0147), (0.0010, 0.0142), (0.0010, 0.0112)], 44 if hi else 20, (0.019, 0, 0))
    j = prism([(-0.0020, -0.0110), (0.0080, -0.0085), (0.0080, 0.0085), (-0.0020, 0.0110)], -0.0240, 0.0040, 'z')
    return merge([r, j, box(0.0190, 0.0165, -0.0100, 0.0110, 0.0060, 0.0170)] + [screw(0.0245, 0.0165, z, 0.0026, 1, hi) for z in (-0.0145, -0.0055)])
P.part('linterna_montura', 'linterna', 'pblack', torch_mount, 0.0006)
P.part('linterna_boton', 'linterna', 'rubber', lambda hi: lathe([(-0.0592, 0.0040), (-0.0585, 0.0058), (-0.0555, 0.0064)], (0.019, 0, 0), 'z', 26 if hi else 12), 0.0004, density=0.8)
P.part('linterna_reflector', 'linterna', 'bare', lambda hi: tube([(0.0352, 0.0030), (0.0385, 0.0092), (0.0405, 0.0126), (0.0350, 0.0126)], 40 if hi else 18, (0.019, 0, 0)), 0, density=0.8)


# ================================================================ culatas (z=0: cantonera, y=0: línea superior; se estiran entre 0.185 y 0.200)
FRONT = 0.260


def tube_pad(top, bot, w, hi, t=0.014, curve=0.004):
    k = 9; mid, hh = (top + bot) / 2, (top - bot) / 2
    back = [(curve * (1 - ((y - mid) / hh) ** 2) * 0.8 + (0.004 if i in (0, k - 1) else 0), y) for i, y in enumerate(np.linspace(top, bot, k))]
    o = prism([(t, top + 0.0005)] + back + [(t, bot - 0.0005)], -w / 2, w / 2)
    return cut(o, [box(0, top - 0.008 - i * 0.0062, -0.0005, 0.06, 0.0024, 0.0075) for i in range(int((top - bot - 0.012) / 0.0062))]) if hi else o


def buffer(r, y, hi, z0=0.030, holes=True):
    n = 44 if hi else 16
    o = lathe([(z0, r * 0.9), (z0 + 0.002, r), (FRONT, r)], (0, y, 0), 'z', n)
    nut = lathe([(FRONT - 0.0200, r + 0.0018), (FRONT - 0.0188, r + 0.0030), (FRONT - 0.0100, r + 0.0030), (FRONT - 0.0090, r + 0.0018)], (0, y, 0), 'z', n)
    if hi:
        cut(nut, [box((r + 0.003) * math.cos(a), y + (r + 0.003) * math.sin(a), FRONT - 0.0178, 0.0048, 0.0052, 0.0060, zf.rz(a)) for a in np.linspace(0.3, 0.3 + TAU, 6, endpoint=False)])
    return merge([o, nut])


def light(hi):          # ligera: armazón mínimo sobre un tubo fino
    n = 6 if hi else 3
    o = prism(smooth([(0.0120, 0.0040, 0.004), (0.1500, 0.0040, 0.004), (0.1500, -0.0290, 0.004), (0.1300, -0.0310, 0.006), (0.0520, -0.0560, 0.020), (0.0340, -0.0960, 0.006), (0.0120, -0.1000, 0.004)], n), -0.0110, 0.0110)
    o = union(o, [lathe([(0.0480, 0.0148), (0.1480, 0.0148), (0.1500, 0.0138)], (0, -0.014, 0), 'z', 40 if hi else 16)])
    c = [prism(smooth([(0.0220, -0.0300, 0.004), (0.0840, -0.0330, 0.004), (0.0440, -0.0500, 0.014), (0.0300, -0.0840, 0.005), (0.0220, -0.0840, 0.004)], n), -0.03, 0.03), lathe([(0.0300, 0.0116), (0.2, 0.0116)], (0, -0.014, 0), 'z', 32 if hi else 14)]
    if hi:
        c += [slot(s * 0.0148, -0.0140, 0.066 + i * 0.024, 0.0160, 0.0070, 0.0040) for s in SIDES for i in range(3)]
    return cut(o, c)
P.part('ligera', 'culata_ligera', 'poly', light, 0.0012, density=0.75)
P.part('ligera_tubo', 'culata_ligera', 'dark', lambda hi: buffer(0.0112, -0.014, hi, 0.050), 0.0005, density=0.7)
P.part('ligera_goma', 'culata_ligera', 'rubber', lambda hi: tube_pad(0.0045, -0.1005, 0.0260, hi, 0.0135), 0.0014, density=0.6)


def tactical(hi):       # táctica: telescópica con alojamientos laterales
    n = 6 if hi else 3
    o = prism(smooth([(0.0135, 0.0095, 0.004), (0.1650, 0.0095, 0.006), (0.1720, -0.0050, 0.006), (0.1700, -0.0330, 0.004), (0.1420, -0.0360, 0.008), (0.0700, -0.0720, 0.030), (0.0520, -0.1080, 0.008), (0.0135, -0.1130, 0.004)], n), -0.0125, 0.0125)
    side = [rloft([(0.0140, 0.0420, 0.0330, -0.0110, 0.0130), (0.1580, 0.0400, 0.0330, -0.0110, 0.0130), (0.1660, 0.0340, 0.0290, -0.0110, 0.0110)], 8 if hi else 4)]
    o = union(o, side)
    c = [prism(smooth([(0.0260, -0.0420, 0.004), (0.0980, -0.0420, 0.004), (0.0560, -0.0660, 0.020), (0.0400, -0.0920, 0.005), (0.0260, -0.0920, 0.004)], n), -0.03, 0.03)]
    if hi:
        c += [slot(s * 0.0210, -0.0110, 0.0880, 0.1040, 0.0055, 0.0030) for s in SIDES]
        c += [box(0, 0.0095, 0.030 + i * 0.0056, 0.0180, 0.0016, 0.0020) for i in range(20)]
        c += [cyl(0, -0.0235, 0.0300, 0.0045, 0.06, 'x', 28)]
    return cut(o, c)
P.part('tactica', 'culata_tactica', 'poly', tactical, 0.0012, density=0.75)
P.part('tactica_tubo', 'culata_tactica', 'dark', lambda hi: buffer(0.0146, -0.012, hi, 0.120), 0.0005, density=0.7)
P.part('tactica_palanca', 'culata_tactica', 'pblack', lambda hi: prism(smooth([(0.1420, -0.0330), (0.1660, -0.0320), (0.1700, -0.0440, 0.004), (0.1560, -0.0465, 0.004), (0.1440, -0.0390, 0.003)], 4 if hi else 2), -0.0070, 0.0070), 0.0008, density=0.7)
P.part('tactica_goma', 'culata_tactica', 'rubber', lambda hi: tube_pad(0.0105, -0.1135, 0.0360, hi, 0.0150), 0.0016, density=0.6)


def heavy(hi):          # estabilizada: chasis con carrillera y cantonera regulables
    n = 6 if hi else 3
    o = prism(smooth([(0.0260, -0.0030, 0.003), (FRONT, -0.0030, 0.002), (FRONT, -0.0480, 0.002), (0.2050, -0.0490, 0.010), (0.1300, -0.0560, 0.020), (0.0900, -0.1130, 0.012), (0.0260, -0.1180, 0.005)], n), -0.0170, 0.0170)
    c = [prism(smooth([(0.0420, -0.0500, 0.005), (0.1080, -0.0500, 0.008), (0.0760, -0.0960, 0.008), (0.0420, -0.0990, 0.005)], n), -0.04, 0.04)]
    if hi:
        c += [slot(s * 0.0170, -0.0250, 0.0700 + i * 0.026, 0.0180, 0.0080, 0.0030) for s in SIDES for i in range(4)]
        c += [box(s * 0.0170, -0.1080, 0.034 + i * 0.0050, 0.0016, 0.0120, 0.0020) for s in SIDES for i in range(8)]
    return cut(o, c)
P.part('estabilizada', 'culata_estabilizada', 'visor', heavy, 0.0014, density=0.75)
P.part('estabilizada_carrillera', 'culata_estabilizada', 'pblack', lambda hi: rloft([(0.0500, 0.0250, 0.0120, 0.0120, 0.0050), (0.0600, 0.0320, 0.0200, 0.0150, 0.0080), (0.1720, 0.0320, 0.0200, 0.0150, 0.0080), (0.1820, 0.0240, 0.0120, 0.0110, 0.0045)], 7 if hi else 3), 0.0008, density=0.8)


def heavy_bits(hi):
    n = 32 if hi else 12
    out = [cyl(0, -0.0010, z, 0.0042, 0.0260, 'y', n) for z in (0.0800, 0.1520)] + [cyl(0, y, 0.0230, 0.0052, 0.0200, 'z', n) for y in (-0.030, -0.088)]
    out.append(prism(smooth([(0.0140, 0.0060, 0.002), (0.0190, 0.0060, 0.002), (0.0190, -0.1240, 0.002), (0.0140, -0.1240, 0.002)], 3), -0.0170, 0.0170))
    for x, y, z in ((0.0200, -0.0200, 0.1160), (0.0200, -0.0590, 0.0330)):
        k = lathe([(x - 0.004, 0.0080), (x + 0.0050, 0.0080), (x + 0.0060, 0.0070)], (0, y, z), 'x', n)
        out.append(knurl(k, 0.0080, x - 0.002, x + 0.0042, 'x', (0, y, z), 20) if hi else k)
    leg = lathe([(-0.1580, 0.0100), (-0.1565, 0.0112), (-0.1520, 0.0112), (-0.1510, 0.0060), (-0.1100, 0.0060)], (0, 0, 0.0620), 'y', n)       # monopié
    return merge(out + [leg])
P.part('estabilizada_mandos', 'culata_estabilizada', 'anillo', heavy_bits, 0.0005, density=0.7)
P.part('estabilizada_goma', 'culata_estabilizada', 'rubber', lambda hi: tube_pad(0.0070, -0.1250, 0.0400, hi, 0.0150), 0.0016, density=0.6)


# ---- bullpup: suplementos de la cantonera (z=0 en la cantonera original, hacia atrás) y carrillera
def spacer(hi):         # fondo 1 (el juego lo escala a 12, 20 o 30 mm)
    o = rloft([(-0.0200, 0.0370, 0.1180, 0, 0.0120), (-0.0170, 0.0400, 0.1220, 0, 0.0130), (0.0, 0.0405, 0.1230, 0, 0.0130)], 6 if hi else 3)
    return cut(o, [box(0, -0.052 + i * 0.0065, -0.0205, 0.06, 0.0024, 0.0060) for i in range(17)]) if hi else o
P.part('suplemento', 'suplemento', 'rubber', spacer, 0.0008, density=0.6)
P.part('carrillera', 'carrillera', 'pblack', lambda hi: rloft([(-0.0650, 0.0300, 0.0100, 0.0040, 0.0045), (-0.0520, 0.0390, 0.0170, 0.0060, 0.0080), (0.0520, 0.0390, 0.0170, 0.0060, 0.0080), (0.0650, 0.0300, 0.0100, 0.0040, 0.0045)], 7 if hi else 3), 0.0008, density=0.7)


# ================================================================ cargadores: acople de dos, tirador y cartuchera
def coupler(hi):        # abraza dos cargadores de 24 x 66 mm a 30 mm entre centros
    o = prism(rr(0.0680, 0.0760, 0.0060, 0.0150, 0, 5 if hi else 2), -0.0115, 0.0115, 'y')
    o = cut(o, [prism(rr(0.0246, 0.0666, 0.0030, x, 0, 4 if hi else 2), -0.03, 0.03, 'y') for x in (0.0, 0.0300)])
    if hi:
        o = cut(o, [box(0.0150, 0, s * 0.0380, 0.0540, 0.0070, 0.0020) for s in SIDES] + [box(x, y, 0, 0.0016, 0.0016, 0.0600) for x in (-0.0190, 0.0490) for y in (-0.006, -0.002, 0.002, 0.006)])
    return o
P.part('acople', 'acople', 'pblack', coupler, 0.0008, density=0.8)
P.part('acople_tornillos', 'acople', 'steel', lambda hi: merge([cyl(0.0150, y, s * 0.0382, 0.0032, 0.0030, 'z', 20 if hi else 8) for y in (-0.0055, 0.0055) for s in SIDES]), 0.0003, density=0.8)


def pull(hi):           # base con lengüeta para tirar del cargador de pistola; y=0 en el fondo
    n = 6 if hi else 3
    o = prism(smooth([(-0.0215, 0.0040, 0.001), (0.0215, 0.0040, 0.001), (0.0225, -0.0100, 0.004), (-0.0235, -0.0120, 0.004)], n), -0.0150, 0.0150)
    loop = prism(smooth([(-0.0190, -0.0080), (0.0080, -0.0080), (0.0020, -0.0300, 0.008), (-0.0180, -0.0320, 0.009)], n), -0.0068, 0.0068)
    loop = cut(loop, [prism(smooth([(-0.0130, -0.0130, 0.003), (0.0010, -0.0130, 0.003), (-0.0030, -0.0250, 0.005), (-0.0130, -0.0260, 0.005)], n), -0.02, 0.02)])
    return merge([o, loop])
P.part('tirador', 'tirador', 'rubber', pull, 0.0010, density=0.9)


# cargador rápido del revólver: cartuchos hacia delante, pomo detrás; z=0 en el disco
def loader(hi):
    n = 40 if hi else 16
    o = lathe([(-0.0120, 0.0135), (-0.0112, 0.0143), (-0.0030, 0.0143), (-0.0020, 0.0135)], (0, 0, 0), 'z', n)
    k = lathe([(-0.0235, 0.0050), (-0.0225, 0.0062), (-0.0160, 0.0062), (-0.0150, 0.0040), (-0.0118, 0.0040)], (0, 0, 0), 'z', n)
    return merge([knurl(o, 0.0143, -0.0105, -0.0045, 'z', (0, 0, 0), 30) if hi else o, knurl(k, 0.0062, -0.0218, -0.0168, 'z', (0, 0, 0), 20) if hi else k])
P.part('rapido', 'cargador_rapido', 'anillo', loader, 0.0003)
C6 = [(math.cos(i * TAU / 6) * 0.0102, math.sin(i * TAU / 6) * 0.0102) for i in range(6)]
P.part('rapido_vainas', 'cargador_rapido', 'brass', lambda hi: merge([lathe([(-0.0022, 0.0046), (0.0180, 0.0044)], (x, y, 0), 'z', 20 if hi else 9) for x, y in C6]), 0.0002, density=0.8)
P.part('rapido_balas', 'cargador_rapido', 'copper', lambda hi: merge([lathe([(0.0178, 0.0042), (0.0225, 0.0036), (0.0252, 0.0022), (0.0258, 0.0008)], (x, y, 0), 'z', 20 if hi else 9) for x, y in C6]), 0.0002, density=0.8)


def saddle(hi):         # cartuchera lateral: z=0 en el centro, x=0 en la cara izquierda del cajón
    o = box(-0.0020, 0, 0, 0.0040, 0.0360, 0.0960)
    loops = [union(box(-0.0105, 0.0, z, 0.0170, 0.0160, 0.0205), []) for z in (-0.033, -0.011, 0.011, 0.033)]
    loops = [cut(l, [cyl(-0.0140, 0, z, 0.0088, 0.05, 'y', 32 if hi else 14)]) for l, z in zip(loops, (-0.033, -0.011, 0.011, 0.033))]
    return merge([o] + loops + [screw(-0.0040, y, z, 0.0030, -1, hi) for y in (-0.0135, 0.0135) for z in (-0.044, 0.044)])
P.part('cartuchera', 'cartuchera', 'pblack', saddle, 0.0006)
Z4 = (-0.033, -0.011, 0.011, 0.033)
P.part('cartuchos', 'cartuchera', 'redhull', lambda hi: merge([lathe([(-0.0140, 0.0082), (0.0310, 0.0082), (0.0325, 0.0066)], (-0.0140, 0, z), 'y', 28 if hi else 12) for z in Z4]), 0.0003)
P.part('culotes', 'cartuchera', 'brass', lambda hi: merge([lathe([(-0.0236, 0.0091), (-0.0218, 0.0091), (-0.0214, 0.0085), (-0.0120, 0.0085)], (-0.0140, 0, z), 'y', 28 if hi else 12) for z in Z4]), 0.0002)

P.save()
