"""Ciclos del soldado: del reparto del peso a curvas Bézier editables (ver motion.py).

El pie describe una recta a velocidad constante mientras apoya: no patina a ninguna velocidad. El resto del cuerpo
no lleva senos: la pelvis cae de golpe al pisar y sube despacio, y cada segmento persigue al anterior con su propio
muelle, así que columna, pecho, cuello, cabeza, arma y mochila llegan uno detrás de otro.

Fase 0 = el pie izquierdo toca el suelo (igual que `phase` en client/src/render/avatar.ts).
"""
import math

import numpy as np
import motion as M
import rig as R
import zf
from skeleton import FORE, SHIN, THIGH, UPPER, arm_dir

S = zf.smoothstep
TAU = math.tau
ANKLE = float(R.P['footR'][1]) - 0.017      # altura del tobillo con la suela en el suelo (en la malla, la suela queda a 17 mm)
HEEL, BALL = -0.062, 0.105           # apoyo del talón y del metatarso respecto al tobillo
ROCK, ARC = 0.13, 0.50               # la bota es rígida: al despegar rueda del metatarso a la puntera sobre un arco (radio, ángulo)
IDLE, CROUCH = 'Soldier_Idle', 'Soldier_Crouch_Idle'

# L zancada (m, dos pasos), n fotogramas del ciclo, off fotograma del despegue; la velocidad sale de L y n.
# strike/toe cabeceo del pie al llegar y al despegar, heel fracción del apoyo en que se levanta el talón, c centro del apoyo, w media anchura de la pisada, fall caída del pie al llegar (m/s).
# swing: (fracción del vuelo, altura, avance, cabeceo) del tobillo. vert: (fracción del paso, altura en unidades de bob).
CLIPS = {
    'Soldier_Walk': dict(
        L=1.20, n=42, off=25, strike=0.30, toe=0.80, c=-0.035, w=0.080, kneeout=0.02,
        swing=((0.24, 0.210, -0.215, 0.95), (0.52, 0.145, 0.055, 0.34), (0.80, 0.105, 0.285, -0.20)),
        fall=0.40, blade=0.38, drop=0.070, bob=0.019, vert=((0.0, -0.35), (0.14, -1), (0.70, 1)), sway=0.024, yaw=0.12, roll=0.060, brake=0.007,
        lean=0.055, chest=0.085, tilt=0.35, nod=0.014, gear=0.7, gun=dict(pitch=0.016, yaw=0.55, roll=0.6, y=0.0055, x=0.05, z=0.004)),
    'Soldier_Run': dict(
        L=2.60, n=34, off=10, strike=0.10, toe=0.95, heel=0.32, c=-0.118, w=0.060, kneeout=0.03,
        swing=((0.27, 0.440, -0.400, 1.42), (0.50, 0.400, -0.060, 1.00), (0.74, 0.245, 0.262, 0.16), (0.89, 0.140, 0.302, -0.12)),
        fall=0.7, blade=0.34, drop=0.080, bob=0.034, vert=((0.0, 0.42), (0.21, -1), (0.56, 0.38), (0.76, 1)), sway=0.013, yaw=0.18, roll=0.080, brake=0.010,
        lean=0.22, chest=0.135, tilt=0.30, nod=0.026, gear=1.3, gun=dict(pitch=0.036, yaw=0.50, roll=0.7, y=0.012, x=0.07, z=0.008)),
    'Soldier_Sprint': dict(
        L=3.30, n=30, off=7, strike=0.02, toe=1.05, heel=0.22, c=-0.132, w=0.050, kneeout=0.03,
        swing=((0.24, 0.540, -0.440, 1.75), (0.47, 0.520, -0.040, 1.30), (0.70, 0.350, 0.300, 0.42), (0.86, 0.200, 0.330, 0.0)),
        fall=0.8, blade=0.20, drop=0.096, bob=0.039, vert=((0.0, 0.40), (0.17, -1), (0.45, 0.36), (0.70, 1)), sway=0.009, yaw=0.23, roll=0.090, brake=0.012,
        lean=0.44, chest=0.200, tilt=0.30, nod=0.036, gear=1.6, gun=dict(pitch=0.060, yaw=0.60, roll=0.9, y=0.020, x=0.09, z=0.014)),
    'Soldier_Crouch_Walk': dict(
        L=1.30, n=32, off=19, strike=0.14, toe=0.75, c=-0.020, w=0.120, kneeout=0.10,
        swing=((0.26, 0.215, -0.265, 0.86), (0.54, 0.180, 0.050, 0.36), (0.80, 0.130, 0.345, -0.10)),
        fall=0.35, blade=0.40, drop=0.408, bob=0.013, vert=((0.0, -0.3), (0.16, -1), (0.70, 1)), sway=0.026, yaw=0.14, roll=0.050, brake=0.007, pz=-0.10,
        lean=0.58, chest=0.075, tilt=0.30, nod=0.013, gear=0.7, gun=dict(pitch=0.014, yaw=0.45, roll=0.5, y=0.005, x=0.05, z=0.004)),
}
for _c in CLIPS.values():
    _c['v'] = _c['L'] * M.FPS / _c['n']
    _c['duty'] = _c['off'] / _c['n']
