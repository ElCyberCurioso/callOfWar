"""Primera persona: brazos con IK, fusil por piezas y acciones.  -> art/fusil_fp.blend y client/public/models/fpanim.glb

Se animan seis controles, no los huesos: el juego suma cada clip a la inercia de la mirada y al apuntado, y resuelve
los brazos con el mismo IK de dos huesos que se ve aquí.

    ctl_arma      desplazamiento y giro del arma respecto a su postura
    ctl_cargador  desplazamiento y giro del cargador respecto a su alojamiento
    ctl_mano      pesos de la mano izquierda: x = cargador, y = bolsillo, z = retén del cierre
    ctl_montar    x = peso de la mano izquierda en la palanca de montar
    ctl_palma     desplazamiento y giro de la mano izquierda respecto a donde agarra (ejes de la mano: +x palma, -y dedos)
    ctl_piezas    x = cierre (0 cerrado, 1 atrás), y = palanca de montar, z = gatillo

Cada clip es UNA acción (FPS_Idle, FPS_Reload_Empty...) con una ranura por control. Las poses y los golpes se escriben
abajo; `motion.py` les pone la masa y los convierte en curvas Bézier.
"""
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
import zf
import glbpack
import motion as M

T0 = time.time()
FPS = M.FPS
BUILD, OUT = os.path.join(zf.ROOT, 'art', 'build'), os.path.join(zf.ROOT, 'client', 'public', 'models')
zf.reset()
S = bpy.context.scene
S.render.fps = FPS

# ---------------------------------------------------------------- medidas del juego (client/src/render/viewmodel.ts, bodies.ts)
GRIP_R = ((0.026, -0.054, -0.113), (-1.2, 0.04, 0.05))
GRIP_L = ((-0.030, -0.0659, 0.2401), (-1.35, 0, 0))
MAG_HAND = ((-0.0318, -0.1853, 0.0459), (-1.2732, -2.9314, 2.7980))   # la mitad baja del cargador, desde la izquierda (magHold en bodies.ts)
RELEASE = ((-0.066, -0.092, -0.036), (-1.22, 0.10, 0.10))      # pulgar sobre el retén del cierre
MAG_PIVOT = (0, -0.058, 0.074)
MAG_BASE = (0, -0.163, 0.034)                                  # centro de la base, desde el alojamiento
HANDLE = ((-0.040, 0.040, -0.185), (-0.9, 0.35, 1.3))          # mano en la palanca de montar
EYE = (0, 0.0811, -0.353)
HIP = ((0.1508, -0.1014, 0.3589), (0.0, -0.045, 0.03))
SHOULDER = {'R': (0.2, -0.32, 0.12), 'L': (-0.12, -0.32, 0.2)}
POUCH = ((-0.17, -0.50, 0.20), (-0.35, 0.25, 0.9))
UA, FA = 0.42, 0.40


def eul(r):
    """Euler del juego (rx, ry, rz; orden YXZ, zurdo) -> Euler de Blender en orden 'YXZ'."""
    return Euler((r[0], r[2], -r[1]), 'YXZ')


def B(p):
    return Vector((-p[0], -p[2], p[1]))


def empty(name, parent=None, at=(0, 0, 0), rot=(0, 0, 0), size=0.03):
    o = bpy.data.objects.new(name, None); S.collection.objects.link(o)
    o.empty_display_size = size; o.rotation_mode = 'YXZ'
    o.parent = parent; o.location = B(at); o.rotation_euler = eul(rot)
    return o


sub = lambda a, b: tuple(x - y for x, y in zip(a, b))
ojo = empty('ojo')
postura = empty('postura', ojo, *HIP)
arma = empty('ctl_arma', postura)
arma_o = empty('origen_arma', arma, sub((0, 0, 0), EYE))
pozo = empty('alojamiento', arma_o, MAG_PIVOT)
carg = empty('ctl_cargador', pozo)
mano = empty('ctl_mano', ojo)
piez = empty('ctl_piezas', ojo)
mont = empty('ctl_montar', ojo)
pal = empty('palanca', arma_o)
anc = dict(gripR=empty('ancla_mano_R', arma_o, *GRIP_R), gripL=empty('ancla_mano_L', arma_o, *GRIP_L), mag=empty('ancla_cargador', carg, sub(MAG_HAND[0], MAG_PIVOT), MAG_HAND[1]),
           pouch=empty('ancla_bolsillo', ojo, *POUCH), release=empty('ancla_reten', arma_o, *RELEASE), handle=empty('ancla_palanca', pal, *HANDLE))


def track(ob, prop, var_ob, comp, k=1.0):
    d = ob.driver_add(*prop) if isinstance(prop, tuple) else ob.driver_add(prop)
    d.driver.type = 'SCRIPTED'
    v = d.driver.variables.new(); v.name = 'v'; v.type = 'SINGLE_PROP'
    v.targets[0].id = var_ob; v.targets[0].data_path = f'location[{comp}]'
    d.driver.expression = f'v*{k}'


# canal de juego (x, y, z) en la posición del control -> componente de Blender y signo
CH = {'x': (0, -1), 'y': (2, 1), 'z': (1, -1)}
obj_L = empty('objetivo_L', ojo); obj_R = empty('objetivo_R', ojo)
for ob, seq in ((obj_R, [('gripR', None)]), (obj_L, [('gripL', None), ('pouch', 'y'), ('mag', 'x'), ('release', 'z'), ('handle', 'm')])):
    for a, ch in seq:
        c = ob.constraints.new('COPY_TRANSFORMS'); c.target = anc[a]; c.name = a
        if ch:
            comp, sg = CH['x' if ch == 'm' else ch]
            track(c, 'influence', mont if ch == 'm' else mano, comp, sg)
palma = empty('ctl_palma', obj_L)      # la mano acaba aquí: agarre + gesto propio de la muñeca

