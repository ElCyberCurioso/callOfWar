"""Imágenes de los menús: rachas, armas, accesorios, equipo y habilidades.  -> client/public/img/**.webp

    bash tools/blender/ui_img.sh [rachas armas accesorios equipo habilidades capturas]
    -- lote=rachas solo=emp_storm,gunship muestras=64

Monta los GLB del juego igual que client/src/render (entities.ts, gearVisuals.ts, bodies.ts), los ilumina como en un estudio y guarda WebP
con transparencia. Lo que no tiene modelo (radares, inhibidor, tormenta EMP, placa) se modela aquí. El halo de lo que brilla se calcula
aparte para que también sea transparente. `capturas` convierte los PNG de tools/ui_shots.mjs (mapas y operadores) y todos los lotes rehacen manifest.json.
"""
import glob
import json
import math
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
import hard as H
import materials as M
import zf

PI, TAU = math.pi, math.pi * 2
S = (-1, 1)
MODELS = os.path.join(zf.ROOT, 'client', 'public', 'models')
OUT = os.path.join(zf.ROOT, 'client', 'public', 'img')
TMP = zf.arg('tmp') or tempfile.mkdtemp(prefix='zf_img_')
SAMPLES = int(zf.arg('muestras', '64'))
ONLY = set(filter(None, zf.arg('solo', '').split(',')))

# ------------------------------------------------------------------ montaje

C = np.array([[-1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1.0]])     # juego -> Blender
Ci = np.linalg.inv(C)
I = np.eye(4)


def T(x=0.0, y=0.0, z=0.0, yaw=0.0, pitch=0.0, roll=0.0, s=1.0):
    """Matriz del juego (columna): escala, alabeo, cabeceo, guiñada y traslado, como RotationYawPitchRoll de Babylon."""
    m = np.eye(4)
    m[:3, :3] = zf.ry(yaw) @ zf.rx(pitch) @ zf.rz(roll) @ np.diag(np.broadcast_to(np.asarray(s, float), 3))
    m[:3, 3] = (x, y, z)
    return m


def spoke(a, r, y, pitch):
    """Pieza que apunta a +Z desde una bisagra en un círculo."""
    return T(math.sin(a) * r, y, math.cos(a) * r, a) @ T(pitch=pitch)


_lib = {}


def lib(file):
    if file not in _lib:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, file + '.glb'))
        _lib[file] = {}
        for o in set(bpy.data.objects) - before:
            if o.type == 'MESH' and '@1' not in o.name:
                o['lib'] = 1
                _lib[file][o.name.split('.')[0]] = (o.data, np.array(o.matrix_world))
                o.data.use_fake_user = True
            bpy.data.objects.remove(o)
    return _lib[file]


def put(file, group, m=I, stretch=None):
    """Copia de un grupo de un modelo del juego en la matriz `m`."""
    me, w = lib(file)[group]
    if stretch:
        z0, z1, dz = stretch
        me = me.copy()
        o = bpy.data.objects.new(group, me); o.matrix_world = Matrix(w)
        n = len(me.vertices); a = np.empty(n * 3); me.vertices.foreach_get('co', a); a = a.reshape(n, 3)
        g = zf.G(a @ w[:3, :3].T)
        g[:, 2] += np.clip((g[:, 2] - z0) / (z1 - z0), 0, 1) * dz
        me.vertices.foreach_set('co', (zf.B(g) @ np.linalg.inv(w[:3, :3]).T).ravel())
        bpy.data.objects.remove(o)
    o = bpy.data.objects.new(group, me)
    bpy.context.scene.collection.objects.link(o)
    o.matrix_world = Matrix(C @ np.asarray(m) @ Ci @ w)
    return o


def own(o, mat, m=I):
    """Pieza modelada aquí, con su material."""
    o.data.materials.clear(); o.data.materials.append(mat)
    o.matrix_world = Matrix(C @ np.asarray(m) @ Ci)
    return o