ASYM = 0.045     # nadie pisa igual con las dos piernas


# ------------------------------------------------------------------ pies
def _stance(s, c, k, yaw):
    """(altura, avance, cabeceo, lateral) del tobillo en la fracción s del apoyo. Cabeceo > 0: talón arriba."""
    z = c['c'] + c['duty'] * c['L'] * (0.5 - s)
    up = -c['strike'] * k * (1 - S(0, 0.17, s)) + c['toe'] * S(c.get('heel', 0.50), 1.06, s) ** 1.5
    o, h, g = contact(up)
    # tobillo = punto de apoyo en el suelo - giro(cabeceo) * punto de apoyo en la bota
    off = g + h * np.sin(up) - o * np.cos(up)       # a lo largo de la bota, que apunta algo hacia fuera
    return h * np.cos(up) + o * np.sin(up), z + off * math.cos(yaw), up, off * math.sin(yaw)


def contact(up):
    """Punto que apoya para un cabeceo: (avance y profundidad en la bota, avance en el suelo). Rueda sin deslizar."""
    a = np.clip(up, 0, ARC)
    o = np.where(up < 0, HEEL, BALL + ROCK * np.sin(a))
    return o, ANKLE - ROCK * (1 - np.cos(a)), np.where(up < 0, HEEL, BALL + ROCK * a)


def _spline(x, y, d0, d1, q):
    """Spline cúbico por (x, y) con las pendientes de los extremos dadas: sin tirones en todo el vuelo."""
    n = len(x); h = np.diff(x); A = np.zeros((n, n)); b = np.zeros(n)
    A[0, 0] = A[-1, -1] = 1; b[0], b[-1] = d0, d1
    for i in range(1, n - 1):
        A[i, i - 1:i + 2] = 1 / h[i - 1], 2 / h[i - 1] + 2 / h[i], 1 / h[i]
        b[i] = 3 * ((y[i] - y[i - 1]) / h[i - 1] ** 2 + (y[i + 1] - y[i]) / h[i] ** 2)
    d = np.linalg.solve(A, b)
    i = np.clip(np.searchsorted(x, q, 'right') - 1, 0, n - 2); u = (q - x[i]) / h[i]
    return (2 * u ** 3 - 3 * u * u + 1) * y[i] + (u ** 3 - 2 * u * u + u) * h[i] * d[i] + (3 * u * u - 2 * u ** 3) * y[i + 1] + (u ** 3 - u * u) * h[i] * d[i + 1]


TOES = {'R': 0.105, 'L': -0.075}      # puntas hacia fuera


def foot(u, c, s):
    """Recorrido del tobillo para la fase u (array) del propio pie: (altura, avance, cabeceo, lateral) por filas."""
    side, yaw = (1 if s == 'R' else -1), TOES[s]
    k = 1 - ASYM * side
    u = np.asarray(u, float) % 1.0
    D = c['duty']
    out = np.stack(_stance(np.clip(u / D, 0, 1), c, k, yaw))
    e = 1e-4; r = (1 - D) / D              # las pendientes del apoyo, en unidades del vuelo
    at = lambda q: np.array([float(v) for v in _stance(q, c, k, yaw)])
    a, b = at(1.0), at(0.0)
    go, land = (a - at(1 - e)) / e * r, (at(e) - b) / e * r
    # llega al suelo cayendo: el choque quiebra la altura y el cabeceo, no el avance
    land[0], land[2] = -c['fall'] * c['n'] / M.FPS * (1 - D), -0.10
    w = (u - D) / (1 - D); fly = u > D
    x = np.array([0, *[q[0] for q in c['swing']], 1])
    for i in range(4):
        # en el vuelo el pie pasa pegado a la otra pierna
        p = [-0.018 * side * math.sin(math.pi * q[0]) for q in c['swing']] if i == 3 else [q[i + 1] for q in c['swing']]
        if i == 0:
            p = [ANKLE + (v - ANKLE) * k for v in p]
        out[i][fly] = _spline(x, np.array([a[i], *p, b[i]]), go[i], land[i], w[fly])
    return out


