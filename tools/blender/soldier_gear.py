"""Soldado, paso 2: portaplacas, bolsillos, cinturón, funda, rodilleras y botas.  -> art/build/gear.blend"""
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
import gear as G
from gear import Wrap, Flat, slab, ribbon, binding, molle, crumple, both, stitch, step_up, g
from soldier_tube import tube
from skeleton import J, LEG_A, ARM_A, arm_dir, leg_dir

T0 = time.time()
zf.reset()
POLY, POLYG, RUBBER, STEEL = (0.062, 0.062, 0.064), (0.115, 0.116, 0.118), (0.046, 0.046, 0.047), (0.09, 0.092, 0.096)
BOOT, BOOTD, TAN = (0.105, 0.080, 0.056), (0.060, 0.050, 0.040), (0.13, 0.105, 0.075)

torso = Wrap(0.184, 0.128, 0.126, 2.6, taper=lambda v: 1 - 0.07 * zf.smoothstep(1.20, 1.08, v))
half = torso.L / 2

# ---------------------------------------------------------------- placas
def plate_outline(v):
    return 1 - 0.34 * zf.smoothstep(0.66, 1.0, v)

PW, PH, PY = 0.268, 0.315, 1.262
front_rows = [0.045, 0.083]
slab('placa_frontal', torso, 0, PY, PW, PH, 0.027, edge=0.016, outline=plate_outline, relief=both(binding(PW, PH), molle([0.118], 0.17), crumple(1, 0.0007)))
back_rows = [-0.115, -0.077, -0.039, -0.001, 0.037, 0.075, 0.113]
slab('placa_trasera', torso, half, PY, PW, PH, 0.027, edge=0.016, outline=plate_outline, relief=both(binding(PW, PH), molle(back_rows[4:], 0.19), crumple(2, 0.0007)))
# faldón frontal con los cargadores
slab('faldon', torso, 0, 1.180, 0.262, 0.135, 0.0050, base=0.027, edge=0.004, color=0.93, relief=binding(0.262, 0.135, 0.006))

for i, x in enumerate((-0.083, 0.0, 0.083)):
    w, h = 0.076, 0.112
    slab(f'portacargador_{i}', torso, x, 1.166, w, h, 0.028, base=0.031, edge=0.010, bow=0.002, color=0.97,
         relief=both(binding(w, h, 0.007, 0.0010), crumple(10 + i, 0.0010), stitch([('v', -0.028, -0.03, 0.03)]), lambda u, v: 0.0016 * zf.smoothstep(0.0125, 0.0115, np.abs(v - 0.012))))
    # cargador de polímero que asoma, con nervaduras y tirador
    slab(f'cargador_{i}', torso, x, 1.224, 0.058, 0.056, 0.021, mat='gear', color=POLY, base=0.033, edge=0.005,
         relief=lambda u, v: 0.0012 * (np.abs(np.mod(u, 0.0145) - 0.00725) < 0.0045) * (np.abs(v) < 0.02))
    slab(f'goma_{i}', torso, x, 1.232, 0.014, 0.075, 0.0024, mat='gear', color=RUBBER, base=0.0555, edge=0.002, step=(0.002, 0.03))

# bolsillo administrativo con velcro y parche
slab('administrativo', torso, 0, 1.318, 0.150, 0.082, 0.017, base=0.027, edge=0.008, bow=0.002, relief=both(binding(0.150, 0.082, 0.006, 0.0010), crumple(21, 0.0010), step_up('v', 0.018, 0.0022)))
slab('velcro', torso, -0.012, 1.306, 0.098, 0.040, 0.0016, base=0.0455, edge=0.0012, color=0.72, step=(0.002, 0.03))
slab('parche', torso, -0.012, 1.306, 0.066, 0.034, 0.0018, base=0.0468, edge=0.0010, mat='accent', color=0.95, step=(0.002, 0.03))
slab('linterna', torso, 0.106, 1.325, 0.022, 0.085, 0.022, base=0.027, edge=0.010, mat='gear', color=POLY, relief=lambda u, v: 0.0012 * (np.sin(v * 900) > 0) * (np.abs(v) < 0.02))

