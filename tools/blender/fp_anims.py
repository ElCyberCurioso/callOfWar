"""Primera persona: brazos con IK, fusil por piezas y acciones.  -> art/fusil_fp.blend y client/public/models/fpanim.glb

Se animan cuatro controles, no los huesos: el juego suma cada clip al balanceo, al retroceso y al apuntado, y resuelve
los brazos con el mismo IK de dos huesos que se ve aquí.

    ctl_arma      desplazamiento y giro del arma respecto a su postura
    ctl_cargador  desplazamiento y giro del cargador respecto a su alojamiento
    ctl_mano      pesos de la mano izquierda: x = cargador, y = bolsillo, z = retén del cierre
    ctl_piezas    x = cierre (0 cerrado, 1 atrás), y = palanca de montar, z = gatillo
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

T0 = time.time()
FPS = 60
BUILD, OUT = os.path.join(zf.ROOT, 'art', 'build'), os.path.join(zf.ROOT, 'client', 'public', 'models')
zf.reset()
S = bpy.context.scene
S.render.fps = FPS

# ---------------------------------------------------------------- medidas del juego (client/src/render/viewmodel.ts, bodies.ts)
GRIP_R = ((0.026, -0.054, -0.113), (-1.2, 0.04, 0.05))
GRIP_L = ((-0.030, -0.0659, 0.2401), (-1.35, 0, 0))
MAG_HAND = ((-0.055, -0.0986, -0.035), (-0.5, -0.3, 1.45))
RELEASE = ((-0.066, -0.092, -0.036), (-1.22, 0.10, 0.10))      # pulgar sobre el retén del cierre
MAG_PIVOT = (0, -0.058, 0.074)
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
anc = dict(gripR=empty('ancla_mano_R', arma_o, *GRIP_R), gripL=empty('ancla_mano_L', arma_o, *GRIP_L), mag=empty('ancla_cargador', carg, sub(MAG_HAND[0], MAG_PIVOT), MAG_HAND[1]),
           pouch=empty('ancla_bolsillo', ojo, *POUCH), release=empty('ancla_reten', arma_o, *RELEASE))


def track(ob, prop, var_ob, comp, k=1.0):
    d = ob.driver_add(*prop) if isinstance(prop, tuple) else ob.driver_add(prop)
    d.driver.type = 'SCRIPTED'
    v = d.driver.variables.new(); v.name = 'v'; v.type = 'SINGLE_PROP'
    v.targets[0].id = var_ob; v.targets[0].data_path = f'location[{comp}]'
    d.driver.expression = f'v*{k}'


# canal de juego (x, y, z) en la posición del control -> componente de Blender y signo
CH = {'x': (0, -1), 'y': (2, 1), 'z': (1, -1)}
obj_L = empty('objetivo_L', ojo); obj_R = empty('objetivo_R', ojo)
for ob, seq in ((obj_R, [('gripR', None)]), (obj_L, [('gripL', None), ('pouch', 'y'), ('mag', 'x'), ('release', 'z')])):
    for a, ch in seq:
        c = ob.constraints.new('COPY_TRANSFORMS'); c.target = anc[a]; c.name = a
        if ch:
            comp, sg = CH[ch]
            track(c, 'influence', mano, comp, sg)

# ---------------------------------------------------------------- acciones: tablas de claves por canal
A = {}   # clip -> {'dur', 'cues', 'keys': {control: {canal: [(t, valor, interpolación, suavizado)]}}}


def keys(*rows, ch):
    """rows = (t, valores..., interpolación opcional): reparte cada columna en su canal."""
    out = {c: [] for c in ch}
    for r in rows:
        r = list(r); ip = r.pop() if isinstance(r[-1], str) else 'BEZIER'
        for c, v in zip(ch, r[1:]):
            out[c].append((r[0], v, ip))
    return out


P = ('x', 'y', 'z', 'rx', 'ry', 'rz')
# respiración: el arma sube con el pecho y rueda un poco; cada eje llega tarde respecto al anterior
n = 9
T = 4.8
br = lambda t, d: -math.cos((t / T - d) * math.tau) * (1 - 0.18 * math.cos((t / T - d) * 2 * math.tau))
A['respirar'] = dict(dur=T, loop=True, cues={}, keys={'ctl_arma': keys(*[(t, 0.0011 * math.sin(t / T * math.tau + 0.6), 0.0031 * br(t, 0.0), 0.0012 * br(t, 0.10), 0.0068 * br(t, 0.09), 0.0036 * math.sin(t / T * math.tau - 0.4), 0.0055 * br(t, 0.16)) for t in np.linspace(0, T, 2 * n)], ch=P)})
# disparo: el cierre va y viene en 65 ms y el arma empuja al hombro
A['disparo'] = dict(dur=0.20, cues={}, keys={
    'ctl_arma': keys((0, 0, 0, 0, 0, 0, 0), (0.018, 0.0004, 0.0012, -0.0100, -0.010, 0.0020, 0.006), (0.060, -0.0003, 0.0022, -0.0062, -0.013, -0.0012, -0.004), (0.115, 0, -0.0006, 0.0016, 0.003, 0.0004, 0.0012), (0.20, 0, 0, 0, 0, 0, 0), ch=P),
    'ctl_piezas': keys((0, 0, 0, 1), (0.024, 1, 0, 1), (0.034, 1, 0, 1), (0.066, 0, 0, 0.75), (0.11, 0, 0, 0), (0.20, 0, 0, 0), ch=('x', 'y', 'z'))})

# postura de recarga: arma al centro, boca a la izquierda y ladeada, con el pozo del cargador hacia el jugador
HOLD = tuple(float(v) for v in zf.arg('hold', '-0.060,0.060,0.040,-0.200,-0.300,-0.480').split(','))


def hold(*rows):
    return [(r[0], *(a + b for a, b in zip(HOLD, r[1:]))) for r in rows]


OFF = (-0.10, -0.46, -0.10, 0.45, -0.35)
M5 = ('x', 'y', 'z', 'rx', 'rz')
# recarga táctica (2,2 s): la mano saca el cargador, lo guarda y trae otro
A['recarga'] = dict(dur=2.2, cues=dict(magOut=0.42, magIn=1.50), keys={
    'ctl_arma': keys((0, 0, 0, 0, 0, 0, 0), (0.10, 0.004, -0.008, -0.004, 0.030, 0.012, 0.030), *hold((0.36, 0.004, -0.006, -0.004, 0.02, 0.03, 0.03), (0.46, 0, -0.012, 0.002, 0.03, 0, -0.03), (0.56, -0.003, 0.008, 0, -0.035, 0.01, 0.015),
                     (0.98, 0.003, 0.002, 0.004, 0, -0.02, -0.02), (1.32, 0, -0.002, 0, 0.008, -0.005, 0), (1.46, 0, -0.008, 0, 0.022, 0, -0.006), (1.53, 0.003, 0.018, -0.002, -0.05, 0.008, 0.035), (1.66, 0.002, -0.001, -0.002, 0.008, 0.01, 0.005)),
                     (1.98, -0.006, -0.008, 0.006, 0.028, -0.030, -0.045), (2.10, 0.0015, -0.0035, -0.002, 0.010, 0.008, 0.014), (2.2, 0, 0, 0, 0, 0, 0), ch=P),
    'ctl_cargador': keys((0, 0, 0, 0, 0, 0), (0.40, 0, 0, 0, 0, 0, 'QUAD_OUT'), (0.50, 0.000, -0.040, 0.004, 0.05, 0.0), (0.62, -0.020, -0.150, 0.004, 0.24, -0.10), (0.82, *OFF, 'CONSTANT'), (0.96, *OFF), (1.22, -0.030, -0.165, 0.030, 0.30, -0.14), (1.36, -0.001, -0.066, 0.011, 0.09, -0.02),
                         (1.42, 0.001, -0.056, 0.007, 0.05, 0.01, 'CUBIC_IN'), (1.50, 0, 0, 0, 0, 0), (1.60, 0, 0, 0, 0, 0), (1.67, 0, -0.0035, 0, 0.012, 0), (1.74, 0, 0, 0, 0, 0), ch=M5),
    'ctl_mano': keys((0, 0, 0, 0), (0.06, 0, 0, 0), (0.36, 1, 0, 0), (1.72, 1, 0, 0), (2.06, 0, 0, 0), (2.2, 0, 0, 0), ch=('x', 'y', 'z'))})
# recarga en vacío (2,8 s): golpe de muñeca, el cargador cae por su peso, otro nuevo y manotazo al retén del cierre
f0, G9 = 0.42, 9.81
fall = [(f0 + t, -0.03 * t / 0.3, -0.5 * G9 * t * t * 0.95, 0.03 * t / 0.3, 1.1 * t, -0.9 * t, 'LINEAR') for t in np.linspace(0, 0.30, 11)]
A['recarga_vacia'] = dict(dur=2.8, cues=dict(magOut=0.40, magIn=1.72, bolt=2.17), keys={
    'ctl_arma': keys((0, 0, 0, 0, 0, 0, 0), (0.10, 0.004, -0.009, -0.004, 0.034, 0.014, 0.034), *hold((0.34, 0.006, -0.010, -0.004, 0.05, 0.05, 0.10), (0.44, -0.004, 0.006, 0, -0.03, -0.04, -0.09), (0.60, 0, -0.003, 0.002, 0.012, 0.01, 0.02), (1.10, 0.003, 0.001, 0.004, -0.004, -0.02, -0.02),
                     (1.52, 0, -0.002, 0, 0.008, -0.005, 0), (1.67, 0, -0.008, 0, 0.022, 0, -0.006), (1.745, 0.003, 0.020, -0.002, -0.055, 0.008, 0.04), (1.90, 0.001, -0.001, -0.002, 0.006, 0.006, 0.0), (2.12, -0.004, 0, 0, 0.0, 0.02, 0.03),
                     (2.195, 0.013, -0.004, -0.012, 0.03, 0.06, 0.10), (2.30, 0.002, 0, -0.002, 0.004, 0.022, 0.05)), (2.58, -0.006, -0.008, 0.005, 0.030, -0.028, -0.040), (2.70, 0.0015, -0.004, -0.002, 0.010, 0.008, 0.014), (2.8, 0, 0, 0, 0, 0, 0), ch=P),
    'ctl_cargador': keys((0, 0, 0, 0, 0, 0), *fall[:-1], (f0 + 0.30, -0.03, -0.42, 0.03, 0.33, -0.27, 'CONSTANT'), (0.76, *OFF), (0.98, *OFF), (1.36, -0.032, -0.170, 0.030, 0.30, -0.14), (1.54, -0.001, -0.068, 0.011, 0.09, -0.02), (1.62, 0.001, -0.056, 0.007, 0.05, 0.01, 'CUBIC_IN'), (1.72, 0, 0, 0, 0, 0), (2.8, 0, 0, 0, 0, 0), ch=M5),
    'ctl_mano': keys((0, 0, 0, 0), (0.10, 0, 0, 0), (0.58, 0, 1, 0), (0.80, 0, 1, 0), (0.92, 1, 1, 0), (1.10, 1, 0, 0), (1.80, 1, 0, 0), (2.08, 0, 0, 0.90), (2.17, 0, 0, 1), (2.26, 0, 0, 1), (2.62, 0, 0, 0), (2.8, 0, 0, 0), ch=('x', 'y', 'z')),
    'ctl_piezas': keys((0, 1, 0, 0), (2.17, 1, 0, 0, 'QUAD_IN'), (2.20, 0, 0, 0), (2.8, 0, 0, 0), ch=('x', 'y', 'z'))})

PROP = {'x': ('location', 0, -1), 'y': ('location', 2, 1), 'z': ('location', 1, -1), 'rx': ('rotation_euler', 0, 1), 'ry': ('rotation_euler', 2, -1), 'rz': ('rotation_euler', 1, 1)}
CTL = {o.name: o for o in (arma, carg, mano, piez)}


def write(clip, d):
    """Una acción por control. Cada curva se retoca aquí: tiradores automáticos sin rebasar y aceleraciones propias en caídas y golpes."""
    for cn, ob in CTL.items():
        ob.animation_data_create(); ob.animation_data.action = None
        chans = d['keys'].get(cn)
        if not chans:
            continue
        for prop in ('location', 'rotation_euler'):
            setattr(ob, prop, (0, 0, 0))
        for c, ks in chans.items():
            prop, ix, sg = PROP[c]
            for t, v, _ in ks:
                p = list(getattr(ob, prop)); p[ix] = v * sg; setattr(ob, prop, p)
                ob.keyframe_insert(prop, index=ix, frame=t * FPS)
        act = ob.animation_data.action; act.name = f'{clip}.{cn}'; act.use_fake_user = True
        for fc in act.layers[0].strips[0].channelbag(act.slots[0]).fcurves:
            c = next(k for k, (p, i, _) in PROP.items() if p == fc.data_path and i == fc.array_index and k in chans)
            for kp, (t, v, ip) in zip(fc.keyframe_points, chans[c]):
                kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
                base, _, ease = ip.partition('_')
                kp.interpolation = base
                if ease:
                    kp.easing = 'EASE_' + ease
            if d.get('loop'):
                m = fc.modifiers.new('CYCLES')
            fc.update()
        tr = ob.animation_data.nla_tracks.new(); tr.name = clip
        st = tr.strips.new(clip, 0, act); st.name = clip
        tr.mute = True
        ob.animation_data.action = None


for name, d in A.items():
    write(name, d)
for ob in CTL.values():
    ob.location = (0, 0, 0); ob.rotation_euler = (0, 0, 0)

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
info = glbpack.pack(raw, os.path.join(OUT, 'fpanim.glb'), None, 1, tuple(CTL), extras=dict(clips={n: dict(dur=d['dur'], cues=d['cues']) for n, d in A.items()}))
print('EXPORTADO', info, f'{time.time()-T0:.0f} s', flush=True)

# ---------------------------------------------------------------- escena: fusil por piezas y brazos con esqueleto
with bpy.data.libraries.load(os.path.join(BUILD, 'rifle_baked.blend')) as (a, b):
    b.objects = [n for n in a.objects if n.endswith('.low')]
hide = {'miras', 'cubiertas'}
fus = zf.collection('Fusil')
trav = empty('cierre', arma_o); gat = empty('gatillo', arma_o, (0, -0.036, 0.004)); pal = empty('palanca', arma_o)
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
    ik.target = obj_R if s == 'R' else obj_L; ik.pole_target = pole; ik.chain_count = 2; ik.use_stretch = False; ik.iterations = 200
    ik.pole_angle = -math.pi / 2
    # la muñeca copia el ancla: el marco del hueso difiere del ancla en un giro fijo
    h = rig.pose.bones[f'hand{s}']
    al = empty(f'muneca_{s}', obj_R if s == 'R' else obj_L)
    al.rotation_mode = 'QUATERNION'; al.rotation_quaternion = h.bone.matrix_local.to_quaternion()
    cr = h.constraints.new('COPY_ROTATION'); cr.target = al
bpy.ops.object.mode_set(mode='OBJECT')

cam = bpy.data.objects.new('camara_fp', bpy.data.cameras.new('camara_fp')); S.collection.objects.link(cam)
cam.parent = ojo; cam.rotation_euler = (math.pi / 2, 0, math.pi); cam.data.angle = math.radians(68); cam.data.clip_start = 0.01; S.camera = cam
# las cuatro acciones, una detrás de otra en la línea de tiempo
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
    name = zf.arg('clip', 'recarga_vacia')
    for i, q in enumerate(zf.arg('t', '0,0.44,0.6,1.36,1.6,1.75,2.17,2.5').split(',')):
        S.frame_set(int(A[name]['at'] + float(q) * FPS)); zf.render(zf.arg('png') + f'{i}.png')
print(f'FIN {time.time()-T0:.0f} s')
