"""Cuts the CC0 recordings of docs/AUDIO_CC0.md into single takes for prepare.py. Needs Blender's Python (numpy + aud).

    blender -b --factory-startup -P tools/audio/cut_cc0.py

Reads art/audio-src/firearms/wav/*.wav (The Free Firearm Sound Library, "Prepared SFX Library.zip" unpacked flat) and
art/audio-src/kenney/*.ogg (Kenney, Impact Sounds). Writes art/audio-raw/<name>_<NN>.wav, mono, 48 kHz.
"""
import os
import sys
import traceback

import aud
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GUNS = os.path.join(ROOT, 'art', 'audio-src', 'firearms', 'wav')
KENNEY = os.path.join(ROOT, 'art', 'audio-src', 'kenney')
OUT = os.path.join(ROOT, 'art', 'audio-raw')
RATE = 48000
SHOT_BOOST, HIT_BOOST = 12, 6  # dB

# name: (file, shots in it, seconds kept, speed). One gun per family, so the timbre does not jump from shot to shot.
# With only two shots, each of the two microphones gives a take. Below 1 the shot gets deeper (there is no LMG nor .44).
SHOTS = {
    'rifle_shot': ('D_32P', 2, 2.0, 1.0),     # AR-15, 5.56
    'smg_shot': ('G_31P', 3, 1.5, 1.0),       # Carl Gustav M45, 9 mm
    'sniper_shot': ('M_21P', 4, 3.0, 0.9),    # Mosin Nagant, 7.62x54
    'shotgun_shot': ('O_21P', 2, 2.0, 1.0),   # Benelli Nova, 12 gauge
    'lmg_shot': ('C_28P', 4, 2.0, 0.88),      # AK-47, 7.62x39
    'pistol_shot': ('X_39P', 3, 1.5, 1.0),    # Walther PPQ, 9 mm
    'magnum_shot': ('V_27P', 2, 2.0, 0.88),   # Smith & Wesson 642, .38
}
# name: Kenney sound (five takes each)
HITS = {
    'grenade_bounce_hard': 'impact_metal_medium',
    'grenade_bounce_metal': 'impact_plate_light',
    'grenade_bounce_wood': 'impact_wood_light',
    'grenade_bounce_soft': 'impact_punch_medium',
    'impact_metal': 'impact_metal_light',
    'melee_hit': 'impact_punch_heavy',
}


def load(path, speed=1.0):
    snd = aud.Sound.file(path)
    rate = snd.specs[0]
    if speed != 1:
        snd = aud.Sound.buffer(np.ascontiguousarray(snd.data(), dtype=np.float32), rate * speed)
    return np.array(snd.resample(RATE, 3).data(), dtype=np.float64)


def onsets(x):
    """First sample of each shot: jumps of 26 dB in 10 ms windows, at least a second apart."""
    win = RATE // 100
    env = np.sqrt(np.add.reduceat(x ** 2, np.arange(0, len(x), win)) / win)
    found = []
    for i in np.nonzero(env > env.max() * 0.2)[0]:
        if found and i - found[-1][0] < 100:
            continue
        a = max(0, i - 3) * win
        near = np.abs(x[a:a + 8 * win])
        found.append((i, a + int(np.argmax(near > near.max() * 10 ** (-36 / 20)))))
    return [s for _, s in found]


def compact(x, boost):
    """Boosts by `boost` dB into a limiter (3 ms look-ahead, 8 ms release): a bare recording is all peak and sounds thin."""
    x = x / np.abs(x).max() * 10 ** (boost / 20)
    block = RATE // 1000
    peak = np.maximum.reduceat(np.abs(x), np.arange(0, len(x), block))
    padded = np.pad(peak, 3, 'edge')
    held = np.max([padded[i:i + len(peak)] for i in range(7)], axis=0)
    gain, g = np.empty(len(held)), 1.0
    for i, h in enumerate(held):
        want = min(1.0, 1 / h) if h else 1.0
        g = want if want < g else want + (g - want) * np.exp(-1 / 8)
        gain[i] = g
    return x * np.interp(np.arange(len(x)), np.arange(len(gain)) * block + block / 2, gain)


def write(name, n, x):
    data = np.ascontiguousarray(x[:, None], dtype=np.float32)
    aud.Sound.buffer(data, RATE).write(os.path.join(OUT, f'{name}_{n:02}.wav'), RATE, 1, aud.FORMAT_FLOAT32,
                                       aud.CONTAINER_WAV, aud.CODEC_PCM)


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, (file, shots, secs, speed) in SHOTS.items():
        a = load(os.path.join(GUNS, f'{file}.wav'), speed)
        at = onsets(a.mean(1))
        if len(at) != shots:
            raise ValueError(f'{file}: {len(at)} shots found, expected {shots}')
        takes = [(s, ch) for s in at for ch in ((0, 1) if shots < 3 else (None,))]
        for n, (s, ch) in enumerate(takes, 1):
            following = min([o for o in at if o > s], default=len(a))
            s = max(0, s - RATE // 500)
            end = min(s + int(secs * RATE), following - RATE // 10)
            x = (a.mean(1) if ch is None else a[:, ch])[s:end].copy()
            x = compact(x, SHOT_BOOST)
            fade = len(x) // 3
            x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
            write(name, n, x)
        print(f'{name}: {len(takes)} takes of {file}, shots at {[round(float(s) / RATE, 2) for s in at]}')
    for name, source in HITS.items():
        for n in range(5):
            write(name, n + 1, compact(load(os.path.join(KENNEY, f'{source}_{n:03}.ogg')).mean(1), HIT_BOOST))
        print(f'{name}: 5 takes of {source}')


try:
    main()
except BaseException:  # Blender would exit 0 after a traceback
    traceback.print_exc()
    sys.stderr.flush()
    os._exit(1)