def rgb(hexa):
    """#rrggbb -> lineal."""
    v = np.array([int(hexa[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return tuple(np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4))


_mats = {}


def glow(color, power=6.0, alpha=1.0):
    """Material que brilla; `alpha` < 1 deja ver lo de detrás."""
    k = ('g', color, power, alpha)
    if k not in _mats:
        n = M.N(f'brillo_{len(_mats)}')
        c = rgb(color)      # un color vivo a mucha potencia se revela blanco: el resplandor se añade después
        e = n('ShaderNodeEmission', {0: (*c, 1), 1: power if min(c) > 0.5 else min(power, 1.05 + power * 0.06)}).outputs[0]
        if alpha < 1:
            e = n('ShaderNodeMixShader', {0: alpha, 1: n('ShaderNodeBsdfTransparent').outputs[0], 2: e}).outputs[0]
        n('ShaderNodeOutputMaterial', {0: e})
        _mats[k] = n.m
    return _mats[k]


def fade(color, power, a0, a1, axis=1, span=(0.0, 1.0), curve=1.5):
    """Haz de luz: opacidad de a0 a a1 a lo largo de un eje del objeto (del juego)."""
    n = M.N(f'haz_{len(_mats)}'); _mats[len(_mats)] = n.m
    co = n('ShaderNodeSeparateXYZ', {0: n('ShaderNodeTexCoord').outputs['Object']}).outputs
    v = [n.math('MULTIPLY', co[0], -1.0), co[2], n.math('MULTIPLY', co[1], -1.0)][axis]
    t = n('ShaderNodeMapRange', {0: v, 1: span[0], 2: span[1], 3: 1.0, 4: 0.0}).outputs[0]
    a = n.math('ADD', a1, n.math('MULTIPLY', n.math('POWER', t, curve), a0 - a1))
    e = n('ShaderNodeEmission', {0: (*rgb(color), 1), 1: power}).outputs[0]
    n('ShaderNodeOutputMaterial', {0: n('ShaderNodeMixShader', {0: a, 1: n('ShaderNodeBsdfTransparent').outputs[0], 2: e}).outputs[0]})
    return n.m


def fx(o, mat, m=I, fit=False):
    """Pieza que brilla: tiene halo y, salvo que se pida, no cuenta para el encuadre."""
    own(o, mat, m); o['fx'] = 1; o['suelto'] = 0 if fit else 1
    zf.shade_smooth(o)
    o.visible_shadow = False
    return o


def paint(name, color, rough=0.5, metal=0.0, kind='alu', wear=0.9, radius=0.003):
    if name not in _mats:
        _mats[name] = M.hard('ui_' + name, color, rough, metal, kind, wear, radius=radius, dust=0.06)
    return _mats[name]


# ------------------------------------------------------------------ formas

def torus(r, t, n=96, k=10, a0=0.0, a1=TAU, flat=1.0):
    """Aro en el plano XZ, o un tramo de él (cerrado por las puntas)."""
    whole = abs(a1 - a0 - TAU) < 1e-6
    m = n if whole else n + 1
    v, f = [], []
    for i in range(m):
        a = a0 + (a1 - a0) * i / n
        for j in range(k):
            b = j / k * TAU
            q = r + t * math.cos(b)
            v.append((math.sin(a) * q, t * flat * math.sin(b), math.cos(a) * q))
    for i in range(n if whole else n):
        i2 = (i + 1) % m
        for j in range(k):
            j2 = (j + 1) % k
            f.append((i * k + j, i * k + j2, i2 * k + j2, i2 * k + j))
    if not whole:
        f += [tuple(range(k)), tuple(reversed(range((m - 1) * k, m * k)))]
    o = zf.mesh_object('aro', v, f); zf.recalc(o)
    return o


def tube(path, r, k=10, taper=None):
    """Tubo por una línea quebrada (n, 3); `taper` = radios relativos en cada punto."""
    p = np.asarray(path, float); d = np.gradient(p, axis=0); d /= np.linalg.norm(d, axis=1)[:, None]
    u = np.cross(d[0], (0.13, 0.94, 0.31)); v, f = [], []
    for i in range(len(p)):
        u = u - d[i] * u.dot(d[i]); u /= np.linalg.norm(u); w = np.cross(d[i], u)
        q = r * (taper[i] if taper is not None else 1)
        v += [p[i] + (u * math.cos(b) + w * math.sin(b)) * q for b in np.arange(k) / k * TAU]
    for i in range(len(p) - 1):
        f += [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for j in range(k)]
    f += [tuple(range(k)), tuple(reversed(range((len(p) - 1) * k, len(p) * k)))]
    o = zf.mesh_object('tubo', v, f); zf.recalc(o)
    return o


def sphere(r, n=24, sy=1.0):
    return H.lathe([(-math.cos(a) * r * sy, max(1e-5, math.sin(a) * r)) for a in np.linspace(0, PI, n)], (0, 0, 0), 'y', n * 2)


def disc(r, n=48, at=0.0):
    v = [(0, at, 0)] + [(math.sin(a) * r, at, math.cos(a) * r) for a in np.arange(n) / n * TAU]
    return zf.mesh_object('disco', v, [(0, i + 1, (i + 1) % n + 1) for i in range(n)])


def beveled(o, w, seg=3, angle=32):
    b = o.modifiers.new('Bevel', 'BEVEL'); b.width = w; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(angle)
    zf.apply_mods(o); zf.shade_smooth(o)
    w = o.modifiers.new('n', 'WEIGHTED_NORMAL'); w.keep_sharp = False
    zf.apply_mods(o)
    return o


def lathe(prof, n=64, axis='y', at=(0, 0, 0), w=0.0):
    o = H.lathe(prof, at, axis, n)
    return beveled(o, w) if w else (zf.shade_smooth(o) or o)


def box(x, y, z, sx, sy, sz, w=0.006, rot=None):
    return zf.box('caja', (sx, sy, sz), w, 3, (x, y, z), rot)


def rod(a, b, r, k=16):
    return tube([a, b], r, k)


# ------------------------------------------------------------------ cámara, luz y revelado

def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bpy.data.orphans_purge(do_recursive=True)
    _mats.clear()


def world(strength=0.35):
    s = bpy.context.scene
    w = s.world or bpy.data.worlds.new('estudio'); s.world = w; w.use_nodes = True
    t = w.node_tree; t.nodes.clear()
    c = t.nodes.new('ShaderNodeTexCoord'); x = t.nodes.new('ShaderNodeSeparateXYZ'); r = t.nodes.new('ShaderNodeValToRGB')
    a = t.nodes.new('ShaderNodeMapRange'); b = t.nodes.new('ShaderNodeBackground'); o = t.nodes.new('ShaderNodeOutputWorld')
    a.inputs[1].default_value = -1.0
    r.color_ramp.elements[0].color = (0.05, 0.055, 0.065, 1); r.color_ramp.elements[1].color = (0.8, 0.88, 1.0, 1)
    r.color_ramp.elements.new(0.52).color = (0.16, 0.17, 0.19, 1)
    t.links.new(c.outputs['Generated'], x.inputs[0]); t.links.new(x.outputs[2], a.inputs[0]); t.links.new(a.outputs[0], r.inputs[0])
    t.links.new(r.outputs[0], b.inputs[0]); t.links.new(b.outputs[0], o.inputs[0]); b.inputs[1].default_value = strength


def frame(size, yaw, pitch, roll=0.0, margin=0.9, persp=6.0, nudge=(0.0, 0.0)):
    """Cámara que mira desde (yaw, pitch) y encuadra al milímetro lo montado. Devuelve sus ejes, el centro y el radio."""
    s = bpy.context.scene
    bpy.context.view_layer.update()
    pts = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in s.objects:
        if o.type == 'MESH' and not o.get('suelto'):
            e = o.evaluated_get(dg); me = e.data; n = len(me.vertices); a = np.empty(n * 3); me.vertices.foreach_get('co', a)
            w = np.array(o.matrix_world); pts.append(a.reshape(n, 3) @ w[:3, :3].T + w[:3, 3])
    p = np.concatenate(pts)
    mid = (p.min(0) + p.max(0)) / 2; R = np.linalg.norm(p - mid, axis=1).max()
    d = Vector(zf.B([math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)]))
    q = d.to_track_quat('Z', 'Y') @ Matrix.Rotation(roll, 3, 'Z').to_quaternion()
    ax = np.array(q.to_matrix())                     # columnas: derecha, arriba, atrás
    eye = mid + ax[:, 2] * R * persp
    v = (p - eye) @ ax
    x, y = v[:, 0] / -v[:, 2], v[:, 1] / -v[:, 2]
    w, h = size
    half = max((x.max() - x.min()) / 2, (y.max() - y.min()) / 2 * w / h) / margin
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36; cam.data.lens = 18 / half
    cam.data.shift_x = (x.max() + x.min()) / 4 / half + nudge[0]; cam.data.shift_y = (y.max() + y.min()) / 4 / half + nudge[1]
    cam.data.clip_start = R * 0.01; cam.data.clip_end = R * 100
    cam.location = Vector(eye); cam.rotation_euler = q.to_euler()
    return ax, mid, R


def light(ax, mid, R, at, power, size, color='#ffffff', sy=None):
    """Luz de área en los ejes de la cámara: (derecha, arriba, hacia la cámara), en radios del objeto."""
    l = bpy.data.lights.new('luz', 'AREA'); l.energy = power * R * R; l.color = rgb(color); l.size = size * R
    if sy:
        l.shape = 'RECTANGLE'; l.size_y = sy * R
    o = bpy.data.objects.new('luz', l); bpy.context.scene.collection.objects.link(o)
    o.location = Vector(mid + ax @ np.asarray(at, float) * R)
    o.rotation_euler = (o.location - Vector(mid)).to_track_quat('Z', 'Y').to_euler()
    o.visible_camera = False
    return o


def studio(view, accent=None, key=1.0, rim=1.0, env=0.35):
    """Principal arriba a la izquierda, relleno flojo y dos contraluces; el de color da el tono de la imagen."""
    ax, mid, R = view
    world(env)
    light(ax, mid, R, (-1.7, 2.1, 2.2), 70 * key, 1.5, '#fff4e6')
    light(ax, mid, R, (2.6, 0.2, 2.2), 14 * key, 2.6, '#cfe0ff')
    light(ax, mid, R, (0.0, 2.9, -0.4), 45 * key, 2.6, '#ffffff', 0.7)
    light(ax, mid, R, (2.3, 0.7, -1.7), 120 * rim, 0.9, accent or '#dfeaff', 2.4)
    light(ax, mid, R, (-2.3, 0.3, -1.8), 60 * rim, 0.8, accent or '#fff1dc', 2.4)


def shoot(size, scale=2, samples=None):
    """Fotografía y devuelve (imagen, solo lo que brilla) como RGBA premultiplicado, reducido a `size`."""
    s = bpy.context.scene
    zf.cycles(samples or SAMPLES)
    s.cycles.use_adaptive_sampling = True; s.cycles.adaptive_threshold = 0.02
    s.cycles.max_bounces = 6; s.cycles.transparent_max_bounces = 16
    s.render.film_transparent = True
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = size[0] * scale, size[1] * scale, 100
    s.view_settings.view_transform = 'Khronos PBR Neutral'
    s.render.image_settings.color_mode = 'RGBA'
    out = []
    lit = [o for o in s.objects if o.get('fx')]
    for k in range(2 if lit else 1):
        if k:       # lo sólido tapa pero no se ve
            for o in s.objects:
                if o.type == 'MESH' and not o.get('fx'):
                    o.is_holdout = True
                if o.type == 'LIGHT':
                    o.hide_render = True
            s.cycles.samples = 12
        p = os.path.join(TMP, f'foto{k}.png'); zf.render(p)
        out.append(down(load(p), scale))
    return out[0], out[1] if lit else None


def load(path):
    im = bpy.data.images.load(path, check_existing=False); im.colorspace_settings.name = 'Non-Color'
    w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    a = a.reshape(h, w, 4)
    a[..., :3] *= a[..., 3:]
    return a


def down(a, k):
    h, w = a.shape[0] // k, a.shape[1] // k
    return a[:h * k, :w * k].reshape(h, k, w, k, 4).mean((1, 3))


def blur(a, s):
    if s < 0.3:
        return a
    n = int(math.ceil(s * 3)); g = np.exp(-0.5 * (np.arange(-n, n + 1) / s) ** 2); g /= g.sum()
    for ax in (0, 1):
        p = np.moveaxis(np.pad(a, [(n, n) if i == ax else (0, 0) for i in range(a.ndim)]), ax, 0)
        a = np.moveaxis(sum(p[i:len(p) - 2 * n + i] * g[i] for i in range(2 * n + 1)), 0, ax)
    return a


def develop(shot, accent=None, halo=0.5, bloom=0.9, sharp=0.35, lift=1.0):
    """Nitidez, halo de color detrás de la silueta (para que se lea sobre fondo oscuro) y resplandor de lo que brilla."""
    a, e = shot
    h, w = a.shape[:2]
    y, x = np.ogrid[:h, :w]; edge = np.clip(np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y)) / (h * 0.06), 0, 1)[..., None]     # el halo no llega al borde
    a = np.clip(a + (a - blur(a, 0.8)) * sharp, 0, 1); a[..., :3] = np.minimum(a[..., :3] ** (1 / lift), a[..., 3:])
    if accent and halo:
        c = np.array([int(accent[i:i + 2], 16) for i in (1, 3, 5)]) / 255
        k = np.clip(blur(a[..., 3], h * 0.012) * 0.55 + blur(a[..., 3], h * 0.04) * 0.6, 0, 1) * halo
        back = np.concatenate([c * k[..., None], k[..., None]], -1) * edge
        a = a + back * (1 - a[..., 3:])
    if e is not None and bloom:
        g = sum(blur(e[..., :3] * e[..., 3:], h * s) * w for s, w in ((0.012, 0.6), (0.035, 0.55), (0.09, 0.45))) * bloom * edge
        a = np.concatenate([1 - (1 - a[..., :3]) * (1 - np.clip(g, 0, 1)), np.maximum(a[..., 3:], 1 - (1 - a[..., 3:]) * (1 - np.clip(g.max(-1, keepdims=True), 0, 1)))], -1)
    return np.clip(a, 0, 1)