# ---------------------------------------------------------------- fajín lateral
for k in (1, -1):
    u0, u1 = torso.at_x(0.120), half - torso.at_x(0.120)
    w = u1 - u0
    c = k * (u0 + u1) / 2
    slab(f'fajin_{k}', torso, c, 1.166, w + 0.03, 0.128, 0.0085, base=0.004, edge=0.005, weight='torso', relief=both(binding(w + 0.03, 0.128), molle([-0.040, 0.0, 0.040], w + 0.02), crumple(30 + k, 0.0008)))
# radio (izquierda) y bolsillo general (derecha)
ul = torso.at_x(-0.183) if False else -(half * 0.47)
slab('radio_bolsa', torso, ul, 1.180, 0.068, 0.118, 0.036, base=0.012, edge=0.011, bow=0.002, weight='torso', relief=both(binding(0.068, 0.118, 0.006, 0.001), crumple(41, 0.0010)))
slab('radio', torso, ul, 1.258, 0.054, 0.055, 0.028, base=0.014, edge=0.005, mat='gear', color=POLY, weight='torso')
slab('general', torso, half * 0.47, 1.166, 0.112, 0.122, 0.042, base=0.012, edge=0.014, bow=0.006, weight='torso', relief=both(binding(0.112, 0.122, 0.006, 0.001), crumple(42, 0.0022), step_up('v', 0.012, 0.0035), stitch([('v', 0.006, -0.05, 0.05)])))
slab('general_tirador', torso, half * 0.47, 1.160, 0.018, 0.045, 0.0024, base=0.063, edge=0.002, color=0.7, weight='torso', step=(0.002, 0.03))

# ---------------------------------------------------------------- tirantes
for k in (1, -1):
    x = 0.094 * k
    zf_, zb = torso(np.array([torso.at_x(x)]), np.array([1.39]), np.array([0.020]))[0], torso(np.array([half * k - torso.at_x(x)]), np.array([1.39]), np.array([0.020]))[0]
    path = [(x, 1.370, zf_[2]), (x, 1.418, zf_[2] - 0.012), (x * 0.99, 1.462, zf_[2] - 0.050), (x * 0.985, 1.4835, 0.040), (x * 0.985, 1.4875, -0.006), (x * 0.985, 1.4800, -0.052), (x * 0.99, 1.452, zb[2] + 0.030), (x, 1.412, zb[2] + 0.006), (x, 1.370, zb[2])]
    nrm = [(0, 0.1, 1), (0, 0.35, 0.95), (0, 0.8, 0.6), (0, 1, 0.2), (0, 1, 0), (0, 1, -0.3), (0, 0.8, -0.6), (0, 0.3, -0.95), (0, 0.1, -1)]
    ribbon(f'tirante_{k}', path, nrm, 0.066, 0.0125, weight='chest', relief=both(binding(0.066, 0.42, 0.008, 0.0012), crumple(50 + k, 0.0008)))
    p2 = np.array(path)[2:7] + np.array(nrm)[2:7] * 0.0135
    ribbon(f'cincha_{k}', p2, nrm[2:7], 0.026, 0.0022, color=0.8, weight='chest')
    # franja de equipo en el hombro
    p3 = np.array(path)[3:6] + np.array(nrm)[3:6] / np.linalg.norm(np.array(nrm)[3:6], axis=1, keepdims=True) * 0.0150
    ribbon(f'equipo_{k}', p3, nrm[3:6], 0.046, 0.0022, mat='rel', color=1.0, weight='chest')

# ---------------------------------------------------------------- espalda: mochila de hidratación
slab('mochila', torso, half, 1.250, 0.205, 0.265, 0.050, base=0.026, edge=0.024, bow=0.012, relief=both(crumple(61, 0.0028, 14, 60), binding(0.205, 0.265, 0.007, 0.0008), molle([-0.075, -0.037], 0.18), stitch([('v', 0.040, -0.1, 0.1), ('v', 0.046, -0.1, 0.1)]), step_up('v', 0.043, 0.003)))
slab('mochila_bolsillo', torso, half, 1.205, 0.150, 0.118, 0.022, base=0.082, edge=0.012, bow=0.006, color=0.96, relief=both(crumple(62, 0.0020), binding(0.150, 0.118, 0.006, 0.0008), step_up('v', 0.028, 0.0024)))
slab('parche_espalda', torso, half, 1.334, 0.090, 0.045, 0.0022, base=0.0900, edge=0.0015, mat='accent', color=0.95, step=(0.002, 0.03))
for k in (1, -1):
    slab(f'compresion_{k}', torso, half + 0.072 * k, 1.250, 0.020, 0.262, 0.0020, base=0.0815, edge=0.0015, color=0.75, step=(0.002, 0.02))
    slab(f'hebilla_{k}', torso, half + 0.072 * k, 1.300, 0.028, 0.026, 0.0065, base=0.0820, edge=0.003, mat='gear', color=POLYG, step=(0.002, 0.012), relief=lambda u, v: -0.0025 * (np.abs(v) < 0.004) * (np.abs(u) < 0.009))