# ---------------------------------------------------------------- acciones
P = ('x', 'y', 'z', 'rx', 'ry', 'rz')
M5 = ('x', 'y', 'z', 'rx', 'rz')
W3 = ('x', 'y', 'z')
# el arma pesa: cada eje persigue la pose con su frecuencia (Hz) y su amortiguación, y el alabeo llega el último
MASS = dict(x=(3.3, 0.62), y=(2.9, 0.55), z=(3.6, 0.62), rx=(3.1, 0.52), ry=(2.6, 0.56), rz=(2.2, 0.52))
TOL = dict(x=0.00012, y=0.00012, z=0.00012, rx=0.0007, ry=0.0007, rz=0.0007)
A = {}   # clip -> {'dur', 'cues', 'loop', 'keys': {control: {canal: [(fotograma, valor, pendiente, pendiente)]}}, 'jump'}


def table(t, rows, ch):
    """rows: (t, valores..., modo opcional). Una columna por canal."""
    out = {}
    for i, c in enumerate(ch):
        out[c] = M.path(t, [(r[0], r[1 + i], r[-1] if isinstance(r[-1], str) else '') for r in rows])
    return out


def gun(dur, rows, hits=(), rings=(), loop=False, soft=1.0, close=0.18):
    """Pose del arma. hits: (t, {canal: velocidad}); rings: (t, {canal: amplitud}, Hz, caída)."""
    t = M.grid(dur); tgt = table(t, rows, P); out = {}
    for c in P:
        hz, z = MASS[c]
        y = M.follow(t, tgt[c], hz * soft, z, [(q, h[c]) for q, h in hits if c in h], loop)
        for q, h, f, k in rings:
            if c in h:
                y = y + M.ring(t, q, h[c], f, k)
        if not loop:
            y = M.settle(t, y, dur, close)
        out[c] = (y, [q for q, h in hits if c in h] + [q for q, h, _, _ in rings if c in h])
    return out


def curves(raw, loop=False, tol=1.0):
    """{canal: serie | (serie, quiebros)} -> claves"""
    out = {}
    for c, y in raw.items():
        y, br = y if isinstance(y, tuple) else (y, ())
        if np.abs(y).max() < 1e-7:
            continue
        out[c] = M.fit(y, TOL[c] * tol, br, loop)
    return out


def weights(dur, rows, ch=W3):
    t = M.grid(dur)
    return {c: M.fit(v, 0.004, [r[0] for r in rows]) for c, v in table(t, rows, ch).items() if np.abs(v).max() > 1e-6}


def moves(dur, rows, ch):
    """Trayectoria escrita a mano (cargador, palma): sin muelle, para que los contactos sean exactos."""
    t = M.grid(dur); br = [r[0] for r in rows if isinstance(r[-1], str)]
    return curves({c: (v, br) for c, v in table(t, rows, ch).items()})


def rot(r):
    cx, sx, cy, sy, cz, sz = (f(a) for a in r for f in (math.cos, math.sin))
    return np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]) @ np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])


def unrot(m):
    return math.asin(max(-1, min(1, -m[1, 2]))), math.atan2(m[0, 2], m[2, 2]), math.atan2(m[1, 0], m[1, 1])


def palm_at(anchor, at, up, fingers):
    """Gesto de `ctl_palma` que lleva la palma izquierda al punto `at` mirando hacia `up`, con los dedos hacia `fingers`."""
    up = np.array(up, float) / np.linalg.norm(up); f = np.array(fingers, float); f -= up * f.dot(up); f /= np.linalg.norm(f)
    want = np.column_stack([up, -f, np.cross(up, -f)])
    wrist = np.array(at, float) - up * 0.030 - f * 0.062
    a = rot(anchor[1])
    return tuple(a.T @ (wrist - np.array(anchor[0], float))) + unrot(a.T @ want)


add = lambda p, q: tuple(a + b for a, b in zip(p, q))


def lin(p, q, k):
    return tuple(a + (b - a) * k for a, b in zip(p, q))


Z6 = (0,) * 6
STRIKE = palm_at((sub(MAG_HAND[0], MAG_PIVOT), MAG_HAND[1]), MAG_BASE, (0, 0.96, -0.28), (0.62, 0, 0.78))
BACK = palm_at((sub(MAG_HAND[0], MAG_PIVOT), MAG_HAND[1]), (MAG_BASE[0] - 0.008, MAG_BASE[1] - 0.062, MAG_BASE[2] + 0.014), (0.10, 0.95, -0.30), (0.55, 0, 0.83))

GRAB = palm_at(HANDLE, (-0.020, 0.040, -0.185), (0.60, -0.80, 0), (0.32, 0.40, 0.86))             # por encima del cajón, desde atrás: la ventana de expulsión queda a la vista
PRESS = palm_at(RELEASE, (-0.026, 0.004, 0.040), (1, 0.12, 0), (0, 0.86, 0.50))          # la palma aplasta el retén contra el costado izquierdo


def lower(k, wrist=0.0):
    """Baja la mano por el cargador hasta `k - 0,05` metros del agarre; `wrist` la gira."""
    k -= 0.05
    return tuple(rot(MAG_HAND[1]).T @ np.array((0, -k, 0.22 * k))) + (wrist, 0, -wrist)


