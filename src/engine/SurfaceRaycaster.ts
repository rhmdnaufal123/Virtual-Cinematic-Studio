/**
 * Scene ray casts for surface snapping and focus: the location's own triangles (floors, walls,
 * ceilings), terrain, the location's set dressing and every visible object, triangle-accurate.
 * Object meshes get a BVH in their own space, cached per Mesh (a WeakMap: it goes away with the
 * mesh). Small meshes are built on first use; large ones (big imported environments) are built in a
 * worker, and until that is done the mesh is "pending": snapping uses its bounds, autofocus waits
 * for the real surface instead of focusing on a box face. A world-AABB test rejects meshes the ray
 * misses before any triangle is touched. Skinned / morphed meshes and splats fall back to bounds.
 */
import { BoundingBox, Mat4, PRIMITIVE_TRIANGLES, Vec3, type Entity, type Mesh, type MeshInstance } from 'playcanvas';
import { MeshBVH, gatherTris, orientationOf, roleFromWords, surfaceKind, type Bounds, type Orientation, type SurfaceKind, type SurfaceSource, type V3 } from './SurfaceSnap';
import { rayBox, type TriGrid } from './SnapWorld';
import { getProp } from './PropLibrary';
import { OBJECT_ID } from './ObjectViews';
import type { SceneObject } from '@/project/types';

export interface SceneHit {
  t: number;
  point: V3;
  /** unit normal, facing the ray origin */
  normal: V3;
  orient: Orientation;
  kind: SurfaceKind;
  /** the hit triangle in world space (9 floats), when the hit was on a triangle */
  tri: number[] | null;
  /** top-level object hit (null = the location or terrain) */
  objectId: string | null;
  /** world bounds of the mesh part hit (null = the location's floor / walls / terrain) */
  part: Bounds | null;
  /** stable identity of the surface for hysteresis */
  key: string;
  source: SurfaceSource;
  /** the surface was approximated by bounds (no triangle data) */
  approx: boolean;
  /** approx because the mesh's triangle data is still being prepared (worker build in progress) */
  pending?: boolean;
  /** name of the mesh node hit (a part of an imported model, e.g. "Seat_12") */
  node?: string;
}

export interface RaycastWorld {
  grid: TriGrid | null;
  heightAt: (x: number, z: number) => number;
  terrain: boolean;
  /** location set dressing root */
  propRoot: Entity | null;
  /** object roots, by id, with their store objects */
  objects: Array<{ id: string; root: Entity; obj: SceneObject; top: string }>;
  /** layers that hold real geometry (World, body) */
  layers: Set<number>;
}

interface Target {
  mi: MeshInstance;
  objectId: string | null;
  source: SurfaceSource;
  key: string;
}

export interface CastOptions {
  /** accept or skip a hit (skipped hits are passed through) */
  accept?: (h: SceneHit) => boolean;
  location?: boolean;
  objects?: boolean;
}

type BVHState = MeshBVH | null | 'pending';
const bvhCache = new WeakMap<Mesh, BVHState>();
/** Meshes up to this many triangles are built on the page when first hit (a short hitch at most). */
export const SYNC_TRIS = 200_000;
/**
 * Largest mesh given a BVH (built in a worker); bigger ones use their bounds. Bounds memory: the
 * build needs about 60 bytes per triangle while it runs.
 */
export const MAX_TRIS = 6_000_000;

/** Triangle count of a mesh's first primitive (0 when it isn't a triangle list). */
export function meshTriCount(mesh: Mesh): number {
  const prim = mesh.primitive[0];
  if (!prim || prim.type !== PRIMITIVE_TRIANGLES) return 0;
  return Math.floor((prim.count ?? 0) / 3);
}

/** Positions and indices of a mesh as typed arrays (copies), with the primitive's range. */
function readMesh(mesh: Mesh) {
  const prim = mesh.primitive[0];
  const nv = mesh.vertexBuffer?.numVertices ?? 0;
  const positions = new Float32Array(nv * 3);
  const got = nv ? mesh.getPositions(positions as unknown as number[]) : 0;
  const ib = mesh.indexBuffer[0];
  const indices = ib ? new Uint32Array(ib.numIndices) : null;
  const ni = indices ? mesh.getIndices(indices as unknown as number[]) : 0;
  const base = prim.base ?? 0;
  const count = prim.count ?? (ni || got);
  return { positions, indices, base, count, ok: got > 0 };
}

