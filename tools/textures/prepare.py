"""Prepares the scanned CC0 textures (Poly Haven) used by the client.

    python tools/textures/prepare.py <folder with <id>_{Diffuse,nor_gl,arm}.jpg>

Writes client/public/textures/hi/<scan>_{c,n}.webp (1024 px), lo/<scan>_{c,n,m}.webp (512 px) and
client/src/engine/scans.generated.ts:
  c  colour, partly greyed so the map's paint colour can be applied on top, exposure normalised
  n  tangent-space normal (XY = +slope, the convention of Babylon's left-handed frame) + height in alpha (integrated from the normals, only with parallax)
  m  R ambient occlusion, G roughness, B metalness
Sources, licence and URLs: LICENSES.md.
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'client', 'public', 'textures')

# scan: (source id, grey 0..1, metres per repeat, paint tint 0..1, parallax depth, metal: 'arm' | 'chips' | 'none')
SCANS = {
    'concrete': ('concrete_wall_008', 0.55, 3.0, 0.9, 0.012, 'none'),
    'concreteFloor': ('concrete_floor_worn_001', 0.8, 2.4, 0.9, 0.0, 'none'),
    'asphalt': ('asphalt_02', 0.7, 3.0, 0.85, 0.02, 'none'),
    'brick': ('red_brick_03', 0.0, 1.5, 0.45, 0.03, 'none'),
    'panel': ('box_profile_metal_sheet', 1.0, 2.0, 1.0, 0.03, 'chips'),
    'plates': ('metal_plate', 0.75, 1.0, 0.9, 0.012, 'arm'),
    'metal': ('blue_metal_plate', 1.0, 2.6, 1.0, 0.0, 'chips'),
    'rust': ('rusty_metal_02', 0.0, 2.0, 0.6, 0.0, 'none'),
    'wood': ('weathered_planks', 0.15, 2.0, 0.75, 0.015, 'none'),
    'snow': ('snow_02', 1.0, 3.0, 1.0, 0.0, 'none'),
    'sand': ('sand_01', 0.3, 3.5, 0.9, 0.0, 'none'),
    'dirt': ('brown_mud_dry', 0.2, 2.5, 0.8, 0.025, 'none'),
    'tiles': ('large_grey_tiles', 0.6, 2.0, 0.9, 0.012, 'none'),
    'linen': ('rough_linen', 1.0, 0.18, 1.0, 0.0, 'none'),
    'jersey': ('cotton_jersey', 1.0, 0.16, 1.0, 0.0, 'none'),
    'leather': ('fabric_leather_02', 0.85, 0.35, 1.0, 0.0, 'none'),
}


def to_lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def to_srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def load(src, name, kind):
    im = Image.open(os.path.join(src, f'{name}_{kind}.jpg')).convert('RGB')
    if im.size != (1024, 1024):
        im = im.resize((1024, 1024), Image.LANCZOS)
    return np.asarray(im, dtype=np.float64) / 255


def mirror_crop(a, normal=False):
    """Leather has a seam: keeps the clean right half and mirrors it so it still tiles."""
    h = a[:, 512:]
    m = h[:, ::-1].copy()
    if normal:
        m[..., 0] = 1 - m[..., 0]
    return np.concatenate([h, m], axis=1)


def blur(a, sigma):
    f = np.fft.fftfreq(a.shape[0])[:, None] ** 2 + np.fft.fftfreq(a.shape[1])[None, :] ** 2
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * np.pi ** 2 * sigma ** 2 * f)))


def height_from_normal(n):
    """Frankot-Chellappa integration (periodic), returned as 0..1 with 1 = highest."""
    v = n * 2 - 1
    z = np.maximum(v[..., 2], 0.15)
    p, q = -v[..., 0] / z, v[..., 1] / z  # dh/dx, dh/dy(down)
    wx = np.fft.fftfreq(n.shape[1])[None, :] * 2 * np.pi
    wy = np.fft.fftfreq(n.shape[0])[:, None] * 2 * np.pi
    d = wx ** 2 + wy ** 2
    d[0, 0] = 1
    h = np.real(np.fft.ifft2((-1j * wx * np.fft.fft2(p) - 1j * wy * np.fft.fft2(q)) / d))
    h -= blur(h, 90)  # drop the slow drift of the integration
    lo, hi = np.percentile(h, 1), np.percentile(h, 99)
    return np.clip((h - lo) / max(1e-9, hi - lo), 0, 1)


def flatten_macro(lin, keep):
    """Removes large light/dark areas: they are what makes the repeats visible."""
    lum = lin @ np.array([0.2126, 0.7152, 0.0722])
    low = np.maximum(blur(lum, 120), 1e-3)
    return lin * ((lum.mean() / low) ** (1 - keep))[..., None]


# seen at arm's length or almost flat: 512 px is enough
SMALL = {'concreteFloor', 'linen', 'jersey', 'leather', 'snow'}


def convert(job):
    src, key = job
    sid, grey, tile, tint, relief, metal = SCANS[key]
    c, n, m = load(src, sid, 'Diffuse'), load(src, sid, 'nor_gl'), load(src, sid, 'arm')
    if key == 'leather':
        c, n, m = mirror_crop(c), mirror_crop(n, True), mirror_crop(m)
    weights = np.array([0.2126, 0.7152, 0.0722])
    lin = flatten_macro(to_lin(c), 0.35)
    if key == 'snow':  # the scan has dirty pits: keep only a hint of them
        lin = lin ** 0.35
    lum = lin @ weights
    lin = lin * (1 - grey) + lum[..., None] * grey
    lin = lin * min(0.42 / lum.mean(), 0.97 / np.percentile(lin, 99.7))
    lum = lin @ weights
    mean = [float(x) for x in np.clip(lin, 0, 1).reshape(-1, 3).mean(0)]
    if metal == 'chips':  # bare metal where the paint is scratched (brighter than its surroundings)
        m[..., 2] = np.clip((lum / np.maximum(blur(lum, 12), 1e-3) - 1.35) / 0.4, 0, 1)
    elif metal == 'none':
        m[..., 2] = 0
    rough = float(m[..., 1].mean())
    if relief > 0:
        n = np.concatenate([n, height_from_normal(n)[..., None]], axis=2)
    # Babylon's tangent frame (left-handed scene, default flags) comes out negated, so the files store the
    # slope (+dh/du, +dh/dv). material.invertNormalMapX/Y would do the same but breaks the parallax.
    n[..., :2] = 1 - n[..., :2]
    jobs = [('lo', 512, 'c', to_srgb(lin), 72), ('lo', 512, 'n', n, 78), ('lo', 512, 'm', m, 62)]
    if key not in SMALL:
        jobs += [('hi', 1024, 'c', to_srgb(lin), 68), ('hi', 1024, 'n', n, 72)]
    # smooth surfaces compress very well: they keep more quality
    boost = 20 if key in SMALL or key in ('metal', 'rust', 'panel') else 0
    size = 0
    for folder, px, suffix, arr, q in jobs:
        im = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8))
        if px != 1024:
            im = im.resize((px, px), Image.LANCZOS)
        path = os.path.join(OUT, folder, f'{key}_{suffix}.webp')
        im.save(path, 'WEBP', quality=min(94, q + boost), alpha_quality=15, method=4, exact=True)
        size += os.path.getsize(path)
    print(f'{key:14} rough {rough:.2f} mean {[round(x, 3) for x in mean]} {size // 1024} KB', flush=True)
    return (
        f"  {key}: {{ mean: [{mean[0]:.4f}, {mean[1]:.4f}, {mean[2]:.4f}], rough: {rough:.3f}, tile: {tile}, tint: {tint}, "
        f"relief: {relief}, metal: {'true' if metal != 'none' else 'false'}, hi: {'false' if key in SMALL else 'true'} }},"
    )


def main():
    for folder in ('hi', 'lo'):
        os.makedirs(os.path.join(OUT, folder), exist_ok=True)
    with ProcessPoolExecutor(4) as pool:
        rows = list(pool.map(convert, [(sys.argv[1], k) for k in SCANS]))
    with open(os.path.join(ROOT, 'client', 'src', 'engine', 'scans.generated.ts'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('/** Generated by tools/textures/prepare.py: statistics of the scanned textures. Do not edit. */\n')
        f.write('export interface ScanInfo {\n  /** Mean linear colour. */\n  mean: readonly [number, number, number];\n  /** Mean roughness of the map. */\n  rough: number;\n')
        f.write('  /** Metres per repeat. */\n  tile: number;\n  /** How much of the paint colour is applied (0 = the scan keeps its own colour). */\n  tint: number;\n')
        f.write('  /** Parallax depth (UV units), 0 = none. */\n  relief: number;\n  /** The map marks bare metal. */\n  metal: boolean;\n  /** Colour and normal also exist at 1024 px. */\n  hi: boolean;\n}\n\nexport const SCANS = {\n')
        f.write('\n'.join(rows))
        f.write('\n} as const satisfies Record<string, ScanInfo>;\n\nexport type ScanId = keyof typeof SCANS;\n')


if __name__ == '__main__':
    main()
