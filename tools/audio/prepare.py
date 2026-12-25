"""Prepares the raw sound takes (ElevenLabs) used by the client. Needs Blender's Python (numpy + aud).

    blender -b --factory-startup -P tools/audio/prepare.py -- [raw folder] [--out <dir>] [--manifest <file>]

Reads <name>_<NN>.{mp3,wav,ogg} from the raw folder (default art/audio-raw); the valid names are the ones in
the tables of docs/AUDIO_ELEVENLABS.md. Writes client/public/audio/<name>_<n>.ogg (Opus, n = 1..count) and
client/src/audio/samples.generated.ts:
  loops      (ambient_*, music_*, *_loop) stereo kept, silence trimmed, end crossfaded into the start
  one-shots  mono, trimmed to the onset and to the end of the tail
All peak normalised to -0.5 dBFS. Only the sounds present in the raw folder are replaced; the rest stay as they are.
"""
import argparse
import os
import re
import sys
import traceback

import aud
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DOC = os.path.join(ROOT, 'docs', 'AUDIO_ELEVENLABS.md')
RATE = 48000
PEAK = 10 ** (-0.5 / 20)


def db(x):
    return 10 ** (x / 20)


def is_loop(name):
    return name.startswith(('ambient_', 'music_')) or name.endswith('_loop')


def load(path):
    """Decodes to (frames, channels) float64 at 48 kHz."""
    snd = aud.Sound.file(path)
    rate, a = snd.specs[0], snd.data()
    if not len(a) or not np.isfinite(a).all():
        raise ValueError('no audio data')
    if rate != RATE:
        n = round(len(a) * RATE / rate)
        # aud comes out a sample short: give it a little extra to cut from
        padded = np.ascontiguousarray(np.pad(a, ((0, 64), (0, 0)), 'edge'), dtype=np.float32)
        a = aud.Sound.buffer(padded, rate).resample(RATE, 3).data()[:n]
        if len(a) != n:
            raise ValueError(f'resampling gave {len(a)} frames, expected {n}')
    return np.array(a, dtype=np.float64)


def make_loop(a, name):
    a = a[:, :2]
    level = np.abs(a).max(1)
    loud = np.nonzero(level > level.max() * db(-55))[0]
    a = a[loud[0]:loud[-1] + 1]
    n = int((1.5 if name.startswith('music_') else 0.5) * RATE)
    if len(a) < 2 * n:
        raise ValueError(f'too short to loop ({len(a) / RATE:.2f} s)')
    # equal-power fold of the tail over the head: the last sample is then followed by its real successor
    t = np.linspace(0, np.pi / 2, n)[:, None]
    out = a[:-n].copy()
    out[:n] = a[:n] * np.sin(t) + a[-n:] * np.cos(t)
    return out