let worker: Worker | null | undefined;
let jobId = 0;
const jobs = new Map<number, { mesh: WeakRef<Mesh>; tris: number; done: () => void }>();
const waiters = new Set<() => void>();
let pendingTris = 0;

function bvhWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = typeof Worker === 'undefined' ? null : new Worker(new URL('./bvhWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  worker?.addEventListener('message', (e: MessageEvent<{ id: number; data?: import('./SurfaceSnap').BVHData; error?: string }>) => {
    const job = jobs.get(e.data.id);
    if (!job) return;
    jobs.delete(e.data.id);
    pendingTris -= job.tris;
    const mesh = job.mesh.deref();
    if (mesh && bvhCache.get(mesh) === 'pending') bvhCache.set(mesh, e.data.data ? MeshBVH.fromData(e.data.data) : null);
    job.done();
    if (!jobs.size) for (const w of [...waiters]) w();
  });
  worker?.addEventListener('error', () => {
    // the worker failed to start (e.g. blocked): build the pending meshes' BVHs on the page instead
    for (const [, job] of jobs) {
      const mesh = job.mesh.deref();
      if (mesh && bvhCache.get(mesh) === 'pending') bvhCache.delete(mesh);
      job.done();
    }
    jobs.clear();
    pendingTris = 0;
    worker = null;
    for (const w of [...waiters]) w();
  });
  return worker;
}

/** Builds on the page (small meshes, or no worker available). */
function buildNow(mesh: Mesh): MeshBVH | null {
  const r = readMesh(mesh);
  if (!r.ok) return null;
  return new MeshBVH(gatherTris(r.positions, r.indices, r.base, r.count));
}

/**
 * The mesh's BVH, null (no triangle data: use bounds), or 'pending' (being built in a worker).
 * Small meshes are built now; large ones start a worker build on first use.
 */
export function meshBVHState(mesh: Mesh): BVHState {
  const have = bvhCache.get(mesh);
  if (have !== undefined) return have;
  const tris = meshTriCount(mesh);
  if (!tris || tris > MAX_TRIS) {
    bvhCache.set(mesh, null);
    return null;
  }
  if (tris > SYNC_TRIS && requestBVH(mesh)) return 'pending';
  let bvh: MeshBVH | null = null;
  try {
    bvh = buildNow(mesh);
  } catch {
    bvh = null;
  }
  bvhCache.set(mesh, bvh);
  return bvh;
}

/** The mesh's BVH when ready (null while pending or when it has none). */
export function meshBVH(mesh: Mesh): MeshBVH | null {
  const s = meshBVHState(mesh);
  return s === 'pending' ? null : s;
}

/**
 * Starts a worker build for a mesh (no-op when built, pending, too big, or not triangles).
 * Returns false when no worker is available (the caller builds on the page).
 */
export function requestBVH(mesh: Mesh, done?: () => void): boolean {
  if (bvhCache.has(mesh)) {
    done?.();
    return true;
  }
  const tris = meshTriCount(mesh);
  if (!tris || tris > MAX_TRIS) {
    bvhCache.set(mesh, null);
    done?.();
    return true;
  }
  const w = bvhWorker();
  if (!w) return false;
  let r: ReturnType<typeof readMesh>;
  try {
    r = readMesh(mesh);
  } catch {
    bvhCache.set(mesh, null);
    done?.();
    return true;
  }
  if (!r.ok) {
    bvhCache.set(mesh, null);
    done?.();
    return true;
  }
  const id = ++jobId;
  jobs.set(id, { mesh: new WeakRef(mesh), tris, done: done ?? (() => {}) });
  pendingTris += tris;
  bvhCache.set(mesh, 'pending');
  const transfer: Transferable[] = [r.positions.buffer];
  if (r.indices) transfer.push(r.indices.buffer);
  w.postMessage({ id, positions: r.positions, indices: r.indices, base: r.base, count: r.count }, transfer);
  return true;
}

