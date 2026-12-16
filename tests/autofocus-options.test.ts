import { describe, expect, it } from 'vitest';
import { focusAreaShape, rayBonesHit, raySegment, samplePattern, trackingActive } from '@/camera/Autofocus';
import type { FocusArea } from '@/project/types';

describe('autofocus follows the chosen options', () => {
  it('every area samples exactly the region drawn on the frame', () => {
    const areas: FocusArea[] = ['spot', 'center', 'wide', 'zone', 'touch'];
    for (const area of areas)
      for (const size of [0.1, 0.4, 1]) {
        const sh = focusAreaShape(area, size, [0.3, -0.4], 1.78)!;
        for (const [x, y] of samplePattern(area, size, [0.3, -0.4], 1.78)) {
          if (sh.kind === 'circle') expect(Math.hypot((x - sh.cx) / sh.hx, (y - sh.cy) / sh.hy)).toBeLessThanOrEqual(1 + 1e-9);
          else {
            expect(Math.abs(x - sh.cx)).toBeLessThanOrEqual(sh.hx + 1e-9);
            expect(Math.abs(y - sh.cy)).toBeLessThanOrEqual(sh.hy + 1e-9);
          }
        }
      }
    expect(focusAreaShape('object', 0.4, [0, 0], 1.78)).toBeNull();
  });

  it('Area size changes the Wide area as well as the Zone', () => {
    expect(focusAreaShape('wide', 0.2, [0, 0], 1.78)!.hy).toBeLessThan(focusAreaShape('wide', 1, [0, 0], 1.78)!.hy);
    expect(focusAreaShape('zone', 0.2, [0, 0], 1.78)!.hy).toBeLessThan(focusAreaShape('zone', 0.8, [0, 0], 1.78)!.hy);
    const a = samplePattern('wide', 0.2, [0, 0], 1.78);
    const b = samplePattern('wide', 1, [0, 0], 1.78);
    expect(Math.max(...a.map((p) => p[0]))).toBeLessThan(Math.max(...b.map((p) => p[0])));
  });

  it('a zone or touch point near the edge stays inside the frame', () => {
    const z = focusAreaShape('zone', 0.6, [0.98, -0.98], 1.5)!;
    expect(z.cx + z.hx).toBeLessThanOrEqual(1 + 1e-9);
    expect(z.cy - z.hy).toBeGreaterThanOrEqual(-1 - 1e-9);
    const t = focusAreaShape('touch', 0.3, [1, 1], 1.78)!;
    expect(t.cx + t.hx).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('tracking runs in AF and AF-C only, and only with a target', () => {
    expect(trackingActive({ mode: 'af-c', track: true, targetId: 'a' })).toBe(true);
    expect(trackingActive({ mode: 'af', track: true, targetId: 'a' })).toBe(true);
    expect(trackingActive({ mode: 'af-s', track: true, targetId: 'a' })).toBe(false);
    expect(trackingActive({ mode: 'manual', track: true, targetId: 'a' })).toBe(false);
    expect(trackingActive({ mode: 'af-c', track: true, targetId: null })).toBe(false);
    expect(trackingActive({ mode: 'af-c', track: false, targetId: 'a' })).toBe(false);
  });
});

describe('body-accurate focus rays on skinned characters', () => {
  // a standing figure 5 m ahead along −z: spine from hips to head, one arm out to the side
  const spine: [[number, number, number], [number, number, number]] = [[0, 1, -5], [0, 1.7, -5]];
  const arm: [[number, number, number], [number, number, number]] = [[0, 1.45, -5], [0.6, 1.45, -5]];
  it('closest approach between a ray and a segment', () => {
    const r = raySegment([0, 1.3, 0], [0, 0, -1], spine[0], spine[1]);
    expect(r.t).toBeCloseTo(5, 6);
    expect(r.dist).toBeCloseTo(0, 6);
    const side = raySegment([1, 1.3, 0], [0, 0, -1], spine[0], spine[1]);
    expect(side.dist).toBeCloseTo(1, 6);
  });
  it('a ray at the body hits it at its surface; one beside it (inside its bounds) passes', () => {
    const t = rayBonesHit([0, 1.3, 0], [0, 0, -1], [spine, arm], 0.12)!;
    expect(t).toBeGreaterThan(4.85);
    expect(t).toBeLessThan(5);
    // between the arm and the hips: inside the character's bounding box, but no body there
    expect(rayBonesHit([0.45, 1.1, 0], [0, 0, -1], [spine, arm], 0.12)).toBeNull();
    // the outstretched arm is hit
    expect(rayBonesHit([0.45, 1.45, 0], [0, 0, -1], [spine, arm], 0.12)).not.toBeNull();
  });
});