# ------------------------------------------------------------------ muelles y ruido en bucle
class Loop:
    """Señales periódicas sobre una rejilla de tiempo. Las frecuencias van en múltiplos de la cadencia."""

    def __init__(self, n, seed):
        self.n, self.T = n, n / M.FPS
        self.t = M.grid(self.T); self.u = self.t / self.T
        self.rng = np.random.default_rng(seed)

    def cyc(self, keys):
        """Recorrido por claves (fase, valor[, modo]) que se repite en cada ciclo."""
        K = sorted(((k[0] % 1.0, *k[1:]) for k in keys), key=lambda k: k[0])
        return M.path(self.u, [(k[0] + j, *k[1:]) for j in (-1, 0, 1) for k in K])

    def lag(self, y, hz, zeta, hits=()):
        return M.follow(self.t, y, hz, zeta, [(q % self.T, v) for q, v in hits], loop=True)

    def jolt(self, amp, hz, zeta, late=0, pair=(1.0, 0.92)):
        """Respuesta amortiguada a las dos pisadas, `late` fotogramas después; media cero y semiamplitud `amp`."""
        y = self.lag(np.zeros(len(self.t)), hz, zeta, [(late / M.FPS + i * self.T / 2, v) for i, v in enumerate(pair)])
        y = self.lag(y, 9 / self.T, 0.9)          # el golpe entra en un par de fotogramas, no de un salto
        y = y - y[:-1].mean()
        return y * amp / (np.ptp(y) / 2)

    def wander(self, amp, lo, hi):
        """Temblor irregular que cierra el bucle: armónicos lo..hi con fase al azar y más peso en los lentos."""
        k = np.arange(lo, hi + 1); ph = self.rng.uniform(0, TAU, len(k)); g = self.rng.uniform(0.5, 1, len(k)) / k ** 0.6
        y = (g[:, None] * np.sin(TAU * k[:, None] * self.u + ph[:, None])).sum(0)
        return amp * y / np.abs(y).max()


# ------------------------------------------------------------------ giros en ejes del juego, por lotes
def mats(e):
    """(m, 3) ángulos (cabeceo, guiñada, alabeo) -> (m, 3, 3), orden yaw·pitch·roll como el juego."""
    x, y, z = np.asarray(e, float).T
    o, i = np.zeros_like(x), np.ones_like(x)
    m = lambda *r: np.stack([np.stack(q, -1) for q in r], -2)
    X = m((i, o, o), (o, np.cos(x), -np.sin(x)), (o, np.sin(x), np.cos(x)))
    Y = m((np.cos(y), o, np.sin(y)), (o, i, o), (-np.sin(y), o, np.cos(y)))
    Z = m((np.cos(z), -np.sin(z), o), (np.sin(z), np.cos(z), o), (o, o, i))
    return Y @ X @ Z


def T_(m):
    return np.swapaxes(m, -1, -2)


