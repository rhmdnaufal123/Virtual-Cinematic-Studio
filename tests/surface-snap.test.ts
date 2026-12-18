import { describe, expect, it } from 'vitest';
import {
  MeshBVH,
  SnapStabilizer,
  acceptsSurface,
  bvhFromMesh,
  contactFootprint,
  featurePoint,
  gridOnSurface,
  normaliseModes,
  orientationOf,
  qRotate,
  qYaw,
  resolveContact,
  roleFromWords,
  solvePlacement,
  surfaceKind,
  triNormal,
  yawOf,
  type Q,
  type V3
} from '../src/engine/SurfaceSnap';

const close = (a: number[], b: number[], eps = 1e-4) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], -Math.log10(eps) - 1));

/** Axis-aligned box as 12 triangles. */
function boxTris(min: V3, max: V3): Float32Array {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const p = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]
  ];
  const f = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2],
    [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5]
  ];
  return new Float32Array(f.flatMap((t) => t.flatMap((i) => p[i])));
}

/** A table: a top slab and four thin legs (triangles, not a bounding box). */
function table(): Float32Array {
  const parts = [
    boxTris([-1, 0.72, -0.5], [1, 0.76, 0.5]),
    boxTris([-0.95, 0, -0.45], [-0.9, 0.72, -0.4]),
    boxTris([0.9, 0, -0.45], [0.95, 0.72, -0.4]),
    boxTris([-0.95, 0, 0.4], [-0.9, 0.72, 0.45]),
    boxTris([0.9, 0, 0.4], [0.95, 0.72, 0.45])
  ];
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe('MeshBVH', () => {
  it('hits triangles, not the bounding box', () => {
    const bvh = new MeshBVH(table());
    // straight down onto the top
    const top = bvh.raycast(0, 5, 0, 0, -1, 0, 100)!;
    expect(5 - top.t).toBeCloseTo(0.76, 4);
    // between the legs under the top: a ray coming in sideways at 0.3 m passes through
    expect(bvh.raycast(-5, 0.3, 0, 1, 0, 0, 100)).toBeNull();
    // but at leg height next to a leg it hits that leg
    const leg = bvh.raycast(-5, 0.3, -0.42, 1, 0, 0, 100)!;
    expect(-5 + leg.t).toBeCloseTo(-0.95, 4);
  });

  it('matches brute force on a big random mesh', () => {
    const n = 3000;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const tris = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      const c = [rnd() * 5, rnd() * 5, rnd() * 5];
      for (let k = 0; k < 9; k++) tris[i * 9 + k] = c[k % 3] + rnd() * 0.3;
    }
    const bvh = new MeshBVH(tris);
    for (let r = 0; r < 200; r++) {
      const o: V3 = [rnd() * 8, rnd() * 8, rnd() * 8];
      const d: V3 = [rnd(), rnd(), rnd()];
      const hit = bvh.raycast(o[0], o[1], o[2], d[0], d[1], d[2], 1e9);
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        const tri = bvh.triangle(i);
        const tt = rayTri(tri, o, d);
        if (tt !== null && tt > 0 && tt < best) best = tt;
      }
      if (best === Infinity) expect(hit).toBeNull();
      else expect(hit!.t).toBeCloseTo(best, 5);
    }
  });

  it('builds from indexed positions', () => {
    const pos = [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1];
    const bvh = bvhFromMesh(pos, [0, 2, 1, 0, 3, 2]);
    expect(bvh.triangleCount).toBe(2);
    expect(bvh.raycast(0.5, 1, 0.5, 0, -1, 0, 10)!.t).toBeCloseTo(1, 5);
    expect(triNormal(bvh.triangle(0), [0, -1, 0])).toEqual([0, 1, 0].map((v) => expect.closeTo(v, 5)));
  });
});

function rayTri(t: number[], o: V3, d: V3): number | null {
  const e1 = [t[3] - t[0], t[4] - t[1], t[5] - t[2]];
  const e2 = [t[6] - t[0], t[7] - t[1], t[8] - t[2]];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-14) return null;
  const s = [o[0] - t[0], o[1] - t[1], o[2] - t[2]];
  const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
  if (u < 0 || u > 1) return null;
  const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
  if (v < 0 || u + v > 1) return null;
  return (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
}

