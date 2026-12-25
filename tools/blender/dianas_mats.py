"""Acabados de las dianas y puente hacia los pasos comunes, que los piden con `materials.gun()`.

    blender -b --factory-startup -P tools/blender/dianas_mats.py -- paso=hard_bake.py blend=dianas size=2048 ...
    blender -b --factory-startup -P tools/blender/dianas_mats.py -- paso=preview_parts.py blend=dianas solo=cuerpo ...

Llevan más de lo que admite `finishes`: anillos de tiro pintados, desconchones, impactos viejos y polvo del suelo.
"""
import os
import runpy
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy
import materials as M
import zf

STEP = 3.0          # separación de los grupos en la escena (dianas.py)
WHITE, BLACK, RED = (0.56, 0.54, 0.48, 1), (0.030, 0.030, 0.032, 1), (0.42, 0.030, 0.018, 1)
STEEL, LEAD = (0.33, 0.325, 0.31, 1), (0.15, 0.15, 0.155, 1)

_gun = M.gun


class Paint(M.N):
    """Añade capas a un material de `hard()` ya hecho, sin rehacerlo."""

    def __init__(self, m, ox=0.0):
        self.m, self.t, self.x = m, m.node_tree, 60
        p = self.t.nodes['principled']
        self.p = p
        self.orm = self.t.nodes['horno_orm'].inputs[0].links[0].from_node
        co = self('ShaderNodeSeparateXYZ', {0: self('ShaderNodeTexCoord').outputs['Object']}).outputs
        self.gx = self.math('SUBTRACT', self.math('MULTIPLY', co[0], -1.0), ox)
        self.gy, self.gz = co[2], self.math('MULTIPLY', co[1], -1.0)
        nor = self('ShaderNodeSeparateXYZ', {0: self('ShaderNodeNewGeometry').outputs['Normal']}).outputs
        self.front = self.ramp(self.math('MULTIPLY', nor[1], -1.0), 0.35, 0.75)
        self.co = self('ShaderNodeCombineXYZ', {0: self.gx, 1: self.gy, 2: self.gz}).outputs[0]
        self.flat = self('ShaderNodeCombineXYZ', {0: self.gx, 1: self.gy, 2: 0.0}).outputs[0]
        self.color = p.inputs['Base Color'].links[0].from_socket
        self.rough = p.inputs['Roughness'].links[0].from_socket
        l = p.inputs['Metallic'].links
        self.metal = l[0].from_socket if l else p.inputs['Metallic'].default_value

    def over(self, f, color, rough=None, metal=None):
        self.color = self.mix(f, self.color, color)
        k = self.math('SUBTRACT', 1.0, f)
        if rough is not None:
            self.rough = self.math('ADD', self.math('MULTIPLY', self.rough, k), self.math('MULTIPLY', f, rough))
        if metal is not None:
            self.metal = self.math('ADD', self.math('MULTIPLY', self.metal, k), self.math('MULTIPLY', f, metal))

    def mul(self, a, b):
        return self.math('MULTIPLY', a, b, clamp=True)

    def dist(self, cx, cy):
        a, b = self.math('SUBTRACT', self.gx, cx), self.math('SUBTRACT', self.gy, cy)
        return self.math('SQRT', self.math('ADD', self.math('MULTIPLY', a, a), self.math('MULTIPLY', b, b)))

    def chips(self, a=0.53, b=0.57, scale=34.0):
        """1 donde la pintura aguanta."""
        big, mid = self.noise(self.co, scale * 0.35, 3, 0.6), self.noise(self.co, scale * 2.4, 5, 0.7)
        return self.ramp(self.math('ADD', self.math('MULTIPLY', big, 0.55), self.math('MULTIPLY', mid, 0.45)), b, a)

    def rings(self, d, bands, keep):
        """bands: (radio interior, exterior, color)."""
        w = self.math('ADD', d, self.math('MULTIPLY', self.math('SUBTRACT', self.noise(self.co, 60.0, 2, 0.5), 0.5), 0.002))
        for r0, r1, c in bands:
            k = self.ramp(w, r1 + 0.0006, r1 - 0.0006)
            if r0:
                k = self.mul(k, self.ramp(w, r0 - 0.0006, r0 + 0.0006))
            self.over(self.mul(self.mul(k, keep), self.front), c)

    def hits(self, scale, share, r, core, halo, near=None, reach=0.1, metal=None):
        """Impactos viejos: uno por celda en una parte de ellas, más cerca de `near`."""
        v = self('ShaderNodeTexVoronoi', {'Vector': self.flat, 'Scale': scale, 'Randomness': 1.0}, feature='F1', voronoi_dimensions='2D')
        rnd = self('ShaderNodeSeparateColor', {0: v.outputs['Color']}).outputs
        lim = 1.0 - share
        if near is not None:
            lim = self.math('ADD', lim, self.math('MULTIPLY', self.ramp(near, reach * 0.3, reach), share * 0.8))
        on = self.mul(self.math('GREATER_THAN', rnd[0], lim), self.front)
        d = self.math('DIVIDE', v.outputs['Distance'], scale)
        d = self.math('ADD', d, self.math('MULTIPLY', self.math('SUBTRACT', self.noise(self.co, 260.0, 3, 0.6), 0.5), r * 0.9))
        d = self.math('DIVIDE', d, self.math('ADD', 0.75, self.math('MULTIPLY', rnd[1], 0.5)))
        self.over(self.mul(on, self.ramp(d, r * 2.5, r * 1.2)), halo, 0.55, metal)
        self.over(self.mul(on, self.ramp(d, r * 1.05, r * 0.7)), core, 0.8)
        # cráter con reborde levantado
        h = self.math('SUBTRACT', self.math('MULTIPLY', self.ramp(d, r * 1.9, r * 1.1), 0.35), self.ramp(d, r * 1.1, r * 0.35))
        b = self('ShaderNodeBump', {'Height': self.math('MULTIPLY', on, h), 'Strength': 1.0, 'Distance': 0.0025})
        self.t.links.new(self.p.inputs['Normal'].links[0].from_socket, b.inputs['Normal'])
        self.t.links.new(b.outputs[0], self.p.inputs['Normal'])

    def dust(self, top=0.42, k=0.6):
        """Tierra salpicada desde el suelo."""
        n = self.noise(self.co, 11.0, 5, 0.65)
        f = self.ramp(self.math('ADD', self.gy, self.math('MULTIPLY', self.math('SUBTRACT', n, 0.5), 0.45)), top, -0.05)
        self.over(self.mul(f, k), (0.135, 0.105, 0.070, 1), 0.9, 0.0)

    def done(self):
        t = self.t
        for s in (t.nodes['horno_color'].inputs[0], self.p.inputs['Base Color']):
            t.links.new(self.color, s)
        for v, a, b in ((self.rough, self.p.inputs['Roughness'], self.orm.inputs[1]), (self.metal, self.p.inputs['Metallic'], self.orm.inputs[2])):
            if isinstance(v, bpy.types.NodeSocket):
                t.links.new(v, a); t.links.new(v, b)
        return self.m