ribbon('asa', [(-0.035, 1.395, -0.150), (-0.028, 1.420, -0.156), (0, 1.430, -0.158), (0.028, 1.420, -0.156), (0.035, 1.395, -0.150)], [(0, 0, -1)] * 5, 0.024, 0.005, color=0.8)

# ---------------------------------------------------------------- cinturón
belt = Wrap(0.1705, 0.1165, 0.1185, 2.3, taper=lambda v: 1 + 0.45 * (1.02 - v))
bh = belt.L / 2
slab('cinturon', belt, 0, 1.018, belt.L - 0.002, 0.056, 0.0085, edge=0.005, weight='pelvis', relief=both(molle([0.0], belt.L, bw=0.017), binding(belt.L, 0.056, 0.006, 0.0008)), step=(0.0028, 0.026))
slab('hebilla_cinturon', belt, 0, 1.018, 0.062, 0.044, 0.0110, base=0.008, edge=0.005, mat='metal', color=0.55, weight='pelvis', step=(0.002, 0.014), relief=lambda u, v: -0.004 * (np.abs(np.abs(u) - 0.016) < 0.0035) * (np.abs(v) < 0.013))
for i, x in enumerate((-0.075, -0.118)):
    slab(f'pistola_cargador_{i}', belt, belt.at_x(x), 1.012, 0.036, 0.098, 0.027, base=0.009, edge=0.008, weight='pelvis', relief=both(crumple(70 + i, 0.0009), binding(0.036, 0.098, 0.005, 0.0008), step_up('v', 0.014, 0.0030)))
slab('botiquin', belt, bh - 0.085, 1.005, 0.150, 0.098, 0.052, base=0.009, edge=0.018, bow=0.007, weight='pelvis', relief=both(crumple(75, 0.0026, 14, 70), binding(0.150, 0.098, 0.006, 0.0008), stitch([('v', 0.018, -0.07, 0.07)])))
slab('botiquin_cruz', belt, bh - 0.085, 1.000, 0.034, 0.034, 0.002, base=0.0685, edge=0.0015, mat='accent', color=0.9, weight='pelvis', step=(0.002, 0.03))
slab('descarga', belt, -(bh - 0.110), 0.985, 0.130, 0.135, 0.034, base=0.009, edge=0.016, bow=0.004, weight='pelvis', relief=both(crumple(76, 0.0034, 12, 60), binding(0.130, 0.135, 0.006, 0.0008), step_up('v', 0.030, 0.004)))
slab('granada', belt, belt.at_x(0.110), 1.005, 0.046, 0.088, 0.036, base=0.009, edge=0.014, bow=0.004, weight='pelvis', relief=both(crumple(78, 0.0011), step_up('v', 0.016, 0.0030), binding(0.046, 0.088, 0.005, 0.0008)))
# torniquete naranja y negro en el cinturón
slab('torniquete', belt, belt.at_x(0.163), 1.018, 0.030, 0.090, 0.020, base=0.009, edge=0.008, mat='gear', color=RUBBER, weight='pelvis', relief=lambda u, v: 0.0016 * (np.sin(v * 420) > 0.2))

# ---------------------------------------------------------------- muslos: funda (derecha) y bolsillos cargo
def leg_wrap(k, a, bf, bb, n=2.1):
    s = 'R' if k > 0 else 'L'
    d = -leg_dir(k)
    return Wrap(a, bf, bb, n, origin=J['thigh' + s], axis=d, right=(1, 0, 0), taper=lambda v: 1 - 0.75 * np.clip(-0.16 - v, 0, 1))