def make_shot(a, name):
    x = a.mean(1)
    peak = np.abs(x).max()
    slow = name.startswith(('amb_', 'thunder', 'voice_'))
    onset = np.argmax(np.abs(x) > peak * db(-45 if slow else -36))
    x = x[max(0, onset - int((0.010 if slow else 0.002) * RATE)):].copy()
    win = RATE // 100
    rms = np.sqrt(np.add.reduceat(x ** 2, np.arange(0, len(x), win)) / win)
    loud = np.nonzero(rms > peak * db(-55))[0]
    x = x[:(loud[-1] + 1) * win if len(loud) else len(x)]
    for n, part in ((RATE // 1000, slice(None)), (int(0.015 * RATE), slice(None, None, -1))):
        n = min(n, len(x))
        x[part][:n] *= np.linspace(0, 1, n)
    return x[:, None]


def second_hit(x):
    """True if the envelope falls 15 dB and climbs back to within 6 dB of the peak 120 ms or more after the hit."""
    win = RATE // 100
    env = np.sqrt(np.add.reduceat(x ** 2, np.arange(0, len(x), win)) / win)
    top = env.max()
    first = np.argmax(env >= top * db(-6))  # first loud window, so a louder second hit is caught too
    dropped = np.maximum.accumulate(env[first:] < top * db(-15))
    return bool((dropped & (env[first:] >= top * db(-6)))[13:].any())


def process(path, name):
    a = load(path)
    raw_peak = np.abs(a).max()
    if raw_peak < db(-70):
        raise ValueError('silent')
    loop = is_loop(name)
    if not loop and np.abs(a.mean(1)).max() < db(-70):
        raise ValueError('silent once mixed to mono (channels in opposite phase)')
    out = make_loop(a, name) if loop else make_shot(a, name)
    out *= PEAK / np.abs(out).max()
    warns = []
    if raw_peak < db(-30):
        warns.append(f'very quiet take ({20 * np.log10(raw_peak):.0f} dBFS)')
    checked = re.search('shot|suppressed|distant', name) or name.startswith(('step_', 'sprint_', 'impact_'))
    if not loop and checked and second_hit(out[:, 0]):
        warns.append('possible second hit')
    return out, warns


def save(path, a, bitrate):
    """Encodes, then turns down and encodes again while Opus overshoots the target peak."""
    for _ in range(3):
        if os.path.exists(path):
            os.remove(path)
        data = np.ascontiguousarray(a, dtype=np.float32)
        aud.Sound.buffer(data, RATE).write(path, RATE, a.shape[1], aud.FORMAT_FLOAT32, aud.CONTAINER_OGG,
                                           aud.CODEC_OPUS, bitrate)
        if not os.path.isfile(path) or not os.path.getsize(path):
            raise OSError(f'could not write {path}')
        got = np.abs(aud.Sound.file(path).data()).max()
        if got <= PEAK * 1.01:
            break
        a = a * (PEAK / got)


def main():
    ap = argparse.ArgumentParser(prog='prepare.py')
    ap.add_argument('raw', nargs='?', default=os.path.join(ROOT, 'art', 'audio-raw'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'client', 'public', 'audio'))
    ap.add_argument('--manifest', default=os.path.join(ROOT, 'client', 'src', 'audio', 'samples.generated.ts'))
    args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])

    with open(DOC, encoding='utf-8') as f:
        names = set(re.findall(r'^\| `(\w+)` \|', f.read(), re.M))
    if not names:
        raise ValueError(f'no sound names found in {DOC}')
    if not os.path.isdir(args.raw):
        raise FileNotFoundError(f'raw folder not found: {args.raw}')

    takes = {}
    for file in sorted(os.listdir(args.raw)):
        if file.startswith('.') or not os.path.isfile(os.path.join(args.raw, file)):
            continue
        m = re.fullmatch(r'(\w+)_(\d+)\.(?i:mp3|wav|ogg)', file)
        if not m or m[1] not in names:
            print(f'SKIP {file}: unknown name')
            continue
        takes.setdefault(m[1], []).append((int(m[2]), file))

    os.makedirs(args.out, exist_ok=True)
    written, total_s, total_kb, total_warns = set(), 0.0, 0.0, 0
    for name in sorted(takes):  # sorted() copies, so entries can be dropped
        count, secs, kb, warns = 0, 0.0, 0.0, []
        for _, file in sorted(takes[name]):
            try:
                a, notes = process(os.path.join(args.raw, file), name)
            except Exception as e:
                print(f'SKIP {file}: {e}')
                continue
            count += 1
            out = f'{name}_{count}.ogg'
            path = os.path.join(args.out, out)
            save(path, a, 96000 if is_loop(name) else 64000)
            written.add(out)
            secs += len(a) / RATE
            kb += os.path.getsize(path) / 1024
            warns += [f'{file}: {w}' for w in notes]
        if count < 3 and not (is_loop(name) or name.startswith(('voice_', 'amb_', 'thunder'))):
            warns.append('fewer than 3 takes')
        if not count:
            del takes[name]  # nothing usable: keep the takes it had
        total_s, total_kb, total_warns = total_s + secs, total_kb + kb, total_warns + len(warns)
        note = f'  WARNING {"; ".join(warns)}' if warns else ''
        print(f'{name:24} {count} takes {secs:7.2f} s {kb:7.1f} KB{note}')

    counts = {}
    for file in os.listdir(args.out):
        m = re.fullmatch(r'(\w+)_\d+\.ogg', file)
        if not m or m[1] not in names:
            continue
        if m[1] in takes and file not in written:
            os.remove(os.path.join(args.out, file))
            print(f'removed stale {file}')
        else:
            counts[m[1]] = counts.get(m[1], 0) + 1

    body = ''.join(f'  {name}: {counts[name]},\n' for name in sorted(counts))
    os.makedirs(os.path.dirname(os.path.abspath(args.manifest)), exist_ok=True)
    with open(args.manifest, 'w', encoding='utf-8', newline='\n') as f:
        f.write('/** Generado por tools/audio/prepare.py: tomas disponibles de cada grabación. No editar a mano. */\n'
                'export const SAMPLES: Readonly<Record<string, number>> = {' + (f'\n{body}' if body else '') + '};\n')
    print(f'this run: {len(written)} takes, {total_s:.1f} s, {total_kb:.0f} KB, {total_warns} warnings; '
          f'available: {len(counts)}/{len(names)} names, {sum(counts.values())} takes')


try:
    main()
except BaseException as e:  # Blender would exit 0 after a traceback
    if not (isinstance(e, SystemExit) and not e.code):
        traceback.print_exc()
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(1)