class Clip:
    """Acción nueva a la que se vuelcan señales densas; `motion.fit` deja las claves imprescindibles."""

    def __init__(self, arm, name, n):
        import bpy
        self.act = bpy.data.actions.new(name); self.act.use_fake_user = True
        arm.animation_data_create(); arm.animation_data.action = self.act
        self.pb, self.n, self.m = arm.pose.bones, n, n * M.SUB + 1

    def _put(self, bone, path, y, tol, breaks):
        self.pb[bone].keyframe_insert(path, frame=0)
        dp = f'pose.bones["{bone}"].{path}'
        for fc in M.fcurves(self.act):
            if fc.data_path == dp:
                M.write(fc, M.fit(y[:, fc.array_index], tol, breaks, loop=True))

    def _rest(self, bone):
        return np.array(self.pb[bone].bone.matrix_local.to_3x3())

    def loc(self, bone, d, tol=4e-4, breaks=()):
        """Desplazamiento respecto al reposo (m, ejes del juego): (3,) fijo o (m, 3)."""
        d = np.broadcast_to(np.asarray(d, float), (self.m, 3))
        self._put(bone, 'location', zf.B(d) @ self._rest(bone), tol, breaks)

    def rot(self, bone, r, tol=1e-3, breaks=()):
        """Giro local en ejes del juego: ángulos (3,) o (m, 3), o matrices (m, 3, 3)."""
        r = np.asarray(r, float)
        if r.ndim < 3:
            r = mats(np.broadcast_to(r, (self.m, 3)))
        R0 = self._rest(bone)
        b = R0.T @ (R.C @ r @ R.C.T) @ R0
        e = np.stack([np.arctan2(b[:, 2, 1], b[:, 2, 2]), np.arcsin(np.clip(-b[:, 2, 0], -1, 1)), np.arctan2(b[:, 1, 0], b[:, 0, 0])], -1)
        self._put(bone, 'rotation_euler', np.unwrap(e, axis=0), tol, breaks)

    def trunk(self, P):
        """P: giro absoluto (m, 3) de cada segmento del tronco; se guarda el relativo a su padre."""
        up = None
        for b in ('pelvis', 'spine', 'chest', 'neck', 'head'):
            g = mats(P[b])
            self.rot(b, g if up is None else T_(up) @ g)
            up = g

    def weapon(self, name, chest, turn, move):
        """El arma cuelga del pecho pero se mueve en ejes del cuerpo: `turn` y `move` son lo que se aparta de su postura."""
        r, d = hold(name)
        c = mats(chest); c0 = mats(np.mean(chest[:-1], 0, keepdims=True))[0]
        # la postura se da respecto a donde mira el soldado, no al pecho girado
        g = T_(c) @ mats(turn) @ mats([(r[0] + np.mean(chest[:-1, 0]), r[1], r[2])])[0]
        p = np.einsum('mij,mj->mi', T_(c), c0 @ np.array(d) + move)
        self.rot('ctrl_arma', g); self.loc('ctrl_arma', p)
        self.hands(chest, g, p)

    def hands(self, chest, turn, move):
        """Manos fijas al arma, con las mismas empuñaduras que el juego. La izquierda retrocede por el guardamanos hasta donde el brazo llega."""
        for s in 'RL':   # flexión previa: una cadena recta no sabe hacia dónde doblar
            self.rot('shin' + s, (0.6, 0, 0)); self.rot('foreArm' + s, (-0.6, 0, 0))
            k = 1 if s == 'R' else -1
            y = -arm_dir(k); z = np.array([0, 0, 1.0]) - y[2] * y; F = np.stack([np.cross(y, z), y, z], 1)
            at = POCKET - BUTT + GRIP[s][0]
            if s == 'L':
                sh = R.P['upperArmL'] - POCKET            # todo respecto al hueco del hombro, en ejes del pecho
                q = at - POCKET
                far = lambda d: np.linalg.norm(move + np.einsum('mij,j->mi', turn, q - (0, 0, d)) - sh, axis=1).max()
                self.slide = next(d for d in np.arange(0, 0.3, 0.005) if far(d) < 0.975 * (UPPER + FORE))
                at = at - (0, 0, self.slide)
            self.loc('ctrl_mano' + s, at - R.P['hand' + s])
            self.rot('ctrl_mano' + s, np.broadcast_to(mats([GRIP[s][1]])[0] @ F.T, (self.m, 3, 3)))

    def close(self):
        for fc in M.fcurves(self.act):
            fc.modifiers.new('CYCLES')
        self.act.use_frame_range = True
        self.act.frame_start, self.act.frame_end = 0, self.n
        self.act.use_cyclic = True
        return self.act


POCKET = np.array([0.10, 1.39, 0.09])     # hueco del hombro donde apoya la culata (ctrl_arma)
# AX-14: culata y muñecas respecto al origen del arma (posición y giro), como en client/src/render/weapon/bodies.ts
BUTT = np.array([0, -0.03, -0.285])
GRIP = dict(R=(np.array([0.026, -0.054, -0.113]), (-1.2, 0.04, 0.05)), L=(np.array([-0.030, -0.0659, 0.2401]), (-1.35, 0, 0)))


def hold(name):
    """Arma en posición baja preparada (y cruzada al esprintar): giro y desplazamiento respecto al hombro."""
    if name == 'Soldier_Sprint':
        return (0.62, -0.75, 0.45), (-0.09, -0.08, 0.10)
    if name in ('Soldier_Crouch_Walk', CROUCH):
        return (0.12, -0.10, 0.05), (-0.02, -0.03, 0.02)
    return (0.42, -0.30, 0.12), (-0.03, -0.06, 0.05)


# ------------------------------------------------------------------ locomoción
# giro del tronco hacia el arma (hombro izquierdo delante, para que esa mano llegue al guardamanos): pelvis, columna, pecho
BLADE = np.array([0.22, 0.55, 1.0])