for k in (1, -1):
    th = leg_wrap(k, 0.106, 0.110, 0.114)
    side = th.L * 0.25 * k
    slab(f'cargo_{k}', th, side + 0.018 * k, -0.255, 0.145, 0.165, 0.014, base=-0.016, edge=0.008, bow=0.010, mat='uniform', color=0.97, weight=f'thigh{"R" if k > 0 else "L"}',
         relief=both(crumple(80 + k, 0.0042, 14, 70), binding(0.145, 0.165, 0.006, 0.0008), step_up('v', 0.038, 0.0030), stitch([('v', 0.040, -0.07, 0.07), ('u', 0.0, -0.08, 0.036)])))
    for j, y in enumerate((-0.125, -0.175)):
        slab(f'correa_muslo_{k}_{j}', leg_wrap(k, 0.100 - 0.004 * j, 0.106 - 0.005 * j, 0.108 - 0.006 * j), 0, y, 0.655 - 0.02 * j, 0.027, 0.0030, edge=0.002, color=0.78, weight=f'thigh{"R" if k > 0 else "L"}', step=(0.0028, 0.022))
hs = leg_wrap(1, 0.104, 0.108, 0.110)
hu = hs.L * 0.25
slab('funda_base', hs, hu, -0.130, 0.100, 0.150, 0.0075, base=0.001, edge=0.005, mat='gear', color=POLY, weight='thighR', round_corner=0.02)
slab('funda', hs, hu - 0.004, -0.165, 0.062, 0.175, 0.034, base=0.007, edge=0.010, mat='gear', color=POLY, weight='thighR', relief=lambda u, v: 0.0022 * zf.smoothstep(0.018, 0.015, np.abs(u)) + 0.0014 * (np.abs(v - 0.05) < 0.006), outline=lambda v: 0.80 + 0.20 * v)
slab('pistola_corredera', hs, hu - 0.004, -0.060, 0.030, 0.060, 0.026, base=0.011, edge=0.004, mat='gear', color=STEEL, weight='thighR', relief=lambda u, v: -0.0012 * (np.sin(v * 1500) > 0.2) * (v > 0.0))
grip = np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1]], float) @ zf.rx(0.0)
gp = hs(np.array([hu - 0.050]), np.array([-0.040]), np.array([0.024]))[0]
zfb = lambda st, tag: zf.box(f'pistola_empunadura.{tag}', (0.030, 0.105, 0.048), 0.010 if st else 0.007, 4 if st else 1, at=gp + np.array([0, 0.016, 0.004]), rot=zf.rx(1.02))
G.add('pistola_empunadura', zfb(1, 'hi'), zfb(0, 'low'), 'gear', POLY, 'thighR', unwrap=True)
slab('navaja', leg_wrap(-1, 0.104, 0.108, 0.110), -hu + 0.055, -0.110, 0.030, 0.115, 0.016, base=0.002, edge=0.006, mat='gear', color=POLYG, weight='thighL')

# ---------------------------------------------------------------- rodilleras
for k in (1, -1):
    s = 'R' if k > 0 else 'L'
    c = J['thigh' + s] + leg_dir(k) * 0.42
    kn = Wrap(0.082, 0.084, 0.070, 2.2, origin=c, axis=-leg_dir(k))
    shell = lambda u, v: 0.0040 * zf.smoothstep(0.048, 0.044, np.hypot(u * 1.02, v * 0.72)) + 0.0022 * (np.abs(np.mod(v + 0.011, 0.022) - 0.011) < 0.0065) * (np.abs(u) < 0.030) * (np.abs(v) < 0.045)
    slab(f'rodillera_base_{k}', kn, 0, 0.004, 0.150, 0.168, 0.009, base=-0.004, edge=0.008, weight=f'knee{s}', color=0.9, round_corner=0.04, relief=binding(0.150, 0.168, 0.007, 0.001), outline=lambda v: 0.90 + 0.10 * np.sin(v * math.pi))
    slab(f'rodillera_{k}', kn, 0, 0.004, 0.116, 0.138, 0.013, base=0.004, edge=0.016, bow=0.008, weight=f'knee{s}', mat='gear', color=TAN, round_corner=0.045, relief=shell)
    for j, (y, d) in enumerate(((0.128, 0), (0.004, 0))):
        pass
    for j, y in enumerate((0.070, -0.055)):
        st = Wrap(0.074 - 0.006 * j, 0.078 - 0.004 * j, 0.070 + 0.003 * j, 2.1, origin=c + np.array([0, 0, -0.002 - 0.004 * j]), axis=-leg_dir(k))
        slab(f'correa_rodilla_{k}_{j}', st, st.L / 2, y, st.L * 0.74, 0.026, 0.0036, base=0.003, edge=0.002, color=0.75, weight=f'thigh{s}' if j == 0 else f'shin{s}', step=(0.0028, 0.022))

