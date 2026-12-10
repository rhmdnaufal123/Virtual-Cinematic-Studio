import { describe, expect, it } from 'vitest';
import { buildGlb, gltfStats, packGltf, parseGlb, type GltfJson } from '@/assets/GlbWriter';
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
