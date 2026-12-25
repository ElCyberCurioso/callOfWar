"""Esqueleto del soldado: mismas articulaciones que `SOLDIER_BONES` (client/src/render/avatar/body.ts), en pose A."""
import math

import numpy as np

ARM_A = math.radians(42)  # separación de los brazos en la pose de modelado
LEG_A = math.radians(4)

# articulaciones en reposo del juego (brazos colgando), espacio de juego
J = {
    'pelvis': (0, 0.95, 0), 'spine': (0, 1.07, 0), 'chest': (0, 1.23, 0), 'neck': (0, 1.458, 0), 'head': (0, 1.533, 0.012),
    'upperArmR': (0.205, 1.43, 0), 'upperArmL': (-0.205, 1.43, 0), 'thighR': (0.1, 0.90, 0), 'thighL': (-0.1, 0.90, 0),
}
J = {k: np.array(v, float) for k, v in J.items()}
UPPER, FORE, THIGH, SHIN = 0.29, 0.26, 0.42, 0.40


def arm_dir(side):
    return np.array([math.sin(ARM_A) * side, -math.cos(ARM_A), 0])


def leg_dir(side):
    return np.array([math.sin(LEG_A) * side, -math.cos(LEG_A), 0])