describe('surface classification', () => {
  it('reads orientation from the normal', () => {
    expect(orientationOf([0, 1, 0])).toBe('up');
    expect(orientationOf([1, 0, 0])).toBe('side');
    expect(orientationOf([0, -1, 0])).toBe('down');
    expect(orientationOf([0.2, 0.95, 0])).toBe('up');
  });

  it('names surfaces of locations, terrain and objects', () => {
    expect(surfaceKind('up', { type: 'location' })).toBe('floor');
    expect(surfaceKind('side', { type: 'location' })).toBe('wall');
    expect(surfaceKind('down', { type: 'location' })).toBe('ceiling');
    expect(surfaceKind('up', { type: 'terrain' })).toBe('terrain');
    expect(surfaceKind('up', { type: 'object', kind: 'prop', words: 'Dining Table' })).toBe('table');
    expect(surfaceKind('up', { type: 'object', kind: 'prop', words: 'Office desk' })).toBe('desk');
    expect(surfaceKind('up', { type: 'object', kind: 'prop', words: 'Bookshelf' })).toBe('shelf');
    expect(surfaceKind('up', { type: 'object', kind: 'prop', words: 'Kitchen cabinet' })).toBe('cabinet');
    expect(surfaceKind('up', { type: 'object', kind: 'prop', words: 'Sofa' })).toBe('furniture');
    expect(surfaceKind('up', { type: 'object', kind: 'prop', words: 'Apple box' })).toBe('prop');
    expect(surfaceKind('side', { type: 'object', kind: 'prop', words: 'Table' })).toBe('object');
    // imported environment parts
    expect(surfaceKind('side', { type: 'object', kind: 'model', role: 'wall' })).toBe('wall');
    expect(surfaceKind('up', { type: 'object', kind: 'model', role: 'floor' })).toBe('floor');
    expect(surfaceKind('down', { type: 'object', kind: 'model', role: 'ceiling' })).toBe('ceiling');
    // user overrides
    expect(surfaceKind('up', { type: 'object', kind: 'prop', words: 'Apple box', custom: 'table' })).toBe('table');
    expect(surfaceKind('side', { type: 'object', kind: 'model', custom: 'wall' })).toBe('wall');
    expect(surfaceKind('up', { type: 'object', custom: 'custom' })).toBe('custom');
  });

  it('guesses architectural roles from names', () => {
    expect(roleFromWords('Floor_01')).toBe('floor');
    expect(roleFromWords('Wall_North')).toBe('wall');
    expect(roleFromWords('Ceiling.002')).toBe('ceiling');
    expect(roleFromWords('Chair')).toBeNull();
  });

  it('filters by target modes and keeps one alignment mode', () => {
    expect(acceptsSurface(['auto'], 'table', true)).toBe(true);
    expect(acceptsSurface(['auto', 'wall'], 'floor', false)).toBe(false);
    expect(acceptsSurface(['auto', 'wall', 'floor'], 'terrain', false)).toBe(true);
    expect(acceptsSurface(['auto', 'object'], 'table', true)).toBe(true);
    expect(acceptsSurface(['auto', 'object'], 'floor', false)).toBe(false);
    expect(normaliseModes(['auto', 'surface'], 'surface')).toEqual(['surface']);
    expect(normaliseModes(['grid'])).toEqual(['auto', 'grid']);
  });
});

describe('contacts and placement', () => {
  const tripod = { min: [-0.4, 0, -0.4] as V3, max: [0.4, 1.6, 0.4] as V3 };
  const panel = { min: [-0.3, -0.2, -0.05] as V3, max: [0.3, 0.2, 0.05] as V3 };

  it('resolves contacts per surface', () => {
    expect(resolveContact({ orient: 'up', bounds: tripod, contact: 'auto', facesMinusZ: false }).point).toEqual([0, 0, 0]);
    // a light faces −Z: its back is +Z
    expect(resolveContact({ orient: 'side', bounds: panel, contact: 'auto', facesMinusZ: true })).toEqual({ point: [0, 0, 0.05], axis: [0, 0, 1] });
    expect(resolveContact({ orient: 'side', bounds: panel, contact: 'auto', facesMinusZ: false }).axis).toEqual([0, 0, -1]);
    expect(resolveContact({ orient: 'down', bounds: panel, contact: 'auto', facesMinusZ: true }).point).toEqual([0, 0.2, 0]);
    const mount = { point: [0, 0.3, 0] as V3, axis: [0, 1, 0] as V3 };
    expect(resolveContact({ orient: 'down', bounds: panel, contact: 'auto', facesMinusZ: true, mount })).toBe(mount);
    expect(resolveContact({ orient: 'up', bounds: panel, contact: 'auto', facesMinusZ: true, mount }).axis).toEqual([0, -1, 0]);
  });

  it('stands an object upright on a floor, keeping its heading', () => {
    const rot = qYaw(35);
    const p = solvePlacement({ orient: 'up', bounds: tripod, contact: 'auto', facesMinusZ: false, point: [2, 0.76, 1], normal: [0, 1, 0], rotation: rot, align: 'auto', offset: 0 });
    close(p.position, [2, 0.76, 1]);
    expect(yawOf(p.rotation)).toBeCloseTo(35, 3);
    expect(p.align).toBe('upright');
  });

  it('stays upright on a slightly sloped floor (no tilt), tilts with Surface alignment', () => {
    const n: V3 = [Math.sin(0.1), Math.cos(0.1), 0];
    const up = solvePlacement({ orient: 'up', bounds: tripod, contact: 'auto', facesMinusZ: false, point: [0, 0, 0], normal: n, rotation: qYaw(0), align: 'auto', offset: 0 });
    close(qRotate(up.rotation, [0, 1, 0]), [0, 1, 0]);
    const tilt = solvePlacement({ orient: 'up', bounds: tripod, contact: 'auto', facesMinusZ: false, point: [0, 0, 0], normal: n, rotation: qYaw(0), align: 'normal', offset: 0 });
    close(qRotate(tilt.rotation, [0, 1, 0]), n);
  });

  it('puts a light flat against a wall, facing out', () => {
    // wall facing +X (normal +X): the light must look along +X, i.e. its −Z → +X
    const p = solvePlacement({ orient: 'side', bounds: panel, contact: 'auto', facesMinusZ: true, point: [-3, 1.8, 0.5], normal: [1, 0, 0], rotation: qYaw(170), align: 'auto', offset: 0.01 });
    close(qRotate(p.rotation, [0, 0, -1]), [1, 0, 0]);
    close(qRotate(p.rotation, [0, 1, 0]), [0, 1, 0]); // still upright
    // the back face touches the wall (+ offset)
    const back = qRotate(p.rotation, [0, 0, 0.05]);
    close([p.position[0] + back[0], p.position[1] + back[1], p.position[2] + back[2]], [-2.99, 1.8, 0.5]);
  });

  it('turns a poster (faces +Z) to face out of the wall', () => {
    const p = solvePlacement({ orient: 'side', bounds: panel, contact: 'auto', facesMinusZ: false, point: [0, 1.5, 4], normal: [0, 0, -1], rotation: qYaw(0), align: 'auto', offset: 0 });
    close(qRotate(p.rotation, [0, 0, 1]), [0, 0, -1]);
    close(p.position, [0, 1.5, 4 - 0.05]);
  });

  it('hangs an object from a ceiling by its top', () => {
    const p = solvePlacement({ orient: 'down', bounds: panel, contact: 'auto', facesMinusZ: true, point: [1, 3, 1], normal: [0, -1, 0], rotation: qYaw(90), align: 'auto', offset: 0 });
    close(p.position, [1, 2.8, 1]);
    expect(yawOf(p.rotation)).toBeCloseTo(90, 3);
  });

  it('spreads footprint points over the contact face', () => {
    const pts = contactFootprint(tripod, { point: [0, 0, 0], axis: [0, -1, 0] }, [1, 0, 0], qYaw(0) as Q);
    expect(pts).toHaveLength(9);
    for (const p of pts) expect(p[1]).toBeCloseTo(0, 6);
    expect(Math.min(...pts.map((p) => p[0]))).toBeCloseTo(1 - 0.32, 5);
  });
});