# ---- FPS_Idle: ocho tumbado con la respiración (sube con el pecho, dos respiraciones distintas), temblor de la mano y un reajuste del agarre
T = 9.6
t = M.grid(T); q = t / T * M.TAU
w = 2 * q - 0.55 * np.sin(2 * q) - 0.10 * np.sin(q)            # se inspira más deprisa de lo que se espira
br = -np.cos(w) * (1 + 0.13 * np.cos(q))
lag = lambda y, s: np.interp((t - s) % T, t, y)
drift = lambda a, k: a * (0.6 * np.sin(3 * q + k) + 0.3 * np.sin(5 * q + 2.1 * k) + 0.18 * np.sin(7 * q + 0.7 * k))
trem = lambda a, k: a * (np.sin(19 * q + k) * (0.7 + 0.3 * np.sin(2 * q + k)) + 0.6 * np.sin(29 * q + 1.7 * k))
grip = M.path(t, [(0, 0, '|'), (5.90, 0, '|'), (6.16, 1), (6.42, 0.55), (6.66, 1.12), (7.05, 0, '|'), (T, 0, '|')])
feel = M.follow(t, 0.35 * grip, 2.4, 0.4, loop=True)            # el arma cede cuando la mano izquierda afloja
A['FPS_Idle'] = dict(dur=T, loop=True, cues={}, keys={
    'ctl_arma': curves(dict(x=0.0017 * np.sin(q + 0.5) + drift(0.0004, 1) - 0.0008 * feel, y=0.0030 * br + drift(0.0003, 2) - 0.0022 * feel, z=0.0011 * lag(br, 0.45) + drift(0.0002, 3),
                            rx=0.0062 * lag(br, 0.38) + drift(0.0010, 4) + trem(0.00045, 1) + 0.010 * feel, ry=0.0034 * np.sin(q - 0.3) + drift(0.0014, 5) + trem(0.00040, 2) + 0.003 * feel,
                            rz=0.0055 * lag(br, 0.72) + drift(0.0016, 6) + trem(0.0005, 3) - 0.007 * feel), loop=True, tol=0.6),
    'ctl_palma': curves(dict(x=-0.0045 * grip, y=0.0050 * lag(grip, 0.05), rx=0.035 * lag(grip, 0.09), rz=-0.045 * lag(grip, 0.06)), loop=True)})

# ---- FPS_Walk y FPS_Sprint: un ciclo son dos pasos. Fase 0 = pisa el izquierdo, 0,5 = pisa el derecho; el golpe del talón baja el arma
def gait(T, pose, sway, hitL, hitR, breaks, soft):
    t = M.grid(T); u = t / T * M.TAU; out = {}
    for c in P:
        hz, z = MASS[c]
        a, p = sway.get(c, (0, 0))
        tgt = np.full(len(t), pose[P.index(c)], float) + a * np.sin(u + p) + 0.14 * a * np.sin(2 * u + p + 0.7)
        hs = [(q + d, h[c]) for q, h in ((0.0, hitL), (T / 2, hitR)) if c in h for d in (0,)]
        y = M.follow(t, tgt, hz * soft, z, hs, True)
        y += pose[P.index(c)] - y[:-1].mean()       # los golpes tiran siempre hacia abajo: sin esto el arma se hundiría
        print(f'  marcha {T:.1f} s {c}: {np.ptp(y):.4f}')
        out[c] = (y, [q for q, _ in hs] if breaks else [])
    return curves(out, loop=True)


HL = dict(x=0.03, y=-0.260, z=-0.05, rx=0.62, ry=-0.10, rz=0.22)
HR = dict(x=-0.02, y=-0.236, z=-0.045, rx=0.56, ry=0.12, rz=-0.26)
A['FPS_Walk'] = dict(dur=0.9, loop=True, cues={}, keys={'ctl_arma': gait(0.9, Z6, dict(x=(0.0085, 0.3), y=(0.0008, 1.0), ry=(0.012, 0.0), rz=(0.017, -0.4)), HL, HR, True, 1.0)})
LOW = (0.010, 0.050, -0.020, 0.17, -0.64, 0.40)               # cruzada y baja: boca a la izquierda, culata en el hombro
big = lambda h, k: {c: v * k for c, v in h.items()}
A['FPS_Sprint'] = dict(dur=0.8, loop=True, pose=LOW, cues={}, keys={
    'ctl_arma': gait(0.8, LOW, dict(x=(0.021, 0.2), y=(0.006, 0.9), z=(0.010, 1.7), rx=(0.030, 1.3), ry=(0.075, -0.2), rz=(0.070, -0.7)), big(HL, 2.1), big(HR, 1.9), True, 1.05),
    'ctl_palma': curves(dict(rx=0.03 * np.sin(M.grid(0.8) / 0.8 * M.TAU - 1.2), rz=0.035 * np.sin(M.grid(0.8) / 0.8 * M.TAU - 0.8)), loop=True)})

# ---- FPS_ADS_In: de 0 a 0,21 s el arma va al ojo (el juego lo ajusta a lo que tarde cada arma); después se asienta
IN = 0.21
A['FPS_ADS_In'] = dict(dur=0.62, cues=dict(ready=IN), keys={'ctl_arma': curves(gun(0.62, [
    (0, *Z6, '|'), (0.09, 0.004, -0.006, -0.016, -0.050, 0.020, -0.100), (IN, 0, 0, 0, 0.004, 0, 0.006), (0.62, *Z6, '|')],
    [(IN - 0.02, dict(z=0.085, rx=-0.16, ry=0.05, rz=0.30))], [(IN, dict(rx=0.0042, rz=0.0075), 7.5, 13), (IN, dict(ry=0.0026), 6.0, 11)], soft=2.0))})

# ---- FPS_Fire: 1-2 fotogramas de golpe y una vuelta mucho más lenta. Primero la boca, luego el cierre, y el hombro lo absorbe todo
def kick(t, amp, at, rise, tau, over=0.0):
    u = t - at
    k = np.where(u <= 0, 0, np.where(u < rise, np.sin(np.clip(u / rise, 0, 1) * math.pi / 2), (1 + np.maximum(0, u - rise) / tau) * np.exp(-np.maximum(0, u - rise) / tau)))
    back = np.where(u > rise, ((u - rise) / (3.2 * tau)) ** 3 * np.exp(3 - 3 * (u - rise) / (3.2 * tau)), 0)
    return amp * (k - over * back)


