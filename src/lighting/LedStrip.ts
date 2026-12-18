import type { LedShape } from '@/project/types';

/**
 * Path of an LED strip in the light's local frame (XY plane, emitting toward −Z), centred on
 * the light's pivot. Pure: shared by the mesh builder, the real-light placement and tests.
 */
export type P2 = [number, number];

export interface LedPath {
  /** Polyline vertices (closed paths repeat the first point at the end). */
  points: P2[];
  closed: boolean;
  /** Total length in metres. */
  length: number;
  /** Cumulative length at each point. */
  cum: number[];
}

export function ledPath(s: LedShape): LedPath {
  const L = Math.max(0.05, s.length);
  const H = Math.max(0.05, s.height);
  let pts: P2[];
  let closed = false;
  switch (s.shape) {
    case 'corner':
      // vertical leg up the left side, horizontal leg along the bottom; centred on its bounds
      pts = [[-L / 2, H / 2], [-L / 2, -H / 2], [L / 2, -H / 2]];
      break;
    case 'rect':
      pts = [[-L / 2, -H / 2], [L / 2, -H / 2], [L / 2, H / 2], [-L / 2, H / 2], [-L / 2, -H / 2]];
      closed = true;
      break;
    case 'circle': {
      const n = 48;
      pts = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        pts.push([(Math.cos(a) * L) / 2, (Math.sin(a) * L) / 2]);
      }
      closed = true;
      break;
    }
    default:
      pts = s.vertical ? [[0, -L / 2], [0, L / 2]] : [[-L / 2, 0], [L / 2, 0]];
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { points: pts, closed, length: cum[cum.length - 1], cum };
}

/** Point and unit tangent at normalised arc length u (0..1). */
export function pathAt(p: LedPath, u: number): { pos: P2; tan: P2 } {
  const d = Math.max(0, Math.min(1, u)) * p.length;
  let i = 1;
  while (i < p.points.length - 1 && p.cum[i] < d) i++;
  const a = p.points[i - 1];
  const b = p.points[i];
  const seg = p.cum[i] - p.cum[i - 1] || 1;
  const t = (d - p.cum[i - 1]) / seg;
  const tx = (b[0] - a[0]) / seg;
  const ty = (b[1] - a[1]) / seg;
  return { pos: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], tan: [tx, ty] };
}

/** Positions (u) of the real lights along a strip: evenly spread, centred in equal shares. */
export function lightStations(count: number): number[] {
  const n = Math.max(1, Math.round(count));
  return Array.from({ length: n }, (_, i) => (i + 0.5) / n);
}

/** Cross-section of the strip profile: (across, depth) offsets; depth toward −Z is negative z. */
function profileRing(s: LedShape): P2[] {
  const w = Math.max(0.004, s.width);
  switch (s.profile) {
    case 'tape':
      return [[-w / 2, 0], [w / 2, 0], [w / 2, -0.003], [-w / 2, -0.003]];
    case 'bar':
      return [[-w / 2, w / 2], [w / 2, w / 2], [w / 2, -w / 2], [-w / 2, -w / 2]];
    case 'neon': {
      // flattened oval silicone sleeve
      const out: P2[] = [];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        out.push([(Math.cos(a) * w) / 2, (Math.sin(a) * w * 0.7) / 2]);
      }
      return out;
    }
    default: {
      const out: P2[] = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        out.push([(Math.cos(a) * w) / 2, (Math.sin(a) * w) / 2]);
      }
      return out;
    }
  }
}

export interface StripGeometry {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array | Uint32Array;
  /** Vertex range of each addressable pixel: [first vertex, vertex count]. */
  pixelRanges: Array<[number, number]>;
  /** Centre position u of each pixel. */
  pixelU: number[];
}

/**
 * Swept profile along the path, one sleeve per pixel so pixels can light in different
 * colours with crisp edges. Rings are added at every corner inside a pixel.
 */
export function stripGeometry(s: LedShape): StripGeometry {
  const path = ledPath(s);
  const ring = profileRing(s);
  const R = ring.length;
  const pixels = Math.max(1, Math.min(120, Math.round(s.pixels)));
  // geometric resolution: at least one sleeve per straight run, more for curves
  const sleeves = Math.max(pixels, s.shape === 'circle' ? 48 : s.shape === 'rect' ? 4 : s.shape === 'corner' ? 2 : 1);
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const pixelRanges: Array<[number, number]> = [];
  const pixelU: number[] = [];
  const cornerU = path.cum.slice(1, -1).map((c) => c / path.length);
  const perPixel = sleeves / pixels;
  for (let px = 0; px < pixels; px++) {
    const first = pos.length / 3;
    const u0 = px / pixels;
    const u1 = (px + 1) / pixels;
    pixelU.push((u0 + u1) / 2);
    // stations along this pixel: evenly per sleeve + corners
    const st = new Set<number>();
    const n = Math.max(1, Math.round(perPixel));
    for (let i = 0; i <= n; i++) st.add(u0 + ((u1 - u0) * i) / n);
    for (const c of cornerU) if (c > u0 + 1e-6 && c < u1 - 1e-6) st.add(c);
    const us = [...st].sort((a, b) => a - b);
    let prevRing = -1;
    for (let k = 0; k < us.length; k++) {
      const u = us[k];
      // at a corner use the tangent of the incoming and outgoing runs (two rings)
      const isCorner = cornerU.some((c) => Math.abs(c - u) < 1e-6);
      const tangents: P2[] = isCorner ? [pathAt(path, u - 1e-4).tan, pathAt(path, u + 1e-4).tan] : [pathAt(path, u).tan];
      const p = pathAt(path, u).pos;
      for (const t of tangents) {
        // across = in-plane normal (−ty, tx); depth along z
        const ax = -t[1];
        const ay = t[0];
        const base = pos.length / 3;
        for (const [a, z] of ring) {
          pos.push(p[0] + ax * a, p[1] + ay * a, z);
          const ln = Math.hypot(a, z) || 1;
          nrm.push((ax * a) / ln, (ay * a) / ln, z / ln);
        }
        if (prevRing >= 0 && !(isCorner && t === tangents[1])) {
          for (let r = 0; r < R; r++) {
            const a0 = prevRing + r;
            const a1 = prevRing + ((r + 1) % R);
            const b0 = base + r;
            const b1 = base + ((r + 1) % R);
            idx.push(a0, b0, b1, a0, b1, a1);
          }
        }
        prevRing = base;
      }
    }
    pixelRanges.push([first, pos.length / 3 - first]);
  }
  const vcount = pos.length / 3;
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nrm),
    indices: vcount > 65535 ? new Uint32Array(idx) : new Uint16Array(idx),
    pixelRanges,
    pixelU
  };
}
