/**
 * Adobe / Resolve `.cube` 3D LUT support.
 *
 * The engine's colour-LUT effect samples a 16×16×16 LUT stored as a 256×16 "horizontal strip"
 * (Unreal layout: 16 slices along blue; in each slice red → x, green → y), indexed by
 * sRGB-encoded colour after tone mapping. A `.cube` of any size is trilinearly resampled to
 * that grid. LUTs therefore have to be *display-referred* (Rec.709 / sRGB in → out); log-to-
 * display LUTs (e.g. LogC → Rec.709) expect log footage and will look wrong on the tone-mapped
 * image, which the inspector points out.
 */

export interface CubeLut {
  title: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** RGB triplets, red varying fastest, then green, then blue (the .cube order). */
  data: Float32Array;
}

export function parseCube(text: string): CubeLut {
  let title = '';
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const key = parts[0].toUpperCase();
    if (key === 'TITLE') title = line.slice(5).trim().replace(/^"|"$/g, '');
    else if (key === 'LUT_3D_SIZE') size = Number(parts[1]);
    else if (key === 'LUT_1D_SIZE') throw new Error('1D .cube LUTs are not supported — export a 3D LUT.');
    else if (key === 'DOMAIN_MIN') domainMin = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
    else if (key === 'DOMAIN_MAX') domainMax = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
    else if (/^[-+.\deE]/.test(parts[0]) && parts.length >= 3) values.push(Number(parts[0]), Number(parts[1]), Number(parts[2]));
  }
  if (!Number.isInteger(size) || size < 2 || size > 256) throw new Error('Missing or invalid LUT_3D_SIZE.');
  if (values.length !== size * size * size * 3) throw new Error(`Expected ${size ** 3} entries for LUT_3D_SIZE ${size}, found ${values.length / 3}.`);
  if (values.some((v) => !Number.isFinite(v))) throw new Error('LUT contains invalid numbers.');
  return { title, size, domainMin, domainMax, data: new Float32Array(values) };
}

/** Trilinear lookup of an input colour (0..1 after domain mapping). */
export function sampleCube(lut: CubeLut, r: number, g: number, b: number): [number, number, number] {
  const n = lut.size;
  const map = (v: number, i: number) => {
    const t = (v - lut.domainMin[i]) / (lut.domainMax[i] - lut.domainMin[i] || 1);
    return Math.min(n - 1, Math.max(0, t * (n - 1)));
  };
  const x = map(r, 0);
  const y = map(g, 1);
  const z = map(b, 2);
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const x1 = Math.min(n - 1, x0 + 1), y1 = Math.min(n - 1, y0 + 1), z1 = Math.min(n - 1, z0 + 1);
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const d = lut.data;
  const at = (xi: number, yi: number, zi: number, c: number) => d[((zi * n + yi) * n + xi) * 3 + c];
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const c00 = at(x0, y0, z0, c) * (1 - fx) + at(x1, y0, z0, c) * fx;
    const c10 = at(x0, y1, z0, c) * (1 - fx) + at(x1, y1, z0, c) * fx;
    const c01 = at(x0, y0, z1, c) * (1 - fx) + at(x1, y0, z1, c) * fx;
    const c11 = at(x0, y1, z1, c) * (1 - fx) + at(x1, y1, z1, c) * fx;
    out[c] = (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz;
  }
  return out;
}

export const STRIP_N = 16;

/** Resamples to the engine's 256×16 RGBA8 strip (sRGB-encoded bytes, row = green, x = blue·16 + red). */
export function cubeToStrip(lut: CubeLut): Uint8Array {
  const n = STRIP_N;
  const w = n * n;
  const px = new Uint8Array(w * n * 4);
  const lo = lut.domainMin;
  const hi = lut.domainMax;
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const v = sampleCube(lut, lo[0] + ((hi[0] - lo[0]) * r) / (n - 1), lo[1] + ((hi[1] - lo[1]) * g) / (n - 1), lo[2] + ((hi[2] - lo[2]) * b) / (n - 1));
        const o = (g * w + b * n + r) * 4;
        px[o] = Math.round(Math.min(1, Math.max(0, v[0])) * 255);
        px[o + 1] = Math.round(Math.min(1, Math.max(0, v[1])) * 255);
        px[o + 2] = Math.round(Math.min(1, Math.max(0, v[2])) * 255);
        px[o + 3] = 255;
      }
  return px;
}