T = 0.46
t = M.grid(T); f1 = 1 / FPS
fin = lambda y: M.settle(t, y, T, 0.14)
A['FPS_Fire'] = dict(dur=T, cues={}, keys={
    'ctl_arma': curves(dict(
        rx=(fin(kick(t, -0.0290, 0, 1.5 * f1, 0.058, 0.13) + M.ring(t, 4 * f1, 0.0030, 13, 20)), [0, 4 * f1]),
        z=(fin(kick(t, -0.0205, 0, 2 * f1, 0.046, 0.10) + M.ring(t, 4 * f1, 0.0016, 12, 22)), [0, 4 * f1]),
        y=(fin(kick(t, 0.0034, f1, 3 * f1, 0.060, 0.25)), [f1]), x=(fin(kick(t, 0.0011, f1, 2 * f1, 0.055, 0.4)), [f1]),
        ry=(fin(kick(t, 0.0040, f1, 2 * f1, 0.050, 0.5)), [f1]), rz=(fin(kick(t, 0.0115, f1, 3 * f1, 0.062, 0.35)), [f1])), tol=0.7),
    'ctl_palma': curves(dict(rx=(fin(kick(t, -0.030, f1, 3 * f1, 0.05, 0.3)), [f1]), y=(fin(kick(t, 0.0030, f1, 3 * f1, 0.05, 0.2)), [f1]))),
    'ctl_piezas': weights(T, [(0, 0, 0, 1, '|'), (1.5 * f1, 1, 0, 1, 'hit'), (2.2 * f1, 1, 0, 1, '|'), (4 * f1, 0, 0, 0.8, 'hit'), (7 * f1, 0, 0, 0, '|'), (T, 0, 0, 0, '|')])})

# ---- recargas. Postura: arma al centro, boca a la izquierda y ladeada, con el pozo del cargador hacia el jugador
HOLD = tuple(float(v) for v in zf.arg('hold', '-0.075,0.085,0.045,-0.230,-0.320,-0.480').split(','))


def hold(*rows):
    return [(r[0], *(a + b for a, b in zip(HOLD, r[1:7])), *r[7:]) for r in rows]


OFF = (-0.10, -0.46, -0.10, 0.45, -0.35)
# FPS_Reload_Tactical (2,2 s): agarra, suelta el retén, tira, guarda, trae otro, falla por milímetros, corrige, mete y remata con la palma
A['FPS_Reload_Tactical'] = dict(dur=2.2, cues=dict(magOut=0.42, magIn=1.50, slap=1.70), keys={
    'ctl_arma': curves(gun(2.2, [(0, *Z6, '|'), (0.09, 0.005, -0.012, -0.006, 0.040, 0.016, 0.045), *hold((0.31, 0.003, -0.016, -0.004, 0.030, 0.03, 0.03), (0.44, 0, -0.012, 0.002, 0.02, 0, -0.02), (0.70, -0.002, 0.000, 0, -0.012, 0.012, 0.02),
                                 (1.02, 0.004, 0.003, 0.004, 0.006, -0.022, -0.03), (1.30, 0, -0.002, 0, 0.004, -0.004, 0.01), (1.60, 0.001, -0.003, -0.002, 0.012, 0, -0.012), (1.80, 0.002, 0, -0.002, 0, 0.008, 0)),
                                 (2.02, -0.004, -0.010, 0.004, 0.030, -0.018, -0.030), (2.10, *Z6), (2.2, *Z6, '|')],
        [(0.42, dict(y=-0.10, rx=0.45, rz=-0.35)), (0.485, dict(y=0.17, rx=-0.85, rz=0.55, x=0.03)), (1.345, dict(y=0.055, rx=-0.32, rz=0.35, x=-0.03)), (1.50, dict(y=0.20, rx=-0.85, rz=0.45, x=0.03)), (1.70, dict(y=0.36, rx=-1.55, ry=0.25, rz=0.95, x=0.05))],
        [(1.50, dict(rx=0.004, rz=0.005), 13, 16), (1.70, dict(rx=0.007, rz=0.010, y=0.0009), 12, 13)], soft=1.25, close=0.12)),
    'ctl_cargador': moves(2.2, [(0, 0, 0, 0, 0, 0, '|'), (0.42, 0, 0, 0, 0, 0, '|'), (0.485, 0, -0.011, 0.001, 0.02, 0.012), (0.60, -0.014, -0.125, 0.004, 0.20, -0.07), (0.84, *OFF, '|'), (0.96, *OFF, '|'),
                                (1.20, -0.034, -0.170, 0.026, 0.31, -0.16), (1.345, 0.004, -0.0665, 0.010, 0.115, 0.055, '|'), (1.415, -0.0015, -0.0635, 0.0065, 0.035, -0.012), (1.445, 0, -0.058, 0.0055, 0.03, 0), (1.50, 0, -0.0055, 0, 0, 0, 'hit'), (1.66, 0, -0.0055, 0, 0, 0, '|'), (1.70, 0, 0, 0, 0, 0, 'hit'), (2.2, 0, 0, 0, 0, 0, '|')], M5),
    'ctl_mano': weights(2.2, [(0, 0, 0, 0, '|'), (0.05, 0, 0, 0, '|'), (0.33, 1, 0, 0, '|'), (1.80, 1, 0, 0, '|'), (2.10, 0, 0, 0, '|'), (2.2, 0, 0, 0, '|')]),
    # la palma: se abre camino del cargador, la muñeca llega tarde; al final se separa y golpea la base
    'ctl_palma': moves(2.2, [(0, *Z6, '|'), (0.16, -0.020, 0.012, 0.004, 0.10, 0.08, -0.20), (0.27, -0.022, 0.006, 0, -0.06, 0.05, -0.12), (0.35, 0, 0, 0, 0.03, -0.01, 0.03), (0.42, *Z6), (0.62, 0, 0.002, 0, -0.05, 0, 0.06), (0.90, *lower(0.055), '|'), (1.18, *lower(0.055, 0.05)), (1.36, *lower(0.052, -0.03)), (1.52, *lower(0.050), '|'),
                             (1.585, *lin(lower(0.050), BACK, 0.55)), (1.64, *BACK, '|'), (1.70, *STRIKE, 'hit'), (1.745, *lin(STRIKE, BACK, 0.10), '|'), (1.93, -0.030, 0.016, 0.004, 0.12, 0.10, -0.22), (2.05, -0.008, 0.004, 0, -0.05, 0.02, -0.03), (2.12, 0, 0, 0, 0.012, 0, 0.008), (2.2, *Z6, '|')], P)})