# ---------------------------------------------------------------- mangas: bolsillo de hombro, brazalete, codera
for k in (1, -1):
    s = 'R' if k > 0 else 'L'
    right = np.cross(arm_dir(k), (0, 0, 1)) * -k
    aw = lambda a, b, bb: Wrap(a, b, bb, 2.0, origin=J['upperArm' + s], axis=-arm_dir(k), right=(math.cos(ARM_A), math.sin(ARM_A) * k, 0))
    w1 = aw(0.0665, 0.0720, 0.0720)
    out = w1.L * 0.25 * k
    slab(f'bolsillo_hombro_{k}', w1, out, -0.092, 0.112, 0.116, 0.007, base=-0.007, edge=0.006, bow=0.004, mat='uniform', color=0.96, weight=f'upperArm{s}', relief=both(crumple(90 + k, 0.0018), binding(0.112, 0.116, 0.006, 0.0008), step_up('v', 0.030, 0.0022)))
    slab(f'bandera_{k}', w1, out, -0.112, 0.074, 0.044, 0.0020, base=0.0045, edge=0.0015, mat='accent', color=0.9, weight=f'upperArm{s}', step=(0.002, 0.03))
    w2 = aw(0.0545, 0.0585, 0.0585)
    slab(f'brazalete_{k}', w2, 0, -0.176, w2.L - 0.001, 0.030, 0.0030, base=0.0, edge=0.002, mat='rel', color=1.0, weight=f'upperArm{s}', step=(0.003, 0.022))
    ew = Wrap(0.0530, 0.0540, 0.0570, 2.0, origin=J['upperArm' + s] + arm_dir(k) * 0.29, axis=-arm_dir(k), right=(math.cos(ARM_A), math.sin(ARM_A) * k, 0))
    slab(f'codera_{k}', ew, ew.L / 2, -0.004, 0.098, 0.130, 0.0070, base=-0.002, edge=0.008, bow=0.003, color=0.88, weight=f'elbow{s}', round_corner=0.035, relief=both(binding(0.098, 0.130, 0.007, 0.0008), lambda u, v: 0.0012 * (np.abs(np.mod(v, 0.018) - 0.009) < 0.006) * (np.abs(u) < 0.032) * (np.abs(v) < 0.045)))
    cw = Wrap(0.0385, 0.0435, 0.0435, 2.0, origin=J['upperArm' + s] + arm_dir(k) * 0.532, axis=-arm_dir(k), right=(math.cos(ARM_A), math.sin(ARM_A) * k, 0))
    slab(f'puno_{k}', cw, 0, 0, cw.L - 0.001, 0.034, 0.0022, base=-0.001, edge=0.002, mat='uniform', color=0.86, weight=f'foreArm{s}', relief=binding(cw.L, 0.034, 0.005, 0.0006), step=(0.0028, 0.018))

