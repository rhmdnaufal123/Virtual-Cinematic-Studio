/**
 * Ray queries for snapping (floor, surface, wall, ceiling) against the real geometry of the
 * location: its merged triangles (floors, walls, ceilings, terrain) bucketed in an XZ grid, plus
 * axis-aligned boxes for movable things (props, models, lights, camera rigs — one box per mesh
 * part, so a table's top and its legs are separate). Pure and renderer-independent.
 */

export interface Hit {
  t: number;
  /** surface normal (unit), facing the ray origin */
  nx: number;
  ny: number;
  nz: number;
  /** triangle index (TriGrid hits) */
  tri?: number;
}

export interface SnapBox {
  min: ArrayLike<number>;
  max: ArrayLike<number>;
}

const CELL = 2;

export class TriGrid {
  private cells = new Map<number, number[]>();
  /** 9 floats per triangle */
  readonly tris: Float32Array;
  constructor(tris: Float32Array) {
    this.tris = tris;
    const n = tris.length / 9;
    for (let i = 0; i < n; i++) {
      const o = i * 9;
      const x0 = Math.min(tris[o], tris[o + 3], tris[o + 6]);
      const x1 = Math.max(tris[o], tris[o + 3], tris[o + 6]);
      const z0 = Math.min(tris[o + 2], tris[o + 5], tris[o + 8]);
      const z1 = Math.max(tris[o + 2], tris[o + 5], tris[o + 8]);
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++)
        for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
          const k = key(cx, cz);
          let c = this.cells.get(k);
          if (!c) this.cells.set(k, (c = []));
          c.push(i);
        }
    }
  }

  get count() {
    return this.tris.length / 9;
  }

  /** Nearest triangle hit along a ray (dir unit length) within maxT. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): Hit | null {
    let best = null as Hit | null;
    const seen = new Set<number>();
    // walk the XZ cells the ray passes over (vertical rays stay in one cell)
    const steps = Math.max(1, Math.ceil((Math.hypot(dx, dz) * maxT) / (CELL * 0.5)));
    for (let s = 0; s <= steps; s++) {
      const t = (maxT * s) / steps;
      const cx = Math.floor((ox + dx * t) / CELL);
      const cz = Math.floor((oz + dz * t) / CELL);
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          const list = this.cells.get(key(cx + a, cz + b));
          if (!list) continue;
          for (const i of list) {
            if (seen.has(i)) continue;
            seen.add(i);
            const h = rayTri(this.tris, i * 9, ox, oy, oz, dx, dy, dz);
            if (h && h.t <= maxT && (!best || h.t < best.t)) best = { ...h, tri: i };
          }
        }
      if (best && best.t < (maxT * s) / steps - CELL) break;
    }
    return best;
  }
}

const key = (x: number, z: number) => (x + 32768) * 65536 + (z + 32768);

/** Möller–Trumbore, both faces; the normal is flipped to face the ray origin. */
export function rayTri(v: ArrayLike<number>, o: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): Hit | null {
  const e1x = v[o + 3] - v[o];
  const e1y = v[o + 4] - v[o + 1];
  const e1z = v[o + 5] - v[o + 2];
  const e2x = v[o + 6] - v[o];
  const e2y = v[o + 7] - v[o + 1];
  const e2z = v[o + 8] - v[o + 2];
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const tx = ox - v[o];
  const ty = oy - v[o + 1];
  const tz = oz - v[o + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return null;
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const w = (dx * qx + dy * qy + dz * qz) * inv;
  if (w < 0 || u + w > 1) return null;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  if (t < 0) return null;
  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  if (nx * dx + ny * dy + nz * dz > 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  return { t, nx, ny, nz };
}

/** Ray vs. box (slab test); normal of the face entered. */
export function rayBox(b: SnapBox, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): Hit | null {
  let tmin = 0;
  let tmax = maxT;
  let axis = -1;
  let sign = 0;
  const o = [ox, oy, oz];
  const d = [dx, dy, dz];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < b.min[a] || o[a] > b.max[a]) return null;
      continue;
    }
    let t1 = (b.min[a] - o[a]) / d[a];
    let t2 = (b.max[a] - o[a]) / d[a];
    let s = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = a;
      sign = d[a] > 0 ? -1 : 1;
      void s;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  if (axis < 0) return null; // origin inside the box: not a surface in front of us
  return { t: tmin, nx: axis === 0 ? sign : 0, ny: axis === 1 ? sign : 0, nz: axis === 2 ? sign : 0 };
}

