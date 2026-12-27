"""Esqueleto del soldado: huesos con los nombres del juego, controles con IK y pesos de piel analíticos."""
import math

import bpy
import numpy as np
import zf
from mathutils import Euler, Matrix, Quaternion, Vector
from skeleton import FORE, J, SHIN, THIGH, UPPER, arm_dir, leg_dir

S = zf.smoothstep
P = {k: v.copy() for k, v in J.items()}
for k, s in ((1, 'R'), (-1, 'L')):
    P['foreArm' + s] = J['upperArm' + s] + arm_dir(k) * UPPER
    P['hand' + s] = P['foreArm' + s] + arm_dir(k) * FORE
    P['shin' + s] = J['thigh' + s] + leg_dir(k) * THIGH
    P['foot' + s] = P['shin' + s] + leg_dir(k) * SHIN
P['pack'] = np.array([0, 1.36, -0.13])
P['pouch'] = np.array([0, 1.03, -0.13])

# hueso: (padre, extremo)
BONES = [('pelvis', None, (0, 1.06, 0)), ('spine', 'pelvis', (0, 1.22, 0)), ('chest', 'spine', (0, 1.45, 0)), ('neck', 'chest', (0, 1.53, 0)), ('head', 'neck', (0, 1.75, 0.012)),
         ('pack', 'chest', (0, 1.20, -0.13)), ('pouch', 'pelvis', (0, 0.94, -0.13))]
for k, s in ((1, 'R'), (-1, 'L')):
    a, l = arm_dir(k), leg_dir(k)
    BONES += [(f'upperArm{s}', 'chest', P[f'foreArm{s}']), (f'foreArm{s}', f'upperArm{s}', P[f'hand{s}']), (f'hand{s}', f'foreArm{s}', P[f'hand{s}'] + a * 0.09),
              (f'thigh{s}', 'pelvis', P[f'shin{s}']), (f'shin{s}', f'thigh{s}', P[f'foot{s}']), (f'foot{s}', f'shin{s}', P[f'foot{s}'] + (0, -0.03, 0.12)),
              # auxiliares: llevan la mitad del giro, para que la tela doble sin hundirse
              (f'shoulder{s}', 'chest', J[f'upperArm{s}'] + a * 0.09), (f'elbow{s}', f'upperArm{s}', P[f'foreArm{s}'] + a * 0.07),
              (f'hip{s}', 'pelvis', J[f'thigh{s}'] + l * 0.12), (f'knee{s}', f'thigh{s}', P[f'shin{s}'] + l * 0.09)]
HALF = [('shoulder', 'upperArm'), ('elbow', 'foreArm'), ('hip', 'thigh'), ('knee', 'shin')]


def v3(p):
    return Vector(zf.B(np.asarray(p, float)))