def save(a, rel, q=82):
    """WebP con alfa directo."""
    h, w = a.shape[:2]
    b = a.copy(); b[..., :3] = np.where(b[..., 3:] > 1e-4, np.clip(b[..., :3] / np.maximum(b[..., 3:], 1e-4), 0, 1), 0)
    im = bpy.data.images.new('sale', w, h, alpha=True); im.alpha_mode = 'STRAIGHT'; im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(b.astype(np.float32).ravel()); im.update()
    p = os.path.join(OUT, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
    im.file_format = 'WEBP'; im.save(filepath=p, quality=q); bpy.data.images.remove(im)
    print(f'IMG {rel}: {os.path.getsize(p) / 1024:.1f} KB')


# ------------------------------------------------------------------ rachas

def turret(yaw=0.0, pitch=-0.06):
    put('rachas', 'turret_base')
    for i in range(3):
        put('rachas', 'turret_leg', T(0, 0.45, 0, i / 3 * TAU + PI / 3))
    h = T(0, 0.8, 0, yaw); g = h @ T(0, 0.14, 0.06, pitch=pitch)
    put('rachas', 'turret_head', h); put('rachas', 'turret_gun', g); put('rachas', 'turret_barrel', g)
    return h, g


def flash(m, z, s, color='#ffa030'):
    """Fogonazo de la boca."""
    fx(lathe([(0, 0.05 * s), (0.10 * s, 0.17 * s), (0.45 * s, 0.10 * s), (1.0 * s, 0.002)], 16, 'z'), glow(color, 4, 0.8), m @ T(0, 0, z), fit=True)
    fx(lathe([(0, 0.03 * s), (0.08 * s, 0.09 * s), (0.6 * s, 0.002)], 12, 'z'), glow('#fff0c0', 14), m @ T(0, 0, z + 0.001))
    for i in range(5):
        fx(lathe([(0, 0.03 * s), (0.42 * s, 0.001)], 8, 'z'), glow(color, 5), m @ T(0, 0, z + 0.05 * s, roll=i / 5 * TAU + 0.3) @ T(pitch=-1.15))


def bolt(a, b, r, seed, color, amp=0.16, depth=5, fork=2):
    """Rayo quebrado: alma blanca y funda de color, con ramas."""
    g = np.random.default_rng(seed)
    p = [np.asarray(a, float), np.asarray(b, float)]
    L = np.linalg.norm(p[1] - p[0]); k = L * amp
    for _ in range(depth):
        q = [p[0]]
        for u, v in zip(p, p[1:]):
            q += [(u + v) / 2 + g.normal(0, 0.55, 3) * k * (1, 1, 0.5), v]
        p = q; k *= 0.52
    p = np.array(p); t = np.linspace(1, 0.12, len(p))
    fx(tube(p, r, 6, t), glow('#ffffff', 9), fit=True); fx(tube(p, r * 2.3, 6, t), glow(color, 2.5, 0.35))
    for i in range(fork):
        j = int(len(p) * g.uniform(0.3, 0.7)); d = (p[-1] - p[0]) / L
        e = p[j] + (d * 0.7 + np.cross(d, (0, 0, 1)) * g.choice(S) * 0.8) * L * g.uniform(0.22, 0.38)
        bolt(p[j], e, r * 0.55, seed * 7 + i, color, amp, 4, 0)


def dish(r, depth, mat, back, n=72):
    """Parábola que mira a +Z con el vértice en el origen, aro y costillas."""
    k = np.linspace(0, 1, 14)
    o = [own(lathe([(depth * t * t - 0.05 * r * (1 - t * t) - 0.006, max(1e-5, r * t)) for t in k] + [(depth * t * t, max(1e-5, r * t * 0.985)) for t in k[::-1]], n, 'z'), mat)]
    ring = torus(r, r * 0.035); zf.place(ring, rot=zf.rx(PI / 2)); zf.place(ring, (0, 0, depth)); o.append(own(ring, back))
    for i in range(12):
        a = i / 12 * TAU
        o.append(own(tube([(math.cos(a) * r * t, math.sin(a) * r * t, depth * t * t - 0.03 * r - 0.05 * r * (1 - t * t)) for t in np.linspace(0.12, 0.98, 10)], r * 0.02, 6), back))
    return o


def at(objs, m):
    for o in objs:
        o.matrix_world = Matrix(C @ np.asarray(m) @ Ci) @ o.matrix_world
    return objs


def waves(m, radii, t, color, half=0.62, power=5):
    """Arcos de onda que salen hacia +Z, en el plano horizontal de `m`; se apagan con la distancia."""
    for i, r in enumerate(radii):
        fx(torus(r, t * (1 - 0.12 * i), 40, 10, -half, half), glow(color, power * (1 - 0.2 * i)), m, fit=True)


def s_recon_radar(c):
    white = paint('blanco', (0.52, 0.56, 0.55), 0.42, 0.0); dark = paint('grafito', (0.055, 0.062, 0.068), 0.45, 0.7); steel = paint('acero', (0.35, 0.36, 0.37), 0.3, 1.0, 'steel')
    # base: cajón de campaña con patas abatibles y columna
    own(box(0, 0.10, 0, 0.46, 0.16, 0.40, 0.02), dark); own(box(0, 0.19, 0, 0.36, 0.03, 0.30, 0.01), steel)
    for x in S:
        for z in S:
            own(rod((x * 0.19, 0.08, z * 0.16), (x * 0.34, 0.015, z * 0.30), 0.022), steel); own(lathe([(0, 0.055), (0.018, 0.05)], 24, w=0.004), dark, T(x * 0.34, 0, z * 0.30))
    own(lathe([(0.19, 0.10), (0.24, 0.10), (0.26, 0.065), (0.44, 0.055), (0.45, 0.085), (0.50, 0.085)], 40, w=0.005), dark)
    for i in range(3):
        fx(box(-0.1 + i * 0.1, 0.11, 0.201, 0.06, 0.03, 0.004, 0), glow(c, 5))
    h = T(0, 0.62, 0, 1.75, -0.42)
    for x in S:      # horquilla
        own(box(x * 0.115, 0.555, 0, 0.03, 0.17, 0.09, 0.008), dark)
    own(H.cyl(0, 0.62, 0, 0.03, 0.27, 'x', 24), steel)
    b = h @ T(0, 0.0, 0.07)
    at(dish(0.42, 0.15, white, dark), b); at([own(H.lathe([(-0.10, 0.07), (0.0, 0.09)], (0, 0, 0), 'z', 32), dark)], b)
    for i in range(3):
        a = i / 3 * TAU + PI / 2
        own(rod((math.cos(a) * 0.40, math.sin(a) * 0.40, 0.14), (0, 0, 0.40), 0.010), steel, b)
    own(lathe([(0.36, 0.03), (0.38, 0.045), (0.44, 0.045), (0.46, 0.02)], 24, 'z', w=0.004), dark, b); fx(sphere(0.040, 12), glow(c, 12), b @ T(z=0.36))
    waves(b @ T(z=0.36, roll=PI / 2), (0.24, 0.38, 0.52), 0.020, c, 0.60)
    return dict(yaw=0.55, pitch=0.16, margin=0.88)


def s_supply_drop(c):
    put('rachas', 'drop_crate'); k = 0.74; ky = 0.50
    m = T(0, 2, 0) @ T(s=(k, ky, k)) @ T(0, -2, 0)
    put('rachas', 'chute', m); put('rachas', 'chute_risers')
    amber = paint('ambar', rgb(c), 0.7, 0.0, 'polymer', 0.0)
    n = 128
    p = [(math.sin(i / n * TAU) * 2.55 * (1 - 0.07 * (1 - g)), 6.153 + 0.13 * g, math.cos(i / n * TAU) * 2.55 * (1 - 0.07 * (1 - g))) for i in range(n + 1) for g in [abs(math.sin(i / n * PI * 16)) ** 0.75]]
    own(tube(p, 0.085, 8), amber, m)
    for z in S:
        own(box(0, 1.02, z * 0.706, 0.5, 0.10, 0.006, 0), amber); own(box(z * 0.706, 1.02, 0, 0.006, 0.10, 0.5, 0), amber)
    fx(sphere(0.075, 12), glow(c, 12), T(0, 1.33, 0))
    return dict(yaw=0.62, pitch=0.02, margin=0.9, rim=1.3, key=1.5, halo=0.4)


def s_radar_jammer(c):
    dark = paint('grafito', (0.050, 0.054, 0.062), 0.45, 0.6); olive = paint('caja', (0.115, 0.120, 0.135), 0.55, 0.2); steel = paint('acero', (0.35, 0.36, 0.37), 0.3, 1.0, 'steel')
    own(box(0, 0.19, 0, 0.74, 0.34, 0.40, 0.025), olive); own(box(0, 0.375, 0, 0.66, 0.05, 0.34, 0.012), dark)
    for x in S:      # cantoneras y asas
        for z in S:
            own(box(x * 0.345, 0.19, z * 0.175, 0.075, 0.37, 0.075, 0.012), dark)
        own(tube([(x * 0.37, 0.25, -0.09), (x * 0.43, 0.25, -0.08), (x * 0.43, 0.25, 0.08), (x * 0.37, 0.25, 0.09)], 0.014), steel)
    own(box(0.13, 0.20, 0.197, 0.30, 0.20, 0.02, 0.006), dark); fx(box(0.13, 0.20, 0.2085, 0.25, 0.15, 0.004, 0), glow('#1a0616', 1))
    g = np.random.default_rng(5)      # pantalla: solo ruido
    for i in range(13):
        v = g.uniform(0.02, 0.13); fx(box(0.022 + i * 0.018, 0.20, 0.212, 0.010, v, 0.003, 0), glow(c, 6))
    for i in range(6):
        own(box(-0.20, 0.11 + i * 0.032, 0.203, 0.24, 0.016, 0.02, 0.004), dark)
    for i, (x, z, h, r) in enumerate(((-0.27, 0.05, 0.52, 0.036), (-0.135, -0.06, 0.74, 0.036), (0.0, 0.05, 0.92, 0.040), (0.135, -0.06, 0.74, 0.036), (0.27, 0.05, 0.52, 0.036))):
        m = T(x, 0.40, z, roll=-x * 0.75)
        own(lathe([(0, r * 1.5), (0.05, r * 1.5), (0.06, r * 0.9), (0.10, r * 0.9)], 32, w=0.004), steel, m)
        own(lathe([(0.10, r), (h - 0.05, r * 0.86), (h, r * 0.5)], 32, w=0.006), dark, m)
        for y in (0.16, h - 0.12):
            fx(lathe([(y, r * 1.08), (y + 0.032, r * 1.08)], 32), glow(c, 7), m)
    for s in S:      # ondas rotas: la señal sale hecha pedazos
        for r, seed in ((0.40, 1), (0.56, 2), (0.72, 3)):
            g = np.random.default_rng(seed * 11 + (s > 0)); a = np.linspace(-0.62, 0.62, 23); q = r + g.normal(0, 1, 23) * 0.024 * (np.abs(a) < 0.5)
            fx(tube([(s * (0.10 + math.cos(t) * u), 0.92 + math.sin(t) * u, 0) for t, u in zip(a, q)], 0.017, 8), glow(c, 5 - 1.2 * seed), fit=True)
    return dict(yaw=0.32, pitch=0.16, margin=0.9)


def rotor(m, r, color='#cfd8e0'):
    fx(disc(r), glow(color, 0.5, 0.16), m, fit=True); fx(torus(r * 0.97, r * 0.02, 64, 6), glow(color, 0.8, 0.35), m)


def s_scout_drone(c):
    b = T(roll=0.10, pitch=0.06)
    put('rachas', 'scout_drone', b)
    for i in range(4):
        sx = 0.26 if i < 2 else -0.26; sz = 0.26 if i in (0, 3) else -0.26
        put('rachas', 'scout_arm', b @ T(yaw=i * PI / 2)); put('rachas', 'rotor_small', b @ T(sx, 0.065, sz, 0.5 + i)); rotor(b @ T(sx, 0.071, sz), 0.15)
    k = b @ T(0, -0.07, 0.15, 0.0, 0.95)
    put('rachas', 'scout_cam', k); fx(sphere(0.017, 12), glow(c, 16), k @ T(0, 0.003, 0.033))
    fx(lathe([(0.03, 0.012), (0.36, 0.17)], 48, 'z'), fade(c, 1.6, 0.6, 0.05, 2, (0.03, 0.36)), k)
    fx(torus(0.11, 0.006, 64, 6), glow(c, 6), k @ T(0, 0, 0.235, pitch=PI / 2)); fx(torus(0.17, 0.007, 64, 6), glow(c, 6), k @ T(0, 0, 0.36, pitch=PI / 2), fit=True)
    fx(box(0, 0.0585, 0.018, 0.05, 0.004, 0.11, 0), glow(c, 4), b)
    return dict(yaw=0.62, pitch=0.42, margin=0.93, persp=3.2, key=2.4)


def s_auto_turret(c):
    h, g = turret(0.0)
    fx(H.cyl(0, 0, 0, 0.022, 0.012, 'z'), glow('#ff4030', 14), h @ T(-0.034, 0.306, 0.032))
    for x in S:
        fx(box(x * 0.182, 0.17, -0.04, 0.006, 0.03, 0.3, 0), glow(c, 5), h)
    flash(g, 0.9, 0.34)
    return dict(yaw=0.42, pitch=0.16, margin=0.92, persp=2.6, key=2.0)


def rocket(m, flame='#ff7a20', k=1.0):
    put('rachas', 'missile', m)
    for i in range(4):
        a = i * PI / 2
        put('rachas', 'missile_fin', m @ T(math.sin(a) * 0.165, -0.95, math.cos(a) * 0.165, a))
    e = m @ T(0, -1.33, 0, pitch=PI)
    fx(lathe([(0, 0.13), (0.18, 0.24), (0.7 * k, 0.15), (1.5 * k, 0.002)], 24), fade(flame, 1.7, 1.0, 0.35, 1, (0, 1.5 * k), 1.0), e, fit=True)
    fx(lathe([(0, 0.09), (0.15, 0.12), (0.8 * k, 0.002)], 20), glow('#ffd070', 3), e)


def s_precision_strike(c):
    d = T(roll=PI - 0.66, s=(1.75, 1, 1.75))
    rocket(T(0.62, 2.15, 0) @ d @ T(yaw=0.6), k=0.75)
    q = T(-0.75, 0.05, 0)      # el punto marcado, en el suelo
    for r, t in ((1.55, 0.055), (0.95, 0.045)):
        fx(torus(r, t, 96, 8), glow(c, 6), q, fit=True)
    fx(disc(0.10), glow('#ffffff', 8), q)
    for i in range(4):
        fx(box(0, 0, 1.55, 0.09, 0.05, 0.75, 0), glow(c, 7), q @ T(yaw=i * PI / 2), fit=True)
    fx(disc(1.5), glow(c, 0.7, 0.22), q @ T(y=-0.02))
    return dict(yaw=0.0, pitch=0.36, margin=0.93, persp=3.2, key=2.4)


def s_combat_drone(c):
    b = T(roll=-0.08, pitch=0.10)
    put('rachas', 'combat_drone', b)
    for i in range(4):
        sx = 0.5 if i < 2 else -0.5; sz = 0.5 if i in (0, 3) else -0.5
        put('rachas', 'drone_duct', b @ T(sx, 0, sz, i * PI / 2)); put('rachas', 'rotor_duct', b @ T(sx, 0.03, sz, 0.4 + i)); rotor(b @ T(sx, 0.036, sz), 0.21)
        fx(torus(0.262, 0.010, 64, 8), glow(c, 5), b @ T(sx, 0.045, sz))
    g = b @ T(0, -0.16, 0.12, 0.0, 0.10)
    put('rachas', 'drone_gun', g); flash(g, 0.56, 0.36, '#ff8a30')
    fx(sphere(0.045, 14), glow('#ff3020', 14), b @ T(0, 0.0, 0.52)); fx(box(0, 0.102, 0, 0.08, 0.006, 0.6, 0), glow(c, 3), b)
    return dict(yaw=0.62, pitch=0.56, roll=0.18, margin=0.94, persp=3.0, key=2.4)


def s_advanced_radar(c):
    gold = paint('dorado', (0.80, 0.46, 0.12), 0.34, 1.0, 'brass', 0.4); white = paint('blanco', (0.52, 0.56, 0.58), 0.4, 0.0); steel = paint('acero', (0.40, 0.42, 0.44), 0.3, 1.0, 'steel')
    cell = paint('celda', (0.010, 0.045, 0.260), 0.16, 0.55, 'void', 0.0); dark = paint('grafito', (0.06, 0.066, 0.074), 0.4, 0.7)
    own(box(0, 0, 0, 0.30, 0.40, 0.30, 0.022), gold)
    for y in (-0.19, 0.0, 0.19):
        own(box(0, y, 0, 0.32, 0.028, 0.32, 0.006), dark)
    for x in S:      # alas solares
        own(rod((x * 0.14, 0, 0), (x * 0.27, 0, 0), 0.022), steel)
        for i in range(2):
            u = x * (0.43 + i * 0.34)
            own(box(u, 0, 0, 0.315, 0.50, 0.016, 0.003), steel)
            for a in range(3):
                for b in range(4):
                    own(box(u + (a - 1) * 0.098, (b - 1.5) * 0.118, 0, 0.088, 0.108, 0.022, 0.002), cell)
    d = T(0, -0.23, 0.02, pitch=PI / 2 - 0.15)
    at(dish(0.235, 0.085, white, dark, 64), d)
    for i in range(3):
        a = i / 3 * TAU
        own(rod((math.cos(a) * 0.22, math.sin(a) * 0.22, 0.08), (0, 0, 0.23), 0.007), steel, d)
    fx(sphere(0.034, 12), glow(c, 14), d @ T(z=0.23))
    own(rod((0.09, 0.2, 0), (0.09, 0.36, 0), 0.008), steel); own(sphere(0.022, 12), white, T(0.09, 0.37, 0)); own(lathe([(0.20, 0.06), (0.25, 0.05)], 32, w=0.004), dark, T(-0.05, 0, 0))
    fx(lathe([(0.24, 0.03), (0.98, 0.36)], 48, 'z'), fade(c, 1.8, 0.55, 0.04, 2, (0.24, 0.98), 1.0), d)
    for z, r in ((0.52, 0.155), (0.75, 0.26), (0.98, 0.365)):
        fx(torus(r, 0.013, 72, 8), glow(c, 6), d @ T(z=z, pitch=PI / 2), fit=True)
    return dict(yaw=0.48, pitch=0.20, roll=-0.42, margin=0.92, persp=4, key=1.9)


def s_gunship(c):
    b = T(roll=0.30, pitch=0.05)
    put('rachas', 'gunship', b)
    for x in S:
        p = b @ T(x * 4, 0.6, 2.75)
        put('rachas', 'gunship_prop', p @ T(roll=0.5 * x)); rotor(p @ T(0, 0, 0.05, pitch=PI / 2), 1.7)
        fx(sphere(0.20, 10), glow('#ff3b30' if x < 0 else '#46ff8a', 14), b @ T(x * 7.5, 0.86, 0.85))
        fx(box(x * 0.868, 0.24, 0.2, 0.05, 0.10, 3.6, 0), glow(c, 4), b)
        for z in (1.2, -0.6):
            m = b @ T(x * 0.76, -0.16, z, x * (PI / 2 - 0.35), 0.62)
            put('rachas', 'gunship_gun' if z > 0 else 'gunship_rot', m)
            if x > 0:
                flash(m, 1.40 if z > 0 else 0.92, 1.9)
                for i in range(2):
                    fx(lathe([(0, 0.002), (0.4, 0.075), (1.3, 0.002)], 10, 'z'), glow('#ffd060', 9), m @ T(0, 0, 3.4 + i * 1.8 + (z < 0) * 0.8), fit=True)
    return dict(yaw=0.75, pitch=0.42, roll=-0.35, margin=0.95, persp=3.5, key=3.0, env=1.1, lift=1.3)


def s_emp_storm(c):
    dark = paint('grafito', (0.055, 0.058, 0.070), 0.4, 0.7); copper = paint('cobre', (0.75, 0.33, 0.15), 0.25, 1.0, 'brass', 0.3); steel = paint('acero', (0.40, 0.42, 0.45), 0.28, 1.0, 'steel')
    # núcleo: bobinas de cobre entre dos tapas, con la columna encendida dentro
    for s in S:
        own(lathe([(0.27, 0.12), (0.30, 0.23), (0.38, 0.23), (0.43, 0.15), (0.50, 0.12), (0.52, 0.05)], 48, w=0.010), dark, T(pitch=0 if s > 0 else PI))
        own(lathe([(0.315, 0.238), (0.365, 0.238)], 48, w=0.004), steel, T(pitch=0 if s > 0 else PI))
    for y in np.linspace(-0.215, 0.215, 5):
        own(torus(0.165, 0.030, 64, 14), copper, T(y=y))
    fx(lathe([(-0.28, 0.115), (0.28, 0.115)], 32), glow(c, 9))
    for i in range(3):
        a = i / 3 * TAU + 0.5
        own(tube([(math.sin(a) * r, y, math.cos(a) * r) for r, y in ((0.21, -0.34), (0.29, -0.24), (0.29, 0.24), (0.21, 0.34))], 0.022), steel)
    for r, t, p in ((0.62, 0.022, 7), (0.84, 0.013, 3.5)):      # onda de choque
        fx(torus(r, t, 128, 8), glow(c, p), fit=True)
    fx(disc(0.83, 96), glow(c, 0.9, 0.20))
    for i, (x, y) in enumerate(((-0.78, 0.74), (0.72, 0.86), (0.86, -0.52), (-0.80, -0.62), (0.05, 1.02))):
        q = np.array([x, y, 0.15]); u = q / np.linalg.norm(q)
        bolt(u * (0.24, 0.42, 0.1), q, 0.020, 31 + i, c)
    return dict(yaw=0.0, pitch=0.30, margin=0.93, persp=4, key=1.8, halo=0.45)


STREAKS = dict(
    recon_radar=(s_recon_radar, '#3dff9a'), supply_drop=(s_supply_drop, '#ff9d1f'), radar_jammer=(s_radar_jammer, '#ff48d8'), scout_drone=(s_scout_drone, '#2fd8ff'),
    auto_turret=(s_auto_turret, '#ffc52e'), precision_strike=(s_precision_strike, '#ff3a2a'), combat_drone=(s_combat_drone, '#ff7422'), advanced_radar=(s_advanced_radar, '#3f8dff'),
    gunship=(s_gunship, '#b8f03c'), emp_storm=(s_emp_storm, '#8c74ff'))


def series(table, folder, size, **base):
    """Una imagen por entrada: {id: (montaje, color)}. El montaje devuelve cómo se encuadra y se ilumina."""
    for k, (fn, c) in table.items():
        if ONLY and k not in ONLY:
            continue
        v = dict(dict(yaw=0.7, pitch=0.25, roll=0.0, margin=0.88, persp=5, key=1.8, rim=1.6, env=0.55, lift=1.12, halo=0.5, bloom=0.9), **base)
        v.update(fn(c) or {})
        studio(frame(size, v['yaw'], v['pitch'], v['roll'], v['margin'], v['persp']), c, v['key'], v['rim'], v['env'])
        save(develop(shoot(size), c, v['halo'], v['bloom'], lift=v['lift']), f'{folder}/{k}.webp', 84)
        clear()


def streaks():
    series(STREAKS, 'streaks', (256, 256))


# ------------------------------------------------------------------ armas y accesorios

WEAPONS = dict(ax14='rifle', **{k: k for k in ('kestrel_v', 'corvus_c5', 'halcyon_g3', 'vx9', 'nox_s7', 'wraith_5', 'atlas_r', 'longinus_sa50', 'striker_m3',
                                              'phantom_12', 'bastion_lm5', 'anvil_hg', 'vectoris', 'sentinel_sd8', 'sparrow_p9', 'raven_k2', 'hades_44')})
EXTRA = ('base_plus', 'miras_plegadas', 'punto_rojo', 'asidero')
SCOPE = dict(atlas_r=(0.0345, 0.025), longinus_sa50=(0.0345, 0.025))      # altura del raíl y centro de la mira de serie


def glass(y, z, r, side, tint='#3a62c8'):
    """Lente con tratamiento: oscura y con reflejo de color."""
    n = M.N('lente_' + tint)
    v = n('ShaderNodeSeparateXYZ', {0: n('ShaderNodeTexCoord').outputs['Generated']}).outputs
    c = n.mix(n.ramp(n.math('SUBTRACT', v[2], n.math('MULTIPLY', v[0], 0.35)), 0.05, 0.75), (0.004, 0.005, 0.010, 1), (*rgb(tint), 1))
    n('ShaderNodeOutputMaterial', {0: n('ShaderNodeBsdfPrincipled', {'Base Color': c, 'Metallic': 0.8, 'Roughness': 0.05}).outputs[0]})
    own(lathe([(-0.0005, r)] + [(r * 0.28 * math.cos(a), max(1e-5, r * math.sin(a))) for a in np.linspace(PI / 2, 0, 12)], 48, 'z'), n.m, T(0, y, z, 0 if side > 0 else PI))


def weapon(k):
    for g in lib(WEAPONS[k]):
        if g not in EXTRA and not (k in SCOPE and g == 'miras'):
            put(WEAPONS[k], g)
    if k in SCOPE:
        y, z = SCOPE[k]
        put('accesorios', 'mira_serie', T(0, y, z)); glass(y + 0.034, z + 0.1145, 0.0174, 1); glass(y + 0.034, z - 0.1155, 0.0152, -1)
    return dict(yaw=PI / 2 - 0.16, pitch=0.10)


def weapons():
    series({k: (lambda c, k=k: weapon(k), '#a8bccf') for k in WEAPONS}, 'weapons', (640, 256), margin=0.95, persp=9, key=2.8, rim=2.0, env=0.9, lift=1.25, halo=0.16)


def fast_mag(c):
    s = 0.022 / 0.0235; y, z, a = -0.022, 0.074, 0.06
    for _ in range(11):
        a += 0.0275; y -= math.cos(a) * 0.174 / 20; z += math.sin(a) * 0.174 / 20
    put('rifle', 'cargador'); put('rifle', 'cargador', T(0.03 * s)); put('accesorios', 'acople', T(0, y, z, pitch=-a, s=(s, s, 0.062 / 0.066)))
    return dict(yaw=0.75, pitch=0.12)


def piece(*parts, **view):
    def fn(c):
        for p in parts:
            put(p[0], p[1], **(p[2] if len(p) > 2 else {}))
        return view
    return fn


def lensed(group, front, back, file='accesorios', reticle=None):
    """Visor con sus lentes: (altura, z, radio) de cada una."""
    def fn(c):
        put(file, group)
        glass(*front, 1, '#7a3fd0'); glass(*back, -1, '#2f6fd0')
        return dict(yaw=0.95, pitch=0.22, roll=-0.25 if 'p6' in group else 0)
    return fn


def window(group, file, y, z, w, h, sign, shift=(0, 0, 0)):
    """Mira abierta: cristal fino y retícula encendida."""
    def fn(c):
        put(file, group, T(*shift))
        fx(zf.box('v', (w, h, 0.0006), 0, 1, (0, y, z)), glow('#7ab8ff', 0.6, 0.10))
        for o in sign():
            fx(o, glow('#ff3020', 14), T(0, y, z - 0.002))
        return dict(yaw=PI - 0.72, pitch=0.20)
    return fn


def holo_sign():
    r = [zf.place(torus(0.0085, 0.0006, 48, 6), rot=zf.rx(PI / 2)), sphere(0.0011, 10)]
    return r + [H.box(math.sin(a) * 0.0105, math.cos(a) * 0.0105, 0, 0.0012 if i % 2 == 0 else 0.004, 0.004 if i % 2 == 0 else 0.0012, 0.0008) for i, a in enumerate(np.arange(4) * PI / 2)]


def beam(group, x, y, z, color, r0, r1, L, power):
    def fn(c):
        put('accesorios', group)
        m = T(x, y, z)
        fx(sphere(r0 * 0.9, 12), glow('#ffffff', 16), m); fx(lathe([(0, r0), (L, r1)], 32, 'z'), fade(color, power, 0.9, 0.0, 2, (0, L), 1.2), m, fit=True)
        return dict(yaw=0.95, pitch=0.18, margin=0.92)
    return fn


SIDE = dict(yaw=PI / 2 - 0.42, pitch=0.24)
LONG = dict(SIDE, roll=-0.30)      # lo largo y fino va en diagonal: ocupa más
ATT = dict(
    optic_red_dot=window('punto_rojo', 'rifle', 0.0416, 0.010, 0.029, 0.025, lambda: [sphere(0.0013, 12)], (0, -0.0405, 0.015)),
    optic_holo=window('holo', 'accesorios', 0.0409, 0.018, 0.042, 0.032, holo_sign),
    optic_mid=lensed('prisma', (0.042, 0.0315, 0.0222), (0.042, -0.032, 0.017)), optic_precision=lensed('mira_p6', (0.040, 0.1495, 0.0231), (0.040, -0.1355, 0.0172)),
    muzzle_suppressor=piece(('accesorios', 'supresor'), **LONG), muzzle_compensator=piece(('accesorios', 'compensador'), **SIDE), muzzle_brake=piece(('accesorios', 'freno'), **SIDE),
    barrel_short=piece(('accesorios', 'canon_corto', dict(stretch=(0, 0.07, -0.055))), **LONG), barrel_standard_plus=piece(('accesorios', 'canon_reforzado'), **LONG),
    barrel_long=piece(('accesorios', 'canon_largo', dict(stretch=(0, 0.07, 0.12))), **LONG), barrel_heavy=piece(('accesorios', 'canon_pesado', dict(m=T(s=(1.4, 1.4, 1)))), **LONG),
    grip_vertical=piece(('rifle', 'asidero'), **SIDE), grip_angled=piece(('accesorios', 'asidero_angular'), **SIDE), grip_ergo=piece(('accesorios', 'asidero_ergo'), **SIDE),
    mag_standard_plus=piece(('rifle', 'cargador'), ('rifle', 'base_plus'), **SIDE), mag_extended=piece(('cargadores', 'ampliado_ax14'), **SIDE), mag_fast=fast_mag,
    stock_light=piece(('accesorios', 'culata_ligera'), **SIDE), stock_tactical=piece(('accesorios', 'culata_tactica'), **SIDE), stock_stabilized=piece(('accesorios', 'culata_estabilizada'), **SIDE),
    extra_laser=beam('laser', 0.012, -0.004, 0.030, '#ff2a20', 0.0022, 0.0016, 0.075, 1.3), extra_flashlight=beam('linterna', 0.019, 0, 0.044, '#ffeec4', 0.012, 0.026, 0.06, 1.2),
    extra_rear_grip=piece(('accesorios', 'empunadura_goma'), **SIDE))


def attachments():
    series({k: (f, '#a8bccf') for k, f in ATT.items()}, 'attachments', (256, 160), margin=0.9, persp=6, key=3.2, rim=2.2, env=1.0, lift=1.3, halo=0.2, bloom=0.7)


# ------------------------------------------------------------------ equipo

def ring(d, t, c, m=I, power=6):
    return fx(torus(d / 2, t / 2, 64, 8), glow(c, power), m)


def nade(kind, lever, y, rings=(), extra=None):
    def fn(c):
        put('equipo', kind)
        if lever:
            put('equipo', lever, T(y=y)); put('equipo', 'anilla', T(y=y))
        for d, t, h in rings:
            ring(d, t, c, T(y=h))
        if extra:
            extra(c)
        return dict(yaw=0.65, pitch=0.18, roll=-0.20, margin=0.9)
    return fn


def e_sticky(c):
    put('equipo', 'sticky')
    for i in range(3):
        a = i / 3 * TAU; own(sphere(0.014, 14), paint('pegajoso', (0.60, 0.10, 0.04), 0.35, 0.0, 'rubber', 0.0), T(math.sin(a) * 0.036, -0.0225, math.cos(a) * 0.036))
    fx(sphere(0.011, 12), glow('#ff4020', 12), T(y=0.051))
    return dict(yaw=0.6, pitch=0.38)


def e_mine(c):
    put('equipo', 'prox_mine'); put('equipo', 'mina_cabeza', T(y=0.012)); fx(sphere(0.015, 12), glow('#ff4020', 14), T(y=0.068))
    for i in range(4):
        put('equipo', 'mina_pata', spoke(i * PI / 2, 0.129, -0.023, 0)); a = i * PI / 2 + PI / 4
        fx(box(0, 0, 0, 0.035, 0.005, 0.012, 0), glow('#ff4020', 5), T(math.sin(a) * 0.118, 0.022, math.cos(a) * 0.118, a))
    return dict(yaw=0.55, pitch=0.55)


def e_charge(c):
    put('equipo', 'remote_charge'); put('equipo', 'carga_antena', T(0.075, 0.056, 0.0245)); fx(sphere(0.010, 12), glow('#ff4020', 14), T(0.032, 0.057, 0))
    return dict(yaw=0.6, pitch=0.42)


def e_sensor(c):
    put('equipo', 'motion_sensor'); put('equipo', 'sensor_mastil'); put('equipo', 'sensor_aro', T(y=0.21)); ring(0.12, 0.007, c, T(y=0.21)); ring(0.0815, 0.005, c, T(y=0.0225), 3)
    for i in range(3):
        put('equipo', 'sensor_pata', spoke(PI / 3 + i / 3 * TAU, 0.0475, 0.013, 0))
    h = T(0, 0.28, 0, 0.2); put('equipo', 'sensor_cabeza', h); put('equipo', 'sensor_antena', h @ T(0, 0.026, -0.013, pitch=-0.15)); fx(sphere(0.010, 10), glow(c, 12), h @ T(0, 0.0235, 0.009))
    return dict(yaw=0.6, pitch=0.2)


def e_decoy(c):
    put('equipo', 'decoy'); put('equipo', 'decoy_cono'); put('equipo', 'decoy_antena', T(0.018, 0.075, 0)); ring(0.0695, 0.004, c, T(y=0.058))
    for i in range(3):
        put('equipo', 'decoy_pata', spoke(PI / 6 + i / 3 * TAU, 0.0355, -0.06, 2.2))
    waves(T(0, 0.095, 0, PI / 2 + 0.6, roll=PI / 2), (0.055, 0.075, 0.095), 0.0028, c, 0.55); waves(T(0, 0.095, 0, -PI / 2 + 0.6, roll=PI / 2), (0.055, 0.075, 0.095), 0.0028, c, 0.55)
    return dict(yaw=0.6, pitch=0.16)


RED, BLUE = '#ff6a3a', '#48c4ff'
EQUIP = dict(
    frag=(nade('frag', 'palanca', 0.0455, ((0.0845, 0.004, 0),)), RED), sticky=(e_sticky, RED), prox_mine=(e_mine, RED), remote_charge=(e_charge, RED),
    incendiary=(nade('incendiary', 'palanca_bote', 0.085, ((0.0775, 0.0045, 0.0425),)), '#ff7a1c'), smoke=(nade('smoke', 'palanca_bote', 0.08, ((0.0775, 0.0045, 0.04),)), '#c4d0d8'),
    flash=(nade('flash', 'palanca_bote', 0.074, ((0.0695, 0.0045, 0.0375),)), '#fff0a0'), stun=(nade('stun', 'palanca', 0.0505, ((0.0815, 0.005, -0.02), (0.0815, 0.005, 0.02))), '#6aa8ff'),
    emp=(nade('emp', 'palanca_bote', 0.079, ((0.0745, 0.0052, -0.025), (0.0745, 0.0052, 0), (0.0745, 0.0052, 0.025))), '#9a7cff'), motion_sensor=(e_sensor, BLUE), decoy=(e_decoy, '#5effb4'))


def equipment():
    series(EQUIP, 'equipment', (256, 256), key=3.0, rim=1.8, env=0.9, lift=1.25, halo=0.38, margin=0.86)


# ------------------------------------------------------------------ habilidades

def soldier(action, frame, m=I, mat=None, tint=None):
    """El soldado de art/soldado.blend, con el fusil, congelado en un fotograma de una de sus acciones."""
    with bpy.data.libraries.load(os.path.join(zf.ROOT, 'art', 'soldado.blend')) as (src, dst):
        dst.objects = list(src.objects); dst.actions = [action]
    objs = [o for o in dst.objects if o]; rig = next(o for o in objs if o.type == 'ARMATURE')
    for o in objs:
        if o.type in ('ARMATURE', 'MESH', 'EMPTY'):
            bpy.context.scene.collection.objects.link(o)
    rig.animation_data_create(); rig.animation_data.action = dst.actions[0]
    if hasattr(rig.animation_data, 'action_slot') and not rig.animation_data.action_slot and dst.actions[0].slots:
        rig.animation_data.action_slot = dst.actions[0].slots[0]
    bpy.context.scene.frame_set(int(frame)); bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get(); out = []
    for o in objs:
        if o.type == 'MESH':
            e = o.evaluated_get(dg); q = bpy.data.objects.new('figura', bpy.data.meshes.new_from_object(e, depsgraph=dg)); q.matrix_world = Matrix(C @ np.asarray(m) @ Ci) @ e.matrix_world
            bpy.context.scene.collection.objects.link(q); out.append(q)
            if mat:
                q.data.materials.clear(); q.data.materials.append(mat); q['fx'] = 1; q.visible_shadow = False
    if tint:      # el mapa de color es neutro: el juego lo tiñe
        t = bpy.data.materials['Soldado'].node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color']; src = b.links[0].from_socket
        k = t.nodes.new('ShaderNodeVectorMath'); k.operation = 'MULTIPLY'; k.inputs[1].default_value = rgb(tint); t.links.new(src, k.inputs[0]); t.links.new(k.outputs[0], b)
    for o in objs:
        bpy.data.objects.remove(o)
    return out


def ghost(color, power=2.2, lines=70.0, base=0.10):
    """Holograma: se ve el contorno y unas líneas de barrido."""
    n = M.N('holograma' + color)
    f = n('ShaderNodeLayerWeight', {'Blend': 0.35}).outputs['Facing']
    y = n('ShaderNodeSeparateXYZ', {0: n('ShaderNodeNewGeometry').outputs['Position']}).outputs[2]
    w = n.ramp(n.math('SINE', n.math('MULTIPLY', y, lines)), -0.5, 0.6, 0.45, 1.0) if lines else 1.0
    a = n.math('MULTIPLY', n.math('ADD', base, n.math('MULTIPLY', n.math('POWER', f, 1.6), 0.95)), w, clamp=True)
    e = n('ShaderNodeEmission', {0: (*rgb(color), 1), 1: power}).outputs[0]
    n('ShaderNodeOutputMaterial', {0: n('ShaderNodeMixShader', {0: a, 1: n('ShaderNodeBsdfTransparent').outputs[0], 2: e}).outputs[0]})
    return n.m


def a_boost(c):
    soldier('Soldier_Sprint', 8, tint='#6d7a72')
    g = np.random.default_rng(3)      # estela
    for i in range(15):
        y, x, L = 0.15 + 1.55 * i / 14, g.uniform(-0.28, 0.28), g.uniform(0.7, 1.5)
        fx(tube([(0, 0, 0), (0, 0, -L * 0.3), (0, 0, -L)], 0.013 * g.uniform(0.7, 1.4), 6, (0.4, 1, 0.05)), fade(c, 6, 0.95, 0.0, 2, (-0.05, -L), 1.0), T(x, y, -0.22 - g.uniform(0, 0.25)), fit=i in (3, 9))
    return dict(yaw=1.15, pitch=0.08)


def a_pulse(c):
    soldier('Soldier_Idle', 30, T(yaw=0.3), ghost('#ff2a1c', 1.15, 0, 0.60))
    for r, t, p in ((0.45, 0.022, 3), (0.80, 0.026, 5), (1.15, 0.032, 7)):
        fx(torus(r, t, 96, 8), glow(c, p), T(y=0.02), fit=True)
    fx(disc(1.15, 96), glow(c, 0.7, 0.16), T(y=0.01))
    for a in (0.0, PI / 2):
        fx(torus(1.15, 0.010, 64, 6, -PI / 2, PI / 2), glow(c, 3, 0.6), T(0, 0.02, 0, a) @ T(pitch=-PI / 2))
    return dict(yaw=0.4, pitch=0.30)


def a_barrier(c):
    for i in (-1, 0, 1):
        n = T(i * 0.8)
        put('equipo', 'barrera_baja', n); put('equipo', 'barrera_alta', n @ T(yaw=PI if i else 0)); fx(box(0, 1.585, 0, 0.66, 0.026, 0.1, 0), glow(c, 7), n)
        for z in S:
            fx(box(0, 1.43, z * 0.0425, 0.60, 0.03, 0.005, 0), glow(c, 3), n)
            if i:
                put('equipo', 'barrera_pata', n @ T(i * 0.34, 0.05, z * 0.105, 0 if z > 0 else PI))
    return dict(yaw=0.62, pitch=0.20, persp=3)


def cross(m, w, t, c, power=6):
    fx(box(0, 0, 0, w, t, 0.006, 0), glow(c, power), m); fx(box(0, 0, 0, t, w, 0.0062, 0), glow(c, power), m)


def a_med(c):
    put('equipo', 'med_station'); l = T(0, 0.345, -0.21, pitch=-1.85); put('equipo', 'med_tapa', l); y = 0.285; put('equipo', 'med_bandeja', T(y=y)); put('equipo', 'med_antena', T(0.318, 0.33, -0.12))
    cross(T(0, 0.25, 0.2132), 0.15, 0.05, c); cross(l @ T(0, 0.013, 0.21, pitch=PI / 2), 0.18, 0.06, c); fx(sphere(0.0575, 16), glow(c, 7), T(y=y + 0.235)); fx(sphere(0.015, 10), glow(c, 12), T(0.318, 0.81, -0.12))
    for z in S:
        fx(box(0, 0.1, z * 0.2125, 0.49, 0.02, 0.004, 0), glow(c, 3))
    return dict(yaw=0.5, pitch=0.30)


def a_plate(c):
    ceram = paint('ceramica', (0.105, 0.115, 0.125), 0.55, 0.1, 'polymer', 1.0, 0.002); dark = paint('grafito', (0.035, 0.038, 0.042), 0.6, 0.0, 'polymer', 0.5, 0.002); lead = paint('plomo', (0.45, 0.30, 0.16), 0.35, 1.0, 'brass', 0.4, 0.001)

    def sheet(k, t, z, n=36, m=30):
        """Placa curvada con las esquinas de arriba cortadas; k = escala del contorno."""
        v, f = [], []
        for side in (0, 1):
            for j in range(m + 1):
                y = -0.15 + 0.30 * j / m; w = 0.125 - max(0.0, y - 0.05) * 0.62 - max(0.0, -0.135 - y) * 0.6
                for i in range(n + 1):
                    x = (i / n * 2 - 1) * w * k
                    v.append((x, y * k, z - x * x * 1.9 - y * y * 0.25 - (0 if side == 0 else t)))
        q = (n + 1) * (m + 1); q1 = lambda s, j, i: s * q + j * (n + 1) + i
        for j in range(m):
            for i in range(n):
                f += [(q1(0, j, i), q1(0, j, i + 1), q1(0, j + 1, i + 1), q1(0, j + 1, i)), (q1(1, j, i), q1(1, j + 1, i), q1(1, j + 1, i + 1), q1(1, j, i + 1))]
        for i in range(n):
            f += [(q1(0, 0, i), q1(1, 0, i), q1(1, 0, i + 1), q1(0, 0, i + 1)), (q1(0, m, i), q1(0, m, i + 1), q1(1, m, i + 1), q1(1, m, i))]
        for j in range(m):
            f += [(q1(0, j, 0), q1(0, j + 1, 0), q1(1, j + 1, 0), q1(1, j, 0)), (q1(0, j, n), q1(1, j, n), q1(1, j + 1, n), q1(0, j + 1, n))]
        o = zf.mesh_object('placa', v, f); zf.recalc(o)
        return beveled(o, 0.004, 3, 50)
    own(sheet(1.0, 0.020, 0), ceram); own(sheet(1.05, 0.010, -0.016), dark); fx(sheet(1.028, 0.004, -0.0125), glow(c, 7))
    own(sheet(0.80, 0.004, 0.004), ceram)
    at_z = lambda x, y: -x * x * 1.9 - y * y * 0.25 + 0.0045
    for i in range(3):      # galones
        y = -0.062 + i * 0.036
        fx(tube([(-0.055, y, at_z(0.055, y)), (0, y + 0.032, at_z(0, y + 0.03)), (0.055, y, at_z(0.055, y))], 0.0042, 8), glow(c, 5))
    for x, y in ((-0.066, 0.052), (0.074, -0.095)):      # balas aplastadas
        own(lathe([(0, 0.012), (0.003, 0.0115), (0.006, 0.006), (0.008, 1e-5)], 14, 'z'), lead, T(x, y, at_z(x, y)))
        for i in range(6):
            a = i / 6 * TAU + x * 40; own(tube([(math.cos(a) * r, math.sin(a) * r, 0) for r in (0.010, 0.024)], 0.0011, 5, (1, 0.2)), dark, T(x, y, at_z(x, y) + 0.0002))
    return dict(yaw=0.45, pitch=0.12, roll=0.10, margin=0.86)


def a_supply(c):
    put('equipo', 'supply_box'); l = T(0, 0.43, -0.265, pitch=-1.9); put('equipo', 'supply_tapa', l)
    for z in S:
        fx(box(0, 0.355, z * 0.2565, 0.5, 0.02, 0.005, 0), glow(c, 7))
    fx(box(0, 0.04, 0.519, 0.49, 0.02, 0.004, 0), glow(c, 6), l)
    return dict(yaw=0.55, pitch=0.42)


def a_holo(c):
    put('equipo', 'holo_base'); ring(0.26, 0.011, c, T(y=0.058), 9)
    for i in range(4):
        put('equipo', 'holo_petalo', spoke(i * PI / 2, 0.108, 0.062, 0.13 + 2.1))
    soldier('Soldier_Idle', 30, T(0, 0.10, 0, 0.2), ghost(c, 2.6)); fx(lathe([(0.07, 0.10), (1.8, 0.46)], 48), fade(c, 1.2, 0.35, 0.0, 1, (0.07, 1.8), 1.0))
    return dict(yaw=0.45, pitch=0.10, margin=0.94)


def a_jammer(c):
    ang = math.atan2(0.36, 0.5); L = math.hypot(0.36, 0.5); b = T(y=L * math.cos(ang) - 0.5)
    put('equipo', 'jammer_device', b); put('equipo', 'jammer_mastil', b @ T(y=1)); put('equipo', 'jammer_dish', b @ T(0, 1, 0, 2.1)); fx(sphere(0.017, 10), glow(c, 12), b @ T(0, 1, 0, 2.1) @ T(0, 0.12, 0.262))
    for i in range(3):
        put('equipo', 'jammer_pata', b @ spoke(i / 3 * TAU, 0.09, 0.5, -ang))
    fx(box(0, 0.62, 0.1285, 0.262, 0.03, 0.004, 0), glow(c, 6), b)
    for x in S:
        fx(box(x * 0.1, 0.7, 0.1345, 0.04, 0.04, 0.008, 0), glow(c, 9), b)
    m = b @ T(0, 1.08, 0, 2.1, -0.35, PI / 2)
    waves(m, (0.42, 0.56, 0.70), 0.018, c, 0.6)
    return dict(yaw=0.95, pitch=0.12)


ABIL = dict(kinetic_boost=(a_boost, '#30dcff'), recon_pulse=(a_pulse, '#3dffb0'), barrier=(a_barrier, '#4ab0ff'), med_station=(a_med, '#46ff8a'), armor_plate=(a_plate, '#ffb52e'),
            supply_box=(a_supply, '#ff9d1f'), holo_decoy=(a_holo, '#45d0ff'), jammer=(a_jammer, '#ff48d8'))


def abilities():
    series(ABIL, 'abilities', (256, 256), key=2.6, rim=1.6, env=0.8, lift=1.2, halo=0.35)


# ------------------------------------------------------------------ capturas del juego y manifiesto

GRADE = dict(blackcurrent=(1.28, 1.08), foundry=(1.15, 1.05), terminal09=(1.12, 1.05), whiteout=(0.86, 1.22), mirage=(0.95, 1.12), skyline=(1.05, 1.05), range=(1.05, 1.08))      # luz de los medios y contraste


def shots():
    """PNG de tools/ui_shots.mjs, al doble de tamaño y sin transparencia -> WebP."""
    for p in sorted(glob.glob(os.path.join(zf.arg('png', TMP), 'maps', '*.png')) + glob.glob(os.path.join(zf.arg('png', TMP), 'operators', '*.png'))):
        kind, name = p.replace('\\', '/').split('/')[-2:]
        g, k = GRADE.get(name[:-4], (1.12, 1.05)); a = down(load(p), 2); a = np.clip((a ** (1 / g) - 0.45) * k + 0.45, 0, 1); a = np.clip(a + (a - blur(a, 0.8)) * 0.25, 0, 1); a[..., 3] = 1
        save(a, f'{kind}/{name[:-4]}.webp', 80)


def manifest():
    f = sorted('img/' + os.path.relpath(p, OUT).replace('\\', '/') for p in glob.glob(os.path.join(OUT, '*', '*.webp')))
    with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf8', newline='\n') as h:
        json.dump(f, h, indent=1); h.write('\n')
    print('IMG', len(f), 'imágenes,', sum(os.path.getsize(os.path.join(OUT, x[4:])) for x in f) // 1024, 'KB')


if __name__ == '__main__':
    zf.reset()
    for b in zf.arg('lote', 'rachas,armas,accesorios,equipo,habilidades').split(','):
        dict(rachas=streaks, armas=weapons, accesorios=attachments, equipo=equipment, habilidades=abilities, capturas=shots)[b]()
    manifest()