def signals(name):
    """Todas las curvas densas de un ciclo, en ejes del juego."""
    c = CLIPS[name]; n = c['n']
    k = Loop(n, seed=n); f = 1 / k.T
    A, B = 1 + ASYM, 1 - ASYM               # paso izquierdo y derecho
    col = lambda *x: np.stack(np.broadcast_arrays(*x, k.t)[:-1], -1)

    # pelvis: cae rápido sobre la pierna que llega, la rodilla lo absorbe y empuja más despacio
    y = k.lag(k.cyc([(h / 2 + i / 2, v * (A if i == 0 else B)) for i in (0, 1) for h, v in c['vert']]), 11 * f, 0.72)
    shape = k.cyc([(0.955, A, '|'), (0.455, -B, '|')])          # adelanta la cadera de la pierna que llega
    yaw = k.lag(c['yaw'] * shape, 4.5 * f, 0.62)
    roll = k.lag(c['roll'] * k.cyc([(0.98, 0.15), (0.075, -A), (0.32, -0.40), (0.48, -0.10), (0.575, B), (0.82, 0.36)]), 5 * f, 0.55)
    sway = k.lag(c['sway'] * k.cyc([(0.20, -A), (0.46, -0.20), (0.70, B), (0.96, 0.22)]), 4.5 * f, 0.6)
    brake = k.jolt(-c['brake'], 3.2 * f, 0.5)                   # la pisada frena el cuerpo y la otra pierna lo relanza
    out = dict(pelvis=col(sway, -c['drop'] + c['bob'] * y, c.get('pz', 0) + brake))

    # hacia arriba, cada segmento más tarde; la cabeza deshace el giro para mirar quieta
    lean, nod, bl = c['lean'], c['nod'], c['blade'] * BLADE
    turn = -c['chest'] * shape
    swing = k.lag(turn, 3.0 * f, 0.55); tilt = k.lag(-c['tilt'] * roll, 3.2 * f, 0.55) + k.wander(0.10 * c['roll'], 2, 5)
    P = out['trunk'] = dict(
        pelvis=col(lean * 0.45 + k.jolt(nod * 0.75, 6 * f, 0.55), bl[0] + yaw, roll),
        spine=col(lean * 0.76 + k.jolt(nod * 0.80, 5 * f, 0.48, 1), bl[1] + k.lag(0.38 * yaw + 0.45 * turn, 4.0 * f, 0.6), k.lag(0.30 * roll, 4 * f, 0.6)),
        chest=col(lean + k.jolt(nod, 4.2 * f, 0.42, 2), bl[2] + swing, tilt),
        neck=col(lean * 0.52 + k.jolt(nod * 0.62, 3.6 * f, 0.45, 3), 0.40 * bl[2] + k.lag(0.40 * swing, 3.2 * f, 0.6), k.lag(0.55 * tilt, 3.2 * f, 0.6)),
        head=col(lean * 0.06 + k.jolt(nod * 0.45, 3.2 * f, 0.45, 4) + k.wander(0.004, 1, 4), k.lag(0.12 * swing, 2.6 * f, 0.6) + k.wander(0.005, 1, 3), k.lag(0.25 * tilt, 2.6 * f, 0.6)))

    # lo que cuelga: muelles flojos que se pasan y vuelven
    g = c['gear']
    out['pack'] = col(k.jolt(0.026 * g, 3.4 * f, 0.26, 2), k.lag(0.22 * swing, 2.6 * f, 0.3) - 0.22 * swing, k.lag(0.45 * tilt, 2.4 * f, 0.28) - 0.45 * tilt)
    out['pouch'] = col(k.jolt(0.075 * g, 3.8 * f, 0.22, 1), 0, k.lag(0.55 * roll, 2.6 * f, 0.26) - 0.55 * roll)

    # arma: reacciona tarde a la pisada; primero el codo (cuelga del pecho) y después la muñeca, que va con el arma
    w = c['gun']
    wy = k.lag(w['yaw'] * swing, 2.7 * f, 0.5)
    out['turn'] = col(k.jolt(w['pitch'], 3.0 * f, 0.40, 4), wy, k.lag(w['roll'] * tilt, 2.6 * f, 0.5) + k.wander(0.004, 1, 4))
    out['move'] = col(w['x'] * wy, k.jolt(-w['y'], 3.6 * f, 0.42, 3), k.jolt(-w['z'], 3.0 * f, 0.45, 4))
    out['elbow'] = {s: col(q * k.jolt(0.8 * w['y'], 4 * f, 0.4, 1), k.jolt(-2.0 * w['y'], 4.5 * f, 0.4, 1), 0) for q, s in ((1, 'R'), (-1, 'L'))}
    for q, s in ((1, 'R'), (-1, 'L')):
        a, z, p, x = foot(k.u - (0.5 if s == 'R' else 0.0), c, s)
        out['foot' + s] = col(c['w'] * q * (1 + 0.5 * ASYM * q) + x, a, z - q * 0.1 * math.sin(bl[0]))      # cada pie bajo su cadera
        out['pitch' + s] = p
    return out, k


