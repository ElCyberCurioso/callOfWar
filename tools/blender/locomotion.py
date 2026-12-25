"""Ciclos de locomoción. El pie describe una recta a velocidad constante mientras apoya: no patina a ninguna velocidad.

Fase 0 = el pie izquierdo toca el suelo (igual que `phase` en client/src/render/avatar.ts).
"""
import math

import numpy as np
import rig as R
import zf
from skeleton import J

S = zf.smoothstep
TAU = math.tau
ANKLE = float(R.P['footR'][1])      # altura del tobillo
HEEL, BALL = -0.062, 0.112           # apoyo del talón y del metatarso respecto al tobillo

# zancada (m, dos pasos), velocidad de referencia, apoyo, altura del pie en el vuelo...
CLIPS = {
    'andar':   dict(L=1.25, v=1.7, duty=0.60, lift=0.075, strike=0.30, toe=0.85, c=-0.03, w=0.085, drop=0.030, bob=0.020, bobp=0.12, sway=0.022, yaw=0.13, roll=0.055, lean=0.03, chest=0.10, kneeout=0.02, tuck=0.0),
    'correr':  dict(L=2.60, v=4.7, duty=0.29, lift=0.30, strike=0.10, toe=0.95, c=-0.10, w=0.060, drop=0.055, bob=0.034, bobp=0.145, sway=0.012, yaw=0.20, roll=0.075, lean=0.21, chest=0.15, kneeout=0.03, tuck=0.10),
    'esprintar': dict(L=3.30, v=6.8, duty=0.235, lift=0.42, strike=-0.02, toe=1.05, c=-0.11, w=0.050, drop=0.070, bob=0.040, bobp=0.118, sway=0.008, yaw=0.27, roll=0.085, lean=0.36, chest=0.22, kneeout=0.03, tuck=0.20),
    'agachado': dict(L=1.00, v=2.4, duty=0.62, lift=0.075, strike=0.14, toe=0.75, c=-0.02, w=0.120, drop=0.455, bob=0.012, bobp=0.12, sway=0.026, yaw=0.12, roll=0.045, lean=0.46, chest=0.10, kneeout=0.10, tuck=0.0, pz=-0.10),
}


def foot(u, c):
    """(altura, avance, cabeceo) del tobillo para la fase u del propio pie. Cabeceo > 0: talón arriba."""
    u %= 1.0
    T = c['duty'] * c['L']

    def stance(s):
        z = c['c'] + T * (0.5 - s)
        up = -c['strike'] * (1 - S(0, 0.16, s)) + c['toe'] * S(0.52, 1.06, s) ** 1.5
        q = HEEL if up < 0 else BALL
        # pivote en el suelo: talón al llegar, metatarso al despegar
        # tobillo = pivote + giro(cabeceo) * (tobillo - pivote)
        dy, dz = ANKLE, -q
        if up >= 0:
            yy, zz = dy * math.cos(up) + (-dz) * math.sin(up), dy * math.sin(up) + dz * math.cos(up)
        else:
            a = -up
            yy, zz = dy * math.cos(a) + dz * math.sin(a), -dy * math.sin(a) + dz * math.cos(a)
        return yy, z + q + zz, up

    if u <= c['duty']:
        return stance(u / c['duty'])
    w = (u - c['duty']) / (1 - c['duty'])
    y0, z0, p0 = stance(1.0)
    y1, z1, p1 = stance(0.0)
    vz = -c['L'] * (1 - c['duty'])          # misma velocidad que el suelo al entrar y salir
    k = 0.36 if c['duty'] < 0.5 else 0.55
    h00, h10, h01, h11 = 2 * w ** 3 - 3 * w * w + 1, w ** 3 - 2 * w * w + w, -2 * w ** 3 + 3 * w * w, w ** 3 - w * w
    z = h00 * z0 + h10 * vz * k + h01 * z1 + h11 * vz * k
    y = y0 + (y1 - y0) * S(0, 1, w) + c['lift'] * math.sin(math.pi * w ** (0.66 if c['duty'] < 0.5 else 0.78)) ** 1.35
    p = p0 * (1 - S(0.05, 0.62, w)) + c['tuck'] * math.sin(math.pi * min(1, w * 1.5)) + p1 * S(0.55, 1.0, w)
    return y, z, p


