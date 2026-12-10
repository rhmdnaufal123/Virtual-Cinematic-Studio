/**
 * Pure maths for probe-based global illumination (no engine imports, unit-tested).
 *
 * Each probe stores, as L1 spherical harmonics already convolved with the cosine lobe and
 * divided by π (so a value of 1 means "lit like a white sky of radiance 1"):
 *   - bounce: radiance arriving from geometry (RGB),
 *   - visibility: fraction of the cosine-weighted hemisphere that sees the sky (scalar).
 * Shading then uses   ambient(n) = skyAmbient(n) · V(n) + Bounce(n).
 */

export type V3 = [number, number, number];

export interface GridPlan {
  min: V3;
  max: V3;
  dims: V3;
  spacing: number;
  count: number;
}

/** Cube faces: forward and up vectors; right = forward × up (PlayCanvas lookAt convention). */
export const FACES: Array<{ f: V3; u: V3 }> = [
  { f: [1, 0, 0], u: [0, 1, 0] },
  { f: [-1, 0, 0], u: [0, 1, 0] },
  { f: [0, 1, 0], u: [0, 0, 1] },
  { f: [0, -1, 0], u: [0, 0, -1] },
  { f: [0, 0, 1], u: [0, 1, 0] },
  { f: [0, 0, -1], u: [0, 1, 0] }
];

export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Fit a probe grid into `bounds`, at most about `budget` probes and no denser than `minSpacing`.
 * Every axis gets at least 2 probes so trilinear filtering always has neighbours.
 */
export function planGrid(bounds: { min: V3; max: V3 }, budget: number, minSpacing = 0.6): GridPlan {
  const size = [0, 1, 2].map((i) => Math.max(0.5, bounds.max[i] - bounds.min[i])) as V3;
  let spacing = Math.max(minSpacing, Math.cbrt((size[0] * size[1] * size[2]) / Math.max(8, budget)));
  let dims: V3 = [2, 2, 2];
  for (let iter = 0; iter < 40; iter++) {
    dims = size.map((s) => Math.max(2, Math.ceil(s / spacing) + 1)) as V3;
    if (dims[0] * dims[1] * dims[2] <= budget * 1.15) break;
    spacing *= 1.06;
  }
  return { min: [...bounds.min] as V3, max: bounds.min.map((m, i) => m + size[i]) as V3, dims, spacing, count: dims[0] * dims[1] * dims[2] };
}

export function probePosition(plan: GridPlan, index: number): V3 {
  const [nx, ny] = plan.dims;
  const ix = index % nx;
  const iy = Math.floor(index / nx) % ny;
  const iz = Math.floor(index / (nx * ny));
  return [0, 1, 2].map((a) => plan.min[a] + ((plan.max[a] - plan.min[a]) * [ix, iy, iz][a]) / (plan.dims[a] - 1)) as V3;
}

/** Per-face texel directions and solid angles for an S×S face; row 0 is the bottom row. */
export interface TexelTable {
  size: number;
  dirs: Float32Array[]; // per face, 3 floats per texel
  weights: Float32Array; // per texel (same for every face)
}

export function texelTable(size: number): TexelTable {
  const weights = new Float32Array(size * size);
  const dirs: Float32Array[] = [];
  for (const face of FACES) {
    const r = cross(face.f, face.u);
    const d = new Float32Array(size * size * 3);
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = ((i + 0.5) / size) * 2 - 1;
        const y = ((j + 0.5) / size) * 2 - 1;
        const v = [face.f[0] + x * r[0] + y * face.u[0], face.f[1] + x * r[1] + y * face.u[1], face.f[2] + x * r[2] + y * face.u[2]];
        const len = Math.hypot(v[0], v[1], v[2]);
        const k = (j * size + i) * 3;
        d[k] = v[0] / len;
        d[k + 1] = v[1] / len;
        d[k + 2] = v[2] / len;
        weights[j * size + i] = (4 / (size * size)) / Math.pow(1 + x * x + y * y, 1.5);
      }
    dirs.push(d);
  }
  // normalise the midpoint approximation so the six faces cover exactly 4π
  const total = weights.reduce((a, b) => a + b, 0) * 6;
  for (let k = 0; k < weights.length; k++) weights[k] *= (4 * Math.PI) / total;
  return { size, dirs, weights };
}

