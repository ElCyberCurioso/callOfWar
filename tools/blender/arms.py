"""Brazos en primera persona, paso 1: mangas con tela simulada, guantes, reloj y parche.  -> art/build/arms.blend

Misma pose de enlace que client/src/render/avatar/fpArms.ts: cada brazo cuelga recto desde el hombro (y=0), codo en
-UA y muñeca en -UA-FA. El derecho está en x=+SEP y el izquierdo en x=-SEP para poder verlos por separado.
"""
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import zf
import gear as G
import hand
from cloth import cloth
from gear import Wrap, binding, both, crumple, g, slab, stitch

T0 = time.time()
zf.reset()
UA, FA, SEP = 0.42, 0.40, 0.40
W = UA + FA
POLY, POLYG, RUB, GLASS, STEEL = (0.050, 0.050, 0.052), (0.10, 0.10, 0.102), (0.036, 0.036, 0.037), (0.004, 0.005, 0.006), (0.16, 0.16, 0.165)
C, U = zf.collection('Cuerpo'), zf.collection('Uniforme')

# distancia desde el hombro, semiejes
BODY = [(-0.030, 0.024), (-0.015, 0.038), (0.0, 0.046), (0.10, 0.047), (0.21, 0.045), (0.33, 0.041), (0.40, 0.040), (0.46, 0.0425), (0.52, 0.0415), (0.60, 0.0375), (0.68, 0.0325), (0.76, 0.0285), (0.83, 0.0275)]


def rows(o, cuff):
    out = []
    for s, r in BODY:
        k = o + (cuff - o) * zf.smoothstep(0.60, 0.77, s)
        out.append((s, r + k, r * 1.07 + k, r * 1.07 + k, 0, 0, 2))
    return out


arm = zf.join([zf.loft(f'brazo_{k}', rows(0, 0), (SEP * k, 0, 0), (0, -1, 0), (1, 0, 0), coll=C) for k in (1, -1)], 'Brazo')
zf.voxel(arm, 0.006, 4)
sleeve = zf.join([zf.loft(f'manga_{k}', rows(0.0145, 0.0105), (SEP * k, 0, 0), (0, -1, 0), (1, 0, 0), coll=U) for k in (1, -1)], 'Manga')
zf.voxel(sleeve, 0.0115, 4)
p = zf.coords(sleeve)
zf.delete_where(sleeve, (p[:, 1] > 0.012) | (p[:, 1] < -0.8035))
arm.modifiers.new('Collision', 'COLLISION')
arm.collision.thickness_outer = 0.0025; arm.collision.cloth_friction = 14
WATCH = -(W - 0.092)


def masks(p):
    pin = zf.smoothstep(-0.03, -0.01, p[:, 1])
    cuff = 1 - zf.smoothstep(-0.772, -0.758, p[:, 1])
    pin = np.maximum(pin, cuff); pinch = 0.002 * cuff
    left = p[:, 0] < 0
    # el reloj y las correas aprietan la tela
    b = np.exp(-((p[:, 1] - WATCH) / 0.026) ** 4) * left
    b[b < 0.15] = 0
    return np.maximum(pin, b), pinch + 0.0062 * b


cloth(sleeve, masks, 0.070, 11, amp=0.0045, frames=int(zf.arg('frames', '45')))
arm.modifiers.clear()
print(f'MANGAS {time.time()-T0:.0f} s', flush=True)

# ---------------------------------------------------------------- puños, reloj y parche
S1, S2 = (0.0009, 0.009), (0.0012, 0.011)


def put_all(side, first):
    for q in G.PARTS[first:]:
        for o in (q['hi'], q['low']):
            zf.set_coords(o, zf.coords(o) + np.array([SEP * side, 0, 0]))