def body(u, c):
    """Pelvis y tronco: (dx, dy, dz) y giros. El tronco va retrasado respecto a la cadera."""
    a = TAU * u
    run = c['duty'] < 0.5
    dy = -c['drop'] - c['bob'] * math.cos(2 * (a - TAU * c['bobp'])) if run else -c['drop'] - c['bob'] * math.cos(2 * a - 0.55)
    lag = 0.075
    b = a - TAU * lag
    # pie izquierdo apoyado en la primera mitad: el peso va hacia -X
    sway = -c['sway'] * math.sin(a + 0.25)
    dz = c.get('pz', 0) + 0.012 * math.sin(2 * a + 0.6)
    yaw = c['yaw'] * math.cos(a)            # la cadera adelanta con la pierna que llega
    roll = -c['roll'] * math.sin(a + 0.45)     # cae el lado de la pierna en vuelo
    ch = c['chest']
    return dict(
        pelvis=(sway, dy, dz), pelvis_r=(c['lean'] * 0.45 + 0.015 * math.cos(2 * a), yaw, roll),
        spine=(c['lean'] * 0.30 + 0.012 * math.cos(2 * b), -yaw * 0.55, -roll * 0.55),
        chest=(c['lean'] * 0.25 + 0.020 * math.cos(2 * b - 0.5), -(ch * math.cos(b) + yaw * 0.30), -roll * 0.50 - 0.35 * c['roll'] * math.sin(b)),
        neck=(-c['lean'] * 0.45 - 0.010 * math.cos(2 * b - 0.8), (ch * math.cos(b) - yaw * 0.15) * 0.45, 0.10 * roll),
        head=(-c['lean'] * 0.55 - 0.014 * math.cos(2 * b - 1.3), (ch * math.cos(b) - yaw * 0.15) * 0.50, 0.10 * roll + 0.012 * math.sin(b - 0.6)),
        pack=(0.028 * math.cos(2 * b - 1.6) * (1.6 if run else 0.7), 0.0, 0.022 * math.sin(b - 0.7)),
        pouch=(0.085 * math.cos(2 * b - 1.2) * (1.5 if run else 0.6), 0.0, 0.070 * math.sin(b - 0.9)),
        arma=(0.006 * math.sin(b), -0.010 * math.cos(2 * b - 0.9) * (1.5 if run else 0.7), 0.0),
    )


HOLD = dict(gripR=np.array([0.0, -0.062, -0.030]), gripL=np.array([-0.012, -0.040, 0.315]), butt=np.array([0, -0.03, -0.285]))


def hold(name):
    """Arma en posición baja preparada (y cruzada al esprintar): giro y desplazamiento respecto al hombro."""
    if name == 'esprintar':
        return (0.62, -0.75, 0.45), (-0.09, -0.08, 0.10)
    if name == 'agachado':
        return (0.12, -0.10, 0.05), (-0.02, -0.03, 0.02)
    return (0.42, -0.30, 0.12), (-0.03, -0.06, 0.05)


def key_arms(pb, f, name, extra=(0, 0, 0)):
    r, d = hold(name)
    R.key_loc(pb['ctrl_arma'], f, np.array(d) + extra)
    R.key_rot(pb['ctrl_arma'], f, *r)


def set_hands(pb, f):
    """Manos fijas en la empuñadura y el guardamanos, en el espacio del arma."""
    for s in 'RL':   # flexión previa: una cadena recta no sabe hacia dónde doblar
        R.key_rot(pb['shin' + s], f, 0.6)
        R.key_rot(pb['foreArm' + s], f, -0.6)
    pocket = np.array([0.10, 1.39, 0.09])
    for s in 'RL':
        at = pocket - HOLD['butt'] + HOLD['grip' + s]
        R.key_loc(pb['ctrl_mano' + s], f, at - R.P['hand' + s])
    from skeleton import ARM_A
    # palma hacia la empuñadura; dedos al frente y abajo
    R.key_rot(pb['ctrl_manoR'], f, -1.10, 0.10, -0.15 - ARM_A)
    R.key_rot(pb['ctrl_manoL'], f, -1.35, -0.20, 0.95 + ARM_A)


