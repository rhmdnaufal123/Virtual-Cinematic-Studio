import { describe, expect, it } from 'vitest';
import { buildGlb, gltfExtensionReport, gltfStats, packGltf, parseGlb, type GltfJson } from '@/assets/GlbWriter';
import { isSplatPly, parseMtl, parseObj, parsePlyMesh, parseStl, readPlyHeader } from '@/assets/MeshParsers';

const OBJ = `# cube corner
mtllib test.mtl
v 0 0 0
v 1 0 0
v 1 1 0
v 0 1 0
vt 0 0
vt 1 0
vt 1 1
vt 0 1
vn 0 0 1
usemtl Red
f 1/1/1 2/2/1 3/3/1 4/4/1
`;
const MTL = `newmtl Red
Kd 1 0 0
d 1
Ns 50
`;

describe('OBJ/MTL', () => {
  it('parses materials and triangulates quads', () => {
    const mtl = parseMtl(MTL);
    expect(mtl.get('Red')?.color).toEqual([1, 0, 0]);
    const meshes = parseObj(OBJ, mtl);
    expect(meshes.length).toBe(1);
    const m = meshes[0];
    const tris = (m.indices?.length ?? m.positions.length / 3) / 3;
    expect(tris).toBe(2);
    expect(m.material.color.slice(0, 3)).toEqual([1, 0, 0]);
    expect(m.uvs).toBeTruthy();
  });
});

function binaryStl(tris: number[][][]): ArrayBuffer {
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris.length, true);
  tris.forEach((t, i) => {
    let o = 84 + i * 50 + 12;
    for (const v of t) for (const c of v) (dv.setFloat32(o, c, true), (o += 4));
  });
  return buf;
}

describe('STL', () => {
  it('binary STL → Y-up mesh', () => {
    const meshes = parseStl(binaryStl([[[0, 0, 0], [1, 0, 0], [0, 0, 1]]]));
    expect(meshes[0].positions.length).toBe(9);
    // the Z-up vertex (0,0,1) must end up pointing along +Y
    const p = meshes[0].positions;
    const ys = [p[1], p[4], p[7]];
    expect(Math.max(...ys)).toBeCloseTo(1, 5);
  });
  it('ASCII STL', () => {
    const txt = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n';
    const meshes = parseStl(new TextEncoder().encode(txt).buffer as ArrayBuffer);
    expect(meshes[0].positions.length).toBe(9);
  });
});

describe('PLY', () => {
  it('reads ASCII mesh PLY and detects non-splat', () => {
    const txt = 'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n';
    const bytes = new TextEncoder().encode(txt);
    const h = readPlyHeader(bytes);
    expect(isSplatPly(h)).toBe(false);
    const meshes = parsePlyMesh(bytes);
    expect(meshes[0].positions.length).toBe(9);
  });
  it('detects Gaussian-splat PLY headers', () => {
    const head = 'ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nproperty float f_dc_0\nproperty float scale_0\nproperty float rot_0\nend_header\n';
    expect(isSplatPly(readPlyHeader(new TextEncoder().encode(head)))).toBe(true);
  });
});

