import { describe, expect, it } from 'vitest';
import { evaluateFocusTrack, focusSource, sampleFocusCurve, MIN_FOCUS_M, type FocusEvalContext } from '@/camera/FocusAnimation';
import type { Interpolation, Keyframe, Track } from '@/project/types';

const FPS = 24;
const track = (keys: Keyframe[]): Track => ({ id: 't', targetId: 'cam', property: 'focusDistance', muted: false, keys });
const key = (frame: number, d: number, interp: Interpolation = 'linear', extra: Partial<Keyframe> = {}): Keyframe => ({ frame, value: [d], interp, ...extra });
const still: FocusEvalContext = { fps: FPS, measure: () => null };
const at = (t: Track, f: number, ctx: FocusEvalContext = still) => evaluateFocusTrack(t, f, ctx)!.distance;

describe('animated focus evaluator', () => {
  it('pulls near → far and far → near through every interpolation, hitting the keys exactly', () => {
    for (const interp of ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'smooth', 'bezier'] as Interpolation[]) {
      for (const [a, b] of [
        [0.5, 20],
        [20, 0.5]
      ]) {
        const t = track([key(0, a, interp, interp === 'bezier' ? { ease: [0.2, 0, 0.3, 1] } : {}), key(48, b)]);
        expect(at(t, 0)).toBeCloseTo(a, 6);
        expect(at(t, 48)).toBeCloseTo(b, 6);
        // monotonic: a pull never hunts back
        let prev = at(t, 0);
        for (let f = 1; f <= 48; f++) {
          const d = at(t, f);
          if (b > a) expect(d).toBeGreaterThanOrEqual(prev - 1e-9);
          else expect(d).toBeLessThanOrEqual(prev + 1e-9);
          prev = d;
        }
      }
    }
  });

  it('blends in dioptres: halfway of a linear 1 m → ∞-ish pull is about 2 m, not 50 m', () => {
    const t = track([key(0, 1), key(10, 100)]);
    const mid = at(t, 5);
    expect(1 / mid).toBeCloseTo((1 / 1 + 1 / 100) / 2, 6);
    expect(mid).toBeLessThan(2.1);
  });

  it('step holds the first key until the next', () => {
    const t = track([key(0, 2, 'step'), key(10, 8)]);
    expect(at(t, 9.99)).toBe(2);
    expect(at(t, 10)).toBe(8);
  });

  it('a target key measures its subject at the evaluated frame (moving camera and target)', () => {
    // camera dollies forward 0.05 m/frame from z=0, actor walks away 0.1 m/frame from z=5
    const ctxAt = (f: number): FocusEvalContext => ({ fps: FPS, measure: (id) => (id === 'actor' ? 5 + 0.1 * f - 0.05 * f : null) });
    const t = track([key(0, 5, 'linear', { focus: { targetId: 'actor' } }), key(100, 5, 'linear', { focus: { targetId: 'actor', offsetM: 0.2 } })]);
    for (const f of [0, 20, 50, 80, 100]) {
      const expected = 1 / (1 / (5 + 0.05 * f) + (1 / (5 + 0.05 * f + 0.2) - 1 / (5 + 0.05 * f)) * (f / 100));
      expect(at(t, f, ctxAt(f))).toBeCloseTo(expected, 6);
    }
    // before and after the keyed range the key still follows the subject
    expect(at(t, 150, ctxAt(150))).toBeCloseTo(5 + 0.05 * 150 + 0.2, 6);
  });

  it('pulls from one moving subject to another', () => {
    const ctxAt = (f: number): FocusEvalContext => ({ fps: FPS, measure: (id) => (id === 'a' ? 2 + f * 0.01 : id === 'b' ? 9 - f * 0.02 : null) });
    const t = track([key(10, 0, 'ease-in-out', { focus: { targetId: 'a' } }), key(40, 0, 'smooth', { focus: { targetId: 'b' } })]);
    expect(at(t, 10, ctxAt(10))).toBeCloseTo(2.1, 6);
    expect(at(t, 40, ctxAt(40))).toBeCloseTo(8.2, 6);
    const r = evaluateFocusTrack(t, 25, ctxAt(25))!;
    expect(r.transitioning).toBe(true);
    expect(r.targetId).toBe('b');
  });

  it('falls back to the stored distance when the target is missing', () => {
    const t = track([key(0, 3.5, 'linear', { focus: { targetId: 'gone' } })]);
    const r = evaluateFocusTrack(t, 0, still)!;
    expect(r.distance).toBe(3.5);
    expect(r.fallback).toBe(true);
  });

  it('a target that closes in and passes behind the lens holds at minimum focus (no jump to the stored distance)', () => {
    // the target approaches at 0.1 m per frame from 1 m and is behind the lens from frame 10 on
    const t = track([key(0, 1, 'step', { focus: { targetId: 'a' } }), key(40, 3, 'linear')]);
    const ctx = (f: number): FocusEvalContext => ({ fps: FPS, measure: () => 1 - 0.1 * f });
    let prev = at(t, 0, ctx(0));
    for (let f = 1; f <= 14; f++) {
      const r = evaluateFocusTrack(t, f, ctx(f))!;
      expect(r.fallback).toBe(false);
      expect(Number.isFinite(r.distance)).toBe(true);
      // moves with the target (0.1 m a frame), never pops back to the stored 1 m when it goes behind
      expect(Math.abs(r.distance - prev)).toBeLessThan(0.1 + 1e-9);
      expect(r.distance).toBeGreaterThanOrEqual(MIN_FOCUS_M);
      prev = r.distance;
    }
    expect(at(t, 12, ctx(12))).toBe(MIN_FOCUS_M);
  });

  it('transition time: the previous key holds, then the change takes exactly that long', () => {
    const t = track([key(0, 1, 'linear'), key(96, 10, 'linear', { focus: { transitionS: 1 } })]);
    expect(at(t, 0)).toBe(1);
    expect(at(t, 72)).toBe(1); // 96 - 24 = 72: hold until here
    expect(at(t, 84)).toBeGreaterThan(1);
    expect(at(t, 84)).toBeLessThan(10);
    expect(at(t, 96)).toBe(10);
  });

  it('works with uneven key spacing (smooth through 4 keys stays between neighbours)', () => {
    const t = track([key(0, 1, 'smooth'), key(3, 4, 'smooth'), key(50, 2, 'smooth'), key(52, 15, 'smooth')]);
    for (let f = 0; f <= 52; f += 0.5) {
      const d = at(t, f);
      expect(Number.isFinite(d)).toBe(true);
      expect(d).toBeGreaterThan(0.9);
      expect(d).toBeLessThan(15.1);
    }
    expect(at(t, 3)).toBeCloseTo(4, 6);
    expect(at(t, 50)).toBeCloseTo(2, 6);
  });

  it('depends on the playhead only: play, pause / resume, scrub in any order give the same focus', () => {
    const ctxAt = (f: number): FocusEvalContext => ({ fps: FPS, measure: (id) => (id === 'x' ? 3 + Math.sin(f / 10) : null) });
    const t = track([key(0, 1, 'ease-out'), key(30, 0, 'bezier', { ease: [0.1, 0.8, 0.3, 1], focus: { targetId: 'x' } }), key(90, 12, 'smooth', { focus: { transitionS: 0.5 } })]);
    const played: number[] = [];
    for (let f = 0; f <= 90; f++) played.push(at(t, f, ctxAt(f)));
    // pause at 40, resume
    const resumed: number[] = [];
    for (let f = 0; f <= 40; f++) resumed.push(at(t, f, ctxAt(f)));
    for (let i = 0; i < 5; i++) at(t, 40, ctxAt(40));
    for (let f = 41; f <= 90; f++) resumed.push(at(t, f, ctxAt(f)));
    expect(resumed).toEqual(played);
    // scrub in a shuffled order
    const order = played.map((_, i) => i).sort((a, b) => ((a * 37) % 91) - ((b * 37) % 91));
    for (const f of order) expect(at(t, f, ctxAt(f))).toBe(played[f]);
  });

  it('reports the keyed range', () => {
    const t = track([key(10, 1), key(20, 2)]);
    expect(evaluateFocusTrack(t, 5, still)!.inRange).toBe(false);
    expect(evaluateFocusTrack(t, 10, still)!.inRange).toBe(true);
    expect(evaluateFocusTrack(t, 20, still)!.inRange).toBe(true);
    expect(evaluateFocusTrack(t, 21, still)!.inRange).toBe(false);
  });

  it('samples a curve over the keyed range for the editor', () => {
    const t = track([key(0, 1), key(48, 10)]);
    const c = sampleFocusCurve(t, () => still, 16);
    expect(c.length).toBe(17);
    expect(c[0]).toEqual([0, 1]);
    expect(c[16][1]).toBeCloseTo(10, 6);
  });
});