def build(arm, name):
    c = CLIPS[name]; n = c['n']
    d, k = signals(name)
    clip = Clip(arm, name, n)
    clip.loc('pelvis', d['pelvis'])
    clip.trunk(d['trunk'])
    clip.rot('pack', d['pack']); clip.rot('pouch', d['pouch'])
    clip.weapon(name, d['trunk']['chest'], d['turn'], d['move'])
    for q, s in ((1, 'R'), (-1, 'L')):
        clip.loc('ctrl_codo' + s, d['elbow'][s], tol=1e-3)
        off = 0.0 if s == 'L' else 0.5
        hits = [x * k.T for x in (off, (off + c['duty']) % 1.0, *(() if off else (1,)))]
        clip.loc('ctrl_pie' + s, d['foot' + s] - R.P['foot' + s], tol=1.5e-4, breaks=hits)
        p = d['pitch' + s]
        clip.rot('ctrl_pie' + s, np.stack([p, np.full_like(p, TOES[s]), 0 * p], -1), tol=1e-3, breaks=hits)
        clip.loc('ctrl_rodilla' + s, (c['kneeout'] * q * 3, 0, 0))
    return clip.close(), n


# ------------------------------------------------------------------ reposo
def idle(arm, name=IDLE):
    """12 s: respiración irregular, el peso cambia de pierna, un par de miradas y un reajuste de las manos."""
    low = name == CROUCH
    n = 12 * M.FPS
    k = Loop(n, seed=7 if low else 3)
    clip = Clip(arm, name, n)
    col = lambda *x: np.stack(np.broadcast_arrays(*x, k.t)[:-1], -1)
    sec = lambda *K: k.cyc([(q[0] / k.T, *q[1:]) for q in K])
    g = 0.45 if low else 1.0
    lean = 0.47 if low else 0.035

    # tres respiraciones distintas: se inspira antes de lo que se suelta el aire
    br = k.lag(sec((0.2, -1, '|'), (1.6, 0.85), (1.9, 0.9, '|'), (4.0, -0.9), (4.5, -1.0, '|'), (5.7, 0.65, '|'), (7.6, -0.8), (8.1, -0.88, '|'), (9.6, 1.1, '|'), (11.6, -0.92)), 1.6, 0.8)
    late = k.lag(br, 0.9, 0.7)
    # peso: a la derecha, un amago, a la izquierda. Se deja caer y se asienta pasándose un poco
    side = k.lag(sec((0.4, -0.75, '|'), (1.7, 0.85, '|'), (3.9, 0.95, '|'), (4.6, 0.70), (6.0, 0.80, '|'), (7.1, -0.95, '|'), (9.8, -0.70), (10.9, -1.0, '|')), 0.95, 0.52)
    side = side - side[:-1].mean()
    hip = k.lag(side, 1.3, 0.55)
    x = g * 0.026 * side + k.wander(0.0022, 3, 14)
    y = (-0.478 if low else -0.047) + 0.0016 * br - 0.005 * g * np.abs(side) ** 1.5 + k.wander(0.0009, 4, 15)
    clip.loc('pelvis', col(x, y, (-0.10 if low else 0.0) + k.wander(0.0035 * (0.6 if low else 1), 2, 11)), tol=2e-4)

    # miradas: primero la cabeza, luego el cuello y, si acaso, el pecho
    look = sec((0.0, 0.05), (2.3, 0.02, '|'), (2.75, 0.30, '|'), (3.9, 0.26, '|'), (4.5, -0.04, '|'), (7.9, 0.0, '|'), (8.35, -0.24, '|'), (9.3, -0.20, '|'), (9.9, 0.03, '|'))
    nodk = sec((0.0, 0.0), (2.6, 0.0, '|'), (2.9, 0.05, '|'), (4.4, 0.01), (8.2, 0.0, '|'), (8.6, -0.035, '|'), (9.8, 0.015), (10.4, 0.0))
    lk = 0.7 if low else 1.0
    bl = 0.40 * BLADE
    # la guiñada de la cadera acompaña al peso; los hombros la deshacen
    P = dict(
        pelvis=col(0.45 * lean + 0.004 * late + k.wander(0.003, 2, 9), bl[0] + 0.030 * g * hip, 0.034 * g * hip + k.wander(0.002, 3, 10)),
        spine=col(0.76 * lean + 0.010 * br + k.wander(0.002, 3, 10), bl[1] + 0.008 * g * k.lag(hip, 1.1, 0.6), -0.004 * g * k.lag(hip, 1.1, 0.6)),
        chest=col(lean - 0.016 * br + k.wander(0.003, 3, 12), bl[2] - 0.018 * g * k.lag(hip, 0.9, 0.6) + 0.10 * lk * k.lag(look, 0.7, 0.7) + k.wander(0.004, 2, 9), -0.018 * g * k.lag(hip, 0.9, 0.55) + k.wander(0.003, 2, 9)),
        neck=col(0.52 * lean - 0.006 * late + 0.4 * k.lag(nodk, 1.6, 0.7), 0.40 * bl[2] + 0.45 * lk * k.lag(look, 1.5, 0.75), -0.010 * g * k.lag(hip, 0.8, 0.6) + 0.04 * k.lag(look, 1.2, 0.7)),
        head=col(0.05 * lean + 0.004 * late + k.lag(nodk, 2.2, 0.65) + k.wander(0.006, 3, 14), lk * k.lag(look, 2.3, 0.66) + k.wander(0.010, 2, 12), 0.10 * k.lag(look, 1.6, 0.7) + k.wander(0.006, 2, 10)))
    clip.trunk(P)
    ch = P['chest']
    clip.rot('pack', col(0.007 * k.lag(br, 1.2, 0.35), 0, k.lag(0.6 * ch[:, 2], 1.0, 0.3) - 0.6 * ch[:, 2]), tol=5e-4)
    clip.rot('pouch', col(0.004 * late, 0, k.lag(0.5 * P['pelvis'][:, 2], 1.5, 0.25) - 0.5 * P['pelvis'][:, 2]), tol=5e-4)

    # el arma sube con el pecho, cae con el aire y a mitad de ciclo las manos la recolocan
    fix = k.lag(sec((0, 0, '|'), (5.0, 0, '|'), (5.35, 1, '|'), (5.75, 0.75), (6.5, 0, '|'), (10.3, 0, '|'), (10.55, -0.55, '|'), (11.2, 0, '|')), 2.6, 0.5)
    fixr = k.lag(fix, 1.9, 0.5)
    clip.weapon(name, ch, col(0.012 * late - 0.045 * fixr + k.wander(0.006, 2, 14), 0.6 * k.lag(ch[:, 1] - bl[2], 1.0, 0.6) + 0.020 * fixr + k.wander(0.006, 2, 11), 0.050 * fixr + 0.5 * k.lag(ch[:, 2], 1.0, 0.6) + k.wander(0.005, 2, 9)),
                col(0.0035 * fix + k.wander(0.0012, 2, 12), 0.0035 * late + 0.009 * fix + k.wander(0.0010, 3, 13), -0.004 * fix + k.wander(0.0010, 2, 10)))

    sole = ANKLE - R.P['footR'][1]
    for q, s in ((1, 'R'), (-1, 'L')):
        clip.loc('ctrl_codo' + s, col(q * (0.010 * br + 0.012 * fix), 0.012 * br - 0.02 * fix, 0), tol=1e-3)
        if low and s == 'R':     # pie retrasado, apoyado en el metatarso
            up = 0.75; o, h, g = contact(up)
            at, r = (0.125, h * math.cos(up) + o * math.sin(up) - R.P['footR'][1], -0.36 + g + h * math.sin(up) - o * math.cos(up)), (up, 0.12, 0)
        elif low:
            at, r = (-0.135, sole, 0.16), (0, -0.12, 0)
        else:
            at, r = (0.135 * q, sole, -0.075 if s == 'R' else 0.055), (0, 0.30 if s == 'R' else -0.08, 0)
        clip.loc('ctrl_pie' + s, (at[0] - R.P['foot' + s][0], at[1], at[2])); clip.rot('ctrl_pie' + s, r)
        clip.loc('ctrl_rodilla' + s, (0.10 * q, 0, 0))
    return clip.close(), n


