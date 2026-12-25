"""Lotes de objetos de superficie dura con un solo atlas (accesorios, equipo, rachas, dianas): registro de piezas.

    p = Pack('equipo', finishes=dict(verde=((0.05, 0.06, 0.03), 0.6, 0.0, 'polymer')))
    p.part('granada_cuerpo', 'frag', 'verde', f)      # f(hi) devuelve la pieza en alta (True) o de juego (False)
    p.save()

Cada `grupo` es una malla del GLB. Todos se describen en su propio origen; `pack.py` los separa en la escena para que al
hornear no se hagan sombra y `hard_export.py` los devuelve a su sitio. Después: `bash tools/blender/pack.sh <lote>`.
"""
import json
import os
import time

import bpy
import zf
import hard as H


class Pack:
    def __init__(self, name, finishes=None, step=1.0):
        self.name, self.step, self.t0 = name, step, time.time()
        zf.reset()
        bpy.context.scene['acabados'] = json.dumps(finishes or {})
        self.HC, self.LC = zf.collection('Alta'), zf.collection('Juego')
        self.groups, self.rows = [], []

    def part(self, name, group, mat, f, bev=0.0008, low_bev=True, seg=3, angle=32, engrave=None, density=1.0, ex=0.0025):
        """density: texels por metro respecto al resto; ex: cuánto se separa la malla de juego al hornear (m)."""
        if group not in self.groups:
            self.groups.append(group)
        ox = self.step * self.groups.index(group)
        for hi in (True, False):
            o = f(hi)
            if o is None:
                return
            if bev:
                H.bevel(o, hi, bev, seg, angle, low_bev)
            if hi and engrave:
                H.engrave(o, engrave())
            v = H.volume(o); n = sum(len(p.vertices) - 2 for p in o.data.polygons)
            zf.place(o, (ox, 0, 0))
            o.name = o.data.name = name + ('.hi' if hi else '.low')
            for c in list(o.users_collection):
                c.objects.unlink(o)
            (self.HC if hi else self.LC).objects.link(o)
            for k, x in dict(part=name, group=group, mat=mat, ox=ox, density=density, ex=ex).items():
                o[k] = x
            o.hide_render = not hi
            if hi:
                nh, vh = n, v
        if not 0.5 < vh / v < 2:
            raise RuntimeError(f'{name}: la pieza en alta no se parece a la de juego ({vh:.2e} / {v:.2e} m3)')
        self.rows.append((group, nh, n))

    def save(self):
        for g in self.groups:
            print(f'LOTE {g}: {sum(r[1] for r in self.rows if r[0] == g)} -> {sum(r[2] for r in self.rows if r[0] == g)} triángulos')
        zf.save(os.path.join(zf.ROOT, 'art', 'build', self.name + '.blend'))
        print(f'FIN {len(self.rows)} piezas, {time.time()-self.t0:.0f} s', flush=True)