const Y00 = 0.282095;
const Y1 = 0.488603;
const K0 = Y00; // π·Y00 / π
const K1 = (2 / 3) * Y1; // (2π/3)·Y1 / π

/**
 * Project one probe's six captured faces into irradiance SH.
 * `read(face, i, j, out)` writes premultiplied RGB radiance and coverage alpha for a texel.
 * Output (16 floats): [A.rgb, V0, Bx.rgb, Vx, By.rgb, Vy, Bz.rgb, Vz] — the layout of the four
 * RGBA probe textures.
 */
export function projectProbe(table: TexelTable, read: (face: number, i: number, j: number, out: Float32Array) => void, out: Float32Array = new Float32Array(16)): Float32Array {
  const S = table.size;
  const px = new Float32Array(4);
  let l0r = 0, l0g = 0, l0b = 0, m0 = 0;
  const l1 = new Float64Array(9); // [x.rgb, y.rgb, z.rgb]
  const m1 = new Float64Array(3);
  for (let f = 0; f < 6; f++) {
    const dirs = table.dirs[f];
    for (let j = 0; j < S; j++)
      for (let i = 0; i < S; i++) {
        read(f, i, j, px);
        const t = j * S + i;
        const w = table.weights[t];
        const dx = dirs[t * 3], dy = dirs[t * 3 + 1], dz = dirs[t * 3 + 2];
        const r = px[0] * w, g = px[1] * w, b = px[2] * w;
        const sky = Math.min(1, Math.max(0, 1 - px[3])) * w;
        l0r += r * Y00; l0g += g * Y00; l0b += b * Y00; m0 += sky * Y00;
        l1[0] += r * Y1 * dx; l1[1] += g * Y1 * dx; l1[2] += b * Y1 * dx;
        l1[3] += r * Y1 * dy; l1[4] += g * Y1 * dy; l1[5] += b * Y1 * dy;
        l1[6] += r * Y1 * dz; l1[7] += g * Y1 * dz; l1[8] += b * Y1 * dz;
        m1[0] += sky * Y1 * dx; m1[1] += sky * Y1 * dy; m1[2] += sky * Y1 * dz;
      }
  }
  out[0] = K0 * l0r; out[1] = K0 * l0g; out[2] = K0 * l0b; out[3] = K0 * m0;
  for (let a = 0; a < 3; a++) {
    out[4 + a * 4] = K1 * l1[a * 3];
    out[5 + a * 4] = K1 * l1[a * 3 + 1];
    out[6 + a * 4] = K1 * l1[a * 3 + 2];
    out[7 + a * 4] = K1 * m1[a];
  }
  return out;
}

/** Evaluate stored SH (16 floats) in direction n: bounce RGB (clamped ≥ 0) and visibility 0..1. */
export function evalProbe(c: ArrayLike<number>, n: V3): { bounce: V3; vis: number } {
  const ch = (k: number) => c[k] + c[k + 4] * n[0] + c[k + 8] * n[1] + c[k + 12] * n[2];
  return { bounce: [Math.max(0, ch(0)), Math.max(0, ch(1)), Math.max(0, ch(2))], vis: Math.min(1, Math.max(0, ch(3))) };
}

/** IEEE half → float lookup table (for reading back RGBA16F render targets). */
export function halfTable(): Float32Array {
  const t = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h & 0x8000 ? -1 : 1;
    const e = (h >> 10) & 0x1f;
    const m = h & 0x3ff;
    t[h] = e === 0 ? s * Math.pow(2, -14) * (m / 1024) : e === 31 ? (m ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + m / 1024);
  }
  return t;
}