export interface SnapQuery {
  grid: TriGrid | null;
  boxes: readonly SnapBox[];
  /** terrain / ground height fallback where the grid has no triangles */
  ground: (x: number, z: number) => number;
}

/** Nearest hit among triangles and boxes. */
export function castRay(q: SnapQuery, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, useGrid = true, useBoxes = true): Hit | null {
  let best = useGrid && q.grid ? q.grid.raycast(ox, oy, oz, dx, dy, dz, maxT) : null;
  if (useBoxes)
    for (const b of q.boxes) {
      const h = rayBox(b, ox, oy, oz, dx, dy, dz, best ? best.t : maxT);
      if (h && (!best || h.t < best.t)) best = h;
    }
  return best;
}

export type SnapMode = 'floor' | 'surface' | 'object' | 'ceiling' | 'wall';

export interface SnapResult {
  /** translation to apply (world) */
  dx: number;
  dy: number;
  dz: number;
  /** yaw (degrees, world) the object should take to face away from a wall; null = keep */
  yaw: number | null;
  /** contact height (floor / surface / ceiling) or wall point, for the indicator */
  contact: [number, number, number];
  normal: [number, number, number];
}

/**
 * Where an object with world bounds [min, max] goes for a snap mode. Floor / surface / object
 * cast rays straight down from nine points spread over the footprint, starting at mid-height (so
 * an object half sunk into a table still lands on top of it), and rest the bounds' bottom on the
 * highest hit: legs, stand bases and feet touch the surface and nothing penetrates it. Ceiling
 * does the same upwards. Wall casts eight horizontal rays from the centre, takes the nearest
 * near-vertical surface and puts the bounds' side against it.
 */
export function solveSnap(q: SnapQuery, mode: SnapMode, min: ArrayLike<number>, max: ArrayLike<number>): SnapResult | null {
  const cx = (min[0] + max[0]) / 2;
  const cy = (min[1] + max[1]) / 2;
  const cz = (min[2] + max[2]) / 2;
  const hx = (max[0] - min[0]) / 2;
  const hy = (max[1] - min[1]) / 2;
  const hz = (max[2] - min[2]) / 2;
  if (mode === 'wall') {
    let best: { h: Hit; dx: number; dz: number } | null = null;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const h = castRay(q, cx, cy, cz, dx, 0, dz, 8);
      if (h && Math.abs(h.ny) < 0.35 && (!best || h.t < best.h.t)) best = { h, dx, dz };
    }
    if (!best) return null;
    const { h } = best;
    const nl = Math.hypot(h.nx, h.nz) || 1;
    const nx = h.nx / nl;
    const nz = h.nz / nl;
    const px = cx + best.dx * h.t;
    const pz = cz + best.dz * h.t;
    const ext = Math.abs(hx * nx) + Math.abs(hz * nz);
    // move along the wall normal only, so the object keeps its place along the wall
    const dist = (cx - px) * nx + (cz - pz) * nz;
    const push = ext + 0.005 - dist;
    return { dx: nx * push, dy: 0, dz: nz * push, yaw: (Math.atan2(nx, nz) * 180) / Math.PI, contact: [px, cy, pz], normal: [nx, 0, nz] };
  }
  const up = mode === 'ceiling';
  const pts: Array<[number, number]> = [];
  for (const sx of [-0.85, 0, 0.85]) for (const sz of [-0.85, 0, 0.85]) pts.push([cx + sx * hx, cz + sz * hz]);
  let found: number | null = null;
  for (const [x, z] of pts) {
    if (up) {
      const h = castRay(q, x, cy, z, 0, 1, 0, 30);
      if (h && h.ny < -0.5 && (found === null || cy + h.t < found)) found = cy + h.t;
    } else {
      const useGrid = mode !== 'object';
      const useBoxes = mode !== 'floor';
      const h = castRay(q, x, cy, z, 0, -1, 0, 200, useGrid, useBoxes);
      let y = h && h.ny > 0.5 ? cy - h.t : null;
      if (mode !== 'object') {
        const g = q.ground(x, z);
        if (g <= cy && (y === null || g > y)) y = g;
      }
      if (y !== null && (found === null || y > found)) found = y;
    }
  }
  if (found === null) return null;
  const dy = up ? found - (cy + hy) : found - (cy - hy);
  return { dx: 0, dy, dz: 0, yaw: null, contact: [cx, found, cz], normal: [0, up ? -1 : 1, 0] };
}