def build(arm, name):
    import bpy
    pb = arm.pose.bones
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create(); arm.animation_data.action = act
    c = CLIPS[name]
    n = max(16, int(round(c['L'] / c['v'] * 60)))
    n += n % 2
    keys = np.linspace(0, n, 17)
    for f in keys:
        u = f / n
        b = body(u, c)
        R.key_loc(pb['pelvis'], f, b['pelvis'])
        for q in ('pelvis_r', 'spine', 'chest', 'neck', 'head', 'pack', 'pouch'):
            R.key_rot(pb[q.split('_')[0]], f, *b[q])
        key_arms(pb, f, name, b['arma'])
    for k, s in ((1, 'R'), (-1, 'L')):
        off = 0.0 if s == 'L' else 0.5
        fr = sorted({round(((x + off) % 1.0) * n, 3) for x in [*np.linspace(0, c['duty'], 9), *np.linspace(c['duty'], 1, 9)]} | {0, n})
        for f in fr:
            y, z, p = foot(f / n - off, c)
            R.key_loc(pb['ctrl_pie' + s], f, (c['w'] * k - R.P['foot' + s][0], y - ANKLE, z))
            R.key_rot(pb['ctrl_pie' + s], f, p, 0.09 * k, 0)
            R.key_loc(pb['ctrl_rodilla' + s], f, (c['kneeout'] * k * 3, 0, 0))
    set_hands(pb, 0)
    _finish(act, n)
    return act, n


def idle(arm, name='reposo'):
    """Reposo: respiración, cambio de peso y mirada; 6 s."""
    import bpy
    pb = arm.pose.bones
    act = bpy.data.actions.new(name); act.use_fake_user = True
    arm.animation_data_create(); arm.animation_data.action = act
    n = 360
    low = name == 'cuclillas'
    lean = 0.46 if low else 0.0
    for i in range(13):
        f = n * i / 12
        t = i / 12 * TAU
        br = math.sin(2 * t - 0.4)
        w = math.sin(t)
        R.key_loc(pb['pelvis'], f, ((0.008 if low else 0.018) * w, (-0.475 if low else -0.022) + 0.0015 * br - 0.004 * w * w, -0.10 if low else 0))
        R.key_rot(pb['pelvis'], f, 0.02 + lean * 0.45, 0.05 + 0.02 * w, -0.022 * w)
        R.key_rot(pb['spine'], f, 0.02 + lean * 0.30 + 0.008 * br, -0.02 * w, 0.014 * w)
        R.key_rot(pb['chest'], f, lean * 0.25 - 0.016 * br, -0.04, 0.010 * math.sin(t - 0.5))
        R.key_rot(pb['neck'], f, -lean * 0.45 + 0.008 * br, 0.05 * math.sin(t - 0.9), 0)
        R.key_rot(pb['head'], f, -lean * 0.55 + 0.010 * math.sin(2 * t - 1.2), 0.10 * math.sin(t - 1.2) + 0.03 * math.sin(3 * t), 0.012 * w)
        R.key_rot(pb['pack'], f, 0.006 * br, 0, 0.004 * w); R.key_rot(pb['pouch'], f, 0, 0, 0.01 * w)
        key_arms(pb, f, 'agachado' if low else 'andar', (0, 0.004 * br, 0))
        for k, s in ((1, 'R'), (-1, 'L')):
            if low and s == 'R':     # pie retrasado, apoyado en el metatarso
                up = 0.75
                y, z = ANKLE * math.cos(up) + BALL * math.sin(up), -0.36 + BALL + ANKLE * math.sin(up) - BALL * math.cos(up)
                R.key_loc(pb['ctrl_pie' + s], f, (0.125 - R.P['foot' + s][0], y - ANKLE, z)); R.key_rot(pb['ctrl_pie' + s], f, up, 0.12, 0)
            elif low:
                R.key_loc(pb['ctrl_pie' + s], f, (-0.135 - R.P['foot' + s][0], 0, 0.16)); R.key_rot(pb['ctrl_pie' + s], f, 0, -0.12, 0)
            else:
                R.key_loc(pb['ctrl_pie' + s], f, ((0.135 * k) - R.P['foot' + s][0], 0, -0.075 if s == 'R' else 0.055))
                R.key_rot(pb['ctrl_pie' + s], f, 0, 0.30 if s == 'R' else -0.08, 0)
            R.key_loc(pb['ctrl_rodilla' + s], f, (0.10 * k, 0, 0))
    set_hands(pb, 0)
    _finish(act, n)
    return act, n


def _finish(act, n):
    for fc in R.fcurves(act):
        foot_loc = 'ctrl_pie' in fc.data_path and 'location' in fc.data_path
        for k in fc.keyframe_points:
            k.interpolation = 'BEZIER'
            k.handle_left_type = k.handle_right_type = 'AUTO' if foot_loc else 'AUTO_CLAMPED'
        fc.update()
        if len(fc.keyframe_points) > 1:
            fc.modifiers.new('CYCLES')
    act.use_frame_range = True
    act.frame_start, act.frame_end = 0, n
    act.use_cyclic = True
