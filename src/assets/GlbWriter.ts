/**
 * Minimal glTF 2.0 binary (GLB) writer and packer, used to bring OBJ / STL / mesh-PLY and
 * multi-file .gltf imports into a single self-contained GLB the engine can load from IndexedDB.
 */

export interface MeshInput {
  name: string;
  positions: Float32Array;
  normals?: Float32Array | null;
  uvs?: Float32Array | null;
  colors?: Float32Array | null; // RGB 0..1
  indices?: Uint32Array | null;
  material: { name: string; color: [number, number, number, number]; roughness: number; metalness: number; doubleSided?: boolean };
}

const pad4 = (n: number) => (n + 3) & ~3;

function computeNormals(pos: Float32Array, idx: Uint32Array | null | undefined): Float32Array {
  const n = new Float32Array(pos.length);
  const count = idx ? idx.length : pos.length / 3;
  for (let i = 0; i < count; i += 3) {
    const a = idx ? idx[i] : i;
    const b = idx ? idx[i + 1] : i + 1;
    const c = idx ? idx[i + 2] : i + 2;
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const e1x = pos[b * 3] - ax, e1y = pos[b * 3 + 1] - ay, e1z = pos[b * 3 + 2] - az;
    const e2x = pos[c * 3] - ax, e2y = pos[c * 3 + 1] - ay, e2z = pos[c * 3 + 2] - az;
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    for (const v of [a, b, c]) {
      n[v * 3] += nx;
      n[v * 3 + 1] += ny;
      n[v * 3 + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

export function buildGlb(meshes: MeshInput[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const bufferViews: object[] = [];
  const accessors: object[] = [];
  const gltfMeshes: object[] = [];
  const materials: object[] = [];
  const nodes: object[] = [];
  const add = (data: ArrayBufferView, target?: number) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const len = pad4(bytes.byteLength);
    const padded = new Uint8Array(len);
    padded.set(bytes);
    chunks.push(padded);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    offset += len;
    return bufferViews.length - 1;
  };
  for (const m of meshes) {
    if (!m.positions.length) continue;
    const vcount = m.positions.length / 3;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < m.positions.length; i += 3)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], m.positions[i + k]);
        max[k] = Math.max(max[k], m.positions[i + k]);
      }
    const attrs: Record<string, number> = {};
    accessors.push({ bufferView: add(m.positions, 34962), componentType: 5126, count: vcount, type: 'VEC3', min, max });
    attrs.POSITION = accessors.length - 1;
    const normals = m.normals ?? computeNormals(m.positions, m.indices);
    accessors.push({ bufferView: add(normals, 34962), componentType: 5126, count: vcount, type: 'VEC3' });
    attrs.NORMAL = accessors.length - 1;
    if (m.uvs) {
      accessors.push({ bufferView: add(m.uvs, 34962), componentType: 5126, count: vcount, type: 'VEC2' });
      attrs.TEXCOORD_0 = accessors.length - 1;
    }
    if (m.colors) {
      accessors.push({ bufferView: add(m.colors, 34962), componentType: 5126, count: vcount, type: 'VEC3' });
      attrs.COLOR_0 = accessors.length - 1;
    }
    const prim: Record<string, unknown> = { attributes: attrs, material: materials.length, mode: 4 };
    if (m.indices) {
      accessors.push({ bufferView: add(m.indices, 34963), componentType: 5125, count: m.indices.length, type: 'SCALAR' });
      prim.indices = accessors.length - 1;
    }
    materials.push({ name: m.material.name, pbrMetallicRoughness: { baseColorFactor: m.material.color, roughnessFactor: m.material.roughness, metallicFactor: m.material.metalness }, doubleSided: m.material.doubleSided ?? true });
    gltfMeshes.push({ name: m.name, primitives: [prim] });
    nodes.push({ name: m.name, mesh: gltfMeshes.length - 1 });
  }
  const json = {
    asset: { version: '2.0', generator: 'Virtual Cinematic Studio importer' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: gltfMeshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }]
  };
  const bin = new Uint8Array(offset);
  let o = 0;
  for (const c of chunks) {
    bin.set(c, o);
    o += c.byteLength;
  }
  return packGlb(json, bin);
}

