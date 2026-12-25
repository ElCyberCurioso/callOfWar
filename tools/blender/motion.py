"""Movimiento con peso: de una intención (poses y golpes) a curvas Bézier editables.

1. `path`     recorrido por poses clave, con paradas y llegadas a golpe.
2. `follow`   muelle de segundo orden que persigue ese recorrido: retraso, sobreimpulso y golpes. Cada canal tiene su
              frecuencia, así que ninguno llega a la vez que otro.
3. `ring`     vibración amortiguada del metal tras un impacto.
4. `fit`      ajusta el resultado con el menor número de claves; las pendientes van en los tiradores. Todo es Bézier.
"""
import math

import numpy as np

FPS = 60
SUB = 8          # pasos de simulación por fotograma
TAU = math.tau


def grid(dur):
    return np.arange(int(round(dur * FPS)) * SUB + 1) / (FPS * SUB)


def path(t, keys):
    """keys: (t, valor[, modo]). Sin modo: paso continuo que no rebasa las claves. '|': parada. 'hit': llega con velocidad y se para en seco."""
    K = [(k[0], float(k[1]), k[2] if len(k) > 2 else '') for k in keys]
    x = np.array([k[0] for k in K]); y = np.array([k[1] for k in K]); n = len(K)
    if n == 1:
        return np.full(len(t), y[0])
    h = np.diff(x); s = np.diff(y) / h
    a, b = np.zeros(n), np.zeros(n)      # pendiente al llegar y al salir
    for i in range(1, n - 1):
        if s[i - 1] * s[i] > 0:           # media armónica (Fritsch-Butland): monótono entre claves
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            a[i] = b[i] = (w1 + w2) / (w1 / s[i - 1] + w2 / s[i])
    for i, k in enumerate(K):
        if k[2] == '|':
            a[i] = b[i] = 0
        elif k[2] == 'hit' and i:
            a[i], b[i] = 1.9 * s[i - 1], 0
    i = np.clip(np.searchsorted(x, t, 'right') - 1, 0, n - 2)
    u = np.clip((t - x[i]) / h[i], 0, 1)
    return (2 * u ** 3 - 3 * u * u + 1) * y[i] + (u ** 3 - 2 * u * u + u) * h[i] * b[i] + (3 * u * u - 2 * u ** 3) * y[i + 1] + (u ** 3 - u * u) * h[i] * a[i + 1]


def follow(t, target, hz, zeta, hits=(), loop=False):
    """Muelle hacia `target`. hits: (instante, velocidad). Con `loop` se repite hasta que el ciclo cierra."""
    w = TAU * hz; dt = t[1] - t[0]; n = len(t)
    imp = np.zeros(n)
    for q, v in hits:
        imp[int(round(q / dt)) % (n - 1 if loop else n)] += v
    x, v = target[0], 0.0
    y = np.empty(n)
    for _ in range(6 if loop else 1):
        for i in range(n):
            y[i] = x
            if loop and i == n - 1:
                break
            v += imp[i]
            v += (w * w * (target[i] - x) - 2 * zeta * w * v) * dt
            x += v * dt
    return y


def ring(t, at, amp, hz, decay, phase=0.0):
    """Vibración que arranca de golpe en `at` y se apaga: e^-decay·t."""
    u = np.maximum(0, t - at)
    return amp * np.exp(-decay * u) * np.sin(TAU * hz * u + phase) * (t >= at) - amp * math.sin(phase) * np.exp(-decay * u) * (t >= at) * np.exp(-60 * u)


def settle(t, y, dur, span=0.16):
    """Lleva el final exactamente a cero sin que se note el corte."""
    u = np.clip((t - (dur - span)) / span, 0, 1)
    return y * (1 - u * u * u * (u * (u * 6 - 15) + 10))


def fit(y, tol, breaks=(), loop=False):
    """Claves (fotograma, valor, pendiente al llegar, pendiente al salir) en fotogramas enteros. `breaks`: segundos donde la pendiente se quiebra."""
    N = (len(y) - 1) // SUB
    d = np.gradient(y) * SUB            # por fotograma
    if loop:
        d[0] = d[-1] = (y[1] - y[-2]) / 2 * SUB
    L, R = d.copy(), d.copy()
    br = sorted({min(N, max(0, int(round(b * FPS)))) for b in breaks})
    for b in br:
        i = b * SUB
        if i >= 2:
            L[i] = (3 * y[i] - 4 * y[i - 1] + y[i - 2]) / 2 * SUB
        if i <= len(y) - 3:
            R[i] = (-3 * y[i] + 4 * y[i + 1] - y[i + 2]) / 2 * SUB
    if not loop:
        L[0] = R[-1] = 0
    def seg(a, b, out):
        h = b - a
        i0, i1 = a * SUB, b * SUB
        u = np.arange(i1 - i0 + 1) / (i1 - i0)
        q = (2 * u ** 3 - 3 * u * u + 1) * y[i0] + (u ** 3 - 2 * u * u + u) * h * R[i0] + (3 * u * u - 2 * u ** 3) * y[i1] + (u ** 3 - u * u) * h * L[i1]
        e = np.abs(q - y[i0:i1 + 1])
        if h > 1 and e.max() > tol:
            m = min(b - 1, max(a + 1, a + int(round(e.argmax() / SUB))))
            seg(a, m, out); out.append(m); seg(m, b, out)
    ks = [0]
    for a, b in zip([0, *[b for b in br if 0 < b < N]], [*[b for b in br if 0 < b < N], N]):
        seg(a, b, ks); ks.append(b)
    ks = sorted(set(ks))
    if np.ptp(y) < 1e-7:
        ks = [0, N]
    return [(k, float(y[k * SUB]), float(L[k * SUB]), float(R[k * SUB])) for k in ks]


def write(fc, keys, sign=1.0, frame0=0):
    """Vuelca las claves de `fit` en una curva: Bézier con los tiradores a un tercio del tramo (equivale a la pendiente exacta)."""
    pts = fc.keyframe_points
    pts.add(len(keys) - len(pts))
    for p, (f, v, _, _) in zip(pts, keys):
        p.co = (frame0 + f, v * sign); p.interpolation = 'BEZIER'
    for i, (p, (f, v, a, b)) in enumerate(zip(pts, keys)):
        dl = (f - keys[i - 1][0]) / 3 if i else 1.0
        dr = (keys[i + 1][0] - f) / 3 if i + 1 < len(keys) else 1.0
        kind = 'ALIGNED' if abs(a - b) < 1e-5 + 0.02 * max(abs(a), abs(b)) else 'FREE'
        p.handle_left_type = p.handle_right_type = 'FREE'
        p.handle_left = (frame0 + f - dl, (v - a * dl) * sign)
        p.handle_right = (frame0 + f + dr, (v + b * dr) * sign)
        p.handle_left_type = p.handle_right_type = kind
    fc.update()


def fcurves(act):
    return [fc for ly in act.layers for st in ly.strips for bag in st.channelbags for fc in bag.fcurves]


def audit(actions):
    """Ninguna curva puede tener tramos lineales. CONSTANT solo se admite en saltos fuera de cuadro. -> {acción: resumen}"""
    out = {}
    for a in actions:
        kinds = {}
        for fc in fcurves(a):
            for k in fc.keyframe_points:
                kinds[k.interpolation] = kinds.get(k.interpolation, 0) + 1
            if any(k.interpolation == 'LINEAR' for k in fc.keyframe_points):
                raise SystemExit(f'{a.name}: curva lineal en {fc.data_path}[{fc.array_index}]')
        out[a.name] = dict(curvas=len(fcurves(a)), **kinds)
    return out
