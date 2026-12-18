import { catmull, easeFor } from '@/animation/Interpolation';
import type { FocusMode, Keyframe, Track } from '@/project/types';

/**
 * Animated focus: evaluates a camera's focusDistance track at a frame.
 *
 * - A key with a focus target has no fixed distance: its distance is measured at the evaluated
 *   frame (camera to target, both where they are at that frame) plus the key's offset, so a pull
 *   lands on a moving subject and a hold keeps a walking actor sharp. A target that comes up to or
 *   passes behind the lens holds at minimum focus (no jump back to a stored distance mid-shot);
 *   `value[0]` (the distance when the key was set) is used only when the target is gone.
 * - Distances blend in focus-ring space (dioptres, 1/m): a linear pull from 1 m to 20 m changes
 *   the blur evenly instead of spending nearly the whole move on the far half.
 * - A key's transition time makes the previous key hold until `transitionS` before this key.
 * - The result depends only on the frame (and the scene's poses at that frame): no state is kept
 *   between calls, so playing, pausing, resuming and scrubbing in any order give the same focus.
 */

export const MIN_FOCUS_M = 0.02;
const MAX_FOCUS_M = 100000;

export interface FocusEvalContext {
  /**
   * Signed focal-plane distance from the camera to a target at the evaluated frame (0 or less when
   * the target is at or behind the lens), or null when the target is missing or hidden.
   */
  measure: (targetId: string) => number | null;
  fps: number;
}

export interface FocusEval {
  distance: number;
  /** The frame lies between the first and the last key (both included). */
  inRange: boolean;
  /** Key the segment starts at (−1 before the first key). */
  keyIndex: number;
  /** Target of the key focus is held on / pulling to (the next key's during a transition). */
  targetId: string | null;
  /** Inside the moving part of a segment (not holding). */
  transitioning: boolean;
  /** Focus mode recorded on the key the segment starts at (display only). */
  mode: FocusMode | null;
  /** A target key fell back to its stored distance (target missing or hidden). */
  fallback: boolean;
}

const clampD = (d: number) => Math.min(MAX_FOCUS_M, Math.max(MIN_FOCUS_M, d));

/** Distance a key focuses on at the evaluated frame. */
export function focusKeyDistance(k: Keyframe, measure: FocusEvalContext['measure']): { d: number; fallback: boolean } {
  const id = k.focus?.targetId;
  if (id) {
    const m = measure(id);
    // continuous as the target closes in: at or behind the lens it holds at minimum focus
    if (m !== null && Number.isFinite(m)) return { d: clampD(Math.max(m, MIN_FOCUS_M) + (k.focus?.offsetM ?? 0)), fallback: false };
    return { d: clampD(k.value[0] ?? 1), fallback: true };
  }
  return { d: clampD(k.value[0] ?? 1), fallback: false };
}

/** Smooth step for transitions shortened by a transition time (no neighbours to blend with). */
const smoothstep = (u: number) => u * u * (3 - 2 * u);

