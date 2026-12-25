"""Simulación de tela (modificador Cloth) sobre un colisionador."""
import bpy
import numpy as np
import zf


def noise(p, rng, lo, hi, n=24):
    f = np.zeros(len(p))
    for _ in range(n):
        d = rng.normal(size=3); d /= np.linalg.norm(d)
        f += np.sin(p @ d * rng.uniform(lo, hi) + rng.uniform(0, 6.28)) / np.sqrt(n)
    return f


def simulate(o, rest, start, pin, shrink, frames, bend):
    """Cloth de Blender: `rest` es el patrón (longitudes) y `start` la forma de partida."""
    o.shape_key_add(name='Basis')
    rk = o.shape_key_add(name='patron')
    rk.data.foreach_set('co', zf.B(rest).ravel())
    o.data.shape_keys.key_blocks['Basis'].data.foreach_set('co', zf.B(start).ravel())
    o.vertex_groups.clear()
    zf.vgroup(o, 'fijo', pin)
    m = o.modifiers.new('Cloth', 'CLOTH')
    s = m.settings
    s.quality = 6; s.mass = 0.3; s.air_damping = 2
    s.tension_stiffness = s.compression_stiffness = 20; s.shear_stiffness = 10; s.bending_stiffness = bend
    s.tension_damping = s.compression_damping = 6; s.bending_damping = 0.6
    s.vertex_group_mass = 'fijo'; s.pin_stiffness = 1
    s.rest_shape_key = rk
    s.shrink_min = s.shrink_max = -shrink
    c = m.collision_settings
    c.use_collision = True; c.distance_min = 0.004; c.collision_quality = 3; c.friction = 10
    c.use_self_collision = True; c.self_distance_min = 0.004; c.self_friction = 5
    m.point_cache.frame_start = 1; m.point_cache.frame_end = frames
    for fr in range(1, frames + 1):
        bpy.context.scene.frame_set(fr)
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    co = np.empty(len(ev.data.vertices) * 3); ev.data.vertices.foreach_get('co', co)
    o.modifiers.remove(m)
    o.shape_key_clear()
    o.data.vertices.foreach_set('co', co); o.data.update()
    moved = np.linalg.norm(zf.coords(o) - start, axis=1) * 1000
    print(f'TELA {o.name}: {len(rest)} vértices, mueve {moved.mean():.1f} mm de media, {moved.max():.0f} máx')
    bpy.context.scene.frame_set(1)


def subdivide(o, levels=1):
    m = o.modifiers.new('Subdivision Surface', 'SUBSURF'); m.levels = m.render_levels = levels; m.boundary_smooth = 'PRESERVE_CORNERS'
    zf.apply_mods(o)


def cloth(o, masks, shrink, seed, amp=0.006, frames=None):
    """Dos pasadas: malla gruesa para los pliegues grandes y otra fina para los pequeños."""
    rng = np.random.default_rng(seed)
    p = zf.coords(o); n = zf.normals(o)
    pin, pinch = masks(p)
    start = p + n * (noise(p, rng, 12, 38) * amp * (1 - pin))[:, None] - n * pinch[:, None]
    simulate(o, p, start, pin, shrink, frames or int(zf.arg('frames', '50')), 1.2)
    subdivide(o)
    p = zf.coords(o); n = zf.normals(o)
    pin, _ = masks(p)
    start = p + n * (noise(p, rng, 40, 110) * 0.0016 * (1 - pin))[:, None]
    simulate(o, p, start, np.maximum(pin, 0.0), 0.022, 9, 0.35)
    subdivide(o)