# ---------------------------------------------------------------- botas
def boot(k):
    s = 'R' if k > 0 else 'L'
    base = J['thigh' + s] + leg_dir(k) * 0.82  # tobillo (articulación del pie)
    ox = base[0]
    # secciones horizontales: (y, semiancho, adelante, atrás, dz, exponente)
    up = [(0.030, 0.044, 0.150, 0.070, 0.028, 2.5), (0.052, 0.0445, 0.128, 0.068, 0.018, 2.4), (0.075, 0.042, 0.095, 0.064, 0.006, 2.2), (0.100, 0.041, 0.066, 0.060, 0.000, 2.1), (0.130, 0.043, 0.056, 0.057, -0.004, 2.0), (0.165, 0.047, 0.055, 0.058, -0.007, 2.0), (0.205, 0.052, 0.057, 0.061, -0.009, 2.0), (0.236, 0.054, 0.059, 0.063, -0.010, 2.0), (0.246, 0.050, 0.055, 0.059, -0.010, 2.0)]
    rows = [(y, a, f, b, 0, dz, n) for y, a, f, b, dz, n in up]
    shaft = zf.loft('b1', rows, (ox, 0, 0), (0, 1, 0), (1, 0, 0), nu=72, step=0.005)
    # empeine y puntera: volumen a lo largo del pie
    toe = zf.loft('b2', [(-0.066, 0.030, 0.026, 0.026, 0, 0.0, 2.2), (-0.045, 0.040, 0.036, 0.030, 0, 0.0, 2.3), (0.02, 0.0415, 0.044, 0.030, 0, 0.004, 2.3), (0.08, 0.046, 0.032, 0.030, 0, 0.0, 2.4), (0.125, 0.0475, 0.027, 0.030, 0, -0.002, 2.4), (0.160, 0.040, 0.024, 0.028, 0, -0.003, 2.3), (0.180, 0.024, 0.015, 0.020, 0, -0.006, 2.1)],
                  (ox, 0.050, 0.004), (0, 0, 1), (1, 0, 0), nu=64, step=0.005)
    b = zf.join([shaft, toe], f'bota_{k}.hi')
    zf.voxel(b, 0.0036, 14)
    p = zf.coords(b); n = zf.normals(b)
    x, y, z = p[:, 0] - ox, p[:, 1], p[:, 2]
    f = np.zeros(len(p))
    # puntera y talón reforzados, lengüeta, costuras, arrugas del empeine y del tobillo
    f += 0.0016 * zf.smoothstep(0.128, 0.131, z + 0.25 * np.abs(x)) * (y < 0.09)
    f += 0.0016 * zf.smoothstep(0.030, 0.027, z + 0.045 + (y - 0.05) * 0.25) * (y < 0.125) * (z < 0)
    f -= 0.0009 * g(z + 0.25 * np.abs(x) - 0.126, 0.0016)
    tong = zf.smoothstep(0.0235, 0.0205, np.abs(x)) * (z > 0.0) * (y > 0.062) * (z + y * 0.9 < 0.21)
    f -= 0.0028 * tong
    f += 0.0016 * np.sin((y * 210) + 2 * np.sin(x * 60)) * zf.smoothstep(0.07, 0.095, y) * zf.smoothstep(0.150, 0.120, y) * (1 - tong)
    f += 0.0014 * np.sin(z * 260 + 1.5 * np.sin(x * 70)) * zf.smoothstep(0.060, 0.085, z) * zf.smoothstep(0.125, 0.105, z) * (y > 0.05)
    f -= 0.0010 * g(y - 0.150 - 0.1 * np.abs(z), 0.0015) * (1 - tong)
    f += 0.0030 * zf.smoothstep(0.226, 0.232, y) * zf.smoothstep(0.250, 0.243, y)
    zf.set_coords(b, p + n * f[:, None])
    # suela: cuerpo, ranura y tacos
    def foot(z):
        a = np.interp(z, [-0.078, -0.070, -0.045, 0.0, 0.05, 0.10, 0.145, 0.170, 0.186, 0.192], [0.004, 0.024, 0.039, 0.037, 0.0415, 0.0495, 0.0485, 0.038, 0.020, 0.004])
        return a
    zs = np.concatenate([np.linspace(-0.078, -0.06, 8), np.linspace(-0.055, 0.165, 46), np.linspace(0.170, 0.192, 10)])
    ys = [(0.000, 0.985), (0.004, 1.0), (0.0105, 1.0), (0.0115, 0.965), (0.0135, 0.965), (0.0145, 1.01), (0.030, 1.0), (0.034, 0.95)]
    V, F = [], []
    ring = [(foot(q) , q) for q in zs] + [(-foot(q), q) for q in zs[::-1]]
    m = len(ring)
    for yy, sc in ys:
        for i, (a, q) in enumerate(ring):
            rise = 0.010 * zf.smoothstep(0.12, 0.19, q)
            tooth = 0.0022 * (math.sin(q * 420) > 0.1) * (yy < 0.011)
            V.append((ox + a * sc + math.copysign(tooth, a) * 1.0, yy + rise + (0.002 if yy < 0.001 and math.sin(q * 420) < -0.1 else 0), 0.0 + (q - 0.05) * (0.985 + 0.015 * sc) + 0.05))
    for j in range(len(ys) - 1):
        for i in range(m):
            F.append((j * m + i, j * m + (i + 1) % m, (j + 1) * m + (i + 1) % m, (j + 1) * m + i))
    F.append(tuple(reversed(range(m)))); F.append(tuple((len(ys) - 1) * m + i for i in range(m)))
    sole = zf.mesh_object(f'suela_{k}.hi', V, F); zf.recalc(sole)
    # cordones
    laces = []
    pts = [(0.070, 0.092), (0.090, 0.0735), (0.110, 0.0635), (0.130, 0.0575), (0.150, 0.0545), (0.170, 0.0535), (0.190, 0.0545), (0.210, 0.0555)]
    for i, (yy, zz) in enumerate(pts):
        for q in (1, -1):
            y2, z2 = pts[min(i + 1, len(pts) - 1)] if i < len(pts) - 1 else (yy, zz)
            path = [(ox + 0.021 * q * t, yy + (y2 - yy) * (1 - t) / 2, zz + (z2 - zz) * (1 - t) / 2 + 0.0035 * (1 - t * t)) for t in np.linspace(1, -1, 9)]
            laces.append(tube(path, 0.0021))
            laces.append(eyelet((ox + 0.0245 * q, yy, zz - 0.006)))
    laces.append(tube([(ox - 0.03 * math.sin(t) , 0.214 - 0.022 * abs(math.sin(t * 1)) , 0.050 + 0.004 * math.cos(t)) for t in np.linspace(0, math.pi * 2, 24)], 0.0021))
    lc = zf.join(laces, f'cordones_{k}.hi')
    return b, sole, lc


