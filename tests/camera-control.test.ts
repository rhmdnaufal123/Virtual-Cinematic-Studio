import { describe, expect, it } from 'vitest';
import { chooseSubject, DEFAULT_FOCUS, focalPlaneDistance, focusSettings, FocusServo, samplePattern, threshold, type FocusSample } from '@/camera/Autofocus';
import { easeFor, evaluateTrack, EASE_PRESETS } from '@/animation/Interpolation';
import { homeRig, resetRig, rigState, type RigPose } from '@/camera/RigConstraints';
import type { FocusSettings, Interpolation, Track } from '@/project/types';

const f = (p: Partial<FocusSettings>): FocusSettings => focusSettings(p);
const lim = { min: 0.3, max: 1000 };
/** Runs the servo at 60 Hz for `seconds` with a fixed (or per-step) measurement. */
const run = (s: FocusServo, m: number | null | ((t: number) => number | null), fs: FocusSettings, seconds: number) => {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) s.step(typeof m === 'function' ? m(t) : m, dt, fs, lim);
  return s.distance;
};

describe('autofocus: areas and subject choice', () => {
  it('sample patterns stay inside the gate and centre on the point', () => {
    expect(samplePattern('spot', 0.3, [0, 0], 1.78)).toEqual([[0, 0]]);
    expect(samplePattern('center', 0.3, [0.5, 0.5], 1.78)).toHaveLength(9);
    expect(samplePattern('wide', 0.3, [0, 0], 1.78)).toHaveLength(25);
    const zone = samplePattern('zone', 0.4, [0.5, -0.2], 1.5);
    const cx = zone.reduce((a, p) => a + p[0], 0) / zone.length;
    const cy = zone.reduce((a, p) => a + p[1], 0) / zone.length;
    expect(cx).toBeCloseTo(0.5, 5);
    expect(cy).toBeCloseTo(-0.2, 5);
    for (const p of samplePattern('touch', 0.3, [0.99, -0.99], 1.78)) {
      expect(Math.abs(p[0])).toBeLessThanOrEqual(1);
      expect(Math.abs(p[1])).toBeLessThanOrEqual(1);
    }
  });

  it('objects win over the set; priorities pick nearest, centre or the target', () => {
    const s: FocusSample[] = [
      { d: 1.2, objectId: null, gx: 0, gy: 0 }, // wall-like set geometry closer than the subjects
      { d: 3, objectId: 'a', gx: 0.5, gy: 0 },
      { d: 2, objectId: 'b', gx: -0.8, gy: 0 },
      { d: Infinity, objectId: null, gx: 0, gy: 0.5 }
    ];
    expect(chooseSubject(s, 'nearest', null)?.objectId).toBe('b');
    expect(chooseSubject(s, 'center', null)?.objectId).toBe('a');
    expect(chooseSubject(s, 'target', 'a')?.objectId).toBe('a');
    expect(chooseSubject(s.filter((x) => !x.objectId), 'nearest', null)?.d).toBe(1.2);
    expect(chooseSubject([{ d: Infinity, objectId: null, gx: 0, gy: 0 }], 'nearest', null)).toBeNull();
  });

  it('focal-plane distance is measured along the optical axis', () => {
    expect(focalPlaneDistance([0, 0, 0], [0, 0, -1], [1, 2, -5])).toBeCloseTo(5);
  });
});

