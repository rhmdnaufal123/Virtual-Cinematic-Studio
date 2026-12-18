import { describe, expect, it } from 'vitest';
import { archiveLabel, archiveOptions, pickArchive } from '../src/assets/SketchfabCatalog';
import { glbTextureSizes, imageHeaderSize, textureGpuBytes } from '../src/assets/GlbOptimizer';
import { packGlb } from '../src/assets/GlbWriter';

/** Minimal headers (only what the size readers look at). */
function png(w: number, h: number) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}
function jpeg(w: number, h: number) {
  // SOI, an APP0 segment, then SOF0 with height / width
  const b = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0]);
  return b;
}
function webpLossless(w: number, h: number) {
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c]);
  const bits = (w - 1) | ((h - 1) << 14);
  new DataView(b.buffer).setUint32(21, bits, true);
  return b;
}

describe('Sketchfab archive choice (full resolution)', () => {
  const m = {
    archives: {
      glb: { textureMaxResolution: 2048, size: 40e6, textureCount: 12 },
      gltf: { textureMaxResolution: 8192, size: 160e6, textureCount: 12 },
      usdz: { textureMaxResolution: 1024, size: 20e6 },
      source: null
    }
  };
  it('lists only the importable archives with their texture resolution and size', () => {
    const o = archiveOptions(m);
    expect(o.map((x) => x.id)).toEqual(['glb', 'gltf']);
    expect(o[1].textureMaxRes).toBe(8192);
    expect(archiveLabel(o[1])).toContain('textures up to 8192 px');
    expect(archiveLabel(o[0])).toMatch(/^GLB/);
  });
  it('auto picks the archive with the largest textures, GLB on a tie or when unknown', () => {
    expect(pickArchive(archiveOptions(m), 'auto')!.id).toBe('gltf');
    expect(pickArchive(archiveOptions({ archives: { glb: { textureMaxResolution: 4096 }, gltf: { textureMaxResolution: 4096 } } }), 'auto')!.id).toBe('glb');
    expect(pickArchive(archiveOptions({ archives: { gltf: {}, glb: {} } }), 'auto')!.id).toBe('glb');
    expect(pickArchive([], 'auto')).toBeNull();
  });
  it('an explicit choice is kept; one the model lacks falls back to what it offers', () => {
    expect(pickArchive(archiveOptions(m), 'glb')!.id).toBe('glb');
    expect(pickArchive(archiveOptions({ archives: { gltf: { textureMaxResolution: 1024 } } }), 'glb')!.id).toBe('gltf');
  });
});

describe('texture sizes from image headers', () => {
  it('reads PNG, JPEG and WebP sizes without decoding', () => {
    expect(imageHeaderSize(png(8192, 4096))).toEqual({ w: 8192, h: 4096 });
    expect(imageHeaderSize(jpeg(4000, 3000))).toEqual({ w: 4000, h: 3000 });
    expect(imageHeaderSize(webpLossless(2048, 1024))).toEqual({ w: 2048, h: 1024 });
    expect(imageHeaderSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
  it('lists a GLB’s embedded textures and estimates their GPU memory at a cap', () => {
    const a = png(8192, 8192);
    const b = jpeg(1024, 512);
    const bin = new Uint8Array(64 + 24);
    bin.set(a, 0);
    bin.set(b, 64);
    const json = {
      asset: { version: '2.0' },
      buffers: [{ byteLength: bin.byteLength }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: a.length },
        { buffer: 0, byteOffset: 64, byteLength: b.length }
      ],
      images: [
        { bufferView: 0, mimeType: 'image/png' },
        { bufferView: 1, mimeType: 'image/jpeg' }
      ]
    };
    const t = glbTextureSizes(packGlb(json, bin));
    expect(t.count).toBe(2);
    expect(t.max).toBe(8192);
    const full = textureGpuBytes(t.sizes, 0);
    const capped = textureGpuBytes(t.sizes, 2048);
    // 8K RGBA8 + mips ≈ 358 MB; capped to 2K it is 1/16 of that
    expect(full).toBeGreaterThan(350e6);
    expect(capped).toBeLessThan(full / 10);
    // the small texture is not affected by the cap
    expect(textureGpuBytes([t.sizes[1]], 2048)).toBe(textureGpuBytes([t.sizes[1]], 0));
  });
});