def eyelet(c):
    return zf.box('ojal', (0.006, 0.006, 0.008), 0.0018, 2, at=c)


def decimated(hi, name, tris):
    low = hi.copy(); low.data = hi.data.copy(); low.name = name
    bpy.context.scene.collection.objects.link(low)
    m = low.modifiers.new('Decimate', 'DECIMATE'); m.ratio = min(1, tris / max(1, sum(len(p.vertices) - 2 for p in hi.data.polygons)))
    zf.apply_mods(low); zf.shade_smooth(low)
    return low


for k in (1, -1):
    s = 'R' if k > 0 else 'L'
    b, sole, lc = boot(k)
    G.add(f'bota_{k}', b, decimated(b, f'bota_{k}.low', 900), 'gear', BOOT, f'boot{s}', unwrap=True)
    G.add(f'suela_{k}', sole, decimated(sole, f'suela_{k}.low', 260), 'gear', RUBBER, f'foot{s}', unwrap=True)
    G.add(f'cordones_{k}', lc, decimated(lc, f'cordones_{k}.low', 420), 'gear', BOOTD, f'boot{s}', unwrap=True)

# antena, cable y tubo de hidratación
def cable(name, path, r, mat, color, weight):
    path = zf.resample(np.column_stack([np.arange(len(path)), path]), 0.12)[:, 1:]
    hi = tube(path, r, 12); hi.name = name + '.hi'
    lo = tube(path[::3] if (len(path) - 1) % 3 == 0 else np.vstack([path[::3], path[-1:]]), r, 5); lo.name = name + '.low'
    G.add(name, hi, lo, mat, color, weight, unwrap=True)

ra = torso(np.array([ul]), np.array([1.285]), np.array([0.026]))[0]
cable('antena', [ra + np.array([0, 0.0, 0]), ra + np.array([-0.004, 0.09, -0.01]), ra + np.array([-0.012, 0.18, -0.03]), ra + np.array([-0.024, 0.255, -0.062])], 0.0032, 'gear', RUBBER, 'chest')
f1 = torso(np.array([torso.at_x(-0.125)]), np.array([1.33]), np.array([0.018]))[0]
cable('cable_radio', [ra + np.array([0.012, 0.0, 0.004]), ra + np.array([0.03, 0.045, 0.05]), f1 + np.array([-0.012, 0.0, 0.004]), f1 + np.array([0.012, 0.055, -0.008])], 0.0026, 'gear', RUBBER, 'chest')
slab('ptt', torso, torso.at_x(-0.112), 1.352, 0.026, 0.044, 0.014, base=0.024, edge=0.006, mat='gear', color=POLY)
cable('tubo_agua', [(0.070, 1.375, -0.175), (0.075, 1.455, -0.128), (0.080, 1.507, -0.040), (0.083, 1.497, 0.048), (0.087, 1.440, 0.126), (0.089, 1.395, 0.152), (0.090, 1.372, 0.160)], 0.0062, 'gear', RUBBER, 'chest')