for side in (1, -1):
    t = 'R' if side > 0 else 'L'
    first = len(G.PARTS)
    axis = dict(axis=(0, 1, 0), right=(1, 0, 0))
    cf = Wrap(0.0390, 0.0412, 0.0412, 2, origin=(0, -0.786, 0), **axis)
    slab(f'puno_{t}', cf, 0, 0, cf.L - 0.0006, 0.034, 0.0021, mat='uniform', color=0.95, base=-0.0002, edge=0.0016, step=S1, weight='manga',
         relief=both(stitch([('v', 0.0135, -1, 1), ('v', 0.0105, -1, 1), ('v', -0.0135, -1, 1)], 0.0006, 0.0008), crumple(60 + side, 0.0006, 40, 160)))
    # trabilla del puño con velcro
    uc = side * cf.L * 0.30
    slab(f'trabilla_{t}', cf, uc, 0, 0.062, 0.021, 0.0019, mat='uniform', color=0.88, base=0.0020, edge=0.0014, step=S1, weight='manga', relief=both(binding(0.062, 0.021, 0.0022, 0.0004), crumple(70 + side, 0.0004, 60, 200)))
    slab(f'velcro_{t}', cf, uc + side * 0.022, 0, 0.022, 0.0180, 0.0012, mat='gear', color=POLYG, base=0.0036, edge=0.0008, step=S1, weight='manga')
    if side > 0:
        # panel de velcro con el parche de la unidad en el antebrazo
        fw = Wrap(0.0560, 0.0585, 0.0585, 2, origin=(0, -0.545, 0), **axis)
        u = fw.L * 0.045
        slab('panel_R', fw, u, 0, 0.066, 0.086, 0.0030, mat='uniform', color=0.80, base=-0.0012, edge=0.0018, step=S1, weight='manga', round_corner=0.004, relief=binding(0.066, 0.086, 0.0040, 0.0007))
        chev = lambda u, v: 0.0008 * sum((np.abs(v - c + np.abs(u) * 0.55) < 0.0036) & (np.abs(u) < 0.019) for c in (0.016, 0.002, -0.012))
        slab('parche_R', fw, u, 0, 0.052, 0.068, 0.0020, mat='accent', color=0.85, base=0.0016, edge=0.0012, step=S1, weight='manga', round_corner=0.004, relief=both(binding(0.052, 0.068, 0.0030, 0.0009), chev))
    else:
        # ordenador de muñeca: caja de polímero, bisel atornillado, cristal y pulsadores
        ww = Wrap(0.0405, 0.0432, 0.0432, 2, origin=(0, WATCH, 0), **axis)
        u = -ww.L * 0.200
        for dy in (-0.0165, 0.0165):
            slab(f'correa_{dy}_L', ww, u + ww.L / 2, dy, ww.L - 0.030, 0.0150, 0.0024, mat='gear', color=RUB, base=0.0002, edge=0.0012, step=S1, weight='manga',
                 relief=both(binding(9, 0.0150, 0.0020, 0.0004), lambda a, b: -0.0007 * (np.abs(np.mod(a, 0.007) - 0.0035) < 0.0011) * (np.abs(b) < 0.0032)))
        slab('hebilla_L', ww, u + ww.L * 0.5, 0, 0.016, 0.0500, 0.0036, mat='metal', color=STEEL, base=0.0020, edge=0.0012, step=S1, weight='manga')
        flat = 0.055   # la caja es casi plana aunque siga la curva del brazo
        case = lambda a, b: flat * 0 + a * a * 9.5
        slab('reloj_caja', ww, u, 0, 0.0480, 0.0580, 0.0130, mat='gear', color=POLY, base=0.0006, edge=0.0035, step=S1, weight='manga', round_corner=0.009, relief=case)
        slab('reloj_bisel', ww, u, 0, 0.0410, 0.0500, 0.0026, mat='gear', color=POLYG, base=0.0128, edge=0.0014, step=(0.0007, 0.007), weight='manga', round_corner=0.007,
             relief=both(case, lambda a, b: -0.0022 * (np.maximum(np.abs(a) - 0.0145, np.abs(b) - 0.0185) < 0), lambda a, b: -0.0009 * ((np.abs(a) - 0.0172) ** 2 + (np.abs(b) - 0.0215) ** 2 < 0.0013 ** 2)))
        slab('reloj_cristal', ww, u, 0, 0.0288, 0.0368, 0.0008, mat='glass', color=GLASS, base=0.0140, edge=0.0004, step=(0.0009, 0.006), weight='manga', relief=case)
        slab('reloj_barra', ww, u - 0.001, 0.0110, 0.0190, 0.0030, 0.0003, mat='accent', color=0.9, base=0.0148, edge=0.0002, step=(0.0009, 0.006), weight='manga', relief=case)
        for i, (a, b, q) in enumerate(((-0.004, 0.0035, 0.013), (-0.0065, -0.0025, 0.008), (0.002, -0.0085, 0.020))):
            slab(f'reloj_dato_{i}', ww, u + a, b, q, 0.0022, 0.0003, mat='gear', color=(0.34, 0.37, 0.36), base=0.0148, edge=0.0002, step=(0.0009, 0.006), weight='manga', relief=case)
        for i, (a, b) in enumerate(((0.0252, 0.014), (0.0252, -0.014), (-0.0252, 0.0))):
            slab(f'reloj_boton_{i}', ww, u + a, b, 0.0050, 0.0100, 0.0070, mat='metal', color=STEEL, base=0.0050, edge=0.0010, step=(0.0008, 0.005), weight='manga', relief=case)
    put_all(side, first)

for side in (1, -1):
    hand.build(G, 'mano_R' if side > 0 else 'mano_L', side, (SEP * side, -W + (0.010 if side > 0 else 0), 0), np.eye(3), curl=1.0 if side > 0 else 0.95,
               angles=(-0.25, -1.75, -2.9) if side > 0 else (-0.45, -1.5, -2.5), tris=5200, weight='mano', scale=1.04, detail=2.0, trigger=side > 0, vox=0.00095)
print(f'PIEZAS {time.time()-T0:.0f} s', flush=True)

HC, LC = zf.collection('Brazos_alta'), zf.collection('Brazos_juego')
sleeve.name = 'Manga.hi'; zf.shade_smooth(sleeve)
low = sleeve.copy(); low.data = sleeve.data.copy(); low.name = 'Manga.low'; bpy.context.scene.collection.objects.link(low)
m = low.modifiers.new('Decimate', 'DECIMATE'); m.ratio = 9000 / sum(len(q.vertices) - 2 for q in low.data.polygons)
zf.apply_mods(low); zf.shade_smooth(low)
G.PARTS.insert(0, dict(name='Manga', hi=sleeve, low=low, mat='uniform', color=(1, 1, 1), weight='manga', unwrap=False))
for q in G.PARTS:
    for o, c in ((q['hi'], HC), (q['low'], LC)):
        for x in list(o.users_collection):
            x.objects.unlink(o)
        c.objects.link(o)
        o.name = q['name'] + ('.hi' if c is HC else '.low')
        o['part'], o['mat'], o['color'], o['group'], o['unwrap'] = q['name'], q['mat'], list(q['color']), q['weight'], q['unwrap']
zf.save(os.path.join(zf.ROOT, 'art', 'build', 'arms.blend'))
print(f'BRAZOS {len(G.PARTS)} piezas, {sum(sum(len(f.vertices)-2 for f in q["low"].data.polygons) for q in G.PARTS)} triángulos de juego, {time.time()-T0:.0f} s')
