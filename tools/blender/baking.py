"""Empaquetado de UV y horneado de alta a baja, común a soldado, arma y props."""
import time

import bmesh
import bpy
import numpy as np
import zf
import materials as M


def smart_uv(o, angle=1.15):
    zf.activate(o)
    if not o.data.uv_layers.get('UVMap'):
        o.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=angle, island_margin=0.004, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def drop_slivers(o, area=1e-10):
    """Quita los triángulos sin superficie que dejan los booleanos: al igualar densidades, uno solo encoge el mapa entero."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    bad = [f for f in bm.faces if f.calc_area() < area]
    if bad:
        bmesh.ops.delete(bm, geom=bad, context='FACES_ONLY'); bm.to_mesh(o.data)
    bm.free()
    return len(bad)


def tame_islands(lows, limit=2.5):
    """Encoge las islas mucho más largas en el mapa que en la pieza. Una astilla sin apenas superficie sale enorme al igualar
    densidades por área, y al empaquetar deja sin sitio a todas las demás."""
    found = []
    for o in lows:
        me = o.data
        uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['UVMap'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
        co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        vi = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', vi)
        up = list(range(len(me.polygons)))
        def root(i):
            while up[i] != i:
                up[i] = up[up[i]]; i = up[i]
            return i
        seen = {}
        keys = list(zip(vi.tolist(), np.round(uv[:, 0], 5).tolist(), np.round(uv[:, 1], 5).tolist()))
        for p in me.polygons:
            for l in p.loop_indices:
                q = seen.setdefault(keys[l], p.index)
                if q != p.index:
                    up[root(p.index)] = root(q)
        groups = {}
        for p in me.polygons:
            groups.setdefault(root(p.index), []).extend(p.loop_indices)
        for ls in groups.values():
            found.append((o, ls, float(np.ptp(uv[ls], axis=0).max()) / max(float(np.ptp(co[vi[ls]], axis=0).max()), 1e-6)))
    top = limit * float(np.median([r for *_, r in found]))
    n = 0
    for o, ls, r in found:
        if r > top:
            n += 1
            d = o.data.uv_layers['UVMap'].data
            c = np.mean([d[l].uv[:] for l in ls], axis=0)
            for l in ls:
                d[l].uv = c + (np.array(d[l].uv[:]) - c) * (top / limit / r)
    print(f'UV: {len(found)} islas, {n} encogidas', flush=True)


def pack(lows, margin, density=None):
    """Empaqueta las UV de todas las piezas en un único cuadrado, con la misma densidad de téxel."""
    for o in lows:
        o.data.uv_layers.active = o.data.uv_layers['UVMap']
    zf.activate(lows[0])
    for o in lows:
        o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    tame_islands(lows)
    if density:   # más téxeles donde más se mira
        for o in lows:
            k = density(o)
            if k != 1:
                lay = o.data.uv_layers['UVMap'].data
                uv = np.empty(len(lay) * 2, np.float32); lay.foreach_get('uv', uv); lay.foreach_set('uv', uv * k)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', margin_method='SCALED', margin=margin, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')
    a = 0.0
    for o in lows:
        uv = np.empty(len(o.data.loops) * 2); o.data.uv_layers['UVMap'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
        for p in o.data.polygons:
            q = uv[p.loop_start:p.loop_start + p.loop_total]
            x, y = q[:, 0], q[:, 1]
            a += abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 2
    print(f'UV: {a*100:.0f} % del mapa ocupado', flush=True)
    if a < 0.25:
        raise SystemExit('El mapa ha quedado casi vacío: hay alguna isla desproporcionada')


def ao_vertices(his, distance, samples=48, around=()):
    """Oclusión de cada pieza de alta con el conjunto y `around` delante, guardada en el atributo 'AO' (una sola pasada)."""
    s = bpy.context.scene
    w = s.world or bpy.data.worlds.new('mundo'); s.world = w
    w.light_settings.distance = distance
    zf.cycles(samples)
    s.cycles.device = 'CPU'
    s.cycles.use_denoising = False
    tmp = _joined([*his, *around], 'ao_tmp', bare=True)
    tmp.data.materials.clear(); tmp.data.materials.append(M.surface('neutro', 0.8))
    a = tmp.data.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
    tmp.data.color_attributes.active_color = a
    vis = {o.name: o.hide_render for o in bpy.data.objects}
    for o in bpy.data.objects:
        o.hide_render = o is not tmp
    zf.activate(tmp)
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    q = np.empty(len(tmp.data.vertices) * 4, np.float32); a.data.foreach_get('color', q)
    k = 0
    for o in his:
        n = len(o.data.vertices)
        b = o.data.color_attributes.get('AO') or o.data.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
        b.data.foreach_set('color', q[k * 4:(k + n) * 4]); k += n
    bpy.data.objects.remove(tmp)
    for o in bpy.data.objects:
        o.hide_render = vis.get(o.name, False)


def _joined(objs, name, bare=False):
    cp = []
    for o in objs:
        c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c); c.hide_render = False
        if bare:
            for at in list(c.data.color_attributes):
                c.data.color_attributes.remove(at)
        cp.append(c)
    return zf.join(cp, name)


def _groups(pairs, gap):
    """Lotes de piezas que no se tocan: se hornean a la vez sin que un rayo dé en la vecina."""
    boxes = []
    for h, lo, ex in pairs:
        p = np.vstack([zf.coords(h), zf.coords(lo)]); boxes.append((p.min(0) - gap / 2, p.max(0) + gap / 2))
    groups = []
    for i in sorted(range(len(pairs)), key=lambda i: -np.prod(boxes[i][1] - boxes[i][0])):
        for grp in groups:
            if pairs[grp[0]][2] == pairs[i][2] and all((boxes[i][0] > boxes[j][1]).any() or (boxes[i][1] < boxes[j][0]).any() for j in grp):
                grp.append(i); break
        else:
            groups.append([i])
    return groups


def bake(pairs, size, prefix, extrusion=0.012, maxdist=0.03, margin=8, context=(), samples=4, gap=0.012):
    """pairs: [(alta, baja[, extrusión])]. `context`: piezas de alta que se ven al calcular la oclusión.

    Devuelve las imágenes normal, color y orm."""
    s = bpy.context.scene
    zf.cycles(1)
    s.cycles.device = 'CPU'
    s.cycles.use_denoising = False
    pairs = [(p[0], p[1], p[2] if len(p) > 2 else extrusion) for p in pairs]
    mats = {m for h, *_ in pairs for m in h.data.materials}
    ims = dict(normal=M.image(prefix + '_normal', size), color=M.image(prefix + '_color', size, (0.8, 0.8, 0.8, 1), data=False), orm=M.image(prefix + '_orm', size, (1, 0.8, 0, 1)))
    dest = bpy.data.materials.new('horno'); dest.use_nodes = True
    vis = {o.name: o.hide_render for o in bpy.data.objects}
    for o in bpy.data.objects:
        o.hide_render = True
    t = time.time()
    grp = _groups(pairs, gap)
    print(f'HORNO {prefix}: {len(pairs)} piezas en {len(grp)} lotes', flush=True)
    for g in grp:
        own = {pairs[i][0].name for i in g}
        for o in context:   # las del lote ya están en la copia: no se repiten
            o.hide_render = o.name in own
        h = _joined([pairs[i][0] for i in g], 'horno_alta')
        lo = _joined([pairs[i][1] for i in g], 'horno_baja')
        lo.data.materials.clear(); lo.data.materials.append(dest)
        ex = pairs[g[0]][2]
        for what, route, kind in (('normal', 'principled', 'NORMAL'), ('color', 'horno_color', 'EMIT'), ('orm', 'horno_orm', 'EMIT')):
            M.route(mats, route)
            s.cycles.samples = samples
            zf.activate(lo); h.select_set(True); bpy.context.view_layer.objects.active = lo
            M.target(lo, ims[what])
            bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=ex, max_ray_distance=maxdist, use_clear=False, margin=margin, normal_space='TANGENT')
        bpy.data.objects.remove(h); bpy.data.objects.remove(lo)
    print(f'HORNO {prefix}: {time.time()-t:.0f} s', flush=True)
    M.route(mats, 'principled')
    for o in bpy.data.objects:
        o.hide_render = vis.get(o.name, False)
    return ims


def baked_material(name, ims):
    """Material del juego: Principled con los mapas horneados y el tinte del vértice."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    t = m.node_tree; p = t.nodes['Principled BSDF']
    def tex(im):
        n = t.nodes.new('ShaderNodeTexImage'); n.image = im; return n
    c = tex(ims['color']); vc = t.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Color'
    mx = t.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1
    t.links.new(c.outputs[0], mx.inputs[6]); t.links.new(vc.outputs[0], mx.inputs[7]); t.links.new(mx.outputs[2], p.inputs['Base Color'])
    o = tex(ims['orm']); sp = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(o.outputs[0], sp.inputs[0])
    t.links.new(sp.outputs[1], p.inputs['Roughness']); t.links.new(sp.outputs[2], p.inputs['Metallic'])
    n = tex(ims['normal']); nm = t.nodes.new('ShaderNodeNormalMap'); t.links.new(n.outputs[0], nm.inputs['Color']); t.links.new(nm.outputs[0], p.inputs['Normal'])
    return m


def paint(o, rgb):
    a = o.data.color_attributes.get('Color') or o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.tile([*rgb, 1.0], len(o.data.vertices)))


def finish_normals(o, angle):
    """Sombreado de superficie dura: aristas vivas por ángulo y normales ponderadas por el área de la cara."""
    zf.activate(o)
    bpy.ops.object.shade_smooth_by_angle(angle=angle, keep_sharp_edges=False)
    m = o.modifiers.new('Normales', 'WEIGHTED_NORMAL'); m.keep_sharp = True; m.weight = 80
    zf.apply_mods(o)


def triangulate(o):
    m = o.modifiers.new('Triangulos', 'TRIANGULATE'); m.quad_method = 'BEAUTY'; m.ngon_method = 'BEAUTY'
    zf.apply_mods(o)
