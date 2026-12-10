import { describe, expect, it } from 'vitest';
import { cameraAtFrame, cubicBezierEase, evaluateTimeline, evaluateTrack, frameToTimecode } from '@/animation/Interpolation';
import { CAMERA_MOVES, generateMove } from '@/animation/CameraMoves';
import { defaultCameraData, defaultTimeline, transform } from '@/project/defaults';
import type { Track } from '@/project/types';

const track = (interp: 'linear' | 'step' | 'bezier' | 'smooth', values: Array<[number, number]>, property: Track['property'] = 'focalLength'): Track => ({
  id: 't',
  targetId: 'cam',
  property,
  muted: false,
  keys: values.map(([frame, v]) => ({ frame, value: [v], interp }))
});

describe('interpolation', () => {
  it('bezier ease hits its endpoints and is monotonic for the default curve', () => {
    expect(cubicBezierEase(0, [0.42, 0, 0.58, 1])).toBeCloseTo(0, 6);
    expect(cubicBezierEase(1, [0.42, 0, 0.58, 1])).toBeCloseTo(1, 6);
    let prev = -1;
    for (let x = 0; x <= 1.0001; x += 0.05) {
      const y = cubicBezierEase(Math.min(1, x), [0.42, 0, 0.58, 1]);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = y;
    }
    expect(cubicBezierEase(0.5, [0.42, 0, 0.58, 1])).toBeCloseTo(0.5, 3);
  });
  it('linear, step and clamping', () => {
    const lin = track('linear', [[0, 10], [10, 20]]);
    expect(evaluateTrack(lin, 5)![0]).toBeCloseTo(15);
    expect(evaluateTrack(lin, -5)![0]).toBe(10);
    expect(evaluateTrack(lin, 50)![0]).toBe(20);
    const step = track('step', [[0, 10], [10, 20]]);
    expect(evaluateTrack(step, 9.9)![0]).toBe(10);
  });
  it('smooth (Catmull-Rom) passes through every key', () => {
    const t = track('smooth', [[0, 0], [10, 10], [20, 0], [30, 5]]);
    for (const [f, v] of [[0, 0], [10, 10], [20, 0], [30, 5]]) expect(evaluateTrack(t, f)![0]).toBeCloseTo(v, 6);
    const mid = evaluateTrack(t, 15)![0];
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(10.5);
  });
  it('rotation keys take the short way round (350° → 10° passes 0°, not 180°)', () => {
    const t: Track = {
      id: 'r',
      targetId: 'cam',
      property: 'transform',
      muted: false,
      keys: [
        { frame: 0, value: [0, 0, 0, 0, 350, 0, 1, 1, 1], interp: 'linear' },
        { frame: 10, value: [0, 0, 0, 0, 10, 0, 1, 1, 1], interp: 'linear' }
      ]
    };
    const yaw = evaluateTrack(t, 5)![4];
    expect(((yaw % 360) + 360) % 360).toBeCloseTo(0, 6);
  });
  it('muted tracks are skipped by evaluateTimeline', () => {
    const tl = defaultTimeline();
    tl.tracks = [track('linear', [[0, 1], [10, 2]]), { ...track('linear', [[0, 5], [10, 6]], 'aperture'), muted: true }];
    const m = evaluateTimeline(tl, 5);
    expect(m.get('cam')?.get('focalLength')?.[0]).toBeCloseTo(1.5);
    expect(m.get('cam')?.has('aperture')).toBe(false);
  });
  it('camera cuts pick the last cut marker at or before the frame', () => {
    const tl = defaultTimeline();
    tl.markers = [
      { id: 'a', frame: 0, label: 'A', color: '#fff', cameraId: 'camA' },
      { id: 'b', frame: 48, label: 'B', color: '#fff', cameraId: 'camB' },
      { id: 'n', frame: 60, label: 'note', color: '#fff', cameraId: null }
    ];
    expect(cameraAtFrame(tl, 47)).toBe('camA');
    expect(cameraAtFrame(tl, 48)).toBe('camB');
    expect(cameraAtFrame(tl, 100)).toBe('camB');
  });
  it('timecode', () => {
    expect(frameToTimecode(0, 24)).toBe('00:00:00:00');
    expect(frameToTimecode(24 * 61 + 5, 24)).toBe('00:01:01:05');
  });
});

describe('camera moves', () => {
  const cam = { transform: transform([0, 1.6, 5], [0, 0, 0]), data: defaultCameraData() };
  it('every move produces keyframes in the requested range', () => {
    for (const m of CAMERA_MOVES) {
      const r = generateMove(m.id, cam, 10, 48, m.defaultAmount);
      const all = [r.transform, r.focalLength, r.focusDistance].filter(Boolean).flat();
      expect(all.length > 0 || r.shake !== null, m.id).toBe(true);
      for (const k of all) {
        expect(k!.frame, m.id).toBeGreaterThanOrEqual(10);
        expect(k!.frame, m.id).toBeLessThanOrEqual(58);
        for (const v of k!.value) expect(Number.isFinite(v), m.id).toBe(true);
      }
    }
  });
  it('dolly-in moves forward (−Z for an unrotated camera) and keeps orientation', () => {
    const r = generateMove('dolly-in', cam, 0, 48, 2);
    const first = r.transform![0].value;
    const last = r.transform!.at(-1)!.value;
    expect(last[2]).toBeLessThan(first[2]);
    expect(last[4]).toBeCloseTo(first[4], 6);
  });
  it('pan-right turns yaw by the amount', () => {
    const r = generateMove('pan-right', cam, 0, 48, 30);
    const d = r.transform!.at(-1)!.value[4] - r.transform![0].value[4];
    expect(Math.abs(d)).toBeCloseTo(30, 3);
  });
  it('dolly-zoom keeps subject size: focal grows as the camera moves back', () => {
    const r = generateMove('dolly-zoom', cam, 0, 48, 2);
    expect(r.focalLength).not.toBeNull();
    const z0 = r.transform![0].value[2];
    const z1 = r.transform!.at(-1)!.value[2];
    const f0 = r.focalLength![0].value[0];
    const f1 = r.focalLength!.at(-1)!.value[0];
    expect(Math.sign(z1 - z0)).toBe(Math.sign(f1 - f0));
  });
});
