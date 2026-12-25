"""Materiales PBR (Principled BSDF + texturas procedurales) y horneado.

El color se guarda como VARIACIÓN alrededor de 0,8: el juego lo multiplica por el tinte de cada operador.
"""
import json

import bpy


class N:
    """Constructor de nodos."""

    def __init__(self, name):
        self.m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.t = self.m.node_tree
        self.t.nodes.clear()
        self.x = 0

    def __call__(self, kind, inputs=None, **props):
        n = self.t.nodes.new(kind)
        self.x += 1
        n.location = (-1800 + 190 * (self.x % 11), 500 - 260 * (self.x // 11))
        for k, v in props.items():
            setattr(n, k, v)
        for k, v in (inputs or {}).items():
            s = n.inputs[k]
            if isinstance(v, bpy.types.NodeSocket):
                self.t.links.new(v, s)
            else:
                s.default_value = v
        return n

    def math(self, op, a, b=0.0, c=0.0, clamp=False):
        return self('ShaderNodeMath', {0: a, 1: b, 2: c}, operation=op, use_clamp=clamp).outputs[0]

    def ramp(self, v, a, b, lo=0.0, hi=1.0):
        return self('ShaderNodeMapRange', {0: v, 1: a, 2: b, 3: lo, 4: hi}, interpolation_type='SMOOTHSTEP').outputs[0]

    def noise(self, co, scale, detail=4.0, rough=0.55, dist=0.0):
        return self('ShaderNodeTexNoise', {'Vector': co, 'Scale': scale, 'Detail': detail, 'Roughness': rough, 'Distortion': dist}).outputs[0]

    def mix(self, f, a, b):
        n = self('ShaderNodeMix', data_type='RGBA')
        for s, v in ((n.inputs[0], f), (n.inputs[6], a), (n.inputs[7], b)):
            if isinstance(v, bpy.types.NodeSocket):
                self.t.links.new(v, s)
            else:
                s.default_value = v
        return n.outputs[2]


def surface(name, rough, metal=0.0, kind='cloth', wear=0.0, dust=0.0, tint=(0.8, 0.8, 0.8), sss=0.0, zone=False):
    """kind: cloth | nylon | knit | leather | polymer | rubber | metal | steel | concrete | wood | paint"""
    n = N(name)
    co = n('ShaderNodeTexCoord').outputs['Object']
    geo = n('ShaderNodeNewGeometry')
    point = geo.outputs['Pointiness']
    ao = n('ShaderNodeAttribute', attribute_name='AO').outputs['Fac']
    big, mid = n.noise(co, 5.0, 5, 0.6), n.noise(co, 38.0, 5, 0.62)
    fine = n.noise(co, 420.0, 3, 0.7)
    edge = n.ramp(point, 0.515, 0.60)
    pit = n.ramp(point, 0.485, 0.42)
    # rotura del desgaste: solo parte de la arista pierde el acabado
    worn = n.math('MULTIPLY', edge, n.ramp(mid, 0.40, 0.62), clamp=True)
    val = n.math('ADD', 0.80, n.math('MULTIPLY', n.math('SUBTRACT', big, 0.5), 0.22))
    val = n.math('ADD', val, n.math('MULTIPLY', n.math('SUBTRACT', mid, 0.5), 0.16))
    r = n.math('ADD', rough, n.math('MULTIPLY', n.math('SUBTRACT', mid, 0.5), 0.18))
    height = None
    strength, dist = 0.25, 0.0006
    if kind in ('cloth', 'nylon', 'knit'):
        sc = {'cloth': 900.0, 'nylon': 620.0, 'knit': 760.0}[kind]
        wx = n('ShaderNodeTexWave', {'Vector': co, 'Scale': sc / 6.28, 'Distortion': 0.6}, bands_direction='DIAGONAL').outputs['Fac']
        val = n.math('ADD', val, n.math('MULTIPLY', n.math('SUBTRACT', fine, 0.5), 0.20))
        height = n.math('ADD', n.math('MULTIPLY', wx, 0.3), fine)
        val = n.math('ADD', val, n.math('MULTIPLY', edge, 0.14))  # los pliegues se destiñen
        strength = 0.22
    elif kind == 'leather':
        cell = n('ShaderNodeTexVoronoi', {'Vector': co, 'Scale': 420.0}, feature='DISTANCE_TO_EDGE').outputs['Distance']
        grain = n.ramp(cell, 0.0, 0.18)
        height = n.math('ADD', grain, n.math('MULTIPLY', mid, 0.6))
        val = n.math('MULTIPLY', val, n.math('ADD', 0.88, n.math('MULTIPLY', grain, 0.12)))
        strength = 0.35
    elif kind in ('polymer', 'rubber', 'paint'):
        height = n.noise(co, 1500.0 if kind != 'paint' else 260.0, 2, 0.6)
        strength = 0.18 if kind != 'paint' else 0.10
    elif kind == 'skin':  # poros y brillo irregular
        cell = n('ShaderNodeTexVoronoi', {'Vector': co, 'Scale': 900.0}, feature='DISTANCE_TO_EDGE').outputs['Distance']
        height = n.math('ADD', n.ramp(cell, 0.0, 0.22), n.math('MULTIPLY', fine, 0.5))
        val = n.math('ADD', 0.80, n.math('MULTIPLY', n.math('SUBTRACT', mid, 0.5), 0.10))
        strength, dist = 0.30, 0.0004
    elif kind == 'eye':
        val, r = n.math('ADD', 0.80, 0.0), n.math('ADD', rough, 0.0)
    elif kind == 'concrete':
        vor = n('ShaderNodeTexVoronoi', {'Vector': co, 'Scale': 90.0}).outputs['Distance']
        pores = n.ramp(vor, 0.02, 0.16)
        height = n.math('ADD', n.math('MULTIPLY', pores, 0.7), n.math('MULTIPLY', n.noise(co, 60.0, 8, 0.7), 1.2))
        val = n.math('MULTIPLY', val, n.math('ADD', 0.82, n.math('MULTIPLY', pores, 0.18)))
        strength, dist = 0.7, 0.003
    elif kind == 'wood':
        w = n('ShaderNodeTexWave', {'Vector': n('ShaderNodeMapping', {'Vector': co, 'Scale': (1.0, 1.0, 0.08)}).outputs[0], 'Scale': 14.0, 'Distortion': 5.0, 'Detail': 3.0}).outputs['Fac']
        height = n.math('ADD', w, n.math('MULTIPLY', fine, 0.5))
        val = n.math('MULTIPLY', val, n.math('ADD', 0.78, n.math('MULTIPLY', w, 0.22)))
        strength, dist = 0.4, 0.0012
    elif kind in ('metal', 'steel'):
        scr = n.noise(n('ShaderNodeMapping', {'Vector': co, 'Scale': (30.0, 900.0, 900.0)}).outputs[0], 1.0, 3, 0.6)
        r = n.math('ADD', r, n.math('MULTIPLY', n.math('SUBTRACT', scr, 0.5), 0.22))
        height = scr
        strength = 0.08
    # huecos oscuros, aristas gastadas y polvo hacia el suelo
    cav = n.math('MULTIPLY', n.math('SUBTRACT', 1.0, n.math('MULTIPLY', pit, 0.28)), n.ramp(ao, 0.0, 0.75, 0.62, 1.0))
    col = n('ShaderNodeCombineColor', {0: val, 1: val, 2: val}).outputs[0]
    base = n('ShaderNodeVectorMath', {0: col, 1: (tint[0] / 0.8, tint[1] / 0.8, tint[2] / 0.8)}, operation='MULTIPLY').outputs[0]
    base = n('ShaderNodeVectorMath', {0: base, 'Scale': cav}, operation='SCALE').outputs[0]
    if zone:  # color pintado por zonas (piel, ojos)
        z = n('ShaderNodeAttribute', attribute_name='zona').outputs['Color']
        base = n('ShaderNodeVectorMath', {0: base, 1: n('ShaderNodeVectorMath', {0: z, 'Scale': 1.25}, operation='SCALE').outputs[0]}, operation='MULTIPLY').outputs[0]
    if wear:
        base = n.mix(n.math('MULTIPLY', worn, wear), base, (1, 0.985, 0.96, 1))
        r = n.math('SUBTRACT', r, n.math('MULTIPLY', worn, 0.16 * wear))
    met = metal
    if dust:
        z = n('ShaderNodeSeparateXYZ', {0: co}).outputs[2]
        d = n.math('MULTIPLY', n.math('ADD', n.ramp(z, 0.75, 0.0), n.math('MULTIPLY', n.math('SUBTRACT', 1.0, ao), 0.35)), n.ramp(mid, 0.36, 0.66), clamp=True)
        d = n.math('MULTIPLY', d, dust)
        base = n.mix(d, base, (0.95, 0.84, 0.70, 1))
        r = n.math('ADD', r, n.math('MULTIPLY', d, 0.12))
    r = n.math('MINIMUM', n.math('MAXIMUM', r, 0.08), 1.0)
    bump = n('ShaderNodeBump', {'Height': height, 'Strength': strength, 'Distance': dist}).outputs[0] if height is not None else None
    p = n('ShaderNodeBsdfPrincipled', {'Base Color': base, 'Roughness': r, 'Metallic': met})
    if bump is not None:
        n.t.links.new(bump, p.inputs['Normal'])
    if sss:
        p.inputs['Subsurface Weight'].default_value = sss
        p.inputs['Subsurface Radius'].default_value = (1.0, 0.35, 0.2)
        p.inputs['Subsurface Scale'].default_value = 0.008
    out = n('ShaderNodeOutputMaterial', {0: p.outputs[0]})
    out.name = 'salida'
    # ramas de horneado: color y (AO, rugosidad, metal)
    e1 = n('ShaderNodeEmission', {0: base}); e1.name = 'horno_color'
    orm = n('ShaderNodeCombineColor', {0: n.ramp(ao, 0.0, 1.0), 1: r, 2: met}).outputs[0]
    e2 = n('ShaderNodeEmission', {0: orm}); e2.name = 'horno_orm'
    p.name = 'principled'
    return n.m


def route(mats, what):
    """what: principled | horno_color | horno_orm"""
    for m in mats:
        t = m.node_tree
        t.links.new(t.nodes[what].outputs[0], t.nodes['salida'].inputs[0])


def image(name, size, color=(0.5, 0.5, 1, 1), data=True):
    im = bpy.data.images.get(name)
    if im:
        bpy.data.images.remove(im)
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    im.generated_color = color
    im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    return im


def target(o, im):
    """Material con la imagen como destino del horneado."""
    for m in o.data.materials:
        t = m.node_tree
        n = t.nodes.get('destino') or t.nodes.new('ShaderNodeTexImage')
        n.name = 'destino'; n.image = im
        t.nodes.active = n
        for x in t.nodes:
            x.select = x == n


def hard(name, color, rough, metal, kind='metal', wear=0.0, bare=(0.36, 0.35, 0.335), dust=0.12, radius=0.0009, fill=True):
    """Superficie dura con color absoluto (lineal).

    El desgaste sale de comparar la normal con la del nodo Bevel (arista) y se rompe con ruido; la suciedad, de la
    oclusión ambiental. kind: alu | steel | bare | polymer | rubber | brass | paint | void
    """
    n = N(name)
    co = n('ShaderNodeTexCoord').outputs['Object']
    nor = n('ShaderNodeNewGeometry').outputs['Normal']
    big, mid = n.noise(co, 14.0, 5, 0.6), n.noise(co, 95.0, 5, 0.65)
    fine = n.noise(co, 700.0, 3, 0.65)
    def edge_of(r):
        b = n('ShaderNodeBevel', {'Radius': r}, samples=8).outputs[0]
        d = n('ShaderNodeVectorMath', {0: b, 1: nor}, operation='DOT_PRODUCT').outputs['Value']
        return n.math('SUBTRACT', 1.0, d), b
    e, rounded = edge_of(radius)
    e2, _ = edge_of(radius * 3.2)
    ao = n('ShaderNodeAmbientOcclusion', {'Distance': 0.035}, samples=12, only_local=False).outputs['AO']
    # hueco o saliente: solo se gastan las aristas que sobresalen
    out = n.ramp(ao, 0.35, 0.62)
    rub = n.math('ADD', n.math('MULTIPLY', mid, 0.6), n.math('MULTIPLY', big, 0.4))
    strong = n.math('MULTIPLY', n.ramp(e, 0.012, 0.10), n.ramp(rub, 0.40, 0.56))
    soft = n.math('MULTIPLY', n.ramp(e2, 0.01, 0.10), n.ramp(rub, 0.52, 0.64))
    worn = n.math('MULTIPLY', n.math('MULTIPLY', n.math('MAXIMUM', strong, n.math('MULTIPLY', soft, 0.55)), out), wear, clamp=True)
    # arañazos finos en dos direcciones
    scr = None
    if kind in ('alu', 'steel', 'bare', 'brass'):
        a = n.noise(n('ShaderNodeMapping', {'Vector': co, 'Scale': (60, 26, 1500), 'Rotation': (0.35, 0.2, 0.1)}).outputs[0], 1.0, 2, 0.5)
        b = n.noise(n('ShaderNodeMapping', {'Vector': co, 'Scale': (1300, 40, 30), 'Rotation': (0.1, 0.5, 0.3)}).outputs[0], 1.0, 2, 0.5)
        scr = n.math('MAXIMUM', n.ramp(a, 0.70, 0.78), n.ramp(b, 0.71, 0.79))
        worn = n.math('MAXIMUM', worn, n.math('MULTIPLY', n.math('MULTIPLY', scr, n.ramp(big, 0.45, 0.65)), 0.35 * min(1.0, wear)))
    val = n.math('ADD', 0.86, n.math('MULTIPLY', big, 0.28))
    val = n.math('MULTIPLY', val, n.math('ADD', 0.90, n.math('MULTIPLY', fine, 0.20)))
    base = n('ShaderNodeVectorMath', {0: tuple(color), 'Scale': val}, operation='SCALE').outputs[0]
    if kind == 'wood':       # veta a lo largo del arma, con poros oscuros
        up = bpy.context.scene.get('veta', 'y') == 'z'
        g = n.noise(n('ShaderNodeMapping', {'Vector': co, 'Scale': (150, 150, 9) if up else (150, 9, 150)}).outputs[0], 1.0, 4, 0.62)
        p = n.noise(n('ShaderNodeMapping', {'Vector': co, 'Scale': (1400, 1400, 60) if up else (1400, 60, 1400)}).outputs[0], 1.0, 2, 0.5)
        base = n.mix(n.ramp(g, 0.35, 0.68), base, (color[0] * 0.38, color[1] * 0.34, color[2] * 0.30, 1))
        base = n.mix(n.math('MULTIPLY', n.ramp(p, 0.60, 0.72), 0.6), base, (0.020, 0.010, 0.006, 1))
    r = n.math('ADD', rough, n.math('MULTIPLY', n.math('SUBTRACT', mid, 0.5), 0.22))
    r = n.math('ADD', r, n.math('MULTIPLY', n.math('SUBTRACT', big, 0.5), 0.16))
    height, strength, dist = fine, 0.10, 0.0002
    if kind == 'polymer':
        height = n.noise(co, 1700.0, 2, 0.6); strength, dist = 0.35, 0.00018
    elif kind == 'rubber':
        height = n.noise(co, 900.0, 2, 0.6); strength, dist = 0.35, 0.0002
    elif kind == 'grip':     # empuñadura: granallado grueso para que no resbale
        v = n('ShaderNodeTexVoronoi', {'Vector': co, 'Scale': 1150.0}, feature='F1').outputs['Distance']
        height = n.ramp(v, 0.55, 0.15); strength, dist = 0.75, 0.00045
        r = n.math('ADD', r, n.math('MULTIPLY', n.ramp(v, 0.2, 0.6), 0.08))
    met = metal
    m2 = bare if metal > 0.5 else tuple(min(1, c * 1.7 + 0.012) for c in color)
    base = n.mix(worn, base, (*m2, 1))
    r = n.math('ADD', n.math('MULTIPLY', r, n.math('SUBTRACT', 1.0, worn)), n.math('MULTIPLY', worn, 0.29 if metal > 0.5 else rough * 0.72))
    if metal > 0.5:
        met = n.math('ADD', metal, n.math('MULTIPLY', worn, 1.0 - metal))
    if dust:    # polvo y grasa seca en los rincones
        d = n.math('MULTIPLY', n.math('MULTIPLY', n.ramp(ao, 0.75, 0.25), n.ramp(mid, 0.35, 0.65)), dust * 2.2, clamp=True)
        base = n.mix(d, base, (0.085, 0.074, 0.058, 1))
        r = n.math('ADD', r, n.math('MULTIPLY', d, 0.35))
        met = n.math('MULTIPLY', met, n.math('SUBTRACT', 1.0, n.math('MULTIPLY', d, 0.7)))
    r = n.math('MINIMUM', n.math('MAXIMUM', r, 0.12), 1.0)
    bump = n('ShaderNodeBump', {'Height': height, 'Strength': strength, 'Distance': dist, 'Normal': rounded}).outputs[0]
    p = n('ShaderNodeBsdfPrincipled', {'Base Color': base, 'Roughness': r, 'Metallic': met, 'Normal': bump})
    s = n('ShaderNodeOutputMaterial', {0: p.outputs[0]}); s.name = 'salida'
    e1 = n('ShaderNodeEmission', {0: base}); e1.name = 'horno_color'
    orm = n('ShaderNodeCombineColor', {0: n.math('ADD', 0.3, n.math('MULTIPLY', 0.7, n.ramp(ao, 0.0, 0.85))), 1: r, 2: met}).outputs[0]
    e3 = n('ShaderNodeEmission', {0: orm}); e3.name = 'horno_orm'
    p.name = 'principled'
    return n.m


def gun():
    """Acabados del arma: acero pavonado con aristas gastadas, aluminio anodizado, polímero mate, goma y latón.

    La escena puede traer los suyos en `acabados`: {nombre: (color lineal, rugosidad, metal, tipo)}."""
    own = {k: hard('propio_' + k, tuple(c), r, m, t, 1.0 if m > 0.5 else 0.75) for k, (c, r, m, t) in json.loads(bpy.context.scene.get('acabados', '{}')).items()}
    return dict(dict(
        body=hard('anodizado', (0.098, 0.100, 0.103), 0.42, 0.92, 'alu', 1.0),
        dark=hard('anodizado_negro', (0.072, 0.071, 0.071), 0.46, 0.9, 'alu', 0.8),
        steel=hard('pavonado', (0.118, 0.125, 0.138), 0.33, 1.0, 'steel', 1.0),
        bare=hard('acero', (0.46, 0.45, 0.43), 0.26, 1.0, 'bare', 0.5, bare=(0.6, 0.59, 0.57)),
        poly=hard('polimero_oliva', (0.050, 0.054, 0.038), 0.70, 0.0, 'polymer', 0.75),
        grip=hard('polimero_grip', (0.046, 0.050, 0.035), 0.76, 0.0, 'grip', 0.6),
        pblack=hard('polimero_negro', (0.020, 0.020, 0.021), 0.62, 0.0, 'polymer', 0.7),
        mag=hard('fosfatado', (0.105, 0.108, 0.112), 0.46, 0.95, 'alu', 1.0),
        rubber=hard('goma_negra', (0.016, 0.016, 0.017), 0.88, 0.0, 'rubber', 0.3, dust=0.25),
        brass=hard('laton', (0.72, 0.47, 0.18), 0.28, 1.0, 'brass', 0.3, bare=(0.85, 0.62, 0.3), dust=0.0),
        copper=hard('cobre', (0.60, 0.28, 0.15), 0.32, 1.0, 'brass', 0.2, bare=(0.8, 0.45, 0.28), dust=0.0),
        void=hard('hueco', (0.006, 0.006, 0.006), 0.95, 0.0, 'rubber', 0.0, dust=0.0),
        wood=hard('nogal', (0.150, 0.066, 0.028), 0.48, 0.0, 'wood', 0.5),
        redhull=hard('cartucho', (0.300, 0.020, 0.014), 0.45, 0.0, 'polymer', 0.0, dust=0.0),
        tritium=hard('tritio', (0.250, 0.700, 0.300), 0.40, 0.0, 'rubber', 0.0, dust=0.0),
    ), **own)


def _finish(n, base, r, met, ao, bump):
    """Salidas comunes: Principled para verlo y dos emisiones para hornear color y oclusión/rugosidad/metal."""
    r = n.math('MINIMUM', n.math('MAXIMUM', r, 0.12), 1.0)
    p = n('ShaderNodeBsdfPrincipled', {'Base Color': base, 'Roughness': r, 'Metallic': met, 'Normal': bump}); p.name = 'principled'
    s = n('ShaderNodeOutputMaterial', {0: p.outputs[0]}); s.name = 'salida'
    e = n('ShaderNodeEmission', {0: base}); e.name = 'horno_color'
    orm = n('ShaderNodeCombineColor', {0: n.math('ADD', 0.25, n.math('MULTIPLY', 0.75, n.ramp(ao, 0.0, 0.9))), 1: r, 2: met}).outputs[0]
    e = n('ShaderNodeEmission', {0: orm}); e.name = 'horno_orm'
    return n.m


def _scale(n, col, k):
    return n('ShaderNodeVectorMath', {0: col, 'Scale': k}, operation='SCALE').outputs[0]


def concrete(name, stripes=False, bare=False):
    """Hormigón neutro (media 0,62: el juego lo tiñe con el color de cada mapa). `roto` marca las zonas partidas, con árido a la vista."""
    n = N(name)
    co = n('ShaderNodeTexCoord').outputs['Object']
    xyz = n('ShaderNodeSeparateXYZ', {0: co}).outputs
    big, mid, fine, grit = n.noise(co, 1.6, 5, 0.6), n.noise(co, 9.0, 5, 0.6), n.noise(co, 60.0, 4, 0.65), n.noise(co, 210.0, 3, 0.7)
    ao = n('ShaderNodeAmbientOcclusion', {'Distance': 0.22}, samples=12, only_local=False).outputs['AO']
    broken = 1.0 if bare else n('ShaderNodeSeparateColor', {0: n('ShaderNodeVertexColor', layer_name='roto').outputs[0]}).outputs[0]
    broken = n.math('MULTIPLY', broken, n.math('ADD', 0.72, n.math('MULTIPLY', fine, 0.5)), clamp=True)
    # superficie encofrada: manchas, chorreones y poros
    streak = n.noise(n('ShaderNodeMapping', {'Vector': co, 'Scale': (17, 17, 0.9)}).outputs[0], 1.0, 4, 0.6)
    val = n.math('ADD', 0.68, n.math('MULTIPLY', big, 0.38))
    val = n.math('MULTIPLY', val, n.math('ADD', 0.86, n.math('MULTIPLY', mid, 0.28)))
    val = n.math('MULTIPLY', val, n.math('ADD', 0.90, n.math('MULTIPLY', grit, 0.20)))
    val = n.math('MULTIPLY', val, n.math('SUBTRACT', 1.0, n.math('MULTIPLY', n.ramp(streak, 0.52, 0.74), 0.34)))
    pore = n('ShaderNodeTexVoronoi', {'Vector': co, 'Scale': 42.0, 'Randomness': 1.0}, feature='F1').outputs['Distance']
    pores = n.math('MULTIPLY', n.ramp(pore, 0.20, 0.10), n.ramp(mid, 0.50, 0.60))
    val = n.math('MULTIPLY', val, n.math('SUBTRACT', 1.0, n.math('MULTIPLY', pores, 0.45)))
    base = _scale(n, (0.70, 0.685, 0.655), val)
    r = n.math('ADD', 0.80, n.math('MULTIPLY', mid, 0.14))
    if stripes:     # banda de aviso pintada a brocha y saltada
        d = n.math('ADD', n.math('ADD', xyz[0], xyz[1]), xyz[2])
        black = n.ramp(n.math('ABSOLUTE', n.math('SUBTRACT', n.math('FRACT', n.math('DIVIDE', d, 0.375)), 0.5)), 0.243, 0.257)
        paint = n.mix(black, (0.86, 0.80, 0.62, 1), (0.055, 0.052, 0.050, 1))
        paint = _scale(n, paint, n.math('ADD', 0.72, n.math('MULTIPLY', big, 0.5)))
        chip = n.math('ADD', n.math('MULTIPLY', mid, 0.55), n.math('MULTIPLY', fine, 0.45))
        on = n.math('MULTIPLY', n.math('MULTIPLY', n.ramp(xyz[2], 0.395, 0.405), n.ramp(chip, 0.585, 0.545)), n.math('SUBTRACT', 1.0, broken))
        base = n.mix(on, base, paint)
        r = n.math('SUBTRACT', r, n.math('MULTIPLY', on, 0.22))
    # rotura: pasta clara con áridos de varios tonos
    v = n('ShaderNodeTexVoronoi', {'Vector': co, 'Scale': 62.0, 'Randomness': 1.0}, feature='F1')
    tone = n('ShaderNodeSeparateColor', {0: v.outputs['Color']}).outputs[0]
    stone = n.ramp(v.outputs['Distance'], 0.42, 0.30)
    agg = n.mix(n.math('MULTIPLY', stone, n.ramp(tone, 0.35, 0.5)), (0.66, 0.635, 0.59, 1), _scale(n, (0.62, 0.57, 0.50), n.math('ADD', 0.35, n.math('MULTIPLY', tone, 0.85))))
    agg = _scale(n, agg, n.math('ADD', 0.78, n.math('MULTIPLY', fine, 0.40)))
    base = n.mix(broken, base, agg)
    r = n.math('ADD', n.math('MULTIPLY', r, n.math('SUBTRACT', 1.0, broken)), n.math('MULTIPLY', broken, 0.94))
    # suciedad en los rincones y salpicaduras del suelo
    dirt = n.math('MULTIPLY', n.ramp(ao, 0.8, 0.25), 0.55)
    if not bare:
        dirt = n.math('MAXIMUM', dirt, n.math('MULTIPLY', n.ramp(n.math('ADD', xyz[2], n.math('MULTIPLY', mid, -0.35)), 0.10, -0.12), 0.62))
    base = n.mix(dirt, base, (0.20, 0.165, 0.12, 1))
    h = n.math('ADD', n.math('MULTIPLY', fine, 0.5), n.math('MULTIPLY', grit, 0.25))
    h = n.math('SUBTRACT', h, n.math('MULTIPLY', pores, 0.9))
    h = n.math('ADD', h, n.math('MULTIPLY', n.math('MULTIPLY', stone, broken), 0.7))
    bump = n('ShaderNodeBump', {'Height': h, 'Strength': 0.55, 'Distance': 0.0045}).outputs[0]
    return _finish(n, base, r, 0.0, ao, bump)


def wood(name, light, dark, paint=None, grey=0.5):
    """Tabla serrada. `veta` = coordenadas propias de cada tabla (a lo largo, ancho, grueso) y un número al azar."""
    n = N(name)
    a = n('ShaderNodeVertexColor', layer_name='veta')
    rnd = a.outputs['Alpha']
    co = n('ShaderNodeVectorMath', {0: a.outputs['Color'], 1: n('ShaderNodeCombineXYZ', {0: n.math('MULTIPLY', rnd, 37.0), 1: n.math('MULTIPLY', rnd, 11.0), 2: 0.0}).outputs[0]}, operation='ADD').outputs[0]
    m = lambda s: n('ShaderNodeMapping', {'Vector': co, 'Scale': s}).outputs[0]
    grain = n.noise(m((1.7, 34, 34)), 1.0, 5, 0.6, 0.9)
    fib = n.noise(m((7, 190, 190)), 1.0, 3, 0.6)
    blot = n.noise(m((2.2, 5, 5)), 1.0, 4, 0.6)
    crack = n.math('MULTIPLY', n.ramp(n.noise(m((1.1, 75, 75)), 1.0, 2, 0.4, 0.4), 0.335, 0.285), n.ramp(blot, 0.42, 0.56))
    ao = n('ShaderNodeAmbientOcclusion', {'Distance': 0.09}, samples=12, only_local=False).outputs['AO']
    base = n.mix(n.ramp(grain, 0.36, 0.64), (*dark, 1), (*light, 1))
    base = n.mix(n.math('MULTIPLY', n.ramp(blot, 0.40, 0.72), grey), base, (0.250, 0.222, 0.185, 1))
    base = _scale(n, base, n.math('MULTIPLY', n.math('ADD', 0.70, n.math('MULTIPLY', rnd, 0.55)), n.math('ADD', 0.80, n.math('MULTIPLY', fib, 0.40))))
    r = n.math('ADD', 0.80, n.math('MULTIPLY', fib, 0.12))
    if paint:
        nor = n('ShaderNodeNewGeometry').outputs['Normal']
        b = n('ShaderNodeBevel', {'Radius': 0.007}, samples=8).outputs[0]
        edge = n.math('SUBTRACT', 1.0, n('ShaderNodeVectorMath', {0: b, 1: nor}, operation='DOT_PRODUCT').outputs['Value'])
        obj = n('ShaderNodeTexCoord').outputs['Object']
        rub, small = n.noise(obj, 11.0, 5, 0.6), n.noise(obj, 60.0, 4, 0.6)
        mixr = n.math('ADD', n.math('MULTIPLY', rub, 0.55), n.math('MULTIPLY', small, 0.45))
        chip = n.math('MAXIMUM', n.math('MULTIPLY', n.ramp(edge, 0.01, 0.12), n.ramp(mixr, 0.44, 0.54)), n.ramp(n.math('ADD', mixr, n.math('MULTIPLY', fib, 0.16)), 0.665, 0.70))
        coat = _scale(n, tuple(paint), n.math('MULTIPLY', n.math('ADD', 0.72, n.math('MULTIPLY', blot, 0.55)), n.math('MULTIPLY', n.math('ADD', 0.88, n.math('MULTIPLY', rnd, 0.24)), n.math('ADD', 0.86, n.math('MULTIPLY', fib, 0.28)))))
        base = n.mix(chip, coat, base)
        r = n.math('SUBTRACT', r, n.math('MULTIPLY', n.math('SUBTRACT', 1.0, chip), 0.10))
    base = n.mix(n.math('MULTIPLY', crack, 0.8), base, (0.022, 0.016, 0.011, 1))
    base = n.mix(n.math('MULTIPLY', n.ramp(ao, 0.75, 0.2), 0.6), base, (0.045, 0.036, 0.026, 1))
    h = n.math('SUBTRACT', n.math('ADD', n.math('MULTIPLY', fib, 0.5), n.math('MULTIPLY', grain, 0.8)), n.math('MULTIPLY', crack, 1.4))
    bump = n('ShaderNodeBump', {'Height': h, 'Strength': 0.55, 'Distance': 0.0022}).outputs[0]
    return _finish(n, base, r, 0.0, ao, bump)


def jute(name):
    n = N(name)
    a = n('ShaderNodeVertexColor', layer_name='veta')
    rnd = a.outputs['Alpha']; co = n('ShaderNodeTexCoord').outputs['Object']
    m = lambda s: n('ShaderNodeMapping', {'Vector': a.outputs['Color'], 'Scale': s}).outputs[0]
    warp, weft = n.noise(m((24, 330, 0)), 1.0, 2, 0.5), n.noise(m((330, 24, 0)), 1.0, 2, 0.5)
    weave = n.math('ADD', n.math('MULTIPLY', warp, 0.5), n.math('MULTIPLY', weft, 0.5))
    big, mid = n.noise(co, 3.5, 5, 0.6), n.noise(co, 22.0, 5, 0.65)
    ao = n('ShaderNodeAmbientOcclusion', {'Distance': 0.12}, samples=12, only_local=False).outputs['AO']
    base = n.mix(n.ramp(big, 0.35, 0.65), (0.300, 0.232, 0.135, 1), (0.415, 0.338, 0.215, 1))
    base = _scale(n, base, n.math('MULTIPLY', n.math('ADD', 0.78, n.math('MULTIPLY', rnd, 0.40)), n.math('ADD', 0.62, n.math('MULTIPLY', weave, 0.76))))
    base = n.mix(n.math('MULTIPLY', n.ramp(mid, 0.56, 0.70), 0.45), base, (0.150, 0.112, 0.068, 1))
    base = n.mix(n.math('MULTIPLY', n.ramp(ao, 0.70, 0.15), 0.75), base, (0.055, 0.042, 0.028, 1))
    bump = n('ShaderNodeBump', {'Height': n.math('ADD', weave, n.math('MULTIPLY', mid, 0.5)), 'Strength': 0.6, 'Distance': 0.0025}).outputs[0]
    return _finish(n, base, n.math('ADD', 0.88, n.math('MULTIPLY', weave, 0.10)), 0.0, ao, bump)


def rust(name):
    n = N(name)
    co = n('ShaderNodeTexCoord').outputs['Object']
    mid, fine = n.noise(co, 38.0, 5, 0.65), n.noise(co, 260.0, 4, 0.65)
    ao = n('ShaderNodeAmbientOcclusion', {'Distance': 0.03}, samples=12, only_local=False).outputs['AO']
    base = n.mix(n.ramp(mid, 0.36, 0.62), (0.055, 0.030, 0.021, 1), (0.215, 0.088, 0.036, 1))
    base = _scale(n, base, n.math('ADD', 0.65, n.math('MULTIPLY', fine, 0.7)))
    bump = n('ShaderNodeBump', {'Height': fine, 'Strength': 0.5, 'Distance': 0.0012}).outputs[0]
    return _finish(n, base, n.math('ADD', 0.78, n.math('MULTIPLY', fine, 0.2)), 0.15, ao, bump)


def props():
    """Acabados de los elementos del mapa."""
    return dict(
        hormigon=concrete('hormigon'), barrera=concrete('hormigon_pintado', stripes=True), roto=concrete('hormigon_roto', bare=True),
        madera=wood('madera_pino', (0.305, 0.215, 0.128), (0.165, 0.102, 0.054)),
        madera_vieja=wood('madera_vieja', (0.235, 0.166, 0.100), (0.128, 0.082, 0.046), grey=0.75),
        oliva=wood('madera_oliva', (0.300, 0.195, 0.100), (0.170, 0.098, 0.046), paint=(0.098, 0.106, 0.054)),
        plantilla=wood('plantilla', (0.300, 0.195, 0.100), (0.170, 0.098, 0.046), paint=(0.62, 0.56, 0.38)),
        hierro=hard('hierro_pintado', (0.040, 0.042, 0.034), 0.46, 0.55, 'steel', 1.6, bare=(0.30, 0.28, 0.25), dust=0.3, radius=0.0022),
        oxido=rust('oxido'), yute=jute('yute'), cuerda=jute('cuerda'))
