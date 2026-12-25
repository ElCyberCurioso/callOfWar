"""Mapas de 512 px para las armas que llevan los demás jugadores.  -> client/public/models/lo/<blend>_*.webp

    -- blend=halcyon_g3,rifle
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import zf

OUT = os.path.join(zf.ROOT, 'client', 'public', 'models', 'lo')
os.makedirs(OUT, exist_ok=True)
s = bpy.context.scene
s.view_settings.view_transform = 'Raw'
s.render.image_settings.file_format = 'WEBP'; s.render.image_settings.color_mode = 'RGB'
for name in zf.arg('blend').split(','):
    kb = 0
    for k, q in (('color', 84), ('normal', 86), ('orm', 78)):
        im = bpy.data.images.load(os.path.join(zf.ROOT, 'art', 'build', f'{name}_{k}.png')); im.colorspace_settings.name = 'Non-Color'
        im.scale(512, 512)
        s.render.image_settings.quality = q
        f = os.path.join(OUT, f'{name}_{k}.webp'); im.save_render(f, scene=s); kb += os.path.getsize(f) // 1024
        bpy.data.images.remove(im)
    print(f'EXPORTADO lo/{name}: {kb} KB')