# ------------------------------------------------------------------ comprobación
TOL = dict(mano=0.0015, giro=0.01, pie=0.0015, patina=0.06, alcance=0.996, brazo=0.995, bucle=1e-4, tiron=0.40, suelo=0.022, hinca=0.0)


def measure(arm, act, n):
    """Recorre la acción ya resuelta por Blender y mide lo que se ve: manos, pies, rodillas y cierre del bucle."""
    import bpy
    sc = bpy.context.scene
    arm.animation_data.action = act
    c = CLIPS.get(act.name)
    pb = arm.pose.bones
    head = lambda b: zf.G(np.array(pb[b].head))
    rest = {s: np.array((pb['foot' + s].bone.matrix_local.to_3x3().inverted()).to_4x4())[:3, :3] for s in 'RL'}
    rows = {q: [] for q in ('mano', 'giro', 'pie', 'alcance', 'brazo', 'hinca')}
    knee, sole = {s: [] for s in 'RL'}, {s: [] for s in 'RL'}
    fr = np.arange(0, n + 1)
    for f in fr:
        sc.frame_set(int(f))
        for s in 'RL':
            rows['mano'].append(np.linalg.norm(head('hand' + s) - head('ctrl_mano' + s)))
            rows['pie'].append(np.linalg.norm(head('foot' + s) - head('ctrl_pie' + s)))
            rows['giro'] += [pb[b + s].matrix.to_quaternion().rotation_difference(pb[f'mec_{b}{s}'].matrix.to_quaternion()).angle for b in ('hand', 'foot')]
            reach = np.linalg.norm(head('ctrl_pie' + s) - head('thigh' + s)) / (THIGH + SHIN)
            rows['alcance'].append(reach)
            rows['brazo'].append(np.linalg.norm(head('ctrl_mano' + s) - head('upperArm' + s)) / (UPPER + FORE))
            rows['hinca'].append(0.075 - head('shin' + s)[1])      # la rodillera sobresale 7,5 cm de la articulación
            t, l = head('shin' + s) - head('thigh' + s), head('foot' + s) - head('shin' + s)
            knee[s].append(math.acos(np.clip(t @ l / np.linalg.norm(t) / np.linalg.norm(l), -1, 1)))
            m = R.C.T @ np.array(pb['foot' + s].matrix.to_3x3()) @ rest[s] @ R.C      # giro del pie desde el reposo
            sole[s].append((head('foot' + s), m, math.asin(np.clip(-m[1, 2], -1, 1))))
    d = {q: float(max(v)) for q, v in rows.items()}
    d['giro'] = float(max(min(v, abs(TAU - v)) for v in rows['giro']))
    d['rodilla'] = float(min(min(v) for v in knee.values()))
    d['tiron'], d['patina'], d['suelo'] = 0.0, 0.0, 0.0
    for s in 'RL':
        kn = np.array(knee[s])
        if c:
            kk = np.r_[kn[-2], kn, kn[1]]
            d['tiron'] = max(d['tiron'], float(np.abs(kk[2:] - 2 * kk[1:-1] + kk[:-2]).max()))
        d['suelo'] = max(d['suelo'], *(float(-(a + m @ np.array([0, -ANKLE, q]))[1]) for a, m, _ in sole[s] for q in (-0.07, 0.175)))
        off = 0 if s == 'L' else n // 2
        for i in range(n):       # velocidad sobre el suelo del punto de la bota que apoya
            if c and (i - off) % n >= c['off']:
                continue
            (p0, m0, u0), (p1, m1, u1) = sole[s][i], sole[s][i + 1]
            o, h, _ = contact((u0 + u1) / 2)
            v = (p1 + m1 @ np.array([0, -h, o]) - p0 - m0 @ np.array([0, -h, o])) * M.FPS + np.array([0, 0, c['v'] if c else 0])
            d['patina'] = max(d['patina'], float(np.hypot(v[0], v[2])))
    d['bucle'] = 0.0
    for fc in M.fcurves(act):
        e = 0.02
        a, b = fc.evaluate(0), fc.evaluate(n)
        d['bucle'] = max(d['bucle'], abs(a - b))
        if not ('ctrl_pie' in fc.data_path and c):      # la pisada quiebra la pendiente a propósito
            d['pendiente'] = max(d.get('pendiente', 0), abs((fc.evaluate(e) - a) - (b - fc.evaluate(n - e))) / e)
    return d


