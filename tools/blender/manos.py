"""Aparatos que se manejan con la mano izquierda.  -> art/build/manos.blend   (HILOS=4 bash tools/blender/pack.sh manos)

+Z es la cara que mira al jugador e +Y es arriba, así que +X queda a su IZQUIERDA. Los de puño tienen el origen en el centro
del agarre, y la tableta y la placa en su centro. Las posturas de la mano están en client/src/render/weapon/heldDevice.ts.
Pantallas, pilotos y líquidos los enciende el juego encima: aquí van sus huecos.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import zf
import hard as H
from formas import *
from pack import Pack

P = Pack('manos', step=0.7, finishes=dict(
    negro=((0.030, 0.031, 0.033), 0.58, 0.0, 'polymer'),
    grafito=((0.074, 0.079, 0.086), 0.46, 0.0, 'polymer'),
    goma=((0.020, 0.020, 0.021), 0.86, 0.0, 'rubber'),
    caqui=((0.235, 0.182, 0.108), 0.70, 0.0, 'rubber'),
    verde=((0.092, 0.106, 0.058), 0.64, 0.0, 'polymer'),
    lona=((0.112, 0.116, 0.070), 0.90, 0.0, 'rubber'),
    tecla=((0.165, 0.172, 0.180), 0.52, 0.0, 'polymer'),
    plomo=((0.150, 0.160, 0.172), 0.48, 0.51, 'steel'),
    aluminio=((0.330, 0.345, 0.360), 0.38, 0.85, 'alu'),
    vidrio=((0.006, 0.008, 0.011), 0.12, 0.0, 'paint'),
    rojo=((0.480, 0.026, 0.016), 0.46, 0.0, 'polymer'),
    naranja=((0.640, 0.170, 0.020), 0.52, 0.0, 'polymer'),
    amarillo=((0.640, 0.430, 0.030), 0.52, 0.0, 'polymer'),
    turquesa=((0.020, 0.260, 0.270), 0.46, 0.0, 'polymer'),
    azul=((0.030, 0.120, 0.360), 0.50, 0.0, 'polymer'),
    violeta=((0.150, 0.080, 0.380), 0.50, 0.0, 'polymer'),
    blanco=((0.680, 0.680, 0.640), 0.54, 0.0, 'polymer'),
    sanidad=((0.012, 0.235, 0.085), 0.50, 0.0, 'polymer'),
))
pieza = pieza_en(P)
D = 2.2     # densidad de lo pequeño que se mira de cerca


def lamina(w, h, z0, z1, r, hi, b=0.0, low=False, cx=0.0, cy=0.0, cuts=()):
    """Prisma de esquinas redondas que mira a +Z."""
    o = prism(rr(w, h, r, cx, cy, 7 if hi else 3), z0, z1, 'z')
    if cuts:
        cut(o, list(cuts))
    return B(o, hi, b, low, angle=40) if b else o


def hueco(w, h, r, cx, cy, z=0.0, d=0.2, hi=True):
    return prism(rr(w, h, r, cx, cy, 6 if hi else 3), z - d / 2, z + d / 2, 'z')


def tecla(cx, cy, w, h, z, hi, r=0.0022, mat='tecla', t=0.0016):
    return (lamina(w, h, z - 0.003, z + t, r, hi, 0.0005, cx=cx, cy=cy), mat)


def tuerca(x, y, z, r):
    """Tornillo que mira a +Z."""
    return tornillo(x, y, z, r, rx(PI / 2), 0.0008)


# ------------------------------------------------------------------ tableta
TW, TH = 0.204, 0.142
VX, VW, VH = -0.0110, 0.150, 0.106        # ventana de la pantalla (heldDevice.ts la rellena)


def tableta(hi):
    casco = lamina(TW - 0.008, TH - 0.008, -0.0090, 0.0070, 0.011, hi, 0.0022, True)
    marco = lamina(TW - 0.013, TH - 0.013, 0.0040, 0.0094, 0.0085, hi, 0.0010, True, cuts=[hueco(VW, VH, 0.0035, VX, 0.004, hi=hi)])
    out = [(casco, 'negro'), (marco, 'grafito'), (box(VX, 0.004, 0.0050, VW + 0.004, VH + 0.004, 0.0044), 'vidrio')]
    for sx in SIDES:        # cantoneras de goma
        for sy in SIDES:
            e = lamina(0.046, 0.044, -0.0112, 0.0112, 0.0135, hi, 0.0018, True, cx=sx * (TW / 2 - 0.023), cy=sy * (TH / 2 - 0.022),
                       cuts=[hueco(TW - 0.0205, TH - 0.0205, 0.0085, 0, 0, hi=hi)])
            out.append((e, 'caqui'))
    out.append((lathe([(0, 0.0062), (0.012, 0.0062), (0.014, 0.0050), (0.042, 0.0044), (0.046, 0.0030)], (-0.070, TH / 2 - 0.006, -0.001), 'y', 20 if hi else 8), 'goma'))
    if hi:
        # cruceta y teclas del lateral que queda bajo el pulgar, fila de funciones y altavoz
        out += [(lathe([(0.0080, 0.0098), (0.0108, 0.0092), (0.0112, 0.0078)], (0.0800, -0.0320, 0), 'z', 36), 'tecla'),
                (lathe([(0.0080, 0.0036), (0.0122, 0.0034), (0.0126, 0.0024)], (0.0800, -0.0320, 0), 'z', 24), 'goma')]
        out += [tecla(0.0800, 0.0470 - i * 0.0110, 0.0150, 0.0070, 0.0092, hi) for i in range(2)]
        out += [tecla(VX - 0.054 + i * 0.027, -0.0565, 0.0200, 0.0056, 0.0092, hi) for i in range(5)]
        cut(marco, [H.slot(0.0800 + (i - 2) * 0.0032, 0.0570, 0.0092, 0.0070, 0.0014, 0.004, 'z', 'y') for i in range(5)])
        out += [(rotulo('ZF-7', 0.0052, (-0.0905, 0.0560, 0.0094), rz(0)), 'blanco'), (rotulo('MAPA TÁCTICO', 0.0036, (VX + 0.040, 0.0596, 0.0094)), 'blanco')]
        out += [(tuerca(sx * 0.0905 , sy * 0.0100, 0.0094, 0.0016), 'aluminio') for sx in (-1,) for sy in SIDES]
        # reverso: batería, nervios y etiqueta
        out += [(lamina(0.110, 0.070, -0.0125, -0.0080, 0.006, hi, 0.0010), 'grafito')]
        out += [(box(s * 0.076, y, -0.0092, 0.022, 0.0026, 0.0018), 'negro') for s in SIDES for y in np.linspace(-0.03, 0.03, 7)]
        out += [(rotulo('BATERÍA 11,1 V', 0.0070, (0, 0.012, -0.0125), ry(PI)), 'blanco'), (rotulo('TERMINAL TÁCTICO  ZF-7', 0.0052, (0, -0.004, -0.0125), ry(PI)), 'blanco')]
    else:
        out += [(lamina(0.110, 0.070, -0.0125, -0.0080, 0.006, hi), 'grafito'), (lathe([(0.0080, 0.0098), (0.0110, 0.0085)], (0.0800, -0.0320, 0), 'z', 10), 'tecla')]
    return out


pieza('tableta', 'tableta', tableta, 1.0)


def tableta_boton(hi):
    """Tecla de confirmar; origen en su asiento."""
    o = lamina(0.0170, 0.0270, -0.0020, 0.0030, 0.0040, hi, 0.0009, True)
    out = [(o, 'naranja')]
    if hi:
        cut(o, [box(0, y, 0.0036, 0.0100, 0.0010, 0.0016) for y in (-0.0060, 0.0, 0.0060)])
    return out


pieza('tableta_boton', 'tableta_boton', tableta_boton, D)


# ------------------------------------------------------------------ radio
def radio(hi):
    w, h, t = 0.0560, 0.1220, 0.0330
    o = lamina(w, h, -t / 2, t / 2, 0.0085, hi, 0.0028, True, cy=0.004)
    cuts = [box(0.004, 0.0290, t / 2, 0.0370, 0.0190, 0.0030)]
    if hi:
        cuts += [H.slot(0, 0.0045 - i * 0.0048, t / 2, 0.034, 0.0021, 0.005, 'z', 'x') for i in range(6)]
        cuts += [box(0, y, -t / 2, 0.050, 0.0022, 0.0020) for y in np.linspace(-0.045, 0.020, 9)]
    cut(o, cuts)
    out = [(o, 'verde'), (box(0.004, 0.0290, t / 2 - 0.0016, 0.0372, 0.0192, 0.0010), 'vidrio')]
    out.append((lamina(w + 0.0026, 0.0150, -t / 2 - 0.0013, t / 2 + 0.0013, 0.0090, hi, 0.0014, cy=-0.0500), 'goma'))
    # mando de canales y antena de látigo
    n = 24 if hi else 10
    can = lathe([(0, 0.0075), (0.0100, 0.0072), (0.0115, 0.0060)], (0.0140, 0.0640, 0), 'y', n)
    ant = lathe([(0, 0.0080), (0.0090, 0.0080), (0.0110, 0.0056), (0.0300, 0.0052), (0.0320, 0.0040), (0.1450, 0.0026), (0.1480, 0.0034), (0.1520, 0.0034), (0.1540, 0.0020)], (-0.0150, 0.0640, -0.0020), 'y', 20 if hi else 7)
    if hi:
        cut(can, [box(math.sin(a) * 0.0078 + 0.0140, 0.0705, math.cos(a) * 0.0078, 0.0013, 0.012, 0.0013, ry(a)) for a in np.linspace(0, TAU, 14, endpoint=False)])
        out += [tecla(-0.0140 + i * 0.0140, -0.0290 - j * 0.0070, 0.0105, 0.0044, t / 2, hi, 0.0014, t=0.0010) for i in range(3) for j in range(2)]
        out += [(rotulo('PRC-9', 0.0056, (0.0100, 0.0440, t / 2)), 'blanco'), (rotulo('AIRE', 0.0040, (-0.0130, 0.0440, t / 2)), 'naranja')]
        out += [(tuerca(s * 0.0225, 0.0545, t / 2 - 0.0006, 0.0018), 'aluminio') for s in SIDES]
        out += [(lathe([(0.0010, 0.0064), (0.0016, 0.0064)], (-0.0150, 0.0650 + i * 0.0030, -0.0020), 'y', 20), 'goma') for i in range(3)]
    return out + [(can, 'negro'), (ant, 'goma')]


pieza('radio', 'radio', radio, D)


def radio_ptt(hi):
    """Pulsador de hablar, en el canto que queda bajo el pulgar; origen en su asiento, se hunde hacia -X."""
    o = lamina(0.0060, 0.0300, -0.0085, 0.0085, 0.0024, hi, 0.0010, True)
    if hi:
        cut(o, [box(0.0036, y, 0, 0.0016, 0.0011, 0.012) for y in np.linspace(-0.009, 0.009, 6)])
    return [(o, 'naranja')]


pieza('radio_ptt', 'radio_ptt', radio_ptt, D)


# ------------------------------------------------------------------ bote de señales
def baliza(hi):
    R = 0.0195; n = 44 if hi else 24
    o = lathe([(-0.0720, 0.0150), (-0.0690, 0.0195), (-0.0600, R + 0.0010), (-0.0580, R + 0.0010), (-0.0560, R), (0.0480, R), (0.0500, R + 0.0010), (0.0530, R + 0.0010), (0.0545, 0.0165), (0.0620, 0.0165), (0.0620, 0.0130), (0.0570, 0.0125), (0.0570, 0.001)], axis='y', n=n)
    out = [(o, 'verde')]
    if hi:
        cut(o, aro(20, R + 0.0006, lambda a, x, z: box(x, -0.0585, z, 0.0022, 0.012, 0.0022, ry(a))))
        out += [(lathe([(0.0560, 0.0168), (0.0565, 0.0174), (0.0580, 0.0174), (0.0585, 0.0168)], axis='y', n=n), 'aluminio')]
        out += [(rotulo_curvo('SEÑAL', 0.0125, R + 0.0002, 0.0130, 0.0), 'blanco'), (rotulo_curvo('SUMINISTROS', 0.0052, R + 0.0002, 0.0015, 0.0), 'blanco')]
        out += [(rotulo_curvo('HUMO NARANJA  60 s', 0.0046, R + 0.0002, -0.0390, a), 'blanco') for a in (0.0, PI)]
        out += [(toro(0.0085, 0.0010, 30, 8, (0, 0.0580, 0)), 'plomo')]
    for a, b, m in ((0.0290, 0.0440, 'naranja'), (-0.0320, -0.0140, 'naranja')):
        out.append((lathe([(a, R - 0.002), (a, R + 0.0003), (b, R + 0.0003), (b, R - 0.002)], axis='y', n=n), m))
    return out


pieza('baliza', 'baliza', baliza, D)


def baliza_tapa(hi):
    """Tapón que salta con el pulgar; origen en su base."""
    n = 40 if hi else 22
    o = lathe([(0, 0.0180), (0.0008, 0.0192), (0.0110, 0.0192), (0.0135, 0.0170), (0.0140, 0.001)], axis='y', n=n)
    if hi:
        cut(o, aro(18, 0.0194, lambda a, x, z: box(x, 0.0055, z, 0.0018, 0.009, 0.0018, ry(a))))
    return [(o, 'rojo'), (caja(0, 0.0060, 0.0190, 0.0110, 0.0050, 0.0080, hi, 0.0010, True), 'rojo')]


pieza('baliza_tapa', 'baliza_tapa', baliza_tapa, D)


# ------------------------------------------------------------------ mando de la carga
def _puno(hi, y0, y1, r=0.0172, depth=1.08, fingers=(-0.030, -0.0095, 0.011, 0.0315)):
    """Empuñadura con el hueco de cada dedo por detrás."""
    def f(Y, A):
        k = np.ones_like(Y) * r
        for q in fingers:
            k = k - (0.0020 if hi else 0.0016) * np.exp(-((Y - q) / 0.0075) ** 2) * np.clip(-np.cos(A), 0, 1)
        k = k * (1 + 0.02 * np.cos(2 * A) * 0) - 0.0035 * np.clip((y0 + 0.006 - Y) / 0.006, 0, 1) ** 2
        if hi:      # estriado fino de la palma
            k = k - 0.0004 * (np.sin(Y * 2600) > 0.2) * (np.abs(np.sin(A)) > 0.55) * (Y > y0 + 0.012) * (Y < y1 - 0.008)
        return k
    o = revol(f, y0, y1, 72 if hi else 20, 90 if hi else 14)
    p = zf.coords(o); p[:, 2] *= depth; zf.set_coords(o, p)
    return o


def detonador(hi):
    out = [(_puno(hi, -0.0560, 0.0440), 'goma')]
    n = 32 if hi else 20
    out.append((lathe([(-0.0610, 0.0120), (-0.0590, 0.0150), (-0.0540, 0.0155), (-0.0530, 0.0140)], axis='y', n=n), 'plomo'))
    cab = losa(0.0380, 0.0440, 0.0400, 0.0590, 0.0080, hi, 0.0022, True, cz=-0.001)
    asiento = losa(0.0270, 0.0330, 0.0570, 0.0620, 0.0050, hi, 0.0008, True, cz=-0.003)
    cut(asiento, [lathe([(0.0560, 0.0098), (0.0700, 0.0098)], (0, 0, 0.001), 'y', n)])
    out += [(cab, 'grafito'), (asiento, 'amarillo')]
    out.append((cyl(0, 0.0640, -0.0190, 0.0026, 0.0250, 'x', 16 if hi else 6), 'aluminio'))
    out.append((lathe([(0, 0.0050), (0.0040, 0.0050), (0.0055, 0.0034), (0.0420, 0.0026), (0.0440, 0.0018)], (-0.0130, 0.0585, -0.0140), 'y', 18 if hi else 6), 'goma'))
    if hi:
        cut(cab, [box(0.0050, 0.0500, 0.0215, 0.0150, 0.0062, 0.0030)])
        out += [(rotulo('ARMADO', 0.0034, (0.0050, 0.0435, 0.0210)), 'blanco'), (rotulo('M-57', 0.0044, (-0.0118, 0.0505, 0.0210)), 'amarillo')]
        for i in range(5):  # franjas de peligro
            out.append((box(0.0191, 0.0495, -0.0150 + i * 0.0068, 0.0004, 0.0130, 0.0026, rx(0.6)), 'amarillo'))
    return out


pieza('detonador', 'detonador', detonador, D)
pieza('detonador_boton', 'detonador_boton', lambda hi: [(lathe([(-0.0030, 0.0088), (0.0042, 0.0088), (0.0056, 0.0076), (0.0050, 0.0040), (0.0048, 0.0006)], axis='y', n=32 if hi else 12), 'rojo')], D)


def detonador_tapa(hi):
    """Seguro abatible; origen en la bisagra, cerrado hacia +Z."""
    o = losa(0.0240, 0.0330, -0.0030, 0.0110, 0.0045, hi, 0.0016, True, cz=0.0170)
    cut(o, [losa(0.0190, 0.0280, -0.0100, 0.0088, 0.0032, hi, cz=0.0170)])
    out = [(o, 'rojo')]
    if hi:
        out += [(rotulo('SEGURO', 0.0042, (0, 0.0110, 0.0170), ARRIBA), 'blanco')]
    return out


pieza('detonador_tapa', 'detonador_tapa', detonador_tapa, D)


# ------------------------------------------------------------------ autoinyector
def inyector(hi):
    n = 40 if hi else 22
    o = lathe([(-0.0640, 0.0120), (-0.0620, 0.0150), (-0.0560, 0.0178), (0.0480, 0.0178), (0.0520, 0.0160), (0.0590, 0.0150), (0.0600, 0.0130)], axis='y', n=n)
    ven = hueco(0.0110, 0.0500, 0.0045, 0.0, 0.0100, 0.017, 0.012, hi)
    cut(o, [ven])
    out = [(o, 'blanco'), (lamina(0.0104, 0.0494, 0.004, 0.0128, 0.0042, hi, cy=0.0100), 'vidrio')]
    out.append((lathe([(-0.0820, 0.0040), (-0.0800, 0.0072), (-0.0620, 0.0098), (-0.0600, 0.0098)], axis='y', n=n), 'naranja'))
    out.append((lathe([(-0.0545, 0.0170), (-0.0545, 0.0185), (-0.0400, 0.0185), (-0.0400, 0.0170)], axis='y', n=n), 'turquesa'))
    if hi:
        cut(o, aro(16, 0.0183, lambda a, x, z: box(x, 0.0430, z, 0.0016, 0.0080, 0.0016, ry(a))))
        out += [(rotulo_curvo('IMPULSO', 0.0100, 0.0180, 0.0040, 1.15, vertical=True), 'turquesa'), (rotulo_curvo('CINÉTICO', 0.0050, 0.0180, 0.0040, 1.75, vertical=True), 'negro')]
        out += [(rotulo_curvo('USO EN MUSLO', 0.0042, 0.0180, 0.0040, -1.10, vertical=True), 'negro')]
    return out


pieza('inyector', 'inyector', inyector, D)
pieza('inyector_boton', 'inyector_boton', lambda hi: [(lathe([(-0.0040, 0.0112), (0.0080, 0.0112), (0.0096, 0.0096), (0.0090, 0.0050), (0.0088, 0.0006)], axis='y', n=32 if hi else 12), 'turquesa')], D)
pieza('inyector_tapon', 'inyector_tapon', lambda hi: [(lathe([(-0.0260, 0.0100), (-0.0245, 0.0118), (0.0, 0.0126), (0.0010, 0.0116)], axis='y', n=32 if hi else 12), 'plomo')], D)


# ------------------------------------------------------------------ emisor del pulso
def pulsador(hi):
    n = 64 if hi else 32
    out = [(_puno(hi, -0.0560, 0.0420), 'goma')]
    cu = losa(0.0330, 0.0360, 0.0390, 0.0640, 0.0080, hi, 0.0024, True)
    out.append((cu, 'grafito'))
    cy = 0.1010
    aro_ = lathe([(-0.0100, 0.0370), (-0.0075, 0.0405), (0.0075, 0.0405), (0.0100, 0.0370), (0.0100, 0.0320), (0.0060, 0.0300), (-0.0060, 0.0300), (-0.0100, 0.0320), (-0.0100, 0.0370)], (0, cy, 0), 'z', n)
    # el perfil es cerrado: se quitan las tapas que pone el torno
    bm = __import__('bmesh').new(); bm.from_mesh(aro_.data)
    __import__('bmesh').ops.delete(bm, geom=[f for f in bm.faces if len(f.verts) == n], context='FACES_ONLY')
    __import__('bmesh').ops.remove_doubles(bm, verts=bm.verts, dist=1e-6); bm.to_mesh(aro_.data); bm.free(); zf.recalc(aro_)
    out.append((aro_, 'grafito'))
    out.append((lathe([(-0.0070, 0.0060), (-0.0040, 0.0125), (0.0040, 0.0125), (0.0075, 0.0100), (0.0080, 0.0010)], (0, cy, 0), 'z', 32 if hi else 12), 'plomo'))
    for i in range(3):
        a = i / 3 * TAU + PI / 2
        out.append((zf.place(caja(0, 0.0215, 0, 0.0048, 0.0220, 0.0070, hi, 0.0010), (0, cy, 0), rz(a)), 'plomo'))
    if hi:
        cut(aro_, [zf.place(box(0, 0.0400, 0, 0.0030, 0.0040, 0.030), (0, cy, 0), rz(a)) for a in np.linspace(0, TAU, 24, endpoint=False)])
        out += [(rotulo('PULSO', 0.0046, (0, 0.0595, 0.0180)), 'blanco')]
        out += [(tuerca(s * 0.0125, 0.0425, 0.0176, 0.0015), 'aluminio') for s in SIDES]
    return out


pieza('pulsador', 'pulsador', pulsador, D)


def pulsador_boton(hi):
    """Gatillo de pulgar en la cara del jugador; origen en su asiento."""
    return [(lathe([(-0.0020, 0.0078), (0.0036, 0.0078), (0.0048, 0.0066), (0.0042, 0.0034), (0.0040, 0.0006)], axis='z', n=32 if hi else 12), 'turquesa')]


pieza('pulsador_boton', 'pulsador_boton', pulsador_boton, D)


# ------------------------------------------------------------------ placa del chaleco
def placa(hi):
    W, HH, T = 0.186, 0.226, 0.0170
    nx, ny = (56, 70) if hi else (10, 14)
    bend = 1.9
    def half(y):      # hombros cortados
        t = np.clip((y - 0.052) / 0.061, 0, 1); return (W / 2) * (1 - 0.40 * t) - 0.0060 * np.clip((-HH / 2 + 0.008 - y) / 0.008, 0, 1)
    ys = np.linspace(-HH / 2, HH / 2, ny); us = np.linspace(-1, 1, nx)
    U, Y = np.meshgrid(us, ys); X = U * half(Y)
    z0 = -bend * X * X + 0.006
    edge = np.minimum((1 - np.abs(U)) * half(Y), HH / 2 - np.abs(Y))
    puff = 0.0042 * np.clip(edge / 0.012, 0, 1) ** 0.5
    rel = np.zeros_like(X)
    if hi:      # costura del ribete y arrugas suaves de la funda
        rel -= 0.0007 * np.exp(-((edge - 0.0125) / 0.0011) ** 2) * (0.4 + 0.6 * (np.sin((X + Y) * 1900) > 0))
        rel += 0.0004 * np.sin(X * 95 + 2 * np.sin(Y * 40)) * np.sin(Y * 70 + 1.0)
    F = np.stack([X, Y, z0 + T / 2 - 0.0042 + puff + rel], -1); G = np.stack([X, Y, z0 - T / 2 + 0.0042 - puff], -1)
    v = np.concatenate([F.reshape(-1, 3), G.reshape(-1, 3)]); m = nx * ny
    f = [(j * nx + i, j * nx + i + 1, (j + 1) * nx + i + 1, (j + 1) * nx + i) for j in range(ny - 1) for i in range(nx - 1)]
    f += [tuple(m + q for q in q4[::-1]) for q4 in f]
    ring = [i for i in range(nx)] + [j * nx + nx - 1 for j in range(1, ny)] + [(ny - 1) * nx + i for i in range(nx - 2, -1, -1)] + [j * nx for j in range(ny - 2, 0, -1)]
    f += [(a, b, m + b, m + a) for a, b in zip(ring, ring[1:] + ring[:1])]
    out = [(H._solid('placa', v, f), 'lona')]
    zf_ = lambda x, y: -bend * x * x + 0.006 + T / 2
    # asa de cinta arriba y panel con el rótulo
    out.append((tubo(curva((-0.026, HH / 2 - 0.004, 0.004), (-0.022, HH / 2 + 0.014, 0.004), (0.0, HH / 2 + 0.020, 0.004), (0.022, HH / 2 + 0.014, 0.004), (0.026, HH / 2 - 0.004, 0.004), n=5 if hi else 2), 0.0036, 10 if hi else 5), 'negro'))
    if hi:
        # el panel y el rótulo siguen la curva de la funda
        def pegado(o):
            q = zf.coords(o); q[:, 2] += zf_(q[:, 0], 0); zf.set_coords(o, q); zf.recalc(o); return o
        r, pw, ph = 0.006, 0.056, 0.031
        px = np.concatenate([-pw + r * (1 - np.cos(np.linspace(0, PI / 2, 7))), np.linspace(-pw + r, pw - r, 25)[1:-1], pw - r * (1 - np.sin(np.linspace(0, PI / 2, 7)))])
        py = ph - r + np.sqrt(np.maximum(0, r * r - np.maximum(0, np.abs(px) - pw + r) ** 2)); n = len(px)
        pv = np.concatenate([np.stack([px, 0.020 + k * py, np.full(n, z)], 1) for z in (0.0012, -0.004) for k in (-1, 1)])
        q4 = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]
        pf = q4 + [tuple(2 * n + i for i in f_[::-1]) for f_ in q4] + [(2 * n + i, 2 * n + i + 1, i + 1, i) for i in range(n - 1)] + [(n + i, n + i + 1, 3 * n + i + 1, 3 * n + i) for i in range(n - 1)] + [(0, n, 3 * n, 2 * n), (2 * n - 1, n - 1, 3 * n - 1, 4 * n - 1)]
        out.append((pegado(H._solid('panel', pv, pf)), 'negro'))
        for s, size, y in (('PLACA BALÍSTICA', 0.0098, 0.0370), ('NIVEL IV', 0.0150, 0.0190), ('CARA AL ENEMIGO', 0.0064, 0.0030)):
            out.append((pegado(rotulo(s, size, (0, y, 0.0013))), 'blanco'))
    return out


pieza('placa', 'placa', placa, 0.9, ex=0.004)


# ------------------------------------------------------------------ asa común de lo que se lleva colgando
def asa(hi, y, w, r=0.0095, base=0.0, mat='goma'):
    n = 18 if hi else 7
    p = curva((-w / 2, base, 0), (-w / 2, y - 0.012, 0), (-w / 2 + 0.010, y, 0), (0, y + 0.0015, 0), (w / 2 - 0.010, y, 0), (w / 2, y - 0.012, 0), (w / 2, base, 0), n=6 if hi else 2)
    out = [(tubo(p, 0.0052, n), 'plomo')]
    g = lathe([(-w / 2 + 0.016, r * 0.86), (-w / 2 + 0.020, r), (w / 2 - 0.020, r), (w / 2 - 0.016, r * 0.86)], (0, y + 0.001, 0), 'x', 28 if hi else 9)
    if hi:
        cut(g, [box(x, y + 0.001 - r, 0, 0.0020, 0.0024, 0.03) for x in np.linspace(-w / 2 + 0.026, w / 2 - 0.026, 13)])
    return out + [(g, mat)]


# ------------------------------------------------------------------ torreta plegada
def torreta(hi):
    out = [(caja(0, -0.004, 0, 0.214, 0.096, 0.104, hi, 0.0070, True), 'verde')]
    cu = out[0][0]
    if hi:
        cut(cu, [box(x, 0.0445, 0, 0.0040, 0.0060, 0.090) for x in (-0.078, 0.078)] + [box(0, -0.004, s * 0.0520, 0.150, 0.0030, 0.0040) for s in SIDES])
    # canal con los dos cañones recogidos en la cara del jugador
    for y in (0.0200, 0.0020):
        t = lathe([(-0.092, 0.0060), (-0.090, 0.0078), (-0.060, 0.0078), (-0.058, 0.0056), (0.030, 0.0056), (0.032, 0.0080), (0.080, 0.0080)], (0, y, 0.0580), 'x', 24 if hi else 9)
        if hi:
            cut(t, [box(x, y, 0.0580, 0.0060, 0.0024, 0.03) for x in (-0.082, -0.070)])
        out.append((t, 'plomo'))
    out.append((caja(0.066, 0.0110, 0.0560, 0.054, 0.046, 0.026, hi, 0.0030, True), 'grafito'))
    # patas plegadas por debajo y a los lados
    for sx in SIDES:
        out.append((caja(sx * 0.1105, -0.012, 0, 0.0120, 0.094, 0.030, hi, 0.0026, True), 'plomo'))
        out.append((cyl(sx * 0.1105, 0.034, 0, 0.0100, 0.0180, 'x', 24 if hi else 9), 'aluminio'))
        out.append((caja(sx * 0.1105, -0.064, 0, 0.0200, 0.0120, 0.044, hi, 0.0024, True), 'goma'))
    out.append((caja(0, -0.0560, 0, 0.120, 0.012, 0.070, hi, 0.0030, True), 'negro'))
    # ojo del sensor
    out.append((lathe([(0.0500, 0.0170), (0.0580, 0.0170), (0.0600, 0.0150), (0.0600, 0.0120), (0.0560, 0.0110), (0.0560, 0.001)], (-0.070, -0.026, 0), 'z', 32 if hi else 12), 'grafito'))
    if hi:
        out.append((lathe([(0.0540, 0.0112), (0.0580, 0.0085), (0.0595, 0.001)], (-0.070, -0.026, 0), 'z', 28), 'vidrio'))
        out += [(rotulo('TORRETA  AT-4', 0.0098, (0.006, -0.0260, 0.0520)), 'blanco'), (rotulo('DESPLEGAR Y APARTARSE', 0.0052, (0.006, -0.0390, 0.0520)), 'amarillo')]
        out += [(tuerca(x, y, 0.0520, 0.0028), 'aluminio') for x in (-0.098, 0.098) for y in (-0.043, 0.035)]
        for i in range(9):
            out.append((box(-0.036 + i * 0.012, 0.0441, 0.030, 0.0050, 0.0004, 0.0180, ry(0.6)), 'amarillo'))
    return out + asa(hi, 0.0830, 0.128, base=0.040)


pieza('torreta', 'torreta', torreta, 1.0)


# ------------------------------------------------------------------ maletín y sus sellos
MZ = 0.0390


def maletin(hi):
    a = caja(0, -0.034, 0, 0.196, 0.060, 0.074, hi, 0.0060, True); b = caja(0, 0.029, 0, 0.196, 0.062, 0.074, hi, 0.0060, True)
    out = [(a, 'verde'), (b, 'verde'), (box(0, -0.003, 0, 0.190, 0.008, 0.069), 'goma')]
    for x in (-0.066, 0.066):       # cierres
        out.append((caja(x, 0.0010, 0.0385, 0.022, 0.030, 0.0060, hi, 0.0014, True), 'plomo'))
        if hi:
            out.append((caja(x, 0.0090, 0.0425, 0.016, 0.0060, 0.0040, hi, 0.0010), 'aluminio'))
    for sx in SIDES:        # cantoneras
        for y in (-0.052, 0.048):
            out.append((caja(sx * 0.0880, y, 0, 0.0250, 0.0240, 0.0790, hi, 0.0044, True), 'negro'))
    if hi:
        for q in (a, b):
            cut(q, [box(x, 0, 0.0378, 0.0030, 0.0900, 0.0020) for x in (-0.044, 0.044)])
    return out + asa(hi, 0.0960, 0.112, base=0.056)


pieza('maletin', 'maletin', maletin, 1.1)


def sello(nombre, fondo, dibujo):
    """Chapa pintada de 56 mm en la tapa: dice qué lleva dentro."""
    def f(hi):
        out = [(lamina(0.0580, 0.0580, 0.0340, MZ + 0.0010, 0.0080, hi, 0.0008, True, cy=-0.004), fondo)]
        return out + (dibujo(MZ + 0.0010) if hi else [])
    pieza('sello_' + nombre, 'sello_' + nombre, f, D)


def _fig(pts, z, h=0.0004):
    return prism([(x, y - 0.004) for x, y in pts], z - 0.001, z + h, 'z')


arco = lambda r, a0, a1, w, n=14: [(r * math.cos(a), r * math.sin(a)) for a in np.linspace(a0, a1, n)] + [((r - w) * math.cos(a), (r - w) * math.sin(a)) for a in np.linspace(a1, a0, n)]
bala = lambda x: [(x - 0.0050, -0.016), (x + 0.0050, -0.016), (x + 0.0050, 0.004), (x + 0.0030, 0.013), (x, 0.0180), (x - 0.0030, 0.013), (x - 0.0050, 0.004)]
sello('botiquin', 'sanidad', lambda z: [(_fig([(-0.0065, -0.020), (0.0065, -0.020), (0.0065, -0.0065), (0.020, -0.0065), (0.020, 0.0065), (0.0065, 0.0065), (0.0065, 0.020), (-0.0065, 0.020), (-0.0065, 0.0065), (-0.020, 0.0065), (-0.020, -0.0065), (-0.0065, -0.0065)], z), 'blanco')])      # blanca sobre verde: la roja sobre blanco es un emblema protegido
sello('municion', 'amarillo', lambda z: [(_fig(bala(x), z), 'negro') for x in (-0.0140, 0.0, 0.0140)])
sello('inhibidor', 'azul', lambda z: [(_fig(arco(r, PI * 0.22, PI * 0.78, 0.0042), z), 'blanco') for r in (0.011, 0.019)] + [(_fig([(-0.0026, -0.020), (0.0026, -0.020), (0.0026, 0.001), (-0.0026, 0.001)], z), 'blanco'), (_fig([(0.016, -0.0190), (0.020, -0.0150), (-0.016, 0.0200), (-0.020, 0.0160)], z, 0.0007), 'rojo')])
sello('senuelo', 'violeta', lambda z: [(_fig(arco(0.0068, 0, TAU * 0.999, 0.0066, 26), z), 'blanco')] and [(zf.place(prism([(0.0066 * math.cos(a), 0.0066 * math.sin(a)) for a in np.linspace(0, TAU, 24, endpoint=False)], z - 0.001, z + 0.0004, 'z'), (0, 0.0090, 0)), 'blanco'), (_fig([(-0.0130, -0.020), (0.0130, -0.020), (0.0115, -0.002), (0.0060, 0.0030), (-0.0060, 0.0030), (-0.0115, -0.002)], z), 'blanco')])
sello('barrera', 'negro', lambda z: [(_fig([(-0.017, 0.018), (0.0, 0.0215), (0.017, 0.018), (0.017, -0.002), (0.010, -0.0145), (0.0, -0.021), (-0.010, -0.0145), (-0.017, -0.002)], z), 'amarillo')])

P.save()