export function packGlb(json: object, bin: Uint8Array | null): Uint8Array {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = pad4(jsonBytes.length);
  const binLen = bin ? pad4(bin.byteLength) : 0;
  const total = 12 + 8 + jsonLen + (bin ? 8 + binLen : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // JSON
  out.set(jsonBytes, 20);
  for (let i = jsonBytes.length; i < jsonLen; i++) out[20 + i] = 0x20;
  if (bin) {
    const b = 20 + jsonLen;
    dv.setUint32(b, binLen, true);
    dv.setUint32(b + 4, 0x004e4942, true); // BIN
    out.set(bin, b + 8);
  }
  return out;
}

export interface GlbInfo {
  json: GltfJson;
  bin: Uint8Array | null;
}

export interface GltfJson {
  asset?: { generator?: string; copyright?: string };
  buffers?: Array<{ uri?: string; byteLength: number; extensions?: Record<string, { fallback?: boolean }> }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number; extensions?: Record<string, MeshoptView> }>;
  images?: Array<{ uri?: string; bufferView?: number; mimeType?: string; name?: string }>;
  meshes?: Array<{ primitives: Array<{ indices?: number; attributes: Record<string, number> }> }>;
  accessors?: Array<{ count: number }>;
  materials?: unknown[];
  textures?: unknown[];
  animations?: Array<{ name?: string }>;
  extensionsRequired?: string[];
  extensionsUsed?: string[];
}

export function parseGlb(data: Uint8Array): GlbInfo {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file (bad magic).');
  let o = 12;
  let json: GltfJson | null = null;
  let bin: Uint8Array | null = null;
  while (o < data.byteLength) {
    const len = dv.getUint32(o, true);
    const type = dv.getUint32(o + 4, true);
    const body = data.subarray(o + 8, o + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = body;
    o += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk.');
  return { json, bin };
}

export function gltfStats(json: GltfJson) {
  let triangles = 0;
  for (const m of json.meshes ?? [])
    for (const p of m.primitives) {
      const acc = p.indices !== undefined ? json.accessors?.[p.indices] : json.accessors?.[p.attributes.POSITION];
      triangles += Math.floor((acc?.count ?? 0) / 3);
    }
  return {
    triangles,
    meshes: json.meshes?.length ?? 0,
    materials: json.materials?.length ?? 0,
    textures: json.textures?.length ?? 0,
    // the names PlayCanvas gives the clips (glTF name, else animation_<index>), so a stored clip
    // name always finds its track
    animations: (json.animations ?? []).map((a, i) => (a.name !== undefined ? a.name : `animation_${i}`))
  };
}

function dataUri(uri: string): Uint8Array | null {
  const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(uri);
  if (!m) return null;
  if (m[1]) {
    const s = atob(m[2]);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  return new TextEncoder().encode(decodeURIComponent(m[2]));
}

/** 1×1 opaque white PNG. */
export const WHITE_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII='), (c) => c.charCodeAt(0));

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ktx2: 'image/ktx2', basis: 'image/basis' };

/**
 * Packs a .gltf with external (or data-URI) buffers and images into one GLB. `resolve` returns
 * the bytes for a relative URI (from the other dropped files / ZIP entries) or null if missing.
 */
/** `EXT_meshopt_compression` / `KHR_meshopt_compression` data on a buffer view. */
interface MeshoptView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  [k: string]: unknown;
}
const MESHOPT = ['EXT_meshopt_compression', 'KHR_meshopt_compression'];

export async function packGltf(json: GltfJson, resolve: (uri: string) => Promise<Uint8Array | null>): Promise<{ glb: Uint8Array; missing: string[] }> {
  const missing: string[] = [];
  const parts: Uint8Array[] = [];
  let offset = 0;
  const bufferBase: number[] = [];
  for (const b of json.buffers ?? []) {
    let bytes: Uint8Array | null = null;
    // A meshopt fallback buffer has no data of its own: the decoder fills the views that use it.
    const fallback = !b.uri && MESHOPT.some((e) => b.extensions?.[e]?.fallback);
    if (b.uri) bytes = dataUri(b.uri) ?? (await resolve(decodeURIComponent(b.uri)));
    if (!bytes) {
      if (b.uri) missing.push(b.uri);
      bytes = new Uint8Array(fallback ? 0 : b.byteLength);
    }
    bufferBase.push(offset);
    const len = pad4(bytes.byteLength);
    const padded = new Uint8Array(len);
    padded.set(bytes);
    parts.push(padded);
    offset += len;
  }
  for (const bv of json.bufferViews ?? []) {
    bv.byteOffset = (bv.byteOffset ?? 0) + (bufferBase[bv.buffer] ?? 0);
    bv.buffer = 0;
    for (const e of MESHOPT) {
      const m = bv.extensions?.[e];
      if (!m) continue;
      m.byteOffset = (m.byteOffset ?? 0) + (bufferBase[m.buffer] ?? 0);
      m.buffer = 0;
    }
  }
  json.bufferViews ??= [];
  for (const img of json.images ?? []) {
    if (!img.uri) continue;
    const uri = img.uri;
    let bytes = dataUri(uri) ?? (await resolve(decodeURIComponent(uri)));
    if (!bytes) {
      // a missing texture becomes a 1×1 white image: the material keeps its other maps and the
      // model loads, instead of the engine fetching a URL that does not exist
      missing.push(uri);
      bytes = WHITE_PNG;
      img.mimeType = 'image/png';
    }
    const ext = (/\.([a-z0-9]+)(?:\?|$)/i.exec(uri)?.[1] ?? '').toLowerCase();
    const mime = img.mimeType ?? (/^data:([^;,]+)/.exec(uri)?.[1] || MIME[ext] || 'image/png');
    const len = pad4(bytes.byteLength);
    const padded = new Uint8Array(len);
    padded.set(bytes);
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength });
    parts.push(padded);
    offset += len;
    img.bufferView = json.bufferViews.length - 1;
    img.mimeType = mime;
    delete img.uri;
  }
  const bin = new Uint8Array(offset);
  let o = 0;
  for (const p of parts) {
    bin.set(p, o);
    o += p.byteLength;
  }
  json.buffers = [{ byteLength: offset }];
  return { glb: packGlb(json, bin), missing };
}

