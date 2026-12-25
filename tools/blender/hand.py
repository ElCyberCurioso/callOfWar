"""Mano enguantada. Marco de la mano (como en client/src/render/avatar/hands.ts): origen en la muñeca, -Y hacia los dedos,
la palma mira a -X en la derecha y el pulgar está en +Z. La izquierda es su espejo."""
import math

import bpy
import numpy as np
import zf
from gear import Flat, binding, crumple, g, slab

PALM = [(-0.034, 0.0285, 0.0330, 0.0330, 0, 0, 2.2), (-0.010, 0.0270, 0.0310, 0.0310, 0, 0, 2.2), (0.012, 0.0240, 0.0310, 0.0305, 0, 0, 2.3), (0.034, 0.0205, 0.0370, 0.0360, 0, 0, 2.6),
        (0.062, 0.0178, 0.0400, 0.0400, 0, 0, 2.9), (0.085, 0.0155, 0.0395, 0.0395, 0, 0, 3.0), (0.096, 0.0110, 0.0345, 0.0345, 0, 0, 2.6)]
LENS = (1.0, 1.08, 1.0, 0.82)


def finger_joints(i, curl, trigger=False, angles=None):
    """Mismas longitudes y ángulos que el modelo anterior: los agarres de las armas dependen de ellos."""
    z = 0.0295 - i * 0.0197
    L = LENS[i]
    a = [-curl * 0.55, -curl * 1.5, -curl * 2.35]
    if angles is not None:
        a = list(angles)
    lift = 0.0
    if trigger and i == 0:     # índice sobre el gatillo: casi recto y algo más alto que los demás
        a = [0.25, -0.95, -1.70] if angles is not None else [-0.30, -0.85, -1.25]
        lift = 0.20 if angles is not None else 0.0
    p = [np.array([-0.002, -0.083, z])]
    for j, s in enumerate((0.049 * L, 0.028 * L, 0.024 * L)):
        p.append(p[-1] + np.array([math.sin(a[j]) * s, -math.cos(a[j]) * s, abs(math.cos(a[j])) * s * lift]))
    return p, a


def thumb_joints(curl):
    n = lambda v: np.array(v) / np.linalg.norm(v)
    t0 = np.array([-0.012, -0.027, 0.032])
    t1 = t0 + n([-0.18 - curl * 0.2, -0.55, 0.75]) * 0.043
    return [t0, t1, t1 + n([-0.35 - curl * 0.5, -0.5, 0.45 - curl * 0.3]) * 0.038]


def digit(joints, r0, r1, nu=28, per=9):
    """Dedo: curva suave por las articulaciones, más grueso en los nudillos y con yema redonda."""
    j = np.array(joints)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(j, axis=0), axis=1))])
    rows = zf.resample(np.column_stack([d, j]), d[-1] / (per * (len(j) - 1)))
    lin = np.column_stack([np.interp(rows[:, 0], d, j[:, i]) for i in range(3)])
    P = rows[:, 1:] * 0.45 + lin * 0.55
    s = rows[:, 0] / d[-1]
    R = r0 + (r1 - r0) * s
    for q in d[1:-1]:
        R = R * (1 + 0.075 * g(rows[:, 0] - q, 0.0065))
    tip = P[-1] - P[-2]; tip /= np.linalg.norm(tip)
    P = np.vstack([P[:-1], [P[-1] - tip * r1 * k for k in (0.75, 0.45, 0.2, 0.0)]])
    R = np.concatenate([R[:-1], r1 * np.array([1.0, 0.90, 0.68, 0.25])])
    V, F = [], []
    for i, p in enumerate(P):
        t = P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]; t /= np.linalg.norm(t)
        z = np.array([0, 0, 1.0]); x = np.cross(t, z); x /= np.linalg.norm(x); z = np.cross(x, t)
        V += [p + (x * math.cos(a) + z * math.sin(a) * 0.95) * R[i] for a in np.linspace(0, math.tau, nu, endpoint=False)]
    for k in range(len(P) - 1):
        F += [(k * nu + i, k * nu + (i + 1) % nu, (k + 1) * nu + (i + 1) % nu, (k + 1) * nu + i) for i in range(nu)]
    F += [tuple(range(nu)), tuple((len(P) - 1) * nu + i for i in range(nu))]
    o = zf.mesh_object('dedo', V, F); zf.recalc(o)
    return o


