/**
 * Asset optimisation for big imports (environments): downsizes embedded textures above a cap and
 * repacks the GLB. Materials, UVs, samplers and texture slots are untouched (only the pixels
 * shrink), JPEGs stay JPEG, PNGs (normal maps, alpha) stay PNG, and compressed GPU textures
 * (KTX2 / Basis) are left as they are. Browser-only (createImageBitmap + canvas).
 */
import { packGlb, parseGlb, type GltfJson } from './GlbWriter';

export interface TextureReport {
  bytes: Uint8Array;
  images: number;
  resized: number;
  skipped: number;
  /** total pixels before / after (GPU memory scales with this) */
  pixelsBefore: number;
  pixelsAfter: number;
  sizeBefore: number;
  sizeAfter: number;
}

const align4 = (n: number) => (n + 3) & ~3;

async function decode(data: Uint8Array, mime: string): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(new Blob([data as BlobPart], { type: mime }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  } catch {
    return null;
  }
}

async function encode(img: ImageBitmap, w: number, h: number, mime: string): Promise<Uint8Array> {
  const type = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, w, h);
    return new Uint8Array(await (await c.convertToBlob({ type, quality: 0.9 })).arrayBuffer());
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type, 0.9));
  return new Uint8Array(await blob.arrayBuffer());
}

/** Caps every embedded texture at maxSize px (longest side, kept power-of-two friendly). */
export async function reduceGlbTextures(bytes: Uint8Array, maxSize: number, onProgress?: (p: number, label: string) => void): Promise<TextureReport> {
  const { json, bin } = parseGlb(bytes);
  const j = json as GltfJson;
  const report: TextureReport = { bytes, images: j.images?.length ?? 0, resized: 0, skipped: 0, pixelsBefore: 0, pixelsAfter: 0, sizeBefore: bytes.byteLength, sizeAfter: bytes.byteLength };
  const views = j.bufferViews ?? [];
  if (!bin || !j.images?.length || (j.buffers?.length ?? 0) !== 1 || views.some((v) => v.buffer !== 0 || v.extensions)) {
    report.skipped = report.images;
    return report;
  }
  const replace = new Map<number, Uint8Array>();
  for (let i = 0; i < j.images.length; i++) {
    const im = j.images[i];
    onProgress?.(i / j.images.length, `Texture ${i + 1} / ${j.images.length}`);
    if (im.bufferView === undefined || !im.mimeType || !/image\/(png|jpeg|webp)/.test(im.mimeType)) {
      report.skipped++;
      continue;
    }
    const v = views[im.bufferView];
    const data = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const img = await decode(data, im.mimeType);
    if (!img) {
      report.skipped++;
      continue;
    }
    report.pixelsBefore += img.width * img.height;
    const longest = Math.max(img.width, img.height);
    if (longest <= maxSize) {
      report.pixelsAfter += img.width * img.height;
      img.close();
      continue;
    }
    const k = maxSize / longest;
    const w = Math.max(1, Math.round(img.width * k));
    const h = Math.max(1, Math.round(img.height * k));
    const out = await encode(img, w, h, im.mimeType === 'image/webp' ? 'image/png' : im.mimeType);
    if (im.mimeType === 'image/webp') im.mimeType = 'image/png';
    img.close();
    replace.set(im.bufferView, out);
    report.resized++;
    report.pixelsAfter += w * h;
  }
  if (!replace.size) return report;
  // repack the binary chunk view by view (4-byte aligned), with the new image data
  let len = 0;
  for (let i = 0; i < views.length; i++) len = align4(len) + (replace.get(i)?.byteLength ?? views[i].byteLength);
  const out = new Uint8Array(align4(len));
  let o = 0;
  for (let i = 0; i < views.length; i++) {
    o = align4(o);
    const v = views[i];
    const src = replace.get(i) ?? bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    out.set(src, o);
    v.byteOffset = o;
    v.byteLength = src.byteLength;
    o += src.byteLength;
  }
  j.buffers![0].byteLength = out.byteLength;
  report.bytes = packGlb(j, out);
  report.sizeAfter = report.bytes.byteLength;
  onProgress?.(1, 'Textures reduced');
  return report;
}