describe('autofocus: servo modes', () => {
  it('manual focus never moves the lens', () => {
    const s = new FocusServo(2);
    expect(run(s, 5, f({ mode: 'manual' }), 2)).toBe(2);
    expect(s.state).toBe('idle');
  });

  it('AF-S focuses once, locks, and holds when the scene changes until re-triggered', () => {
    const s = new FocusServo(2);
    const fs = f({ mode: 'af-s', speed: 'fast' });
    expect(run(s, 4, fs, 1.5)).toBeCloseTo(4, 3);
    expect(s.state).toBe('locked');
    expect(run(s, 9, fs, 1.5)).toBeCloseTo(4, 3); // the camera panned to something else: stays
    s.trigger();
    expect(run(s, 9, fs, 1.5)).toBeCloseTo(9, 2);
  });

  it('AF-C follows a moving subject continuously', () => {
    const s = new FocusServo(2);
    const fs = f({ mode: 'af-c', speed: 'fast' });
    run(s, 2, fs, 0.5);
    // subject walks away at 1 m/s from 2 m to 5 m
    run(s, (t) => 2 + Math.min(3, t), fs, 3);
    run(s, 5, fs, 0.6);
    expect(s.distance).toBeCloseTo(5, 2);
    expect(s.state).toBe('locked');
  });

  it('AF waits for the hold time before switching to a new subject (no hunting)', () => {
    const s = new FocusServo(3);
    const fs = f({ mode: 'af', speed: 'fast', hold: 0.5 });
    run(s, 3, fs, 0.5);
    run(s, 8, fs, 0.25); // brief pass-through of something farther: ignored
    expect(s.distance).toBeCloseTo(3, 3);
    run(s, 8, fs, 1.5); // persists past the hold: refocus
    expect(s.distance).toBeCloseTo(8, 2);
  });

  it('a lost subject keeps focus for the hold time, then reports failure', () => {
    const s = new FocusServo(2);
    const fs = f({ mode: 'af-c', speed: 'fast', hold: 0.3 });
    run(s, 2.5, fs, 1);
    run(s, null, fs, 0.2);
    expect(s.state).not.toBe('failed');
    run(s, null, fs, 0.5);
    expect(s.state).toBe('failed');
    expect(s.distance).toBeCloseTo(2.5, 3);
  });

  it('lock freezes the lens; min / max distance clamp the subject', () => {
    const s = new FocusServo(2);
    expect(run(s, 6, f({ mode: 'af-c', locked: true }), 1)).toBe(2);
    expect(run(s, 50, f({ mode: 'af-c', speed: 'fast', maxM: 10 }), 2)).toBeCloseTo(10, 2);
  });

  it('transitions run in diopters and the speed presets set the pull time', () => {
    for (const transition of ['smooth', 'ease', 'linear'] as const) {
      const slow = new FocusServo(1);
      const fast = new FocusServo(1);
      run(slow, 4, f({ mode: 'af-c', speed: 'slow', transition }), 0.3);
      run(fast, 4, f({ mode: 'af-c', speed: 'fast', transition }), 0.3);
      expect(fast.distance).toBeGreaterThan(slow.distance);
      expect(slow.distance).toBeGreaterThan(1);
      expect(slow.distance).toBeLessThan(4.01); // never overshoots
    }
    expect(threshold({ sensitivity: 1, mode: 'af' })).toBeLessThan(threshold({ sensitivity: 0, mode: 'af' }));
    expect(DEFAULT_FOCUS.mode).toBe('manual');
  });
});

describe('keyframe interpolation presets', () => {
  const tr = (interp: Interpolation): Track => ({ id: 't', targetId: 'c', property: 'focusDistance', muted: false, keys: [{ frame: 0, value: [0], interp }, { frame: 10, value: [10], interp }] });
  it('ease in / out / in-out shape the segment as named', () => {
    const at = (i: Interpolation, fr: number) => evaluateTrack(tr(i), fr)![0];
    expect(at('linear', 5)).toBeCloseTo(5);
    expect(at('ease-in', 3)).toBeLessThan(3); // slow start
    expect(at('ease-out', 3)).toBeGreaterThan(3); // fast start
    expect(at('ease-in-out', 5)).toBeCloseTo(5, 1);
    expect(at('ease-in-out', 2)).toBeLessThan(2);
    for (const i of ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'smooth', 'bezier', 'step'] as Interpolation[]) {
      expect(at(i, 0)).toBeCloseTo(0);
      expect(at(i, 10)).toBeCloseTo(10);
    }
    expect(at('step', 9)).toBe(0);
    expect(EASE_PRESETS['ease-in']).toEqual([0.42, 0, 1, 1]);
    expect(easeFor('smooth', 0.5)).toBeNull();
  });
});

describe('Reset Camera Position stays on the rig', () => {
  const ground = () => 0;
  const pose: RigPose = { position: [3, 1.6, -2], yaw: 70, pitch: 25, roll: 8 };
  const home = { position: [0, 1.2, 4] as [number, number, number], rotation: [-5, 10, 0] as [number, number, number] };
  it('tripod: legs stay, column and head go home', () => {
    const r = homeRig('tripod', pose, rigState('tripod', null), home, ground);
    expect(r.pose.position).toEqual([3, 1.2, -2]);
    expect([r.pose.pitch, r.pose.yaw, r.pose.roll]).toEqual([-5, 10, 0]);
  });
  it('slider / dolly: carriage back to the track centre, head home', () => {
    const st = { ...rigState('slider', null), travel: 0.6, axis: 0 };
    const r = homeRig('slider', pose, st, home, ground);
    expect(r.state.travel).toBe(0);
    expect(r.pose.position).toEqual(resetRig('slider', pose, st, ground).pose.position);
    expect(r.pose.yaw).toBe(10);
  });
  it('free supports return to the home position within their height range', () => {
    const r = homeRig('gimbal', pose, rigState('gimbal', null), { ...home, position: [0, 5, 4] }, ground);
    expect(r.pose.position).toEqual([0, 2.2, 4]);
    const d = homeRig('drone', pose, rigState('drone', null), { ...home, position: [0, 30, 4] }, ground);
    expect(d.pose.position).toEqual([0, 30, 4]);
  });
});