describe('focus source priority', () => {
  const base = { priority: 'animated' as const, cameraMode: 'af-c' as const, playing: false, inRange: true, blocked: false };
  it('animated: keys win in range, playing or paused', () => {
    expect(focusSource(base)).toBe('keys');
    expect(focusSource({ ...base, playing: true })).toBe('keys');
  });
  it('AF cameras return to autofocus after the keyed range; MF cameras hold the nearest key', () => {
    expect(focusSource({ ...base, inRange: false })).toBe('af');
    expect(focusSource({ ...base, inRange: false, cameraMode: 'manual' })).toBe('keys');
  });
  it('AF priority: live AF in AF modes, keys only in MF', () => {
    expect(focusSource({ ...base, priority: 'af' })).toBe('af');
    expect(focusSource({ ...base, priority: 'af', cameraMode: 'manual' })).toBe('keys');
  });
  it('manual priority: own lens while paused, keys while playing', () => {
    expect(focusSource({ ...base, priority: 'manual', cameraMode: 'manual' })).toBe('lens');
    expect(focusSource({ ...base, priority: 'manual', playing: true })).toBe('keys');
  });
  it('a held manual edit keeps the camera’s own source', () => {
    expect(focusSource({ ...base, blocked: true })).toBe('af');
    expect(focusSource({ ...base, blocked: true, cameraMode: 'manual' })).toBe('lens');
  });
});
