/**
 * Minimal GLB (glTF 2.0) reader for our own exports (tools/blender/*_export.py): meshes, one skin and sampled
 * animations. No Babylon imports: pure data, testable in Node.
 *
 * Everything is converted to the game's space on the way in: glTF is right-handed with the model facing +Z, the game
 * is left-handed, so X is mirrored. That turns the triangles clockwise seen from outside, which is what Babylon expects.
 */

export interface GlbPrimitive {
  /** Material name: the paint class of the surface (uniform, vest, gear…). */
  material: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Linear RGB, or null. */
  colors: Float32Array | null;
  joints: Uint8Array | null;
  weights: Float32Array | null;
  indices: Uint32Array;
}

export interface GlbMesh {
  name: string;
  prims: GlbPrimitive[];
}

export interface GlbTrack {
  node: string;
  path: 'rotation' | 'translation';
  times: Float32Array;
  values: Float32Array;
}

export interface GlbNode {
  name: string;
  parent: number;
  t: [number, number, number];
  r: [number, number, number, number];
}

export interface GlbDoc {
  nodes: GlbNode[];
  meshes: Map<string, GlbMesh>;
  /** Joint names of the skin and the inverse bind matrices (16 floats each, row vectors as in Babylon). */
  joints: string[];
  inverseBind: Float32Array | null;
  clips: Map<string, GlbTrack[]>;
  extras: Record<string, unknown>;
}

interface Accessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
}

interface Json {
  asset: { extras?: Record<string, unknown> };
  accessors: Accessor[];
  bufferViews: { byteOffset?: number; byteLength: number; byteStride?: number }[];
  nodes: { name?: string; mesh?: number; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  materials?: { name?: string }[];
  meshes?: { name?: string; primitives: { attributes: Record<string, number>; indices: number; material?: number }[] }[];
  skins?: { joints: number[]; inverseBindMatrices: number }[];
  animations?: { name?: string; channels: { sampler: number; target: { node: number; path: string } }[]; samplers: { input: number; output: number }[] }[];
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
/** Bytes and largest value of each component type (glTF 2.0, table 3). */
const TYPES: Record<number, { size: number; max: number; get: (v: DataView, o: number) => number }> = {
  5120: { size: 1, max: 127, get: (v, o) => v.getInt8(o) },
  5121: { size: 1, max: 255, get: (v, o) => v.getUint8(o) },
  5122: { size: 2, max: 32767, get: (v, o) => v.getInt16(o, true) },
  5123: { size: 2, max: 65535, get: (v, o) => v.getUint16(o, true) },
  5125: { size: 4, max: 1, get: (v, o) => v.getUint32(o, true) },
  5126: { size: 4, max: 1, get: (v, o) => v.getFloat32(o, true) },
};

const MAGIC = 0x46546c67;

export function parseGlb(data: ArrayBuffer): GlbDoc {
  const head = new DataView(data);
  if (data.byteLength < 28 || head.getUint32(0, true) !== MAGIC) throw new Error('GLB: not a GLB file');
  const jsonLen = head.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, jsonLen))) as Json;
  const binAt = 20 + jsonLen + 8;

  const read = (index: number): { a: Float32Array; n: number } => {
    const acc = json.accessors[index];
    const view = acc && json.bufferViews[acc.bufferView];
    const type = acc && TYPES[acc.componentType];
    const n = acc && COMPONENTS[acc.type];
    if (!acc || !view || !type || !n) throw new Error(`GLB: bad accessor ${index}`);
    const stride = view.byteStride ?? type.size * n;
    const at = binAt + (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const out = new Float32Array(acc.count * n);
    const k = acc.normalized ? 1 / type.max : 1;
    for (let i = 0; i < acc.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = type.get(head, at + i * stride + c * type.size) * k;
    return { a: out, n };
  };

  const nodes: GlbNode[] = json.nodes.map((n, i) => {
    const t = n.translation ?? [0, 0, 0];
    const r = n.rotation ?? [0, 0, 0, 1];
    return { name: n.name ?? `node${i}`, parent: -1, t: [-t[0]!, t[1]!, t[2]!], r: [r[0]!, -r[1]!, -r[2]!, r[3]!] };
  });
  json.nodes.forEach((n, i) => n.children?.forEach((c) => ((nodes[c] as GlbNode).parent = i)));

  const meshes = new Map<string, GlbMesh>();
  json.nodes.forEach((node, ni) => {
    if (node.mesh === undefined) return;
    const m = json.meshes![node.mesh]!;
    const s = node.scale ?? [1, 1, 1];
    const prims = m.primitives.map((p): GlbPrimitive => {
      const at = p.attributes;
      const positions = read(at.POSITION!).a;
      const normals = read(at.NORMAL!).a;
      for (let i = 0; i < positions.length; i += 3) {
        positions[i] = -positions[i]! * s[0]!;
        positions[i + 1]! *= s[1]!;
        positions[i + 2]! *= s[2]!;
        normals[i] = -normals[i]!;
      }
      const colors = at.COLOR_0 === undefined ? null : read(at.COLOR_0).a;
      // stored as square roots, so that 8 bits are enough for dark paints
      if (colors) for (let i = 0; i < colors.length; i++) colors[i] = colors[i]! * colors[i]!;
      const indices = Uint32Array.from(read(p.indices).a);
      return {
        material: (json.materials?.[p.material ?? -1]?.name ?? '').replace(/^m_/, ''),
        positions,
        normals,
        uvs: read(at.TEXCOORD_0!).a,
        colors,
        joints: at.JOINTS_0 === undefined ? null : Uint8Array.from(read(at.JOINTS_0).a),
        weights: at.WEIGHTS_0 === undefined ? null : read(at.WEIGHTS_0).a,
        indices,
      };
    });
    const name = nodes[ni]!.name;
    meshes.set(name, { name, prims });
  });

  const skin = json.skins?.[0];
  let inverseBind: Float32Array | null = null;
  if (skin) {
    // glTF stores column-major matrices for column vectors = Babylon's row-major for row vectors
    inverseBind = read(skin.inverseBindMatrices).a;
    for (let i = 0; i < inverseBind.length; i += 16)
      for (let r = 0; r < 4; r++)
        for (let c = 0; c < 4; c++) if ((r === 0) !== (c === 0)) inverseBind[i + r * 4 + c]! *= -1;
  }

  const clips = new Map<string, GlbTrack[]>();
  for (const a of json.animations ?? []) {
    const tracks: GlbTrack[] = [];
    for (const ch of a.channels) {
      if (ch.target.path !== 'rotation' && ch.target.path !== 'translation') continue;
      const sm = a.samplers[ch.sampler]!;
      const values = read(sm.output).a;
      if (ch.target.path === 'rotation') {
        for (let i = 0; i < values.length; i += 4) {
          values[i + 1]! *= -1;
          values[i + 2]! *= -1;
        }
      } else for (let i = 0; i < values.length; i += 3) values[i]! *= -1;
      tracks.push({ node: nodes[ch.target.node]!.name, path: ch.target.path, times: read(sm.input).a, values });
    }
    clips.set(a.name ?? '', tracks);
  }
  return { nodes, meshes, joints: skin ? skin.joints.map((j) => nodes[j]!.name) : [], inverseBind, clips, extras: json.asset.extras ?? {} };
}