describe('GLB writer / packer', () => {
  it('round-trips a mesh through buildGlb → parseGlb', () => {
    const glb = buildGlb([
      { name: 'tri', positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]), material: { name: 'm', color: [1, 1, 1, 1], roughness: 0.5, metalness: 0 } }
    ]);
    expect(glb.byteLength % 4).toBe(0);
    const { json, bin } = parseGlb(glb);
    expect(bin).toBeTruthy();
    expect(gltfStats(json).triangles).toBe(1);
    expect(json.meshes?.length).toBe(1);
  });
  it('packs external buffers and reports missing files', async () => {
    const bufBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const json: GltfJson = {
      asset: {},
      buffers: [{ uri: 'data.bin', byteLength: 8 }],
      bufferViews: [{ buffer: 0, byteLength: 8 }],
      images: [{ uri: 'missing%20tex.png' }]
    };
    const { glb, missing } = await packGltf(json, async (uri) => (uri === 'data.bin' ? bufBytes : null));
    expect(missing).toEqual(['missing%20tex.png']);
    const { bin } = parseGlb(glb);
    expect(Array.from(bin!.subarray(0, 8))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it('rejects non-GLB data', () => {
    expect(() => parseGlb(new Uint8Array(20))).toThrow();
  });
});

import { cubeToStrip, parseCube, sampleCube } from '@/rendering/CubeLut';

function identityCube(n: number, map = (r: number, g: number, b: number) => [r, g, b]): string {
  const lines = ['TITLE "test"', `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) lines.push(map(r / (n - 1), g / (n - 1), b / (n - 1)).map((v) => v.toFixed(6)).join(' '));
  return lines.join('\n');
}

describe('compressed glTF', () => {
  it('reports decoders and unsupported required extensions', () => {
    const r = gltfExtensionReport({
      asset: { version: '2.0' },
      extensionsUsed: ['KHR_draco_mesh_compression', 'KHR_texture_basisu', 'KHR_materials_unlit'],
      extensionsRequired: ['KHR_draco_mesh_compression', 'EXT_made_up']
    } as GltfJson);
    expect(r.compression).toEqual(['KHR_draco_mesh_compression', 'KHR_texture_basisu']);
    expect(r.unsupported).toEqual(['EXT_made_up']);
  });

  it('remaps meshopt buffer references and drops fallback buffers when packing', async () => {
    const json = {
      asset: { version: '2.0' },
      extensionsUsed: ['EXT_meshopt_compression'],
      extensionsRequired: ['EXT_meshopt_compression'],
      buffers: [
        { uri: 'a.bin', byteLength: 6 },
        { byteLength: 4096, extensions: { EXT_meshopt_compression: { fallback: true } } },
        { uri: 'packed.bin', byteLength: 10 }
      ],
      bufferViews: [{ buffer: 1, byteOffset: 0, byteLength: 4096, extensions: { EXT_meshopt_compression: { buffer: 2, byteOffset: 2, byteLength: 8, byteStride: 4, count: 1024, mode: 'ATTRIBUTES' } } }]
    } as unknown as GltfJson;
    const packed = new Uint8Array([9, 9, 1, 2, 3, 4, 5, 6, 7, 8]);
    const { glb, missing } = await packGltf(json, async (uri) => (uri === 'a.bin' ? new Uint8Array(6) : uri === 'packed.bin' ? packed : null));
    expect(missing).toEqual([]);
    const out = parseGlb(glb);
    const m = out.json.bufferViews![0].extensions!.EXT_meshopt_compression;
    expect(m.buffer).toBe(0);
    // a.bin padded to 8 bytes, fallback buffer contributes nothing, then packed.bin
    expect(m.byteOffset).toBe(8 + 2);
    expect(out.bin!.slice(m.byteOffset, m.byteOffset! + m.byteLength)).toEqual(packed.slice(2));
    expect(out.bin!.byteLength).toBeLessThan(64);
  });
});

describe('.cube LUTs', () => {
  it('parses size, title and data (red fastest)', () => {
    const l = parseCube(identityCube(5));
    expect(l.size).toBe(5);
    expect(l.title).toBe('test');
    expect(l.data.length).toBe(125 * 3);
    expect(Array.from(l.data.subarray(3, 6))).toEqual([0.25, 0, 0]);
  });
  it('identity LUT samples back the input, trilinearly between grid points', () => {
    const l = parseCube(identityCube(17));
    const v = sampleCube(l, 0.3, 0.55, 0.91);
    expect(v[0]).toBeCloseTo(0.3, 5);
    expect(v[1]).toBeCloseTo(0.55, 5);
    expect(v[2]).toBeCloseTo(0.91, 5);
  });
  it('writes the 256×16 Unreal strip: x = blue·16 + red, row = green', () => {
    const strip = cubeToStrip(parseCube(identityCube(33)));
    expect(strip.length).toBe(256 * 16 * 4);
    const px = (r: number, g: number, b: number) => Array.from(strip.subarray((g * 256 + b * 16 + r) * 4, (g * 256 + b * 16 + r) * 4 + 3));
    expect(px(15, 0, 0)).toEqual([255, 0, 0]);
    expect(px(0, 15, 0)).toEqual([0, 255, 0]);
    expect(px(0, 0, 15)).toEqual([0, 0, 255]);
    expect(px(5, 10, 3)).toEqual([85, 170, 51]);
  });
  it('rejects 1D and truncated LUTs', () => {
    expect(() => parseCube('LUT_1D_SIZE 4\n0 0 0')).toThrow(/1D/);
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0\n1 1 1')).toThrow(/Expected 8/);
  });
});