/**
 * glTF extensions the installed PlayCanvas glTF parser implements (checked against v2.24.4;
 * KHR_mesh_quantization is handled by the generic accessor path, verified with a gltfpack file).
 */
export const SUPPORTED_GLTF_EXTENSIONS = new Set([
  'KHR_draco_mesh_compression',
  'KHR_texture_basisu',
  'EXT_meshopt_compression',
  'KHR_meshopt_compression',
  'KHR_materials_unlit',
  'KHR_materials_emissive_strength',
  'KHR_materials_clearcoat',
  'KHR_materials_sheen',
  'KHR_materials_transmission',
  'KHR_materials_volume',
  'KHR_materials_ior',
  'KHR_materials_specular',
  'KHR_materials_iridescence',
  'KHR_materials_variants',
  'KHR_materials_dispersion',
  'KHR_materials_anisotropy',
  'KHR_materials_diffuse_transmission',
  'KHR_materials_pbrSpecularGlossiness',
  'KHR_texture_transform',
  'KHR_lights_punctual',
  'KHR_mesh_quantization',
  'EXT_mesh_gpu_instancing',
  'EXT_texture_webp'
]);

/** Compression extensions that need a decoder (configured in engine/Decoders.ts). */
const COMPRESSION = ['KHR_draco_mesh_compression', 'KHR_texture_basisu', 'EXT_meshopt_compression', 'KHR_meshopt_compression'];

/** Which compression extensions a glTF uses, and which required extensions the engine cannot load. */
export function gltfExtensionReport(json: GltfJson): { compression: string[]; unsupported: string[] } {
  const used = new Set([...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])]);
  return {
    compression: COMPRESSION.filter((e) => used.has(e)),
    unsupported: (json.extensionsRequired ?? []).filter((e) => !SUPPORTED_GLTF_EXTENSIONS.has(e))
  };
}