/**
 * Prepares the ray-cast data of every static mesh under an entity in the background (called when
 * a model loads, so autofocus and snapping have exact surfaces by the time they are used).
 */
export function prewarmBVHs(root: Entity) {
  for (const r of root.findComponents('render') as unknown as Array<{ meshInstances: readonly MeshInstance[] }>)
    for (const mi of r.meshInstances) if (mi.mesh && !mi.skinInstance && !mi.morphInstance && meshTriCount(mi.mesh) > SYNC_TRIS) requestBVH(mi.mesh);
}

/** Worker builds in flight: count and triangles (for status / tests). */
export function bvhBuildStatus() {
  return { jobs: jobs.size, triangles: pendingTris };
}

/** Resolves when no worker build is in flight. */
export function bvhIdle(): Promise<void> {
  if (!jobs.size) return Promise.resolve();
  return new Promise((res) => {
    const w = () => {
      waiters.delete(w);
      res();
    };
    waiters.add(w);
  });
}

const inv = new Mat4();
const tmpO = new Vec3();
const tmpD = new Vec3();
const tv = new Vec3();
const tw = new Vec3();

function boundsOf(b: BoundingBox): Bounds {
  const lo = b.getMin();
  const hi = b.getMax();
  return { min: [lo.x, lo.y, lo.z], max: [hi.x, hi.y, hi.z] };
}

export class SurfaceRaycaster {
  private targets: Target[] = [];
  private exclude = new Set<string>();
  private w: RaycastWorld | null = null;

  constructor(private world: () => RaycastWorld) {}

  /** Gathers the meshes to test (call once per drag / query; skips excluded objects). */
  prepare(exclude: Iterable<string> = []) {
    const w = (this.w = this.world());
    this.exclude = new Set(exclude);
    const out: Target[] = [];
    const ids = new Set(w.objects.map((o) => o.id));
    const excluded = (o: SceneObject, all: Map<string, SceneObject>) => {
      let p: string | null = o.id;
      while (p) {
        if (this.exclude.has(p)) return true;
        p = all.get(p)?.parentId ?? null;
      }
      return false;
    };
    const all = new Map(w.objects.map((o) => [o.id, o.obj]));
    const push = (root: Entity, objectId: string | null, source: (mi: MeshInstance) => SurfaceSource, keyBase: string, own?: (e: Entity) => boolean) => {
      let i = 0;
      for (const r of root.findComponents('render') as unknown as Array<{ entity: Entity; enabled: boolean; layers: number[]; meshInstances: readonly MeshInstance[] }>) {
        if (!r.entity.enabled || !r.enabled || !r.layers.some((l) => w.layers.has(l))) continue;
        if (own && !own(r.entity)) continue;
        for (const mi of r.meshInstances) out.push({ mi, objectId, source: source(mi), key: `${keyBase}:${i++}` });
      }
    };
    for (const o of w.objects) {
      if (!o.root.enabled || excluded(o.obj, all)) continue;
      // a child object's meshes are tested with the child (its own surface type), not the parent
      const own = (e: Entity) => {
        let n: Entity | null = e;
        while (n && n !== o.root) {
          const id = (n as Entity & { [OBJECT_ID]?: string })[OBJECT_ID];
          if (id && id !== o.id && ids.has(id)) return false;
          n = n.parent as Entity | null;
        }
        return true;
      };
      const obj = o.obj;
      const preset = obj.kind === 'prop' ? getProp(obj.data.preset) : null;
      const words = [obj.name, obj.kind === 'prop' ? obj.data.preset : '', preset?.name ?? '', preset?.category ?? '', obj.tags.join(' ')].join(' ');
      const setPiece = obj.kind === 'model' || preset?.category === 'set';
      push(
        o.root,
        o.top,
        (mi) => {
          const node = mi.node?.name ?? '';
          return {
            type: 'object',
            kind: obj.kind,
            words: `${words} ${node}`,
            role: setPiece ? roleFromWords(`${node} ${obj.name} ${obj.kind === 'prop' ? obj.data.preset : ''}`) : null,
            custom: obj.snap?.surface ?? null
          };
        },
        `obj:${o.id}`,
        own
      );
    }
    if (w.propRoot) {
      for (const child of w.propRoot.children as Entity[]) {
        const def = getProp(child.name);
        const words = `${child.name} ${def?.name ?? ''} ${def?.category ?? ''}`;
        push(child, null, () => ({ type: 'object', kind: 'prop', words, role: def?.category === 'set' ? roleFromWords(words) : null }), `env:${child.getGuid()}`);
      }
    }
    this.targets = out;
  }