# FPS_Reload_Empty (2,8 s): giro de muñeca, el cargador cae por su peso, otro nuevo, palmada y manotazo al retén del cierre
f0, G9 = 0.42, 9.81
t = M.grid(2.8)
land = 44                                                       # fotograma en que el caído, ya fuera de cuadro, pasa a ser el nuevo
new = table(t, [(0, *OFF, '|'), (0.98, *OFF, '|'), (1.24, -0.036, -0.176, 0.026, 0.32, -0.17), (1.40, 0.0045, -0.0665, 0.011, 0.12, 0.06, '|'), (1.475, -0.002, -0.0635, 0.0065, 0.035, -0.014), (1.505, 0, -0.058, 0.0055, 0.03, 0), (1.565, 0, -0.0055, 0, 0, 0, 'hit'), (1.73, 0, -0.0055, 0, 0, 0, '|'), (1.77, 0, 0, 0, 0, 0, 'hit'), (2.8, 0, 0, 0, 0, 0, '|')], M5)
u = np.maximum(0, t - f0)
drop = dict(x=-0.10 * u, y=-0.5 * G9 * 0.95 * u * u, z=0.10 * u, rx=1.1 * u, rz=-0.9 * u)
mag = {}
for c in M5:
    n = land * M.SUB
    one = M.fit(drop[c][:n + 1], TOL[c], [f0])
    two = [(k + land + 1, *r) for k, *r in M.fit(new[c][(land + 1) * M.SUB:], TOL[c], [q - (land + 1) / FPS for q in (0.98, 1.40, 1.565, 1.73, 1.77)])]
    mag[c] = one + two
A['FPS_Reload_Empty'] = dict(dur=2.8, cues=dict(magOut=0.40, magIn=1.565, slap=1.77, bolt=2.20), jump=land, keys={
    'ctl_arma': curves(gun(2.8, [(0, *Z6, '|'), (0.09, 0.005, -0.013, -0.006, 0.045, 0.018, 0.050), *hold((0.31, 0.008, -0.012, -0.004, 0.06, 0.06, 0.15), (0.41, -0.006, 0.008, 0, -0.045, -0.055, -0.14), (0.62, 0, -0.004, 0.002, 0.014, 0.01, 0.02), (1.08, 0.004, 0.002, 0.004, 0.004, -0.022, -0.03),
                                 (1.36, 0, -0.002, 0, 0.004, -0.004, 0.01), (1.66, 0.001, -0.003, -0.002, 0.012, 0, -0.012), (1.92, 0, 0.001, 0, 0, 0.012, 0.02), (2.12, -0.006, 0.002, 0.002, -0.01, -0.012, -0.03), (2.34, 0.002, 0, -0.002, 0.004, 0.02, 0.05)), (2.60, -0.004, -0.010, 0.004, 0.030, -0.018, -0.030), (2.69, *Z6), (2.8, *Z6, '|')],
        [(1.40, dict(y=0.055, rx=-0.32, rz=0.35, x=-0.03)), (1.565, dict(y=0.20, rx=-0.85, rz=0.45, x=0.03)), (1.77, dict(y=0.40, rx=-1.7, ry=0.25, rz=1.05, x=0.05)), (2.20, dict(x=0.26, y=-0.06, ry=1.10, rz=1.25)), (2.235, dict(z=0.30, rx=1.75, y=-0.08))],
        [(1.565, dict(rx=0.004, rz=0.005), 13, 16), (1.77, dict(rx=0.008, rz=0.011, y=0.0010), 12, 13), (2.235, dict(rx=0.017, y=0.0018, z=0.0022), 12.5, 10), (2.235, dict(rz=0.016, ry=0.009, x=0.0012), 10.5, 9)], soft=1.25, close=0.12)),
    'ctl_cargador': mag,
    'ctl_mano': weights(2.8, [(0, 0, 0, 0, '|'), (0.12, 0, 0, 0, '|'), (0.56, 0, 1, 0, '|'), (0.80, 0, 1, 0, '|'), (0.94, 1, 1, 0), (1.08, 1, 0, 0, '|'), (1.86, 1, 0, 0, '|'), (2.12, 0, 0, 1, '|'), (2.31, 0, 0, 1, '|'), (2.66, 0, 0, 0, '|'), (2.8, 0, 0, 0, '|')]),
    'ctl_palma': moves(2.8, [(0, *Z6, '|'), (0.20, -0.018, 0.010, 0.004, 0.12, 0.08, -0.22), (0.44, -0.006, 0, 0, -0.10, 0.04, 0.10), (0.62, *Z6), (0.98, *lower(0.055), '|'), (1.22, *lower(0.055, 0.05)), (1.41, *lower(0.052, -0.03)), (1.585, *lower(0.050), '|'),
                             (1.65, *lin(lower(0.050), BACK, 0.55)), (1.71, *BACK, '|'), (1.77, *STRIKE, 'hit'), (1.815, *lin(STRIKE, BACK, 0.10), '|'), (1.98, *add(PRESS, (-0.050, -0.012, 0, 0.10, 0.06, -0.12))), (2.13, *add(PRESS, (-0.058, 0.004, 0, -0.10, 0.05, -0.10)), '|'), (2.20, *PRESS, 'hit'), (2.26, *add(PRESS, (0.001, 0, 0, 0.02, 0, 0.02))),
                             (2.46, *add(lin(PRESS, Z6, 0.55), (-0.028, 0.006, 0.004, 0.06, 0.04, -0.10))), (2.60, -0.007, 0.003, 0, -0.05, 0.02, -0.03), (2.69, 0, 0, 0, 0.012, 0, 0.008), (2.8, *Z6, '|')], P),
    'ctl_piezas': weights(2.8, [(0, 1, 0, 0, '|'), (2.20, 1, 0, 0, '|'), (2.235, 0, 0, 0, 'hit'), (2.262, 0.055, 0, 0, '|'), (2.30, 0, 0, 0, '|'), (2.8, 0, 0, 0, '|')])})

