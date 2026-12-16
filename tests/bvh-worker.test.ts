import { describe, expect, it, vi } from 'vitest';
import { MeshBVH, gatherTris, bvhFromMesh } from '../src/engine/SurfaceSnap';

/** A grid of quads (two triangles each) at z = zAt(x, y): positions + indices. */
function grid(n: number, zAt: (x: number, y: number) => number) {
  const pos: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(i / n - 0.5, j / n - 0.5, zAt(i, j));
  const idx: number[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      idx.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
    }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

describe('BVH built off the page (worker data)', () => {
  it('gatherTris follows the primitive range and skips broken indices', () => {
    const { positions, indices } = grid(2, () => 0);
    expect(gatherTris(positions, indices, 0, indices.length).length).toBe(8 * 9);
    // second half only
    expect(gatherTris(positions, indices, 12, 12).length).toBe(4 * 9);
    const bad = new Uint32Array([0, 1, 999, 0, 1, 2]);
    expect(gatherTris(positions, bad, 0, 6).length).toBe(9);
    // non-indexed
    expect(gatherTris(new Float32Array(18), null, 0, 6).length).toBe(18);
  });

  it('a tree rebuilt from data() casts exactly like the original', () => {
    const { positions, indices } = grid(40, (i, j) => Math.sin(i * 0.3) * 0.1 + Math.cos(j * 0.2) * 0.1);
    const a = bvhFromMesh(positions, indices);
    const d = a.data();
    // as if transferred: fresh copies of every array
    const b = MeshBVH.fromData({ tris: d.tris.slice(), order: d.order.slice(), box: d.box.slice(), meta: d.meta.slice(), right: d.right.slice(), nodes: d.nodes });
    expect(b.triangleCount).toBe(a.triangleCount);
    for (let k = 0; k < 200; k++) {
      const ox = Math.random() - 0.5;
      const oy = Math.random() - 0.5;
      const ha = a.raycast(ox, oy, 5, 0, 0, -1, 100);
      const hb = b.raycast(ox, oy, 5, 0, 0, -1, 100);
      expect(hb?.tri).toBe(ha?.tri);
      expect(hb?.t).toBe(ha?.t);
    }
  });

  it('the worker builds from positions + indices and transfers the tree back', async () => {
    const posted: Array<{ msg: any; transfer?: Transferable[] }> = [];
    const self = { onmessage: null as null | ((e: MessageEvent) => void), postMessage: (msg: unknown, transfer?: Transferable[]) => posted.push({ msg, transfer }) };
    vi.stubGlobal('self', self);
    await import('../src/engine/bvhWorker');
    const { positions, indices } = grid(30, () => 0.25);
    self.onmessage!({ data: { id: 7, positions, indices, base: 0, count: indices.length } } as MessageEvent);
    expect(posted).toHaveLength(1);
    const { msg, transfer } = posted[0];
    expect(msg.id).toBe(7);
    expect(msg.error).toBeUndefined();
    expect(transfer).toHaveLength(5);
    const bvh = MeshBVH.fromData(msg.data);
    expect(bvh.triangleCount).toBe(30 * 30 * 2);
    const h = bvh.raycast(0.1, 0.1, 2, 0, 0, -1, 10);
    expect(h).not.toBeNull();
    expect(h!.t).toBeCloseTo(1.75, 5);
    // a broken job answers with an error instead of throwing in the worker
    self.onmessage!({ data: { id: 8, positions: null, indices: null, base: 0, count: 3 } } as unknown as MessageEvent);
    expect(posted[1].msg.id).toBe(8);
    expect(typeof posted[1].msg.error).toBe('string');
    vi.unstubAllGlobals();
  });
});