slab('boquilla', torso, torso.at_x(0.090), 1.366, 0.017, 0.030, 0.014, base=0.036, edge=0.005, mat='gear', color=POLYG, step=(0.002, 0.012))

import hand
for k in (1, -1):
    s = 'R' if k > 0 else 'L'
    wrist = J['upperArm' + s] + arm_dir(k) * 0.55
    # la mano cuelga en la dirección del antebrazo
    hand.build(G, f'mano_{s}', k, wrist, zf.rz(ARM_A * k), curl=0.9, tris=1500, weight=f'hand{s}')

import head
head.build(G, J['head'], decimated)

tl = sum(sum(len(p.vertices) - 2 for p in q['low'].data.polygons) for q in G.PARTS)
th = sum(sum(len(p.vertices) - 2 for p in q['hi'].data.polygons) for q in G.PARTS)
hc, lc = zf.collection('Equipo_alta'), zf.collection('Equipo_juego')
for q in G.PARTS:
    for o, c in ((q['hi'], hc), (q['low'], lc)):
        for x in list(o.users_collection):
            x.objects.unlink(o)
        c.objects.link(o)
        o['mat'] = q['mat']; o['color'] = list(q['color']); o['weight'] = q['weight']; o['unwrap'] = q['unwrap']; o['part'] = q['name']; o['group'] = q.get('group', 'cuerpo')
zf.save(os.path.join(zf.ROOT, 'art', 'build', 'gear.blend'))
print(f'EQUIPO {len(G.PARTS)} piezas, juego {tl} triángulos, alta {th}, {time.time()-T0:.0f} s')

if zf.arg('png'):
    which = zf.arg('ver', 'hi')
    for part in ('jacket', 'trousers'):
        with bpy.data.libraries.load(os.path.join(zf.ROOT, 'art', 'build', part + '.blend')) as (a, b):
            b.objects = [n for n in a.objects if n in ('Chaqueta', 'Pantalon')]
        for o in b.objects:
            bpy.context.scene.collection.objects.link(o); o['mat'] = 'uniform'; o['color'] = [1, 1, 1]; zf.shade_smooth(o)
    (lc if which == 'hi' else hc).hide_render = True
    hide = set(zf.arg('sin', '').split(','))
    for o in bpy.data.objects:
        if o.get('group') in hide:
            o.hide_render = True
    base = dict(uniform=(0.16, 0.155, 0.12), vest=(0.085, 0.08, 0.06), accent=(0.2, 0.19, 0.12), rel=(0.5, 0.06, 0.04), skin=(0.42, 0.26, 0.19), eye=(1, 1, 1), cloth2=(0.16, 0.155, 0.12), gloves=(0.05, 0.05, 0.045), metal=(0.4, 0.4, 0.4), gear=(1, 1, 1))
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        key = f"{o['mat']}{[round(c, 3) for c in o['color']]}"
        m = bpy.data.materials.get(key)
        if not m:
            m = bpy.data.materials.new(key); m.use_nodes = True
            n = m.node_tree.nodes['Principled BSDF']
            n.inputs['Base Color'].default_value = (*[a * b for a, b in zip(base[o['mat']], o['color'])], 1)
            n.inputs['Roughness'].default_value = 0.85 if o['mat'] in ('uniform', 'vest', 'accent', 'gloves') else 0.55
        o.data.materials.clear(); o.data.materials.append(m)
    for i, (yaw, t, d) in enumerate(((0.5, (0, 0.80, 0), 4.3), (math.pi + 0.6, (0, 0.80, 0), 4.3), (0.35, (0, 1.25, 0), 1.7), (0.6, (0, 1.63, 0.01), 0.95), (1.7, (0, 1.63, 0.01), 0.95))):
        zf.studio(t, d, yaw=yaw, lens=75, samples=24, size=(760, 1000))
        zf.render(zf.arg('png').replace('.png', f'{i}.png'))
    print(f'FIN {time.time()-T0:.0f} s')
