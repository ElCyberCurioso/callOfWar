"""Soldado, paso 3: malla de juego, UV, materiales y horneado.  -> art/build/soldier_baked.blend + texturas"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
import zf
import materials as M
import baking as K
from gear import set_uv
from skeleton import ARM_A, J, LEG_A, arm_dir, leg_dir

T0 = time.time()
SIZE = int(zf.arg('size', '2048'))
BUILD = os.path.join(zf.ROOT, 'art', 'build')
bpy.ops.wm.open_mainfile(filepath=os.path.join(BUILD, 'gear.blend'))
hc, lc = bpy.data.collections['Equipo_alta'], bpy.data.collections['Equipo_juego']
for part, name in (('jacket', 'Chaqueta'), ('trousers', 'Pantalon')):
    with bpy.data.libraries.load(os.path.join(BUILD, part + '.blend')) as (a, b):
        b.objects = [name]
    o = b.objects[0]; hc.objects.link(o)
    # cuello y borde: grosor de la tela
    o.name = name + '.hi'; zf.shade_smooth(o)
    o['mat'] = 'uniform'; o['color'] = [1.0, 1.0, 1.0]; o['weight'] = part; o['unwrap'] = False; o['group'] = 'cuerpo'; o['part'] = name
    low = o.copy(); low.data = o.data.copy(); low.name = name + '.low'; lc.objects.link(low)
    p = zf.coords(low)
    if part == 'jacket':  # lo que tapa siempre el portaplacas no se dibuja
        zf.delete_where(low, (np.abs(p[:, 0]) < 0.098) & (p[:, 1] > 1.125) & (p[:, 1] < 1.352))
    m = low.modifiers.new('Decimate', 'DECIMATE'); n = sum(len(q.vertices) - 2 for q in low.data.polygons)
    m.ratio = (4600 if part == 'jacket' else 4000) / n
    zf.apply_mods(low); zf.shade_smooth(low)


def garment_uv(o, part):
    """Patrón como el de una prenda: mangas y perneras abiertas por la cara interior, cuerpo en delantero y espalda."""
    p = zf.coords(o); me = o.data
    lay = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    uv = np.zeros((len(me.loops), 2))
    for f in me.polygons:
        idx = list(f.vertices); q = p[idx]; c = q.mean(0); k = 1 if c[0] >= 0 else -1
        s_ = 'R' if k > 0 else 'L'
        if part == 'jacket':
            d = arm_dir(k); r = c - J['upperArm' + s_]; s = r @ d; per = np.linalg.norm(r - d * s)
            limb = s > 0.03 and per < 0.105 and abs(c[0]) > 0.19
            o0, dd, off = J['upperArm' + s_], d, 3.0 + k
        else:
            d = leg_dir(k); limb = c[1] < 0.855
            o0, dd, off = J['thigh' + s_], d, 3.0 + k
        if limb:
            rt = np.cross(dd, (0, 0, 1)); rt = rt / np.linalg.norm(rt); rt = rt if rt[0] * k > 0 else -rt
            a = np.arctan2(q @ np.array([0, 0, 1]) - o0[2], (q - o0) @ rt)  # 0 = cara exterior
            ref = np.arctan2(c[2] - o0[2], (c - o0) @ rt)
            a = np.where(a - ref > np.pi, a - 2 * np.pi, np.where(a - ref < -np.pi, a + 2 * np.pi, a))
            u, v = a * (0.060 if part == 'jacket' else 0.080), (q - o0) @ dd
            uv[f.loop_start:f.loop_start + f.loop_total] = np.stack([u + off, -v], 1)
        else:
            back = c[2] < 0
            a = np.arctan2(q[:, 0], np.abs(q[:, 2]) + 1e-3 if not back else np.abs(q[:, 2]) + 1e-3)
            uv[f.loop_start:f.loop_start + f.loop_total] = np.stack([a * 0.165 + (8 if back else 6), q[:, 1]], 1)
    lay.data.foreach_set('uv', uv.ravel())


def cenir(name):
    """Ciñe una correa de la pierna: ella se abre un poco y la tela se hunde debajo. Sin esto, las arrugas asoman a través."""
    objs = [bpy.data.objects[f'{name}.{q}'] for q in ('hi', 'low')]
    k = 1 if zf.coords(objs[1])[:, 0].mean() > 0 else -1
    o0, d = J['thigh' + ('R' if k > 0 else 'L')], leg_dir(k)
    ex = np.cross(d, (0, 0, 1)); ex /= np.linalg.norm(ex); ez = np.cross(ex, d)
    N = 64
    def cyl(p):
        q = p - o0
        return q @ d, np.arctan2(q @ ez, q @ ex), np.hypot(q @ ez, q @ ex)
    def rings(a, r, how):
        i = ((a + np.pi) / (2 * np.pi) * N).astype(int) % N
        out = np.full(N, np.nan)
        for b in np.unique(i):
            out[b] = how(r[i == b])
        ok = np.nonzero(~np.isnan(out))[0]
        return np.interp(np.arange(N), np.r_[ok - N, ok, ok + N], np.tile(out[ok], 3))
    at = lambda v, a: np.interp((a + np.pi) / (2 * np.pi) * N - 0.5, np.arange(-1, N + 1), np.r_[v[-1], v, v[0]])
    def move(o, p, a, r, to):
        zf.set_coords(o, p + (to - r)[:, None] * (np.outer(np.cos(a), ex) + np.outer(np.sin(a), ez)))
    t, a, r = cyl(zf.coords(objs[1])); lo, hi = t.min(), t.max()
    inner = rings(a, r, np.min)
    hc_, lc_ = (bpy.data.objects['Pantalon.' + q] for q in ('hi', 'low'))
    # la malla de juego necesita aristas a los lados de la correa para poder hundirse solo ahí
    bm = bmesh.new(); bm.from_mesh(lc_.data)
    for q in (lo - 0.016, lo - 0.002, hi + 0.002, hi + 0.016):
        near = [f for f in bm.faces if zf.G(np.array(f.calc_center_median())[None])[0][0] * k > -0.01 and abs((zf.G(np.array(f.calc_center_median())[None])[0] - o0) @ d - q) < 0.08]
        geom = list({v for f in near for v in f.verts}) + list({e for f in near for e in f.edges}) + near
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=zf.B((o0 + d * q)[None])[0], plane_no=zf.B(d[None])[0], dist=1e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(lc_.data); bm.free()
    t, a, r = cyl(zf.coords(hc_)); m = (t > lo) & (t < hi) & (zf.coords(hc_)[:, 0] * k > 0)
    gap = np.clip(rings(a[m], r[m], lambda q: np.percentile(q, 85)) + 0.001 - inner, 0, 0.009)
    gap = np.mean([np.roll(gap, j) for j in range(-4, 5)], 0)
    for o in objs:
        p = zf.coords(o); _, a, r = cyl(p); move(o, p, a, r, r + at(gap, a))
    worst = 0
    for o in (hc_, lc_):
        p = zf.coords(o); t, a, r = cyl(p)
        w = zf.smoothstep(lo - 0.030, lo - 0.002, t) * zf.smoothstep(hi + 0.030, hi + 0.002, t) * (p[:, 0] * k > 0.004)
        over = np.maximum(0, r - (at(inner + gap, a) - 0.0015)) * w
        worst = max(worst, over.max()); move(o, p, a, r, r - over)
    print(f'CORREA {name}: se abre {gap.max()*1000:.1f} mm, hunde la tela {worst*1000:.1f} mm', flush=True)


for o in [o for o in lc.objects if o.type == 'MESH' and o['part'].startswith(('correa_muslo', 'correa_rodilla'))]:
    cenir(o['part'])
lows = [o for o in lc.objects if o.type == 'MESH']
hi_of = {o['part']: o for o in hc.objects if o.type == 'MESH'}
for o in lows:
    if o['part'] in ('Chaqueta', 'Pantalon'):
        garment_uv(o, o['weight'])
    elif o['unwrap']:
        K.smart_uv(o)
print(f'MALLAS {time.time()-T0:.0f} s', flush=True)
K.pack(lows, 0.0016, lambda o: {'cara': 1.7, 'ojos': 2.2, 'casco': 1.25, 'auriculares': 1.2, 'pasamontanas': 1.25}.get(o['group'], 0.8 if o['mat'] == 'uniform' else 0.75 if o['part'].startswith('suela') else 1.0))
print(f'UV {time.time()-T0:.0f} s', flush=True)

mats = dict(
    uniform=M.surface('uniforme', 0.90, kind='cloth', dust=0.55),
    vest=M.surface('cordura', 0.86, kind='nylon', dust=0.35),
    accent=M.surface('parche', 0.88, kind='cloth'),
    rel=M.surface('franja', 0.60, kind='polymer'),
    gloves=M.surface('guante', 0.87, kind='knit', dust=0.2),
    skin=M.surface('piel', 0.46, kind='skin', sss=0.12, zone=True),
    eye=M.surface('ojo', 0.09, kind='eye', zone=True),
    cloth2=M.surface('punto', 0.92, kind='knit'),
    metal=M.surface('metal', 0.28, 1.0, kind='metal', wear=0.4),
    gear=M.surface('polimero', 0.60, kind='polymer', wear=0.55, dust=0.25),
    boot=M.surface('cuero', 0.58, kind='leather', wear=0.30, dust=0.8),
    sole=M.surface('goma', 0.88, kind='rubber', dust=0.9),
)
for o in hi_of.values():
    o.data.materials.clear()
    n = o['part']
    o.data.materials.append(mats['boot' if n.startswith('bota') else 'sole' if n.startswith('suela') else o['mat']])
for o in lows:
    o.hide_render = True
HEAD = {'cara', 'ojos', 'pasamontanas', 'casco', 'auriculares', 'barboquejo'}
by = lambda f: [o for o in hi_of.values() if f(o.get('group', 'cuerpo'))]
body = by(lambda q: q not in HEAD)
upper = [o for o in body if zf.coords(o)[:, 1].max() > 1.36]
K.ao_vertices(body, 0.16, 24, by(lambda q: q in ('cara', 'casco')))
for n in ('Chaqueta', 'Pantalon'):   # al moverse se ve tela que en reposo tapa el equipo: que no salga negra
    at = hi_of[n].data.color_attributes['AO']; q = np.empty(len(at.data) * 4, np.float32); at.data.foreach_get('color', q)
    at.data.foreach_set('color', 0.42 + 0.58 * q)
K.ao_vertices(by(lambda q: q in ('cara', 'ojos')), 0.05, 32)
K.ao_vertices(by(lambda q: q in ('casco', 'auriculares', 'barboquejo', 'pasamontanas')), 0.10, 32, upper)
print(f'AO {time.time()-T0:.0f} s', flush=True)
EX = {'Chaqueta': 0.022, 'Pantalon': 0.022, 'cara': 0.0045, 'ojos': 0.0045, 'casco': 0.0045, 'pasamontanas': 0.0045}
pairs = [(hi_of[o['part']], o, EX.get(o['part'], 0.0045 if o['part'].startswith('mano') else 0.009)) for o in lows]
ims = K.bake(pairs, SIZE, 'soldier', maxdist=0.045, margin=6)
for k, im in ims.items():
    im.filepath_raw = os.path.join(BUILD, f'soldier_{k}.png'); im.file_format = 'PNG'; im.save(); im.pack()
gm = K.baked_material('Soldado', ims)
for o in lows:
    o.hide_render = False
    K.paint(o, o['color'])
    o.data.materials.clear(); o.data.materials.append(gm)
    zf.shade_smooth(o)
for o in hi_of.values():
    o.hide_render = True
zf.save(os.path.join(BUILD, 'soldier_baked.blend'))
print(f'FIN {time.time()-T0:.0f} s, {sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in lows)} triángulos')