export function evaluateFocusTrack(track: Track, frame: number, ctx: FocusEvalContext): FocusEval | null {
  const keys = track.keys;
  if (!keys.length) return null;
  // measure each target once per evaluation
  const cache = new Map<string, number | null>();
  const measure = (id: string) => {
    if (!cache.has(id)) cache.set(id, ctx.measure(id));
    return cache.get(id)!;
  };
  const dist = (k: Keyframe) => focusKeyDistance(k, measure);
  const first = keys[0];
  const last = keys[keys.length - 1];
  const res = (k: Keyframe, i: number, inRange: boolean): FocusEval => {
    const r = dist(k);
    return { distance: r.d, inRange, keyIndex: i, targetId: k.focus?.targetId ?? null, transitioning: false, mode: k.focus?.mode ?? null, fallback: r.fallback };
  };
  if (frame < first.frame) return { ...res(first, 0, false), keyIndex: -1 };
  if (frame >= last.frame) return res(last, keys.length - 1, frame === last.frame);
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1].frame <= frame) i++;
  const k1 = keys[i];
  const k2 = keys[i + 1];
  if (k1.interp === 'step') return res(k1, i, true);
  const tr = k2.focus?.transitionS ?? 0;
  const start = tr > 0 ? Math.max(k1.frame, k2.frame - tr * ctx.fps) : k1.frame;
  if (frame <= start && start > k1.frame) return res(k1, i, true);
  const span = k2.frame - start;
  const u = span > 0 ? Math.min(1, Math.max(0, (frame - start) / span)) : 1;
  const a = dist(k1);
  const b = dist(k2);
  const D1 = 1 / a.d;
  const D2 = 1 / b.d;
  let D: number;
  const e = easeFor(k1.interp, u, k1.ease);
  if (e !== null) D = D1 + (D2 - D1) * e;
  else if (start > k1.frame) D = D1 + (D2 - D1) * smoothstep(u);
  else {
    // smooth: Catmull-Rom through the neighbouring keys, in dioptres
    const k0 = keys[i - 1];
    const k3 = keys[i + 2];
    const D0 = k0 ? 1 / dist(k0).d : D1;
    const D3 = k3 ? 1 / dist(k3).d : D2;
    const dt0 = k0 ? k1.frame - k0.frame : span;
    const dt2 = k3 ? k3.frame - k2.frame : span;
    D = catmull(D0, D1, D2, D3, u, dt0, span, dt2);
    // no overshoot: a pull never hunts past either key (nor beyond infinity)
    D = Math.min(Math.max(D1, D2), Math.max(Math.min(D1, D2), D));
  }
  const distance = clampD(1 / Math.max(1 / MAX_FOCUS_M, D));
  const moving = u > 0 && u < 1;
  return {
    distance,
    inRange: true,
    keyIndex: i,
    targetId: (moving ? k2.focus?.targetId : k1.focus?.targetId) ?? null,
    transitioning: moving,
    mode: k1.focus?.mode ?? null,
    fallback: a.fallback || b.fallback
  };
}

export type FocusKeyPriority = 'animated' | 'af' | 'manual';

export const FOCUS_PRIORITY_LABELS: Record<FocusKeyPriority, string> = {
  animated: 'Animated (keys win)',
  af: 'Autofocus (keys only in MF)',
  manual: 'Manual while paused'
};

/**
 * Which source sets the lens this frame where a focus track exists.
 * - 'keys': the evaluated keys;
 * - 'af': the live autofocus (camera in an AF mode);
 * - 'lens': the distance stored on the camera (MF, set by hand).
 * Outside the keyed range an AF camera returns to autofocus (its previous mode); an MF camera holds
 * the nearest key, like every other animated property.
 */
export function focusSource(opts: { priority: FocusKeyPriority; cameraMode: FocusMode; playing: boolean; inRange: boolean; blocked: boolean }): 'keys' | 'af' | 'lens' {
  const { priority, cameraMode, playing, inRange, blocked } = opts;
  const own = cameraMode === 'manual' ? 'lens' : 'af';
  if (blocked) return own;
  if (!inRange) return cameraMode === 'manual' ? 'keys' : 'af';
  if (priority === 'af' && cameraMode !== 'manual') return 'af';
  if (priority === 'manual' && !playing) return own;
  return 'keys';
}

/** Samples a focus track for the curve editor: [frame, distance] pairs over the keyed range. */
export function sampleFocusCurve(track: Track, ctxAt: (frame: number) => FocusEvalContext, samples = 64): Array<[number, number]> {
  if (!track.keys.length) return [];
  const f0 = track.keys[0].frame;
  const f1 = track.keys[track.keys.length - 1].frame;
  const out: Array<[number, number]> = [];
  const n = f1 > f0 ? samples : 1;
  for (let i = 0; i <= n; i++) {
    const f = n === 0 ? f0 : f0 + ((f1 - f0) * i) / n;
    const r = evaluateFocusTrack(track, f, ctxAt(f));
    if (r) out.push([f, r.distance]);
  }
  return out;
}
