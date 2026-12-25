"""Muñecos del campo de tiro: maniquí de espuma balística, bisagra y tres soportes.  -> art/build/dianas.blend

La silueta sigue HITBOX_STAND (shared/src/sim/hitbox.ts): de frente cada bloque llena su caja de impacto. Todo está en
el espacio del muñeco (pies en el origen, +Z hacia el tirador) salvo `cilindro`, `vastago`, `rueda` y `via`, que van
en el suyo. El eje de la bisagra, el del cilindro y el paso de las vías se repiten en client/src/range/targetMotion.ts.

    bash tools/blender/dianas.sh
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import zf
import hard as H
from hard import bevel, box, cut, cyl, lathe, merge, prism, slot
from gun_parts import rloft
from pack import Pack

HY, HZ = 0.13, -0.17            # eje de la bisagra
RAILS = (-0.30, -0.58)          # ejes de los carriles
AXLE, WHEEL = 0.087, 0.032      # altura del eje y radio de rodadura
CP = (0.075, -0.660)            # articulación trasera del cilindro (y, z)
SIDES = (-1, 1)

p = Pack('dianas', step=3.0)    # los acabados propios están en dianas_mats.py


def block(rows, x=0.0, seams=(), n=3):
    """Bloque de espuma: filas (y, ancho, fondo, z, radio). En alta lleva los surcos de costura a las alturas `seams`."""
    def f(hi):
        r = [list(q) for q in rows]
        if hi:
            a = np.array(rows, float); r = zf.resample(a, 0.03).tolist()
            for s in seams:
                q = [np.interp(s, a[:, 0], a[:, k]) for k in range(1, 5)]
                r = [t for t in r if abs(t[0] - s) > 0.006]
                for dy, e in ((-0.0042, 0), (-0.0024, 0.0075), (0.0024, 0.0075), (0.0042, 0)):
                    r.append([s + dy, q[0] - e, q[1] - e, q[2], q[3]])
            r.sort(key=lambda t: t[0])
        return zf.place(rloft([tuple(t) for t in r], 9 if hi else n, 'y'), (x, 0, 0))
    return f


def plate(pts, z0, z1, w=0.002):
    """Chapa de contorno (x, y)."""
    return lambda hi: bevel(prism(pts, z0, z1, 'z'), hi, w, 3, 32, hi)


def many(*fs):
    return lambda hi: merge([f(hi) for f in fs])


def B(*a, w=None):
    return lambda hi: bevel(box(*a), hi, w or min(a[3:]) * 0.12, 3, 32, hi)


def octo(w, h, c, cx=0.0, cy=0.0):
    a, b = w / 2, h / 2
    return [(cx + x, cy + y) for x, y in ((a - c, -b), (a, -b + c), (a, b - c), (a - c, b), (-a + c, b), (-a, b - c), (-a, -b + c), (-a + c, -b))]


def bolt(x, y, z, r=0.009, axis='z', s=1, h=0.004):
    """Cabeza hexagonal con arandela."""
    a = [(-0.002, r * 1.45), (h * 0.35, r * 1.45), (h * 0.36, r), (h, r * 0.92)]
    if s < 0:
        a = [(-q, w) for q, w in a[::-1]]
    return lathe(a, (x, y, z), axis, 6, 0.3)


def tube(path, r, n):
    """Manguera de radio r por una lista de puntos."""
    q = np.asarray(path, float); v, f = [], []
    d = np.gradient(q, axis=0); d /= np.linalg.norm(d, axis=1)[:, None]
    for c, t in zip(q, d):
        a = np.cross(t, (0, 1, 0.01)); a /= np.linalg.norm(a); b = np.cross(t, a)
        v += [tuple(c + r * (a * math.cos(k) + b * math.sin(k))) for k in np.linspace(0, zf.TAU, n, endpoint=False)]
    m = len(q)
    for j in range(m - 1):
        f += [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for i in range(n)]
    f += [tuple(range(n)), tuple(range(m * n - 1, (m - 1) * n - 1, -1))]
    return H._solid('tubo', v, f)


def curve(pts, step):
    a = np.array([(i, *q) for i, q in enumerate(pts)], float)
    return zf.resample(a, step)[:, 1:]


SOFT = dict(bev=0, ex=0.012)
HARD = dict(bev=0, ex=0.005)

# ------------------------------------------------------------------ cuerpo
p.part('pecho_espuma', 'cuerpo', 'goma', block([
    (1.103, 0.466, 0.255, 0.0, 0.045), (1.118, 0.492, 0.286, 0.0, 0.050), (1.250, 0.494, 0.297, 0.0, 0.052), (1.400, 0.494, 0.296, 0.0, 0.052),
    (1.448, 0.486, 0.276, -0.002, 0.052), (1.469, 0.456, 0.232, -0.004, 0.045)], seams=(1.146, 1.425), n=4), density=0.9, **SOFT)
p.part('vientre_espuma', 'cuerpo', 'goma', block([
    (0.846, 0.418, 0.235, 0.002, 0.044), (0.860, 0.436, 0.268, 0.002, 0.050), (0.970, 0.434, 0.268, 0.002, 0.050), (1.084, 0.438, 0.270, 0.002, 0.050),
    (1.100, 0.410, 0.235, 0.002, 0.044)], seams=(1.066,), n=4), density=0.9, **SOFT)
CH = [(x, y) for x in (-0.166, 0.166) for y in (1.172, 1.398)]
p.part('pecho_placa', 'cuerpo', 'pecho', plate(octo(0.392, 0.292, 0.045, 0, 1.285), 0.142, 0.1585), density=1.5, **HARD)
p.part('pecho_tornillos', 'cuerpo', 'steel', lambda hi: merge([bolt(x, y, 0.158, 0.0095, h=0.0055) for x, y in CH]), density=1.2, **HARD)
p.part('vientre_placa', 'cuerpo', 'vientre', plate(octo(0.330, 0.186, 0.035, 0, 0.968), 0.128, 0.1475), density=1.3, **HARD)
p.part('vientre_tornillos', 'cuerpo', 'steel', lambda hi: merge([bolt(x, 0.968, 0.147, 0.008) for x in (-0.143, 0.143)]), density=1.1, **HARD)


def straps(hi):
    """Cinchas que atan la placa al torso, con hebilla."""
    out = []
    for y in (1.205, 1.352):
        out.append(rloft([(y - 0.019, 0.4995, 0.3015, 0, 0.054), (y + 0.019, 0.4995, 0.3015, 0, 0.054)], 9 if hi else 4, 'y'))
        if hi:
            for s in SIDES:
                out.append(bevel(box(s * 0.249, y, 0.03, 0.006, 0.050, 0.044), True, 0.002))
                out.append(box(s * 0.2515, y, 0.03, 0.004, 0.030, 0.012))
    return merge(out)


def boot(hi, x):
    # caído enseña la suela al tirador: lleva tacos
    sole = block([(0.002, 0.206, 0.256, 0.0, 0.058), (0.022, 0.206, 0.256, 0.0, 0.058)], x)(hi)
    if hi:
        cut(sole, [*[box(x + s * 0.052, 0.002, z, 0.084, 0.012, 0.007) for s in SIDES for z in np.arange(-0.100, 0.101, 0.020)], box(x, 0.002, 0, 0.009, 0.0121, 0.220)])
    return merge([block([(0.024, 0.200, 0.250, 0.0, 0.055), (0.066, 0.198, 0.244, -0.002, 0.055), (0.098, 0.172, 0.190, -0.012, 0.050)], x)(hi), sole])


p.part('cinchas', 'cuerpo', 'correa', straps, density=0.8, **HARD)
p.part('cinto', 'cuerpo', 'correa', block([(0.872, 0.4395, 0.2745, 0.002, 0.052), (0.908, 0.4395, 0.2745, 0.002, 0.052)], n=4), density=0.8, **HARD)
for s, k in ((1, 'd'), (-1, 'i')):
    x = 0.115 * s
    p.part('muslo_' + k, 'cuerpo', 'goma', block([
        (0.452, 0.180, 0.200, 0.0, 0.042), (0.466, 0.198, 0.232, 0.0, 0.048), (0.640, 0.206, 0.250, 0.0, 0.050), (0.800, 0.208, 0.254, 0.0, 0.050),
        (0.836, 0.196, 0.228, 0.0, 0.046)], x, (0.500, 0.806)), density=0.8, **SOFT)
    p.part('espinilla_' + k, 'cuerpo', 'goma', block([
        (0.094, 0.180, 0.196, -0.008, 0.042), (0.110, 0.194, 0.222, -0.006, 0.046), (0.290, 0.200, 0.240, -0.004, 0.048), (0.400, 0.198, 0.234, -0.002, 0.048),
        (0.424, 0.180, 0.200, -0.002, 0.042)], x, (0.386, 0.136)), density=0.8, **SOFT)
    p.part('rodilla_' + k, 'cuerpo', 'steel', lambda hi, x=x: merge([
        cyl(x, 0.438, 0, 0.034, 0.186, 'x', 28 if hi else 10), *([bolt(x + e * 0.092, 0.438, 0, 0.014, 'x', e, 0.006) for e in SIDES] if hi else [])]), density=0.7, **HARD)
    p.part('rodillera_' + k, 'cuerpo', 'pblack', lambda hi, x=x: zf.place(rloft([
        (0.090, 0.150, 0.120, 0.432, 0.040), (0.114, 0.142, 0.112, 0.432, 0.040), (0.126, 0.110, 0.080, 0.432, 0.036), (0.1295, 0.070, 0.040, 0.432, 0.018)], 9 if hi else 3), (x, 0, 0)), density=0.9, **SOFT)
    p.part('bota_' + k, 'cuerpo', 'bota', lambda hi, x=x: boot(hi, x), density=0.7, **SOFT)
    # armazón: pletina de la espalda con los casquillos de la bisagra
    b = 0.100 * s
    p.part('pletina_' + k, 'cuerpo', 'base', lambda hi, b=b: merge([
        B(b, 0.700, -0.158, 0.036, 1.200, 0.010, w=0.0018)(hi),
        B(b, 0.300, -0.142, 0.030, 0.050, 0.030, w=0.002)(hi), B(b, 0.680, -0.142, 0.030, 0.050, 0.030, w=0.002)(hi),
        *([bolt(b, y, -0.163, 0.009, 'z', -1, 0.006) for y in (0.300, 0.680, 1.000, 1.220)] if hi else [])]), density=0.6, **HARD)
    p.part('casquillo_' + k, 'cuerpo', 'steel', lambda hi, b=b: merge([
        cyl(b, HY, HZ, 0.021, 0.052, 'x', 28 if hi else 10), box(b, HY + 0.012, HZ + 0.012, 0.036, 0.040, 0.014)]), density=0.7, **HARD)
p.part('travesanos', 'cuerpo', 'base', many(B(0, 0.560, -0.160, 0.236, 0.045, 0.008, w=0.0015), B(0, 1.160, -0.160, 0.236, 0.045, 0.008, w=0.0015)), density=0.5, **HARD)
# palanca donde empuja el vástago
p.part('palanca', 'cuerpo', 'steel', lambda hi: merge([
    prism([(HZ + 0.016, HY - 0.016), (HZ + 0.016, 0.330), (HZ, 0.330), (HZ - 0.030, 0.300), (HZ - 0.030, 0.280), (HZ - 0.016, HY - 0.016)], e * 0.016 - 0.004, e * 0.016 + 0.004) for e in SIDES]
    + [B(0, 0.315, -0.160, 0.200, 0.030, 0.010, w=0.0015)(hi), cyl(0, 0.290, HZ - 0.020, 0.008, 0.052, 'x', 20 if hi else 8)]), density=0.6, **HARD)

# ------------------------------------------------------------------ cabeza
p.part('cabeza_espuma', 'cabeza', 'naranja', block([
    (1.482, 0.200, 0.196, 0.004, 0.050), (1.496, 0.226, 0.238, 0.010, 0.058), (1.545, 0.242, 0.266, 0.010, 0.062), (1.600, 0.256, 0.274, 0.009, 0.064), (1.660, 0.258, 0.276, 0.009, 0.064),
    (1.735, 0.256, 0.272, 0.008, 0.064), (1.776, 0.238, 0.242, 0.006, 0.062), (1.794, 0.200, 0.190, 0.004, 0.054), (1.799, 0.130, 0.120, 0.002, 0.040)], seams=(1.512, 1.748), n=4), density=1.2, **SOFT)
p.part('cuello', 'cabeza', 'rubber', block([(1.462, 0.216, 0.176, -0.004, 0.060), (1.490, 0.212, 0.180, -0.004, 0.060)]), density=0.7, **HARD)
FACE = [(0.077 * math.cos(a), 1.645 + 0.077 * math.sin(a)) for a in (0.785, 2.356, 3.927, 5.498)]
p.part('cara', 'cabeza', 'cara', lambda hi: lathe([(0.134, 0.090), (0.144, 0.094), (0.1485, 0.091)] if hi else [(0.134, 0.093), (0.1485, 0.093)], (0, 1.645, 0), 'z', 72 if hi else 18), density=1.7, **HARD)
p.part('cara_tornillos', 'cabeza', 'steel', lambda hi: merge([bolt(x, y, 0.148, 0.0062, h=0.0045) if hi else cyl(x, y, 0.149, 0.0085, 0.006, 'z', 5) for x, y in FACE]), density=1.2, **HARD)

# ------------------------------------------------------------------ brazos
for s, k in ((1, 'd'), (-1, 'i')):
    x = 0.306 * s
    p.part('brazo_' + k, 'brazos', 'goma', block([
        (1.168, 0.092, 0.200, 0.026, 0.034), (1.182, 0.104, 0.236, 0.026, 0.040), (1.300, 0.107, 0.272, 0.018, 0.042), (1.395, 0.106, 0.268, 0.014, 0.042),
        (1.426, 0.096, 0.226, 0.010, 0.038), (1.438, 0.070, 0.160, 0.006, 0.030)], x, (1.214, 1.392)), density=0.8, **SOFT)
    p.part('antebrazo_' + k, 'brazos', 'goma', block([
        (0.948, 0.088, 0.186, 0.078, 0.034), (0.962, 0.098, 0.220, 0.074, 0.040), (1.080, 0.104, 0.266, 0.062, 0.042), (1.140, 0.103, 0.264, 0.058, 0.042),
        (1.156, 0.090, 0.216, 0.054, 0.036)], x, (0.988, 1.118)), density=0.8, **SOFT)
    p.part('mano_' + k, 'brazos', 'pblack', block([(0.863, 0.078, 0.136, 0.092, 0.030), (0.876, 0.094, 0.180, 0.092, 0.038), (0.925, 0.098, 0.194, 0.090, 0.040), (0.944, 0.086, 0.160, 0.086, 0.034)], x), density=0.8, **SOFT)
    p.part('codo_' + k, 'brazos', 'steel', lambda hi, x=x: merge([
        cyl(x, 1.162, 0.030, 0.030, 0.092, 'x', 28 if hi else 10), cyl(x, 1.385, 0.0, 0.026, 0.1085, 'x', 28 if hi else 10),
        cyl(x, 0.946, 0.088, 0.034, 0.030, 'y', 20 if hi else 8),
        *([bolt(x + e * 0.054, 1.385, 0, 0.013, 'x', e, 0.0045) for e in SIDES] if hi else [])]), density=0.7, **HARD)

# ------------------------------------------------------------------ pivote (común a los tres soportes)


def spring(hi, x):
    """Muelle de torsión sobre el eje."""
    if not hi:
        return cyl(x, HY, HZ, 0.0225, 0.034, 'x', 10)
    q = []
    for i in range(6):
        c = -0.017 + 0.034 * (i + 0.5) / 6
        q += [(c - 0.0028, 0.0185), (c - 0.0015, 0.0225), (c + 0.0015, 0.0225), (c + 0.0028, 0.0185)]
    return lathe(q, (x, HY, HZ), 'x', 32)


p.part('pivote_placa', 'pivote', 'base', lambda hi: merge([
    B(0.060, 0.018, -0.220, 0.620, 0.010, 0.160, w=0.0015)(hi), *([bolt(x, 0.023, z, 0.010, 'y', 1, 0.006) for x in (-0.215, 0.215) for z in (-0.165, -0.275)] if hi else [])]), density=0.6, **HARD)
for s, k in ((1, 'd'), (-1, 'i')):
    p.part('oreja_' + k, 'pivote', 'base', lambda hi, s=s: merge([
        bevel(prism([(-0.235, 0.022), (-0.140, 0.022), (-0.140, 0.105), (-0.147, 0.142), (-0.170, 0.158), (-0.195, 0.142), (-0.235, 0.060)], s * 0.170 - 0.006, s * 0.170 + 0.006), hi, 0.0015, low=False),
        *([bolt(s * 0.176, HY, HZ, 0.013, 'x', s, 0.007)] if hi else [cyl(s * 0.179, HY, HZ, 0.016, 0.008, 'x', 6)])]), density=0.6, **HARD)
p.part('eje', 'pivote', 'bare', lambda hi: cyl(0, HY, HZ, 0.0125, 0.336, 'x', 28 if hi else 8), density=0.5, **HARD)
p.part('muelles', 'pivote', 'steel', lambda hi: merge([spring(hi, -0.145), spring(hi, 0.145)]), density=0.8, **HARD)
# caja del testigo con su escudo: delante va blindada, la óptica la pone el juego
p.part('testigo_caja', 'pivote', 'pblack', lambda hi: merge([
    B(0.325, 0.062, -0.175, 0.062, 0.080, 0.070, w=0.004)(hi), lathe([(0, 0.027), (0.006, 0.027), (0.0065, 0.024), (0.012, 0.024)], (0.325, 0.100, -0.175), 'y', 32 if hi else 10),
    *([bolt(0.356, y, z, 0.004, 'x', 1, 0.002) for y in (0.035, 0.088) for z in (-0.20, -0.15)] if hi else [])]), density=0.8, **HARD)
p.part('escudo', 'pivote', 'aviso', lambda hi: bevel(prism([(-0.150, 0.004), (-0.138, 0.004), (-0.112, 0.088), (-0.122, 0.092)], 0.280, 0.370), hi, 0.002, low=False), density=0.9, **HARD)

# ------------------------------------------------------------------ base fija con lastre


def bumper(z, y1):
    """Pie del tope trasero, donde descansa el muñeco caído."""
    return B(0, (y1 - 0.014) / 2, z, 0.420, y1 - 0.026, 0.030, w=0.002)


# más alta que las líneas pintadas en el suelo del campo
p.part('fija_chapa', 'lastre', 'base', lambda hi: merge([
    B(0.020, 0.013, -0.545, 0.700, 0.026, 0.870, w=0.002)(hi), *([bolt(x, 0.026, z, 0.013, 'y', 1, 0.009) for x in (-0.300, 0.340) for z in (-0.145, -0.94)] if hi else [])]), density=0.5, **HARD)


def weights(hi):
    out = []
    for z in (-0.430, -0.700):
        for s in SIDES:
            for i, y in enumerate((0.0460, 0.0870)):
                o = B(s * 0.185 + 0.006 * (i * 2 - 1) * s, y, z, 0.250, 0.0405, 0.200, w=0.006)(hi)
                if hi and i:
                    cut(o, [slot(s * 0.200, 0.1070, z, 0.110, 0.030, 0.024, 'y', 'x', 10)])
                out.append(o)
    return merge(out)


p.part('pesas', 'lastre', 'hierro', weights, density=0.7, **HARD)
p.part('fija_varillas', 'lastre', 'steel', lambda hi: merge([
    q for z in (-0.430, -0.700) for s in SIDES for q in (cyl(s * 0.100, 0.066, z, 0.007, 0.090, 'y', 16 if hi else 6), bolt(s * 0.100, 0.1075, z, 0.010, 'y', 1, 0.006))]), density=0.6, **HARD)
p.part('fija_tope', 'lastre', 'base', bumper(-0.930, 0.114), density=0.5, **HARD)
p.part('fija_goma', 'lastre', 'aviso', B(0, 0.101, -0.930, 0.440, 0.027, 0.044, w=0.007), density=0.8, **HARD)

# ------------------------------------------------------------------ base abatible con actuador


def runners(hi):
    out = []
    for s in SIDES:
        sec = [(s * 0.262 + a, b) for a, b in ((-0.028, 0.0), (0.028, 0.0), (0.028, 0.044), (0.020, 0.052), (-0.020, 0.052), (-0.028, 0.044))]
        out.append(bevel(prism(sec, -1.000, -0.120, 'z'), hi, 0.002, low=False))
    for z in (-0.360, -0.960):
        out.append(B(0, 0.020, z, 0.480, 0.034, 0.050, w=0.002)(hi))
    out.append(B(0, 0.020, CP[1], 0.480, 0.036, 0.090, w=0.002)(hi))
    if hi:
        out += [bolt(s * 0.262, 0.052, z, 0.012, 'y', 1, 0.008) for s in SIDES for z in (-0.42, -0.72, -0.95)]
    return merge(out)


p.part('abat_bastidor', 'maquina', 'base', runners, density=0.55, **HARD)
p.part('abat_clevis', 'maquina', 'steel', lambda hi: merge([
    bevel(prism([(CP[1] - 0.034, 0.036), (CP[1] + 0.034, 0.036), (CP[1] + 0.018, CP[0] + 0.012), (CP[1], CP[0] + 0.021), (CP[1] - 0.018, CP[0] + 0.012)], e * 0.034 - 0.005, e * 0.034 + 0.005), hi, 0.001, low=False) for e in SIDES]
    + [cyl(0, CP[0], CP[1], 0.009, 0.094, 'x', 20 if hi else 8)]), density=0.7, **HARD)
p.part('abat_tope', 'maquina', 'base', bumper(-0.960, 0.113), density=0.5, **HARD)
p.part('abat_goma', 'maquina', 'aviso', B(0, 0.100, -0.960, 0.440, 0.027, 0.044, w=0.007), density=0.8, **HARD)


def pump(hi):
    """Grupo de aire: caja con rejilla."""
    o = B(0.375, 0.110, -0.470, 0.150, 0.160, 0.230, w=0.006)(hi)
    if hi:
        cut(o, [box(0.375 + d, 0.120, -0.355, 0.006, 0.070, 0.012) for d in np.arange(-0.045, 0.046, 0.015)])
        o = merge([o, *[bolt(0.375 + a, 0.190, -0.470 + b, 0.006, 'y', 1, 0.003) for a in (-0.060, 0.060) for b in (-0.095, 0.095)]])
    return o


p.part('abat_grupo', 'maquina', 'base', pump, density=0.8, **HARD, engrave=lambda: [H.text('AIRE 8 BAR', 0.026, 0.003, (0.4500, 0.140, -0.470), 1)])
p.part('abat_calderin', 'maquina', 'dark', lambda hi: lathe([(-0.120, 0.012), (-0.112, 0.034), (-0.096, 0.044), (0.096, 0.044), (0.112, 0.034), (0.120, 0.012)], (0.375, 0.064, -0.740), 'z', 32 if hi else 10), density=0.6, **HARD)
p.part('abat_manguera', 'maquina', 'rubber', lambda hi: tube(curve([(0.305, 0.080, -0.500), (0.240, 0.078, -0.500), (0.170, 0.060, -0.530), (0.110, 0.062, -0.590), (0.060, 0.066, -0.640), (0.036, 0.075, -0.655)], 0.2 if hi else 0.5), 0.0085, 14 if hi else 6), density=0.6, **HARD)

p.part('cilindro', 'cilindro', 'dark', lambda hi: merge([
    lathe([(0.018, 0.025), (0.052, 0.025), (0.053, 0.0215), (0.236, 0.0215), (0.237, 0.025), (0.268, 0.025), (0.270, 0.014), (0.276, 0.014)] if hi else [(0.018, 0.0235), (0.272, 0.0235)], (0, 0, 0), 'z', 32 if hi else 12),
    cyl(0, 0, 0, 0.018, 0.050, 'x', 24 if hi else 8), box(0, 0, 0.016, 0.030, 0.024, 0.030)]), density=0.9, **HARD)
p.part('vastago', 'vastago', 'bare', lambda hi: merge([
    cyl(0, 0, -0.150, 0.0095, 0.296, 'z', 24 if hi else 8), cyl(0, 0, 0, 0.0155, 0.022, 'x', 24 if hi else 8)]), density=0.7, **HARD)

# ------------------------------------------------------------------ carro, rueda y vía


def chassis(hi):
    out = [B(0, 0.1035, -0.440, 0.900, 0.013, 0.400, w=0.002)(hi)]
    for z in (-0.252, -0.440, -0.628):
        out.append(B(0, 0.084, z, 0.860, 0.028, 0.020, w=0.0015)(hi))
    for x in (-0.170, 0.170):       # escuadras hasta la placa de la bisagra
        out.append(bevel(prism([(-0.262, 0.112), (-0.262, 0.022), (-0.212, 0.022), (-0.236, 0.050), (-0.240, 0.112)], x - 0.022, x + 0.022), hi, 0.0015, low=False))
    if hi:
        out += [bolt(x, 0.110, z, 0.010, 'y', 1, 0.006) for x in (-0.420, -0.170, 0.170, 0.420) for z in (-0.260, -0.620)]
    return merge(out)


p.part('carro_chasis', 'carro', 'base', chassis, density=0.6, **HARD)
p.part('carro_ejes', 'carro', 'steel', lambda hi: merge([cyl(x, AXLE, -0.440, 0.008, 0.330, 'z', 16 if hi else 6) for x in (-0.300, 0.300)]), density=0.4, **HARD)


def motor(hi):
    out = [B(0.375, 0.150, -0.330, 0.130, 0.080, 0.110, w=0.005)(hi), lathe([(-0.150, 0.030), (-0.142, 0.038), (-0.020, 0.038), (0, 0.036)] if hi else [(-0.150, 0.036), (0, 0.037)], (0.375, 0.152, -0.385), 'z', 32 if hi else 10)]
    if hi:
        out += [lathe([(-0.002, 0.042), (0.002, 0.042)], (0.375, 0.152, -0.415 - 0.015 * i), 'z', 32) for i in range(7)]
        out += [bolt(0.375 + a, 0.150 + b, -0.275, 0.005, 'z', 1, 0.003) for a in (-0.05, 0.05) for b in (-0.026, 0.026)]
    return merge(out)


p.part('carro_motor', 'carro', 'dark', motor, density=0.8, **HARD)
p.part('carro_bateria', 'carro', 'pblack', lambda hi: merge([B(-0.375, 0.146, -0.440, 0.120, 0.072, 0.260, w=0.005)(hi), *([bevel(box(-0.375, 0.146, z, 0.126, 0.078, 0.022), True, 0.002) for z in (-0.52, -0.36)] if hi else [])]), density=0.7, **HARD)
p.part('carro_topes', 'carro', 'aviso', lambda hi: merge([B(s * 0.447, 0.094, -0.440, 0.022, 0.036, 0.420, w=0.005)(hi) for s in SIDES]), density=0.8, **HARD)


def wheel(hi):
    o = lathe([(-0.013, 0.0385), (-0.007, 0.0385), (-0.004, WHEEL), (0.013, WHEEL)], (0, 0, 0), 'z', 48 if hi else 14)
    if hi:
        cut(o, [cyl(0.0205 * math.cos(a), 0.0205 * math.sin(a), 0, 0.0055, 0.05, 'z', 20) for a in np.arange(5) * zf.TAU / 5])
    return merge([o, cyl(0, 0, 0, 0.011, 0.034, 'z', 6)])


p.part('rueda', 'rueda', 'bare', wheel, density=1.3, **HARD)


def track(hi):
    out = []
    for z in RAILS:
        sec = [(-0.024, 0.018), (0.024, 0.018), (0.024, 0.024), (0.006, 0.030), (0.006, 0.042), (0.012, 0.046), (0.012, 0.055), (-0.012, 0.055), (-0.012, 0.046), (-0.006, 0.042), (-0.006, 0.030), (-0.024, 0.024)] if hi else \
              [(-0.024, 0.018), (0.024, 0.018), (0.024, 0.024), (0.010, 0.030), (0.012, 0.055), (-0.012, 0.055), (-0.010, 0.030), (-0.024, 0.024)]
        out.append(prism([(z + a, b) for a, b in sec], -0.5, 0.5, 'x'))
        if hi:
            out += [bolt(x, 0.022, z + e * 0.034, 0.008, 'y', 1, 0.008) for x in (-0.25, 0.25) for e in SIDES]
            out += [cyl(x, 0.036, z, 0.006, 0.020, 'z', 6) for x in (-0.47, -0.44, 0.44, 0.47)]
    return merge(out)


p.part('via_carril', 'via', 'carril', track, density=0.7, **HARD)
p.part('via_traviesas', 'via', 'base', lambda hi: merge([B(x, 0.0095, -0.440, 0.090, 0.019, 0.440, w=0.003)(hi) for x in (-0.25, 0.25)]), density=0.4, **HARD)
p.part('tope', 'tope', 'aviso', lambda hi: merge([
    B(0.020, 0.095, -0.440, 0.036, 0.050, 0.380, w=0.006)(hi),
    *[bevel(prism([(0.034, 0.050), (0.150, 0.050), (0.150, 0.062), (0.050, 0.118), (0.034, 0.118)], z - 0.012, z + 0.012, 'z'), hi, 0.0015, low=False) for z in RAILS]]), density=0.7, **HARD)

p.save()
