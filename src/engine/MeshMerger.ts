import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Entity,
  Mat4,
  Mesh,
  MeshInstance,
  PlaneGeometry,
  Quat,
  SphereGeometry,
  Vec2,
  Vec3,
  calculateTangents,
  type GraphicsDevice,
  type StandardMaterial
} from 'playcanvas';

interface Geo {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

/**
 * Accumulates transformed copies of primitive geometry into one mesh per material, so large
 * procedural sets (cities, forests) render in a handful of draw calls. UVs can be generated in
 * world units (box-projected) so textures tile at a constant physical size.
 */
export class MeshMerger {
  private buckets = new Map<StandardMaterial, { p: number[]; n: number[]; uv: number[]; idx: number[] }>();
  private static geos = new Map<string, Geo>();
  /** World AABBs of solid parts (walls, buildings…) for camera collision. */
  colliders: Array<{ min: [number, number, number]; max: [number, number, number] }> = [];

  private static geo(kind: string): Geo {
    let g = MeshMerger.geos.get(kind);
    if (g) return g;
    let src: any;
    switch (kind) {
      case 'box':
        src = new BoxGeometry({ halfExtents: new Vec3(0.5, 0.5, 0.5) });
        break;
      case 'sphere':
        src = new SphereGeometry({ radius: 0.5, latitudeBands: 10, longitudeBands: 14 });
        break;
      case 'cylinder':
        src = new CylinderGeometry({ radius: 0.5, height: 1, capSegments: 14 });
        break;
      case 'cone':
        src = new ConeGeometry({ baseRadius: 0.5, peakRadius: 0, height: 1, capSegments: 12 });
        break;
      case 'plane':
        src = new PlaneGeometry({ halfExtents: new Vec2(0.5, 0.5) });
        break;
      default:
        throw new Error(`unknown geo ${kind}`);
    }
    g = { positions: [...src.positions], normals: [...src.normals], uvs: [...src.uvs], indices: [...src.indices] };
    MeshMerger.geos.set(kind, g);
    return g;
  }

  private bucket(mat: StandardMaterial) {
    let b = this.buckets.get(mat);
    if (!b) this.buckets.set(mat, (b = { p: [], n: [], uv: [], idx: [] }));
    return b;
  }

  private static m = new Mat4();
  private static q = new Quat();
  private static v = new Vec3();
  private static nm = new Mat4();

  /**
   * Adds a primitive. `size` scales the unit primitive; `worldUv` (metres per texture repeat)
   * replaces the primitive's UVs with box-projected world-scale coordinates.
   */
  add(kind: 'box' | 'sphere' | 'cylinder' | 'cone' | 'plane', mat: StandardMaterial, pos: [number, number, number], size: [number, number, number], rotY = 0, worldUv = 0, rotX = 0, rotZ = 0) {
    const g = MeshMerger.geo(kind);
    const b = this.bucket(mat);
    const m = MeshMerger.m;
    MeshMerger.q.setFromEulerAngles(rotX, rotY, rotZ);
    m.setTRS(MeshMerger.v.set(pos[0], pos[1], pos[2]), MeshMerger.q, new Vec3(size[0], size[1], size[2]));
    const nm = MeshMerger.nm.setTRS(Vec3.ZERO, MeshMerger.q, Vec3.ONE);
    const base = b.p.length / 3;
    const tp = new Vec3();
    const tn = new Vec3();
    const mn: [number, number, number] = [Infinity, Infinity, Infinity];
    const mx: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < g.positions.length; i += 3) {
      tp.set(g.positions[i], g.positions[i + 1], g.positions[i + 2]);
      m.transformPoint(tp, tp);
      if (tp.x < mn[0]) mn[0] = tp.x;
      if (tp.y < mn[1]) mn[1] = tp.y;
      if (tp.z < mn[2]) mn[2] = tp.z;
      if (tp.x > mx[0]) mx[0] = tp.x;
      if (tp.y > mx[1]) mx[1] = tp.y;
      if (tp.z > mx[2]) mx[2] = tp.z;
      tn.set(g.normals[i] / size[0], g.normals[i + 1] / size[1], g.normals[i + 2] / size[2]).normalize();
      nm.transformVector(tn, tn);
      b.p.push(tp.x, tp.y, tp.z);
      b.n.push(tn.x, tn.y, tn.z);
      const vi = (i / 3) * 2;
      if (worldUv > 0) {
        const ax = Math.abs(tn.x);
        const ay = Math.abs(tn.y);
        const az = Math.abs(tn.z);
        if (ay >= ax && ay >= az) b.uv.push(tp.x / worldUv, tp.z / worldUv);
        else if (ax >= az) b.uv.push(tp.z / worldUv, tp.y / worldUv);
        else b.uv.push(tp.x / worldUv, tp.y / worldUv);
      } else {
        b.uv.push(g.uvs[vi], g.uvs[vi + 1]);
      }
    }
    for (const ix of g.indices) b.idx.push(base + ix);
    if ((kind === 'box' || kind === 'cylinder') && mx[1] - mn[1] > 0.3 && Math.max(mx[0] - mn[0], mx[2] - mn[2]) > 0.3 && mat.opacity >= 1) {
      this.colliders.push({ min: mn, max: mx });
    }
  }

  /** Adds a custom triangle mesh (already in world space). */
  addRaw(mat: StandardMaterial, positions: number[], normals: number[], uvs: number[], indices: number[]) {
    const b = this.bucket(mat);
    const base = b.p.length / 3;
    // plain loops: spreading large terrain arrays into push() overflows the call stack
    for (const v of positions) b.p.push(v);
    for (const v of normals) b.n.push(v);
    for (const v of uvs) b.uv.push(v);
    for (const i of indices) b.idx.push(base + i);
  }

  /** All triangles (world space, 9 floats each) of opaque buckets, for CPU ray queries (snapping). Call before build(). */
  triangles(): Float32Array {
    let n = 0;
    for (const [mat, b] of this.buckets) if (mat.opacity >= 0.5) n += b.idx.length;
    const out = new Float32Array(n * 3);
    let o = 0;
    for (const [mat, b] of this.buckets) {
      if (mat.opacity < 0.5) continue; // glass / water: not something to stand things on
      for (const i of b.idx) {
        out[o++] = b.p[i * 3];
        out[o++] = b.p[i * 3 + 1];
        out[o++] = b.p[i * 3 + 2];
      }
    }
    return out;
  }

  /** Builds meshes into an entity (one render component per material bucket). */
  build(device: GraphicsDevice, parent: Entity, name = 'merged', castShadows = true): Entity {
    const e = new Entity(name);
    const instances: MeshInstance[] = [];
    for (const [mat, b] of this.buckets) {
      if (!b.idx.length) continue;
      const mesh = new Mesh(device);
      mesh.setPositions(b.p);
      mesh.setNormals(b.n);
      mesh.setUvs(0, b.uv);
      if (mat.normalMap) {
        const tangents = calculateTangents(b.p, b.n, b.uv, b.idx);
        mesh.setVertexStream('TANGENT' as any, tangents, 4);
      }
      mesh.setIndices(b.p.length / 3 > 65535 ? new Uint32Array(b.idx) : b.idx);
      mesh.update();
      instances.push(new MeshInstance(mesh, mat));
    }
    e.addComponent('render', { meshInstances: instances, castShadows, receiveShadows: true });
    parent.addChild(e);
    this.buckets.clear();
    return e;
  }

  get empty() {
    for (const b of this.buckets.values()) if (b.idx.length) return false;
    return true;
  }
}