# ---- FPS_Inspect (4,4 s): un costado, gira la muñeca, el otro, y la tumba para tirar de la palanca para mirar la recámara
LEFT = (-0.170, 0.060, 0.120, -0.16, 0.60, -0.50)
RIGHT = (-0.050, 0.050, 0.060, -0.14, -0.56, 0.50)
PORT = (-0.215, 0.050, 0.140, -0.12, 0.86, 0.32)            # la ventana de expulsión, de cara al ojo
A['FPS_Inspect'] = dict(dur=4.4, cues=dict(pull=2.62, bolt=3.28), keys={
    'ctl_arma': curves(gun(4.4, [(0, *Z6, '|'), (0.12, 0.006, -0.014, -0.006, 0.05, 0.02, 0.06), (0.62, *RIGHT), (0.98, *add(RIGHT, (0.006, 0.004, 0, 0.03, -0.10, -0.10))), (1.42, *add(RIGHT, (-0.008, 0.008, 0.004, -0.05, 0.10, 0.12))),
                                 (1.60, *add(RIGHT, (-0.006, 0.004, 0, -0.02, 0.14, 0.05))), (2.14, *PORT), (2.40, *add(PORT, (0.004, 0.002, 0.004, 0, -0.04, -0.05))), (2.70, *add(PORT, (0.006, -0.004, -0.008, 0.03, 0.03, 0.02))), (2.95, *add(PORT, (0.002, 0.010, -0.012, 0.04, 0.05, 0.10))),
                                 (3.24, *add(PORT, (0.002, 0.008, -0.010, 0.02, 0.04, 0.07))), (3.52, *add(PORT, (0.004, 0, 0, 0, -0.03, 0))), (3.98, -0.006, -0.012, 0.004, 0.035, -0.03, -0.045), (4.16, *Z6), (4.4, *Z6, '|')],
        [(2.62, dict(z=-0.07, rx=0.22, rz=-0.15)), (3.28, dict(z=0.24, rx=0.75, rz=0.45, x=0.04))], [(3.31, dict(rx=0.009, rz=0.009, z=0.0014), 12, 12)], soft=0.95, close=0.2)),
    'ctl_montar': weights(4.4, [(0, 0, '|'), (2.10, 0, '|'), (2.50, 1, '|'), (3.31, 1, '|'), (3.78, 0, '|'), (4.4, 0, '|')], ('x',)),
    'ctl_palma': moves(4.4, [(0, *Z6, '|'), (0.70, *Z6), (1.10, -0.004, 0.004, 0, 0.04, 0, -0.05), (1.60, *Z6), (2.10, *Z6, '|'), (2.30, *add(lin(Z6, GRAB, 0.45), (-0.030, 0.010, 0, 0.10, 0, -0.14))), (2.46, *add(GRAB, (-0.012, 0, 0, -0.06, 0, -0.05))), (2.54, *GRAB), (2.95, *add(GRAB, (0, 0, 0, -0.05, 0, 0.04))), (3.28, *GRAB, '|'),
                             (3.40, *add(GRAB, (-0.016, 0.018, 0, 0.12, 0, -0.10))), (3.62, -0.024, 0.012, 0.004, 0.08, 0.08, -0.20), (3.76, -0.005, 0.003, 0, -0.05, 0.02, -0.03), (3.88, 0, 0, 0, 0.012, 0, 0.008), (4.05, *Z6), (4.4, *Z6, '|')], P),
    'ctl_piezas': weights(4.4, [(0, 0, 0, 0, '|'), (2.60, 0, 0, 0, '|'), (2.66, 0.05, 0.05, 0), (2.90, 0.66, 0.66, 0), (3.02, 0.60, 0.60, 0, '|'), (3.14, 0.64, 0.64, 0, '|'), (3.28, 0.62, 0.62, 0, '|'), (3.315, 0, 0, 0, 'hit'), (3.345, 0.05, 0.03, 0, '|'), (3.39, 0, 0, 0, '|'), (4.4, 0, 0, 0, '|')])})

SHOW = (0.030, 0.040, 0.030, -0.08, -0.06, -0.06)          # más alto y más vuelto que al recargar: se mira el cargador
# ---- FPS_Inspect_MagCheck (4,4 s): saca el cargador lo justo para ver el cartucho, lo devuelve con una palmada y repasa el costado derecho
PEEK = (-0.034, -0.135, -0.012, 0.26, -0.34)
A['FPS_Inspect_MagCheck'] = dict(dur=4.4, cues=dict(magOut=0.80, magIn=2.10, slap=2.36), keys={
    'ctl_arma': curves(gun(4.4, [(0, *Z6, '|'), (0.12, 0.005, -0.013, -0.006, 0.045, 0.018, 0.050), *hold((0.52, 0.004, -0.006, 0, 0.03, 0.02, 0.02), (0.80, 0, -0.008, 0, 0.02, 0, -0.02), (1.14, *add(SHOW, (0.012, 0.010, 0.006, -0.03, 0.05, 0.10))), (1.62, *add(SHOW, (0.010, 0.014, 0.004, -0.05, 0.03, 0.14))), (1.92, 0.002, 0, 0, 0, 0, 0.01), (2.24, 0.001, -0.004, -0.002, 0.014, 0, -0.014), (2.50, 0.002, 0, 0, 0, 0.01, 0)),
                                 (3.02, *add(RIGHT, (0.010, -0.006, 0.010, 0.02, 0.08, -0.06))), (3.40, *add(RIGHT, (0.004, 0.004, 0.006, -0.02, 0.02, 0.06))), (3.66, *add(RIGHT, (0.010, 0, 0.008, 0, 0.08, -0.04))), (4.06, -0.006, -0.010, 0.004, 0.032, -0.025, -0.040), (4.20, *Z6), (4.4, *Z6, '|')],
        [(0.80, dict(y=-0.09, rx=0.40, rz=-0.30)), (0.87, dict(y=0.13, rx=-0.65, rz=0.40)), (1.98, dict(y=0.05, rx=-0.28, rz=0.28, x=-0.03)), (2.10, dict(y=0.19, rx=-0.80, rz=0.45)), (2.36, dict(y=0.38, rx=-1.6, ry=0.25, rz=1.0, x=0.05))],
        [(2.10, dict(rx=0.004, rz=0.005), 13, 16), (2.36, dict(rx=0.008, rz=0.011, y=0.0010), 12, 13)], close=0.2)),
    'ctl_cargador': moves(4.4, [(0, 0, 0, 0, 0, 0, '|'), (0.80, 0, 0, 0, 0, 0, '|'), (0.87, 0, -0.010, 0.001, 0.02, 0.01), (1.02, -0.004, -0.078, 0.008, 0.10, -0.04), (1.22, *PEEK), (1.44, *add(PEEK, (0.003, 0.004, 0, 0.09, 0.07)), '|'), (1.66, *add(PEEK, (-0.002, 0.001, 0, -0.03, -0.05)), '|'),
                                (1.98, 0.004, -0.0665, 0.010, 0.10, 0.05, '|'), (2.035, -0.001, -0.0630, 0.0065, 0.035, -0.01), (2.10, 0, -0.0055, 0, 0, 0, 'hit'), (2.32, 0, -0.0055, 0, 0, 0, '|'), (2.36, 0, 0, 0, 0, 0, 'hit'), (4.4, 0, 0, 0, 0, 0, '|')], M5),
    'ctl_mano': weights(4.4, [(0, 0, 0, 0, '|'), (0.16, 0, 0, 0, '|'), (0.62, 1, 0, 0, '|'), (2.46, 1, 0, 0, '|'), (2.86, 0, 0, 0, '|'), (4.4, 0, 0, 0, '|')]),
    'ctl_palma': moves(4.4, [(0, *Z6, '|'), (0.32, -0.020, 0.012, 0.004, 0.10, 0.08, -0.20), (0.52, *add(lower(0.05), (-0.014, 0.004, 0, -0.06, 0.03, -0.08))), (0.66, *lower(0.070, 0.02)), (0.80, *lower(0.070), '|'), (1.10, *lower(0.070, -0.04)), (1.80, *lower(0.068, 0.03)), (2.12, *lower(0.060), '|'), (2.21, *lin(lower(0.060), BACK, 0.55)), (2.29, *BACK, '|'), (2.36, *STRIKE, 'hit'), (2.41, *lin(STRIKE, BACK, 0.10), '|'),
                             (2.64, -0.030, 0.016, 0.004, 0.12, 0.10, -0.22), (2.80, -0.008, 0.004, 0, -0.05, 0.02, -0.03), (2.92, 0, 0, 0, 0.012, 0, 0.008), (3.10, *Z6), (4.4, *Z6, '|')], P)})