def armature():
    d = bpy.data.armatures.new('Esqueleto')
    o = bpy.data.objects.new('Soldado_rig', d)
    bpy.context.scene.collection.objects.link(o)
    zf.activate(o)
    bpy.ops.object.mode_set(mode='EDIT')
    e = d.edit_bones
    for n, par, tail in BONES:
        b = e.new(n)
        b.head, b.tail = v3(P[n] if n in P else P[{'shoulder': 'upperArm', 'elbow': 'foreArm', 'hip': 'thigh', 'knee': 'shin'}[n[:-1]] + n[-1]]), v3(tail)
        b.parent = e[par] if par else None
        b.use_deform = True
        if n[:-1] in ('upperArm', 'foreArm', 'hand', 'thigh', 'shin', 'shoulder', 'elbow', 'hip', 'knee'):
            b.align_roll(v3((0, 0, 1)) - v3((0, 0, 0)))
    def ctrl(n, at, par=None):
        b = e.new(n); b.head = v3(at); b.tail = b.head + Vector((0, 0.08, 0)); b.roll = 0
        b.parent = e[par] if par else None; b.use_deform = False
    ctrl('ctrl_arma', (0.10, 1.39, 0.09), 'chest')
    for k, s in ((1, 'R'), (-1, 'L')):
        ctrl(f'ctrl_pie{s}', P[f'foot{s}'])
        ctrl(f'ctrl_rodilla{s}', P[f'shin{s}'] + (0.02 * k, 0, 0.6))
        ctrl(f'ctrl_mano{s}', P[f'hand{s}'], 'ctrl_arma')
        ctrl(f'ctrl_codo{s}', P[f'foreArm{s}'] + (0.25 * k, -0.35, -0.25), 'chest')
    # copia del pie y de la mano colgada de su control: conserva la orientación de reposo
    for s in 'RL':
        for n, c in ((f'foot{s}', f'ctrl_pie{s}'), (f'hand{s}', f'ctrl_mano{s}')):
            b = e.new('mec_' + n); b.head, b.tail, b.roll = e[n].head, e[n].tail, e[n].roll
            b.parent = e[c]; b.use_deform = False; b.hide = True
    bpy.ops.object.mode_set(mode='POSE')
    pb = o.pose.bones
    for b in pb:
        b.rotation_mode = 'XYZ'
    for k, s in ((1, 'R'), (-1, 'L')):
        for bone, tgt, pole in ((f'shin{s}', f'ctrl_pie{s}', f'ctrl_rodilla{s}'), (f'foreArm{s}', f'ctrl_mano{s}', f'ctrl_codo{s}')):
            c = pb[bone].constraints.new('IK'); c.name = 'IK'
            c.target = o; c.subtarget = tgt; c.pole_target = o; c.pole_subtarget = pole; c.chain_count = 2
            c.pole_angle = pole_angle(o, bone, pole)
            c.iterations = 60
        for bone in (f'foot{s}', f'hand{s}'):
            c = pb[bone].constraints.new('COPY_ROTATION'); c.name = 'Giro del control'
            c.target = o; c.subtarget = 'mec_' + bone
    for h, full in HALF:
        for s in 'RL':
            c = pb[h + s].constraints.new('COPY_ROTATION'); c.name = 'Mitad del giro'
            c.target = o; c.subtarget = full + s; c.influence = 0.5
            c.target_space = c.owner_space = 'LOCAL'
    bpy.ops.object.mode_set(mode='OBJECT')
    ctl = d.collections.new('Controles'); dfm = d.collections.new('Deformación')
    for b in d.bones:
        (dfm if b.use_deform else ctl).assign(b)
        b.color.palette = 'THEME04' if b.use_deform else 'THEME01'
    d.bones['ctrl_arma'].use_deform = True      # sin pesos: solo para que el exportador se lleve su movimiento
    d.display_type = 'OCTAHEDRAL'
    o.show_in_front = True
    return o


def pole_angle(o, bone, pole):
    """Ángulo de polo que deja la cadena como está en reposo."""
    lo = o.data.bones[bone]; up = lo.parent
    ax = (lo.tail_local - up.head_local)
    pn = ax.cross(o.data.bones[pole].head_local - up.head_local)
    px = pn.cross(up.tail_local - up.head_local)
    a = up.x_axis.angle(px)
    return -a if up.x_axis.cross(px).angle(up.tail_local - up.head_local) < 1 else a


# ------------------------------------------------------------------ pesos
def _chain(t, stops):
    """Reparte pesos a lo largo de una cadena: [(posición, hueso)] con transición suave entre vecinos."""
    out = {}
    for i, (_, b) in enumerate(stops):
        w = np.ones(len(t))
        if i > 0:
            a0, a1 = stops[i - 1][0], stops[i][0]
            w = np.minimum(w, S(a0, a1, t))
        if i < len(stops) - 1:
            a0, a1 = stops[i][0], stops[i + 1][0]
            w = np.minimum(w, 1 - S(a0, a1, t))
        out[b] = w
    return out