def gun():
    H = M.hard
    r = {}
    # espuma balística de brazos, piernas y torso
    m = Paint(H('d_goma', (0.082, 0.088, 0.084), 0.84, 0.0, 'polymer', 0.55, radius=0.004, dust=0.2))
    m.over(m.mul(m.ramp(m.noise(m.co, 5.0, 4, 0.6), 0.5, 0.68), 0.35), (0.125, 0.125, 0.115, 1))
    m.hits(13.0, 0.30, 0.0045, (0.014, 0.014, 0.015, 1), (0.18, 0.18, 0.17, 1))
    m.dust(); r['goma'] = m.done()
    # chapa del pecho: blanco con anillos negros y centro rojo
    m = Paint(H('d_pecho', WHITE[:3], 0.55, 0.0, 'paint', 0.3, radius=0.003, dust=0.12))
    k, d = m.chips(0.56, 0.60), m.dist(0, 1.285)
    m.rings(d, [(0, 0.030, RED), (0.052, 0.074, BLACK), (0.098, 0.120, BLACK)], k)
    m.over(m.math('SUBTRACT', 1.0, m.chips(0.60, 0.615, 40.0)), STEEL, 0.38, 0.9)
    m.hits(24.0, 0.62, 0.0058, LEAD, STEEL, d, 0.17, 0.9)
    r['pecho'] = m.done()
    # placa del vientre: ocre con un anillo
    m = Paint(H('d_vientre', (0.42, 0.250, 0.045), 0.66, 0.0, 'polymer', 0.35, radius=0.003, dust=0.15))
    k, d = m.chips(0.55, 0.59), m.dist(0, 0.968)
    m.rings(d, [(0, 0.022, BLACK), (0.050, 0.070, BLACK)], k)
    m.hits(20.0, 0.45, 0.0052, (0.018, 0.016, 0.014, 1), (0.55, 0.42, 0.18, 1), d, 0.16)
    r['vientre'] = m.done()
    # cabeza de espuma naranja y disco de acero de la cara
    m = Paint(H('d_cabeza', (0.40, 0.098, 0.018), 0.80, 0.0, 'polymer', 0.5, radius=0.004, dust=0.2), STEP)
    m.over(m.math('MULTIPLY', m.math('SUBTRACT', 1.0, m.chips(0.55, 0.60)), 0.55), (0.23, 0.085, 0.03, 1))
    m.hits(20.0, 0.35, 0.0046, (0.02, 0.014, 0.012, 1), (0.42, 0.20, 0.09, 1))
    r['naranja'] = m.done()
    m = Paint(H('d_cara', WHITE[:3], 0.5, 0.0, 'paint', 0.3, radius=0.003, dust=0.1), STEP)
    k, d = m.chips(0.57, 0.61), m.dist(0, 1.645)
    m.rings(d, [(0, 0.024, RED), (0.048, 0.068, RED)], k)
    m.over(m.math('SUBTRACT', 1.0, m.chips(0.60, 0.615, 44.0)), STEEL, 0.36, 0.9)
    m.hits(30.0, 0.62, 0.0052, LEAD, STEEL, d, 0.12, 0.9)
    r['cara'] = m.done()
    # soporte: chapa pintada, aviso amarillo y negro, fundición y carril
    m = Paint(H('d_base', (0.060, 0.072, 0.050), 0.60, 0.0, 'paint', 1.0, radius=0.003, dust=0.3))
    m.over(m.math('SUBTRACT', 1.0, m.chips(0.585, 0.61, 30.0)), (0.17, 0.115, 0.075, 1), 0.7, 0.4)
    m.dust(0.10, 0.55); r['base'] = m.done()
    m = Paint(H('d_aviso', (0.55, 0.34, 0.025), 0.58, 0.0, 'paint', 0.6, radius=0.003, dust=0.25))
    s = m.math('FRACT', m.math('DIVIDE', m.math('ADD', m.math('ADD', m.gx, m.gy), 90.0), 0.09))
    m.over(m.mul(m.ramp(m.math('ABSOLUTE', m.math('SUBTRACT', s, 0.5)), 0.243, 0.257), m.chips(0.57, 0.6)), BLACK)
    m.dust(0.12, 0.45); r['aviso'] = m.done()
    r['hierro'] = H('d_hierro', (0.115, 0.108, 0.100), 0.74, 0.35, 'alu', 0.6, radius=0.003, dust=0.35)
    r['carril'] = H('d_carril', (0.150, 0.085, 0.052), 0.72, 0.35, 'alu', 0.8, bare=(0.40, 0.39, 0.37), radius=0.003, dust=0.3)
    m = Paint(H('d_bota', (0.040, 0.039, 0.036), 0.80, 0.0, 'rubber', 0.5, radius=0.003, dust=0.25))
    m.dust(0.16, 0.5); r['bota'] = m.done()
    r['correa'] = H('d_correa', (0.030, 0.032, 0.030), 0.85, 0.0, 'rubber', 0.3, radius=0.002, dust=0.2)
    return dict(_gun(), **r)


M.gun = gun
if __name__ == '__main__':
    runpy.run_path(os.path.join(HERE, zf.arg('paso')), run_name='__main__')