describe('feature snaps', () => {
  const tri = [0, 0, 0, 2, 0, 0, 0, 0, 2];
  it('snaps to the nearest vertex / edge within range', () => {
    expect(featurePoint('vertex', [0.1, 0, 0.1], [0, 1, 0], tri, null, 0.3)).toEqual([0, 0, 0]);
    expect(featurePoint('vertex', [0.6, 0, 0.6], [0, 1, 0], tri, null, 0.3)).toBeNull();
    close(featurePoint('edge', [0.7, 0, 0.1], [0, 1, 0], tri, null, 0.3)!, [0.7, 0, 0]);
    close(featurePoint('center', [0.9, 1, 1.1], [0, 1, 0], null, { min: [0, 0, 0], max: [2, 1, 2] }, 0.5)!, [1, 1, 1]);
  });
  it('grids in the surface plane', () => {
    expect(gridOnSurface([0.26, 0.76, 1.12], [0, 1, 0], 0.25)).toEqual([0.25, 0.76, 1]);
    close(gridOnSurface([3, 1.37, 0.62], [-1, 0, 0], 0.5), [3, 1.5, 0.5]);
  });
});

describe('SnapStabilizer', () => {
  const tableTop = { key: 'table', normal: [0, 1, 0] as V3, part: { min: [-1, 0, -0.5] as V3, max: [1, 0.76, 0.5] as V3 } };
  const floor = { key: 'floor', normal: [0, 1, 0] as V3, part: null };

  it('holds a surface just past its edge, then lets go', () => {
    const s = new SnapStabilizer(0.08);
    const o: V3 = [0, 5, 0];
    const at = (x: number): V3 => {
      const d: V3 = [x, -5, 0];
      return d;
    };
    // over the table
    let r = s.update(o, at(0.9), { ...tableTop, point: [0.9, 0.76, 0], t: 4.24 / 5 });
    expect(r!.key).toBe('table');
    // just past the edge the floor is hit, but within the margin: keep the table
    r = s.update(o, at(1.05), { ...floor, point: [1.05 * (5 / 5), 0, 0], t: 1 });
    expect(r!.key).toBe('table');
    // well past: switch
    r = s.update(o, at(1.4), { ...floor, point: [1.4, 0, 0], t: 1 });
    expect(r!.key).toBe('floor');
  });

  it('switches at once to a surface clearly in front', () => {
    const s = new SnapStabilizer(0.08);
    const o: V3 = [0, 5, 0];
    s.update(o, [1.4, -5, 0], { ...floor, point: [1.4, 0, 0], t: 1 });
    const r = s.update(o, [0.5, -5, 0], { ...tableTop, point: [0.5 * 0.848, 0.76, 0], t: 0.848 });
    expect(r!.key).toBe('table');
  });
});
