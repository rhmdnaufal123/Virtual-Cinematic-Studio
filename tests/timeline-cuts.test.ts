import { describe, expect, it } from 'vitest';
import { cameraAtFrame } from '@/animation/Interpolation';
import { addCut, contentEndFrame, cutRange, cutSegments, dropCutsTo, moveCut, pastEnd, removeCut, setCutCamera, setDurationFrames } from '@/animation/cuts';
import { newScene } from '@/project/defaults';
import type { SceneDoc } from '@/project/types';

/** A scene with two cameras A and B (ids 'A', 'B'), 10 s at 24 fps, no cuts. */
function scene(): SceneDoc {
  const s = newScene('T');
  const base = Object.values(s.objects)[0];
  for (const id of ['A', 'B']) s.objects[id] = { ...(structuredClone(base) as object), id, name: `${id} Cam`, kind: 'camera' } as never;
  s.order = ['A', 'B'];
  s.activeCameraId = 'A';
  s.timeline.durationFrames = 240;
  s.timeline.markers = [];
  s.timeline.useCameraCuts = false;
  return s;
}

describe('camera cuts', () => {
  it('the first cut pins the camera shown before it: A then B', () => {
    const s = scene();
    addCut(s, 72, 'B', 'A');
    expect(s.timeline.useCameraCuts).toBe(true);
    expect(cutSegments(s.timeline, 'A').map((g) => [g.cameraId, g.start, g.end])).toEqual([
      ['A', 0, 72],
      ['B', 72, 240]
    ]);
    // switching the active camera later does not change the edit
    s.activeCameraId = 'B';
    expect(cameraAtFrame(s.timeline, 10)).toBe('A');
    expect(cameraAtFrame(s.timeline, 72)).toBe('B');
    expect(cameraAtFrame(s.timeline, 239)).toBe('B');
  });
  it('A → B → A, a cut at the same frame replaces the old one', () => {
    const s = scene();
    addCut(s, 72, 'B', 'A');
    addCut(s, 150, 'A', 'B');
    addCut(s, 150, 'B', 'B');
    expect(cutSegments(s.timeline, null).map((g) => g.cameraId)).toEqual(['A', 'B', 'B']);
    expect(s.timeline.markers.filter((m) => m.frame === 150)).toHaveLength(1);
  });
  it('without cuts the whole timeline is the active camera', () => {
    expect(cutSegments(scene().timeline, 'A')).toEqual([{ start: 0, end: 240, cameraId: 'A', markerId: null }]);
  });
  it('change, move (kept between neighbours), remove', () => {
    const s = scene();
    addCut(s, 72, 'B', 'A');
    const c2 = addCut(s, 150, 'A', 'B');
    const b = s.timeline.markers.find((m) => m.frame === 72)!;
    setCutCamera(s, b.id, 'A');
    expect(b.cameraId).toBe('A');
    expect(b.label).toContain('A Cam');
    expect(cutRange(s.timeline, b.id)).toEqual([1, 149]);
    moveCut(s, b.id, 400);
    expect(b.frame).toBe(149);
    moveCut(s, b.id, 100);
    expect(b.frame).toBe(100);
    removeCut(s, c2.id);
    expect(cutSegments(s.timeline, null).map((g) => [g.cameraId, g.start, g.end])).toEqual([
      ['A', 0, 100],
      ['A', 100, 240]
    ]);
  });
  it('cuts to a deleted camera are dropped', () => {
    const s = scene();
    addCut(s, 72, 'B', 'A');
    dropCutsTo(s.timeline, new Set(['B']));
    expect(cutSegments(s.timeline, 'A').map((g) => g.cameraId)).toEqual(['A']);
  });
});

describe('timeline duration', () => {
  it('clamps, rounds and keeps what lies past the end', () => {
    const s = scene();
    s.timeline.tracks = [{ id: 't', targetId: 'A', property: 'transform', muted: false, keys: [{ frame: 0, value: [0], interp: 'linear' } as never, { frame: 200, value: [1], interp: 'linear' } as never] } as never];
    addCut(s, 180, 'B', 'A');
    setDurationFrames(s.timeline, 120.4);
    expect(s.timeline.durationFrames).toBe(120);
    expect(pastEnd(s.timeline, 120)).toEqual({ keys: 1, cuts: 1, markers: 0 });
    expect(s.timeline.tracks[0].keys).toHaveLength(2);
    expect(cutSegments(s.timeline, 'A').map((g) => [g.cameraId, g.start, g.end])).toEqual([['A', 0, 120]]);
    setDurationFrames(s.timeline, 0);
    expect(s.timeline.durationFrames).toBe(1);
    setDurationFrames(s.timeline, NaN);
    expect(s.timeline.durationFrames).toBe(1);
    expect(contentEndFrame(s.timeline)).toBe(200);
  });
});