def build(G, name, side, at, rot, curl=0.9, tris=1500, weight='handR', scale=1.0, detail=1.0, trigger=False, vox=0.0013, angles=None):
    """Añade la mano a `G.PARTS`. `rot`: orientación del marco de la mano en espacio de juego."""
    mir = np.diag([side, 1, 1])
    M = np.asarray(rot, float) @ mir * scale
    at = np.asarray(at, float)
    fj = [finger_joints(i, curl, trigger, angles) for i in range(4)]
    th = thumb_joints(curl)
    parts = [zf.loft('palma', PALM, (0, 0, 0), (0, -1, 0), (1, 0, 0), nu=60, step=0.003)]
    parts += [digit(j, 0.0100 if i < 3 else 0.0088, 0.0084 if i < 3 else 0.0074) for i, (j, _) in enumerate(fj)]
    parts.append(digit(th, 0.0132, 0.0096))
    # músculo del pulgar, borde de la mano y membranas entre dedos
    def ball(c, r):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=1)
        o = bpy.context.object
        p = zf.coords(o); zf.set_coords(o, p * np.array(r) + np.array(c)); return o
    parts += [ball((-0.010, -0.040, 0.026), (0.0150, 0.026, 0.0165)), ball((-0.0085, -0.050, -0.026), (0.0120, 0.030, 0.0130))]
    parts += [ball((-0.004, -0.088, 0.0197 - i * 0.0197), (0.0085, 0.0095, 0.0075)) for i in range(3)]
    parts += [ball((-0.0045, -0.090, 0.0295 - i * 0.0197), (0.0115, 0.0125, 0.0108)) for i in range(4)]
    h = zf.join(parts, name + '.hi')
    zf.voxel(h, vox, 7, 0.5)
    p = zf.coords(h); n = zf.normals(h)
    f = np.zeros(len(p))
    # pliegues del guante: en la muñeca, bajo el pulgar y por dentro de cada articulación
    f += 0.0012 * np.sin(p[:, 1] * 420 + 1.6 * np.sin(p[:, 2] * 90)) * g(p[:, 1] + 0.002, 0.013)
    for j, a in fj:
        for q in (1, 2):
            c = j[q]
            t = (j[q + 1] - j[q - 1]); t /= np.linalg.norm(t)
            r = p - c
            near = np.exp(-(np.linalg.norm(r, axis=1) / 0.0125) ** 4)
            inner = np.array([-math.cos((a[q - 1] + a[q]) / 2), -math.sin((a[q - 1] + a[q]) / 2), 0])
            s = r @ t
            io = zf.smoothstep(-0.3, 0.5, (n @ inner))
            for o in (-0.0036, 0.0, 0.0036):
                f -= 0.0011 * g(s - o, 0.0009) * near * io
            oo = zf.smoothstep(0.1, 0.7, -(n @ inner))
            for o in (-0.0042, -0.0014, 0.0014, 0.0042):
                f -= 0.0006 * g(s - o, 0.0007) * near * oo
        # costura lateral del dedo
        for a0, b0 in zip(j[:-1], j[1:]):
            d = b0 - a0; L = np.linalg.norm(d); d = d / L
            s = (p - a0) @ d
            lat = np.abs(p[:, 2] - a0[2])
            per = np.linalg.norm((p - a0) - s[:, None] * d - np.array([0, 0, 1]) * (p[:, 2] - a0[2])[:, None], axis=1)
            f += 0.0007 * g(per, 0.0011) * (lat > 0.0055) * (lat < 0.012) * (s > 0) * (s < L)
    rng = np.random.default_rng(5)
    k = sum(np.sin(p @ (rng.normal(size=3) * rng.uniform(60, 190)) + rng.uniform(0, 6)) for _ in range(12)) / 3.5
    f += 0.00035 * k
    # palma de cuero con borde
    palm = (n[:, 0] < -0.35) & (p[:, 1] < -0.018) & (p[:, 1] > -0.082) & (np.abs(p[:, 2]) < 0.034)
    f += 0.0007 * palm
    zf.set_coords(h, p + n * f[:, None])

    def put(o):
        q = zf.coords(o) @ M.T + at
        zf.set_coords(o, q)
        if side < 0:
            o.data.flip_normals()
        return o

    low = h.copy(); low.data = h.data.copy(); low.name = name + '.low'
    bpy.context.scene.collection.objects.link(low)
    m = low.modifiers.new('Decimate', 'DECIMATE'); m.ratio = tris / (2 * len(h.data.polygons))
    zf.apply_mods(low); zf.shade_smooth(low)
    put(h); put(low)
    G.add(name, h, low, 'gloves', 1.0, weight, unwrap=True)

    first = len(G.PARTS)
    POLY, RUB, POLYG = (0.066, 0.066, 0.068), (0.05, 0.05, 0.051), (0.10, 0.10, 0.102)
    st = (0.0011, 0.007 / detail)

    def frame(c, out, along):
        w = np.array(out, float); w /= np.linalg.norm(w)
        v = np.array(along, float); v -= w * v.dot(w); v /= np.linalg.norm(v)
        return Flat(c, np.column_stack([np.cross(v, w), v, w]))

    # nudillera moldeada
    kn = Flat((0.0128, -0.080, 0.0), np.column_stack([(0, 0, -1), (-0.22, 0.975, 0), (0.975, 0.22, 0)]))
    curve = lambda F, r: (lambda u, v, w: F(u, v, w - (np.sqrt(r * r) - np.sqrt(np.clip(r * r - u * u, 1e-9, None)))))
    slab(f'{name}_nudillera', curve(kn, 0.095), 0, 0, 0.076, 0.025, 0.0034, mat='gear', color=POLY, base=0.0012, edge=0.0034, step=st, weight=weight, round_corner=0.008,
         relief=lambda u, v: 0.0026 * (0.5 + 0.5 * np.cos((u - 0.0098) / 0.0197 * math.tau)) * np.exp(-(v / 0.0095) ** 2))
    slab(f'{name}_dorso', curve(Flat((0.0172, -0.046, 0.0), np.column_stack([(0, 0, -1), (-0.10, 0.995, 0), (0.995, 0.10, 0)])), 0.12), 0, 0, 0.044, 0.032, 0.0018, mat='gear', color=RUB, edge=0.002, step=st, weight=weight, round_corner=0.008, base=0.0018,
         relief=lambda u, v: 0.0009 * (np.abs(np.mod(v, 0.0075) - 0.00375) < 0.0024) * (np.abs(u) < 0.017))
    # protecciones de las falanges
    for i, (j, a) in enumerate(fj):
        for q in range(2):
            back = np.array([math.cos(a[q]), math.sin(a[q]), 0]); al = j[q] - j[q + 1]
            L = np.linalg.norm(al)
            c = j[q] + (j[q + 1] - j[q]) * (0.62 if q == 0 else 0.5) + back * (0.0080 if q == 0 else 0.0074)
            slab(f'{name}_falange_{i}_{q}', curve(frame(c, back, al), 0.0098), 0, 0, 0.0142 - 0.0012 * q, L * 0.50, 0.0022, mat='gear', color=POLY, edge=0.0022, step=(0.0009, 0.006), weight=weight, round_corner=0.004, base=0.0013,
                 relief=lambda u, v: -0.0005 * g(np.abs(v) - 0.0035, 0.0007))
    # correa de la muñeca con velcro y tirador
    from gear import Wrap
    wr = Wrap(0.0288, 0.0328, 0.0328, 2.2, origin=(0, 0.006, 0), axis=(0, 1, 0), right=(1, 0, 0))
    slab(f'{name}_correa', wr, 0, 0, wr.L - 0.001, 0.021, 0.0022, mat='gear', color=RUB, edge=0.0016, step=(0.0014, 0.011 / detail), weight=weight, relief=binding(wr.L, 0.021, 0.003, 0.0004))
    slab(f'{name}_velcro', wr, wr.L * 0.25, 0, 0.040, 0.018, 0.0018, mat='gear', color=POLYG, base=0.0022, edge=0.0014, step=st, weight=weight)
    slab(f'{name}_ribete', wr, 0, 0.022, wr.L - 0.001, 0.007, 0.0016, mat='gloves', color=0.75, base=-0.0004, edge=0.0014, step=(0.0014, 0.011 / detail), weight=weight)
    for q in G.PARTS[first:]:
        put(q['hi']); put(q['low'])
