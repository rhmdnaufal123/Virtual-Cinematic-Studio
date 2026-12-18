/**
 * Universal Surface Snap — the renderer-independent core.
 *
 *  - MeshBVH: triangle-accurate ray casts against a mesh in its own space (a table is hit on its
 *    top or a leg, not on its bounding box).
 *  - Surface classification: floor, wall, ceiling, table, desk, shelf, cabinet, furniture, prop,
 *    object, terrain or a user-defined custom surface, from the hit normal and what was hit.
 *  - Contact points (bottom, back, top, mount, pivot, custom) and alignment (upright, follow
 *    the surface normal, keep rotation) → the object's world position and rotation.
 *  - Feature snaps (vertex, edge, centre, grid on the surface) and a stabiliser with hysteresis
 *    so the target doesn't flicker between two surfaces that meet (table edge / floor).
 *
 * Vectors are plain [x, y, z] arrays, rotations are quaternions [x, y, z, w].
 */

export type V3 = [number, number, number];
export type Q = [number, number, number, number];

// ───────────────────────────── vector / quaternion helpers ─────────────────────────────
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function qMul(a: Q, b: Q): Q {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}

export const qConj = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];

export function qRotate(q: Q, v: V3): V3 {
  const [x, y, z, w] = q;
  // v + 2w(q×v) + 2 q×(q×v)
  const u: V3 = [x, y, z];
  const t = mul(cross(u, v), 2);
  return add(add(v, mul(t, w)), cross(u, t));
}

export function qAxisAngle(axis: V3, rad: number): Q {
  const a = norm(axis);
  const s = Math.sin(rad / 2);
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(rad / 2)];
}

/** Shortest rotation taking unit vector a onto unit vector b. */
export function qFromTo(a: V3, b: V3): Q {
  const d = dot(a, b);
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) {
    // opposite: any perpendicular axis
    let axis = cross([1, 0, 0], a);
    if (len(axis) < 1e-6) axis = cross([0, 1, 0], a);
    return qAxisAngle(axis, Math.PI);
  }
  const c = cross(a, b);
  const q: Q = [c[0], c[1], c[2], 1 + d];
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** Rotation about +Y by `deg` degrees (yaw 0 faces +Z). */
export const qYaw = (deg: number): Q => qAxisAngle([0, 1, 0], (deg * Math.PI) / 180);

/** Heading (degrees) of a rotation: where its local +Z points on the ground plane. */
export function yawOf(q: Q): number {
  let f = qRotate(q, [0, 0, 1]);
  if (Math.hypot(f[0], f[2]) < 1e-3) f = mul(qRotate(q, [-1, 0, 0]), -1); // looking straight up / down
  return (Math.atan2(f[0], f[2]) * 180) / Math.PI;
}

// ───────────────────────────── triangle BVH ─────────────────────────────
export interface TriHit {
  t: number;
  /** triangle index */
  tri: number;
}

const LEAF = 8;

/** A built MeshBVH as typed arrays (transferable between a worker and the page). */
export interface BVHData {
  tris: Float32Array;
  order: Uint32Array;
  box: Float32Array;
  meta: Int32Array;
  right: Int32Array;
  nodes: number;
}

/**
 * Bounding-volume hierarchy over a mesh's triangles (in the mesh's own space). Built once per
 * mesh (median split on the longest centroid axis), ray casts walk it with a small stack.
 */
export class MeshBVH {
  /** 9 floats per triangle, in mesh space */
  readonly tris: Float32Array;
  private order: Uint32Array;
  /** per node: min xyz, max xyz */
  private box: Float32Array;
  /** per node: [left child | first triangle, count (0 = inner node)] */
  private meta: Int32Array;
  /** per inner node: right child */
  private right: Int32Array;
  private nodes = 0;

