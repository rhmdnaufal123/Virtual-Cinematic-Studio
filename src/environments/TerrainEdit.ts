import type { TerrainEdit, VegetationItem, VegetationKind } from '@/project/types';

/**
 * Terrain sculpting and vegetation painting, independent of the renderer.
 *
 * The sculpt layer is a square grid of height offsets (metres) centred on the origin, added to the
 * location's own terrain. It is stored compactly as Int16 millimetres (±32.7 m) in base64.
 */

export const EDIT_SIZE = 96; // metres
export const EDIT_RES = 193; // samples per side → 0.5 m spacing

export type SculptMode = 'raise' | 'lower' | 'flatten' | 'smooth';

export interface SculptGrid {
  size: number;
  res: number;
  h: Float32Array;
}

export function emptyGrid(size = EDIT_SIZE, res = EDIT_RES): SculptGrid {
  return { size, res, h: new Float32Array(res * res) };
}

export function decodeGrid(e: TerrainEdit | null | undefined): SculptGrid | null {
  if (!e?.heights) return null;
  const bin = atob(e.heights);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const mm = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
  if (mm.length !== e.res * e.res) return null;
  const h = new Float32Array(mm.length);
  for (let i = 0; i < mm.length; i++) h[i] = mm[i] / 1000;
  return { size: e.size, res: e.res, h };
}

export function encodeGrid(g: SculptGrid): TerrainEdit | null {
  let any = false;
  const mm = new Int16Array(g.h.length);
  for (let i = 0; i < g.h.length; i++) {
    mm[i] = Math.max(-32767, Math.min(32767, Math.round(g.h[i] * 1000)));
    if (mm[i] !== 0) any = true;
  }
  if (!any) return null;
  const bytes = new Uint8Array(mm.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x1000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x1000));
  return { size: g.size, res: g.res, heights: btoa(bin) };
}

/** Bilinear sample of the offset grid; 0 outside it. */
export function sampleGrid(g: SculptGrid | null, x: number, z: number): number {
  if (!g) return 0;
  const step = g.size / (g.res - 1);
  const fx = (x + g.size / 2) / step;
  const fz = (z + g.size / 2) / step;
  if (fx < 0 || fz < 0 || fx > g.res - 1 || fz > g.res - 1) return 0;
  const i = Math.min(g.res - 2, Math.floor(fx));
  const j = Math.min(g.res - 2, Math.floor(fz));
  const tx = fx - i;
  const tz = fz - j;
  const at = (a: number, b: number) => g.h[b * g.res + a];
  return (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - tz) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * tz;
}

/**
 * One brush dab at (cx, cz). `strength` is metres at the centre for raise / lower, and the blend
 * fraction (0–1) for flatten / smooth. Falloff is a smooth cosine to the radius. `base(x, z)` is
 * the location's unsculpted height, used by flatten to reach `target` as an absolute height.
 */
export function applyBrush(g: SculptGrid, mode: SculptMode, cx: number, cz: number, radius: number, strength: number, base: (x: number, z: number) => number, target = 0) {
  const step = g.size / (g.res - 1);
  const i0 = Math.max(0, Math.floor((cx - radius + g.size / 2) / step));
  const i1 = Math.min(g.res - 1, Math.ceil((cx + radius + g.size / 2) / step));
  const j0 = Math.max(0, Math.floor((cz - radius + g.size / 2) / step));
  const j1 = Math.min(g.res - 1, Math.ceil((cz + radius + g.size / 2) / step));
  const src = mode === 'smooth' ? g.h.slice() : g.h;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const x = -g.size / 2 + i * step;
      const z = -g.size / 2 + j * step;
      const d = Math.hypot(x - cx, z - cz) / radius;
      if (d >= 1) continue;
      const w = 0.5 + 0.5 * Math.cos(d * Math.PI);
      const k = j * g.res + i;
      if (mode === 'raise') g.h[k] += strength * w;
      else if (mode === 'lower') g.h[k] -= strength * w;
      else if (mode === 'flatten') {
        const want = target - base(x, z);
        g.h[k] += (want - g.h[k]) * Math.min(1, strength * w);
      } else {
        let sum = 0;
        let n = 0;
        for (let b = -2; b <= 2; b++)
          for (let a = -2; a <= 2; a++) {
            const ii = i + a;
            const jj = j + b;
            if (ii < 0 || jj < 0 || ii >= g.res || jj >= g.res) continue;
            sum += src[jj * g.res + ii];
            n++;
          }
        g.h[k] += (sum / n - src[k]) * Math.min(1, strength * w);
      }
    }
  }
}

const SIZE: Record<VegetationKind, [number, number]> = { round: [0.7, 1.3], pine: [0.7, 1.4], palm: [0.8, 1.2], bush: [0.6, 1.4], grass: [0.8, 1.6], rock: [0.4, 1.6] };
/** Minimum spacing (metres at scale 1) between painted items of a kind. */
const SPACING: Record<VegetationKind, number> = { round: 4, pine: 3.5, palm: 4, bush: 1.6, grass: 0.35, rock: 1.4 };

/**
 * Scatters up to `count` items of `kind` in a disc, skipping spots closer than the kind's spacing
 * to an existing item. `rand` is injectable for deterministic tests.
 */
export function paintVegetation(items: VegetationItem[], kind: VegetationKind, cx: number, cz: number, radius: number, count: number, rand: () => number = Math.random): VegetationItem[] {
  const out = [...items];
  const [smin, smax] = SIZE[kind];
  for (let n = 0, tries = 0; n < count && tries < count * 8; tries++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * radius;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const s = smin + (smax - smin) * rand();
    const gap = SPACING[kind] * s;
    if (out.some((v) => v.k === kind && Math.hypot(v.x - x, v.z - z) < gap)) continue;
    out.push({ k: kind, x: round(x), z: round(z), s: round(s), r: Math.round(rand() * 360) });
    n++;
  }
  return out;
}

export function eraseVegetation(items: VegetationItem[], cx: number, cz: number, radius: number): VegetationItem[] {
  return items.filter((v) => Math.hypot(v.x - cx, v.z - cz) > radius);
}

const round = (v: number) => Math.round(v * 100) / 100;
