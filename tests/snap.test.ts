import { describe, expect, it } from 'vitest';
import { TriGrid, rayBox, solveSnap, type SnapQuery } from '@/engine/SnapWorld';

/** Two triangles forming a horizontal quad at height y over [x0,x1]×[z0,z1]. */
const quad = (y: number, x0: number, x1: number, z0: number, z1: number) => [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1];
/** Vertical wall quad at x = wx spanning z0..z1, y 0..h. */
const wallX = (wx: number, z0: number, z1: number, h: number) => [wx, 0, z0, wx, h, z0, wx, h, z1, wx, 0, z0, wx, h, z1, wx, 0, z1];

const room = (): SnapQuery => ({
  grid: new TriGrid(new Float32Array([...quad(0, -10, 10, -10, 10), ...quad(3, -10, 10, -10, 10), ...wallX(4, -10, 10, 3)])),
  boxes: [{ min: [-1, 0, -1], max: [1, 0.75, 1] }], // a table
  ground: () => 0
});

describe('snapping by real shape', () => {
  it('rests the bounds bottom (not the pivot) on the floor', () => {
    // a light stand whose lamp is at 1.8 m and feet float 0.3 m above the floor
    const r = solveSnap(room(), 'floor', [2, 0.3, 2], [2.4, 1.9, 2.4])!;
    expect(r.dy).toBeCloseTo(-0.3, 5);
  });

  it('pulls a sunk object out of the floor', () => {
    const r = solveSnap(room(), 'floor', [2, -0.2, 2], [2.4, 0.5, 2.4])!;
    expect(r.dy).toBeCloseTo(0.2, 5);
  });

  it('surface lands on the table; floor ignores it', () => {
    const q = room();
    const lamp: [number[], number[]] = [[-0.2, 1.2, -0.2], [0.2, 1.6, 0.2]];
    expect(solveSnap(q, 'surface', lamp[0], lamp[1])!.dy).toBeCloseTo(0.75 - 1.2, 5);
    expect(solveSnap(q, 'floor', lamp[0], lamp[1])!.dy).toBeCloseTo(-1.2, 5);
    expect(solveSnap(q, 'object', lamp[0], lamp[1])!.dy).toBeCloseTo(0.75 - 1.2, 5);
    expect(solveSnap(q, 'object', [5, 1, 5], [5.5, 2, 5.5])).toBeNull();
  });

  it('ceiling lifts the top to the ceiling', () => {
    const r = solveSnap(room(), 'ceiling', [2, 1, 2], [2.4, 1.5, 2.4])!;
    expect(r.dy).toBeCloseTo(1.5, 5);
  });

  it('wall puts the side against the wall and faces away from it', () => {
    const r = solveSnap(room(), 'wall', [1.5, 0, -0.5], [2.5, 2, 0.5])!;
    expect(2.5 + r.dx).toBeCloseTo(4, 2);
    expect(r.dz).toBeCloseTo(0, 6);
    expect(Math.abs(r.yaw! + 90) < 1e-6 || Math.abs(r.yaw! - 270) < 1e-6).toBe(true);
  });

  it('rayBox reports the entered face', () => {
    const h = rayBox({ min: [0, 0, 0], max: [1, 1, 1] }, 0.5, 5, 0.5, 0, -1, 0, 10)!;
    expect(h.t).toBeCloseTo(4, 6);
    expect(h.ny).toBe(1);
  });
});