  constructor(tris: Float32Array, built?: BVHData) {
    this.tris = tris;
    if (built) {
      this.order = built.order;
      this.box = built.box;
      this.meta = built.meta;
      this.right = built.right;
      this.nodes = built.nodes;
      return;
    }
    const n = tris.length / 9;
    this.order = new Uint32Array(n);
    for (let i = 0; i < n; i++) this.order[i] = i;
    const maxNodes = Math.max(1, 2 * Math.ceil(n / (LEAF / 2)) + 1);
    this.box = new Float32Array(maxNodes * 6);
    this.meta = new Int32Array(maxNodes * 2);
    this.right = new Int32Array(maxNodes);
    const cent = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const o = i * 9;
      for (let a = 0; a < 3; a++) cent[i * 3 + a] = (tris[o + a] + tris[o + 3 + a] + tris[o + 6 + a]) / 3;
    }
    if (n) this.build(0, n, cent);
  }

  get triangleCount() {
    return this.tris.length / 9;
  }

  /** The built tree as plain typed arrays (to hand a BVH built in a worker back to the page). */
  data(): BVHData {
    return { tris: this.tris, order: this.order, box: this.box, meta: this.meta, right: this.right, nodes: this.nodes };
  }

  /** A BVH from data() (no rebuild). */
  static fromData(d: BVHData): MeshBVH {
    return new MeshBVH(d.tris, d);
  }

  private build(start: number, end: number, cent: Float32Array): number {
    const id = this.nodes++;
    const b = this.box;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
    for (let i = start; i < end; i++) {
      const t = this.order[i];
      const o = t * 9;
      for (let k = 0; k < 9; k += 3) {
        const x = this.tris[o + k], y = this.tris[o + k + 1], z = this.tris[o + k + 2];
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (z < z0) z0 = z;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
        if (z > z1) z1 = z;
      }
      const cx = cent[t * 3], cy = cent[t * 3 + 1], cz = cent[t * 3 + 2];
      if (cx < cx0) cx0 = cx;
      if (cy < cy0) cy0 = cy;
      if (cz < cz0) cz0 = cz;
      if (cx > cx1) cx1 = cx;
      if (cy > cy1) cy1 = cy;
      if (cz > cz1) cz1 = cz;
    }
    b.set([x0, y0, z0, x1, y1, z1], id * 6);
    const count = end - start;
    if (count <= LEAF) {
      this.meta[id * 2] = start;
      this.meta[id * 2 + 1] = count;
      return id;
    }
    const ex = cx1 - cx0, ey = cy1 - cy0, ez = cz1 - cz0;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    // partial sort around the median centroid on that axis
    const mid = (start + end) >> 1;
    this.select(start, end - 1, mid, axis, cent);
    this.meta[id * 2 + 1] = 0;
    this.meta[id * 2] = this.build(start, mid, cent);
    this.right[id] = this.build(mid, end, cent);
    return id;
  }

  /** Quickselect on centroid[axis] so order[k] is the median, smaller left, larger right. */
  private select(lo: number, hi: number, k: number, axis: number, cent: Float32Array) {
    const o = this.order;
    const key = (i: number) => cent[o[i] * 3 + axis];
    while (hi > lo) {
      const pivot = key((lo + hi) >> 1);
      let i = lo;
      let j = hi;
      while (i <= j) {
        while (key(i) < pivot) i++;
        while (key(j) > pivot) j--;
        if (i <= j) {
          const t = o[i];
          o[i] = o[j];
          o[j] = t;
          i++;
          j--;
        }
      }
      if (k <= j) hi = j;
      else if (k >= i) lo = i;
      else return;
    }
  }

  /** Nearest triangle along the ray o + t·d, 0 < t ≤ maxT (d need not be unit length). */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): TriHit | null {
    if (!this.nodes) return null;
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let best: TriHit | null = null;
    let bestT = maxT;
    const stack = [0];
    while (stack.length) {
      const id = stack.pop()!;
      const b = id * 6;
      // slab test
      let t0 = (this.box[b] - ox) * ix, t1 = (this.box[b + 3] - ox) * ix;
      let tmin = Math.min(t0, t1), tmax = Math.max(t0, t1);
      t0 = (this.box[b + 1] - oy) * iy;
      t1 = (this.box[b + 4] - oy) * iy;
      tmin = Math.max(tmin, Math.min(t0, t1));
      tmax = Math.min(tmax, Math.max(t0, t1));
      t0 = (this.box[b + 2] - oz) * iz;
      t1 = (this.box[b + 5] - oz) * iz;
      tmin = Math.max(tmin, Math.min(t0, t1));
      tmax = Math.min(tmax, Math.max(t0, t1));
      if (!(tmax >= Math.max(0, tmin)) || tmin > bestT) continue;
      const count = this.meta[id * 2 + 1];
      if (count > 0) {
        const first = this.meta[id * 2];
        for (let i = first; i < first + count; i++) {
          const tri = this.order[i];
          const t = rayTriT(this.tris, tri * 9, ox, oy, oz, dx, dy, dz);
          if (t !== null && t > 0 && t <= bestT) {
            bestT = t;
            best = { t, tri };
          }
        }
      } else {
        stack.push(this.right[id], this.meta[id * 2]);
      }
    }
    return best;
  }

  /** Triangle i as 9 floats (mesh space). */
  triangle(i: number): number[] {
    return Array.from(this.tris.subarray(i * 9, i * 9 + 9));
  }
}