PROP = {'x': ('location', 0, -1), 'y': ('location', 2, 1), 'z': ('location', 1, -1), 'rx': ('rotation_euler', 0, 1), 'ry': ('rotation_euler', 2, -1), 'rz': ('rotation_euler', 1, 1)}
CTL = {o.name: o for o in (arma, carg, mano, mont, palma, piez)}


CHANS = dict(ctl_arma=P, ctl_cargador=M5, ctl_mano=W3, ctl_montar=('x',), ctl_palma=P, ctl_piezas=W3)


def write(clip, d):
    """Una acción por clip, con una ranura por control."""
    act = bpy.data.actions.new(clip); act.use_fake_user = True
    st = act.layers.new('Base').strips.new(type='KEYFRAME')
    n = int(round(d['dur'] * FPS))
    for cn, ob in CTL.items():
        ob.animation_data_create()
        slot = act.slots.new('OBJECT', cn)
        bag = st.channelbag(slot, ensure=True)
        # todos los canales llevan claves: uno suelto se quedaría con el valor del clip anterior
        still = [(0, 0.0, 0.0, 0.0), (n, 0.0, 0.0, 0.0)]
        for c, ks in ({k: still for k in CHANS[cn]} | d['keys'].get(cn, {})).items():
            prop, ix, sg = PROP[c]
            fc = bag.fcurves.new(prop, index=ix)
            M.write(fc, ks, sg)
            if cn == 'ctl_cargador' and 'jump' in d:      # único salto: ocurre fuera de cuadro
                for k in fc.keyframe_points:
                    if round(k.co.x) == d['jump']:
                        k.interpolation = 'CONSTANT'
            if d.get('loop'):
                fc.modifiers.new('CYCLES')
        tr = ob.animation_data.nla_tracks.new(); tr.name = clip
        q = tr.strips.new(clip, 0, act); q.name = clip; q.action_slot = slot; q.action_frame_start = 0; q.action_frame_end = n
        tr.mute = True
    act.use_frame_range = True; act.frame_start, act.frame_end = 0, n; act.use_cyclic = bool(d.get('loop'))


for name, d in A.items():
    write(name, d)
for ob in CTL.values():
    ob.animation_data.action = None
    ob.location = (0, 0, 0); ob.rotation_euler = (0, 0, 0)
for n, r in M.audit(bpy.data.actions).items():
    print('CURVAS', n, r, flush=True)

# ---------------------------------------------------------------- GLB: solo los controles
raw = os.path.join(BUILD, 'fpanim_raw.glb')
bpy.ops.object.select_all(action='DESELECT')
padres = {ob: ob.parent for ob in CTL.values()}
for ob in CTL.values():
    ob.parent = None     # el exportador sumaría la transformación de los padres que no van en el archivo
    ob.select_set(True)
    for tr in ob.animation_data.nla_tracks:
        tr.mute = False
bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', use_selection=True, export_yup=True, export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_optimize_animation_size=False,
                          export_anim_slide_to_zero=True, export_frame_range=False, export_materials='NONE', export_cameras=False, export_lights=False)
for ob in CTL.values():
    ob.parent = padres[ob]
    for tr in ob.animation_data.nla_tracks:
        tr.mute = True
info = glbpack.pack(raw, os.path.join(OUT, 'fpanim.glb'), None, 1, tuple(CTL), extras=dict(clips={n: dict(dur=d['dur'], cues=d['cues'], **({'pose': d['pose']} if 'pose' in d else {})) for n, d in A.items()}))
print('EXPORTADO', info, f'{time.time()-T0:.0f} s', flush=True)

# ---------------------------------------------------------------- escena: fusil por piezas y brazos con esqueleto
with bpy.data.libraries.load(os.path.join(BUILD, 'rifle_baked.blend')) as (a, b):
    b.objects = [n for n in a.objects if n.endswith('.low')]
