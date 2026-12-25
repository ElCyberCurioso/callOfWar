"""Compacta un GLB de Blender: cuantiza los vértices (KHR_mesh_quantization), aligera las animaciones y enlaza las texturas externas."""
import json
import struct

import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read(path):
    b = open(path, 'rb').read()
    n = struct.unpack_from('<I', b, 12)[0]
    j = json.loads(b[20:20 + n])
    return j, b[20 + n + 8:]


def arr(j, bin_, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
    t, c = CT[a['componentType']], NC[a['type']]
    off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    st = v.get('byteStride') or np.dtype(t).itemsize * c
    raw = np.frombuffer(bin_, np.uint8, st * (a['count'] - 1) + np.dtype(t).itemsize * c, off)
    out = np.lib.stride_tricks.as_strided(raw, (a['count'], np.dtype(t).itemsize * c), (st, 1)).copy().view(t).reshape(a['count'], c)
    if a.get('normalized'):
        out = out.astype(np.float32) / np.iinfo(t).max
    return out


class Writer:
    def __init__(self):
        self.bin = bytearray(); self.views = []; self.acc = []

    def put(self, a, ctype, kind, normalized=False, target=None, minmax=False):
        a = np.ascontiguousarray(a, CT[ctype])
        size = a.dtype.itemsize * (a.shape[1] if a.ndim > 1 else 1)
        stride = (size + 3) & ~3
        if stride != size and target == 34962:
            p = np.zeros((len(a), stride), np.uint8); p[:, :size] = a.view(np.uint8).reshape(len(a), size); raw = p.tobytes()
        else:
            raw = a.tobytes(); stride = 0
        while len(self.bin) % 4:
            self.bin.append(0)
        v = dict(buffer=0, byteOffset=len(self.bin), byteLength=len(raw))
        if stride:
            v['byteStride'] = stride
        if target:
            v['target'] = target
        self.bin += raw; self.views.append(v)
        c = dict(bufferView=len(self.views) - 1, componentType=ctype, count=len(a), type=kind)
        if normalized:
            c['normalized'] = True
        if minmax:
            q = a.reshape(len(a), -1); c['min'] = [float(x) for x in q.min(0)]; c['max'] = [float(x) for x in q.max(0)]
        self.acc.append(c)
        return len(self.acc) - 1


def pack(src, dst, textures=None, anim_step=1, keep_translation=(), extras=None):
    """textures: {'color'|'normal'|'orm': uri}. anim_step: función nombre -> paso de fotogramas."""
    j, bin_ = read(src)
    w = Writer()
    boxes = {}
    # caja común por malla: posiciones a 16 bits con escala y traslado en el nodo no valen con piel; se usa una caja global
    j.setdefault('meshes', [])
    allp = [arr(j, bin_, p['attributes']['POSITION']) for m in j['meshes'] for p in m['primitives']]
    skinned = bool(j.get('skins'))
    r = float(max((np.abs(a).max() for a in allp), default=1)) * 1.0001
    for m in j['meshes']:
        for p in m['primitives']:
            at = p['attributes']; new = {}
            q = arr(j, bin_, at['POSITION'])
            new['POSITION'] = w.put(np.round(q / r * 32767), 5122, 'VEC3', True, 34962, True)
            n = arr(j, bin_, at['NORMAL']); new['NORMAL'] = w.put(np.round(n * 127), 5120, 'VEC3', True, 34962)
            uv = np.clip(arr(j, bin_, at['TEXCOORD_0']), 0, 1); new['TEXCOORD_0'] = w.put(np.round(uv * 65535), 5123, 'VEC2', True, 34962)
            if 'COLOR_0' in at:
                c = arr(j, bin_, at['COLOR_0'])[:, :3]
                new['COLOR_0'] = w.put(np.round(np.sqrt(np.clip(c / 1.0, 0, 1)) * 255), 5121, 'VEC3', True, 34962)
            if 'JOINTS_0' in at:
                new['JOINTS_0'] = w.put(arr(j, bin_, at['JOINTS_0']), 5121, 'VEC4', False, 34962)
                k = arr(j, bin_, at['WEIGHTS_0']); k = k / k.sum(1, keepdims=True); b = np.floor(k * 255)
                b[np.arange(len(b)), k.argmax(1)] += 255 - b.sum(1)
                new['WEIGHTS_0'] = w.put(b, 5121, 'VEC4', True, 34962)
            p['attributes'] = new
            ix = arr(j, bin_, p['indices']).ravel()
            p['indices'] = w.put(ix, 5123 if len(q) < 65535 else 5125, 'SCALAR', target=34963)
    # la escala de la cuantización: en las matrices inversas de la piel, o en el nodo si no la hay
    for s in j.get('skins', []):
        m = arr(j, bin_, s['inverseBindMatrices']).copy()
        m[:, :12] *= r
        s['inverseBindMatrices'] = w.put(m, 5126, 'MAT4')
    if not skinned:
        for n in j['nodes']:
            if 'mesh' in n:
                n['scale'] = [x * r for x in n.get('scale', [1, 1, 1])]
    for a in j.get('animations', []):
        step = anim_step(a['name']) if callable(anim_step) else anim_step
        ch, sm = [], []
        for c in a['channels']:
            name = j['nodes'][c['target']['node']]['name']; path = c['target']['path']
            if path == 'scale' or (path == 'translation' and name not in keep_translation):
                continue
            s = a['samplers'][c['sampler']]
            t, v = arr(j, bin_, s['input']), arr(j, bin_, s['output'])
            if len(t) > 2 and step > 1:
                ix = np.unique(np.r_[np.arange(0, len(t), step), len(t) - 1]); t, v = t[ix], v[ix]
            if np.abs(v - v[0]).max() < 1e-5:
                t, v = t[:1], v[:1]
            i = w.put(t, 5126, 'SCALAR', minmax=True)
            o = w.put(np.round(v * 32767), 5122, 'VEC4', True) if path == 'rotation' else w.put(v, 5126, 'VEC3')
            sm.append(dict(input=i, output=o, interpolation='LINEAR')); ch.append(dict(sampler=len(sm) - 1, target=c['target']))
        a['channels'], a['samplers'] = ch, sm
    j.pop('images', None); j.pop('textures', None); j.pop('samplers', None)
    if textures:
        names = list(textures)
        j['images'] = [dict(uri=textures[k], mimeType='image/webp') for k in names]
        j['samplers'] = [dict(magFilter=9729, minFilter=9987)]
        j['textures'] = [dict(source=i, sampler=0, extensions={'EXT_texture_webp': dict(source=i)}) for i in range(len(names))]
        for m in j['materials']:
            m['pbrMetallicRoughness'] = dict(baseColorTexture=dict(index=names.index('color')), metallicRoughnessTexture=dict(index=names.index('orm')))
            m['normalTexture'] = dict(index=names.index('normal')); m['occlusionTexture'] = dict(index=names.index('orm'))
    if extras:
        j['asset']['extras'] = extras
    j['extensionsUsed'] = ['KHR_mesh_quantization'] + (['EXT_texture_webp'] if textures else [])
    j['extensionsRequired'] = ['KHR_mesh_quantization']
    if not j['meshes']:
        j.pop('meshes'); j.pop('extensionsRequired'); j.pop('extensionsUsed')
    j['accessors'], j['bufferViews'] = w.acc, w.views
    while len(w.bin) % 4:
        w.bin.append(0)
    j['buffers'] = [dict(byteLength=len(w.bin))]
    js = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode()
    js += b' ' * (-len(js) % 4)
    with open(dst, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(w.bin)))
        f.write(struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(w.bin), b'BIN\0') + bytes(w.bin))
    return dict(kb=(28 + len(js) + len(w.bin)) // 1024, verts=sum(len(a) for a in allp), json_kb=len(js) // 1024)