/** Möller–Trumbore, both faces; returns t (in units of d) or null. */
export function rayTriT(v: ArrayLike<number>, o: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number | null {
  const e1x = v[o + 3] - v[o], e1y = v[o + 4] - v[o + 1], e1z = v[o + 5] - v[o + 2];
  const e2x = v[o + 6] - v[o], e2y = v[o + 7] - v[o + 1], e2z = v[o + 8] - v[o + 2];
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-14) return null;
  const inv = 1 / det;
  const tx = ox - v[o], ty = oy - v[o + 1], tz = oz - v[o + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return null;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const w = (dx * qx + dy * qy + dz * qz) * inv;
  if (w < 0 || u + w > 1) return null;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}

/** Triangles of an indexed (or not) position list → BVH. */
export function bvhFromMesh(positions: ArrayLike<number>, indices: ArrayLike<number> | null, vertexCount = positions.length / 3): MeshBVH {
  const n = indices ? Math.floor(indices.length / 3) : Math.floor(vertexCount / 3);
  return new MeshBVH(gatherTris(positions, indices, 0, n * 3));
}

/**
 * Triangle soup (9 floats per triangle) of `count` indices from `base` (a primitive's range).
 * Indices past the vertex list are skipped (a broken index can't read outside the positions).
 */
export function gatherTris(positions: ArrayLike<number>, indices: ArrayLike<number> | null, base: number, count: number): Float32Array {
  const n = Math.floor(count / 3);
  const nv = Math.floor(positions.length / 3);
  const tris = new Float32Array(n * 9);
  let w = 0;
  for (let i = 0; i < n; i++) {
    const a = indices ? indices[base + i * 3] : base + i * 3;
    const b = indices ? indices[base + i * 3 + 1] : base + i * 3 + 1;
    const c = indices ? indices[base + i * 3 + 2] : base + i * 3 + 2;
    if (a >= nv || b >= nv || c >= nv) continue;
    tris[w++] = positions[a * 3];
    tris[w++] = positions[a * 3 + 1];
    tris[w++] = positions[a * 3 + 2];
    tris[w++] = positions[b * 3];
    tris[w++] = positions[b * 3 + 1];
    tris[w++] = positions[b * 3 + 2];
    tris[w++] = positions[c * 3];
    tris[w++] = positions[c * 3 + 1];
    tris[w++] = positions[c * 3 + 2];
  }
  return w === tris.length ? tris : tris.slice(0, w);
}

/** Unit normal of a triangle given as 9 floats, flipped to face against the ray direction d. */
export function triNormal(t: ArrayLike<number>, d?: V3): V3 {
  const n = norm(cross([t[3] - t[0], t[4] - t[1], t[5] - t[2]], [t[6] - t[0], t[7] - t[1], t[8] - t[2]]));
  return d && dot(n, d) > 0 ? mul(n, -1) : n;
}

// ───────────────────────────── surfaces ─────────────────────────────
export type SurfaceKind = 'floor' | 'wall' | 'ceiling' | 'table' | 'desk' | 'shelf' | 'cabinet' | 'furniture' | 'prop' | 'object' | 'terrain' | 'custom';
export type Orientation = 'up' | 'side' | 'down';

export const SURFACE_LABELS: Record<SurfaceKind, string> = {
  floor: 'Floor',
  wall: 'Wall',
  ceiling: 'Ceiling',
  table: 'Table',
  desk: 'Desk',
  shelf: 'Shelf',
  cabinet: 'Cabinet',
  furniture: 'Furniture',
  prop: 'Prop',
  object: 'Object',
  terrain: 'Terrain',
  custom: 'Custom surface'
};

export function orientationOf(n: V3): Orientation {
  if (n[1] > 0.6) return 'up';
  if (n[1] < -0.6) return 'down';
  return 'side';
}

/** Where a hit came from, for classification. */
export interface SurfaceSource {
  type: 'location' | 'terrain' | 'object';
  /** object kind (prop, model, light…) */
  kind?: string;
  /** names / presets / categories to read keywords from */
  words?: string;
  /** architectural role (imported environments / set pieces) */
  role?: 'floor' | 'wall' | 'ceiling' | 'architecture' | null;
  /** user override: this object is a … surface ('none' = never a snap target) */
  custom?: SurfaceKind | 'none' | 'auto' | null;
}

const KEYWORDS: Array<[RegExp, SurfaceKind]> = [
  [/\b(desk|workstation)/i, 'desk'],
  [/\b(table|counter ?top|worktop|bench ?top)/i, 'table'],
  [/\b(shel(f|ves)|bookcase|book ?shelf|rack|étagère)/i, 'shelf'],
  [/\b(cabinet|cupboard|drawer|dresser|sideboard|counter|wardrobe|fridge|refrigerator|locker)/i, 'cabinet'],
  [/\b(sofa|couch|bed|chair|stool|bench|armchair|ottoman|furniture)/i, 'furniture']
];
const ARCH: Array<[RegExp, NonNullable<SurfaceSource['role']>]> = [
  [/\b(floor|ground|stage|platform|riser|stairs?|step|terrace|deck|pavement|road)/i, 'floor'],
  [/\b(ceiling|roof ?inside|soffit)/i, 'ceiling'],
  [/\b(wall|door|window|pillar|column|partition|façade|facade|panel ?wall|cyc)/i, 'wall']
];

/** Architectural role guessed from names (used for imported environments and set pieces). */
export function roleFromWords(words: string): SurfaceSource['role'] {
  for (const [re, r] of ARCH) if (re.test(words)) return r;
  return null;
}

/** Kind of surface hit, from the face orientation and the thing it belongs to. */
export function surfaceKind(orient: Orientation, src: SurfaceSource): SurfaceKind {
  const c = src.custom;
  if (c && c !== 'auto' && c !== 'none') {
    if (c === 'custom') return 'custom';
    if (c === 'wall') return orient === 'side' ? 'wall' : orient === 'up' ? 'floor' : 'ceiling';
    if (c === 'ceiling') return orient === 'down' ? 'ceiling' : orient === 'side' ? 'wall' : 'floor';
    if (orient === 'up') return c;
  }
  if (src.type === 'terrain') return orient === 'up' ? 'terrain' : orient === 'side' ? 'wall' : 'ceiling';
  if (src.type === 'location') return orient === 'up' ? 'floor' : orient === 'side' ? 'wall' : 'ceiling';
  const role = src.role ?? null;
  if (role) {
    if (orient === 'side' && role !== 'floor') return 'wall';
    if (orient === 'down' && (role === 'ceiling' || role === 'architecture')) return 'ceiling';
    if (orient === 'up' && (role === 'floor' || role === 'architecture')) return 'floor';
    if (orient === 'up' && role === 'wall') return 'object'; // top of a wall: an object surface
    if (orient === 'down') return role === 'floor' ? 'ceiling' : 'object';
    if (orient === 'side') return 'wall';
  }
  if (orient === 'up') {
    const w = src.words ?? '';
    for (const [re, k] of KEYWORDS) if (re.test(w)) return k;
    return src.kind === 'prop' || src.kind === 'model' ? 'prop' : 'object';
  }
  return 'object';
}

export type SnapModeId = 'auto' | 'surface' | 'grid' | 'vertex' | 'edge' | 'center' | 'object' | 'floor' | 'wall' | 'ceiling';

export const SNAP_MODE_LABELS: Record<SnapModeId, string> = {
  auto: 'Auto',
  surface: 'Surface',
  grid: 'Grid',
  vertex: 'Vertex',
  edge: 'Edge',
  center: 'Center',
  object: 'Object',
  floor: 'Floor',
  wall: 'Wall',
  ceiling: 'Ceiling'
};

/** Modes that only one of can be on (how the object is oriented). */
export const ALIGN_MODES: SnapModeId[] = ['auto', 'surface'];
/** Target filters (any number; none = every surface). */
export const TARGET_MODES: SnapModeId[] = ['floor', 'wall', 'ceiling', 'object'];
/** Point refinements (any number; priority vertex > edge > center > grid). */
export const FEATURE_MODES: SnapModeId[] = ['vertex', 'edge', 'center', 'grid'];

/** Normalises a mode set: exactly one of Auto / Surface, the rest as chosen. */
export function normaliseModes(modes: SnapModeId[], changed?: SnapModeId): SnapModeId[] {
  let m = [...new Set(modes)];
  if (changed && ALIGN_MODES.includes(changed) && m.includes(changed)) m = m.filter((x) => !ALIGN_MODES.includes(x) || x === changed);
  if (!m.some((x) => ALIGN_MODES.includes(x))) m.unshift('auto');
  return m;
}

/** Whether the target filters accept this surface. */
export function acceptsSurface(modes: SnapModeId[], kind: SurfaceKind, isObject: boolean): boolean {
  const f = modes.filter((m) => TARGET_MODES.includes(m));
  if (!f.length) return true;
  return f.some((m) => (m === 'floor' ? kind === 'floor' || kind === 'terrain' : m === 'wall' ? kind === 'wall' : m === 'ceiling' ? kind === 'ceiling' : isObject));
}

// ───────────────────────────── contacts and placement ─────────────────────────────
export type ContactKind = 'auto' | 'bottom' | 'back' | 'top' | 'mount' | 'pivot' | 'custom';
export type AlignMode = 'auto' | 'upright' | 'normal' | 'none';

export const CONTACT_LABELS: Record<ContactKind, string> = {
  auto: 'Auto (by surface)',
  bottom: 'Bottom (feet / base)',
  back: 'Back (wall mount)',
  top: 'Top (ceiling mount)',
  mount: 'Mounting point',
  pivot: 'Pivot',
  custom: 'Custom point'
};

export interface Bounds {
  min: V3;
  max: V3;
}

/** A contact: a point in the object's frame and the outward direction of its face. */
export interface Contact {
  point: V3;
  axis: V3;
}

export interface ContactInput {
  orient: Orientation;
  /** object bounds in its own (rotation-free) frame, metres */
  bounds: Bounds;
  contact: ContactKind;
  /** lights and cameras look along −Z, so their back is +Z */
  facesMinusZ: boolean;
  custom?: Contact | null;
  /** asset-defined mounting point (bracket, yoke) */
  mount?: Contact | null;
}

export function resolveContact(c: ContactInput): Contact {
  const { min, max } = c.bounds;
  const cx = (min[0] + max[0]) / 2;
  const cy = (min[1] + max[1]) / 2;
  const cz = (min[2] + max[2]) / 2;
  const bottom: Contact = { point: [cx, min[1], cz], axis: [0, -1, 0] };
  const top: Contact = { point: [cx, max[1], cz], axis: [0, 1, 0] };
  const back: Contact = c.facesMinusZ ? { point: [cx, cy, max[2]], axis: [0, 0, 1] } : { point: [cx, cy, min[2]], axis: [0, 0, -1] };
  const byOrient = c.orient === 'up' ? bottom : c.orient === 'side' ? back : top;
  switch (c.contact) {
    case 'bottom':
      return bottom;
    case 'top':
      return top;
    case 'back':
      return back;
    case 'mount':
      return c.mount ?? byOrient;
    case 'pivot':
      return { point: [0, 0, 0], axis: byOrient.axis };
    case 'custom':
      return c.custom ?? { point: [0, 0, 0], axis: byOrient.axis };
    default:
      // auto: mounting point where the asset has one (wall / ceiling), else by the surface
      if (c.mount && c.orient !== 'up') return c.mount;
      return byOrient;
  }
}

export interface PlacementInput extends ContactInput {
  point: V3;
  normal: V3;
  /** current world rotation */
  rotation: Q;
  align: AlignMode;
  /** gap along the normal, metres */
  offset: number;
}

export interface Placement {
  position: V3;
  rotation: Q;
  contact: Contact;
  /** the contact point in world space (on the surface, plus the offset) */
  contactWorld: V3;
  align: Exclude<AlignMode, 'auto'>;
}

/** Resolves 'auto' alignment: upright when the contact axis can stay vertical / horizontal. */
export function autoAlign(orient: Orientation, axis: V3): Exclude<AlignMode, 'auto'> {
  const vertical = Math.abs(axis[1]) > 0.7;
  if (orient === 'side') return vertical ? 'normal' : 'upright';
  return vertical ? 'upright' : 'normal';
}

/** World position + rotation that put the contact on the surface point, aligned as asked. */
export function solvePlacement(p: PlacementInput): Placement {
  const c = resolveContact(p);
  const n = norm(p.normal);
  const align = p.align === 'auto' ? autoAlign(p.orient, c.axis) : p.align;
  let R: Q = p.rotation;
  if (align === 'normal') {
    R = qMul(qFromTo(norm(qRotate(p.rotation, c.axis)), mul(n, -1)), p.rotation);
  } else if (align === 'upright') {
    if (Math.abs(c.axis[1]) > 0.7) R = qYaw(yawOf(p.rotation));
    else {
      // turn about the vertical so the (horizontal) contact face looks into the surface
      const nh: V3 = [n[0], 0, n[2]];
      if (len(nh) < 1e-4) R = qYaw(yawOf(p.rotation));
      else {
        const target = mul(norm(nh), -1);
        const a = Math.atan2(c.axis[0], c.axis[2]);
        const b = Math.atan2(target[0], target[2]);
        R = qYaw(((b - a) * 180) / Math.PI);
      }
    }
  }
  const contactWorld = add(p.point, mul(n, p.offset));
  const position = sub(contactWorld, qRotate(R, c.point));
  return { position, rotation: R, contact: c, contactWorld, align };
}

/**
 * Points spread over the contact face (3 × 3, inset 10 %), in world space, for multi-contact
 * support: feet, legs and stand bases each find the surface under them.
 */
export function contactFootprint(b: Bounds, c: Contact, position: V3, rotation: Q): V3[] {
  const out: V3[] = [];
  const ax = Math.abs(c.axis[0]) > 0.7 ? 0 : Math.abs(c.axis[1]) > 0.7 ? 1 : 2;
  const u = (ax + 1) % 3;
  const v = (ax + 2) % 3;
  for (const su of [0.1, 0.5, 0.9])
    for (const sv of [0.1, 0.5, 0.9]) {
      const local: V3 = [...c.point];
      local[u] = b.min[u] + (b.max[u] - b.min[u]) * su;
      local[v] = b.min[v] + (b.max[v] - b.min[v]) * sv;
      out.push(add(position, qRotate(rotation, local)));
    }
  return out;
}

// ───────────────────────────── feature snaps ─────────────────────────────
function closestOnSegment(p: V3, a: V3, b: V3): V3 {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return add(a, mul(ab, t));
}

/** Vertex / edge / centre refinement of a surface point (world), or null if none is close enough. */
export function featurePoint(mode: 'vertex' | 'edge' | 'center', p: V3, n: V3, tri: ArrayLike<number> | null, part: Bounds | null, maxDist: number): V3 | null {
  if (mode === 'center') {
    if (!part) return null;
    const c: V3 = [(part.min[0] + part.max[0]) / 2, (part.min[1] + part.max[1]) / 2, (part.min[2] + part.max[2]) / 2];
    const onPlane = sub(c, mul(n, dot(sub(c, p), n)));
    return len(sub(onPlane, p)) <= maxDist ? onPlane : null;
  }
  if (!tri) return null;
  const v: V3[] = [
    [tri[0], tri[1], tri[2]],
    [tri[3], tri[4], tri[5]],
    [tri[6], tri[7], tri[8]]
  ];
  let best: V3 | null = null;
  let bd = maxDist;
  const cands = mode === 'vertex' ? v : [closestOnSegment(p, v[0], v[1]), closestOnSegment(p, v[1], v[2]), closestOnSegment(p, v[2], v[0])];
  for (const c of cands) {
    const d = len(sub(c, p));
    if (d <= bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/** Rounds a surface point to the grid in the surface's own plane (x / z on floors, along + up on walls). */
export function gridOnSurface(p: V3, n: V3, size: number): V3 {
  const r = (x: number) => Math.round(x / size) * size;
  const o = orientationOf(n);
  if (o !== 'side') return [r(p[0]), p[1], r(p[2])];
  const t = norm(cross([0, 1, 0], n));
  const u = dot(p, t);
  return add(add(p, mul(t, r(u) - u)), [0, r(p[1]) - p[1], 0]);
}

// ───────────────────────────── stabiliser ─────────────────────────────
export interface SnapTarget {
  /** what was hit (object id + mesh part, or location / terrain) */
  key: string;
  point: V3;
  normal: V3;
  /** ray distance */
  t: number;
  /** world bounds of the part hit (null = the location's unbounded floor / wall / ceiling) */
  part: Bounds | null;
}

/**
 * Hysteresis between surfaces: the current target is kept while the cursor ray still meets its
 * plane within `margin` of where the new surface was hit (corners, coincident faces) or inside
 * the current part's bounds grown by `margin` (sliding just past a table edge), unless the new
 * surface is clearly in front of it. Stops flicker between two nearby surfaces.
 */
export class SnapStabilizer {
  current: SnapTarget | null = null;
  constructor(public margin = 0.08) {}

  reset() {
    this.current = null;
  }

  update(o: V3, d: V3, cand: SnapTarget | null): SnapTarget | null {
    const cur = this.current;
    if (!cur || !cand || cand.key === cur.key) {
      this.current = cand;
      return cand;
    }
    const denom = dot(d, cur.normal);
    if (Math.abs(denom) > 1e-4) {
      const tp = dot(sub(cur.point, o), cur.normal) / denom;
      if (tp > 0 && cand.t >= tp - this.margin) {
        const q = add(o, mul(d, tp));
        const near = len(sub(q, cand.point)) <= this.margin;
        const m = this.margin;
        const inside = !!cur.part && q[0] >= cur.part.min[0] - m && q[0] <= cur.part.max[0] + m && q[1] >= cur.part.min[1] - m && q[1] <= cur.part.max[1] + m && q[2] >= cur.part.min[2] - m && q[2] <= cur.part.max[2] + m;
        if (near || inside) {
          const held = { ...cur, point: q, t: tp };
          this.current = held;
          return held;
        }
      }
    }
    this.current = cand;
    return cand;
  }
}

/** Hysteresis margin (m) from the snap sensitivity (1 = switches at once, 0 = very sticky). */
export const stickiness = (sensitivity: number) => 0.01 + (1 - Math.max(0, Math.min(1, sensitivity))) * 0.2;
