/**
 * Builds a mesh BVH off the main thread (large imported environments: millions of triangles take
 * seconds to sort). Receives the mesh's positions and indices (copies), answers with the built
 * tree's typed arrays (transferred, no copy).
 */
import { MeshBVH, gatherTris } from './SurfaceSnap';

interface Job {
  id: number;
  positions: Float32Array;
  indices: Uint32Array | null;
  base: number;
  count: number;
}

const ctx = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage: (m: unknown, t?: Transferable[]) => void };

ctx.onmessage = (e) => {
  const { id, positions, indices, base, count } = e.data;
  try {
    const d = new MeshBVH(gatherTris(positions, indices, base, count)).data();
    ctx.postMessage({ id, data: d }, [d.tris.buffer, d.order.buffer, d.box.buffer, d.meta.buffer, d.right.buffer]);
  } catch (err) {
    ctx.postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