  get targetCount() {
    return this.targets.length;
  }

  /**
   * Distance along the last cast() ray to the nearest mesh whose triangle data is still pending
   * (its bounds entry; 0 when the ray starts inside them), Infinity when none was on the way. A hit
   * beyond this may be wrong: the pending mesh could have a surface in front of it.
   */
  pendingT = Infinity;

  /** Nearest accepted surface along the ray o + t·d (d unit length). */
  cast(o: V3, d: V3, maxT: number, opts: CastOptions = {}): SceneHit | null {
    this.pendingT = Infinity;
    let start = 0;
    for (let pass = 0; pass < 12; pass++) {
      const h = this.nearest(o, d, start, maxT, opts);
      if (!h) return null;
      if (!opts.accept || opts.accept(h)) return h;
      start = h.t + 1e-3;
    }
    return null;
  }

  /** Drops the prepared targets (references to meshes) once a query / drag is over. */
  release() {
    this.targets = [];
    this.w = null;
  }

  private nearest(o: V3, d: V3, start: number, maxT: number, opts: CastOptions): SceneHit | null {
    const w = this.w ?? (this.w = this.world());
    const ox = o[0] + d[0] * start;
    const oy = o[1] + d[1] * start;
    const oz = o[2] + d[2] * start;
    const span = maxT - start;
    let best: SceneHit | null = null;
    const at = (t: number): V3 => [ox + d[0] * t, oy + d[1] * t, oz + d[2] * t];
    const make = (t: number, n: V3, tri: number[] | null, rest: Pick<SceneHit, 'objectId' | 'part' | 'key' | 'source' | 'approx'>): SceneHit => {
      const orient = orientationOf(n);
      return { t: t + start, point: at(t), normal: n, orient, kind: surfaceKind(orient, rest.source), tri, ...rest };
    };
    if (opts.location !== false) {
      const g = w.grid?.raycast(ox, oy, oz, d[0], d[1], d[2], span);
      if (g && g.t > 1e-4) {
        const n: V3 = [g.nx, g.ny, g.nz];
        const p = at(g.t);
        const plane = Math.round((n[0] * p[0] + n[1] * p[1] + n[2] * p[2]) * 50);
        const key = `loc:${Math.round(n[0] * 20)},${Math.round(n[1] * 20)},${Math.round(n[2] * 20)}:${plane}`;
        const tri = g.tri !== undefined && w.grid ? Array.from(w.grid.tris.subarray(g.tri * 9, g.tri * 9 + 9)) : null;
        best = make(g.t, n, tri, { objectId: null, part: null, key, source: { type: 'location' }, approx: false });
      }
      // ground / terrain (height field): march the ray, then refine
      const tg = this.groundT(ox, oy, oz, d, best ? best.t - start : span, w.heightAt);
      if (tg !== null) {
        const p = at(tg);
        const e = 0.05;
        const hx = (w.heightAt(p[0] + e, p[2]) - w.heightAt(p[0] - e, p[2])) / (2 * e);
        const hz = (w.heightAt(p[0], p[2] + e) - w.heightAt(p[0], p[2] - e)) / (2 * e);
        const l = Math.hypot(hx, 1, hz);
        const n: V3 = [-hx / l, 1 / l, -hz / l];
        best = make(tg, n, null, { objectId: null, part: null, key: w.terrain ? 'terrain' : `loc:ground:${Math.round(p[1] * 50)}`, source: { type: w.terrain ? 'terrain' : 'location' }, approx: false });
      }
    }
    if (opts.objects !== false) {
      for (const tg of this.targets) {
        const mi = tg.mi;
        const limit = best ? best.t - start : span;
        const ab = mi.aabb;
        const box = boundsOf(ab);
        const bh = rayBox(box, ox, oy, oz, d[0], d[1], d[2], limit);
        // the ray may start inside the box (rayBox reports no entry): still test the triangles
        const inside = ox >= box.min[0] && ox <= box.max[0] && oy >= box.min[1] && oy <= box.max[1] && oz >= box.min[2] && oz <= box.max[2];
        if (!bh && !inside) continue;
        const mesh = mi.mesh;
        const state = mesh && !mi.skinInstance && !mi.morphInstance ? meshBVHState(mesh) : null;
        const node = mi.node?.name || undefined;
        if (state === 'pending') this.pendingT = Math.min(this.pendingT, start + (bh ? bh.t : 0));
        if (!state || state === 'pending') {
          if (bh && bh.t > 1e-4) best = { ...make(bh.t, [bh.nx, bh.ny, bh.nz], null, { objectId: tg.objectId, part: box, key: tg.key, source: tg.source, approx: true }), node, ...(state === 'pending' ? { pending: true } : {}) };
          continue;
        }
        const bvh = state;
        const W = mi.node.getWorldTransform();
        inv.copy(W).invert();
        inv.transformPoint(tmpO.set(ox, oy, oz), tmpO);
        inv.transformVector(tmpD.set(d[0], d[1], d[2]), tmpD);
        const h = bvh.raycast(tmpO.x, tmpO.y, tmpO.z, tmpD.x, tmpD.y, tmpD.z, limit);
        if (!h || h.t <= 1e-4) continue;
        const lt = bvh.triangle(h.tri);
        const wt: number[] = [];
        for (let k = 0; k < 9; k += 3) {
          W.transformPoint(tv.set(lt[k], lt[k + 1], lt[k + 2]), tw);
          wt.push(tw.x, tw.y, tw.z);
        }
        const e1 = [wt[3] - wt[0], wt[4] - wt[1], wt[5] - wt[2]];
        const e2 = [wt[6] - wt[0], wt[7] - wt[1], wt[8] - wt[2]];
        let n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const nl = Math.hypot(...n) || 1;
        n = [n[0] / nl, n[1] / nl, n[2] / nl];
        if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] > 0) n = [-n[0], -n[1], -n[2]];
        best = { ...make(h.t, n, wt, { objectId: tg.objectId, part: box, key: tg.key, source: tg.source, approx: false }), node };
      }
    }
    return best;
  }

  /** First crossing of the ray below the height field within maxT, or null. */
  private groundT(ox: number, oy: number, oz: number, d: V3, maxT: number, heightAt: (x: number, z: number) => number): number | null {
    const above = (t: number) => oy + d[1] * t - heightAt(ox + d[0] * t, oz + d[2] * t);
    if (above(0) < 0) return null; // starts under ground
    if (Math.abs(d[0]) + Math.abs(d[2]) < 1e-6) {
      if (d[1] >= 0) return null;
      const t = (heightAt(ox, oz) - oy) / d[1];
      return t > 1e-4 && t <= maxT ? t : null;
    }
    const step = 0.25;
    let t0 = 0;
    let a0 = above(0);
    const end = Math.min(maxT, 400);
    for (let t = step; t <= end + step; t += step) {
      const t1 = Math.min(t, end);
      const a1 = above(t1);
      if (a1 <= 0) {
        // bisect
        let lo = t0;
        let hi = t1;
        for (let i = 0; i < 20; i++) {
          const m = (lo + hi) / 2;
          if (above(m) > 0) lo = m;
          else hi = m;
        }
        return hi > 1e-4 ? hi : null;
      }
      t0 = t1;
      a0 = a1;
      if (t1 >= end) break;
      // stop early when the ray climbs away from a ground that can't rise to meet it
      if (d[1] > 0 && a0 > 200) break;
    }
    return null;
  }
}