def check(arm, acts):
    """Mide todas las acciones e interrumpe el proceso si alguna se sale de tolerancia."""
    bad = []
    kinds = M.audit([a for a, _ in acts])
    for act, n in acts:
        d = measure(arm, act, n)
        claves = sum(v for q, v in kinds[act.name].items() if q != 'curvas')
        print(f"FIN {act.name}: {n} fot., {kinds[act.name]['curvas']} curvas, {claves} claves | mano {d['mano']*1000:.2f} mm, pie {d['pie']*1000:.2f} mm, giro {d['giro']:.4f} | "
              f"patina {d['patina']*100:.1f} cm/s, suelo {d['suelo']*1000:.1f} mm | pierna {d['alcance']:.3f}, rodilla mín. {math.degrees(d['rodilla']):.0f}°, tirón {d['tiron']:.3f} | brazo {d['brazo']:.3f} | rodilla-suelo {-d['hinca']*100:.1f} cm | bucle {d['bucle']:.1e}, pendiente {d['pendiente']:.1e}")
        bad += [f'{act.name}.{q} = {d[q]:.4f} > {t}' for q, t in TOL.items() if d[q] > t]
        if d['pendiente'] > 2e-3:
            bad.append(f"{act.name}.pendiente = {d['pendiente']:.4f}")
    if bad:
        raise SystemExit('Error: fuera de tolerancia\n  ' + '\n  '.join(bad))
