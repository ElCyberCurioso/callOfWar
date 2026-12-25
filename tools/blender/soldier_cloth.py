"""Soldado, paso 1: cuerpo anatómico y uniforme con simulación de tela.

blender -b -P tools/blender/soldier_cloth.py -- part=jacket|trousers   ->  art/build/<part>.blend
Dos pasadas: una malla gruesa da los pliegues grandes y otra fina, los pequeños.
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
from cloth import cloth
from skeleton import ARM_A, LEG_A, arm_dir, J

T0 = time.time()
zf.reset()
bpy.context.scene.gravity = (0, 0, -9.81)
C = zf.collection('Cuerpo')
U = zf.collection('Uniforme')


def limb(name, start, axis, rows, coll, side, **k):
    right = np.cross(axis, (0, 0, 1)) * (1 if side > 0 else -1)
    return zf.loft(name, rows, start, axis, right, coll=coll, **k)


def torso_rows(o):
    # (y, semiancho, delante, detrás, dx, dz, exponente)
    return [(0.80, 0.085 + o, 0.075 + o, 0.085 + o, 0, 0, 2), (0.86, 0.150 + o, 0.098 + o, 0.112 + o, 0, -0.006, 2.1), (0.93, 0.166 + o, 0.104 + o, 0.120 + o, 0, -0.008, 2.2),
            (1.00, 0.155 + o, 0.100 + o, 0.098 + o, 0, -0.004, 2.2), (1.07, 0.143 + o, 0.098 + o, 0.086 + o, 0, 0, 2.2), (1.15, 0.150 + o, 0.104 + o, 0.092 + o, 0, 0, 2.3),
            (1.25, 0.166 + o, 0.114 + o, 0.106 + o, 0, 0, 2.4), (1.34, 0.176 + o, 0.110 + o, 0.114 + o, 0, 0, 2.4), (1.40, 0.172 + o, 0.092 + o, 0.110 + o, 0, -0.006, 2.3),
            (1.445, 0.130 + o, 0.070 + o, 0.092 + o, 0, -0.012, 2.1), (1.475, 0.078 + o, 0.060 + o, 0.070 + o, 0, -0.010, 2), (1.50, 0.060 + o, 0.057 + o, 0.060 + o, 0, -0.004, 2)]


def arm_rows(o, cuff):
    # distancia desde el hombro: deltoides, bíceps, codo, antebrazo, muñeca
    return [(-0.045, 0.030 + o * 0.5, 0.034 + o * 0.5, 0.034 + o * 0.5, 0, 0, 2), (-0.028, 0.044 + o * 0.7, 0.050 + o * 0.7, 0.050 + o * 0.7, 0, 0, 2), (0.0, 0.047 + o, 0.054 + o, 0.054 + o, 0, 0, 2), (0.05, 0.048 + o, 0.055 + o, 0.055 + o, 0, 0, 2),
            (0.13, 0.043 + o, 0.049 + o, 0.049 + o, 0, 0, 2), (0.22, 0.039 + o, 0.043 + o, 0.043 + o, 0, 0, 2), (0.29, 0.039 + o, 0.041 + o, 0.044 + o, 0, 0, 2),
            (0.35, 0.043 + o, 0.045 + o, 0.043 + o, 0, 0, 2), (0.44, 0.035 + o * 0.9, 0.037 + o * 0.9, 0.036 + o * 0.9, 0, 0, 2), (0.53, 0.026 + cuff, 0.031 + cuff, 0.031 + cuff, 0, 0, 2), (0.56, 0.026 + cuff, 0.031 + cuff, 0.031 + cuff, 0, 0, 2)]


def leg_rows(o, cuff):
    return [(-0.05, 0.075 + o, 0.085 + o, 0.095 + o, 0, 0, 2), (0.03, 0.083 + o, 0.090 + o, 0.096 + o, 0, 0, 2.1), (0.12, 0.078 + o, 0.085 + o, 0.086 + o, 0, 0, 2.1), (0.25, 0.066 + o, 0.073 + o, 0.068 + o, 0, 0.002, 2),
            (0.36, 0.055 + o, 0.060 + o, 0.056 + o, 0, 0.004, 2), (0.42, 0.053 + o, 0.060 + o, 0.050 + o, 0, 0.004, 2), (0.50, 0.053 + o, 0.052 + o, 0.060 + o, 0, -0.004, 2),
            (0.58, 0.053 + o, 0.049 + o, 0.066 + o, 0, -0.008, 2), (0.68, 0.041 + o * 0.9, 0.041 + o * 0.9, 0.047 + o * 0.9, 0, -0.006, 2), (0.76, 0.036 + cuff, 0.039 + cuff, 0.041 + cuff, 0, -0.002, 2), (0.80, 0.037 + cuff, 0.041 + cuff, 0.042 + cuff, 0, 0, 2)]


def arms(o, cuff, coll, tag):
    return [limb(f'{tag}_{s}', J['upperArm' + s], arm_dir(k), arm_rows(o, cuff), coll, k) for s, k in (('R', 1), ('L', -1))]


def clavicle(o, coll, tag):
    # trapecio y clavícula: une el cuello con el deltoides
    return zf.loft(tag, [(-0.215, 0.030 + o, 0.036 + o, 0.036 + o, 0, 0, 2), (-0.19, 0.044 + o, 0.050 + o, 0.052 + o, 0, 0, 2), (-0.12, 0.055 + o, 0.062 + o, 0.074 + o, 0.004, -0.004, 2), (0, 0.066 + o, 0.064 + o, 0.080 + o, 0.010, -0.008, 2),
                         (0.12, 0.055 + o, 0.062 + o, 0.074 + o, 0.004, -0.004, 2), (0.19, 0.044 + o, 0.050 + o, 0.052 + o, 0, 0, 2), (0.215, 0.030 + o, 0.036 + o, 0.036 + o, 0, 0, 2)],
                   (0, 1.415, 0), (1, 0, 0), (0, 1, 0), coll=coll)


def legs(o, cuff, coll, tag):
    return [limb(f'{tag}_{s}', J['thigh' + s], np.array([np.sin(LEG_A) * k, -np.cos(LEG_A), 0]), leg_rows(o, cuff), coll, k) for s, k in (('R', 1), ('L', -1))]


# ---------------------------------------------------------------- cuerpo (colisión)
torso = zf.loft('torso', torso_rows(0), (0, 0, 0), (0, 1, 0), (1, 0, 0), coll=C)
body = zf.join([torso, clavicle(0, C, 'clavicula'), *arms(0, 0, C, 'brazo'), *legs(0, 0, C, 'pierna')], 'Cuerpo')
zf.voxel(body, 0.009, 6)

# ---------------------------------------------------------------- patrones: forma holgada que se arrugará
jacket = zf.join([zf.loft('jt', [r for r in torso_rows(0.013) if r[0] > 0.95], (0, 0, 0), (0, 1, 0), (1, 0, 0), coll=U), clavicle(0.012, U, 'hombros'), *arms(0.0115, 0.008, U, 'manga')], 'Chaqueta')
zf.voxel(jacket, 0.0165, 5)
p = zf.coords(jacket)
hand = np.zeros(len(p), bool)
for k in (1, -1):
    s = (p - J['upperArmR' if k > 0 else 'upperArmL']) @ arm_dir(k)
    hand |= (s > 0.545) & (p[:, 0] * k > 0.3)
zf.delete_where(jacket, hand | (p[:, 1] < 0.985) | ((p[:, 1] > 1.487) & (np.abs(p[:, 0]) < 0.12)))

trousers = zf.join([zf.loft('pt', [r for r in torso_rows(0.012) if r[0] < 1.08], (0, 0, 0), (0, 1, 0), (1, 0, 0), coll=U), *legs(0.021, 0.024, U, 'pernera')], 'Pantalon')
zf.voxel(trousers, 0.0175, 4)
p = zf.coords(trousers)
zf.delete_where(trousers, (p[:, 1] > 1.035) | (p[:, 1] < 0.205))


col = body.modifiers.new('Collision', 'COLLISION')
body.collision.thickness_outer = 0.003; body.collision.cloth_friction = 12
part = zf.arg('part', 'jacket')


def jacket_masks(p):
    pin = zf.smoothstep(1.06, 1.12, p[:, 1]) * (1 - zf.smoothstep(0.140, 0.170, np.abs(p[:, 0]))) * (1 - zf.smoothstep(1.36, 1.40, p[:, 1]) * 0.6)
    pin = np.maximum(pin, zf.smoothstep(1.462, 1.475, p[:, 1]))
    low = 1 - zf.smoothstep(1.0, 1.02, p[:, 1])
    pin = np.maximum(pin, low)
    for k in (1, -1):
        s = (p - J['upperArmR' if k > 0 else 'upperArmL']) @ arm_dir(k) * (p[:, 0] * k > 0.2)
        pin = np.maximum(pin, zf.smoothstep(0.512, 0.524, s))
    return pin, 0.008 * low


def trouser_masks(p):
    pin = zf.smoothstep(0.985, 1.0, p[:, 1])
    # metido en la bota: queda bolsa por encima
    bot = 1 - zf.smoothstep(0.236, 0.254, p[:, 1])
    pin = np.maximum(pin, bot); pinch = 0.019 * bot
    # correas de las rodilleras: aprietan la tela
    for y in (0.550, 0.425):
        b = np.exp(-((p[:, 1] - y) / 0.011) ** 2); b[b < 0.2] = 0
        pin = np.maximum(pin, np.minimum(1, b * 1.8)); pinch = pinch + 0.012 * b
    return pin, pinch


o = jacket if part == 'jacket' else trousers
bpy.data.objects.remove(trousers if part == 'jacket' else jacket)
cloth(o, jacket_masks if part == 'jacket' else trouser_masks, float(zf.arg('shrink', '0.085' if part == 'jacket' else '0.11')), 3 if part == 'jacket' else 8)
body.modifiers.clear()
zf.save(os.path.join(zf.ROOT, 'art', 'build', part + '.blend'))
if zf.arg('png'):
    m = bpy.data.materials.new('gris'); m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.25, 0.26, 0.24, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.85
    for x in (o, body):
        x.data.materials.clear(); x.data.materials.append(m)
    zf.studio((0, 1.2, 0) if part == 'jacket' else (0, 0.55, 0), 3.0, yaw=0.55, lens=75, samples=24, size=(900, 900))
    zf.render(zf.arg('png'))
print(f'FIN {time.time()-T0:.0f} s')