hide = {'miras', 'cubiertas'}
fus = zf.collection('Fusil')
trav = empty('cierre', arma_o); gat = empty('gatillo', arma_o, (0, -0.036, 0.004)); 
track(trav, ('location', 1), piez, 0, -0.058); track(pal, ('location', 1), piez, 2, 0.060); track(gat, ('rotation_euler', 0), piez, 1, -0.24)
par = {'cargador': (carg, MAG_PIVOT), 'base_plus': (carg, MAG_PIVOT), 'cerrojo': (trav, (0, 0, 0)), 'palanca': (pal, (0, 0, 0)), 'gatillo': (gat, (0, -0.036, 0.004))}
for o in b.objects:
    if o['group'] in hide:
        bpy.data.objects.remove(o); continue
    fus.objects.link(o)
    p, piv = par.get(o['group'], (arma_o, (0, 0, 0)))
    o.parent = p; o.matrix_parent_inverse = Matrix.Identity(4); o.location = -B(piv); o.hide_render = False

with bpy.data.libraries.load(os.path.join(BUILD, 'arms_baked.blend')) as (a, b):
    b.objects = [n for n in a.objects if n.endswith('.low')]
bra = zf.collection('Brazos')
ad = bpy.data.armatures.new('Brazos_rig'); rig = bpy.data.objects.new('Brazos_rig', ad); bra.objects.link(rig)
rig.parent = ojo
zf.activate(rig); bpy.ops.object.mode_set(mode='EDIT')
for s, k in (('R', 1), ('L', -1)):
    sx, sy, sz = 0.40 * k, 0.0, 0.0
    prev = None
    for nme, y0, y1, dz in ((f'upperArm{s}', 0, -UA, 0.0), (f'foreArm{s}', -UA, -UA - FA, 0.0), (f'hand{s}', -UA - FA, -UA - FA - 0.09, 0.0)):
        eb = ad.edit_bones.new(nme)
        eb.head = B((sx, y0, -0.004 if nme.startswith('fore') else 0)); eb.tail = B((sx, y1, -0.004 if nme.startswith('upper') else 0))
        eb.align_roll(B((0, 0, 1))); eb.parent = prev
        prev = eb
bpy.ops.object.mode_set(mode='OBJECT')
for o in b.objects:
    bra.objects.link(o); o.hide_render = False
    p = zf.coords(o); hand = o['group'] == 'mano'
    y = p[:, 1]
    far = zf.smoothstep(-UA - FA + 0.03, -UA - FA - 0.012, y) if hand else zf.smoothstep(-UA + 0.065, -UA - 0.065, y)
    for s, k in (('R', 1), ('L', -1)):
        m = (p[:, 0] * k > 0).astype(float)
        if m.any():
            a0, a1 = (f'foreArm{s}', f'hand{s}') if hand else (f'upperArm{s}', f'foreArm{s}')
            zf.vgroup(o, a0, (1 - far) * m); zf.vgroup(o, a1, far * m)
    o.parent = rig; m = o.modifiers.new('Armature', 'ARMATURE'); m.object = rig
zf.activate(rig); bpy.ops.object.mode_set(mode='POSE')
for s, k in (('R', 1), ('L', -1)):
    # los hombros van donde los pone el juego; la malla está separada 0,40 m en la pose de enlace
    pb = rig.pose.bones[f'upperArm{s}']
    loc = pb.constraints.new('COPY_LOCATION'); loc.target = empty(f'hombro_{s}', ojo, SHOULDER[s])
    pole = empty(f'codo_{s}', ojo, tuple(np.array(SHOULDER[s]) + np.array((0.7 * k, -1.0, -0.15)) * 0.8))
    ik = rig.pose.bones[f'foreArm{s}'].constraints.new('IK')
    ik.target = obj_R if s == 'R' else palma; ik.pole_target = pole; ik.chain_count = 2; ik.use_stretch = False; ik.iterations = 200
    ik.pole_angle = -math.pi / 2
    # la muñeca copia el ancla: el marco del hueso difiere del ancla en un giro fijo
    h = rig.pose.bones[f'hand{s}']
    al = empty(f'muneca_{s}', obj_R if s == 'R' else palma)
    al.rotation_mode = 'QUATERNION'; al.rotation_quaternion = h.bone.matrix_local.to_quaternion()
    cr = h.constraints.new('COPY_ROTATION'); cr.target = al
bpy.ops.object.mode_set(mode='OBJECT')

cam = bpy.data.objects.new('camara_fp', bpy.data.cameras.new('camara_fp')); S.collection.objects.link(cam)
cam.parent = ojo; cam.rotation_euler = (math.pi / 2, 0, math.pi); cam.data.angle = math.radians(68); cam.data.clip_start = 0.01; S.camera = cam
# las acciones, una detrás de otra en la línea de tiempo
t = 0
for name, d in A.items():
    nf = int(round(d['dur'] * FPS))
    for ob in CTL.values():
        for tr in ob.animation_data.nla_tracks:
            if tr.name == name:
                st = tr.strips[0]; st.frame_start = t; st.frame_end = t + nf; st.extrapolation = 'NOTHING'; tr.mute = False
    S.timeline_markers.new(name, frame=t)
    for c, q in d['cues'].items():
        S.timeline_markers.new(c, frame=t + int(q * FPS))
    d['at'] = t; t += nf + 12
S.frame_start, S.frame_end = 0, t
zf.save(os.path.join(zf.ROOT, 'art', 'fusil_fp.blend'))
if zf.arg('png'):
    zf.studio((0, 0, 0), 2.0); S.camera = cam
    w = S.world; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.5, 0.55, 0.62, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    S.render.resolution_x, S.render.resolution_y = 640, 360; S.cycles.samples = 12
    name = zf.arg('clip', 'FPS_Reload_Empty')
    for i, q in enumerate(zf.arg('t', '0,0.44,0.6,1.36,1.6,1.75,2.17,2.5').split(',')):
        S.frame_set(int(A[name]['at'] + float(q) * FPS)); zf.render(zf.arg('png') + f'{i}.png')
print(f'FIN {time.time()-T0:.0f} s')