def weights(kind, p):
    """{hueso: pesos} para puntos en espacio de juego."""
    one = np.ones(len(p))
    s = kind[-1] if kind[-1] in 'RL' else ''
    k = 1 if s == 'R' else -1
    x, y, z = p.T
    if kind == 'torso':
        return {'chest': one}
    if kind.startswith('boot'):
        w = S(0.075, 0.125, y - 0.10 * np.clip(z - 0.02, 0, 1))
        return {f'shin{s}': w, f'foot{s}': 1 - w}
    if kind.startswith('elbow'):    # la codera se curva con el codo en vez de quedarse rígida
        t = (p - J['upperArm' + s]) @ arm_dir(k)
        a, c = 1 - S(0.200, 0.272, t), S(0.308, 0.380, t)
        return {f'upperArm{s}': a, f'elbow{s}': 1 - a - c, f'foreArm{s}': c}
    if kind == 'headneck':
        return _chain(y, [(1.425, 'chest'), (1.475, 'neck'), (1.548, 'head')])
    if kind == 'jacket':
        out = _chain(y, [(0.985, 'pelvis'), (1.065, 'spine'), (1.135, 'chest')])
        for k2, s2 in ((1, 'R'), (-1, 'L')):
            d = arm_dir(k2); r = p - J['upperArm' + s2]
            t = r @ d
            per = r - t[:, None] * d
            up = per[:, 1] * 0.35                          # la axila acompaña al brazo; el hombro tarda más
            a = _chain(t + up, [(-0.055, 'chest'), (0.012, f'shoulder{s2}'), (0.085, f'upperArm{s2}'), (0.215, f'upperArm{s2}#'), (0.290, f'elbow{s2}'), (0.365, f'foreArm{s2}')])
            m = np.where(x * k2 > 0.26, 1.0, S(0.10, 0.15, x * k2) * S(-0.09, -0.05, t) * (y > 1.20))
            arm = {}
            for b, w in a.items():
                arm[b.rstrip('#')] = arm.get(b.rstrip('#'), 0) + w
            for b in list(out):
                out[b] = out[b] * (1 - m) + (arm.pop('chest', 0) * m if b == 'chest' else 0)
            for b, w in arm.items():
                out[b] = out.get(b, 0) + w * m
        return out
    if kind == 'trousers':
        out = {'pelvis': np.zeros(len(p))}
        mid = S(-0.012, 0.012, x)
        for k2, s2 in ((1, 'R'), (-1, 'L')):
            t = (p - J['thigh' + s2]) @ leg_dir(k2)
            side = mid if k2 > 0 else 1 - mid
            a = _chain(t - 0.25 * np.clip(np.abs(x) - 0.10, -0.1, 0.1), [(-0.045, 'pelvis'), (0.030, f'hip{s2}'), (0.110, f'thigh{s2}'), (0.330, f'thigh{s2}#'), (0.420, f'knee{s2}'), (0.510, f'shin{s2}')])
            for b, w in a.items():
                b = b.rstrip('#')
                out[b] = out.get(b, 0) + w * side
        return out
    return {kind: one}


PACK = ('mochila', 'parche_espalda', 'compresion', 'hebilla_1', 'hebilla_-1')
POUCH = ('descarga', 'botiquin')
# van cosidas o ceñidas a la prenda: siguen a la tela que tienen debajo, no a un hueso
ON_CLOTH = {'trousers': ('correa_', 'cargo_'), 'jacket': ('bolsillo_hombro', 'bandera', 'brazalete', 'puno')}


def skin(o, rig):
    n = o['part']
    kind = o['weight']
    if n.startswith(PACK):
        kind = 'pack'
    elif n.startswith(POUCH):
        kind = 'pouch'
    elif n == 'tubo_agua' or n.startswith('asa'):
        kind = 'chest'
    kind = next((c for c, q in ON_CLOTH.items() if n.startswith(q)), kind)
    p = zf.coords(o)
    W = weights(kind, p)
    names = list(W)
    M = np.stack([np.broadcast_to(W[b], len(p)) for b in names], 1).astype(float)
    if M.shape[1] > 4:   # cuatro influencias como mucho
        cut = -np.sort(-M, axis=1)[:, 3:4]
        M = np.where(M >= np.maximum(cut, 1e-4), M, 0)
    M /= np.maximum(M.sum(1, keepdims=True), 1e-9)
    o.vertex_groups.clear()
    for i, b in enumerate(names):
        g = o.vertex_groups.new(name=b)
        q = np.round(M[:, i], 3)
        for w in np.unique(q[q > 0]):
            g.add([int(v) for v in np.nonzero(q == w)[0]], float(w), 'REPLACE')
    o.parent = rig
    m = o.modifiers.new('Esqueleto', 'ARMATURE'); m.object = rig


# ------------------------------------------------------------------ claves en ejes del juego
C = np.array([[-1, 0, 0], [0, 0, -1], [0, 1, 0]], float)  # juego -> Blender


def game_rot(rx=0.0, ry=0.0, rz=0.0):
    """Giro del juego (orden yaw·pitch·roll, como RotationYawPitchRoll) en ejes de Blender."""
    R = zf.ry(ry) @ zf.rx(rx) @ zf.rz(rz)
    return Matrix((C @ R @ C.T).tolist())


def key_rot(pb, frame, rx=0.0, ry=0.0, rz=0.0):
    R0 = pb.bone.matrix_local.to_3x3()
    b = R0.inverted() @ game_rot(rx, ry, rz) @ R0
    pb.rotation_euler = b.to_euler('XYZ')
    pb.keyframe_insert('rotation_euler', frame=frame)


def key_loc(pb, frame, d):
    """Desplazamiento en metros, ejes del juego, respecto al reposo."""
    R0 = pb.bone.matrix_local.to_3x3()
    pb.location = R0.inverted() @ Vector(zf.B(np.asarray(d, float)))
    pb.keyframe_insert('location', frame=frame)


def fcurves(act):
    try:
        return list(act.fcurves)
    except AttributeError:
        return [fc for l in act.layers for st in l.strips for cb in st.channelbags for fc in cb.fcurves]
